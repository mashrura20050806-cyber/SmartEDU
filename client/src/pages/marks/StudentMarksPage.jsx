import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import MarksApi from '../../api/marks.api.js';
import SubjectTotalsTable from './SubjectTotalsTable.jsx';

export default function StudentMarksPage() {
  const [marks, setMarks] = useState([]);
  const [termMarks, setTermMarks] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([MarksApi.mine(), MarksApi.myTermMarks(), MarksApi.mySummary()])
      .then(([{ marks: rows }, { termMarks: terms }, { summary: totals }]) => {
        setMarks(rows);
        setTermMarks(terms);
        setSummary(totals);
      })
      .catch((loadError) => setError(loadError.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <section className="dashboard-page">
      <div className="welcome-row"><div><div className="page-kicker">ACADEMIC PROGRESS</div><h1>My marks</h1><p className="welcome-subtitle">Review your scores and assessment feedback.</p></div><Link className="button button-secondary" to="/app/performance">Performance graph</Link></div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {loading ? <p role="status">Loading marks…</p> : (
        <>
          {summary && <>
            <div className="section-heading"><div><span className="page-kicker">{summary.section ? `${summary.section.className} · ${summary.section.name}` : 'NO SECTION YET'}</span><h2>{summary.student.name}: total marks by subject</h2></div></div>
            <SubjectTotalsTable subjects={summary.subjects} total={summary.total} />
          </>}
          <div className="section-heading"><div><span className="page-kicker">FIXED ASSESSMENTS</span><h2>Term results</h2></div></div>
          <div className="user-table-wrap"><table className="user-table"><thead><tr><th>Class</th><th>Academic year</th><th>Subject</th><th>MT1</th><th>HY</th><th>MT2</th></tr></thead><tbody>
            {termMarks.map((result) => <tr key={`${result.subject.id}-${result.academicYear}`}>
              <td>{result.subject.schoolClass.name}</td><td>{result.academicYear}</td><td>{result.subject.name}</td>
              <td>{result.mt1Mark ?? '—'} / {result.subject.mt1MaxMarks}</td>
              <td>{result.hyMark ?? '—'} / {result.subject.hyMaxMarks}</td>
              <td>{result.mt2Mark ?? '—'} / {result.subject.mt2MaxMarks}</td>
            </tr>)}
            {!termMarks.length && <tr><td colSpan="6">Term results will appear here once teachers record them.</td></tr>}
          </tbody></table></div>
          {marks.length > 0 && <>
            <div className="section-heading"><div><span className="page-kicker">OTHER ASSESSMENTS</span><h2>Exam results</h2></div></div>
            <div className="user-table-wrap"><table className="user-table"><thead><tr><th>Exam</th><th>Subject</th><th>Class</th><th>Date</th><th>Score</th><th>Feedback</th></tr></thead><tbody>
              {marks.map((mark) => <tr key={mark.id}><td>{mark.exam.title}</td><td>{mark.exam.subject.name}</td><td>{mark.exam.schoolClass.name}</td><td>{new Date(mark.exam.examDate).toLocaleDateString()}</td><td>{mark.score} / {mark.exam.maxMarks} ({((mark.score / mark.exam.maxMarks) * 100).toFixed(1)}%)</td><td>{mark.comment || '—'}</td></tr>)}
            </tbody></table></div>
          </>}
        </>
      )}
    </section>
  );
}