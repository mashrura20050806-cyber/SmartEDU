import { Menu, X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';

const roleLabel = (role) => role?.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase());

/**
 * Header bar shown above the page content on every /app route. Holds the
 * mobile menu toggle and a small profile summary. Previously the project's
 * stylesheet already defined .topbar/.topbar-eyebrow/.topbar-right/.topbar-avatar
 * (see styles/index.css) but nothing rendered a <header className="topbar">,
 * so this component is what actually puts that CSS to use.
 */
export default function Topbar({ menuOpen, onMenuToggle }) {
  const { user } = useAuth();

  return (
    <header className="topbar">
      <div>
        <span className="topbar-eyebrow">{roleLabel(user?.role)}</span>
        <strong>Welcome back, {user?.name?.split(' ')[0] || 'there'}</strong>
      </div>
      <div className="topbar-right">
        <button
          className="mobile-menu-button"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          onClick={onMenuToggle}
        >
          {menuOpen ? <X size={19} /> : <Menu size={19} />}
        </button>
        <span className="topbar-avatar">{user?.name?.charAt(0)?.toUpperCase() || 'U'}</span>
      </div>
    </header>
  );
}
