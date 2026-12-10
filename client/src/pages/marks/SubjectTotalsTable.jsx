/** "78 / 120" with the percentage underneath; an em dash when the student has no marks in the subject. */
export function ScoreCell({ item }) {
  if (!item) return <span className="muted-hidden">—</span>;
  return (
    <span className="score-cell">
      <strong>{item.score}</strong><span> / {item.maxMarks}</span>
      {item.percentage != null && <small>{item.percentage}%</small>}
    </span>
  );
}

/** One student's marks added up per subject, with a total row. Used on the student's own marks page. */
export default function SubjectTotalsTable({ subjects, total }) {
  if (!subjects.length) return <p className="field-help">Your subject totals will appear here once teachers record marks.</p>;
  return (
    <div className="user-table-wrap">
      <table className="user-table">
        <thead><tr><th>Subject</th><th>Marks obtained</th><th>Out of</th><th>Percentage</th><th>Assessments</th></tr></thead>
        <tbody>
          {subjects.map((row) => (
            <tr key={row.subject}>
              <td>{row.subject}</td><td><strong>{row.score}</strong></td><td>{row.maxMarks}</td><td>{row.percentage ?? '—'}%</td><td>{row.assessments}</td>
            </tr>
          ))}
          <tr className="table-total-row">
            <td>Total</td><td><strong>{total.score}</strong></td><td>{total.maxMarks}</td><td>{total.percentage ?? '—'}%</td><td>{total.assessments}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
