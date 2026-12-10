import { GraduationCap, LayoutDashboard, LogOut } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import menuFactory from '../factories/menuFactory.js';
import { NAV_ITEMS } from '../factories/navConfig.js';
import { useAuth } from '../hooks/useAuth.js';
import { roleLabel } from '../utils/constants.js';

/**
 * Renders the left-hand navigation built from menuFactory(role, permissions),
 * plus the profile/sign-out block at the bottom. Extracted out of AppLayout.jsx
 * so the sidebar can be tested and reused independently of the rest of the shell.
 */
export default function Sidebar({ open, onNavigate, onLogout, error }) {
  const { user, permissions } = useAuth();

  return (
    <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
      <a className="brand-lockup" href="/app">
        <span className="brand-mark"><GraduationCap size={21} /></span>
        <span><strong>SmartEDU</strong></span>
      </a>
      <nav className="side-nav" aria-label="Main navigation">
        <NavLink
          to="/app"
          end
          className={({ isActive }) => `nav-item ${isActive ? 'nav-active' : ''}`}
          onClick={onNavigate}
        >
          <LayoutDashboard size={18} /><span>Overview</span>
        </NavLink>
        {menuFactory(user?.role, permissions).map((label) => {
          const { icon: Icon, to: destination } = NAV_ITEMS[label];
          return (
            <NavLink
              to={destination}
              className={({ isActive }) => `nav-item ${isActive ? 'nav-active' : ''}`}
              key={label}
              onClick={onNavigate}
            >
              <Icon size={18} /><span>{label}</span>
            </NavLink>
          );
        })}
      </nav>
      <div className="sidebar-bottom">
        <div className="profile-card">
          <div className="avatar">{user?.name?.charAt(0)?.toUpperCase() || 'U'}</div>
          <div className="profile-details"><strong>{user?.name}</strong><small>{roleLabel(user?.role)}</small></div>
        </div>
        <button className="logout-button" onClick={onLogout}><LogOut size={17} /> Sign out</button>
        {error && <p className="inline-error" role="alert">{error}</p>}
      </div>
    </aside>
  );
}
