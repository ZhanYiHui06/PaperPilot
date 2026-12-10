import { create } from 'zustand';

/**
 * Bumped whenever another process (an agent through MCP) commits to the
 * database, or after an undo. Views that show agent-writable data (experiments,
 * progress, the overview) list `revision` in their effects and reload quietly.
 */
interface ExternalChangeState {
  revision: number;
  bump: () => void;
}

export const useExternalChangeStore = create<ExternalChangeState>((set) => ({
  revision: 0,
  bump: () => set((s) => ({ revision: s.revision + 1 })),
}));

/** IPC errors arrive as "Error invoking remote method 'x': Error: message". */
export function ipcErrorMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  return raw.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '');
}
