import { memo, useEffect, useMemo } from 'react';
import { Mail, Settings } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useProjectStore } from '@renderer/stores/projectStore';
import { Button, EmptyState } from '@renderer/ui';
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
  const setPaperTitle = useSubmissionStore((s) => s.setPaperTitle);
  const projectTitle = useProjectStore((s) => s.currentProject?.title ?? '');

  // Check if any emails match the paper title — gates auto-polling
  const hasPaperEmails = useMemo(
    () => emails.some((e) => matchesPaperTitle(e, projectTitle)),
    [emails, projectTitle],
  );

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
      <EmptyState
        size="page"
        className="h-full"
        icon={<Mail />}
        title="连接投稿邮箱"
        description="配置 IMAP 邮箱后，审稿意见、录用通知会按论文标题自动归到这里，并由 AI 分类和摘要。"
        action={
          <Button variant="primary" icon={<Settings />} onClick={() => void navigate('/settings')}>
            前往设置
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex h-full min-h-0">
      <section className="w-[340px] shrink-0 border-r border-hairline bg-canvas">
        <EmailList projectId={projectId} projectTitle={projectTitle} />
      </section>
      <section className="min-w-0 flex-1 overflow-y-auto">
        <EmailDetail loading={loading} />
      </section>
    </div>
  );
}

export const SubmissionManagerPage = memo(SubmissionManagerPageComp);
