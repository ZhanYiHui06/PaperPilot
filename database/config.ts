// Settings tables (LLM, email, git, appearance). Kept apart from database/db.ts
// because the secrets here are encrypted with Electron's safeStorage: db.ts stays
// free of Electron so other processes (the MCP server) can load it, and they
// never load this module, so they cannot read credentials.

import { app, safeStorage } from 'electron';
import { join } from 'path';
import type { LLMConfig, EmailConfig, GitConfig, AppConfig } from '../shared/types';
import { getDatabase, initDatabase } from './db';
import { getDbFilename, getJournalMode, isSandboxMode } from '../electron/devEnv';

/** Where the app keeps its database: userData, redirected to .data/electron in sandbox mode. */
export function getAppDbPath(): string {
  return join(app.getPath('userData'), getDbFilename());
}

/** Open and migrate the app's database, then seed development settings. Main process only. */
export function initAppDatabase(): void {
  initDatabase({ dbPath: getAppDbPath(), journalMode: getJournalMode() });
  seedDevLlmConfig();
}

// Seed LLM config when running from source (npm run dev, sandbox mode) —
// packaged builds leave it empty and users configure it in Settings.
// The API key must never be bundled into the production app.
// Set DEEPSEEK_API_KEY env var to pre-fill the key in development.
function seedDevLlmConfig(): void {
  if (app.isPackaged && !isSandboxMode()) return;
  const db = getDatabase();
  const existing = db.prepare('SELECT id FROM llm_config WHERE id = ?').get('default');
  if (!existing) {
    const seedApiKey = process.env.DEEPSEEK_API_KEY ?? '';
    db.prepare(
      `INSERT INTO llm_config (id, provider, api_key, model, base_url) VALUES (?, ?, ?, ?, ?)`,
    ).run('default', 'openai', seedApiKey, 'deepseek-chat', 'https://api.deepseek.com');
  }
}

// ============ Credential encryption at rest ============
// Secrets (LLM API key, IMAP password) are encrypted with Electron's safeStorage
// before they reach the DB file. Encrypted values carry a marker prefix so legacy
// plaintext rows written by older versions stay readable and can be upgraded.
const ENCRYPTED_MARKER = 'enc:v1:';
let safeStorageWarned = false;

function warnSafeStorageOnce(message: string): void {
  if (safeStorageWarned) return;
  safeStorageWarned = true;
  console.warn(message);
}

function isEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function isEncryptedValue(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(ENCRYPTED_MARKER);
}

function encryptSecret(plain: string): string {
  if (!plain) return plain;
  if (!isEncryptionAvailable()) {
    warnSafeStorageOnce('[db] safeStorage 不可用，凭据将以明文保存');
    return plain;
  }
  try {
    return ENCRYPTED_MARKER + safeStorage.encryptString(plain).toString('base64');
  } catch {
    warnSafeStorageOnce('[db] safeStorage 加密失败，凭据将以明文保存');
    return plain;
  }
}

function decryptSecret(stored: unknown, label: string): string {
  const value = typeof stored === 'string' ? stored : '';
  if (!value || !isEncryptedValue(value)) return value;
  // Never fall back to an empty string: that would look like "not configured" and
  // let the user overwrite the only copy of the secret. The ciphertext is left
  // untouched in the DB so it stays recoverable on the machine that wrote it.
  if (!isEncryptionAvailable()) {
    throw new Error(
      `无法解密已保存的${label}：当前系统的安全存储（safeStorage）不可用。请在「设置」中重新填写。`,
    );
  }
  try {
    return safeStorage.decryptString(Buffer.from(value.slice(ENCRYPTED_MARKER.length), 'base64'));
  } catch {
    throw new Error(
      `无法解密已保存的${label}：该数据库可能来自其他设备或系统账户。请在「设置」中重新填写。`,
    );
  }
}

// Upgrade a legacy plaintext value to encrypted storage on first read.
// Best-effort only — the plaintext value keeps working if the upgrade cannot run,
// and it is re-encrypted on the next write.
function upgradeLegacySecret(
  table: 'llm_config' | 'email_config',
  column: 'api_key' | 'password',
  stored: unknown,
  plain: string,
): void {
  if (!plain || isEncryptedValue(stored) || !isEncryptionAvailable()) return;
  try {
    getDatabase()
      .prepare(`UPDATE ${table} SET ${column} = ? WHERE id = 'default'`)
      .run(encryptSecret(plain));
  } catch {
    // keep the plaintext value working
  }
}

// ============ Config Tables ============
export function getLLMConfig(): LLMConfig | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM llm_config WHERE id = ?').get('default') as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  const apiKey = decryptSecret(row.api_key, 'LLM API Key');
  upgradeLegacySecret('llm_config', 'api_key', row.api_key, apiKey);
  return {
    id: row.id as string,
    provider: row.provider as string,
    api_key: apiKey,
    model: row.model as string,
    base_url: (row.base_url as string) ?? '',
    updated_at: row.updated_at as string,
  };
}

export function updateLLMConfig(config: LLMConfig): void {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO llm_config (id, provider, api_key, model, base_url, updated_at)
     VALUES ('default', ?, ?, ?, ?, datetime('now', 'localtime'))
     ON CONFLICT(id) DO UPDATE SET
       provider = excluded.provider,
       api_key = excluded.api_key,
       model = excluded.model,
       base_url = excluded.base_url,
       updated_at = datetime('now', 'localtime')`,
  ).run(config.provider, encryptSecret(config.api_key), config.model, config.base_url);
}

const DEFAULT_SYNC_DAYS = 30;

function normalizeSyncDays(value: unknown): EmailConfig['sync_days'] {
  const n = typeof value === 'number' ? value : Number(value);
  if (n === 7 || n === 30 || n === 90 || n === 180 || n === 365) return n;
  return DEFAULT_SYNC_DAYS;
}

export function getEmailConfig(): EmailConfig | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM email_config WHERE id = ?').get('default') as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  const password = decryptSecret(row.password, '邮箱密码');
  upgradeLegacySecret('email_config', 'password', row.password, password);
  return {
    id: row.id as string,
    host: row.host as string,
    port: row.port as number,
    username: row.username as string,
    password,
    ssl: row.ssl as number,
    sync_days: normalizeSyncDays(row.sync_days),
    updated_at: row.updated_at as string,
  };
}

export function saveEmailConfig(config: EmailConfig): void {
  const db = getDatabase();
  const syncDays = normalizeSyncDays(config.sync_days ?? DEFAULT_SYNC_DAYS);
  db.prepare(
    `INSERT INTO email_config (id, host, port, username, password, ssl, sync_days, updated_at)
     VALUES ('default', ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
     ON CONFLICT(id) DO UPDATE SET
       host = excluded.host,
       port = excluded.port,
       username = excluded.username,
       password = excluded.password,
       ssl = excluded.ssl,
       sync_days = excluded.sync_days,
       updated_at = datetime('now', 'localtime')`,
  ).run(
    config.host,
    config.port,
    config.username,
    encryptSecret(config.password),
    config.ssl ? 1 : 0,
    syncDays,
  );
}

export function deleteEmailConfig(): void {
  const db = getDatabase();
  db.prepare('DELETE FROM email_config WHERE id = ?').run('default');
}

export function getGitConfig(): GitConfig | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM git_config WHERE id = ?').get('default') as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return {
    id: row.id as string,
    default_repo_path: (row.default_repo_path as string) ?? '',
    updated_at: row.updated_at as string,
  };
}

export function saveGitConfig(config: GitConfig): void {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO git_config (id, default_repo_path, updated_at)
     VALUES ('default', ?, datetime('now', 'localtime'))
     ON CONFLICT(id) DO UPDATE SET
       default_repo_path = excluded.default_repo_path,
       updated_at = datetime('now', 'localtime')`,
  ).run(config.default_repo_path);
}

export function getAppConfig(): AppConfig | null {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM app_config WHERE id = ?').get('default') as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  return {
    id: row.id as string,
    theme: row.theme as 'light' | 'dark',
    updated_at: row.updated_at as string,
  };
}

export function saveAppConfig(config: AppConfig): void {
  const db = getDatabase();
  db.prepare(
    `INSERT INTO app_config (id, theme, updated_at)
     VALUES ('default', ?, datetime('now', 'localtime'))
     ON CONFLICT(id) DO UPDATE SET
       theme = excluded.theme,
       updated_at = datetime('now', 'localtime')`,
  ).run(config.theme);
}
