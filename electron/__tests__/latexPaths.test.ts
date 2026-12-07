import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;
const handlers = new Map<string, Handler>();

vi.mock('electron', () => ({
  app: { getPath: () => process.env.PAPER_TEST_USERDATA ?? tmpdir() },
  ipcMain: {
    handle: (channel: string, fn: Handler) => {
      handlers.set(channel, fn);
    },
  },
}));

const { IPC_CHANNELS } = await import('../../shared/types');
const latexFiles = await import('../ipc/latex-files');
const { assertSafeId, resolveInside } = await import('../ipc/safePath');
latexFiles.registerLatexFileIpc();

const PROJECT = 'project-1';
let userData = '';
let projectDir = '';
let outside = '';

function call(channel: string, ...args: unknown[]): Promise<unknown> {
  const fn = handlers.get(channel);
  if (!fn) throw new Error(`handler not registered: ${channel}`);
  return fn({}, ...args);
}

beforeEach(() => {
  userData = mkdtempSync(join(tmpdir(), 'paperpilot-latex-paths-'));
  process.env.PAPER_TEST_USERDATA = userData;
  projectDir = latexFiles.getProjectDir(PROJECT);
  mkdirSync(join(projectDir, 'sections'), { recursive: true });
  writeFileSync(join(projectDir, 'main.tex'), 'main');
  writeFileSync(join(projectDir, 'sections', 'intro.tex'), 'intro');
  // A file next to the project folder that no handler may touch.
  outside = join(userData, 'secret.txt');
  writeFileSync(outside, 'secret');
});

afterEach(() => {
  rmSync(userData, { recursive: true, force: true });
  delete process.env.PAPER_TEST_USERDATA;
});

describe('resolveInside / resolveProjectPath', () => {
  it('resolves normal and nested relative paths inside the root', () => {
    expect(latexFiles.resolveProjectPath(projectDir, 'main.tex')).toBe(join(projectDir, 'main.tex'));
    expect(latexFiles.resolveProjectPath(projectDir, 'sections/intro.tex')).toBe(
      join(projectDir, 'sections', 'intro.tex'),
    );
    expect(latexFiles.resolveProjectPath(projectDir, 'a/b/../c.tex')).toBe(join(projectDir, 'a', 'c.tex'));
    expect(latexFiles.resolveProjectPath(projectDir, './figures/plot.png')).toBe(
      join(projectDir, 'figures', 'plot.png'),
    );
  });

  it('rejects .. escapes', () => {
    expect(() => latexFiles.resolveProjectPath(projectDir, '../secret.txt')).toThrow();
    expect(() => latexFiles.resolveProjectPath(projectDir, 'sections/../../secret.txt')).toThrow();
    expect(() => latexFiles.resolveProjectPath(projectDir, '..')).toThrow();
    // Sibling folder whose name starts with the project folder's name.
    expect(() => latexFiles.resolveProjectPath(projectDir, `../${PROJECT}-other/x.tex`)).toThrow();
  });

  it('rejects absolute paths', () => {
    expect(() => latexFiles.resolveProjectPath(projectDir, '/etc/passwd')).toThrow();
    expect(() => latexFiles.resolveProjectPath(projectDir, resolve(outside))).toThrow();
  });

  it('rejects empty, non-string and root-only paths', () => {
    expect(() => latexFiles.resolveProjectPath(projectDir, '')).toThrow();
    expect(() => latexFiles.resolveProjectPath(projectDir, '   ')).toThrow();
    expect(() => latexFiles.resolveProjectPath(projectDir, '.')).toThrow();
    expect(() => latexFiles.resolveProjectPath(projectDir, undefined)).toThrow();
    expect(() => resolveInside(projectDir, 42)).toThrow();
  });

  it('validates project ids', () => {
    expect(() => assertSafeId('3f2b1c4e-aaaa-bbbb-cccc-123456789abc')).not.toThrow();
    for (const bad of ['../escape', 'a/b', '..', '', '/abs', 'a\\b']) {
      expect(() => assertSafeId(bad)).toThrow();
      expect(() => latexFiles.getProjectDir(bad)).toThrow();
    }
  });
});

describe('LaTeX file IPC handlers', () => {
  it('still work for valid relative paths', async () => {
    expect(await call(IPC_CHANNELS.LATEX_READ_FILE, PROJECT, 'sections/intro.tex')).toBe('intro');
    await call(IPC_CHANNELS.LATEX_WRITE_FILE, PROJECT, 'chapters/one.tex', 'one');
    expect(readFileSync(join(projectDir, 'chapters', 'one.tex'), 'utf-8')).toBe('one');
    await call(IPC_CHANNELS.LATEX_CREATE_FILE, PROJECT, 'figures', true);
    expect(existsSync(join(projectDir, 'figures'))).toBe(true);
    await call(IPC_CHANNELS.LATEX_RENAME_FILE, PROJECT, 'chapters/one.tex', 'chapters/first.tex');
    expect(existsSync(join(projectDir, 'chapters', 'first.tex'))).toBe(true);
    await call(IPC_CHANNELS.LATEX_DELETE_FILE, PROJECT, 'chapters/first.tex');
    expect(existsSync(join(projectDir, 'chapters', 'first.tex'))).toBe(false);
    await call(IPC_CHANNELS.LATEX_SET_MAIN_FILE, PROJECT, 'main.tex');
    expect(await call(IPC_CHANNELS.LATEX_GET_MAIN_FILE, PROJECT)).toBe('main.tex');
  });

  it('refuse to read outside the project', async () => {
    await expect(call(IPC_CHANNELS.LATEX_READ_FILE, PROJECT, '../secret.txt')).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_READ_BINARY_FILE, PROJECT, outside)).rejects.toThrow();
  });

  it('refuse to write, create or delete outside the project', async () => {
    await expect(call(IPC_CHANNELS.LATEX_WRITE_FILE, PROJECT, '../secret.txt', 'pwned')).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_CREATE_FILE, PROJECT, '../new.txt', false)).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_DELETE_FILE, PROJECT, '../secret.txt')).rejects.toThrow();
    // Deleting "" or "." used to resolve to the project folder itself.
    await expect(call(IPC_CHANNELS.LATEX_DELETE_FILE, PROJECT, '')).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_DELETE_FILE, PROJECT, '.')).rejects.toThrow();
    expect(readFileSync(outside, 'utf-8')).toBe('secret');
    expect(existsSync(join(userData, 'new.txt'))).toBe(false);
    expect(existsSync(join(projectDir, 'main.tex'))).toBe(true);
  });

  it('check both source and destination of a rename', async () => {
    await expect(call(IPC_CHANNELS.LATEX_RENAME_FILE, PROJECT, 'main.tex', '../moved.tex')).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_RENAME_FILE, PROJECT, '../secret.txt', 'stolen.txt')).rejects.toThrow();
    expect(existsSync(join(projectDir, 'main.tex'))).toBe(true);
    expect(existsSync(join(userData, 'moved.tex'))).toBe(false);
    expect(existsSync(outside)).toBe(true);
    expect(existsSync(join(projectDir, 'stolen.txt'))).toBe(false);
  });

  it('refuse an out-of-project main file', async () => {
    await expect(call(IPC_CHANNELS.LATEX_SET_MAIN_FILE, PROJECT, '../secret.txt')).rejects.toThrow();
  });

  it('refuse project ids that escape the storage folder', async () => {
    await expect(call(IPC_CHANNELS.LATEX_READ_FILE, '..', 'secret.txt')).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_LIST_FILES, '../x')).rejects.toThrow();
  });
});
