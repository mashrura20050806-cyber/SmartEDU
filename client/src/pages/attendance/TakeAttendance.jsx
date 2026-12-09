import { CheckCheck, ChevronLeft, ChevronRight, FileDown, Save } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import AttendanceApi from '../../api/attendance.api.js';
import EmptyState from '../../components/ui/EmptyState.jsx';
import Spinner from '../../components/ui/Spinner.jsx';
import { useCan } from '../../hooks/useCan.js';
import { useLocalStorage } from '../../hooks/useLocalStorage.js';
import { useToast } from '../../hooks/useToast.js';
import { downloadCsv, formatDay, shiftDate, toDateInputValue } from '../../utils/format.js';
import { PercentBadge, STATUS_META, StatusPicker, SummaryCards } from './attendanceShared.jsx';

function Sheet({ sectionId, readOnly }) {
  const { push } = useToast();
  const today = toDateInputValue();
  const [searchParams] = useSearchParams();
  // A notification links here with ?date=YYYY-MM-DD so the right day opens.
  const linkedDate = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.get('date') || '') && searchParams.get('date') <= today ? searchParams.get('date') : today;
  const [date, setDate] = useState(linkedDate);
  const [period, setPeriod] = useState(0);
  const [sheet, setSheet] = useState(null);
  const [rows, setRows] = useState({});
  const [saved, setSaved] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await AttendanceApi.sheet(sectionId, date, period);
      setSheet(data);
      const state = Object.fromEntries(data.students.map((student) => [student.id, { status: student.status, remark: student.remark }]));
      setRows(state);
      setSaved(state);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [date, period, sectionId]);

  useEffect(() => { load(); }, [load]);

  const dirty = useMemo(() => Object.keys(rows).some((id) => rows[id].status !== saved[id]?.status || rows[id].remark !== saved[id]?.remark), [rows, saved]);

  // Leaving with unsaved marks is the easiest way to lose a morning's work.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const counts = useMemo(() => {
    const result = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0, none: 0 };
    Object.values(rows).forEach((row) => { result[row.status || 'none'] += 1; });
    return result;
  }, [rows]);

  const setStatus = (id, status) => setRows((current) => ({ ...current, [id]: { ...current[id], status } }));
  const markAll = (status, onlyEmpty) => setRows((current) => Object.fromEntries(Object.entries(current).map(([id, row]) => [id, onlyEmpty && row.status ? row : { ...row, status }])));

  async function save() {
    if (counts.none) {
      setError(`${counts.none} student${counts.none === 1 ? ' is' : 's are'} not marked yet. Mark them, or use “Mark rest present”.`);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const data = await AttendanceApi.mark(sectionId, {
        date,
        period,
        records: Object.entries(rows).map(([studentId, row]) => ({ studentId, status: row.status, remark: row.remark || null })),
      });
      setSheet(data);
      setSaved(rows);
      push({ type: 'success', title: 'Attendance saved', message: `${formatDay(date, { weekday: 'long', month: 'short', day: 'numeric' })} · ${counts.ABSENT} absent, ${counts.LATE} late.` });
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  function choosePeriod(next) {
    if (dirty && !window.confirm('You have unsaved attendance. Switch register without saving?')) return;
    setPeriod(next);
  }

  function go(days) {
    if (dirty && !window.confirm('You have unsaved attendance. Leave this day without saving?')) return;
    setDate((current) => shiftDate(current, days));
  }

  return (
    <div>
      <div className="toolbar">
        <div className="date-stepper">
          <button type="button" className="icon-button" aria-label="Previous day" onClick={() => go(-1)}><ChevronLeft size={18} /></button>
          <input type="date" value={date} max={today} aria-label="Date" onChange={(event) => { if (event.target.value && (!dirty || window.confirm('Leave without saving?'))) setDate(event.target.value); }} />
          <button type="button" className="icon-button" aria-label="Next day" disabled={date >= today} onClick={() => go(1)}><ChevronRight size={18} /></button>
          {date !== today && <button type="button" className="chip-button" onClick={() => go(0) || setDate(today)}>Today</button>}
        </div>
        <select className="toolbar-select" aria-label="Register" value={period} onChange={(event) => choosePeriod(Number(event.target.value))}>
          <option value={0}>Whole day</option>
          {Array.from({ length: 12 }, (_, index) => index + 1).map((number) => (
            <option key={number} value={number}>Period {number}{sheet?.markedPeriods?.includes(number) ? ' ✓' : ''}</option>
          ))}
        </select>
        {sheet && <span className="toolbar-note">{sheet.marked ? `Recorded${sheet.markedBy ? ` by ${sheet.markedBy}` : ''}` : 'Not recorded yet'} · {sheet.students.length} students</span>}
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {loading ? <Spinner label="Loading class list…" /> : !sheet?.students.length ? (
        <EmptyState title="No students in this section">Students are added to a section when they register or from People.</EmptyState>
      ) : (
        <>
          <div className="sheet-summary">
            {['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'].map((status) => <span key={status}><i className={`dot dot-${status.toLowerCase()}`} />{STATUS_META[status].label} <strong>{counts[status]}</strong></span>)}
            {counts.none > 0 && <span>Unmarked <strong>{counts.none}</strong></span>}
            {!readOnly && (
              <span className="sheet-actions">
                <button type="button" className="chip-button" onClick={() => markAll('PRESENT', true)}><CheckCheck size={14} /> Mark rest present</button>
                <button type="button" className="chip-button" onClick={() => markAll('PRESENT', false)}>All present</button>
              </span>
            )}
          </div>
          <div className="roster">
            {sheet.students.map((student, index) => (
              <div className="roster-row" key={student.id}>
                <span className="roster-no">{student.rollNumber || index + 1}</span>
                <span className="roster-name">{student.name}</span>
                <StatusPicker name={`Attendance for ${student.name}`} value={rows[student.id]?.status} disabled={readOnly} onChange={(status) => setStatus(student.id, status)} />
                <input className="roster-remark" placeholder="Remark" maxLength="200" disabled={readOnly} value={rows[student.id]?.remark || ''} onChange={(event) => setRows((current) => ({ ...current, [student.id]: { ...current[student.id], remark: event.target.value } }))} aria-label={`Remark for ${student.name}`} />
              </div>
            ))}
          </div>
          {!readOnly && (
            <div className="sticky-save">
              <span>{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
              <button type="button" className="button button-primary" disabled={saving || !dirty} onClick={save}><Save size={16} /> {saving ? 'Saving…' : 'Save attendance'}</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Report({ sectionId, sectionLabel }) {
  const today = toDateInputValue();
  const [range, setRange] = useState({ from: shiftDate(today, -29), to: today });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    AttendanceApi.report(sectionId, range)
      .then((result) => { if (active) { setData(result); setError(''); } })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [sectionId, range]);

  function exportCsv() {
    downloadCsv(`attendance-${sectionLabel.replace(/\W+/g, '_')}-${range.from}-to-${range.to}.csv`, [
      ['Roll', 'Name', 'Present', 'Absent', 'Late', 'Excused', 'Attendance %'],
      ...data.students.map((student) => [student.rollNumber || '', student.name, student.counts.PRESENT, student.counts.ABSENT, student.counts.LATE, student.counts.EXCUSED, student.percentage ?? '']),
    ]);
  }

  return (
    <div>
      <div className="toolbar">
        <label className="inline-field">From <input type="date" value={range.from} max={range.to} onChange={(event) => event.target.value && setRange({ ...range, from: event.target.value })} /></label>
        <label className="inline-field">To <input type="date" value={range.to} max={today} onChange={(event) => event.target.value && setRange({ ...range, to: event.target.value })} /></label>
        {[['7 days', 6], ['30 days', 29], ['90 days', 89]].map(([label, days]) => <button type="button" className="chip-button" key={label} onClick={() => setRange({ from: shiftDate(today, -days), to: today })}>{label}</button>)}
        <span className="toolbar-spacer" />
        {data && <button type="button" className="button button-secondary" onClick={exportCsv}><FileDown size={16} /> Export CSV</button>}
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {loading && !data ? <Spinner /> : data && (
        <>
          <div className="editor-card"><SummaryCards summary={data.overall} threshold={data.threshold} /></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Roll</th><th>Student</th><th>Present</th><th>Absent</th><th>Late</th><th>Excused</th><th>Attendance</th></tr></thead>
              <tbody>
                {data.students.map((student) => (
                  <tr key={student.id} className={student.belowThreshold ? 'row-flag' : ''}>
                    <td>{student.rollNumber || '–'}</td><td>{student.name}</td>
                    <td>{student.counts.PRESENT}</td><td>{student.counts.ABSENT}</td><td>{student.counts.LATE}</td><td>{student.counts.EXCUSED}</td>
                    <td><PercentBadge percentage={student.percentage} threshold={data.threshold} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export default function TakeAttendance() {
  const canWrite = useCan('ATTENDANCE', 'canWrite');
  const [sections, setSections] = useState(null);
  const [sectionId, setSectionId] = useLocalStorage('smartedu:attendance:section', '');
  const [tab, setTab] = useState('sheet');
  const [error, setError] = useState('');

  useEffect(() => {
    AttendanceApi.sections()
      .then(({ sections: rows }) => {
        setSections(rows);
        setSectionId((current) => (rows.some((row) => row.id === current) ? current : rows[0]?.id || ''));
      })
      .catch((loadError) => setError(loadError.message));
  }, [setSectionId]);

  if (error) return <div className="form-error" role="alert">{error}</div>;
  if (!sections) return <Spinner />;
  if (!sections.length) return <EmptyState title="No sections to show">Ask an administrator to assign you to a class or section under Teacher assignments.</EmptyState>;

  const current = sections.find((row) => row.id === sectionId) || sections[0];
  const label = `${current.className} ${current.name}`;

  return (
    <div>
      <div className="toolbar">
        <select className="toolbar-select toolbar-select-lg" aria-label="Section" value={current.id} onChange={(event) => setSectionId(event.target.value)}>
          {sections.map((row) => <option key={row.id} value={row.id}>{row.className} · {row.name} ({row.studentCount})</option>)}
        </select>
        <div className="filter-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'sheet'} className={tab === 'sheet' ? 'is-active' : ''} onClick={() => setTab('sheet')}>{canWrite ? 'Take attendance' : 'Daily view'}</button>
          <button type="button" role="tab" aria-selected={tab === 'report'} className={tab === 'report' ? 'is-active' : ''} onClick={() => setTab('report')}>Report</button>
        </div>
      </div>
      {tab === 'sheet' ? <Sheet key={current.id} sectionId={current.id} readOnly={!canWrite} /> : <Report key={current.id} sectionId={current.id} sectionLabel={label} />}
    </div>
  );
}
