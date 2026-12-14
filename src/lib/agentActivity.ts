import type { ChangeLogEntry, ProjectPhase } from '@shared/types';
import { PHASE_LABELS } from '@shared/progressFlow';

/** One user or agent action: the change_log rows that share a batch_id. */
export interface ActivityBatch {
  batch_id: string;
  entries: ChangeLogEntry[];
  actor_kind: ChangeLogEntry['actor_kind'];
  actor_name: string | null;
  session_id: string | null;
  tool: string | null;
  ts: string;
  /** Every row of the batch has been undone. */
  reverted: boolean;
}

/** Group a newest-first change log into actions, newest first. */
export function groupBatches(entries: ChangeLogEntry[]): ActivityBatch[] {
  const order: string[] = [];
  const map = new Map<string, ChangeLogEntry[]>();
  for (const e of entries) {
    if (!map.has(e.batch_id)) {
      map.set(e.batch_id, []);
      order.push(e.batch_id);
    }
    map.get(e.batch_id)!.push(e);
  }
  return order.map((id) => {
    const rows = map.get(id)!;
    const first = rows[0];
    return {
      batch_id: id,
      entries: rows,
      actor_kind: first.actor_kind,
      actor_name: first.actor_name,
      session_id: first.session_id,
      tool: first.tool,
      ts: first.ts,
      reverted: rows.every((r) => r.reverted_by !== null),
    };
  });
}

function rowOf(e: ChangeLogEntry): Record<string, unknown> | null {
  const raw = e.after_json ?? e.before_json;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}


/** One line saying what an action did, in the user's words. */
export function describeBatch(batch: ActivityBatch): string {
  const project = batch.entries.find((e) => e.entity === 'project' && e.after_json);
  if (project) {
    const phase = String(rowOf(project)?.phase ?? '');
    return `把投稿进度推进到“${PHASE_LABELS[phase as ProjectPhase] ?? phase}”`;
  }
  const file = batch.entries.find((e) => e.entity === 'latex_file');
  if (file) {
    if (file.op === 'insert') return `新建论文文件 ${file.entity_id}`;
    if (file.op === 'delete') return `删除论文文件 ${file.entity_id}`;
    return `修改论文文件 ${file.entity_id}`;
  }
  const exp = batch.entries.find((e) => e.entity === 'experiment');
  if (exp) {
    const name = String(rowOf(exp)?.name ?? '实验');
    if (exp.op === 'insert') return `新建实验「${name}」`;
    if (exp.op === 'delete') return `删除实验「${name}」`;
    return `更新实验「${name}」${changedFields(exp)}`;
  }
  return '修改了投稿进度';
}

const FIELD_LABELS: Record<string, string> = {
  name: '名称',
  experiment_type: '类型',
  dataset: '数据集',
  model: '模型',
  hyperparameters: '超参数',
  metrics: '结果',
  notes: '备注',
  status: '状态',
};

function changedFields(e: ChangeLogEntry): string {
  if (!e.before_json || !e.after_json) return '';
  try {
    const before = JSON.parse(e.before_json) as Record<string, unknown>;
    const after = JSON.parse(e.after_json) as Record<string, unknown>;
    const names = Object.keys(FIELD_LABELS).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
    return names.length ? `：${names.map((k) => FIELD_LABELS[k]).join('、')}` : '';
  } catch {
    return '';
  }
}

/**
 * Experiments whose latest change came from an agent and still stands, mapped
 * to the agent's name. A person's later edit, or an undo, clears the mark.
 */
export function agentMarkedExperiments(entries: ChangeLogEntry[]): Map<string, string> {
  const seen = new Set<string>();
  const marked = new Map<string, string>();
  for (const e of entries) {
    if (e.entity !== 'experiment' || seen.has(e.entity_id)) continue;
    seen.add(e.entity_id);
    if (e.actor_kind === 'agent' && e.reverted_by === null && e.op !== 'delete') {
      marked.set(e.entity_id, e.actor_name ?? 'Agent');
    }
  }
  return marked;
}
