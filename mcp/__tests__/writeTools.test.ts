import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { cleanupTempDirs, createTempUserDataDir, dbFilePath, initTestDb, type DbModule } from '../../database/__tests__/helpers';

// The write tools over an in-memory transport, on a connection opened the way
// mcp/index.ts opens it (query_only), with the clock under test control.

let db: DbModule;
let client: Client;
let projectId: string;
let clock = 0;

type ToolText = { content: { type: string; text: string }[]; isError?: boolean };

async function call(
  name: string,
  args: Record<string, unknown>,
  tick = true,
): Promise<{ data: any; text: string; isError: boolean }> {
  // Space calls a minute apart unless a test is about the rate limit.
  if (tick) clock += 60_000;
  const r = (await client.callTool({ name, arguments: args })) as ToolText;
  const text = r.content.map((c) => c.text).join('\n');
  let data: unknown = null;
  try {
    data = JSON.parse(r.content[0].text);
  } catch {
    // error text
  }
  return { data, text, isError: Boolean(r.isError) };
}

function allowWrites(on: boolean): void {
  db.withWritable(() => db.setAgentWritesAllowed(on));
}

beforeEach(async () => {
  const dir = createTempUserDataDir();
  db = await initTestDb(dir);
  projectId = db.createProject({ title: 'P' }).id;
  db.closeDatabase();
  db.openExistingDatabase(dbFilePath(dir), { queryOnly: true });
  clock = 1_000_000;

  const { createPaperPilotServer } = await import('../server');
  const server = createPaperPilotServer('test', { sessionId: 'sess-t', maxWritesPerMinute: 3, now: () => clock });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'Test Agent', version: '1' });
  await Promise.all([server.connect(b), client.connect(a)]);
});

afterEach(async () => {
  await client.close();
  db.closeDatabase();
  cleanupTempDirs();
});

const NEW = () => ({ project_id: projectId, name: 'Run 1', experiment_type: 'comparison' });

describe('MCP write tools', () => {
  it('lists three write tools that are not read-only', async () => {
    const { tools } = await client.listTools();
    const writes = tools.filter((t) => !t.annotations?.readOnlyHint).map((t) => t.name).sort();
    expect(writes).toEqual(['advance_progress', 'create_experiment', 'update_experiment']);
  });

  it('refuses every write until the user allows it', async () => {
    const r = await call('create_experiment', NEW());
    expect(r.isError).toBe(true);
    expect(r.text).toContain('允许 agent 写入');
    expect(db.listExperiments(projectId)).toHaveLength(0);
  });

  it('creates and updates, logged as this client and session, then back to read-only', async () => {
    allowWrites(true);
    const created = await call('create_experiment', {
      ...NEW(),
      results: { metric_names: ['Acc'], methods: [{ name: 'Ours', values: [90.1] }] },
      request_id: 'req-1',
    });
    expect(created.isError).toBe(false);
    expect(created.data.status).toBe('created');
    const exp = created.data.experiment;
    expect(exp.results).toEqual({ format: 'table', metric_names: ['Acc'], methods: [{ name: 'Ours', values: ['90.1'] }] });

    const retry = await call('create_experiment', { ...NEW(), request_id: 'req-1' });
    expect(retry.data.status).toBe('already_created');

    const stale = await call('update_experiment', { experiment_id: exp.id, status: 'done', expected_updated_at: '2000-01-01' });
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain('get_experiment');
    expect(stale.text).toContain(exp.updated_at);

    const upd = await call('update_experiment', { experiment_id: exp.id, status: 'done', expected_updated_at: exp.updated_at });
    expect(upd.data.experiment.status.id).toBe('done');

    const entries = db.listChangeLog(projectId).filter((e) => e.entity === 'experiment');
    expect(entries.every((e) => e.actor_kind === 'agent' && e.actor_name === 'Test Agent' && e.session_id === 'sess-t')).toBe(true);
    expect(() => db.getDatabase().prepare('DELETE FROM experiments').run()).toThrow(/readonly|query_only/i);
  });

  it('advances progress like the button, but never records a decision', async () => {
    allowWrites(true);
    const r = await call('advance_progress', { project_id: projectId, to_phase: '编码' });
    expect(r.isError).toBe(false);
    expect(r.data.current_phase.id).toBe('coding');
    const skip = await call('advance_progress', { project_id: projectId, to_phase: 'writing' });
    expect(skip.isError).toBe(true);
    expect(skip.text).toContain('只能推进到');
    const decision = await call('advance_progress', { project_id: projectId, to_phase: 'accepted' });
    expect(decision.text).toContain('只能由用户');
    const moved = await call('advance_progress', { project_id: projectId, to_phase: 'experiment', expected_current_phase: 'ideation' });
    expect(moved.text).toContain('get_project_overview');
  });

  it('limits a session to the configured writes per minute', async () => {
    allowWrites(true);
    for (let i = 0; i < 3; i++) expect((await call('create_experiment', { ...NEW(), name: `r${i}` }, false)).isError).toBe(false);
    const fourth = await call('create_experiment', { ...NEW(), name: 'r3' }, false);
    expect(fourth.isError).toBe(true);
    expect(fourth.text).toContain('每分钟最多 3 次');
    clock += 60_000;
    expect((await call('create_experiment', { ...NEW(), name: 'r4' }, false)).isError).toBe(false);
  });

  it('stops writing as soon as the switch is turned off', async () => {
    allowWrites(true);
    expect((await call('create_experiment', NEW())).isError).toBe(false);
    allowWrites(false);
    expect((await call('create_experiment', NEW())).isError).toBe(true);
  });
});
