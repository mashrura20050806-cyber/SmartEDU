import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { DURATION, EASE_IN } from '../../lib/motion.js';
import ProductDemo from './ProductDemo.jsx';

const AUTOPLAY_MS = 6500;

const ATTENDANCE_DAYS = [
  { label: 'Mon', value: 0.78 },
  { label: 'Tue', value: 0.92 },
  { label: 'Wed', value: 0.65 },
  { label: 'Thu', value: 0.88 },
  { label: 'Fri', value: 0.81 },
];

/** A week of attendance bars growing in from the baseline, each its own spring so the row reads as
 * alive rather than a single bulk fade. */
function AttendanceSlide() {
  return (
    <motion.div className="demo-card" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: DURATION.base, ease: EASE_IN }}>
      <div className="demo-attendance-head">
        <span>This week&rsquo;s attendance</span>
        <strong>81%</strong>
      </div>
      <div className="demo-bars">
        {ATTENDANCE_DAYS.map((day, dayIndex) => (
          <div key={day.label} className="demo-bar-col">
            <div className="demo-bar-track">
              <motion.div
                className="demo-bar-fill"
                style={{ transformOrigin: 'bottom' }}
                initial={{ scaleY: 0 }}
                animate={{ scaleY: day.value }}
                transition={{ duration: 0.6, ease: EASE_IN, delay: 0.1 + dayIndex * 0.06 }}
              />
            </div>
            <span className="demo-bar-label">{day.label}</span>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

const PRIORITY_ITEMS = [
  { level: 'red', label: 'Math mid-term', meta: 'Due in 40 min · not submitted' },
  { level: 'yellow', label: 'Science project', meta: 'Due tomorrow · in progress' },
  { level: 'green', label: 'English essay', meta: 'Submitted · due in 5 days' },
];

/** Tasks and exam dates sorted by how urgently they need attention, not by date: red is an
 * unsubmitted task whose deadline is right on top of you, yellow still has slack, green is
 * already handled. The colour is the information here, so it leads each row rather than an icon. */
function PrioritySlide() {
  return (
    <motion.div className="demo-card" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: DURATION.base, ease: EASE_IN }}>
      <div className="demo-attendance-head"><span>What needs attention</span></div>
      <div className="demo-priority-list">
        {PRIORITY_ITEMS.map((item, itemIndex) => (
          <motion.div
            key={item.label}
            className="demo-row"
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: DURATION.base, ease: EASE_IN, delay: 0.1 + itemIndex * 0.1 }}
          >
            <span className={`demo-priority-dot demo-priority-dot-${item.level}`} aria-hidden="true" />
            <span className="demo-row-copy"><strong>{item.label}</strong><small>{item.meta}</small></span>
          </motion.div>
        ))}
      </div>
    </motion.div>
  );
}

const SLIDES = [
  { id: 'search', Component: ProductDemo, caption: 'Find any student, class or file in seconds.' },
  { id: 'attendance', Component: AttendanceSlide, caption: 'Attendance trends, tracked automatically every day.' },
  { id: 'priority', Component: PrioritySlide, caption: 'What’s urgent always rises to the top.' },
];

/** A short line under each scene, its words fading up in a quick stagger rather than appearing all
 * at once — a smaller echo of the same idea as the headline above it. Remounts (and so replays)
 * each time the active slide changes, since it lives inside that slide's keyed wrapper. */
function SlideCaption({ text }) {
  const words = text.split(' ');
  return (
    <p className="demo-slide-caption">
      {words.map((word, wordIndex) => (
        <motion.span
          key={`${word}-${wordIndex}`}
          className="demo-caption-word"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DURATION.base, ease: EASE_IN, delay: 0.3 + wordIndex * 0.045 }}
        >
          {word}
          {'\u00A0'}
        </motion.span>
      ))}
    </p>
  );
}

const slideVariants = {
  enter: (direction) => ({ opacity: 0, x: direction > 0 ? 36 : -36 }),
  center: { opacity: 1, x: 0, transition: { duration: DURATION.slow, ease: EASE_IN } },
  exit: (direction) => ({ opacity: 0, x: direction > 0 ? -36 : 36, transition: { duration: DURATION.base, ease: EASE_IN } }),
};

/**
 * The login hero's "product in motion" panel: three short, looping demo scenes — search, attendance,
 * what-needs-attention (tasks/exams ranked red/yellow/green by urgency) — that
 * take turns, each sliding in the direction travel implies rather than just crossfading. Autoplays,
 * pauses while the person's pointer is over it, and degrades to a single static scene with no
 * autoplay for prefers-reduced-motion.
 */
export default function DemoSlides() {
  const prefersReduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [[index, direction], setState] = useState([0, 1]);
  const hovering = useRef(false);

  useEffect(() => {
    if (prefersReduced) return undefined;
    const interval = window.setInterval(() => {
      if (hovering.current) return;
      setState(([current]) => [(current + 1) % SLIDES.length, 1]);
    }, AUTOPLAY_MS);
    return () => window.clearInterval(interval);
  }, [prefersReduced]);

  const goTo = (nextIndex) => setState(([current]) => [nextIndex, nextIndex > current ? 1 : -1]);

  if (prefersReduced) {
    const First = SLIDES[0].Component;
    return (
      <div className="demo-slides">
        <div className="demo-slides-viewport"><First /></div>
        <p className="demo-slide-caption demo-slide-caption-static">{SLIDES[0].caption}</p>
      </div>
    );
  }

  const Active = SLIDES[index].Component;

  return (
    <div className="demo-slides" onMouseEnter={() => { hovering.current = true; }} onMouseLeave={() => { hovering.current = false; }}>
      <div className="demo-slides-viewport">
        <AnimatePresence mode="wait" custom={direction} initial={false}>
          <motion.div key={SLIDES[index].id} custom={direction} variants={slideVariants} initial="enter" animate="center" exit="exit">
            <Active />
          </motion.div>
        </AnimatePresence>
      </div>
      {/* Keyed by slide id so it fully remounts (and so replays its word stagger) on every slide
          change — no AnimatePresence needed here, the key change alone does that. */}
      <SlideCaption key={SLIDES[index].id} text={SLIDES[index].caption} />
      <div className="demo-slide-dots" role="tablist" aria-label="Demo scenes">
        {SLIDES.map((slide, slideIndex) => (
          <button
            key={slide.id}
            type="button"
            role="tab"
            aria-selected={slideIndex === index}
            aria-label={`Show ${slide.id} demo`}
            className={`demo-dot ${slideIndex === index ? 'demo-dot-active' : ''}`}
            onClick={() => goTo(slideIndex)}
          />
        ))}
      </div>
    </div>
  );
}
