process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';
process.env.CLIENT_URL ||= 'http://localhost:5173';

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const CodeFactory = require('../../src/core/factories/CodeFactory');
const UserRepository = require('../../src/repositories/user.repository');
const AuthService = require('../../src/services/auth.service');

function createService(user) {
  const updates = [];
  UserRepository.prototype.findByEmail = async () => user;
  UserRepository.prototype.findById = async (id) => (user && user.id === id ? user : null);
  UserRepository.prototype.recordFailedLogin = async (id, maxAttempts, lockoutMs) => {
    if (user.lockedUntil && user.lockedUntil > new Date()) return;
    user.failedLogins += 1;
    if (user.failedLogins >= maxAttempts) {
      user.failedLogins = 0;
      user.lockedUntil = new Date(Date.now() + lockoutMs);
    }
    updates.push({ id, failedLogins: user.failedLogins, lockedUntil: user.lockedUntil });
  };
  UserRepository.prototype.updateLoginState = async (_id, failedLogins, lockedUntil) => {
    Object.assign(user, { failedLogins, lockedUntil });
  };
  UserRepository.prototype.updatePassword = async (_id, passwordHash) => {
    Object.assign(user, { passwordHash, failedLogins: 0, lockedUntil: null });
  };
  return { service: new AuthService(), updates };
}

async function createActiveStudent() {
  const generatedCode = CodeFactory.create('STUDENT').generate();
  return {
    user: {
      id: 'test-user-id',
      name: 'Test Student',
      email: 'student@example.edu',
      institutionalId: 'STU-001',
      phone: '5551234567',
      role: 'STUDENT',
      status: 'ACTIVE',
      passwordHash: await bcrypt.hash('correct-password', 4),
      loginCodeHash: await bcrypt.hash(generatedCode, 4),
      failedLogins: 0,
      lockedUntil: null,
    },
    generatedCode,
  };
}

test('login returns a safe user when all credentials match', async () => {
  const { user, generatedCode } = await createActiveStudent();
  const { service } = createService(user);

  const result = await service.login({
    email: user.email,
    password: 'correct-password',
    role: 'STUDENT',
    generatedCode,
    phone: user.phone,
  });

  assert.deepEqual(result.user, {
    id: user.id,
    name: user.name,
    email: user.email,
    institutionalId: user.institutionalId,
    role: user.role,
    status: user.status,
  });
  assert.equal('passwordHash' in result.user, false);
  assert.equal('loginCodeHash' in result.user, false);
});

test('wrong password, role, and code use the same generic login error', async () => {
  const { user, generatedCode } = await createActiveStudent();
  const { service } = createService(user);
  const base = { email: user.email, password: 'correct-password', role: 'STUDENT', generatedCode };

  for (const invalid of [
    { ...base, password: 'wrong-password' },
    { ...base, role: 'TEACHER' },
    { ...base, generatedCode: 'ADM-7K3Q9X' },
    { ...base, phone: '5559999999' },
  ]) {
    await assert.rejects(service.login(invalid), { message: 'Invalid credentials', statusCode: 401 });
  }
});

test('valid credentials for a pending account require administrator approval', async () => {
  const { user } = await createActiveStudent();
  user.role = 'PRINCIPAL';
  user.status = 'PENDING';
  const generatedCode = CodeFactory.create('PRINCIPAL').generate();
  user.loginCodeHash = await bcrypt.hash(generatedCode, 4);
  const { service, updates } = createService(user);

  await assert.rejects(
    service.login({
      email: user.email,
      password: 'correct-password',
      role: 'PRINCIPAL',
      generatedCode,
    }),
    {
      message: 'Your account is waiting for administrator approval. Contact your school administrator.',
      statusCode: 403,
    },
  );
  assert.equal(updates.length, 0);
});

test('five failed logins lock an account for the configured lockout period', async () => {
  const { user, generatedCode } = await createActiveStudent();
  const { service, updates } = createService(user);
  const credentials = {
    email: user.email,
    password: 'wrong-password',
    role: 'STUDENT',
    generatedCode,
  };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    await assert.rejects(service.login(credentials), { message: 'Invalid credentials', statusCode: 401 });
  }

  assert.equal(updates.length, 5);
  assert.equal(user.failedLogins, 0);
  assert.ok(user.lockedUntil instanceof Date);
  // The lockout length comes from LOGIN_LOCKOUT_SECONDS in the server configuration.
  const { env } = require('../../src/config/env');
  assert.ok(user.lockedUntil.getTime() - Date.now() > (env.LOGIN_LOCKOUT_SECONDS - 5) * 1000);
  await assert.rejects(service.login(credentials), { message: 'Invalid credentials', statusCode: 401 });
  assert.equal(updates.length, 5);
});

// ---------- forgot password: one-time link sent by email ----------
function createRecoveryService(user) {
  const created = [];
  const sent = [];
  const resets = [];
  const repo = UserRepository.prototype;
  repo.findByEmail = async () => user;
  repo.hasRecentRecoveryToken = async () => false;
  repo.deleteStaleRecoveryTokens = async () => {};
  repo.createRecoveryToken = async (data) => { created.push(data); };
  repo.findValidRecoveryToken = async () => null;
  repo.resetPasswordWithToken = async (data) => { resets.push(data); };
  const service = new AuthService({ mailer: { sendRecoveryEmail: async (mail) => { sent.push(mail); } } });
  return { service, created, sent, resets };
}

test('requestRecovery stores only a digest of the one-time token and emails the link', async () => {
  const { user } = await createActiveStudent();
  const { service, created, sent } = createRecoveryService(user);

  await service.requestRecovery(user.email, 'PASSWORD_RESET', { baseUrl: 'http://localhost:5173' });
  await new Promise((resolve) => setImmediate(resolve)); // the email is sent without being awaited

  assert.equal(created.length, 1);
  assert.equal(created[0].userId, user.id);
  assert.equal(created[0].purpose, 'PASSWORD_RESET');
  assert.match(created[0].tokenDigest, /^[0-9a-f]{64}$/);
  assert.ok(created[0].expiresAt.getTime() > Date.now());

  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, user.email);
  const token = new URL(sent[0].link).searchParams.get('token');
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.notEqual(created[0].tokenDigest, token); // the raw token is never stored
  assert.equal(created[0].tokenDigest, service.digestRecoveryToken(token));
});

test('requestRecovery gives the same silent answer for unknown or inactive accounts and creates nothing', async () => {
  const { user } = await createActiveStudent();
  const { service, created, sent } = createRecoveryService(null);
  await service.requestRecovery('nobody@example.edu', 'PASSWORD_RESET');

  user.status = 'INACTIVE';
  const inactive = createRecoveryService(user);
  await inactive.service.requestRecovery(user.email, 'PASSWORD_RESET');

  assert.equal(created.length, 0);
  assert.equal(sent.length, 0);
  assert.equal(inactive.created.length, 0);
  assert.equal(inactive.sent.length, 0);
});

test('resetPassword hashes the new password and consumes the token through the repository', async () => {
  const { user } = await createActiveStudent();
  const { service, resets } = createRecoveryService(user);
  const repo = UserRepository.prototype;
  const token = 'a'.repeat(64);
  repo.findValidRecoveryToken = async (digest, purpose) => {
    assert.equal(digest, service.digestRecoveryToken(token));
    assert.equal(purpose, 'PASSWORD_RESET');
    return { id: 'tok1', userId: user.id, user };
  };

  await service.resetPassword({ token, newPassword: 'new-secure-password' });

  assert.equal(resets.length, 1);
  assert.equal(resets[0].tokenId, 'tok1');
  assert.equal(resets[0].userId, user.id);
  assert.notEqual(resets[0].passwordHash, 'new-secure-password');
  assert.equal(await bcrypt.compare('new-secure-password', resets[0].passwordHash), true);
});

test('resetPassword rejects an unknown or expired token and an inactive account (400)', async () => {
  const { user } = await createActiveStudent();
  const { service, resets } = createRecoveryService(user);
  const token = 'b'.repeat(64);

  // no matching, unexpired token
  await assert.rejects(service.resetPassword({ token, newPassword: 'new-secure-password' }), { statusCode: 400 });

  // token exists but the account is no longer active
  UserRepository.prototype.findValidRecoveryToken = async () => ({ id: 'tok1', userId: user.id, user: { ...user, status: 'INACTIVE' } });
  await assert.rejects(service.resetPassword({ token, newPassword: 'new-secure-password' }), { statusCode: 400 });

  assert.equal(resets.length, 0);
});