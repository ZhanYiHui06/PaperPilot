import { ipcMain } from 'electron';
import { join } from 'path';
import { IPC_CHANNELS } from '../../shared/types';
import type { McpLaunch } from '../../shared/mcpClientConfig';
import { getAppDbPath } from '../../database/config';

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
}
