import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import AttendanceApi from '../../api/attendance.api.js';
import Spinner from '../../components/ui/Spinner.jsx';
import { toDateInputValue } from '../../utils/format.js';
import { STATUS_META, StatusBadge, SummaryCards } from './attendanceShared.jsx';

const pad = (n) => String(n).padStart(2, '0');

/** A student's own attendance: a month calendar, totals, and a warning if they are falling behind. */
export default function StudentAttendance() {
  const today = toDateInputValue();
  const [month, setMonth] = useState({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) });
  const [data, setData] = useState(null);
  const [overall, setOverall] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    AttendanceApi.mine().then(setOverall).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const last = new Date(month.year, month.month, 0).getDate();
    AttendanceApi.mine({ from: `${month.year}-${pad(month.month)}-01`, to: `${month.year}-${pad(month.month)}-${pad(last)}` })
      .then((result) => { if (active) { setData(result); setError(''); } })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month]);

  const cells = useMemo(() => {
    const first = new Date(month.year, month.month - 1, 1);
    const days = new Date(month.year, month.month, 0).getDate();
    const byDate = new Map((data?.records || []).map((record) => [record.date, record]));
    return [
      ...Array.from({ length: first.getDay() }, () => null),
      ...Array.from({ length: days }, (_, index) => {
        const key = `${month.year}-${pad(month.month)}-${pad(index + 1)}`;
        return { day: index + 1, key, record: byDate.get(key) };
      }),
    ];
  }, [data, month]);

  function shift(delta) {
    setMonth(({ year, month: m }) => {
      const date = new Date(year, m - 1 + delta, 1);
      return { year: date.getFullYear(), month: date.getMonth() + 1 };
    });
  }

  const label = new Date(month.year, month.month - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const flagged = (data?.records || []).filter((record) => record.status !== 'PRESENT');

  return (
    <div className="attendance-student">
      {overall?.summary.belowThreshold && (
        <div className="form-error" role="alert">Your attendance over the last 90 days is {overall.summary.percentage}%, below the {overall.threshold}% target. Talk to your class teacher if something is getting in the way.</div>
      )}
      {overall && <div className="editor-card"><h3 className="editor-card-title">Last 90 days</h3><SummaryCards summary={overall.summary} threshold={overall.threshold} /></div>}
      {error && <div className="form-error" role="alert">{error}</div>}

      <div className="editor-card">
        <div className="cal-head">
          <button type="button" className="icon-button" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft size={18} /></button>
          <h3>{label}</h3>
          <button type="button" className="icon-button" aria-label="Next month" onClick={() => shift(1)}><ChevronRight size={18} /></button>
        </div>
        {loading && !data ? <Spinner /> : (
          <>
            <div className="calendar" role="grid" aria-label={`Attendance for ${label}`}>
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <div key={`${day}${index}`} className="cal-dow">{day}</div>)}
              {cells.map((cell, index) => (cell ? (
                <div key={cell.key} role="gridcell" className={`cal-cell ${cell.record ? `cal-${cell.record.status.toLowerCase()}` : ''} ${cell.key === today ? 'cal-today' : ''}`} title={cell.record ? `${STATUS_META[cell.record.status].label}${cell.record.remark ? ` — ${cell.record.remark}` : ''}` : 'No record'}>
                  {cell.day}
                </div>
              ) : <div key={`blank-${index}`} />))}
            </div>
            <div className="cal-legend">
              {Object.entries(STATUS_META).map(([key, meta]) => <span key={key}><i className={`dot dot-${key.toLowerCase()}`} />{meta.label}</span>)}
            </div>
          </>
        )}
      </div>

      {data && <div className="editor-card"><h3 className="editor-card-title">This month</h3><SummaryCards summary={data.summary} threshold={data.threshold} />
        {flagged.length > 0 && (
          <ul className="plain-list">
            {flagged.map((record) => (
              <li key={record.date}><span>{new Date(`${record.date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span><StatusBadge status={record.status} />{record.remark && <small>{record.remark}</small>}</li>
            ))}
          </ul>
        )}
      </div>}
    </div>
  );
}
