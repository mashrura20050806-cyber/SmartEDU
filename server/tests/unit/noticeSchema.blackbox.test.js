// Black-box tests for src/validators/notice.schema.js
// Technique: Decision Table (audience rules per scope) + BVA (title length 1..160)
const test = require('node:test');
const assert = require('node:assert/strict');
const { createNoticeSchema, updateNoticeSchema } = require('../../src/validators/notice.schema');

const ID = '123e4567-e89b-42d3-a456-426614174000';
const base = { title: 'Holiday', body: 'School is closed on Friday.' };

// Decision table: which combination of classId / sectionId / studentId is allowed per scope
const audienceTable = [
  // [description, scope, ids, valid?]
  ['SCHOOL with no ids', 'SCHOOL', {}, true],
  ['SCHOOL with a classId', 'SCHOOL', { classId: ID }, false],
  ['CLASS with classId only', 'CLASS', { classId: ID }, true],
  ['CLASS with no classId', 'CLASS', {}, false],
  ['CLASS with classId + sectionId', 'CLASS', { classId: ID, sectionId: ID }, false],
  ['SECTION with classId + sectionId', 'SECTION', { classId: ID, sectionId: ID }, true],
  ['SECTION with sectionId but no classId', 'SECTION', { sectionId: ID }, false],
  ['STUDENT with classId + studentId', 'STUDENT', { classId: ID, studentId: ID }, true],
  ['STUDENT with studentId but no classId', 'STUDENT', { studentId: ID }, false],
  ['STUDENT with classId + studentId + sectionId', 'STUDENT', { classId: ID, studentId: ID, sectionId: ID }, false],
];
for (const [description, scope, ids, shouldBeValid] of audienceTable) {
  test(`createNoticeSchema audience: ${description}`, () => {
    assert.equal(createNoticeSchema.safeParse({ ...base, scope, ...ids }).success, shouldBeValid);
  });
}

test('createNoticeSchema: recipientRoles defaults to an empty list', () => {
  const result = createNoticeSchema.safeParse({ ...base, scope: 'SCHOOL' });
  assert.deepEqual(result.data.recipientRoles, []);
});

test('createNoticeSchema: rejects an unknown recipient role', () => {
  const result = createNoticeSchema.safeParse({ ...base, scope: 'SCHOOL', recipientRoles: ['JANITOR'] });
  assert.equal(result.success, false);
});

test('createNoticeSchema: rejects an unknown scope', () => {
  assert.equal(createNoticeSchema.safeParse({ ...base, scope: 'GALAXY' }).success, false);
});

// BVA: title 1..160
const titleCases = [
  ['title length 0   (Min-)', 0, false],
  ['title length 1   (Min)', 1, true],
  ['title length 160 (Max)', 160, true],
  ['title length 161 (Max+)', 161, false],
];
for (const [description, length, shouldBeValid] of titleCases) {
  test(`createNoticeSchema: ${description}`, () => {
    const result = createNoticeSchema.safeParse({ ...base, title: 'a'.repeat(length), scope: 'SCHOOL' });
    assert.equal(result.success, shouldBeValid);
  });
}

test('updateNoticeSchema: rejects an empty update', () => {
  assert.equal(updateNoticeSchema.safeParse({}).success, false);
});

test('updateNoticeSchema: accepts a title-only update', () => {
  assert.equal(updateNoticeSchema.safeParse({ title: 'New title' }).success, true);
});
