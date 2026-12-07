import { BrowserWindow, app, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { basename, dirname, extname, join, relative, sep } from 'path';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'fs';
import { IPC_CHANNELS } from '../../shared/types';
import type { LatexFileNode, NoteSnapshot } from '../../shared/types';
import { assertSafeId, resolveInside } from './safePath';

// Project notes are plain Markdown files on disk, one folder per project
// (<userData>/notes/<projectId>), so they can also be opened in Obsidian,
// Typora or any editor. Images pasted into a note go to its `assets/` folder
// and are referenced by relative path.
//
// Every path from the renderer is relative to the project's notes folder and
// is resolved through `resolveNotePath` (safePath.resolveInside), which
// refuses anything that leaves it, by `..` or through a symlink. Symlinks are
// also left out of the tree, so they are never listed or exported.

const NOTES_DIRNAME = 'notes';
const NOTE_EXTENSIONS = new Set(['.md', '.markdown', '.txt']);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export function getNotesDir(projectId: string): string {
  assertSafeId(projectId);
  const dir = join(app.getPath('userData'), NOTES_DIRNAME, projectId);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

/** Resolve a renderer-supplied relative path inside `root`, or throw.
 *  `noFollow` is for operations on the entry itself (rename, delete). */
export function resolveNotePath(root: string, relativePath: string, noFollow = false): string {
  return resolveInside(root, relativePath, { outsideMessage: '路径超出笔记目录', noFollow });
}

function toRelative(root: string, full: string): string {
  return relative(root, full).split(sep).join('/');
}

function isNoteFile(name: string): boolean {
  return NOTE_EXTENSIONS.has(extname(name).toLowerCase());
}

function isImageFile(name: string): boolean {
  return IMAGE_EXTENSIONS.has(extname(name).toLowerCase());
}

/** Notes and their images; hidden files and other types are not shown. */
export function buildNoteTree(root: string, dir = root): LatexFileNode[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const nodes: LatexFileNode[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      nodes.push({
        name: entry.name,
        path: toRelative(root, full),
        type: 'directory',
        children: buildNoteTree(root, full),
      });
    } else if (isNoteFile(entry.name) || isImageFile(entry.name)) {
      nodes.push({
        name: entry.name,
        path: toRelative(root, full),
        type: 'file',
        modifiedAt: statSync(full).mtime.toISOString(),
      });
    }
  }
  // Folders first; the assets folder last among folders, it is rarely opened.
  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    if (a.type === 'directory' && (a.name === 'assets') !== (b.name === 'assets')) return a.name === 'assets' ? 1 : -1;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
  return nodes;
}

/** `name` if free in `dir`, else `name 2`, `name 3` … keeping the extension. */
export function uniqueName(dir: string, name: string): string {
  if (!existsSync(join(dir, name))) return name;
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let i = 2; ; i++) {
    const candidate = `${stem} ${i}${ext}`;
    if (!existsSync(join(dir, candidate))) return candidate;
  }
}

/** New files without an extension become Markdown notes. */
export function createNoteEntry(root: string, relativePath: string, isDirectory: boolean): string {
  let path = relativePath.trim().replace(/\\/g, '/');
  if (!isDirectory && !extname(path)) path += '.md';
  const full = resolveNotePath(root, path);
  if (existsSync(full)) throw new Error(`已存在: ${path}`);
  if (!isDirectory && !isNoteFile(full)) throw new Error('笔记只能是 .md、.markdown 或 .txt 文件');
  if (isDirectory) {
    mkdirSync(full, { recursive: true });
  } else {
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, `# ${basename(full, extname(full))}\n\n`, 'utf-8');
  }
  return toRelative(root, full);
}

/** Copy files the user picked in the open dialog into the notes root. Returns the new paths. */
export function importNoteFiles(root: string, sourcePaths: string[]): string[] {
  const imported: string[] = [];
  for (const source of sourcePaths) {
    const name = basename(source);
    if (!isNoteFile(name) && !isImageFile(name)) continue;
    if (!existsSync(source) || !statSync(source).isFile()) continue;
    const destDir = isImageFile(name) ? resolveNotePath(root, 'assets') : root;
    mkdirSync(destDir, { recursive: true });
    const dest = resolveNotePath(root, toRelative(root, join(destDir, uniqueName(destDir, name))));
    copyFileSync(source, dest);
    imported.push(toRelative(root, dest));
  }
  return imported;
}

/** Store a pasted / dropped image under assets/; returns its path from the root. */
export function saveNoteImage(root: string, fileName: string, base64: string): string {
  const ext = extname(fileName).toLowerCase() || '.png';
  if (!IMAGE_EXTENSIONS.has(ext)) throw new Error('不支持的图片格式');
  const data = Buffer.from(base64, 'base64');
  if (data.length > MAX_IMAGE_BYTES) throw new Error('图片超过 20 MB');
  const assets = resolveNotePath(root, 'assets');
  mkdirSync(assets, { recursive: true });
  const stem =
    basename(fileName, extname(fileName))
      .replace(/[^\w一-龥-]+/g, '-')
      .slice(0, 60) || 'image';
  const name = uniqueName(assets, `${stem}${ext}`);
  writeFileSync(resolveNotePath(root, `assets/${name}`), data);
  return `assets/${name}`;
}

export function snapshotNotes(root: string): NoteSnapshot[] {
  const out: NoteSnapshot[] = [];
  const walk = (nodes: LatexFileNode[]): void => {
    for (const n of nodes) {
      if (n.type === 'directory') walk(n.children ?? []);
      else if (isNoteFile(n.name)) {
        out.push({
          path: n.path,
          content: readFileSync(resolveNotePath(root, n.path), 'utf-8'),
          modifiedAt: n.modifiedAt ?? '',
        });
      }
    }
  };
  walk(buildNoteTree(root));
  return out;
}

export function registerNotesIpc(): void {
  const handle = <A extends unknown[], R>(channel: string, fn: (root: string, ...args: A) => R): void => {
    ipcMain.handle(channel, (_e: IpcMainInvokeEvent, projectId: string, ...args: A) =>
      fn(getNotesDir(projectId), ...args),
    );
  };

  handle(IPC_CHANNELS.NOTES_LIST, (root) => buildNoteTree(root));

  handle(IPC_CHANNELS.NOTES_READ, (root, path: string) => {
    const full = resolveNotePath(root, path);
    if (!isNoteFile(full)) throw new Error('只能打开 Markdown 或文本文件');
    return readFileSync(full, 'utf-8');
  });

  handle(IPC_CHANNELS.NOTES_READ_BINARY, (root, path: string) => {
    const full = resolveNotePath(root, path);
    if (!isImageFile(full)) throw new Error('只能读取图片');
    return readFileSync(full).toString('base64');
  });

  handle(IPC_CHANNELS.NOTES_WRITE, (root, path: string, content: string) => {
    const full = resolveNotePath(root, path);
    if (!isNoteFile(full)) throw new Error('只能写入 Markdown 或文本文件');
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, String(content), 'utf-8');
  });

  handle(IPC_CHANNELS.NOTES_CREATE, (root, path: string, isDirectory: boolean) =>
    createNoteEntry(root, path, isDirectory === true),
  );

  handle(IPC_CHANNELS.NOTES_RENAME, (root, oldPath: string, newPath: string) => {
    const from = resolveNotePath(root, oldPath, true);
    const to = resolveNotePath(root, newPath);
    if (!existsSync(from)) throw new Error(`不存在: ${oldPath}`);
    if (existsSync(to)) throw new Error(`已存在: ${newPath}`);
    if (lstatSync(from).isFile() && isNoteFile(from) !== isNoteFile(to)) throw new Error('不能修改笔记的文件类型');
    mkdirSync(dirname(to), { recursive: true });
    renameSync(from, to);
  });

  handle(IPC_CHANNELS.NOTES_DELETE, (root, path: string) => {
    rmSync(resolveNotePath(root, path, true), { recursive: true, force: true });
  });

  ipcMain.handle(IPC_CHANNELS.NOTES_IMPORT_DIALOG, async (e: IpcMainInvokeEvent, projectId: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const options: Electron.OpenDialogOptions = {
      title: '导入笔记',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Markdown', extensions: ['md', 'markdown', 'txt'] },
        { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] },
      ],
    };
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    if (result.canceled) return [];
    return importNoteFiles(getNotesDir(projectId), result.filePaths);
  });

  handle(IPC_CHANNELS.NOTES_SAVE_IMAGE, (root, fileName: string, base64: string) =>
    saveNoteImage(root, fileName, base64),
  );

  handle(IPC_CHANNELS.NOTES_SNAPSHOT, (root) => snapshotNotes(root));

  handle(IPC_CHANNELS.NOTES_OPEN_FOLDER, async (root) => {
    const error = await shell.openPath(root);
    if (error) throw new Error(error);
  });
}
