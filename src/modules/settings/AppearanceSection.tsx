import { useEffect, useState } from 'react';
import { Moon, Palette, Sun } from 'lucide-react';
import type { AppConfig } from '@shared/types';
import { useUIStore } from '@renderer/stores/uiStore';
import { Segmented, toast } from '@renderer/ui';
import { SettingsSection } from './SettingsSection';

type ThemeValue = AppConfig['theme'];

/** Theme applies and saves on click — there is nothing to confirm. */
export function AppearanceSection(): React.ReactElement {
  const themeMode = useUIStore((s) => s.themeMode);
  const setThemeMode = useUIStore((s) => s.setThemeMode);
  const [config, setConfig] = useState<AppConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.api.db.appConfig
      .get()
      .then((c) => {
        if (!cancelled) setConfig({ theme: 'light', ...(c ?? {}) });
      })
      .catch(() => {
        if (!cancelled) setConfig({ theme: themeMode });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = async (theme: ThemeValue): Promise<void> => {
    const prev = themeMode;
    setThemeMode(theme);
    try {
      const next = { ...(config ?? {}), theme } as AppConfig;
      await window.api.db.appConfig.save(next);
      setConfig(next);
    } catch (e) {
      setThemeMode(prev);
      toast.error({ title: '保存失败', description: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <SettingsSection id="appearance" title="外观" icon={<Palette />} loading={!config}>
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-body font-medium text-fg">主题</div>
          <p className="m-0 mt-0.5 text-caption text-fg-muted">切换后立即生效。</p>
        </div>
        <Segmented<ThemeValue>
          aria-label="主题"
          value={themeMode}
          onChange={(v) => void change(v)}
          options={[
            { value: 'light', label: '浅色', icon: <Sun /> },
            { value: 'dark', label: '深色', icon: <Moon /> },
          ]}
        />
      </div>
    </SettingsSection>
  );
}
