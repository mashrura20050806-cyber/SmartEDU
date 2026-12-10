import { ArrowLeft, Copy, Eye, EyeOff, GraduationCap, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ApiClient from '../../api/ApiClient.js';
import DiaTextReveal from '../../components/marketing/DiaTextReveal.jsx';
import RegisterFormDemo from '../../components/marketing/RegisterFormDemo.jsx';
import SquircleSelect from '../../components/ui/SquircleSelect.jsx';
import { useAuth } from '../../hooks/useAuth.js';

// Brand-green shimmer for the headline, a warmer gold for the one word getting the "highlight".
const HERO_SWEEP = ['#2f6f58', '#8eb69b', '#d8ecdd', '#f2f8f2'];
const HIGHLIGHT_SWEEP = ['#c98f2a', '#ffcf73', '#fff1cf'];

const roles = [
  ['ADMIN', 'Admin'],
  ['PRINCIPAL', 'Principal'],
  ['TEACHER', 'Teacher'],
  ['CLASS_TEACHER', 'Class Teacher'],
  ['ASSISTANT', 'Assistant'],
  ['STUDENT', 'Student'],
];

const initialForm = {
  name: '', institutionalId: '', phone: '', guardianPhone: '', guardianEmail: '', rollNumber: '',
  classId: '', sectionId: '', email: '', password: '', confirmPassword: '',
};

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState('');
  const [reservation, setReservation] = useState(null);
  const [classes, setClasses] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const requestNumber = useRef(0);

  useEffect(() => {
    ApiClient.get('/auth/registration-options')
      .then(({ classes: options }) => setClasses(options))
      .catch((loadError) => setError(loadError.message));
  }, []);

  async function generateCode(selectedRole) {
    const currentRequest = ++requestNumber.current;
    setReservation(null);
    setError('');
    setCopyMessage('');
    if (!selectedRole) return;

    try {
      const generated = await ApiClient.post('/auth/generate-code', { role: selectedRole });
      if (currentRequest === requestNumber.current) setReservation(generated);
    } catch (generationError) {
      if (currentRequest === requestNumber.current) setError(generationError.message);
    }
  }

  useEffect(() => () => {
    requestNumber.current += 1;
  }, []);

  function handleRoleChange(event) {
    const selectedRole = event.target.value;
    setRole(selectedRole);
    setMessage('');
    setError('');
    generateCode(selectedRole);
  }

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
    setMessage('');
  }

  const validForm = Boolean(
    role
    && reservation?.code
    && reservation?.reservationId
    && form.name.trim().length >= 2
    && form.institutionalId.trim()
    && form.phone.trim().length >= 7
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())
    && form.password.length >= 8
    && form.password === form.confirmPassword
    && (role !== 'STUDENT' || (
      form.rollNumber.trim()
      && form.guardianPhone.trim().length >= 7
      && form.classId
      && form.sectionId
    )),
  );

  async function handleCopyCode() {
    if (!reservation?.code) return;
    try {
      await navigator.clipboard.writeText(reservation.code);
      setCopyMessage('Code copied.');
    } catch {
      setCopyMessage('Could not access the clipboard. Select and copy the code manually.');
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!validForm || busy) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const { guardianPhone, guardianEmail, rollNumber, classId, sectionId, ...accountForm } = form;
      const result = await register({
        ...accountForm,
        ...(role === 'STUDENT' ? { guardianPhone, guardianEmail, rollNumber, classId, sectionId } : {}),
        role,
        codeReservationId: reservation.reservationId,
        generatedCode: reservation.code,
      });
      navigate('/login', {
        replace: true,
        state: {
          signupMessage: result.message,
          email: form.email,
          role,
        },
      });
    } catch (registerError) {
      setError(registerError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page register-page">
      <aside className="auth-story">
        <div className="auth-brand"><span className="brand-mark"><GraduationCap size={20} /></span><span>SmartEDU</span></div>
        <div className="story-content">
          <div className="eyebrow"><span />JOIN YOUR SCHOOL ON SMARTEDU</div>
          <h1>
            <DiaTextReveal text="Set up your account," colors={HERO_SWEEP} textColor="#f2f8f2" duration={1.1} delay={0.15} />
            <br />
            in a couple of <DiaTextReveal text="minutes" colors={HIGHLIGHT_SWEEP} textColor="#ffe8b8" duration={0.9} delay={1.15} />.
          </h1>
          <p>Pick your role, generate a sign-up code, and you&rsquo;re in — staff accounts just need a quick nod from an administrator first.</p>
          <RegisterFormDemo />
        </div>
        <div className="story-footer"><span>TRUSTED BY TEACHERS &amp; STAFF</span><span>SMARTEDU</span></div>
      </aside>
      <section className="auth-form-side">
        <div className="auth-mobile-title"><span className="brand-mark"><GraduationCap size={20} /></span><strong>SmartEDU</strong></div>
        <div className="auth-form-wrap register-form-wrap">
          <Link to="/login" className="back-link"><ArrowLeft size={14} />Back to sign in</Link>
          <h2 className="signup-heading">Create account
            <SquircleSelect
              className="signup-role-squircle"
              ariaLabel="Sign up as"
              value={role}
              onChange={(nextRole) => handleRoleChange({ target: { value: nextRole } })}
              placeholder="Select role"
              options={roles.map(([value, label]) => ({ value, label }))}
            />
          </h2>
          <form onSubmit={handleSubmit}>
            <label className="field-label" htmlFor="generated-code">Sign-up code</label>
            <div className="generated-code-row">
              <input className="text-input code-input" id="generated-code" value={reservation?.code || ''} placeholder={role ? 'Generating secure code…' : 'Select a role to generate your code'} readOnly aria-describedby="code-note" />
              <button className="button button-secondary code-copy" type="button" onClick={handleCopyCode} disabled={!reservation?.code} aria-label="Copy generated code"><Copy size={16} /><span>Copy</span></button>
            </div>
            <div className="code-help-row"><small id="code-note" className="field-help">Save this code for sign-in.</small>{role && <button className="text-button" type="button" onClick={() => generateCode(role)} disabled={busy}><RefreshCw size={13} /> Generate new code</button>}</div>
            {copyMessage && <div className="copy-message" role="status">{copyMessage}</div>}

            <label className="field-label spaced-label" htmlFor="name">Full Name</label>
            <input className="text-input" id="name" name="name" autoComplete="name" placeholder="Your full name" value={form.name} onChange={updateField} required minLength={2} maxLength={100} />
            <label className="field-label spaced-label" htmlFor="institutionalId">Institutional ID</label>
            <input className="text-input" id="institutionalId" name="institutionalId" placeholder="Your school ID" value={form.institutionalId} onChange={updateField} required maxLength={50} />
            <label className="field-label spaced-label" htmlFor="register-phone">Mobile number</label>
            <input className="text-input" id="register-phone" name="phone" type="tel" autoComplete="tel" placeholder="Your mobile number" value={form.phone} onChange={updateField} required minLength={7} maxLength={30} />
            {role === 'STUDENT' && (
              <>
                <label className="field-label spaced-label" htmlFor="student-roll">Roll number</label>
                <input className="text-input" id="student-roll" name="rollNumber" placeholder="Roll number in your section" value={form.rollNumber} onChange={updateField} required maxLength={30} />
                <label className="field-label spaced-label" htmlFor="guardian-phone">Guardian phone number</label>
                <input className="text-input" id="guardian-phone" name="guardianPhone" type="tel" autoComplete="tel" placeholder="Guardian mobile number" value={form.guardianPhone} onChange={updateField} required minLength={7} maxLength={30} />
                <label className="field-label spaced-label" htmlFor="guardian-email">Guardian email (optional)</label>
                <input className="text-input" id="guardian-email" name="guardianEmail" type="email" autoComplete="off" placeholder="Used only to tell them if you are marked absent" value={form.guardianEmail} onChange={updateField} maxLength={254} />
                <label className="field-label spaced-label" htmlFor="student-class">Class</label>
                <SquircleSelect
                  id="student-class"
                  value={form.classId}
                  onChange={(value) => setForm((current) => ({ ...current, classId: value, sectionId: '' }))}
                  placeholder="Select class"
                  options={classes.map((schoolClass) => ({ value: schoolClass.id, label: `${schoolClass.name} · ${schoolClass.academicYear}` }))}
                />
                <label className="field-label spaced-label" htmlFor="student-section">Section</label>
                <SquircleSelect
                  id="student-section"
                  value={form.sectionId}
                  onChange={(value) => setForm((current) => ({ ...current, sectionId: value }))}
                  placeholder="Select section"
                  disabled={!form.classId}
                  options={(classes.find((schoolClass) => schoolClass.id === form.classId)?.sections || []).map((section) => ({ value: section.id, label: section.name }))}
                />
                {!classes.length && <div className="approval-note">No classes are available for registration yet. Ask an administrator to set up classes and sections.</div>}
              </>
            )}
            <label className="field-label spaced-label" htmlFor="register-email">Email</label>
            <input className="text-input" id="register-email" name="email" type="email" autoComplete="email" placeholder="you@school.edu" value={form.email} onChange={updateField} required maxLength={254} />
            <label className="field-label spaced-label" htmlFor="register-password">Password</label>
            <div className="input-wrap register-password-wrap">
              <input id="register-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} placeholder="At least 8 characters" value={form.password} onChange={updateField} required />
              <button className="password-toggle" type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            </div>
            <label className="field-label spaced-label" htmlFor="confirm-password">Confirm Password</label>
            <div className="input-wrap register-password-wrap">
              <input id="confirm-password" name="confirmPassword" type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} placeholder="Re-enter your password" value={form.confirmPassword} onChange={updateField} required />
              <button className="password-toggle" type="button" onClick={() => setShowConfirmPassword((visible) => !visible)} aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}>{showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            </div>
            {form.confirmPassword && form.password !== form.confirmPassword && <div className="field-help field-validation" role="status">Passwords do not match.</div>}
            {error && <div className="form-error" role="alert">{error}</div>}
            {message && <div className="form-success" role="status">{message}</div>}
            {role && <div className="approval-note">Every new account needs approval from a school administrator before you can sign in.</div>}
            <button className="button button-primary auth-submit register-submit" type="submit" disabled={!validForm || busy}>{busy ? 'Creating account…' : 'Create account'}</button>
          </form>
        </div>
      </section>
    </main>
  );
}
