import { memo } from 'react';
import { motion } from 'motion/react';
import { Mail, MailOpen, MousePointerClick, Sparkles, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import { fadeVariants } from '@renderer/lib/motion';
import { Badge, Button, EmptyState, Tooltip, confirm, toast } from '@renderer/ui';
import type { Email } from '@shared/types';
import { EMAIL_TYPE_LABELS, EMAIL_TYPE_TONES, matchesPaperTitle, useSubmissionStore } from './store';

// Reading order: subject → who/when → what the AI took from it → the mail itself.
function EmailDetailContent({ email }: { email: Email }): React.ReactElement {
  const reclassifyEmail = useSubmissionStore((s) => s.reclassifyEmail);
  const toggleRead = useSubmissionStore((s) => s.toggleRead);
  const deleteEmail = useSubmissionStore((s) => s.deleteEmail);
  const isReclassifying = useSubmissionStore((s) => s.reclassifyingId) === email.id;
  const isTogglingRead = useSubmissionStore((s) => s.togglingReadId) === email.id;
  const isRead = email.is_read === 1;
  const type = email.email_type === 'revision' ? 'decision' : email.email_type;

  const handleDelete = (): void => {
    void confirm({
      title: '删除邮件',
      description: `确定要删除「${email.subject || '（无主题）'}」吗？此操作只删除本地记录，不影响邮箱。`,
      confirmText: '删除',
      danger: true,
      onConfirm: async () => {
        try {
          await deleteEmail(email.id);
          toast.success({ title: '邮件已删除' });
        } catch (e) {
          toast.error({ title: '删除失败', description: e instanceof Error ? e.message : String(e) });
        }
      },
    });
  };

  return (
    <motion.article
      key={email.id}
      variants={fadeVariants}
      initial="hidden"
      animate="visible"
      className="mx-auto max-w-[820px] px-8 pt-6 pb-12"
    >
      <div className="mb-4 flex items-center gap-1">
        {type && <Badge tone={EMAIL_TYPE_TONES[type]}>{EMAIL_TYPE_LABELS[type]}</Badge>}
        <div className="ml-auto flex items-center gap-1">
          <Tooltip content="让 AI 重新判断邮件类型">
            <Button size="sm" variant="ghost" icon={<Sparkles />} loading={isReclassifying} onClick={() => reclassifyEmail(email.id)}>
              重新分类
            </Button>
          </Tooltip>
          <Button
            size="sm"
            variant="ghost"
            icon={isRead ? <Mail /> : <MailOpen />}
            loading={isTogglingRead}
            onClick={() => toggleRead(email)}
          >
            {isRead ? '标为未读' : '标为已读'}
          </Button>
          <Tooltip content="删除">
            <Button size="sm" variant="ghost-danger" icon={<Trash2 />} aria-label="删除邮件" onClick={handleDelete} />
          </Tooltip>
        </div>
      </div>

      <h1 className="m-0 text-heading font-semibold break-words text-fg-strong">{email.subject || '（无主题）'}</h1>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline pb-4 text-body">
        <span className="font-medium text-fg">{email.sender}</span>
        <span className="pp-num text-fg-subtle">{format(new Date(email.received_at), 'yyyy-MM-dd HH:mm')}</span>
      </div>

      {email.ai_summary && (
        <section className="mt-5 rounded-md bg-elevated p-4 ring-1 ring-hairline">
          <div className="mb-1.5 flex items-center gap-1.5 text-caption font-medium text-fg-muted">
            <Sparkles className="size-3.5 text-accent" />
            AI 摘要
          </div>
          <p className="m-0 text-body-lg leading-7 whitespace-pre-wrap text-fg">{email.ai_summary}</p>
        </section>
      )}

      <section className="mt-6">
        {email.raw_content ? (
          <pre className="m-0 font-sans text-body-lg leading-7 break-words whitespace-pre-wrap text-fg">{email.raw_content}</pre>
        ) : (
          <p className="m-0 text-body text-fg-subtle">没有邮件正文。</p>
        )}
      </section>
    </motion.article>
  );
}

function EmailDetailComp({ loading }: { loading: boolean }): React.ReactElement | null {
  const emails = useSubmissionStore((s) => s.emails);
  const selectedId = useSubmissionStore((s) => s.selectedId);
  const paperTitle = useSubmissionStore((s) => s.paperTitle);
  // Only paper-matched emails are previewable, like the list.
  const selected = selectedId
    ? (emails.find((e) => e.id === selectedId && matchesPaperTitle(e, paperTitle)) ?? null)
    : null;

  if (loading && !selected) return null;
  if (!selected) {
    return (
      <EmptyState
        size="page"
        className="h-full"
        icon={<MousePointerClick />}
        title="选择一封邮件"
        description="在左侧列表中选择邮件，查看 AI 摘要和正文。"
      />
    );
  }
  return <EmailDetailContent email={selected} />;
}

export const EmailDetail = memo(EmailDetailComp);
