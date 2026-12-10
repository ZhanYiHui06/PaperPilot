import { memo, useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { CircleAlert, FlaskConical, LayoutGrid, Plus, Rows3, SearchX } from 'lucide-react';
import { useParams } from 'react-router-dom';
import type { Experiment, ExperimentType } from '@shared/types';
import { Button, EmptyState, Page, Panel, SearchInput, Segmented, Select, Skeleton } from '@renderer/ui';
import { useExperimentStore } from './store';
import { useExternalChangeStore } from '@renderer/stores/externalChangeStore';
import { useAgentActivity } from '@renderer/hooks/useAgentActivity';
import { agentMarkedExperiments } from '@renderer/lib/agentActivity';
import type { ExperimentViewMode } from './store';
import { ExperimentTable } from './ExperimentTable';
import { ExperimentCard } from './ExperimentCard';
import { ExperimentDetail } from './ExperimentDetail';
import { AddExperimentModal } from './AddExperimentModal';
import { EXPERIMENT_TYPES, EXPERIMENT_TYPE_META } from './experimentTypes';

const SEARCH_DEBOUNCE_MS = 200;

type TypeFilter = 'all' | ExperimentType;

function matchesSearch(e: Experiment, q: string): boolean {
  if (!q) return true;
  return [e.name, e.dataset ?? '', e.model ?? '', e.notes ?? ''].join(' ').toLowerCase().includes(q.toLowerCase());
}

function ExperimentManagerPageComp(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const experiments = useExperimentStore((s) => s.experiments);
  const loading = useExperimentStore((s) => s.loading);
  const error = useExperimentStore((s) => s.error);
  const viewMode = useExperimentStore((s) => s.viewMode);
  const selectedId = useExperimentStore((s) => s.selectedId);
  const loadExperiments = useExperimentStore((s) => s.loadExperiments);
  const selectExperiment = useExperimentStore((s) => s.selectExperiment);
  const setViewMode = useExperimentStore((s) => s.setViewMode);

  const [addOpen, setAddOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');

  useEffect(() => {
    if (id) void loadExperiments(id);
  }, [id, loadExperiments]);

  const { entries: activity } = useAgentActivity(id);
  const agentNames = useMemo(() => agentMarkedExperiments(activity), [activity]);

  const revision = useExternalChangeStore((s) => s.revision);
  const refreshExperiments = useExperimentStore((s) => s.refreshExperiments);
  useEffect(() => {
    if (id && revision > 0) void refreshExperiments(id);
  }, [id, revision, refreshExperiments]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), query ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(t);
  }, [query]);

  const filtered = useMemo(
    () =>
      experiments.filter(
        (e) => (typeFilter === 'all' || e.experiment_type === typeFilter) && matchesSearch(e, debounced),
      ),
    [experiments, debounced, typeFilter],
  );

  const selected = useMemo(() => experiments.find((e) => e.id === selectedId) ?? null, [experiments, selectedId]);
  const filtering = debounced !== '' || typeFilter !== 'all';

  const renderContent = (): React.ReactNode => {
    if (loading && experiments.length === 0) return <Skeleton className="h-[240px] rounded-lg" />;
    if (error) {
      return (
        <Panel>
          <EmptyState
            icon={<CircleAlert />}
            title="实验加载失败"
            description={error}
            action={<Button onClick={() => id && void loadExperiments(id)}>重试</Button>}
          />
        </Panel>
      );
    }
    if (experiments.length === 0) {
      return (
        <Panel>
          <EmptyState
            icon={<FlaskConical />}
            title="还没有实验"
            description="记下数据集、方法和指标，写论文时直接导出表格。"
            action={
              <Button variant="primary" icon={<Plus />} onClick={() => setAddOpen(true)}>
                新建实验
              </Button>
            }
          />
        </Panel>
      );
    }
    if (filtered.length === 0) {
      return (
        <Panel>
          <EmptyState
            icon={<SearchX />}
            title="没有符合条件的实验"
            action={
              <Button
                onClick={() => {
                  setQuery('');
                  setTypeFilter('all');
                }}
              >
                清除筛选
              </Button>
            }
          />
        </Panel>
      );
    }
    if (viewMode === 'table') {
      return (
        <Panel flush>
          <div className="overflow-hidden rounded-md">
            <ExperimentTable experiments={filtered} onRowClick={selectExperiment} agentNames={agentNames} />
          </div>
        </Panel>
      );
    }
    return (
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        <AnimatePresence initial={false} mode="popLayout">
          {filtered.map((e, i) => (
            <ExperimentCard
              key={e.id}
              experiment={e}
              index={i}
              onClick={selectExperiment}
              agentName={agentNames.get(e.id)}
            />
          ))}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <Page
      title="实验"
      meta={experiments.length > 0 && <span className="pp-num text-body text-fg-subtle">{experiments.length}</span>}
      actions={
        experiments.length > 0 && (
          <Button variant="primary" icon={<Plus />} onClick={() => setAddOpen(true)}>
            新建实验
          </Button>
        )
      }
    >
      {experiments.length > 0 && (
        <div className="flex items-center gap-2">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="搜索名称、数据集、模型"
            wrapperClassName="w-[260px]"
          />
          <Select<TypeFilter>
            className="w-[120px]"
            value={typeFilter}
            onChange={setTypeFilter}
            options={[
              { value: 'all', label: '全部类型' },
              ...EXPERIMENT_TYPES.map((t) => ({ value: t, label: EXPERIMENT_TYPE_META[t].label })),
            ]}
          />
          {filtering && (
            <span className="pp-num ml-1 text-caption text-fg-muted">
              {filtered.length} / {experiments.length}
            </span>
          )}
          <Segmented<ExperimentViewMode>
            aria-label="视图"
            className="ml-auto"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'table', label: '表格', icon: <Rows3 /> },
              { value: 'card', label: '卡片', icon: <LayoutGrid /> },
            ]}
          />
        </div>
      )}

      {renderContent()}

      <ExperimentDetail experiment={selected} open={selected !== null} onClose={() => selectExperiment(null)} />
      {id && <AddExperimentModal projectId={id} open={addOpen} onClose={() => setAddOpen(false)} />}
    </Page>
  );
}

export const ExperimentManagerPage = memo(ExperimentManagerPageComp);
