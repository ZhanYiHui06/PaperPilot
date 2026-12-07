import { create } from 'zustand';
import type { LatexVersion, LatexVersionFileInput } from '@shared/types';

interface LatexEditorState {
  versions: LatexVersion[];
  selectedVersionId: string | null;
  editorContent: string;
  loading: boolean;
  saving: boolean;
  restoring: boolean;
  error: string | null;

  loadVersions: (projectId: string) => Promise<void>;
  selectVersion: (id: string | null) => void;
  setEditorContent: (content: string) => void;
  saveVersion: (
    projectId: string,
    versionLabel: string,
    editorContent: string,
  ) => Promise<LatexVersion>;
  restoreVersion: (projectId: string, versionId: string) => Promise<void>;
  deleteVersion: (id: string) => Promise<void>;
}

export const useLatexEditorStore = create<LatexEditorState>((set, get) => ({
  versions: [],
  selectedVersionId: null,
  editorContent: '',
  loading: false,
  saving: false,
  restoring: false,
  error: null,

  loadVersions: async (projectId) => {
    set({ loading: true, error: null });
    try {
      const list = await window.api.db.latexVersions.list(projectId);
      // Newest first (timestamp descending)
      const sorted = [...list].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
      set({ versions: sorted, loading: false });
      // Auto-select newest if nothing currently selected
      if (!get().selectedVersionId && sorted.length > 0) {
        set({ selectedVersionId: sorted[0].id });
      } else if (
        get().selectedVersionId &&
        !sorted.some((v) => v.id === get().selectedVersionId)
      ) {
        // Selected version no longer exists — reset to newest (or null)
        set({ selectedVersionId: sorted[0]?.id ?? null });
      }
    } catch (e) {
      const error = e as Error;
      set({ error: error.message, loading: false });
    }
  },

  selectVersion: (id) => set({ selectedVersionId: id }),

  setEditorContent: (content) => set({ editorContent: content }),

  saveVersion: async (projectId, versionLabel, content) => {
    set({ saving: true, error: null });
    try {
      // Snapshot every project file in one main-process call so the version
      // can be diffed and restored later.
      let files: LatexVersionFileInput[] = [];
      try {
        files = await window.api.latex.snapshotProject(projectId);
      } catch {
        // Non-fatal: still record the version (e.g. browser dev mock has no FS)
        files = [];
      }

      // Generate AI summary of the editor content first
      let aiSummary: string | null = null;
      if (content.trim()) {
        try {
          aiSummary = await window.api.llm.summarize('latex', content);
        } catch {
          // Non-fatal: persist version without summary if LLM call fails
          aiSummary = null;
        }
      }

      const created = await window.api.db.latexVersions.create({
        project_id: projectId,
        version_label: versionLabel,
        ai_summary: aiSummary,
        files,
      });
      // Insert at head — newest first
      set({
        versions: [created, ...get().versions],
        selectedVersionId: created.id,
        saving: false,
      });
      return created;
    } catch (e) {
      const error = e as Error;
      set({ error: error.message, saving: false });
      throw error;
    }
  },

  restoreVersion: async (projectId, versionId) => {
    set({ restoring: true, error: null });
    try {
      await window.api.latex.restoreVersion(projectId, versionId);
      // The restore created an automatic backup version — reload the list.
      const versions = (await window.api.db.latexVersions.list(projectId)).sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
      set({ versions, restoring: false });
    } catch (e) {
      const error = e as Error;
      set({ error: error.message, restoring: false });
      throw error;
    }
  },

  deleteVersion: async (id) => {
    set({ error: null });
    try {
      await window.api.db.latexVersions.delete(id);
      const remaining = get().versions.filter((v) => v.id !== id);
      set({
        versions: remaining,
        selectedVersionId:
          get().selectedVersionId === id
            ? (remaining[0]?.id ?? null)
            : get().selectedVersionId,
      });
    } catch (e) {
      const error = e as Error;
      set({ error: error.message });
      throw error;
    }
  },
}));
