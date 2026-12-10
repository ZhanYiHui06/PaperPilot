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
  /** The panel fills its parent's height and its body scrolls on its own. */
  scroll?: boolean;
  id?: string;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
}

export function Panel({
  title,
  icon,
  extra,
  flush,
  footer,
  scroll,
  id,
  className,
  bodyClassName,
  children,
}: PanelProps): React.ReactElement {
  return (
    <section
      id={id}
      className={cn(
        'flex min-w-0 flex-col rounded-lg bg-elevated p-1 shadow-xs ring-1 ring-line',
        scroll && 'min-h-0',
        className,
      )}
    >
      {(title || extra) && (
        // The section's 4px padding sits above the header but not below it,
        // so the header pads 4px less on top: a 26px button ends up 8px from
        // the top border, the body and the right border (pb is 9px: the
        // body's 1px ring is drawn outside it), and a title is
        // centred between the top border and the body.
        // Plain-text extras (counts, status) add their own `pr-2` to line up
        // with the title's 16px inset on the left.
        // A title that starts with a button (e.g. a sidebar toggle) gets the
        // same 8px on the left.
        <header
          className={cn(
            'flex min-h-[39px] items-center gap-2 pt-1 pr-1 pb-[9px] pl-3',
            '[&:has(>h2>button:first-child)]:pl-1 [&:has(>h2>span:first-child>button:first-child)]:pl-1',
          )}
        >
          {icon && <span className="flex text-fg-subtle [&_svg]:size-4">{icon}</span>}
          {title && <h2 className="m-0 min-w-0 truncate text-body font-medium text-fg-muted">{title}</h2>}
          {extra && <div className="ml-auto flex items-center gap-2">{extra}</div>}
        </header>
      )}
      {footer ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md bg-surface ring-1 ring-hairline">
          <div
            className={cn(
              'min-h-0 flex-1',
              scroll ? 'overflow-y-auto' : 'overflow-hidden',
              !flush && 'p-4',
              bodyClassName,
            )}
          >
            {children}
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-hairline px-4 py-2.5">{footer}</div>
        </div>
      ) : (
        <div
          className={cn(
            // Clip to the rounded corners, so row hovers and selections
            // at the edges do not cover them.
            'min-h-0 flex-1 rounded-md bg-surface ring-1 ring-hairline',
            scroll ? 'overflow-y-auto' : 'overflow-hidden',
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

export function PageHeader({
  title,
  description,
  eyebrow,
  meta,
  actions,
  className,
}: PageHeaderProps): React.ReactElement {
  return (
    // The title row is always as tall as a button, so the title sits at the
    // same height on every page whether or not it has actions.
    <header className={cn('min-w-0', className)}>
      {eyebrow && <div className="mb-1 text-caption font-medium text-fg-muted">{eyebrow}</div>}
      <div className="flex min-h-8 items-center justify-between gap-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="m-0 truncate text-heading font-semibold tracking-[-0.01em] text-fg-strong">{title}</h1>
          {meta}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {description && <p className="m-0 mt-1 max-w-[72ch] text-body text-fg-muted">{description}</p>}
    </header>
  );
}

// ─── Empty state ───────────────────────────────────────────────────────

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** `page` fills and centres in its container (a whole panel body or
   *  pane); `inline` is a compact block inside other content. */
  size?: 'page' | 'inline';
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  size = 'inline',
  className,
}: EmptyStateProps): React.ReactElement {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center px-6 text-center',
        size === 'page' ? 'min-h-[320px] flex-1 py-12' : 'py-10',
        className,
      )}
    >
      {icon && (
        <div className="pp-raised mb-4 flex size-10 items-center justify-center rounded-md text-fg-muted [&_svg]:size-5">
          {icon}
        </div>
      )}
      <h3 className="m-0 text-title font-semibold text-balance text-fg-strong">{title}</h3>
      {description && <p className="m-0 mt-1.5 max-w-[36ch] text-body text-balance text-fg-muted">{description}</p>}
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

// ─── Page ──────────────────────────────────────────────────────────────
// The frame every project tab uses, so they share one shape: the same
// header (title, one-line purpose, actions) at the same place, the same
// gutters, and content built from Panels below it.
//
//   layout="scroll"  the whole page scrolls (overview, experiments, export)
//   layout="fill"    the page fills the window and its Panels scroll on
//                    their own (master–detail lists, the editor)
//
// Project pages sit left-aligned against the sidebar, so the header never
// moves when switching tabs, whatever each tab's content width.

// Narrow windows (see COMPACT_QUERY) trade some gutter for content.
const COMPACT_GUTTERS = 'max-[1119px]:px-5 max-[1119px]:pt-5';

const PAGE_WIDTH = {
  default: 'max-w-[1320px]',
  full: '',
} as const;

export interface PageProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  layout?: 'scroll' | 'fill';
  width?: keyof typeof PAGE_WIDTH;
  /** Classes for the content area under the header. */
  bodyClassName?: string;
  children?: React.ReactNode;
}

export function Page({
  title,
  description,
  meta,
  actions,
  layout = 'scroll',
  width = 'default',
  bodyClassName,
  children,
}: PageProps): React.ReactElement {
  const header = (
    <PageHeader title={title} description={description} meta={meta} actions={actions} className="mb-5 shrink-0" />
  );
  if (layout === 'fill') {
    return (
      <div className={cn('flex h-full min-h-0 w-full flex-col px-8 pt-7 pb-6', COMPACT_GUTTERS, PAGE_WIDTH[width])}>
        {header}
        <div className={cn('flex min-h-0 flex-1 gap-4', bodyClassName)}>{children}</div>
      </div>
    );
  }
  return (
    <div className="h-full overflow-y-auto">
      <div className={cn('flex w-full flex-col px-8 pt-7 pb-12', COMPACT_GUTTERS, PAGE_WIDTH[width])}>
        {header}
        <div className={cn('flex flex-col gap-4', bodyClassName)}>{children}</div>
      </div>
    </div>
  );
}
