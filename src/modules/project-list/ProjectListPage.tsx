import { useEffect, useMemo, useState, useCallback } from 'react';
import { AnimatePresence } from 'motion/react';
import { CircleAlert, FolderPlus, Plus, SearchX } from 'lucide-react';
import { ProjectCard } from './ProjectCard';
import { CreateProjectModal } from './CreateProjectModal';
import { EditProjectModal } from './EditProjectModal';
import { useProjectStore } from '@renderer/stores/projectStore';
import { useUIStore } from '@renderer/stores/uiStore';
import { Button, EmptyState, PageHeader, SearchInput, Select, Skeleton, Tooltip } from '@renderer/ui';
import type { Project } from '@shared/types';

const SEARCH_DEBOUNCE_MS = 200;
const IS_MAC = navigator.platform.toLowerCase().includes('mac');

type SortKey = 'updated' | 'created' | 'title';

const SORT_OPTIONS: { label: string; value: SortKey }[] = [
  { label: '最近更新', value: 'updated' },
  { label: '最近创建', value: 'created' },
  { label: '标题排序', value: 'title' },
];

function sortProjects(projects: Project[], sortKey: SortKey): Project[] {
  const arr = [...projects];
  switch (sortKey) {
    case 'updated':
      return arr.sort((a, b) =>
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
      );
    case 'created':
      return arr.sort((a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
    case 'title':
      return arr.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans'));
    default:
      return arr;
  }
}

function matchesSearch(project: Project, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  const haystack = [
    project.title,
    project.description ?? '',
    project.target_venue ?? '',
    ...(project.tags ?? []),
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
}

function ProjectListPageComp(): React.ReactElement {
  const projects = useProjectStore((s) => s.projects);
  const loading = useProjectStore((s) => s.loading);
  const error = useProjectStore((s) => s.error);
  const fetchProjects = useProjectStore((s) => s.fetchProjects);
  const createModalOpen = useUIStore((s) => s.createModalOpen);
  const setCreateModalOpen = useUIStore((s) => s.setCreateModalOpen);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('updated');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    void fetchProjects();
  }, [fetchProjects]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), query ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(t);
  }, [query]);

  const sortedProjects = useMemo(
    () => sortProjects(projects.filter((p) => matchesSearch(p, debouncedQuery)), sortKey),
    [projects, debouncedQuery, sortKey],
  );

  const handleEditProject = useCallback((project: Project): void => {
    setEditingProject(project);
  }, []);

  const newProjectButton = (
    <Tooltip content="新建项目" shortcut={IS_MAC ? '⌘N' : 'Ctrl+N'}>
      <Button variant="primary" icon={<Plus />} onClick={() => setCreateModalOpen(true)}>
        新建项目
      </Button>
    </Tooltip>
  );

  const renderContent = (): React.ReactNode => {
    if (loading && projects.length === 0) {
      return (
        <div className="grid grid-cols-2 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[172px] rounded-md" />
          ))}
        </div>
      );
    }
    if (error) {
      return (
        <EmptyState
          size="page"
          icon={<CircleAlert />}
          title="项目加载失败"
          description={error}
          action={<Button onClick={() => void fetchProjects()}>重试</Button>}
        />
      );
    }
    if (projects.length === 0) {
      return (
        <EmptyState
          size="page"
          icon={<FolderPlus />}
          title="开始第一个研究项目"
          description="一个项目对应一篇论文：从选题、代码、实验到写作和投稿，都在这里跟进。"
          action={newProjectButton}
        />
      );
    }
    if (sortedProjects.length === 0) {
      return (
        <EmptyState
          size="page"
          icon={<SearchX />}
          title="没有匹配的项目"
          description={`标题、简介、目标会议和关键词中都不包含“${debouncedQuery}”。`}
          action={<Button onClick={() => setQuery('')}>清除搜索</Button>}
        />
      );
    }
    return (
      <div className="grid grid-cols-2 gap-3">
        <AnimatePresence mode="popLayout">
          {sortedProjects.map((project, index) => (
            <ProjectCard key={project.id} project={project} index={index} onEdit={handleEditProject} />
          ))}
        </AnimatePresence>
      </div>
    );
  };

  const count = projects.length;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1040px] px-8 pt-8 pb-12">
        <PageHeader
          title="研究项目"
          description={count > 0 ? `${count} 个进行中的项目，已归档的项目在「归档」中查看。` : '还没有项目。'}
          actions={count > 0 ? newProjectButton : undefined}
        />

        {count > 0 && (
          <div className="mt-6 mb-3 flex items-center gap-2">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="搜索标题、会议或关键词"
              wrapperClassName="w-[280px]"
            />
            <div className="ml-auto flex items-center gap-1 text-caption text-fg-muted">
              {debouncedQuery && (
                <span className="pp-num mr-2">
                  {sortedProjects.length} / {count}
                </span>
              )}
              <Select
                appearance="ghost"
                size="sm"
                value={sortKey}
                onChange={setSortKey}
                options={SORT_OPTIONS}
              />
            </div>
          </div>
        )}

        {renderContent()}
      </div>

      <CreateProjectModal open={createModalOpen} onClose={() => setCreateModalOpen(false)} />
      <EditProjectModal
        open={editingProject !== null}
        onClose={() => setEditingProject(null)}
        project={editingProject}
      />
    </div>
  );
}

export const ProjectListPage = ProjectListPageComp;
