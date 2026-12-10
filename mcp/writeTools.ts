// The three write tools. Every call passes the same gate, in this order:
//   1. the user has allowed agent writes (Settings > Agent 接入; read from the
//      database on each call, so turning it off takes effect at once),
//   2. this session has made fewer than 20 writes in the last minute,
//   3. the change itself goes through the shared write path: applyRecord for
//      experiments, the progress flow rules for advance_progress.
// Each write is logged with this session's id, so the user can see and undo it.

import { randomUUID } from 'crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { advanceProgress, getAgentConfig, listProgressNodes, withWritable } from '../database/db';
import { applyRecord, ExperimentConflictError } from '../database/records';
import { RECORD_FORMAT_VERSION, RecordError, type AgentRecord, type ExperimentFields } from '../shared/agentRecord';
import { EXPERIMENT_STATUSES } from '../shared/experimentStatus';
import { findCurrentNode, nextPhaseOptions, PHASE_LABELS, ProgressFlowError } from '../shared/progressFlow';
import type { ChangeActor, ProjectPhase } from '../shared/types';
import { experimentDetail, fail, isResult, ok, phase, requireProject } from './format';

export interface WriteContext {
  /** One id per MCP connection; "undo this session" undoes everything it wrote. */
  sessionId: string;
  maxWritesPerMinute: number;
  now: () => number;
}

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;

/** Outcomes only a person may record. */
const DECISION_PHASES: ReadonlySet<ProjectPhase> = new Set(['accepted', 'rejected']);

const EXPERIMENT_TYPES = ['comparison', 'ablation', 'sensitivity', 'other'] as const;

const cell = z.union([z.number(), z.string()]);
const methodRow = z.object({
  name: z.string().describe('Method or row name, e.g. "Ours" or "w/o attention"'),
  values: z.array(cell).describe('One value per metric, in metric_names order'),
});
const resultsTable = z
  .object({
    metric_names: z.array(z.string()).min(1).describe('Column names, e.g. ["Acc", "F1"]'),
    methods: z.array(methodRow).min(1),
  })
  .describe('Results as a methods × metrics table');

const fieldShape = {
  dataset: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  hyperparameters: z.record(z.string(), z.unknown()).nullable().optional().describe('e.g. {"lr": 0.001, "epochs": 50}'),
  notes: z.string().nullable().optional(),
  status: z.enum(EXPERIMENT_STATUSES as unknown as [string, ...string[]]).optional(),
  request_id: z
    .string()
    .max(200)
    .optional()
    .describe('Optional. Use a fresh UUID per intended change; a retry with the same request_id is applied once.'),
};

function phaseFromInput(input: string): ProjectPhase | null {
  const s = input.trim();
  const entries = Object.entries(PHASE_LABELS) as [ProjectPhase, string][];
  const hit = entries.find(([id, label]) => id === s.toLowerCase() || label === s);
  return hit ? hit[0] : null;
}

function allPhases(): string {
  return (Object.entries(PHASE_LABELS) as [ProjectPhase, string][]).map(([id, l]) => `${id}（${l}）`).join('、');
}

function toFields(args: Record<string, unknown>): ExperimentFields {
  const out: Record<string, unknown> = {};
  for (const key of ['name', 'experiment_type', 'dataset', 'model', 'hyperparameters', 'notes', 'status', 'results']) {
    if (args[key] !== undefined) out[key] = args[key];
  }
  return out as ExperimentFields;
}

function errorResult(e: unknown): CallToolResult {
  if (e instanceof ExperimentConflictError) {
    return {
      isError: true,
      content: [
        { type: 'text', text: e.message },
        { type: 'text', text: JSON.stringify({ current: experimentDetail(e.current) }) },
      ],
    };
  }
  if (e instanceof RecordError || e instanceof ProgressFlowError) return fail(e.message);
  const code = (e as { code?: string }).code;
  if (code === 'SQLITE_BUSY') return fail('PaperPilot 的数据库正忙，请过几秒重试。');
  return fail(`写入失败：${e instanceof Error ? e.message : String(e)}`);
}

export interface WriteGate {
  ctx: WriteContext;
  /** The gate every write passes; fn runs on a writable connection. */
  guarded: (fn: () => CallToolResult) => CallToolResult;
  clientName: () => string;
}

/** One gate per connection, shared by every write tool (one rate limit). */
export function createWriteGate(server: McpServer, partial: Partial<WriteContext> = {}): WriteGate {
  const ctx: WriteContext = {
    sessionId: partial.sessionId ?? randomUUID(),
    maxWritesPerMinute: partial.maxWritesPerMinute ?? 20,
    now: partial.now ?? Date.now,
  };
  const recent: number[] = [];

  const clientName = (): string => server.server.getClientVersion()?.name ?? 'agent';

  const guarded = (fn: () => CallToolResult): CallToolResult => {
    if (!getAgentConfig().allow_writes) {
      return fail(
        'PaperPilot 现在不允许 agent 写入（默认关闭）。请告诉用户：在 PaperPilot「设置 → Agent 接入」里打开「允许 agent 写入」，然后再重试。读取工具不受影响。',
      );
    }
    const t = ctx.now();
    while (recent.length && t - recent[0] >= 60_000) recent.shift();
    if (recent.length >= ctx.maxWritesPerMinute) {
      const wait = Math.ceil((60_000 - (t - recent[0])) / 1000);
      return fail(
        `写入太频繁：每个会话每分钟最多 ${ctx.maxWritesPerMinute} 次。请把改动合并成更少的调用（例如一次追加多行结果），或 ${wait} 秒后再试。`,
      );
    }
    recent.push(t);
    try {
      return withWritable(fn);
    } catch (e) {
      return errorResult(e);
    }
  };
  return { ctx, guarded, clientName };
}

export function registerWriteTools(server: McpServer, gate: WriteGate): void {
  const { ctx, guarded, clientName } = gate;

  const source = (tool: string): AgentRecord['source'] => ({
    host: null,
    client: clientName(),
    session_id: ctx.sessionId,
    tool,
  });

  server.registerTool(
    'create_experiment',
    {
      title: '新建实验',
      description:
        'Record a new experiment in a project, optionally with its results table. Returns the ' +
        'experiment with its id and updated_at. The user sees it marked as added by you and can undo it.',
      inputSchema: {
        project_id: z.string().describe('Project ID from list_projects'),
        name: z.string().min(1).max(200),
        experiment_type: z.enum(EXPERIMENT_TYPES),
        results: resultsTable.optional(),
        ...fieldShape,
      },
      annotations: WRITE,
    },
    async (args) =>
      guarded(() => {
        const result = applyRecord({
          format_version: RECORD_FORMAT_VERSION,
          record_id: args.request_id ? `req:${args.request_id}` : randomUUID(),
          op: 'create_experiment',
          project_id: args.project_id,
          experiment_id: randomUUID(),
          source: source('create_experiment'),
          payload: toFields(args),
        });
        return ok({
          status: result.status === 'duplicate' ? 'already_created' : 'created',
          experiment: experimentDetail(result.experiment),
        });
      }),
  );

  server.registerTool(
    'update_experiment',
    {
      title: '更新实验',
      description:
        'Change some fields of an experiment, and/or append method rows to its results table. ' +
        'Only the fields you pass change. When changing fields, pass expected_updated_at = the ' +
        'updated_at you last read (get_experiment); if the experiment changed since, nothing is ' +
        'written and you get the current version. append_results alone needs no expected_updated_at: ' +
        'it never changes existing rows, and its values must follow the table\'s metric_names order.',
      inputSchema: {
        experiment_id: z.string().describe('Experiment ID from list_experiments'),
        expected_updated_at: z.string().optional().describe('updated_at from your last read of this experiment'),
        name: z.string().min(1).max(200).optional(),
        experiment_type: z.enum(EXPERIMENT_TYPES).optional(),
        results: resultsTable.nullable().optional().describe('Replaces the whole results table; null clears it'),
        append_results: z
          .object({
            metric_names: z
              .array(z.string())
              .optional()
              .describe('Only needed when the experiment has no results table yet'),
            methods: z.array(methodRow).min(1),
          })
          .optional(),
        ...fieldShape,
      },
      annotations: WRITE,
    },
    async (args) =>
      guarded(() => {
        const fields = toFields(args);
        const result = applyRecord({
          format_version: RECORD_FORMAT_VERSION,
          record_id: args.request_id ? `req:${args.request_id}` : randomUUID(),
          op: 'update_experiment',
          experiment_id: args.experiment_id,
          base_updated_at: args.expected_updated_at ?? null,
          source: source('update_experiment'),
          payload: {
            ...(Object.keys(fields).length > 0 ? { fields } : {}),
            ...(args.append_results ? { append_results: args.append_results } : {}),
          },
        });
        return ok({
          status: result.status === 'duplicate' ? 'already_applied' : 'updated',
          experiment: experimentDetail(result.experiment),
        });
      }),
  );

  server.registerTool(
    'advance_progress',
    {
      title: '推进投稿进度',
      description:
        "Move a project's progress to its next phase, exactly as PaperPilot's own advance button " +
        'would. get_project_overview lists the allowed targets (can_advance_to). Phases are accepted ' +
        'by id or Chinese label. Accepted and rejected are decisions only the user records; going ' +
        'back and resubmission branches are also left to the user.',
      inputSchema: {
        project_id: z.string().describe('Project ID from list_projects'),
        to_phase: z.string().describe('Target phase, e.g. "writing" or "撰写"'),
        expected_current_phase: z
          .string()
          .optional()
          .describe('The phase you believe the project is in; refused if it has moved since'),
      },
      annotations: WRITE,
    },
    async ({ project_id, to_phase, expected_current_phase }) =>
      guarded(() => {
        const project = requireProject(project_id);
        if (isResult(project)) return project;
        const target = phaseFromInput(to_phase);
        if (!target) return fail(`不认识的阶段「${to_phase}」。可用的阶段：${allPhases()}`);
        if (DECISION_PHASES.has(target)) {
          return fail(`“${PHASE_LABELS[target]}”是投稿结论，只能由用户在 PaperPilot 里标记。你可以告诉用户结果，请他确认。`);
        }
        const current = findCurrentNode(listProgressNodes(project.id));
        if (expected_current_phase !== undefined) {
          const expected = phaseFromInput(expected_current_phase);
          if (!expected) return fail(`不认识的阶段「${expected_current_phase}」。可用的阶段：${allPhases()}`);
          if (current?.phase !== expected) {
            const now = current ? PHASE_LABELS[current.phase] : '流程已结束';
            return fail(`项目现在的阶段是“${now}”，不是你以为的“${PHASE_LABELS[expected]}”。请先调用 get_project_overview 看最新进度。`);
          }
        }
        const actor: ChangeActor = { kind: 'agent', name: clientName(), session_id: ctx.sessionId, tool: 'advance_progress' };
        const result = advanceProgress(project.id, target, actor);
        const next = findCurrentNode(result.nodes);
        return ok({
          status: 'advanced',
          current_phase: phase(result.project.phase),
          can_advance_to: next ? nextPhaseOptions(next.phase).map(phase) : [],
        });
      }),
  );
}
