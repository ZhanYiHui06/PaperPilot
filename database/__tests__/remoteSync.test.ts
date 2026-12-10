import { spawnSync } from 'child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanupTempDirs, createTempUserDataDir, initTestDb, type DbModule } from './helpers';
import type { RemoteServer } from '../../shared/types';

// Drives the real remote tool (remote/pp_outbox.py) against a temp
// PAPERPILOT_HOME instead of going over ssh: the same commands, the same stdin.

type Remote = typeof import('../remote');

const python = ['python3', 'python'].find((cmd) => spawnSync(cmd, ['--version']).status === 0);
const SCRIPT = join(__dirname, '..', '..', 'remote', 'pp_outbox.py');

let db: DbModule;
let remote: Remote;
let home: string;
let projectId: string;
let server: RemoteServer;

function pp(args: string[], stdin?: string): string {
  const r = spawnSync(python!, [SCRIPT, ...args], {
    input: stdin,
    encoding: 'utf-8',
    env: { ...process.env, PAPERPILOT_HOME: home, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' },
  });
  if (r.status !== 0) throw new Error(r.stderr || `pp-outbox exited ${r.status}`);
  return r.stdout;
}

let failAck = false;
const transport = {
  async run(command: '_export' | '_ack' | '_manifest' | '_version', stdin?: string) {
    if (command === '_ack' && failAck) throw new Error('连接断开');
    return pp([command], stdin);
  },
};

const files = (sub: string) => readdirSync(join(home, 'outbox', sub)).filter((f) => f.endsWith('.json'));
const sync = () => remote.syncServer(remote.getRemoteServer(server.id)!, transport);

beforeEach(async () => {
  db = await initTestDb(createTempUserDataDir());
  remote = await import('../remote');
  home = mkdtempSync(join(tmpdir(), 'pp-home-'));
  projectId = db.createProject({ title: 'P' }).id;
  server = remote.saveRemoteServer({ name: 'gpu01', ssh_target: 'me@gpu01', project_ids: [projectId] });
  db.setAgentWritesAllowed(true);
  failAck = false;
});

afterEach(() => {
  db.closeDatabase();
  cleanupTempDirs();
  rmSync(home, { recursive: true, force: true });
});

describe('server bindings', () => {
  it('refuses ssh targets and python commands that could inject options or shell', () => {
    for (const bad of ['-oProxyCommand=x', 'a b', 'me@host;rm', '$(x)', '']) {
      expect(() => remote.checkSshTarget(bad)).toThrow();
    }
    for (const bad of ['python3; rm -rf ~', '-c', 'py thon', '$(x)']) {
      expect(() => remote.checkPython(bad)).toThrow();
    }
    expect(remote.checkSshTarget(' me@gpu01.lab ')).toBe('me@gpu01.lab');
    expect(remote.checkPython('/opt/conda/bin/python3.11')).toBe('/opt/conda/bin/python3.11');
  });

  it('keeps only existing projects and round-trips the binding', () => {
    const s = remote.saveRemoteServer({ name: 'x', ssh_target: 'h', project_ids: [projectId, 'nope', projectId] });
    expect(s.project_ids).toEqual([projectId]);
    expect(s.push_manifest).toBe(true);
    const edited = remote.saveRemoteServer({ name: 'y', ssh_target: 'h2', project_ids: [], push_manifest: false }, s.id);
    expect(edited).toMatchObject({ name: 'y', ssh_target: 'h2', project_ids: [], push_manifest: false });
    remote.deleteRemoteServer(s.id);
    expect(remote.getRemoteServer(s.id)).toBeNull();
  });

  it('manifest carries names and ids only', () => {
    const e = db.createExperiment({ project_id: projectId, name: 'Base', experiment_type: 'other', notes: 'secret notes' });
    db.updateExperiment(e.id, { metrics: { metric_names: ['Acc'], methods: [{ name: 'A', values: ['1'] }] } as never });
    const m = remote.buildManifest(remote.getRemoteServer(server.id)!);
    const text = JSON.stringify(m);
    expect(text).not.toContain('secret notes');
    expect(text).not.toContain('"values"');
    expect((m.projects as { experiments: { metric_names: string[] }[] }[])[0].experiments[0].metric_names).toEqual(['Acc']);
  });
});

describe.skipIf(!python)('syncServer with pp_outbox.py', () => {
  it('pushes the manifest, then imports what the server recorded and acks it', async () => {
    const first = await sync();
    expect(first.error).toBeNull();
    expect(JSON.parse(readFileSync(join(home, 'manifest.json'), 'utf-8')).projects[0].id).toBe(projectId);

    const expId = pp(['create', '--project', projectId, '--name', 'ResNet', '--method', 'Ours', '--metrics', 'Acc=91.2']).trim();
    const r = await sync();
    expect(r).toMatchObject({ applied: 1, rejected: 0, held: 0, error: null });
    expect(files('pending')).toHaveLength(0);
    expect(files('done')).toHaveLength(1);

    const e = db.getExperiment(expId)!;
    expect(e.name).toBe('ResNet');
    const entry = db.getDatabase().prepare('SELECT * FROM change_log WHERE entity_id = ?').get(expId) as {
      actor_name: string;
      session_id: string;
    };
    expect(entry.actor_name).toContain('@ gpu01');
    expect(entry.session_id.startsWith(server.id.slice(0, 8) + ':')).toBe(true);

    // The pushed manifest now knows the experiment, so a follow-up has a base.
    pp(['add-result', '--experiment', expId, '--method', 'Baseline', '--metrics', 'Acc=88']);
    expect((await sync()).applied).toBe(1);
    expect((db.getExperiment(expId)!.metrics as { methods: unknown[] }).methods).toHaveLength(2);
  });

  it('holds a change to an experiment edited in PaperPilot meanwhile, until the user picks a side', async () => {
    const e = db.createExperiment({ project_id: projectId, name: 'Base', experiment_type: 'other' });
    await sync();
    db.updateExperiment(e.id, { notes: 'edited by hand' });
    pp(['set', '--experiment', e.id, '--status', 'done']);

    const r = await sync();
    expect(r).toMatchObject({ applied: 0, held: 1, error: null });
    expect(files('held')).toHaveLength(1);
    const [conflict] = remote.listRemoteConflicts(projectId);
    expect(conflict).toMatchObject({ server_name: 'gpu01', experiment_id: e.id });

    expect(remote.resolveRemoteConflict(conflict.record_id, 'remote')).toBe('applied');
    expect(db.getExperiment(e.id)).toMatchObject({ status: 'done', notes: 'edited by hand' });
    expect(remote.listRemoteConflicts()).toHaveLength(0);

    await sync();
    expect(files('held')).toHaveLength(0);
    expect(files('done')).toHaveLength(1);
  });

  it('tells the server when the user keeps the local version', async () => {
    const e = db.createExperiment({ project_id: projectId, name: 'Base', experiment_type: 'other' });
    await sync();
    db.updateExperiment(e.id, { status: 'failed' });
    pp(['set', '--experiment', e.id, '--status', 'done']);
    await sync();
    const [conflict] = remote.listRemoteConflicts();
    expect(remote.resolveRemoteConflict(conflict.record_id, 'local')).toBe('discarded');
    expect(() => remote.resolveRemoteConflict(conflict.record_id, 'local')).toThrow();
    await sync();
    expect(db.getExperiment(e.id)!.status).toBe('failed');
    expect(files('rejected')).toHaveLength(1);
  });

  it('rejects writes to projects the server is not bound to', async () => {
    const other = db.createProject({ title: 'Other' }).id;
    await sync();
    // The record is hand-written: the tool itself already refuses unknown projects.
    const id = crypto.randomUUID();
    writeFileSync(
      join(home, 'outbox', 'pending', `${id}.json`),
      JSON.stringify({
        format_version: 1,
        record_id: id,
        op: 'create_experiment',
        project_id: other,
        experiment_id: crypto.randomUUID(),
        source: { host: 'spoofed-laptop', client: 'x' },
        payload: { name: 'Sneaky', experiment_type: 'other' },
      }),
    );
    const r = await sync();
    expect(r).toMatchObject({ applied: 0, rejected: 1 });
    expect(db.listExperiments(other)).toHaveLength(0);
    expect(readFileSync(join(home, 'outbox', 'rejected', `${id}.reason.txt`), 'utf-8')).toContain('没有绑定');
  });

  it('rejects malformed records and leaves newer formats waiting', async () => {
    await sync();
    const pending = join(home, 'outbox', 'pending');
    const a = crypto.randomUUID();
    writeFileSync(join(pending, `${a}.json`), '{not json');
    const b = crypto.randomUUID();
    writeFileSync(join(pending, `${b}.json`), JSON.stringify({ format_version: 1, record_id: crypto.randomUUID() }));
    const c = crypto.randomUUID();
    writeFileSync(join(pending, `${c}.json`), JSON.stringify({ format_version: 2, record_id: c, op: 'future_op' }));
    writeFileSync(join(pending, 'evil.json'), '{}');

    const r = await sync();
    expect(r).toMatchObject({ applied: 0, rejected: 2, waiting_newer: 1 });
    expect(files('pending').sort()).toEqual([`${c}.json`, 'evil.json'].sort());
    expect(remote.getRemoteServer(server.id)!.waiting_newer).toBe(1);
  });

  it('does not import twice when the ack is lost', async () => {
    await sync();
    pp(['create', '--project', projectId, '--name', 'Once']);
    failAck = true;
    const r = await sync();
    expect(r.applied).toBe(1);
    expect(r.error).toContain('连接断开');
    expect(files('pending')).toHaveLength(1);
    expect(remote.getRemoteServer(server.id)!.last_error).toContain('连接断开');

    failAck = false;
    const again = await sync();
    expect(again).toMatchObject({ applied: 0, duplicates: 1, error: null });
    expect(db.listExperiments(projectId)).toHaveLength(1);
    expect(files('done')).toHaveLength(1);
    expect(remote.getRemoteServer(server.id)!.last_error).toBeNull();
  });

  it('leaves records on the server while agent writes are off', async () => {
    await sync();
    pp(['create', '--project', projectId, '--name', 'Later']);
    db.setAgentWritesAllowed(false);
    expect(await sync()).toMatchObject({ applied: 0, paused: 1, error: null });
    expect(files('pending')).toHaveLength(1);
    expect(db.listExperiments(projectId)).toHaveLength(0);
    db.setAgentWritesAllowed(true);
    expect(await sync()).toMatchObject({ applied: 1, paused: 0 });
  });

  it('pushes the manifest before acking, and works with the manifest turned off', async () => {
    const calls: string[] = [];
    const spy = { run: (c: Parameters<typeof transport.run>[0], s?: string) => (calls.push(c), transport.run(c, s)) };
    await sync();
    const expId = pp(['create', '--project', projectId, '--name', 'Run']).trim();
    await remote.syncServer(remote.getRemoteServer(server.id)!, spy);
    expect(calls).toEqual(['_export', '_manifest', '_ack']);

    remote.saveRemoteServer({ name: 'gpu01', ssh_target: 'me@gpu01', project_ids: [projectId], push_manifest: false }, server.id);
    const id2 = pp(['create', '--project', projectId, '--name', 'Run 2', '--method', 'A', '--metrics', 'Acc=1']).trim();
    expect((await sync()).applied).toBe(1);
    // Not in any manifest, already imported: the server still knows it.
    pp(['add-result', '--experiment', id2, '--method', 'B', '--metrics', 'Acc=2']);
    pp(['set', '--experiment', id2, '--status', 'done']);
    expect(await sync()).toMatchObject({ applied: 2, held: 0, rejected: 0 });
    expect(db.getExperiment(id2)).toMatchObject({ status: 'done' });
    expect(db.getExperiment(expId)).not.toBeNull();
  });

  it('reports a server without the tool instead of throwing', async () => {
    const broken = { run: async () => Promise.reject(new Error('还没安装 pp-outbox')) };
    const r = await remote.syncServer(server, broken);
    expect(r.error).toContain('还没安装');
    expect(existsSync(join(home, 'outbox'))).toBe(false);
  });
});
