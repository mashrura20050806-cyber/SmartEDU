import { BookOpen, CalendarDays, ClipboardCheck, FileText, School, ShieldCheck, UserCog, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import DashboardApi from '../../api/dashboard.api.js';
import PermissionGate from '../../components/common/PermissionGate.jsx';
import RevealHeading, { Highlight } from '../../components/marketing/RevealHeading.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { ROLES } from '../../utils/constants.js';

// Small, hover-only 3D tilt so the overview cards feel tactile rather than flat — the rotation
// rides the pointer position within the card and springs back to flat on leave. Skipped entirely
// on touch devices, which never fire mousemove in a way this could meaningfully use anyway.
const canHover = typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;

// How each module's widget is presented. The widgets themselves (which ones a role gets, in what
// order) come from the server's DashboardFactory, filtered by the permission matrix.
const CARDS = {
  NOTICE: { to: '/app/notices', tone: 'icon-mint', icon: <FileText size={20} />, title: () => 'Notices', summary: (w) => (w.count ? plural(w.count, 'notice') : 'No notices yet.') },
  FILES: { to: '/app/files', tone: 'icon-sage', icon: <ClipboardCheck size={20} />, title: () => 'Class tasks', summary: (w) => (w.count ? plural(w.count, 'task') : 'No tasks yet.') },
  MARKS: {
    to: '/app/marks',
    tone: 'icon-olive',
    icon: <BookOpen size={20} />,
    title: (role) => (role === ROLES.STUDENT ? 'Marks & performance' : 'Exams & marks'),
    summary: (w, role) => (role === ROLES.STUDENT
      ? (w.count ? `${plural(w.count, 'assessment')} marked${w.average != null ? ` · ${w.average}% average` : ''}` : 'No marks yet.')
      : plural(w.count ?? 0, 'assessment')),
  },
  CLASSES: { to: '/app/classes', tone: 'icon-sage', icon: <BookOpen size={20} />, title: () => 'Classes & subjects', summary: (w) => (w.count ? plural(w.count, 'class', 'classes') : 'No classes yet.') },
  USERS: { to: '/app/users', tone: 'icon-mint', icon: <Users size={20} />, title: () => 'People', summary: (w) => `${w.count} active${w.pending ? ` · ${w.pending} awaiting approval` : ''}` },
  SUBJECTS: { to: '/app/subjects', tone: 'icon-sage', icon: <BookOpen size={20} />, title: () => 'Subjects', summary: (w) => plural(w.count ?? 0, 'subject') },
  ASSIGNMENTS: { to: '/app/assignments', tone: 'icon-olive', icon: <UserCog size={20} />, title: () => 'Teacher assignments', summary: (w) => plural(w.count ?? 0, 'assignment') },
  RBAC: { to: '/app/permissions', tone: 'icon-mint', icon: <ShieldCheck size={20} />, title: () => 'Role permissions', summary: (w) => `${w.count} permission rules` },
};

// One overview card. Each item sits in its own list row, so long titles wrap or truncate
// inside the card instead of running into the next line.
function QuickCard({
  to, tone, icon, title, summary, items = [], index = 0,
}) {
  const cardRef = useRef(null);

  function onMouseMove(event) {
    if (!canHover || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    cardRef.current.style.setProperty('--tilt-x', `${(-py * 7).toFixed(2)}deg`);
    cardRef.current.style.setProperty('--tilt-y', `${(px * 7).toFixed(2)}deg`);
  }
  function onMouseEnter() {
    if (!canHover || !cardRef.current) return;
    cardRef.current.style.setProperty('--tilt-lift', '-4px');
  }
  function onMouseLeave() {
    if (!cardRef.current) return;
    cardRef.current.style.setProperty('--tilt-x', '0deg');
    cardRef.current.style.setProperty('--tilt-y', '0deg');
    cardRef.current.style.setProperty('--tilt-lift', '0px');
  }

  // Plain Link, not motion(Link): the grid items already get their entrance (rise-in, staggered
  // by nth-child) from theme.css, and a second, framer-driven animation on the same opacity/transform
  // would just fight that CSS one instead of adding anything. The tilt below is a separate, CSS-
  // variable-driven effect so the two never touch the same property.
  return (
    <Link
      ref={cardRef}
      className="quick-card quick-card-link quick-card-tilt"
      to={to}
      style={{ '--i': index }}
      onMouseMove={onMouseMove}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <span className={`quick-icon ${tone}`}>{icon}</span>
      <div className="quick-card-copy">
        <h3>{title}</h3>
        <p>{summary}</p>
        {items.length > 0 && (
          <ul className="quick-list">
            {items.map((item) => (
              <li key={item.id}>
                {item.priority && <span className={`priority-dot priority-dot-${item.priority}`} aria-hidden="true" />}
                <span className="quick-list-text">{item.text}</span>
                {item.meta && <span className="quick-list-meta">{item.meta}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Link>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    DashboardApi.get()
      .then((result) => { if (active) setDashboard(result.dashboard); })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const widgets = (dashboard?.widgets || []).filter((widget) => CARDS[widget.module]);

  return (
    <div className="dashboard-page">
      <div className="welcome-row">
        <div>
          <RevealHeading as="h1"><span>{greeting()}, <Highlight>{user?.name?.split(' ')[0]}</Highlight></span></RevealHeading>
          {dashboard?.headline?.subtitle && <p className="welcome-subtitle">{dashboard.headline.subtitle}</p>}
        </div>
        <div className="date-chip"><CalendarDays size={17} /><span>{new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date())}</span></div>
      </div>
      <div className="section-heading"><RevealHeading as="h2"><span>Academic overview</span></RevealHeading></div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {/* No wrapper fade here: each card already rises in on its own (theme.css, staggered by --i), and a
          parent fading in at the same time made the first cards look half-finished. */}
      {loading ? (
        <p className="quick-loading" role="status">Loading…</p>
      ) : (
        <section className="quick-grid">
          {widgets.map((widget, index) => {
            const card = CARDS[widget.module];
            return (
              <QuickCard
                key={widget.id}
                index={index}
                to={card.to}
                tone={card.tone}
                icon={card.icon}
                title={card.title(user?.role)}
                summary={widget.unavailable ? 'Unavailable right now.' : card.summary(widget, user?.role)}
                items={widget.items}
              />
            );
          })}
          <PermissionGate module="CLASSES">
            <QuickCard
              index={widgets.length}
              to="/app/class"
              tone="icon-mint"
              icon={<School size={20} />}
              title="My class"
              summary={user?.role === ROLES.STUDENT ? 'Your teachers and class information.' : 'Teachers, class information and student progress.'}
            />
          </PermissionGate>
        </section>
      )}
    </div>
  );
}
