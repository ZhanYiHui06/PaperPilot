import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
const handlers = new Map<string, Handler>();
const nextSavePath = { value: '' };

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: Handler) => {
      handlers.set(channel, fn);
    },
  },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: {
    showSaveDialog: async () => ({ canceled: false, filePath: nextSavePath.value }),
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  },
}));

const { registerDialogIpc } = await import('../ipc/dialog');
const { IPC_CHANNELS } = await import('../../shared/types');

let dir = '';

function call(channel: string, ...args: unknown[]): Promise<unknown> {
  const fn = handlers.get(channel);
  if (!fn) throw new Error(`no handler for ${channel}`);
  return fn({}, ...args);
}

beforeEach(() => {
  handlers.clear();
  registerDialogIpc();
  dir = mkdtempSync(join(tmpdir(), 'paperpilot-dialog-test-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('DIALOG_WRITE_FILE', () => {
  it('writes to the path the user picked in the save dialog', async () => {
    nextSavePath.value = join(dir, 'export.json');
    const picked = await call(IPC_CHANNELS.DIALOG_SAVE_FILE, 'export.json');
    await call(IPC_CHANNELS.DIALOG_WRITE_FILE, picked, '{"ok":true}');
    expect(readFileSync(nextSavePath.value, 'utf-8')).toBe('{"ok":true}');
  });

  it('rejects a path that did not come from the save dialog', async () => {
    const target = join(dir, 'not-approved.txt');
    await expect(call(IPC_CHANNELS.DIALOG_WRITE_FILE, target, 'x')).rejects.toThrow();
    expect(existsSync(target)).toBe(false);
  });

  it('allows each approved path to be written only once', async () => {
    nextSavePath.value = join(dir, 'once.md');
    const picked = await call(IPC_CHANNELS.DIALOG_SAVE_FILE, 'once.md');
    await call(IPC_CHANNELS.DIALOG_WRITE_FILE, picked, 'first');
    await expect(call(IPC_CHANNELS.DIALOG_WRITE_FILE, picked, 'second')).rejects.toThrow();
    expect(readFileSync(nextSavePath.value, 'utf-8')).toBe('first');
  });
});
