// Talks to a bound GPU server through the user's own ssh: their keys, agent,
// ~/.ssh/config (ProxyJump, ControlMaster) and known_hosts. PaperPilot never
// sees a password; BatchMode makes ssh fail instead of prompting.
//
// The remote command line is built only from fixed strings and the validated
// Python command. Everything else (acks, the manifest, the script itself) goes
// over stdin.

import { spawn } from 'child_process';
import PP_OUTBOX_SOURCE from '../../remote/pp_outbox.py?raw';
import { checkPython, checkSshTarget, type OutboxTransport } from '../../database/remote';
import type { RemoteServer } from '../../shared/types';

const REMOTE_BIN = '~/.paperpilot/bin/pp-outbox';
/** Records pulled per sync; the rest comes next time. */
const EXPORT_LIMIT = 200;
const MAX_STDOUT = 256 * 1024 * 1024;

/** The tool version bundled with this PaperPilot. */
export const BUNDLED_TOOL_VERSION = /^TOOL_VERSION = "([^"]+)"/m.exec(PP_OUTBOX_SOURCE)?.[1] ?? 'unknown';

export class SshError extends Error {
  constructor(
    message: string,
    readonly detail: string,
  ) {
    super(message);
    this.name = 'SshError';
  }
}

/** Turn ssh's stderr into something a researcher can act on. */
export function explainSshFailure(code: number | null, stderr: string, python: string): string {
  const s = stderr;
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(s)) {
    return '主机指纹变了，可能被冒充。确认服务器重装过再更新 known_hosts。';
  }
  if (/Host key verification failed|No .* host key is known/i.test(s)) {
    return '主机指纹未确认，请先在终端里 ssh 一次。';
  }
  if (/Permission denied|Too many authentication failures/i.test(s)) {
    return '登录被拒，请先配置免密登录（ssh-copy-id）。';
  }
  if (/Could not resolve hostname|Name or service not known|nodename nor servname/i.test(s)) {
    return '找不到主机，请检查地址或别名。';
  }
  if (/timed out|Connection timed out|Operation timed out/i.test(s)) {
    return '连接超时，请检查网络或 VPN。';
  }
  if (/Connection refused/i.test(s)) {
    return '连接被拒，请检查端口和 sshd。';
  }
  if (/Connection closed|Connection reset|Broken pipe/i.test(s)) {
    return '连接中断，请重试。';
  }
  if (code === 127 || new RegExp(`${python.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: (command )?not found`).test(s)) {
    return `服务器上找不到 ${python}，请修改 Python 命令。`;
  }
  if (/pp-outbox.*(No such file|can't open file)|can't open file .*pp-outbox/i.test(s)) {
    return '服务器上未安装工具，请先安装。';
  }
  if (/SyntaxError|invalid syntax/i.test(s)) {
    return `${python} 版本太旧，需 3.6 以上。`;
  }
  const last = s.trim().split('\n').slice(-1)[0] ?? '';
  return last ? `SSH 命令失败：${last.slice(0, 300)}` : `SSH 命令失败（退出码 ${code ?? '未知'}）`;
}

export interface SshRunOptions {
  stdin?: string;
  timeoutMs?: number;
  /** For tests: the ssh executable. */
  sshCommand?: string;
}

/** Run one command on the server. Resolves with stdout, rejects with SshError. */
export async function runSsh(server: Pick<RemoteServer, 'ssh_target' | 'python'>, remoteCommand: string, opts: SshRunOptions = {}): Promise<string> {
  const target = checkSshTarget(server.ssh_target);
  const python = checkPython(server.python);
  return new Promise((resolve, reject) => {
    const child = spawn(
      opts.sshCommand ?? 'ssh',
      ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '--', target, remoteCommand],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
    );
    const out: Buffer[] = [];
    let outLen = 0;
    let err = '';
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(() => reject(new SshError('连接超时，请检查网络或 VPN。', 'timeout')));
    }, opts.timeoutMs ?? 120_000);

    child.stdout.on('data', (d: Buffer) => {
      outLen += d.length;
      if (outLen > MAX_STDOUT) {
        child.kill();
        finish(() => reject(new SshError('返回数据过大，已中止。', 'stdout too large')));
        return;
      }
      out.push(d);
    });
    child.stderr.on('data', (d: Buffer) => {
      if (err.length < 64 * 1024) err += d.toString('utf-8');
    });
    child.on('error', (e: NodeJS.ErrnoException) => {
      finish(() =>
        reject(
          new SshError(
            e.code === 'ENOENT'
              ? '找不到 ssh 命令。Windows 请在「可选功能」里启用 OpenSSH 客户端。'
              : `无法启动 ssh：${e.message}`,
            String(e),
          ),
        ),
      );
    });
    child.on('close', (code) => {
      finish(() => {
        if (code === 0) resolve(Buffer.concat(out).toString('utf-8'));
        else reject(new SshError(explainSshFailure(code, err, python), err));
      });
    });
    child.stdin.on('error', () => {
      // The process exited before reading stdin; 'close' reports why.
    });
    child.stdin.end(opts.stdin ?? '');
  });
}

/** The pp-outbox commands sync uses, over ssh. */
export function sshTransport(server: RemoteServer, opts: Omit<SshRunOptions, 'stdin'> = {}): OutboxTransport {
  const python = checkPython(server.python);
  return {
    run(command, stdin) {
      const args = command === '_export' ? `_export --limit ${EXPORT_LIMIT}` : command;
      return runSsh(server, `${python} ${REMOTE_BIN} ${args}`, { ...opts, stdin });
    },
  };
}

/**
 * Copy the bundled pp_outbox.py to ~/.paperpilot/bin/pp-outbox (atomically)
 * and check that it runs. Resolves with the installed tool version.
 */
export async function installTool(server: RemoteServer, opts: Omit<SshRunOptions, 'stdin'> = {}): Promise<string> {
  const python = checkPython(server.python);
  const dir = '~/.paperpilot/bin';
  const tmp = `${REMOTE_BIN}.tmp`;
  const cmd = `mkdir -p ${dir} && cat > ${tmp} && chmod 755 ${tmp} && mv -f ${tmp} ${REMOTE_BIN} && ${python} ${REMOTE_BIN} _version`;
  const out = await runSsh(server, cmd, { ...opts, stdin: PP_OUTBOX_SOURCE.replace(/\r\n/g, '\n') });
  try {
    const v = JSON.parse(out) as { tool_version?: string };
    if (typeof v.tool_version === 'string') return v.tool_version;
  } catch {
    // fall through
  }
  throw new SshError('工具已复制，但无法运行，请检查 Python 命令（需 3.6 以上）。', out.slice(0, 500));
}
