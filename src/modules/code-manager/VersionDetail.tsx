import { memo } from 'react';
import { Clock, FileCode2, FileDiff, GitCommit, Sparkles, Trash2 } from 'lucide-react';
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
    <div className="flex flex-col gap-4">
      <header className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="m-0 text-heading font-semibold tracking-[-0.01em] text-fg-strong">{version.version_label}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-body text-fg-muted">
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
        </div>
        <Button variant="ghost-danger" size="sm" icon={<Trash2 />} loading={isDeleting} onClick={handleDelete}>
          删除
        </Button>
      </header>

      <Panel
        title="AI 摘要"
        icon={<Sparkles />}
        extra={
          <Button
            size="sm"
            variant="ghost"
            icon={<Sparkles />}
            loading={isRegenerating}
            disabled={!canRegenerate}
            onClick={() => void regenerateSummary(version)}
          >
            重新生成
          </Button>
        }
      >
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
      </Panel>

      {version.diff_text ? (
        <Panel title="Diff" icon={<FileDiff />} flush>
          <DiffView diff={version.diff_text} className="rounded-md" />
        </Panel>
      ) : version.file_content ? (
        <Panel title="代码快照" icon={<FileCode2 />} flush>
          <pre className="m-0 overflow-x-auto rounded-md px-4 py-3 font-mono text-caption leading-5 text-fg">
            {version.file_content}
          </pre>
        </Panel>
      ) : (
        <Panel title="Diff" icon={<FileDiff />}>
          <p className="m-0 text-body text-fg-subtle">这个版本没有记录代码变更。</p>
        </Panel>
      )}
    </div>
  );
}

export const VersionDetail = memo(VersionDetailComp);
