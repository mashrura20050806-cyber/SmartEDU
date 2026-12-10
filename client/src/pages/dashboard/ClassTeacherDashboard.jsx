import { BookOpen, CalendarDays, ClipboardCheck, FileText } from 'lucide-react';
import { Link } from 'react-router-dom';
import dashboardFactory from '../../factories/dashboardFactory.jsx';
import { useDashboardWidgets } from '../../hooks/useDashboardWidgets.js';
import StrugglingStudentsWidget from '../../components/dashboard/StrugglingStudentsWidget.jsx';

export default function ClassTeacherDashboard() {
  const { kicker, welcome, detail } = dashboardFactory('CLASS_TEACHER');
  const { data, errors, loading, canViewNotices, canViewFiles, canViewMarks, canViewClasses } = useDashboardWidgets();

  return (
    <div className="dashboard-page">
      <div className="welcome-row">
        <div>
          <span className="eyebrow"><span />{kicker}</span>
          <h1>{welcome}</h1>
          <p>{detail}</p>
        </div>
        <div className="date-chip">
          <CalendarDays size={17} />
          <span>{new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date())}</span>
        </div>
      </div>
      <div className="section-heading"><h2>Academic overview</h2></div>
      {loading && <p role="status">Loading your updates…</p>}
      {errors.length > 0 && <div className="form-error" role="alert">{errors.join(' ')}</div>}
      <section className="quick-grid">
        {canViewNotices && (
          <Link className="quick-card quick-card-link" to="/app/notices">
            <span className="quick-icon icon-mint"><FileText size={20} /></span>
            <div className="quick-card-copy">
              <h3>Notices</h3>
              <p>{data.notices.length ? `${data.notices.length} notice${data.notices.length === 1 ? '' : 's'}` : 'No notices yet.'}</p>
              {data.notices.slice(0, 2).map((notice) => <small key={notice.id}>{notice.title}</small>)}
            </div>
          </Link>
        )}
        {canViewFiles && (
          <Link className="quick-card quick-card-link" to="/app/files">
            <span className="quick-icon icon-sage"><ClipboardCheck size={20} /></span>
            <div className="quick-card-copy">
              <h3>Class tasks</h3>
              <p>{data.tasks.length ? `${data.tasks.length} task${data.tasks.length === 1 ? '' : 's'}` : 'No tasks yet.'}</p>
              {data.tasks.slice(0, 2).map((task) => (
                <small key={task.id}>{task.title}{task.dueAt && ` Due ${new Date(task.dueAt).toLocaleDateString()}`}</small>
              ))}
            </div>
          </Link>
        )}
        {canViewMarks && (
          <Link className="quick-card quick-card-link" to="/app/marks">
            <span className="quick-icon icon-olive"><BookOpen size={20} /></span>
            <div className="quick-card-copy">
              <h3>Exams & marks</h3>
              <p>{data.exams.length} assessment{data.exams.length === 1 ? '' : 's'}</p>
            </div>
          </Link>
        )}
        {canViewClasses && (
          <Link className="quick-card quick-card-link" to="/app/classes">
            <span className="quick-icon icon-sage"><BookOpen size={20} /></span>
            <div className="quick-card-copy">
              <h3>Classes & subjects</h3>
              <p>{data.classes.length ? `${data.classes.length} class${data.classes.length === 1 ? '' : 'es'}` : 'No classes yet.'}</p>
            </div>
          </Link>
        )}
      </section>
      <StrugglingStudentsWidget />
    </div>
  );
}
