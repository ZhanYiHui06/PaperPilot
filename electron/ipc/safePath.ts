import { resolve, sep } from 'path';

// Shared guards for paths and ids that arrive from the renderer over IPC.
// The renderer is treated as untrusted: every path it sends must stay inside
// the folder the handler works on, and ids used as folder names must be plain.

/** Throw unless `id` is safe to use as a single folder name (UUIDs, slugs). */
export function assertSafeId(id: unknown, message = '无效的项目 ID'): asserts id is string {
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new Error(message);
}

/**
 * Resolve a renderer-supplied relative path inside `root`, or throw.
 * Rejects empty paths, `..` escapes, absolute paths and `root` itself.
 */
export function resolveInside(root: string, relativePath: unknown, outsideMessage = '路径超出允许的目录'): string {
  if (typeof relativePath !== 'string' || relativePath.trim() === '') throw new Error('路径为空');
  const base = resolve(root);
  const full = resolve(base, relativePath);
  if (full === base || !full.startsWith(base + sep)) throw new Error(`${outsideMessage}: ${relativePath}`);
  return full;
}
