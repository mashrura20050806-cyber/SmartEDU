import { Eye, EyeOff, GraduationCap, LockKeyhole, Mail, TicketCheck, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import DemoSlides from '../../components/marketing/DemoSlides.jsx';
import DiaTextReveal from '../../components/marketing/DiaTextReveal.jsx';
import Highlighter from '../../components/marketing/Highlighter.jsx';
import { useAuth } from '../../hooks/useAuth.js';

// Brand-green shimmer for the headline. The one word that gets the "highlight" is underlined by hand
// (Highlighter, a port of Magic UI's) in a warmer gold instead of being shimmered.
const HERO_SWEEP = ['#2f6f58', '#8eb69b', '#d8ecdd', '#f2f8f2'];
const UNDERLINE_GOLD = '#ffcf73';

// The sign-up code starts with a role prefix, so the role never has to be picked by hand.
const rolesByPrefix = {
  ADM: 'Admin',
  PRI: 'Principal',
  TCH: 'Teacher',
  CLT: 'Class Teacher',
  AST: 'Assistant',
  STU: 'Student',
};

// The link is shown in development builds only (set VITE_QUICK_LOGIN=true to show it in a production build too).
// The server decides whether quick login actually works; hiding the link is just tidiness.
const SHOW_QUICK_LINK = import.meta.env.DEV || import.meta.env.VITE_QUICK_LOGIN === 'true';

const cleanCode = (value) => value.replace(/\s+/g, '').toUpperCase().slice(0, 10);
const detectRole = (code) => rolesByPrefix[code.slice(0, 3)] && code[3] === '-' ? rolesByPrefix[code.slice(0, 3)] : '';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({
    email: location.state?.email || '',
    password: '',
    phone: '',
    generatedCode: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const detectedRole = detectRole(form.generatedCode);

  // When the server asks us to slow down, count the wait out loud instead of leaving people guessing.
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (cooldown > 0) return;
    setError('');
    setBusy(true);
    try {
      await login(form);
      navigate('/app', { replace: true });
    } catch (loginError) {
      if (loginError.status === 429 && loginError.retryAfter) {
        setCooldown(loginError.retryAfter);
        setError('Too many sign-in attempts.');
      } else {
        setError(loginError.status === 401 ? 'Invalid credentials' : loginError.message);
      }
      if (loginError.status === 401) setFailures((count) => count + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <aside className="auth-story">
        <div className="auth-brand"><span className="brand-mark"><GraduationCap size={20} /></span><span>SmartEDU</span></div>
        <div className="story-content">
          <div className="eyebrow"><span />ACADEMIC OPERATIONS, SIMPLIFIED</div>
          <h1>
            <DiaTextReveal text="Run your school," colors={HERO_SWEEP} textColor="#f2f8f2" duration={1.1} delay={0.15} />
            <br />
            not the <Highlighter action="underline" color={UNDERLINE_GOLD} strokeWidth={3} padding={3} iterations={2} animationDuration={900} delay={1.5}><span className="hero-highlight-word">busywork</span></Highlighter>.
          </h1>
          <p>Attendance, grades, notices and approvals in one place — built for teachers, parents and admins who&rsquo;d rather be doing the actual work.</p>
          <DemoSlides />
        </div>
        <div className="story-footer"><span>TRUSTED BY TEACHERS &amp; STAFF</span><span>SMARTEDU</span></div>
      </aside>
      <section className="auth-form-side">
        <div className="auth-mobile-title"><span className="brand-mark"><GraduationCap size={20} /></span><strong>SmartEDU</strong></div>
        <div className="auth-form-wrap">
          <h2>Sign in</h2>
          {location.state?.signupMessage && <div className="form-success signup-success" role="status">{location.state.signupMessage}</div>}
          <form onSubmit={handleSubmit}>
            <label className="field-label" htmlFor="email">Email</label>
            <div className="input-wrap"><Mail size={18} /><input id="email" name="email" type="email" autoComplete="email" placeholder="you@school.edu" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></div>
            <div className="password-label-row"><label className="field-label" htmlFor="password">Password</label><Link className="text-button" to="/forgot-password" state={{ email: form.email }}>Forgot password?</Link></div>
            <div className="input-wrap"><LockKeyhole size={18} /><input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required /><button className="password-toggle" type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
            <label className="field-label spaced-label" htmlFor="login-phone">Mobile number (optional)</label>
            <input className="text-input" id="login-phone" name="phone" type="tel" autoComplete="tel" placeholder="Mobile number on your account" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} maxLength={30} />
            <div className="password-label-row"><label className="field-label spaced-label" htmlFor="login-code">Sign-up code</label><Link className="text-button" to="/forgot-code" state={{ email: form.email }}>Forgot code?</Link></div>
            <div className="input-wrap"><TicketCheck size={18} /><input id="login-code" name="generatedCode" autoComplete="one-time-code" placeholder="Enter the code saved during sign-up" value={form.generatedCode} onChange={(event) => setForm({ ...form, generatedCode: cleanCode(event.target.value) })} required /></div>
            {form.generatedCode && (
              <div className={`role-detect ${detectedRole ? 'role-detect-ok' : ''}`} role="status" aria-live="polite">
                {detectedRole ? <>Signing in as <strong>{detectedRole}</strong></> : 'Role is detected from the start of your code (for example STU-, TCH-).'}
              </div>
            )}
            {error && <div className="form-error" role="alert">{error}{cooldown > 0 ? ` You can try again in ${cooldown}s.` : ''}</div>}
            {failures >= 3 && cooldown === 0 && (
              <div className="role-detect" role="status">
                Still stuck? Check that the sign-up code is the one saved at registration, or use <Link to="/forgot-password" state={{ email: form.email }}>Forgot password</Link> / <Link to="/forgot-code" state={{ email: form.email }}>Forgot code</Link>. After five wrong attempts an account pauses for a couple of minutes.
              </div>
            )}
            <button className="button button-primary auth-submit" type="submit" disabled={busy || !detectedRole || cooldown > 0}>{busy ? 'Signing in…' : cooldown > 0 ? `Try again in ${cooldown}s` : 'Sign in'}</button>
          </form>
          <p className="form-divider">New to SmartEDU?</p>
          <Link className="button button-secondary auth-submit" to="/register">Create an account</Link>
          {SHOW_QUICK_LINK && (
            <Link className="ql-link" to="/quick" data-testid="quick-login-link"><Zap size={14} /> Quick login (demo accounts)</Link>
          )}
        </div>
      </section>
    </main>
  );
}