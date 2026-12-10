// How each agent client is told to start PaperPilot's MCP server. Pure, so the
// settings page renders it and tests can check every format.

export interface McpLaunch {
  /** The PaperPilot (Electron) executable. */
  command: string;
  /** out/main/mcp.js inside the app. */
  script: string;
  /** The app's paperpilot.db. */
  dbPath: string;
}

export type McpClientId = 'claude-code' | 'claude-desktop' | 'cursor' | 'vscode' | 'codex' | 'windsurf';

export interface McpClientSnippet {
  id: McpClientId;
  name: string;
  /** Where to put the snippet, or "run in a terminal". */
  where: string;
  language: 'shell' | 'json' | 'toml';
  text: string;
}

export const MCP_SERVER_KEY = 'paperpilot';
const ENV = { ELECTRON_RUN_AS_NODE: '1' } as const;

function args(l: McpLaunch): string[] {
  return [l.script, '--db', l.dbPath];
}

function mcpServersJson(l: McpLaunch): string {
  return JSON.stringify(
    { mcpServers: { [MCP_SERVER_KEY]: { command: l.command, args: args(l), env: ENV } } },
    null,
    2,
  );
}

/** A Windows path, judging by a drive letter or a backslash. */
function isWindowsPath(s: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(s) || s.includes('\\');
}

/**
 * One shell argument. Windows terminals (PowerShell, cmd) take backslashes
 * literally inside double quotes; POSIX shells get single quotes, which expand
 * nothing.
 */
function shellQuote(s: string, windows: boolean): string {
  if (windows) return `"${s}"`;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** A TOML literal string: no escapes, so Windows backslashes stay as they are. */
function tomlLiteral(s: string): string {
  return s.includes("'") ? JSON.stringify(s) : `'${s}'`;
}

export function mcpClientSnippets(l: McpLaunch): McpClientSnippet[] {
  const win = isWindowsPath(l.command);
  return [
    {
      id: 'claude-code',
      name: 'Claude Code',
      where: '在终端运行',
      language: 'shell',
      text: [
        `claude mcp add --transport stdio --scope user --env ELECTRON_RUN_AS_NODE=1 ${MCP_SERVER_KEY} --`,
        shellQuote(l.command, win),
        shellQuote(l.script, win),
        '--db',
        shellQuote(l.dbPath, win),
      ].join(' '),
    },
    {
      id: 'claude-desktop',
      name: 'Claude Desktop',
      where: '设置 → 开发者 → 编辑配置（claude_desktop_config.json），合并进 mcpServers',
      language: 'json',
      text: mcpServersJson(l),
    },
    {
      id: 'cursor',
      name: 'Cursor',
      where: '~/.cursor/mcp.json，合并进 mcpServers',
      language: 'json',
      text: mcpServersJson(l),
    },
    {
      id: 'vscode',
      name: 'VS Code',
      where: '命令面板 → MCP: Open User Configuration（mcp.json），合并进 servers',
      language: 'json',
      text: JSON.stringify(
        { servers: { [MCP_SERVER_KEY]: { type: 'stdio', command: l.command, args: args(l), env: ENV } } },
        null,
        2,
      ),
    },
    {
      id: 'codex',
      name: 'Codex',
      where: '~/.codex/config.toml',
      language: 'toml',
      text: [
        `[mcp_servers.${MCP_SERVER_KEY}]`,
        `command = ${tomlLiteral(l.command)}`,
        `args = [${args(l).map(tomlLiteral).join(', ')}]`,
        `env = { ELECTRON_RUN_AS_NODE = "1" }`,
      ].join('\n'),
    },
    {
      id: 'windsurf',
      name: 'Windsurf',
      where: '~/.codeium/windsurf/mcp_config.json，合并进 mcpServers',
      language: 'json',
      text: mcpServersJson(l),
    },
  ];
}
