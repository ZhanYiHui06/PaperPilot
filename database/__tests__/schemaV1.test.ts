import { readFileSync } from 'fs';
import { join } from 'path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanupTempDirs,
  columnNames,
  createTempUserDataDir,
  dbFilePath,
  initTestDb,
  type DbModule,
} from './helpers';
import type { ChangeActor } from '../../shared/types';

// No vi.mock('electron') here on purpose: database/db.ts must load without Electron,
// because the MCP server process opens the same database through it.

let dbModule: DbModule | null = null;

afterEach(() => {
  dbModule?.getDatabase().close();
  dbModule = null;
  cleanupTempDirs();
});

const AGENT: ChangeActor = { kind: 'agent', name: 'Claude Code', session_id: 's-1', tool: 'update_experiment' };

describe('schema 1 basics', () => {
  it('does not import Electron from db.ts', () => {
    const source = readFileSync(join(__dirname, '..', 'db.ts'), 'utf-8');
    expect(source).not.toMatch(/from 'electron'/);
  });

  it('records the schema version and waits for locks instead of failing', async () => {
    dbModule = await initTestDb(createTempUserDataDir());
    expect(dbModule.getSchemaVersion()).toBe(dbModule.SCHEMA_VERSION);
    expect(dbModule.getDatabase().pragma('busy_timeout', { simple: true })).toBe(5000);
    expect(dbModule.getDatabase().pragma('journal_mode', { simple: true })).toBe('wal');
  });
});

describe('experiment migration', () => {
  it('adds updated_at and maps free-text statuses, keeping the original words in the notes', async () => {
    const userDataDir = createTempUserDataDir();
    const old = new Database(dbFilePath(userDataDir));
    old.exec(`
      CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, phase TEXT NOT NULL DEFAULT 'ideation',
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')), status TEXT NOT NULL DEFAULT 'active');
      CREATE TABLE experiments (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL,
        experiment_type TEXT NOT NULL, dataset TEXT, model TEXT, hyperparameters TEXT, metrics TEXT, notes TEXT,
        status TEXT NOT NULL DEFAULT 'running', created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')));
      INSERT INTO projects (id, title) VALUES ('p1', 'P');
      INSERT INTO experiments (id, project_id, name, experiment_type, status, notes, created_at) VALUES
        ('e1', 'p1', 'a', 'other', 'running', NULL, '2026-01-01 10:00:00'),
        ('e2', 'p1', 'b', 'other', '已完成', 'baseline', '2026-01-02 10:00:00'),
        ('e3', 'p1', 'c', 'other', 'OOM error', NULL, '2026-01-03 10:00:00'),
        ('e4', 'p1', 'd', 'other', '待跑', NULL, '2026-01-04 10:00:00'),
        ('e5', 'p1', 'e', 'other', '调参中', NULL, '2026-01-05 10:00:00');
    `);
    old.close();

    dbModule = await initTestDb(userDataDir);
    expect(columnNames(dbModule.getDatabase(), 'experiments')).toContain('updated_at');

    const byId = Object.fromEntries(dbModule.listExperiments('p1').map((e) => [e.id, e]));
    expect(byId.e1.status).toBe('running');
    expect(byId.e1.notes).toBeNull();
    expect(byId.e1.updated_at).toBe('2026-01-01 10:00:00');
    expect(byId.e2.status).toBe('done');
    expect(byId.e2.notes).toBe('baseline\n\n原状态：已完成');
    expect(byId.e3.status).toBe('failed');
    expect(byId.e4.status).toBe('planned');
    expect(byId.e5.status).toBe('running');
    expect(byId.e5.notes).toBe('原状态：调参中');

    // Running the migration again changes nothing.
    dbModule.getDatabase().close();
    dbModule = await initTestDb(userDataDir);
    expect(dbModule.getExperiment('e2')?.notes).toBe('baseline\n\n原状态：已完成');
  });
});

describe('change log', () => {
  it('logs experiment writes with before and after rows and the actor', async () => {
    dbModule = await initTestDb(createTempUserDataDir());
    const project = dbModule.createProject({ title: 'P' });

    const created = dbModule.createExperiment({
      project_id: project.id,
      name: 'baseline',
      experiment_type: 'comparison',
    });
    expect(created.status).toBe('running');
    expect(created.updated_at).toBeTruthy();

    const updated = dbModule.updateExperiment(created.id, { status: 'done' }, AGENT);
    expect(updated.status).toBe('done');
    dbModule.deleteExperiment(created.id);

    const log = dbModule.listChangeLog(project.id).filter((e) => e.entity === 'experiment');
    expect(log.map((e) => e.op)).toEqual(['delete', 'update', 'insert']);

    const [del, upd, ins] = log;
    expect(ins.actor_kind).toBe('human');
    expect(ins.before_json).toBeNull();
    expect(JSON.parse(ins.after_json!).name).toBe('baseline');

    expect(upd.actor_kind).toBe('agent');
    expect(upd.actor_name).toBe('Claude Code');
    expect(upd.session_id).toBe('s-1');
    expect(upd.tool).toBe('update_experiment');
    expect(JSON.parse(upd.before_json!).status).toBe('running');
    expect(JSON.parse(upd.after_json!).status).toBe('done');

    expect(del.after_json).toBeNull();
    expect(JSON.parse(del.before_json!).id).toBe(created.id);
  });

  it('rejects an unknown status and an unknown experiment without logging', async () => {
    dbModule = await initTestDb(createTempUserDataDir());
    const project = dbModule.createProject({ title: 'P' });
    const exp = dbModule.createExperiment({ project_id: project.id, name: 'x', experiment_type: 'other' });

    expect(() =>
      dbModule!.updateExperiment(exp.id, { status: 'finished' as never }),
    ).toThrow(/实验状态只能是/);
    expect(() => dbModule!.updateExperiment('missing', { name: 'y' })).toThrow(/实验不存在/);
    expect(dbModule.listChangeLog(project.id).filter((e) => e.entity === 'experiment')).toHaveLength(1);
  });

  it('logs every node and the project phase in a progress action', async () => {
    dbModule = await initTestDb(createTempUserDataDir());
    const project = dbModule.createProject({ title: 'P' });

    dbModule.advanceProgress(project.id, 'coding', AGENT);

    const log = dbModule.listChangeLog(project.id);
    expect(log.map((e) => `${e.entity}:${e.op}`)).toEqual([
      'project:update',
      'progress_node:update',
      'progress_node:update',
    ]);
    expect(log.every((e) => e.actor_kind === 'agent')).toBe(true);
    expect(JSON.parse(log[0].after_json!).phase).toBe('coding');
  });

  it('logs each deleted node when going back out of a branch', async () => {
    dbModule = await initTestDb(createTempUserDataDir());
    const project = dbModule.createProject({ title: 'P' });
    for (const phase of ['coding', 'experiment', 'writing', 'pending_submit', 'submitted', 'rejected'] as const) {
      dbModule.advanceProgress(project.id, phase);
    }
    dbModule.createProgressBranch(project.id, '转投', 'pending_submit');
    const before = dbModule.listChangeLog(project.id).length;

    dbModule.goBackProgress(project.id);

    const added = dbModule.listChangeLog(project.id).slice(0, dbModule.listChangeLog(project.id).length - before);
    expect(added.filter((e) => e.op === 'delete')).toHaveLength(1);
    expect(added.find((e) => e.op === 'delete')?.entity).toBe('progress_node');
  });
});
