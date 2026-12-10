import { memo, useMemo, useState } from 'react';
import { Bot, MoreHorizontal, Undo2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { Badge, Button, Menu, Panel, confirm, toast } from '@renderer/ui';
import { useAgentActivity } from '@renderer/hooks/useAgentActivity';
import { describeBatch, groupBatches, type ActivityBatch } from '@renderer/lib/agentActivity';
import { ipcErrorMessage, useExternalChangeStore } from '@renderer/stores/externalChangeStore';

/** Rows shown before 展开全部; the log keeps the rest. */
const COLLAPSED = 5;
const MAX = 50;

function ago(ts: string): string {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : formatDistanceToNow(d, { addSuffix: true, locale: zhCN });
}

/**
 * What agents changed in this project, newest first. Each action can be undone;
 * so can everything one agent session did. Hidden until an agent has written.
 */
function AgentActivityPanelComp({ projectId }: { projectId: string }): React.ReactElement | null {
  const { entries } = useAgentActivity(projectId);
  const bump = useExternalChangeStore((s) => s.bump);
  const [busy, setBusy] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const batches = useMemo(() => groupBatches(entries).filter((b) => b.actor_kind === 'agent'), [entries]);
  const openBySession = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of batches) if (b.session_id && !b.reverted) counts.set(b.session_id, (counts.get(b.session_id) ?? 0) + 1);
    return counts;
  }, [batches]);

  if (batches.length === 0) return null;

  const run = async (key: string, action: () => Promise<number>, done: string): Promise<void> => {
    setBusy(key);
    try {
      await action();
      toast.success({ title: done });
    } catch (e) {
      toast.error({ title: '没有撤销', description: ipcErrorMessage(e) });
    } finally {
      setBusy(null);
      bump();
    }
  };

  const undoOne = (b: ActivityBatch): Promise<void> =>
    run(b.batch_id, () => window.api.mcp.undoBatch(b.batch_id), '已撤销');

  const undoSession = async (b: ActivityBatch): Promise<void> => {
    if (!b.session_id) return;
    const n = openBySession.get(b.session_id) ?? 0;
    const ok = await confirm({
      title: `撤销 ${b.actor_name ?? 'Agent'} 这次会话的全部 ${n} 项改动？`,
      description: '从最新的一项开始依次撤销。只要有一项之后被人改过，就全部不撤销。',
      confirmText: '全部撤销',
      danger: true,
    });
    if (ok) await run(`s:${b.session_id}`, () => window.api.mcp.undoSession(b.session_id!), `已撤销 ${n} 项改动`);
  };

  return (
    <Panel
      title="Agent 改动"
      icon={<Bot />}
      extra={<span className="pp-num pr-2 text-caption text-fg-subtle">{batches.length} 条</span>}
      flush
    >
      <ul className="m-0 list-none p-0">
        {batches.slice(0, expanded ? MAX : COLLAPSED).map((b) => {
          const sessionOpen = b.session_id ? (openBySession.get(b.session_id) ?? 0) : 0;
          return (
            <li
              key={b.batch_id}
              className="flex items-center gap-3 border-b border-hairline px-4 py-2.5 last:border-b-0"
            >
              <span className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-recessed text-fg-muted">
                <Bot className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className={b.reverted ? 'truncate text-body text-fg-subtle line-through' : 'truncate text-body text-fg-strong'}>
                  {describeBatch(b)}
                </div>
                <div className="truncate text-caption text-fg-subtle">
                  {b.actor_name ?? 'Agent'} · {ago(b.ts)}
                </div>
              </div>
              {b.reverted ? (
                <Badge>已撤销</Badge>
              ) : (
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Undo2 />}
                    loading={busy === b.batch_id}
                    disabled={busy !== null}
                    onClick={() => void undoOne(b)}
                  >
                    撤销
                  </Button>
                  {sessionOpen > 1 && (
                    <Menu
                      trigger={
                        <Button size="sm" variant="ghost" icon={<MoreHorizontal />} aria-label="更多" disabled={busy !== null} />
                      }
                      items={[
                        {
                          key: 'session',
                          label: `撤销这次会话的全部 ${sessionOpen} 项`,
                          icon: <Undo2 />,
                          danger: true,
                          onSelect: () => void undoSession(b),
                        },
                      ]}
                    />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {batches.length > COLLAPSED && (
        <div className="border-t border-hairline px-2 py-1.5">
          <Button size="sm" variant="ghost" onClick={() => setExpanded((v) => !v)}>
            {expanded ? '收起' : `展开全部 ${Math.min(batches.length, MAX)} 条`}
          </Button>
        </div>
      )}
    </Panel>
  );
}

export const AgentActivityPanel = memo(AgentActivityPanelComp);
