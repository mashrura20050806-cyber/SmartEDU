import { useCallback, useEffect, useMemo, useState } from 'react';
import SectionApi from '../../api/section.api.js';
import SubjectApi from '../../api/subject.api.js';
import TimetableApi from '../../api/timetable.api.js';
import UserApi from '../../api/user.api.js';
import { useAuth } from '../../hooks/useAuth.js';
import { useCan } from '../../hooks/useCan.js';
import { shiftDate, toDateInputValue } from '../../utils/format.js';
import PeriodsEditor from './PeriodsEditor.jsx';
import SectionEditor from './SectionEditor.jsx';
import SubstitutionPanel from './SubstitutionPanel.jsx';
import TimetableGrid, { DAY_NAMES, visibleDays } from './TimetableGrid.jsx';

const KIND_LABEL = { covering: 'Covering', covered: 'Covered', cancelled: 'Cancelled' };

function SectionWeek({ week, today }) {
  const days = visibleDays(week.entries);
  const byKey = (day, period) => week.entries.find((entry) => entry.dayOfWeek === day && entry.periodNumber === period);
  const change = (entry, day) => week.substitutions.find((row) => row.entryId === entry.id && row.date === shiftDate(week.weekStart, day));
  return (
    <TimetableGrid
      periods={week.periods}
      days={days}
      weekStart={week.weekStart}
      today={today}
      cell={(day, period) => {
        const entry = byKey(day, period);
        if (!entry) return null;
        const sub = change(entry, day);
        return (
          <div className={`timetable-cell${sub ? ' has-change' : ''}`}>
            <strong>{entry.subject?.name || 'Lesson'}</strong>
            <span>{sub?.cancelled ? 'Cancelled' : sub?.substitute ? `Cover: ${sub.substitute.name}` : entry.teacher?.name || ''}</span>
            {entry.room && <small>Room {entry.room}</small>}
            {sub?.note && <small>{sub.note}</small>}
          </div>
        );
      }}
    />
  );
}

function StaffWeek({ week, today }) {
  const days = visibleDays(week.slots.map((slot) => ({ dayOfWeek: new Date(`${slot.date}T00:00:00Z`).getUTCDay() })));
  return (
    <>
      {week.leave.length > 0 && <div className="approval-note">You have approved leave: {week.leave.map((range) => `${range.fromDate} to ${range.toDate}`).join(', ')}.</div>}
      <TimetableGrid
        periods={week.periods}
        days={days}
        weekStart={week.weekStart}
        today={today}
        cell={(day, period) => {
          const date = shiftDate(week.weekStart, day);
          const slot = week.slots.find((row) => row.date === date && row.periodNumber === period);
          if (!slot) return null;
          return (
            <div className={`timetable-cell kind-${slot.kind}`}>
              <strong>{slot.subject?.name || 'Lesson'}</strong>
              <span>{slot.section.schoolClass.name} {slot.section.name}</span>
              {slot.room && <small>Room {slot.room}</small>}
              {KIND_LABEL[slot.kind] && <small className="timetable-flag">{KIND_LABEL[slot.kind]}{slot.coveredBy ? ` by ${slot.coveredBy.name}` : ''}</small>}
              {slot.note && <small>{slot.note}</small>}
            </div>
          );
        }}
      />
    </>
  );
}

export default function TimetablePage() {
  const { user } = useAuth();
  const canWrite = useCan('TIMETABLE', 'canWrite');
  const canModify = useCan('TIMETABLE', 'canModify');
  const isStudent = user?.role === 'STUDENT';
  const [tab, setTab] = useState('week');
  const [date, setDate] = useState(toDateInputValue());
  const [sections, setSections] = useState([]);
  const [sectionId, setSectionId] = useState(''); // '' = my own timetable
  const [week, setWeek] = useState(null);
  const [periods, setPeriods] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const today = toDateInputValue();

  useEffect(() => {
    if (isStudent) return;
    SectionApi.list().then((data) => setSections(data.sections)).catch(() => {});
  }, [isStudent]);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    const request = sectionId ? TimetableApi.section(sectionId, date) : TimetableApi.mine(date);
    request
      .then((data) => { setWeek(data); setPeriods(data.periods); })
      .catch((loadError) => setError(loadError.message))
      .finally(() => setLoading(false));
  }, [date, sectionId]);
  useEffect(load, [load]);

  // Material for the editor is only needed once someone opens it.
  useEffect(() => {
    if (tab !== 'edit' || !sectionId) return;
    const section = sections.find((item) => item.id === sectionId);
    Promise.all([SubjectApi.list(), UserApi.list()])
      .then(([subjectData, userData]) => {
        setSubjects(subjectData.subjects.filter((subject) => subject.classId === section?.classId));
        setTeachers(userData.users.filter((person) => ['TEACHER', 'CLASS_TEACHER'].includes(person.role) && person.status === 'ACTIVE'));
      })
      .catch((loadError) => setError(loadError.message));
  }, [tab, sectionId, sections]);

  const tabs = useMemo(() => [
    ['week', 'Week'],
    ...(canWrite ? [['edit', 'Edit lessons']] : []),
    ...(canModify ? [['periods', 'Bell schedule'], ['cover', 'Substitutions']] : []),
  ], [canWrite, canModify]);

  const title = sectionId
    ? (() => { const section = sections.find((item) => item.id === sectionId); return section ? `${section.schoolClass.name} ${section.name}` : 'Class timetable'; })()
    : isStudent ? 'My class timetable' : 'My timetable';

  return (
    <section className="dashboard-page">
      <div className="welcome-row"><div><div className="page-kicker">SCHEDULE</div><h1>{title}</h1><p className="welcome-subtitle">{week ? `Week of ${week.weekStart}` : 'Loading…'}</p></div></div>
      {error && <div className="form-error" role="alert">{error}</div>}

      <div className="timetable-toolbar">
        <div className="filter-tabs" role="tablist">
          {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        {!isStudent && (
          <label className="user-form-field"><span>Show</span>
            <select value={sectionId} onChange={(event) => setSectionId(event.target.value)}>
              <option value="">My own lessons</option>
              {sections.map((section) => <option key={section.id} value={section.id}>{section.schoolClass.name} {section.name}</option>)}
            </select>
          </label>
        )}
        {tab === 'week' && (
          <div className="week-nav">
            <button className="button button-secondary" onClick={() => setDate(shiftDate(date, -7))} aria-label="Previous week">‹</button>
            <button className="button button-secondary" onClick={() => setDate(today)}>This week</button>
            <button className="button button-secondary" onClick={() => setDate(shiftDate(date, 7))} aria-label="Next week">›</button>
          </div>
        )}
      </div>

      {tab === 'week' && (loading ? <p role="status">Loading timetable…</p> : week && (week.kind === 'staff' ? <StaffWeek week={week} today={today} /> : <SectionWeek week={week} today={today} />))}
      {tab === 'edit' && (!sectionId
        ? <p className="empty-state">Choose a class above to edit its weekly lessons.</p>
        : week && week.kind !== 'staff' && <SectionEditor key={`${sectionId}-${week.entries.length}`} sectionId={sectionId} periods={periods} subjects={subjects} teachers={teachers} initialEntries={week.entries} onSaved={(data) => setWeek(data)} />)}
      {tab === 'periods' && <PeriodsEditor periods={periods} onSaved={setPeriods} />}
      {tab === 'cover' && <SubstitutionPanel />}
      <p className="field-help">Weeks start on {DAY_NAMES[0]}. Times are the school's local time.</p>
    </section>
  );
}
