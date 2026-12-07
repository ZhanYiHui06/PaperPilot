import { memo } from 'react';
import { motion } from 'motion/react';
import { Code, Download, FileText, FlaskConical, LayoutGrid, NotebookPen, Send } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { TRANSITIONS } from '@renderer/lib/motion';
import { phaseConfig, phaseTone } from '@renderer/lib/phaseConfig';
import { useProjectStore } from '@renderer/stores/projectStore';
import { Badge, cn } from '@renderer/ui';

const NAV_ITEMS = [
  { tab: 'overview', label: '概览', icon: LayoutGrid },
  { tab: 'notes', label: '笔记', icon: NotebookPen },
  { tab: 'code', label: '代码', icon: Code },
  { tab: 'experiments', label: '实验', icon: FlaskConical },
  { tab: 'writing', label: '写作', icon: FileText },
  { tab: 'submission', label: '投稿', icon: Send },
  { tab: 'export', label: '导出', icon: Download },
] as const;

interface ProjectSidebarProps {
  projectId: string;
}

// Static chrome: project identity on top (what am I working on), module
// navigation below. Only the active chip slides between items.
function ProjectSidebarComp({ projectId }: ProjectSidebarProps): React.ReactElement {
  const location = useLocation();
  const project = useProjectStore((s) => s.currentProject);
  const activeTab = location.pathname.split('/').filter(Boolean)[2] ?? 'overview';
  const phase = project?.phase ?? 'ideation';

  return (
    <aside className="flex w-[216px] shrink-0 flex-col border-r border-hairline bg-canvas">
      <div className="px-4 pt-4 pb-3">
        <div
          className="line-clamp-2 text-title font-semibold leading-snug tracking-[-0.01em] text-fg-strong"
          title={project?.title}
        >
          {project?.title ?? ' '}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {project && (
            <Badge tone={phaseTone[phase]} dot>
              {phaseConfig[phase]?.label ?? phase}
            </Badge>
          )}
          {project?.target_venue && (
            <Badge variant="outline" className="max-w-[140px]">
              <span className="truncate">{project.target_venue}</span>
            </Badge>
          )}
        </div>
      </div>

      <div className="mx-4 h-px bg-hairline" />

      <nav aria-label="项目模块" className="flex flex-col gap-0.5 p-2">
        {NAV_ITEMS.map(({ tab, label, icon: Icon }) => {
          const active = activeTab === tab;
          return (
            <Link
              key={tab}
              to={`/project/${projectId}/${tab}`}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-body no-underline',
                'transition-colors duration-100',
                active ? 'font-medium text-fg-strong' : 'text-fg-muted hover:bg-tint hover:text-fg-strong',
              )}
            >
              {active && (
                <motion.span
                  layoutId="project-nav-active"
                  transition={TRANSITIONS.move}
                  className="pp-raised absolute inset-0 rounded-sm"
                />
              )}
              <Icon
                className={cn('relative size-4 shrink-0', active ? 'text-accent' : 'text-fg-subtle')}
                strokeWidth={active ? 2 : 1.75}
              />
              <span className="relative">{label}</span>
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

export const ProjectSidebar = memo(ProjectSidebarComp);
