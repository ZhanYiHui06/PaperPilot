import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import App from './App';
import { useUIStore } from './stores/uiStore';
import { applyCssVariables } from './theme/tokens';
import { ConfirmHost, ToastHost, TooltipProvider } from './ui';
import './index.css';

// Paint with the light tokens until the saved theme is read.
applyCssVariables('light');

/**
 * Keeps the --pp-* CSS variables in step with the persisted theme mode. On
 * first mount it hydrates uiStore from the DB-backed app config so the user's
 * last choice is restored.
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
    window.api.window.setTheme(themeMode);
  }, [themeMode]);

  return <TooltipProvider delay={400}>{children}</TooltipProvider>;
}

function render(): void {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <MotionConfig reducedMotion="user">
        <AppThemeProvider>
          <HashRouter>
            <App />
          </HashRouter>
          <ToastHost />
          <ConfirmHost />
        </AppThemeProvider>
      </MotionConfig>
    </React.StrictMode>,
  );
}

// Dev-only: mock window.api for non-Electron browser preview (npm run dev:web).
// Loaded dynamically and behind import.meta.env.DEV so production builds drop
// the mock entirely; the packaged app always has window.api from the preload.
if (import.meta.env.DEV && !window.api) {
  import('./lib/apiMock').then((m) => {
    m.injectApiMockIfMissing();
    render();
  });
} else {
  render();
}
