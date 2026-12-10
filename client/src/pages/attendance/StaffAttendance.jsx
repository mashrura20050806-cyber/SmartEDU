import { ChevronLeft, ChevronRight, FileDown, LogIn, LogOut, Save } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import AttendanceApi from '../../api/attendance.api.js';
import Spinner from '../../components/ui/Spinner.jsx';
import { useCan } from '../../hooks/useCan.js';
import { useToast } from '../../hooks/useToast.js';
import { downloadCsv, formatDay, shiftDate, toDateInputValue } from '../../utils/format.js';
import { PercentBadge, STATUS_META, STATUS_ORDER, StatusBadge, StatusPicker, SummaryCards } from './attendanceShared.jsx';

const time = (value) => (value ? new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '–');

/** A staff member's own attendance: check in when you arrive, check out when you leave. */
export function MyStaffAttendance() {
  const { push } = useToast();
  const canWrite = useCan('ATTENDANCE', 'canWrite');
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => AttendanceApi.staffMine().then(setData).catch((loadError) => setError(loadError.message)), []);
  useEffect(() => { load(); }, [load]);

  async function act(action, message) {
    setBusy(true);
    setError('');
    try {
      await action();
      await load();
      push({ type: 'success', title: message });
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return error ? <div className="form-error" role="alert">{error}</div> : <Spinner />;
  const today = data.today;

  return (
    <div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="editor-card checkin-card">
        <div>
          <h3 className="editor-card-title">Today</h3>
          <p className="checkin-state">
            {today?.checkInAt ? <>Checked in at <strong>{time(today.checkInAt)}</strong>{today.checkOutAt && <> · out at <strong>{time(today.checkOutAt)}</strong></>}</> : 'You have not checked in yet.'}
          </p>
          {today?.status && <StatusBadge status={today.status} />}
          <p className="field-help">Check-ins after {data.lateAfter} are marked late.</p>
        </div>
        {canWrite && (
          <div className="checkin-actions">
            <button type="button" className="button button-primary" disabled={busy || Boolean(today?.checkInAt)} onClick={() => act(AttendanceApi.checkIn, 'Checked in')}><LogIn size={16} /> Check in</button>
            <button type="button" className="button button-secondary" disabled={busy || !today?.checkInAt || Boolean(today?.checkOutAt)} onClick={() => act(AttendanceApi.checkOut, 'Checked out')}><LogOut size={16} /> Check out</button>
          </div>
        )}
      </div>
      <div className="editor-card"><h3 className="editor-card-title">Last 30 days</h3><SummaryCards summary={data.summary} threshold={75} /></div>
      {data.records.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Status</th><th>In</th><th>Out</th><th>Remark</th></tr></thead>
            <tbody>
              {[...data.records].reverse().map((record) => (
                <tr key={record.date}><td>{formatDay(record.date)}</td><td><StatusBadge status={record.status} /></td><td>{time(record.checkInAt)}</td><td>{time(record.checkOutAt)}</td><td>{record.remark || ''}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const RANGES = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
];

/** Present / absent / late / excused day counts for one person, the same numbers the CSV export carries. */
function CountChips({ counts }) {
  return (
    <span className="count-chips" aria-label={STATUS_ORDER.map((status) => `${counts[status]} ${STATUS_META[status].label.toLowerCase()}`).join(', ')}>
      {STATUS_ORDER.map((status) => (
        <span key={status} className={`count-chip count-${status.toLowerCase()} ${counts[status] ? '' : 'is-zero'}`} title={STATUS_META[status].label}>
          <abbr title={STATUS_META[status].label}>{STATUS_META[status].short}</abbr> {counts[status]}
        </span>
      ))}
    </span>
  );
}

/** Whole-staff totals for the chosen range, added up from every person's counts. */
function staffTotals(staff) {
  const counts = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
  staff.forEach((member) => STATUS_ORDER.forEach((status) => { counts[status] += member.counts[status]; }));
  const counted = counts.PRESENT + counts.ABSENT + counts.LATE;
  return { counts, percentage: counted ? Math.round(((counts.PRESENT + counts.LATE) / counted) * 1000) / 10 : null };
}

/** Leadership view: mark or correct anyone's attendance for a day, and see summaries for a date range. */
export function StaffRoster() {
  const { push } = useToast();
  const canModify = useCan('ATTENDANCE', 'canModify');
  const today = toDateInputValue();
  const [date, setDate] = useState(today);
  const [sheet, setSheet] = useState(null);
  const [rows, setRows] = useState({});
  const [report, setReport] = useState(null);
  const [rangeDays, setRangeDays] = useState(30);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setSheet(null);
    AttendanceApi.staffSheet(date).then((data) => {
      if (!active) return;
      setSheet(data);
      setRows(Object.fromEntries(data.staff.map((member) => [member.id, { status: member.status, remark: member.remark }])));
    }).catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [date]);

  useEffect(() => {
    let active = true;
    AttendanceApi.staffReport({ from: shiftDate(today, -(rangeDays - 1)), to: today })
      .then((data) => { if (active) setReport(data); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [rangeDays, today]);

  async function save() {
    const records = Object.entries(rows).filter(([, row]) => row.status).map(([userId, row]) => ({ userId, status: row.status, remark: row.remark || null }));
    if (!records.length) { setError('Mark at least one person first.'); return; }
    setSaving(true);
    setError('');
    try {
      await AttendanceApi.markStaff({ date, records });
      push({ type: 'success', title: 'Staff attendance saved', message: formatDay(date, { weekday: 'long', month: 'short', day: 'numeric' }) });
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  function exportCsv() {
    downloadCsv(`staff-attendance-${report.range.from}-to-${report.range.to}.csv`, [
      ['Name', 'Role', 'Present', 'Absent', 'Late', 'Excused', 'Attendance %'],
      ...report.staff.map((member) => [member.name, member.role, member.counts.PRESENT, member.counts.ABSENT, member.counts.LATE, member.counts.EXCUSED, member.percentage ?? '']),
    ]);
  }

  return (
    <div>
      <div className="toolbar">
        <div className="date-stepper">
          <button type="button" className="icon-button" aria-label="Previous day" onClick={() => setDate(shiftDate(date, -1))}><ChevronLeft size={18} /></button>
          <input type="date" value={date} max={today} aria-label="Date" onChange={(event) => event.target.value && setDate(event.target.value)} />
          <button type="button" className="icon-button" aria-label="Next day" disabled={date >= today} onClick={() => setDate(shiftDate(date, 1))}><ChevronRight size={18} /></button>
        </div>
        <span className="toolbar-spacer" />
        <select className="range-select" value={rangeDays} aria-label="Summary period" onChange={(event) => setRangeDays(Number(event.target.value))}>
          {RANGES.map((range) => <option key={range.days} value={range.days}>{range.label}</option>)}
        </select>
        {report && <button type="button" className="button button-secondary" onClick={exportCsv}><FileDown size={16} /> Export CSV</button>}
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {report && (
        <div className="editor-card">
          <h3 className="editor-card-title">All staff · {formatDay(report.range.from)} – {formatDay(report.range.to)}</h3>
          <SummaryCards summary={{ ...staffTotals(report.staff), belowThreshold: false }} threshold={report.threshold} />
          <p className="field-help">Day counts added up across {report.staff.length} staff members. Excused days are not held against anyone&apos;s percentage.</p>
        </div>
      )}
      {!sheet ? <Spinner /> : (
        <>
          <div className="roster">
            {sheet.staff.map((member) => {
              const summary = report?.staff.find((row) => row.id === member.id);
              return (
                <div className="roster-row roster-row-staff" key={member.id}>
                  <span className="roster-name">{member.name}<small>{member.role.replaceAll('_', ' ').toLowerCase()}{member.checkInAt ? ` · in ${time(member.checkInAt)}` : ''}</small></span>
                  <StatusPicker name={`Attendance for ${member.name}`} disabled={!canModify} value={rows[member.id]?.status} onChange={(status) => setRows((current) => ({ ...current, [member.id]: { ...current[member.id], status } }))} />
                  <input className="roster-remark" placeholder="Remark" maxLength="200" disabled={!canModify} value={rows[member.id]?.remark || ''} onChange={(event) => setRows((current) => ({ ...current, [member.id]: { ...current[member.id], remark: event.target.value } }))} aria-label={`Remark for ${member.name}`} />
                  <span className="roster-counts">{summary ? <CountChips counts={summary.counts} /> : <span className="muted-hidden">–</span>}</span>
                  <span className="roster-percent">{summary && <PercentBadge percentage={summary.percentage} threshold={report.threshold} />}</span>
                </div>
              );
            })}
          </div>
          {canModify
            ? <div className="sticky-save"><span>Staff can also check themselves in.</span><button type="button" className="button button-primary" disabled={saving} onClick={save}><Save size={16} /> {saving ? 'Saving…' : 'Save'}</button></div>
            : <p className="field-help">You can view staff attendance but not change it.</p>}
        </>
      )}
    </div>
  );
}
