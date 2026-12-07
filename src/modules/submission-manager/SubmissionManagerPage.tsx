import { memo, useEffect, useMemo } from 'react';
import { Inbox, Mail, RefreshCw, Settings } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useProjectStore } from '@renderer/stores/projectStore';
import { Badge, Button, EmptyState, Page, Panel, Spinner, Tooltip } from '@renderer/ui';
import { EmailList } from './EmailList';
import { EmailDetail } from './EmailDetail';
import { matchesPaperTitle, useSubmissionStore } from './store';

// Poll interval — fetch new emails every 5 minutes while configured
const EMAIL_POLL_INTERVAL_MS = 5 * 60 * 1000;

function SubmissionManagerPageComp(): React.ReactElement | null {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const projectId = id ?? '';

  const imapConfigured = useSubmissionStore((s) => s.imapConfigured);
  const configChecked = useSubmissionStore((s) => s.configChecked);
  const loading = useSubmissionStore((s) => s.loading);
  const emails = useSubmissionStore((s) => s.emails);
  const checkImapConfig = useSubmissionStore((s) => s.checkImapConfig);
  const loadEmails = useSubmissionStore((s) => s.loadEmails);
  const fetchEmails = useSubmissionStore((s) => s.fetchEmails);
  const fetching = useSubmissionStore((s) => s.fetching);
  const setPaperTitle = useSubmissionStore((s) => s.setPaperTitle);
  const projectTitle = useProjectStore((s) => s.currentProject?.title ?? '');

  // Check if any emails match the paper title — gates auto-polling
  const paperEmails = useMemo(() => emails.filter((e) => matchesPaperTitle(e, projectTitle)), [emails, projectTitle]);
  const hasPaperEmails = paperEmails.length > 0;
  const unread = paperEmails.filter((e) => e.is_read !== 1).length;

  // Keep store paper title in sync so auto-select / detail use the same filter as the list
  useEffect(() => {
    setPaperTitle(projectTitle);
  }, [projectTitle, setPaperTitle]);

  // On mount: check IMAP config (F22 — guidance card when null)
  useEffect(() => {
    if (!projectId) return;
    checkImapConfig();
  }, [projectId, checkImapConfig]);

  // Once configured: load existing emails + initial fetch
  useEffect(() => {
    if (!projectId || !imapConfigured) return;
    loadEmails(projectId);
    fetchEmails(projectId);
  }, [projectId, imapConfigured, loadEmails, fetchEmails]);

  // Polling — only auto-poll when paper-related emails already exist
  useEffect(() => {
    if (!projectId || !imapConfigured || !hasPaperEmails) return;
    const timer = setInterval(() => {
      fetchEmails(projectId);
    }, EMAIL_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [projectId, imapConfigured, hasPaperEmails, fetchEmails]);

  // Fetch on window focus — only when paper-related emails already exist
  useEffect(() => {
    if (!projectId || !imapConfigured || !hasPaperEmails) return;
    const handleVisibility = (): void => {
      if (document.visibilityState === 'visible') {
        fetchEmails(projectId);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [projectId, imapConfigured, hasPaperEmails, fetchEmails]);

  // Loading state — config check in progress
  if (!configChecked) return null;

  if (!imapConfigured || !projectId) {
    return (
      <Page layout="fill" title="投稿">
        <Panel className="flex-1" bodyClassName="flex">
          <EmptyState
            size="page"
            icon={<Mail />}
            title="连接投稿邮箱"
            description="审稿意见和录用通知会按论文标题归到这里。"
            action={
              <Button variant="primary" icon={<Settings />} onClick={() => void navigate('/settings')}>
                前往设置
              </Button>
            }
          />
        </Panel>
      </Page>
    );
  }

  return (
    <Page
      layout="fill"
      title="投稿"
      meta={unread > 0 && <Badge tone="accent">{unread} 封未读</Badge>}
      actions={
        <Tooltip content="立即从邮箱拉取">
          <Button
            icon={<RefreshCw className={fetching ? 'animate-spin' : undefined} />}
            disabled={fetching}
            onClick={() => fetchEmails(projectId)}
          >
            {fetching ? '拉取中' : '拉取邮件'}
          </Button>
        </Tooltip>
      }
    >
      {!hasPaperEmails ? (
        // Nothing to list yet: one empty state, not an empty list beside an empty detail.
        <Panel className="flex-1" bodyClassName="flex items-center justify-center">
          {loading ? (
            <Spinner />
          ) : (
            <EmptyState
              size="page"
              icon={<Inbox />}
              title="还没有相关邮件"
              description="主题包含论文标题的邮件会出现在这里。"
            />
          )}
        </Panel>
      ) : (
        <>
          <EmailList projectTitle={projectTitle} />
          <EmailDetail loading={loading} />
        </>
      )}
    </Page>
  );
}

export const SubmissionManagerPage = memo(SubmissionManagerPageComp);
