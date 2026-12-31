import type { Transition } from 'motion/react';

/**
 * Unified VaultMed Motion Tokens (Mode B)
 * All UI choreography uses these shared durations, curves, and springs.
 * Body copy and medical values are never animated.
 */

export const MOTION_DURATION = {
  fast: 0.12,
  base: 0.2,
  slow: 0.3,
} as const;

export const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const TRANSITION_EASE_OUT: Transition = {
  duration: MOTION_DURATION.base,
  ease: EASE_OUT,
};

export const TRANSITION_FAST: Transition = {
  duration: MOTION_DURATION.fast,
  ease: EASE_OUT,
};

export const SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 36,
  mass: 0.9,
};

export const SPRING_SHEET: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 34,
  mass: 0.95,
};

export const FADE_SLIDE_UP = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 4 },
  transition: TRANSITION_EASE_OUT,
};

export const MODAL_POP = {
  initial: { opacity: 0, scale: 0.96, y: 8 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.97, y: 6 },
  transition: SPRING_SNAPPY,
};

export const SHEET_SLIDE_UP = {
  initial: { opacity: 0, y: 36 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 28 },
  transition: SPRING_SHEET,
};
