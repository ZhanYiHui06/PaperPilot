import { cn } from './cn';

// ─── Panel ─────────────────────────────────────────────────────────────
// Two-layer container: an elevated tray (radius 12) with a quiet header
// strip, holding a white inner surface (radius 8) inset by 4px — so the
// corners are concentric. The header names the panel; the inner surface
// carries the content. This is what gives pages their structure.

export interface PanelProps {
  title?: React.ReactNode;
  /** Small icon before the title. */
  icon?: React.ReactNode;
  /** Right side of the header: counts, filters, small actions. */
  extra?: React.ReactNode;
  /** Remove the inner padding (tables, lists that run edge to edge). */
  flush?: boolean;
  /** Actions row at the bottom of the inner surface (e.g. Save). */
  footer?: React.ReactNode;
  id?: string;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
}

export function Panel({ title, icon, extra, flush, footer, id, className, bodyClassName, children }: PanelProps): React.ReactElement {
  return (
    <section id={id} className={cn('flex min-w-0 flex-col rounded-lg bg-elevated p-1 shadow-xs ring-1 ring-line', className)}>
      {(title || extra) && (
        <header className="flex min-h-9 items-center gap-2 px-3 py-1.5">
          {icon && <span className="flex text-fg-subtle [&_svg]:size-4">{icon}</span>}
          {title && <h2 className="m-0 min-w-0 truncate text-body font-medium text-fg-muted">{title}</h2>}
          {extra && <div className="ml-auto flex items-center gap-2">{extra}</div>}
        </header>
      )}
      {footer ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md bg-surface ring-1 ring-hairline">
          <div className={cn('min-h-0 flex-1', !flush && 'p-4', bodyClassName)}>{children}</div>
          <div className="flex items-center justify-end gap-2 border-t border-hairline px-4 py-2.5">{footer}</div>
        </div>
      ) : (
        <div
          className={cn(
            'min-h-0 flex-1 rounded-md bg-surface ring-1 ring-hairline',
            !flush && 'p-4',
            bodyClassName,
          )}
        >
          {children}
        </div>
      )}
    </section>
  );
}

/** Single-layer card for repeated items (project cards, list rows). */
export function Card({
  className,
  interactive,
  selected,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { interactive?: boolean; selected?: boolean }): React.ReactElement {
  return (
    <div
      className={cn(
        'rounded-md bg-surface shadow-xs ring-1 ring-line',
        interactive &&
          'cursor-pointer transition-[box-shadow,background-color] duration-150 ease-out hover:ring-line-strong hover:shadow-sm',
        selected && 'ring-2 ring-ink hover:ring-ink',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

// ─── Page header ───────────────────────────────────────────────────────

export interface PageHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Small line above the title (eyebrow): context such as the module. */
  eyebrow?: React.ReactNode;
  /** Badges / meta shown inline after the title. */
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export function PageHeader({ title, description, eyebrow, meta, actions, className }: PageHeaderProps): React.ReactElement {
  return (
    <header className={cn('flex items-end justify-between gap-6', className)}>
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-caption font-medium text-fg-muted">{eyebrow}</div>}
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="m-0 truncate text-heading font-semibold tracking-[-0.01em] text-fg-strong">{title}</h1>
          {meta}
        </div>
        {description && <p className="m-0 mt-1 max-w-[72ch] text-body text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

// ─── Empty state ───────────────────────────────────────────────────────

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** `page` fills the available area; `inline` sits inside a panel. */
  size?: 'page' | 'inline';
  className?: string;
}

export function EmptyState({ icon, title, description, action, size = 'inline', className }: EmptyStateProps): React.ReactElement {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        size === 'page' ? 'min-h-[360px] flex-1 py-16' : 'py-10',
        className,
      )}
    >
      {icon && (
        <div className="pp-raised mb-4 flex size-10 items-center justify-center rounded-md text-fg-muted [&_svg]:size-5">
          {icon}
        </div>
      )}
      <h3 className="m-0 text-title font-semibold text-fg-strong">{title}</h3>
      {description && <p className="m-0 mt-1 max-w-[42ch] text-body text-fg-muted">{description}</p>}
      {action && <div className="mt-4 flex gap-2">{action}</div>}
    </div>
  );
}

// ─── Stat ──────────────────────────────────────────────────────────────

export interface StatProps {
  label: React.ReactNode;
  value: React.ReactNode;
  /** Context under the value, e.g. "2 项进行中". */
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
  onClick?: () => void;
}

export function Stat({ label, value, hint, icon, className, onClick }: StatProps): React.ReactElement {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'flex min-w-0 flex-col items-start gap-1 rounded-md px-4 py-3 text-left',
        onClick && 'cursor-pointer transition-colors duration-150 hover:bg-elevated',
        className,
      )}
    >
      <span className="flex items-center gap-1.5 text-caption font-medium text-fg-muted [&_svg]:size-3.5">
        {icon}
        {label}
      </span>
      <span className="pp-num text-display font-semibold tracking-[-0.02em] text-fg-strong">{value}</span>
      {hint && <span className="text-caption text-fg-muted">{hint}</span>}
    </Comp>
  );
}

// ─── Page scroll ───────────────────────────────────────────────────────
// The single scroll container of a content page, with the standard
// measure and gutters. Full-height tools (editors, master-detail) skip it.

export function PageScroll({
  children,
  width = 'default',
  className,
}: {
  children: React.ReactNode;
  width?: 'narrow' | 'default' | 'wide';
  className?: string;
}): React.ReactElement {
  return (
    <div className="h-full overflow-y-auto">
      <div
        className={cn(
          'mx-auto flex flex-col px-8 pt-7 pb-12',
          width === 'narrow' && 'max-w-[840px]',
          width === 'default' && 'max-w-[1120px]',
          width === 'wide' && 'max-w-[1320px]',
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
