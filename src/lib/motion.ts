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
