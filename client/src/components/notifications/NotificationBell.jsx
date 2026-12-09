import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useNotifications } from '../../hooks/useNotifications.js';
import { useNow } from '../../hooks/useNow.js';
import { urgencyOf } from '../../utils/urgency.js';
import { formatDateTime } from '../../utils/formatDate.js';
import { panelVariants } from '../../lib/motion.js';
import { isSoundEnabled, playChime, setSoundEnabled } from '../../lib/sound.js';

/**
 * The bell and its dropdown. All data (and the live connection) comes from NotificationsProvider, which
 * sits above the page transitions, so this component can mount and unmount freely without ever dropping
 * a notification or resetting the unread badge.
 */
export default function NotificationBell() {
  const {
    items, unread, live, lastArrival, hasMore, markRead, markAllRead, loadMore, clearRead,
  } = useNotifications();
  const [open, setOpen] = useState(false);
  const [soundOn, setSoundOn] = useState(isSoundEnabled);
  const [ringing, setRinging] = useState(false);
  const navigate = useNavigate();
  const now = useNow();
  const panelRef = useRef(null);

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    setSoundEnabled(next);
    if (next) playChime('info'); // a quick preview, so turning it on confirms it works
  }

  // A short wiggle whenever something new arrives live.
  useEffect(() => {
    if (!lastArrival) return undefined;
    setRinging(true);
    const timer = window.setTimeout(() => setRinging(false), 1100);
    return () => window.clearTimeout(timer);
  }, [lastArrival]);

  useEffect(() => {
    function handleClickOutside(event) {
      if (panelRef.current && !panelRef.current.contains(event.target)) setOpen(false);
    }
    if (open) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  function openNotification(notification) {
    markRead(notification.id);
    setOpen(false);
    // A fresh state object gives the target page a new location.key even when the URL is unchanged, so it re-scrolls.
    if (notification.link) navigate(notification.link, { state: { fromNotification: Date.now() } });
  }

  return (
    <div style={{ position: 'relative' }} ref={panelRef}>
      <button
        type="button"
        className={`notification-bell ${ringing ? 'notification-bell-ring' : ''}`}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={18} />
        {unread > 0 && <span className="notification-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="notification-panel"
            variants={panelVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            style={{ transformOrigin: 'top right' }}
          >
            <div className="notification-panel-header">
              <h4>
                Notifications
                <span className={`live-dot ${live ? 'live-dot-on' : ''}`} title={live ? 'Live: new notifications appear instantly' : 'Reconnecting…'} role="img" aria-label={live ? 'Live' : 'Reconnecting'} />
              </h4>
              <div className="notification-panel-actions">
                <button type="button" className="icon-button" aria-label={soundOn ? 'Mute notification sounds' : 'Unmute notification sounds'} aria-pressed={soundOn} onClick={toggleSound} title={soundOn ? 'Sound on' : 'Sound off'}>
                  {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
                </button>
                {unread > 0 && <button type="button" className="text-button" onClick={markAllRead}>Mark all read</button>}
                {items.some((item) => item.isRead) && <button type="button" className="text-button" onClick={clearRead}>Clear read</button>}
              </div>
            </div>
            {items.length === 0 && <p className="notification-empty">You&rsquo;re all caught up.</p>}
            {items.map((notification) => {
              const urgency = urgencyOf(notification.dueAt, now);
              return (
              <button
                type="button"
                key={notification.id}
                className={`notification-item ${notification.isRead ? '' : 'unread'} ${notification.priority === 'HIGH' ? 'urgent' : ''}`}
                onClick={() => openNotification(notification)}
              >
                <strong>
                  {urgency && <span className={`urgency-dot urgency-${urgency.level}`} role="img" aria-label={urgency.label} title={urgency.label} />}
                  {notification.priority === 'HIGH' && <span className="notification-chip">Urgent</span>}
                  {notification.title}
                </strong>
                {notification.body && <p>{notification.body}</p>}
                <time>{formatDateTime(notification.createdAt)}</time>
              </button>
              );
            })}
            {hasMore && <button type="button" className="text-button" onClick={loadMore}>Show older</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
