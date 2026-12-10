import { BrowserWindow, ipcMain } from 'electron';
import { IPC_CHANNELS, type RemoteServerInput, type RemoteSyncResult } from '../../shared/types';
import {
  deleteRemoteServer,
  getRemoteServer,
  listRemoteConflicts,
  listRemoteServers,
  resolveRemoteConflict,
  saveRemoteServer,
  setInstalledVersion,
  syncServer,
} from '../../database/remote';
import { BUNDLED_TOOL_VERSION, installTool, sshTransport } from '../remote/ssh';
import { flushChanges } from './mcp';

const SYNC_INTERVAL_MS = 5 * 60 * 1000;
const running = new Map<string, Promise<RemoteSyncResult>>();

function notify(result: RemoteSyncResult | null): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC_CHANNELS.REMOTE_SYNCED, result);
}

/** One sync per server at a time; a second request joins the running one. */
export function syncRemote(serverId: string): Promise<RemoteSyncResult> {
  const existing = running.get(serverId);
  if (existing) return existing;
  const server = getRemoteServer(serverId);
  if (!server) return Promise.reject(new Error('服务器不存在'));
  const job = syncServer(server, sshTransport(server))
    .then((result) => {
      if (result.applied || result.held) flushChanges(true);
      notify(result);
      return result;
    })
    .finally(() => running.delete(serverId));
  running.set(serverId, job);
  return job;
}

async function syncAll(): Promise<void> {
  for (const server of listRemoteServers()) {
    if (!server.enabled || !server.installed_version) continue;
    try {
      await syncRemote(server.id);
    } catch (err) {
      console.error('[remote] sync failed:', err);
    }
  }
}

/** Pull every bound server shortly after launch, then every 5 minutes. */
export function startRemoteSyncScheduler(): () => void {
  const first = setTimeout(() => void syncAll(), 10_000);
  const timer = setInterval(() => void syncAll(), SYNC_INTERVAL_MS);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

export function registerRemoteIpc(): void {
  ipcMain.handle(IPC_CHANNELS.REMOTE_LIST, async () => ({
    servers: listRemoteServers(),
    bundled_version: BUNDLED_TOOL_VERSION,
  }));
  ipcMain.handle(IPC_CHANNELS.REMOTE_SAVE, async (_e, input: RemoteServerInput, id?: string) =>
    saveRemoteServer(input, id),
  );
  ipcMain.handle(IPC_CHANNELS.REMOTE_DELETE, async (_e, id: string) => {
    deleteRemoteServer(id);
    notify(null);
  });
  ipcMain.handle(IPC_CHANNELS.REMOTE_INSTALL, async (_e, id: string) => {
    const server = getRemoteServer(id);
    if (!server) throw new Error('服务器不存在');
    const version = await installTool(server);
    setInstalledVersion(id, version);
    // Push the project snapshot right away so agents on the server can start.
    const result = await syncRemote(id);
    return { version, result };
  });
  ipcMain.handle(IPC_CHANNELS.REMOTE_SYNC, async (_e, id: string) => syncRemote(id));
  ipcMain.handle(IPC_CHANNELS.REMOTE_LIST_CONFLICTS, async (_e, projectId?: string) => listRemoteConflicts(projectId));
  ipcMain.handle(IPC_CHANNELS.REMOTE_RESOLVE_CONFLICT, async (_e, recordId: string, choice: 'remote' | 'local') => {
    const status = resolveRemoteConflict(recordId, choice === 'remote' ? 'remote' : 'local');
    flushChanges(true);
    notify(null);
    return status;
  });
}
