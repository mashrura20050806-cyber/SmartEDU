import { useCallback, useEffect, useState } from 'react';
import TimetableApi from '../../api/timetable.api.js';
import { useCan } from '../../hooks/useCan.js';
import { toDateInputValue } from '../../utils/format.js';

const STATUS_LABEL = { PENDING: 'Waiting', APPROVED: 'Approved', REJECTED: 'Declined', CANCELLED: 'Cancelled' };

export default function LeavePage() {
  const canDecide = useCan('LEAVE', 'canModify');
  const [leaves, setLeaves] = useState([]);
  const [form, setForm] = useState({ fromDate: toDateInputValue(), toDate: toDateInputValue(), reason: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    TimetableApi.leaves().then((data) => setLeaves(data.leaves)).catch((loadError) => setError(loadError.message));
  }, []);
  useEffect(load, [load]);

  const run = async (work, done) => {
    setBusy(true);
    setError('');
    setMessage('');
    try { await work(); setMessage(done); load(); } catch (workError) { setError(workError.message); } finally { setBusy(false); }
  };

  const submit = (event) => {
    event.preventDefault();
    run(() => TimetableApi.applyLeave(form).then(() => setForm({ ...form, reason: '' })), 'Leave requested.');
  };

  return (
    <section className="dashboard-page">
      <div className="welcome-row"><div><div className="page-kicker">STAFF</div><h1>Leave</h1><p className="welcome-subtitle">Request time off. Approved leave shows up when substitutes are arranged.</p></div></div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {message && <div className="form-success" role="status">{message}</div>}
      <form className="user-create-form" onSubmit={submit}>
        <div className="user-form-grid">
          <label className="user-form-field"><span>First day</span><input type="date" required value={form.fromDate} min={toDateInputValue()} onChange={(event) => setForm({ ...form, fromDate: event.target.value, toDate: event.target.value > form.toDate ? event.target.value : form.toDate })} /></label>
          <label className="user-form-field"><span>Last day</span><input type="date" required value={form.toDate} min={form.fromDate} onChange={(event) => setForm({ ...form, toDate: event.target.value })} /></label>
          <label className="user-form-field"><span>Reason</span><input required minLength="3" maxLength="300" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></label>
        </div>
        <button className="button button-primary" disabled={busy}>Request leave</button>
      </form>
      <div className="table-wrap"><table className="data-table">
        <thead><tr>{canDecide && <th>Staff</th>}<th>From</th><th>To</th><th>Reason</th><th>Status</th><th /></tr></thead>
        <tbody>
          {!leaves.length && <tr><td colSpan={canDecide ? 6 : 5}>No leave requests yet.</td></tr>}
          {leaves.map((leave) => (
            <tr key={leave.id}>
              {canDecide && <td>{leave.user.name}</td>}
              <td>{leave.fromDate}</td><td>{leave.toDate}</td><td>{leave.reason}</td>
              <td>{STATUS_LABEL[leave.status]}{leave.decisionNote ? ` · ${leave.decisionNote}` : ''}</td>
              <td>
                {canDecide && leave.status === 'PENDING' && (
                  <>
                    <button className="text-button" disabled={busy} onClick={() => run(() => TimetableApi.decideLeave(leave.id, { status: 'APPROVED' }), 'Leave approved.')}>Approve</button>{' '}
                    <button className="text-button" disabled={busy} onClick={() => run(() => TimetableApi.decideLeave(leave.id, { status: 'REJECTED' }), 'Leave declined.')}>Decline</button>
                  </>
                )}
                {['PENDING', 'APPROVED'].includes(leave.status) && leave.toDate >= toDateInputValue() && (
                  <button className="text-button" disabled={busy} onClick={() => run(() => TimetableApi.cancelLeave(leave.id), 'Leave cancelled.')}>Cancel</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}
