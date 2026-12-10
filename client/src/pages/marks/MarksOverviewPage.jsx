import { FileDown, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import ClassApi from '../../api/class.api.js';
import MarksApi from '../../api/marks.api.js';
import Spinner from '../../components/ui/Spinner.jsx';
import { useDocumentTitle } from '../../hooks/useDocumentTitle.js';
import { downloadCsv } from '../../utils/format.js';
import MarksEntryPage from './MarksEntryPage.jsx';
import { ScoreCell } from './SubjectTotalsTable.jsx';

const sectionLabel = (section) => (section ? `${section.className || 'Class'} · ${section.name}` : 'No section');
const SORTS = {
  section: 'Section, then roll number',
  name: 'Name (A–Z)',
  high: 'Total, highest first',
  low: 'Total, lowest first',
};

/** Principal / admin: every student's name, section and total marks in each subject. */
function StudentTotals() {
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('section');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    ClassApi.list().then(({ classes: rows }) => setClasses(rows)).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    MarksApi.schoolSummary({ classId, sectionId })
      .then((result) => { if (active) { setData(result); setError(''); } })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [classId, sectionId]);

  const sections = useMemo(() => classes.find((item) => item.id === classId)?.sections || [], [classes, classId]);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = (data?.students || []).filter((student) => !needle
      || student.name.toLowerCase().includes(needle)
      || String(student.rollNumber || '').toLowerCase().includes(needle)
      || String(student.institutionalId || '').toLowerCase().includes(needle));
    if (sort === 'name') return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'high') return [...filtered].sort((a, b) => (b.total.percentage ?? -1) - (a.total.percentage ?? -1));
    if (sort === 'low') return [...filtered].sort((a, b) => (a.total.percentage ?? 101) - (b.total.percentage ?? 101));
    return filtered; // the server already orders by class, section, roll number
  }, [data, search, sort]);

  const subjects = data?.subjects || [];
  const graded = rows.filter((student) => student.total.percentage != null);
  const average = graded.length ? Math.round((graded.reduce((sum, student) => sum + student.total.percentage, 0) / graded.length) * 10) / 10 : null;

  function exportCsv() {
    downloadCsv('student-marks-totals.csv', [
      ['Name', 'Roll', 'Student ID', 'Class', 'Section', ...subjects.map((subject) => `${subject} (obtained / out of)`), 'Total obtained', 'Total out of', 'Total %'],
      ...rows.map((student) => [
        student.name, student.rollNumber ?? '', student.institutionalId ?? '', student.section?.className ?? '', student.section?.name ?? '',
        ...subjects.map((subject) => {
          const item = student.subjects.find((row) => row.subject === subject);
          return item ? `${item.score} / ${item.maxMarks}` : '';
        }),
        student.total.score, student.total.maxMarks, student.total.percentage ?? '',
      ]),
    ]);
  }

  return (
    <div>
      <div className="toolbar marks-toolbar">
        <select className="range-select" aria-label="Class" value={classId} onChange={(event) => { setClassId(event.target.value); setSectionId(''); }}>
          <option value="">All classes</option>
          {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <select className="range-select" aria-label="Section" value={sectionId} disabled={!classId} onChange={(event) => setSectionId(event.target.value)}>
          <option value="">{classId ? 'All sections' : 'Choose a class first'}</option>
          {sections.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <span className="audit-search marks-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a student" aria-label="Find a student" maxLength="100" />
        </span>
        <select className="range-select" aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value)}>
          {Object.entries(SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <span className="toolbar-spacer" />
        <button type="button" className="button button-secondary" disabled={!rows.length} onClick={exportCsv}><FileDown size={16} /> Export CSV</button>
      </div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {loading && !data ? <Spinner label="Loading marks…" /> : (
        <>
          <div className="stat-grid marks-stats">
            <div><strong>{rows.length}</strong><span>Students</span></div>
            <div><strong>{subjects.length}</strong><span>Subjects</span></div>
            <div><strong>{average == null ? '–' : `${average}%`}</strong><span>Average total</span></div>
          </div>
          <p className="field-help">Each subject shows marks obtained out of the total marks available, adding up every exam and the MT1, HY and MT2 results recorded so far.</p>
          <div className="user-table-wrap marks-table-wrap" aria-busy={loading}>
            <table className="user-table marks-table">
              <thead>
                <tr>
                  <th className="sticky-col">Student</th>
                  <th>Section</th>
                  {subjects.map((subject) => <th key={subject}>{subject}</th>)}
                  <th>Total</th>
                  <th><span className="sr-only">Graph</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((student) => (
                  <tr key={student.id}>
                    <td className="sticky-col"><strong>{student.name}</strong>{student.rollNumber && <small className="cell-sub">Roll {student.rollNumber}</small>}</td>
                    <td>{sectionLabel(student.section)}</td>
                    {subjects.map((subject) => <td key={subject}><ScoreCell item={student.subjects.find((row) => row.subject === subject)} /></td>)}
                    <td className="total-cell"><ScoreCell item={student.total.assessments ? student.total : null} /></td>
                    <td><Link className="text-button" to={`/app/performance?student=${student.id}`}>Graph</Link></td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={subjects.length + 4}>{search ? 'No student matches that search.' : 'No students to show for this selection.'}</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

const TABS = [
  { key: 'totals', label: 'Student totals' },
  { key: 'exams', label: 'Exams & results' },
];

export default function MarksOverviewPage() {
  const [tab, setTab] = useState('totals');
  useDocumentTitle('Marks & performance');

  return (
    <section className="dashboard-page">
      <div className="welcome-row">
        <div>
          <div className="page-kicker">ACADEMIC PROGRESS</div>
          <h1>Marks &amp; performance</h1>
          <p className="welcome-subtitle">Every student&apos;s total marks in each subject, with their section.</p>
        </div>
      </div>
      <div className="approval-tabs" role="tablist">
        {TABS.map((item) => (
          <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} className={`approval-tab ${tab === item.key ? 'active' : ''}`} onClick={() => setTab(item.key)}>{item.label}</button>
        ))}
      </div>
      {tab === 'totals' ? <StudentTotals /> : <div className="marks-embed"><MarksEntryPage /></div>}
    </section>
  );
}
