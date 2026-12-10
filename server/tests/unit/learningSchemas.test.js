const test = require('node:test');
const assert = require('node:assert/strict');
const { createNoticeSchema, updateNoticeSchema } = require('../../src/validators/notice.schema');
const {
  createExamSchema,
  createMarkSchema,
  updateMarkSchema,
} = require('../../src/validators/marks.schema');

const classId = '35326fba-0790-4a79-93d6-8ce121315095';
const studentId = '8fa223ac-0db2-4b17-a72c-b98873a66f3f';
const sectionId = 'e0411e7c-cb03-4817-9974-80d83d2225f7';
const subjectId = '512f871f-9815-41e3-8356-16ee765875ef';

test('validates scoped notices and rejects incomplete audience data', () => {
  assert.equal(createNoticeSchema.safeParse({
    title: 'School closure',
    body: 'The school will be closed tomorrow.',
    scope: 'SCHOOL',
  }).success, true);
  assert.equal(createNoticeSchema.safeParse({
    title: 'Section update',
    body: 'Bring your books.',
    scope: 'SECTION',
    classId,
    sectionId,
  }).success, true);
  assert.equal(createNoticeSchema.safeParse({
    title: 'Bad audience',
    body: 'Incomplete.',
    scope: 'STUDENT',
    classId,
    sectionId,
  }).success, false);
  assert.equal(updateNoticeSchema.safeParse({}).success, false);
});

test('validates exam and mark inputs, including finite non-negative scores', () => {
  assert.equal(createExamSchema.safeParse({
    title: 'Midterm',
    classId,
    subjectId,
    maxMarks: 100,
    examDate: '2026-06-15T09:00:00.000Z',
  }).success, true);
  assert.equal(createExamSchema.safeParse({
    title: 'Midterm',
    classId,
    subjectId,
    maxMarks: Number.POSITIVE_INFINITY,
    examDate: '2026-06-15T09:00:00.000Z',
  }).success, false);
  assert.equal(createMarkSchema.safeParse({ studentId, score: 0 }).success, true);
  assert.equal(createMarkSchema.safeParse({ studentId, score: -1 }).success, false);
  assert.equal(updateMarkSchema.safeParse({}).success, false);
});
