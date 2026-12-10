import { BellRing, Moon } from 'lucide-react';
import { useEffect, useState } from 'react';
import ThemeToggle from '../../components/common/ThemeToggle.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useLocalStorage } from '../../hooks/useLocalStorage.js';
import {
  desktopPermission, isDesktopNotifyEnabled, isDesktopNotifySupported, requestDesktopPermission, setDesktopNotifyEnabled,
} from '../../utils/desktopNotify.js';

const TASK_LEAD_OPTIONS = [
  [6, '6 hours before'],
  [12, '12 hours before'],
  [24, '24 hours before (default)'],
  [48, '48 hours before'],
  [72, '3 days before'],
];
const EXAM_LEAD_OPTIONS = [
  [24, '1 day before'],
  [48, '2 days before (default)'],
  [72, '3 days before'],
  [168, '1 week before'],
];

export default function SettingsPage() {
  const { user } = useAuth();
  const [permission, setPermission] = useState(desktopPermission());
  const [enabled, setEnabled] = useState(isDesktopNotifyEnabled());
  const [taskLeadHours, setTaskLeadHours] = useLocalStorage('smartedu:reminder-lead:task', 24);
  const [examLeadHours, setExamLeadHours] = useLocalStorage('smartedu:reminder-lead:exam', 48);

  useEffect(() => { setPermission(desktopPermission()); }, [enabled]);

  async function toggleDesktop(next) {
    if (next && desktopPermission() !== 'granted') {
      const result = await requestDesktopPermission();
      setPermission(result);
      if (result !== 'granted') return;
    }
    setDesktopNotifyEnabled(next);
    setEnabled(next);
  }

  return (
    <section className="dashboard-page">
      <div className="welcome-row">
        <div>
          <div className="page-kicker">YOUR ACCOUNT</div>
          <h1>Settings</h1>
          <p className="welcome-subtitle">Appearance and reminder preferences, just for you.</p>
        </div>
      </div>

      <div className="editor-card">
        <h3 className="editor-card-title"><Moon size={16} /> Appearance</h3>
        <ThemeToggle />
      </div>

      <div className="editor-card">
        <h3 className="editor-card-title"><BellRing size={16} /> Desktop notifications</h3>
        <p className="field-help">
          When this tab is in the background, important reminders (due tasks, upcoming exams, ungraded work) can also pop up as a desktop notification, not just an in-app one.
        </p>
        {!isDesktopNotifySupported() ? (
          <p className="field-help">Your browser doesn&rsquo;t support desktop notifications.</p>
        ) : (
          <>
            <label className="check-field">
              <input type="checkbox" checked={enabled} onChange={(event) => toggleDesktop(event.target.checked)} />
              <span>Enable desktop notifications<small>{permission === 'denied' ? 'Blocked in your browser settings - you\'ll need to allow it there first.' : 'You\'ll be asked to allow this once.'}</small></span>
            </label>
          </>
        )}
      </div>

      {(user?.role === 'STUDENT' || ['TEACHER', 'CLASS_TEACHER'].includes(user?.role)) && (
        <div className="editor-card">
          <h3 className="editor-card-title">Reminder timing</h3>
          <p className="field-help">Choose how much advance notice you want for the recurring reminders.</p>
          {user?.role === 'STUDENT' && (
            <>
              <label className="side-field">
                <span>Remind me about a task that's due</span>
                <select value={taskLeadHours} onChange={(event) => setTaskLeadHours(Number(event.target.value))}>
                  {TASK_LEAD_OPTIONS.map(([hours, label]) => <option key={hours} value={hours}>{label}</option>)}
                </select>
              </label>
              <label className="side-field">
                <span>Remind me about an exam that's</span>
                <select value={examLeadHours} onChange={(event) => setExamLeadHours(Number(event.target.value))}>
                  {EXAM_LEAD_OPTIONS.map(([hours, label]) => <option key={hours} value={hours}>{label}</option>)}
                </select>
              </label>
            </>
          )}
          {['TEACHER', 'CLASS_TEACHER'].includes(user?.role) && (
            <p className="field-help">You&rsquo;ll be reminded of ungraded submissions every 10 minutes while the app is open.</p>
          )}
        </div>
      )}
    </section>
  );
}
