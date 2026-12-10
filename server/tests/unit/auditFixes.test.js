process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';
process.env.CLIENT_URL ||= 'http://localhost:5173';
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_DISABLED = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const authenticate = require('../../src/middleware/authenticate');
const { signToken } = require('../../src/utils/token');
const userService = require('../../src/services/user.service');
const subjectService = require('../../src/services/subject.service');
const auditService = require('../../src/services/audit.service');

async function withDb(client, run) {
  const previous = DatabaseConnection.instance;
  DatabaseConnection.instance = { getClient: () => client };
  try { return await run(); } finally { DatabaseConnection.instance = previous; }
}
const callAuth = (token, client) => withDb(client, () => new Promise((resolve) => {
  const req = { cookies: { smartedu_session: token } };
  authenticate(req, {}, (error) => resolve({ error, req }));
}));

test('sessions: a password change (token version bump) ends sessions issued before it', async () => {
  const client = { user: { findUnique: async () => ({ id: 'u1', name: 'U', role: 'TEACHER', status: 'ACTIVE', tokenVersion: 1 }) } };
  const stale = await callAuth(signToken('u1', 0), client);
  assert.equal(stale.error.statusCode, 401);
  const fresh = await callAuth(signToken('u1', 1), client);
  assert.equal(fresh.error, undefined);
  assert.equal(fresh.req.user.id, 'u1');
  assert.ok(!('tokenVersion' in fresh.req.user), 'the version is not exposed on req.user');
  const forged = await callAuth(jwt.sign({}, 'a-completely-different-secret-value-123456'), client);
  assert.equal(forged.error.statusCode, 401);
});

function userClient(users, extra = {}) {
  const updates = [];
  return {
    updates,
    user: {
      findUnique: async ({ where }) => users[where.id] || null,
      count: async ({ where }) => Object.entries(users).filter(([id, u]) => u.role === where.role && u.status === where.status && id !== where.id.not).length,
      update: async (args) => { updates.push(args); return { id: args.where.id, ...args.data, role: users[args.where.id].role }; },
    },
    auditLog: { create: async () => ({}) },
    notification: { createManyAndReturn: async () => [] },
    ...extra,
  };
}

test('accounts: an admin cannot suspend themselves, another admin, or the last admin; a principal cannot touch another principal', async () => {
  const users = {
    a1: { role: 'ADMIN', status: 'ACTIVE', name: 'A1' },
    a2: { role: 'ADMIN', status: 'ACTIVE', name: 'A2' },
    p1: { role: 'PRINCIPAL', status: 'ACTIVE', name: 'P1' },
    p2: { role: 'PRINCIPAL', status: 'ACTIVE', name: 'P2' },
    t1: { role: 'TEACHER', status: 'ACTIVE', name: 'T1' },
  };
  const client = userClient(users);
  await withDb(client, async () => {
    await assert.rejects(userService.setApprovalStatus('a1', 'SUSPENDED', { id: 'a1', role: 'ADMIN', name: 'A1' }), { statusCode: 400 });
    await assert.rejects(userService.setApprovalStatus('a2', 'SUSPENDED', { id: 'a1', role: 'ADMIN', name: 'A1' }), { statusCode: 403 });
    await assert.rejects(userService.setApprovalStatus('p2', 'SUSPENDED', { id: 'p1', role: 'PRINCIPAL', name: 'P1' }), { statusCode: 403 });
    await userService.setApprovalStatus('t1', 'SUSPENDED', { id: 'p1', role: 'PRINCIPAL', name: 'P1' });
    assert.equal(client.updates.length, 1);
    // The edit form is held to the same rules.
    await assert.rejects(userService.updateUser('a2', { role: 'TEACHER' }, 'a1', 'ADMIN', { id: 'a1', role: 'ADMIN' }), { statusCode: 403 });
    await assert.rejects(userService.updateUser('a1', { status: 'SUSPENDED' }, 'a1', 'ADMIN', { id: 'a1', role: 'ADMIN' }), { statusCode: 400 });
  });
});

test('accounts: changing a password bumps the session version', async () => {
  const users = { t1: { role: 'TEACHER', status: 'ACTIVE', name: 'T1' } };
  const client = userClient(users);
  await withDb(client, async () => {
    await userService.updateUser('t1', { password: 'a-new-long-password' }, 'admin', 'ADMIN', { id: 'admin', role: 'ADMIN', name: 'Ada' });
  });
  assert.deepEqual(client.updates[0].data.tokenVersion, { increment: 1 });
});

test('subjects: changing only a maximum is still checked against recorded term marks', async () => {
  let updated = false;
  const client = {
    subject: {
      findUnique: async () => ({ classId: 'c1', _count: { assignments: 0, termMarks: 3 } }),
      update: async () => { updated = true; return {}; },
    },
    termMark: { count: async () => 2 },
  };
  await withDb(client, async () => {
    await assert.rejects(subjectService.updateSubject('s1', { mt1MaxMarks: 40 }), { statusCode: 409 });
  });
  assert.equal(updated, false);
});

test('audit: unknown actions are a 400, and filters are passed through', async () => {
  await assert.rejects(auditService.listAuditLogs({ action: 'NOT_A_REAL_ACTION' }), { statusCode: 400 });
  await assert.rejects(auditService.listAuditLogs({ from: 'yesterday-ish' }), { statusCode: 400 });
  let where;
  await withDb({ auditLog: { findMany: async (args) => { where = args.where; return []; } } }, async () => {
    await auditService.listAuditLogs({ action: 'EXAM_CREATED', from: '2026-01-01' });
  });
  assert.equal(where.action, 'EXAM_CREATED');
  assert.ok(where.createdAt.gte instanceof Date);
});

test('audit: audited() records marks changes without failing the call when the log write fails', async () => {
  let recorded = 0;
  const client = { auditLog: { create: async () => { recorded += 1; throw new Error('disk full'); } } };
  const wrapped = auditService.audited(async (id, user) => ({ id }), { action: 'EXAM_UPDATED', entityType: 'Exam', summary: ([id], _r, actor) => `${actor.name} changed ${id}` });
  const result = await withDb(client, () => wrapped('e1', { id: 'u', name: 'Tess', role: 'TEACHER' }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(result.id, 'e1');
  assert.equal(recorded, 1);
});

test('import: only administrators; bad rows are skipped, good rows get one-time credentials, students are placed by class/year/section', async () => {
  const created = [];
  const client = {
    section: { findMany: async () => [{ id: 'sec1', name: 'A', schoolClass: { name: 'Class 5', academicYear: '2026' } }] },
    user: {
      findUnique: async () => null,
      create: async ({ data }) => { created.push(data); return { id: `u${created.length}`, name: data.name, email: data.email, institutionalId: data.institutionalId, role: data.role, status: data.status }; },
    },
    codeReservation: { findUnique: async () => null },
    auditLog: { create: async () => ({}) },
  };
  const rows = [
    { name: 'Tina Teacher', email: 'tina@example.com', institutionalId: 'T-1', role: 'teacher', phone: '' },
    { name: 'Sam Student', email: 'sam@example.com', institutionalId: 'S-1', role: 'STUDENT', className: 'class 5', academicYear: '2026', sectionName: 'a', rollNumber: '7', guardianEmail: 'Parent@Example.com' },
    { name: 'Nope', email: 'nope@example.com', institutionalId: 'S-2', role: 'STUDENT', className: 'Class 9', academicYear: '2026', sectionName: 'A' },
    { name: 'Boss', email: 'boss@example.com', institutionalId: 'A-1', role: 'ADMIN' },
    { name: 'Dup', email: 'tina@example.com', institutionalId: 'T-9', role: 'TEACHER' },
    { name: 'X', email: 'not-an-email', institutionalId: 'T-3', role: 'TEACHER' },
  ];
  const result = await withDb(client, async () => {
    await assert.rejects(userService.importUsers(rows, { id: 'p', role: 'PRINCIPAL', name: 'P' }), { statusCode: 403 });
    return userService.importUsers(rows, { id: 'a', role: 'ADMIN', name: 'Ada' });
  });
  assert.deepEqual(result.created.map((row) => row.email), ['tina@example.com', 'sam@example.com']);
  assert.ok(result.created.every((row) => row.temporaryPassword.length >= 12 && row.loginCode));
  assert.deepEqual(result.failed.map((row) => row.line), [4, 5, 6, 7]);
  const student = created.find((row) => row.role === 'STUDENT');
  assert.equal(student.sectionId, 'sec1');
  assert.equal(student.guardianEmail, 'parent@example.com');
  assert.ok(!JSON.stringify(created).includes(result.created[0].temporaryPassword), 'passwords are stored hashed only');
});
