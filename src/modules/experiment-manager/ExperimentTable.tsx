import { memo, useMemo } from 'react';
import { format } from 'date-fns';
import type { Experiment } from '@shared/types';
import { Table, type Column } from '@renderer/ui';
import { AgentBadge } from '@renderer/components/agent/AgentBadge';
import { ExperimentTypeBadge } from './experimentTypes';
import { parseResultsTable } from './resultsUtils';

interface ExperimentTableProps {
  experiments: Experiment[];
  onRowClick: (id: string) => void;
  /** Experiment id → the agent whose change is the latest on it. */
  agentNames?: ReadonlyMap<string, string>;
}

const methodCount = (e: Experiment): number => parseResultsTable(e.metrics)?.methods.length ?? 0;

function ExperimentTableComp({ experiments, onRowClick, agentNames }: ExperimentTableProps): React.ReactElement {
  const columns = useMemo<Column<Experiment>[]>(
    () => [
      {
        key: 'name',
        title: '名称',
        sort: (a, b) => a.name.localeCompare(b.name, 'zh-Hans'),
        render: (e) => {
          const agent = agentNames?.get(e.id);
          return (
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate font-medium text-fg-strong">{e.name}</span>
              {agent && <AgentBadge name={agent} />}
            </span>
          );
        },
      },
      {
        key: 'type',
        title: '类型',
        width: 112,
        sort: (a, b) => a.experiment_type.localeCompare(b.experiment_type),
        render: (e) => <ExperimentTypeBadge type={e.experiment_type} />,
      },
      {
        key: 'dataset',
        title: '数据集',
        width: '24%',
        sort: (a, b) => (a.dataset ?? '').localeCompare(b.dataset ?? ''),
        render: (e) => (e.dataset ? e.dataset : <span className="text-fg-subtle">—</span>),
      },
      {
        key: 'methods',
        title: '方法',
        width: 88,
        align: 'right',
        sort: (a, b) => methodCount(a) - methodCount(b),
        render: (e) => {
          const n = methodCount(e);
          if (n > 0) return <span className="pp-num">{n}</span>;
          return e.model ? <span className="text-fg-muted">{e.model}</span> : <span className="text-fg-subtle">—</span>;
        },
      },
      {
        key: 'created_at',
        title: '创建时间',
        width: 148,
        sort: (a, b) => a.created_at.localeCompare(b.created_at),
        render: (e) => <span className="pp-num text-fg-muted">{format(new Date(e.created_at), 'yyyy-MM-dd HH:mm')}</span>,
      },
    ],
    [agentNames],
  );

  return (
    <Table
      columns={columns}
      rows={experiments}
      rowKey={(e) => e.id}
      onRowClick={(e) => onRowClick(e.id)}
      defaultSort={{ key: 'created_at', dir: 'desc' }}
    />
  );
}

export const ExperimentTable = memo(ExperimentTableComp);
