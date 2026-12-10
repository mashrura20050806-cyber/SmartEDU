import { useCallback, useEffect, useState } from 'react';
import TimetableApi from '../../api/timetable.api.js';
import { DAY_NAMES } from './TimetableGrid.jsx';
import { toDateInputValue } from '../../utils/format.js';

function Arrange({ lesson, onDone }) {
  const [teachers, setTeachers] = useState([]);
  const [choice, setChoice] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    TimetableApi.availableTeachers(lesson.date, lesson.periodNumber).then((data) => setTeachers(data.teachers)).catch((e) => setError(e.message));
  }, [lesson]);

  async function submit(cancelled) {
    setBusy(true);
    setError('');
    try {
      await TimetableApi.createSubstitution({ entryId: lesson.id, date: lesson.date, cancelled, substituteId: cancelled ? null : choice || null, note: note || null });
      onDone();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="substitution-arrange">
      {error && <div className="form-error" role="alert">{error}</div>}
      <select aria-label="Substitute teacher" value={choice} onChange={(event) => setChoice(event.target.value)}>
        <option value="">Choose a free teacher…</option>
        {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
      </select>
      <input aria-label="Note" placeholder="Note (optional)" maxLength="200" value={note} onChange={(event) => setNote(event.target.value)} />
      <button type="button" className="button button-primary" disabled={busy || !choice} onClick={() => submit(false)}>Assign</button>
      <button type="button" className="button button-secondary" disabled={busy} onClick={() => submit(true)}>Cancel lesson</button>
    </div>
  );
}

const lessonLabel = (lesson) => `${DAY_NAMES[lesson.dayOfWeek]} ${lesson.date} · period ${lesson.periodNumber} · ${lesson.section.schoolClass.name} ${lesson.section.name} · ${lesson.subject?.name || 'Lesson'}`;

/** Leadership: lessons left uncovered by approved leave, plus substitutions already arranged for the next two weeks. */
export default function SubstitutionPanel() {
  const [uncovered, setUncovered] = useState([]);
  const [arranged, setArranged] = useState([]);
  const [open, setOpen] = useState('');
  const [error, setError] = useState('');
  const from = toDateInputValue();

  const load = useCallback(() => {
    setError('');
    Promise.all([TimetableApi.uncovered(from), TimetableApi.substitutions(from)])
      .then(([need, done]) => { setUncovered(need.lessons); setArranged(done.substitutions); setOpen(''); })
      .catch((loadError) => setError(loadError.message));
  }, [from]);
  useEffect(load, [load]);

  async function remove(id) {
    try { await TimetableApi.deleteSubstitution(id); load(); } catch (removeError) { setError(removeError.message); }
  }

  return (
    <div className="substitution-panel">
      {error && <div className="form-error" role="alert">{error}</div>}
      <h3>Needs cover (approved leave)</h3>
      {!uncovered.length ? <p className="empty-state">No lessons are waiting for cover in the next two weeks.</p> : (
        <ul className="plain-list">{uncovered.map((lesson) => (
          <li key={`${lesson.id}-${lesson.date}`}>
            <div><strong>{lessonLabel(lesson)}</strong><small> · {lesson.teacher?.name} is away</small></div>
            {open === `${lesson.id}-${lesson.date}`
              ? <Arrange lesson={lesson} onDone={load} />
              : <button className="button button-secondary" onClick={() => setOpen(`${lesson.id}-${lesson.date}`)}>Arrange cover</button>}
          </li>
        ))}</ul>
      )}
      <h3>Arranged changes</h3>
      {!arranged.length ? <p className="empty-state">None.</p> : (
        <ul className="plain-list">{arranged.map((row) => (
          <li key={row.id}>
            <div><strong>{lessonLabel({ ...row.entry, date: row.date })}</strong><small> · {row.cancelled ? 'Cancelled' : `Cover: ${row.substitute?.name || '—'}`}{row.note ? ` · ${row.note}` : ''}</small></div>
            <button className="text-button" onClick={() => remove(row.id)}>Remove</button>
          </li>
        ))}</ul>
      )}
    </div>
  );
}
