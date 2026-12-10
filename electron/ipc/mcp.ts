import { BrowserWindow, ipcMain } from 'electron';
import { join } from 'path';
import { IPC_CHANNELS, type ExternalChange } from '../../shared/types';
import type { McpLaunch } from '../../shared/mcpClientConfig';
import { getAppDbPath } from '../../database/config';
import {
  getAgentConfig,
  getDataVersion,
  listChangeLog,
  listChangeLogSince,
  maxChangeLogId,
  setAgentWritesAllowed,
  undoBatch,
  undoSession,
} from '../../database/db';
import type { ChangeLogEntry } from '../../shared/types';

/**
 * How an agent client starts the MCP server on this machine: this very
 * executable in Node mode, the bundled out/main/mcp.js next to the main
 * bundle, and this app's database file.
 */
export function getMcpLaunch(): McpLaunch {
  return {
    command: process.execPath,
    script: join(__dirname, 'mcp.js'),
    dbPath: getAppDbPath(),
  };
}

export function registerMcpIpc(): void {
  ipcMain.handle(IPC_CHANNELS.MCP_GET_LAUNCH, async () => getMcpLaunch());
  ipcMain.handle(IPC_CHANNELS.MCP_GET_CONFIG, async () => getAgentConfig());
  ipcMain.handle(IPC_CHANNELS.MCP_SET_ALLOW_WRITES, async (_e, allow: boolean) => setAgentWritesAllowed(Boolean(allow)));
  ipcMain.handle(IPC_CHANNELS.MCP_LIST_ACTIVITY, async (_e, projectId: string) => listChangeLog(projectId, 300));
  ipcMain.handle(IPC_CHANNELS.MCP_UNDO_BATCH, async (_e, batchId: string) => undoBatch(batchId));
  ipcMain.handle(IPC_CHANNELS.MCP_UNDO_SESSION, async (_e, sessionId: string) => undoSession(sessionId));
}

function label(entry: ChangeLogEntry): string | null {
  const raw = entry.after_json ?? entry.before_json;
  if (!raw) return null;
  try {
    const row = JSON.parse(raw) as Record<string, unknown>;
    return (row.name ?? row.label ?? row.title ?? row.path ?? null) as string | null;
  } catch {
    return null;
  }
}

let lastSeenId: number | null = null;

/**
 * Send the windows every change_log row since the last call, so they reload
 * and say who changed what. Called by the poller below for other processes'
 * commits, and directly after a remote sync, which commits on this process's
 * own connection (PRAGMA data_version does not move for those).
 */
export function flushChanges(force = false): void {
  if (lastSeenId === null) lastSeenId = maxChangeLogId();
  const changes: ExternalChange[] = [];
  for (;;) {
    const batch = listChangeLogSince(lastSeenId);
    if (batch.length === 0) break;
    lastSeenId = batch[batch.length - 1].id;
    for (const e of batch) {
      changes.push({
        id: e.id,
        actor_kind: e.actor_kind,
        actor_name: e.actor_name,
        tool: e.tool,
        entity: e.entity,
        entity_id: e.entity_id,
        project_id: e.project_id,
        op: e.op,
        label: label(e),
      });
    }
    if (batch.length < 500) break;
  }
  if (changes.length === 0 && !force) return;
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send(IPC_CHANNELS.DB_EXTERNAL_CHANGE, changes);
  }
}

/**
 * Notice commits made by other processes (the MCP server) and tell the windows.
 * PRAGMA data_version changes only when another connection commits, so polling
 * it costs next to nothing; the change log then says what changed.
 */
export function startExternalChangeWatcher(intervalMs = 1500): () => void {
  let version = getDataVersion();
  lastSeenId = maxChangeLogId();
  const timer = setInterval(() => {
    try {
      const v = getDataVersion();
      if (v === version) return;
      version = v;
      // An external commit with no log rows (e.g. the write switch) still means "reload".
      flushChanges(true);
    } catch (err) {
      console.error('[external-change] poll failed:', err);
    }
  }, intervalMs);
  return () => clearInterval(timer);
}
