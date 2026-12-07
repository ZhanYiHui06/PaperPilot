import { join } from 'path';

// Single source of truth for dev/sandbox-only behaviour.
//
// These decisions used to be keyed off ELECTRON_RENDERER_URL, an implicit signal
// that electron-vite sets in dev mode. That made dev and production take
// different code paths. They now require an explicit opt-in:
//
//   PAPER_PILOT_SANDBOX=1
//
// Only needed inside a sandboxed IDE that blocks writes to the OS userData
// directory (e.g. TRAE): userData is redirected to <cwd>/.data/electron, the
// database uses the paperpilot_dev.db filename, and the journal falls back to
// MEMORY so no -wal/-shm sidecar files are created.
//
// Unset (the default) means normal behaviour everywhere — standard userData
// path, paperpilot.db, WAL journal — in dev and production alike.

export function isSandboxMode(): boolean {
  const flag = process.env.PAPER_PILOT_SANDBOX;
  return flag === '1' || flag === 'true';
}

export function getSandboxUserDataDir(): string {
  return join(process.cwd(), '.data', 'electron');
}

export function getDbFilename(): string {
  return isSandboxMode() ? 'paperpilot_dev.db' : 'paperpilot.db';
}

export function getJournalMode(): 'WAL' | 'MEMORY' {
  return isSandboxMode() ? 'MEMORY' : 'WAL';
}
