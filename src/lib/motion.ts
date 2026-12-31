import type { Transition, Variants } from 'motion/react';

/**
 * Unified VaultMed Motion Tokens (Mode B)
 * Crisp, GPU-composited (`transform` & `opacity` only) motion choreography.
 * Body prose and medical lab numbers are never animated.
 * Global reduced-motion is enforced via <MotionConfig reducedMotion="user">.
 */

export const MOTION_DURATION = {
  fast: 0.14,
  base: 0.22,
  slow: 0.32,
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
  mass: 0.85,
};

export const SPRING_TAB: Transition = {
  type: 'spring',
  stiffness: 520,
  damping: 38,
  mass: 0.72,
};

export const SPRING_SHEET: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 34,
  mass: 0.95,
};

export const SPRING_PRESS = {
  whileTap: { scale: 0.96 },
  transition: SPRING_SNAPPY,
} as const;

export const SPRING_ICON_PRESS = {
  whileTap: { scale: 0.9 },
  transition: SPRING_SNAPPY,
} as const;

export const PAGE_TRANSITION = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
  transition: { duration: 0.2, ease: EASE_OUT },
};

export const FADE_SLIDE_UP = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 6 },
  transition: TRANSITION_EASE_OUT,
};

export const PANEL_EXPAND = {
  initial: { opacity: 0, y: -6, scale: 0.99 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: -4, scale: 0.99 },
  transition: { duration: 0.18, ease: EASE_OUT },
};

export const BUBBLE_IN = {
  initial: { opacity: 0, y: 12, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1 },
  transition: SPRING_SNAPPY,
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

export const PREVIEW_SLIDE_IN = {
  initial: { opacity: 0, x: 20 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: 16 },
  transition: SPRING_SNAPPY,
};

export const STAGGER_LIST: Variants = {
  hidden: {},
  show: {
    transition: {
      staggerChildren: 0.032,
      delayChildren: 0.02,
    },
  },
};

export const STAGGER_ITEM: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.22, ease: EASE_OUT },
  },
};
