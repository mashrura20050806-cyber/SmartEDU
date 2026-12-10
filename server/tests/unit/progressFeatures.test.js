process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5433/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret-unit-test-secret-unit-test';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildGraph, orderResults, percentage, average, trendOf } = require('../../src/utils/graphData');
const { parsePagination, paginate } = require('../../src/utils/pagination');
const { ok, created, fail } = require('../../src/utils/apiResponse');
const validate = require('../../src/middleware/validate');
const notFound = require('../../src/middleware/notFound');
const { z } = require('zod');
const { groupSubjectTeachers, attendancePercent, canEditInfo } = require('../../src/services/classInfo.service');
const { updateClassInfoSchema } = require('../../src/validators/classInfo.schema');

const row = (subject, exam, percent, extra = {}) => ({ subject, exam, percentage: percent, score: percent, maxMarks: 100, ...extra });

test('graphData: term marks are ordered MT1 -> HY -> MT2 and exam dates sit among them', () => {
  const ordered = orderResults([
    row('Math', 'MT2', 80, { academicYear: '2026' }),
    row('Math', 'MT1', 60, { academicYear: '2026' }),
    row('Math', 'HY', 70, { academicYear: '2026' }),
  ]);
  assert.deepEqual(ordered.map((r) => r.exam), ['MT1', 'HY', 'MT2']);
  const mixed = orderResults([
    row('Math', 'Quiz', 50, { date: '2026-12-20T00:00:00Z' }),
    row('Math', 'MT1', 60, { academicYear: '2026' }),
  ]);
  assert.deepEqual(mixed.map((r) => r.exam), ['MT1', 'Quiz']);
});

test('graphData: builds overall, per-subject and summary series with improvement trends', () => {
  const graph = buildGraph([
    row('Math', 'MT1', 60, { academicYear: '2026' }), row('Math', 'HY', 72, { academicYear: '2026' }), row('Math', 'MT2', 84, { academicYear: '2026' }),
    row('English', 'MT1', 80, { academicYear: '2026' }), row('English', 'HY', 70, { academicYear: '2026' }), row('English', 'MT2', 60, { academicYear: '2026' }),
  ]);
  assert.deepEqual(graph.overall.map((p) => [p.label, p.percentage]), [['MT1', 70], ['HY', 71], ['MT2', 72]]);
  const math = graph.subjects.find((s) => s.subject === 'Math');
  const english = graph.subjects.find((s) => s.subject === 'English');
  assert.equal(math.change, 24);
  assert.equal(math.trend, 'improving');
  assert.equal(english.change, -20);
  assert.equal(english.trend, 'declining');
  assert.equal(graph.summary.average, 71);
  assert.equal(graph.summary.best.subject, 'Math');
  assert.equal(graph.summary.weakest.subject, 'English');
  assert.equal(graph.summary.overallChange, 2);
  assert.equal(graph.summary.trend, 'steady');
});

test('graphData: handles no data and a single assessment without inventing a trend', () => {
  assert.deepEqual(buildGraph([]).overall, []);
  assert.equal(buildGraph([]).summary.average, null);
  const single = buildGraph([row('Math', 'MT1', 55, { academicYear: '2026' })]);
  assert.equal(single.subjects[0].change, null);
  assert.equal(single.subjects[0].trend, null);
  assert.equal(single.summary.weakest, null);
});

test('graphData helpers', () => {
  assert.equal(percentage(45, 60), 75);
  assert.equal(percentage(null, 60), null);
  assert.equal(average([]), null);
  assert.equal(trendOf(2.9), 'steady');
  assert.equal(trendOf(3), 'improving');
  assert.equal(trendOf(-3), 'declining');
});

test('pagination clamps bad input and slices lists', () => {
  assert.deepEqual(parsePagination({}), { page: 1, limit: 10, skip: 0, take: 10 });
  assert.deepEqual(parsePagination({ page: '3', limit: '5' }), { page: 3, limit: 5, skip: 10, take: 5 });
  assert.equal(parsePagination({ page: '-4', limit: '9999' }).limit, 100);
  assert.equal(parsePagination({ page: 'abc' }).page, 1);
  const { items, pagination } = paginate([1, 2, 3, 4, 5], { page: 9, limit: 2 });
  assert.deepEqual(items, [5]);
  assert.deepEqual(pagination, { page: 3, limit: 2, total: 5, totalPages: 3 });
  assert.equal(paginate([], { page: 1, limit: 5 }).pagination.totalPages, 1);
});

test('apiResponse builds the { data, error } envelope', () => {
  const sent = [];
  const res = { status(code) { sent.push(code); return this; }, json(body) { sent.push(body); return this; } };
  ok(res, { a: 1 });
  created(res, { b: 2 });
  fail(res, 'nope', 418);
  assert.deepEqual(sent, [200, { data: { a: 1 }, error: null }, 201, { data: { b: 2 }, error: null }, 418, { data: null, error: { message: 'nope' } }]);
});

test('validate() replaces the request value on success and raises a 400 on failure', () => {
  const middleware = validate(z.object({ n: z.coerce.number().int() }), 'query');
  const req = { query: { n: '7' } };
  let error;
  middleware(req, {}, (e) => { error = e; });
  assert.equal(error, undefined);
  assert.equal(req.query.n, 7);
  middleware({ query: { n: 'x' } }, {}, (e) => { error = e; });
  assert.equal(error.statusCode, 400);
});

test('notFound() answers with the error envelope', () => {
  let status; let body;
  notFound({ method: 'GET', originalUrl: '/api/v1/nope?x=1' }, { status(c) { status = c; return this; }, json(b) { body = b; } });
  assert.equal(status, 404);
  assert.equal(body.error.message, 'No such endpoint: GET /api/v1/nope');
});

test('class info: subject teachers are grouped per subject; a subject nobody is assigned to falls back to general teachers', () => {
  const subjects = [{ id: 'm', name: 'Math', code: 'M' }, { id: 'e', name: 'English', code: 'E' }, { id: 's', name: 'Science', code: 'S' }];
  const ann = { id: 'ann', name: 'Ann' };
  const bob = { id: 'bob', name: 'Bob' };
  const grouped = groupSubjectTeachers(subjects, [
    { subjectId: 'm', teacher: ann }, { subjectId: 'm', teacher: ann }, { subjectId: 'e', teacher: bob }, { subjectId: null, teacher: bob },
  ]);
  assert.deepEqual(grouped[0].teachers, [ann], 'a general teacher is not added to a subject that has its own teacher');
  assert.deepEqual(grouped[1].teachers, [bob]);
  assert.deepEqual(grouped[2].teachers, [bob], 'with no specific teacher, the teacher with no subject is shown');
  assert.deepEqual(groupSubjectTeachers(subjects, []).map((g) => g.teachers), [[], [], []]);
});

test('class info: attendance ignores excused days and counts late as attended', () => {
  assert.equal(attendancePercent([]), null);
  assert.equal(attendancePercent([{ status: 'EXCUSED' }]), null);
  assert.equal(attendancePercent([{ status: 'PRESENT' }, { status: 'LATE' }, { status: 'ABSENT' }, { status: 'EXCUSED' }]), 66.7);
});

test('class info: only leadership and the section class teacher may edit', () => {
  const section = { classTeacherId: 'ct' };
  assert.equal(canEditInfo({ id: 'ct', role: 'CLASS_TEACHER' }, section), true);
  assert.equal(canEditInfo({ id: 'a', role: 'ADMIN' }, section), true);
  assert.equal(canEditInfo({ id: 'p', role: 'PRINCIPAL' }, section), true);
  assert.equal(canEditInfo({ id: 't', role: 'TEACHER' }, section), false);
  assert.equal(canEditInfo({ id: 's', role: 'STUDENT' }, section), false);
});

test('class info schema: needs at least one known field and caps their length', () => {
  assert.equal(updateClassInfoSchema.safeParse({}).success, false);
  assert.equal(updateClassInfoSchema.safeParse({ unknown: 'x' }).success, false);
  assert.equal(updateClassInfoSchema.safeParse({ routine: 'x'.repeat(4001) }).success, false);
  assert.equal(updateClassInfoSchema.safeParse({ routine: '' }).success, true);
});
