import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanupTempDirs, createTempUserDataDir, initTestDb, type DbModule } from './helpers';

vi.mock('electron', () => ({
  app: {
    getPath: (name: string): string => {
      const dir = process.env.PAPER_TEST_USERDATA;
      if (!dir) throw new Error(`app.getPath('${name}') called before PAPER_TEST_USERDATA was set`);
      return dir;
    },
    getName: () => 'paperpilot',
    getVersion: () => '0.0.0-test',
    isPackaged: false,
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (plain: string) => Buffer.from(plain, 'utf-8'),
    decryptString: (cipher: Buffer) => cipher.toString('utf-8'),
  },
  ipcMain: { handle: () => undefined, on: () => undefined, removeHandler: () => undefined },
}));

const CORE_PHASES = ['ideation', 'coding', 'experiment', 'writing', 'pending_submit', 'submitted'];

let dbModule: DbModule | null = null;
let userDataDir = '';

beforeEach(() => {
  userDataDir = createTempUserDataDir();
});

afterEach(() => {
  dbModule?.getDatabase().close();
  dbModule = null;
  cleanupTempDirs();
});

describe('progress node status transitions', () => {
  it('seeds the 6 core phases with the first one in progress', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    const nodes = dbModule.listProgressNodes(project.id);

    expect(nodes.map((n) => n.phase)).toEqual(CORE_PHASES);
    expect(nodes.map((n) => n.order_index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(nodes[0].status).toBe('in_progress');
    expect(nodes.slice(1).every((n) => n.status === 'pending')).toBe(true);
    expect(nodes.every((n) => n.parent_branch_id === null)).toBe(true);
  });

  it('advances by marking the current node done and the next one in progress', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    const [first, second] = dbModule.listProgressNodes(project.id);

    expect(dbModule.updateProgressNode(first.id, { status: 'done' }).status).toBe('done');
    expect(dbModule.updateProgressNode(second.id, { status: 'in_progress' }).status).toBe('in_progress');

    const after = dbModule.listProgressNodes(project.id);
    expect(after[0].status).toBe('done');
    expect(after[1].status).toBe('in_progress');
    expect(after.filter((n) => n.status === 'in_progress')).toHaveLength(1);
  });

  it('appends a dynamically created phase after the last main-path node', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    const mainNodes = dbModule.listProgressNodes(project.id);

    const created = dbModule.createProgressNode({
      project_id: project.id,
      phase: 'accepted',
      label: '已录用',
      order_index: mainNodes.length,
      parent_branch_id: null,
      status: 'in_progress',
    });

    expect(created.phase).toBe('accepted');
    expect(created.status).toBe('in_progress');
    expect(created.parent_branch_id).toBeNull();
    expect(created.updated_at.length).toBeGreaterThan(0);

    const all = dbModule.listProgressNodes(project.id);
    expect(all).toHaveLength(mainNodes.length + 1);
    expect(all[all.length - 1].id).toBe(created.id);
  });

  it('creates a resubmission branch under the current node and lists it after the main path', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    const mainNodes = dbModule.listProgressNodes(project.id);
    const submitted = mainNodes[5];
    dbModule.updateProgressNode(submitted.id, { status: 'done' });

    const branch = dbModule.createProgressNode({
      project_id: project.id,
      phase: 'pending_submit',
      label: '转投 CVPR',
      order_index: 0,
      parent_branch_id: submitted.id,
      status: 'in_progress',
    });

    expect(branch.parent_branch_id).toBe(submitted.id);
    expect(branch.order_index).toBe(0);

    const all = dbModule.listProgressNodes(project.id);
    expect(all.slice(0, 6).every((n) => n.parent_branch_id === null)).toBe(true);
    expect(all[6].id).toBe(branch.id);
  });

  it('deletes branch children together with their parent node', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    const submitted = dbModule.listProgressNodes(project.id)[5];
    dbModule.createProgressNode({
      project_id: project.id,
      phase: 'pending_submit',
      label: '转投 CVPR',
      order_index: 0,
      parent_branch_id: submitted.id,
      status: 'in_progress',
    });

    dbModule.deleteProgressNode(submitted.id);

    const remaining = dbModule.listProgressNodes(project.id);
    expect(remaining).toHaveLength(5);
    expect(remaining.some((n) => n.parent_branch_id === submitted.id)).toBe(false);
  });

  it('updates label / order_index and leaves the node untouched without fields', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    const node = dbModule.listProgressNodes(project.id)[0];

    const untouched = dbModule.updateProgressNode(node.id, {});
    expect(untouched.id).toBe(node.id);
    expect(untouched.status).toBe(node.status);
    expect(untouched.label).toBe(node.label);

    const updated = dbModule.updateProgressNode(node.id, { label: '选题（改）', order_index: 3 });
    expect(updated.label).toBe('选题（改）');
    expect(updated.order_index).toBe(3);
  });
});

describe('project phase follows the progress graph', () => {
  it('reports the in-progress node phase even when the stored column is stale', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    const [ideation, coding] = dbModule.listProgressNodes(project.id);
    dbModule.updateProgressNode(ideation.id, { status: 'done' });
    dbModule.updateProgressNode(coding.id, { status: 'in_progress' });
    // Stored column says otherwise — the graph wins.
    dbModule.updateProject(project.id, { phase: 'rejected' });

    expect(dbModule.getProject(project.id)?.phase).toBe('coding');
    expect(dbModule.listProjects().find((p) => p.id === project.id)?.phase).toBe('coding');
  });

  it('prefers a branch node over the main path and falls back to the column', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    const nodes = dbModule.listProgressNodes(project.id);
    const last = nodes[nodes.length - 1];
    dbModule.createProgressNode({
      project_id: project.id,
      phase: 'pending_submit',
      label: '转投',
      order_index: 0,
      parent_branch_id: last.id,
      status: 'in_progress',
    });
    expect(dbModule.getProject(project.id)?.phase).toBe('pending_submit');

    for (const n of dbModule.listProgressNodes(project.id)) {
      dbModule.updateProgressNode(n.id, { status: 'done' });
    }
    dbModule.updateProject(project.id, { phase: 'accepted' });
    expect(dbModule.getProject(project.id)?.phase).toBe('accepted');
  });
});

describe('progress flow actions', () => {
  const statusOf = (db: DbModule, projectId: string): string[] =>
    db.listProgressNodes(projectId).map((n) => `${n.phase}:${n.status}`);

  /** Walk the main path from 选题 to 已投稿. */
  const walkToSubmitted = (db: DbModule, projectId: string): void => {
    for (const phase of ['coding', 'experiment', 'writing', 'pending_submit', 'submitted'] as const) {
      db.advanceProgress(projectId, phase);
    }
  };

  it('advances to the next core phase and updates the project phase together', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });

    const result = dbModule.advanceProgress(project.id, 'coding');

    expect(result.nodes.slice(0, 2).map((n) => n.status)).toEqual(['done', 'in_progress']);
    expect(result.project.phase).toBe('coding');
    const stored = dbModule
      .getDatabase()
      .prepare('SELECT phase FROM projects WHERE id = ?')
      .get(project.id) as { phase: string };
    expect(stored.phase).toBe('coding');
  });

  it('refuses an illegal target and leaves the graph untouched', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    const before = statusOf(dbModule, project.id);

    expect(() => dbModule!.advanceProgress(project.id, 'writing')).toThrow(/只能推进到：编码/);
    expect(statusOf(dbModule, project.id)).toEqual(before);
  });

  it('appends post-submission phases and rolls back the whole action on failure', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    walkToSubmitted(dbModule, project.id);

    const rejected = dbModule.advanceProgress(project.id, 'rejected');
    const last = rejected.nodes[rejected.nodes.length - 1];
    expect(last.phase).toBe('rejected');
    expect(last.status).toBe('in_progress');
    expect(last.order_index).toBe(6);
    expect(rejected.project.phase).toBe('rejected');

    // Terminal: nothing changes.
    const before = statusOf(dbModule, project.id);
    expect(() => dbModule!.advanceProgress(project.id, 'accepted')).toThrow(/终点/);
    expect(statusOf(dbModule, project.id)).toEqual(before);
  });

  it('creates a resubmission branch only from a rejected node', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    expect(() => dbModule!.createProgressBranch(project.id, '转投', 'pending_submit')).toThrow(/被拒稿/);

    walkToSubmitted(dbModule, project.id);
    const rejected = dbModule.advanceProgress(project.id, 'rejected');
    const rejectedNode = rejected.nodes.find((n) => n.phase === 'rejected')!;

    const result = dbModule.createProgressBranch(project.id, '  转投 CVPR ', 'writing');
    const branch = result.nodes.find((n) => n.parent_branch_id === rejectedNode.id)!;
    expect(branch.label).toBe('转投 CVPR');
    expect(branch.phase).toBe('writing');
    expect(branch.status).toBe('in_progress');
    expect(result.nodes.find((n) => n.id === rejectedNode.id)?.status).toBe('done');
    expect(result.project.phase).toBe('writing');

    // Advancing inside the branch appends to the branch, not the main path.
    const next = dbModule.advanceProgress(project.id, 'pending_submit');
    const created = next.nodes.find((n) => n.parent_branch_id === rejectedNode.id && n.phase === 'pending_submit');
    expect(created?.order_index).toBe(1);
  });

  it('goes back on the main path, resetting core phases and removing dynamic ones', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    expect(() => dbModule!.goBackProgress(project.id)).toThrow(/第一个阶段/);

    dbModule.advanceProgress(project.id, 'coding');
    const back = dbModule.goBackProgress(project.id);
    expect(back.nodes.slice(0, 2).map((n) => n.status)).toEqual(['in_progress', 'pending']);
    expect(back.project.phase).toBe('ideation');

    walkToSubmitted(dbModule, project.id);
    dbModule.advanceProgress(project.id, 'pending_revise');
    const undone = dbModule.goBackProgress(project.id);
    expect(undone.nodes.some((n) => n.phase === 'pending_revise')).toBe(false);
    expect(undone.nodes.find((n) => n.phase === 'submitted')?.status).toBe('in_progress');
    expect(undone.project.phase).toBe('submitted');
  });

  it('goes back out of a branch to its rejected parent', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    walkToSubmitted(dbModule, project.id);
    dbModule.advanceProgress(project.id, 'rejected');
    dbModule.createProgressBranch(project.id, '转投', 'pending_submit');

    const result = dbModule.goBackProgress(project.id);
    expect(result.nodes.some((n) => n.parent_branch_id !== null)).toBe(false);
    expect(result.nodes.find((n) => n.phase === 'rejected')?.status).toBe('in_progress');
    expect(result.project.phase).toBe('rejected');
  });

  it('ends the flow by skipping the pending nodes after the current one', async () => {
    dbModule = await initTestDb(userDataDir);
    const project = dbModule.createProject({ title: 'P' });
    dbModule.advanceProgress(project.id, 'coding');

    const result = dbModule.endProgressFlow(project.id);
    expect(result.nodes.map((n) => n.status)).toEqual([
      'done', 'done', 'skipped', 'skipped', 'skipped', 'skipped',
    ]);
    expect(result.project.phase).toBe('coding');
    expect(() => dbModule!.endProgressFlow(project.id)).toThrow(/没有进行中的阶段/);
  });

  it('refuses an unknown project', async () => {
    dbModule = await initTestDb(userDataDir);
    expect(() => dbModule!.advanceProgress('missing', 'coding')).toThrow(/项目不存在/);
  });
});
