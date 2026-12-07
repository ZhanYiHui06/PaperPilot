import { ipcMain, dialog, BrowserWindow } from 'electron';
import { writeFileSync } from 'fs';
import { resolve } from 'path';
import { IPC_CHANNELS } from '../../shared/types';

// Paths the user picked in a save dialog that have not been written yet.
// DIALOG_WRITE_FILE only accepts a path from this set, and each path can be
// written once, so a compromised renderer cannot write to arbitrary locations.
const approvedSavePaths = new Set<string>();

export function registerDialogIpc(): void {
  ipcMain.handle(
    IPC_CHANNELS.DIALOG_SAVE_FILE,
    async (
      _e,
      defaultName: string,
      filters?: Array<{ name: string; extensions: string[] }>,
    ): Promise<string | null> => {
      const win = BrowserWindow.getFocusedWindow();
      const options = {
        defaultPath: defaultName,
        filters: filters ?? [
          { name: 'JSON', extensions: ['json'] },
          { name: 'Markdown', extensions: ['md'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      };
      // Attach to focused window when available; otherwise fall back to a
      // windowless dialog (passing `undefined` is supported by Electron and
      // avoids leaking an empty BrowserWindow instance).
      const result = win
        ? await dialog.showSaveDialog(win, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return null;
      approvedSavePaths.add(resolve(result.filePath));
      return result.filePath;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.DIALOG_OPEN_DIRECTORY,
    async (): Promise<string | null> => {
      const win = BrowserWindow.getFocusedWindow();
      const options = { properties: ['openDirectory' as const] };
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options);
      return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
    },
  );

  // Writes text content to a file path the user just chose via
  // DIALOG_SAVE_FILE. The renderer process cannot touch the filesystem
  // directly, so this IPC channel is the only way to persist exports to disk.
  // Any other path is rejected.
  ipcMain.handle(
    IPC_CHANNELS.DIALOG_WRITE_FILE,
    async (_e, filePath: string, content: string): Promise<void> => {
      const target = typeof filePath === 'string' ? resolve(filePath) : '';
      if (!approvedSavePaths.delete(target)) {
        throw new Error('只能写入通过保存对话框选择的文件路径');
      }
      writeFileSync(target, content, 'utf-8');
    },
  );
}
