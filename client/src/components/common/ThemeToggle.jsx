import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme.js';

/**
 * Light / dark switch. `floating` pins it to the top-right corner (sign-in pages);
 * otherwise it renders as a full-width row (used in the sidebar).
 */
export default function ThemeToggle({ floating = false }) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      className={`theme-toggle ${floating ? 'theme-toggle-floating' : 'theme-toggle-row'}`}
      onClick={toggle}
      aria-label={label}
      title={label}
    >
      <span className={`theme-toggle-icon ${dark ? 'is-dark' : ''}`}>
        {dark ? <Sun size={17} /> : <Moon size={17} />}
      </span>
      {!floating && <span>{dark ? 'Light mode' : 'Dark mode'}</span>}
    </button>
  );
}
