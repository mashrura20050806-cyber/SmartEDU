process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';
process.env.CLIENT_URL ||= 'http://localhost:5173';
process.env.RATE_LIMIT_DISABLED = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const noticeService = require('../../src/services/notice.service');
const fileService = require('../../src/services/file.service');

async function withDb(client, run) {
  const previous = DatabaseConnection.instance;
  DatabaseConnection.instance = { getClient: () => client };
  try { return await run(); } finally { DatabaseConnection.instance = previous; }
}

const teacher = { id: 'teacher-1', role: 'TEACHER' };

test('a teacher always sees their own notices and never other teachers\' notices for a shared class', async () => {
  const where = await withDb({
    teacherAssignment: { findMany: async () => [{ classId: 'class-1', sectionId: null }] },
    section: { findMany: async () => [] },
  }, () => noticeService.noticeVisibility(teacher));
  assert.deepEqual(where.OR[0], { authorId: 'teacher-1' });
  const text = JSON.stringify(where);
  assert.match(text, /"author":\{"role":\{"in":\["ADMIN","PRINCIPAL","ASSISTANT"\]\}\}/, 'class/section notices only when the administration (incl. its assistants) wrote them');
  assert.doesNotMatch(text, /"scope":"STUDENT"/, 'a plain teacher has no student-notice clause');
});

test('a class teacher also sees what is addressed to their own section and its students', async () => {
  const where = await withDb({
    teacherAssignment: { findMany: async () => [] },
    section: { findMany: async () => [{ id: 'section-9' }] },
  }, () => noticeService.noticeVisibility({ id: 'ct-1', role: 'CLASS_TEACHER' }));
  const text = JSON.stringify(where);
  assert.match(text, /"scope":"SECTION","sectionId":\{"in":\["section-9"\]\}/);
  assert.match(text, /"scope":"STUDENT","student":\{"sectionId":\{"in":\["section-9"\]\}\}/);
});

test('teachers cannot post school-wide notices; assistants can post to a class or section but not to one student', async () => {
  await assert.rejects(noticeService.createNotice({ title: 'x', body: 'y', scope: 'SCHOOL', recipientRoles: [] }, teacher), { statusCode: 403 });
  const assistant = { id: 'a-1', role: 'ASSISTANT', name: 'Office' };
  const created = [];
  await withDb({
    schoolClass: { findUnique: async () => ({ id: 'class-1' }) },
    section: { findUnique: async () => ({ classId: 'class-1' }) },
    notice: { create: async ({ data }) => { created.push(data); return data; } },
  }, async () => {
    await noticeService.createNotice({ title: 'x', body: 'y', scope: 'CLASS', classId: 'class-1', recipientRoles: [] }, assistant);
    await noticeService.createNotice({ title: 'x', body: 'y', scope: 'SECTION', classId: 'class-1', sectionId: 'sec-1', recipientRoles: [] }, assistant);
    await assert.rejects(
      noticeService.createNotice({ title: 'x', body: 'y', scope: 'STUDENT', classId: 'class-1', studentId: 'stu-1', recipientRoles: [] }, assistant),
      { statusCode: 403 },
    );
  });
  assert.deepEqual(created.map((row) => row.scope), ['CLASS', 'SECTION']);
});

test('only the author or leadership may delete a notice', async () => {
  const client = {
    notice: {
      findUnique: async () => ({ id: 'n1', title: 'T', authorId: 'someone-else' }),
      delete: async () => { client.deleted = true; },
    },
  };
  await withDb(client, async () => {
    await assert.rejects(noticeService.deleteNotice('n1', teacher), { statusCode: 403 });
    assert.notEqual(client.deleted, true);
    await noticeService.deleteNotice('n1', { id: 'p', role: 'PRINCIPAL' });
    assert.equal(client.deleted, true);
  });
});

test('teachers see their own tasks (not other teachers\') but still share study materials', async () => {
  const where = await withDb({
    teacherAssignment: { findMany: async () => [{ classId: 'class-1', sectionId: null }] },
    section: { findMany: async () => [] },
  }, () => fileService.visibleWhere(teacher));
  assert.deepEqual(where.OR[0], { uploaderId: 'teacher-1' });
  assert.equal(where.OR[1].kind, 'MATERIAL');
});

test('the class teacher of a section may review tasks given to it, other teachers may not', () => {
  const task = { uploaderId: 'other', sectionId: 'section-9' };
  assert.equal(fileService.canReviewTask(task, { id: 'ct', role: 'CLASS_TEACHER' }, ['section-9']), true);
  assert.equal(fileService.canReviewTask(task, { id: 'ct', role: 'CLASS_TEACHER' }, ['section-1']), false);
  assert.equal(fileService.canReviewTask(task, { id: 't', role: 'TEACHER' }), false);
  assert.equal(fileService.canReviewTask(task, { id: 'p', role: 'PRINCIPAL' }), true);
});
