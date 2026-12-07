import { describe, expect, it } from 'vitest';
import type { ProgressNode, ProjectPhase } from '@shared/types';
import {
  BRANCH_START_PHASES,
  MAIN_PATH_Y,
  NODE_UNIT_X,
  NODE_UNIT_Y,
  canGoBack,
  computeLayout,
  computeMaxDepth,
  findCurrentNode,
  getPathNodes,
  pendingNodesAfter,
  resolveAdvanceTarget,
  resolveGoBack,
} from '../progressLayout';

function makeNode(id: string, overrides: Partial<ProgressNode> = {}): ProgressNode {
  return {
    id,
    project_id: 'project-1',
    phase: 'ideation',
    label: id,
    status: 'pending',
    order_index: 0,
    parent_branch_id: null,
    created_at: '2026-01-01 00:00:00',
    updated_at: '2026-01-01 00:00:00',
    ...overrides,
  };
}

/** m0..m(count-1) on the main path, order_index 0..count-1. */
function mainPath(count: number, phases?: ProjectPhase[]): ProgressNode[] {
  return Array.from({ length: count }, (_, i) =>
    makeNode(`m${i}`, { order_index: i, phase: phases?.[i] ?? 'ideation' }),
  );
}

describe('computeLayout', () => {
  it('returns empty structures for an empty node list', () => {
    const layout = computeLayout([]);

    expect(layout.mainNodes).toEqual([]);
    expect(layout.positions.size).toBe(0);
    expect(layout.depthMap.size).toBe(0);
    expect(layout.parentIds.size).toBe(0);
    expect(layout.branchesByParent.size).toBe(0);
  });

  it('sorts main-path nodes by order_index and lays them out left to right', () => {
    const layout = computeLayout([
      makeNode('m2', { order_index: 2 }),
      makeNode('m0', { order_index: 0 }),
      makeNode('m1', { order_index: 1 }),
    ]);

    expect(layout.mainNodes.map((n) => n.id)).toEqual(['m0', 'm1', 'm2']);
    expect(layout.positions.get('m0')).toEqual({ x: 0, y: MAIN_PATH_Y });
    expect(layout.positions.get('m1')).toEqual({ x: NODE_UNIT_X, y: MAIN_PATH_Y });
    expect(layout.positions.get('m2')).toEqual({ x: 2 * NODE_UNIT_X, y: MAIN_PATH_Y });
    expect([...layout.depthMap.values()]).toEqual([0, 0, 0]);
    expect(layout.parentIds.size).toBe(0);
    expect(layout.branchesByParent.size).toBe(0);
  });

  it('positions main nodes by their index, not by gaps in order_index', () => {
    const layout = computeLayout([
      makeNode('a', { order_index: 0 }),
      makeNode('b', { order_index: 5 }),
      makeNode('c', { order_index: 10 }),
    ]);

    expect(layout.positions.get('a')).toEqual({ x: 0, y: MAIN_PATH_Y });
    expect(layout.positions.get('b')).toEqual({ x: NODE_UNIT_X, y: MAIN_PATH_Y });
    expect(layout.positions.get('c')).toEqual({ x: 2 * NODE_UNIT_X, y: MAIN_PATH_Y });
  });

  it('places a branch node one level below and one unit right of its parent', () => {
    const layout = computeLayout([
      ...mainPath(6),
      makeNode('b0', { parent_branch_id: 'm4', order_index: 0 }),
    ]);

    expect(layout.mainNodes).toHaveLength(6);
    expect(layout.mainNodes.every((n) => n.parent_branch_id === null)).toBe(true);
    expect([...layout.parentIds]).toEqual(['m4']);
    expect(layout.branchesByParent.get('m4')?.map((n) => n.id)).toEqual(['b0']);
    expect(layout.depthMap.get('b0')).toBe(1);
    // parent m4 sits at index 4 → 4 * NODE_UNIT_X; the branch is one unit further right
    expect(layout.positions.get('b0')).toEqual({
      x: 5 * NODE_UNIT_X,
      y: MAIN_PATH_Y + NODE_UNIT_Y,
    });
  });

  it('orders sibling branch nodes by order_index and offsets each further right', () => {
    const layout = computeLayout([
      ...mainPath(6),
      makeNode('b1', { parent_branch_id: 'm4', order_index: 1 }),
      makeNode('b0', { parent_branch_id: 'm4', order_index: 0 }),
    ]);

    expect(layout.branchesByParent.get('m4')?.map((n) => n.id)).toEqual(['b0', 'b1']);
    expect(layout.positions.get('b0')).toEqual({ x: 5 * NODE_UNIT_X, y: MAIN_PATH_Y + NODE_UNIT_Y });
    expect(layout.positions.get('b1')).toEqual({ x: 6 * NODE_UNIT_X, y: MAIN_PATH_Y + NODE_UNIT_Y });
  });

  it('resolves nested branch depth regardless of input order', () => {
    const layout = computeLayout([
      ...mainPath(3),
      // grandchild listed before its parent branch node
      makeNode('b1', { parent_branch_id: 'b0', order_index: 0 }),
      makeNode('b0', { parent_branch_id: 'm1', order_index: 0 }),
    ]);

    expect(layout.depthMap.get('b0')).toBe(1);
    expect(layout.depthMap.get('b1')).toBe(2);
    // m1 is at index 1 → b0 one unit right of it, b1 one unit right of b0
    expect(layout.positions.get('b0')).toEqual({
      x: 2 * NODE_UNIT_X,
      y: MAIN_PATH_Y + NODE_UNIT_Y,
    });
    expect(layout.positions.get('b1')).toEqual({
      x: 3 * NODE_UNIT_X,
      y: MAIN_PATH_Y + 2 * NODE_UNIT_Y,
    });
  });

  it('falls back to depth 1 and a parent-less position for an orphan branch node', () => {
    const layout = computeLayout([
      makeNode('m0', { order_index: 0 }),
      makeNode('orphan', { parent_branch_id: 'missing-parent', order_index: 0 }),
    ]);

    expect(layout.depthMap.get('orphan')).toBe(1);
    expect(layout.positions.get('orphan')).toEqual({
      x: NODE_UNIT_X,
      y: MAIN_PATH_Y + NODE_UNIT_Y,
    });
    expect(layout.parentIds.has('missing-parent')).toBe(true);
    expect(layout.branchesByParent.get('missing-parent')?.map((n) => n.id)).toEqual(['orphan']);
  });
});

describe('computeMaxDepth', () => {
  it('is 0 without nodes and without branches', () => {
    expect(computeMaxDepth([], new Map())).toBe(0);

    const mainOnly = mainPath(6);
    expect(computeMaxDepth(mainOnly, computeLayout(mainOnly).depthMap)).toBe(0);
  });

  it('returns the deepest branch level', () => {
    const nodes = [
      ...mainPath(3),
      makeNode('b0', { parent_branch_id: 'm1', order_index: 0 }),
      makeNode('b1', { parent_branch_id: 'b0', order_index: 0 }),
    ];

    expect(computeMaxDepth(nodes, computeLayout(nodes).depthMap)).toBe(2);
  });
});

describe('findCurrentNode', () => {
  it('returns the in-progress node', () => {
    const nodes = [
      makeNode('m0', { order_index: 0, status: 'done' }),
      makeNode('m1', { order_index: 1, status: 'in_progress' }),
      makeNode('m2', { order_index: 2, status: 'pending' }),
    ];

    expect(findCurrentNode(nodes)?.id).toBe('m1');
  });

  it('returns null when nothing is in progress', () => {
    expect(findCurrentNode([makeNode('m0', { status: 'done' })])).toBeNull();
    expect(findCurrentNode([])).toBeNull();
  });

  it('returns the first in-progress node when several exist', () => {
    const nodes = [
      makeNode('m0', { order_index: 0, status: 'in_progress' }),
      makeNode('m1', { order_index: 1, status: 'in_progress' }),
    ];

    expect(findCurrentNode(nodes)?.id).toBe('m0');
  });
});

describe('getPathNodes', () => {
  it('returns main-path nodes for a main-path node', () => {
    const nodes = [
      ...mainPath(3),
      makeNode('b0', { parent_branch_id: 'm2', order_index: 0 }),
    ];

    expect(getPathNodes(nodes, nodes[0]).map((n) => n.id)).toEqual(['m0', 'm1', 'm2']);
  });

  it('returns only the sibling nodes of a branch node', () => {
    const nodes = [
      ...mainPath(3),
      makeNode('b0', { parent_branch_id: 'm2', order_index: 0 }),
      makeNode('b1', { parent_branch_id: 'm2', order_index: 1 }),
      makeNode('c0', { parent_branch_id: 'm1', order_index: 0 }),
    ];

    expect(getPathNodes(nodes, nodes[3]).map((n) => n.id)).toEqual(['b0', 'b1']);
  });
});

describe('pendingNodesAfter', () => {
  it('returns only pending nodes after the current one', () => {
    const path = [
      makeNode('p0', { order_index: 0, status: 'done' }),
      makeNode('p1', { order_index: 1, status: 'in_progress' }),
      makeNode('p2', { order_index: 2, status: 'pending' }),
      makeNode('p3', { order_index: 3, status: 'pending' }),
      makeNode('p4', { order_index: 4, status: 'skipped' }),
    ];

    expect(pendingNodesAfter(path, path[1]).map((n) => n.id)).toEqual(['p2', 'p3']);
    expect(pendingNodesAfter(path, path[0]).map((n) => n.id)).toEqual(['p2', 'p3']);
  });
});

describe('resolveAdvanceTarget', () => {
  const path = [
    makeNode('p0', { order_index: 0, phase: 'ideation', status: 'done' }),
    makeNode('p1', { order_index: 1, phase: 'coding', status: 'in_progress' }),
    makeNode('p2', { order_index: 2, phase: 'experiment', status: 'pending' }),
  ];

  it('reactivates an existing node when the target phase is already on the path', () => {
    expect(resolveAdvanceTarget(path, 'experiment')).toEqual({
      existingId: 'p2',
      nextOrderIndex: 3,
    });
  });

  it('appends after the highest order_index when the phase is new', () => {
    expect(resolveAdvanceTarget(path, 'writing')).toEqual({
      existingId: null,
      nextOrderIndex: 3,
    });
  });

  it('starts at 0 for an empty path', () => {
    expect(resolveAdvanceTarget([], 'writing')).toEqual({ existingId: null, nextOrderIndex: 0 });
  });

  it('never reuses a main-path node when advancing inside a branch', () => {
    const branch = [makeNode('b0', { order_index: 0, phase: 'pending_submit', status: 'in_progress' })];

    expect(resolveAdvanceTarget(branch, 'pending_submit').existingId).toBe('b0');
    expect(resolveAdvanceTarget(branch, 'submitted')).toEqual({
      existingId: null,
      nextOrderIndex: 1,
    });
  });
});

describe('canGoBack', () => {
  it('is false without a current node', () => {
    expect(canGoBack(mainPath(3), null)).toBe(false);
  });

  it('is false on the first main-path node and true afterwards', () => {
    const nodes = mainPath(3);

    expect(canGoBack(nodes, nodes[0])).toBe(false);
    expect(canGoBack(nodes, nodes[1])).toBe(true);
    expect(canGoBack(nodes, nodes[2])).toBe(true);
  });

  it('is true for any branch node', () => {
    const nodes = [...mainPath(3), makeNode('b0', { parent_branch_id: 'm2', order_index: 0 })];

    expect(canGoBack(nodes, nodes[3])).toBe(true);
  });

  it('ignores the input order of main-path nodes', () => {
    const nodes = [
      makeNode('m2', { order_index: 2 }),
      makeNode('m0', { order_index: 0 }),
      makeNode('m1', { order_index: 1 }),
    ];

    expect(canGoBack(nodes, nodes[1])).toBe(false);
    expect(canGoBack(nodes, nodes[2])).toBe(true);
  });
});

describe('resolveGoBack', () => {
  it('steps back to the branch parent and removes the branch node', () => {
    const nodes = [...mainPath(3), makeNode('b0', { parent_branch_id: 'm2', order_index: 0 })];

    expect(resolveGoBack(nodes, nodes[3])).toEqual({
      mode: 'branch',
      parentNode: nodes[2],
      prevNode: null,
      currentAction: 'delete',
    });
  });

  it('still deletes a branch node whose parent row is gone', () => {
    const nodes = [makeNode('b0', { parent_branch_id: 'missing-parent', order_index: 0 })];

    expect(resolveGoBack(nodes, nodes[0])).toEqual({
      mode: 'branch',
      parentNode: null,
      prevNode: null,
      currentAction: 'delete',
    });
  });

  it('has nothing to go back to from the first main-path node', () => {
    const nodes = mainPath(3);

    expect(resolveGoBack(nodes, nodes[0]).mode).toBe('none');
    expect(resolveGoBack(nodes, nodes[0]).prevNode).toBeNull();
  });

  it('resets a core phase node to pending and reactivates the previous node', () => {
    const nodes = mainPath(3, ['ideation', 'coding', 'experiment']);

    expect(resolveGoBack(nodes, nodes[1])).toEqual({
      mode: 'main',
      parentNode: null,
      prevNode: nodes[0],
      currentAction: 'pending',
    });
  });

  it('deletes a dynamically created phase node when stepping back', () => {
    const nodes = [
      makeNode('m0', { order_index: 0, phase: 'submitted', status: 'done' }),
      makeNode('m1', { order_index: 1, phase: 'accepted', status: 'in_progress' }),
    ];

    expect(resolveGoBack(nodes, nodes[1])).toEqual({
      mode: 'main',
      parentNode: null,
      prevNode: nodes[0],
      currentAction: 'delete',
    });
  });
});

describe('BRANCH_START_PHASES', () => {
  it('offers the phases a resubmission branch may start from', () => {
    expect(BRANCH_START_PHASES).toEqual(['pending_submit', 'writing', 'experiment', 'coding']);
  });
});
