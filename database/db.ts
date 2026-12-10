import Database from 'better-sqlite3';
import { createHash } from 'crypto';
// Bundled as text, so the schema travels inside whichever bundle opens the database.
import SCHEMA_SQL from './schema.sql?raw';
import type {
  Project,
  CreateProjectInput,
  ProgressNode,
  CreateProgressNodeInput,
  CodeVersion,
  Experiment,
  LatexVersion,
  LatexVersionFile,
  LatexVersionFileInput,
  Email,
  ProgressFlowResult,
  ProjectPhase,
  AgentConfig,
  ChangeActor,
  ChangeLogEntry,
} from '../shared/types';
import {
  EXPERIMENT_STATUSES,
  isExperimentStatus,
  normalizeExperimentStatus,
} from '../shared/experimentStatus';
import {
  PHASE_LABELS,
  planAdvance,
  planBranch,
  planEndFlow,
  planGoBack,
  type ProgressPlan,
} from '../shared/progressFlow';

let db: Database.Database | null = null;

function parseJsonArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseJsonObject(value: string | null | undefined): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

function mapProject(row: Record<string, unknown>): Project {
  return {
    id: row.id as string,
    title: row.title as string,
    description: (row.description as string) ?? null,
    target_venue: (row.target_venue as string) ?? null,
    tags: parseJsonArray(row.tags as string),
    phase: row.phase as Project['phase'],
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    status: row.status as Project['status'],
  };
}

/**
 * Schema version stored in `PRAGMA user_version` once every migration below has run.
 * Bump it with each new migration. Only the app migrates; other processes that
 * open the same file (the MCP server) compare against it and refuse to write
 * to a database whose version they do not know.
 */
export const SCHEMA_VERSION = 3;

export interface InitDatabaseOptions {
  /** Absolute path of the SQLite file. */
  dbPath: string;
  /** WAL by default; sandbox mode passes MEMORY to avoid -wal/-shm sidecar files. */
  journalMode?: 'WAL' | 'MEMORY';
}

/** Wait this long for another process's write lock before failing with SQLITE_BUSY. */
const BUSY_TIMEOUT_MS = 5000;

export function getSchemaVersion(): number {
  return getDatabase().pragma('user_version', { simple: true }) as number;
}

/** The database file was written by a PaperPilot whose schema this process does not know. */
export class SchemaVersionError extends Error {
  constructor(
    readonly found: number,
    readonly expected: number,
  ) {
    super(
      found < expected
        ? `数据库版本是 ${found}，这个程序需要 ${expected}。请先打开一次 PaperPilot，让它完成升级。`
        : `数据库版本是 ${found}，比这个程序认识的 ${expected} 更新。请把 PaperPilot 更新到最新版本。`,
    );
    this.name = 'SchemaVersionError';
  }
}

export interface OpenExistingOptions {
  /** Refuse every write on this connection (PRAGMA query_only). */
  queryOnly?: boolean;
}

/**
 * Open a database the app has already created and migrated, from another process
 * (the MCP server). Never creates the file and never migrates: a schema version
 * other than SCHEMA_VERSION is refused with SchemaVersionError.
 */
export function openExistingDatabase(dbPath: string, options: OpenExistingOptions = {}): void {
  if (db) return;
  const handle = new Database(dbPath, { fileMustExist: true });
  try {
    handle.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
    const found = handle.pragma('user_version', { simple: true }) as number;
    if (found !== SCHEMA_VERSION) throw new SchemaVersionError(found, SCHEMA_VERSION);
    if (options.queryOnly) handle.pragma('query_only = ON');
  } catch (e) {
    handle.close();
    throw e;
  }
  db = handle;
}

/** Close the connection, if any, so a later open starts fresh. */
export function closeDatabase(): void {
  db?.close();
  db = null;
}

export function initDatabase(options: InitDatabaseOptions): void {
  if (db) return;

  db = new Database(options.dbPath);
  db.pragma(`journal_mode = ${options.journalMode ?? 'WAL'}`);
  db.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);

  db.exec(SCHEMA_SQL);

  // Migration: add message_id column to emails table for existing databases.
  // CREATE TABLE IF NOT EXISTS won't add columns to an existing table, so we
  // check the schema and ALTER if needed. Safe to run every launch.
  const cols = db.prepare("PRAGMA table_info(emails)").all() as { name: string }[];
  if (cols.length > 0 && !cols.some((c) => c.name === 'message_id')) {
    db.exec('ALTER TABLE emails ADD COLUMN message_id TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_emails_message_id ON emails(message_id)');

  // Migration: add sync_days to email_config (how far back to sync mail).
  const emailConfigCols = db.prepare('PRAGMA table_info(email_config)').all() as { name: string }[];
  if (emailConfigCols.length > 0 && !emailConfigCols.some((c) => c.name === 'sync_days')) {
    db.exec('ALTER TABLE email_config ADD COLUMN sync_days INTEGER NOT NULL DEFAULT 30');
  }

  // One-time cleanup: remove duplicate emails that were inserted before
  // Message-ID-based deduplication was introduced. For each group of duplicates
  // (same subject + sender + received_at), keep the oldest row (by id — UUIDs
  // are time-ordered via crypto.randomUUID v4 randomness, so we use MIN(id)
  // as a stable tiebreaker) and delete the rest.
  cleanupDuplicateEmails(db);

  // Migration: add file_content column to code_versions for existing databases.
  const codeVersionCols = db.prepare("PRAGMA table_info(code_versions)").all() as { name: string }[];
  if (codeVersionCols.length > 0 && !codeVersionCols.some((c) => c.name === 'file_content')) {
    db.exec('ALTER TABLE code_versions ADD COLUMN file_content TEXT');
  }

  // Migration: create latex_version_files so LaTeX versions carry a full
  // project file snapshot (existing databases predate the table).
  const latexVersionFileCols = db
    .prepare('PRAGMA table_info(latex_version_files)')
    .all() as { name: string }[];
  if (latexVersionFileCols.length === 0) {
    db.exec(
      `CREATE TABLE IF NOT EXISTS latex_version_files (
         id TEXT PRIMARY KEY,
         version_id TEXT NOT NULL REFERENCES latex_versions(id),
         path TEXT NOT NULL,
         content TEXT,
         is_binary INTEGER NOT NULL DEFAULT 0
       )`,
    );
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_latex_version_files_version ON latex_version_files(version_id)',
  );

  // Migration: add updated_at column to progress_nodes for existing databases.
  // NOTE: SQLite ALTER TABLE ADD COLUMN does not allow non-constant defaults
  // like datetime('now','localtime'), so we add the column as nullable, then
  // backfill existing rows, then enforce NOT NULL.
  const nodeCols = db.prepare("PRAGMA table_info(progress_nodes)").all() as { name: string }[];
  if (nodeCols.length > 0 && !nodeCols.some((c) => c.name === 'updated_at')) {
    db.exec("ALTER TABLE progress_nodes ADD COLUMN updated_at TEXT");
    db.exec("UPDATE progress_nodes SET updated_at = datetime('now', 'localtime') WHERE updated_at IS NULL");
  }

  // Migration: replace old-format progress nodes with the new 6-core-node default.
  // Detects two old formats:
  //   1. phase='submission' (very old, pre-10-phase refactor)
  //   2. Main path has pending nodes with phases beyond the 6 core phases
  //      (10-phase pre-seeded format — these should only be created dynamically)
  const CORE_PHASES = new Set([
    'ideation', 'coding', 'experiment', 'writing', 'pending_submit', 'submitted',
  ]);
  const DYNAMIC_PHASES = ['rejected', 'pending_revise', 'revised', 'accepted'];
  const staleProjects = db.prepare(
    `SELECT DISTINCT project_id FROM progress_nodes
     WHERE parent_branch_id IS NULL
       AND phase IN (${DYNAMIC_PHASES.map(() => '?').join(',')})
       AND status = 'pending'`,
  ).all(...DYNAMIC_PHASES) as { project_id: string }[];
  // Also check for 'submission' phase (very old format)
  const veryOldProjects = db.prepare(
    "SELECT DISTINCT project_id FROM progress_nodes WHERE phase = 'submission'",
  ).all() as { project_id: string }[];
  const projectsToMigrate = new Set([
    ...staleProjects.map((p) => p.project_id),
    ...veryOldProjects.map((p) => p.project_id),
  ]);
  if (projectsToMigrate.size > 0) {
    const newDefaultNodes = [
      { phase: 'ideation', label: '选题', order: 0 },
      { phase: 'coding', label: '编码', order: 1 },
      { phase: 'experiment', label: '实验', order: 2 },
      { phase: 'writing', label: '撰写', order: 3 },
      { phase: 'pending_submit', label: '待投稿', order: 4 },
      { phase: 'submitted', label: '已投稿', order: 5 },
    ];
    const insertNode = db.prepare(
      `INSERT INTO progress_nodes (id, project_id, phase, label, status, order_index) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const projectId of projectsToMigrate) {
      db.prepare('DELETE FROM progress_nodes WHERE project_id = ?').run(projectId);
      for (const node of newDefaultNodes) {
        insertNode.run(
          crypto.randomUUID(),
          projectId,
          node.phase,
          node.label,
          node.order === 0 ? 'in_progress' : 'pending',
          node.order,
        );
      }
      db.prepare('UPDATE projects SET phase = ? WHERE id = ?').run('ideation', projectId);
    }
  }

  // Migration (schema 1): experiments.updated_at, for conflict detection.
  const experimentCols = db.prepare('PRAGMA table_info(experiments)').all() as { name: string }[];
  if (experimentCols.length > 0 && !experimentCols.some((c) => c.name === 'updated_at')) {
    db.exec('ALTER TABLE experiments ADD COLUMN updated_at TEXT');
  }
  db.exec('UPDATE experiments SET updated_at = created_at WHERE updated_at IS NULL');

  // Migration (schema 1): experiment status becomes one of four values.
  migrateExperimentStatuses(db);

  // Migration (schema 2): change_log.batch_id groups the rows of one action for undo.
  const changeLogCols = db.prepare('PRAGMA table_info(change_log)').all() as { name: string }[];
  if (!changeLogCols.some((c) => c.name === 'batch_id')) {
    db.exec('ALTER TABLE change_log ADD COLUMN batch_id TEXT');
  }
  db.exec('UPDATE change_log SET batch_id = CAST(id AS TEXT) WHERE batch_id IS NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_change_log_batch ON change_log(batch_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_change_log_session ON change_log(session_id)');

  db.pragma(`user_version = ${SCHEMA_VERSION}`);
}

export function getDatabase(): Database.Database {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

// Remove duplicate emails inserted before Message-ID deduplication existed.
// Groups by (subject, sender, received_at) and keeps only one row per group.
// Uses MIN(id) as the survivor — a stable, deterministic tiebreaker. Idempotent.
function cleanupDuplicateEmails(database: Database.Database): void {
  database.exec(`
    DELETE FROM emails
    WHERE id NOT IN (
      SELECT MIN(id) FROM emails
      GROUP BY subject, sender, received_at
    )
  `);
}

// ============ Change log ============
// Writes to experiments and progress record the whole row before and after,
// with who made them. People and agents both go through here, so undo can tell
// whether a row changed again after the change being undone.

export const HUMAN_ACTOR: ChangeActor = { kind: 'human' };

// Rows logged inside one inBatch() call share a batch_id; nested calls join the
// outer batch, so applying an agent record and the change it makes are one batch.
let currentBatch: string | null = null;

export function inBatch<T>(fn: (batchId: string) => T): T {
  if (currentBatch) return fn(currentBatch);
  currentBatch = crypto.randomUUID();
  try {
    return fn(currentBatch);
  } finally {
    currentBatch = null;
  }
}

function logChange(
  actor: ChangeActor,
  entity: ChangeLogEntry['entity'],
  entityId: string,
  projectId: string | null,
  op: ChangeLogEntry['op'],
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
): number {
  const result = getDatabase()
    .prepare(
      `INSERT INTO change_log (actor_kind, actor_name, session_id, tool, entity, entity_id, project_id, op, before_json, after_json, batch_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      actor.kind,
      actor.name ?? null,
      actor.session_id ?? null,
      actor.tool ?? null,
      entity,
      entityId,
      projectId,
      op,
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
      currentBatch ?? crypto.randomUUID(),
    );
  return Number(result.lastInsertRowid);
}

/** Newest first. */
export function listChangeLog(projectId: string, limit = 100): ChangeLogEntry[] {
  return getDatabase()
    .prepare('SELECT * FROM change_log WHERE project_id = ? ORDER BY id DESC LIMIT ?')
    .all(projectId, limit) as ChangeLogEntry[];
}

/** Every change since the given change_log id, oldest first (for the app's watcher). */
export function listChangeLogSince(afterId: number, limit = 500): ChangeLogEntry[] {
  return getDatabase()
    .prepare('SELECT * FROM change_log WHERE id > ? ORDER BY id LIMIT ?')
    .all(afterId, limit) as ChangeLogEntry[];
}

export function maxChangeLogId(): number {
  const row = getDatabase().prepare('SELECT MAX(id) AS id FROM change_log').get() as { id: number | null };
  return row.id ?? 0;
}

/** Changes when another connection commits; cheap enough to poll. */
export function getDataVersion(): number {
  return getDatabase().pragma('data_version', { simple: true }) as number;
}

// ============ Agent access ============

/** Off unless the user turned it on in Settings. */
export function getAgentConfig(): AgentConfig {
  const row = getDatabase().prepare("SELECT * FROM agent_config WHERE id = 'default'").get() as
    | { allow_writes: number; updated_at: string }
    | undefined;
  return { allow_writes: row?.allow_writes === 1, updated_at: row?.updated_at ?? null };
}

export function setAgentWritesAllowed(allow: boolean): AgentConfig {
  getDatabase()
    .prepare(
      `INSERT INTO agent_config (id, allow_writes, updated_at) VALUES ('default', ?, datetime('now', 'localtime'))
       ON CONFLICT(id) DO UPDATE SET allow_writes = excluded.allow_writes, updated_at = excluded.updated_at`,
    )
    .run(allow ? 1 : 0);
  return getAgentConfig();
}

/**
 * Run fn with writes allowed on a connection opened with query_only (the MCP
 * server keeps reads on a read-only connection and lifts it only for a write).
 */
export function withWritable<T>(fn: () => T): T {
  const database = getDatabase();
  const wasQueryOnly = database.pragma('query_only', { simple: true }) === 1;
  if (wasQueryOnly) database.pragma('query_only = OFF');
  try {
    return fn();
  } finally {
    if (wasQueryOnly) database.pragma('query_only = ON');
  }
}

export interface AppliedRecord {
  op: string;
  entity_id: string | null;
  batch_id: string | null;
}

export function findAppliedRecord(recordId: string): AppliedRecord | null {
  return (
    (getDatabase()
      .prepare('SELECT op, entity_id, batch_id FROM inbox_applied WHERE record_id = ?')
      .get(recordId) as AppliedRecord | undefined) ?? null
  );
}

/** The batch of the newest change to a row, or null if it was never logged. */
export function latestChangeBatch(entity: ChangeLogEntry['entity'], entityId: string): string | null {
  const row = getDatabase()
    .prepare('SELECT batch_id FROM change_log WHERE entity = ? AND entity_id = ? ORDER BY id DESC LIMIT 1')
    .get(entity, entityId) as { batch_id: string } | undefined;
  return row?.batch_id ?? null;
}

export function markRecordApplied(recordId: string, op: string, entityId: string | null, batchId: string): void {
  getDatabase()
    .prepare('INSERT INTO inbox_applied (record_id, op, entity_id, batch_id) VALUES (?, ?, ?, ?)')
    .run(recordId, op, entityId, batchId);
}

// ============ Undo ============
// Undo writes each row's before back, newest change first, but only while the
// row still equals what the change left behind. If anyone changed it since, the
// whole undo is refused and nothing is written: it never overwrites later work.

const ENTITY_TABLES: Record<Exclude<ChangeLogEntry['entity'], 'latex_file'>, string> = {
  experiment: 'experiments',
  progress_node: 'progress_nodes',
  project: 'projects',
};

// ─── LaTeX files in the change log ───
// A file change is logged with the whole previous content (before_json) and
// the new content's hash (after_json). Undo writes the previous content back,
// but only while the file still has that hash. The files live on disk, so the
// process that undoes (the app) registers how to read and write them.

export interface LatexFileAccess {
  /** The file's text, or null if it does not exist. */
  read(projectId: string, path: string): string | null;
  /** Write text, or remove the file for null. */
  write(projectId: string, path: string, content: string | null): void;
}

let latexFiles: LatexFileAccess | null = null;

export function registerLatexFileAccess(access: LatexFileAccess | null): void {
  latexFiles = access;
}

export function contentHash(content: string | null): string | null {
  return content === null ? null : createHash('sha256').update(content, 'utf8').digest('hex');
}

/** Log a change to a LaTeX file made by `actor`. Call inside inBatch for one undoable action. */
export function logLatexFileChange(
  actor: ChangeActor,
  projectId: string,
  path: string,
  before: string | null,
  after: string | null,
): number {
  const op: ChangeLogEntry['op'] = before === null ? 'insert' : after === null ? 'delete' : 'update';
  return logChange(
    actor,
    'latex_file',
    path,
    projectId,
    op,
    { path, content: before, sha256: contentHash(before) },
    { path, sha256: contentHash(after), size: after === null ? null : Buffer.byteLength(after, 'utf8') },
  );
}

/** Files written back during one undo, so a later failure can put them back. */
let fileUndoJournal: { projectId: string; path: string; previous: string | null }[] | null = null;

function revertFileEntry(entry: ChangeLogEntry, actor: ChangeActor): void {
  if (!latexFiles) throw new Error('这里不能撤销论文文件的改动，请在 PaperPilot 里操作。');
  const projectId = entry.project_id ?? '';
  const before = entry.before_json ? (JSON.parse(entry.before_json) as { content: string | null }) : { content: null };
  const after = entry.after_json ? (JSON.parse(entry.after_json) as { sha256: string | null }) : { sha256: null };
  const current = latexFiles.read(projectId, entry.entity_id);
  if (contentHash(current) !== after.sha256) {
    throw new UndoConflictError('latex_file', entry.entity_id, entry.entity_id);
  }
  latexFiles.write(projectId, entry.entity_id, before.content);
  fileUndoJournal?.push({ projectId, path: entry.entity_id, previous: current });
  const undoId = logLatexFileChange(actor, projectId, entry.entity_id, current, before.content);
  getDatabase().prepare('UPDATE change_log SET reverted_by = ? WHERE id = ?').run(undoId, entry.id);
}

/** Raised when a row changed after the change being undone. */
export class UndoConflictError extends Error {
  constructor(
    readonly entity: ChangeLogEntry['entity'],
    readonly entityId: string,
    readonly label: string,
  ) {
    super(`「${label}」在这次改动之后又被改过，无法撤销。`);
    this.name = 'UndoConflictError';
  }
}

function rowLabel(entity: ChangeLogEntry['entity'], row: Record<string, unknown> | null): string {
  if (!row) return entity;
  if (entity === 'experiment') return String(row.name ?? '实验');
  if (entity === 'project') return String(row.title ?? '项目');
  const phase = String(row.phase ?? '');
  return String(row.label ?? PHASE_LABELS[phase as ProjectPhase] ?? phase);
}

function sameRow(current: Record<string, unknown>, expected: Record<string, unknown>): boolean {
  return Object.keys(expected).every((k) => JSON.stringify(current[k] ?? null) === JSON.stringify(expected[k] ?? null));
}

function revertEntry(entry: ChangeLogEntry, actor: ChangeActor): void {
  if (entry.entity === 'latex_file') return revertFileEntry(entry, actor);
  const database = getDatabase();
  const table = ENTITY_TABLES[entry.entity];
  const columns = new Set(
    (database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name),
  );
  const before = entry.before_json ? (JSON.parse(entry.before_json) as Record<string, unknown>) : null;
  const after = entry.after_json ? (JSON.parse(entry.after_json) as Record<string, unknown>) : null;
  const select = (): Record<string, unknown> | null =>
    (database.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(entry.entity_id) as Record<string, unknown>) ?? null;
  const current = select();

  const unchanged = after ? current !== null && sameRow(current, after) : current === null;
  if (!unchanged) throw new UndoConflictError(entry.entity, entry.entity_id, rowLabel(entry.entity, current ?? before));

  if (entry.op === 'insert') {
    database.prepare(`DELETE FROM ${table} WHERE id = ?`).run(entry.entity_id);
  } else if (before) {
    const keys = Object.keys(before).filter((k) => columns.has(k));
    if (entry.op === 'delete') {
      database
        .prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
        .run(...keys.map((k) => before[k] ?? null));
    } else {
      const sets = keys.filter((k) => k !== 'id');
      database
        .prepare(`UPDATE ${table} SET ${sets.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
        .run(...sets.map((k) => before[k] ?? null), entry.entity_id);
    }
  }
  const op: ChangeLogEntry['op'] = entry.op === 'insert' ? 'delete' : entry.op === 'delete' ? 'insert' : 'update';
  const undoId = logChange(actor, entry.entity, entry.entity_id, entry.project_id, op, current, select());
  database.prepare('UPDATE change_log SET reverted_by = ? WHERE id = ?').run(undoId, entry.id);
}

function revertBatches(batchIds: string[], actor: ChangeActor): number {
  fileUndoJournal = [];
  try {
    return revertBatchesInner(batchIds, actor);
  } catch (e) {
    // The database rolled back; put the files back the way they were too.
    for (const f of fileUndoJournal.reverse()) {
      try {
        latexFiles?.write(f.projectId, f.path, f.previous);
      } catch {
        // best effort
      }
    }
    throw e;
  } finally {
    fileUndoJournal = null;
  }
}

function revertBatchesInner(batchIds: string[], actor: ChangeActor): number {
  const database = getDatabase();
  const run = database.transaction(() =>
    inBatch(() => {
      let reverted = 0;
      for (const batchId of batchIds) {
        const entries = database
          .prepare('SELECT * FROM change_log WHERE batch_id = ? AND reverted_by IS NULL ORDER BY id DESC')
          .all(batchId) as ChangeLogEntry[];
        for (const entry of entries) {
          revertEntry(entry, actor);
          reverted++;
        }
      }
      return reverted;
    }),
  );
  return run.immediate();
}

/** Undo one action (all rows of its batch). Returns how many rows were restored. */
export function undoBatch(batchId: string, actor: ChangeActor = HUMAN_ACTOR): number {
  const reverted = revertBatches([batchId], actor);
  if (reverted === 0) throw new Error('这次改动已经撤销过了');
  return reverted;
}

/** Undo everything one agent session changed, newest first, all or nothing. */
export function undoSession(sessionId: string, actor: ChangeActor = HUMAN_ACTOR): number {
  const batches = getDatabase()
    .prepare(
      `SELECT batch_id FROM change_log WHERE session_id = ? AND reverted_by IS NULL
       GROUP BY batch_id ORDER BY MAX(id) DESC`,
    )
    .all(sessionId) as { batch_id: string }[];
  return revertBatches(
    batches.map((b) => b.batch_id),
    actor,
  );
}

// Statuses were free text before schema 1. Map each to one of the four values
// and keep the original words in the notes, so nothing is lost.
function migrateExperimentStatuses(database: Database.Database): void {
  const rows = database
    .prepare('SELECT id, status, notes FROM experiments')
    .all() as { id: string; status: string | null; notes: string | null }[];
  const update = database.prepare('UPDATE experiments SET status = ?, notes = ? WHERE id = ?');
  for (const row of rows) {
    if (isExperimentStatus(row.status)) continue;
    const original = (row.status ?? '').trim();
    const note = original ? `原状态：${original}` : null;
    const notes = note ? (row.notes ? `${row.notes}\n\n${note}` : note) : row.notes;
    update.run(normalizeExperimentStatus(row.status), notes, row.id);
  }
}

// ============ Projects ============
// The progress graph is the source of truth for a project's phase: the
// in-progress node wins over the stored column, which is only a fallback
// (e.g. after the flow has ended and no node is in progress). Branch nodes
// are preferred, since a branch only exists once the main path has ended.
const PROJECT_SELECT = `SELECT p.*, COALESCE(
  (SELECT n.phase FROM progress_nodes n
    WHERE n.project_id = p.id AND n.status = 'in_progress'
    ORDER BY n.parent_branch_id IS NULL, n.order_index DESC LIMIT 1),
  p.phase) AS phase
FROM projects p`;

export function listProjects(): Project[] {
  const db = getDatabase();
  const rows = db.prepare(`${PROJECT_SELECT} WHERE p.status = ? ORDER BY p.updated_at DESC`).all(
    'active',
  );
  return (rows as Record<string, unknown>[]).map(mapProject);
}

export function getProject(id: string): Project | null {
  const db = getDatabase();
  const row = db.prepare(`${PROJECT_SELECT} WHERE p.id = ?`).get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? mapProject(row) : null;
}

export function createProject(input: CreateProjectInput): Project {
  const db = getDatabase();
  const id = crypto.randomUUID();
  const tags = JSON.stringify(input.tags ?? []);
  db.prepare(
    `INSERT INTO projects (id, title, description, target_venue, tags) VALUES (?, ?, ?, ?, ?)`,
  ).run(id, input.title, input.description ?? null, input.target_venue ?? null, tags);

  // Create default progress nodes — 6 core path phases only.
  // Post-submission phases (rejected, pending_revise, revised, accepted) are
  // created dynamically by user actions in the progress graph.
  const defaultNodes = [
    { phase: 'ideation', label: '选题', order: 0 },
    { phase: 'coding', label: '编码', order: 1 },
    { phase: 'experiment', label: '实验', order: 2 },
    { phase: 'writing', label: '撰写', order: 3 },
    { phase: 'pending_submit', label: '待投稿', order: 4 },
    { phase: 'submitted', label: '已投稿', order: 5 },
  ];
  const insertNode = db.prepare(
    `INSERT INTO progress_nodes (id, project_id, phase, label, status, order_index) VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const node of defaultNodes) {
    insertNode.run(
      crypto.randomUUID(),
      id,
      node.phase,
      node.label,
      node.order === 0 ? 'in_progress' : 'pending',
      node.order,
    );
  }

  return getProject(id)!;
}

export function updateProject(id: string, input: Partial<Project>): Project {
  const db = getDatabase();
  const fields: string[] = [];
  const values: unknown[] = [];

  if (input.title !== undefined) {
    fields.push('title = ?');
    values.push(input.title);
  }
  if (input.description !== undefined) {
    fields.push('description = ?');
    values.push(input.description);
  }
  if (input.target_venue !== undefined) {
    fields.push('target_venue = ?');
    values.push(input.target_venue);
  }
  if (input.tags !== undefined) {
    fields.push('tags = ?');
    values.push(JSON.stringify(input.tags));
  }
  if (input.phase !== undefined) {
    fields.push('phase = ?');
    values.push(input.phase);
  }
  if (input.status !== undefined) {
    fields.push('status = ?');
    values.push(input.status);
  }

  fields.push("updated_at = datetime('now', 'localtime')");
  values.push(id);

  db.prepare(`UPDATE projects SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  return getProject(id)!;
}

export function deleteProject(id: string): void {
  const db = getDatabase();
  // Delete child records first to avoid FOREIGN KEY constraint failures
  const deleteChildren = db.transaction(() => {
    db.prepare('DELETE FROM emails WHERE project_id = ?').run(id);
    db.prepare(
      'DELETE FROM latex_version_files WHERE version_id IN (SELECT id FROM latex_versions WHERE project_id = ?)',
    ).run(id);
    db.prepare('DELETE FROM latex_versions WHERE project_id = ?').run(id);
    db.prepare('DELETE FROM experiments WHERE project_id = ?').run(id);
    db.prepare('DELETE FROM code_versions WHERE project_id = ?').run(id);
    db.prepare('DELETE FROM progress_nodes WHERE project_id = ?').run(id);
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  });
  deleteChildren();
}

export function archiveProject(id: string): void {
  const db = getDatabase();
  db.prepare("UPDATE projects SET status = 'archived', updated_at = datetime('now', 'localtime') WHERE id = ?").run(
    id,
  );
}

export function listArchivedProjects(): Project[] {
  const db = getDatabase();
  const rows = db.prepare(`${PROJECT_SELECT} WHERE p.status = ? ORDER BY p.updated_at DESC`).all(
    'archived',
  );
  return (rows as Record<string, unknown>[]).map(mapProject);
}

export function restoreProject(id: string): void {
  const db = getDatabase();
  db.prepare("UPDATE projects SET status = 'active', updated_at = datetime('now', 'localtime') WHERE id = ?").run(
    id,
  );
}

// ============ Progress Nodes ============
function mapProgressNode(row: Record<string, unknown>): ProgressNode {
  return {
    id: row.id as string,
    project_id: row.project_id as string,
    phase: row.phase as ProgressNode['phase'],
    label: row.label as string,
    status: row.status as ProgressNode['status'],
    order_index: row.order_index as number,
    parent_branch_id: (row.parent_branch_id as string) ?? null,
    created_at: row.created_at as string,
    updated_at: (row.updated_at as string) ?? row.created_at as string,
  };
}

export function listProgressNodes(projectId: string): ProgressNode[] {
  const db = getDatabase();
  const rows = db
    .prepare('SELECT * FROM progress_nodes WHERE project_id = ? ORDER BY parent_branch_id IS NULL DESC, parent_branch_id ASC, order_index ASC')
    .all(projectId) as Record<string, unknown>[];
  return rows.map(mapProgressNode);
}

export function createProgressNode(input: CreateProgressNodeInput): ProgressNode {
  const db = getDatabase();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO progress_nodes (id, project_id, phase, label, status, order_index, parent_branch_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.project_id,
    input.phase,
    input.label,
    input.status ?? 'pending',
    input.order_index,
    input.parent_branch_id ?? null,
  );
  const row = db.prepare('SELECT * FROM progress_nodes WHERE id = ?').get(id) as Record<string, unknown>;
  return mapProgressNode(row);
}

export function deleteProgressNode(id: string): void {
  const db = getDatabase();
  // Delete the node and its branch children
  db.prepare('DELETE FROM progress_nodes WHERE id = ? OR parent_branch_id = ?').run(id, id);
}

export function updateProgressNode(id: string, input: Partial<ProgressNode>): ProgressNode {
  const db = getDatabase();
  const fields: string[] = [];
  const values: unknown[] = [];

  if (input.status !== undefined) {
    fields.push('status = ?');
    values.push(input.status);
  }
  if (input.label !== undefined) {
    fields.push('label = ?');
    values.push(input.label);
  }
  if (input.phase !== undefined) {
    fields.push('phase = ?');
    values.push(input.phase);
  }
  if (input.order_index !== undefined) {
    fields.push('order_index = ?');
    values.push(input.order_index);
  }

  if (fields.length === 0) {
    const row = db.prepare('SELECT * FROM progress_nodes WHERE id = ?').get(id) as Record<string, unknown>;
    return mapProgressNode(row);
  }

  fields.push("updated_at = datetime('now', 'localtime')");
  values.push(id);
  db.prepare(`UPDATE progress_nodes SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  const row = db.prepare('SELECT * FROM progress_nodes WHERE id = ?').get(id) as Record<string, unknown>;
  return mapProgressNode(row);
}

// ============ Progress Flow ============
// Flow actions read the graph and apply the shared plan (shared/progressFlow.ts)
// in one IMMEDIATE transaction: the node changes and the project's stored phase
// land together or not at all, whoever calls them (the UI today, an agent later).

function applyProgressPlan(projectId: string, plan: ProgressPlan, actor: ChangeActor): void {
  const db = getDatabase();
  const selectNode = db.prepare('SELECT * FROM progress_nodes WHERE id = ? AND project_id = ?');
  const setStatus = db.prepare(
    "UPDATE progress_nodes SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ? AND project_id = ?",
  );
  const insert = db.prepare(
    `INSERT INTO progress_nodes (id, project_id, phase, label, status, order_index, parent_branch_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
  );
  const node = (id: string): Record<string, unknown> | undefined =>
    selectNode.get(id, projectId) as Record<string, unknown> | undefined;

  for (const m of plan.mutations) {
    if (m.kind === 'setStatus') {
      const before = node(m.id);
      if (!before) continue;
      setStatus.run(m.status, m.id, projectId);
      logChange(actor, 'progress_node', m.id, projectId, 'update', before, node(m.id));
    } else if (m.kind === 'delete') {
      // The node and its branch children, each logged so undo can restore them.
      const doomed = db
        .prepare('SELECT * FROM progress_nodes WHERE project_id = ? AND (id = ? OR parent_branch_id = ?)')
        .all(projectId, m.id, m.id) as Record<string, unknown>[];
      for (const row of doomed) {
        db.prepare('DELETE FROM progress_nodes WHERE id = ?').run(row.id);
        logChange(actor, 'progress_node', row.id as string, projectId, 'delete', row, null);
      }
    } else {
      const id = crypto.randomUUID();
      insert.run(
        id,
        projectId,
        m.input.phase,
        m.input.label,
        m.input.status ?? 'pending',
        m.input.order_index,
        m.input.parent_branch_id ?? null,
      );
      logChange(actor, 'progress_node', id, projectId, 'insert', null, node(id));
    }
  }
  if (plan.projectPhase) {
    const selectProject = db.prepare('SELECT * FROM projects WHERE id = ?');
    const before = selectProject.get(projectId) as Record<string, unknown>;
    db.prepare(
      "UPDATE projects SET phase = ?, updated_at = datetime('now', 'localtime') WHERE id = ?",
    ).run(plan.projectPhase, projectId);
    const after = selectProject.get(projectId) as Record<string, unknown>;
    logChange(actor, 'project', projectId, projectId, 'update', before, after);
  }
}

function runProgressAction(
  projectId: string,
  makePlan: (nodes: ProgressNode[]) => ProgressPlan,
  actor: ChangeActor,
): ProgressFlowResult {
  const db = getDatabase();
  const run = db.transaction(() =>
    inBatch(() => {
      if (!getProject(projectId)) throw new Error('项目不存在');
      applyProgressPlan(projectId, makePlan(listProgressNodes(projectId)), actor);
    }),
  );
  run.immediate();
  return { nodes: listProgressNodes(projectId), project: getProject(projectId)! };
}

export function advanceProgress(
  projectId: string,
  targetPhase: ProjectPhase,
  actor: ChangeActor = HUMAN_ACTOR,
): ProgressFlowResult {
  return runProgressAction(projectId, (nodes) => planAdvance(nodes, projectId, targetPhase), actor);
}

export function createProgressBranch(
  projectId: string,
  label: string,
  startPhase: ProjectPhase,
  actor: ChangeActor = HUMAN_ACTOR,
): ProgressFlowResult {
  return runProgressAction(
    projectId,
    (nodes) => planBranch(nodes, projectId, label, startPhase),
    actor,
  );
}

export function goBackProgress(projectId: string, actor: ChangeActor = HUMAN_ACTOR): ProgressFlowResult {
  return runProgressAction(projectId, planGoBack, actor);
}

export function endProgressFlow(projectId: string, actor: ChangeActor = HUMAN_ACTOR): ProgressFlowResult {
  return runProgressAction(projectId, planEndFlow, actor);
}

// ============ Code Versions ============
export function listCodeVersions(projectId: string): CodeVersion[] {
  const db = getDatabase();
  const rows = db
    .prepare('SELECT * FROM code_versions WHERE project_id = ? ORDER BY timestamp DESC')
    .all(projectId) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: row.id as string,
    project_id: row.project_id as string,
    version_label: row.version_label as string,
    ai_summary: (row.ai_summary as string) ?? null,
    timestamp: row.timestamp as string,
    git_commit_hash: (row.git_commit_hash as string) ?? null,
    diff_text: (row.diff_text as string) ?? null,
    tags: parseJsonArray(row.tags as string),
    file_content: (row.file_content as string) ?? null,
  }));
}

export function createCodeVersion(input: Partial<CodeVersion>): CodeVersion {
  const db = getDatabase();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO code_versions (id, project_id, version_label, ai_summary, git_commit_hash, diff_text, tags, file_content)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.project_id,
    input.version_label,
    input.ai_summary ?? null,
    input.git_commit_hash ?? null,
    input.diff_text ?? null,
    input.tags ? JSON.stringify(input.tags) : null,
    input.file_content ?? null,
  );
  const row = db.prepare('SELECT * FROM code_versions WHERE id = ?').get(id) as Record<string, unknown>;
  return {
    id: row.id as string,
    project_id: row.project_id as string,
    version_label: row.version_label as string,
    ai_summary: (row.ai_summary as string) ?? null,
    timestamp: row.timestamp as string,
    git_commit_hash: (row.git_commit_hash as string) ?? null,
    diff_text: (row.diff_text as string) ?? null,
    tags: parseJsonArray(row.tags as string),
    file_content: (row.file_content as string) ?? null,
  };
}

// Persist a partial update to a code version row. Used by the Code Manager
// to save AI summaries that are regenerated after the version was first created.
export function updateCodeVersion(id: string, input: Partial<CodeVersion>): CodeVersion {
  const db = getDatabase();
  const fields: string[] = [];
  const values: unknown[] = [];

  if (input.version_label !== undefined) {
    fields.push('version_label = ?');
    values.push(input.version_label);
  }
  if (input.ai_summary !== undefined) {
    fields.push('ai_summary = ?');
    values.push(input.ai_summary);
  }
  if (input.git_commit_hash !== undefined) {
    fields.push('git_commit_hash = ?');
    values.push(input.git_commit_hash);
  }
  if (input.diff_text !== undefined) {
    fields.push('diff_text = ?');
    values.push(input.diff_text);
  }
  if (input.tags !== undefined) {
    fields.push('tags = ?');
    values.push(input.tags ? JSON.stringify(input.tags) : null);
  }
  if (input.file_content !== undefined) {
    fields.push('file_content = ?');
    values.push(input.file_content);
  }

  if (fields.length === 0) {
    const row = db.prepare('SELECT * FROM code_versions WHERE id = ?').get(id) as Record<string, unknown>;
    return {
      id: row.id as string,
      project_id: row.project_id as string,
      version_label: row.version_label as string,
      ai_summary: (row.ai_summary as string) ?? null,
      timestamp: row.timestamp as string,
      git_commit_hash: (row.git_commit_hash as string) ?? null,
      diff_text: (row.diff_text as string) ?? null,
      tags: parseJsonArray(row.tags as string),
      file_content: (row.file_content as string) ?? null,
    };
  }

  values.push(id);
  db.prepare(`UPDATE code_versions SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  const row = db.prepare('SELECT * FROM code_versions WHERE id = ?').get(id) as Record<string, unknown>;
  return {
    id: row.id as string,
    project_id: row.project_id as string,
    version_label: row.version_label as string,
    ai_summary: (row.ai_summary as string) ?? null,
    timestamp: row.timestamp as string,
    git_commit_hash: (row.git_commit_hash as string) ?? null,
    diff_text: (row.diff_text as string) ?? null,
    tags: parseJsonArray(row.tags as string),
    file_content: (row.file_content as string) ?? null,
  };
}

export function deleteCodeVersion(id: string): void {
  const db = getDatabase();
  db.prepare('DELETE FROM code_versions WHERE id = ?').run(id);
}

// ============ Experiments ============
function mapExperiment(row: Record<string, unknown>): Experiment {
  return {
    id: row.id as string,
    project_id: row.project_id as string,
    name: row.name as string,
    experiment_type: row.experiment_type as Experiment['experiment_type'],
    dataset: (row.dataset as string) ?? null,
    model: (row.model as string) ?? null,
    hyperparameters: parseJsonObject(row.hyperparameters as string),
    metrics: parseJsonObject(row.metrics as string),
    notes: (row.notes as string) ?? null,
    status: normalizeExperimentStatus(row.status as string),
    created_at: row.created_at as string,
    updated_at: ((row.updated_at as string) ?? row.created_at) as string,
  };
}

// experiments.updated_at is the version agents pass back as expected_updated_at,
// so it has millisecond precision and every write moves it strictly forward,
// even two writes in the same millisecond. Local time, like the other columns.
function localStamp(t: number): string {
  const d = new Date(t);
  const p = (n: number, w = 2): string => String(n).padStart(w, '0');
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
  );
}

function nextStamp(previous?: unknown): string {
  let t = Date.now();
  if (typeof previous === 'string') {
    const prev = Date.parse(previous.replace(' ', 'T'));
    if (!Number.isNaN(prev) && prev >= t) t = prev + 1;
  }
  return localStamp(t);
}

function selectExperimentRow(id: string): Record<string, unknown> | undefined {
  return getDatabase().prepare('SELECT * FROM experiments WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
}

function assertExperimentStatus(status: unknown): void {
  if (status !== undefined && !isExperimentStatus(status)) {
    throw new Error(`实验状态只能是：${EXPERIMENT_STATUSES.join('、')}`);
  }
}

export function listExperiments(projectId: string): Experiment[] {
  const db = getDatabase();
  const rows = db
    .prepare('SELECT * FROM experiments WHERE project_id = ? ORDER BY created_at DESC')
    .all(projectId) as Record<string, unknown>[];
  return rows.map(mapExperiment);
}

export function getExperiment(id: string): Experiment | null {
  const row = selectExperimentRow(id);
  return row ? mapExperiment(row) : null;
}

export function createExperiment(
  input: Partial<Experiment>,
  actor: ChangeActor = HUMAN_ACTOR,
): Experiment {
  assertExperimentStatus(input.status);
  const db = getDatabase();
  const id = input.id ?? crypto.randomUUID();
  const run = db.transaction(() =>
    inBatch(() => {
      db.prepare(
        `INSERT INTO experiments (id, project_id, name, experiment_type, dataset, model, hyperparameters, metrics, notes, status, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.project_id,
        input.name,
        input.experiment_type,
        input.dataset ?? null,
        input.model ?? null,
        input.hyperparameters ? JSON.stringify(input.hyperparameters) : null,
        input.metrics ? JSON.stringify(input.metrics) : null,
        input.notes ?? null,
        input.status ?? 'running',
        nextStamp(),
      );
      const after = selectExperimentRow(id)!;
      logChange(actor, 'experiment', id, after.project_id as string, 'insert', null, after);
      return after;
    }),
  );
  return mapExperiment(run.immediate());
}

export function updateExperiment(
  id: string,
  input: Partial<Experiment>,
  actor: ChangeActor = HUMAN_ACTOR,
): Experiment {
  assertExperimentStatus(input.status);
  const db = getDatabase();
  const fields: string[] = [];
  const values: unknown[] = [];

  if (input.name !== undefined) {
    fields.push('name = ?');
    values.push(input.name);
  }
  if (input.experiment_type !== undefined) {
    fields.push('experiment_type = ?');
    values.push(input.experiment_type);
  }
  if (input.dataset !== undefined) {
    fields.push('dataset = ?');
    values.push(input.dataset);
  }
  if (input.model !== undefined) {
    fields.push('model = ?');
    values.push(input.model);
  }
  if (input.hyperparameters !== undefined) {
    fields.push('hyperparameters = ?');
    values.push(input.hyperparameters ? JSON.stringify(input.hyperparameters) : null);
  }
  if (input.metrics !== undefined) {
    fields.push('metrics = ?');
    values.push(input.metrics ? JSON.stringify(input.metrics) : null);
  }
  if (input.notes !== undefined) {
    fields.push('notes = ?');
    values.push(input.notes);
  }
  if (input.status !== undefined) {
    fields.push('status = ?');
    values.push(input.status);
  }

  const run = db.transaction(() =>
    inBatch(() => {
      const before = selectExperimentRow(id);
      if (!before) throw new Error('实验不存在');
      if (fields.length === 0) return before;
      fields.push('updated_at = ?');
      db.prepare(`UPDATE experiments SET ${fields.join(', ')} WHERE id = ?`).run(
        ...values,
        nextStamp(before.updated_at),
        id,
      );
      const after = selectExperimentRow(id)!;
      logChange(actor, 'experiment', id, before.project_id as string, 'update', before, after);
      return after;
    }),
  );
  return mapExperiment(run.immediate());
}

export function deleteExperiment(id: string, actor: ChangeActor = HUMAN_ACTOR): void {
  const db = getDatabase();
  const run = db.transaction(() =>
    inBatch(() => {
      const before = selectExperimentRow(id);
      if (!before) return;
      db.prepare('DELETE FROM experiments WHERE id = ?').run(id);
      logChange(actor, 'experiment', id, before.project_id as string, 'delete', before, null);
    }),
  );
  run.immediate();
}

// ============ LaTeX Versions ============
function mapLatexVersion(row: Record<string, unknown>): LatexVersion {
  return {
    id: row.id as string,
    project_id: row.project_id as string,
    version_label: row.version_label as string,
    ai_summary: (row.ai_summary as string) ?? null,
    timestamp: row.timestamp as string,
    git_commit_hash: (row.git_commit_hash as string) ?? null,
  };
}

export function listLatexVersions(projectId: string): LatexVersion[] {
  const db = getDatabase();
  const rows = db
    .prepare('SELECT * FROM latex_versions WHERE project_id = ? ORDER BY timestamp DESC')
    .all(projectId) as Record<string, unknown>[];
  return rows.map(mapLatexVersion);
}

// Create a version together with its full project file snapshot. Version row
// and snapshot rows are written in one transaction so a version never exists
// without the files it was recorded from.
export function createLatexVersion(
  input: Partial<LatexVersion> & { files?: LatexVersionFileInput[] },
): LatexVersion {
  const db = getDatabase();
  const id = crypto.randomUUID();
  const files = input.files ?? [];
  const insertVersion = db.prepare(
    `INSERT INTO latex_versions (id, project_id, version_label, ai_summary, git_commit_hash)
     VALUES (?, ?, ?, ?, ?)`,
  );
  const insertFile = db.prepare(
    `INSERT INTO latex_version_files (id, version_id, path, content, is_binary)
     VALUES (?, ?, ?, ?, ?)`,
  );
  const create = db.transaction(() => {
    insertVersion.run(
      id,
      input.project_id,
      input.version_label,
      input.ai_summary ?? null,
      input.git_commit_hash ?? null,
    );
    for (const file of files) {
      insertFile.run(
        crypto.randomUUID(),
        id,
        file.path,
        file.content ?? null,
        file.is_binary ? 1 : 0,
      );
    }
  });
  create();
  const row = db.prepare('SELECT * FROM latex_versions WHERE id = ?').get(id) as Record<string, unknown>;
  return mapLatexVersion(row);
}

// All files captured by a version snapshot, ordered by path.
export function listLatexVersionFiles(versionId: string): LatexVersionFile[] {
  const db = getDatabase();
  const rows = db
    .prepare('SELECT * FROM latex_version_files WHERE version_id = ? ORDER BY path ASC')
    .all(versionId) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: row.id as string,
    version_id: row.version_id as string,
    path: row.path as string,
    content: (row.content as string) ?? null,
    is_binary: row.is_binary === 1,
  }));
}

export function deleteLatexVersion(id: string): void {
  const db = getDatabase();
  const remove = db.transaction(() => {
    db.prepare('DELETE FROM latex_version_files WHERE version_id = ?').run(id);
    db.prepare('DELETE FROM latex_versions WHERE id = ?').run(id);
  });
  remove();
}

// ============ Emails ============

// Maps a DB row to an Email object — shared by all email read functions.
function mapEmail(row: Record<string, unknown>): Email {
  return {
    id: row.id as string,
    project_id: row.project_id as string,
    subject: row.subject as string,
    sender: row.sender as string,
    received_at: row.received_at as string,
    email_type: (row.email_type as Email['email_type']) ?? null,
    ai_summary: (row.ai_summary as string) ?? null,
    is_read: row.is_read as number,
    is_important: row.is_important as number,
    raw_content: (row.raw_content as string) ?? null,
    message_id: (row.message_id as string) ?? null,
  };
}

export function insertEmail(email: Partial<Email>): Email {
  const db = getDatabase();
  const id = email.id ?? crypto.randomUUID();
  db.prepare(
    `INSERT OR REPLACE INTO emails
      (id, project_id, subject, sender, received_at, email_type, ai_summary, is_read, is_important, raw_content, message_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    email.project_id,
    email.subject ?? '(no subject)',
    email.sender ?? 'unknown',
    email.received_at ?? new Date().toISOString(),
    email.email_type ?? null,
    email.ai_summary ?? null,
    email.is_read ?? 0,
    email.is_important ?? 0,
    email.raw_content ?? null,
    email.message_id ?? null,
  );
  return getEmailById(id)!;
}

export function getEmailById(id: string): Email | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM emails WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return mapEmail(row);
}

// Find an existing email by its RFC 822 Message-ID header — the most reliable
// natural key for deduplication. IMAP polling returns the same message each
// time; without this check the same email gets re-inserted with a fresh UUID.
export function findEmailByMessageId(projectId: string, messageId: string): Email | null {
  const db = getDatabase();
  const row = db
    .prepare(
      'SELECT * FROM emails WHERE project_id = ? AND message_id = ? LIMIT 1',
    )
    .get(projectId, messageId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return mapEmail(row);
}

// Find an existing email by its natural key (project_id + subject + sender + received_at).
// Used as a fallback deduplication when Message-ID is unavailable.
export function findEmailByNaturalKey(
  projectId: string,
  subject: string,
  sender: string,
  receivedAt: string,
): Email | null {
  const db = getDatabase();
  const row = db
    .prepare(
      'SELECT * FROM emails WHERE project_id = ? AND subject = ? AND sender = ? AND received_at = ? LIMIT 1',
    )
    .get(projectId, subject, sender, receivedAt) as Record<string, unknown> | undefined;
  if (!row) return null;
  return mapEmail(row);
}

export function listEmails(projectId: string): Email[] {
  const db = getDatabase();
  const rows = db
    .prepare('SELECT * FROM emails WHERE project_id = ? ORDER BY received_at DESC')
    .all(projectId) as Record<string, unknown>[];
  return rows.map(mapEmail);
}

export function updateEmail(id: string, input: Partial<Email>): Email {
  const db = getDatabase();
  const fields: string[] = [];
  const values: unknown[] = [];

  if (input.email_type !== undefined) {
    fields.push('email_type = ?');
    values.push(input.email_type);
  }
  if (input.ai_summary !== undefined) {
    fields.push('ai_summary = ?');
    values.push(input.ai_summary);
  }
  if (input.is_read !== undefined) {
    fields.push('is_read = ?');
    values.push(input.is_read);
  }
  if (input.is_important !== undefined) {
    fields.push('is_important = ?');
    values.push(input.is_important);
  }
  if (input.message_id !== undefined) {
    fields.push('message_id = ?');
    values.push(input.message_id);
  }

  if (fields.length === 0) {
    const row = db.prepare('SELECT * FROM emails WHERE id = ?').get(id) as Record<string, unknown>;
    return mapEmail(row);
  }

  values.push(id);
  db.prepare(`UPDATE emails SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  const row = db.prepare('SELECT * FROM emails WHERE id = ?').get(id) as Record<string, unknown>;
  return mapEmail(row);
}

export function deleteEmail(id: string): void {
  const db = getDatabase();
  db.prepare('DELETE FROM emails WHERE id = ?').run(id);
}
