import { describe, expect, it } from 'vitest';
import { mcpClientSnippets, type McpLaunch } from '../mcpClientConfig';

const WIN: McpLaunch = {
  command: 'C:\\Program Files\\PaperPilot\\PaperPilot.exe',
  script: 'C:\\Program Files\\PaperPilot\\resources\\app.asar\\out\\main\\mcp.js',
  dbPath: "C:\\Users\\ruo fu\\AppData\\Roaming\\PaperPilot\\paperpilot.db",
};

function byId(id: string) {
  const s = mcpClientSnippets(WIN).find((x) => x.id === id);
  if (!s) throw new Error(id);
  return s;
}

describe('mcpClientSnippets', () => {
  it('covers the main clients', () => {
    expect(mcpClientSnippets(WIN).map((s) => s.id)).toEqual([
      'claude-code',
      'claude-desktop',
      'cursor',
      'vscode',
      'codex',
      'windsurf',
    ]);
  });

  it('writes JSON that parses back to the launch, with Node mode on', () => {
    for (const id of ['claude-desktop', 'cursor', 'windsurf']) {
      const cfg = JSON.parse(byId(id).text).mcpServers.paperpilot;
      expect(cfg).toEqual({
        command: WIN.command,
        args: [WIN.script, '--db', WIN.dbPath],
        env: { ELECTRON_RUN_AS_NODE: '1' },
      });
    }
    const vs = JSON.parse(byId('vscode').text).servers.paperpilot;
    expect(vs.type).toBe('stdio');
    expect(vs.command).toBe(WIN.command);
  });

  it('quotes paths with spaces in the Claude Code command', () => {
    const t = byId('claude-code').text;
    expect(t).toContain('ELECTRON_RUN_AS_NODE=1');
    expect(t).toContain(`"${WIN.command}"`);
    expect(t).toContain(`"${WIN.dbPath}"`);
  });

  it('keeps Windows backslashes literal in TOML', () => {
    const t = byId('codex').text;
    expect(t).toContain('[mcp_servers.paperpilot]');
    expect(t).toContain(`'${WIN.command}'`);
  });
});

describe('mcpClientSnippets on macOS and Linux', () => {
  it("single-quotes POSIX paths, escaping a '", () => {
    const t = mcpClientSnippets({
      command: '/Applications/PaperPilot.app/Contents/MacOS/PaperPilot',
      script: '/Applications/PaperPilot.app/Contents/Resources/app.asar/out/main/mcp.js',
      dbPath: "/Users/o'neil/Library/Application Support/PaperPilot/paperpilot.db",
    })[0].text;
    expect(t).toContain("'/Applications/PaperPilot.app/Contents/MacOS/PaperPilot'");
    expect(t).toContain(`--db '/Users/o'\\''neil/Library/Application Support/PaperPilot/paperpilot.db'`);
  });
});
