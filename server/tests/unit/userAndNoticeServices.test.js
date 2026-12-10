
// Techniques: Decision Table (role visibility, notice audience), Equivalence Partitioning, Error Guessing.
const test = require('node:test');
const assert = require('node:assert/strict');


Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://localhost:5432/smartedu_test',
  JWT_SECRET: 'unit-test-secret-long-enough-for-authentication',
});

const dbPath = require.resolve('../../src/core/singletons/DatabaseConnection');
let fakeClient = {};
require.cache[dbPath] = {
  id: dbPath, filename: dbPath, loaded: true,
  exports: { getInstance: () => ({ getClient: () => fakeClient }) },
};

const userService = require('../../src/services/user.service');
const noticeService = require('../../src/services/notice.service');

const dbError = (code) => Object.assign(new Error('db error'), { code });
const hasStatus = (code) => (err) => err.statusCode === code;

// ======================== user.service ========================
const newUser = {
  name: 'Karim', email: 'karim@school.edu', institutionalId: 'T-10',
  role: 'TEACHER', status: 'ACTIVE', phone: '01700000001', password: 'Password123',
};

function createUserDb(overrides = {}) {
  return {
    user: {
      findUnique: async () => null,
      findFirst: async () => null,
      create: async ({ data }) => ({ id: 'u2', email: data.email, role: data.role }),
      ...overrides.user,
    },
    codeReservation: { findUnique: async () => null, ...overrides.codeReservation },
  };
}

test('listUsers: returns the users from the database', async () => {
  fakeClient = { user: { findMany: async () => [{ id: 'u1' }] } };
  assert.equal((await userService.listUsers()).length, 1);
});

test('listUsers: never selects the password or login code hash, and sorts by name', async () => {
  let queryArgs;
  fakeClient = { user: { findMany: async (args) => { queryArgs = args; return []; } } };
  await userService.listUsers();
  assert.equal(queryArgs.select.passwordHash, undefined);
  assert.equal(queryArgs.select.loginCodeHash, undefined);
  assert.deepEqual(queryArgs.orderBy[0], { name: 'asc' });
});

test('createUser: hashes the password and returns the user with a generated role code', async () => {
  let saved;
  fakeClient = createUserDb({ user: { create: async ({ data }) => { saved = data; return { id: 'u2', email: data.email }; } } });
  const result = await userService.createUser(newUser);
  assert.equal(result.user.id, 'u2');
  assert.match(result.generatedCode, /^TCH-[2-9A-HJ-NP-Z]{6}$/);
  assert.notEqual(saved.passwordHash, 'Password123');
  assert.notEqual(saved.loginCodeHash, result.generatedCode);
  assert.match(saved.loginCodeDigest, /^[0-9a-f]{64}$/);
});

test('createUser: an empty phone is stored as null', async () => {
  let saved;
  fakeClient = createUserDb({ user: { create: async ({ data }) => { saved = data; return { id: 'u2' }; } } });
  await userService.createUser({ ...newUser, phone: '' });
  assert.equal(saved.phone, null);
});

test('createUser: a duplicate email or school ID (P2002 and an existing account) gives 409', async () => {
  fakeClient = createUserDb({ user: { create: async () => { throw dbError('P2002'); }, findFirst: async () => ({ id: 'old' }) } });
  await assert.rejects(() => userService.createUser(newUser), hasStatus(409));
});

test('createUser: a login code that already exists on every attempt gives 503 after 5 tries', async () => {
  let checks = 0;
  fakeClient = createUserDb({ user: { findUnique: async () => { checks += 1; return { id: 'taken' }; } } });
  await assert.rejects(() => userService.createUser(newUser), hasStatus(503));
  assert.equal(checks, 5);
});

test('createUser: P2002 caused by a code collision (no existing account) is retried 5 times, then 503', async () => {
  let creates = 0;
  fakeClient = createUserDb({ user: { create: async () => { creates += 1; throw dbError('P2002'); } } });
  await assert.rejects(() => userService.createUser(newUser), hasStatus(503));
  assert.equal(creates, 5);
});

test('createUser: an unknown database error is passed through', async () => {
  fakeClient = createUserDb({ user: { create: async () => { throw new Error('disk on fire'); } } });
  await assert.rejects(() => userService.createUser(newUser), /disk on fire/);
});

function updateDb(current, update) {
  return {
    // findUnique is used for the account (by id) and for the login-code check (by digest, which is free)
    user: { findUnique: async ({ where }) => (where.id ? current : null), update: update || (async ({ data }) => ({ id: 'u1', ...data })) },
    codeReservation: { findUnique: async () => null },
  };
}

test('updateUser: a missing user gives 404', async () => {
  fakeClient = updateDb(null);
  await assert.rejects(() => userService.updateUser('x', { name: 'N' }, 'admin1'), hasStatus(404));
});

test('updateUser: an admin cannot change their own role away from ADMIN (400)', async () => {
  fakeClient = updateDb({ role: 'ADMIN', status: 'ACTIVE' });
  await assert.rejects(() => userService.updateUser('a1', { role: 'TEACHER' }, 'a1'), hasStatus(400));
});

test('updateUser: an admin cannot deactivate their own account (400)', async () => {
  fakeClient = updateDb({ role: 'ADMIN', status: 'ACTIVE' });
  await assert.rejects(() => userService.updateUser('a1', { status: 'INACTIVE' }, 'a1'), hasStatus(400));
});

test('updateUser: an admin may deactivate a different account', async () => {
  fakeClient = updateDb({ role: 'TEACHER', status: 'ACTIVE' });
  const result = await userService.updateUser('t1', { status: 'INACTIVE' }, 'a1');
  assert.equal(result.user.status, 'INACTIVE');
});

test('updateUser: a profile-only change returns no generated code', async () => {
  fakeClient = updateDb({ role: 'TEACHER', status: 'ACTIVE' });
  const result = await userService.updateUser('t1', { name: 'New Name' }, 'a1');
  assert.equal(result.generatedCode, undefined);
});

test('updateUser: a new password is hashed and clears the failed-login lock', async () => {
  let data;
  fakeClient = updateDb({ role: 'TEACHER', status: 'ACTIVE' }, async (args) => { data = args.data; return { id: 't1' }; });
  await userService.updateUser('t1', { password: 'NewPassword9' }, 'a1');
  assert.notEqual(data.passwordHash, 'NewPassword9');
  assert.equal(data.failedLogins, 0);
  assert.equal(data.lockedUntil, null);
  assert.equal(data.password, undefined);
});

test('updateUser: changing the role generates a new code with the new role prefix', async () => {
  fakeClient = updateDb({ role: 'TEACHER', status: 'ACTIVE' });
  const result = await userService.updateUser('t1', { role: 'STUDENT' }, 'a1');
  assert.match(result.generatedCode, /^STU-[2-9A-HJ-NP-Z]{6}$/);
});

test('updateUser: sending the same role does not generate a new code', async () => {
  fakeClient = updateDb({ role: 'TEACHER', status: 'ACTIVE' });
  const result = await userService.updateUser('t1', { role: 'TEACHER' }, 'a1');
  assert.equal(result.generatedCode, undefined);
});

test('updateUser: a duplicate email (P2002) gives 409 and a missing user (P2025) gives 404', async () => {
  fakeClient = updateDb({ role: 'TEACHER', status: 'ACTIVE' }, async () => { throw dbError('P2002'); });
  await assert.rejects(() => userService.updateUser('t1', { name: 'X' }, 'a1'), hasStatus(409));
  fakeClient = updateDb({ role: 'TEACHER', status: 'ACTIVE' }, async () => { throw dbError('P2025'); });
  await assert.rejects(() => userService.updateUser('t1', { name: 'X' }, 'a1'), hasStatus(404));
});

// ======================== notice.service ========================
const ID_C = 'cls1';
const ID_S = 'sec1';

test('listNotices (Decision Table R1 - ADMIN and PRINCIPAL): no filter, sees every notice', async () => {
  let queryArgs;
  fakeClient = { notice: { findMany: async (args) => { queryArgs = args; return []; } } };
  await noticeService.listNotices({ id: 'a1', role: 'ADMIN' });
  assert.deepEqual(queryArgs.where, {});
  await noticeService.listNotices({ id: 'p1', role: 'PRINCIPAL' });
  assert.deepEqual(queryArgs.where, {});
});

// For everyone except admin/principal the filter is: { AND: [ <who may see it>, <not expired, or written by me> ] }.
test('listNotices (Decision Table R2 - STUDENT with a section): school, class, section and own notices', async () => {
  let queryArgs;
  fakeClient = {
    user: { findUnique: async () => ({ sectionId: ID_S, section: { classId: ID_C } }) },
    notice: { findMany: async (args) => { queryArgs = args; return []; } },
  };
  await noticeService.listNotices({ id: 'stu1', role: 'STUDENT' });
  const scopes = queryArgs.where.AND[0].AND[1].OR;
  assert.equal(scopes.length, 4);
  assert.deepEqual(scopes[0], { scope: 'SCHOOL' });
  assert.deepEqual(scopes[1], { scope: 'CLASS', classId: ID_C });
  assert.deepEqual(scopes[2], { scope: 'SECTION', sectionId: ID_S });
  assert.deepEqual(scopes[3], { scope: 'STUDENT', studentId: 'stu1' });
});

test('listNotices (Decision Table R3 - STUDENT without a section): only school and own notices', async () => {
  let queryArgs;
  fakeClient = {
    user: { findUnique: async () => ({ sectionId: null, section: null }) },
    notice: { findMany: async (args) => { queryArgs = args; return []; } },
  };
  await noticeService.listNotices({ id: 'stu1', role: 'STUDENT' });
  const scopes = queryArgs.where.AND[0].AND[1].OR;
  assert.equal(scopes.length, 2);
  assert.deepEqual(scopes[0], { scope: 'SCHOOL' });
  assert.deepEqual(scopes[1], { scope: 'STUDENT', studentId: 'stu1' });
});

test('listNotices (Decision Table R4 - TEACHER): own notices, school notices and notices for assigned classes', async () => {
  let queryArgs;
  fakeClient = {
    teacherAssignment: { findMany: async () => [{ classId: ID_C, sectionId: null }] },
    section: { findMany: async () => [] },
    notice: { findMany: async (args) => { queryArgs = args; return []; } },
  };
  await noticeService.listNotices({ id: 't1', role: 'TEACHER' });
  const visibility = queryArgs.where.AND[0];
  assert.deepEqual(visibility.OR[0], { authorId: 't1' });
  const scopes = visibility.OR[1].AND[1].OR;
  assert.equal(scopes.length, 3);
  assert.deepEqual(scopes[0], { scope: 'SCHOOL' });
  assert.equal(scopes[1].scope, 'CLASS');
  assert.equal(scopes[1].classId, ID_C);
  assert.equal(scopes[2].scope, 'SECTION');
});

test('listNotices (Decision Table R5 - ASSISTANT): school-wide notices plus their own', async () => {
  let queryArgs;
  fakeClient = { notice: { findMany: async (args) => { queryArgs = args; return []; } } };
  await noticeService.listNotices({ id: 'ast1', role: 'ASSISTANT' });
  const visibility = queryArgs.where.AND[0];
  assert.deepEqual(visibility.OR[0], { authorId: 'ast1' });
  assert.deepEqual(visibility.OR[1].AND[1], { scope: 'SCHOOL' });
});

function noticeDb(overrides = {}) {
  return {
    schoolClass: { findUnique: async () => ({ id: ID_C }) },
    section: { findUnique: async () => ({ classId: ID_C }) },
    user: { findUnique: async () => ({ role: 'STUDENT', sectionId: ID_S, section: { classId: ID_C } }) },
    teacherAssignment: { findFirst: async () => ({ id: 'as1' }) },
    notice: { create: async ({ data }) => ({ id: 'n1', ...data }), ...overrides.notice },
    ...overrides.rest,
  };
}
const admin = { id: 'adm1', role: 'ADMIN' };
const teacher = { id: 't1', role: 'TEACHER' };

test('createNotice: a school notice by an admin is saved with the author id', async () => {
  fakeClient = noticeDb();
  const notice = await noticeService.createNotice({ title: 'T', body: 'B', scope: 'SCHOOL', recipientRoles: [] }, admin);
  assert.equal(notice.authorId, 'adm1');
});

const badAudiences = [
  ['SCHOOL with a classId', { scope: 'SCHOOL', classId: ID_C }],
  ['CLASS without a classId', { scope: 'CLASS' }],
  ['SECTION without a sectionId', { scope: 'SECTION', classId: ID_C }],
  ['STUDENT without a studentId', { scope: 'STUDENT', classId: ID_C }],
];
for (const [label, audience] of badAudiences) {
  test(`createNotice (Decision Table): ${label} is rejected (400)`, async () => {
    fakeClient = noticeDb();
    await assert.rejects(() => noticeService.createNotice({ title: 'T', body: 'B', ...audience }, admin), hasStatus(400));
  });
}

test('createNotice: an unknown class is rejected (400)', async () => {
  fakeClient = noticeDb({ rest: { schoolClass: { findUnique: async () => null } } });
  await assert.rejects(() => noticeService.createNotice({ title: 'T', body: 'B', scope: 'CLASS', classId: ID_C }, admin), hasStatus(400));
});

test('createNotice: a section from another class is rejected (400)', async () => {
  fakeClient = noticeDb({ rest: { section: { findUnique: async () => ({ classId: 'other' }) } } });
  await assert.rejects(
    () => noticeService.createNotice({ title: 'T', body: 'B', scope: 'SECTION', classId: ID_C, sectionId: ID_S }, admin),
    hasStatus(400),
  );
});

test('createNotice: a target that is not a student of the class is rejected (400)', async () => {
  fakeClient = noticeDb({ rest: { user: { findUnique: async () => ({ role: 'TEACHER', section: null }) } } });
  await assert.rejects(
    () => noticeService.createNotice({ title: 'T', body: 'B', scope: 'STUDENT', classId: ID_C, studentId: 'x' }, admin),
    hasStatus(400),
  );
});

test('createNotice: a teacher without an assignment cannot post a class notice (403)', async () => {
  fakeClient = noticeDb({ rest: { teacherAssignment: { findFirst: async () => null } } });
  await assert.rejects(() => noticeService.createNotice({ title: 'T', body: 'B', scope: 'CLASS', classId: ID_C }, teacher), hasStatus(403));
});

test('createNotice: a teacher with an assignment can post a class notice', async () => {
  fakeClient = noticeDb();
  const notice = await noticeService.createNotice({ title: 'T', body: 'B', scope: 'CLASS', classId: ID_C }, teacher);
  assert.equal(notice.authorId, 't1');
});

test('updateNotice: a missing notice gives 404', async () => {
  fakeClient = { notice: { findUnique: async () => null } };
  await assert.rejects(() => noticeService.updateNotice('x', { title: 'N' }, admin), hasStatus(404));
});

test('updateNotice: a teacher cannot edit a notice written by someone else (403)', async () => {
  fakeClient = { notice: { findUnique: async () => ({ id: 'n1', authorId: 'other', scope: 'SCHOOL' }) } };
  await assert.rejects(() => noticeService.updateNotice('n1', { title: 'N' }, teacher), hasStatus(403));
});

test('updateNotice: the author can edit their own notice', async () => {
  fakeClient = {
    notice: {
      findUnique: async () => ({ id: 'n1', authorId: 't1', scope: 'SCHOOL' }),
      update: async ({ data }) => ({ id: 'n1', ...data }),
    },
  };
  assert.equal((await noticeService.updateNotice('n1', { title: 'N' }, teacher)).title, 'N');
});

test('updateNotice: an admin can edit any notice', async () => {
  fakeClient = {
    notice: {
      findUnique: async () => ({ id: 'n1', authorId: 'other', scope: 'SCHOOL' }),
      update: async ({ data }) => ({ id: 'n1', ...data }),
    },
  };
  assert.equal((await noticeService.updateNotice('n1', { title: 'N2' }, admin)).title, 'N2');
});