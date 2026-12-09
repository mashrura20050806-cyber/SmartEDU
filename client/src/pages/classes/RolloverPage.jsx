import { useEffect, useMemo, useState } from 'react';
import RolloverApi from '../../api/rollover.api.js';
import ConfirmDialog from '../../components/common/ConfirmDialog.jsx';

const ACTION_LABEL = { PROMOTED: 'Promote', REPEATED: 'Repeat year', GRADUATED: 'Graduate', HELD: 'Hold (decide later)' };

const badge = (student) => {
  if (student.percentage == null) return 'No marks';
  return `${student.percentage}%${student.passed ? '' : ' · below pass'}`;
};

export default function RolloverPage() {
  const [years, setYears] = useState([]);
  const [passPercent, setPassPercent] = useState(60);
  const [fromYear, setFromYear] = useState('');
  const [toYear, setToYear] = useState('');
  const [plan, setPlan] = useState(null);
  const [choices, setChoices] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    RolloverApi.years()
      .then((data) => {
        setYears(data.years);
        setPassPercent(data.passPercent);
        if (data.years[0]) { setFromYear(data.years[0].academicYear); setToYear(data.years[0].next); }
      })
      .catch((loadError) => setError(loadError.message));
  }, []);

  const call = async (work) => {
    setBusy(true);
    setError('');
    setMessage('');
    try { return await work(); } catch (workError) { setError(workError.message); return null; } finally { setBusy(false); }
  };

  const loadPreview = () => call(async () => {
    const data = await RolloverApi.preview(fromYear, toYear);
    setPlan(data);
    setChoices({});
    return data;
  });

  const prepare = async () => {
    const result = await call(() => RolloverApi.prepare(fromYear, toYear));
    if (!result) return;
    setMessage(`Academic year ${toYear} is ready: ${result.classes} classes, ${result.sections} sections, ${result.subjects} subjects and ${result.assignments} teacher assignments were added.`);
    await loadPreview();
  };

  const effective = (student) => choices[student.id] || student.suggested;
  const totals = useMemo(() => {
    const result = { PROMOTED: 0, REPEATED: 0, GRADUATED: 0, HELD: 0 };
    plan?.classes.forEach((entry) => entry.students.forEach((student) => { result[choices[student.id] || student.suggested] += 1; }));
    return result;
  }, [plan, choices]);

  const apply = async () => {
    setConfirming(false);
    const decisions = Object.entries(choices).map(([studentId, action]) => ({ studentId, action }));
    const result = await call(() => RolloverApi.apply(fromYear, toYear, decisions));
    if (!result) return;
    setMessage(`Done: ${result.promoted} promoted, ${result.repeated} repeating, ${result.graduated} graduated, ${result.held} held for a later decision.`);
    await loadPreview();
  };

  return (
    <section className="dashboard-page">
      <div className="welcome-row"><div><div className="page-kicker">ADMINISTRATION</div><h1>Year rollover & promotion</h1>
        <p className="welcome-subtitle">Close an academic year and move students to their next class.</p></div></div>
      <div className="editor-card">
        <strong>How promotion works</strong>
        <ul>
          <li>A student's result is the average of their subject percentages (MT1, HY and MT2, each out of its maximum — 100 by default).</li>
          <li>{passPercent}% or more passes: the student moves up one grade, into the section with the same name. In the final grade they graduate and their account is deactivated.</li>
          <li>Below {passPercent}% the student repeats the grade. If marks are missing in any subject the student is held until you decide.</li>
          <li>You can change any student below before applying. Old classes, exams and marks stay as history. Students you hold can be processed later.</li>
        </ul>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {message && <div className="form-success" role="status">{message}</div>}
      <div className="toolbar">
        <label className="inline-field">Close year
          <input list="rollover-years" value={fromYear} maxLength="20" onChange={(event) => setFromYear(event.target.value.trim())} />
          <datalist id="rollover-years">{years.map((row) => <option key={row.academicYear} value={row.academicYear}>{row.classes} classes</option>)}</datalist>
        </label>
        <label className="inline-field">New year <input value={toYear} maxLength="20" onChange={(event) => setToYear(event.target.value.trim())} /></label>
        <button type="button" className="button button-secondary" disabled={busy || !fromYear || !toYear} onClick={prepare}>1. Set up new year</button>
        <button type="button" className="button button-secondary" disabled={busy || !fromYear || !toYear} onClick={loadPreview}>2. Review students</button>
      </div>
      {plan && (
        <>
          {plan.toYearClassCount === 0 && <div className="form-error" role="status">No classes exist for {plan.toYear} yet. Use “Set up new year” first; it copies classes, sections, subjects and teacher assignments.</div>}
          {plan.classes.map((entry) => (
            <div className="editor-card" key={entry.id}>
              <div className="section-heading"><div><h2>{entry.name}</h2>
                <span className="toolbar-note">
                  {entry.final ? 'Final grade: passing students graduate' : entry.promoteTo ? `Promoted to ${entry.promoteTo.name}` : `No next class in ${plan.toYear} yet`}
                  {entry.processed.length > 0 && ` · already processed: ${entry.processed.map((row) => `${row.count} ${row.action.toLowerCase()}`).join(', ')}`}
                </span></div></div>
              {!entry.students.length ? <p>No active students left to process.</p> : (
                <div className="user-table-wrap"><table className="user-table">
                  <thead><tr><th>Student</th><th>Section</th><th>Result</th><th>Missing marks</th><th>Decision</th></tr></thead>
                  <tbody>{entry.students.map((student) => (
                    <tr key={student.id} className={choices[student.id] ? 'row-flag' : ''}>
                      <td>{student.name}</td><td>{student.section}</td><td>{badge(student)}</td>
                      <td>{student.missing.length ? student.missing.join(', ') : '–'}</td>
                      <td>
                        <select aria-label={`Decision for ${student.name}`} value={effective(student)} onChange={(event) => setChoices((current) => ({ ...current, [student.id]: event.target.value }))}>
                          {Object.entries(ACTION_LABEL).map(([value, label]) => <option key={value} value={value}>{label}{value === student.suggested ? ' (suggested)' : ''}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}</tbody>
                </table></div>
              )}
            </div>
          ))}
          <div className="sticky-save">
            <span>{totals.PROMOTED} promote · {totals.REPEATED} repeat · {totals.GRADUATED} graduate · {totals.HELD} hold</span>
            <button type="button" className="button button-primary" disabled={busy || totals.PROMOTED + totals.REPEATED + totals.GRADUATED === 0} onClick={() => setConfirming(true)}>Apply rollover</button>
          </div>
        </>
      )}
      <ConfirmDialog
        open={confirming}
        title={`Roll ${fromYear} over to ${toYear}?`}
        message={`${totals.PROMOTED} students will be promoted, ${totals.REPEATED} will repeat and ${totals.GRADUATED} will graduate (their accounts will be deactivated). Students are notified. This cannot be undone in one click.`}
        confirmLabel="Apply rollover"
        busy={busy}
        onConfirm={apply}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}
