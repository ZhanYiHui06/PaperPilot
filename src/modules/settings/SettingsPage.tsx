import { memo, useEffect, useRef, useState } from 'react';
import { Bot, Cpu, HardDrive, Mail, Palette, Server, Sparkles } from 'lucide-react';
import { PageHeader, cn } from '@renderer/ui';
import { LLMConfigSection } from './LLMConfigSection';
import { EmailConfigSection } from './EmailConfigSection';
import { StorageSection } from './StorageSection';
import { LatexEngineSection } from './LatexEngineSection';
import { AppearanceSection } from './AppearanceSection';
import { McpSection } from './McpSection';
import { RemoteServersSection } from './RemoteServersSection';

const GITHUB_URL = 'https://github.com/ZhanYiHui06/PaperPilot';

const GithubIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"
    />
  </svg>
);

const SECTIONS = [
  { id: 'llm', label: 'AI 模型', icon: Sparkles },
  { id: 'email', label: '投稿邮箱', icon: Mail },
  { id: 'latex', label: 'LaTeX 编译', icon: Cpu },
  { id: 'storage', label: '存储位置', icon: HardDrive },
  { id: 'mcp', label: 'Agent 接入', icon: Bot },
  { id: 'remote', label: '远程服务器', icon: Server },
  { id: 'appearance', label: '外观', icon: Palette },
] as const;

/** Index on the left, sections on the right; the index follows the scroll. */
function SettingsPageComp(): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string>(SECTIONS[0].id);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { root, rootMargin: '0px 0px -70% 0px' },
    );
    const t = window.setTimeout(() => {
      SECTIONS.forEach((s) => {
        const el = document.getElementById(s.id);
        if (el) observer.observe(el);
      });
    }, 0);
    return () => {
      window.clearTimeout(t);
      observer.disconnect();
    };
  }, []);

  const jump = (id: string): void => {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div ref={scrollRef} className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-[1000px] grid-cols-[168px_minmax(0,1fr)] gap-10 px-8 pt-8 pb-16">
        <nav aria-label="设置分区" className="sticky top-8 flex h-fit flex-col gap-0.5 pt-[52px]">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => jump(id)}
              aria-current={active === id ? 'true' : undefined}
              className={cn(
                'flex h-8 cursor-pointer items-center gap-2.5 rounded-sm border-0 bg-transparent px-2.5 text-left text-body transition-colors duration-100',
                active === id
                  ? 'bg-tint font-medium text-fg-strong'
                  : 'text-fg-muted hover:bg-tint hover:text-fg-strong',
              )}
            >
              <Icon className={cn('size-4', active === id ? 'text-accent' : 'text-fg-subtle')} />
              {label}
            </button>
          ))}
        </nav>

        <div className="flex min-w-0 flex-col gap-4">
          <PageHeader title="设置" className="mb-2" />
          <LLMConfigSection />
          <EmailConfigSection />
          <LatexEngineSection />
          <StorageSection />
          <McpSection />
          <RemoteServersSection />
          <AppearanceSection />

          <footer className="flex items-center justify-center gap-2.5 pt-6 text-caption text-fg-subtle">
            <span>PaperPilot Alpha 1.0</span>
            <span aria-hidden>·</span>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub"
              className="inline-flex text-fg-subtle transition-colors duration-100 hover:text-fg"
            >
              <GithubIcon size={14} />
            </a>
          </footer>
        </div>
      </div>
    </div>
  );
}

export const SettingsPage = memo(SettingsPageComp);
