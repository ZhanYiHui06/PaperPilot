import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { cleanupTempDirs, createTempUserDataDir, dbFilePath, initTestDb, type DbModule } from './helpers';
import { RECORD_FORMAT_VERSION } from '../../shared/agentRecord';
import type { ChangeLogEntry } from '../../shared/types';

type Records = typeof import('../records');

let db: DbModule;
let records: Records;
let projectId: string;
let dir: string;

const source = { client: 'Claude Code', session_id: 'sess-1', tool: 'test' };

function create(extra: Record<string, unknown> = {}, recordId: string = crypto.randomUUID()) {
  return records.applyRecord({
    format_version: RECORD_FORMAT_VERSION,
    record_id: recordId,
    op: 'create_experiment',
    project_id: projectId,
    experiment_id: crypto.randomUUID(),
    source,
    payload: { name: 'Baseline', experiment_type: 'comparison', ...extra },
  });
}

function update(experimentId: string, payload: Record<string, unknown>, base?: string | null) {
  return records.applyRecord({
    format_version: RECORD_FORMAT_VERSION,
    record_id: crypto.randomUUID(),
    op: 'update_experiment',
    experiment_id: experimentId,
    base_updated_at: base ?? null,
    source,
    payload,
  });
}

function log(): ChangeLogEntry[] {
  return db.getDatabase().prepare('SELECT * FROM change_log ORDER BY id').all() as ChangeLogEntry[];
}

beforeEach(async () => {
  dir = createTempUserDataDir();
  db = await initTestDb(dir);
  records = await import('../records');
  projectId = db.createProject({ title: 'P' }).id;
});

afterEach(() => {
  db.closeDatabase();
  cleanupTempDirs();
});

describe('applyRecord', () => {
  it('creates an experiment as the agent, once per record_id', () => {
    const first = create({ results: { metric_names: ['Acc'], methods: [{ name: 'Ours', values: [91.2] }] } }, 'r-1');
    expect(first.status).toBe('applied');
    expect(first.experiment.metrics).toEqual({ dataset: null, metric_names: ['Acc'], methods: [{ name: 'Ours', values: ['91.2'] }] });
    const again = create({}, 'r-1');
    expect(again.status).toBe('duplicate');
    expect(again.experiment.id).toBe(first.experiment.id);
    expect(db.listExperiments(projectId)).toHaveLength(1);

    const entry = log().find((e) => e.entity === 'experiment')!;
    expect(entry).toMatchObject({ actor_kind: 'agent', actor_name: 'Claude Code', session_id: 'sess-1', batch_id: first.batch_id });
  });

  it('refuses a stale expected updated_at and changes nothing', () => {
    const { experiment } = create();
    db.updateExperiment(experiment.id, { notes: 'edited by a person' });
    expect(() => update(experiment.id, { fields: { status: 'done' } }, experiment.updated_at)).toThrow(records.ExperimentConflictError);
    expect(db.getExperiment(experiment.id)!.status).toBe('running');
  });

  it('needs expected updated_at to change fields, but not to append rows', () => {
    const { experiment } = create();
    expect(() => update(experiment.id, { fields: { status: 'done' } })).toThrow(/expected_updated_at/);
    const r = update(experiment.id, { append_results: { metric_names: ['Acc', 'F1'], methods: [{ name: 'A', values: [1, 2] }] } });
    expect(r.experiment.metrics).toMatchObject({ metric_names: ['Acc', 'F1'] });
    const r2 = update(r.experiment.id, { append_results: { methods: [{ name: 'B', values: ['3', '4'] }] } });
    expect((r2.experiment.metrics as { methods: unknown[] }).methods).toHaveLength(2);
  });

  it('explains row-width, missing-table, name-clash and key/value problems', () => {
    const { experiment } = create({ results: { metric_names: ['Acc'], methods: [{ name: 'Ours', values: [1] }] } });
    expect(() => update(experiment.id, { append_results: { methods: [{ name: 'X', values: [1, 2] }] } })).toThrow(/1 个指标列/);
    expect(() => update(experiment.id, { append_results: { methods: [{ name: 'Ours', values: [2] }] } })).toThrow(/已经有方法/);
    const bare = create().experiment;
    expect(() => update(bare.id, { append_results: { methods: [{ name: 'X', values: [1] }] } })).toThrow(/metric_names/);
    const kv = db.createExperiment({ project_id: projectId, name: 'old', experiment_type: 'other', metrics: { acc: 0.9 } });
    expect(() => update(kv.id, { append_results: { metric_names: ['Acc'], methods: [{ name: 'X', values: [1] }] } })).toThrow(/键值格式/);
  });

  it('rejects unknown format versions and ops', () => {
    expect(() => records.applyRecord({ format_version: 99 })).toThrow(/格式版本/);
    expect(() =>
      records.applyRecord({ format_version: 1, record_id: 'x', experiment_id: 'e', op: 'delete_experiment', payload: {} }),
    ).toThrow(/不认识的操作/);
  });
});

describe('undo', () => {
  it('undoes an agent create and an agent update', () => {
    const { experiment, batch_id } = create();
    const upd = update(experiment.id, { fields: { status: 'done', notes: 'n' } }, experiment.updated_at);
    db.undoBatch(upd.batch_id!);
    expect(db.getExperiment(experiment.id)).toMatchObject({ status: 'running', notes: null });
    db.undoBatch(batch_id!);
    expect(db.getExperiment(experiment.id)).toBeNull();
    expect(() => db.undoBatch(batch_id!)).toThrow(/已经撤销过/);
  });

  it('refuses to undo over a later human edit, and writes nothing', () => {
    const { experiment } = create();
    const upd = update(experiment.id, { fields: { status: 'done' } }, experiment.updated_at);
    db.updateExperiment(experiment.id, { notes: 'person was here' });
    const before = log().length;
    expect(() => db.undoBatch(upd.batch_id!)).toThrow(db.UndoConflictError);
    expect(db.getExperiment(experiment.id)).toMatchObject({ status: 'done', notes: 'person was here' });
    expect(log()).toHaveLength(before);
  });

  it('undoes a whole progress advance as one action', () => {
    const nodesBefore = db.listProgressNodes(projectId).map((n) => [n.id, n.status]);
    const actor = { kind: 'agent' as const, name: 'Codex', session_id: 'sess-2', tool: 'advance_progress' };
    db.advanceProgress(projectId, 'coding', actor);
    expect(db.getProject(projectId)!.phase).toBe('coding');
    const batch = log().filter((e) => e.session_id === 'sess-2').map((e) => e.batch_id);
    expect(new Set(batch).size).toBe(1);
    db.undoBatch(batch[0]);
    expect(db.listProgressNodes(projectId).map((n) => [n.id, n.status])).toEqual(nodesBefore);
    expect(db.getProject(projectId)!.phase).toBe('ideation');
  });

  it('undoes a session newest first, all or nothing', () => {
    const a = create().experiment;
    update(a.id, { fields: { status: 'done' } }, a.updated_at);
    create({ name: 'Second' });
    expect(db.undoSession('sess-1')).toBeGreaterThanOrEqual(3);
    expect(db.listExperiments(projectId)).toHaveLength(0);

    const b = create().experiment;
    create({ name: 'Third' });
    db.updateExperiment(b.id, { notes: 'human' });
    expect(() => db.undoSession('sess-1')).toThrow(db.UndoConflictError);
    expect(db.listExperiments(projectId)).toHaveLength(2);
  });
});

describe('agent write switch', () => {
  it('is off by default and stored in the database', () => {
    expect(db.getAgentConfig().allow_writes).toBe(false);
    expect(db.setAgentWritesAllowed(true).allow_writes).toBe(true);
    expect(db.getAgentConfig().allow_writes).toBe(true);
  });
});

describe('schema 2+ migration', () => {
  it('adds batch_id to an existing change log', async () => {
    db.createExperiment({ project_id: projectId, name: 'x', experiment_type: 'other' });
    db.closeDatabase();
    const raw = new Database(dbFilePath(dir));
    raw.exec('DROP INDEX idx_change_log_batch');
    raw.exec('ALTER TABLE change_log DROP COLUMN batch_id');
    raw.pragma('user_version = 1');
    raw.close();
    db = await initTestDb(dir);
    expect(db.getSchemaVersion()).toBe(db.SCHEMA_VERSION);
    const rows = log();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => typeof r.batch_id === 'string' && r.batch_id.length > 0)).toBe(true);
  });
});

describe('experiment versions', () => {
  it('moves updated_at strictly forward, even within one millisecond', () => {
    const e = db.createExperiment({ project_id: projectId, name: 'v', experiment_type: 'other' });
    let prev = e.updated_at;
    for (let i = 0; i < 20; i++) {
      const next = db.updateExperiment(e.id, { notes: String(i) }).updated_at;
      expect(next > prev).toBe(true);
      prev = next;
    }
  });
});

describe('base_record_id', () => {
  function updateOnRecord(experimentId: string, payload: Record<string, unknown>, baseRecordId: string, recordId: string = crypto.randomUUID()) {
    return records.applyRecord({
      format_version: RECORD_FORMAT_VERSION,
      record_id: recordId,
      op: 'update_experiment',
      experiment_id: experimentId,
      base_record_id: baseRecordId,
      source,
      payload,
    });
  }

  it('changes fields on top of an earlier record from the same source', () => {
    const { experiment } = create({}, 'c-1');
    const appended = updateOnRecord(experiment.id, { append_results: { metric_names: ['Acc'], methods: [{ name: 'A', values: [1] }] } }, 'c-1', 'u-1');
    const done = updateOnRecord(appended.experiment.id, { fields: { status: 'done' } }, 'u-1');
    expect(done.experiment.status).toBe('done');
  });

  it('is a conflict when someone changed the experiment after that record, or it was undone', () => {
    const { experiment, batch_id } = create({}, 'c-2');
    db.updateExperiment(experiment.id, { notes: 'person' });
    expect(() => updateOnRecord(experiment.id, { fields: { status: 'done' } }, 'c-2')).toThrow(records.ExperimentConflictError);

    const other = create({}, 'c-3');
    db.undoBatch(other.batch_id!);
    expect(() => updateOnRecord(other.experiment.id, { fields: { status: 'done' } }, 'c-3')).toThrow();
    expect(batch_id).toBeTruthy();
  });
});
