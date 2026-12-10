import { LineChart as ChartIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ClassInfoApi from '../../api/classInfo.api.js';
import { useDebounce } from '../../hooks/useDebounce.js';
import { PAGE_SIZE, PROGRESS_SORTS, TREND_LABELS } from '../../utils/constants.js';
import CapsuleCard from '../ui/CapsuleCard.jsx';
import DataTable from '../ui/DataTable.jsx';
import Input from '../ui/Input.jsx';
import Pagination from '../ui/Pagination.jsx';
import Select from '../ui/Select.jsx';
import Spinner from '../ui/Spinner.jsx';

const percent = (value) => (value == null ? '—' : `${value}%`);

function TrendBadge({ trend, change }) {
  if (!trend) return <span className="muted-cell">Not enough data</span>;
  const sign = change > 0 ? '+' : '';
  return <span className={`trend-badge trend-${trend}`}>{TREND_LABELS[trend]} ({sign}{change})</span>;
}

/** Staff-only: how each student in a section is doing - averages, trend, attendance, and who needs attention. */
export default function ClassProgressPanel({ sectionId }) {
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search);
  const [sort, setSort] = useState('roll');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => { setPage(1); }, [sectionId, debounced, sort]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    ClassInfoApi.progress(sectionId, { page, limit: PAGE_SIZE, search: debounced, sort })
      .then((result) => { if (active) { setData(result); setError(''); } })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [sectionId, page, debounced, sort]);

  const columns = [
    { key: 'rollNumber', header: 'Roll', render: (row) => row.rollNumber || '—' },
    { key: 'name', header: 'Student' },
    {
      key: 'average',
      header: 'Average',
      render: (row) => (
        <span className="progress-cell">
          <span className="performance-bar"><span className="performance-bar-fill" style={{ width: `${row.averagePercentage ?? 0}%` }} /></span>
          {percent(row.averagePercentage)}
        </span>
      ),
    },
    { key: 'trend', header: 'Trend', render: (row) => <TrendBadge trend={row.trend} change={row.change} /> },
    { key: 'attendance', header: 'Attendance', render: (row) => percent(row.attendancePercentage) },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (row.needsAttention ? <span className="attention-badge">Needs attention</span> : <span className="muted-cell">On track</span>),
    },
    {
      key: 'graph',
      header: '',
      align: 'right',
      render: (row) => <Link className="text-button" to={`/app/performance?student=${row.id}`}><ChartIcon size={14} aria-hidden="true" /> Graph</Link>,
    },
  ];

  const summary = data?.summary;
  return (
    <section className="progress-panel" aria-labelledby="progress-heading">
      <h2 id="progress-heading" className="topic-title">Student progress</h2>
      {error && <div className="form-error" role="alert">{error}</div>}
      {summary && (
        <div className="capsule-grid">
          <CapsuleCard label="Class average" value={percent(summary.averagePercentage)} hint={`${summary.studentCount} students`} />
          <CapsuleCard label="Attendance" value={percent(summary.attendancePercentage)} hint="Across the section" />
          <CapsuleCard label="Improving" value={summary.improving} hint={`${summary.declining} declining`} />
          <CapsuleCard label="Need attention" value={summary.needAttention} hint="Low marks or attendance" tone="icon-olive" />
        </div>
      )}
      <div className="toolbar">
        <Input className="toolbar-field" label="Search students" placeholder="Name, roll or ID" value={search} onChange={(event) => setSearch(event.target.value)} />
        <Select className="toolbar-field" label="Sort by" value={sort} options={PROGRESS_SORTS} onChange={(event) => setSort(event.target.value)} />
      </div>
      {loading && !data ? <Spinner label="Loading student progress…" /> : (
        <>
          <DataTable columns={columns} rows={data?.students || []} caption="Student progress" emptyMessage={debounced ? 'No student matches your search.' : 'No students in this section yet.'} />
          {data && <Pagination {...data.pagination} onPageChange={setPage} />}
        </>
      )}
    </section>
  );
}
