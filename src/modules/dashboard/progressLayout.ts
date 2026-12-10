import type { ProgressNode } from '@shared/types';

// ─── Layout constants ───
export const NODE_WIDTH = 85;
export const NODE_UNIT_X = 121; // horizontal center-to-center distance between adjacent nodes
export const NODE_UNIT_Y = 110; // vertical distance between branch levels
export const MAIN_PATH_Y = 20;

export interface ProgressLayout {
  positions: Map<string, { x: number; y: number }>;
  depthMap: Map<string, number>;
  parentIds: Set<string>;
  mainNodes: ProgressNode[];
  branchesByParent: Map<string, ProgressNode[]>;
}

// ─── Layout computation ───
export function computeLayout(nodes: ProgressNode[]): ProgressLayout {
  const mainNodes = nodes
    .filter((n) => n.parent_branch_id === null)
    .sort((a, b) => a.order_index - b.order_index);

  const branchNodes = nodes.filter((n) => n.parent_branch_id !== null);

  const depthMap = new Map<string, number>();
  mainNodes.forEach((n) => depthMap.set(n.id, 0));

  const branchesByParent = new Map<string, ProgressNode[]>();
  const parentIds = new Set<string>();
  branchNodes.forEach((n) => {
    const pid = n.parent_branch_id!;
    parentIds.add(pid);
    if (!branchesByParent.has(pid)) branchesByParent.set(pid, []);
    branchesByParent.get(pid)!.push(n);
  });
  branchesByParent.forEach((arr) => arr.sort((a, b) => a.order_index - b.order_index));

  let changed = true;
  while (changed && branchNodes.length > 0) {
    changed = false;
    for (const bn of branchNodes) {
      if (depthMap.has(bn.id)) continue;
      const parentDepth = bn.parent_branch_id ? depthMap.get(bn.parent_branch_id) : undefined;
      if (parentDepth !== undefined) {
        depthMap.set(bn.id, parentDepth + 1);
        changed = true;
      }
    }
  }
  branchNodes.forEach((bn) => {
    if (!depthMap.has(bn.id)) depthMap.set(bn.id, 1);
  });

  const positions = new Map<string, { x: number; y: number }>();
  mainNodes.forEach((n, i) => {
    positions.set(n.id, { x: i * NODE_UNIT_X, y: MAIN_PATH_Y });
  });

  // Branch nodes offset to the right of parent so bottom→left bezier curves naturally
  const sortedBranchNodes = branchNodes
    .slice()
    .sort((a, b) => (depthMap.get(a.id) ?? 0) - (depthMap.get(b.id) ?? 0));
  for (const bn of sortedBranchNodes) {
    const parentPos = bn.parent_branch_id ? positions.get(bn.parent_branch_id) : undefined;
    const depth = depthMap.get(bn.id) ?? 1;
    positions.set(bn.id, {
      x: parentPos
        ? parentPos.x + (bn.order_index + 1) * NODE_UNIT_X
        : (bn.order_index + 1) * NODE_UNIT_X,
      y: MAIN_PATH_Y + depth * NODE_UNIT_Y,
    });
  }

  return { positions, depthMap, parentIds, mainNodes, branchesByParent };
}

// Deepest branch level present in the graph (0 when there is no branch).
export function computeMaxDepth(nodes: ProgressNode[], depthMap: Map<string, number>): number {
  return nodes.length > 0
    ? Math.max(0, ...Array.from(depthMap.values()))
    : 0;
}

// ─── Flow helpers ───
// The flow rules live in shared/progressFlow.ts so the main process applies the
// same rules in a transaction; they are re-exported here for the graph.
export {
  BRANCH_START_PHASES,
  findCurrentNode,
  getPathNodes,
  pendingNodesAfter,
  resolveAdvanceTarget,
  canGoBack,
  resolveGoBack,
  type GoBackPlan,
} from '@shared/progressFlow';
