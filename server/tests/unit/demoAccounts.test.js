process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';

const test = require('node:test');
const assert = require('node:assert/strict');
const CodeFactory = require('../../src/core/factories/CodeFactory');
const { ROLES } = require('../../src/config/roles');
const demo = require('../../src/config/demoAccounts');

const CODE_PATTERN = /^[A-Z]{3}-[2-9A-HJ-NP-Z]{6}$/;
const unique = (values) => new Set(values).size === values.length;

test('demo accounts have unique keys, emails, school IDs and sign-in codes', () => {
  assert.ok(unique(demo.ALL_ACCOUNTS.map((a) => a.key)), 'keys');
  assert.ok(unique(demo.ALL_ACCOUNTS.map((a) => a.email)), 'emails');
  assert.ok(unique(demo.ALL_ACCOUNTS.map((a) => a.id)), 'institutional IDs');
  assert.ok(unique(demo.ALL_ACCOUNTS.map((a) => a.code)), 'codes');
});

test('every demo sign-in code matches the code format and its role prefix', () => {
  for (const account of demo.ALL_ACCOUNTS) {
    assert.match(account.code, CODE_PATTERN, account.key);
    assert.ok(CodeFactory.hasRolePrefix(account.role, account.code), `${account.key} prefix`);
    assert.equal(CodeFactory.roleFromCode(account.code), account.role, `${account.key} role`);
  }
});

test('demo emails live on the reserved .test domain and fit the column limits', () => {
  for (const account of demo.ALL_ACCOUNTS) {
    assert.ok(account.email.endsWith(`@${demo.DOMAIN}`), account.email);
    assert.ok(account.email.length <= 254);
    assert.ok(account.id.length <= 50);
    assert.ok(account.name.length <= 100);
  }
  assert.equal(demo.DOMAIN.endsWith('.test'), true);
});

test('every role has at least one demo account', () => {
  const present = new Set(demo.ALL_ACCOUNTS.map((a) => a.role));
  for (const role of ROLES) assert.ok(present.has(role), `no demo account for ${role}`);
});

test('students sit in an existing class/section and roll numbers are unique per section', () => {
  const classKeys = new Set(demo.CLASSES.map((c) => c.key));
  const seen = new Set();
  for (const student of demo.STUDENTS) {
    assert.ok(classKeys.has(student.cls), `${student.key} class`);
    assert.ok(demo.SECTIONS.includes(student.section), `${student.key} section`);
    assert.ok(student.phone && student.guardianPhone);
    const slot = `${student.cls}:${student.section}:${student.roll}`;
    assert.ok(!seen.has(slot), `duplicate roll ${slot}`);
    seen.add(slot);
  }
});

test('the quick-login list covers every role, is unique and never offers the pending account', () => {
  const roles = new Set(demo.QUICK_ACCOUNTS.map((a) => a.role));
  for (const role of ROLES) assert.ok(roles.has(role), `quick login misses ${role}`);
  assert.ok(unique(demo.QUICK_ACCOUNTS.map((a) => a.key)));
  for (const quick of demo.QUICK_ACCOUNTS) {
    const account = demo.findAccount(quick.key);
    assert.ok(account, quick.key);
    assert.notEqual(account.status, 'PENDING');
    assert.equal(quick.email, account.email);
    assert.equal(quick.role, account.role);
    assert.ok(quick.blurb.length > 0);
  }
});

test('quick-login entries are frozen and carry no secrets', () => {
  assert.ok(Object.isFrozen(demo.QUICK_ACCOUNTS));
  for (const quick of demo.QUICK_ACCOUNTS) {
    assert.ok(Object.isFrozen(quick));
    assert.deepEqual(Object.keys(quick).sort(), ['blurb', 'email', 'key', 'name', 'role']);
  }
});

test('the pending teacher exists so the approval flow has something to approve', () => {
  const pending = demo.ALL_ACCOUNTS.filter((a) => a.status === 'PENDING');
  assert.equal(pending.length, 1);
  assert.equal(pending[0].role, 'TEACHER');
});
