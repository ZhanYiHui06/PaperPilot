import type { ExperimentType } from '@shared/types';
import { Badge } from '@renderer/ui';

// Same categorical colors as the overview composition bar, so a type reads
// the same everywhere.
export const EXPERIMENT_TYPE_META: Record<ExperimentType, { label: string; color: string }> = {
  comparison: { label: '对比', color: 'var(--pp-series-1)' },
  ablation: { label: '消融', color: 'var(--pp-series-3)' },
  sensitivity: { label: '敏感性', color: 'var(--pp-series-4)' },
  other: { label: '其他', color: 'var(--pp-series-5)' },
};

export const EXPERIMENT_TYPES = Object.keys(EXPERIMENT_TYPE_META) as ExperimentType[];

export function ExperimentTypeBadge({ type }: { type: ExperimentType }): React.ReactElement {
  const meta = EXPERIMENT_TYPE_META[type] ?? EXPERIMENT_TYPE_META.other;
  return (
    <Badge variant="outline">
      <span className="size-2 shrink-0 rounded-[2px]" style={{ background: meta.color }} />
      {meta.label}
    </Badge>
  );
}
