// Writing tools: the paper's LaTeX folder.
//
// Clients with their own file access (Claude Code, Cursor) can edit the files
// in the folder get_writing_workspace returns; these tools are for everyone
// else, and for what only PaperPilot knows: results as LaTeX tables and
// version snapshots. Writes pass the same gate as the other write tools, are
// logged per file with the previous content, and can be undone in the app.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'fs';
import { dirname, extname, relative } from 'path';
import { randomUUID } from 'crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  contentHash,
  createLatexVersion,
  getDatabase,
  getExperiment,
  inBatch,
  listLatexVersions,
  logLatexFileChange,
} from '../database/db';
import {
  isTextSnapshotFile,
  latexStorageRoot,
  listSourceFiles,
  projectDirIn,
  readMainFile,
  snapshotDir,
} from '../database/latexWorkspace';
import { resolveInside } from '../electron/ipc/safePath';
import { resultsToLatex } from '../shared/resultsLatex';
import type { ChangeActor } from '../shared/types';
import { fail, isResult, normalizeResults, ok, requireProject } from './format';
import type { WriteGate } from './writeTools';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

/** Files agents may write: sources, not build outputs or binaries. */
const WRITABLE_EXTENSIONS = new Set(['tex', 'bib', 'sty', 'cls', 'bst', 'txt', 'md', 'csv']);
const MAX_WRITE_BYTES = 1024 * 1024;
const MAX_READ_CHARS = 200_000;

function projectDir(userDataDir: string, projectId: string, create: boolean): string {
  return projectDirIn(latexStorageRoot(userDataDir), projectId, create);
}

/** Resolve a path the agent gave, or return an error result. */
function filePath(dir: string, path: string, forWrite: boolean): string | CallToolResult {
  const clean = path.replace(/\\/g, '/');
  if (clean.startsWith('/') || /^[A-Za-z]:/.test(clean)) return fail(`请用相对写作目录的路径，例如 main.tex：${path}`);
  if (clean.split('/').some((seg) => seg.startsWith('.'))) return fail(`不能访问隐藏文件：${path}`);
  if (forWrite && !WRITABLE_EXTENSIONS.has(extname(clean).slice(1).toLowerCase())) {
    return fail(`只能写 ${[...WRITABLE_EXTENSIONS].map((e) => '.' + e).join(' ')} 文件：${path}`);
  }
  try {
    return resolveInside(dir, clean, { outsideMessage: '路径超出写作目录' });
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e));
  }
}

function readText(full: string): string | null {
  return existsSync(full) ? readFileSync(full, 'utf-8') : null;
}

function writeAtomic(full: string, content: string | null): void {
  if (content === null) {
    rmSync(full, { force: true });
    return;
  }
  mkdirSync(dirname(full), { recursive: true });
  const tmp = `${full}.pp-${randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(tmp, content, 'utf-8');
  renameSync(tmp, full);
}

export function registerWritingTools(server: McpServer, gate: WriteGate, userDataDir: string): void {
  const { ctx, guarded, clientName } = gate;
  const actor = (tool: string): ChangeActor => ({ kind: 'agent', name: clientName(), session_id: ctx.sessionId, tool });

  /** Log and write one file as one undoable action. */
  const commit = (projectId: string, rel: string, full: string, before: string | null, after: string, tool: string) => {
    if (Buffer.byteLength(after, 'utf8') > MAX_WRITE_BYTES) return fail('文件超过 1 MB，请拆成多个文件。');
    getDatabase()
      .transaction(() =>
        inBatch(() => {
          logLatexFileChange(actor(tool), projectId, rel, before, after);
          writeAtomic(full, after);
        }),
      )
      .immediate();
    return ok({ path: rel, sha256: contentHash(after), bytes: Buffer.byteLength(after, 'utf8'), created: before === null });
  };

  server.registerTool(
    'get_writing_workspace',
    {
      title: '查看写作目录',
      description:
        "The project's LaTeX folder: its absolute path, main file, source files and recent saved versions. " +
        'If you can edit local files yourself, you may edit them there directly; otherwise use read_writing_file, ' +
        'edit_writing_file and write_writing_file. Direct edits are not tracked by PaperPilot, so call ' +
        'save_writing_version before and after large changes.',
      inputSchema: { project_id: z.string() },
      annotations: READ_ONLY,
    },
    async ({ project_id }) => {
      const project = requireProject(project_id);
      if (isResult(project)) return project;
      const dir = projectDir(userDataDir, project.id, false);
      const exists = existsSync(dir);
      const main = exists ? readMainFile(dir) : null;
      const files = exists
        ? listSourceFiles(dir, main).map((p) => {
            let bytes: number | null = null;
            try {
              bytes = statSync(resolveInside(dir, p)).size;
            } catch {
              bytes = null;
            }
            return { path: p, bytes, text: isTextSnapshotFile(p) };
          })
        : [];
      return ok({
        folder: dir,
        main_file: main,
        files,
        recent_versions: listLatexVersions(project.id)
          .slice(0, 5)
          .map((v) => ({ id: v.id, label: v.version_label, saved_at: v.timestamp, summary: v.ai_summary })),
        ...(files.length === 0 ? { note: '这个项目还没有 LaTeX 文件。可以用 write_writing_file 新建 main.tex，或让用户在「写作」里导入模板。' } : {}),
      });
    },
  );

  server.registerTool(
    'read_writing_file',
    {
      title: '读取写作文件',
      description:
        'Read a text file from the project\'s LaTeX folder. Returns its sha256 (pass it to write_writing_file). ' +
        'Large files: pass start_line / end_line (1-based, inclusive).',
      inputSchema: {
        project_id: z.string(),
        path: z.string().describe('Relative to the LaTeX folder, e.g. "main.tex" or "sections/intro.tex"'),
        start_line: z.number().int().min(1).optional(),
        end_line: z.number().int().min(1).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ project_id, path, start_line, end_line }) => {
      const project = requireProject(project_id);
      if (isResult(project)) return project;
      const full = filePath(projectDir(userDataDir, project.id, false), path, false);
      if (isResult(full)) return full;
      if (!isTextSnapshotFile(full)) return fail(`不是文本文件：${path}`);
      const content = readText(full);
      if (content === null) return fail(`文件不存在：${path}。用 get_writing_workspace 查看有哪些文件。`);
      const lines = content.split('\n');
      if (start_line !== undefined || end_line !== undefined) {
        const from = (start_line ?? 1) - 1;
        const to = end_line ?? lines.length;
        return ok({ path, sha256: contentHash(content), total_lines: lines.length, start_line: from + 1, content: lines.slice(from, to).join('\n') });
      }
      if (content.length > MAX_READ_CHARS) {
        const shown = content.slice(0, MAX_READ_CHARS);
        return ok({
          path,
          sha256: contentHash(content),
          total_lines: lines.length,
          truncated: true,
          note: `文件太长，只返回了前 ${shown.split('\n').length} 行。用 start_line / end_line 读其余部分。`,
          content: shown,
        });
      }
      return ok({ path, sha256: contentHash(content), total_lines: lines.length, content });
    },
  );

  server.registerTool(
    'export_results_latex',
    {
      title: '结果表转 LaTeX',
      description:
        "An experiment's results table as a LaTeX booktabs table (needs \\usepackage{booktabs}). " +
        'Use best to bold the best value per metric. Returns the code; it does not write any file.',
      inputSchema: {
        experiment_id: z.string(),
        caption: z.string().max(500).optional(),
        label: z.string().max(100).optional().describe('e.g. "tab:main"'),
        best: z.record(z.string(), z.enum(['max', 'min'])).optional().describe('e.g. {"Acc": "max", "Loss": "min"}'),
        decimals: z.number().int().min(0).max(6).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ experiment_id, caption, label, best, decimals }) => {
      const e = getExperiment(experiment_id);
      if (!e) return fail(`没有 ID 为 ${experiment_id} 的实验。先调用 list_experiments。`);
      const table = normalizeResults(e.metrics as Record<string, unknown> | null);
      if (!table || table.format !== 'table') return fail(`实验「${e.name}」还没有结果表。`);
      return ok({ experiment: e.name, latex: resultsToLatex(table, { caption, label, best, decimals }) });
    },
  );

  server.registerTool(
    'write_writing_file',
    {
      title: '写入写作文件',
      description:
        'Create or replace a text file (.tex .bib .sty .cls .bst .txt .md .csv) in the LaTeX folder. To replace an ' +
        'existing file, pass base_sha256 from read_writing_file; if the file changed since, the write is refused. ' +
        'For small changes prefer edit_writing_file. The user can undo each write.',
      inputSchema: {
        project_id: z.string(),
        path: z.string(),
        content: z.string(),
        base_sha256: z.string().optional().describe('Required when the file exists'),
      },
      annotations: WRITE,
    },
    async ({ project_id, path, content, base_sha256 }) =>
      guarded(() => {
        const project = requireProject(project_id);
        if (isResult(project)) return project;
        const dir = projectDir(userDataDir, project.id, true);
        const full = filePath(dir, path, true);
        if (isResult(full)) return full;
        const before = readText(full);
        if (before !== null && !base_sha256) {
          return fail(`${path} 已存在。先用 read_writing_file 读取，再带上它的 sha256 作为 base_sha256 重试。`);
        }
        if (before !== null && base_sha256 !== contentHash(before)) {
          return fail(`${path} 在你读取之后被改过。请重新 read_writing_file，确认改动仍然需要后再写。`);
        }
        if (before === null && base_sha256) return fail(`${path} 不存在了。去掉 base_sha256 可以新建。`);
        if (before === content) return ok({ path, sha256: contentHash(content), unchanged: true });
        return commit(project.id, relative(dir, full).replace(/\\/g, '/'), full, before, content, 'write_writing_file');
      }),
  );

  server.registerTool(
    'edit_writing_file',
    {
      title: '修改写作文件',
      description:
        'Replace old_text with new_text in a text file of the LaTeX folder. old_text must match exactly once ' +
        '(include enough surrounding lines), unless replace_all is true. The user can undo each edit.',
      inputSchema: {
        project_id: z.string(),
        path: z.string(),
        old_text: z.string().min(1),
        new_text: z.string(),
        replace_all: z.boolean().optional(),
      },
      annotations: WRITE,
    },
    async ({ project_id, path, old_text, new_text, replace_all }) =>
      guarded(() => {
        const project = requireProject(project_id);
        if (isResult(project)) return project;
        const dir = projectDir(userDataDir, project.id, true);
        const full = filePath(dir, path, true);
        if (isResult(full)) return full;
        const before = readText(full);
        if (before === null) return fail(`文件不存在：${path}。新建请用 write_writing_file。`);
        const count = before.split(old_text).length - 1;
        if (count === 0) return fail(`在 ${path} 里找不到 old_text。请先 read_writing_file 确认原文（包括空格和换行）。`);
        if (count > 1 && !replace_all) {
          return fail(`old_text 在 ${path} 里出现了 ${count} 次。请多带几行上下文让它唯一，或设 replace_all: true。`);
        }
        const after = replace_all ? before.split(old_text).join(new_text) : before.replace(old_text, () => new_text);
        return commit(project.id, relative(dir, full).replace(/\\/g, '/'), full, before, after, 'edit_writing_file');
      }),
  );

  server.registerTool(
    'save_writing_version',
    {
      title: '保存写作版本',
      description:
        'Save a snapshot of every file in the LaTeX folder as a version the user can compare and restore in ' +
        'PaperPilot. Do this before and after a large rewrite.',
      inputSchema: {
        project_id: z.string(),
        label: z.string().min(1).max(100).describe('Short, e.g. "Intro rewrite"'),
        summary: z.string().max(2000).optional().describe('What changed, one or two sentences'),
      },
      annotations: WRITE,
    },
    async ({ project_id, label, summary }) =>
      guarded(() => {
        const project = requireProject(project_id);
        if (isResult(project)) return project;
        const dir = projectDir(userDataDir, project.id, false);
        const files = existsSync(dir) ? snapshotDir(dir, readMainFile(dir)) : [];
        if (files.length === 0) return fail('写作目录里还没有文件，没有可保存的内容。');
        const version = createLatexVersion({
          project_id: project.id,
          version_label: label,
          ai_summary: summary ?? `由 ${clientName()} 保存`,
          files,
        });
        return ok({ version_id: version.id, label: version.version_label, files: files.length });
      }),
  );
}
