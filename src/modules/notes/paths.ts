// Path helpers for notes. All paths are relative to the project's notes
// folder and use "/" separators, as the notes IPC returns them.

import type { LatexFileNode } from '@shared/types';

export const NOTE_RE = /\.(md|markdown|txt)$/i;
export const IMAGE_RE = /\.(png|jpe?g|gif|webp|svg)$/i;

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

export function mimeOf(path: string): string {
  return MIME[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
}

export function dirOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

/** Resolve `target` (as written in a note at `notePath`) to a root-relative path.
 *  Returns null for external URLs and for paths that climb out of the root. */
export function resolveFromNote(notePath: string, target: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//') || target.startsWith('#')) return null;
  const clean = decodeURI(target.split('#')[0].split('?')[0]);
  const parts = clean.startsWith('/') ? [] : dirOf(notePath).split('/').filter(Boolean);
  for (const seg of clean.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.length ? parts.join('/') : null;
}

/** The path to write in a note at `notePath` so that it points at `target`. */
export function relativeFromNote(notePath: string, target: string): string {
  const from = dirOf(notePath).split('/').filter(Boolean);
  const to = target.split('/');
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  const up = from.slice(i).map(() => '..');
  return encodeURI([...up, ...to.slice(i)].join('/'));
}

export function flattenFiles(nodes: LatexFileNode[]): LatexFileNode[] {
  return nodes.flatMap((n) => (n.type === 'directory' ? flattenFiles(n.children ?? []) : [n]));
}

/** `name` if no existing path uses it, else `name 2`, `name 3` … */
export function uniquePath(existing: Set<string>, path: string): string {
  if (!existing.has(path)) return path;
  const dot = path.lastIndexOf('.');
  const hasExt = dot > path.lastIndexOf('/');
  const stem = hasExt ? path.slice(0, dot) : path;
  const ext = hasExt ? path.slice(dot) : '';
  for (let i = 2; ; i++) if (!existing.has(`${stem} ${i}${ext}`)) return `${stem} ${i}${ext}`;
}

/** First heading, else the first non-empty line, for titles in lists. */
export function noteTitle(path: string, content?: string): string {
  const heading = content?.match(/^#{1,6}\s+(.+)$/m)?.[1]?.trim();
  return heading || path.split('/').pop()!.replace(NOTE_RE, '');
}
