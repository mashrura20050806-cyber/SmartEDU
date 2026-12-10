const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_PERMISSIONS } = require('../../src/config/defaultPermissions');
const { MODULES } = require('../../src/config/modules');

const ROLES = ['ADMIN', 'PRINCIPAL', 'TEACHER', 'CLASS_TEACHER', 'ASSISTANT', 'STUDENT'];

test('every module has a default for every role, and every default names a real module', () => {
  assert.deepEqual(Object.keys(DEFAULT_PERMISSIONS).sort(), [...MODULES].sort());
  for (const module of MODULES) {
    assert.deepEqual(Object.keys(DEFAULT_PERMISSIONS[module]).sort(), [...ROLES].sort(), module);
  }
});

test('both archives\' modules are present: timetable, leave, the auth centre and the audit trail', () => {
  for (const module of ['TIMETABLE', 'LEAVE', 'AUTH', 'AUDIT', 'NOTIFICATIONS', 'ATTENDANCE', 'AI']) {
    assert.ok(MODULES.includes(module), module);
  }
});

test('permission letters are only V, W, M, and write or modify always imply view', () => {
  for (const module of MODULES) {
    for (const role of ROLES) {
      const letters = DEFAULT_PERMISSIONS[module][role];
      assert.match(letters, /^[VWM]*$/, `${module}/${role}`);
      assert.equal(new Set(letters).size, letters.length, `${module}/${role} repeats a letter`);
      if (letters.includes('W') || letters.includes('M')) assert.ok(letters.includes('V'), `${module}/${role}: W/M without V`);
    }
  }
});

test('the administrator is never given less than any other role, and nobody can write the audit trail', () => {
  for (const module of MODULES) {
    const admin = DEFAULT_PERMISSIONS[module].ADMIN;
    for (const role of ROLES) {
      for (const letter of DEFAULT_PERMISSIONS[module][role]) assert.ok(admin.includes(letter), `${module}: ${role} has ${letter} but ADMIN does not`);
    }
  }
  for (const role of ROLES) assert.ok(!/[WM]/.test(DEFAULT_PERMISSIONS.AUDIT[role]), `${role} must not write the audit log`);
});

test('a student\'s only "modify" right is dismissing their own notifications; they can grade or delete nothing else', () => {
  const withModify = MODULES.filter((module) => DEFAULT_PERMISSIONS[module].STUDENT.includes('M'));
  assert.deepEqual(withModify, ['NOTIFICATIONS']);
});

test('the audit trail and role management are closed to students, teachers and assistants', () => {
  for (const role of ['STUDENT', 'TEACHER', 'CLASS_TEACHER', 'ASSISTANT']) {
    assert.equal(DEFAULT_PERMISSIONS.AUDIT[role], '', `AUDIT/${role}`);
  }
  for (const role of ROLES.filter((r) => r !== 'ADMIN')) assert.ok(!/[WM]/.test(DEFAULT_PERMISSIONS.RBAC[role]), `RBAC/${role}`);
});

test('students can see their marks, files and notices but cannot enter marks or post notices', () => {
  assert.ok(DEFAULT_PERMISSIONS.MARKS.STUDENT.includes('V'));
  assert.ok(!DEFAULT_PERMISSIONS.MARKS.STUDENT.includes('W'));
  assert.ok(!DEFAULT_PERMISSIONS.NOTICE.STUDENT.includes('W'));
  assert.ok(!DEFAULT_PERMISSIONS.FILES.STUDENT.includes('W'));
});
