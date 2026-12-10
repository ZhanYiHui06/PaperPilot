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
