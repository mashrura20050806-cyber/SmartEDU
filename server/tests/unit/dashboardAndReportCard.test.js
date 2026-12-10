/** Unit tests for dashboard.service (widget loaders, priorities, graceful failure) and reportCard.service. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeDb, ID, USERS, UUID } = require('./support/autoFake');

const fake = installFakeDb();
const noticeService = require('../../src/services/notice.service');
const fileService = require('../../src/services/file.service');
const marksService = require('../../src/services/marks.service');
const classService = require('../../src/services/class.service');
const submissionService = require('../../src/services/submission.service');
const PermissionRegistry = require('../../src/core/singletons/PermissionRegistry');
const dashboard = require('../../src/services/dashboard.service');
const reportCards = require('../../src/services/reportCard.service');

/** Swaps functions on a (shared) service object for the length of one test. */
async function withStubs(target, stubs, run) {
  const saved = Object.fromEntries(Object.keys(stubs).map((key) => [key, target[key]]));
  Object.assign(target, stubs);
  try { return await run(); } finally { Object.assign(target, saved); }
}

const HOUR = 3600000;
const task = (id, title, dueInHours) => ({ id, title, dueAt: dueInHours == null ? null : new Date(Date.now() + dueInHours * HOUR) });

test('LOADERS.NOTICE: counts the notices and previews the first three titles', async () => {
  await withStubs(noticeService, { listNotices: async () => ['A', 'B', 'C', 'D'].map((title, index) => ({ id: `n${index}`, title })) }, async () => {
    assert.deepEqual(await dashboard.LOADERS.NOTICE(USERS.TEACHER), {
      count: 4, items: [{ id: 'n0', text: 'A' }, { id: 'n1', text: 'B' }, { id: 'n2', text: 'C' }],
    });
  });
});
test('LOADERS.FILES: staff just see the task list with due dates', async () => {
  await withStubs(fileService, { listFiles: async () => [task('t1', 'Worksheet', 5), task('t2', 'Open task', null)] }, async () => {
    const result = await dashboard.LOADERS.FILES(USERS.TEACHER);
    assert.equal(result.count, 2);
    assert.match(result.items[0].meta, /^Due \d{4}-\d{2}-\d{2}$/);
    assert.equal(result.items[1].meta, '');
  });
});
test('LOADERS.FILES: a student sees red (due very soon) before yellow (some runway) before green (done or far off); only three are previewed', async () => {
  const files = [task('far', 'Far', 200), task('done', 'Done', 1), task('soon', 'Soon', 2), task('mid', 'Mid', 30), task('none', 'No date', null)];
  await withStubs(fileService, { listFiles: async () => files }, async () => {
    await withStubs(submissionService, { listMySubmissions: async () => [{ fileId: 'done', status: 'SUBMITTED' }, { fileId: 'far', status: 'DRAFT' }] }, async () => {
      const { items } = await dashboard.LOADERS.FILES(USERS.STUDENT);
      assert.deepEqual(items.map((item) => [item.id, item.priority]), [['soon', 'red'], ['mid', 'yellow'], ['far', 'green']]);
    });
  });
});
test('LOADERS.FILES: a past-due unsubmitted task is red; a DRAFT does not count as handed in', async () => {
  await withStubs(fileService, { listFiles: async () => [task('late', 'Late', -5), task('ok', 'OK', 100)] }, async () => {
    await withStubs(submissionService, { listMySubmissions: async () => [{ fileId: 'late', status: 'DRAFT' }] }, async () => {
      const { items } = await dashboard.LOADERS.FILES(USERS.STUDENT);
      assert.equal(items[0].priority, 'red');
      assert.equal(items[0].id, 'late');
    });
  });
});
test('LOADERS.MARKS: students get their average and trend; staff get the exam list', async () => {
  await withStubs(marksService, {
    getMyPerformance: async () => ({ results: [1, 2], averagePercentage: 71.5, graph: { summary: { trend: 'up' } } }),
    listExams: async () => [{ id: 'e1', title: 'Quiz' }],
  }, async () => {
    assert.deepEqual(await dashboard.LOADERS.MARKS(USERS.STUDENT), { count: 2, average: 71.5, trend: 'up' });
    assert.deepEqual(await dashboard.LOADERS.MARKS(USERS.TEACHER), { count: 1, items: [{ id: 'e1', text: 'Quiz' }] });
  });
});
test('LOADERS: classes, people, subjects, assignments and permissions are plain counts', async () => {
  await withStubs(classService, { listClasses: async () => [{}, {}, {}] }, async () => {
    assert.deepEqual(await dashboard.LOADERS.CLASSES(USERS.ADMIN), { count: 3 });
  });
  fake.on('user.count', async ({ where }) => (where.status === 'ACTIVE' ? 40 : 2));
  assert.deepEqual(await dashboard.LOADERS.USERS(), { count: 40, pending: 2 });
  fake.on('subject.count', async () => 7);
  fake.on('teacherAssignment.count', async () => 5);
  fake.on('permission.count', async () => 96);
  assert.deepEqual(await dashboard.LOADERS.SUBJECTS(), { count: 7 });
  assert.deepEqual(await dashboard.LOADERS.ASSIGNMENTS(), { count: 5 });
  assert.deepEqual(await dashboard.LOADERS.RBAC(), { count: 96 });
});

const allow = (modules) => fake.on('permission.findMany', async ({ where }) => modules.map((module) => ({
  module, canView: true, canWrite: false, canModify: false, role: where.role,
})));

test('getDashboard: shows only the widgets the role may view, with their live numbers', async () => {
  PermissionRegistry.getInstance().invalidate();
  allow(['NOTICE', 'FILES']);
  await withStubs(noticeService, { listNotices: async () => [{ id: 'n', title: 'Hello' }] }, async () => {
    await withStubs(fileService, { listFiles: async () => [] }, async () => {
      await withStubs(submissionService, { listMySubmissions: async () => [] }, async () => {
        const result = await dashboard.getDashboard(USERS.STUDENT);
        assert.equal(result.role, 'STUDENT');
        assert.ok(result.headline.title);
        assert.deepEqual(result.widgets.map((widget) => widget.module), ['NOTICE', 'FILES'], 'MARKS is hidden: no view permission');
        assert.equal(result.widgets[0].count, 1);
      });
    });
  });
});
test('getDashboard: one failing widget is marked unavailable instead of blanking the dashboard', async () => {
  PermissionRegistry.getInstance().invalidate();
  allow(['NOTICE', 'FILES']);
  await withStubs(noticeService, { listNotices: async () => { throw new Error('db down'); } }, async () => {
    await withStubs(fileService, { listFiles: async () => [] }, async () => {
      await withStubs(submissionService, { listMySubmissions: async () => [] }, async () => {
        const { widgets } = await dashboard.getDashboard(USERS.STUDENT);
        assert.equal(widgets[0].unavailable, true);
        assert.equal(widgets[0].count, null);
        assert.equal(widgets[1].count, 0);
      });
    });
  });
});
test('getDashboard: a role with no permissions gets an empty widget list', async () => {
  PermissionRegistry.getInstance().invalidate();
  allow([]);
  assert.deepEqual((await dashboard.getDashboard(USERS.STUDENT)).widgets, []);
});

// ---------------- report cards ----------------
const SUBJECT = { id: UUID(301), name: 'Mathematics', code: 'MATH', classId: ID.classId, mt1MaxMarks: 50, hyMaxMarks: 100, mt2MaxMarks: 50, schoolClass: { name: 'Class 5' } };
const studentRow = (academicYear = '2026') => ({
  id: ID.student, name: 'Sam Student', institutionalId: 'STU-1', rollNumber: '1',
  section: { id: ID.sectionId, name: 'SEC-A', classTeacher: { name: 'Cal' }, schoolClass: { id: ID.classId, name: 'Class 5', academicYear } },
});

test('buildCard: an unknown student is 404, and so is a student who is not in any class', async () => {
  await assert.rejects(reportCards.buildCard(ID.student), (e) => e.statusCode === 404);
  fake.on('user.findUnique', async () => ({ id: ID.student, name: 'S', section: null }));
  await assert.rejects(reportCards.buildCard(ID.student), /not in a class/);
});
test('buildCard: the current year lists every subject of the class with percentages, attendance and the exam list', async () => {
  fake.on('user.findUnique', async () => studentRow());
  fake.on('termMark.findMany', async () => [{ subjectId: SUBJECT.id, mt1Mark: 40, hyMark: 80, mt2Mark: 30, subject: SUBJECT }]);
  fake.on('subject.findMany', async () => [SUBJECT, { ...SUBJECT, id: UUID(302), name: 'English', code: 'ENG' }]);
  fake.on('mark.findMany', async () => [{ score: 18, exam: { title: 'Quiz 1', maxMarks: 20, examDate: new Date('2026-02-01'), subject: { name: 'Mathematics' } } }]);
  fake.on('attendanceRecord.findMany', async () => [{ studentId: ID.student, date: new Date('2026-03-02T00:00:00Z'), status: 'PRESENT', period: 0 }]);
  const card = await reportCards.buildCard(ID.student);
  assert.equal(card.academicYear, '2026');
  assert.equal(card.className, 'Class 5');
  assert.equal(card.sectionName, 'SEC-A');
  assert.equal(card.classTeacher, 'Cal');
  assert.equal(card.passPercent, 60);
  assert.deepEqual(card.exams, [{ title: 'Quiz 1', subject: 'Mathematics', date: new Date('2026-02-01'), score: 18, maxMarks: 20, percentage: 90 }]);
  assert.equal(card.attendance.percentage, 100);
  assert.equal(card.outcome, null);
  assert.ok(card.results);
});
test('buildCard: a past year uses only the subjects with recorded marks, and shows the promotion outcome', async () => {
  fake.on('user.findUnique', async () => studentRow('2026'));
  fake.on('termMark.findMany', async () => [{ subjectId: SUBJECT.id, mt1Mark: 40, hyMark: null, mt2Mark: null, subject: SUBJECT }]);
  fake.on('promotionRecord.findFirst', async () => ({ action: 'PROMOTED', toClassName: 'Class 6', toYear: '2027' }));
  const card = await reportCards.buildCard(ID.student, '2025');
  assert.equal(card.academicYear, '2025');
  assert.equal(card.className, 'Class 5');
  assert.equal(card.sectionName, null);
  assert.equal(card.attendance, null);
  assert.deepEqual(card.exams, []);
  assert.deepEqual(card.outcome, { action: 'PROMOTED', toClassName: 'Class 6', toYear: '2027' });
  fake.on('termMark.findMany', async () => []);
  await assert.rejects(reportCards.buildCard(ID.student, '2024'), (e) => e.statusCode === 404 && /2024/.test(e.message));
  fake.on('promotionRecord.findFirst', async () => null);
});
test('getStudentCard: assistants are refused; students may only open their own', async () => {
  await assert.rejects(reportCards.getStudentCard(USERS.ASSISTANT, ID.student), (e) => e.statusCode === 403);
  await assert.rejects(reportCards.getStudentCard(USERS.STUDENT, ID.anyId), (e) => e.statusCode === 404);
  fake.on('user.findUnique', async () => studentRow());
  fake.on('termMark.findMany', async () => []);
  fake.on('subject.findMany', async () => [SUBJECT]);
  const card = await reportCards.getStudentCard(USERS.STUDENT, ID.student);
  assert.equal(card.student.id, ID.student);
});
test('getSectionCards: students and assistants are refused; students without a card are skipped', async () => {
  await assert.rejects(reportCards.getSectionCards(USERS.STUDENT, ID.sectionId), (e) => e.statusCode === 403);
  await assert.rejects(reportCards.getSectionCards(USERS.ASSISTANT, ID.sectionId), (e) => e.statusCode === 403);
  fake.on('section.findFirst', async () => ({ id: ID.sectionId, name: 'SEC-A' }));
  fake.on('user.findMany', async () => [{ id: ID.student }, { id: ID.anyId }]);
  let first = true;
  fake.on('user.findUnique', async () => { if (first) { first = false; return studentRow(); } return null; });
  fake.on('subject.findMany', async () => [SUBJECT]);
  const result = await reportCards.getSectionCards(USERS.ADMIN, ID.sectionId, '2026');
  assert.deepEqual(result.section, { id: ID.sectionId, name: 'SEC-A' });
  assert.equal(result.cards.length, 1, 'the student that has no card (404) is skipped, not fatal');
});
