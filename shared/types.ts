// Shared types used by both Electron main and React renderer

export type ProjectPhase =
  | 'ideation'       // 选题
  | 'coding'         // 编码
  | 'experiment'     // 实验
  | 'writing'        // 撰写
  | 'pending_submit' // 待投稿
  | 'submitted'      // 已投稿
  | 'rejected'       // 被拒稿
  | 'pending_revise' // 待返修
  | 'revised'        // 已返修
  | 'accepted';      // 已录用

export type ProjectStatus = 'active' | 'archived';

export interface Project {
  id: string;
  title: string;
  description: string | null;
  target_venue: string | null;
  tags: string[];
  phase: ProjectPhase;
  created_at: string;
  updated_at: string;
  status: ProjectStatus;
}

export interface CreateProjectInput {
  title: string;
  description?: string;
  target_venue?: string;
  tags?: string[];
}

export type ProgressNodeStatus = 'pending' | 'in_progress' | 'done' | 'skipped';

export interface ProgressNode {
  id: string;
  project_id: string;
  phase: ProjectPhase;
  label: string;
  status: ProgressNodeStatus;
  order_index: number;
  parent_branch_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateProgressNodeInput {
  project_id: string;
  phase: ProjectPhase;
  label: string;
  order_index: number;
  parent_branch_id?: string | null;
  status?: ProgressNodeStatus;
}

/** Who made a change recorded in change_log. People are the default; agents name themselves. */
export interface ChangeActor {
  kind: 'human' | 'agent';
  /** Agent client name as it reported itself (MCP clientInfo), e.g. "Claude Code". A label, not an identity. */
  name?: string | null;
  /** One MCP connection or remote outbox session, so its changes can be undone together. */
  session_id?: string | null;
  /** The tool the agent called. */
  tool?: string | null;
}

export interface ChangeLogEntry {
  id: number;
  ts: string;
  actor_kind: ChangeActor['kind'];
  actor_name: string | null;
  session_id: string | null;
  tool: string | null;
  /** latex_file: a file in the project's LaTeX folder; entity_id is its relative path. */
  entity: 'experiment' | 'progress_node' | 'project' | 'latex_file';
  entity_id: string;
  project_id: string | null;
  op: 'insert' | 'update' | 'delete';
  /** The whole row before the change, as JSON; null for an insert. */
  before_json: string | null;
  /** The whole row after the change, as JSON; null for a delete. */
  after_json: string | null;
  /** The change_log id of the entry that undid this one. */
  reverted_by: number | null;
  /** Rows changed by one action share it; undo works per batch. */
  batch_id: string;
}

/** What the renderer is told about one change another process made. */
export interface ExternalChange {
  id: number;
  actor_kind: ChangeActor['kind'];
  actor_name: string | null;
  tool: string | null;
  entity: ChangeLogEntry['entity'];
  entity_id: string;
  project_id: string | null;
  op: ChangeLogEntry['op'];
  /** Experiment name, node label or project title, when known. */
  label: string | null;
}

export interface AgentConfig {
  allow_writes: boolean;
  updated_at: string | null;
}

/** A remote GPU server whose pp-outbox PaperPilot pulls over ssh. */
export interface RemoteServer {
  id: string;
  /** Shown as the source of its changes, e.g. "gpu01". */
  name: string;
  /** ssh destination: a ~/.ssh/config alias or user@host. */
  ssh_target: string;
  /** Python command on the server. */
  python: string;
  /** Projects this server may write to. */
  project_ids: string[];
  /** Push the names/IDs snapshot (manifest.json) to the server after each sync. */
  push_manifest: boolean;
  enabled: boolean;
  installed_version: string | null;
  last_sync_at: string | null;
  /** Null when the last sync worked. */
  last_error: string | null;
  /** Records left on the server because they need a newer PaperPilot. */
  waiting_newer: number;
  created_at: string;
}

export interface RemoteServerInput {
  name: string;
  ssh_target: string;
  python?: string;
  project_ids: string[];
  push_manifest?: boolean;
  enabled?: boolean;
}

export interface RemoteSyncResult {
  server_id: string;
  applied: number;
  /** Already applied before (an earlier sync lost its ack). */
  duplicates: number;
  rejected: number;
  held: number;
  waiting_newer: number;
  /** Left on the server because「允许 agent 写入」is off. */
  paused: number;
  /** Null when the sync worked. */
  error: string | null;
}

export interface RemoteServerList {
  servers: RemoteServer[];
  /** pp-outbox version bundled with this PaperPilot; differs from installed_version → offer an update. */
  bundled_version: string;
}

/** A remote change held because the experiment changed in PaperPilot meanwhile. */
export interface RemoteConflict {
  record_id: string;
  server_id: string;
  server_name: string;
  experiment_id: string | null;
  project_id: string | null;
  /** The record as the server sent it (JSON). */
  record_json: string;
  status: 'open' | 'applied' | 'discarded';
  created_at: string;
}

/** The graph and project after a progress flow action (advance, branch, go back, end). */
export interface ProgressFlowResult {
  nodes: ProgressNode[];
  project: Project;
}

export interface CodeVersion {
  id: string;
  project_id: string;
  version_label: string;
  ai_summary: string | null;
  timestamp: string;
  git_commit_hash: string | null;
  diff_text: string | null;
  tags: string[] | null;
  file_content: string | null;
}

export type ExperimentType = 'comparison' | 'ablation' | 'sensitivity' | 'other';

export type ExperimentStatus = 'planned' | 'running' | 'done' | 'failed';

export interface Experiment {
  id: string;
  project_id: string;
  name: string;
  experiment_type: ExperimentType;
  dataset: string | null;
  model: string | null;
  hyperparameters: Record<string, unknown> | null;
  metrics: Record<string, unknown> | null;
  notes: string | null;
  status: ExperimentStatus;
  created_at: string;
  updated_at: string;
}

export interface LatexVersion {
  id: string;
  project_id: string;
  version_label: string;
  ai_summary: string | null;
  timestamp: string;
  git_commit_hash: string | null;
}

// A single file captured in a LaTeX version snapshot.
export interface LatexVersionFile {
  id: string;
  version_id: string;
  /** Path relative to the project root, e.g. "sections/intro.tex". */
  path: string;
  /** UTF-8 text content, or base64 when `is_binary` is true. */
  content: string | null;
  is_binary: boolean;
}

// Snapshot payload used when creating a version — ids are assigned by the DB.
export type LatexVersionFileInput = Omit<LatexVersionFile, 'id' | 'version_id'>;

export type EmailType = 'review' | 'decision' | 'revision' | 'other';

export interface Email {
  id: string;
  project_id: string;
  subject: string;
  sender: string;
  received_at: string;
  email_type: EmailType | null;
  ai_summary: string | null;
  is_read: number;
  is_important: number;
  raw_content: string | null;
  message_id: string | null;
}

export interface LLMConfig {
  id?: string;
  provider: string;
  api_key: string;
  model: string;
  base_url: string;
  updated_at?: string;
}

/** How far back IMAP sync should look for messages. */
export type EmailSyncDays = 7 | 30 | 90 | 180 | 365;

export interface EmailConfig {
  id?: string;
  host: string;
  port: number;
  username: string;
  password: string;
  ssl: number;
  /** Sync window in days (default 30). */
  sync_days?: EmailSyncDays;
  updated_at?: string;
}

export interface GitConfig {
  id?: string;
  default_repo_path: string;
  updated_at?: string;
}

export interface AppConfig {
  id?: string;
  theme: 'light' | 'dark';
  updated_at?: string;
}

export interface GitStatus {
  modified: string[];
  deleted: string[];
  created: string[];
  ahead: number;
  behind: number;
}

export interface GitCommit {
  hash: string;
  date: string;
  message: string;
  author: string;
}

export interface EmailTestResult {
  success: boolean;
  message: string;
}

export interface LLMTestResult {
  success: boolean;
  message: string;
}

export interface LLMClassifyEmailResult {
  type: EmailType;
  summary: string;
}

// Structured experiment data parsed from log files by the LLM.
// Represents a methods × metrics results table on a given dataset.
export interface ParsedExperimentData {
  dataset: string | null;
  metric_names: string[];
  methods: Array<{
    name: string;
    values: string[];
  }>;
}

// LaTeX compilation result returned by the main process.
// `pdfBase64` is undefined when compilation fails; `log` always contains
// the full stdout+stderr captured from the engine for diagnostics.
export interface LatexCompileResult {
  success: boolean;
  pdfBase64?: string;
  log: string;
  errors: string[];
  outputName: string;
}

// File tree node for LaTeX project file management.
export interface LatexFileNode {
  name: string;
  path: string; // relative to project root, e.g. "figures/fig1.png"
  type: 'file' | 'directory';
  children?: LatexFileNode[];
  isMain?: boolean;
  /** Last modification time (ISO). Set for notes. */
  modifiedAt?: string;
}

/** A Markdown note's text, for export and the overview. */
export interface NoteSnapshot {
  path: string;
  content: string;
  modifiedAt: string;
}

// Status of the bundled Tectonic engine.
export type LatexEngineStatus =
  | { installed: true; version: string; binaryPath: string }
  | { installed: false; version: null; binaryPath: null };

// LaTeX compiler engine selection.
// - tectonic: bundled self-contained engine (XeTeX-based, auto-downloads)
// - pdflatex / xelatex / lualatex: require a system TeX distribution (TeX Live / MiKTeX / MacTeX)
export type LatexEngineType = 'tectonic' | 'pdflatex' | 'xelatex' | 'lualatex';

// Info about a single system TeX engine detected on PATH.
export interface LatexEngineInfo {
  name: LatexEngineType;
  label: string;
  available: boolean;
  version: string | null;
  path: string | null;
}

// Progress events streamed from the main process during engine setup.
export type LatexEngineProgress =
  | { stage: 'download'; message: string; percent?: number }
  | { stage: 'extract'; message: string }
  | { stage: 'verify'; message: string }
  | { stage: 'done'; message: string }
  | { stage: 'error'; message: string };

// IPC channel constants
export const IPC_CHANNELS = {
  DB_PROJECTS_LIST: 'db:projects:list',
  DB_PROJECTS_GET: 'db:projects:get',
  DB_PROJECTS_CREATE: 'db:projects:create',
  DB_PROJECTS_UPDATE: 'db:projects:update',
  DB_PROJECTS_DELETE: 'db:projects:delete',
  DB_PROJECTS_ARCHIVE: 'db:projects:archive',
  DB_PROJECTS_LIST_ARCHIVED: 'db:projects:listArchived',
  DB_PROJECTS_RESTORE: 'db:projects:restore',

  DB_PROGRESS_NODES_LIST: 'db:progressNodes:list',
  DB_PROGRESS_NODES_CREATE: 'db:progressNodes:create',
  DB_PROGRESS_NODES_UPDATE: 'db:progressNodes:update',
  DB_PROGRESS_NODES_DELETE: 'db:progressNodes:delete',
  DB_PROGRESS_ADVANCE: 'db:progress:advance',
  DB_PROGRESS_BRANCH: 'db:progress:branch',
  DB_PROGRESS_GO_BACK: 'db:progress:goBack',
  DB_PROGRESS_END_FLOW: 'db:progress:endFlow',

  DB_CODE_VERSIONS_LIST: 'db:codeVersions:list',
  DB_CODE_VERSIONS_CREATE: 'db:codeVersions:create',
  DB_CODE_VERSIONS_UPDATE: 'db:codeVersions:update',
  DB_CODE_VERSIONS_DELETE: 'db:codeVersions:delete',

  DB_EXPERIMENTS_LIST: 'db:experiments:list',
  DB_EXPERIMENTS_CREATE: 'db:experiments:create',
  DB_EXPERIMENTS_UPDATE: 'db:experiments:update',
  DB_EXPERIMENTS_DELETE: 'db:experiments:delete',

  DB_LATEX_VERSIONS_LIST: 'db:latexVersions:list',
  DB_LATEX_VERSIONS_CREATE: 'db:latexVersions:create',
  DB_LATEX_VERSIONS_DELETE: 'db:latexVersions:delete',
  DB_LATEX_VERSION_FILES_LIST: 'db:latexVersions:listFiles',

  DB_EMAILS_LIST: 'db:emails:list',
  DB_EMAILS_CREATE: 'db:emails:create',
  DB_EMAILS_UPDATE: 'db:emails:update',
  DB_EMAILS_DELETE: 'db:emails:delete',

  DB_LLM_CONFIG_GET: 'db:llmConfig:get',
  DB_LLM_CONFIG_UPDATE: 'db:llmConfig:update',

  DB_EMAIL_CONFIG_GET: 'db:emailConfig:get',
  DB_EMAIL_CONFIG_SAVE: 'db:emailConfig:save',
  DB_EMAIL_CONFIG_DELETE: 'db:emailConfig:delete',

  DB_GIT_CONFIG_GET: 'db:gitConfig:get',
  DB_GIT_CONFIG_SAVE: 'db:gitConfig:save',

  DB_APP_CONFIG_GET: 'db:appConfig:get',
  DB_APP_CONFIG_SAVE: 'db:appConfig:save',

  GIT_GET_STATUS: 'git:getStatus',
  GIT_GET_DIFF: 'git:getDiff',
  GIT_GET_COMMITS: 'git:getCommits',

  EMAIL_CONNECT: 'email:connect',
  EMAIL_FETCH: 'email:fetch',
  EMAIL_CLASSIFY: 'email:classify',
  EMAIL_TEST_CONNECTION: 'email:testConnection',

  LLM_SUMMARIZE: 'llm:summarize',
  LLM_CLASSIFY_EMAIL: 'llm:classifyEmail',
  LLM_PARSE_EXPERIMENT: 'llm:parseExperiment',
  LLM_TEST_CONNECTION: 'llm:testConnection',

  DIALOG_SAVE_FILE: 'dialog:saveFile',
  DIALOG_OPEN_DIRECTORY: 'dialog:openDirectory',
  DIALOG_WRITE_FILE: 'dialog:writeFile',

  LATEX_COMPILE: 'latex:compile',
  LATEX_COMPILE_PROJECT: 'latex:compileProject',
  LATEX_ENSURE_ENGINE: 'latex:ensureEngine',
  LATEX_GET_ENGINE_STATUS: 'latex:getEngineStatus',
  LATEX_GET_ENGINE_CONFIG: 'latex:getEngineConfig',
  LATEX_SET_ENGINE_CONFIG: 'latex:setEngineConfig',
  LATEX_DETECT_SYSTEM_ENGINES: 'latex:detectSystemEngines',
  LATEX_GET_STORAGE_PATH: 'latex:getStoragePath',
  LATEX_SET_STORAGE_PATH: 'latex:setStoragePath',
  LATEX_IMPORT_ZIP: 'latex:importZip',
  LATEX_LIST_FILES: 'latex:listFiles',
  LATEX_READ_FILE: 'latex:readFile',
  LATEX_READ_BINARY_FILE: 'latex:readBinaryFile',
  LATEX_WRITE_FILE: 'latex:writeFile',
  LATEX_DELETE_FILE: 'latex:deleteFile',
  LATEX_CREATE_FILE: 'latex:createFile',
  LATEX_RENAME_FILE: 'latex:renameFile',
  LATEX_GET_MAIN_FILE: 'latex:getMainFile',
  LATEX_SET_MAIN_FILE: 'latex:setMainFile',
  LATEX_GET_FILE_PATH: 'latex:getFilePath',
  LATEX_SNAPSHOT_PROJECT: 'latex:snapshotProject',
  LATEX_RESTORE_VERSION: 'latex:restoreVersion',

  NOTES_LIST: 'notes:list',
  NOTES_READ: 'notes:read',
  NOTES_READ_BINARY: 'notes:readBinary',
  NOTES_WRITE: 'notes:write',
  NOTES_CREATE: 'notes:create',
  NOTES_RENAME: 'notes:rename',
  NOTES_DELETE: 'notes:delete',
  NOTES_IMPORT_DIALOG: 'notes:importDialog',
  NOTES_SAVE_IMAGE: 'notes:saveImage',
  NOTES_SNAPSHOT: 'notes:snapshot',
  NOTES_OPEN_FOLDER: 'notes:openFolder',

  WINDOW_SET_THEME: 'window:setTheme',

  MCP_GET_LAUNCH: 'mcp:getLaunch',
  MCP_GET_CONFIG: 'mcp:getConfig',
  MCP_SET_ALLOW_WRITES: 'mcp:setAllowWrites',
  MCP_LIST_ACTIVITY: 'mcp:listActivity',
  MCP_UNDO_BATCH: 'mcp:undoBatch',
  MCP_UNDO_SESSION: 'mcp:undoSession',
  /** main → renderer: another process (an agent) committed changes. */
  DB_EXTERNAL_CHANGE: 'db:externalChange',

  REMOTE_LIST: 'remote:list',
  REMOTE_SAVE: 'remote:save',
  REMOTE_DELETE: 'remote:delete',
  REMOTE_INSTALL: 'remote:install',
  REMOTE_SYNC: 'remote:sync',
  REMOTE_LIST_CONFLICTS: 'remote:listConflicts',
  REMOTE_RESOLVE_CONFLICT: 'remote:resolveConflict',
  /** main → renderer: a server synced (or the list changed: null). */
  REMOTE_SYNCED: 'remote:synced',
} as const;
