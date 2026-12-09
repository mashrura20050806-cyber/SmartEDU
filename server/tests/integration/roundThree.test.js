const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApp, ID } = require('./helpers');
const auditService = require('../../src/services/audit.service');
const auditRepository = require('../../src/repositories/audit.repository');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const marksService = require('../../src/services/marks.service');
const { subjectTotals } = require('../../src/utils/subjectTotals');

async function withDb(client, run) {
  const previous = DatabaseConnection.instance;
  DatabaseConnection.instance = { getClient: () => client };
  try { return await run(); } finally { DatabaseConnection.instance = previous; }
}

// ---------------------------------------------------------------- class assistant

test('the assistant can read the class and section pickers - names only - but still has no Classes or Subjects module', async () => {
  let classSelect;
  let sectionSelect;
  const app = await startApp({
    'schoolClass.findMany': async (args) => { classSelect = args.select; return [{ id: ID.classId, name: 'Class 5', academicYear: '2026', sections: [{ id: ID.sectionId, name: 'SEC-A' }] }]; },
    'section.findMany': async (args) => { sectionSelect = args.select; return []; },
  });
  try {
    const classes = await app.request('GET', '/classes', { as: 'ASSISTANT' });
    assert.equal(classes.status, 200);
    assert.equal(classes.body.data.classes[0].sections[0].name, 'SEC-A');
    assert.equal(classSelect.subjects, undefined, 'no subject list for assistants');

    const sections = await app.request('GET', `/sections?classId=${ID.classId}`, { as: 'ASSISTANT' });
    assert.equal(sections.status, 200);
    assert.equal(sectionSelect.students, undefined, 'no rosters for assistants');

    assert.equal((await app.request('GET', `/sections/${ID.sectionId}/roster`, { as: 'ASSISTANT' })).status, 403);
    assert.equal((await app.request('POST', '/classes', { as: 'ASSISTANT', body: { name: 'X', academicYear: '2026' } })).status, 403);
    assert.equal((await app.request('GET', '/subjects', { as: 'ASSISTANT' })).status, 403);
  } finally { await app.close(); }
});

test('the assistant can post a notice to a class or one section, but not to an individual student', async () => {
  const created = [];
  const app = await startApp({
    'schoolClass.findUnique': async () => ({ id: ID.classId }),
    'section.findUnique': async () => ({ classId: ID.classId }),
    'notice.create': async ({ data }) => { created.push(data); return { id: 'n1', title: data.title, ...data }; },
  });
  try {
    const school = await app.request('POST', '/notices', { as: 'ASSISTANT', body: { title: 'Holiday', body: 'Closed', scope: 'SCHOOL' } });
    assert.equal(school.status, 201);
    const section = await app.request('POST', '/notices', {
      as: 'ASSISTANT', body: { title: 'Class 5 A', body: 'Bring your books', scope: 'SECTION', classId: ID.classId, sectionId: ID.sectionId },
    });
    assert.equal(section.status, 201);
    assert.equal(created.at(-1).sectionId, ID.sectionId);
    const student = await app.request('POST', '/notices', {
      as: 'ASSISTANT', body: { title: 'x', body: 'y', scope: 'STUDENT', classId: ID.classId, studentId: ID.student },
    });
    assert.equal(student.status, 403);
  } finally { await app.close(); }
});

test('the assistant can post a task to a single section', async () => {
  const created = [];
  const app = await startApp({
    'schoolClass.findUnique': async () => ({ id: ID.classId }),
    'section.findUnique': async () => ({ classId: ID.classId }),
    'learningFile.create': async ({ data }) => { created.push(data); return { id: 'f1', title: data.title, kind: data.kind, classId: data.classId, sectionId: data.sectionId }; },
  });
  try {
    const form = new FormData();
    form.set('title', 'Chapter 3 exercises');
    form.set('kind', 'TASK');
    form.set('classId', ID.classId);
    form.set('sectionId', ID.sectionId);
    form.set('dueAt', new Date(Date.now() + 86400000).toISOString());
    const response = await app.request('POST', '/files', { as: 'ASSISTANT', form });
    assert.equal(response.status, 201);
    assert.equal(created[0].sectionId, ID.sectionId);
    assert.equal(created[0].classId, ID.classId);
  } finally { await app.close(); }
});

// ---------------------------------------------------------------- audit log

test('the AUDIT_ACTIONS list matches the AuditAction enum in the Prisma schema', () => {
  const schema = fs.readFileSync(path.join(__dirname, '../../prisma/schema.prisma'), 'utf8');
  const values = schema.match(/enum AuditAction \{([^}]*)\}/)[1].split(/\s+/).filter(Boolean);
  assert.deepEqual(auditService.AUDIT_ACTIONS, values);
});

test('audit filters: an unknown action is a 400 (not a 500), and valid filters reach the query', async () => {
  let args;
  const app = await startApp({
    'auditLog.findMany': async (query) => { args = query; return []; },
  });
  try {
    assert.equal((await app.request('GET', '/audit-logs?action=NOT_A_THING', { as: 'PRINCIPAL' })).status, 400);
    assert.equal((await app.request('GET', '/audit-logs?from=2026-03-10&to=2026-03-01', { as: 'PRINCIPAL' })).status, 400);
    assert.equal((await app.request('GET', '/audit-logs', { as: 'TEACHER' })).status, 403);

    const ok = await app.request('GET', '/audit-logs?action=MARK_UPDATED&search=Sam&from=2026-03-05&to=2026-03-05&take=10&entityType=', { as: 'ADMIN' });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data, { logs: [], nextCursor: null });
    assert.equal(args.where.action, 'MARK_UPDATED');
    assert.equal(args.take, 11, 'asks for one extra row to detect another page');
    assert.equal(args.where.OR.length, 2);
    assert.equal(args.where.createdAt.gte.toISOString(), '2026-03-04T18:00:00.000Z', 'a school day starts at midnight in Dhaka');
    assert.equal(args.where.createdAt.lte.toISOString(), '2026-03-05T17:59:59.999Z');
    assert.equal(args.where.entityType, undefined, 'an empty filter box means no filter');
  } finally { await app.close(); }
});

test('audit paging returns a cursor only when more rows exist', async () => {
  const row = (n) => ({ id: `00000000-0000-4000-8000-00000000010${n}`, summary: `entry ${n}` });
  const original = auditRepository.findMany;
  try {
    auditRepository.findMany = async () => [row(1), row(2), row(3)];
    const first = await auditService.listAuditLogs({ take: 2 });
    assert.equal(first.logs.length, 2);
    assert.equal(first.nextCursor, row(2).id);
    auditRepository.findMany = async () => [row(3)];
    const last = await auditService.listAuditLogs({ take: 2, cursor: row(2).id });
    assert.deepEqual(last, { logs: [row(3)], nextCursor: null });
  } finally { auditRepository.findMany = original; }
});

test('account edits and permission changes are written to the audit trail (never with a password in them)', async () => {
  const user = { id: ID.student, name: 'Sam Student', role: 'STUDENT', email: 's@x.test', institutionalId: 'STU-1', status: 'ACTIVE' };
  const app = await startApp({
    'user.update': async () => user,
    'permission.upsert': async ({ create }) => create,
  });
  try {
    await app.request('PUT', '/permissions/ASSISTANT/CLASSES', { as: 'ADMIN', body: { canView: true, canWrite: false, canModify: false } });
    const edit = await app.request('PATCH', `/users/${ID.student}`, { as: 'ADMIN', body: { phone: '01700000000', password: 'Sup3rSecret!' } });
    assert.equal(edit.status, 200);
    await new Promise((resolve) => { setTimeout(resolve, 30); });
    const logged = app.calls.filter((call) => call.key === 'auditLog.create').map((call) => call.args.data);

    const permission = logged.find((entry) => entry.action === 'PERMISSION_UPDATED');
    assert.ok(permission, 'permission change is audited');
    assert.match(permission.summary, /assistant access to classes: view/);

    const updated = logged.find((entry) => entry.action === 'USER_UPDATED');
    assert.ok(updated, 'account edit is audited');
    assert.match(updated.summary, /phone, password reset/);
    assert.doesNotMatch(JSON.stringify(updated), /Sup3rSecret|01700000000/);
  } finally { await app.close(); }
});

// ---------------------------------------------------------------- marks: totals per subject

test('subjectTotals adds scores over maximums per subject, so a small quiz weighs less than a big exam', () => {
  const { subjects, total } = subjectTotals([
    { subject: 'Maths', score: 18, maxMarks: 20 },
    { subject: 'Maths', score: 60, maxMarks: 100 },
    { subject: 'English', score: 70, maxMarks: 100 },
    { subject: 'English', score: null, maxMarks: 100 },
  ]);
  assert.deepEqual(subjects.map((row) => row.subject), ['English', 'Maths']);
  const maths = subjects.find((row) => row.subject === 'Maths');
  assert.deepEqual([maths.score, maths.maxMarks, maths.percentage, maths.assessments], [78, 120, 65, 2]);
  assert.deepEqual([total.score, total.maxMarks, total.percentage], [148, 220, 67.3]);
  assert.deepEqual(subjectTotals([]).total, { score: 0, maxMarks: 0, percentage: null, assessments: 0 });
});

const marksClient = (students) => ({
  user: {
    findUnique: async ({ where }) => students.find((student) => student.id === where.id) || null,
    findMany: async () => students,
  },
  mark: {
    findMany: async ({ where }) => {
      const ids = where.studentId.in || [where.studentId];
      return ids.map((studentId) => ({
        studentId,
        id: `m-${studentId}`,
        score: studentId === 'stu-1' ? 40 : 90,
        comment: null,
        updatedAt: new Date(),
        exam: { id: 'e1', title: 'Quiz', maxMarks: 50, examDate: new Date('2026-02-01'), subject: { id: 'sub-1', name: 'Maths' }, schoolClass: { id: 'c', name: 'Class 5', academicYear: '2026' } },
      }));
    },
  },
  termMark: { findMany: async () => [] },
});
const STUDENTS = [
  { id: 'stu-1', name: 'Ayesha', institutionalId: 'S1', rollNumber: '1', section: { id: 'sec-a', name: 'SEC-A', schoolClass: { id: 'c', name: 'Class 5', academicYear: '2026' } } },
  { id: 'stu-2', name: 'Bilal', institutionalId: 'S2', rollNumber: '2', section: { id: 'sec-b', name: 'SEC-B', schoolClass: { id: 'c', name: 'Class 5', academicYear: '2026' } } },
];

test('a student gets their own totals and section - and only theirs', async () => {
  const result = await withDb(marksClient(STUDENTS), () => marksService.getMySubjectSummary({ id: 'stu-1', role: 'STUDENT' }));
  assert.equal(result.student.name, 'Ayesha');
  assert.deepEqual(result.section, { id: 'sec-a', name: 'SEC-A', className: 'Class 5', academicYear: '2026' });
  assert.deepEqual(result.subjects, [{ subject: 'Maths', score: 40, maxMarks: 50, percentage: 80, assessments: 1 }]);
  await assert.rejects(marksService.getMySubjectSummary({ id: 't', role: 'TEACHER' }), { statusCode: 403 });
});

test('the principal gets every student with name, section and per-subject totals; nobody else may', async () => {
  const result = await withDb(marksClient(STUDENTS), () => marksService.getSchoolSubjectSummary({ id: 'p', role: 'PRINCIPAL' }));
  assert.deepEqual(result.subjects, ['Maths']);
  assert.deepEqual(result.students.map((row) => [row.name, row.section.name, row.subjects[0].score]), [['Ayesha', 'SEC-A', 40], ['Bilal', 'SEC-B', 45 * 2]]);
  for (const role of ['TEACHER', 'CLASS_TEACHER', 'ASSISTANT', 'STUDENT']) {
    await assert.rejects(marksService.getSchoolSubjectSummary({ id: 'x', role }), { statusCode: 403 });
  }
});

test('over the API a student cannot read the school-wide totals and the principal can', async () => {
  const app = await startApp({
    'user.findMany': async () => [],
  });
  try {
    assert.equal((await app.request('GET', '/marks/summary', { as: 'STUDENT' })).status, 403);
    assert.equal((await app.request('GET', '/marks/summary', { as: 'TEACHER' })).status, 403);
    const principal = await app.request('GET', '/marks/summary', { as: 'PRINCIPAL' });
    assert.equal(principal.status, 200);
    assert.deepEqual(principal.body.data, { subjects: [], students: [] });
    assert.equal((await app.request('GET', '/marks/summary?classId=nope', { as: 'PRINCIPAL' })).status, 400);
  } finally { await app.close(); }
});
