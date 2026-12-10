/**
 * Turns a student's flat list of assessment results into the series a progress graph needs.
 * A result looks like { exam, subject, date, academicYear, score, maxMarks, percentage }.
 * Exam results carry a real date; MT1 / HY / MT2 term results do not, so they are placed on a
 * nominal timeline (MT1 -> June, HY -> September, MT2 -> December of the academic year).
 */
const TERM_MONTH = Object.freeze({ MT1: 5, HY: 8, MT2: 11 });
const TREND_THRESHOLD = 3; // percentage points of movement before we call it improving or declining

const round1 = (value) => Number(value.toFixed(1));
const average = (values) => (values.length ? round1(values.reduce((sum, value) => sum + value, 0) / values.length) : null);

function percentage(score, maxMarks) {
  if (score == null || !maxMarks) return null;
  return round1((score / maxMarks) * 100);
}

function sortKey(result) {
  if (result.date) return new Date(result.date).getTime();
  const year = Number(String(result.academicYear || '').match(/\d{4}/)?.[0]) || 0;
  return Date.UTC(year, TERM_MONTH[result.exam] ?? 0, 15);
}

function orderResults(results) {
  return [...results].sort((a, b) => sortKey(a) - sortKey(b) || String(a.subject).localeCompare(String(b.subject)));
}

function trendOf(change) {
  if (change == null) return null;
  if (change >= TREND_THRESHOLD) return 'improving';
  if (change <= -TREND_THRESHOLD) return 'declining';
  return 'steady';
}

/** One point per assessment round: results from the same exam (or term) are averaged across subjects. */
function buildOverall(ordered) {
  const rounds = new Map();
  for (const result of ordered) {
    const day = result.date ? new Date(result.date).toISOString().slice(0, 10) : '';
    const key = result.academicYear ? `${result.academicYear}|${result.exam}` : `${result.exam}|${day}`;
    if (!rounds.has(key)) rounds.set(key, { label: result.exam, values: [], ids: [], at: sortKey(result) });
    rounds.get(key).values.push(result.percentage);
    if (result.examId) rounds.get(key).ids.push(result.examId);
  }
  return [...rounds.values()]
    .sort((a, b) => a.at - b.at)
    .map(({ label, values, ids }) => ({ label, percentage: average(values), count: values.length, ids }));
}

function buildSubjects(ordered) {
  const bySubject = new Map();
  for (const result of ordered) {
    if (!bySubject.has(result.subject)) bySubject.set(result.subject, []);
    bySubject.get(result.subject).push({
      label: result.exam, percentage: result.percentage, score: result.score, maxMarks: result.maxMarks, id: result.examId || null,
    });
  }
  return [...bySubject.entries()].map(([subject, points]) => {
    const change = points.length > 1 ? round1(points[points.length - 1].percentage - points[0].percentage) : null;
    return {
      subject,
      points,
      average: average(points.map((point) => point.percentage)),
      latest: points[points.length - 1].percentage,
      change,
      trend: trendOf(change),
    };
  }).sort((a, b) => a.subject.localeCompare(b.subject));
}

function buildGraph(results) {
  const ordered = orderResults(results.filter((result) => result.percentage != null));
  const overall = buildOverall(ordered);
  const subjects = buildSubjects(ordered);
  const ranked = [...subjects].sort((a, b) => b.average - a.average);
  const overallChange = overall.length > 1
    ? round1(overall[overall.length - 1].percentage - overall[0].percentage)
    : null;
  return {
    overall,
    subjects,
    summary: {
      average: average(ordered.map((result) => result.percentage)),
      best: ranked[0] ? { subject: ranked[0].subject, average: ranked[0].average } : null,
      weakest: ranked.length > 1 ? { subject: ranked[ranked.length - 1].subject, average: ranked[ranked.length - 1].average } : null,
      overallChange,
      trend: trendOf(overallChange),
    },
  };
}

/** The kinds of assessment a student can filter by, in the order they are shown. TERM is MT1 / HY / MT2. */
const CATEGORY_ORDER = Object.freeze(['QUIZ', 'CLASS_TEST', 'EXAM', 'PROJECT', 'TERM']);

/** Keeps only the results in a category and / or subject. Anything not asked for is left alone. */
function filterResults(results, { category, subject } = {}) {
  return results.filter((result) => (!category || (result.category || 'EXAM') === category)
    && (!subject || result.subject === subject));
}

/** How many results there are per category and per subject, so the screen can offer only filters that have something in them. */
function buildFacets(results) {
  const categories = CATEGORY_ORDER
    .map((key) => ({ key, count: results.filter((result) => (result.category || 'EXAM') === key).length }))
    .filter((item) => item.count > 0);
  const subjectCounts = new Map();
  for (const result of results) subjectCounts.set(result.subject, (subjectCounts.get(result.subject) || 0) + 1);
  const subjects = [...subjectCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { total: results.length, categories, subjects };
}

module.exports = {
  buildGraph, orderResults, percentage, average, trendOf, sortKey, filterResults, buildFacets, CATEGORY_ORDER, TREND_THRESHOLD,
};
