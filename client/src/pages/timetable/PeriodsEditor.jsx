import { useState } from 'react';
import TimetableApi from '../../api/timetable.api.js';

const DEFAULTS = [
  { number: 1, label: '', startTime: '08:00', endTime: '08:45', isBreak: false },
  { number: 2, label: '', startTime: '08:50', endTime: '09:35', isBreak: false },
  { number: 3, label: 'Break', startTime: '09:35', endTime: '09:55', isBreak: true },
  { number: 4, label: '', startTime: '09:55', endTime: '10:40', isBreak: false },
];

export default function PeriodsEditor({ periods, onSaved }) {
  const [rows, setRows] = useState(() => (periods.length ? periods.map((p) => ({ ...p, label: p.label || '' })) : DEFAULTS));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const change = (index, changes) => { setRows((current) => current.map((row, i) => (i === index ? { ...row, ...changes } : row))); setSaved(false); };
  const add = () => {
    const last = rows[rows.length - 1];
    setRows([...rows, { number: (last?.number || 0) + 1, label: '', startTime: last?.endTime || '08:00', endTime: last?.endTime || '08:45', isBreak: false }]);
  };

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await TimetableApi.savePeriods(rows.map((row) => ({ number: Number(row.number), label: row.label || null, startTime: row.startTime, endTime: row.endTime, isBreak: row.isBreak })));
      setSaved(true);
      onSaved(data.periods);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="user-create-form" onSubmit={save}>
      <p className="field-help">The bell schedule is shared by every class. Lessons are placed into these periods.</p>
      {error && <div className="form-error" role="alert">{error}</div>}
      {saved && <div className="form-success" role="status">Bell schedule saved.</div>}
      <div className="table-wrap"><table className="data-table">
        <thead><tr><th>No.</th><th>Label</th><th>Starts</th><th>Ends</th><th>Break</th><th /></tr></thead>
        <tbody>{rows.map((row, index) => (
          <tr key={index}>
            <td><input aria-label="Period number" type="number" min="1" max="12" value={row.number} onChange={(event) => change(index, { number: event.target.value })} /></td>
            <td><input aria-label="Label" maxLength="40" value={row.label} onChange={(event) => change(index, { label: event.target.value })} placeholder={row.isBreak ? 'Break' : ''} /></td>
            <td><input aria-label="Start time" type="time" required value={row.startTime} onChange={(event) => change(index, { startTime: event.target.value })} /></td>
            <td><input aria-label="End time" type="time" required value={row.endTime} onChange={(event) => change(index, { endTime: event.target.value })} /></td>
            <td><input aria-label="Is a break" type="checkbox" checked={row.isBreak} onChange={(event) => change(index, { isBreak: event.target.checked })} /></td>
            <td><button type="button" className="text-button" onClick={() => { setRows(rows.filter((_, i) => i !== index)); setSaved(false); }}>Remove</button></td>
          </tr>
        ))}</tbody>
      </table></div>
      <div className="form-actions">
        <button type="button" className="button button-secondary" onClick={add} disabled={rows.length >= 12}>Add period</button>
        <button className="button button-primary" disabled={busy || !rows.length}>{busy ? 'Saving…' : 'Save bell schedule'}</button>
      </div>
    </form>
  );
}
