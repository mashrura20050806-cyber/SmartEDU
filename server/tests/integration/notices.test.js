const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, ID } = require('./helpers');

/** Runs GET /notices as `role` and returns the Prisma `where` the server built. */
async function visibilityFor(role, handlers = {}) {
  let where;
  const app = await startApp({
    'notice.findMany': async (args) => { where = args.where; return []; },
    ...handlers,
  });
  try {
    const response = await app.request('GET', '/notices', { as: role });
    assert.equal(response.status, 200);
    // Everyone but leadership also gets an expiry filter wrapped around the audience rules (see the test below).
    return where?.AND && where.AND[1]?.OR?.some((clause) => Object.hasOwn(clause, 'expiresAt')) ? where.AND[0] : where;
  } finally { await app.close(); }
}

const LEADERSHIP_ONLY = { author: { role: { in: ['ADMIN', 'PRINCIPAL', 'ASSISTANT'] } } };

test("a teacher always sees their own notices but only the administration's class notices", async () => {
  const where = await visibilityFor('TEACHER', {
    'teacherAssignment.findMany': async () => [{ classId: ID.classId, sectionId: ID.sectionId }],
    'section.findMany': async () => [],
  });
  assert.deepEqual(where.OR[0], { authorId: ID.teacher }, 'own notices are visible whoever they were addressed to');
  const audience = where.OR[1].AND[1].OR;
  assert.deepEqual(audience[0], { scope: 'SCHOOL' });
  const scoped = audience.slice(1);
  assert.ok(scoped.length > 0);
  for (const entry of scoped) {
    assert.deepEqual(entry.author, LEADERSHIP_ONLY.author, 'class and section notices must come from the administration (admin, principal or assistant)');
  }
  assert.ok(scoped.some((entry) => entry.scope === 'CLASS' && entry.classId === ID.classId));
});

test('a class teacher also sees what is addressed to their own section and its students', async () => {
  const where = await visibilityFor('CLASS_TEACHER', {
    'teacherAssignment.findMany': async () => [],
    'section.findMany': async () => [{ id: ID.sectionId }],
  });
  assert.deepEqual(where.OR[0], { authorId: ID.classTeacher });
  assert.deepEqual(where.OR[1].AND[1].OR, [
    { scope: 'SCHOOL' },
    { scope: 'SECTION', sectionId: { in: [ID.sectionId] } },
    { scope: 'STUDENT', student: { sectionId: { in: [ID.sectionId] } } },
  ]);
});

test('principal and admin still see every notice; the assistant sees school-wide ones plus their own', async () => {
  assert.deepEqual(await visibilityFor('PRINCIPAL'), {});
  assert.deepEqual(await visibilityFor('ADMIN'), {});
  const assistant = await visibilityFor('ASSISTANT');
  assert.deepEqual(assistant.OR[0], { authorId: ID.assistant });
  assert.deepEqual(assistant.OR[1].AND[1], { scope: 'SCHOOL' });
});

test('teachers cannot publish school-wide notices over the API', async () => {
  const app = await startApp();
  try {
    const response = await app.request('POST', '/notices', { as: 'TEACHER', body: { title: 'Hello everyone', body: 'Whole school notice', scope: 'SCHOOL', recipientRoles: [] } });
    assert.equal(response.status, 403);
    assert.match(response.body.error.message, /administration/i);
  } finally { await app.close(); }
});

test('expired notices are hidden from their audience, but never from their author or from leadership', async () => {
  let teacherWhere;
  let adminWhere;
  let app = await startApp({ 'notice.findMany': async (args) => { teacherWhere = args.where; return []; }, 'teacherAssignment.findMany': async () => [], 'section.findMany': async () => [] });
  try { await app.request('GET', '/notices', { as: 'TEACHER' }); } finally { await app.close(); }
  app = await startApp({ 'notice.findMany': async (args) => { adminWhere = args.where; return []; } });
  try { await app.request('GET', '/notices', { as: 'ADMIN' }); } finally { await app.close(); }
  const expiry = teacherWhere.AND[1].OR;
  assert.deepEqual(expiry[0], { expiresAt: null });
  assert.ok(expiry[1].expiresAt.gt instanceof Date);
  assert.deepEqual(expiry[2], { authorId: ID.teacher });
  assert.deepEqual(adminWhere, {}, 'leadership sees expired notices too');
});
