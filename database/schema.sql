-- PaperPilot v3 Database Schema

-- Paper projects
CREATE TABLE IF NOT EXISTS projects (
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

-- Progress nodes (timeline graph)
CREATE TABLE IF NOT EXISTS progress_nodes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  phase TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  order_index INTEGER NOT NULL,
  parent_branch_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Code versions
CREATE TABLE IF NOT EXISTS code_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  version_label TEXT NOT NULL,
  ai_summary TEXT,
  timestamp TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  git_commit_hash TEXT,
  diff_text TEXT,
  tags TEXT,
  file_content TEXT
);

-- Experiment records
CREATE TABLE IF NOT EXISTS experiments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  name TEXT NOT NULL,
  experiment_type TEXT NOT NULL,
  dataset TEXT,
  model TEXT,
  hyperparameters TEXT,
  metrics TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT
);

-- LaTeX document versions
CREATE TABLE IF NOT EXISTS latex_versions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  version_label TEXT NOT NULL,
  ai_summary TEXT,
  timestamp TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  git_commit_hash TEXT
);

-- Full project file snapshot attached to a LaTeX version
CREATE TABLE IF NOT EXISTS latex_version_files (
  id TEXT PRIMARY KEY,
  version_id TEXT NOT NULL REFERENCES latex_versions(id),
  path TEXT NOT NULL,
  content TEXT,
  is_binary INTEGER NOT NULL DEFAULT 0
);

-- Email records
CREATE TABLE IF NOT EXISTS emails (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  subject TEXT NOT NULL,
  sender TEXT NOT NULL,
  received_at TEXT NOT NULL,
  email_type TEXT,
  ai_summary TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  is_important INTEGER NOT NULL DEFAULT 0,
  raw_content TEXT,
  message_id TEXT
);

-- LLM configuration
CREATE TABLE IF NOT EXISTS llm_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  provider TEXT NOT NULL,
  api_key TEXT,
  model TEXT NOT NULL,
  base_url TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Email configuration (IMAP)
CREATE TABLE IF NOT EXISTS email_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  host TEXT NOT NULL,
  port INTEGER NOT NULL DEFAULT 993,
  username TEXT NOT NULL,
  password TEXT NOT NULL,
  ssl INTEGER NOT NULL DEFAULT 1,
  sync_days INTEGER NOT NULL DEFAULT 30,
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Git configuration
CREATE TABLE IF NOT EXISTS git_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  default_repo_path TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- App configuration (appearance, etc.)
CREATE TABLE IF NOT EXISTS app_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  theme TEXT NOT NULL DEFAULT 'light',
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Audit trail of writes to experiments and progress, by people and agents.
-- Each row keeps the whole row before and after, so a change can be undone.
CREATE TABLE IF NOT EXISTS change_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  actor_kind TEXT NOT NULL,
  actor_name TEXT,
  session_id TEXT,
  tool TEXT,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  project_id TEXT,
  op TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  reverted_by INTEGER,
  -- One user or agent action (for example one advance) can change several rows;
  -- they share a batch_id and are undone together.
  batch_id TEXT
);

-- Whether agents may write through MCP (Settings > Agent 接入). Off by default.
-- The MCP process reads it before every write, so it holds when the app is closed.
CREATE TABLE IF NOT EXISTS agent_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  allow_writes INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Agent write records already applied, by record_id (an agent's request_id, or a
-- remote outbox record). Written in the same transaction as the change, so a
-- retried record is recognised and applied once.
CREATE TABLE IF NOT EXISTS inbox_applied (
  record_id TEXT PRIMARY KEY,
  op TEXT NOT NULL,
  entity_id TEXT,
  batch_id TEXT,
  applied_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Remote GPU servers bound in Settings: PaperPilot pulls their outbox over the
-- user's own ssh. project_ids is a JSON array of the projects the server may write to.
CREATE TABLE IF NOT EXISTS remote_servers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  ssh_target TEXT NOT NULL,
  python TEXT NOT NULL DEFAULT 'python3',
  project_ids TEXT NOT NULL DEFAULT '[]',
  push_manifest INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  installed_version TEXT,
  last_sync_at TEXT,
  last_error TEXT,
  waiting_newer INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- Remote records that changed an experiment someone edited since the server
-- last saw it. Held on the server (outbox/held) until the user picks a side;
-- acked marks that the server has been told the outcome.
CREATE TABLE IF NOT EXISTS remote_conflicts (
  record_id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  experiment_id TEXT,
  project_id TEXT,
  record_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  acked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  resolved_at TEXT
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_progress_nodes_project ON progress_nodes(project_id);
CREATE INDEX IF NOT EXISTS idx_code_versions_project ON code_versions(project_id);
CREATE INDEX IF NOT EXISTS idx_experiments_project ON experiments(project_id);
CREATE INDEX IF NOT EXISTS idx_latex_versions_project ON latex_versions(project_id);
CREATE INDEX IF NOT EXISTS idx_latex_version_files_version ON latex_version_files(version_id);
CREATE INDEX IF NOT EXISTS idx_emails_project ON emails(project_id);
CREATE INDEX IF NOT EXISTS idx_change_log_project ON change_log(project_id, id);
CREATE INDEX IF NOT EXISTS idx_change_log_entity ON change_log(entity, entity_id);
