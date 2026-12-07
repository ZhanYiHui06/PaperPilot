import { BrowserWindow, ipcMain, nativeTheme } from 'electron';
import type { BrowserWindowConstructorOptions } from 'electron';
import { IPC_CHANNELS } from '../../shared/types';

// Native window chrome. The app draws its own 44px title bar, but window
// controls stay native on every platform:
//   macOS          — traffic lights, inset into the title bar.
//   Windows/Linux  — the OS draws min/max/close over the title bar
//                    (Window Controls Overlay) in colours we pass in.
// Overlay colours mirror `canvas` / `textMuted` in src/theme/tokens.ts.

export const TITLE_BAR_HEIGHT = 44;

type Mode = 'light' | 'dark';

const OVERLAY: Record<Mode, { color: string; symbolColor: string }> = {
  light: { color: '#f6f5f2', symbolColor: '#6f6a64' },
  dark: { color: '#121110', symbolColor: '#9d978f' },
};

export function titleBarOptions(): BrowserWindowConstructorOptions {
  if (process.platform === 'darwin') {
    return {
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: { x: 16, y: 15 },
    };
  }
  return {
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...OVERLAY.light, height: TITLE_BAR_HEIGHT - 1 },
  };
}

export function registerWindowIpc(): void {
  // The renderer reports its theme so native chrome (overlay buttons, menus,
  // scrollbars) matches it.
  ipcMain.on(IPC_CHANNELS.WINDOW_SET_THEME, (e, mode: unknown) => {
    if (mode !== 'light' && mode !== 'dark') return;
    nativeTheme.themeSource = mode;
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win && process.platform !== 'darwin') {
      win.setTitleBarOverlay({
        ...OVERLAY[mode],
        height: TITLE_BAR_HEIGHT - 1,
      });
    }
  });
}
