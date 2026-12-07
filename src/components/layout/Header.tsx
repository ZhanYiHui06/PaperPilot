import { memo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import iconBlack from '@renderer/assets/logo/icon_black.svg';
import iconWhite from '@renderer/assets/logo/icon_white.svg';
import { useProjectStore } from '@renderer/stores/projectStore';
import { useUIStore } from '@renderer/stores/uiStore';
import { cn } from '@renderer/ui';

// App title bar. One bar for the whole app: identity on the left, where-am-I
// breadcrumb next to it, global destinations on the right. Window controls
// are native (see electron/ipc/window.ts); this bar only leaves room for them:
// traffic lights on the left on macOS, the overlay buttons on the right
// elsewhere. It is chrome — it never animates.

// Space the native controls occupy. On Windows/Linux the overlay's real
// width is exposed as env(titlebar-area-*); 138px is the fallback.
function controlsPadding(platform: string): React.CSSProperties {
  return platform === 'darwin'
    ? { paddingLeft: 80, paddingRight: 12 }
    : platform === 'win32' || platform === 'linux'
      ? {
          paddingLeft: 12,
          paddingRight: 'calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, calc(100vw - 138px)) + 8px)',
        }
      : { paddingLeft: 12, paddingRight: 12 };
}

const DRAG = '[-webkit-app-region:drag]';
const NO_DRAG = '[-webkit-app-region:no-drag]';

const SECTION_LABEL: Record<string, string> = {
  settings: '设置',
  archive: '归档',
  about: '关于',
};

const PROJECT_TAB_LABEL: Record<string, string> = {
  overview: '概览',
  notes: '笔记',
  code: '代码',
  experiments: '实验',
  writing: '写作',
  submission: '投稿',
  export: '导出',
};

function Crumbs(): React.ReactElement | null {
  const { pathname } = useLocation();
  const project = useProjectStore((s) => s.currentProject);
  const seg = pathname.split('/').filter(Boolean);

  let items: { label: string; to?: string }[] = [];
  if (seg[0] === 'project' && seg[1]) {
    items = [
      { label: '项目', to: '/' },
      {
        label: project?.id === seg[1] ? project.title : '…',
        to: `/project/${seg[1]}/overview`,
      },
      { label: PROJECT_TAB_LABEL[seg[2] ?? 'overview'] ?? '' },
    ];
  } else if (seg[0] && SECTION_LABEL[seg[0]]) {
    items = [{ label: '项目', to: '/' }, { label: SECTION_LABEL[seg[0]] }];
  } else {
    items = [{ label: '项目' }];
  }

  return (
    <nav aria-label="位置" className="flex min-w-0 items-center gap-0.5 text-body">
      {items.map((item, i) => {
        const last = i === items.length - 1;
        return (
          <span key={i} className="flex min-w-0 items-center gap-0.5">
            {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />}
            {item.to && !last ? (
              <Link
                to={item.to}
                className={cn(
                  NO_DRAG,
                  'truncate rounded-xs px-1.5 py-0.5 text-fg-muted no-underline transition-colors duration-100 hover:bg-tint hover:text-fg-strong',
                  i === 1 && 'max-w-[320px]',
                )}
              >
                {item.label}
              </Link>
            ) : (
              <span className="truncate px-1.5 py-0.5 font-medium text-fg-strong">{item.label}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

function NavLink({ to, children }: { to: string; children: React.ReactNode }): React.ReactElement {
  const { pathname } = useLocation();
  const active = pathname.startsWith(to);
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cn(
        NO_DRAG,
        'flex h-7 items-center rounded-sm px-2.5 text-body no-underline transition-colors duration-100',
        active ? 'bg-tint font-medium text-fg-strong' : 'text-fg-muted hover:bg-tint hover:text-fg-strong',
      )}
    >
      {children}
    </Link>
  );
}

function HeaderComp(): React.ReactElement {
  const navigate = useNavigate();
  const isDark = useUIStore((s) => s.themeMode) === 'dark';
  return (
    <header
      className={cn(DRAG, 'flex h-11 shrink-0 items-center border-b border-hairline bg-canvas select-none')}
      style={controlsPadding(window.api.window.platform)}
    >
      <button
        type="button"
        onClick={() => navigate('/')}
        className={cn(
          NO_DRAG,
          'flex h-7 cursor-pointer items-center gap-2 rounded-sm border-0 bg-transparent px-1.5 hover:bg-tint',
        )}
        aria-label="PaperPilot 首页"
      >
        <img src={isDark ? iconWhite : iconBlack} alt="" className="size-[18px]" />
        <span className="text-body-lg font-semibold tracking-[-0.015em] text-fg-strong">PaperPilot</span>
      </button>

      <span className="mx-2 h-4 w-px bg-line" />

      <div className="min-w-0 flex-1">
        <Crumbs />
      </div>

      <nav className="flex items-center gap-0.5">
        <NavLink to="/archive">归档</NavLink>
        <NavLink to="/settings">设置</NavLink>
        <NavLink to="/about">关于</NavLink>
      </nav>
    </header>
  );
}

export const Header = memo(HeaderComp);
