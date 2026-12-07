import { create } from 'zustand';
import { toast } from '@renderer/ui';
import type { CodeVersion, GitCommit, GitStatus } from '@shared/types';

// Bound the content sent to the LLM — full file contents can exceed the context window.
const SUMMARY_CONTENT_LIMIT = 12000;

export function truncateForSummary(content: string): string {
  return content.length > SUMMARY_CONTENT_LIMIT
    ? `${content.slice(0, SUMMARY_CONTENT_LIMIT)}\n... (内容过长，已截断)`
    : content;
}

interface CodeManagerState {
  versions: CodeVersion[];
  selectedId: string | null;
  loading: boolean;
  regeneratingId: string | null;
  deletingId: string | null;
  error: string | null;

  // Git-side data (for the Git integration mode indicator)
  gitStatus: GitStatus | null;
  gitCommits: GitCommit[];
  gitRepoPath: string | null;
  gitLoading: boolean;

  loadVersions: (projectId: string) => Promise<void>;
  selectVersion: (id: string | null) => void;
  addVersion: (input: Partial<CodeVersion>) => Promise<CodeVersion>;
  deleteVersion: (id: string) => Promise<void>;
  regenerateSummary: (version: CodeVersion) => Promise<void>;
  detectGitRepo: () => Promise<void>;
}

export const useCodeManagerStore = create<CodeManagerState>((set, get) => ({
  versions: [],
  selectedId: null,
  loading: false,
  regeneratingId: null,
  deletingId: null,
  error: null,

  gitStatus: null,
  gitCommits: [],
  gitRepoPath: null,
  gitLoading: false,

  loadVersions: async (projectId) => {
    set({ loading: true, error: null });
    try {
      const list = await window.api.db.codeVersions.list(projectId);
      // Newest first (timestamp descending)
      const sorted = [...list].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
      set({ versions: sorted, loading: false });
      // Auto-select newest if nothing currently selected
      if (!get().selectedId && sorted.length > 0) {
        set({ selectedId: sorted[0].id });
      } else if (get().selectedId && !sorted.some((v) => v.id === get().selectedId)) {
        // Selected version no longer exists — reset
        set({ selectedId: sorted[0]?.id ?? null });
      }
    } catch (e) {
      const error = e as Error;
      set({ error: error.message, loading: false });
    }
  },

  selectVersion: (id) => set({ selectedId: id }),

  addVersion: async (input) => {
    set({ error: null });
    try {
      const created = await window.api.db.codeVersions.create(input);
      // Insert at head — newest first
      set({ versions: [created, ...get().versions], selectedId: created.id });
      return created;
    } catch (e) {
      const error = e as Error;
      set({ error: error.message });
      throw error;
    }
  },

  deleteVersion: async (id) => {
    set({ deletingId: id, error: null });
    try {
      await window.api.db.codeVersions.delete(id);
      const remaining = get().versions.filter((v) => v.id !== id);
      // Reassign selection if the deleted version was selected
      const newSelectedId =
        get().selectedId === id ? (remaining[0]?.id ?? null) : get().selectedId;
      set({ versions: remaining, selectedId: newSelectedId, deletingId: null });
    } catch (e) {
      const error = e as Error;
      set({ error: error.message, deletingId: null });
      throw error;
    }
  },

  regenerateSummary: async (version) => {
    // Prefer the recorded diff; fall back to the stored file content when no diff exists.
    const diffText = version.diff_text?.trim() ? version.diff_text : null;
    const fileContent = version.file_content?.trim() ? version.file_content : null;
    const source = diffText ?? (fileContent ? truncateForSummary(fileContent) : null);
    if (!source) {
      toast.warning({
        title: '无法生成摘要',
        description: '该版本既没有 diff 也没有代码内容，无法生成 AI 摘要',
      });
      return;
    }
    set({ regeneratingId: version.id, error: null });
    try {
      const summary = await window.api.llm.summarize('code', source);
      // Persist the regenerated summary so it survives restarts.
      await window.api.db.codeVersions.update(version.id, { ai_summary: summary });
      set({
        versions: get().versions.map((v) =>
          v.id === version.id ? { ...v, ai_summary: summary } : v,
        ),
        regeneratingId: null,
      });
    } catch (e) {
      const error = e as Error;
      set({ error: error.message, regeneratingId: null });
    }
  },

  detectGitRepo: async () => {
    set({ gitLoading: true, error: null });
    try {
      const config = await window.api.db.gitConfig.get();
      const repoPath = config?.default_repo_path ?? null;
      if (!repoPath) {
        set({ gitRepoPath: null, gitStatus: null, gitCommits: [], gitLoading: false });
        return;
      }
      set({ gitRepoPath: repoPath });
      // Fetch status and recent commits in parallel — non-fatal if either fails
      try {
        const status = await window.api.git.getStatus(repoPath);
        set({ gitStatus: status });
      } catch {
        set({ gitStatus: null });
      }
      try {
        const commits = await window.api.git.getCommits(repoPath, 20);
        set({ gitCommits: commits });
      } catch {
        set({ gitCommits: [] });
      }
      set({ gitLoading: false });
    } catch (e) {
      const error = e as Error;
      set({ error: error.message, gitLoading: false });
    }
  },
}));
