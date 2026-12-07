import { memo } from 'react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { Archive, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { listItemVariants } from '@renderer/lib/motion';
import { phaseConfig, phaseTone } from '@renderer/lib/phaseConfig';
import { useProjectStore } from '@renderer/stores/projectStore';
import { Badge, Button, Menu, confirm, toast } from '@renderer/ui';
import type { Project } from '@shared/types';

interface ProjectCardProps {
  project: Project;
  index: number;
  onEdit?: (project: Project) => void;
}

const TAG_LIMIT = 3;

function updatedAgo(ts: string): string {
  const d = new Date(ts.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? '' : formatDistanceToNow(d, { locale: zhCN, addSuffix: true });
}

// Reading order: status → title → what it is about → housekeeping.
function ProjectCardComp({ project, index, onEdit }: ProjectCardProps): React.ReactElement {
  const navigate = useNavigate();
  const deleteProject = useProjectStore((s) => s.deleteProject);
  const archiveProject = useProjectStore((s) => s.archiveProject);

  const phase = project.phase ?? 'ideation';
  const tags = project.tags ?? [];
  const open = (): void => {
    void navigate(`/project/${project.id}`);
  };

  const handleArchive = async (): Promise<void> => {
    try {
      await archiveProject(project.id);
      toast.success({ title: '项目已归档' });
    } catch (err) {
      toast.error({ title: '归档失败', description: (err as Error).message });
    }
  };

  const handleDelete = (): void => {
    void confirm({
      title: `删除「${project.title}」？`,
      description: '项目内的实验、版本和邮件会一并删除，不可撤销。',
      confirmText: '删除',
      danger: true,
      onConfirm: async () => {
        try {
          await deleteProject(project.id);
          toast.success({ title: '项目已删除' });
        } catch (err) {
          toast.error({ title: '删除失败', description: (err as Error).message });
        }
      },
    });
  };

  return (
    <motion.article
      layout="position"
      initial="hidden"
      animate="visible"
      exit="exit"
      custom={index}
      variants={listItemVariants}
      role="link"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter') open();
      }}
      className="group flex min-h-[172px] cursor-pointer flex-col rounded-md bg-surface p-4 pb-3 shadow-xs ring-1 ring-line transition-[box-shadow] duration-150 ease-out hover:shadow-sm hover:ring-line-strong"
    >
      <div className="flex items-center gap-1.5">
        <Badge tone={phaseTone[phase]} dot>
          {phaseConfig[phase]?.label ?? phase}
        </Badge>
        {project.target_venue && (
          <Badge variant="outline" className="max-w-[180px]">
            <span className="truncate">{project.target_venue}</span>
          </Badge>
        )}
        <div className="ml-auto -mr-1.5 -mt-1" onClick={(e) => e.stopPropagation()}>
          <Menu
            trigger={
              <Button
                size="sm"
                variant="ghost"
                icon={<MoreHorizontal />}
                aria-label="项目操作"
                className="text-fg-subtle opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[popup-open]:opacity-100"
              />
            }
            items={[
              { key: 'edit', label: '编辑信息', icon: <Pencil />, onSelect: () => onEdit?.(project) },
              { key: 'archive', label: '归档', icon: <Archive />, onSelect: () => void handleArchive() },
              {
                key: 'delete',
                label: '删除',
                icon: <Trash2 />,
                danger: true,
                separatorBefore: true,
                onSelect: handleDelete,
              },
            ]}
          />
        </div>
      </div>

      <h3 className="m-0 mt-3 line-clamp-2 text-title font-semibold leading-snug tracking-[-0.01em] text-fg-strong">
        {project.title}
      </h3>
      {project.description && <p className="m-0 mt-1 line-clamp-2 text-body text-fg-muted">{project.description}</p>}

      {/* Grows to align footers across a row, but never closer than 12px. */}
      <div className="min-h-3 flex-1" />
      <footer className="flex items-center gap-1.5 border-t border-hairline pt-2.5 text-caption text-fg-subtle">
        {tags.slice(0, TAG_LIMIT).map((tag) => (
          <span key={tag} className="max-w-[120px] truncate rounded-xs bg-recessed px-1.5 py-px text-fg-muted">
            {tag}
          </span>
        ))}
        {tags.length > TAG_LIMIT && <span>+{tags.length - TAG_LIMIT}</span>}
        <span className="ml-auto shrink-0">更新于 {updatedAgo(project.updated_at)}</span>
      </footer>
    </motion.article>
  );
}

export const ProjectCard = memo(ProjectCardComp);
