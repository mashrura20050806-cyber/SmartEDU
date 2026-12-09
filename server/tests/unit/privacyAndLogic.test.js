process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';
process.env.CLIENT_URL ||= 'http://localhost:5173';
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_DISABLED = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const sectionService = require('../../src/services/section.service');
const noticeService = require('../../src/services/notice.service');
const fileService = require('../../src/services/file.service');
const marksService = require('../../src/services/marks.service');
const submissionService = require('../../src/services/submission.service');

async function withDb(client, run) {
  const previous = DatabaseConnection.instance;
  DatabaseConnection.instance = { getClient: () => client };
  try { return await run(); } finally { DatabaseConnection.instance = previous; }
}

const teacher = { id: 'teacher-1', role: 'TEACHER', name: 'Tess' };

test('a section-specific assignment no longer opens every section of the class', async () => {
  let where;
  await withDb({ section: { findMany: async (args) => { where = args.where; return []; } } },
    () => sectionService.listSections(teacher));
  const text = JSON.stringify(where);
  assert.match(text, /"schoolClass":\{"assignments":\{"some":\{"teacherId":"teacher-1","sectionId":null\}\}\}/);
  assert.match(text, /"assignments":\{"some":\{"teacherId":"teacher-1"\}\}/, 'their own section assignment still counts');
});

test('adding a value to an empty term-mark slot is a new entry, changing a recorded one is not', async () => {
  const section = {
    id: 's1', classId: 'c1', classTeacherId: 'someone-else',
    schoolClass: { academicYear: '2026', subjects: [{ id: 'sub1', mt1MaxMarks: 100, hyMaxMarks: 100, mt2MaxMarks: 100 }] },
    assignments: [{ teacher: { id: 'teacher-1' }, subject: { id: 'sub1' } }],
    students: [{ id: 'stu1' }],
  };
  let existing = { mt1Mark: 40, hyMark: null, mt2Mark: null };
  const upserts = [];
  const client = {
    section: { findUnique: async () => ({ ...section }) },
    teacherAssignment: { findMany: async () => section.assignments.map(() => ({ teacher: { id: 'teacher-1' }, subject: { id: 'sub1' } })), findFirst: async () => null },
    $transaction: async (fn) => fn({
      termMark: { findUnique: async () => existing, upsert: async (args) => { upserts.push(args); } },
    }),
  };
  await withDb(client, async () => {
    await sectionService.saveTermMarks(teacher, 's1', { subjectId: 'sub1', academicYear: '2026', marks: [{ studentId: 'stu1', mt1Mark: 40, hyMark: 55, mt2Mark: null }] });
    assert.equal(upserts.length, 1);
    await assert.rejects(
      sectionService.saveTermMarks(teacher, 's1', { subjectId: 'sub1', academicYear: '2026', marks: [{ studentId: 'stu1', mt1Mark: 41, hyMark: null, mt2Mark: null }] }),
      { statusCode: 403 },
    );
  });
});

test('a notice author who lost their assignment can still fix a typo, but cannot re-aim the notice', async () => {
  const current = { id: 'n1', authorId: 'teacher-1', scope: 'CLASS', classId: 'c1', sectionId: null, studentId: null, title: 'Tset' };
  const client = {
    notice: { findUnique: async () => current, update: async ({ data }) => ({ ...current, ...data }) },
    schoolClass: { findUnique: async () => ({ id: 'c2' }) },
    teacherAssignment: { findFirst: async () => null },
    section: { findFirst: async () => null },
  };
  await withDb(client, async () => {
    const fixed = await noticeService.updateNotice('n1', { title: 'Test', scope: 'CLASS', classId: 'c1', sectionId: null, studentId: null }, teacher);
    assert.equal(fixed.title, 'Test');
    await assert.rejects(noticeService.updateNotice('n1', { scope: 'CLASS', classId: 'c2' }, teacher), { statusCode: 403 });
  });
});

test('teachers cannot publish files school-wide, and assistants only see school-wide files', async () => {
  await assert.rejects(
    withDb({}, () => fileService.createFile({ title: 'T', kind: 'TASK' }, null, teacher)),
    { statusCode: 403 },
  );
  const where = await withDb({}, () => fileService.visibleWhere({ id: 'a1', role: 'ASSISTANT' }));
  assert.deepEqual(where, { OR: [{ classId: null }, { uploaderId: 'a1' }] });
});

test('task stats count students with one grouped query instead of loading every student', async () => {
  const client = {
    teacherAssignment: { findMany: async () => [] },
    section: { findMany: async (args) => (args?.where ? [] : [{ id: 's1', classId: 'c1' }, { id: 's2', classId: 'c2' }]) },
    learningFile: { findMany: async () => [{ id: 'f1', kind: 'TASK', uploaderId: 'teacher-1', classId: 'c1', sectionId: null }] },
    taskSubmission: { groupBy: async () => [{ fileId: 'f1', status: 'GRADED', _count: { _all: 2 } }] },
    user: {
      groupBy: async () => [{ sectionId: 's1', _count: { _all: 30 } }, { sectionId: 's2', _count: { _all: 25 } }],
      findMany: async () => { throw new Error('must not load every student'); },
    },
  };
  const [withStats] = await withDb(client, () => fileService.listFiles(teacher, 'TASK'));
  assert.equal(withStats.stats.assigned, 30, 'only the students of the task\'s class are counted');
  assert.equal(withStats.stats.graded, 2);
});

test('creating an exam returns the marks count the list page reads', async () => {
  let selected;
  const client = {
    subject: { findUnique: async () => ({ classId: 'c1' }) },
    exam: { create: async (args) => { selected = args.select; return { id: 'e1', _count: { marks: 0 } }; } },
  };
  await withDb(client, () => marksService.createExam(
    { title: 'T', classId: 'c1', subjectId: 'sub1', maxMarks: 50, examDate: new Date().toISOString() },
    { id: 'admin', role: 'ADMIN' },
  ));
  assert.deepEqual(selected._count, { select: { marks: true } });
});

test('an assigned teacher can correct a mark, but not one in a class they do not teach', async () => {
  const mark = { exam: { classId: 'c1', subjectId: 'sub1', maxMarks: 100 }, student: { sectionId: 's1' } };
  const updates = [];
  const client = {
    mark: { findUnique: async () => mark, update: async (args) => { updates.push(args); return { id: 'm1' }; } },
    teacherAssignment: { findMany: async ({ where }) => (where.classId === 'c1' ? [{ sectionId: null }] : []) },
  };
  await withDb(client, async () => {
    await marksService.updateMark('m1', { score: 80 }, teacher);
    assert.equal(updates.length, 1);
    mark.exam.classId = 'c9';
    await assert.rejects(marksService.updateMark('m1', { score: 80 }, teacher), { statusCode: 403 });
  });
});

test('bulk grading only notifies students whose submission was really graded', async () => {
  const notified = [];
  const client = {
    teacherAssignment: { findMany: async () => [] },
    section: { findMany: async () => [] },
    learningFile: { findFirst: async () => ({ id: 'f1', kind: 'TASK', uploaderId: 'teacher-1', classId: 'c1', sectionId: null, points: 10, title: 'Essay' }) },
    taskSubmission: {
      findMany: async ({ where }) => (where.id ? [{ id: 'sub-ok', studentId: 'stu-ok' }] : []),
      updateMany: async () => ({ count: 1 }),
    },
    notification: { createManyAndReturn: async ({ data }) => { notified.push(...data.map((row) => row.userId)); return data.map((row, index) => ({ id: `n${index}`, isRead: false, createdAt: new Date(), ...row })); } },
    auditLog: { create: async () => ({}) },
  };
  const result = await withDb(client, async () => {
    const out = await submissionService.bulkGrade('f1', { submissionIds: ['sub-ok', 'sub-draft'], grade: 8, status: 'GRADED' }, teacher);
    await new Promise((resolve) => setImmediate(resolve));
    return out;
  });
  assert.equal(result.count, 1);
  assert.deepEqual(notified, ['stu-ok']);
});

test('"grade missing" gives students with no turned-in work a zero', async () => {
  const created = [];
  const client = {
    teacherAssignment: { findMany: async () => [] },
    section: { findMany: async () => [] },
    learningFile: { findFirst: async () => ({ id: 'f1', kind: 'TASK', uploaderId: 'teacher-1', classId: 'c1', sectionId: null, points: 10, title: 'Essay' }) },
    user: { findMany: async () => [{ id: 'a' }, { id: 'b' }] },
    taskSubmission: {
      findMany: async ({ where }) => (where.studentId ? [{ id: 'sub-a', studentId: 'a', status: 'SUBMITTED' }] : []),
      create: async ({ data }) => { created.push(data); return data; },
      update: async () => ({}),
      updateMany: async () => ({ count: 0 }),
    },
    $transaction: async (ops) => Promise.all(ops),
    notification: { createManyAndReturn: async () => [] },
    auditLog: { create: async () => ({}) },
  };
  const result = await withDb(client, () => submissionService.bulkGrade('f1', { submissionIds: [], gradeMissing: true }, teacher));
  assert.equal(result.gradedMissing, 1);
  assert.equal(created[0].studentId, 'b');
  assert.equal(created[0].grade, 0);
  assert.equal(created[0].status, 'GRADED');
});
