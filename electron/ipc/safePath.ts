import { lstatSync, realpathSync } from 'fs';
import { basename, dirname, join, resolve, sep } from 'path';

// Shared guards for paths and ids that arrive from the renderer over IPC.
// The renderer is treated as untrusted: every path it sends must stay inside
// the folder the handler works on, and ids used as folder names must be plain.

/** Throw unless `id` is safe to use as a single folder name (UUIDs, slugs). */
export function assertSafeId(id: unknown, message = '无效的项目 ID'): asserts id is string {
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new Error(message);
}

export interface ResolveInsideOptions {
  /** Message prefix for paths outside the root. */
  outsideMessage?: string;
  /**
   * Do not follow a symlink at the final path component. Use for operations
   * that act on the link itself (rmSync, renameSync), so a link that points
   * outside the root can still be removed or renamed without touching its target.
   */
  noFollow?: boolean;
}

function isInside(base: string, full: string): boolean {
  return full.startsWith(base + sep);
}

function lexists(p: string): boolean {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Where `full` really points on disk: the real path of its nearest existing
 * ancestor, plus the components that do not exist yet. Returns null for a
 * dangling symlink, whose target cannot be checked (writing through it would
 * create the target wherever it points).
 */
function realTarget(full: string): string | null {
  const tail: string[] = [];
  let cur = full;
  while (!lexists(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    tail.unshift(basename(cur));
    cur = parent;
  }
  try {
    return join(realpathSync(cur), ...tail);
  } catch {
    return null;
  }
}

/**
 * Resolve a renderer-supplied relative path inside `root`, or throw.
 * Rejects empty paths, `..` escapes, absolute paths, `root` itself, and paths
 * that leave `root` through a symlink.
 */
export function resolveInside(root: string, relativePath: unknown, options: ResolveInsideOptions = {}): string {
  const outsideMessage = options.outsideMessage ?? '路径超出允许的目录';
  if (typeof relativePath !== 'string' || relativePath.trim() === '') throw new Error('路径为空');
  const base = resolve(root);
  const full = resolve(base, relativePath);
  if (!isInside(base, full)) throw new Error(`${outsideMessage}: ${relativePath}`);

  // Lexically inside; now make sure no symlink on the way leads out.
  const realBase = realTarget(base) ?? base;
  const checked = options.noFollow ? dirname(full) : full;
  const real = realTarget(checked);
  if (real === null || (real !== realBase && !isInside(realBase, real))) {
    throw new Error(`${outsideMessage}: ${relativePath}`);
  }
  return full;
}
