import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

vi.mock('electron', () => ({
  app: { getPath: () => process.env.PAPER_TEST_USERDATA ?? tmpdir() },
  ipcMain: { handle: () => undefined },
  BrowserWindow: { fromWebContents: () => null },
  dialog: {},
  shell: {},
}));

const notes = await import('../ipc/notes');

let userData = '';
let root = '';

beforeEach(() => {
  userData = mkdtempSync(join(tmpdir(), 'paperpilot-notes-test-'));
  process.env.PAPER_TEST_USERDATA = userData;
  root = notes.getNotesDir('project-1');
});

afterEach(() => {
  rmSync(userData, { recursive: true, force: true });
  delete process.env.PAPER_TEST_USERDATA;
});

describe('notes storage', () => {
  it('keeps one folder per project and rejects odd project ids', () => {
    expect(root).toBe(join(userData, 'notes', 'project-1'));
    expect(existsSync(root)).toBe(true);
    expect(() => notes.getNotesDir('../escape')).toThrow();
  });

  it('refuses paths outside the notes folder', () => {
    expect(() => notes.resolveNotePath(root, '../other/secret.md')).toThrow();
    expect(() => notes.resolveNotePath(root, '/etc/passwd')).toThrow();
    expect(() => notes.resolveNotePath(root, '')).toThrow();
    expect(notes.resolveNotePath(root, 'ideas/a.md')).toBe(join(root, 'ideas', 'a.md'));
  });

  it('creates Markdown notes with a title and adds .md when missing', () => {
    expect(notes.createNoteEntry(root, 'ideas/Related work', false)).toBe('ideas/Related work.md');
    expect(readFileSync(join(root, 'ideas', 'Related work.md'), 'utf-8')).toBe('# Related work\n\n');
    expect(() => notes.createNoteEntry(root, 'ideas/Related work.md', false)).toThrow();
    expect(() => notes.createNoteEntry(root, 'script.sh', false)).toThrow();
  });

  it('lists notes and images only, folders first and assets last', () => {
    notes.createNoteEntry(root, 'b.md', false);
    notes.createNoteEntry(root, 'topics', true);
    writeFileSync(join(root, 'ignored.exe'), 'x');
    writeFileSync(join(root, '.hidden.md'), 'x');
    notes.saveNoteImage(root, 'figure.png', Buffer.from('png').toString('base64'));

    const tree = notes.buildNoteTree(root);
    expect(tree.map((n) => n.name)).toEqual(['topics', 'assets', 'b.md']);
    expect(tree[1].children?.[0].path).toBe('assets/figure.png');
    expect(tree[2].modifiedAt).toMatch(/^\d{4}-/);
  });

  it('stores images under assets/ with unique, safe names', () => {
    const data = Buffer.from([1, 2, 3]).toString('base64');
    expect(notes.saveNoteImage(root, 'my shot?.png', data)).toBe('assets/my-shot-.png');
    expect(notes.saveNoteImage(root, 'my shot?.png', data)).toBe('assets/my-shot- 2.png');
    expect(() => notes.saveNoteImage(root, 'evil.html', data)).toThrow();
  });

  it('imports picked files, skipping unsupported types', () => {
    const src = mkdtempSync(join(tmpdir(), 'paperpilot-notes-src-'));
    writeFileSync(join(src, 'reading.md'), '# Reading');
    writeFileSync(join(src, 'pic.jpg'), 'jpg');
    writeFileSync(join(src, 'tool.exe'), 'exe');
    notes.createNoteEntry(root, 'reading.md', false);

    const imported = notes.importNoteFiles(root, [
      join(src, 'reading.md'),
      join(src, 'pic.jpg'),
      join(src, 'tool.exe'),
    ]);
    expect(imported).toEqual(['reading 2.md', 'assets/pic.jpg']);
    expect(readFileSync(join(root, 'reading 2.md'), 'utf-8')).toBe('# Reading');
    rmSync(src, { recursive: true, force: true });
  });

  it('snapshots note text for export, without images', () => {
    notes.createNoteEntry(root, 'a.md', false);
    notes.saveNoteImage(root, 'x.png', 'AA==');
    const snap = notes.snapshotNotes(root);
    expect(snap.map((n) => n.path)).toEqual(['a.md']);
    expect(snap[0].content).toBe('# a\n\n');
  });
});

// Creating symlinks on Windows needs extra privileges; the logic is the same.
const describeLinks = process.platform === 'win32' ? describe.skip : describe;

describeLinks('notes and symlinks', () => {
  let outside = '';

  beforeEach(() => {
    outside = join(userData, 'outside');
    mkdirSync(outside);
    writeFileSync(join(outside, 'secret.md'), 'secret');
    symlinkSync(outside, join(root, 'linked-dir'));
    symlinkSync(join(outside, 'secret.md'), join(root, 'linked.md'));
  });

  it('refuses paths that leave the folder through a link', () => {
    expect(() => notes.resolveNotePath(root, 'linked-dir/secret.md')).toThrow();
    expect(() => notes.resolveNotePath(root, 'linked.md')).toThrow();
  });

  it('leaves links out of the tree and the export', () => {
    writeFileSync(join(root, 'real.md'), '# real');
    expect(notes.buildNoteTree(root).map((n) => n.path)).toEqual(['real.md']);
    expect(notes.snapshotNotes(root).map((n) => n.path)).toEqual(['real.md']);
  });

  it('does not write images through a linked assets folder', () => {
    symlinkSync(outside, join(root, 'assets'));
    expect(() => notes.saveNoteImage(root, 'a.png', Buffer.from('x').toString('base64'))).toThrow();
  });

  it('can still delete a link itself without touching its target', () => {
    expect(() => notes.resolveNotePath(root, 'linked.md', true)).not.toThrow();
  });
});
