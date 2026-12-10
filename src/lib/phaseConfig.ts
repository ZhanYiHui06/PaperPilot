import type { ProjectPhase } from '@shared/types';
import type { Tone } from '@renderer/ui';
import { PHASE_LABELS } from '@shared/progressFlow';

interface PhaseMeta {
  label: string;
}

export const phaseConfig = Object.fromEntries(
  Object.entries(PHASE_LABELS).map(([phase, label]) => [phase, { label }]),
) as Record<ProjectPhase, PhaseMeta>;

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

// Flow rules are shared with the main process, which applies them.
export {
  CORE_PHASE_ORDER,
  TERMINAL_PHASES,
  BRANCHABLE_PHASES,
  nextPhaseOptions,
} from '@shared/progressFlow';

// Legacy export — some code may still reference this. Maps to core path only.
export { CORE_PHASE_ORDER as PHASE_ORDER } from '@shared/progressFlow';
