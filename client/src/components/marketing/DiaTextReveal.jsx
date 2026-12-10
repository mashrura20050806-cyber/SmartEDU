import gsap from 'gsap';
import { useEffect, useRef, useState } from 'react';

/**
 * A GSAP port of Magic UI's "Dia Text Reveal" (https://magicui.design/docs/components/dia-text-reveal):
 * a horizontal band of color sweeps across the text, revealing a gradient shine, and settles into a
 * solid foreground color behind it as it passes — so the text appears to fill in from left to right
 * with a shimmer leading the edge, rather than just fading or sliding in.
 *
 * The original is a framer-motion component; this reimplements its exact gradient-band math and
 * easing curve, just driven by a GSAP tween of a plain object instead of a MotionValue, per request
 * to build this patch's animation work on GSAP. Credit to the Magic UI team / @chishiyac for the
 * original technique.
 */

const DEFAULT_COLORS = ['#c679c4', '#fa3d1d', '#ffb005', '#e1e1fe', '#0358f7'];
const BAND_HALF = 17;
const SWEEP_START = -BAND_HALF;
const SWEEP_END = 100 + BAND_HALF;

// The same easeInOutCubic shape as the original component, so the sweep accelerates out of the
// start and eases into the finish rather than moving at a constant speed.
const sweepEase = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

function buildGradient(pos, colors, textColor) {
  const bandStart = pos - BAND_HALF;
  const bandEnd = pos + BAND_HALF;
  if (bandStart >= 100) return `linear-gradient(90deg, ${textColor}, ${textColor})`;

  const n = colors.length;
  const parts = [];
  if (bandStart > 0) parts.push(`${textColor} 0%`, `${textColor} ${bandStart.toFixed(2)}%`);
  colors.forEach((color, i) => {
    const pct = n === 1 ? pos : bandStart + (i / (n - 1)) * BAND_HALF * 2;
    parts.push(`${color} ${pct.toFixed(2)}%`);
  });
  if (bandEnd < 100) parts.push(`transparent ${bandEnd.toFixed(2)}%`, 'transparent 100%');
  return `linear-gradient(90deg, ${parts.join(', ')})`;
}

function measureWidths(el, texts) {
  const ghost = el.cloneNode();
  Object.assign(ghost.style, {
    position: 'absolute', visibility: 'hidden', pointerEvents: 'none', width: 'auto', whiteSpace: 'nowrap',
  });
  el.parentElement.appendChild(ghost);
  const widths = texts.map((t) => { ghost.textContent = t; return ghost.getBoundingClientRect().width; });
  ghost.remove();
  return widths;
}

export default function DiaTextReveal({
  text,
  colors = DEFAULT_COLORS,
  textColor = 'var(--foreground, inherit)',
  duration = 1.5,
  delay = 0,
  repeat = false,
  repeatDelay = 0.5,
  startOnView = true,
  once = true,
  className = '',
  fixedWidth = false,
}) {
  const texts = Array.isArray(text) ? text : [text];
  const isMulti = texts.length > 1;

  const spanRef = useRef(null);
  const hasPlayedRef = useRef(false);
  const timerRef = useRef(null);
  const tweenRef = useRef(null);
  const indexRef = useRef(0);
  const optsRef = useRef({ duration, delay, repeat, repeatDelay, texts });
  useEffect(() => { optsRef.current = { duration, delay, repeat, repeatDelay, texts }; });

  const [activeIndex, setActiveIndex] = useState(0);
  const [measuredWidths, setMeasuredWidths] = useState([]);
  const [isInView, setIsInView] = useState(!startOnView);

  // Measure every string up front (only matters when rotating between several) so switching
  // strings can animate width smoothly instead of snapping.
  useEffect(() => {
    const el = spanRef.current;
    if (!el || !isMulti) return;
    setMeasuredWidths(measureWidths(el, texts));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-measure only when the text set actually changes
  }, [Array.isArray(text) ? text.join('\0') : text]);

  useEffect(() => {
    if (!startOnView) return undefined;
    const el = spanRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setIsInView(true); return undefined; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setIsInView(true);
        if (once) observer.disconnect();
      } else if (!once) {
        setIsInView(false);
      }
    }, { threshold: 0.1 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [startOnView, once]);

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return undefined;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      el.style.backgroundImage = buildGradient(SWEEP_END, colors, textColor);
      return undefined;
    }
    if (startOnView && !isInView) return undefined;
    if (once && hasPlayedRef.current) return undefined;
    hasPlayedRef.current = true;

    const state = { pos: SWEEP_START };
    el.style.backgroundImage = buildGradient(state.pos, colors, textColor);

    function play() {
      const opts = optsRef.current;
      state.pos = SWEEP_START;
      tweenRef.current = gsap.to(state, {
        pos: SWEEP_END,
        duration: opts.duration,
        delay: opts.delay,
        ease: sweepEase,
        onUpdate: () => { el.style.backgroundImage = buildGradient(state.pos, colors, textColor); },
        onComplete: () => {
          if (!opts.repeat) return;
          timerRef.current = window.setTimeout(() => {
            const next = (indexRef.current + 1) % opts.texts.length;
            indexRef.current = next;
            setActiveIndex(next);
            play();
          }, opts.repeatDelay * 1000);
        },
      });
    }
    play();

    return () => {
      tweenRef.current?.kill();
      window.clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- colors/textColor are read fresh each tween; only these should restart it
  }, [isInView, startOnView, once]);

  // When rotating between strings, ease the span's width to the new string's width instead of
  // snapping (skipped entirely when there's only one string, or when fixedWidth pins it).
  const fixedW = isMulti && fixedWidth && measuredWidths.length > 0 ? Math.max(...measuredWidths) : undefined;
  const animatedW = isMulti && !fixedWidth ? measuredWidths[activeIndex] : undefined;
  useEffect(() => {
    if (animatedW == null || !spanRef.current) return;
    gsap.to(spanRef.current, { width: animatedW, duration: 0.4, ease: 'power2.out' });
  }, [animatedW]);

  return (
    <span
      ref={spanRef}
      className={`dia-text-reveal ${className}`.trim()}
      style={{
        transform: 'translateY(-2px)',
        color: 'transparent',
        backgroundClip: 'text',
        WebkitBackgroundClip: 'text',
        backgroundSize: '100% 100%',
        ...(isMulti && {
          display: 'inline-block',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          verticalAlign: 'text-bottom',
          ...(fixedW != null && { width: fixedW }),
        }),
      }}
    >
      {texts[activeIndex]}
    </span>
  );
}
