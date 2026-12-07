// Motion system. Every animated value in the app comes from here or from the
// CSS duration/easing variables (--pp-duration-*, --pp-ease-*), which share
// the same numbers (src/theme/tokens.ts).
//
// Principles
//  - Content moves, chrome does not: the title bar and sidebar stay still;
//    only the area that changed animates.
//  - Enter = fade + a short 6px rise, decelerating. Exit = a quicker fade.
//  - No overshoot, no bounce, no looping decoration. Motion explains a change;
//    it never performs.
//  - Lists stagger briefly (30ms) and only the first few items, so long lists
//    never feel slow.
//  - prefers-reduced-motion collapses everything to opacity only.

import { useReducedMotion } from 'motion/react';
import { DURATION_MS, EASE } from '@renderer/theme/tokens';

const s = (ms: number): number => ms / 1000;

export const EASING = {
  out: EASE.out,
  in: EASE.in,
  inOut: EASE.inOut,
  // Legacy names — same curves.
  soft: EASE.out,
  exit: EASE.in,
  easeOut: EASE.out,
  toast: EASE.out,
};

export const DURATION = {
  instant: s(DURATION_MS.instant),
  fast: s(DURATION_MS.fast),
  normal: s(DURATION_MS.base),
  slow: s(DURATION_MS.slow),
  entrance: s(DURATION_MS.slow),
};

const enter = { duration: DURATION.normal, ease: EASING.out };
const leave = { duration: DURATION.instant, ease: EASING.in };

export const TRANSITIONS = {
  enter,
  leave,
  move: { duration: DURATION.normal, ease: EASING.out },
  cardHover: { duration: DURATION.fast, ease: EASING.out },
  modalEnter: enter,
  modalExit: leave,
  listEnter: enter,
  buttonPress: { duration: DURATION.instant, ease: EASING.out },
  sidebar: { duration: DURATION.normal, ease: EASING.out },
  pageEnter: enter,
};

const STAGGER_STEP = 0.03;
const STAGGER_MAX_ITEMS = 8;

/** Delay for the i-th item of a list; items past the cap appear together. */
export function staggerDelay(i: number): number {
  return Math.min(i, STAGGER_MAX_ITEMS) * STAGGER_STEP;
}

export const fadeVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: enter },
  exit: { opacity: 0, transition: leave },
};

/** Page / content region entering. */
export const pageVariants = {
  hidden: { opacity: 0, y: 6 },
  visible: { opacity: 1, y: 0, transition: enter },
  exit: { opacity: 0, transition: leave },
};

export const listItemVariants = {
  hidden: { opacity: 0, y: 6 },
  visible: (i: number = 0) => ({
    opacity: 1,
    y: 0,
    transition: { ...enter, delay: staggerDelay(i) },
  }),
  exit: { opacity: 0, transition: leave },
};

/** Chrome is static: these exist so older call sites keep working. */
export const headerVariants = fadeVariants;
export const sidebarVariants = fadeVariants;

export const modalVariants = {
  hidden: { opacity: 0, y: 8, scale: 0.98 },
  visible: { opacity: 1, y: 0, scale: 1, transition: enter },
  exit: { opacity: 0, transition: leave },
};

/** Dashboard main pane mounts one frame after the shell. */
export const DASHBOARD_MAIN_ENTER_DELAY_MS = 16;

/**
 * Card hover is handled in CSS (ring + shadow change, no lift), so motion
 * props are intentionally empty. Kept for call sites not yet migrated.
 */
export function cardHoverPropsFor(_isDark?: boolean): Record<string, never> {
  return {};
}
export const cardHoverProps = {};

type NodeStatus = 'pending' | 'in_progress' | 'done' | 'skipped';

/** Progress-node colours, as CSS variables so they follow the theme. */
export const dotColors: Record<NodeStatus, string> = {
  pending: 'var(--pp-fill)',
  in_progress: 'var(--pp-accent)',
  done: 'var(--pp-success)',
  skipped: 'var(--pp-text-subtle)',
};

export function dotColorsFor(_isDark?: boolean): Record<NodeStatus, string> {
  return dotColors;
}

/** Only the current step breathes; everything else is still. */
export const breathingDotAnimation = {
  pending: { scale: 1, opacity: 1 },
  in_progress: {
    opacity: [1, 0.55, 1],
    transition: { duration: 2.4, repeat: Infinity, ease: 'easeInOut' as const },
  },
  done: { scale: 1, opacity: 1 },
  skipped: { scale: 1, opacity: 0.6 },
};

export function useSafeMotion(): { transition: { duration: number }; animate: { opacity: number }; initial: { opacity: number } } | null {
  const shouldReduceMotion = useReducedMotion();
  if (shouldReduceMotion) {
    return { transition: { duration: 0 }, animate: { opacity: 1 }, initial: { opacity: 0 } };
  }
  return null;
}
