import { useCallback, useEffect, useState } from 'react';
import type { ChangeLogEntry } from '@shared/types';
import { useExternalChangeStore } from '@renderer/stores/externalChangeStore';

/** The project's change log, reloaded whenever an agent writes or something is undone. */
export function useAgentActivity(projectId: string | undefined): { entries: ChangeLogEntry[]; loaded: boolean } {
  const revision = useExternalChangeStore((s) => s.revision);
  const [entries, setEntries] = useState<ChangeLogEntry[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    if (!projectId) return;
    try {
      setEntries(await window.api.mcp.listActivity(projectId));
    } catch {
      setEntries([]);
    } finally {
      setLoaded(true);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  return { entries, loaded };
}
