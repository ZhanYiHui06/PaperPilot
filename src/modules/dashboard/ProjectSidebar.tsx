import { memo } from 'react';
import { motion } from 'motion/react';
import { Code, Download, FileText, FlaskConical, LayoutGrid, NotebookPen, Send } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { TRANSITIONS } from '@renderer/lib/motion';
import { phaseConfig, phaseTone } from '@renderer/lib/phaseConfig';
import { useProjectStore } from '@renderer/stores/projectStore';
import { COMPACT_QUERY, useMediaQuery } from '@renderer/hooks/useMediaQuery';
import { Badge, Tooltip, cn } from '@renderer/ui';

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
// In narrow windows it folds into an icon rail, so full-height tools such
// as the editor keep their room; labels move into tooltips.
function ProjectSidebarComp({ projectId }: ProjectSidebarProps): React.ReactElement {
  const location = useLocation();
  const project = useProjectStore((s) => s.currentProject);
  const activeTab = location.pathname.split('/').filter(Boolean)[2] ?? 'overview';
  const phase = project?.phase ?? 'ideation';
  const compact = useMediaQuery(COMPACT_QUERY);

  return (
    <aside
      className={cn('flex shrink-0 flex-col border-r border-hairline bg-canvas', compact ? 'w-[52px]' : 'w-[216px]')}
    >
      {!compact && (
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
      )}

      {!compact && <div className="mx-4 h-px bg-hairline" />}

      <nav aria-label="项目模块" className="flex flex-col gap-0.5 p-2">
        {NAV_ITEMS.map(({ tab, label, icon: Icon }) => {
          const active = activeTab === tab;
          const link = (
            <Link
              key={tab}
              aria-label={compact ? label : undefined}
              to={`/project/${projectId}/${tab}`}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex h-8 items-center gap-2.5 rounded-sm text-body no-underline',
                compact ? 'w-9 justify-center' : 'px-2.5',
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
              {!compact && <span className="relative">{label}</span>}
            </Link>
          );
          return compact ? (
            <Tooltip key={tab} content={label} side="right">
              {link}
            </Tooltip>
          ) : (
            link
          );
        })}
      </nav>
    </aside>
  );
}

export const ProjectSidebar = memo(ProjectSidebarComp);
