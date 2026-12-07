import { memo } from 'react';
import { motion } from 'motion/react';
import { Clock, FileCode2, FileDiff, GitCommit, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { fadeVariants } from '@renderer/lib/motion';
import { format } from 'date-fns';
import { DiffView } from '@renderer/components/shared/DiffView';
import { Badge, Button, Panel, confirm, toast } from '@renderer/ui';
import { useCodeManagerStore } from './store';
import type { CodeVersion } from '@shared/types';

function VersionDetailComp({ version }: { version: CodeVersion }): React.ReactElement {
  const regenerateSummary = useCodeManagerStore((s) => s.regenerateSummary);
  const isRegenerating = useCodeManagerStore((s) => s.regeneratingId) === version.id;
  const deleteVersion = useCodeManagerStore((s) => s.deleteVersion);
  const isDeleting = useCodeManagerStore((s) => s.deletingId) === version.id;
  const canRegenerate = !!version.diff_text || !!version.file_content;
  const tags = version.tags ?? [];

  const handleDelete = (): void => {
    void confirm({
      title: '删除版本',
      description: `确定要删除「${version.version_label}」吗？此操作不可撤销。`,
      confirmText: '删除',
      danger: true,
      onConfirm: async () => {
        try {
          await deleteVersion(version.id);
          toast.success({ title: '版本已删除' });
        } catch (e) {
          toast.error({ title: '删除失败', description: e instanceof Error ? e.message : String(e) });
        }
      },
    });
  };

  return (
    <Panel
      scroll
      flush
      icon={<GitCommit />}
      title={<span className="text-fg-strong">{version.version_label}</span>}
      className="flex-1"
      extra={
        <Button variant="ghost-danger" size="sm" icon={<Trash2 />} loading={isDeleting} onClick={handleDelete}>
          删除
        </Button>
      }
    >
      <motion.div variants={fadeVariants} initial="hidden" animate="visible">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-hairline px-5 py-3 text-body text-fg-muted">
          <span className="pp-num flex items-center gap-1.5">
            <Clock className="size-3.5 text-fg-subtle" />
            {format(new Date(version.timestamp), 'yyyy-MM-dd HH:mm')}
          </span>
          {version.git_commit_hash && (
            <span className="flex items-center gap-1.5 font-mono text-caption">
              <GitCommit className="size-3.5 text-fg-subtle" />
              {version.git_commit_hash}
            </span>
          )}
          {tags.map((t) => (
            <Badge key={t} variant="outline">
              {t}
            </Badge>
          ))}
        </div>

        <section className="border-b border-hairline px-5 py-4">
          <SectionLabel
            icon={<Sparkles />}
            action={
              <Button
                size="sm"
                variant="ghost"
                icon={<RefreshCw />}
                loading={isRegenerating}
                disabled={!canRegenerate}
                onClick={() => void regenerateSummary(version)}
              >
                重新生成
              </Button>
            }
          >
            AI 摘要
          </SectionLabel>
          {version.ai_summary ? (
            <p className="m-0 text-body-lg leading-7 whitespace-pre-wrap text-fg">{version.ai_summary}</p>
          ) : (
            <p className="m-0 text-body text-fg-subtle">
              {isRegenerating
                ? '正在生成 AI 摘要…'
                : canRegenerate
                  ? '还没有摘要，点击「重新生成」创建。'
                  : '没有 diff 或代码内容，无法自动生成摘要。'}
            </p>
          )}
        </section>

        <section className="pt-4">
          <div className="px-5">
            <SectionLabel icon={version.diff_text || !version.file_content ? <FileDiff /> : <FileCode2 />}>
              {version.diff_text || !version.file_content ? '代码变更' : '代码快照'}
            </SectionLabel>
          </div>
          {version.diff_text ? (
            <DiffView diff={version.diff_text} className="border-t border-hairline" />
          ) : version.file_content ? (
            <pre className="m-0 overflow-x-auto border-t border-hairline px-5 py-3 font-mono text-caption leading-5 text-fg">
              {version.file_content}
            </pre>
          ) : (
            <p className="m-0 px-5 pb-5 text-body text-fg-subtle">这个版本没有记录代码变更。</p>
          )}
        </section>
      </motion.div>
    </Panel>
  );
}

function SectionLabel({
  icon,
  action,
  children,
}: {
  icon: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="mb-2 flex min-h-[26px] items-center gap-1.5 text-caption font-medium text-fg-muted [&>svg]:size-3.5">
      {icon}
      {children}
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
}

export const VersionDetail = memo(VersionDetailComp);
