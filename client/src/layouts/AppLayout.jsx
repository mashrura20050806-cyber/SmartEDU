import { AnimatePresence, motion } from 'framer-motion';
import { BadgeCheck, CalendarDays, GraduationCap, LayoutDashboard, LogOut, Menu, Search, Settings, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import ErrorBoundary from '../components/common/ErrorBoundary.jsx';
import CommandPalette from '../components/common/CommandPalette.jsx';
import ThemeToggle from '../components/common/ThemeToggle.jsx';
import ToastStack from '../components/ui/Toast.jsx';
import NotificationBell from '../components/notifications/NotificationBell.jsx';
import { NotificationsProvider } from '../context/NotificationsContext.jsx';
import menuFactory from '../factories/menuFactory.js';
import { NAV_ITEMS } from '../factories/navConfig.js';
import { useAuth } from '../hooks/useAuth.js';
import { useTaskReminders } from '../hooks/useTaskReminders.js';
import { pageVariants, springGlide } from '../lib/motion.js';

const roleLabel = (role) => role?.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase());

/**
 * A NavLink whose active state is a background pill that glides from one item to the next
 * (shared layoutId) instead of just toggling a class. It's the one piece of chrome a person
 * looks at on every single page, so this is where a "premium, not templated" feel pays off most.
 */
function NavEntry({ to, end, icon: Icon, label, onNavigate }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `nav-item ${isActive ? 'nav-active' : ''}`} onClick={onNavigate}>
      {({ isActive }) => (
        <>
          {isActive && <motion.span className="nav-pill" layoutId="nav-pill" transition={springGlide} aria-hidden="true" />}
          <Icon size={18} /><span>{label}</span>
        </>
      )}
    </NavLink>
  );
}

export default function AppLayout() {
  const { user, permissions, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  useTaskReminders(user);

  // Land at the top of each new page rather than wherever the last one happened to be scrolled.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // Ctrl/⌘ + K opens quick search from anywhere (unless the person is typing a shortcut-free field).
  useEffect(() => {
    function onKey(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  async function handleLogout() {
    setError('');
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch (logoutError) {
      setError(logoutError.message);
    }
  }

  const closeMenu = () => setMenuOpen(false);

  return (
    <NotificationsProvider userId={user?.id}>
    <div className="app-shell">
      <button className="mobile-menu-button" aria-label={menuOpen ? 'Close menu' : 'Open menu'} onClick={() => setMenuOpen(!menuOpen)}>
        {menuOpen ? <X size={21} /> : <Menu size={21} />}
      </button>
      {menuOpen && <button className="sidebar-scrim" aria-label="Close menu" onClick={closeMenu} />}
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <a className="brand-lockup" href="/app">
          <span className="brand-mark"><GraduationCap size={21} /></span>
          <span><strong>SmartEDU</strong></span>
        </a>
        <nav className="side-nav" aria-label="Main navigation">
          <NavEntry to="/app" end icon={LayoutDashboard} label="Overview" onNavigate={closeMenu} />
          <NavEntry to="/app/calendar" icon={CalendarDays} label="Calendar" onNavigate={closeMenu} />
          {['ADMIN', 'PRINCIPAL'].includes(user?.role) && (
            <NavEntry to="/app/approvals" icon={BadgeCheck} label="Approvals" onNavigate={closeMenu} />
          )}
          {menuFactory(user?.role, permissions).map((label) => {
            const { icon: Icon, to } = NAV_ITEMS[label];
            return <NavEntry key={label} to={to} icon={Icon} label={label} onNavigate={closeMenu} />;
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="profile-card">
            <div className="avatar">{user?.name?.charAt(0)?.toUpperCase() || 'U'}</div>
            <div className="profile-details"><strong>{user?.name}</strong><small>{roleLabel(user?.role)}</small></div>
          </div>
          <ThemeToggle />
          <NavEntry to="/app/settings" icon={Settings} label="Settings" onNavigate={closeMenu} />
          <button className="logout-button" onClick={handleLogout}><LogOut size={17} /> Sign out</button>
          {error && <p className="inline-error" role="alert">{error}</p>}
        </div>
      </aside>
      <main className="main-area">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                className="page-content"
                key={location.pathname}
                variants={pageVariants}
                initial="initial"
                animate="animate"
                exit="exit"
              >
                <div className="content-header">
                  <button type="button" className="search-trigger" onClick={() => setPaletteOpen(true)} aria-label="Quick search">
                    <Search size={15} /><span>Search or jump to…</span><kbd>Ctrl K</kbd>
                  </button>
                  <NotificationBell />
                </div>
                <ErrorBoundary><Outlet /></ErrorBoundary>
              </motion.div>
            </AnimatePresence>
      </main>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ToastStack />
    </div>
    </NotificationsProvider>
  );
}
