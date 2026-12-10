import { useEffect, useRef } from 'react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

const MAX_BLUR_PX = 2;
const VELOCITY_TO_BLUR = 0.05; // px of blur per (px/frame at 60fps) of scroll velocity
const BLUR_OFF_BELOW_PX = 0.08;

/**
 * Inertial smooth scrolling for the whole app, with a subtle velocity-based motion blur.
 *
 * Every scrollbar gets it, not just the page's: `allowNestedScroll: 'smooth'` tells Lenis to adopt any
 * scrollable element (sidebar nav, notification list, command palette, tables, chat threads, modals, and
 * anything added later) with the same easing the first time it is scrolled. Nothing needs to be tagged,
 * and at the end of an inner scroller the gesture hands off to the page like it does natively.
 *
 * The blur is drawn by a fixed, click-through "veil" using `backdrop-filter`, not a `filter` on the page.
 * A real `filter` (even `blur(0px)`) turns its element into the containing block for every `position: fixed`
 * descendant, which breaks modals, and keeping `will-change: filter` on it permanently makes text soft even
 * at rest. The veil does neither: it only exists while the page is actually moving, and it eases in and out
 * so the blur reads as momentum rather than a flicker.
 *
 * Bows out entirely for people who've asked their OS for reduced motion.
 */
export default function SmoothScroll({ children }) {
  const veilRef = useRef(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;

    const veil = veilRef.current;
    const lenis = new Lenis({
      duration: 1.05,
      easing: (t) => 1 - Math.pow(1 - t, 3), // ease-out cubic: matches the app's "settle, don't bounce" feel
      smoothWheel: true,
      allowNestedScroll: 'smooth',
      // Read the live scroll size instead of caching it: inner lists grow and shrink (notifications arriving,
      // tables paging) without their first child resizing, which is all Lenis would otherwise watch.
      naiveDimensions: true,
    });

    let targetBlur = 0;
    let currentBlur = 0;
    let appliedBlur = 0;
    let lastTime = 0;
    let rafId = 0;

    let rawVelocity = 0; // px per frame, as Lenis reports it
    lenis.on('scroll', ({ velocity }) => { rawVelocity = velocity; });

    function paint(blur) {
      const value = blur > BLUR_OFF_BELOW_PX ? `blur(${blur.toFixed(2)}px)` : '';
      veil.style.backdropFilter = value;
      veil.style.webkitBackdropFilter = value;
      appliedBlur = blur;
    }

    function frame(time) {
      lenis.raf(time);
      const dt = lastTime ? Math.min(time - lastTime, 64) : 16.7;
      lastTime = time;
      // Velocity arrives per frame, so scale to a 60fps equivalent: a 120Hz display shouldn't blur half as much.
      targetBlur = lenis.isScrolling ? Math.min(Math.abs(rawVelocity) * (16.7 / dt) * VELOCITY_TO_BLUR, MAX_BLUR_PX) : 0;
      // Ease toward the target (quicker on the way in than out), frame-rate independent.
      const rate = 1 - Math.pow(1 - (targetBlur > currentBlur ? 0.32 : 0.16), dt / 16.7);
      currentBlur += (targetBlur - currentBlur) * rate;
      if (currentBlur < 0.01) currentBlur = 0;
      if (currentBlur !== appliedBlur && (currentBlur > BLUR_OFF_BELOW_PX || appliedBlur > BLUR_OFF_BELOW_PX)) paint(currentBlur);
      rafId = requestAnimationFrame(frame);
    }
    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
      paint(0);
    };
  }, []);

  return (
    <>
      {children}
      <div ref={veilRef} className="scroll-blur-veil" aria-hidden="true" />
    </>
  );
}
