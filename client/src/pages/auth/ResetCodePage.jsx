import { Copy, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import ApiClient from '../../api/ApiClient.js';
import { useRecoveryToken } from '../../hooks/useRecoveryToken.js';

export default function ResetCodePage() {
  const token = useRecoveryToken();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [result, setResult] = useState(null);
  const [copyMessage, setCopyMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!token && !result) {
    return (
      <>
        <h2>Link not valid</h2>
        <div className="form-error" role="alert">This recovery link is missing, invalid or has expired.</div>
        <Link className="button button-primary auth-submit" to="/forgot-code">Request a new link</Link>
      </>
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!password || busy) return;
    setError('');
    setBusy(true);
    try {
      setResult(await ApiClient.post('/auth/reset-code', { token, password }));
      setPassword('');
    } catch (resetError) {
      setError(resetError.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(result.code);
      setCopyMessage('Code copied.');
    } catch {
      setCopyMessage('Could not access the clipboard. Select and copy the code manually.');
    }
  }

  if (result) {
    return (
      <>
        <h2>Your new code</h2>
        <div className="form-success" role="status">Your old code no longer works. This one is active now.</div>
        <label className="field-label" htmlFor="new-code">New sign-up code</label>
        <div className="generated-code-row">
          <input className="text-input code-input" id="new-code" value={result.code} readOnly />
          <button className="button button-secondary code-copy" type="button" onClick={handleCopy} aria-label="Copy new code"><Copy size={16} /><span>Copy</span></button>
        </div>
        <small className="field-help">Save it somewhere safe now. For security it is shown only once.{copyMessage && ` ${copyMessage}`}</small>
        <Link className="button button-primary auth-submit" to="/login" replace state={{ email: result.email, role: result.role, signupMessage: 'Your new sign-up code is active. Sign in with it.' }}>Continue to sign in</Link>
      </>
    );
  }

  return (
    <>
      <h2>Get a new code</h2>
      <p className="field-help">Confirm your current password to receive a new sign-up code.</p>
      <form onSubmit={handleSubmit}>
        <label className="field-label spaced-label" htmlFor="code-reset-password">Current password</label>
        <div className="input-wrap">
          <LockKeyhole size={18} />
          <input id="code-reset-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} required />
          <button className="password-toggle" type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        <button className="button button-primary auth-submit" type="submit" disabled={busy || !password}>{busy ? 'Checking…' : 'Generate new code'}</button>
        <p className="form-divider">Forgot your password too? <Link className="text-button" to="/forgot-password">Reset it first</Link></p>
      </form>
    </>
  );
}
