import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import AttendanceApi from '../../api/attendance.api.js';
import MarksApi from '../../api/marks.api.js';
import { useAuth } from '../../hooks/useAuth.js';

const show = (value, max) => (value == null ? '–' : `${value}${max ? ` / ${max}` : ''}`);

function ReportCard({ card }) {
  const { results } = card;
  return (
    <article className="report-card">
      <header className="report-card-head">
        <div><div className="page-kicker">SMARTEDU</div><h2>Report card · {card.academicYear}</h2></div>
        <div className={`report-result ${results.passed === true ? 'is-pass' : results.passed === false ? 'is-fail' : ''}`}>
          {results.percentage == null ? 'No result yet' : `${results.percentage}% · ${results.passed ? 'Pass' : 'Below pass mark'}`}
        </div>
      </header>
      <dl className="report-card-meta">
        <div><dt>Student</dt><dd>{card.student.name}</dd></div>
        <div><dt>ID</dt><dd>{card.student.institutionalId}</dd></div>
        <div><dt>Class</dt><dd>{card.className || '–'}{card.sectionName ? ` · ${card.sectionName}` : ''}</dd></div>
        <div><dt>Roll</dt><dd>{card.student.rollNumber || '–'}</dd></div>
        {card.classTeacher && <div><dt>Class teacher</dt><dd>{card.classTeacher}</dd></div>}
      </dl>
      <table className="user-table">
        <thead><tr><th>Subject</th><th>MT1</th><th>HY</th><th>MT2</th><th>Subject %</th></tr></thead>
        <tbody>
          {results.subjects.map((row) => (
            <tr key={row.subjectId}>
              <td>{row.name}</td>
              <td>{show(row.mt1, row.maxima.mt1)}</td><td>{show(row.hy, row.maxima.hy)}</td><td>{show(row.mt2, row.maxima.mt2)}</td>
              <td>{row.percentage == null ? '–' : `${row.percentage}%`}</td>
            </tr>
          ))}
          {!results.subjects.length && <tr><td colSpan="5">No subjects.</td></tr>}
        </tbody>
        <tfoot><tr><th colSpan="4">Overall (pass mark {card.passPercent}%)</th><th>{results.percentage == null ? '–' : `${results.percentage}%`}</th></tr></tfoot>
      </table>
      {!results.complete && results.missing.length > 0 && <p className="report-note">Marks are still missing for: {results.missing.join(', ')}.</p>}
      {card.exams.length > 0 && (
        <>
          <h3>Class tests and exams</h3>
          <table className="user-table">
            <thead><tr><th>Subject</th><th>Exam</th><th>Date</th><th>Score</th></tr></thead>
            <tbody>{card.exams.map((row, index) => <tr key={`${row.title}-${index}`}><td>{row.subject}</td><td>{row.title}</td><td>{new Date(row.date).toLocaleDateString()}</td><td>{row.score} / {row.maxMarks}{row.percentage != null ? ` (${row.percentage}%)` : ''}</td></tr>)}</tbody>
          </table>
        </>
      )}
      <p className="report-note">
        {card.attendance ? `Attendance: ${card.attendance.percentage ?? '–'}% (${card.attendance.counts.PRESENT} present, ${card.attendance.counts.ABSENT} absent, ${card.attendance.counts.LATE} late).` : ''}
        {card.outcome ? ` Year-end outcome: ${card.outcome.action.toLowerCase()}${card.outcome.toClassName ? ` to ${card.outcome.toClassName} (${card.outcome.toYear})` : ''}.` : ''}
      </p>
      <footer className="report-card-sign"><span>Class teacher</span><span>Principal</span><span>Guardian</span></footer>
    </article>
  );
}

export default function ReportCardPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const isStudent = user?.role === 'STUDENT';
  const [sections, setSections] = useState([]);
  const [cards, setCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const sectionId = params.get('section') || '';
  const year = params.get('year') || '';

  useEffect(() => {
    if (isStudent) return;
    AttendanceApi.sections()
      .then(({ sections: rows }) => {
        setSections(rows);
        if (!sectionId && rows[0]) setParams({ section: rows[0].id, ...(year ? { year } : {}) }, { replace: true });
        if (!rows.length) setLoading(false);
      })
      .catch((loadError) => { setError(loadError.message); setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStudent]);

  useEffect(() => {
    if (!isStudent && !sectionId) return undefined;
    let active = true;
    setLoading(true);
    setError('');
    const request = isStudent
      ? MarksApi.reportCard('me', year).then(({ card }) => [card])
      : MarksApi.sectionReportCards(sectionId, year).then((data) => data.cards);
    request
      .then((rows) => { if (active) setCards(rows); })
      .catch((loadError) => { if (active) { setCards([]); setError(loadError.message); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [isStudent, sectionId, year]);

  const update = (changes) => setParams({ ...(sectionId ? { section: sectionId } : {}), ...(year ? { year } : {}), ...changes });

  return (
    <section className="dashboard-page">
      <div className="welcome-row no-print">
        <div><div className="page-kicker">ACADEMIC PROGRESS</div><h1>Report cards</h1><p className="welcome-subtitle">Term results out of 100 with a {60}% pass mark. Use Print, then choose “Save as PDF”.</p></div>
        <button type="button" className="button button-primary" disabled={!cards.length} onClick={() => window.print()}><Printer size={16} /> Print / Save as PDF</button>
      </div>
      <div className="toolbar no-print">
        {!isStudent && (
          <select className="toolbar-select toolbar-select-lg" aria-label="Section" value={sectionId} onChange={(event) => update({ section: event.target.value })}>
            {sections.map((row) => <option key={row.id} value={row.id}>{row.className} · {row.name}</option>)}
          </select>
        )}
        <label className="inline-field">Academic year <input placeholder="current" maxLength="20" value={year} onChange={(event) => update({ year: event.target.value.trim() })} /></label>
      </div>
      {error && <div className="form-error no-print" role="alert">{error}</div>}
      {loading ? <p role="status">Loading report cards…</p> : cards.map((card) => <ReportCard key={card.student.id + card.academicYear} card={card} />)}
      {!loading && !cards.length && !error && <div className="empty-section-list">No report cards to show.</div>}
    </section>
  );
}
