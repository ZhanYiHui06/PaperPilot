import { memo, useMemo } from 'react';
import { cn } from '@renderer/ui';

/** Unified diff with per-line tint: additions, deletions, hunk headers. */
function DiffViewComp({ diff, className }: { diff: string; className?: string }): React.ReactElement {
  const lines = useMemo(() => diff.replace(/\n$/, '').split('\n'), [diff]);
  return (
    <div className={cn('overflow-x-auto bg-surface font-mono text-caption leading-5', className)}>
      <div className="min-w-fit py-2">
        {lines.map((line, i) => {
          const kind = line.startsWith('+++') || line.startsWith('---')
            ? 'file'
            : line.startsWith('@@')
              ? 'hunk'
              : line.startsWith('+')
                ? 'add'
                : line.startsWith('-')
                  ? 'del'
                  : 'ctx';
          return (
            <div
              key={i}
              className={cn(
                'px-4 whitespace-pre',
                kind === 'add' && 'bg-success-soft text-success',
                kind === 'del' && 'bg-danger-soft text-danger',
                kind === 'hunk' && 'bg-info-soft text-info',
                kind === 'file' && 'font-semibold text-fg-strong',
                kind === 'ctx' && 'text-fg',
              )}
            >
              {line || ' '}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const DiffView = memo(DiffViewComp);
