const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, ID } = require('./helpers');

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const notice = (extra = {}) => ({ title: 'Hello', body: 'Body text', scope: 'CLASS', recipientRoles: [], classId: ID.classId, ...extra });
const uploadForm = (fields = {}) => {
  const form = new FormData();
  form.set('title', 'Worksheet');
  form.set('kind', 'MATERIAL');
  Object.entries(fields).forEach(([key, value]) => form.set(key, value));
  form.set('file', new Blob([PDF], { type: 'application/pdf' }), 'w.pdf');
  return form;
};
const run = async (handlers, fn) => { const app = await startApp(handlers); try { return await fn(app); } finally { await app.close(); } };

// --- notices: assistants may address a class or section (4269) but not an individual student ---

test('an assistant may aim a notice at a class: the request reaches the "does this class exist?" check, not a 403', async () => {
  const response = await run({ 'schoolClass.findUnique': async () => null }, (app) => app.request('POST', '/notices', { as: 'ASSISTANT', body: notice() }));
  assert.equal(response.status, 400);
  assert.match(response.body.error.message, /existing class/i);
});

test('an assistant may aim a notice at a section, and a section from another class is refused', async () => {
  const response = await run({
    'schoolClass.findUnique': async () => ({ id: ID.classId }),
    'section.findUnique': async () => ({ classId: 'some-other-class' }),
  }, (app) => app.request('POST', '/notices', { as: 'ASSISTANT', body: notice({ scope: 'SECTION', sectionId: ID.sectionId }) }));
  assert.equal(response.status, 400);
  assert.match(response.body.error.message, /section in the selected class/i);
});

test('an assistant may not notify one individual student (no access to class rosters)', async () => {
  const response = await run({}, (app) => app.request('POST', '/notices', { as: 'ASSISTANT', body: notice({ scope: 'STUDENT', studentId: ID.student }) }));
  assert.equal(response.status, 403);
  assert.match(response.body.error.message, /individual students/i);
});

test('a notice with an impossible audience shape, an unknown field or a bad expiry date is rejected before any lookup', async () => {
  await run({}, async (app) => {
    for (const body of [
      notice({ scope: 'SCHOOL' }),
      notice({ scope: 'SECTION', sectionId: undefined }),
      notice({ scope: 'CLASS', studentId: ID.student }),
      notice({ authorId: ID.admin }),
      notice({ expiresAt: 'next friday' }),
      { ...notice(), title: '' },
    ]) {
      const response = await app.request('POST', '/notices', { as: 'ADMIN', body });
      assert.equal(response.status, 400, JSON.stringify(body));
    }
    assert.equal(app.calls.filter((call) => call.key === 'notice.create').length, 0);
  });
});

// --- files: teachers pick a class they teach (Test25); assistants may target a class (4269) ---

test('a teacher cannot upload a school-wide file: they must choose one of their classes', async () => {
  const response = await run({}, (app) => app.request('POST', '/files', { as: 'TEACHER', form: uploadForm() }));
  assert.equal(response.status, 403);
});

test('a teacher cannot upload into a class they are not assigned to', async () => {
  const response = await run({
    'schoolClass.findUnique': async () => ({ id: ID.classId }),
    'teacherAssignment.findFirst': async () => null,
    'section.findFirst': async () => null, // ...and they are not the class teacher of a section in it either
  }, (app) => app.request('POST', '/files', { as: 'TEACHER', form: uploadForm({ classId: ID.classId }) }));
  assert.equal(response.status, 403);
});

test('an assistant may share a file with a class (4269): it reaches the class-exists check instead of a 403', async () => {
  const response = await run({ 'schoolClass.findUnique': async () => null }, (app) => app.request('POST', '/files', { as: 'ASSISTANT', form: uploadForm({ classId: ID.classId }) }));
  assert.equal(response.status, 400);
  assert.match(response.body.error.message, /existing class/i);
});

test('principals and students can look at files but never upload them', async () => {
  for (const as of ['PRINCIPAL', 'STUDENT']) {
    const response = await run({}, (app) => app.request('POST', '/files', { as, form: uploadForm({ classId: ID.classId }) }));
    assert.equal(response.status, 403, as);
  }
});

// --- marks: scope enforced in the service, not just the route ---

const markRow = (maxMarks = 20) => ({
  score: 10, exam: { title: 'Mid', classId: ID.classId, subjectId: 'sub-1', maxMarks }, student: { name: 'Sam', sectionId: ID.sectionId },
});

test('a teacher not assigned to the exam\'s class and subject cannot correct a mark (403)', async () => {
  const response = await run({
    'mark.findUnique': async () => markRow(),
    'teacherAssignment.findMany': async () => [],
    'teacherAssignment.findFirst': async () => null,
  }, (app) => app.request('PATCH', `/marks/${ID.classId}`, { as: 'TEACHER', body: { score: 12 } }));
  assert.equal(response.status, 403);
});

test('correcting a mark that does not exist is a 404, and a score above the exam maximum is a 400', async () => {
  const missing = await run({ 'mark.findUnique': async () => null }, (app) => app.request('PATCH', `/marks/${ID.classId}`, { as: 'ADMIN', body: { score: 5 } }));
  assert.equal(missing.status, 404);
  const tooHigh = await run({
    'mark.findUnique': async () => markRow(20),
  }, (app) => app.request('PATCH', `/marks/${ID.classId}`, { as: 'ADMIN', body: { score: 21 } }));
  assert.equal(tooHigh.status, 400);
  assert.match(tooHigh.body.error.message, /exceed the exam maximum/i);
});

test('the principal and students can read marks pages but cannot create, edit or delete exams or marks', async () => {
  await run({}, async (app) => {
    for (const as of ['PRINCIPAL', 'STUDENT', 'ASSISTANT']) {
      for (const [method, path] of [['POST', '/marks/exams'], ['PATCH', `/marks/exams/${ID.classId}`], ['DELETE', `/marks/exams/${ID.classId}`], ['DELETE', `/marks/${ID.classId}`]]) {
        const response = await app.request(method, path, { as, body: {} });
        assert.equal(response.status, 403, `${as} ${method} ${path}`);
      }
    }
  });
});

test('an assistant has no access to marks at all', async () => {
  const response = await run({}, (app) => app.request('GET', '/marks/exams', { as: 'ASSISTANT' }));
  assert.equal(response.status, 403);
});

// --- dashboard: one failing widget must not take the whole page down ---

test('if one dashboard widget cannot load, it is flagged unavailable and the rest still render', async () => {
  const response = await run({
    'notice.findMany': async () => [{ id: 'n1', title: 'Sports day' }],
    'learningFile.findMany': async () => [{ id: 'f1', title: 'HW', kind: 'TASK', dueAt: new Date(Date.now() + 864e5), uploaderId: 'x' }],
    'taskSubmission.findMany': async () => { throw new Error('submissions table unavailable'); },
    'mark.findMany': async () => [],
    'termMark.findMany': async () => [],
  }, (app) => app.request('GET', '/dashboard', { as: 'STUDENT' }));
  assert.equal(response.status, 200, 'the page itself must not fail');
  const widgets = Object.fromEntries(response.body.data.dashboard.widgets.map((widget) => [widget.id, widget]));
  assert.equal(widgets.files.unavailable, true);
  assert.deepEqual(widgets.files.items, []);
  assert.equal(widgets.notices.count, 1, 'the healthy widget is unaffected');
  assert.doesNotMatch(JSON.stringify(response.body), /table unavailable/, 'the internal error text is not shown to the user');
});

test('each role sees only its own dashboard widgets', async () => {
  const handlers = {
    'notice.findMany': async () => [], 'learningFile.findMany': async () => [], 'taskSubmission.findMany': async () => [],
    'mark.findMany': async () => [], 'termMark.findMany': async () => [], 'user.count': async () => 0, 'submission.count': async () => 0,
    'schoolClass.count': async () => 0, 'section.count': async () => 0, 'notification.count': async () => 0,
  };
  const student = await run(handlers, (app) => app.request('GET', '/dashboard', { as: 'STUDENT' }));
  assert.equal(student.status, 200);
  assert.deepEqual(student.body.data.dashboard.widgets.map((w) => w.id), ['notices', 'files', 'marks']);
});
