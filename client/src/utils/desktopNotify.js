const PREFERENCE_KEY = 'smartedu:desktop-notifications';

export function isDesktopNotifySupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function desktopPermission() {
  return isDesktopNotifySupported() ? Notification.permission : 'unsupported';
}

export async function requestDesktopPermission() {
  if (!isDesktopNotifySupported()) return 'unsupported';
  const result = await Notification.requestPermission();
  return result;
}

export function isDesktopNotifyEnabled() {
  try {
    return window.localStorage.getItem(PREFERENCE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setDesktopNotifyEnabled(enabled) {
  try {
    window.localStorage.setItem(PREFERENCE_KEY, String(enabled));
  } catch {
    // ignore - preference just won't persist across reloads
  }
}

/** Shows an OS-level notification when the tab is in the background and the user opted in. */
export function showDesktopNotification(title, body) {
  if (!isDesktopNotifySupported()) return;
  if (!isDesktopNotifyEnabled()) return;
  if (Notification.permission !== 'granted') return;
  if (typeof document !== 'undefined' && !document.hidden) return;
  try {
    const notification = new Notification(title, { body, icon: '/favicon.svg' });
    notification.onclick = () => { window.focus(); notification.close(); };
  } catch {
    // Some browsers refuse this from a background tab; failing quietly is fine.
  }
}
