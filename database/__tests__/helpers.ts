import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { vi } from 'vitest';
import { getDbFilename } from '../../electron/devEnv';

export type DbModule = typeof import('../db');
export type ConfigModule = typeof import('../config');
export type DbHandle = ReturnType<DbModule['getDatabase']>;

const createdDirs: string[] = [];

/** Keep DB filename / journal-mode decisions deterministic regardless of ambient env. */
export function normalizeDbEnv(): void {
  delete process.env.ELECTRON_RENDERER_URL;
  delete process.env.PAPER_PILOT_SANDBOX;
}

export function createTempUserDataDir(): string {
  normalizeDbEnv();
  const dir = mkdtempSync(join(tmpdir(), 'paperpilot-db-test-'));
  createdDirs.push(dir);
  return dir;
}

export function cleanupTempDirs(): void {
  for (const dir of createdDirs.splice(0, createdDirs.length)) {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The file initDatabase() opens for a given userData dir. */
export function dbFilePath(userDataDir: string): string {
  return join(userDataDir, getDbFilename());
}

/**
 * Import a fresh copy of database/db.ts — the module caches its `db` handle at
 * module scope — and run initDatabase() against the given userData directory.
 *
 * db.ts does not load Electron. The mocked `electron` module (see the vi.mock
 * call in each test file) is only for database/config.ts — import it with
 * importConfig() after initTestDb so both share the same db handle.
 */
export async function initTestDb(userDataDir: string): Promise<DbModule> {
  process.env.PAPER_TEST_USERDATA = userDataDir;
  normalizeDbEnv();
  vi.resetModules();
  const dbModule = await import('../db');
  dbModule.initDatabase({ dbPath: dbFilePath(userDataDir) });
  return dbModule;
}

export function columnNames(database: DbHandle, table: string): string[] {
  const cols = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.map((c) => c.name);
}

/** database/config.ts, bound to the db module the last initTestDb() loaded. */
export async function importConfig(): Promise<ConfigModule> {
  return import('../config');
}
