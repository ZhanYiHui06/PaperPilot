// The write record: one change an agent asks PaperPilot to make to experiments.
// Local MCP write tools build one and hand it to applyRecord(); remote GPU
// servers will drop the same JSON into their outbox. One format, one write path,
// so validation, conflict checks and the change log never fork.
//
// Validation messages are written for the agent: they say what to do instead.

import { EXPERIMENT_STATUSES, isExperimentStatus } from './experimentStatus';
import type { ExperimentStatus, ExperimentType } from './types';

/** Bump when the record shape changes. Separate from the database's user_version. */
export const RECORD_FORMAT_VERSION = 1;

export const EXPERIMENT_TYPES: readonly ExperimentType[] = ['comparison', 'ablation', 'sensitivity', 'other'];

const LIMITS = {
  name: 200,
  shortText: 200,
  notes: 20_000,
  metricNames: 50,
  methods: 500,
  cell: 100,
  jsonBytes: 50_000,
};

export interface RecordSource {
  /** Remote host name; null for this machine. */
  host?: string | null;
  /** Agent client as it named itself, e.g. "Claude Code". A label, not an identity. */
  client?: string | null;
  session_id?: string | null;
  tool?: string | null;
}

export interface ResultsTable {
  metric_names: string[];
  methods: { name: string; values: string[] }[];
}

export interface ExperimentFields {
  name?: string;
  experiment_type?: ExperimentType;
  dataset?: string | null;
  model?: string | null;
  hyperparameters?: Record<string, unknown> | null;
  notes?: string | null;
  status?: ExperimentStatus;
  /** Replaces the whole results table; null clears it. */
  results?: ResultsTable | null;
}

interface RecordBase {
  format_version: number;
  /** Unique per change; a record already applied is not applied again. */
  record_id: string;
  source: RecordSource;
  experiment_id: string;
}

export interface CreateExperimentRecord extends RecordBase {
  op: 'create_experiment';
  project_id: string;
  payload: ExperimentFields & { name: string; experiment_type: ExperimentType };
}

export interface UpdateExperimentRecord extends RecordBase {
  op: 'update_experiment';
  /** The updated_at the agent last read. */
  base_updated_at?: string | null;
  /**
   * Or: the version is whatever this earlier record (from the same source) left.
   * Lets a remote agent change an experiment it created or changed before
   * PaperPilot has synced, without knowing the updated_at. One of the two is
   * required when payload.fields is set.
   */
  base_record_id?: string | null;
  payload: {
    fields?: ExperimentFields;
    /** Rows added to the results table; never changes existing rows. */
    append_results?: { metric_names?: string[]; methods: ResultsTable['methods'] };
  };
}

export type AgentRecord = CreateExperimentRecord | UpdateExperimentRecord;

export class RecordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecordError';
  }
}

// ─── Validation ───

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function text(v: unknown, field: string, max: number, required = false): string | null | undefined {
  if (v === undefined) {
    if (required) throw new RecordError(`缺少 ${field}`);
    return undefined;
  }
  if (v === null) {
    if (required) throw new RecordError(`${field} 不能为空`);
    return null;
  }
  if (typeof v !== 'string') throw new RecordError(`${field} 必须是字符串`);
  const s = v.trim();
  if (required && !s) throw new RecordError(`${field} 不能为空`);
  if (s.length > max) throw new RecordError(`${field} 太长了（最多 ${max} 个字符）`);
  return s;
}

function cell(v: unknown, where: string): string {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string') throw new RecordError(`${where} 必须是数字或字符串`);
  if (v.length > LIMITS.cell) throw new RecordError(`${where} 太长了`);
  return v.trim();
}

function metricNames(v: unknown, field: string): string[] {
  if (!Array.isArray(v) || v.length === 0) throw new RecordError(`${field} 必须是非空数组`);
  if (v.length > LIMITS.metricNames) throw new RecordError(`${field} 最多 ${LIMITS.metricNames} 列`);
  const names = v.map((n, i) => cell(n, `${field}[${i}]`));
  if (names.some((n) => !n)) throw new RecordError(`${field} 里不能有空的指标名`);
  if (new Set(names).size !== names.length) throw new RecordError(`${field} 里有重复的指标名`);
  return names;
}

function methodRows(v: unknown, width: number, field: string): ResultsTable['methods'] {
  if (!Array.isArray(v) || v.length === 0) throw new RecordError(`${field} 必须是非空数组`);
  if (v.length > LIMITS.methods) throw new RecordError(`${field} 最多 ${LIMITS.methods} 行`);
  const rows = v.map((row, i) => {
    if (!isObj(row)) throw new RecordError(`${field}[${i}] 必须是 { name, values }`);
    const name = text(row.name, `${field}[${i}].name`, LIMITS.shortText, true)!;
    if (!Array.isArray(row.values)) throw new RecordError(`${field}[${i}].values 必须是数组`);
    if (row.values.length !== width) {
      throw new RecordError(
        `${field}[${i}]（${name}）有 ${row.values.length} 个数值，但表里有 ${width} 个指标列。每行的数值要和 metric_names 一一对应。`,
      );
    }
    return { name, values: row.values.map((x, j) => cell(x, `${field}[${i}].values[${j}]`)) };
  });
  const names = rows.map((r) => r.name);
  if (new Set(names).size !== names.length) throw new RecordError(`${field} 里有重名的方法`);
  return rows;
}

export function parseResultsTable(v: unknown, field = 'results'): ResultsTable | null | undefined {
  if (v === undefined || v === null) return v;
  if (!isObj(v)) throw new RecordError(`${field} 必须是 { metric_names, methods }`);
  const names = metricNames(v.metric_names, `${field}.metric_names`);
  return { metric_names: names, methods: methodRows(v.methods, names.length, `${field}.methods`) };
}

function fields(v: unknown, field: string, creating: boolean): ExperimentFields {
  if (!isObj(v)) throw new RecordError(`${field} 必须是对象`);
  const out: ExperimentFields = {};
  const name = text(v.name, `${field}.name`, LIMITS.name, creating || v.name !== undefined);
  if (name === null) throw new RecordError(`${field}.name 不能为空`);
  if (name !== undefined) out.name = name;

  if (v.experiment_type !== undefined || creating) {
    if (!EXPERIMENT_TYPES.includes(v.experiment_type as ExperimentType)) {
      throw new RecordError(`${field}.experiment_type 只能是：${EXPERIMENT_TYPES.join('、')}`);
    }
    out.experiment_type = v.experiment_type as ExperimentType;
  }
  for (const key of ['dataset', 'model'] as const) {
    const t = text(v[key], `${field}.${key}`, LIMITS.shortText);
    if (t !== undefined) out[key] = t || null;
  }
  const notes = text(v.notes, `${field}.notes`, LIMITS.notes);
  if (notes !== undefined) out.notes = notes || null;

  if (v.hyperparameters !== undefined) {
    if (v.hyperparameters !== null && !isObj(v.hyperparameters)) {
      throw new RecordError(`${field}.hyperparameters 必须是对象，例如 {"lr": 0.001}`);
    }
    if (JSON.stringify(v.hyperparameters).length > LIMITS.jsonBytes) {
      throw new RecordError(`${field}.hyperparameters 太大了`);
    }
    out.hyperparameters = v.hyperparameters as Obj | null;
  }
  if (v.status !== undefined) {
    if (!isExperimentStatus(v.status)) {
      throw new RecordError(`${field}.status 只能是：${EXPERIMENT_STATUSES.join('、')}`);
    }
    out.status = v.status;
  }
  const results = parseResultsTable(v.results, `${field}.results`);
  if (results !== undefined) out.results = results;
  return out;
}

/** Check a record from any source and return it in canonical form. */
export function validateRecord(input: unknown): AgentRecord {
  if (!isObj(input)) throw new RecordError('记录必须是 JSON 对象');
  if (input.format_version !== RECORD_FORMAT_VERSION) {
    throw new RecordError(
      `记录格式版本是 ${String(input.format_version)}，这个 PaperPilot 只认 ${RECORD_FORMAT_VERSION}。请更新 PaperPilot 或远端工具。`,
    );
  }
  const record_id = text(input.record_id, 'record_id', LIMITS.shortText, true)!;
  const experiment_id = text(input.experiment_id, 'experiment_id', LIMITS.shortText, true)!;
  const src = isObj(input.source) ? input.source : {};
  const source: RecordSource = {
    host: text(src.host, 'source.host', LIMITS.shortText) ?? null,
    client: text(src.client, 'source.client', LIMITS.shortText) ?? null,
    session_id: text(src.session_id, 'source.session_id', LIMITS.shortText) ?? null,
    tool: text(src.tool, 'source.tool', LIMITS.shortText) ?? null,
  };
  const base = { format_version: RECORD_FORMAT_VERSION, record_id, experiment_id, source };

  if (input.op === 'create_experiment') {
    const project_id = text(input.project_id, 'project_id', LIMITS.shortText, true)!;
    const payload = fields(input.payload, 'payload', true) as CreateExperimentRecord['payload'];
    return { ...base, op: 'create_experiment', project_id, payload };
  }
  if (input.op === 'update_experiment') {
    if (!isObj(input.payload)) throw new RecordError('payload 必须是对象');
    const payload: UpdateExperimentRecord['payload'] = {};
    if (input.payload.fields !== undefined) {
      const f = fields(input.payload.fields, 'payload.fields', false);
      if (Object.keys(f).length > 0) payload.fields = f;
    }
    const append = input.payload.append_results;
    if (append !== undefined) {
      if (!isObj(append)) throw new RecordError('append_results 必须是 { methods, metric_names? }');
      const names =
        append.metric_names === undefined ? undefined : metricNames(append.metric_names, 'append_results.metric_names');
      // Row width is checked against the table when the record is applied.
      if (!Array.isArray(append.methods) || append.methods.length === 0) {
        throw new RecordError('append_results.methods 必须是非空数组');
      }
      payload.append_results = { metric_names: names, methods: append.methods as ResultsTable['methods'] };
    }
    if (!payload.fields && !payload.append_results) {
      throw new RecordError('没有要改的内容：请至少传一个字段，或 append_results');
    }
    const baseUpdated = text(input.base_updated_at, 'base_updated_at', LIMITS.shortText);
    const baseRecord = text(input.base_record_id, 'base_record_id', LIMITS.shortText);
    if (payload.fields && !baseUpdated && !baseRecord) {
      throw new RecordError(
        '修改实验字段时必须带上 expected_updated_at（先用 get_experiment 读取实验，取它的 updated_at）。只追加结果行时可以不带。',
      );
    }
    return {
      ...base,
      op: 'update_experiment',
      base_updated_at: baseUpdated ?? null,
      base_record_id: baseRecord ?? null,
      payload,
    };
  }
  throw new RecordError(`不认识的操作 ${String(input.op)}，只能是 create_experiment 或 update_experiment`);
}

/** Append rows to a table, checking they fit. Exported for tests and the remote tool's docs. */
export function appendRows(
  table: ResultsTable | null,
  append: NonNullable<UpdateExperimentRecord['payload']['append_results']>,
): ResultsTable {
  const names = table?.metric_names ?? append.metric_names;
  if (!names) {
    throw new RecordError('这个实验还没有结果表。第一次追加时请同时给出 append_results.metric_names。');
  }
  if (table && append.metric_names && append.metric_names.join('\u0000') !== table.metric_names.join('\u0000')) {
    throw new RecordError(
      `指标列对不上：表里是 [${table.metric_names.join(', ')}]，追加的是 [${append.metric_names.join(', ')}]。请按表里的列顺序给数值，或用 results 整表替换。`,
    );
  }
  const rows = methodRows(append.methods, names.length, 'append_results.methods');
  const existing = new Set((table?.methods ?? []).map((m) => m.name));
  const clash = rows.find((r) => existing.has(r.name));
  if (clash) {
    throw new RecordError(
      `结果表里已经有方法「${clash.name}」。追加不会改已有的行；要改它的数值，请用 results 整表替换（需要 expected_updated_at）。`,
    );
  }
  return { metric_names: names, methods: [...(table?.methods ?? []), ...rows] };
}
