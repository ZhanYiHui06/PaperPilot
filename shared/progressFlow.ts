// Progress-graph flow rules, shared by the main process (database/db.ts) and the
// renderer's dev-only API mock. Every flow action (advance, branch, go back, end)
// is planned here as a list of node mutations plus the project's new phase, so
// whoever stores the nodes only has to apply the plan — inside one transaction
// in the real database. Nothing here touches storage.

import type { CreateProgressNodeInput, ProgressNode, ProjectPhase } from './types';

export const PHASE_LABELS: Record<ProjectPhase, string> = {
  ideation: '选题',
  coding: '编码',
  experiment: '实验',
  writing: '撰写',
  pending_submit: '待投稿',
  submitted: '已投稿',
  rejected: '被拒稿',
  pending_revise: '待返修',
  revised: '已返修',
  accepted: '已录用',
};

// Core path phases — pre-created when a project is initialised.
// Post-submission phases (rejected, pending_revise, revised, accepted) are
// created dynamically by flow actions, not pre-seeded.
export const CORE_PHASE_ORDER: ProjectPhase[] = [
  'ideation',
  'coding',
  'experiment',
  'writing',
  'pending_submit',
  'submitted',
];

// Phases that represent a terminal state (no further "下一阶段").
export const TERMINAL_PHASES: Set<ProjectPhase> = new Set(['accepted', 'rejected']);

// Phases from which a 旁生分支 (resubmission branch) can be created.
export const BRANCHABLE_PHASES: Set<ProjectPhase> = new Set(['rejected']);

// Phases allowed as a branch starting point (resubmission to another venue).
export const BRANCH_START_PHASES: ProjectPhase[] = ['pending_submit', 'writing', 'experiment', 'coding'];

// Given the current phase, return the phases the flow can move to next.
// Returns an empty array for terminal or unknown phases.
export function nextPhaseOptions(phase: ProjectPhase): ProjectPhase[] {
  switch (phase) {
    case 'ideation':       return ['coding'];
    case 'coding':         return ['experiment'];
    case 'experiment':     return ['writing'];
    case 'writing':        return ['pending_submit'];
    case 'pending_submit': return ['submitted'];
    case 'submitted':      return ['accepted', 'rejected', 'pending_revise'];
    case 'pending_revise': return ['revised'];
    case 'revised':        return ['accepted', 'rejected'];
    default:               return [];
  }
}

// ─── Pure helpers ───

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

// ─── Flow plans ───

/** One change to the progress_nodes table. `delete` also removes the node's branch children. */
export type ProgressMutation =
  | { kind: 'setStatus'; id: string; status: ProgressNode['status'] }
  | { kind: 'create'; input: CreateProgressNodeInput }
  | { kind: 'delete'; id: string };

export interface ProgressPlan {
  mutations: ProgressMutation[];
  /** The project's stored phase after the action; null leaves it unchanged. */
  projectPhase: ProjectPhase | null;
}

/** A flow action that the current graph does not allow. The message is shown to people and agents. */
export class ProgressFlowError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProgressFlowError';
  }
}

function requireCurrent(nodes: ProgressNode[]): ProgressNode {
  const current = findCurrentNode(nodes);
  if (!current) throw new ProgressFlowError('当前没有进行中的阶段，流程可能已经结束');
  return current;
}

export function planAdvance(
  nodes: ProgressNode[],
  projectId: string,
  targetPhase: ProjectPhase,
): ProgressPlan {
  const current = requireCurrent(nodes);
  const options = nextPhaseOptions(current.phase);
  if (!options.includes(targetPhase)) {
    const from = PHASE_LABELS[current.phase] ?? current.phase;
    const to = PHASE_LABELS[targetPhase] ?? targetPhase;
    const allowed = options.map((p) => PHASE_LABELS[p]).join('、');
    throw new ProgressFlowError(
      allowed
        ? `当前阶段是“${from}”，不能推进到“${to}”，只能推进到：${allowed}`
        : `当前阶段“${from}”已是终点，不能再推进`,
    );
  }

  const target = resolveAdvanceTarget(getPathNodes(nodes, current), targetPhase);
  const mutations: ProgressMutation[] = [{ kind: 'setStatus', id: current.id, status: 'done' }];
  if (target.existingId) {
    mutations.push({ kind: 'setStatus', id: target.existingId, status: 'in_progress' });
  } else {
    mutations.push({
      kind: 'create',
      input: {
        project_id: projectId,
        phase: targetPhase,
        label: PHASE_LABELS[targetPhase],
        order_index: target.nextOrderIndex,
        parent_branch_id: current.parent_branch_id ?? null,
        status: 'in_progress',
      },
    });
  }
  return { mutations, projectPhase: targetPhase };
}

export function planBranch(
  nodes: ProgressNode[],
  projectId: string,
  label: string,
  startPhase: ProjectPhase,
): ProgressPlan {
  const current = requireCurrent(nodes);
  const trimmed = label.trim();
  if (!trimmed) throw new ProgressFlowError('分支名称不能为空');
  if (!BRANCHABLE_PHASES.has(current.phase)) {
    throw new ProgressFlowError(
      `只有在“${PHASE_LABELS.rejected}”阶段才能创建转投分支，当前阶段是“${PHASE_LABELS[current.phase]}”`,
    );
  }
  if (!BRANCH_START_PHASES.includes(startPhase)) {
    const allowed = BRANCH_START_PHASES.map((p) => PHASE_LABELS[p]).join('、');
    throw new ProgressFlowError(`分支只能从以下阶段开始：${allowed}`);
  }
  return {
    mutations: [
      { kind: 'setStatus', id: current.id, status: 'done' },
      {
        kind: 'create',
        input: {
          project_id: projectId,
          phase: startPhase,
          label: trimmed,
          order_index: 0,
          parent_branch_id: current.id,
          status: 'in_progress',
        },
      },
    ],
    projectPhase: startPhase,
  };
}

export function planGoBack(nodes: ProgressNode[]): ProgressPlan {
  const current = requireCurrent(nodes);
  const plan = resolveGoBack(nodes, current);
  if (plan.mode === 'none') throw new ProgressFlowError('已经是第一个阶段，不能再回退');

  if (plan.mode === 'branch') {
    const mutations: ProgressMutation[] = [{ kind: 'delete', id: current.id }];
    if (!plan.parentNode) return { mutations, projectPhase: null };
    mutations.push({ kind: 'setStatus', id: plan.parentNode.id, status: 'in_progress' });
    return { mutations, projectPhase: plan.parentNode.phase };
  }

  const mutations: ProgressMutation[] = [
    plan.currentAction === 'delete'
      ? { kind: 'delete', id: current.id }
      : { kind: 'setStatus', id: current.id, status: 'pending' },
  ];
  if (!plan.prevNode) return { mutations, projectPhase: null };
  mutations.push({ kind: 'setStatus', id: plan.prevNode.id, status: 'in_progress' });
  return { mutations, projectPhase: plan.prevNode.phase };
}

export function planEndFlow(nodes: ProgressNode[]): ProgressPlan {
  const current = requireCurrent(nodes);
  const skipped = pendingNodesAfter(getPathNodes(nodes, current), current);
  return {
    mutations: [
      { kind: 'setStatus', id: current.id, status: 'done' },
      ...skipped.map((n): ProgressMutation => ({ kind: 'setStatus', id: n.id, status: 'skipped' })),
    ],
    projectPhase: current.phase,
  };
}
