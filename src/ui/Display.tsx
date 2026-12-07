import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';

// ─── Badge ─────────────────────────────────────────────────────────────

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const TONE: Record<Tone, { soft: string; dot: string }> = {
  neutral: { soft: 'bg-recessed text-fg ring-line', dot: 'bg-fg-subtle' },
  accent: { soft: 'bg-accent-soft text-accent-fg ring-accent-line', dot: 'bg-accent' },
  success: { soft: 'bg-success-soft text-success ring-[color-mix(in_oklab,var(--pp-success)_25%,transparent)]', dot: 'bg-success' },
  warning: { soft: 'bg-warning-soft text-warning ring-[color-mix(in_oklab,var(--pp-warning)_25%,transparent)]', dot: 'bg-warning' },
  danger: { soft: 'bg-danger-soft text-danger ring-[color-mix(in_oklab,var(--pp-danger)_25%,transparent)]', dot: 'bg-danger' },
  info: { soft: 'bg-info-soft text-info ring-[color-mix(in_oklab,var(--pp-info)_25%,transparent)]', dot: 'bg-info' },
};

export interface BadgeProps {
  tone?: Tone;
  /** Leading status dot. */
  dot?: boolean;
  /** `soft` (tinted) for status; `outline` for neutral metadata like tags. */
  variant?: 'soft' | 'outline';
  className?: string;
  children: React.ReactNode;
}

export function Badge({ tone = 'neutral', dot, variant = 'soft', className, children }: BadgeProps): React.ReactElement {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1.5 rounded-xs px-1.5 text-caption font-medium whitespace-nowrap ring-1 ring-inset',
        variant === 'soft' ? TONE[tone].soft : 'bg-transparent text-fg-muted ring-line',
        className,
      )}
    >
      {dot && <span className={cn('size-1.5 rounded-full', TONE[tone].dot)} />}
      {children}
    </span>
  );
}

export function StatusDot({ tone = 'neutral', pulse }: { tone?: Tone; pulse?: boolean }): React.ReactElement {
  return (
    <span className="relative inline-flex size-2">
      {pulse && <span className={cn('absolute inset-0 animate-ping rounded-full opacity-40', TONE[tone].dot)} />}
      <span className={cn('relative size-2 rounded-full', TONE[tone].dot)} />
    </span>
  );
}

export function Kbd({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <kbd className="pp-raised inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-xs px-1 font-mono text-caption text-fg-muted">
      {children}
    </kbd>
  );
}

// ─── Loading ───────────────────────────────────────────────────────────

export function Spinner({ className }: { className?: string }): React.ReactElement {
  return <Loader2 className={cn('size-4 animate-spin text-fg-subtle', className)} aria-label="加载中" />;
}

export function Skeleton({ className }: { className?: string }): React.ReactElement {
  return <div className={cn('animate-pulse rounded-sm bg-recessed', className)} />;
}

// ─── Markdown ──────────────────────────────────────────────────────────

export function Markdown({
  children,
  className,
  components,
}: {
  children: string;
  className?: string;
  /** Override how elements render (e.g. images from local storage, link handling). */
  components?: Components;
}): React.ReactElement {
  return (
    <div
      className={cn(
        'text-body leading-relaxed text-fg',
        '[&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0',
        '[&_ul]:my-2 [&_ul]:pl-5 [&_ul]:list-disc [&_ol]:my-2 [&_ol]:pl-5 [&_ol]:list-decimal [&_li]:my-0.5',
        '[&_strong]:font-semibold [&_strong]:text-fg-strong',
        '[&_h1]:text-title [&_h2]:text-title [&_h3]:text-body-lg [&_h1,&_h2,&_h3]:mt-3 [&_h1,&_h2,&_h3]:mb-1.5 [&_h1,&_h2,&_h3]:font-semibold [&_h1,&_h2,&_h3]:text-fg-strong',
        '[&_code]:rounded-xs [&_code]:bg-recessed [&_code]:px-1 [&_code]:font-mono [&_code]:text-caption',
        '[&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-sm [&_pre]:bg-recessed [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
        '[&_a]:text-accent-fg [&_a]:underline-offset-2 hover:[&_a]:underline',
        '[&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_th]:border-b [&_th]:border-hairline [&_th]:py-1.5 [&_th]:text-left [&_th]:text-caption [&_th]:font-medium [&_th]:text-fg-muted [&_td]:border-b [&_td]:border-hairline [&_td]:py-1.5',
        '[&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-line [&_blockquote]:pl-3 [&_blockquote]:text-fg-muted',
        className,
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
