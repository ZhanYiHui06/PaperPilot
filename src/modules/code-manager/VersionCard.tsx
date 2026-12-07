import { memo } from 'react';
import { motion } from 'motion/react';
import { GitCommit, Loader2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { listItemVariants } from '@renderer/lib/motion';
import { cn } from '@renderer/ui';
import { useCodeManagerStore } from './store';
import type { CodeVersion } from '@shared/types';

interface VersionCardProps {
  version: CodeVersion;
  index: number;
  selected: boolean;
  onSelect: (id: string) => void;
}

const TAG_LIMIT = 3;

/** A row in the version list: label and time first, summary as context. */
function VersionCardComp({ version, index, selected, onSelect }: VersionCardProps): React.ReactElement {
  const isRegenerating = useCodeManagerStore((s) => s.regeneratingId) === version.id;
  const tags = version.tags ?? [];

  return (
    <motion.button
      type="button"
      layout="position"
      variants={listItemVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      custom={index}
      onClick={() => onSelect(version.id)}
      aria-current={selected || undefined}
      className={cn(
        'relative flex w-full cursor-pointer flex-col gap-1 rounded-md border-0 px-3 py-2.5 text-left transition-colors duration-100',
        selected ? 'pp-raised' : 'bg-transparent hover:bg-tint',
      )}
    >
      <div className="flex w-full items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-body font-medium text-fg-strong">{version.version_label}</span>
        <span className="shrink-0 text-caption text-fg-subtle">
          {formatDistanceToNow(new Date(version.timestamp), { locale: zhCN, addSuffix: true })}
        </span>
      </div>
      {isRegenerating ? (
        <span className="flex items-center gap-1.5 text-caption text-fg-muted">
          <Loader2 className="size-3 animate-spin" /> 正在生成摘要…
        </span>
      ) : (
        <p className={cn('m-0 line-clamp-2 text-caption', version.ai_summary ? 'text-fg-muted' : 'text-fg-subtle')}>
          {version.ai_summary || '暂无 AI 摘要'}
        </p>
      )}
      {(version.git_commit_hash || tags.length > 0) && (
        <div className="mt-0.5 flex items-center gap-1.5 text-caption">
          {version.git_commit_hash && (
            <span className="flex items-center gap-1 font-mono text-fg-muted">
              <GitCommit className="size-3" />
              {version.git_commit_hash.slice(0, 7)}
            </span>
          )}
          {tags.slice(0, TAG_LIMIT).map((t) => (
            <span key={t} className="rounded-xs bg-recessed px-1.5 text-fg-muted">
              {t}
            </span>
          ))}
          {tags.length > TAG_LIMIT && <span className="text-fg-subtle">+{tags.length - TAG_LIMIT}</span>}
        </div>
      )}
    </motion.button>
  );
}

export const VersionCard = memo(VersionCardComp);
