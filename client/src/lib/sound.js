/**
 * Tiny notification sound engine. Rather than shipping mp3/ogg assets, every chime is synthesized
 * on the fly with the Web Audio API — a couple of short sine/triangle tones with a soft attack and
 * release so they read as a gentle "ding" rather than a harsh beep. That keeps the bundle small and
 * sidesteps any licensing question around sourced sound effects entirely.
 *
 * Respects the browser's autoplay rules (the AudioContext only starts once a user has interacted
 * with the page at all - normal browser behaviour, not something we can or should bypass; see
 * installAudioUnlock) and a
 * per-user mute preference stored the same way the existing desktop-notification preference is
 * (see utils/desktopNotify.js), so it's consistent with how this app already persists that kind of
 * setting.
 */

const PREFERENCE_KEY = 'smartedu:sound-enabled';
let sharedContext = null;

export function isSoundEnabled() {
  try {
    const stored = window.localStorage.getItem(PREFERENCE_KEY);
    return stored === null ? true : stored === 'true'; // on by default, opt-out rather than opt-in
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled) {
  try {
    window.localStorage.setItem(PREFERENCE_KEY, String(enabled));
  } catch {
    // ignore — preference just won't persist across reloads
  }
}

function getContext() {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedContext) sharedContext = new Ctor();
  return sharedContext;
}

/**
 * Browsers keep an AudioContext "suspended" until the person has interacted with the page, and a
 * notification can arrive minutes after the last click. So the first tap/click/keypress anywhere in the
 * app creates and resumes the context up front; from then on a live notification can sound instantly.
 */
export function installAudioUnlock() {
  if (typeof window === 'undefined') return;
  const events = ['pointerdown', 'keydown', 'touchstart'];
  function unlock() {
    const ctx = getContext();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    events.forEach((name) => window.removeEventListener(name, unlock, true));
  }
  events.forEach((name) => window.addEventListener(name, unlock, { capture: true, passive: true }));
}

/** One short tone: a wave with a quick fade-in and an exponential fade-out, so it never clicks. */
function tone(ctx, { frequency, start, duration, gain = 0.12, type = 'sine' }) {
  const oscillator = ctx.createOscillator();
  const envelope = ctx.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  oscillator.connect(envelope);
  envelope.connect(ctx.destination);

  const t0 = ctx.currentTime + start;
  envelope.gain.setValueAtTime(0, t0);
  envelope.gain.linearRampToValueAtTime(gain, t0 + 0.015);
  envelope.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  oscillator.start(t0);
  oscillator.stop(t0 + duration + 0.02);
}

// Each "kind" is a tiny handful of notes, pitched and timed to feel distinct with your eyes closed:
// success rises, info is a single neutral blip, warning/error dip down (more "pay attention" without
// being alarming), and urgent - reserved for priority items such as a task due within hours - is a
// bright, rising three-note figure played twice, clearly louder and more insistent than anything else.
const URGENT_RUN = [{ frequency: 880, start: 0, duration: 0.13 }, { frequency: 1109, start: 0.11, duration: 0.13 }, { frequency: 1319, start: 0.22, duration: 0.24 }];
const CHIMES = {
  success: [{ frequency: 740, start: 0, duration: 0.16 }, { frequency: 988, start: 0.1, duration: 0.22 }],
  info: [{ frequency: 660, start: 0, duration: 0.2 }],
  warning: [{ frequency: 520, start: 0, duration: 0.14 }, { frequency: 440, start: 0.14, duration: 0.2, gain: 0.14 }],
  error: [{ frequency: 420, start: 0, duration: 0.15 }, { frequency: 340, start: 0.15, duration: 0.26, gain: 0.16 }],
  urgent: [0, 0.52].flatMap((offset) => URGENT_RUN.map((note) => ({
    ...note, start: note.start + offset, gain: 0.2, type: 'triangle',
  }))),
};

const RANK = { info: 0, success: 1, warning: 2, error: 3, urgent: 4 };
let pendingKind = null;
let pendingTimer = null;

function playNow(kind) {
  const ctx = getContext();
  if (!ctx) return;
  const notes = CHIMES[kind] || CHIMES.info;
  const play = () => { if (ctx.state === 'running') notes.forEach((note) => tone(ctx, note)); };
  if (ctx.state === 'running') play();
  else ctx.resume().then(play).catch(() => {}); // still blocked (no interaction yet): stay silent rather than queue a late burst
}

/**
 * Plays the chime for a toast/notification "kind" (success | info | warning | error | urgent).
 * Several arriving within a moment of each other (a batch of notifications) collapse into one chime -
 * the most important of them - instead of stacking into noise. Does nothing if muted or unsupported.
 */
export function playChime(kind = 'info') {
  if (!isSoundEnabled()) return;
  if (pendingKind === null || (RANK[kind] ?? 0) > (RANK[pendingKind] ?? 0)) pendingKind = kind;
  if (pendingTimer) return;
  pendingTimer = window.setTimeout(() => {
    const chosen = pendingKind;
    pendingKind = null;
    pendingTimer = null;
    playNow(chosen);
  }, 60);
}
