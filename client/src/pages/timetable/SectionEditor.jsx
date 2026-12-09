import { useMemo, useState } from 'react';
import TimetableApi from '../../api/timetable.api.js';
import TimetableGrid, { DAY_NAMES } from './TimetableGrid.jsx';

const key = (day, period) => `${day}:${period}`;

/** Pick a subject, teacher and room for every slot of one section's week, then save the whole week at once. */
export default function SectionEditor({ sectionId, periods, subjects, teachers, initialEntries, onSaved }) {
  const [cells, setCells] = useState(() => Object.fromEntries(initialEntries.map((entry) => [
    key(entry.dayOfWeek, entry.periodNumber),
    { subjectId: entry.subject?.id || '', teacherId: entry.teacher?.id || '', room: entry.room || '' },
  ])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const days = useMemo(() => [0, 1, 2, 3, 4, 5, 6].filter((day) => day <= 4 || Object.keys(cells).some((k) => k.startsWith(`${day}:`))), [cells]);

  const change = (day, period, changes) => {
    setSaved(false);
    setCells((current) => {
      const next = { ...current, [key(day, period)]: { subjectId: '', teacherId: '', room: '', ...current[key(day, period)], ...changes } };
      const cell = next[key(day, period)];
      if (!cell.subjectId && !cell.teacherId && !cell.room) delete next[key(day, period)];
      return next;
    });
  };

  async function save() {
    setBusy(true);
    setError('');
    try {
      const entries = Object.entries(cells).map(([slot, cell]) => {
        const [dayOfWeek, periodNumber] = slot.split(':').map(Number);
        return { dayOfWeek, periodNumber, subjectId: cell.subjectId || null, teacherId: cell.teacherId || null, room: cell.room || null };
      });
      const data = await TimetableApi.saveSection(sectionId, entries);
      setSaved(true);
      onSaved(data);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="timetable-editor">
      {error && <div className="form-error" role="alert">{error}</div>}
      {saved && <div className="form-success" role="status">Timetable saved. Students and teachers were notified.</div>}
      <TimetableGrid
        periods={periods}
        days={days}
        cell={(day, period) => {
          const cell = cells[key(day, period)] || { subjectId: '', teacherId: '', room: '' };
          return (
            <div className="timetable-cell-edit">
              <select aria-label={`${DAY_NAMES[day]} period ${period} subject`} value={cell.subjectId} onChange={(event) => change(day, period, { subjectId: event.target.value })}>
                <option value="">— free —</option>
                {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
              </select>
              <select aria-label={`${DAY_NAMES[day]} period ${period} teacher`} value={cell.teacherId} onChange={(event) => change(day, period, { teacherId: event.target.value })}>
                <option value="">No teacher</option>
                {teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
              </select>
              <input aria-label={`${DAY_NAMES[day]} period ${period} room`} maxLength="40" placeholder="Room" value={cell.room} onChange={(event) => change(day, period, { room: event.target.value })} />
            </div>
          );
        }}
      />
      <div className="form-actions"><button className="button button-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save timetable'}</button></div>
    </div>
  );
}
