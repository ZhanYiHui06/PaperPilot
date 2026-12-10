import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import {
  cleanupTempDirs,
  columnNames,
  createTempUserDataDir,
  dbFilePath,
  importConfig,
  initTestDb,
  type DbHandle,
  type DbModule,
} from './helpers';

vi.mock('electron', () => ({
  app: {
    getPath: (name: string): string => {
      const dir = process.env.PAPER_TEST_USERDATA;
      if (!dir) throw new Error(`app.getPath('${name}') called before PAPER_TEST_USERDATA was set`);
      return dir;
    },
    getName: () => 'paperpilot',
    getVersion: () => '0.0.0-test',
    isPackaged: false,
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (plain: string) => Buffer.from(plain, 'utf-8'),
    decryptString: (cipher: Buffer) => cipher.toString('utf-8'),
  },
  ipcMain: { handle: () => undefined, on: () => undefined, removeHandler: () => undefined },
}));

const CORE_PHASES = ['ideation', 'coding', 'experiment', 'writing', 'pending_submit', 'submitted'];

// A database as it looked before message_id / sync_days / file_content /
// progress_nodes.updated_at existed.
const OLD_SCHEMA = `
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  target_venue TEXT,
  tags TEXT DEFAULT '[]',
  phase TEXT NOT NULL DEFAULT 'ideation',
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE progress_nodes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  phase TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  order_index INTEGER NOT NULL,
  parent_branch_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE code_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  version_label TEXT NOT NULL,
  ai_summary TEXT,
  timestamp TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  git_commit_hash TEXT,
  diff_text TEXT,
  tags TEXT
);

CREATE TABLE emails (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  subject TEXT NOT NULL,
  sender TEXT NOT NULL,
  received_at TEXT NOT NULL,
  email_type TEXT,
  ai_summary TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  is_important INTEGER NOT NULL DEFAULT 0,
  raw_content TEXT
);

CREATE TABLE email_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  host TEXT NOT NULL,
  port INTEGER NOT NULL DEFAULT 993,
  username TEXT NOT NULL,
  password TEXT NOT NULL,
  ssl INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
`;

function createOldDatabase(userDataDir: string, seed: (db: DbHandle) => void): void {
  const database = new Database(dbFilePath(userDataDir));
  database.exec(OLD_SCHEMA);
  seed(database);
  database.close();
}

function insertProject(db: DbHandle, id: string, phase = 'ideation'): void {
  db.prepare('INSERT INTO projects (id, title, phase) VALUES (?, ?, ?)').run(id, `Project ${id}`, phase);
}

function insertNode(
  db: DbHandle,
  row: {
    id: string;
    project_id: string;
    phase: string;
    status?: string;
    order_index: number;
    parent_branch_id?: string | null;
  },
): void {
  db.prepare(
    `INSERT INTO progress_nodes (id, project_id, phase, label, status, order_index, parent_branch_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.project_id,
    row.phase,
    row.phase,
    row.status ?? 'pending',
    row.order_index,
    row.parent_branch_id ?? null,
  );
}

function insertEmail(
  db: DbHandle,
  row: { id: string; project_id: string; subject: string; sender: string; received_at: string },
): void {
  db.prepare(
    'INSERT INTO emails (id, project_id, subject, sender, received_at) VALUES (?, ?, ?, ?, ?)',
  ).run(row.id, row.project_id, row.subject, row.sender, row.received_at);
}

let dbModule: DbModule | null = null;

afterEach(() => {
  dbModule?.getDatabase().close();
  dbModule = null;
  cleanupTempDirs();
});

describe('initDatabase column migrations', () => {
  it('adds message_id, sync_days, file_content and progress_nodes.updated_at to an old-schema database', async () => {
    const userDataDir = createTempUserDataDir();
    createOldDatabase(userDataDir, (db) => {
      insertProject(db, 'p1', 'writing');
      insertNode(db, { id: 'n1', project_id: 'p1', phase: 'ideation', status: 'done', order_index: 0 });
      insertEmail(db, {
        id: 'e1',
        project_id: 'p1',
        subject: 'Decision on submission',
        sender: 'chair@conf.org',
        received_at: '2026-01-01T00:00:00.000Z',
      });
      db.prepare("INSERT INTO code_versions (id, project_id, version_label) VALUES ('cv1', 'p1', 'v1')").run();
      db.prepare(
        `INSERT INTO email_config (id, host, port, username, password, ssl)
         VALUES ('default', 'imap.example.com', 993, 'me@example.com', 'secret', 1)`,
      ).run();
    });

    dbModule = await initTestDb(userDataDir);
    const database = dbModule.getDatabase();

    expect(columnNames(database, 'emails')).toContain('message_id');
    expect(columnNames(database, 'email_config')).toContain('sync_days');
    expect(columnNames(database, 'code_versions')).toContain('file_content');
    expect(columnNames(database, 'progress_nodes')).toContain('updated_at');

    // existing rows survive; the new columns get their migration defaults
    const email = database.prepare('SELECT * FROM emails WHERE id = ?').get('e1') as Record<string, unknown>;
    expect(email.subject).toBe('Decision on submission');
    expect(email.message_id).toBeNull();

    const node = database.prepare('SELECT * FROM progress_nodes WHERE id = ?').get('n1') as Record<string, unknown>;
    expect(node.status).toBe('done');
    expect(node.updated_at).toBeTruthy();

    const config = database
      .prepare("SELECT * FROM email_config WHERE id = 'default'")
      .get() as Record<string, unknown>;
    expect(config.sync_days).toBe(30);
    expect((await importConfig()).getEmailConfig()?.sync_days).toBe(30);

    const index = database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_emails_message_id'")
      .get();
    expect(index).toBeTruthy();

    // and the migrated tables accept the new columns
    const saved = dbModule.insertEmail({
      project_id: 'p1',
      subject: 'Reviewer comments',
      sender: 'reviewer@conf.org',
      received_at: '2026-02-01T00:00:00.000Z',
      message_id: '<new@conf.org>',
    });
    expect(saved.message_id).toBe('<new@conf.org>');
    expect(dbModule.findEmailByMessageId('p1', '<new@conf.org>')?.id).toBe(saved.id);

    const version = dbModule.createCodeVersion({
      project_id: 'p1',
      version_label: 'v2',
      file_content: 'print(1)',
    });
    expect(version.file_content).toBe('print(1)');
  });

  it('creates a fully migrated database on first launch', async () => {
    const userDataDir = createTempUserDataDir();

    dbModule = await initTestDb(userDataDir);
    const database = dbModule.getDatabase();

    expect(columnNames(database, 'emails')).toContain('message_id');
    expect(columnNames(database, 'email_config')).toContain('sync_days');
    expect(columnNames(database, 'code_versions')).toContain('file_content');
    expect(columnNames(database, 'progress_nodes')).toContain('updated_at');
  });
});

describe('initDatabase progress-node format migration', () => {
  it('replaces very old submission-phase nodes with the 6 core nodes', async () => {
    const userDataDir = createTempUserDataDir();
    createOldDatabase(userDataDir, (db) => {
      insertProject(db, 'p-old', 'submission');
      insertNode(db, { id: 'o1', project_id: 'p-old', phase: 'submission', status: 'in_progress', order_index: 0 });
      insertNode(db, { id: 'o2', project_id: 'p-old', phase: 'submission', status: 'pending', order_index: 1 });
    });

    dbModule = await initTestDb(userDataDir);
    const nodes = dbModule.listProgressNodes('p-old');

    expect(nodes.map((n) => n.phase)).toEqual(CORE_PHASES);
    expect(nodes.map((n) => n.order_index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(nodes[0].status).toBe('in_progress');
    expect(nodes.slice(1).map((n) => n.status)).toEqual(['pending', 'pending', 'pending', 'pending', 'pending']);
    expect(nodes.every((n) => n.parent_branch_id === null)).toBe(true);
    expect(nodes.every((n) => n.updated_at.length > 0)).toBe(true);
    expect(dbModule.getProject('p-old')?.phase).toBe('ideation');
  });

  it('replaces a pre-seeded 10-phase main path and drops its branch children', async () => {
    const userDataDir = createTempUserDataDir();
    const tenPhases = [...CORE_PHASES, 'rejected', 'pending_revise', 'revised', 'accepted'];
    createOldDatabase(userDataDir, (db) => {
      insertProject(db, 'p-10', 'submitted');
      tenPhases.forEach((phase, i) =>
        insertNode(db, {
          id: `n${i}`,
          project_id: 'p-10',
          phase,
          status: i === 5 ? 'in_progress' : 'pending',
          order_index: i,
        }),
      );
      insertNode(db, {
        id: 'branch-1',
        project_id: 'p-10',
        phase: 'pending_submit',
        status: 'in_progress',
        order_index: 0,
        parent_branch_id: 'n5',
      });
    });

    dbModule = await initTestDb(userDataDir);
    const nodes = dbModule.listProgressNodes('p-10');
    const leftover = dbModule
      .getDatabase()
      .prepare('SELECT COUNT(*) AS count FROM progress_nodes WHERE id = ?')
      .get('branch-1') as { count: number };

    expect(nodes).toHaveLength(6);
    expect(nodes.map((n) => n.phase)).toEqual(CORE_PHASES);
    expect(leftover.count).toBe(0);
  });

  it('leaves projects that are already in the new format untouched', async () => {
    const userDataDir = createTempUserDataDir();
    createOldDatabase(userDataDir, (db) => {
      // core path only
      insertProject(db, 'p-core', 'coding');
      CORE_PHASES.forEach((phase, i) =>
        insertNode(db, {
          id: `c${i}`,
          project_id: 'p-core',
          phase,
          status: i === 0 ? 'done' : i === 1 ? 'in_progress' : 'pending',
          order_index: i,
        }),
      );

      // dynamic phases that must NOT trigger a reset: a done main-path node and
      // a pending node that lives on a branch
      insertProject(db, 'p-dynamic', 'rejected');
      insertNode(db, { id: 'd0', project_id: 'p-dynamic', phase: 'submitted', status: 'done', order_index: 0 });
      insertNode(db, { id: 'd1', project_id: 'p-dynamic', phase: 'rejected', status: 'done', order_index: 1 });
      insertNode(db, {
        id: 'd2',
        project_id: 'p-dynamic',
        phase: 'pending_submit',
        status: 'pending',
        order_index: 0,
        parent_branch_id: 'd1',
      });
    });

    dbModule = await initTestDb(userDataDir);

    expect(dbModule.listProgressNodes('p-core').map((n) => n.id)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5']);
    const dynamic = dbModule.listProgressNodes('p-dynamic');
    expect(dynamic.map((n) => n.id)).toEqual(['d0', 'd1', 'd2']);
    expect(dynamic[2].parent_branch_id).toBe('d1');
    expect(dbModule.getProject('p-dynamic')?.phase).toBe('rejected');
  });
});

describe('initDatabase duplicate-email cleanup', () => {
  it('keeps only the lowest id per (subject, sender, received_at) group', async () => {
    const userDataDir = createTempUserDataDir();
    createOldDatabase(userDataDir, (db) => {
      insertProject(db, 'p1');
      const duplicate = {
        project_id: 'p1',
        subject: 'Decision on submission',
        sender: 'chair@conf.org',
        received_at: '2026-01-01T00:00:00.000Z',
      };
      insertEmail(db, { id: 'e-b', ...duplicate });
      insertEmail(db, { id: 'e-a', ...duplicate });
      insertEmail(db, { id: 'e-c', ...duplicate });
      insertEmail(db, { id: 'e-d', ...duplicate, subject: 'Reviewer comments' });
      insertEmail(db, { id: 'e-e', ...duplicate, received_at: '2026-01-02T00:00:00.000Z' });
      insertEmail(db, { id: 'e-f', ...duplicate, sender: 'reviewer@conf.org' });
    });

    dbModule = await initTestDb(userDataDir);

    expect(dbModule.listEmails('p1').map((e) => e.id).sort()).toEqual(['e-a', 'e-d', 'e-e', 'e-f']);
  });

  it('also collapses duplicates that appear in a current-schema database', async () => {
    const userDataDir = createTempUserDataDir();
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    const email = {
      project_id: project.id,
      subject: 'Decision on submission',
      sender: 'chair@conf.org',
      received_at: '2026-01-01T00:00:00.000Z',
    };
    dbModule.insertEmail({ id: 'x-2', ...email });
    dbModule.insertEmail({ id: 'x-1', ...email });
    expect(dbModule.listEmails(project.id)).toHaveLength(2);

    dbModule.getDatabase().close();
    dbModule = await initTestDb(userDataDir);

    expect(dbModule.listEmails(project.id).map((e) => e.id)).toEqual(['x-1']);
  });

  it('is idempotent: a second launch re-runs no destructive migration', async () => {
    const userDataDir = createTempUserDataDir();
    createOldDatabase(userDataDir, (db) => {
      insertProject(db, 'p1');
      insertProject(db, 'p-10', 'submitted');
      [...CORE_PHASES, 'rejected'].forEach((phase, i) =>
        insertNode(db, { id: `n${i}`, project_id: 'p-10', phase, status: 'pending', order_index: i }),
      );
      const duplicate = {
        project_id: 'p1',
        subject: 'Decision on submission',
        sender: 'chair@conf.org',
        received_at: '2026-01-01T00:00:00.000Z',
      };
      insertEmail(db, { id: 'e-b', ...duplicate });
      insertEmail(db, { id: 'e-a', ...duplicate });
    });

    dbModule = await initTestDb(userDataDir);
    const firstEmailIds = dbModule.listEmails('p1').map((e) => e.id).sort();
    const firstPhases = dbModule.listProgressNodes('p-10').map((n) => n.phase);
    expect(firstEmailIds).toEqual(['e-a']);
    expect(firstPhases).toEqual(CORE_PHASES);

    dbModule.getDatabase().close();
    dbModule = await initTestDb(userDataDir);

    expect(dbModule.listEmails('p1').map((e) => e.id).sort()).toEqual(firstEmailIds);
    expect(dbModule.listProgressNodes('p-10').map((n) => n.phase)).toEqual(firstPhases);
    expect(columnNames(dbModule.getDatabase(), 'emails')).toContain('message_id');
  });
});
