import { useCallback, useState } from 'react';

/** useState that remembers its value in localStorage (and quietly works without it, e.g. in private windows). */
export function useLocalStorage(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const stored = window.localStorage.getItem(key);
      return stored === null ? initial : JSON.parse(stored);
    } catch {
      return initial;
    }
  });
  const update = useCallback((next) => {
    setValue((current) => {
      const resolved = typeof next === 'function' ? next(current) : next;
      try {
        if (resolved === undefined || resolved === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, JSON.stringify(resolved));
      } catch { /* storage unavailable */ }
      return resolved;
    });
  }, [key]);
  return [value, update];
}
