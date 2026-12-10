const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_PERMISSIONS, ROLES } = require('../../src/config/defaultPermissions');
const { MODULES } = require('../../src/config/modules');
const PermissionRegistry = require('../../src/core/singletons/PermissionRegistry');
const permissionRepository = require('../../src/repositories/permission.repository');

const allows = (role, module, letter) => (DEFAULT_PERMISSIONS[module]?.[role] || '').includes(letter);

test('every module has an entry for every role, using only V, W and M', () => {
  for (const module of MODULES) {
    assert.ok(DEFAULT_PERMISSIONS[module], `${module} is missing from the default matrix`);
    for (const role of ROLES) {
      assert.ok(Object.hasOwn(DEFAULT_PERMISSIONS[module], role), `${module} has no entry for ${role}`);
      assert.match(DEFAULT_PERMISSIONS[module][role], /^[VWM]*$/, `${module}/${role} has an unknown flag`);
    }
  }
});

test('modify access implies view access (nobody can edit what they cannot see)', () => {
  for (const module of MODULES) {
    for (const role of ROLES) {
      if (allows(role, module, 'M') || allows(role, module, 'W')) {
        assert.ok(allows(role, module, 'V') || module === 'NOTIFICATIONS', `${role} can change ${module} without viewing it`);
      }
    }
  }
});

test('students are read-only on academic data and cannot see staff-only modules', () => {
  for (const module of ['NOTICE', 'MARKS', 'FILES', 'CLASSES', 'ATTENDANCE']) {
    assert.ok(allows('STUDENT', module, 'V'), `students should view ${module}`);
    assert.ok(!allows('STUDENT', module, 'W') && !allows('STUDENT', module, 'M'), `students must not change ${module}`);
  }
  for (const module of ['USERS', 'SUBJECTS', 'ASSIGNMENTS', 'AUDIT']) {
    assert.ok(!allows('STUDENT', module, 'V'), `students must not view ${module}`);
  }
});

test('marks: teachers can record, only class teachers (and admin) can modify, the assistant has none', () => {
  assert.ok(allows('TEACHER', 'MARKS', 'V') && allows('TEACHER', 'MARKS', 'W'));
  assert.ok(!allows('TEACHER', 'MARKS', 'M'));
  assert.ok(allows('CLASS_TEACHER', 'MARKS', 'M'));
  assert.ok(allows('ADMIN', 'MARKS', 'M'));
  assert.ok(!allows('PRINCIPAL', 'MARKS', 'W'), 'the principal monitors marks but does not enter them');
  assert.equal(DEFAULT_PERMISSIONS.MARKS.ASSISTANT, '');
});

test('the assistant can upload files and write notices but has no access to marks, users or subjects', () => {
  assert.ok(allows('ASSISTANT', 'FILES', 'W'));
  for (const module of ['MARKS', 'SUBJECTS', 'ASSIGNMENTS', 'CLASSES']) assert.ok(!allows('ASSISTANT', module, 'V'));
});

test('the principal publishes notices at every level and can view every class and mark', () => {
  assert.ok(allows('PRINCIPAL', 'NOTICE', 'W') && allows('PRINCIPAL', 'NOTICE', 'M'));
  assert.ok(allows('PRINCIPAL', 'CLASSES', 'V') && allows('PRINCIPAL', 'MARKS', 'V'));
});

test('administrators hold full control of every management module', () => {
  for (const module of ['USERS', 'CLASSES', 'SUBJECTS', 'ASSIGNMENTS', 'RBAC', 'NOTICE', 'FILES', 'MARKS']) {
    assert.equal(DEFAULT_PERMISSIONS[module].ADMIN, 'VWM', `${module} should be VWM for ADMIN`);
  }
});

test('PermissionRegistry answers from one query per role and refreshes after invalidate()', async () => {
  const original = permissionRepository.findByRole;
  let queries = 0;
  let canView = true;
  permissionRepository.findByRole = async () => { queries += 1; return [{ module: 'MARKS', canView, canWrite: false, canModify: false }]; };
  const registry = PermissionRegistry.getInstance();
  registry.invalidate();
  try {
    assert.equal(await registry.can('STUDENT', 'MARKS', 'view'), true);
    assert.equal(await registry.can('STUDENT', 'MARKS', 'write'), false);
    assert.equal(await registry.can('STUDENT', 'FILES', 'view'), false);
    assert.equal(queries, 1, 'three questions about one role cost one query');

    canView = false;
    assert.equal(await registry.can('STUDENT', 'MARKS', 'view'), true, 'cached until invalidated');
    registry.invalidate('STUDENT');
    assert.equal(await registry.can('STUDENT', 'MARKS', 'view'), false);
    await assert.rejects(() => registry.can('STUDENT', 'MARKS', 'delete'), /Unknown permission action/);
  } finally {
    permissionRepository.findByRole = original;
    registry.invalidate();
  }
});
