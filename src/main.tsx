import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { ThemeProvider, ConfigProvider, ToastHost as LegacyToastHost } from '@lobehub/ui';
import { LazyMotion, domAnimation } from 'motion/react';
import * as m from 'motion/react-m';
import { injectApiMockIfMissing } from './lib/apiMock';
import { useUIStore } from './stores/uiStore';
import { applyCssVariables } from './theme/tokens';
import { buildAntdTheme } from './theme/antdTheme';
import { ConfirmHost, ToastHost, TooltipProvider } from './ui';
import './index.css';

// Dev-only: mock window.api for non-Electron browser preview (e.g., TRAE built-in browser)
injectApiMockIfMissing();

// Paint with the light tokens until the saved theme is read.
applyCssVariables('light');

/**
 * Wraps @lobehub/ui ThemeProvider so the `appearance` prop reactively tracks
 * the persisted theme mode stored in uiStore. On first mount, it hydrates the
 * store from the DB-backed app config so the user's last choice is restored.
 */
function AppThemeProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const themeMode = useUIStore((s) => s.themeMode);
  const setThemeMode = useUIStore((s) => s.setThemeMode);
  const setThemeModeLoaded = useUIStore((s) => s.setThemeModeLoaded);

  // Hydrate persisted theme from DB once on startup.
  useEffect(() => {
    let cancelled = false;
    window.api.db.appConfig
      .get()
      .then((config) => {
        if (cancelled) return;
        if (config?.theme === 'dark' || config?.theme === 'light') {
          setThemeMode(config.theme);
        }
        setThemeModeLoaded(true);
      })
      .catch(() => {
        setThemeModeLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [setThemeMode, setThemeModeLoaded]);

  // Design tokens → CSS variables on <html>. Runs before paint on mode change.
  React.useLayoutEffect(() => {
    applyCssVariables(themeMode);
  }, [themeMode]);

  // Transitional: antd / @lobehub/ui components not yet migrated to src/ui
  // render from the same tokens. Web fonts from CDNs are disabled — fonts
  // are bundled locally.
  const antdTheme = React.useMemo(() => buildAntdTheme(themeMode), [themeMode]);

  return (
    <ThemeProvider
      appearance={themeMode}
      defaultAppearance="light"
      enableCustomFonts={false}
      theme={antdTheme}
    >
      <TooltipProvider delay={400}>{children}</TooltipProvider>
    </ThemeProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LazyMotion features={domAnimation}>
      <ConfigProvider motion={m}>
        <AppThemeProvider>
          <HashRouter>
            <App />
          </HashRouter>
          <ToastHost />
          <ConfirmHost />
          <LegacyToastHost />
        </AppThemeProvider>
      </ConfigProvider>
    </LazyMotion>
  </React.StrictMode>,
);
