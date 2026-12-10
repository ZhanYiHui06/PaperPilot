import { create } from 'zustand';
import type { Experiment } from '@shared/types';
import { useExternalChangeStore } from '@renderer/stores/externalChangeStore';

// A person's edit clears an agent's mark on the experiment, so tell the views
// that read the change log to reload it.
const changed = (): void => useExternalChangeStore.getState().bump();

export type ExperimentViewMode = 'table' | 'card';

interface ExperimentState {
  experiments: Experiment[];
  selectedId: string | null;
  loading: boolean;
  deletingId: string | null;
  error: string | null;
  viewMode: ExperimentViewMode;

  loadExperiments: (projectId: string) => Promise<void>;
  /** Reload without the loading state, e.g. after an agent changed something. */
  refreshExperiments: (projectId: string) => Promise<void>;
  selectExperiment: (id: string | null) => void;
  addExperiment: (input: Partial<Experiment>) => Promise<Experiment>;
  updateExperiment: (id: string, input: Partial<Experiment>) => Promise<Experiment>;
  deleteExperiment: (id: string) => Promise<void>;
  setViewMode: (mode: ExperimentViewMode) => void;
}

export const useExperimentStore = create<ExperimentState>((set, get) => ({
  experiments: [],
  selectedId: null,
  loading: false,
  deletingId: null,
  error: null,
  viewMode: 'table',

  loadExperiments: async (projectId: string): Promise<void> => {
    set({ loading: true, error: null });
    try {
      const experiments = await window.api.db.experiments.list(projectId);
      set({ experiments, loading: false });
    } catch (e) {
      const error = e as Error;
      set({ error: error.message, loading: false });
    }
  },

  refreshExperiments: async (projectId: string): Promise<void> => {
    try {
      const experiments = await window.api.db.experiments.list(projectId);
      const selectedId = get().selectedId;
      set({
        experiments,
        // The open experiment may have been undone or removed meanwhile.
        selectedId: selectedId && experiments.some((e) => e.id === selectedId) ? selectedId : null,
      });
    } catch {
      // Keep what is on screen; the next change or visit reloads.
    }
  },

  selectExperiment: (id) => set({ selectedId: id }),

  addExperiment: async (input) => {
    try {
      const created = await window.api.db.experiments.create(input);
      set({ experiments: [created, ...get().experiments], error: null });
      return created;
    } catch (e) {
      // Re-throw so the calling component can surface a toast; do NOT set
      // page-level error state — a create failure should not blank the list.
      throw e;
    }
  },

  updateExperiment: async (id, input) => {
    try {
      const updated = await window.api.db.experiments.update(id, input);
      set({
        experiments: get().experiments.map((e) => (e.id === id ? updated : e)),
        error: null,
      });
      changed();
      return updated;
    } catch (e) {
      // Re-throw so the calling component can surface a toast.
      throw e;
    }
  },

  deleteExperiment: async (id) => {
    set({ deletingId: id, error: null });
    try {
      await window.api.db.experiments.delete(id);
      const remaining = get().experiments.filter((e) => e.id !== id);
      // Clear selection when the deleted experiment was the open one
      const newSelectedId = get().selectedId === id ? null : get().selectedId;
      set({ experiments: remaining, selectedId: newSelectedId, deletingId: null });
      changed();
    } catch (e) {
      set({ deletingId: null });
      // Re-throw so the calling component can surface a toast.
      throw e;
    }
  },

  setViewMode: (mode) => set({ viewMode: mode }),
}));
