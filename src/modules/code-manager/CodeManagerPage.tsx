import { memo, useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { AlertCircle, Code, GitBranch, History, MousePointerClick, Plus } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { Badge, Button, EmptyState, Page, Panel, Skeleton, Tooltip } from '@renderer/ui';
import { useCodeManagerStore } from './store';
import { VersionCard } from './VersionCard';
import { VersionDetail } from './VersionDetail';
import { AddVersionModal } from './AddVersionModal';

// Master–detail inside the standard Page: a list Panel and a detail Panel,
// each scrolling on its own.
function CodeManagerPageComp(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const versions = useCodeManagerStore((s) => s.versions);
  const selectedId = useCodeManagerStore((s) => s.selectedId);
  const loading = useCodeManagerStore((s) => s.loading);
  const error = useCodeManagerStore((s) => s.error);
  const gitRepoPath = useCodeManagerStore((s) => s.gitRepoPath);
  const gitLoading = useCodeManagerStore((s) => s.gitLoading);
  const loadVersions = useCodeManagerStore((s) => s.loadVersions);
  const selectVersion = useCodeManagerStore((s) => s.selectVersion);
  const detectGitRepo = useCodeManagerStore((s) => s.detectGitRepo);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    if (id) void loadVersions(id);
  }, [id, loadVersions]);

  useEffect(() => {
    void detectGitRepo();
  }, [detectGitRepo]);

  const selected = useMemo(() => versions.find((v) => v.id === selectedId) ?? null, [versions, selectedId]);

  const gitBadge = gitLoading ? (
    <Badge>检测中…</Badge>
  ) : gitRepoPath ? (
    <Tooltip content={gitRepoPath}>
      <span>
        <Badge tone="success" dot>
          Git 已连接
        </Badge>
      </span>
    </Tooltip>
  ) : (
    <Tooltip content="在 设置 › 存储位置 中指定默认代码仓库">
      <span>
        <Badge variant="outline">
          <GitBranch className="size-3" />
          未连接 Git
        </Badge>
      </span>
    </Tooltip>
  );

  const renderList = (): React.ReactNode => {
    if (loading && versions.length === 0) {
      return (
        <div className="flex flex-col gap-2 p-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[76px] rounded-md" />
          ))}
        </div>
      );
    }
    if (error) {
      return (
        <EmptyState
          icon={<AlertCircle />}
          title="加载失败"
          description={error}
          action={<Button onClick={() => id && void loadVersions(id)}>重试</Button>}
        />
      );
    }
    if (versions.length === 0) {
      return (
        <EmptyState
          icon={<Code />}
          title="还没有代码版本"
          description="每次有值得记下的改动时记录一个版本，AI 会根据 diff 写摘要。"
          action={
            <Button size="sm" icon={<Plus />} onClick={() => setModalOpen(true)}>
              记录版本
            </Button>
          }
        />
      );
    }
    return (
      <div className="flex flex-col gap-0.5 p-2">
        <AnimatePresence initial={false}>
          {versions.map((v, i) => (
            <VersionCard key={v.id} version={v} index={i} selected={v.id === selectedId} onSelect={selectVersion} />
          ))}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <Page
      layout="fill"
      title="代码"
      description="把值得记下的改动存成版本，AI 根据 diff 写摘要。"
      actions={
        <>
          {gitBadge}
          <Button variant="primary" icon={<Plus />} onClick={() => setModalOpen(true)}>
            记录版本
          </Button>
        </>
      }
    >
      <Panel
        scroll
        flush
        title="版本"
        icon={<History />}
        extra={versions.length > 0 && <span className="pp-num text-caption text-fg-subtle">{versions.length}</span>}
        className="w-[320px] shrink-0"
      >
        {renderList()}
      </Panel>

      {selected ? (
        <VersionDetail key={selected.id} version={selected} />
      ) : (
        <Panel className="flex-1" bodyClassName="flex">
          {versions.length > 0 && (
            <EmptyState
              className="flex-1"
              icon={<MousePointerClick />}
              title="选择一个版本"
              description="在左侧列表中选择版本，查看摘要和代码变更。"
            />
          )}
        </Panel>
      )}

      {id && <AddVersionModal projectId={id} open={modalOpen} onClose={() => setModalOpen(false)} />}
    </Page>
  );
}

export const CodeManagerPage = memo(CodeManagerPageComp);
