import { ArrowLeft, CheckCircle2, Mail, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import ApiClient from '../../api/ApiClient.js';

const COOLDOWN_SECONDS = 60;
const TOAST_SECONDS = 45;

const COPY = {
  password: {
    title: 'Forgot password?',
    intro: 'Enter the email on your account and we will send you a link to choose a new password.',
    endpoint: '/auth/forgot-password',
    button: 'Send reset link',
    sent: 'Request sent to reset your password',
    devLabel: 'password reset',
    other: { to: '/forgot-code', label: 'Forgot your sign-up code instead?' },
  },
  code: {
    title: 'Forgot your code?',
    intro: 'Enter the email on your account. We will send a link to get a new sign-up code. You will need your current password to finish.',
    endpoint: '/auth/forgot-code',
    button: 'Send recovery link',
    sent: 'Request sent to recover your code',
    devLabel: 'code recovery',
    other: { to: '/forgot-password', label: 'Forgot your password instead?' },
  },
};

// The cooldown survives a page refresh, so reloading is not a way around it.
const cooldownKey = (kind) => `smartedu_recovery_cooldown_${kind}`;

function readCooldownEnd(kind) {
  try {
    const end = Number(sessionStorage.getItem(cooldownKey(kind)));
    return end > Date.now() ? end : 0;
  } catch {
    return 0;
  }
}

function writeCooldownEnd(kind, end) {
  try {
    sessionStorage.setItem(cooldownKey(kind), String(end));
  } catch {
    // Storage can be unavailable (private mode); the in-memory cooldown still applies.
  }
}

export default function ForgotRequestPage({ kind = 'password' }) {
  const copy = COPY[kind] || COPY.password;
  const location = useLocation();
  // The login page passes along whatever was typed there.
  const [email, setEmail] = useState(location.state?.email || '');
  const [message, setMessage] = useState('');
  const [devLink, setDevLink] = useState('');
  const [toastOpen, setToastOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldownEnd, setCooldownEnd] = useState(() => readCooldownEnd(kind));
  const [now, setNow] = useState(Date.now());

  const secondsLeft = Math.max(0, Math.ceil((cooldownEnd - now) / 1000));

  useEffect(() => {
    if (!cooldownEnd) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [cooldownEnd]);

  useEffect(() => {
    if (!toastOpen) return undefined;
    const timer = setTimeout(() => setToastOpen(false), TOAST_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [toastOpen]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy || secondsLeft > 0) return;
    setError('');
    setMessage('');
    setDevLink('');
    setToastOpen(false);
    setBusy(true);
    try {
      const result = await ApiClient.post(copy.endpoint, { email: email.trim() });
      setMessage(result.message);
      if (result.devLink) {
        setDevLink(result.devLink);
        setToastOpen(true);
      }
      const end = Date.now() + COOLDOWN_SECONDS * 1000;
      writeCooldownEnd(kind, end);
      setNow(Date.now());
      setCooldownEnd(end);
    } catch (requestError) {
      setError(requestError.message);
      // The server rate limiter answered: start a cooldown here too.
      if (requestError.status === 429) {
        const end = Date.now() + COOLDOWN_SECONDS * 1000;
        writeCooldownEnd(kind, end);
        setNow(Date.now());
        setCooldownEnd(end);
      }
    } finally {
      setBusy(false);
    }
  }

  const buttonLabel = busy ? 'Sending…' : secondsLeft > 0 ? `Try again in ${secondsLeft}s` : copy.button;

  return (
    <>
      <Link to="/login" className="back-link"><ArrowLeft size={14} />Back to sign in</Link>
      <h2>{copy.title}</h2>
      <p className="field-help">{copy.intro}</p>
      {message && (
        <div role="status" style={{ display: 'flex', gap: 12, alignItems: 'flex-start', margin: '16px 0', padding: '14px 16px', borderRadius: 10, border: '1px solid #9fd4b0', background: '#edf8ef', color: '#245d3d' }}>
          <CheckCircle2 size={22} style={{ flexShrink: 0, marginTop: 1 }} />
          <div style={{ fontSize: 13, lineHeight: 1.5 }}>
            <strong style={{ display: 'block', fontSize: 14 }}>{copy.sent}</strong>
            {message} Check your spam folder if it does not arrive.
            {devLink && (
              <div style={{ marginTop: 8 }}>
                <strong>Development mode</strong> (email is not configured): <a href={devLink}>open your {copy.devLabel} page</a>
              </div>
            )}
          </div>
        </div>
      )}
      <form onSubmit={handleSubmit}>
        <label className="field-label spaced-label" htmlFor="recovery-email">Email</label>
        <div className="input-wrap">
          <Mail size={18} />
          <input id="recovery-email" name="email" type="email" autoComplete="email" placeholder="you@school.edu" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        <button className="button button-primary auth-submit" type="submit" disabled={busy || secondsLeft > 0 || !email.trim()}>{buttonLabel}</button>
      </form>
      <p className="form-divider"><Link className="text-button" to={copy.other.to} state={{ email }}>{copy.other.label}</Link></p>

      {toastOpen && devLink && (
        <div
          role="status"
          style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 1000, width: 'min(360px, calc(100vw - 40px))', padding: '14px 16px', borderRadius: 12, background: '#16241c', color: '#fff', boxShadow: '0 10px 30px rgba(0,0,0,.25)', fontSize: 13, lineHeight: 1.5 }}
        >
          <button type="button" onClick={() => setToastOpen(false)} aria-label="Dismiss" style={{ position: 'absolute', top: 8, right: 8, background: 'none', border: 0, color: '#fff', cursor: 'pointer' }}><X size={16} /></button>
          <strong style={{ display: 'block', marginBottom: 4 }}>Dev mode: email not sent</strong>
          SMTP is not configured, so your {copy.devLabel} link is here instead.
          <a href={devLink} style={{ display: 'inline-block', marginTop: 10, padding: '7px 14px', borderRadius: 8, background: '#3ecf7a', color: '#06210f', fontWeight: 600, textDecoration: 'none' }}>Open link</a>
        </div>
      )}
    </>
  );
}
