const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { startApp, USERS, signToken } = require('./helpers');

const withVersion = (tokenVersion, extra = {}) => ({
  'user.findUnique': async ({ where }) => ({ ...Object.values(USERS).find((u) => u.id === where.id), tokenVersion, ...extra }),
  'notification.count': async () => 3,
});

async function unreadWith(handlers, request) {
  const app = await startApp(handlers);
  try { return await request(app); } finally { await app.close(); }
}

test('a token issued before a password change (older version) is refused with 401', async () => {
  const response = await unreadWith(withVersion(2), (app) => app.request('GET', '/notifications/unread-count', { token: signToken('STUDENT', { tv: 1 }) }));
  assert.equal(response.status, 401);
  assert.match(response.body.error.message, /session has ended|sign in again/i);
});

test('a token carrying the current version is accepted', async () => {
  const response = await unreadWith(withVersion(2), (app) => app.request('GET', '/notifications/unread-count', { token: signToken('STUDENT', { tv: 2 }) }));
  assert.equal(response.status, 200);
});

test('a token with no version at all only works while the account is still at version 0', async () => {
  const fresh = await unreadWith(withVersion(0), (app) => app.request('GET', '/notifications/unread-count', { as: 'STUDENT' }));
  assert.equal(fresh.status, 200, 'legacy tokens keep working until the first password change');
  const changed = await unreadWith(withVersion(1), (app) => app.request('GET', '/notifications/unread-count', { as: 'STUDENT' }));
  assert.equal(changed.status, 401, 'a legacy token dies once the password has changed');
});

test('a token from the future (higher version than the account) is not trusted either', async () => {
  const response = await unreadWith(withVersion(0), (app) => app.request('GET', '/notifications/unread-count', { token: signToken('STUDENT', { tv: 5 }) }));
  assert.equal(response.status, 401);
});

test('tokens signed with another secret, garbage, or alg:none are rejected', async () => {
  const wrongSecret = jwt.sign({ sub: USERS.ADMIN.id }, 'a-completely-different-secret-value-1234567890');
  const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: USERS.ADMIN.id })).toString('base64url')}.`;
  for (const token of [wrongSecret, 'not-a-jwt', unsigned, '']) {
    const response = await unreadWith(withVersion(0), (app) => app.request('GET', '/notifications/unread-count', { token: token || 'x' }));
    assert.equal(response.status, 401, `token ${String(token).slice(0, 12)}… must be refused`);
  }
});

test('suspended or pending accounts cannot use an otherwise valid token', async () => {
  for (const status of ['PENDING', 'SUSPENDED', 'REJECTED']) {
    const response = await unreadWith(withVersion(0, { status }), (app) => app.request('GET', '/notifications/unread-count', { as: 'STUDENT' }));
    assert.equal(response.status, 401, `${status} must be refused`);
  }
});

test('a deleted account (token for a user that no longer exists) is refused', async () => {
  const response = await unreadWith({ 'user.findUnique': async () => null }, (app) => app.request('GET', '/notifications/unread-count', { as: 'STUDENT' }));
  assert.equal(response.status, 401);
});

test('the version is never exposed to the rest of the request or in API output', async () => {
  const response = await unreadWith({ ...withVersion(7), 'notification.count': async () => 0 }, (app) => app.request('GET', '/auth/me', { token: signToken('STUDENT', { tv: 7 }) }));
  assert.doesNotMatch(JSON.stringify(response.body), /tokenVersion|"tv"/);
});
