import { Outlet, useLocation } from 'react-router-dom';
import { Header } from './Header';
import { useKeyboardShortcuts } from '@renderer/hooks/useKeyboardShortcuts';
import { useExternalChanges } from '@renderer/hooks/useExternalChanges';
import { memo, useMemo, useEffect } from 'react';
import { motion } from 'motion/react';
import { TRANSITIONS } from '@renderer/lib/motion';
import { useLatexEngineStore } from '@renderer/stores/latexEngineStore';

function usePageKey(): string {
  const location = useLocation();
  return useMemo(() => {
    if (location.pathname.startsWith('/project/')) return 'dashboard';
    if (location.pathname.startsWith('/settings')) return 'settings';
    if (location.pathname.startsWith('/archive')) return 'archive';
    if (location.pathname.startsWith('/about')) return 'about';
    return 'home';
  }, [location.pathname]);
}

function AppShellComp(): React.ReactElement {
  const pageKey = usePageKey();
  useKeyboardShortcuts();
  useExternalChanges();

  // Initialize global LaTeX engine store — subscribes to progress events
  // once for the entire app lifetime so downloads persist across page switches
  const initEngine = useLatexEngineStore((s) => s.init);
  useEffect(() => {
    initEngine();
  }, [initEngine]);

  // Route changes cross-fade the content area only; the title bar is static.
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-canvas">
      <Header />
      <motion.div
        key={pageKey}
        className="min-h-0 flex-1"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={TRANSITIONS.enter}
      >
        <Outlet />
      </motion.div>
    </div>
  );
}

export const AppShell = memo(AppShellComp);
