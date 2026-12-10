import { ArrowRight, GraduationCap, ShieldAlert, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import AuthApi from '../../api/auth.api.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';

const roleLabel = (role) => role?.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase());

/**
 * One-click sign-in to the seeded demo accounts, one card per role.
 * Development / demo only: the API answers 404 here when quick login is switched off
 * (always the case in production), and the page then says so instead of showing cards.
 */
export default function QuickLoginPage() {
  useDocumentTitle('Quick login');
  const { status, quickLogin } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, accounts: [], disabled: false, error: '' });
  const [busyKey, setBusyKey] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    AuthApi.quickAccounts()
      .then((data) => { if (!cancelled) setState({ loading: false, accounts: data.accounts, disabled: false, error: '' }); })
      .catch((loadError) => {
        if (cancelled) return;
        setState({ loading: false, accounts: [], disabled: loadError.status === 404, error: loadError.status === 404 ? '' : loadError.message });
      });
    return () => { cancelled = true; };
  }, []);

  if (status === 'authenticated') return <Navigate to="/app" replace />;

  async function handleQuickLogin(account) {
    setError('');
    setBusyKey(account.key);
    try {
      await quickLogin(account.key);
      navigate('/app', { replace: true });
    } catch (loginError) {
      setError(loginError.message);
    } finally {
      setBusyKey('');
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-form-side">
        <div className="auth-mobile-title"><span className="brand-mark"><GraduationCap size={20} /></span><strong>SmartEDU</strong></div>
        <div className="ql-wrap" data-testid="quick-login-page">
          <h2>Quick login</h2>
          <p className="form-intro">Sign in to a demo account with one click. For local development and demos only.</p>

          {state.loading && <p className="ql-note" role="status">Loading demo accounts…</p>}

          {state.disabled && (
            <div className="form-error ql-note" role="alert" data-testid="quick-login-disabled">
              <ShieldAlert size={16} /> Quick login is switched off on this server.
            </div>
          )}
          {state.error && <div className="form-error" role="alert">{state.error}</div>}
          {error && <div className="form-error" role="alert" data-testid="quick-login-error">{error}</div>}

          <ul className="ql-grid">
            {state.accounts.map((account) => (
              <li key={account.key}>
                <button
                  type="button"
                  className="ql-card"
                  data-testid={`quick-${account.key}`}
                  data-role={account.role}
                  disabled={!account.available || Boolean(busyKey)}
                  onClick={() => handleQuickLogin(account)}
                >
                  <span className="ql-card-top">
                    <span className="ql-badge">{roleLabel(account.role)}</span>
                    <Zap size={15} />
                  </span>
                  <strong>{account.name}</strong>
                  <small>{account.blurb}</small>
                  <span className="ql-card-foot">
                    {account.available
                      ? (busyKey === account.key ? 'Signing in…' : <>Sign in <ArrowRight size={14} /></>)
                      : 'Not seeded - run npm run seed:demo'}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <Link className="ql-link" to="/login">Back to the normal sign-in</Link>
        </div>
      </section>
    </main>
  );
}
