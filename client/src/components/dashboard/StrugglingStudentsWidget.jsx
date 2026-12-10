import { TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import MarksApi from '../../api/marks.api.js';

/** Students whose overall average is below 50%, worst first - for staff who can act on it. */
export default function StrugglingStudentsWidget() {
  const [students, setStudents] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    MarksApi.strugglingStudents()
      .then(({ students: rows }) => { if (active) setStudents(rows); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, []);

  if (error || students === null) return null;
  if (!students.length) return null;

  return (
    <section className="struggling-widget">
      <div className="section-heading"><h2><TriangleAlert size={18} /> Students who may need attention</h2></div>
      <div className="user-table-wrap">
        <table className="user-table">
          <thead><tr><th>Name</th><th>Section</th><th>Overall average</th><th>Assessments graded</th></tr></thead>
          <tbody>
            {students.map((student) => (
              <tr key={student.studentId}>
                <td>{student.name}{student.rollNumber ? ` · Roll ${student.rollNumber}` : ''}</td>
                <td>{student.section || '—'}</td>
                <td><span className={`badge badge-${student.average < 35 ? 'danger' : 'warn'}`}>{student.average}%</span></td>
                <td>{student.assessmentsGraded}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="field-help">Below 50% average across every exam and term mark entered so far. Lowest first.</p>
    </section>
  );
}
