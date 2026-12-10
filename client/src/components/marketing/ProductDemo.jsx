import gsap from 'gsap';
import { CalendarCheck2, ClipboardList, Search } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

// What the little self-playing demo "searches" for, and which result row it lands on each time.
// Kept short and school-specific on purpose, so it reads as "this is what SmartEDU actually does"
// rather than generic landing-page filler.
const SCENES = [
  { query: 'attendance this week', rowIndex: 0 },
  { query: 'class 8B term marks', rowIndex: 1 },
  { query: 'send a notice to parents', rowIndex: 0 },
];
const RESULTS = [
  { icon: CalendarCheck2, label: 'Attendance', hint: 'Class 8 · Section B' },
  { icon: ClipboardList, label: 'Term marks', hint: 'Mathematics · Mid-term' },
];

const CURSOR_SIZE = 18;
// Motion blur is strongest along the axis the pointer is travelling: px of blur per (px/second) of speed on
// that axis, capped so a long glide smears the arrow without dissolving it.
const BLUR_PER_SPEED = 1 / 95;
const MAX_BLUR_PX = 5.5;
const BLUR_SMOOTHING = 0.5; // how quickly the blur follows speed each frame (1 = instantly)
const wait = (ms, timeouts) => new Promise((resolve) => { timeouts.push(setTimeout(resolve, ms)); });

function targetFor(el, cardEl) {
  if (!el || !cardEl) return { x: 0, y: 0 };
  const r = el.getBoundingClientRect();
  const c = cardEl.getBoundingClientRect();
  return { x: r.left - c.left + 14, y: r.top - c.top + r.height / 2 - CURSOR_SIZE / 2 };
}

/**
 * A small, self-playing "product demo": a simulated pointer glides over a mocked search card,
 * clicks in, and types out a few realistic queries — the kind of looping hero animation SaaS
 * landing pages use to show a product in motion rather than describe it.
 *
 * The cursor's glide is GSAP's `quickTo` (its purpose-built utility for exactly this: buttery,
 * frequently-retargeted interpolation of one property, like a pointer that keeps getting a new
 * destination mid-flight). The motion blur rides on top of that: a `gsap.ticker` loop reads the
 * cursor's *actual* current position each frame, works out its speed along each axis, and writes a
 * directional SVG blur straight to the DOM — so the smear always follows the real motion, in the
 * direction of travel, never a canned keyframe. Falls back to a static, non-animated version for `prefers-reduced-motion`.
 */
export default function ProductDemo() {
  const prefersReduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cardRef = useRef(null);
  const fieldRef = useRef(null);
  const rowRefs = useRef([]);
  const cursorRef = useRef(null);
  const rippleRef = useRef(null);
  const blurNodeRef = useRef(null);
  const blurId = `demo-motion-blur-${useId().replace(/:/g, '')}`;
  const [typed, setTyped] = useState('');
  const [activeRow, setActiveRow] = useState(null);
  // true for the brief crossfade between one query and the next, instead of the old hard backspace
  // (which read as a jump-cut rather than a transition). See clearText() below.
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (prefersReduced) return undefined; // the JSX below renders a static fallback instead

    let cancelled = false;
    const timeouts = [];
    const sceneIndexRef = { current: 0 };
    const hold = (ms) => wait(ms, timeouts);

    const cursorEl = cursorRef.current;
    const xTo = gsap.quickTo(cursorEl, 'x', { duration: 0.6, ease: 'power3.out' });
    const yTo = gsap.quickTo(cursorEl, 'y', { duration: 0.6, ease: 'power3.out' });
    gsap.set(cursorEl, { x: -40, y: 10 });

    // Directional motion blur from the cursor's own real velocity. Each tick samples where GSAP has actually
    // put the cursor, derives its speed along x and along y, and feeds those to an SVG feGaussianBlur as an
    // anisotropic stdDeviation ("x y"): a pointer gliding sideways smears sideways, not into an out-of-focus
    // blob. (The previous version used one isotropic CSS blur(), which both looked like defocus and was too
    // weak to notice, and its inline `filter` also wiped out the cursor's drop-shadow after the first frame.)
    const blurNode = blurNodeRef.current;
    let lastX = -40;
    let lastY = 10;
    let lastTime = performance.now();
    let blurX = 0;
    let blurY = 0;
    function onTick() {
      const now = performance.now();
      const dt = Math.max(now - lastTime, 1) / 1000;
      const x = gsap.getProperty(cursorEl, 'x');
      const y = gsap.getProperty(cursorEl, 'y');
      const targetX = Math.min((Math.abs(x - lastX) / dt) * BLUR_PER_SPEED, MAX_BLUR_PX);
      const targetY = Math.min((Math.abs(y - lastY) / dt) * BLUR_PER_SPEED, MAX_BLUR_PX);
      blurX += (targetX - blurX) * BLUR_SMOOTHING;
      blurY += (targetY - blurY) * BLUR_SMOOTHING;
      if (blurX < 0.03) blurX = 0;
      if (blurY < 0.03) blurY = 0;
      blurNode?.setAttribute('stdDeviation', `${blurX.toFixed(2)} ${blurY.toFixed(2)}`);
      lastX = x; lastY = y; lastTime = now;
    }
    gsap.ticker.add(onTick);

    function moveCursorTo(el, duration = 0.6) {
      const target = targetFor(el, cardRef.current);
      xTo(target.x);
      yTo(target.y);
      return hold(duration * 1000 + 60);
    }

    async function click() {
      gsap.fromTo(rippleRef.current, { scale: 0.3, opacity: 0.55 }, { scale: 1.9, opacity: 0, duration: 0.4, ease: 'power2.out' });
      await hold(260);
    }

    async function typeText(text) {
      for (let i = 0; i < text.length; i += 1) {
        if (cancelled) return;
        setTyped(text.slice(0, i + 1));
        await hold(34 + Math.random() * 55);
      }
    }

    // Fades the typed query out, clears it in one go while invisible, then fades the field back in —
    // a soft crossfade between searches rather than a visible, mechanical character-by-character
    // backspace. The CSS transition living on .demo-field-text (styles/index.css) does the actual easing.
    async function clearText() {
      setFading(true);
      await hold(240);
      if (cancelled) return;
      setTyped('');
      await hold(90);
      if (cancelled) return;
      setFading(false);
      await hold(160);
    }

    async function loop() {
      await hold(500);
      while (!cancelled) {
        const scene = SCENES[sceneIndexRef.current % SCENES.length];
        await moveCursorTo(fieldRef.current, 0.6);
        if (cancelled) return;
        await click();
        if (cancelled) return;
        await typeText(scene.query);
        if (cancelled) return;
        await hold(700);
        await moveCursorTo(rowRefs.current[scene.rowIndex], 0.45);
        if (cancelled) return;
        await click();
        if (cancelled) return;
        setActiveRow(scene.rowIndex);
        await hold(850);
        if (cancelled) return;
        setActiveRow(null);
        await clearText();
        if (cancelled) return;
        sceneIndexRef.current += 1;
        await hold(260);
      }
    }

    loop();

    return () => {
      cancelled = true;
      timeouts.forEach(clearTimeout);
      gsap.ticker.remove(onTick);
      blurNode?.setAttribute('stdDeviation', '0 0');
      gsap.killTweensOf(cursorEl);
    };
  }, [prefersReduced]);

  if (prefersReduced) {
    return (
      <div className="demo-card" aria-hidden="true">
        <div className="demo-field"><Search size={15} /><span className="demo-field-text">{SCENES[0].query}</span></div>
        {RESULTS.map((row) => <DemoRow key={row.label} icon={row.icon} label={row.label} hint={row.hint} />)}
      </div>
    );
  }

  return (
    <div className="demo-card" ref={cardRef} aria-hidden="true">
      <div className="demo-field" ref={fieldRef}>
        <Search size={15} />
        <span className={`demo-field-text ${fading ? 'demo-field-text-fading' : ''}`}>{typed}<span className="demo-caret" /></span>
      </div>
      {RESULTS.map((row, index) => (
        <div key={row.label} ref={(el) => { rowRefs.current[index] = el; }}>
          <DemoRow icon={row.icon} label={row.label} hint={row.hint} active={activeRow === index} />
        </div>
      ))}
      <div className="demo-cursor" ref={cursorRef}>
        <MousePointerIcon filterId={blurId} blurRef={blurNodeRef} />
        <span className="demo-click-ring" ref={rippleRef} style={{ opacity: 0 }} />
      </div>
    </div>
  );
}

function DemoRow({ icon: Icon, label, hint, active }) {
  return (
    <div className={`demo-row ${active ? 'demo-row-active' : ''}`}>
      <span className="demo-row-icon"><Icon size={15} /></span>
      <span className="demo-row-copy"><strong>{label}</strong><small>{hint}</small></span>
    </div>
  );
}

// A plain filled arrow shape rather than lucide's MousePointer2: it reads better at this small
// size against the dark hero panel and keeps the component's only "cursor" meaning unambiguous.
// The arrow sits inside an SVG <filter> whose blur is updated every frame by ProductDemo; the filter
// region is deliberately generous so a heavy smear is never clipped to the arrow's own box.
function MousePointerIcon({ filterId, blurRef }) {
  return (
    <svg width={CURSOR_SIZE} height={CURSOR_SIZE} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" overflow="visible">
      <defs>
        <filter id={filterId} x="-150%" y="-150%" width="400%" height="400%" colorInterpolationFilters="sRGB">
          <feGaussianBlur ref={blurRef} stdDeviation="0 0" />
        </filter>
      </defs>
      <g filter={`url(#${filterId})`}>
        <path d="M4 2.5 19.5 11l-6.6 1.6L9.6 19 4 2.5Z" fill="currentColor" stroke="rgba(5,31,32,.4)" strokeWidth="1" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
