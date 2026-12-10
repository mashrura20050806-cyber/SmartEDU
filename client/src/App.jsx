import { useLocation } from 'react-router-dom';
import ThemeToggle from './components/common/ThemeToggle.jsx';
import { useAuth } from './hooks/useAuth.js';
import AppRoutes from './routes/AppRoutes.jsx';

function StartupScreen({ message, onRetry }) {
  return (
    <main className="startup-screen">
      <div className="startup-card">
        <span className="brand-mark">S</span>
        <h1>SmartEDU</h1>
        <p>{message}</p>
        {onRetry && <button className="button button-primary" onClick={onRetry}>Try again</button>}
      </div>
    </main>
  );
}

export default function App() {
  const { status, refresh } = useAuth();
  const { pathname } = useLocation();

  if (status === 'loading') return <StartupScreen message="Connecting to your school workspace…" />;
  if (status === 'error') return <StartupScreen message="We could not connect to SmartEDU. Check that the server is running, then try again." onRetry={refresh} />;

  return (
    <>
    {!pathname.startsWith('/app') && <ThemeToggle floating />}
    <AppRoutes />
    </>
  );
}