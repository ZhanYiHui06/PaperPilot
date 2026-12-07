import { memo, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Archive, ArchiveRestore, CircleAlert, Trash2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { listItemVariants } from '@renderer/lib/motion';
import { phaseConfig, phaseTone } from '@renderer/lib/phaseConfig';
import { useProjectStore } from '@renderer/stores/projectStore';
import { Badge, Button, EmptyState, PageHeader, Panel, Skeleton, Tooltip, confirm, toast } from '@renderer/ui';
import type { Project } from '@shared/types';

function ago(ts: string): string {
  const d = new Date(ts.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '' : formatDistanceToNow(d, { locale: zhCN, addSuffix: true });
}

function ArchiveRow({ project, index }: { project: Project; index: number }): React.ReactElement {
  const restoreProject = useProjectStore((s) => s.restoreProject);
  const deleteProject = useProjectStore((s) => s.deleteProject);
  const phase = project.phase ?? 'ideation';

  const handleRestore = async (): Promise<void> => {
    try {
      await restoreProject(project.id);
      toast.success({ title: '项目已恢复', description: '已移回项目列表' });
    } catch (e) {
      toast.error({ title: '恢复失败', description: (e as Error).message });
    }
  };

  const handleDelete = (): void => {
    void confirm({
      title: '永久删除项目',
      description: `「${project.title}」及其全部实验、版本和邮件将被删除，且不可撤销。`,
      confirmText: '永久删除',
      danger: true,
      onConfirm: async () => {
        try {
          await deleteProject(project.id);
          toast.success({ title: '项目已删除' });
        } catch (e) {
          toast.error({ title: '删除失败', description: (e as Error).message });
        }
      },
    });
  };

  return (
    <motion.li
      layout="position"
      variants={listItemVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      custom={index}
      className="flex items-center gap-4 border-b border-hairline px-4 py-3 last:border-b-0"
    >
      <div className="min-w-0 flex-1">
        <div className="truncate text-body-lg font-medium text-fg-strong">{project.title}</div>
        <div className="mt-1 flex items-center gap-1.5 text-caption text-fg-subtle">
          <Badge tone={phaseTone[phase]} dot>
            {phaseConfig[phase]?.label ?? phase}
          </Badge>
          {project.target_venue && <Badge variant="outline">{project.target_venue}</Badge>}
          <span className="ml-1">归档于 {ago(project.updated_at)}</span>
        </div>
      </div>
      <Button size="sm" icon={<ArchiveRestore />} onClick={() => void handleRestore()}>
        恢复
      </Button>
      <Tooltip content="永久删除">
        <Button size="sm" variant="ghost-danger" icon={<Trash2 />} aria-label="永久删除" onClick={handleDelete} />
      </Tooltip>
    </motion.li>
  );
}

function ArchivePageComp(): React.ReactElement {
  const archivedProjects = useProjectStore((s) => s.archivedProjects);
  const loading = useProjectStore((s) => s.archivedLoading);
  const error = useProjectStore((s) => s.error);
  const fetchArchivedProjects = useProjectStore((s) => s.fetchArchivedProjects);

  useEffect(() => {
    void fetchArchivedProjects();
  }, [fetchArchivedProjects]);

  const renderContent = (): React.ReactNode => {
    if (loading && archivedProjects.length === 0) return <Skeleton className="h-[180px] rounded-lg" />;
    if (error) {
      return (
        <EmptyState
          size="page"
          icon={<CircleAlert />}
          title="加载失败"
          description={error}
          action={<Button onClick={() => void fetchArchivedProjects()}>重试</Button>}
        />
      );
    }
    if (archivedProjects.length === 0) {
      return (
        <EmptyState
          size="page"
          icon={<Archive />}
          title="没有归档的项目"
          description="在项目卡片的菜单里选择「归档」，项目会移到这里，可随时恢复。"
        />
      );
    }
    return (
      <Panel flush>
        <ul className="m-0 list-none p-0">
          <AnimatePresence initial={false}>
            {archivedProjects.map((project, index) => (
              <ArchiveRow key={project.id} project={project} index={index} />
            ))}
          </AnimatePresence>
        </ul>
      </Panel>
    );
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[840px] px-8 pt-8 pb-12">
        <PageHeader
          title="归档"
          description={
            archivedProjects.length > 0
              ? `${archivedProjects.length} 个已归档的项目。恢复后会回到项目列表。`
              : '归档的项目不会出现在项目列表中。'
          }
          className="mb-6"
        />
        {renderContent()}
      </div>
    </div>
  );
}

export const ArchivePage = memo(ArchivePageComp);
