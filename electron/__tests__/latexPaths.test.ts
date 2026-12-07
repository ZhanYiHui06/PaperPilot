import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

import { buildZip } from './zipFixture';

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

// Creating symlinks on Windows needs extra privileges; the logic is the same.
const describeLinks = process.platform === 'win32' ? describe.skip : describe;

describeLinks('symlinks inside the project', () => {
  let outsideDir = '';

  beforeEach(() => {
    outsideDir = join(userData, 'outside');
    mkdirSync(outsideDir);
    writeFileSync(join(outsideDir, 'data.txt'), 'outside data');
    symlinkSync(outsideDir, join(projectDir, 'escape-dir'));
    symlinkSync(outside, join(projectDir, 'escape-file.txt'));
    symlinkSync(join(userData, 'missing.txt'), join(projectDir, 'dangling.txt'));
    symlinkSync(join(projectDir, 'sections'), join(projectDir, 'inner-link'));
  });

  it('refuses to read or write through a link that leads out', async () => {
    await expect(call(IPC_CHANNELS.LATEX_READ_FILE, PROJECT, 'escape-file.txt')).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_READ_FILE, PROJECT, 'escape-dir/data.txt')).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_WRITE_FILE, PROJECT, 'escape-file.txt', 'pwned')).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_WRITE_FILE, PROJECT, 'escape-dir/new.tex', 'x')).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_CREATE_FILE, PROJECT, 'escape-dir/sub', true)).rejects.toThrow();
    await expect(call(IPC_CHANNELS.LATEX_RENAME_FILE, PROJECT, 'main.tex', 'escape-dir/main.tex')).rejects.toThrow();
    // A dangling link would create its target wherever it points.
    await expect(call(IPC_CHANNELS.LATEX_WRITE_FILE, PROJECT, 'dangling.txt', 'x')).rejects.toThrow();
    expect(readFileSync(outside, 'utf-8')).toBe('secret');
    expect(existsSync(join(outsideDir, 'new.tex'))).toBe(false);
    expect(existsSync(join(userData, 'missing.txt'))).toBe(false);
  });

  it('allows links that stay inside the project', async () => {
    expect(await call(IPC_CHANNELS.LATEX_READ_FILE, PROJECT, 'inner-link/intro.tex')).toBe('intro');
  });

  it('deletes an outbound link itself, never its target', async () => {
    await call(IPC_CHANNELS.LATEX_DELETE_FILE, PROJECT, 'escape-dir');
    await call(IPC_CHANNELS.LATEX_DELETE_FILE, PROJECT, 'escape-file.txt');
    expect(existsSync(join(projectDir, 'escape-dir'))).toBe(false);
    expect(readFileSync(join(outsideDir, 'data.txt'), 'utf-8')).toBe('outside data');
    expect(readFileSync(outside, 'utf-8')).toBe('secret');
  });

  it('leaves outbound links out of version snapshots', () => {
    const paths = latexFiles.snapshotProjectFiles(PROJECT).map((f) => f.path);
    expect(paths).toContain('main.tex');
    expect(paths).not.toContain('escape-file.txt');
    expect(paths.some((p) => p.startsWith('escape-dir'))).toBe(false);
  });
});

describe('zip import', () => {
  function zipFile(name: string, entries: Parameters<typeof buildZip>[0]): string {
    const p = join(userData, name);
    writeFileSync(p, buildZip(entries));
    return p;
  }

  it('extracts a normal project and detects the main file', async () => {
    const zip = zipFile('ok.zip', [
      { name: 'paper/' },
      { name: 'paper/main.tex', data: '\\documentclass{article}' },
      { name: 'paper/figs/plot.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
      { name: 'paper\\win.tex', data: 'backslash name' },
    ]);
    const result = (await call(IPC_CHANNELS.LATEX_IMPORT_ZIP, PROJECT, zip)) as { mainFile: string | null };
    expect(readFileSync(join(projectDir, 'paper', 'main.tex'), 'utf-8')).toBe('\\documentclass{article}');
    expect(readFileSync(join(projectDir, 'paper', 'figs', 'plot.png'))).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect(readFileSync(join(projectDir, 'paper', 'win.tex'), 'utf-8')).toBe('backslash name');
    expect(result.mainFile).toMatch(/(^|\/)main\.tex$/);
  });

  it.each([
    ['dot-dot', '../evil.txt'],
    ['nested dot-dot', 'a/../../evil.txt'],
    ['absolute', '/tmp/evil.txt'],
    ['drive letter', 'C:/evil.txt'],
  ])('rejects a %s entry before writing anything', async (_label, badName) => {
    const zip = zipFile('bad.zip', [
      { name: 'first.tex', data: 'written before the bad entry?' },
      { name: badName, data: 'evil' },
    ]);
    await expect(call(IPC_CHANNELS.LATEX_IMPORT_ZIP, PROJECT, zip)).rejects.toThrow();
    expect(existsSync(join(projectDir, 'first.tex'))).toBe(false);
    expect(existsSync(join(userData, 'evil.txt'))).toBe(false);
  });

  it('drops symlink entries, so later entries cannot write through them', async () => {
    const zip = zipFile('links.zip', [
      { name: 'link', data: userData, mode: 0o120777 },
      { name: 'link/evil.txt', data: 'evil' },
      { name: 'ok.tex', data: 'ok' },
    ]);
    await call(IPC_CHANNELS.LATEX_IMPORT_ZIP, PROJECT, zip);
    expect(existsSync(join(userData, 'evil.txt'))).toBe(false);
    expect(lstatSync(join(projectDir, 'link')).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(projectDir, 'link', 'evil.txt'), 'utf-8')).toBe('evil');
    expect(readFileSync(join(projectDir, 'ok.tex'), 'utf-8')).toBe('ok');
  });

  it('rejects archives that are not zips', async () => {
    const p = join(userData, 'not-a.zip');
    writeFileSync(p, 'plain text');
    await expect(call(IPC_CHANNELS.LATEX_IMPORT_ZIP, PROJECT, p)).rejects.toThrow();
  });
});
