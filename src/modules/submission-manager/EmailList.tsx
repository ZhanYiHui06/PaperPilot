import { memo, useEffect, useMemo } from 'react';
import { AnimatePresence } from 'motion/react';
import { Inbox, RefreshCw } from 'lucide-react';
import { Button, EmptyState, Segmented, Skeleton, Tooltip } from '@renderer/ui';
import { EmailCard } from './EmailCard';
import { EMAIL_TYPE_LABELS, matchesPaperTitle, useSubmissionStore } from './store';
import type { EmailFilterType } from './store';

interface EmailListProps {
  projectId: string;
  projectTitle: string;
}

const FILTERS: Array<{ label: string; value: EmailFilterType }> = [
  { label: '全部', value: 'all' },
  { label: EMAIL_TYPE_LABELS.review, value: 'review' },
  { label: EMAIL_TYPE_LABELS.decision, value: 'decision' },
];

function EmailListComp({ projectId, projectTitle }: EmailListProps): React.ReactElement {
  const emails = useSubmissionStore((s) => s.emails);
  const selectedId = useSubmissionStore((s) => s.selectedId);
  const filterType = useSubmissionStore((s) => s.filterType);
  const loading = useSubmissionStore((s) => s.loading);
  const fetching = useSubmissionStore((s) => s.fetching);
  const selectEmail = useSubmissionStore((s) => s.selectEmail);
  const filterEmails = useSubmissionStore((s) => s.filterEmails);
  const fetchEmails = useSubmissionStore((s) => s.fetchEmails);

  const paperEmails = useMemo(() => emails.filter((e) => matchesPaperTitle(e, projectTitle)), [emails, projectTitle]);

  const filtered = useMemo(() => {
    if (filterType === 'all') return paperEmails;
    // Revision requests are a kind of decision.
    if (filterType === 'decision') return paperEmails.filter((e) => e.email_type === 'decision' || e.email_type === 'revision');
    return paperEmails.filter((e) => e.email_type === filterType);
  }, [paperEmails, filterType]);

  const unread = paperEmails.filter((e) => e.is_read !== 1).length;

  // Keep the detail pane on a visible email.
  useEffect(() => {
    if (!selectedId) return;
    if (filtered.some((e) => e.id === selectedId)) return;
    selectEmail(filtered[0]?.id ?? null);
  }, [filtered, selectedId, selectEmail]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-hairline px-4">
        <h1 className="m-0 text-title font-semibold text-fg-strong">投稿邮件</h1>
        {unread > 0 && <span className="pp-num text-caption text-accent">{unread} 封未读</span>}
        <Tooltip content="立即从邮箱拉取">
          <Button
            size="sm"
            className="ml-auto"
            icon={<RefreshCw className={fetching ? 'animate-spin' : undefined} />}
            disabled={fetching}
            onClick={() => fetchEmails(projectId)}
          >
            {fetching ? '拉取中' : '拉取'}
          </Button>
        </Tooltip>
      </header>
      <div className="shrink-0 px-3 pt-3 pb-1">
        <Segmented<EmailFilterType>
          aria-label="邮件类型"
          size="sm"
          className="w-full [&>*]:flex-1"
          value={filterType}
          onChange={filterEmails}
          options={FILTERS}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {loading && emails.length === 0 ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[60px] rounded-md" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Inbox />}
            title={filterType === 'all' ? '还没有与本文相关的邮件' : '这个分类下没有邮件'}
            description={
              filterType === 'all'
                ? '按论文标题匹配邮件主题。审稿意见、录用通知到达后会出现在这里。'
                : '切换到「全部」查看其他邮件。'
            }
          />
        ) : (
          <div className="flex flex-col gap-0.5">
            <AnimatePresence key={filterType} initial={false}>
              {filtered.map((email, index) => (
                <EmailCard
                  key={email.id}
                  email={email}
                  index={index}
                  selected={email.id === selectedId}
                  onSelect={selectEmail}
                />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
}

export const EmailList = memo(EmailListComp);
