// Unit tests for security utilities (hash, token) and Express middleware (authenticate, authorize, errorHandler)

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

// Fake values for the test run only (no real credentials).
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

const { hashPassword, comparePassword } = require('../../src/utils/hash');
const { signToken } = require('../../src/utils/token');
const authenticate = require('../../src/middleware/authenticate');
const authorize = require('../../src/middleware/authorize');
const errorHandler = require('../../src/middleware/errorHandler');
const AppError = require('../../src/utils/AppError');

test('hashPassword: produces salted bcrypt hash distinct from plain text', async () => {
  const h1 = await hashPassword('Secret@123');
  const h2 = await hashPassword('Secret@123');
  assert.notEqual(h1, 'Secret@123');
  assert.notEqual(h1, h2);
});

test('comparePassword: returns true for matching password and false for mismatch', async () => {
  const hash = await hashPassword('Secret@123');
  assert.equal(await comparePassword('Secret@123', hash), true);
  assert.equal(await comparePassword('Wrong@123', hash), false);
});

test('signToken: embeds userId in JWT subject claim', () => {
  const token = signToken('user-101');
  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  assert.equal(decoded.sub, 'user-101');
});

test('signToken: fails verification when verified with an invalid secret', () => {
  const token = signToken('user-101');
  assert.throws(() => jwt.verify(token, 'wrong-secret-key'));
});

test('signToken: embeds the session version so a password change can end older sessions', () => {
  const decoded = jwt.verify(signToken('user-101', 3), process.env.JWT_SECRET);
  assert.equal(decoded.sub, 'user-101');
  assert.equal(decoded.tv, 3);
});

test('authenticate: rejects a token whose session version is out of date', async () => {
  const staleToken = signToken('u1', 0);
  fakeClient = { user: { findUnique: async () => ({ id: 'u1', role: 'STUDENT', status: 'ACTIVE', tokenVersion: 1 }) } };

  let caught;
  await authenticate({ cookies: { smartedu_session: staleToken } }, {}, (err) => { caught = err; });
  assert.equal(caught.statusCode, 401);
});

test('authenticate: rejects a token signed with a different secret', async () => {
  const forged = jwt.sign({ tv: 0 }, 'some-other-secret-that-is-long-enough-123', { subject: 'u1' });
  let caught;
  await authenticate({ cookies: { smartedu_session: forged } }, {}, (err) => { caught = err; });
  assert.equal(caught.statusCode, 401);
});

test('authenticate: passes 401 AppError when session cookie is missing', async () => {
  let caught;
  await authenticate({ cookies: {} }, {}, (err) => { caught = err; });
  assert.equal(caught.statusCode, 401);
});

test('authenticate: attaches active user to req.user on valid token', async () => {
  const token = signToken('u1');
  const activeUser = { id: 'u1', name: 'Ayesha', role: 'STUDENT', status: 'ACTIVE' };
  fakeClient = { user: { findUnique: async () => activeUser } };

  const req = { cookies: { smartedu_session: token } };
  let errResult = null;
  await authenticate(req, {}, (err) => { errResult = err || false; });

  assert.equal(errResult, false);
  assert.deepEqual(req.user, activeUser);
});

test('authorize: calls next() with no error when role has permission', async () => {
  fakeClient = { permission: { findUnique: async () => ({ canView: true }) } };
  const guard = authorize('NOTICE', 'view');

  let errResult = null;
  await guard({ user: { role: 'TEACHER' } }, {}, (err) => { errResult = err || false; });
  assert.equal(errResult, false);
});

test('authorize: passes 403 AppError when role lacks permission', async () => {
  fakeClient = { permission: { findUnique: async () => ({ canWrite: false }) } };
  const guard = authorize('NOTICE', 'write');

  let caught;
  await guard({ user: { role: 'STUDENT' } }, {}, (err) => { caught = err; });
  assert.equal(caught.statusCode, 403);
});

test('errorHandler: formats operational AppError status and message', () => {
  let code, payload;
  const res = { status(s) { code = s; return this; }, json(b) { payload = b; } };
  errorHandler(new AppError('Bad request', 400), {}, res, () => {});
  assert.equal(code, 400);
  assert.deepEqual(payload, { data: null, error: { message: 'Bad request' } });
});

test('errorHandler: returns 503 when Prisma database initialization fails', () => {
  let code, payload;
  const res = { status(s) { code = s; return this; }, json(b) { payload = b; } };
  const dbErr = Object.assign(new Error('DB down'), { name: 'PrismaClientInitializationError', code: 'P1001' });
  errorHandler(dbErr, {}, res, () => {});
  assert.equal(code, 503);
  assert.match(payload.error.message, /database is unavailable/i);
});