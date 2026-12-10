import { createContext, useCallback, useMemo, useRef, useState } from 'react';
import { showDesktopNotification } from '../utils/desktopNotify.js';
import { playChime } from '../lib/sound.js';

export const ToastContext = createContext(null);

let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef({});

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
    window.clearTimeout(timers.current[id]);
    delete timers.current[id];
  }, []);

  /** `sound`: a chime kind to override the default (the toast's own type), or false for a silent toast. */
  const push = useCallback(({
    type = 'info', title, message = '', duration = 6000, sound,
  }) => {
    const id = nextId++;
    setToasts((current) => [...current, { id, type, title, message }]);
    if (duration > 0) {
      timers.current[id] = window.setTimeout(() => dismiss(id), duration);
    }
    showDesktopNotification(title, message);
    if (sound !== false) playChime(sound || type);
    return id;
  }, [dismiss]);

  const value = useMemo(() => ({ toasts, push, dismiss }), [toasts, push, dismiss]);
  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}
