/**
 * Shared motion language for the app. One place to tune "how SmartEDU moves" so every
 * screen feels like it belongs to the same product instead of a pile of one-off tweens.
 *
 * The curves mirror the hand-authored `--ease` token already used for the CSS pop-in/fade-in
 * keyframes (see styles/theme.css) so framer-motion and plain-CSS animations settle the same way.
 */

/** Confident deceleration into rest — used for anything entering the screen. */
export const EASE_IN = [0.22, 0.8, 0.24, 1];
/** Quicker, slightly sharper acceleration out — used for anything leaving the screen. */
export const EASE_OUT = [0.4, 0, 0.68, 0.06];

export const DURATION = { fast: 0.16, base: 0.26, slow: 0.42 };

/** A tactile, slightly underdamped spring for things people press or drag. */
export const springTap = { type: 'spring', stiffness: 520, damping: 32, mass: 0.7 };
/** A calmer spring for layout/position changes (sliding nav pill, shared layout ids). */
export const springGlide = { type: 'spring', stiffness: 380, damping: 34, mass: 0.8 };

/** Route-level transition: a soft lift-and-settle with a whisper of blur, like focus pulling in. */
export const pageVariants = {
  initial: { opacity: 0, y: 10, filter: 'blur(4px)' },
  animate: {
    opacity: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: { duration: DURATION.slow, ease: EASE_IN, filter: { duration: DURATION.base } },
    // A filter of any kind (even blur(0px)) makes the element the containing block for position:fixed
    // descendants such as modals, so clear it once the animation has finished.
    transitionEnd: { filter: 'none' },
  },
  exit: {
    opacity: 0,
    y: -6,
    filter: 'blur(3px)',
    transition: { duration: DURATION.fast, ease: EASE_OUT },
  },
};

/** Backdrop for scrims (modal, command palette). */
export const scrimVariants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: DURATION.base, ease: EASE_IN } },
  exit: { opacity: 0, transition: { duration: DURATION.fast, ease: EASE_OUT } },
};

/** Panel riding in on top of a scrim (modal body, command palette body). */
export const panelVariants = {
  initial: { opacity: 0, y: 10, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: DURATION.base, ease: EASE_IN } },
  exit: { opacity: 0, y: 6, scale: 0.98, transition: { duration: DURATION.fast, ease: EASE_OUT } },
};

/** Toasts slide in from the edge they stack at and drop out just as quickly. */
export const toastVariants = {
  initial: { opacity: 0, y: 14, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { duration: DURATION.base, ease: EASE_IN } },
  exit: { opacity: 0, x: 24, transition: { duration: DURATION.fast, ease: EASE_OUT } },
};

/** Stagger a list of children in gently — small amount, so it reads as polish, not a show. */
export const staggerContainer = (stagger = 0.045) => ({
  animate: { transition: { staggerChildren: stagger } },
});
export const staggerItem = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: DURATION.base, ease: EASE_IN } },
};
