import { memo } from 'react';
import { motion } from 'motion/react';
import { Star } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { listItemVariants } from '@renderer/lib/motion';
import { Badge, cn } from '@renderer/ui';
import type { Email } from '@shared/types';
import { EMAIL_TYPE_LABELS, EMAIL_TYPE_TONES } from './store';

interface EmailCardProps {
  email: Email;
  index: number;
  selected: boolean;
  onSelect: (id: string) => void;
}

/** Inbox row: unread dot + bold subject, then type, sender and time. */
function EmailCardComp({ email, index, selected, onSelect }: EmailCardProps): React.ReactElement {
  const isUnread = email.is_read !== 1;
  const type = email.email_type === 'revision' ? 'decision' : email.email_type;

  return (
    <motion.button
      type="button"
      layout="position"
      variants={listItemVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      custom={index}
      onClick={() => onSelect(email.id)}
      aria-current={selected || undefined}
      className={cn(
        'relative flex w-full cursor-pointer flex-col gap-1 rounded-md border-0 py-2.5 pr-3 pl-6 text-left transition-colors duration-100',
        selected ? 'pp-raised' : 'bg-transparent hover:bg-tint',
      )}
    >
      {isUnread && <span className="absolute top-[15px] left-2.5 size-1.5 rounded-full bg-accent" aria-label="未读" />}
      <div className="flex w-full items-center gap-1.5">
        <span
          className={cn('min-w-0 flex-1 truncate text-body', isUnread ? 'font-semibold text-fg-strong' : 'text-fg')}
        >
          {email.subject || '（无主题）'}
        </span>
        {email.is_important === 1 && <Star className="size-3.5 shrink-0 fill-warning text-warning" aria-label="重要" />}
      </div>
      <div className="flex w-full items-center gap-2 text-caption">
        {type && <Badge tone={EMAIL_TYPE_TONES[type]}>{EMAIL_TYPE_LABELS[type]}</Badge>}
        <span className="min-w-0 flex-1 truncate text-fg-muted">{email.sender}</span>
        <span className="shrink-0 text-fg-subtle">
          {formatDistanceToNow(new Date(email.received_at), { locale: zhCN, addSuffix: true })}
        </span>
      </div>
    </motion.button>
  );
}

export const EmailCard = memo(EmailCardComp);
