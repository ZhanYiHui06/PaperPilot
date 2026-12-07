import '@xyflow/react/dist/style.css';
import { memo, useEffect, useState, useCallback, useMemo } from 'react';
import { Check, ChevronLeft, ChevronRight, GitBranch, Maximize2, MoreHorizontal, Route } from 'lucide-react';
import { Badge, Button, Dialog, Field, Input, Menu, Panel, Select, Tooltip, cn, toast } from '@renderer/ui';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  MarkerType,
  Handle,
  Position,
  useReactFlow,
  type Node,
  type Edge,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';

import {
  phaseConfig,
  phaseTone,
  nextPhaseOptions,
  TERMINAL_PHASES,
  BRANCHABLE_PHASES,
} from '@renderer/lib/phaseConfig';
import { useProjectStore } from '@renderer/stores/projectStore';
import type { ProgressNode, ProjectPhase, ProgressNodeStatus } from '@shared/types';
import {
  NODE_WIDTH,
  NODE_UNIT_Y,
  MAIN_PATH_Y,
  BRANCH_START_PHASES,
  computeLayout,
  computeMaxDepth,
  findCurrentNode,
  getPathNodes,
  pendingNodesAfter,
  resolveAdvanceTarget,
  resolveGoBack,
  canGoBack as canGoBackFrom,
} from './progressLayout';

interface ProgressGraphProps {
  projectId: string;
  targetVenue: string | null;
}

// ─── React Flow node data shape ───
interface PhaseNodeData extends Record<string, unknown> {
  phase: ProjectPhase;
  belowLabel: string;
  tooltipTitle: string;
  updatedLabel: string;
  status: ProgressNodeStatus;
  hasBranch: boolean; // whether this node is a branch parent (shows bottom handle)
}

type PhaseRFNode = Node<PhaseNodeData, 'phaseNode'>;

// ─── Phase node ───
// pending: dashed outline · in progress: ink chip with breathing accent dot
// done: quiet surface with a check · skipped: faded, struck through.
const PhaseNodeComponent = ({ data: d }: NodeProps<PhaseRFNode>): React.ReactElement => {
  const isInProgress = d.status === 'in_progress';
  const isDone = d.status === 'done';
  const isSkipped = d.status === 'skipped';
  const isPending = d.status === 'pending';

  return (
    <Tooltip
      content={
        <span className="flex flex-col">
          <span className="font-medium">{d.tooltipTitle}</span>
          <span className="opacity-70">更新于 {d.updatedLabel}</span>
        </span>
      }
    >
      <div
        className={cn(
          'relative flex h-8 items-center justify-center gap-1.5 rounded-sm px-3 text-body',
          isInProgress && 'pp-btn-primary border font-medium',
          isDone && 'pp-raised text-fg-strong',
          isPending && 'border border-dashed border-line-strong bg-surface text-fg-muted',
          isSkipped && 'bg-recessed text-fg-subtle line-through',
        )}
        style={{ width: NODE_WIDTH }}
      >
        <Handle type="target" position={Position.Left} id="left" />
        {isInProgress && (
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60" />
            <span className="relative inline-flex size-1.5 rounded-full bg-accent" />
          </span>
        )}
        {isDone && <Check className="size-3.5 text-success" strokeWidth={2.25} />}
        <span className="truncate">{d.belowLabel}</span>
        <Handle type="source" position={Position.Right} id="right" />
        {d.hasBranch && <Handle type="source" position={Position.Bottom} id="bottom" />}
      </div>
    </Tooltip>
  );
};

const nodeTypes: NodeTypes = { phaseNode: PhaseNodeComponent };

const FitViewButton = (): React.ReactElement => {
  const { fitView } = useReactFlow();
  return (
    <div className="absolute top-2 right-2 z-10">
      <Tooltip content="适应窗口" side="left">
        <Button
          size="sm"
          icon={<Maximize2 />}
          aria-label="适应窗口"
          onClick={() => void fitView({ padding: 0.15, maxZoom: 1, duration: 200 })}
        />
      </Tooltip>
    </div>
  );
};

function ProgressGraphComp({ projectId }: ProgressGraphProps): React.ReactElement | null {
  const [nodes, setNodes] = useState<ProgressNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [choiceModalOpen, setChoiceModalOpen] = useState(false);
  const [choiceOptions, setChoiceOptions] = useState<ProjectPhase[]>([]);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [branchLabel, setBranchLabel] = useState('');
  const [branchStartPhase, setBranchStartPhase] = useState<ProjectPhase>('pending_submit');
  const updateProject = useProjectStore((s) => s.updateProject);

  const fetchNodes = useCallback(async () => {
    try {
      const result = await window.api.db.progressNodes.list(projectId);
      setNodes(result);
    } catch {
      toast.error({ title: '加载进度节点失败' });
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setLoading(true);
    fetchNodes();
  }, [fetchNodes]);

  // ─── Derived state ───
  const currentNode = findCurrentNode(nodes);
  const currentPhase = currentNode?.phase;
  const isTerminal = currentPhase ? TERMINAL_PHASES.has(currentPhase) : false;
  const canBranch = currentPhase ? BRANCHABLE_PHASES.has(currentPhase) : false;

  // ─── Advance logic ───
  const options = currentPhase ? nextPhaseOptions(currentPhase) : [];
  const canAdvance = options.length > 0 && !isTerminal;

  const handleAdvance = (): void => {
    if (!currentNode || isTerminal) return;
    if (options.length === 0) return;
    if (options.length === 1) {
      void advanceTo(options[0]);
    } else {
      setChoiceOptions(options);
      setChoiceModalOpen(true);
    }
  };

  const advanceTo = async (targetPhase: ProjectPhase): Promise<void> => {
    if (!currentNode) return;
    try {
      await window.api.db.progressNodes.update(currentNode.id, { status: 'done' });
      const pathNodes = getPathNodes(nodes, currentNode);
      const target = resolveAdvanceTarget(pathNodes, targetPhase);
      if (target.existingId) {
        await window.api.db.progressNodes.update(target.existingId, { status: 'in_progress' });
      } else {
        await window.api.db.progressNodes.create({
          project_id: projectId,
          phase: targetPhase,
          label: phaseConfig[targetPhase].label,
          order_index: target.nextOrderIndex,
          parent_branch_id: currentNode.parent_branch_id ?? null,
          status: 'in_progress',
        });
      }
      await updateProject(projectId, { phase: targetPhase });
      await fetchNodes();
    } catch {
      toast.error({ title: '更新失败' });
    }
  };

  // ─── Branch logic ───
  const handleOpenBranchModal = (): void => {
    setBranchLabel('');
    setBranchStartPhase('pending_submit');
    setBranchModalOpen(true);
  };

  const handleCreateBranch = async (): Promise<void> => {
    if (!currentNode || !branchLabel.trim()) return;
    try {
      await window.api.db.progressNodes.update(currentNode.id, { status: 'done' });
      await window.api.db.progressNodes.create({
        project_id: projectId,
        phase: branchStartPhase,
        label: branchLabel.trim(),
        order_index: 0,
        parent_branch_id: currentNode.id,
        status: 'in_progress',
      });
      await updateProject(projectId, { phase: branchStartPhase });
      await fetchNodes();
      setBranchModalOpen(false);
      toast.success({ title: '转投分支已创建' });
    } catch {
      toast.error({ title: '创建分支失败' });
    }
  };

  // ─── Go back logic ───
  const handleGoBack = async (): Promise<void> => {
    if (!currentNode) return;
    try {
      const plan = resolveGoBack(nodes, currentNode);
      if (plan.mode === 'none') return;
      if (plan.mode === 'branch') {
        await window.api.db.progressNodes.delete(currentNode.id);
        if (plan.parentNode) {
          await window.api.db.progressNodes.update(plan.parentNode.id, { status: 'in_progress' });
          await updateProject(projectId, { phase: plan.parentNode.phase });
        }
      } else {
        if (plan.currentAction === 'delete') {
          await window.api.db.progressNodes.delete(currentNode.id);
        } else {
          await window.api.db.progressNodes.update(currentNode.id, { status: 'pending' });
        }
        if (plan.prevNode) {
          await window.api.db.progressNodes.update(plan.prevNode.id, { status: 'in_progress' });
          await updateProject(projectId, { phase: plan.prevNode.phase });
        }
      }
      await fetchNodes();
    } catch {
      toast.error({ title: '更新失败' });
    }
  };

  // ─── End flow logic ───
  const handleEndFlow = async (): Promise<void> => {
    if (!currentNode) return;
    try {
      await window.api.db.progressNodes.update(currentNode.id, { status: 'done' });
      const pathNodes = getPathNodes(nodes, currentNode);
      const afterCurrent = pendingNodesAfter(pathNodes, currentNode);
      await Promise.all(
        afterCurrent.map((n) =>
          window.api.db.progressNodes.update(n.id, { status: 'skipped' }),
        ),
      );
      await updateProject(projectId, { phase: currentNode.phase });
      await fetchNodes();
      toast.success({ title: '流程已结束' });
    } catch {
      toast.error({ title: '更新失败' });
    }
  };

  const canGoBack = canGoBackFrom(nodes, currentNode);

  // ─── Build React Flow nodes & edges ───
  const { rfNodes, rfEdges, maxDepth } = useMemo(() => {
    const { positions, depthMap, parentIds, mainNodes, branchesByParent } = computeLayout(nodes);

    const rfNodes: PhaseRFNode[] = nodes.map((n) => {
      const pos = positions.get(n.id) ?? { x: 0, y: MAIN_PATH_Y };
      const isBranch = n.parent_branch_id !== null;
      const meta = phaseConfig[n.phase];
      const phaseLabel = meta?.label ?? n.label;
      const belowLabel = isBranch ? phaseLabel : n.label;
      const tooltipTitle = isBranch ? `${n.label} · ${phaseLabel}` : n.label;
      const updatedDate = n.updated_at ? new Date(n.updated_at) : null;
      const updatedLabel = updatedDate && !isNaN(updatedDate.getTime())
        ? format(updatedDate, 'yyyy-MM-dd HH:mm', { locale: zhCN })
        : '—';

      return {
        id: n.id,
        type: 'phaseNode',
        position: pos,
        data: {
          phase: n.phase,
          belowLabel,
          tooltipTitle,
          updatedLabel,
          status: n.status,
          hasBranch: parentIds.has(n.id),
        },
        draggable: false,
      };
    });

    const buildEdge = (
      src: ProgressNode,
      tgt: ProgressNode,
      sourceHandle: string,
      targetHandle: string,
    ): Edge => {
      const lineDone = src.status === 'done' && tgt.status !== 'pending';
      const color = lineDone ? 'var(--pp-text-subtle)' : 'var(--pp-line-strong)';
      return {
        id: `e-${src.id}-${tgt.id}`,
        source: src.id,
        target: tgt.id,
        sourceHandle,
        targetHandle,
        type: 'default',
        style: { stroke: color, strokeWidth: 1.5, strokeDasharray: lineDone ? undefined : '4 4' },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
      };
    };

    const rfEdges: Edge[] = [];
    // Main path: right handle → left handle
    for (let i = 0; i < mainNodes.length - 1; i++) {
      rfEdges.push(buildEdge(mainNodes[i], mainNodes[i + 1], 'right', 'left'));
    }
    // Branches: parent bottom handle → branch left handle, then right→left within branch
    branchesByParent.forEach((arr, parentId) => {
      const parent = nodes.find((n) => n.id === parentId);
      if (!parent || arr.length === 0) return;
      rfEdges.push(buildEdge(parent, arr[0], 'bottom', 'left'));
      for (let i = 0; i < arr.length - 1; i++) {
        rfEdges.push(buildEdge(arr[i], arr[i + 1], 'right', 'left'));
      }
    });

    const maxDepth = computeMaxDepth(nodes, depthMap);

    return { rfNodes, rfEdges, maxDepth };
  }, [nodes]);

  if (loading) return <div className="h-[220px] rounded-lg bg-elevated ring-1 ring-line" />;

  const canvasHeight = Math.min(360, Math.max(132, 84 + maxDepth * NODE_UNIT_Y));
  const nextLabel = options.length === 1 ? phaseConfig[options[0]]?.label : undefined;

  return (
    <ReactFlowProvider>
      <Panel
        title="研究进度"
        icon={<Route />}
        flush
        extra={
          <>
            {currentPhase && (
              <span className="mr-1 flex items-center gap-1.5 text-caption text-fg-muted">
                当前
                <Badge tone={phaseTone[currentPhase]} dot>
                  {phaseConfig[currentPhase]?.label}
                </Badge>
              </span>
            )}
            <Tooltip content="退回上一阶段">
              <Button size="sm" icon={<ChevronLeft />} aria-label="上一阶段" onClick={handleGoBack} disabled={!canGoBack} />
            </Tooltip>
            <Button
              size="sm"
              variant="primary"
              trailing={<ChevronRight />}
              onClick={handleAdvance}
              disabled={!canAdvance}
            >
              {nextLabel ? `推进到${nextLabel}` : '下一阶段'}
            </Button>
            <Menu
              trigger={<Button size="sm" variant="ghost" icon={<MoreHorizontal />} aria-label="更多操作" />}
              items={[
                {
                  key: 'branch',
                  label: '旁生分支（转投）',
                  icon: <GitBranch />,
                  disabled: !canBranch,
                  onSelect: handleOpenBranchModal,
                },
                {
                  key: 'end',
                  label: '结束流转',
                  icon: <Check />,
                  disabled: !currentNode,
                  onSelect: () => void handleEndFlow(),
                },
              ]}
            />
          </>
        }
      >
        <div className="pp-flow relative overflow-hidden rounded-md" style={{ height: canvasHeight }}>
          {nodes.length === 0 ? (
            <div className="flex h-full items-center justify-center text-body text-fg-subtle">
              项目初始化后将在此显示进度
            </div>
          ) : (
            <>
              <ReactFlow
                nodes={rfNodes}
                edges={rfEdges}
                nodeTypes={nodeTypes}
                fitView
                fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
                minZoom={0.3}
                maxZoom={1.5}
                nodesDraggable={false}
                nodesConnectable={false}
                nodesFocusable={false}
                elementsSelectable={false}
                panOnDrag
                panOnScroll
                zoomOnScroll={false}
                zoomOnPinch
                zoomOnDoubleClick={false}
                proOptions={{ hideAttribution: true }}
              >
                <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="var(--pp-line)" />
              </ReactFlow>
              <FitViewButton />
            </>
          )}
        </div>
      </Panel>

      <Dialog
        open={choiceModalOpen}
        onClose={() => setChoiceModalOpen(false)}
        title="选择下一阶段"
        description="投稿后的结果决定接下来的流程。"
        size="sm"
      >
        <div className="flex flex-col gap-2">
          {choiceOptions.map((phase) => (
            <button
              key={phase}
              type="button"
              onClick={() => {
                setChoiceModalOpen(false);
                void advanceTo(phase);
              }}
              className="pp-btn pp-btn-secondary flex h-10 w-full items-center gap-2.5 rounded-sm border px-3 text-body-lg font-medium"
            >
              <Badge tone={phaseTone[phase]} dot>
                {phaseConfig[phase].label}
              </Badge>
              <ChevronRight className="ml-auto size-4 text-fg-subtle" />
            </button>
          ))}
        </div>
      </Dialog>

      <Dialog
        open={branchModalOpen}
        onClose={() => setBranchModalOpen(false)}
        title="旁生分支"
        description="被拒稿后转投其他会议或期刊，会从当前节点分出一条新路径。"
        size="sm"
        footer={
          <>
            <Button onClick={() => setBranchModalOpen(false)}>取消</Button>
            <Button variant="primary" onClick={handleCreateBranch} disabled={!branchLabel.trim()}>
              创建分支
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="分支名称" required>
            {(id) => (
              <Input
                id={id}
                placeholder="如：转投 CVPR 2025"
                value={branchLabel}
                onChange={(e) => setBranchLabel(e.target.value)}
                autoFocus
              />
            )}
          </Field>
          <Field label="起始阶段">
            {(id) => (
              <Select
                id={id}
                value={branchStartPhase}
                onChange={setBranchStartPhase}
                options={BRANCH_START_PHASES.map((phase) => ({ value: phase, label: phaseConfig[phase].label }))}
              />
            )}
          </Field>
        </div>
      </Dialog>
    </ReactFlowProvider>
  );
}

export const ProgressGraph = memo(ProgressGraphComp);
