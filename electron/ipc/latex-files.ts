import { ipcMain, app, type IpcMainInvokeEvent } from 'electron';
import { join, dirname, basename, extname, relative } from 'path';
import {
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  renameSync,
} from 'fs';
import { pipeline } from 'stream/promises';
import * as yauzl from 'yauzl';
import { IPC_CHANNELS } from '../../shared/types';
import type { LatexFileNode, LatexEngineType, LatexVersionFileInput } from '../../shared/types';
import { createLatexVersion, listLatexVersionFiles } from '../../database/db';
import { assertSafeId, resolveInside } from './safePath';

// --- Config ---------------------------------------------------------------

const CONFIG_FILE = 'latex-config.json';
const DEFAULT_STORAGE_DIRNAME = 'latex-projects';
const PROJECT_CONFIG_FILE = '.paperpilot.json';

interface LatexConfig {
  storagePath: string | null; // null = use default
  engine: LatexEngineType; // default 'tectonic'
}

interface ProjectConfig {
  mainFile: string | null; // relative path, e.g. "main.tex"
}

function getConfigPath(): string {
  return join(app.getPath('userData'), CONFIG_FILE);
}

function loadConfig(): LatexConfig {
  const p = getConfigPath();
  if (existsSync(p)) {
    try {
      const cfg = JSON.parse(readFileSync(p, 'utf-8')) as Partial<LatexConfig>;
      return {
        storagePath: cfg.storagePath ?? null,
        engine: cfg.engine ?? 'tectonic',
      };
    } catch {
      // fall through to default
    }
  }
  return { storagePath: null, engine: 'tectonic' };
}

function saveConfig(config: LatexConfig): void {
  writeFileSync(getConfigPath(), JSON.stringify(config, null, 2), 'utf-8');
}

function getStoragePath(): string {
  const config = loadConfig();
  if (config.storagePath && existsSync(config.storagePath)) {
    return config.storagePath;
  }
  return join(app.getPath('userData'), DEFAULT_STORAGE_DIRNAME);
}

// Exported so latex.ts can resolve project directories for compileProject.
export function getProjectDir(projectId: string): string {
  assertSafeId(projectId);
  const dir = join(getStoragePath(), projectId);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

// Exported so latex.ts can read which engine to use for compilation.
export function getEngineConfig(): LatexEngineType {
  return loadConfig().engine;
}

export function setEngineConfig(engine: LatexEngineType): void {
  const config = loadConfig();
  config.engine = engine;
  saveConfig(config);
}

function getProjectConfigPath(projectId: string): string {
  return join(getProjectDir(projectId), PROJECT_CONFIG_FILE);
}

function loadProjectConfig(projectId: string): ProjectConfig {
  const p = getProjectConfigPath(projectId);
  if (existsSync(p)) {
    try {
      const config = JSON.parse(readFileSync(p, 'utf-8')) as ProjectConfig;
      // Normalize main file path — strip leading slashes from older versions
      if (config.mainFile) {
        config.mainFile = config.mainFile.replace(/^[/\\]+/, '');
      }
      return config;
    } catch {
      // fall through
    }
  }
  return { mainFile: null };
}

function saveProjectConfig(projectId: string, config: ProjectConfig): void {
  writeFileSync(getProjectConfigPath(projectId), JSON.stringify(config, null, 2), 'utf-8');
}

function lexists(p: string): boolean {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

// --- File tree ------------------------------------------------------------

function buildFileTree(dir: string, relativeTo: string, mainFile: string | null): LatexFileNode[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const nodes: LatexFileNode[] = [];
  for (const entry of entries) {
    // Skip hidden files, config files, and OS junk
    if (entry.name.startsWith('.')) continue;
    if (entry.name === '__MACOSX') continue;
    if (entry.name === 'Thumbs.db') continue;
    if (entry.name === 'desktop.ini') continue;

    const fullPath = join(dir, entry.name);
    // Use path.relative() to get a clean relative path without leading slash.
    // The old substring() approach produced paths like "/file.tex" which broke
    // Tectonic (it interpreted the leading "/" as an absolute path root).
    const relativePath = relative(relativeTo, fullPath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      const children = buildFileTree(fullPath, relativeTo, mainFile);
      // Only include non-empty directories
      if (children.length > 0) {
        nodes.push({
          name: entry.name,
          path: relativePath,
          type: 'directory',
          children,
        });
      }
    } else {
      // Skip common LaTeX output files
      const ext = extname(entry.name).toLowerCase();
      if (['.aux', '.log', '.out', '.toc', '.bbl', '.blg', '.fls', '.fdb_latexmk', '.synctex.gz'].includes(ext)) {
        continue;
      }
      nodes.push({
        name: entry.name,
        path: relativePath,
        type: 'file',
        isMain: mainFile === relativePath,
      });
    }
  }

  // Sort: directories first, then files, alphabetically
  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return nodes;
}

// --- Version snapshots ----------------------------------------------------

// Extensions read as UTF-8 text. Everything else is stored as base64 so binary
// assets (PDF / PNG / EPS) round-trip byte-for-byte when a version is restored.
const SNAPSHOT_TEXT_EXTENSIONS = new Set([
  'tex', 'bib', 'sty', 'cls', 'txt', 'md', 'csv', 'json', 'js', 'ts',
  'jsx', 'tsx', 'py', 'sh', 'bat', 'yml', 'yaml', 'xml', 'html', 'css',
  'scss', 'less', 'ini', 'cfg', 'conf', 'log', 'rtf', 'markdown', 'def', 'lco',
]);

function isTextSnapshotFile(filePath: string): boolean {
  return SNAPSHOT_TEXT_EXTENSIONS.has(extname(filePath).slice(1).toLowerCase());
}

// Flatten a file tree into relative file paths (same skip rules as the tree).
function flattenFileTree(nodes: LatexFileNode[]): string[] {
  const paths: string[] = [];
  for (const node of nodes) {
    if (node.type === 'directory') {
      if (node.children) paths.push(...flattenFileTree(node.children));
    } else {
      paths.push(node.path);
    }
  }
  return paths;
}

/**
 * Resolve a renderer-supplied path inside the project directory, or throw.
 * Every handler that takes a file path from the renderer goes through this.
 */
export function resolveProjectPath(
  projectDir: string,
  relativePath: unknown,
  options: { noFollow?: boolean } = {},
): string {
  return resolveInside(projectDir, relativePath, { outsideMessage: '路径超出项目目录', ...options });
}

// Snapshot variant: entries that would escape the project are skipped, not fatal.
function resolveInsideProject(
  projectDir: string,
  relativePath: string,
  options: { noFollow?: boolean } = {},
): string | null {
  try {
    return resolveProjectPath(projectDir, relativePath, options);
  } catch {
    return null;
  }
}

// The PDF produced by compiling the main file. It is a build artifact, not a
// source file: tectonic writes it into the project root, so without this check
// every version would carry a full copy of the compiled PDF, and restoring an
// old version would delete or roll back the current one.
function getCompiledOutputPaths(projectId: string): Set<string> {
  const mainFile = loadProjectConfig(projectId).mainFile;
  if (!mainFile || !/\.tex$/i.test(mainFile)) return new Set();
  const pdf = mainFile.replace(/\.tex$/i, '.pdf');
  return new Set([pdf, basename(pdf)]);
}

// Read every project source file in one pass so a version can be diffed and restored.
export function snapshotProjectFiles(projectId: string): LatexVersionFileInput[] {
  const projectDir = getProjectDir(projectId);
  const compiledOutputs = getCompiledOutputPaths(projectId);
  const paths = flattenFileTree(buildFileTree(projectDir, projectDir, null)).filter(
    (p) => !compiledOutputs.has(p),
  );
  const snapshot: LatexVersionFileInput[] = [];
  for (const relativePath of paths) {
    // Symlinks that lead out of the project are skipped, not read.
    const fullPath = resolveInsideProject(projectDir, relativePath);
    if (!fullPath) continue;
    try {
      if (isTextSnapshotFile(relativePath)) {
        snapshot.push({
          path: relativePath,
          content: readFileSync(fullPath, 'utf-8'),
          is_binary: false,
        });
      } else {
        snapshot.push({
          path: relativePath,
          content: readFileSync(fullPath).toString('base64'),
          is_binary: true,
        });
      }
    } catch {
      // Skip files that cannot be read (locked, removed mid-scan, …)
    }
  }
  return snapshot;
}

// Label for the automatic pre-restore backup. Time-based rather than derived
// from the restored version's label, so restoring a backup does not produce
// nested names.
export function backupVersionLabel(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  return `恢复前自动备份 · ${stamp}`;
}

// Write a version's snapshot back to disk: source files missing from the
// snapshot are removed, snapshot files overwrite whatever is there now.
// The current state is first saved as an automatic backup version, so a
// restore can always be undone by restoring that backup.
export function restoreVersionFiles(
  projectId: string,
  versionId: string,
): { restored: number; removed: number; backupVersionId: string } {
  const snapshot = listLatexVersionFiles(versionId);
  if (snapshot.length === 0) {
    throw new Error('该版本没有文件快照，无法恢复');
  }

  const backup = createLatexVersion({
    project_id: projectId,
    version_label: backupVersionLabel(new Date()),
    files: snapshotProjectFiles(projectId),
  });

  const projectDir = getProjectDir(projectId);
  const snapshotPaths = new Set(snapshot.map((f) => f.path));
  const compiledOutputs = getCompiledOutputPaths(projectId);

  let removed = 0;
  for (const relativePath of flattenFileTree(buildFileTree(projectDir, projectDir, null))) {
    if (snapshotPaths.has(relativePath) || compiledOutputs.has(relativePath)) continue;
    const fullPath = resolveInsideProject(projectDir, relativePath, { noFollow: true });
    if (!fullPath) continue;
    try {
      rmSync(fullPath, { force: true });
      removed++;
    } catch {
      // Best-effort — a file that cannot be removed is left in place.
    }
  }

  let restored = 0;
  for (const file of snapshot) {
    const fullPath = resolveInsideProject(projectDir, file.path);
    if (!fullPath) continue;
    const dir = dirname(fullPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    if (file.is_binary) {
      writeFileSync(fullPath, Buffer.from(file.content ?? '', 'base64'));
    } else {
      writeFileSync(fullPath, file.content ?? '', 'utf-8');
    }
    restored++;
  }

  // Keep the project config pointing at a main file that still exists.
  const config = loadProjectConfig(projectId);
  if (config.mainFile && !snapshotPaths.has(config.mainFile)) {
    config.mainFile = findMainTexFile(projectDir);
    saveProjectConfig(projectId, config);
  }

  return { restored, removed, backupVersionId: backup.id };
}

// --- Zip extraction -------------------------------------------------------

// Extraction runs in-process (no unzip / tar / PowerShell), so every entry is
// checked before anything is written: names must resolve inside the project,
// symlink entries are dropped, and size limits guard against zip bombs.

export const MAX_ZIP_ENTRIES = 50_000;
export const MAX_ZIP_TOTAL_BYTES = 4 * 1024 ** 3; // 4 GiB uncompressed

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

// Unix zip tools store the file mode in the high 16 bits of the external attributes.
function isSymlinkEntry(entry: yauzl.Entry): boolean {
  return ((entry.externalFileAttributes >>> 16) & S_IFMT) === S_IFLNK;
}

function readAllEntries(zip: yauzl.ZipFile): Promise<yauzl.Entry[]> {
  return new Promise((resolvePromise, reject) => {
    const entries: yauzl.Entry[] = [];
    zip.on('entry', (entry: yauzl.Entry) => {
      entries.push(entry);
      if (entries.length > MAX_ZIP_ENTRIES) {
        reject(new Error(`压缩包文件数超过上限 (${MAX_ZIP_ENTRIES})`));
        return;
      }
      zip.readEntry();
    });
    zip.on('end', () => resolvePromise(entries));
    zip.on('error', (err: Error) => reject(new Error(`压缩包无效或包含非法路径: ${err.message}`)));
    zip.readEntry();
  });
}

/**
 * Extract `zipPath` into `destDir`, overwriting existing files. The whole
 * archive is validated first, so a bad entry aborts the import before any
 * file is written. Returns the names of skipped symlink entries.
 */
export async function extractZip(zipPath: string, destDir: string): Promise<{ written: number; skippedLinks: string[] }> {
  if (typeof zipPath !== 'string' || zipPath === '') throw new Error('压缩包路径为空');
  let zip: yauzl.ZipFile;
  try {
    zip = await yauzl.openPromise(zipPath, { lazyEntries: true, autoClose: false });
  } catch (err) {
    throw new Error(`无法打开压缩包: ${(err as Error).message}`);
  }

  try {
    const entries = await readAllEntries(zip);

    const plan: Array<{ entry: yauzl.Entry; target: string; isDir: boolean }> = [];
    const skippedLinks: string[] = [];
    let totalBytes = 0;
    for (const entry of entries) {
      if (isSymlinkEntry(entry)) {
        skippedLinks.push(entry.fileName);
        continue;
      }
      const isDir = entry.fileName.endsWith('/');
      const target = resolveInside(destDir, isDir ? entry.fileName.replace(/\/+$/, '') : entry.fileName, {
        outsideMessage: '压缩包包含超出项目目录的路径',
      });
      if (!isDir && entry.isEncrypted()) throw new Error(`不支持加密的压缩包: ${entry.fileName}`);
      totalBytes += entry.uncompressedSize;
      if (totalBytes > MAX_ZIP_TOTAL_BYTES) throw new Error('压缩包解压后体积超过上限 (4 GiB)');
      plan.push({ entry, target, isDir });
    }

    let written = 0;
    for (const { entry, target, isDir } of plan) {
      if (isDir) {
        mkdirSync(target, { recursive: true });
        continue;
      }
      mkdirSync(dirname(target), { recursive: true });
      // yauzl checks the actual inflated size against the header while streaming.
      const stream = await zip.openReadStreamPromise(entry);
      await pipeline(stream, createWriteStream(target));
      written++;
    }
    return { written, skippedLinks };
  } finally {
    zip.close();
  }
}

// --- Main file auto-detection --------------------------------------------

// Search for .tex files containing \documentclass to identify the main file.
function findMainTexFile(dir: string): string | null {
  const texFiles: Array<{ relativePath: string; content: string }> = [];

  function collectTexFiles(d: string, relativeTo: string): void {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = join(d, entry.name);
      const relativePath = relative(relativeTo, fullPath).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        collectTexFiles(fullPath, relativeTo);
      } else if (entry.name.toLowerCase().endsWith('.tex')) {
        try {
          const content = readFileSync(fullPath, 'utf-8');
          texFiles.push({ relativePath, content });
        } catch {
          // skip unreadable files
        }
      }
    }
  }

  collectTexFiles(dir, dir);

  // Priority 1: files named main.tex or ms.tex
  const namedMain = texFiles.find((f) => {
    const name = f.relativePath.split('/').pop()?.toLowerCase();
    return name === 'main.tex' || name === 'ms.tex';
  });
  if (namedMain) return namedMain.relativePath;

  // Priority 2: files containing \documentclass
  const withDocClass = texFiles.find((f) => /\\documentclass/.test(f.content));
  if (withDocClass) return withDocClass.relativePath;

  // Priority 3: first .tex file
  if (texFiles.length > 0) return texFiles[0].relativePath;

  return null;
}

// --- IPC handlers ---------------------------------------------------------

export function registerLatexFileIpc(): void {
  // Get the current LaTeX storage path (custom or default)
  ipcMain.handle(IPC_CHANNELS.LATEX_GET_STORAGE_PATH, async (): Promise<{ path: string; isCustom: boolean }> => {
    const config = loadConfig();
    return {
      path: getStoragePath(),
      isCustom: config.storagePath !== null,
    };
  });

  // Set a custom LaTeX storage path
  ipcMain.handle(
    IPC_CHANNELS.LATEX_SET_STORAGE_PATH,
    async (_e: IpcMainInvokeEvent, path: string | null): Promise<{ path: string; isCustom: boolean }> => {
      const config = loadConfig();
      config.storagePath = path;
      saveConfig(config);
      return { path: getStoragePath(), isCustom: path !== null };
    },
  );

  // Get the currently selected LaTeX compiler engine
  ipcMain.handle(IPC_CHANNELS.LATEX_GET_ENGINE_CONFIG, async (): Promise<LatexEngineType> => {
    return getEngineConfig();
  });

  // Set the LaTeX compiler engine
  ipcMain.handle(
    IPC_CHANNELS.LATEX_SET_ENGINE_CONFIG,
    async (_e: IpcMainInvokeEvent, engine: LatexEngineType): Promise<LatexEngineType> => {
      setEngineConfig(engine);
      return engine;
    },
  );

  // Import a zip file into the project directory
  ipcMain.handle(
    IPC_CHANNELS.LATEX_IMPORT_ZIP,
    async (_e: IpcMainInvokeEvent, projectId: string, zipPath: string): Promise<{ files: LatexFileNode[]; mainFile: string | null }> => {
      if (typeof zipPath !== 'string' || !existsSync(zipPath)) {
        throw new Error(`压缩包文件不存在: ${zipPath}`);
      }
      const projectDir = getProjectDir(projectId);
      await extractZip(zipPath, projectDir);

      // Auto-detect main file
      let mainFile = findMainTexFile(projectDir);
      const config = loadProjectConfig(projectId);
      if (mainFile) {
        config.mainFile = mainFile;
        saveProjectConfig(projectId, config);
      } else {
        mainFile = config.mainFile;
      }

      const files = buildFileTree(projectDir, projectDir, mainFile);
      return { files, mainFile };
    },
  );

  // List all files in a project directory as a tree
  ipcMain.handle(
    IPC_CHANNELS.LATEX_LIST_FILES,
    async (_e: IpcMainInvokeEvent, projectId: string): Promise<{ files: LatexFileNode[]; mainFile: string | null }> => {
      const projectDir = getProjectDir(projectId);
      const config = loadProjectConfig(projectId);
      const files = buildFileTree(projectDir, projectDir, config.mainFile);
      return { files, mainFile: config.mainFile };
    },
  );

  // Read a text file from the project directory
  ipcMain.handle(
    IPC_CHANNELS.LATEX_READ_FILE,
    async (_e: IpcMainInvokeEvent, projectId: string, filePath: string): Promise<string> => {
      const projectDir = getProjectDir(projectId);
      const fullPath = resolveProjectPath(projectDir, filePath);
      if (!existsSync(fullPath)) {
        throw new Error(`文件不存在: ${filePath}`);
      }
      return readFileSync(fullPath, 'utf-8');
    },
  );

  // Read a binary file as base64 (for PDF, images, etc.)
  ipcMain.handle(
    IPC_CHANNELS.LATEX_READ_BINARY_FILE,
    async (_e: IpcMainInvokeEvent, projectId: string, filePath: string): Promise<string> => {
      const projectDir = getProjectDir(projectId);
      const fullPath = resolveProjectPath(projectDir, filePath);
      if (!existsSync(fullPath)) {
        throw new Error(`文件不存在: ${filePath}`);
      }
      const buffer = readFileSync(fullPath);
      return buffer.toString('base64');
    },
  );

  // Write content to a file in the project directory
  ipcMain.handle(
    IPC_CHANNELS.LATEX_WRITE_FILE,
    async (_e: IpcMainInvokeEvent, projectId: string, filePath: string, content: string): Promise<void> => {
      const projectDir = getProjectDir(projectId);
      const fullPath = resolveProjectPath(projectDir, filePath);
      const dir = dirname(fullPath);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      writeFileSync(fullPath, content, 'utf-8');
    },
  );

  // Delete a file or directory from the project
  ipcMain.handle(
    IPC_CHANNELS.LATEX_DELETE_FILE,
    async (_e: IpcMainInvokeEvent, projectId: string, filePath: string): Promise<void> => {
      const projectDir = getProjectDir(projectId);
      // rmSync removes a symlink itself, never its target.
      const fullPath = resolveProjectPath(projectDir, filePath, { noFollow: true });
      if (!lexists(fullPath)) return;
      rmSync(fullPath, { recursive: true, force: true });

      // Clear main file if it was deleted
      const config = loadProjectConfig(projectId);
      if (config.mainFile === filePath) {
        config.mainFile = null;
        saveProjectConfig(projectId, config);
      }
    },
  );

  // Create a new file or directory
  ipcMain.handle(
    IPC_CHANNELS.LATEX_CREATE_FILE,
    async (_e: IpcMainInvokeEvent, projectId: string, filePath: string, isDirectory: boolean): Promise<void> => {
      const projectDir = getProjectDir(projectId);
      const fullPath = resolveProjectPath(projectDir, filePath);
      if (existsSync(fullPath)) {
        throw new Error(`文件已存在: ${filePath}`);
      }
      if (isDirectory) {
        mkdirSync(fullPath, { recursive: true });
      } else {
        const dir = dirname(fullPath);
        if (!existsSync(dir)) {
          mkdirSync(dir, { recursive: true });
        }
        writeFileSync(fullPath, '', 'utf-8');
      }
    },
  );

  // Rename/move a file or directory
  ipcMain.handle(
    IPC_CHANNELS.LATEX_RENAME_FILE,
    async (_e: IpcMainInvokeEvent, projectId: string, oldPath: string, newPath: string): Promise<void> => {
      const projectDir = getProjectDir(projectId);
      // renameSync moves a symlink itself, never its target.
      const fullOld = resolveProjectPath(projectDir, oldPath, { noFollow: true });
      const fullNew = resolveProjectPath(projectDir, newPath, { noFollow: true });
      if (!lexists(fullOld)) {
        throw new Error(`源文件不存在: ${oldPath}`);
      }
      const dir = dirname(fullNew);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
      renameSync(fullOld, fullNew);

      // Update main file if it was renamed
      const config = loadProjectConfig(projectId);
      if (config.mainFile === oldPath) {
        config.mainFile = newPath;
        saveProjectConfig(projectId, config);
      }
    },
  );

  // Get the main file path for a project
  ipcMain.handle(
    IPC_CHANNELS.LATEX_GET_MAIN_FILE,
    async (_e: IpcMainInvokeEvent, projectId: string): Promise<string | null> => {
      return loadProjectConfig(projectId).mainFile;
    },
  );

  // Set the main file for a project
  ipcMain.handle(
    IPC_CHANNELS.LATEX_SET_MAIN_FILE,
    async (_e: IpcMainInvokeEvent, projectId: string, filePath: string): Promise<void> => {
      resolveProjectPath(getProjectDir(projectId), filePath);
      const config = loadProjectConfig(projectId);
      config.mainFile = filePath;
      saveProjectConfig(projectId, config);
    },
  );

  // Read every project file in a single call — used to snapshot a version
  ipcMain.handle(
    IPC_CHANNELS.LATEX_SNAPSHOT_PROJECT,
    async (_e: IpcMainInvokeEvent, projectId: string): Promise<LatexVersionFileInput[]> => {
      return snapshotProjectFiles(projectId);
    },
  );

  // Write a version's snapshot back to the project directory
  ipcMain.handle(
    IPC_CHANNELS.LATEX_RESTORE_VERSION,
    async (
      _e: IpcMainInvokeEvent,
      projectId: string,
      versionId: string,
    ): Promise<{ restored: number; removed: number; backupVersionId: string }> => {
      return restoreVersionFiles(projectId, versionId);
    },
  );
}
