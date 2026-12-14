// Apply an agent write record (shared/agentRecord.ts) to the database: the one
// write path for local MCP tools and, later, remote outbox records.
//
// Each record is applied in one IMMEDIATE transaction together with its
// inbox_applied row, so a record retried after a crash or a lost reply changes
// nothing the second time and returns what the first time made.

import {
  appendRows,
  RecordError,
  validateRecord,
  type AgentRecord,
  type ExperimentFields,
  type ResultsTable,
} from '../shared/agentRecord';
import type { ChangeActor, Experiment } from '../shared/types';
import {
  createExperiment,
  findAppliedRecord,
  getDatabase,
  getExperiment,
  getProject,
  inBatch,
  latestChangeBatch,
  markRecordApplied,
  updateExperiment,
} from './db';

export interface ApplyResult {
  /** 'duplicate': this record_id was applied before; nothing changed now. */
  status: 'applied' | 'duplicate';
  experiment: Experiment;
  batch_id: string | null;
}

/** The experiment changed since the agent read it. */
export class ExperimentConflictError extends Error {
  constructor(readonly current: Experiment) {
    super(
      `实验「${current.name}」在你读取之后被改过（现在的 updated_at 是 ${current.updated_at}）。` +
        '请重新调用 get_experiment 看最新内容，确认你的改动仍然需要，再带上新的 updated_at 重试。',
    );
    this.name = 'ExperimentConflictError';
  }
}

export function actorFor(record: AgentRecord): ChangeActor {
  const { host, client, session_id, tool } = record.source;
  const name = host ? `${client ?? 'agent'} @ ${host}` : (client ?? 'agent');
  return { kind: 'agent', name, session_id: session_id ?? null, tool: tool ?? record.op };
}

/** The stored results as a table, or null; key/value results are not a table. */
function storedTable(metrics: Record<string, unknown> | null): ResultsTable | null | 'key_value' {
  if (!metrics) return null;
  const m = metrics as { metric_names?: unknown; methods?: unknown };
  if (Array.isArray(m.metric_names) && Array.isArray(m.methods)) {
    return {
      metric_names: m.metric_names.map(String),
      methods: (m.methods as { name?: unknown; values?: unknown }[]).map((r) => ({
        name: String(r?.name ?? ''),
        values: Array.isArray(r?.values) ? r.values.map(String) : [],
      })),
    };
  }
  return 'key_value';
}

/** The app stores a table as { dataset, metric_names, methods }. */
function toMetrics(table: ResultsTable | null, dataset: string | null | undefined): Record<string, unknown> | null {
  return table ? { dataset: dataset ?? null, metric_names: table.metric_names, methods: table.methods } : null;
}

function experimentInput(f: ExperimentFields, dataset: string | null | undefined): Partial<Experiment> {
  const input: Partial<Experiment> = {};
  if (f.name !== undefined) input.name = f.name;
  if (f.experiment_type !== undefined) input.experiment_type = f.experiment_type;
  if (f.dataset !== undefined) input.dataset = f.dataset;
  if (f.model !== undefined) input.model = f.model;
  if (f.hyperparameters !== undefined) input.hyperparameters = f.hyperparameters;
  if (f.notes !== undefined) input.notes = f.notes;
  if (f.status !== undefined) input.status = f.status;
  if (f.results !== undefined) input.metrics = toMetrics(f.results, dataset);
  return input;
}

function apply(record: AgentRecord, batchId: string): Experiment {
  const actor = actorFor(record);
  if (record.op === 'create_experiment') {
    if (!getProject(record.project_id)) {
      throw new RecordError(`没有 ID 为 ${record.project_id} 的项目。先调用 list_projects 查看可用的项目 ID。`);
    }
    if (getExperiment(record.experiment_id)) {
      throw new RecordError(`实验 ID ${record.experiment_id} 已被占用，请换一个新的 ID。`);
    }
    const input = experimentInput(record.payload, record.payload.dataset);
    const created = createExperiment(
      { ...input, id: record.experiment_id, project_id: record.project_id, status: input.status ?? 'running' },
      actor,
    );
    markRecordApplied(record.record_id, record.op, created.id, batchId);
    return created;
  }

  const current = getExperiment(record.experiment_id);
  if (!current) {
    throw new RecordError(`没有 ID 为 ${record.experiment_id} 的实验。先调用 list_experiments 查看可用的实验 ID。`);
  }
  if (record.base_updated_at && record.base_updated_at !== current.updated_at) {
    throw new ExperimentConflictError(current);
  }
  if (record.base_record_id) {
    // The experiment must still be exactly what that record left: its newest
    // change is the batch that applied it (not a later edit, and not undone).
    const base = findAppliedRecord(record.base_record_id);
    if (!base?.batch_id || latestChangeBatch('experiment', current.id) !== base.batch_id) {
      throw new ExperimentConflictError(current);
    }
  }
  const fields = record.payload.fields ?? {};
  const dataset = fields.dataset !== undefined ? fields.dataset : current.dataset;
  const input = experimentInput(fields, dataset);

  const append = record.payload.append_results;
  if (append) {
    const base = fields.results !== undefined ? fields.results : storedTable(current.metrics);
    if (base === 'key_value') {
      throw new RecordError(
        '这个实验的结果是旧的键值格式，不是表格，不能追加行。请用 results 传一张完整的表来替换（需要 expected_updated_at）。',
      );
    }
    input.metrics = toMetrics(appendRows(base, append), dataset);
  } else if (fields.dataset !== undefined && fields.results === undefined) {
    // Keep the table's dataset label in step with the experiment's.
    const table = storedTable(current.metrics);
    if (table && table !== 'key_value') input.metrics = toMetrics(table, dataset);
  }

  const updated = updateExperiment(record.experiment_id, input, actor);
  markRecordApplied(record.record_id, record.op, updated.id, batchId);
  return updated;
}

/** Validate and apply one record. Throws RecordError or ExperimentConflictError. */
export function applyRecord(input: unknown): ApplyResult {
  const record = validateRecord(input);
  const run = getDatabase().transaction((): ApplyResult => {
    const done = findAppliedRecord(record.record_id);
    if (done) {
      const experiment = done.entity_id ? getExperiment(done.entity_id) : null;
      if (!experiment) {
        throw new RecordError(`记录 ${record.record_id} 之前已经应用过，但对应的实验已不存在。`);
      }
      return { status: 'duplicate', experiment, batch_id: null };
    }
    return inBatch((batchId) => ({ status: 'applied', experiment: apply(record, batchId), batch_id: batchId }));
  });
  return run.immediate();
}
