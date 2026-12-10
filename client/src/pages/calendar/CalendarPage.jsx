import { CalendarDays, ChevronLeft, ChevronRight, ClipboardList, GraduationCap, PartyPopper } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import FileApi from '../../api/file.api.js';
import MarksApi from '../../api/marks.api.js';
import SubmissionApi from '../../api/submission.api.js';
import {
  hasOfficialList, holidaysByDate, holidayTypeLabel, isWeeklyHoliday,
} from '../../data/bangladeshHolidays.js';
import { useAuth } from '../../hooks/useAuth.js';
import { ROLES } from '../../utils/constants.js';
import { formatTime } from '../../utils/formatDate.js';
import { dueLabel, studentTaskState } from '../../utils/taskState.js';

const DAY = 86400000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LAYERS = [
  { key: 'holidays', label: 'Holidays' },
  { key: 'exams', label: 'Exams' },
  { key: 'tasks', label: 'Assignments' },
];

const pad = (value) => String(value).padStart(2, '0');
const keyOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const fromKey = (key) => { const [year, month, day] = key.split('-').map(Number); return new Date(year, month - 1, day); };
const addDays = (key, days) => { const date = fromKey(key); date.setDate(date.getDate() + days); return keyOf(date); };
const longDate = (key) => fromKey(key).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** Six weeks starting on a Sunday that contain the month, so the grid never changes height. */
function monthCells(year, month) {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return { key: keyOf(date), date, inMonth: date.getMonth() === month };
  });
}

function urgencyTone(date, now) {
  const diff = new Date(date).getTime() - now;
  if (diff < 0) return 'danger';
  if (diff < DAY) return 'warn';
  if (diff < 3 * DAY) return 'neutral';
  return 'ok';
}

export default function CalendarPage() {
  const { user } = useAuth();
  // Assignment due dates are the student's to-do list; staff set them and review them from Files & tasks.
  const showTasks = user?.role === ROLES.STUDENT;
  const todayKey = keyOf(new Date());
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [selected, setSelected] = useState(todayKey);
  const [layers, setLayers] = useState({ holidays: true, exams: true, tasks: true });
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const gridRef = useRef(null);
  const focusAfterMove = useRef(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      MarksApi.listExams().catch(() => ({ exams: [] })),
      showTasks ? FileApi.list('TASK').catch(() => ({ files: [] })) : Promise.resolve({ files: [] }),
      showTasks ? SubmissionApi.myAll().catch(() => ({ submissions: [] })) : Promise.resolve({ submissions: [] }),
    ])
      .then(([{ exams }, { files: tasks }, { submissions }]) => {
        const mine = Object.fromEntries((submissions || []).map((submission) => [submission.fileId, submission]));
        if (!active) return;
        const examItems = (exams || []).filter((exam) => exam.examDate).map((exam) => ({
          id: `exam-${exam.id}`, kind: 'exam', title: exam.title, subtitle: exam.subject?.name, date: exam.examDate,
        }));
        const taskItems = (tasks || []).filter((task) => task.dueAt && studentTaskState(task, mine[task.id]).key !== 'done').map((task) => ({
          id: `task-${task.id}`, kind: 'task', title: task.title, subtitle: 'Assignment due', date: task.dueAt, link: `/app/tasks/${task.id}`,
        }));
        setItems([...examItems, ...taskItems].sort((a, b) => new Date(a.date) - new Date(b.date)));
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [showTasks]);

  // Holidays for the visible year and its neighbours (the grid shows a few days of the adjacent months).
  const holidays = useMemo(() => holidaysByDate([viewYear - 1, viewYear, viewYear + 1]), [viewYear]);
  const itemsByDay = useMemo(() => {
    const byDay = new Map();
    items.forEach((item) => {
      const key = keyOf(new Date(item.date));
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key).push(item);
    });
    return byDay;
  }, [items]);
  const cells = useMemo(() => monthCells(viewYear, viewMonth), [viewYear, viewMonth]);

  const eventsOn = (key) => ({
    holidays: layers.holidays ? holidays.get(key) || [] : [],
    exams: layers.exams ? (itemsByDay.get(key) || []).filter((item) => item.kind === 'exam') : [],
    tasks: layers.tasks && showTasks ? (itemsByDay.get(key) || []).filter((item) => item.kind === 'task') : [],
  });

  function goTo(key, { focus = false } = {}) {
    const date = fromKey(key);
    setSelected(key);
    setViewYear(date.getFullYear());
    setViewMonth(date.getMonth());
    focusAfterMove.current = focus;
  }

  function shiftMonth(delta) {
    const target = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(target.getFullYear());
    setViewMonth(target.getMonth());
    // Keep the selection inside the month being looked at.
    const day = Math.min(fromKey(selected).getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate());
    setSelected(keyOf(new Date(target.getFullYear(), target.getMonth(), day)));
  }

  // Arrow-key navigation moves focus to the newly selected day once the grid has re-rendered.
  useEffect(() => {
    if (!focusAfterMove.current) return;
    focusAfterMove.current = false;
    gridRef.current?.querySelector(`[data-day="${selected}"]`)?.focus();
  }, [selected, viewMonth, viewYear]);

  function onGridKey(event) {
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (moves[event.key]) {
      event.preventDefault();
      goTo(addDays(selected, moves[event.key]), { focus: true });
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      const target = new Date(fromKey(selected).getFullYear(), fromKey(selected).getMonth() + (event.key === 'PageUp' ? -1 : 1), 1);
      const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      goTo(keyOf(new Date(target.getFullYear(), target.getMonth(), Math.min(fromKey(selected).getDate(), lastDay))), { focus: true });
    } else if (event.key === 'Home') {
      event.preventDefault();
      goTo(keyOf(new Date(viewYear, viewMonth, 1)), { focus: true });
    } else if (event.key === 'End') {
      event.preventDefault();
      goTo(keyOf(new Date(viewYear, viewMonth + 1, 0)), { focus: true });
    }
  }

  const upcomingHolidays = useMemo(() => {
    const all = holidaysByDate([fromKey(todayKey).getFullYear(), fromKey(todayKey).getFullYear() + 1]);
    const seen = new Set();
    return [...all.entries()]
      .filter(([key]) => key >= todayKey)
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([key, list]) => list.filter((holiday) => holiday.type === 'general').map((holiday) => ({ ...holiday, key })))
      .filter((holiday) => !seen.has(holiday.name) && seen.add(holiday.name))
      .slice(0, 5);
  }, [todayKey]);

  const selectedDate = fromKey(selected);
  const selectedEvents = eventsOn(selected);
  const selectedHasAny = selectedEvents.holidays.length + selectedEvents.exams.length + selectedEvents.tasks.length > 0;
  const weekly = isWeeklyHoliday(selectedDate);
  const years = Array.from({ length: 7 }, (_, index) => new Date().getFullYear() - 2 + index);
  const lacksList = !hasOfficialList(viewYear);
  const anyMoon = [...holidays.values()].flat().some((holiday) => holiday.moon && holiday.date.startsWith(String(viewYear)));

  return (
    <section className="dashboard-page">
      <div className="welcome-row">
        <div>
          <div className="page-kicker">SCHEDULE</div>
          <h1>Calendar</h1>
          <p className="welcome-subtitle">{showTasks ? 'Bangladesh holidays, exam dates and the assignments you still need to turn in.' : 'Bangladesh holidays and the exam dates for your classes.'}</p>
        </div>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}

      <div className="cal-layout">
        <div className="cal-card">
          <div className="cal-toolbar">
            <div className="cal-nav">
              <button type="button" className="icon-button" aria-label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft size={18} /></button>
              <button type="button" className="icon-button" aria-label="Next month" onClick={() => shiftMonth(1)}><ChevronRight size={18} /></button>
            </div>
            <h2 className="cal-title" aria-live="polite">{MONTHS[viewMonth]} {viewYear}</h2>
            <span className="toolbar-spacer" />
            <select className="range-select" aria-label="Month" value={viewMonth} onChange={(event) => { setViewMonth(Number(event.target.value)); setSelected(keyOf(new Date(viewYear, Number(event.target.value), 1))); }}>
              {MONTHS.map((month, index) => <option key={month} value={index}>{month}</option>)}
            </select>
            <select className="range-select" aria-label="Year" value={viewYear} onChange={(event) => { setViewYear(Number(event.target.value)); setSelected(keyOf(new Date(Number(event.target.value), viewMonth, 1))); }}>
              {(years.includes(viewYear) ? years : [...years, viewYear].sort()).map((year) => <option key={year} value={year}>{year}</option>)}
            </select>
            <button type="button" className="button button-secondary" onClick={() => goTo(todayKey)}>Today</button>
          </div>

          <div className="cal-layers" role="group" aria-label="Show on calendar">
            {LAYERS.filter((layer) => layer.key !== 'tasks' || showTasks).map((layer) => (
              <button
                type="button"
                key={layer.key}
                className={`cal-layer cal-layer-${layer.key} ${layers[layer.key] ? 'is-on' : ''}`}
                aria-pressed={layers[layer.key]}
                onClick={() => setLayers((current) => ({ ...current, [layer.key]: !current[layer.key] }))}
              ><span className="cal-dot" aria-hidden="true" /> {layer.label}</button>
            ))}
          </div>

          <div className="cal-grid" role="grid" aria-label={`${MONTHS[viewMonth]} ${viewYear}`} ref={gridRef} onKeyDown={onGridKey}>
            <div className="cal-row cal-head" role="row">
              {WEEKDAYS.map((day, index) => <div key={day} role="columnheader" className={index >= 5 ? 'is-weekend' : ''}>{day}</div>)}
            </div>
            {Array.from({ length: 6 }, (_, week) => (
              <div className="cal-row" role="row" key={week}>
                {cells.slice(week * 7, week * 7 + 7).map((cell) => {
                  const events = eventsOn(cell.key);
                  const isSelected = cell.key === selected;
                  const label = [
                    longDate(cell.key),
                    ...events.holidays.map((holiday) => holiday.name),
                    ...events.exams.map((exam) => `Exam: ${exam.title}`),
                    ...events.tasks.map((task) => `Due: ${task.title}`),
                  ].join('. ');
                  return (
                    <button
                      type="button"
                      role="gridcell"
                      key={cell.key}
                      data-day={cell.key}
                      tabIndex={isSelected ? 0 : -1}
                      aria-selected={isSelected}
                      aria-current={cell.key === todayKey ? 'date' : undefined}
                      aria-label={label}
                      className={[
                        'cal-cell',
                        cell.inMonth ? '' : 'is-outside',
                        isWeeklyHoliday(cell.date) ? 'is-weekend' : '',
                        events.holidays.some((holiday) => holiday.type !== 'school') ? 'is-holiday' : '',
                        events.holidays.length && events.holidays.every((holiday) => holiday.type === 'school') ? 'is-school-break' : '',
                        cell.key === todayKey ? 'is-today' : '',
                        isSelected ? 'is-selected' : '',
                      ].join(' ')}
                      onClick={() => goTo(cell.key)}
                    >
                      <span className="cal-num">{cell.date.getDate()}</span>
                      {events.holidays[0] && <span className="cal-pill cal-pill-holiday">{events.holidays[0].name}</span>}
                      {(events.exams.length > 0 || events.tasks.length > 0) && (
                        <span className="cal-markers">
                          {events.exams.length > 0 && <span className="cal-chip cal-chip-exam"><GraduationCap size={11} aria-hidden="true" />{events.exams.length}</span>}
                          {events.tasks.length > 0 && <span className="cal-chip cal-chip-task"><ClipboardList size={11} aria-hidden="true" />{events.tasks.length}</span>}
                        </span>
                      )}
                      {events.holidays.length > 1 && <span className="cal-more">+{events.holidays.length - 1}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="field-help cal-legend">
            Friday and Saturday are weekly holidays. Use the arrow keys to move between days, PageUp / PageDown for months.
          </p>
          {lacksList && <p className="field-help">The government has not published the full holiday list for {viewYear} yet, so only the fixed-date national days are shown.</p>}
          {anyMoon && <p className="field-help">Eid, Shab-e-Barat, Ashura and other dates that depend on moon sighting may move by a day when announced.</p>}
        </div>

        <aside className="cal-side">
          <div className="cal-card" aria-live="polite">
            <div className="page-kicker">{selected === todayKey ? 'TODAY' : 'SELECTED DAY'}</div>
            <h3 className="cal-day-title">{longDate(selected)}</h3>
            {loading && <p role="status">Loading your schedule…</p>}
            {selectedEvents.holidays.map((holiday, index) => (
              <div className="cal-event" key={`h-${index}`}>
                <span className="task-icon"><PartyPopper size={18} /></span>
                <div className="post-copy">
                  <strong>{holiday.name}</strong>
                  <span>{holidayTypeLabel[holiday.type]}{holiday.moon ? ' · date may shift with the moon' : ''}</span>
                </div>
              </div>
            ))}
            {selectedEvents.exams.map((exam) => (
              <div className="cal-event" key={exam.id}>
                <span className="task-icon"><GraduationCap size={18} /></span>
                <div className="post-copy"><strong>{exam.title}</strong><span>{[exam.subtitle, formatTime(exam.date)].filter(Boolean).join(' · ')}</span></div>
              </div>
            ))}
            {selectedEvents.tasks.map((task) => (
              <div className="cal-event" key={task.id}>
                <span className="task-icon task-icon-material"><ClipboardList size={18} /></span>
                <div className="post-copy">
                  <strong><Link to={task.link}>{task.title}</Link></strong>
                  <span>Due {formatTime(task.date)}</span>
                </div>
                <span className={`badge badge-${urgencyTone(task.date, Date.now())}`}><CalendarDays size={12} /> {dueLabel(task.date)}</span>
              </div>
            ))}
            {weekly && <p className="cal-note">{selectedDate.getDay() === 5 ? 'Friday' : 'Saturday'} is a weekly holiday.</p>}
            {!selectedHasAny && !weekly && !loading && <p className="cal-note">Nothing scheduled for this day.</p>}
          </div>

          <div className="cal-card">
            <h3 className="cal-side-title">Coming up: holidays</h3>
            <ul className="cal-upcoming">
              {upcomingHolidays.map((holiday) => (
                <li key={`${holiday.key}-${holiday.name}`}>
                  <button type="button" onClick={() => goTo(holiday.key)}>
                    <strong>{holiday.name}</strong>
                    <span>{fromKey(holiday.key).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </section>
  );
}
