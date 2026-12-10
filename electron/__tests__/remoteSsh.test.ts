import { spawnSync } from 'child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanupTempDirs, createTempUserDataDir, initTestDb } from '../../database/__tests__/helpers';
import type { RemoteServer } from '../../shared/types';

// A stand-in for ssh: checks the options PaperPilot passes, then runs the
// remote command with sh in a temp HOME — so install and sync go through the
// exact command lines and stdin a real server would get.

const python = ['python3', 'python'].find((cmd) => spawnSync(cmd, ['--version']).status === 0);
const posix = process.platform !== 'win32';

let dir: string;
let fakeSsh: string;
let home: string;

function server(extra: Partial<RemoteServer> = {}): RemoteServer {
  return {
    id: 's1',
    name: 'gpu01',
    ssh_target: 'me@gpu01',
    python: python ?? 'python3',
    project_ids: [],
    push_manifest: true,
    enabled: true,
    installed_version: null,
    last_sync_at: null,
    last_error: null,
    waiting_newer: 0,
    created_at: '',
    ...extra,
  };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pp-ssh-'));
  home = join(dir, 'home');
  fakeSsh = join(dir, 'ssh');
  writeFileSync(
    fakeSsh,
    `#!/bin/sh
# Log argv, then behave like ssh to a host whose HOME is ${home}.
printf '%s\\n' "$@" > "${dir}/argv"
while [ "$1" = "-o" ]; do shift 2; done
[ "$1" = "--" ] || { echo "missing --" >&2; exit 255; }
shift
case "$1" in
  unknown-host) echo "ssh: Could not resolve hostname unknown-host: Name or service not known" >&2; exit 255 ;;
  locked) echo "me@locked: Permission denied (publickey)." >&2; exit 255 ;;
esac
shift
mkdir -p "${home}"
HOME="${home}" exec sh -c "$1"
`,
  );
  chmodSync(fakeSsh, 0o755);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('explainSshFailure', () => {
  it('names the usual ssh problems in plain words', async () => {
    const { explainSshFailure } = await import('../remote/ssh');
    expect(explainSshFailure(255, 'Host key verification failed.', 'python3')).toContain('主机指纹');
    expect(explainSshFailure(255, 'me@h: Permission denied (publickey).', 'python3')).toContain('免密');
    expect(explainSshFailure(255, 'ssh: connect to host h port 22: Connection timed out', 'python3')).toContain('超时');
    expect(explainSshFailure(127, 'bash: python3.11: command not found', 'python3.11')).toContain('找不到 python3.11');
    expect(
      explainSshFailure(2, "python3: can't open file '/home/me/.paperpilot/bin/pp-outbox': [Errno 2] No such file", 'python3'),
    ).toContain('还没安装');
  });
});

describe.skipIf(!python || !posix)('over (fake) ssh', () => {
  it('installs the tool, then syncs through it', async () => {
    const ssh = await import('../remote/ssh');
    const version = await ssh.installTool(server(), { sshCommand: fakeSsh });
    expect(version).toBe(ssh.BUNDLED_TOOL_VERSION);
    const installed = join(home, '.paperpilot', 'bin', 'pp-outbox');
    expect(readFileSync(installed, 'utf-8')).toContain('TOOL_VERSION');
    expect(existsSync(installed + '.tmp')).toBe(false);

    const argv = readFileSync(join(dir, 'argv'), 'utf-8').split('\n');
    expect(argv.slice(0, 10)).toEqual([
      '-o',
      'BatchMode=yes',
      '-o',
      'ConnectTimeout=15',
      '-o',
      'ServerAliveInterval=15',
      '-o',
      'ServerAliveCountMax=3',
      '--',
      'me@gpu01',
    ]);

    // A real sync against the installed copy.
    cleanupTempDirs();
    const db = await initTestDb(createTempUserDataDir());
    const remote = await import('../../database/remote');
    const projectId = db.createProject({ title: 'P' }).id;
    db.setAgentWritesAllowed(true);
    const bound = remote.saveRemoteServer({ name: 'gpu01', ssh_target: 'me@gpu01', python, project_ids: [projectId] });
    const transport = ssh.sshTransport(bound, { sshCommand: fakeSsh });
    expect((await remote.syncServer(bound, transport)).error).toBeNull();
    const r = spawnSync(python!, [installed, 'create', '--project', projectId, '--name', 'Remote run'], {
      env: { ...process.env, HOME: home },
      encoding: 'utf-8',
    });
    expect(r.status).toBe(0);
    expect(await remote.syncServer(bound, transport)).toMatchObject({ applied: 1, error: null });
    expect(db.listExperiments(projectId).map((e) => e.name)).toEqual(['Remote run']);
    expect(remote.getRemoteServer(bound.id)!.installed_version).toBe(ssh.BUNDLED_TOOL_VERSION);
    db.closeDatabase();
    cleanupTempDirs();
  });

  it('turns ssh failures into readable errors, and sync records them', async () => {
    const ssh = await import('../remote/ssh');
    await expect(ssh.installTool(server({ ssh_target: 'unknown-host' }), { sshCommand: fakeSsh })).rejects.toThrow(
      '找不到这台主机',
    );
    await expect(ssh.runSsh(server({ ssh_target: 'locked' }), 'true', { sshCommand: fakeSsh })).rejects.toThrow('免密');
    await expect(ssh.runSsh(server(), 'true', { sshCommand: join(dir, 'no-such-ssh') })).rejects.toThrow('找不到 ssh');
    await expect(ssh.runSsh(server(), 'sleep 5', { sshCommand: fakeSsh, timeoutMs: 200 })).rejects.toThrow('超时');
    // Not installed yet.
    await expect(ssh.sshTransport(server(), { sshCommand: fakeSsh }).run('_export')).rejects.toThrow('还没安装');
  });

  it('refuses unsafe targets before spawning anything', async () => {
    const ssh = await import('../remote/ssh');
    await expect(ssh.runSsh(server({ ssh_target: '-oProxyCommand=touch /tmp/x' }), 'true', { sshCommand: fakeSsh })).rejects.toThrow();
    expect(existsSync(join(dir, 'argv'))).toBe(false);
  });
});
