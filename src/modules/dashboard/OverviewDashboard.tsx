import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { Code, FileText, FlaskConical, History, Mail, NotebookPen } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import type {
  CodeVersion,
  Email,
  EmailType,
  Experiment,
  ExperimentType,
  LatexFileNode,
  LatexVersion,
} from '@shared/types';
import { flattenFiles, NOTE_RE, noteTitle } from '@renderer/modules/notes/paths';
import { listItemVariants } from '@renderer/lib/motion';
import { useExternalChangeStore } from '@renderer/stores/externalChangeStore';
import { EmptyState, Panel, Skeleton, Stat, cn } from '@renderer/ui';

// Overview answers three questions, in this order:
//   1. How much is there? (one stat strip — each number links to its module)
//   2. What happened lately? (activity, the widest column)
//   3. What is it made of? (compact composition bars)

interface DashboardData {
  experiments: Experiment[];
  codeVersions: CodeVersion[];
  latexVersions: LatexVersion[];
  emails: Email[];
  notes: LatexFileNode[];
}

const EXPERIMENT_TYPES: { key: ExperimentType; label: string }[] = [
  { key: 'comparison', label: '对比实验' },
  { key: 'ablation', label: '消融实验' },
  { key: 'sensitivity', label: '敏感性分析' },
  { key: 'other', label: '其他' },
];

const EMAIL_TYPES: { key: EmailType; label: string }[] = [
  { key: 'review', label: '审稿意见' },
  { key: 'decision', label: '决定通知' },
  { key: 'revision', label: '修改要求' },
  { key: 'other', label: '其他' },
];

// Categorical colors from the token series, ink first.
const SERIES = ['var(--pp-series-1)', 'var(--pp-series-3)', 'var(--pp-series-4)', 'var(--pp-series-5)'];

function useDashboardData(projectId: string): { data: DashboardData | null; loading: boolean } {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const revision = useExternalChangeStore((s) => s.revision);
  const loadedFor = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Reloads after an agent's change keep the current view instead of a skeleton.
    if (loadedFor.current !== projectId) setLoading(true);
    Promise.all([
      window.api.db.experiments.list(projectId),
      window.api.db.codeVersions.list(projectId),
      window.api.db.latexVersions.list(projectId),
      window.api.db.emails.list(projectId),
      // Notes live on disk; a missing folder must not break the overview.
      window.api.notes.list(projectId).catch(() => [] as LatexFileNode[]),
    ])
      .then(([experiments, codeVersions, latexVersions, emails, noteTree]) => {
        const notes = flattenFiles(noteTree).filter((f) => NOTE_RE.test(f.path) && f.modifiedAt);
        if (cancelled) return;
        loadedFor.current = projectId;
        setData({ experiments, codeVersions, latexVersions, emails, notes });
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, revision]);

  return { data, loading };
}

function ago(ts: string | undefined): string | undefined {
  if (!ts) return undefined;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return undefined;
  return formatDistanceToNow(d, { addSuffix: true, locale: zhCN });
}

function latest<T>(items: T[], ts: (t: T) => string): T | undefined {
  return items.reduce<T | undefined>(
    (best, it) => (!best || new Date(ts(it)) > new Date(ts(best)) ? it : best),
    undefined,
  );
}

// ─── Composition bar ───────────────────────────────────────────────────

interface Segment {
  label: string;
  value: number;
  color: string;
}

function Composition({ segments, unit }: { segments: Segment[]; unit: string }): React.ReactElement {
  const total = segments.reduce((n, s) => n + s.value, 0);
  if (total === 0) {
    return <p className="m-0 py-1 text-body text-fg-subtle">暂无{unit}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-recessed">
        {segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <motion.div
              key={s.label}
              className="h-full first:rounded-l-full last:rounded-r-full"
              style={{ background: s.color }}
              initial={{ flexGrow: 0 }}
              animate={{ flexGrow: s.value }}
              transition={{ duration: 0.28, ease: [0.2, 0, 0, 1] }}
            />
          ))}
      </div>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {segments.map((s) => (
          <li key={s.label} className={cn('flex items-center gap-2 text-body', s.value === 0 && 'opacity-45')}>
            <span className="size-2 shrink-0 rounded-[2px]" style={{ background: s.color }} />
            <span className="flex-1 text-fg-muted">{s.label}</span>
            <span className="pp-num font-medium text-fg-strong">{s.value}</span>
            <span className="pp-num w-10 text-right text-caption text-fg-subtle">
              {Math.round((s.value / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─── Activity ──────────────────────────────────────────────────────────

type ActivityType = 'experiment' | 'code' | 'latex' | 'email' | 'note';

interface ActivityItem {
  id: string;
  type: ActivityType;
  title: string;
  timestamp: string;
  /** Route under the project, when it is more specific than the module tab. */
  to?: string;
}

const ACTIVITY_META: Record<ActivityType, { icon: typeof Code; label: string; tab: string }> = {
  experiment: { icon: FlaskConical, label: '实验', tab: 'experiments' },
  code: { icon: Code, label: '代码', tab: 'code' },
  latex: { icon: FileText, label: '写作', tab: 'writing' },
  email: { icon: Mail, label: '邮件', tab: 'submission' },
  note: { icon: NotebookPen, label: '笔记', tab: 'notes' },
};

function buildActivity(data: DashboardData): ActivityItem[] {
  return [
    ...data.experiments.map((e) => ({ id: e.id, type: 'experiment' as const, title: e.name, timestamp: e.created_at })),
    ...data.codeVersions.map((c) => ({
      id: c.id,
      type: 'code' as const,
      title: c.version_label,
      timestamp: c.timestamp,
    })),
    ...data.latexVersions.map((l) => ({
      id: l.id,
      type: 'latex' as const,
      title: l.version_label,
      timestamp: l.timestamp,
    })),
    ...data.emails.map((m) => ({ id: m.id, type: 'email' as const, title: m.subject, timestamp: m.received_at })),
    ...data.notes.map((n) => ({
      id: n.path,
      type: 'note' as const,
      title: noteTitle(n.path),
      timestamp: n.modifiedAt ?? '',
      to: `notes?open=${encodeURIComponent(n.path)}`,
    })),
  ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

function ActivityList({ items, onOpen }: { items: ActivityItem[]; onOpen: (tab: string) => void }): React.ReactElement {
  if (items.length === 0) {
    return <EmptyState icon={<History />} title="还没有活动" />;
  }
  return (
    <ul className="m-0 list-none p-0">
      {items.slice(0, 8).map((item, i) => {
        const meta = ACTIVITY_META[item.type];
        const Icon = meta.icon;
        return (
          <motion.li
            key={`${item.type}-${item.id}`}
            variants={listItemVariants}
            initial="hidden"
            animate="visible"
            custom={i}
          >
            <button
              type="button"
              onClick={() => onOpen(item.to ?? meta.tab)}
              className="flex w-full cursor-pointer items-center gap-3 border-0 border-b border-hairline bg-transparent px-4 py-2.5 text-left transition-colors duration-100 last:border-b-0 hover:bg-elevated"
            >
              <span className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-recessed text-fg-muted">
                <Icon className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1 truncate text-body text-fg-strong">{item.title}</span>
              <span className="shrink-0 text-caption text-fg-subtle">{meta.label}</span>
              <span className="w-[88px] shrink-0 text-right text-caption text-fg-subtle">{ago(item.timestamp)}</span>
            </button>
          </motion.li>
        );
      })}
    </ul>
  );
}

// ─── Main ──────────────────────────────────────────────────────────────

function OverviewDashboardComp({ projectId }: { projectId: string }): React.ReactElement {
  const navigate = useNavigate();
  const { data, loading } = useDashboardData(projectId);
  const open = (tab: string): void => {
    void navigate(`/project/${projectId}/${tab}`);
  };

  const activity = useMemo(() => (data ? buildActivity(data) : []), [data]);

  const experimentSegments = useMemo<Segment[]>(
    () =>
      EXPERIMENT_TYPES.map((t, i) => ({
        label: t.label,
        value: data?.experiments.filter((e) => e.experiment_type === t.key).length ?? 0,
        color: SERIES[i],
      })),
    [data],
  );

  const emailSegments = useMemo<Segment[]>(
    () =>
      EMAIL_TYPES.map((t, i) => ({
        label: t.label,
        value: data?.emails.filter((m) => (m.email_type ?? 'other') === t.key).length ?? 0,
        color: SERIES[i],
      })),
    [data],
  );

  if (loading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-[104px] rounded-lg" />
        <Skeleton className="h-[280px] rounded-lg" />
      </div>
    );
  }

  const unread = data.emails.filter((m) => !m.is_read).length;
  const lastCode = latest(data.codeVersions, (c) => c.timestamp);
  const lastLatex = latest(data.latexVersions, (l) => l.timestamp);
  const lastExp = latest(data.experiments, (e) => e.created_at);

  return (
    <div className="flex flex-col gap-4">
      <Panel flush bodyClassName="grid grid-cols-4 divide-x divide-hairline">
        <Stat
          label="实验"
          icon={<FlaskConical />}
          value={data.experiments.length}
          hint={lastExp ? `最近 ${ago(lastExp.created_at)}` : '尚未记录'}
          onClick={() => open('experiments')}
          className="rounded-none first:rounded-l-md"
        />
        <Stat
          label="代码版本"
          icon={<Code />}
          value={data.codeVersions.length}
          hint={lastCode ? `最近 ${ago(lastCode.timestamp)}` : '尚未保存'}
          onClick={() => open('code')}
          className="rounded-none"
        />
        <Stat
          label="写作版本"
          icon={<FileText />}
          value={data.latexVersions.length}
          hint={lastLatex ? `最近 ${ago(lastLatex.timestamp)}` : '尚未保存'}
          onClick={() => open('writing')}
          className="rounded-none"
        />
        <Stat
          label="邮件"
          icon={<Mail />}
          value={
            <span>
              {unread}
              <span className="ml-1 text-body font-normal text-fg-subtle">/ {data.emails.length}</span>
            </span>
          }
          hint={unread > 0 ? `${unread} 封未读` : '全部已读'}
          onClick={() => open('submission')}
          className="rounded-none last:rounded-r-md"
        />
      </Panel>

      <div className="grid grid-cols-[minmax(0,1fr)_320px] items-start gap-4">
        <Panel
          title="最近活动"
          icon={<History />}
          extra={<span className="pp-num pr-2 text-caption text-fg-subtle">{activity.length} 条</span>}
          flush
        >
          <ActivityList items={activity} onOpen={open} />
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="实验构成" icon={<FlaskConical />}>
            <Composition segments={experimentSegments} unit="实验" />
          </Panel>
          <Panel title="邮件分类" icon={<Mail />}>
            <Composition segments={emailSegments} unit="邮件" />
          </Panel>
        </div>
      </div>
    </div>
  );
}

export const OverviewDashboard = memo(OverviewDashboardComp);
