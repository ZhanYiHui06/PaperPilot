import { CORE_PHASE_ORDER } from '@renderer/lib/phaseConfig';
import type { ProgressNode, ProjectPhase } from '@shared/types';

// ─── Layout constants ───
export const NODE_WIDTH = 85;
export const NODE_UNIT_X = 121; // horizontal center-to-center distance between adjacent nodes
export const NODE_UNIT_Y = 110; // vertical distance between branch levels
export const MAIN_PATH_Y = 20;

// Phases allowed as a branch starting point (resubmission to another venue)
export const BRANCH_START_PHASES: ProjectPhase[] = ['pending_submit', 'writing', 'experiment', 'coding'];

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

// ─── Flow helpers (pure decisions used by the toolbar actions) ───

// The node the flow currently sits on — at most one node is in_progress.
export function findCurrentNode(nodes: ProgressNode[]): ProgressNode | null {
  return nodes.find((n) => n.status === 'in_progress') ?? null;
}

// Nodes sharing the same path: the main path, or the branch the node belongs to.
export function getPathNodes(nodes: ProgressNode[], node: ProgressNode): ProgressNode[] {
  return node.parent_branch_id
    ? nodes.filter((n) => n.parent_branch_id === node.parent_branch_id)
    : nodes.filter((n) => n.parent_branch_id === null);
}

// Pending nodes after the current one on the same path — skipped when the flow ends.
export function pendingNodesAfter(
  pathNodes: ProgressNode[],
  currentNode: ProgressNode,
): ProgressNode[] {
  return pathNodes.filter(
    (n) => n.order_index > currentNode.order_index && n.status === 'pending',
  );
}

// Advancing either reactivates an existing node of the target phase on the
// path, or appends a new node after the last one.
export function resolveAdvanceTarget(
  pathNodes: ProgressNode[],
  targetPhase: ProjectPhase,
): { existingId: string | null; nextOrderIndex: number } {
  const existing = pathNodes.find((n) => n.phase === targetPhase);
  const nextOrderIndex = pathNodes.length > 0
    ? Math.max(...pathNodes.map((n) => n.order_index)) + 1
    : 0;
  return { existingId: existing ? existing.id : null, nextOrderIndex };
}

// Whether "上一阶段" is available for the current node.
export function canGoBack(nodes: ProgressNode[], currentNode: ProgressNode | null): boolean {
  if (!currentNode) return false;
  if (currentNode.parent_branch_id) return true;
  const mainNodes = nodes
    .filter((n) => n.parent_branch_id === null)
    .sort((a, b) => a.order_index - b.order_index);
  const idx = mainNodes.findIndex((n) => n.id === currentNode.id);
  return idx > 0;
}

export interface GoBackPlan {
  /** branch: step back to the branch parent; main: step back along the main path. */
  mode: 'branch' | 'main' | 'none';
  parentNode: ProgressNode | null;
  prevNode: ProgressNode | null;
  /** Core phases stay on the path (reset to pending); others are removed. */
  currentAction: 'delete' | 'pending';
}

export function resolveGoBack(nodes: ProgressNode[], currentNode: ProgressNode): GoBackPlan {
  if (currentNode.parent_branch_id) {
    return {
      mode: 'branch',
      parentNode: nodes.find((n) => n.id === currentNode.parent_branch_id) ?? null,
      prevNode: null,
      currentAction: 'delete',
    };
  }

  const mainNodes = nodes
    .filter((n) => n.parent_branch_id === null)
    .sort((a, b) => a.order_index - b.order_index);
  const currentIndex = mainNodes.findIndex((n) => n.id === currentNode.id);
  if (currentIndex <= 0) {
    return { mode: 'none', parentNode: null, prevNode: null, currentAction: 'delete' };
  }

  const prevNode = mainNodes[currentIndex - 1];
  const isCore = CORE_PHASE_ORDER.includes(currentNode.phase);
  return {
    mode: 'main',
    parentNode: null,
    prevNode,
    currentAction: isCore ? 'pending' : 'delete',
  };
}
