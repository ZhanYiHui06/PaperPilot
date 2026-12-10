// The LaTeX workspace of a project on disk: where it lives, which files it
// has, and a full snapshot of them for a version. Used by the app (Electron
// main) and by the MCP server, so nothing here may import electron.

import { existsSync, mkdirSync, readdirSync, readFileSync } from 'fs';
import { basename, extname, join, relative } from 'path';
import type { LatexFileNode, LatexVersionFileInput } from '../shared/types';
import { assertSafeId, resolveInside } from '../electron/ipc/safePath';

export const LATEX_CONFIG_FILE = 'latex-config.json';
export const DEFAULT_STORAGE_DIRNAME = 'latex-projects';
export const PROJECT_CONFIG_FILE = '.paperpilot.json';

/** Where LaTeX projects live: the custom folder from latex-config.json, else userData/latex-projects. */
export function latexStorageRoot(userDataDir: string): string {
  const p = join(userDataDir, LATEX_CONFIG_FILE);
  if (existsSync(p)) {
    try {
      const cfg = JSON.parse(readFileSync(p, 'utf-8')) as { storagePath?: string | null };
      if (cfg.storagePath && existsSync(cfg.storagePath)) return cfg.storagePath;
    } catch {
      // fall through to default
    }
  }
  return join(userDataDir, DEFAULT_STORAGE_DIRNAME);
}

/** A project's LaTeX folder under the storage root, created if missing. */
export function projectDirIn(storageRoot: string, projectId: string, create = true): string {
  assertSafeId(projectId);
  const dir = join(storageRoot, projectId);
  if (create && !existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

/** The main .tex file recorded for the project, relative to its folder. */
export function readMainFile(projectDir: string): string | null {
  const p = join(projectDir, PROJECT_CONFIG_FILE);
  if (!existsSync(p)) return null;
  try {
    const cfg = JSON.parse(readFileSync(p, 'utf-8')) as { mainFile?: string | null };
    return cfg.mainFile ? cfg.mainFile.replace(/^[/\\]+/, '') : null;
  } catch {
    return null;
  }
}

// --- File tree ------------------------------------------------------------

export function buildFileTree(dir: string, relativeTo: string, mainFile: string | null): LatexFileNode[] {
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

export function isTextSnapshotFile(filePath: string): boolean {
  return SNAPSHOT_TEXT_EXTENSIONS.has(extname(filePath).slice(1).toLowerCase());
}

// Flatten a file tree into relative file paths (same skip rules as the tree).
export function flattenFileTree(nodes: LatexFileNode[]): string[] {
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


// The PDF produced by compiling the main file. It is a build artifact, not a
// source file: tectonic writes it into the project root, so without this check
// every version would carry a full copy of the compiled PDF, and restoring an
// old version would delete or roll back the current one.
export function compiledOutputPaths(mainFile: string | null): Set<string> {
  if (!mainFile || !/\.tex$/i.test(mainFile)) return new Set();
  const pdf = mainFile.replace(/\.tex$/i, '.pdf');
  return new Set([pdf, basename(pdf)]);
}

/** Source files of a project folder (no build outputs, no hidden files). */
export function listSourceFiles(projectDir: string, mainFile: string | null): string[] {
  const outputs = compiledOutputPaths(mainFile);
  return flattenFileTree(buildFileTree(projectDir, projectDir, mainFile)).filter((p) => !outputs.has(p));
}

// Read every project source file in one pass so a version can be diffed and restored.
export function snapshotDir(projectDir: string, mainFile: string | null): LatexVersionFileInput[] {
  const snapshot: LatexVersionFileInput[] = [];
  for (const relativePath of listSourceFiles(projectDir, mainFile)) {
    // Symlinks that lead out of the project are skipped, not read.
    let fullPath: string;
    try {
      fullPath = resolveInside(projectDir, relativePath);
    } catch {
      continue;
    }
    try {
      if (isTextSnapshotFile(relativePath)) {
        snapshot.push({ path: relativePath, content: readFileSync(fullPath, 'utf-8'), is_binary: false });
      } else {
        snapshot.push({ path: relativePath, content: readFileSync(fullPath).toString('base64'), is_binary: true });
      }
    } catch {
      // Skip files that cannot be read (locked, removed mid-scan, …)
    }
  }
  return snapshot;
}

// --- Main file auto-detection --------------------------------------------

// Search for .tex files containing \documentclass to identify the main file.
export function findMainTexFile(dir: string): string | null {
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

