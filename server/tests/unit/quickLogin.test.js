process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const QuickLoginService = require('../../src/services/quickLogin.service');
const { createQuickLoginController } = require('../../src/controllers/quickLogin.controller');
const demo = require('../../src/config/demoAccounts');

/** A fake user repository holding one active user per demo account. */
function fakeUsers(overrides = {}) {
  const rows = new Map(demo.ALL_ACCOUNTS.map((account) => [account.email, {
    id: `id-${account.key}`,
    name: account.name,
    email: account.email,
    institutionalId: account.id,
    role: account.role,
    status: account.status || 'ACTIVE',
    passwordHash: 'SECRET-HASH',
    loginCodeHash: 'SECRET-CODE-HASH',
    failedLogins: 0,
    lockedUntil: null,
    ...(overrides[account.key] || {}),
  }]));
  const calls = { resets: [], lookups: [] };
  return {
    rows,
    calls,
    findByEmail: async (email) => { calls.lookups.push(email); return rows.get(email) || null; },
    updateLoginState: async (id, failed, locked) => { calls.resets.push({ id, failed, locked }); },
  };
}

const make = (users, enabled = true) => new QuickLoginService({ users, enabled });

// ---------- service: gating ----------

test('service refuses everything when quick login is disabled', async () => {
  const service = make(fakeUsers(), false);
  await assert.rejects(service.list(), (e) => e.statusCode === 404);
  await assert.rejects(service.login('admin'), (e) => e.statusCode === 404);
});

test('a disabled service never touches the user repository', async () => {
  const users = fakeUsers();
  const service = make(users, false);
  await service.login('admin').catch(() => {});
  await service.list().catch(() => {});
  assert.equal(users.calls.lookups.length, 0);
});

test('service needs a user repository', () => {
  assert.throws(() => new QuickLoginService({ enabled: true }), /user repository/);
});

// ---------- service: list ----------

test('list returns every quick account with availability and no secrets', async () => {
  const accounts = await make(fakeUsers()).list();
  assert.equal(accounts.length, demo.QUICK_ACCOUNTS.length);
  for (const account of accounts) {
    assert.equal(account.available, true);
    assert.deepEqual(Object.keys(account).sort(), ['available', 'blurb', 'email', 'key', 'name', 'role']);
  }
  assert.ok(!JSON.stringify(accounts).includes('SECRET'));
});

test('list flags accounts that are not seeded, inactive or have the wrong role', async () => {
  const users = fakeUsers({ teacher1: { status: 'INACTIVE' }, student1: { role: 'TEACHER' } });
  users.rows.delete(demo.findAccount('principal').email);
  const byKey = Object.fromEntries((await make(users).list()).map((a) => [a.key, a.available]));
  assert.equal(byKey.principal, false);
  assert.equal(byKey.teacher1, false);
  assert.equal(byKey.student1, false);
  assert.equal(byKey.admin, true);
});

// ---------- service: login ----------

test('login returns a safe user for every quick account', async () => {
  const service = make(fakeUsers());
  for (const quick of demo.QUICK_ACCOUNTS) {
    const user = await service.login(quick.key);
    assert.equal(user.email, quick.email);
    assert.equal(user.role, quick.role);
    assert.equal(user.status, 'ACTIVE');
    assert.deepEqual(Object.keys(user).sort(), ['email', 'id', 'institutionalId', 'name', 'role', 'status', 'tokenVersion']);
  }
});

test('login rejects keys that are not in the quick-login list', async () => {
  const service = make(fakeUsers());
  for (const key of ['pending', 'nobody', '', 'admin@smartedu.test', '../admin', undefined, null, {}]) {
    await assert.rejects(service.login(key), (e) => e.statusCode === 404, `key ${String(key)}`);
  }
});

test('login cannot reach an account by email even if that account exists', async () => {
  const users = fakeUsers();
  users.rows.set('real.admin@school.edu', { id: 'real', email: 'real.admin@school.edu', role: 'ADMIN', status: 'ACTIVE' });
  await assert.rejects(make(users).login('real.admin@school.edu'), (e) => e.statusCode === 404);
  assert.ok(!users.calls.lookups.includes('real.admin@school.edu'));
});

test('login gives a helpful 404 when the demo data has not been seeded', async () => {
  const users = fakeUsers();
  users.rows.clear();
  await assert.rejects(make(users).login('admin'), (e) => e.statusCode === 404 && /seed:demo/.test(e.message));
});

test('login refuses an inactive account and an account whose role was changed', async () => {
  await assert.rejects(make(fakeUsers({ teacher1: { status: 'INACTIVE' } })).login('teacher1'), (e) => e.statusCode === 403);
  await assert.rejects(make(fakeUsers({ teacher1: { status: 'PENDING' } })).login('teacher1'), (e) => e.statusCode === 403);
  await assert.rejects(make(fakeUsers({ teacher1: { role: 'ADMIN' } })).login('teacher1'), (e) => e.statusCode === 404);
});

test('login clears a failed-attempt lockout on the demo account, and only when there is one', async () => {
  const locked = fakeUsers({ student1: { failedLogins: 3, lockedUntil: new Date(Date.now() + 60000) } });
  await make(locked).login('student1');
  assert.deepEqual(locked.calls.resets, [{ id: 'id-student1', failed: 0, locked: null }]);

  const clean = fakeUsers();
  await make(clean).login('student1');
  assert.equal(clean.calls.resets.length, 0);
});

// ---------- controller ----------

function fakeRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

function makeController(users = fakeUsers(), enabled = true) {
  const sessions = [];
  const controller = createQuickLoginController({
    service: make(users, enabled),
    startSession: (_res, userId) => sessions.push(userId),
  });
  return { controller, sessions };
}

const run = (handler, req) => new Promise((resolve) => {
  const res = fakeRes();
  const next = (error) => resolve({ res, error });
  const result = handler(req, res, next);
  Promise.resolve(result).then(() => setImmediate(() => resolve({ res })));
});

test('controller lists accounts in the standard envelope', async () => {
  const { controller } = makeController();
  const { res } = await run(controller.listAccounts, {});
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.error, null);
  assert.equal(res.body.data.accounts.length, demo.QUICK_ACCOUNTS.length);
});

test('controller signs in, starts a session and returns the user', async () => {
  const { controller, sessions } = makeController();
  const { res } = await run(controller.quickLogin, { body: { key: 'teacher1' } });
  assert.equal(res.body.data.user.role, 'TEACHER');
  assert.deepEqual(sessions, ['id-teacher1']);
});

test('controller answers 400 to a missing, empty or oversized key and starts no session', async () => {
  const { controller, sessions } = makeController();
  for (const body of [undefined, {}, { key: '' }, { key: 5 }, { key: 'x'.repeat(41) }]) {
    const { res } = await run(controller.quickLogin, { body });
    assert.equal(res.statusCode, 400);
  }
  assert.equal(sessions.length, 0);
});

test('controller passes service errors to next() and starts no session', async () => {
  const { controller, sessions } = makeController(fakeUsers(), false);
  const { error } = await run(controller.quickLogin, { body: { key: 'admin' } });
  assert.equal(error.statusCode, 404);
  const { error: listError } = await run(controller.listAccounts, {});
  assert.equal(listError.statusCode, 404);
  assert.equal(sessions.length, 0);
});

// ---------- env gating (separate processes, because env.js reads process.env once) ----------

function quickEnabled(extraEnv) {
  const script = "console.log(require('./src/config/env').env.QUICK_LOGIN_ENABLED)";
  const out = execFileSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      PATH: process.env.PATH,
      NODE_PATH: process.env.NODE_PATH || '',
      DATABASE_URL: 'postgresql://smartedu:test@localhost:5432/smartedu',
      JWT_SECRET: 'unit-test-secret-long-enough-for-authentication',
      ...extraEnv,
    },
    encoding: 'utf8',
  });
  return out.trim() === 'true';
}

test('env: quick login is on by default in development and in test', () => {
  assert.equal(quickEnabled({ NODE_ENV: 'development' }), true);
  assert.equal(quickEnabled({ NODE_ENV: 'test' }), true);
});

test('env: QUICK_LOGIN=false switches it off', () => {
  assert.equal(quickEnabled({ NODE_ENV: 'development', QUICK_LOGIN: 'false' }), false);
});

test('env: it is always off in production, even if QUICK_LOGIN=true', () => {
  assert.equal(quickEnabled({ NODE_ENV: 'production' }), false);
  assert.equal(quickEnabled({ NODE_ENV: 'production', QUICK_LOGIN: 'true' }), false);
});
