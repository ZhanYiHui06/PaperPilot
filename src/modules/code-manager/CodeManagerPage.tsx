import { memo, useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { AlertCircle, Code, GitBranch, History, Plus } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { Badge, Button, EmptyState, Page, Panel, Spinner, Tooltip } from '@renderer/ui';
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

  // Keep the detail pane filled: select the newest version when none is.
  useEffect(() => {
    if (!selected && versions.length > 0) selectVersion(versions[0].id);
  }, [selected, versions, selectVersion]);

  const addButton = (
    <Button variant="primary" icon={<Plus />} onClick={() => setModalOpen(true)}>
      记录版本
    </Button>
  );

  // Nothing to list: one centred state across the page, not an empty list
  // beside an empty detail pane.
  const renderEmpty = (): React.ReactNode => (
    <Panel className="flex-1" bodyClassName="flex items-center justify-center">
      {loading ? (
        <Spinner />
      ) : error ? (
        <EmptyState
          size="page"
          icon={<AlertCircle />}
          title="加载失败"
          description={error}
          action={<Button onClick={() => id && void loadVersions(id)}>重试</Button>}
        />
      ) : (
        <EmptyState
          size="page"
          icon={<Code />}
          title="还没有代码版本"
          description="每个版本附带 diff 和 AI 摘要。"
          action={addButton}
        />
      )}
    </Panel>
  );

  return (
    <Page
      layout="fill"
      title="代码"
      actions={
        <>
          {gitBadge}
          {versions.length > 0 && addButton}
        </>
      }
    >
      {versions.length === 0 || error ? (
        renderEmpty()
      ) : (
        <>
          <Panel
            scroll
            flush
            title="版本"
            icon={<History />}
            extra={<span className="pp-num pr-2 text-caption text-fg-subtle">{versions.length}</span>}
            className="w-[320px] shrink-0"
          >
            <div className="flex flex-col gap-0.5 p-2">
              <AnimatePresence initial={false}>
                {versions.map((v, i) => (
                  <VersionCard
                    key={v.id}
                    version={v}
                    index={i}
                    selected={v.id === selectedId}
                    onSelect={selectVersion}
                  />
                ))}
              </AnimatePresence>
            </div>
          </Panel>
          {selected ? <VersionDetail key={selected.id} version={selected} /> : <Panel className="flex-1" />}
        </>
      )}

      {id && <AddVersionModal projectId={id} open={modalOpen} onClose={() => setModalOpen(false)} />}
    </Page>
  );
}

export const CodeManagerPage = memo(CodeManagerPageComp);
