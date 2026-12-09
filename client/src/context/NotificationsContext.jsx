import {
  createContext, useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import NotificationApi from '../api/notification.api.js';
import { useToast } from '../hooks/useToast.js';
import { playChime } from '../lib/sound.js';

export const NotificationsContext = createContext(null);

const MAX_ITEMS = 50;
const SAFETY_POLL_LIVE_MS = 120000; // the stream is the source of truth; this only heals a silently dropped push
const SAFETY_POLL_OFFLINE_MS = 20000; // while the stream is down, fall back to near-real-time polling
const ANNOUNCED_KEY = 'smartedu:announced-urgent';
const DAY_MS = 24 * 60 * 60 * 1000;

function readAnnounced() {
  try { return new Set(JSON.parse(window.sessionStorage.getItem(ANNOUNCED_KEY) || '[]')); } catch { return new Set(); }
}
function rememberAnnounced(ids) {
  try { window.sessionStorage.setItem(ANNOUNCED_KEY, JSON.stringify([...ids].slice(-100))); } catch { /* not critical */ }
}

/**
 * The single owner of everything notification-shaped for the signed-in person: the list, the unread
 * badge, and the live connection that keeps both current.
 *
 * It must sit ABOVE the animated page wrapper (which is keyed by route and remounts on every navigation);
 * if the connection lived in the bell inside that wrapper it would be torn down and rebuilt on each click.
 *
 * How "live" works: the server pushes `notification` and `sync` events over one Server-Sent Events stream.
 * EventSource reconnects on its own; every (re)connect starts with a `ready` frame, and after a reconnect we
 * reload the list so nothing sent in the gap is missed. Tab focus, coming back online, and a slow poll
 * (faster while the stream is down) are belts and braces.
 */
export function NotificationsProvider({ userId, children }) {
  const { push } = useToast();
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [live, setLive] = useState(false);
  const [lastArrival, setLastArrival] = useState(0);
  const [nextBefore, setNextBefore] = useState(null); // marker for the next page of older notifications, null on the last page
  const itemsRef = useRef([]);
  const knownIds = useRef(new Set());

  useEffect(() => { itemsRef.current = items; }, [items]);

  /** An urgent notification that was already waiting when the app opened gets one chime, once per session. */
  const announceWaitingUrgent = useCallback((list) => {
    const announced = readAnnounced();
    const fresh = list.filter((item) => item.priority === 'HIGH' && !item.isRead
      && !announced.has(item.id) && Date.now() - new Date(item.createdAt).getTime() < DAY_MS);
    if (!fresh.length) return;
    playChime('urgent');
    fresh.forEach((item) => announced.add(item.id));
    rememberAnnounced(announced);
  }, []);

  const load = useCallback(async ({ announceUrgent = false } = {}) => {
    try {
      const [{ notifications, nextBefore: more = null }, { count }] = await Promise.all([NotificationApi.list(), NotificationApi.unreadCount()]);
      knownIds.current = new Set(notifications.map((item) => item.id));
      setItems(notifications);
      setNextBefore(more);
      setUnread(count);
      if (announceUrgent) announceWaitingUrgent(notifications);
    } catch {
      // Offline or the session ended: keep what we have; the next trigger tries again.
    }
  }, [announceWaitingUrgent]);

  const handleIncoming = useCallback((notification) => {
    if (knownIds.current.has(notification.id)) return; // already have it (e.g. a reload raced the push)
    knownIds.current.add(notification.id);
    setItems((current) => [notification, ...current].slice(0, Math.max(MAX_ITEMS, current.length)));
    if (!notification.isRead) setUnread((count) => count + 1);
    setLastArrival(Date.now());

    const urgent = notification.priority === 'HIGH';
    // The toast carries the chime: priority items get the urgent one, everything else the gentle blip.
    push({
      type: urgent ? 'warning' : 'info',
      title: notification.title,
      message: notification.body || '',
      duration: urgent ? 14000 : 7000,
      sound: urgent ? 'urgent' : 'info',
    });
  }, [push]);

  const applySync = useCallback(({ unread: count, read }) => {
    if (Number.isFinite(count)) setUnread(count);
    setItems((current) => current.map((item) => (
      read === 'all' || (Array.isArray(read) && read.includes(item.id)) ? { ...item, isRead: true } : item
    )));
  }, []);

  // First load for this person.
  useEffect(() => {
    if (!userId) return undefined;
    load({ announceUrgent: true });
    return undefined;
  }, [userId, load]);

  // The live stream.
  useEffect(() => {
    if (!userId || typeof EventSource === 'undefined') return undefined;
    let closed = false;
    let source = null;
    let retryTimer = null;
    let attempt = 0;
    let firstReady = true;

    function connect() {
      source = NotificationApi.openStream();
      source.addEventListener('ready', () => {
        attempt = 0;
        setLive(true);
        if (firstReady) firstReady = false;
        else load(); // we were disconnected for a while: catch up on anything we missed
      });
      source.addEventListener('notification', (event) => {
        try { handleIncoming(JSON.parse(event.data)); } catch { /* ignore a malformed frame */ }
      });
      source.addEventListener('sync', (event) => {
        try { applySync(JSON.parse(event.data)); } catch { /* ignore a malformed frame */ }
      });
      source.onerror = () => {
        setLive(false);
        // While readyState is CONNECTING the browser is already retrying. CLOSED means it gave up
        // (for example the session expired), so back off and try a fresh connection ourselves.
        if (source.readyState === EventSource.CLOSED && !closed) {
          source.close();
          attempt += 1;
          retryTimer = window.setTimeout(() => { if (!closed) connect(); }, Math.min(30000, 2000 * 2 ** attempt));
        }
      };
    }

    connect();
    return () => {
      closed = true;
      window.clearTimeout(retryTimer);
      source?.close();
      setLive(false);
    };
  }, [userId, load, handleIncoming, applySync]);

  // Safety nets: refresh when the tab comes back, when the network returns, and on a slow timer.
  useEffect(() => {
    if (!userId) return undefined;
    const refresh = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    const timer = window.setInterval(refresh, live ? SAFETY_POLL_LIVE_MS : SAFETY_POLL_OFFLINE_MS);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      window.clearInterval(timer);
    };
  }, [userId, live, load]);

  const markRead = useCallback(async (id) => {
    const target = itemsRef.current.find((item) => item.id === id);
    if (!target || target.isRead) return;
    setItems((current) => current.map((item) => (item.id === id ? { ...item, isRead: true } : item)));
    setUnread((count) => Math.max(0, count - 1));
    try {
      await NotificationApi.markRead(id);
    } catch {
      load(); // the server did not take it: show the truth again
    }
  }, [load]);

  const markAllRead = useCallback(async () => {
    setItems((current) => current.map((item) => ({ ...item, isRead: true })));
    setUnread(0);
    try {
      await NotificationApi.markAllRead();
    } catch {
      load();
    }
  }, [load]);

  /** Loads the next page of older notifications and appends it. */
  const loadMore = useCallback(async () => {
    if (!nextBefore) return;
    try {
      const page = await NotificationApi.list(false, nextBefore);
      const fresh = page.notifications.filter((item) => !knownIds.current.has(item.id));
      fresh.forEach((item) => knownIds.current.add(item.id));
      setItems((current) => [...current, ...fresh]);
      setNextBefore(page.nextBefore ?? null);
    } catch {
      // The older ones simply stay hidden; the button tries again.
    }
  }, [nextBefore]);

  /** Removes everything already read. Unread ones stay. */
  const clearRead = useCallback(async () => {
    try {
      await NotificationApi.clearRead();
      setItems((current) => current.filter((item) => !item.isRead));
    } catch {
      load();
    }
  }, [load]);

  const value = useMemo(() => ({
    items, unread, live, lastArrival, hasMore: Boolean(nextBefore), markRead, markAllRead, loadMore, clearRead, refresh: load,
  }), [items, unread, live, lastArrival, nextBefore, markRead, markAllRead, loadMore, clearRead, load]);

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}
