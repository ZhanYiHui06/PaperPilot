import { useEffect } from 'react';
import type { ExternalChange } from '@shared/types';
import { useExternalChangeStore } from '@renderer/stores/externalChangeStore';
import { useProjectStore } from '@renderer/stores/projectStore';
import { toast } from '@renderer/ui';

function describe(changes: ExternalChange[]): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const c of changes) {
    let text: string;
    if (c.entity === 'experiment') {
      const verb = c.op === 'insert' ? '新建了实验' : c.op === 'delete' ? '删除了实验' : '更新了实验';
      text = c.label ? `${verb}「${c.label}」` : verb;
    } else if (c.entity === 'latex_file') {
      text = `修改了论文文件 ${c.entity_id}`;
    } else {
      text = '推进了投稿进度';
    }
    if (seen.has(text)) continue;
    seen.add(text);
    parts.push(text);
  }
  const shown = parts.slice(0, 3).join('，');
  return parts.length > 3 ? `${shown}，等 ${parts.length} 项` : shown;
}

/**
 * Listen for agent writes made outside the app: reload what is on screen and
 * say who changed what. Mounted once, in the app shell.
 */
export function useExternalChanges(): void {
  useEffect(() => {
    return window.api.mcp.onExternalChange((changes) => {
      useExternalChangeStore.getState().bump();
      const projects = useProjectStore.getState();
      void window.api.db.projects
        .list()
        .then((list) => {
          useProjectStore.setState({ projects: list });
          const current = projects.currentProject;
          const fresh = current && list.find((p) => p.id === current.id);
          if (fresh) projects.applyProject(fresh);
        })
        .catch(() => {});

      const byAgent = new Map<string, ExternalChange[]>();
      for (const c of changes) {
        if (c.actor_kind !== 'agent') continue;
        const name = c.actor_name ?? 'Agent';
        byAgent.set(name, [...(byAgent.get(name) ?? []), c]);
      }
      for (const [name, list] of byAgent) {
        toast.info({ title: `${name} 修改了数据`, description: describe(list) });
      }
    });
  }, []);
}
