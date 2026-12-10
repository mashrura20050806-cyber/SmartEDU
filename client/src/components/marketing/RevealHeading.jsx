import { Children, cloneElement, useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';

// The shape of the diagonal "wipe": a sheared parallelogram collapsed to a sliver (hidden) that
// grows out to a sheared-but-full rectangle (revealed). The shear is what makes it a *diagonal*
// reveal rather than a plain left-to-right one.
const HIDDEN_CLIP = 'polygon(0% 0%, 0% 0%, -15% 100%, -15% 100%)';
const VISIBLE_CLIP = 'polygon(0% 0%, 100% 0%, 85% 100%, 0% 100%)';

/**
 * A heading whose lines wipe in diagonally (GSAP clip-path reveal), followed by a highlighter-pen
 * sweep behind any <Highlight> word inside it. Wrap each visual line in its own child element —
 * RevealHeading tags each one for the timeline; it doesn't split text itself.
 *
 *   <RevealHeading>
 *     <span>Run your school,</span>
 *     <span>not the <Highlight>busywork</Highlight>.</span>
 *   </RevealHeading>
 *
 * Falls back to showing everything fully visible, instantly, for prefers-reduced-motion.
 */
export default function RevealHeading({ as: Tag = 'h1', className = '', children, ...rest }) {
  const rootRef = useRef(null);

  // useLayoutEffect, not useEffect: this has to hide the lines before the browser's first paint
  // of this mount, or there's a one-frame flash of the fully-visible heading before GSAP snaps it
  // invisible and wipes it back in — which reads as "the animation didn't play".
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;

    const context = gsap.context(() => {
      const lines = root.querySelectorAll(':scope > .reveal-line');
      const marks = root.querySelectorAll('.mark-fill');

      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.set(lines, { clipPath: 'none', opacity: 1 });
        gsap.set(marks, { scaleX: 1 });
        return;
      }

      gsap.set(lines, { clipPath: HIDDEN_CLIP, opacity: 0 });
      gsap.set(marks, { scaleX: 0 });

      gsap.timeline({ delay: 0.15 })
        .to(lines, {
          clipPath: VISIBLE_CLIP, opacity: 1, duration: 0.9, ease: 'power4.out', stagger: 0.14,
        })
        .to(marks, {
          scaleX: 1, duration: 0.45, ease: 'power2.out', stagger: 0.08,
        }, '-=0.25');
    }, root);

    return () => context.revert();
  }, []);

  const lines = Children.map(children, (child, index) => {
    if (child === null || child === undefined || typeof child === 'string') return child;
    const existingClassName = child.props?.className ? `${child.props.className} ` : '';
    return cloneElement(child, { key: child.key ?? index, className: `${existingClassName}reveal-line` });
  });

  return (
    <Tag className={`reveal-heading ${className}`.trim()} ref={rootRef} {...rest}>
      {lines}
    </Tag>
  );
}

/** A word/phrase that gets a highlighter-pen sweep behind it once the heading has revealed. */
export function Highlight({ children }) {
  return (
    <span className="reveal-highlight">
      <span className="mark-fill" aria-hidden="true" />
      <span className="mark-text">{children}</span>
    </span>
  );
}
