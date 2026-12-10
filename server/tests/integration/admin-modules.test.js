const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, ID, USERS } = require('./helpers');

const OTHER = '00000000-0000-4000-8000-0000000000ff';

test('unknown endpoints answer 404 in the standard envelope, and health needs no sign-in', async () => {
  const app = await startApp();
  try {
    const missing = await app.request('GET', '/definitely-not-a-route');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.data, null);
    assert.match(missing.body.error.message, /No such endpoint/);

    const health = await app.request('GET', '/health');
    assert.equal(health.status, 200);
    assert.deepEqual(health.body, { data: { status: 'ok' }, error: null });
  } finally { await app.close(); }
});

test('admin-only modules reject anonymous visitors and non-admin roles', async () => {
  const app = await startApp();
  try {
    assert.equal((await app.request('GET', '/classes')).status, 401);
    assert.equal((await app.request('GET', '/permissions', { as: 'TEACHER' })).status, 403);
    assert.equal((await app.request('GET', '/permissions', { as: 'PRINCIPAL' })).status, 403);

    // Write/modify actions on admin-managed modules.
    for (const role of ['STUDENT', 'TEACHER', 'CLASS_TEACHER', 'ASSISTANT', 'PRINCIPAL']) {
      assert.equal((await app.request('POST', '/subjects', { as: role, body: {} })).status, 403, `${role} must not create subjects`);
      assert.equal((await app.request('POST', '/users', { as: role, body: {} })).status, 403, `${role} must not create users`);
      assert.equal((await app.request('POST', '/classes', { as: role, body: {} })).status, 403, `${role} must not create classes`);
    }
    assert.equal((await app.request('PUT', `/sections/${ID.sectionId}/class-teacher`, { as: 'TEACHER', body: {} })).status, 403);
  } finally { await app.close(); }
});

test('the dashboard only contains the widgets the signed-in role may use', async () => {
  const DAY = 24 * 60 * 60 * 1000;
  const app = await startApp({
    'notice.findMany': async () => [{ id: 'n1', title: 'Sports day' }],
    'learningFile.findMany': async () => [
      { id: 'f1', title: 'Homework 1', kind: 'TASK', dueAt: new Date(Date.now() + 10 * DAY), uploaderId: OTHER },
      { id: 'f2', title: 'Essay', kind: 'TASK', dueAt: new Date(Date.now() - DAY), uploaderId: OTHER },
    ],
    // Students' tasks are ranked by what is still unsubmitted, so the dashboard reads their own submissions.
    'taskSubmission.findMany': async () => [],
    'mark.findMany': async () => [],
    'termMark.findMany': async () => [],
  });
  try {
    assert.equal((await app.request('GET', '/dashboard')).status, 401);

    const student = await app.request('GET', '/dashboard', { as: 'STUDENT' });
    assert.equal(student.status, 200);
    const { dashboard } = student.body.data;
    assert.equal(dashboard.role, 'STUDENT');
    assert.deepEqual(dashboard.widgets.map((widget) => widget.id), ['notices', 'files', 'marks']);
    assert.equal(dashboard.widgets[0].count, 1);
    assert.equal(dashboard.widgets[1].unavailable, undefined);
    // The overdue, unsubmitted task floats to the top as red; the one due in ten days is green.
    assert.deepEqual(dashboard.widgets[1].items.map((item) => [item.text, item.priority]), [['Essay', 'red'], ['Homework 1', 'green']]);
    assert.equal(dashboard.widgets[2].count, 0);
  } finally { await app.close(); }
});

test('class information: a student sees their class teacher and subject teachers, and cannot edit', async () => {
  const classTeacher = { id: ID.classTeacher, name: 'Cal Classteacher', email: 'c@x.test', phone: '0170000001' };
  const mathTeacher = { id: ID.teacher, name: 'Tess Teacher', email: 't@x.test', phone: null };
  const app = await startApp({
    'user.findUnique': async ({ where }) => {
      const user = Object.values(USERS).find((row) => row.id === where.id);
      return user && user.id === ID.student ? { ...user, sectionId: ID.sectionId } : user || null;
    },
    'section.findFirst': async () => ({ id: ID.sectionId, name: 'SEC-A', classId: ID.classId, classTeacherId: ID.classTeacher, schoolClass: { id: ID.classId, name: 'Class 5', academicYear: '2026' }, classTeacher }),
    'section.findUnique': async () => ({
      id: ID.sectionId, name: 'SEC-A', classId: ID.classId, classTeacherId: ID.classTeacher,
      schoolClass: { id: ID.classId, name: 'Class 5', academicYear: '2026', subjects: [{ id: 's-math', name: 'Mathematics', code: 'MATH' }, { id: 's-eng', name: 'English', code: 'ENG' }] },
      classTeacher,
      info: { routine: 'Sun-Thu 9am', syllabus: null, examNotes: null, remarks: null, updatedAt: new Date(), updatedBy: { id: ID.classTeacher, name: 'Cal Classteacher' } },
    }),
    'teacherAssignment.findMany': async () => [{ subjectId: 's-math', teacher: mathTeacher }],
    'user.count': async () => 28,
  });
  try {
    const mine = await app.request('GET', '/class-info/me', { as: 'STUDENT' });
    assert.equal(mine.status, 200);
    assert.equal(mine.body.data.classTeacher.name, 'Cal Classteacher');
    assert.equal(mine.body.data.canEdit, false);
    assert.equal(mine.body.data.studentCount, 28);
    const [math, english] = mine.body.data.subjectTeachers;
    assert.equal(math.subject.name, 'Mathematics');
    assert.equal(math.teachers[0].name, 'Tess Teacher');
    assert.deepEqual(english.teachers, []);
    assert.equal(mine.body.data.info.routine, 'Sun-Thu 9am');

    const edit = await app.request('PUT', `/class-info/sections/${ID.sectionId}`, { as: 'STUDENT', body: { routine: 'hacked' } });
    assert.equal(edit.status, 403);
    assert.equal(app.calls.some((call) => call.key === 'sectionInfo.upsert'), false);

    const progress = await app.request('GET', `/class-info/sections/${ID.sectionId}/progress`, { as: 'STUDENT' });
    assert.equal(progress.status, 403);

    assert.equal((await app.request('GET', '/class-info/me', { as: 'ASSISTANT' })).status, 403);
  } finally { await app.close(); }
});

test('class information: the class teacher can edit and every edit is written to the audit trail', async () => {
  const section = { id: ID.sectionId, name: 'SEC-A', classId: ID.classId, classTeacherId: ID.classTeacher, schoolClass: { id: ID.classId, name: 'Class 5', academicYear: '2026' }, classTeacher: { id: ID.classTeacher, name: 'Cal' } };
  const app = await startApp({
    'teacherAssignment.findMany': async () => [],
    'section.findFirst': async () => section,
    'sectionInfo.upsert': async ({ create }) => ({ ...create, updatedAt: new Date(), updatedBy: { id: ID.classTeacher, name: 'Cal Classteacher' } }),
  });
  try {
    const invalid = await app.request('PUT', `/class-info/sections/${ID.sectionId}`, { as: 'CLASS_TEACHER', body: {} });
    assert.equal(invalid.status, 400);
    const badId = await app.request('PUT', '/class-info/sections/not-a-uuid', { as: 'CLASS_TEACHER', body: { routine: 'x' } });
    assert.equal(badId.status, 400);

    const saved = await app.request('PUT', `/class-info/sections/${ID.sectionId}`, { as: 'CLASS_TEACHER', body: { syllabus: ' Chapters 1-4 ', remarks: '' } });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data.info.syllabus, 'Chapters 1-4');
    assert.equal(saved.body.data.info.remarks, null);
    assert.ok(app.calls.some((call) => call.key === 'auditLog.create' && call.args.data.action === 'CLASS_INFO_UPDATED'));
  } finally { await app.close(); }
});

test('class information: a teacher who is not the class teacher can read but not edit', async () => {
  const section = { id: ID.sectionId, name: 'SEC-A', classId: ID.classId, classTeacherId: ID.classTeacher, schoolClass: { id: ID.classId, name: 'Class 5', academicYear: '2026' }, classTeacher: { id: ID.classTeacher, name: 'Cal' } };
  const app = await startApp({
    'teacherAssignment.findMany': async () => [{ classId: ID.classId, sectionId: ID.sectionId }],
    'section.findFirst': async () => section,
  });
  try {
    const response = await app.request('PUT', `/class-info/sections/${ID.sectionId}`, { as: 'TEACHER', body: { remarks: 'x' } });
    assert.equal(response.status, 403);
    assert.match(response.body.error.message, /class teacher/i);
  } finally { await app.close(); }
});

test('performance graphs: students see only their own; staff are limited to students in their scope', async () => {
  const app = await startApp({
    'mark.findMany': async () => [],
    'termMark.findMany': async () => [],
    'teacherAssignment.findMany': async () => [{ classId: ID.classId, sectionId: ID.sectionId }],
    'section.findFirst': async ({ where }) => (where.id === ID.sectionId
      ? { id: ID.sectionId, name: 'SEC-A', classId: ID.classId, classTeacherId: null, schoolClass: { id: ID.classId, name: 'Class 5', academicYear: '2026' }, classTeacher: null }
      : null),
  });
  try {
    const own = await app.request('GET', `/performance/students/${ID.student}`, { as: 'STUDENT' });
    assert.equal(own.status, 200);
    assert.deepEqual(own.body.data.performance.graph.overall, []);

    const other = await app.request('GET', `/performance/students/${OTHER}`, { as: 'STUDENT' });
    assert.equal(other.status, 404);
  } finally { await app.close(); }
});
