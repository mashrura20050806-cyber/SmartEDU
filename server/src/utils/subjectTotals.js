/**
 * Adds a student's results up per subject.
 * A result looks like { subject, score, maxMarks } (exam marks and MT1 / HY / MT2 term marks alike, see
 * marks.service toResultRows). The total for a subject is the sum of every score over the sum of every maximum,
 * so a 20-mark quiz weighs less than a 100-mark exam instead of counting the same.
 */
const round1 = (value) => Number(value.toFixed(1));

function totalOf(rows) {
  const score = rows.reduce((sum, row) => sum + row.score, 0);
  const maxMarks = rows.reduce((sum, row) => sum + row.maxMarks, 0);
  return {
    score: round1(score),
    maxMarks: round1(maxMarks),
    percentage: maxMarks > 0 ? round1((score / maxMarks) * 100) : null,
    assessments: rows.length,
  };
}

function subjectTotals(results) {
  const usable = results.filter((row) => row.score != null && row.maxMarks > 0);
  const bySubject = new Map();
  for (const row of usable) {
    if (!bySubject.has(row.subject)) bySubject.set(row.subject, []);
    bySubject.get(row.subject).push(row);
  }
  const subjects = [...bySubject.entries()]
    .map(([subject, rows]) => ({ subject, ...totalOf(rows) }))
    .sort((a, b) => a.subject.localeCompare(b.subject));
  return { subjects, total: totalOf(usable) };
}

module.exports = { subjectTotals, totalOf };
