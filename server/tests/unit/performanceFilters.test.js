const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildGraph, filterResults, buildFacets, CATEGORY_ORDER,
} = require('../../src/utils/graphData');

const row = (subject, exam, percentage, category, date, extra = {}) => ({
  examId: `${subject}-${exam}`, subject, exam, category, percentage, score: percentage, maxMarks: 100, date, ...extra,
});

const results = [
  row('Maths', 'Quiz 1', 60, 'QUIZ', '2026-01-10T00:00:00Z'),
  row('Maths', 'Quiz 2', 70, 'QUIZ', '2026-02-10T00:00:00Z'),
  row('English', 'Quiz 1', 80, 'QUIZ', '2026-01-10T00:00:00Z'),
  row('Maths', 'Unit Exam', 65, 'EXAM', '2026-03-10T00:00:00Z'),
  row('Maths', 'MT1', 75, 'TERM', null, { academicYear: '2026' }),
];

test('filterResults narrows by category and by subject, and by both', () => {
  assert.equal(filterResults(results, {}).length, 5);
  assert.deepEqual(filterResults(results, { category: 'QUIZ' }).map((r) => r.examId), ['Maths-Quiz 1', 'Maths-Quiz 2', 'English-Quiz 1']);
  assert.deepEqual(filterResults(results, { subject: 'English' }).map((r) => r.examId), ['English-Quiz 1']);
  assert.deepEqual(filterResults(results, { category: 'QUIZ', subject: 'Maths' }).map((r) => r.examId), ['Maths-Quiz 1', 'Maths-Quiz 2']);
  assert.deepEqual(filterResults(results, { category: 'TERM' }).map((r) => r.examId), ['Maths-MT1']);
});

test('results without a category count as ordinary exams', () => {
  const old = [{ ...row('Maths', 'Old', 50, undefined, '2026-01-01T00:00:00Z') }];
  assert.equal(filterResults(old, { category: 'EXAM' }).length, 1);
  assert.equal(filterResults(old, { category: 'QUIZ' }).length, 0);
  assert.deepEqual(buildFacets(old).categories, [{ key: 'EXAM', count: 1 }]);
});

test('facets list only categories that have results, in a fixed order, plus subject counts', () => {
  const facets = buildFacets(results);
  assert.equal(facets.total, 5);
  assert.deepEqual(facets.categories.map((c) => c.key), ['QUIZ', 'EXAM', 'TERM']);
  assert.ok(CATEGORY_ORDER.indexOf('QUIZ') < CATEGORY_ORDER.indexOf('EXAM'));
  assert.deepEqual(facets.subjects, [{ name: 'English', count: 1 }, { name: 'Maths', count: 4 }]);
});

test('graph points carry the ids of the assessments behind them, so a click can find them', () => {
  const graph = buildGraph(filterResults(results, { category: 'QUIZ' }));
  const maths = graph.subjects.find((s) => s.subject === 'Maths');
  assert.deepEqual(maths.points.map((p) => p.id), ['Maths-Quiz 1', 'Maths-Quiz 2']);
  // Quiz 1 was sat by Maths and English on the same day, so that round holds both; Quiz 2 was Maths only.
  assert.deepEqual(graph.overall.find((p) => p.label === 'Quiz 2').ids, ['Maths-Quiz 2']);
  assert.deepEqual(graph.overall.find((p) => p.label === 'Quiz 1').ids.sort(), ['English-Quiz 1', 'Maths-Quiz 1']);
});

test('a filtered graph is built only from what is left', () => {
  const graph = buildGraph(filterResults(results, { subject: 'English' }));
  assert.equal(graph.subjects.length, 1);
  assert.equal(graph.summary.average, 80);
  assert.equal(graph.summary.weakest, null);
});
