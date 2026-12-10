import { useCallback, useSyncExternalStore } from 'react';

const STORAGE_KEY = 'smartedu-theme';
const listeners = new Set();

function systemPrefersDark() {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function readTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Storage can be blocked; fall back to the system setting.
  }
  return systemPrefersDark() ? 'dark' : 'light';
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b1411' : '#051f20');
}

let current = typeof window === 'undefined' ? 'light' : readTheme();
if (typeof window !== 'undefined') applyTheme(current);

function commitTheme(theme) {
  current = theme;
  applyTheme(theme);
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Not saved, but the choice still applies for this visit.
  }
  listeners.forEach((listener) => listener());
}

function prefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function setTheme(theme) {
  // Flipping document.documentElement.dataset.theme used to just snap every color at once. The
  // View Transitions API (supported in current Chrome/Edge/Safari) exists for exactly this case —
  // it screenshots the before/after state and crossfades between them — with no per-component CSS
  // transitions to wire up, and with no page-reflow risk the way a blanket "*{transition:...}"
  // rule would carry. Browsers without it, or with reduced motion requested, just apply instantly,
  // same as before.
  if (prefersReducedMotion() || typeof document === 'undefined' || !document.startViewTransition) {
    commitTheme(theme);
    return;
  }
  document.startViewTransition(() => commitTheme(theme));
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, () => current, () => 'light');
  const toggle = useCallback(() => setTheme(current === 'dark' ? 'light' : 'dark'), []);
  return { theme, toggle };
}
