// Entry point of the PaperPilot MCP server (built to out/main/mcp.js).
//
// Agent clients start it over stdio with PaperPilot's own Electron binary in
// Node mode, so the better-sqlite3 build that ships with the app loads:
//
//   ELECTRON_RUN_AS_NODE=1 <PaperPilot executable> <app>/out/main/mcp.js --db <paperpilot.db>
//
// Settings → Agent 接入 generates this command for each client. Nothing may be
// written to stdout except protocol messages, so logs go to stderr.

import { existsSync } from 'fs';
import { homedir } from 'os';
import { dirname, join } from 'path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { closeDatabase, openExistingDatabase } from '../database/db';
import { createPaperPilotServer } from './server';
import { version } from '../package.json';

function log(message: string): void {
  process.stderr.write(`[paperpilot-mcp] ${message}\n`);
}

/** Where PaperPilot keeps its database by default, per platform (first match wins). */
function defaultDbCandidates(): string[] {
  const home = homedir();
  const appDataDirs =
    process.platform === 'win32'
      ? [process.env.APPDATA ?? join(home, 'AppData', 'Roaming')]
      : process.platform === 'darwin'
        ? [join(home, 'Library', 'Application Support')]
        : [process.env.XDG_CONFIG_HOME ?? join(home, '.config')];
  return appDataDirs.flatMap((dir) =>
    ['PaperPilot', 'paperpilot'].map((name) => join(dir, name, 'paperpilot.db')),
  );
}

export function resolveDbPath(argv: string[], env: NodeJS.ProcessEnv): string | null {
  const flag = argv.indexOf('--db');
  if (flag >= 0 && argv[flag + 1]) return argv[flag + 1];
  if (env.PAPERPILOT_DB) return env.PAPERPILOT_DB;
  return defaultDbCandidates().find((p) => existsSync(p)) ?? null;
}

async function main(): Promise<void> {
  const dbPath = resolveDbPath(process.argv.slice(2), process.env);
  if (!dbPath) {
    log('找不到 PaperPilot 的数据库。请在 PaperPilot「设置 → Agent 接入」里复制配置，或用 --db 指定 paperpilot.db 的路径。');
    process.exit(1);
  }
  try {
    // Step 1 of the MCP plan is read only: the connection refuses every write.
    openExistingDatabase(dbPath, { queryOnly: true });
  } catch (e) {
    log(`无法打开数据库 ${dbPath}：${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }

  const server = createPaperPilotServer(version, { userDataDir: dirname(dbPath) });
  await server.connect(new StdioServerTransport());
  log(`已连接，数据库：${dbPath}`);

  const shutdown = (): void => {
    closeDatabase();
    process.exit(0);
  };
  process.stdin.on('close', shutdown);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
