import { memo, useCallback, useEffect, useState } from 'react';
import { GitCompareArrows } from 'lucide-react';
import { Button, Dialog, Panel, toast } from '@renderer/ui';
import type { Experiment, ExperimentStatus, RemoteConflict } from '@shared/types';
import { EXPERIMENT_STATUS_LABELS } from '@shared/experimentStatus';
import { ipcErrorMessage, useExternalChangeStore } from '@renderer/stores/externalChangeStore';

const FIELD_LABELS: Record<string, string> = {
  name: '名称',
  experiment_type: '类型',
  dataset: '数据集',
  model: '模型',
  hyperparameters: '超参数',
  notes: '笔记',
  status: '状态',
  results: '结果表',
};

interface Row {
  label: string;
  local: string;
  remote: string;
}

function show(key: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '（空）';
  if (key === 'status') return EXPERIMENT_STATUS_LABELS[v as ExperimentStatus] ?? String(v);
  if (key === 'results' && typeof v === 'object') {
    const t = v as { metric_names?: string[]; methods?: { name: string; values: unknown[] }[] };
    const rows = (t.methods ?? []).map((m) => `${m.name}: ${(m.values ?? []).map((x) => x ?? '—').join(' / ')}`);
    return [`${(t.metric_names ?? []).join(' / ')}`, ...rows].join('\n');
  }
  if (typeof v === 'object') return JSON.stringify(v, null, 1);
  return String(v);
}

/** What the held record would change, next to what PaperPilot has now. */
export function conflictRows(record: Record<string, unknown>, current: Experiment | undefined): Row[] {
  const payload = (record.payload ?? {}) as {
    fields?: Record<string, unknown>;
    append_results?: { metric_names?: string[]; methods: { name: string; values: unknown[] }[] };
  };
  const cur = (current ?? {}) as unknown as Record<string, unknown>;
  const rows: Row[] = [];
  for (const [key, value] of Object.entries(payload.fields ?? {})) {
    const localKey = key === 'results' ? 'metrics' : key;
    rows.push({ label: FIELD_LABELS[key] ?? key, local: show(key, cur[localKey]), remote: show(key, value) });
  }
  if (payload.append_results) {
    const added = payload.append_results.methods.map((m) => `+ ${m.name}: ${(m.values ?? []).map((x) => x ?? '—').join(' / ')}`);
    const cols = payload.append_results.metric_names ? [`列：${payload.append_results.metric_names.join(' / ')}`] : [];
    rows.push({ label: '追加结果', local: show('results', cur.metrics), remote: [...cols, ...added].join('\n') });
  }
  return rows;
}

function summary(rows: Row[]): string {
  return rows.map((r) => r.label).join('、');
}

/**
 * Changes from a remote server that arrived after someone edited the same
 * experiment here. Nothing is applied until the user picks a side; the server
 * hears the outcome on its next sync.
 */
function RemoteConflictsPanelComp({ projectId }: { projectId: string }): React.ReactElement | null {
  const revision = useExternalChangeStore((s) => s.revision);
  const bump = useExternalChangeStore((s) => s.bump);
  const [conflicts, setConflicts] = useState<RemoteConflict[]>([]);
  const [experiments, setExperiments] = useState<Map<string, Experiment>>(new Map());
  const [open, setOpen] = useState<RemoteConflict | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await window.api.remote.listConflicts(projectId);
      setConflicts(list);
      if (list.length) {
        const exps = await window.api.db.experiments.list(projectId);
        setExperiments(new Map(exps.map((e) => [e.id, e])));
      }
    } catch {
      setConflicts([]);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load, revision]);
  useEffect(() => window.api.remote.onSynced(() => void load()), [load]);

  if (conflicts.length === 0) return null;

  const resolve = async (c: RemoteConflict, choice: 'remote' | 'local'): Promise<void> => {
    setBusy(c.record_id);
    try {
      await window.api.remote.resolveConflict(c.record_id, choice);
      toast.success({ title: choice === 'remote' ? `已采用 ${c.server_name} 的改动` : '已保留 PaperPilot 里的版本' });
      setOpen(null);
    } catch (e) {
      toast.error({ title: '没有处理成功', description: ipcErrorMessage(e) });
    } finally {
      setBusy(null);
      bump();
    }
  };

  const parsed = (c: RemoteConflict): Record<string, unknown> => {
    try {
      return JSON.parse(c.record_json) as Record<string, unknown>;
    } catch {
      return {};
    }
  };

  const openRows = open ? conflictRows(parsed(open), experiments.get(open.experiment_id ?? '')) : [];
  const openExp = open ? experiments.get(open.experiment_id ?? '') : undefined;

  return (
    <Panel
      title="远程改动冲突"
      icon={<GitCompareArrows />}
      extra={<span className="pp-num pr-2 text-caption text-fg-subtle">{conflicts.length} 条</span>}
      flush
    >
      <ul className="m-0 list-none p-0">
        {conflicts.map((c) => {
          const exp = experiments.get(c.experiment_id ?? '');
          const rows = conflictRows(parsed(c), exp);
          return (
            <li key={c.record_id} className="flex items-center gap-3 border-b border-hairline px-4 py-2.5 last:border-b-0">
              <div className="min-w-0 flex-1">
                <div className="truncate text-body text-fg-strong">
                  {c.server_name} 想修改实验「{exp?.name ?? '已删除的实验'}」的{summary(rows) || '内容'}
                </div>
                <div className="truncate text-caption text-fg-subtle">这个实验在服务器读取之后被改过，先暂存，等你决定</div>
              </div>
              <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setOpen(c)}>
                对比
              </Button>
            </li>
          );
        })}
      </ul>
      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        size="lg"
        title={`实验「${openExp?.name ?? '已删除的实验'}」`}
        description={open ? `${open.server_name} 的改动和 PaperPilot 里现在的内容冲突。选一边保留。` : undefined}
        footer={
          open && (
            <>
              <Button disabled={busy !== null} loading={busy === open.record_id} onClick={() => void resolve(open, 'local')}>
                保留 PaperPilot 的
              </Button>
              <Button
                variant="primary"
                disabled={busy !== null || !openExp}
                loading={busy === open.record_id}
                onClick={() => void resolve(open, 'remote')}
              >
                采用 {open.server_name} 的
              </Button>
            </>
          )
        }
      >
        <div className="grid grid-cols-[88px_minmax(0,1fr)_minmax(0,1fr)] gap-x-4 gap-y-2 text-body">
          <div />
          <div className="text-caption font-medium text-fg-muted">PaperPilot 现在</div>
          <div className="text-caption font-medium text-fg-muted">{open?.server_name} 的改动</div>
          {openRows.map((r) => (
            <div key={r.label} className="contents">
              <div className="pt-1.5 text-caption text-fg-muted">{r.label}</div>
              <pre className="m-0 rounded-sm bg-recessed p-2 font-sans text-body break-words whitespace-pre-wrap text-fg">
                {r.local}
              </pre>
              <pre className="m-0 rounded-sm bg-accent-soft p-2 font-sans text-body break-words whitespace-pre-wrap text-fg-strong">
                {r.remote}
              </pre>
            </div>
          ))}
        </div>
        <p className="m-0 mt-4 text-caption text-fg-muted">
          采用服务器的改动只会改上面这几项，其他内容保持 PaperPilot 里的样子，之后也可以在「Agent 改动」里撤销。
        </p>
      </Dialog>
    </Panel>
  );
}

export const RemoteConflictsPanel = memo(RemoteConflictsPanelComp);
