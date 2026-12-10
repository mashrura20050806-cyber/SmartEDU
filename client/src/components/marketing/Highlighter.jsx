import { useEffect, useRef } from 'react';
import { annotate } from 'rough-notation';

/**
 * A port of Magic UI's "Highlighter" (https://magicui.design/docs/components/highlighter): the same
 * `rough-notation` engine and the same props, so words get a hand-drawn underline / highlight / box /
 * circle / strike-through / bracket that draws itself in as if with a pen.
 *
 *   <Highlighter action="underline" color="#ffcf73" strokeWidth={3}>busywork</Highlighter>
 *
 * Differences from the original, all small: it is plain JSX (this app has no TypeScript or shadcn `cn`),
 * `delay` lets a heading finish its own reveal before the pen comes out, a resize redraws the stroke
 * without replaying the animation, and `prefers-reduced-motion` gets the finished stroke instantly.
 */
export default function Highlighter({
  children,
  action = 'highlight',
  color = '#ffd1dc',
  strokeWidth = 1.5,
  animationDuration = 600,
  iterations = 2,
  padding = 2,
  multiline = true,
  delay = 0, // seconds to wait after the element scrolls into view
  startOnView = true,
  className = '',
}) {
  const ref = useRef(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let annotation = null;
    let timer = null;
    let viewObserver = null;
    let resizeObserver = null;
    let drawnWidth = 0;
    let disposed = false;

    function draw(animate) {
      annotation?.remove();
      annotation = annotate(element, {
        type: action, color, strokeWidth, animationDuration, iterations, padding, multiline, animate,
      });
      annotation.show();
      drawnWidth = element.getBoundingClientRect().width;
    }

    function start() {
      timer = window.setTimeout(() => {
        if (disposed) return;
        draw(!reduced);
        // Web fonts or a window resize change the text's box: redraw (without re-animating) so the stroke still fits.
        resizeObserver = new ResizeObserver(() => {
          if (Math.abs(element.getBoundingClientRect().width - drawnWidth) > 0.5) draw(false);
        });
        resizeObserver.observe(element);
        resizeObserver.observe(document.body);
      }, delay * 1000);
    }

    if (startOnView && typeof IntersectionObserver !== 'undefined') {
      viewObserver = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        viewObserver.disconnect();
        start();
      }, { threshold: 0.2 });
      viewObserver.observe(element);
    } else {
      start();
    }

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      viewObserver?.disconnect();
      resizeObserver?.disconnect();
      annotation?.remove();
    };
  }, [action, color, strokeWidth, animationDuration, iterations, padding, multiline, delay, startOnView]);

  return (
    <span ref={ref} className={`highlighter ${className}`.trim()}>
      {children}
    </span>
  );
}
