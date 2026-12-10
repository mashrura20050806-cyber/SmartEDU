import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DURATION, EASE_IN } from '../../lib/motion.js';

const ROLE_CHIPS = ['Teacher', 'Student', 'Class Teacher'];
const NAME = 'Nasrin Akter';

function hold(ms) {
  return new Promise((resolve) => { window.setTimeout(resolve, ms); });
}

/**
 * The register page's hero demo. It used to reuse the login page's ProductDemo — a generic "search
 * across the app" loop whose scenes include "send a notice to parents", which makes no sense on a
 * sign-up page. This instead mimics actually filling out *this* form: a role gets picked, a name
 * types itself in, a sign-up code appears, then a success check — looping continuously.
 */
export default function RegisterFormDemo() {
  const [roleIndex, setRoleIndex] = useState(0);
  const [typed, setTyped] = useState('');
  const [codeShown, setCodeShown] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function typeText(text) {
      for (let i = 1; i <= text.length; i += 1) {
        if (cancelled) return;
        setTyped(text.slice(0, i));
        await hold(28 + Math.random() * 26);
      }
    }

    async function run() {
      while (!cancelled) {
        setTyped('');
        setCodeShown(false);
        setDone(false);
        await hold(450);
        if (cancelled) return;
        setRoleIndex((index) => (index + 1) % ROLE_CHIPS.length);
        await hold(550);
        if (cancelled) return;
        await typeText(NAME);
        if (cancelled) return;
        await hold(350);
        setCodeShown(true);
        await hold(650);
        if (cancelled) return;
        setDone(true);
        await hold(1900);
      }
    }
    run();
    return () => { cancelled = true; };
  }, []);

  const role = ROLE_CHIPS[roleIndex];
  const code = `${role.slice(0, 3).toUpperCase()}-DEM${(roleIndex + 1) * 11}`;

  return (
    <div className="demo-card register-demo-card">
      <div className="register-demo-roles">
        {ROLE_CHIPS.map((chip) => (
          <span key={chip} className={`register-demo-chip ${chip === role ? 'register-demo-chip-active' : ''}`}>{chip}</span>
        ))}
      </div>
      <div className="demo-field register-demo-field">
        <span className="demo-field-text">{typed}<span className="demo-caret" /></span>
      </div>
      <div className="register-demo-code-row">
        {codeShown ? (
          <motion.span
            className="register-demo-code"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: DURATION.base, ease: EASE_IN }}
          >
            {code}
          </motion.span>
        ) : (
          <span className="register-demo-code register-demo-code-placeholder">Generating code…</span>
        )}
      </div>
      {done && (
        <motion.div
          className="demo-notice-status"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DURATION.base, ease: EASE_IN }}
        >
          <Check size={16} /> Ready to submit
        </motion.div>
      )}
    </div>
  );
}
