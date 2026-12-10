import { memo } from 'react';
import { motion } from 'motion/react';
import { Database } from 'lucide-react';
import { listItemVariants } from '@renderer/lib/motion';
import type { Experiment } from '@shared/types';
import { EXPERIMENT_STATUS_LABELS } from '@shared/experimentStatus';
import { AgentBadge } from '@renderer/components/agent/AgentBadge';
import { ExperimentTypeBadge } from './experimentTypes';
import { parseResultsTable } from './resultsUtils';

const METHOD_PREVIEW_LIMIT = 3;

interface ExperimentCardProps {
  experiment: Experiment;
  index: number;
  onClick: (id: string) => void;
  /** The agent whose change is the latest on this experiment. */
  agentName?: string;
}

// Reading order: type → name → dataset → a peek at the results.
function ExperimentCardComp({ experiment, index, onClick, agentName }: ExperimentCardProps): React.ReactElement {
  const table = parseResultsTable(experiment.metrics);
  const firstMetric = table?.metric_names[0];
  const methods = table?.methods ?? [];
  const legacy = !table && experiment.metrics ? Object.entries(experiment.metrics).slice(0, 3) : [];

  return (
    <motion.button
      type="button"
      layout="position"
      variants={listItemVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      custom={index}
      onClick={() => onClick(experiment.id)}
      className="flex min-h-[148px] cursor-pointer flex-col rounded-md border-0 bg-surface p-4 pb-3 text-left shadow-xs ring-1 ring-line transition-[box-shadow] duration-150 hover:shadow-sm hover:ring-line-strong"
    >
      <div className="flex w-full items-center gap-2">
        <ExperimentTypeBadge type={experiment.experiment_type} />
        {agentName && <AgentBadge name={agentName} />}
        {experiment.status && (
          <span className="ml-auto text-caption text-fg-subtle">
            {EXPERIMENT_STATUS_LABELS[experiment.status] ?? experiment.status}
          </span>
        )}
      </div>
      <h3 className="m-0 mt-2.5 w-full truncate text-title font-semibold text-fg-strong">{experiment.name}</h3>
      <div className="mt-1 flex w-full items-center gap-1.5 text-body text-fg-muted">
        <Database className="size-3.5 shrink-0 text-fg-subtle" />
        <span className="truncate">{experiment.dataset || '未指定数据集'}</span>
      </div>

      {(methods.length > 0 || legacy.length > 0) && (
        <div className="mt-auto w-full border-t border-hairline pt-2.5">
          {methods.length > 0 ? (
            <div className="flex flex-col gap-1">
              {firstMetric && <span className="text-caption text-fg-subtle">{firstMetric}</span>}
              {methods.slice(0, METHOD_PREVIEW_LIMIT).map((m, i) => (
                <div key={i} className="flex items-center gap-2 text-caption">
                  <span className="min-w-0 flex-1 truncate text-fg">{m.name || `方法 ${i + 1}`}</span>
                  <span className="pp-num font-mono text-fg-strong">{m.values[0] || '—'}</span>
                </div>
              ))}
              {methods.length > METHOD_PREVIEW_LIMIT && (
                <span className="text-caption text-fg-subtle">还有 {methods.length - METHOD_PREVIEW_LIMIT} 个方法</span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-caption">
              {legacy.map(([k, v]) => (
                <span key={k} className="text-fg-muted">
                  {k} <span className="pp-num font-mono text-fg-strong">{String(v)}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </motion.button>
  );
}

export const ExperimentCard = memo(ExperimentCardComp);
