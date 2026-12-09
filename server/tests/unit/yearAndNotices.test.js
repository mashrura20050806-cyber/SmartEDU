process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';
process.env.CLIENT_URL ||= 'http://localhost:5173';
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_DISABLED = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const { summarizeResults, gradeOf, nextAcademicYear, PASS_PERCENT } = require('../../src/utils/results');
const attendanceService = require('../../src/services/attendance.service');
const rolloverService = require('../../src/services/rollover.service');
const noticeService = require('../../src/services/notice.service');

async function withDb(client, run) {
  const previous = DatabaseConnection.instance;
  DatabaseConnection.instance = { getClient: () => client };
  try { return await run(); } finally { DatabaseConnection.instance = previous; }
}

const admin = { id: 'admin-1', role: 'ADMIN', name: 'Ada' };
const subject = (id, name = id) => ({ id, name, code: null, mt1MaxMarks: 100, hyMaxMarks: 100, mt2MaxMarks: 100 });

test('results: percentages are averaged per subject, then across subjects; 60 passes, 59.9 does not', () => {
  const subjects = [subject('math'), subject('eng')];
  const pass = summarizeResults(subjects, [
    { subjectId: 'math', mt1Mark: 60, hyMark: 60, mt2Mark: null },
    { subjectId: 'eng', mt1Mark: 60, hyMark: null, mt2Mark: null },
  ]);
  assert.equal(pass.percentage, 60);
  assert.equal(pass.passed, true);
  assert.equal(pass.complete, true);
  const fail = summarizeResults(subjects, [
    { subjectId: 'math', mt1Mark: 59, hyMark: 60, mt2Mark: 60 },
    { subjectId: 'eng', mt1Mark: 59.5, hyMark: 59.5, mt2Mark: 59.5 },
  ]);
  assert.equal(fail.passed, false);
  const incomplete = summarizeResults(subjects, [{ subjectId: 'math', mt1Mark: 90, hyMark: null, mt2Mark: null }]);
  assert.equal(incomplete.complete, false);
  assert.deepEqual(incomplete.missing, ['eng']);
  assert.equal(PASS_PERCENT, 60);
});

test('results: grade and next-year helpers', () => {
  assert.equal(gradeOf({ grade: 7, name: 'x' }), 7);
  assert.equal(gradeOf({ grade: null, name: 'Class 6 Science' }), 6);
  assert.equal(nextAcademicYear('2026'), '2027');
  assert.equal(nextAcademicYear('2026-2027'), '2027-2028');
  assert.equal(nextAcademicYear('spring'), '');
});

test('attendance: periods collapse into one status per day', () => {
  const day = new Date('2026-11-02T00:00:00Z');
  const rows = (statuses) => statuses.map((status, index) => ({ studentId: 's', date: day, period: index + 1, status }));
  assert.equal(attendanceService.collapseDays(rows(['PRESENT', 'PRESENT', 'ABSENT']))[0].status, 'PRESENT');
  assert.equal(attendanceService.collapseDays(rows(['ABSENT', 'ABSENT', 'PRESENT']))[0].status, 'ABSENT');
  assert.equal(attendanceService.collapseDays(rows(['PRESENT', 'LATE']))[0].status, 'LATE');
  assert.equal(attendanceService.collapseDays(rows(['EXCUSED', 'EXCUSED']))[0].status, 'EXCUSED');
  const whole = attendanceService.collapseDays([{ studentId: 's', date: day, period: 0, status: 'ABSENT' }, ...rows(['PRESENT', 'PRESENT'])]);
  assert.equal(whole.length, 1);
  assert.equal(whole[0].status, 'ABSENT', 'the whole-day register wins');
  assert.equal(attendanceService.collapseDays([...rows(['PRESENT']), { studentId: 't', date: day, period: 1, status: 'ABSENT' }]).length, 2);
});

function rolloverClient({ students, termMarks }) {
  const writes = { updates: [], records: [], sections: [] };
  const classes = {
    2026: [
      { id: 'c6', name: 'Class 6', grade: 6, academicYear: '2026', sections: [{ id: 'sa', name: 'A' }], subjects: [subject('math'), subject('eng')] },
      { id: 'c7', name: 'Class 7', grade: 7, academicYear: '2026', sections: [{ id: 'sb', name: 'A' }], subjects: [subject('math'), subject('eng')] },
    ],
    2027: [
      { id: 'n6', name: 'Class 6', grade: 6, academicYear: '2027', sections: [], subjects: [] },
      { id: 'n7', name: 'Class 7', grade: 7, academicYear: '2027', sections: [], subjects: [] },
    ],
  };
  const client = {
    schoolClass: { findMany: async ({ where }) => classes[where.academicYear] || [] },
    user: {
      findMany: async ({ where }) => (where.section?.classId ? students : []),
      update: async (args) => { writes.updates.push(args); return {}; },
    },
    termMark: { findMany: async () => termMarks },
    promotionRecord: { groupBy: async () => [], create: async ({ data }) => { writes.records.push(data); return data; } },
    section: {
      findUnique: async () => null,
      create: async ({ data }) => { writes.sections.push(data); return { id: `new-${data.classId}-${data.name}` }; },
    },
    $transaction: async (ops) => Promise.all(ops),
    notification: { createManyAndReturn: async () => [] },
    auditLog: { create: async () => ({}) },
  };
  return { client, writes };
}

test('rollover: 60%+ is promoted to the next grade, below 60 repeats, missing marks are held, final grade graduates', async () => {
  const students = [
    { id: 'pass', name: 'Pat', rollNumber: '1', sectionId: 'sa', section: { name: 'A', classId: 'c6' } },
    { id: 'fail', name: 'Fay', rollNumber: '2', sectionId: 'sa', section: { name: 'A', classId: 'c6' } },
    { id: 'gap', name: 'Gus', rollNumber: '3', sectionId: 'sa', section: { name: 'A', classId: 'c6' } },
    { id: 'last', name: 'Lee', rollNumber: '1', sectionId: 'sb', section: { name: 'A', classId: 'c7' } },
  ];
  const mark = (studentId, subjectId, value) => ({ studentId, subjectId, mt1Mark: value, hyMark: null, mt2Mark: null });
  const termMarks = [
    mark('pass', 'math', 70), mark('pass', 'eng', 60),
    mark('fail', 'math', 50), mark('fail', 'eng', 60),
    mark('gap', 'math', 99),
    mark('last', 'math', 80), mark('last', 'eng', 80),
  ];
  const { client, writes } = rolloverClient({ students, termMarks });
  await withDb(client, async () => {
    const preview = await rolloverService.previewRollover(admin, { fromYear: '2026', toYear: '2027' });
    const six = preview.classes.find((row) => row.name === 'Class 6');
    assert.equal(six.promoteTo.name, 'Class 6' === six.name ? 'Class 7' : '');
    assert.deepEqual(Object.fromEntries(six.students.map((row) => [row.id, row.suggested])), { pass: 'PROMOTED', fail: 'REPEATED', gap: 'HELD' });
    assert.equal(six.students.find((row) => row.id === 'pass').percentage, 65);
    assert.equal(preview.classes.find((row) => row.name === 'Class 7').students[0].suggested, 'GRADUATED');

    const summary = await rolloverService.applyRollover(admin, { fromYear: '2026', toYear: '2027', decisions: [] });
    assert.deepEqual(summary, { applied: 3, promoted: 1, repeated: 1, graduated: 1, held: 1 });
  });
  const byStudent = Object.fromEntries(writes.records.map((row) => [row.studentId, row]));
  assert.equal(byStudent.pass.toClassName, 'Class 7');
  assert.equal(byStudent.fail.toClassName, 'Class 6');
  assert.equal(byStudent.last.action, 'GRADUATED');
  assert.ok(!byStudent.gap, 'held students are not recorded, so they can be processed later');
  assert.ok(writes.updates.some((call) => call.where.id === 'last' && call.data.status === 'INACTIVE'));
});

test('rollover: an administrator can override a suggestion, and only administrators can run it', async () => {
  const students = [{ id: 'fail', name: 'Fay', rollNumber: '2', sectionId: 'sa', section: { name: 'A', classId: 'c6' } }];
  const termMarks = [{ studentId: 'fail', subjectId: 'math', mt1Mark: 10, hyMark: null, mt2Mark: null }, { studentId: 'fail', subjectId: 'eng', mt1Mark: 10, hyMark: null, mt2Mark: null }];
  const { client, writes } = rolloverClient({ students, termMarks });
  await withDb(client, async () => {
    await rolloverService.applyRollover(admin, { fromYear: '2026', toYear: '2027', decisions: [{ studentId: 'fail', action: 'PROMOTED' }] });
    await assert.rejects(rolloverService.previewRollover({ id: 'p', role: 'PRINCIPAL' }, { fromYear: '2026', toYear: '2027' }), { statusCode: 403 });
    await assert.rejects(rolloverService.previewRollover(admin, { fromYear: '2026', toYear: '2026' }), { statusCode: 400 });
  });
  assert.equal(writes.records[0].action, 'PROMOTED');
  assert.equal(writes.records[0].overridden, true);
});

test('notices: an expired notice is hidden from its audience, and read receipts skip authors', async () => {
  let listWhere;
  let readWhere;
  const client = {
    notice: {
      findMany: async (args) => { if (args.select?.reads) { listWhere = args.where; return []; } readWhere = args.where; return [{ id: 'n1' }]; },
    },
    noticeRead: { createMany: async ({ data }) => ({ count: data.length }) },
    schoolClass: { findUnique: async () => null },
    user: { findUnique: async () => ({ sectionId: null, section: null }) },
  };
  await withDb(client, async () => {
    await noticeService.listNotices({ id: 'stu', role: 'STUDENT' });
    assert.match(JSON.stringify(listWhere), /"expiresAt":null/);
    assert.match(JSON.stringify(listWhere), /"expiresAt":\{"gt":/);
    await noticeService.listNotices({ id: 'adm', role: 'ADMIN' });
    assert.ok(!/expiresAt/.test(JSON.stringify(listWhere)), 'leadership still sees expired notices');
    const result = await noticeService.markRead(['n1'], { id: 'stu', role: 'STUDENT' });
    assert.equal(result.marked, 1);
    assert.match(JSON.stringify(readWhere), /"authorId":\{"not":"stu"\}/);
  });
});
