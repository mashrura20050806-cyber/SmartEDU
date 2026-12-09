// Privacy rules for the people list (GET /users): who may see whom.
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

async function whereFor(viewer) {
  let args;
  fakeClient = {
    user: { findMany: async (query) => { args = query; return []; } },
    // Teachers are scoped through their assignments and the sections they may access.
    teacherAssignment: { findMany: async () => [{ classId: 'c1', sectionId: 's1' }] },
    section: { findMany: async () => [{ id: 's1' }, { id: 's2' }] },
  };
  await userService.listUsers(viewer);
  return args;
}

test('listUsers: admin and principal see everyone (empty filter)', async () => {
  assert.deepEqual((await whereFor({ id: 'a', role: 'ADMIN' })).where, {});
  assert.deepEqual((await whereFor({ id: 'p', role: 'PRINCIPAL' })).where, {});
});

test('listUsers: a student only ever gets their own record', async () => {
  const query = await whereFor({ id: 'stu1', role: 'STUDENT' });
  assert.deepEqual(query.where, { id: 'stu1' });
});

test('listUsers: an assistant sees staff but no students', async () => {
  const query = await whereFor({ id: 'as1', role: 'ASSISTANT' });
  assert.deepEqual(query.where, { role: { not: 'STUDENT' } });
});

test('listUsers: a teacher sees staff plus only students in the sections they can access', async () => {
  const query = await whereFor({ id: 't1', role: 'TEACHER' });
  assert.equal(query.where.OR.length, 2);
  assert.deepEqual(query.where.OR[0], { role: { not: 'STUDENT' } });
  assert.deepEqual(query.where.OR[1], { role: 'STUDENT', sectionId: { in: ['s1', 's2'] } });
});

test('listUsers: never selects password or login code hashes and still sorts by name', async () => {
  const query = await whereFor({ id: 't1', role: 'CLASS_TEACHER' });
  assert.equal(query.select.passwordHash, undefined);
  assert.equal(query.select.loginCodeHash, undefined);
  assert.deepEqual(query.orderBy[0], { name: 'asc' });
});