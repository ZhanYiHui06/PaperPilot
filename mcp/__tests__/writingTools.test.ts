import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { cleanupTempDirs, createTempUserDataDir, dbFilePath, initTestDb, type DbModule } from '../../database/__tests__/helpers';
import { resultsToLatex } from '../../shared/resultsLatex';

// The writing tools over an in-memory transport, against a temp userData
// folder laid out like the app's (latex-projects/<project id>/...).

let db: DbModule;
let client: Client;
let projectId: string;
let userData: string;
let folder: string;
let clock = 0;

type ToolText = { content: { type: string; text: string }[]; isError?: boolean };

async function call(name: string, args: Record<string, unknown>): Promise<{ data: any; text: string; isError: boolean }> {
  clock += 60_000;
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

const file = (p: string) => readFileSync(join(folder, p), 'utf-8');

async function connect(): Promise<void> {
  const { createPaperPilotServer } = await import('../server');
  const server = createPaperPilotServer('test', { sessionId: 'sess-w', now: () => clock, userDataDir: userData });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'Writer', version: '1' });
  await Promise.all([server.connect(b), client.connect(a)]);
}

beforeEach(async () => {
  userData = createTempUserDataDir();
  db = await initTestDb(userData);
  projectId = db.createProject({ title: 'P' }).id;
  db.closeDatabase();
  db.openExistingDatabase(dbFilePath(userData), { queryOnly: true });
  folder = join(userData, 'latex-projects', projectId);
  clock = 1_000_000;
  await connect();
});

afterEach(async () => {
  await client.close();
  db.registerLatexFileAccess(null);
  db.closeDatabase();
  cleanupTempDirs();
});

const allow = (on = true) => db.withWritable(() => db.setAgentWritesAllowed(on));

describe('MCP writing tools', () => {
  it('lists the writing tools with the right read/write hints', async () => {
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((t) => [t.name, t.annotations?.readOnlyHint]));
    for (const t of ['get_writing_workspace', 'read_writing_file', 'export_results_latex']) expect(byName.get(t)).toBe(true);
    for (const t of ['write_writing_file', 'edit_writing_file', 'save_writing_version']) expect(byName.get(t)).toBe(false);
  });

  it('creates, reads, edits and replaces files, guarding against stale writes', async () => {
    const empty = await call('get_writing_workspace', { project_id: projectId });
    expect(empty.data.files).toEqual([]);
    expect(empty.data.folder).toBe(folder);

    expect((await call('write_writing_file', { project_id: projectId, path: 'main.tex', content: 'x' })).text).toContain('允许 agent 写入');
    allow();
    const created = await call('write_writing_file', { project_id: projectId, path: 'main.tex', content: '\\section{Intro}\nOld text.\n' });
    expect(created.data.created).toBe(true);

    const read = await call('read_writing_file', { project_id: projectId, path: 'main.tex' });
    expect(read.data.content).toContain('Old text.');
    expect(read.data.total_lines).toBe(3);

    expect((await call('write_writing_file', { project_id: projectId, path: 'main.tex', content: 'y' })).text).toContain('base_sha256');

    const edited = await call('edit_writing_file', { project_id: projectId, path: 'main.tex', old_text: 'Old text.', new_text: 'New text.' });
    expect(edited.isError).toBe(false);
    expect(file('main.tex')).toContain('New text.');

    const stale = await call('write_writing_file', { project_id: projectId, path: 'main.tex', content: 'z', base_sha256: read.data.sha256 });
    expect(stale.text).toContain('被改过');

    const fresh = await call('read_writing_file', { project_id: projectId, path: 'main.tex' });
    await call('write_writing_file', { project_id: projectId, path: 'main.tex', content: 'Replaced\n', base_sha256: fresh.data.sha256 });
    expect(file('main.tex')).toBe('Replaced\n');

    const ws = await call('get_writing_workspace', { project_id: projectId });
    expect(ws.data.files).toEqual([{ path: 'main.tex', bytes: 9, text: true }]);
  });

  it('refuses ambiguous edits, unsafe paths and binary or hidden files', async () => {
    allow();
    await call('write_writing_file', { project_id: projectId, path: 'a.tex', content: 'foo foo' });
    expect((await call('edit_writing_file', { project_id: projectId, path: 'a.tex', old_text: 'foo', new_text: 'bar' })).text).toContain('2 次');
    await call('edit_writing_file', { project_id: projectId, path: 'a.tex', old_text: 'foo', new_text: 'bar', replace_all: true });
    expect(file('a.tex')).toBe('bar bar');
    expect((await call('edit_writing_file', { project_id: projectId, path: 'a.tex', old_text: 'nope', new_text: 'x' })).text).toContain('找不到');

    for (const path of ['../escape.tex', '/etc/passwd.tex', '.paperpilot.json', 'sub/.hidden.tex', 'paper.pdf', 'run.sh']) {
      const r = await call('write_writing_file', { project_id: projectId, path, content: 'x' });
      expect(r.isError, path).toBe(true);
    }
    expect(existsSync(join(userData, 'latex-projects', 'escape.tex'))).toBe(false);
    expect((await call('read_writing_file', { project_id: projectId, path: '../../paperpilot.db' })).isError).toBe(true);
  });

  it('logs each write as an undoable agent change; undo refuses if the file changed since', async () => {
    allow();
    await call('write_writing_file', { project_id: projectId, path: 'main.tex', content: 'v1' });
    const v1 = await call('read_writing_file', { project_id: projectId, path: 'main.tex' });
    await call('write_writing_file', { project_id: projectId, path: 'main.tex', content: 'v2', base_sha256: v1.data.sha256 });

    const log = db.listChangeLog(projectId, 10).filter((e) => e.entity === 'latex_file');
    expect(log.map((e) => [e.op, e.actor_name, e.tool])).toEqual([
      ['update', 'Writer', 'write_writing_file'],
      ['insert', 'Writer', 'write_writing_file'],
    ]);

    // The app registers file access; undo runs there.
    db.registerLatexFileAccess({
      read: (_p, path) => (existsSync(join(folder, path)) ? readFileSync(join(folder, path), 'utf-8') : null),
      write: (_p, path, content) => (content === null ? rmSync(join(folder, path)) : writeFileSync(join(folder, path), content)),
    });
    db.withWritable(() => db.undoBatch(log[0].batch_id));
    expect(file('main.tex')).toBe('v1');

    // Edited by hand after the agent's create: undoing the create is refused, file untouched.
    writeFileSync(join(folder, 'main.tex'), 'by hand');
    expect(() => db.withWritable(() => db.undoBatch(log[1].batch_id))).toThrow(/无法撤销/);
    expect(file('main.tex')).toBe('by hand');

    // Undo the whole session: the file is put back as it was if any step fails.
    writeFileSync(join(folder, 'main.tex'), 'v1');
    db.withWritable(() => db.undoSession('sess-w'));
    expect(existsSync(join(folder, 'main.tex'))).toBe(false);
  });

  it('exports results as LaTeX and saves versions', async () => {
    db.withWritable(() =>
      db.createExperiment({
        project_id: projectId,
        name: 'Main',
        experiment_type: 'comparison',
        metrics: { metric_names: ['Acc', 'Loss'], methods: [{ name: 'Ours_v2', values: ['91.2', '0.20'] }, { name: 'Base', values: ['88', '0.31'] }] } as never,
      }),
    );
    const exp = db.listExperiments(projectId)[0];
    const r = await call('export_results_latex', { experiment_id: exp.id, caption: 'Main results', label: 'tab:main', best: { Acc: 'max', Loss: 'min' }, decimals: 1 });
    expect(r.data.latex).toContain('Ours\\_v2 & \\textbf{91.2} & \\textbf{0.2} \\\\');
    expect(r.data.latex).toContain('\\label{tab:main}');

    allow();
    expect((await call('save_writing_version', { project_id: projectId, label: 'v' })).text).toContain('还没有文件');
    await call('write_writing_file', { project_id: projectId, path: 'main.tex', content: '\\documentclass{article}' });
    const saved = await call('save_writing_version', { project_id: projectId, label: 'Intro rewrite' });
    expect(saved.data.files).toBe(1);
    const [version] = db.listLatexVersions(projectId);
    expect(version).toMatchObject({ version_label: 'Intro rewrite', ai_summary: '由 Writer 保存' });
    expect(db.listLatexVersionFiles(version.id).map((f) => f.path)).toEqual(['main.tex']);
  });

  it('follows a custom LaTeX storage folder', async () => {
    const custom = join(userData, 'elsewhere');
    mkdirSync(join(custom, projectId), { recursive: true });
    writeFileSync(join(custom, projectId, 'paper.tex'), 'hi');
    writeFileSync(join(userData, 'latex-config.json'), JSON.stringify({ storagePath: custom, engine: 'tectonic' }));
    const ws = await call('get_writing_workspace', { project_id: projectId });
    expect(ws.data.folder).toBe(join(custom, projectId));
    expect(ws.data.files.map((f: { path: string }) => f.path)).toEqual(['paper.tex']);
  });
});

describe('resultsToLatex', () => {
  it('escapes, bolds the best value and keeps missing cells visible', () => {
    const tex = resultsToLatex(
      { metric_names: ['F1 (%)', 'Time_s'], methods: [{ name: 'A&B', values: ['90%', null] }, { name: 'C', values: ['85', '3'] }] },
      { best: { 'F1 (%)': 'max', Time_s: 'min' } },
    );
    expect(tex).toContain('Method & F1 (\\%) & Time\\_s \\\\');
    expect(tex).toContain('A\\&B & \\textbf{90\\%} & -- \\\\');
    expect(tex).toContain('C & 85 & \\textbf{3} \\\\');
  });
});
