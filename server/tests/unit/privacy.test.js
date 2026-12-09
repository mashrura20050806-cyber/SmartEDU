// Contact-detail privacy rules and role detection from sign-in codes. No database needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const CodeFactory = require('../../src/core/factories/CodeFactory');
const { canSeeContact, redactContact, outranks } = require('../../src/utils/privacy');

const person = (id, role) => ({ id, role, name: id, email: `${id}@x.edu`, phone: '0170000000', guardianPhone: '018', institutionalId: `ID-${id}` });
const student1 = person('s1', 'STUDENT');
const student2 = person('s2', 'STUDENT');
const teacher = person('t1', 'TEACHER');
const principal = person('p1', 'PRINCIPAL');
const admin = person('a1', 'ADMIN');

test('a student keeps their own details', () => {
  assert.equal(canSeeContact(student1, student1), true);
  assert.equal(redactContact(student1, student1).email, 's1@x.edu');
});

test('a student cannot see a classmate, teacher or principal contact details', () => {
  for (const other of [student2, teacher, principal, admin]) {
    const shown = redactContact(student1, other);
    assert.equal(shown.name, other.name);
    for (const field of ['email', 'phone', 'guardianPhone', 'institutionalId']) {
      assert.equal(Object.hasOwn(shown, field), false, `${other.role} ${field} leaked to a student`);
    }
  }
});

test('staff see people at or below their rank, not above', () => {
  assert.equal(canSeeContact(teacher, student1), true);
  assert.equal(canSeeContact(teacher, person('t2', 'CLASS_TEACHER')), true);
  assert.equal(canSeeContact(teacher, principal), false);
  assert.equal(canSeeContact(teacher, admin), false);
  assert.equal(canSeeContact(principal, teacher), true);
  assert.equal(canSeeContact(principal, admin), false);
  assert.equal(canSeeContact(admin, principal), true);
  assert.equal(canSeeContact(person('as', 'ASSISTANT'), teacher), false);
});

test('redactContact does not modify the original object', () => {
  redactContact(student1, teacher);
  assert.equal(teacher.email, 't1@x.edu');
});

test('outranks: nobody can act on a role above their own', () => {
  assert.equal(outranks('ADMIN', 'PRINCIPAL'), true);
  assert.equal(outranks('PRINCIPAL', 'ADMIN'), false);
  assert.equal(outranks('TEACHER', 'STUDENT'), true);
  assert.equal(outranks('STUDENT', 'TEACHER'), false);
});

test('CodeFactory.roleFromCode reads the role from the code prefix', () => {
  assert.equal(CodeFactory.roleFromCode('ADM-7K3Q9X'), 'ADMIN');
  assert.equal(CodeFactory.roleFromCode('PRI-7K3Q9X'), 'PRINCIPAL');
  assert.equal(CodeFactory.roleFromCode('TCH-DEMA22'), 'TEACHER');
  assert.equal(CodeFactory.roleFromCode('CLT-DEMA22'), 'CLASS_TEACHER');
  assert.equal(CodeFactory.roleFromCode('AST-DEMA22'), 'ASSISTANT');
  assert.equal(CodeFactory.roleFromCode('STU-DEMA22'), 'STUDENT');
  assert.equal(CodeFactory.roleFromCode('XYZ-DEMA22'), null);
  assert.equal(CodeFactory.roleFromCode(undefined), null);
});
