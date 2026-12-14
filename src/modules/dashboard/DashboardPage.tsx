import { memo, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { FolderX } from 'lucide-react';
import { useNavigate, useParams, Outlet, useLocation } from 'react-router-dom';
import { useProjectStore } from '@renderer/stores/projectStore';
import { pageVariants } from '@renderer/lib/motion';
import { Button, EmptyState, Page } from '@renderer/ui';
import { ProjectSidebar } from './ProjectSidebar';
import { ProgressGraph } from './ProgressGraph';
import { OverviewDashboard } from './OverviewDashboard';
import { AgentActivityPanel } from './AgentActivityPanel';
import { RemoteConflictsPanel } from './RemoteConflictsPanel';

function DashboardPageComp(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const getProject = useProjectStore((s) => s.getProject);
  const currentProject = useProjectStore((s) => s.currentProject);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    setNotFound(false);
    getProject(id)
      .then((project) => {
        setLoading(false);
        if (!project) setNotFound(true);
      })
      .catch(() => {
        setLoading(false);
        setNotFound(true);
      });
  }, [id, getProject]);

  if (notFound || (!loading && !currentProject) || !id) {
    return (
      <EmptyState
        size="page"
        className="h-full"
        icon={<FolderX />}
        title="项目不存在"
        description="它可能已被删除或归档。"
        action={<Button onClick={() => navigate('/')}>返回项目列表</Button>}
      />
    );
  }

  const activeTab = location.pathname.split('/').filter(Boolean)[2] ?? 'overview';
  const isOverview = activeTab === 'overview';

  return (
    <div className="flex h-full overflow-hidden">
      <ProjectSidebar projectId={id} />

      {/* The one scroll container for the module. Full-height modules
          (code, writing) size themselves to it and scroll their own panes. */}
      <motion.main
        key={activeTab}
        variants={pageVariants}
        initial="hidden"
        animate="visible"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        {isOverview ? (
          <Page title="概览" description={<span className="line-clamp-1">{currentProject?.description}</span>}>
            {currentProject && (
              <>
                <ProgressGraph projectId={id} targetVenue={currentProject.target_venue ?? null} />
                <RemoteConflictsPanel projectId={id} />
                <AgentActivityPanel projectId={id} />
                <OverviewDashboard projectId={id} />
              </>
            )}
          </Page>
        ) : (
          <Outlet />
        )}
      </motion.main>
    </div>
  );
}

export const DashboardPage = memo(DashboardPageComp);
