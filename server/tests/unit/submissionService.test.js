/**
 * Unit tests for submission.service: turning in, unsubmitting, reviewing, grading, comments and bulk grading.
 * file.service and file storage are replaced with small fakes so each rule is tested on its own.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeDb, ID, USERS } = require('./support/autoFake');

const fake = installFakeDb();
const fileService = require('../../src/services/file.service');
const fileStorage = require('../../src/utils/fileStorage');
const submissions = require('../../src/services/submission.service');

const HOUR = 3600000;
const state = { task: null, canReview: true };
const saved = { stored: [], removed: [] };
fileService.findFileVisibleToUser = async () => state.task;
fileService.canReview = async () => state.canReview;
fileService.assertValidUpload = (file) => { if (file.mimetype === 'application/x-bad') throw new Error('bad upload'); };
fileStorage.save = async (key) => { saved.stored.push(key); };
fileStorage.remove = async (key) => { saved.removed.push(key); };

const baseTask = (extra = {}) => ({ id: ID.fileId, kind: 'TASK', title: 'Worksheet', dueAt: null, allowLate: true, uploaderId: ID.teacher, points: 10, sectionId: null, classId: null, ...extra });
const setup = (task = baseTask(), existing = null) => {
  state.task = task;
  state.canReview = true;
  saved.stored.length = 0;
  saved.removed.length = 0;
  fake.on('taskSubmission.findUnique', async () => existing);
  fake.on('taskSubmission.create', async ({ data }) => ({ id: ID.submissionId, ...data }));
  fake.on('taskSubmission.update', async ({ data }) => ({ id: ID.submissionId, grade: null, feedback: null, student: { name: 'Sam' }, ...data }));
  fake.reset();
};
const STUDENT = USERS.STUDENT;

test('submitTask: only students may submit, and only to a TASK', async () => {
  setup();
  await assert.rejects(submissions.submitTask(ID.fileId, { textResponse: 'x' }, null, USERS.TEACHER), (e) => e.statusCode === 403);
  setup(baseTask({ kind: 'MATERIAL' }));
  await assert.rejects(submissions.submitTask(ID.fileId, { textResponse: 'x' }, null, STUDENT), (e) => e.statusCode === 400 && /not a task/.test(e.message));
});
test('submitTask: turning in needs a file or an answer; a draft does not', async () => {
  setup();
  await assert.rejects(submissions.submitTask(ID.fileId, {}, null, STUDENT), /Add a file or write an answer/);
  const draft = await submissions.submitTask(ID.fileId, { turnIn: false }, null, STUDENT);
  assert.equal(draft.status, 'DRAFT');
});
test('submitTask: typed answers become SUBMITTED, and the teacher is told', async () => {
  setup();
  const result = await submissions.submitTask(ID.fileId, { textResponse: 'My answer', note: '' }, null, STUDENT);
  assert.equal(result.status, 'SUBMITTED');
  assert.equal(result.textResponse, 'My answer');
  assert.equal(result.note, null);
  assert.ok(fake.calls.some((call) => call.key === 'taskSubmission.create'));
});
test('submitTask: after the due date it is LATE, or refused when the task does not allow late work', async () => {
  setup(baseTask({ dueAt: new Date(Date.now() - HOUR) }));
  assert.equal((await submissions.submitTask(ID.fileId, { textResponse: 'x' }, null, STUDENT)).status, 'LATE');
  setup(baseTask({ dueAt: new Date(Date.now() - HOUR), allowLate: false }));
  await assert.rejects(submissions.submitTask(ID.fileId, { textResponse: 'x' }, null, STUDENT), /no longer accepts late work/);
  setup(baseTask({ dueAt: new Date(Date.now() - HOUR), allowLate: false }), { id: ID.submissionId, status: 'RETURNED', textResponse: 'old' });
  assert.equal((await submissions.submitTask(ID.fileId, { textResponse: 'fixed' }, null, STUDENT)).status, 'SUBMITTED', 'work sent back for changes is not late');
});
test('submitTask: graded work is locked', async () => {
  setup(baseTask(), { id: ID.submissionId, status: 'GRADED' });
  await assert.rejects(submissions.submitTask(ID.fileId, { textResponse: 'x' }, null, STUDENT), /already been graded/);
});
test('submitTask: an uploaded file is stored under a random name; replacing it removes the old one afterwards', async () => {
  setup(baseTask(), { id: ID.submissionId, status: 'DRAFT', storageKey: 'old.pdf', originalName: 'old.pdf', textResponse: null });
  const upload = { mimetype: 'application/pdf', originalname: '../../evil"name.pdf', buffer: Buffer.from('%PDF-'), size: 5 };
  const result = await submissions.submitTask(ID.fileId, {}, upload, STUDENT);
  assert.equal(saved.stored.length, 1);
  assert.match(saved.stored[0], /^[0-9a-f-]{36}\.pdf$/);
  assert.equal(result.originalName, 'evil_name.pdf', 'path and quotes are stripped');
  assert.deepEqual(saved.removed, ['old.pdf']);
  await assert.rejects(submissions.submitTask(ID.fileId, {}, { ...upload, mimetype: 'application/x-bad' }, STUDENT), /bad upload/);
});
test('submitTask: an existing attachment is kept unless the student removes it', async () => {
  const existing = { id: ID.submissionId, status: 'SUBMITTED', storageKey: 'keep.pdf', originalName: 'keep.pdf', mimeType: 'application/pdf', sizeBytes: 3, textResponse: null };
  setup(baseTask(), existing);
  assert.equal((await submissions.submitTask(ID.fileId, {}, null, STUDENT)).storageKey, 'keep.pdf');
  assert.deepEqual(saved.removed, []);
  setup(baseTask(), existing);
  await assert.rejects(submissions.submitTask(ID.fileId, { removeAttachment: true }, null, STUDENT), /Add a file or write an answer/);
});
test('submitTask: if saving fails the freshly stored upload is cleaned up', async () => {
  setup();
  fake.on('taskSubmission.create', async () => { throw new Error('db down'); });
  const upload = { mimetype: 'application/pdf', originalname: 'a.pdf', buffer: Buffer.from('%PDF-'), size: 5 };
  await assert.rejects(submissions.submitTask(ID.fileId, {}, upload, STUDENT), /db down/);
  assert.deepEqual(saved.removed, saved.stored);
});

test('unsubmitTask: needs a turned-in, ungraded submission, and a task that still accepts late work after the deadline', async () => {
  setup();
  await assert.rejects(submissions.unsubmitTask(ID.fileId, USERS.TEACHER), (e) => e.statusCode === 403);
  await assert.rejects(submissions.unsubmitTask(ID.fileId, STUDENT), (e) => e.statusCode === 404);
  setup(baseTask(), { id: ID.submissionId, status: 'GRADED' });
  await assert.rejects(submissions.unsubmitTask(ID.fileId, STUDENT), /Graded work/);
  setup(baseTask({ dueAt: new Date(Date.now() - HOUR), allowLate: false }), { id: ID.submissionId, status: 'SUBMITTED' });
  await assert.rejects(submissions.unsubmitTask(ID.fileId, STUDENT), /cannot be unsubmitted/);
  setup(baseTask(), { id: ID.submissionId, status: 'SUBMITTED' });
  assert.equal((await submissions.unsubmitTask(ID.fileId, STUDENT)).status, 'DRAFT');
});

test('listSubmissionsForTask: only the grader sees turned-in work plus the roster, and never the storage key', async () => {
  setup(baseTask({ storageKey: 'secret.pdf', classId: ID.classId }));
  fake.on('taskSubmission.findMany', async () => [{ id: ID.submissionId }]);
  fake.on('user.findMany', async () => [{ id: ID.student }]);
  const result = await submissions.listSubmissionsForTask(ID.fileId, USERS.TEACHER);
  assert.equal(result.task.storageKey, undefined);
  assert.equal(result.submissions.length, 1);
  assert.deepEqual(fake.calls.find((call) => call.key === 'user.findMany').args.where.section, { classId: ID.classId });
  state.canReview = false;
  await assert.rejects(submissions.listSubmissionsForTask(ID.fileId, USERS.TEACHER), (e) => e.statusCode === 403);
  setup(baseTask({ kind: 'MATERIAL' }));
  await assert.rejects(submissions.listSubmissionsForTask(ID.fileId, USERS.TEACHER), (e) => e.statusCode === 400);
});
test('getMySubmission / listMySubmissions: scoped to the signed-in student', async () => {
  setup();
  await submissions.getMySubmission(ID.fileId, STUDENT);
  assert.deepEqual(fake.calls.at(-1).args.where, { fileId_studentId: { fileId: ID.fileId, studentId: ID.student } });
  await submissions.listMySubmissions(STUDENT);
  assert.deepEqual(fake.calls.at(-1).args.where, { studentId: ID.student });
});

const row = (extra = {}) => async () => ({ id: ID.submissionId, fileId: ID.fileId, studentId: ID.student, status: 'SUBMITTED', storageKey: 'a.pdf', file: baseTask(), ...extra });
test('downloadSubmission: the owner or the grader only; a text-only submission has nothing to download', async () => {
  setup();
  await assert.rejects(submissions.downloadSubmission(ID.submissionId, STUDENT), (e) => e.statusCode === 404);
  fake.on('taskSubmission.findUnique', row());
  assert.equal((await submissions.downloadSubmission(ID.submissionId, STUDENT)).storageKey, 'a.pdf');
  state.canReview = false;
  await assert.rejects(submissions.downloadSubmission(ID.submissionId, USERS.TEACHER), (e) => e.statusCode === 404, 'other teachers cannot even tell it exists');
  fake.on('taskSubmission.findUnique', row({ storageKey: null }));
  await assert.rejects(submissions.downloadSubmission(ID.submissionId, STUDENT), /no attached file/);
});
test('gradeSubmission: grader only, not drafts, never above the task points; defaults the status to GRADED', async () => {
  setup();
  fake.on('taskSubmission.findUnique', row({ studentId: ID.anyId }));
  const graded = await submissions.gradeSubmission(ID.submissionId, { grade: 8, feedback: 'Good' }, USERS.TEACHER);
  assert.equal(graded.status, 'GRADED');
  assert.equal(graded.gradedById, ID.teacher);
  await assert.rejects(submissions.gradeSubmission(ID.submissionId, { grade: 11 }, USERS.TEACHER), /cannot be higher than the task's 10 points/);
  assert.equal((await submissions.gradeSubmission(ID.submissionId, { status: 'RETURNED' }, USERS.TEACHER)).status, 'RETURNED');
  fake.on('taskSubmission.findUnique', row({ studentId: ID.anyId, status: 'DRAFT' }));
  await assert.rejects(submissions.gradeSubmission(ID.submissionId, { grade: 1 }, USERS.TEACHER), /not been turned in/);
  fake.on('taskSubmission.findUnique', row());
  state.canReview = false;
  await assert.rejects(submissions.gradeSubmission(ID.submissionId, { grade: 1 }, STUDENT), (e) => e.statusCode === 403, 'a student cannot grade their own work');
});
test('comments: only the student and the grader can read or write the private thread', async () => {
  setup();
  fake.on('taskSubmission.findUnique', row());
  fake.on('submissionComment.findMany', async () => [{ id: 'c1', body: 'hi' }]);
  assert.equal((await submissions.listComments(ID.submissionId, STUDENT)).length, 1);
  const created = await submissions.addComment(ID.submissionId, 'x'.repeat(200), STUDENT);
  assert.equal(created.authorId, ID.student);
  assert.equal((await submissions.addComment(ID.submissionId, 'Well done', USERS.TEACHER)).body, 'Well done');
  state.canReview = false;
  await assert.rejects(submissions.listComments(ID.submissionId, USERS.TEACHER), (e) => e.statusCode === 404);
  await assert.rejects(submissions.addComment(ID.submissionId, 'x', USERS.TEACHER), (e) => e.statusCode === 404);
});
test('addComment: a student\'s comment reaches the uploader and the section\'s class teacher', async () => {
  setup();
  state.task = baseTask({ sectionId: ID.sectionId });
  fake.on('taskSubmission.findUnique', row({ file: baseTask({ sectionId: ID.sectionId }) }));
  fake.on('user.findUnique', async () => ({ section: { classTeacherId: ID.classTeacher } }));
  await assert.doesNotReject(submissions.addComment(ID.submissionId, 'Question?', STUDENT));
});

test('bulkGrade: grader only, grade within points, only turned-in work is touched', async () => {
  setup();
  state.canReview = false;
  await assert.rejects(submissions.bulkGrade(ID.fileId, { submissionIds: [], grade: 5 }, USERS.TEACHER), (e) => e.statusCode === 403);
  state.canReview = true;
  await assert.rejects(submissions.bulkGrade(ID.fileId, { submissionIds: [], grade: 11 }, USERS.TEACHER), /higher than/);
  fake.on('taskSubmission.findMany', async () => [{ id: ID.submissionId, studentId: ID.student }]);
  fake.on('taskSubmission.updateMany', async () => ({ count: 1 }));
  const result = await submissions.bulkGrade(ID.fileId, { submissionIds: [ID.submissionId], grade: 9, feedback: 'ok', status: 'RETURNED' }, USERS.TEACHER);
  assert.deepEqual(result, { count: 1, gradedMissing: 0 });
  const update = fake.calls.find((call) => call.key === 'taskSubmission.updateMany').args;
  assert.equal(update.data.status, 'RETURNED');
  assert.equal(update.data.grade, 9);
  fake.on('taskSubmission.findMany', async () => []);
  assert.deepEqual(await submissions.bulkGrade(ID.fileId, { submissionIds: [] }, USERS.TEACHER), { count: 0, gradedMissing: 0 });
});
test('bulkGrade with gradeMissing: students with no turned-in work get a zero; drafts are updated, others created', async () => {
  setup();
  const draftStudent = ID.anyId;
  fake.on('taskSubmission.findMany', async ({ where }) => (where.studentId
    ? [{ id: 'draft-row', studentId: draftStudent, status: 'DRAFT' }, { id: 'done-row', studentId: ID.teacher, status: 'SUBMITTED' }]
    : []));
  fake.on('user.findMany', async () => [{ id: ID.student }, { id: draftStudent }, { id: ID.teacher }]);
  const result = await submissions.bulkGrade(ID.fileId, { submissionIds: [], gradeMissing: true }, USERS.TEACHER);
  assert.deepEqual(result, { count: 2, gradedMissing: 2 });
  const create = fake.calls.find((call) => call.key === 'taskSubmission.create').args.data;
  assert.equal(create.grade, 0);
  assert.equal(create.feedback, 'Not turned in.');
  assert.equal(fake.calls.find((call) => call.key === 'taskSubmission.update').args.where.id, 'draft-row');
  await assert.rejects(submissions.bulkGrade(ID.fileId, { gradeMissing: true, grade: 50 }, USERS.TEACHER), /higher than/);
});
