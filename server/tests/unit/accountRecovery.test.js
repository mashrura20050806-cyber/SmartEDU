// Unit tests for "forgot password" and "forgot code".
// The database is replaced by an in-memory fake, so no PostgreSQL (or generated Prisma client) is needed.
// Outside development the one-minute resend limit applies (development mode skips it so links can be tested
// without email), and env.js defaults to development when NODE_ENV is unset - so pin it for these tests.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';
process.env.CLIENT_URL ||= 'http://localhost:5173';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const bcrypt = require('bcryptjs');

const dbPath = require.resolve('../../src/core/singletons/DatabaseConnection');
require.cache[dbPath] = {
  id: dbPath, filename: dbPath, loaded: true,
  exports: { getInstance: () => ({ getClient: () => ({}) }) },
};

const CodeFactory = require('../../src/core/factories/CodeFactory');
const UserRepository = require('../../src/repositories/user.repository');
const AuthService = require('../../src/services/auth.service');
const AppError = require('../../src/utils/AppError');
const {
  forgotSchema, resetPasswordSchema, resetCodeSchema, loginSchema,
} = require('../../src/validators/auth.schema');

const TOKEN = 'a'.repeat(64);
const OLD_PASSWORD = 'old-password-1';

// ---------------------------------------------------------------- schemas
test('forgotSchema: accepts an email and lower-cases it', () => {
  const result = forgotSchema.safeParse({ email: 'Student@Example.com ' });
  assert.equal(result.success, true);
  assert.equal(result.data.email, 'student@example.com');
});

test('forgotSchema: rejects a missing or malformed email', () => {
  assert.equal(forgotSchema.safeParse({}).success, false);
  assert.equal(forgotSchema.safeParse({ email: 'nope' }).success, false);
});

const passwordLengths = [[7, false], [8, true], [128, true], [129, false]];
for (const [length, ok] of passwordLengths) {
  test(`resetPasswordSchema: new password of ${length} characters`, () => {
    const newPassword = 'p'.repeat(length);
    const result = resetPasswordSchema.safeParse({ token: TOKEN, newPassword, confirmPassword: newPassword });
    assert.equal(result.success, ok);
  });
}

test('resetPasswordSchema: rejects mismatching confirmation', () => {
  const result = resetPasswordSchema.safeParse({ token: TOKEN, newPassword: 'password1', confirmPassword: 'password2' });
  assert.equal(result.success, false);
  assert.match(result.error.issues[0].message, /do not match/i);
});

for (const badToken of ['', 'abc', 'g'.repeat(64), 'A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65)]) {
  test(`resetPasswordSchema / resetCodeSchema: reject malformed token "${badToken.slice(0, 12)}…"`, () => {
    assert.equal(resetPasswordSchema.safeParse({ token: badToken, newPassword: 'password1', confirmPassword: 'password1' }).success, false);
    assert.equal(resetCodeSchema.safeParse({ token: badToken, password: 'x' }).success, false);
  });
}

test('resetCodeSchema: needs the account password', () => {
  assert.equal(resetCodeSchema.safeParse({ token: TOKEN, password: 'x' }).success, true);
  assert.equal(resetCodeSchema.safeParse({ token: TOKEN, password: '' }).success, false);
  assert.equal(resetCodeSchema.safeParse({ token: TOKEN }).success, false);
});

test('demo accounts: sample emails and codes pass the real login validation', () => {
  const roles = [['PRI', 'PRINCIPAL'], ['TCH', 'TEACHER'], ['CLT', 'CLASS_TEACHER'], ['AST', 'ASSISTANT'], ['STU', 'STUDENT']];
  for (const [prefix, role] of roles) {
    const generatedCode = `${prefix}-DEMA22`;
    assert.equal(CodeFactory.hasRolePrefix(role, generatedCode), true);
    assert.equal(loginSchema.safeParse({ email: 'student1@smartedu.test', password: 'Demo@1234', role, generatedCode }).success, true);
  }
});

// ---------------------------------------------------------------- service
async function createWorld(userOverrides = {}) {
  const generatedCode = CodeFactory.create('STUDENT').generate();
  const user = {
    id: 'u1',
    name: 'Test Student',
    email: 'student@example.edu',
    institutionalId: 'S-1',
    role: 'STUDENT',
    status: 'ACTIVE',
    passwordHash: await bcrypt.hash(OLD_PASSWORD, 4),
    loginCodeHash: await bcrypt.hash(generatedCode, 4),
    loginCodeDigest: 'f'.repeat(64),
    failedLogins: 0,
    lockedUntil: null,
    ...userOverrides,
  };
  const tokens = [];
  const sent = [];
  const failedLogins = [];

  const repo = UserRepository.prototype;
  repo.findByEmail = async (email) => (email === user.email ? user : null);
  repo.hasRecentRecoveryToken = async (userId, purpose, since) => tokens.some(
    (t) => t.userId === userId && t.purpose === purpose && t.createdAt > since,
  );
  repo.deleteStaleRecoveryTokens = async () => {};
  repo.createRecoveryToken = async (data) => {
    const keep = tokens.filter((t) => !(t.userId === data.userId && t.purpose === data.purpose && !t.usedAt));
    tokens.length = 0;
    tokens.push(...keep, { id: `t${keep.length + 1}`, usedAt: null, createdAt: new Date(), ...data });
  };
  repo.findValidRecoveryToken = async (digest, purpose, now) => {
    const found = tokens.find((t) => t.tokenDigest === digest && t.purpose === purpose && !t.usedAt && t.expiresAt > now);
    return found ? { ...found, user } : null;
  };
  const spend = (tokenId, now) => {
    const found = tokens.find((t) => t.id === tokenId && !t.usedAt && t.expiresAt > now);
    if (!found) throw new AppError('This link is invalid or has expired.', 400);
    found.usedAt = now;
  };
  repo.resetPasswordWithToken = async ({ tokenId, passwordHash, now }) => {
    spend(tokenId, now);
    Object.assign(user, { passwordHash, failedLogins: 0, lockedUntil: null });
  };
  repo.replaceLoginCodeWithToken = async ({ tokenId, loginCodeHash, loginCodeDigest, now }) => {
    spend(tokenId, now);
    Object.assign(user, { loginCodeHash, loginCodeDigest, failedLogins: 0, lockedUntil: null });
  };
  repo.hasCodeDigest = async () => false;
  repo.recordFailedLogin = async (id) => { failedLogins.push(id); user.failedLogins += 1; };
  repo.updateLoginState = async (_id, attempts, lockedUntil) => Object.assign(user, { failedLogins: attempts, lockedUntil });

  const service = new AuthService({ mailer: { sendRecoveryEmail: async (message) => { sent.push(message); } } });
  return { service, user, tokens, sent, failedLogins, generatedCode };
}

const tokenFromLink = (link) => new URL(link).searchParams.get('token');

test('requestRecovery: unknown email sends nothing and does not throw', async () => {
  const { service, tokens, sent } = await createWorld();
  await service.requestRecovery('nobody@example.edu', 'PASSWORD_RESET');
  assert.equal(tokens.length, 0);
  assert.equal(sent.length, 0);
});

for (const status of ['PENDING', 'INACTIVE']) {
  test(`requestRecovery: a ${status} account gets no email`, async () => {
    const { service, user, sent } = await createWorld({ status });
    await service.requestRecovery(user.email, 'PASSWORD_RESET');
    assert.equal(sent.length, 0);
  });
}

test('requestRecovery: stores only a digest of the token and emails the raw token in a link', async () => {
  const { service, user, tokens, sent } = await createWorld();
  await service.requestRecovery(user.email, 'PASSWORD_RESET');

  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, user.email);
  assert.equal(sent[0].purpose, 'PASSWORD_RESET');
  assert.match(sent[0].link, /^http:\/\/localhost:5173\/reset-password\?token=[a-f0-9]{64}$/);

  const rawToken = tokenFromLink(sent[0].link);
  assert.equal(tokens.length, 1);
  assert.notEqual(tokens[0].tokenDigest, rawToken);
  assert.equal(tokens[0].tokenDigest, service.digestRecoveryToken(rawToken));
  assert.equal(JSON.stringify(tokens).includes(rawToken), false);

  const minutes = (tokens[0].expiresAt - Date.now()) / 60000;
  assert.ok(minutes > 29 && minutes <= 30, `expected ~30 minute expiry, got ${minutes}`);
});

test('requestRecovery: forgot-code links point at /reset-code', async () => {
  const { service, user, sent } = await createWorld();
  await service.requestRecovery(user.email, 'CODE_RESET');
  assert.match(sent[0].link, /\/reset-code\?token=/);
});

test('requestRecovery: a second request within a minute is ignored', async () => {
  const { service, user, sent } = await createWorld();
  await service.requestRecovery(user.email, 'PASSWORD_RESET');
  await service.requestRecovery(user.email, 'PASSWORD_RESET');
  assert.equal(sent.length, 1);
});

test('requestRecovery: an email delivery failure does not reject or leak', async () => {
  const { user } = await createWorld();
  const failing = new AuthService({ mailer: { sendRecoveryEmail: async () => { throw new Error('smtp down'); } } });
  await assert.doesNotReject(failing.requestRecovery(user.email, 'PASSWORD_RESET'));
  await new Promise((resolve) => setImmediate(resolve));
});

test('resetPassword: a valid token sets the new password, clears the lockout and is single-use', async () => {
  const { service, user, sent } = await createWorld({ failedLogins: 3, lockedUntil: new Date(Date.now() + 600000) });
  await service.requestRecovery(user.email, 'PASSWORD_RESET');
  const token = tokenFromLink(sent[0].link);

  await service.resetPassword({ token, newPassword: 'brand-new-password' });
  assert.equal(await bcrypt.compare('brand-new-password', user.passwordHash), true);
  assert.equal(await bcrypt.compare(OLD_PASSWORD, user.passwordHash), false);
  assert.equal(user.failedLogins, 0);
  assert.equal(user.lockedUntil, null);

  await assert.rejects(service.resetPassword({ token, newPassword: 'another-password' }), { statusCode: 400 });
  assert.equal(await bcrypt.compare('brand-new-password', user.passwordHash), true);
});

test('resetPassword: unknown and expired tokens are rejected with the same error', async () => {
  const { service, user, tokens, sent } = await createWorld();
  await assert.rejects(service.resetPassword({ token: 'b'.repeat(64), newPassword: 'brand-new-password' }), { statusCode: 400 });

  await service.requestRecovery(user.email, 'PASSWORD_RESET');
  tokens[0].expiresAt = new Date(Date.now() - 1000);
  await assert.rejects(
    service.resetPassword({ token: tokenFromLink(sent[0].link), newPassword: 'brand-new-password' }),
    { message: 'This link is invalid or has expired. Request a new one.', statusCode: 400 },
  );
  assert.equal(await bcrypt.compare(OLD_PASSWORD, user.passwordHash), true);
});

test('resetPassword: a code-recovery token cannot reset the password', async () => {
  const { service, user, sent } = await createWorld();
  await service.requestRecovery(user.email, 'CODE_RESET');
  await assert.rejects(
    service.resetPassword({ token: tokenFromLink(sent[0].link), newPassword: 'brand-new-password' }),
    { statusCode: 400 },
  );
  assert.equal(await bcrypt.compare(OLD_PASSWORD, user.passwordHash), true);
});

test('resetPassword: two simultaneous uses of one token succeed only once', async () => {
  const { service, user, sent } = await createWorld();
  await service.requestRecovery(user.email, 'PASSWORD_RESET');
  const token = tokenFromLink(sent[0].link);
  const outcomes = await Promise.allSettled([
    service.resetPassword({ token, newPassword: 'first-new-password' }),
    service.resetPassword({ token, newPassword: 'second-new-password' }),
  ]);
  assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter((o) => o.status === 'rejected').length, 1);
});

test('resetCode: the wrong password is rejected, counted as a failed login, and keeps the old code', async () => {
  const { service, user, failedLogins, sent, generatedCode } = await createWorld();
  await service.requestRecovery(user.email, 'CODE_RESET');
  const token = tokenFromLink(sent[0].link);
  const before = user.loginCodeHash;

  await assert.rejects(service.resetCode({ token, password: 'wrong-password' }), { message: 'Incorrect password.', statusCode: 400 });
  assert.deepEqual(failedLogins, [user.id]);
  assert.equal(user.loginCodeHash, before);
  assert.equal(await bcrypt.compare(generatedCode, user.loginCodeHash), true);
});

test('resetCode: the right password issues a new code for the same role and replaces the old one', async () => {
  const { service, user, sent, generatedCode } = await createWorld();
  await service.requestRecovery(user.email, 'CODE_RESET');
  const token = tokenFromLink(sent[0].link);

  const result = await service.resetCode({ token, password: OLD_PASSWORD });
  assert.match(result.code, /^STU-[2-9A-HJ-NP-Z]{6}$/);
  assert.equal(result.role, 'STUDENT');
  assert.equal(result.email, user.email);
  assert.notEqual(result.code, generatedCode);
  assert.equal(user.loginCodeDigest, service.digestCode(result.code));

  const credentials = { email: user.email, password: OLD_PASSWORD, role: 'STUDENT' };
  const signedIn = await service.login({ ...credentials, generatedCode: result.code });
  assert.equal(signedIn.user.email, user.email);
  await assert.rejects(service.login({ ...credentials, generatedCode }), { message: 'Invalid credentials', statusCode: 401 });
});

test('resetCode: the link works once', async () => {
  const { service, user, sent } = await createWorld();
  await service.requestRecovery(user.email, 'CODE_RESET');
  const token = tokenFromLink(sent[0].link);
  await service.resetCode({ token, password: OLD_PASSWORD });
  await assert.rejects(service.resetCode({ token, password: OLD_PASSWORD }), { statusCode: 400 });
});

test('resetCode: a password-recovery token cannot be used to get a new code', async () => {
  const { service, user, sent } = await createWorld();
  await service.requestRecovery(user.email, 'PASSWORD_RESET');
  await assert.rejects(
    service.resetCode({ token: tokenFromLink(sent[0].link), password: OLD_PASSWORD }),
    { statusCode: 400 },
  );
});

test('resetCode: a locked account gets 429 and the password is not even checked', async () => {
  const { service, user, failedLogins, sent } = await createWorld();
  await service.requestRecovery(user.email, 'CODE_RESET');
  user.lockedUntil = new Date(Date.now() + 600000);
  await assert.rejects(
    service.resetCode({ token: tokenFromLink(sent[0].link), password: OLD_PASSWORD }),
    { statusCode: 429 },
  );
  assert.equal(failedLogins.length, 0);
});

// ---------------------------------------------------------------- mailer
function runMailer(nodeEnv) {
  const script = `
    const Logger = require('./src/core/singletons/Logger');
    const logged = [];
    const logger = Logger.getInstance();
    logger.info = (message, meta) => logged.push({ level: 'info', message, meta });
    logger.warn = (message, meta) => logged.push({ level: 'warn', message, meta });
    require('./src/utils/mailer').sendRecoveryEmail({
      to: 'a@b.edu', name: 'A', purpose: 'PASSWORD_RESET',
      link: 'http://localhost:5173/reset-password?token=SECRET', expiresInMinutes: 30,
    }).then((result) => console.log(JSON.stringify({ result, logged })));
  `;
  const output = execFileSync(process.execPath, ['-e', script], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      PATH: process.env.PATH,
      // Forward module lookup paths (used when dependencies are installed outside the project).
      ...(process.env.NODE_PATH ? { NODE_PATH: process.env.NODE_PATH } : {}),
      NODE_ENV: nodeEnv,
      DATABASE_URL: process.env.DATABASE_URL,
      JWT_SECRET: process.env.JWT_SECRET,
      CLIENT_URL: process.env.CLIENT_URL,
    },
  });
  return JSON.parse(output.toString().trim().split('\n').pop());
}

test('mailer without SMTP (development): nothing is sent and the link is logged so the flow can be tested', () => {
  const { result, logged } = runMailer('development');
  assert.equal(result.delivered, false);
  assert.equal(logged.length, 1);
  assert.equal(logged[0].meta.link, 'http://localhost:5173/reset-password?token=SECRET');
});

test('mailer without SMTP (production): nothing is sent and the link is never logged', () => {
  const { result, logged } = runMailer('production');
  assert.equal(result.delivered, false);
  assert.equal(JSON.stringify(logged).includes('SECRET'), false);
  assert.equal(logged[0].level, 'warn');
});
