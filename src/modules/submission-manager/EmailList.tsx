import { memo, useEffect, useMemo } from 'react';
import { AnimatePresence } from 'motion/react';
import { Inbox } from 'lucide-react';
import { EmptyState, Panel, Segmented, Skeleton } from '@renderer/ui';
import { EmailCard } from './EmailCard';
import { EMAIL_TYPE_LABELS, matchesPaperTitle, useSubmissionStore } from './store';
import type { EmailFilterType } from './store';

interface EmailListProps {
  projectTitle: string;
}

const FILTERS: Array<{ label: string; value: EmailFilterType }> = [
  { label: '全部', value: 'all' },
  { label: EMAIL_TYPE_LABELS.review, value: 'review' },
  { label: EMAIL_TYPE_LABELS.decision, value: 'decision' },
];

function EmailListComp({ projectTitle }: EmailListProps): React.ReactElement {
  const emails = useSubmissionStore((s) => s.emails);
  const selectedId = useSubmissionStore((s) => s.selectedId);
  const filterType = useSubmissionStore((s) => s.filterType);
  const loading = useSubmissionStore((s) => s.loading);
  const selectEmail = useSubmissionStore((s) => s.selectEmail);
  const filterEmails = useSubmissionStore((s) => s.filterEmails);

  const paperEmails = useMemo(() => emails.filter((e) => matchesPaperTitle(e, projectTitle)), [emails, projectTitle]);

  const filtered = useMemo(() => {
    if (filterType === 'all') return paperEmails;
    // Revision requests are a kind of decision.
    if (filterType === 'decision')
      return paperEmails.filter((e) => e.email_type === 'decision' || e.email_type === 'revision');
    return paperEmails.filter((e) => e.email_type === filterType);
  }, [paperEmails, filterType]);

  // Keep the detail pane on a visible email.
  useEffect(() => {
    if (!selectedId) return;
    if (filtered.some((e) => e.id === selectedId)) return;
    selectEmail(filtered[0]?.id ?? null);
  }, [filtered, selectedId, selectEmail]);

  return (
    <Panel
      scroll
      flush
      title="邮件"
      icon={<Inbox />}
      className="w-[340px] shrink-0"
      extra={
        <Segmented<EmailFilterType>
          aria-label="邮件类型"
          size="sm"
          value={filterType}
          onChange={filterEmails}
          options={FILTERS}
        />
      }
    >
      <div className="flex min-h-full flex-col p-2">
        {loading && emails.length === 0 ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-[60px] rounded-md" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            size="page"
            icon={<Inbox />}
            title={filterType === 'all' ? '还没有相关邮件' : '这个分类下没有邮件'}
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
    </Panel>
  );
}

export const EmailList = memo(EmailListComp);
