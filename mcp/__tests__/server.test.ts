import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  cleanupTempDirs,
  createTempUserDataDir,
  dbFilePath,
  initTestDb,
  type DbModule,
} from '../../database/__tests__/helpers';

// Runs the real server over an in-memory transport against a database the app
// created, reopened the way mcp/index.ts opens it (read only).

let dbModule: DbModule;
let client: Client;
let projectId: string;
let experimentId: string;
let dbPath: string;

type ToolText = { content: { type: string; text: string }[]; isError?: boolean };

async function call(name: string, args: Record<string, unknown> = {}): Promise<{ data: any; isError: boolean }> {
  const r = (await client.callTool({ name, arguments: args })) as ToolText;
  const text = r.content[0]?.text ?? '';
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    // Error results are plain text.
  }
  return { data, isError: Boolean(r.isError) };
}

beforeEach(async () => {
  const dir = createTempUserDataDir();
  dbPath = dbFilePath(dir);
  dbModule = await initTestDb(dir);
  const project = dbModule.createProject({ title: 'Diffusion paper', target_venue: 'NeurIPS', tags: ['cv'] });
  projectId = project.id;
  experimentId = dbModule.createExperiment({
    project_id: projectId,
    name: 'Main comparison',
    experiment_type: 'comparison',
    dataset: 'ImageNet',
    status: 'done',
    metrics: { dataset: 'ImageNet', metric_names: ['FID'], methods: [{ name: 'Ours', values: ['2.1'] }] },
  }).id;
  dbModule.createExperiment({
    project_id: projectId,
    name: 'Ablation',
    experiment_type: 'ablation',
    status: 'running',
    metrics: { acc: 0.9 },
  });
  dbModule.closeDatabase();
  dbModule.openExistingDatabase(dbPath, { queryOnly: true });

  const { createPaperPilotServer } = await import('../server');
  const server = createPaperPilotServer('0.0.0-test');
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
});

afterEach(async () => {
  await client.close();
  dbModule.closeDatabase();
  cleanupTempDirs();
});

describe('MCP server read tools', () => {
  it('lists five read-only tools', async () => {
    const { tools } = (await client.listTools()) as { tools: { name: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }[] };
    const reads = tools.filter((t) => t.annotations?.readOnlyHint);
    expect(reads.map((t) => t.name).sort()).toEqual([
      'get_experiment',
      'get_project_overview',
      'list_experiments',
      'list_projects',
      'list_submission_emails',
    ]);
    for (const t of tools) {
      expect(t.annotations?.destructiveHint).toBe(false);
    }
  });

  it('lists projects and gives an overview with the next phases', async () => {
    const list = await call('list_projects');
    expect(list.isError).toBe(false);
    expect(list.data.projects).toHaveLength(1);
    expect(list.data.projects[0]).toMatchObject({ id: projectId, title: 'Diffusion paper' });

    const overview = await call('get_project_overview', { project_id: projectId });
    expect(overview.isError).toBe(false);
    expect(overview.data.progress.flow_ended).toBe(false);
    expect(overview.data.progress.can_advance_to.length).toBeGreaterThan(0);
    expect(overview.data.latest_experiments).toHaveLength(2);
  });

  it('filters experiments by status', async () => {
    const r = await call('list_experiments', { project_id: projectId, status: 'done' });
    expect(r.data.experiments.map((e: { name: string }) => e.name)).toEqual(['Main comparison']);
  });

  it('returns results in one shape for table and key/value records', async () => {
    const table = await call('get_experiment', { experiment_id: experimentId });
    expect(table.data.experiment.results).toEqual({
      format: 'table',
      metric_names: ['FID'],
      methods: [{ name: 'Ours', values: ['2.1'] }],
    });
    const all = await call('list_experiments', { project_id: projectId });
    const ablation = all.data.experiments.find((e: { name: string }) => e.name === 'Ablation');
    const kv = await call('get_experiment', { experiment_id: ablation.id });
    expect(kv.data.experiment.results).toEqual({ format: 'key_value', values: { acc: 0.9 } });
  });

  it('answers unknown ids with an error that says what to do', async () => {
    const r = await call('get_experiment', { experiment_id: 'nope' });
    expect(r.isError).toBe(true);
    expect(String(r.data)).toContain('list_experiments');
    const p = await call('get_project_overview', { project_id: 'nope' });
    expect(p.isError).toBe(true);
  });

  it('runs on a connection that refuses writes', () => {
    expect(() => dbModule.getDatabase().prepare(`DELETE FROM experiments`).run()).toThrow(/readonly|query_only/i);
  });
});

describe('openExistingDatabase', () => {
  it('refuses a database with another schema version', () => {
    dbModule.closeDatabase();
    // Bump the version on a writable connection, then try to open it as the MCP server would.
    dbModule.openExistingDatabase(dbPath);
    dbModule.getDatabase().pragma('user_version = 99');
    dbModule.closeDatabase();
    expect(() => dbModule.openExistingDatabase(dbPath, { queryOnly: true })).toThrow(dbModule.SchemaVersionError);
    // Leave a connection open for afterEach.
    dbModule.initDatabase({ dbPath: dbPath + '.other' });
  });

  it('never creates a missing file', () => {
    dbModule.closeDatabase();
    expect(() => dbModule.openExistingDatabase(dbPath + '.missing')).toThrow();
    dbModule.initDatabase({ dbPath: dbPath + '.other' });
  });
});
