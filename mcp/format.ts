// What MCP tools send back: result helpers and the shapes agents see.

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { getProject } from '../database/db';
import { PHASE_LABELS } from '../shared/progressFlow';
import { EXPERIMENT_STATUS_LABELS } from '../shared/experimentStatus';
import type { Email, Experiment, ProgressNode, Project, ProjectPhase } from '../shared/types';

// ─── Result helpers ───

export function ok(data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data) }] };
}

/** A tool error the agent can act on: what went wrong and what to do instead. */
export function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

export function phase(p: ProjectPhase): { id: ProjectPhase; label: string } {
  return { id: p, label: PHASE_LABELS[p] ?? p };
}

export function requireProject(projectId: string): Project | CallToolResult {
  const project = getProject(projectId);
  if (!project) return fail(`没有 ID 为 ${projectId} 的项目。先调用 list_projects 查看可用的项目 ID。`);
  return project;
}

export function isResult(v: unknown): v is CallToolResult {
  return typeof v === 'object' && v !== null && 'content' in v;
}

// ─── Shapes returned to agents ───

export function projectSummary(p: Project) {
  return {
    id: p.id,
    title: p.title,
    target_venue: p.target_venue,
    tags: p.tags,
    phase: phase(p.phase),
    updated_at: p.updated_at,
  };
}

/**
 * Results as one shape: a methods × metrics table, or for older records the
 * key/value pairs they were saved as.
 */
export function normalizeResults(metrics: Record<string, unknown> | null) {
  if (!metrics) return null;
  const m = metrics as { metric_names?: unknown; methods?: unknown };
  if (Array.isArray(m.metric_names) && Array.isArray(m.methods)) {
    return {
      format: 'table' as const,
      metric_names: m.metric_names.map(String),
      methods: (m.methods as { name?: unknown; values?: unknown }[]).map((row) => ({
        name: String(row?.name ?? ''),
        values: Array.isArray(row?.values) ? row.values.map(String) : [],
      })),
    };
  }
  return { format: 'key_value' as const, values: metrics };
}

export function experimentSummary(e: Experiment) {
  const results = normalizeResults(e.metrics);
  return {
    id: e.id,
    name: e.name,
    type: e.experiment_type,
    dataset: e.dataset,
    model: e.model,
    status: { id: e.status, label: EXPERIMENT_STATUS_LABELS[e.status] },
    result_rows: results?.format === 'table' ? results.methods.length : 0,
    created_at: e.created_at,
    updated_at: e.updated_at,
  };
}

export function experimentDetail(e: Experiment) {
  return {
    ...experimentSummary(e),
    project_id: e.project_id,
    hyperparameters: e.hyperparameters,
    results: normalizeResults(e.metrics),
    notes: e.notes,
  };
}

export function progressNode(n: ProgressNode) {
  return {
    id: n.id,
    phase: phase(n.phase),
    label: n.label,
    status: n.status,
    branch_of: n.parent_branch_id,
    updated_at: n.updated_at,
  };
}

export function emailSummary(e: Email) {
  return {
    id: e.id,
    subject: e.subject,
    sender: e.sender,
    received_at: e.received_at,
    type: e.email_type,
    summary: e.ai_summary,
    important: Boolean(e.is_important),
  };
}
