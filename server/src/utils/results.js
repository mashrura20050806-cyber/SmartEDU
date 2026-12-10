/**
 * Turning recorded term marks into one overall result. Pure functions, shared by promotion and report cards.
 *
 * Policy (generic, kept in one place so it can be changed in one place):
 *  - Every assessment is converted to a percentage of its own maximum, so marks are comparable (the school
 *    scale is out of 100).
 *  - A subject's result is the average of the assessments recorded for it (MT1, HY, MT2).
 *  - The overall result is the average of the subject results.
 *  - 60% is the pass mark: 60 and above passes.
 *  - A result is only "complete" when every subject of the class has at least one recorded assessment.
 */
const PASS_PERCENT = 60;

const FIELDS = [['mt1Mark', 'mt1MaxMarks'], ['hyMark', 'hyMaxMarks'], ['mt2Mark', 'mt2MaxMarks']];

const round1 = (value) => Math.round(value * 10) / 10;
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function subjectResult(subject, termMark) {
  const percentages = FIELDS
    .map(([markKey, maxKey]) => (
      termMark && termMark[markKey] != null && subject[maxKey] > 0 ? (termMark[markKey] / subject[maxKey]) * 100 : null
    ))
    .filter((value) => value !== null);
  return {
    subjectId: subject.id,
    name: subject.name,
    code: subject.code ?? null,
    mt1: termMark?.mt1Mark ?? null,
    hy: termMark?.hyMark ?? null,
    mt2: termMark?.mt2Mark ?? null,
    maxima: { mt1: subject.mt1MaxMarks, hy: subject.hyMaxMarks, mt2: subject.mt2MaxMarks },
    percentage: percentages.length ? round1(mean(percentages)) : null,
    assessments: percentages.length,
  };
}

/** `subjects`: the class's subjects. `termMarks`: one student's TermMark rows for the year. */
function summarizeResults(subjects, termMarks) {
  const bySubject = new Map(termMarks.map((row) => [row.subjectId, row]));
  const results = subjects.map((subject) => subjectResult(subject, bySubject.get(subject.id)));
  const graded = results.filter((row) => row.percentage !== null);
  const percentage = graded.length ? round1(mean(graded.map((row) => row.percentage))) : null;
  return {
    subjects: results,
    percentage,
    gradedSubjects: graded.length,
    totalSubjects: subjects.length,
    complete: subjects.length > 0 && graded.length === subjects.length,
    missing: results.filter((row) => row.percentage === null).map((row) => row.name),
    passed: percentage === null ? null : percentage >= PASS_PERCENT,
    passPercent: PASS_PERCENT,
  };
}

/** The numeric grade of a class: its `grade` field, else the first number in its name ("Class 6" -> 6). */
function gradeOf(schoolClass) {
  if (Number.isInteger(schoolClass.grade)) return schoolClass.grade;
  const match = /\d+/.exec(schoolClass.name || '');
  return match ? Number(match[0]) : null;
}

/** "2026" -> "2027", "2026-2027" -> "2027-2028"; anything else is left for the user to type. */
function nextAcademicYear(year) {
  const single = /^(\d{4})$/.exec(year);
  if (single) return String(Number(single[1]) + 1);
  const range = /^(\d{4})\s*[-/]\s*(\d{4})$/.exec(year);
  if (range) return `${Number(range[1]) + 1}-${Number(range[2]) + 1}`;
  return '';
}

module.exports = { PASS_PERCENT, summarizeResults, subjectResult, gradeOf, nextAcademicYear };
