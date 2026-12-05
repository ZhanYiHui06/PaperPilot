import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { vi } from 'vitest';
import { getDbFilename } from '../../electron/devEnv';

export type DbModule = typeof import('../db');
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
 * The mocked `electron` module (see the vi.mock call in each test file) resolves
 * app.getPath('userData') from PAPER_TEST_USERDATA.
 */
export async function initTestDb(userDataDir: string): Promise<DbModule> {
  process.env.PAPER_TEST_USERDATA = userDataDir;
  normalizeDbEnv();
  // db.ts falls back to <resourcesPath>/database/schema.sql when the path
  // relative to __dirname does not exist — point it at the repo root.
  (process as unknown as { resourcesPath?: string }).resourcesPath = process.cwd();
  vi.resetModules();
  const dbModule = await import('../db');
  dbModule.initDatabase();
  return dbModule;
}

export function columnNames(database: DbHandle, table: string): string[] {
  const cols = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.map((c) => c.name);
}
