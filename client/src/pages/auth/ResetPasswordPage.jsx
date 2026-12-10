import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ApiClient from '../../api/ApiClient.js';
import { useRecoveryToken } from '../../hooks/useRecoveryToken.js';

export default function ResetPasswordPage() {
  const token = useRecoveryToken();
  const navigate = useNavigate();
  const [form, setForm] = useState({ newPassword: '', confirmPassword: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!token) {
    return (
      <>
        <h2>Link not valid</h2>
        <div className="form-error" role="alert">This reset link is missing, invalid or has expired.</div>
        <Link className="button button-primary auth-submit" to="/forgot-password">Request a new link</Link>
      </>
    );
  }

  const valid = form.newPassword.length >= 8 && form.newPassword === form.confirmPassword;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!valid || busy) return;
    setError('');
    setBusy(true);
    try {
      const result = await ApiClient.post('/auth/reset-password', { token, ...form });
      navigate('/login', { replace: true, state: { signupMessage: result.message } });
    } catch (resetError) {
      setError(resetError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2>Choose a new password</h2>
      <p className="field-help">Use at least 8 characters. You will still need your sign-up code to sign in.</p>
      <form onSubmit={handleSubmit}>
        <label className="field-label spaced-label" htmlFor="new-password">New password</label>
        <div className="input-wrap">
          <LockKeyhole size={18} />
          <input id="new-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} value={form.newPassword} onChange={(event) => setForm({ ...form, newPassword: event.target.value })} required />
          <button className="password-toggle" type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
        <label className="field-label" htmlFor="confirm-password">Confirm new password</label>
        <div className="input-wrap">
          <LockKeyhole size={18} />
          <input id="confirm-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} required />
        </div>
        {form.confirmPassword && form.newPassword !== form.confirmPassword && <div className="form-error" role="alert">Passwords do not match.</div>}
        {error && <div className="form-error" role="alert">{error}</div>}
        <button className="button button-primary auth-submit" type="submit" disabled={busy || !valid}>{busy ? 'Saving…' : 'Update password'}</button>
      </form>
    </>
  );
}
