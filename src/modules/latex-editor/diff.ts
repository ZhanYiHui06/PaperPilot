// Diff helpers for LaTeX version snapshots. The line-based LCS approach matches
// the one used by the Code Manager so both modules render diffs the same way.

// Generate a unified-style diff between two text contents (line-based LCS).
// Only changed lines are emitted to keep the diff concise.
export function generateDiff(oldContent: string, newContent: string): string {
  const oldLines = oldContent.split('\n');
  const newLines = newContent.split('\n');
  const m = oldLines.length;
  const n = newLines.length;

  // Build LCS length table
  const lcs: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (oldLines[i - 1] === newLines[j - 1]) {
        lcs[i][j] = lcs[i - 1][j - 1] + 1;
      } else {
        lcs[i][j] = Math.max(lcs[i - 1][j], lcs[i][j - 1]);
      }
    }
  }

  // Backtrack to produce diff entries
  const entries: { type: '+' | '-' | ' '; line: string }[] = [];
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (oldLines[i - 1] === newLines[j - 1]) {
      entries.unshift({ type: ' ', line: oldLines[i - 1] });
      i--;
      j--;
    } else if (lcs[i - 1][j] >= lcs[i][j - 1]) {
      entries.unshift({ type: '-', line: oldLines[i - 1] });
      i--;
    } else {
      entries.unshift({ type: '+', line: newLines[j - 1] });
      j--;
    }
  }
  while (i > 0) {
    entries.unshift({ type: '-', line: oldLines[i - 1] });
    i--;
  }
  while (j > 0) {
    entries.unshift({ type: '+', line: newLines[j - 1] });
    j--;
  }

  // Only output changed lines (skip unchanged context to keep diff concise)
  const result: string[] = [];
  for (const e of entries) {
    if (e.type !== ' ') {
      result.push(`${e.type} ${e.line}`);
    }
  }
  return result.join('\n');
}

// Minimal shape shared by version snapshot rows and current project snapshots.
export interface SnapshotFile {
  path: string;
  content: string | null;
  is_binary: boolean;
}

export interface FileDiffEntry {
  path: string;
  status: 'added' | 'removed' | 'modified';
  /** Binary files changed but have no text diff to show. */
  binary: boolean;
  diff: string;
}

// Compare a version snapshot (old) with the current project files (new).
// Only files that differ are returned, sorted by path.
export function diffSnapshots(
  versionFiles: SnapshotFile[],
  currentFiles: SnapshotFile[],
): FileDiffEntry[] {
  const versionMap = new Map(versionFiles.map((f) => [f.path, f]));
  const currentMap = new Map(currentFiles.map((f) => [f.path, f]));
  const paths = [...new Set([...versionMap.keys(), ...currentMap.keys()])].sort();

  const entries: FileDiffEntry[] = [];
  for (const path of paths) {
    const before = versionMap.get(path);
    const after = currentMap.get(path);

    if (!before && after) {
      entries.push({
        path,
        status: 'added',
        binary: after.is_binary,
        diff: after.is_binary ? '' : generateDiff('', after.content ?? ''),
      });
      continue;
    }
    if (before && !after) {
      entries.push({
        path,
        status: 'removed',
        binary: before.is_binary,
        diff: before.is_binary ? '' : generateDiff(before.content ?? '', ''),
      });
      continue;
    }
    if (!before || !after) continue;

    const oldContent = before.content ?? '';
    const newContent = after.content ?? '';
    if (oldContent === newContent) continue;

    const binary = before.is_binary || after.is_binary;
    entries.push({
      path,
      status: 'modified',
      binary,
      diff: binary ? '' : generateDiff(oldContent, newContent),
    });
  }
  return entries;
}
