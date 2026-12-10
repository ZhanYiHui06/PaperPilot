import type { ExperimentStatus } from './types';

export const EXPERIMENT_STATUSES: ExperimentStatus[] = ['planned', 'running', 'done', 'failed'];

export const EXPERIMENT_STATUS_LABELS: Record<ExperimentStatus, string> = {
  planned: '计划中',
  running: '进行中',
  done: '已完成',
  failed: '失败',
};

export function isExperimentStatus(value: unknown): value is ExperimentStatus {
  return typeof value === 'string' && (EXPERIMENT_STATUSES as string[]).includes(value);
}

/**
 * Map a free-text status from before statuses were fixed to one of the four values.
 * Keyword match, case-insensitive; anything unrecognised counts as running.
 */
export function normalizeExperimentStatus(raw: string | null | undefined): ExperimentStatus {
  const text = (raw ?? '').trim().toLowerCase();
  if (isExperimentStatus(text)) return text;
  if (/(fail|error|crash|失败|出错|报错)/.test(text)) return 'failed';
  if (/(done|finish|complete|success|完成|结束|成功)/.test(text)) return 'done';
  if (/(plan|todo|pending|queue|计划|待跑|待做|排队)/.test(text)) return 'planned';
  return 'running';
}
