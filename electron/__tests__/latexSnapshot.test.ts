import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import {
  cleanupTempDirs,
  createTempUserDataDir,
  initTestDb,
  type DbModule,
} from '../../database/__tests__/helpers';

vi.mock('electron', () => ({
  app: {
    getPath: (name: string): string => {
      const dir = process.env.PAPER_TEST_USERDATA;
      if (!dir) throw new Error(`app.getPath('${name}') called before PAPER_TEST_USERDATA was set`);
      return dir;
    },
    getName: () => 'paperpilot',
    getVersion: () => '0.0.0-test',
    isPackaged: false,
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (plain: string) => Buffer.from(plain, 'utf-8'),
    decryptString: (cipher: Buffer) => cipher.toString('utf-8'),
  },
  ipcMain: { handle: () => undefined, on: () => undefined, removeHandler: () => undefined },
}));

type LatexFilesModule = typeof import('../ipc/latex-files');

let dbModule: DbModule | null = null;
let latexFiles: LatexFilesModule;
let userDataDir = '';
let projectId = '';
let projectDir = '';

function write(relativePath: string, content: string | Buffer): void {
  const full = join(projectDir, relativePath);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
}

function read(relativePath: string): string {
  return readFileSync(join(projectDir, relativePath), 'utf-8');
}

beforeEach(async () => {
  userDataDir = createTempUserDataDir();
  dbModule = await initTestDb(userDataDir);
  // Imported after initTestDb so it shares the freshly initialised db module.
  latexFiles = await import('../ipc/latex-files');
  projectId = dbModule.createProject({ title: 'Snapshot test' }).id;
  projectDir = latexFiles.getProjectDir(projectId);
  write('.paperpilot.json', JSON.stringify({ mainFile: 'main.tex' }));
  write('main.tex', '\\documentclass{article}\\begin{document}v1\\end{document}');
  write('sections/intro.tex', 'intro v1');
  write('figures/plot.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]));
  write('main.pdf', '%PDF-compiled-output');
  write('main.aux', 'aux');
});

afterEach(() => {
  dbModule?.getDatabase().close();
  dbModule = null;
  cleanupTempDirs();
});

describe('LaTeX version snapshots', () => {
  it('labels backups by time so restoring a backup never nests names', () => {
    expect(latexFiles.backupVersionLabel(new Date(2026, 0, 5, 9, 3, 7))).toBe(
      '恢复前自动备份 · 01-05 09:03:07',
    );
  });

  it('captures source files, keeps binaries as base64 and skips build output', () => {
    const files = latexFiles.snapshotProjectFiles(projectId);
    const paths = files.map((f) => f.path).sort();
    expect(paths).toEqual(['figures/plot.png', 'main.tex', 'sections/intro.tex']);

    const png = files.find((f) => f.path === 'figures/plot.png');
    expect(png?.is_binary).toBe(true);
    expect(Buffer.from(png?.content ?? '', 'base64')).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]),
    );
  });

  it('restores a version, keeps the compiled PDF and saves a backup first', () => {
    const db = dbModule!;
    const v1 = db.createLatexVersion({
      project_id: projectId,
      version_label: 'v1',
      files: latexFiles.snapshotProjectFiles(projectId),
    });

    // Edit after v1: change a file, add a new one, recompile.
    write('sections/intro.tex', 'intro v2');
    write('sections/new.tex', 'added after v1');
    write('main.pdf', '%PDF-newer-output');

    const result = latexFiles.restoreVersionFiles(projectId, v1.id);

    expect(read('sections/intro.tex')).toBe('intro v1');
    expect(existsSync(join(projectDir, 'sections/new.tex'))).toBe(false);
    // The compiled PDF is not part of any version, so restore leaves it alone.
    expect(read('main.pdf')).toBe('%PDF-newer-output');
    expect(result.removed).toBe(1);

    // The pre-restore state is kept as its own version and can be restored back.
    const backup = db.listLatexVersions(projectId).find((v) => v.id === result.backupVersionId);
    expect(backup?.version_label).toMatch(/^恢复前自动备份 · \d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    const backupPaths = db.listLatexVersionFiles(result.backupVersionId).map((f) => f.path);
    expect(backupPaths).toContain('sections/new.tex');

    latexFiles.restoreVersionFiles(projectId, result.backupVersionId);
    expect(read('sections/intro.tex')).toBe('intro v2');
    expect(read('sections/new.tex')).toBe('added after v1');
  });

  it('refuses to restore a version without a snapshot', () => {
    const empty = dbModule!.createLatexVersion({ project_id: projectId, version_label: 'legacy' });
    expect(() => latexFiles.restoreVersionFiles(projectId, empty.id)).toThrow('没有文件快照');
    expect(read('sections/intro.tex')).toBe('intro v1');
  });

  it('never writes snapshot paths outside the project directory', () => {
    const evil = dbModule!.createLatexVersion({
      project_id: projectId,
      version_label: 'evil',
      files: [
        { path: 'main.tex', content: 'ok', is_binary: false },
        { path: '../escaped.tex', content: 'should not exist', is_binary: false },
      ],
    });
    latexFiles.restoreVersionFiles(projectId, evil.id);
    expect(existsSync(join(projectDir, '..', 'escaped.tex'))).toBe(false);
    expect(read('main.tex')).toBe('ok');
  });
});
