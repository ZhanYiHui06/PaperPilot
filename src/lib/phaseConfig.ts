import type { ProjectPhase } from '@shared/types';
import type { Tone } from '@renderer/ui';

interface PhaseMeta {
  label: string;
}

export const phaseConfig: Record<ProjectPhase, PhaseMeta> = {
  ideation: { label: '选题' },
  coding: { label: '编码' },
  experiment: { label: '实验' },
  writing: { label: '撰写' },
  pending_submit: { label: '待投稿' },
  submitted: { label: '已投稿' },
  rejected: { label: '被拒稿' },
  pending_revise: { label: '待返修' },
  revised: { label: '已返修' },
  accepted: { label: '已录用' },
};

// Restrained status tones: grey while shaping the idea,
// blue-grey while building, amber while out with reviewers, then the
// outcome.
export const phaseTone: Record<ProjectPhase, Tone> = {
  ideation: 'neutral',
  coding: 'info',
  experiment: 'info',
  writing: 'info',
  pending_submit: 'warning',
  submitted: 'warning',
  pending_revise: 'warning',
  revised: 'warning',
  rejected: 'danger',
  accepted: 'success',
};

// Core path phases — pre-created when a project is initialised.
// Post-submission phases (rejected, pending_revise, revised, accepted) are
// created dynamically by user actions, not pre-seeded.
export const CORE_PHASE_ORDER: ProjectPhase[] = [
  'ideation',
  'coding',
  'experiment',
  'writing',
  'pending_submit',
  'submitted',
];

// Legacy export — some code may still reference this. Maps to core path only.
export const PHASE_ORDER = CORE_PHASE_ORDER;

// Phases that represent a terminal state (no further "下一阶段").
export const TERMINAL_PHASES: Set<ProjectPhase> = new Set(['accepted', 'rejected']);

// Phases from which a 旁生分支 (resubmission branch) can be created.
export const BRANCHABLE_PHASES: Set<ProjectPhase> = new Set(['rejected']);

// Given the current phase, return the set of possible next phases the user
// can transition to. Returns an empty array for terminal or unknown phases.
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
    // Terminal phases — no next
    default:               return [];
  }
}
