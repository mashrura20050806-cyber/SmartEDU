/** Unit tests for marks.service: exam lists by role, exam management, deleting marks and saving a whole sheet. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeDb, ID, USERS } = require('./support/autoFake');

const fake = installFakeDb();
const marks = require('../../src/services/marks.service');

const last = (key) => fake.calls.filter((call) => call.key === key).at(-1);
const examRow = (extra = {}) => async () => ({
  id: ID.examId, classId: ID.classId, subjectId: ID.subjectId, maxMarks: 20, examDate: new Date('2020-01-01'), createdById: ID.teacher, _count: { marks: 0 }, ...extra,
});
const assigned = (rows) => fake.on('teacherAssignment.findMany', async () => rows);

test('listExams: a student sees their class\'s exams, or nothing without a section', async () => {
  fake.on('user.findUnique', async () => ({ section: null }));
  assert.deepEqual(await marks.listExams(USERS.STUDENT), []);
  fake.on('user.findUnique', async () => ({ section: { classId: ID.classId } }));
  fake.reset();
  await marks.listExams(USERS.STUDENT);
  assert.deepEqual(last('exam.findMany').args.where, { classId: ID.classId });
});
test('listExams: leadership sees all; a teacher sees assigned classes/subjects; a class teacher also their own sections', async () => {
  fake.reset();
  await marks.listExams(USERS.ADMIN);
  assert.deepEqual(last('exam.findMany').args.where, {});
  assigned([{ classId: ID.classId, subjectId: ID.subjectId }, { classId: ID.classId, subjectId: null }]);
  fake.on('section.findMany', async () => [{ classId: ID.otherSectionId }]);
  await marks.listExams(USERS.TEACHER);
  assert.deepEqual(last('exam.findMany').args.where.OR, [{ classId: ID.classId, subjectId: ID.subjectId }, { classId: ID.classId }]);
  await marks.listExams(USERS.CLASS_TEACHER);
  assert.equal(last('exam.findMany').args.where.OR.length, 3);
});

test('getExamMarks: unknown exam is 404; a student may only open exams of their own class', async () => {
  fake.on('exam.findUnique', async () => null);
  await assert.rejects(marks.getExamMarks(ID.examId, USERS.ADMIN), (e) => e.statusCode === 404);
  fake.on('exam.findUnique', examRow());
  fake.on('user.findUnique', async () => ({ sectionId: ID.sectionId, section: { classId: ID.anyId } }));
  await assert.rejects(marks.getExamMarks(ID.examId, USERS.STUDENT), (e) => e.statusCode === 404);
});
test('getExamMarks: a teacher without an assignment is refused, an assistant is refused, an assigned teacher gets the sheet', async () => {
  fake.on('exam.findUnique', examRow());
  assigned([]);
  await assert.rejects(marks.getExamMarks(ID.examId, USERS.TEACHER), (e) => e.statusCode === 403);
  await assert.rejects(marks.getExamMarks(ID.examId, USERS.ASSISTANT), (e) => e.statusCode === 403);
  assigned([{ sectionId: ID.sectionId }]);
  fake.on('user.findMany', async () => [{ id: ID.student, name: 'Sam', rollNumber: '1' }]);
  fake.on('mark.findMany', async () => []);
  const sheet = await marks.getExamMarks(ID.examId, USERS.TEACHER);
  assert.ok(sheet);
});

test('updateExam: the maximum cannot drop below a score already recorded', async () => {
  fake.on('exam.findUnique', examRow({ _count: { marks: 3 } }));
  fake.on('mark.aggregate', async () => ({ _max: { score: 18 } }));
  await assert.rejects(marks.updateExam(ID.examId, { maxMarks: 10 }, USERS.ADMIN), (e) => e.statusCode === 400 && /18/.test(e.message));
  const updated = await marks.updateExam(ID.examId, { maxMarks: 25, title: 'Renamed', examDate: '2026-01-05' }, USERS.ADMIN);
  assert.equal(updated.title, 'Renamed');
  assert.equal(updated.maxMarks, 25);
  assert.ok(updated.examDate instanceof Date);
});
test('updateExam / deleteExam / deleteMark: unknown ids are 404 and unassigned teachers are 403', async () => {
  fake.on('exam.findUnique', async () => null);
  await assert.rejects(marks.updateExam(ID.examId, {}, USERS.ADMIN), (e) => e.statusCode === 404);
  await assert.rejects(marks.deleteExam(ID.examId, USERS.ADMIN), (e) => e.statusCode === 404);
  fake.on('mark.findUnique', async () => null);
  await assert.rejects(marks.deleteMark(ID.markId, USERS.ADMIN), (e) => e.statusCode === 404);
  fake.on('exam.findUnique', examRow());
  assigned([]);
  await assert.rejects(marks.updateExam(ID.examId, {}, USERS.TEACHER), (e) => e.statusCode === 403);
});
test('deleteExam: an empty exam can be removed by its manager; one with marks needs modify access', async () => {
  fake.on('exam.findUnique', examRow());
  assert.deepEqual(await marks.deleteExam(ID.examId, USERS.ADMIN), { id: ID.examId, marksRemoved: 0 });
  fake.on('exam.findUnique', examRow({ _count: { marks: 4 } }));
  assigned([{ sectionId: null }]);
  fake.on('permission.findUnique', async () => ({ canModify: false }));
  await assert.rejects(marks.deleteExam(ID.examId, USERS.TEACHER), (e) => e.statusCode === 403 && /already has marks/.test(e.message));
  fake.on('permission.findUnique', async () => ({ canModify: true }));
  assert.equal((await marks.deleteExam(ID.examId, USERS.TEACHER)).marksRemoved, 4);
  assert.equal((await marks.deleteExam(ID.examId, USERS.ADMIN)).marksRemoved, 4, 'admin always has modify access');
});
test('deleteMark: only inside the teacher\'s assigned sections', async () => {
  fake.on('mark.findUnique', async () => ({ id: ID.markId, exam: { classId: ID.classId, subjectId: ID.subjectId }, student: { sectionId: ID.otherSectionId } }));
  assigned([{ sectionId: ID.sectionId }]);
  await assert.rejects(marks.deleteMark(ID.markId, USERS.TEACHER), (e) => e.statusCode === 403 && /outside your assigned/.test(e.message));
  assigned([{ sectionId: null }]);
  assert.deepEqual(await marks.deleteMark(ID.markId, USERS.TEACHER), { id: ID.markId });
  assert.deepEqual(await marks.deleteMark(ID.markId, USERS.ADMIN), { id: ID.markId });
});

test('saveExamMarks: no future exams, no scores over the maximum, only active students of the class, only assigned sections', async () => {
  fake.on('exam.findUnique', examRow({ examDate: new Date(Date.now() + 86400000) }));
  await assert.rejects(marks.saveExamMarks(ID.examId, { marks: [{ studentId: ID.student, score: 5 }] }, USERS.ADMIN), /before the exam has taken place/);
  fake.on('exam.findUnique', examRow());
  assert.deepEqual(await marks.saveExamMarks(ID.examId, { marks: [{ studentId: ID.student, score: null }] }, USERS.ADMIN), { saved: 0 });
  await assert.rejects(marks.saveExamMarks(ID.examId, { marks: [{ studentId: ID.student, score: 21 }] }, USERS.ADMIN), /cannot exceed the exam maximum of 20/);
  fake.on('user.findMany', async () => []);
  await assert.rejects(marks.saveExamMarks(ID.examId, { marks: [{ studentId: ID.student, score: 5 }] }, USERS.ADMIN), /active student in this exam class/);
  fake.on('user.findMany', async () => [{ id: ID.student, sectionId: ID.otherSectionId }]);
  assigned([{ sectionId: ID.sectionId }]);
  await assert.rejects(marks.saveExamMarks(ID.examId, { marks: [{ studentId: ID.student, score: 5 }] }, USERS.TEACHER), (e) => e.statusCode === 403);
});
test('saveExamMarks: saves each filled row once (blank rows skipped) and reports how many', async () => {
  fake.on('exam.findUnique', examRow());
  fake.on('user.findMany', async () => [{ id: ID.student, sectionId: ID.sectionId }]);
  fake.reset();
  const result = await marks.saveExamMarks(ID.examId, { marks: [{ studentId: ID.student, score: 17, comment: 'Good' }, { studentId: ID.anyId, score: null }] }, USERS.ADMIN);
  assert.deepEqual(result, { saved: 1 });
  const upsert = last('mark.upsert').args;
  assert.deepEqual(upsert.where, { examId_studentId: { examId: ID.examId, studentId: ID.student } });
  assert.equal(upsert.create.comment, 'Good');
});

test('subject summaries, performance maps and struggling-student lists are well-formed on an empty school', async () => {
  assert.ok(await marks.getMySubjectSummary(USERS.STUDENT));
  assert.ok(await marks.getSchoolSubjectSummary(USERS.ADMIN, {}));
  assert.equal((await marks.getPerformanceForStudents([])).size, 0);
  assert.ok(await marks.getPerformanceForStudents([ID.student]));
  assert.ok(await marks.getStrugglingStudents(USERS.ADMIN, {}));
  await assert.rejects(marks.getStrugglingStudents(USERS.ASSISTANT, {}), (e) => e.statusCode === 403, 'assistants may not see the struggling-student list');
});
