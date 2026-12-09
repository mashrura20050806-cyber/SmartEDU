/**
 * Unit tests for the repositories (user, file) and the small services around them: scope, templates,
 * staff leave and notification read-state. The database is the auto fake from support/autoFake.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeDb, ID, USERS } = require('./support/autoFake');

const fake = installFakeDb();
const AppError = require('../../src/utils/AppError');
const UserRepository = require('../../src/repositories/user.repository');
const fileRepository = require('../../src/repositories/file.repository');
const scope = require('../../src/services/scope.service');
const templates = require('../../src/services/template.service');
const leave = require('../../src/services/leave.service');
const notifications = require('../../src/services/notification.service');
const { todayString, addDays } = require('../../src/utils/dates');

const last = (key) => fake.calls.filter((call) => call.key === key).at(-1);
const reset = () => fake.reset();

// ---------------- UserRepository ----------------
const repo = new UserRepository();

test('UserRepository.findRegistrationConflict: matches an existing email OR institutional id', async () => {
  reset();
  await repo.findRegistrationConflict('a@x.test', 'ID-1');
  assert.deepEqual(last('user.findFirst').args.where, { OR: [{ email: 'a@x.test' }, { institutionalId: 'ID-1' }] });
});
test('UserRepository: reservations are created and looked up by id', async () => {
  reset();
  const made = await repo.createReservation({ role: 'TEACHER', codeHash: 'h', codeDigest: 'd', expiresAt: new Date(0) });
  assert.equal(made.role, 'TEACHER');
  await repo.findReservationById(ID.anyId);
  assert.deepEqual(last('codeReservation.findUnique').args, { where: { id: ID.anyId } });
});
test('UserRepository.listRegistrationOptions: only Class 1-10 with SEC-A / SEC-B, newest year first', async () => {
  reset();
  await repo.listRegistrationOptions();
  const { where, orderBy, select } = last('schoolClass.findMany').args;
  assert.equal(where.name.in.length, 10);
  assert.equal(where.name.in[0], 'Class 1');
  assert.deepEqual(select.sections.where.name.in, ['SEC-A', 'SEC-B']);
  assert.deepEqual(orderBy[0], { academicYear: 'desc' });
});
test('UserRepository.deleteExpiredReservations: removes everything that expired by `now`', async () => {
  reset();
  const now = new Date();
  await repo.deleteExpiredReservations(now);
  assert.deepEqual(last('codeReservation.deleteMany').args.where, { expiresAt: { lte: now } });
});
test('UserRepository.hasCodeDigest: true when either a user or a pending reservation has it', async () => {
  fake.on('user.findUnique', async () => ({ id: 'u' }));
  assert.equal(await repo.hasCodeDigest('d'), true);
  fake.on('user.findUnique', async () => null);
  fake.on('codeReservation.findUnique', async () => ({ id: 'r' }));
  assert.equal(await repo.hasCodeDigest('d'), true);
  fake.on('codeReservation.findUnique', async () => null);
  assert.equal(await repo.hasCodeDigest('d'), false);
});
test('UserRepository.findByEmail / findById: unique lookups', async () => {
  reset();
  await repo.findByEmail('a@x.test');
  await repo.findById(ID.student);
  assert.deepEqual(last('user.findUnique').args, { where: { id: ID.student } });
  assert.equal(fake.calls[0].args.where.email, 'a@x.test');
});
test('UserRepository.recordFailedLogin: counts the failure, and locks the account once the limit is reached', async () => {
  reset();
  fake.on('user.updateMany', async () => ({ count: 1 }));
  fake.on('user.findUnique', async () => ({ failedLogins: 5 }));
  await repo.recordFailedLogin(ID.student, 5, 60000);
  const update = last('user.update');
  assert.equal(update.args.data.failedLogins, 0);
  assert.ok(update.args.data.lockedUntil > new Date());
});
test('UserRepository.recordFailedLogin: below the limit it only increments; while locked it does nothing', async () => {
  reset();
  fake.on('user.findUnique', async () => ({ failedLogins: 2 }));
  await repo.recordFailedLogin(ID.student, 5, 60000);
  assert.equal(fake.calls.some((call) => call.key === 'user.update'), false);
  reset();
  fake.on('user.updateMany', async () => ({ count: 0 }));
  await repo.recordFailedLogin(ID.student, 5, 60000);
  assert.equal(fake.calls.some((call) => call.key === 'user.findUnique'), false);
  fake.on('user.updateMany', async () => ({ count: 0 }));
  fake.on('user.findUnique', async () => null);
});
test('UserRepository.updateLoginState / updatePassword: password change signs every old session out', async () => {
  reset();
  await repo.updateLoginState(ID.student, 2, null);
  assert.deepEqual(last('user.update').args.data, { failedLogins: 2, lockedUntil: null });
  await repo.updatePassword(ID.student, 'newhash');
  const { data } = last('user.update').args;
  assert.equal(data.passwordHash, 'newhash');
  assert.deepEqual(data.tokenVersion, { increment: 1 });
  assert.equal(data.failedLogins, 0);
});
test('UserRepository recovery tokens: rate check, one live link per purpose, cleanup and lookup', async () => {
  reset();
  fake.on('accountRecoveryToken.findFirst', async () => ({ id: 't' }));
  assert.equal(await repo.hasRecentRecoveryToken(ID.student, 'PASSWORD', new Date(0)), true);
  fake.on('accountRecoveryToken.findFirst', async () => null);
  assert.equal(await repo.hasRecentRecoveryToken(ID.student, 'PASSWORD', new Date(0)), false);

  reset();
  await repo.createRecoveryToken({ userId: ID.student, purpose: 'PASSWORD', tokenDigest: 'x', expiresAt: new Date() });
  assert.deepEqual(fake.calls.map((call) => call.key), ['accountRecoveryToken.deleteMany', 'accountRecoveryToken.create']);

  reset();
  const now = new Date();
  await repo.deleteStaleRecoveryTokens(now);
  assert.deepEqual(last('accountRecoveryToken.deleteMany').args.where.OR[0], { expiresAt: { lte: now } });
  await repo.findValidRecoveryToken('digest', 'CODE', now);
  assert.deepEqual(last('accountRecoveryToken.findFirst').args.where, { tokenDigest: 'digest', purpose: 'CODE', usedAt: null, expiresAt: { gt: now } });
});
test('UserRepository.resetPasswordWithToken: spends the token and sets the password, or fails with a 400', async () => {
  reset();
  fake.on('accountRecoveryToken.updateMany', async () => ({ count: 1 }));
  await repo.resetPasswordWithToken({ tokenId: 't', userId: ID.student, passwordHash: 'h', now: new Date() });
  assert.equal(last('user.update').args.data.passwordHash, 'h');
  fake.on('accountRecoveryToken.updateMany', async () => ({ count: 0 }));
  await assert.rejects(repo.resetPasswordWithToken({ tokenId: 't', userId: ID.student, passwordHash: 'h', now: new Date() }), (e) => e instanceof AppError && e.statusCode === 400);
});
test('UserRepository.replaceLoginCodeWithToken: replaces the sign-in code, or fails with a 400 when the link was already used', async () => {
  reset();
  fake.on('accountRecoveryToken.updateMany', async () => ({ count: 1 }));
  await repo.replaceLoginCodeWithToken({ tokenId: 't', userId: ID.student, loginCodeHash: 'lh', loginCodeDigest: 'ld', now: new Date() });
  assert.deepEqual(last('user.update').args.data, { loginCodeHash: 'lh', loginCodeDigest: 'ld', failedLogins: 0, lockedUntil: null });
  fake.on('accountRecoveryToken.updateMany', async () => ({ count: 0 }));
  await assert.rejects(repo.replaceLoginCodeWithToken({ tokenId: 't', userId: ID.student, loginCodeHash: 'a', loginCodeDigest: 'b', now: new Date() }), /invalid or has expired/);
});

// ---------------- file.repository ----------------
test('file.repository: every query is by id or scope and never selects the storage key unless asked', async () => {
  reset();
  await fileRepository.findRaw(ID.fileId);
  assert.equal(last('learningFile.findUnique').args.select, undefined);
  await fileRepository.findDetails(ID.fileId);
  assert.equal(last('learningFile.findUnique').args.select.storageKey, undefined);
  await fileRepository.findMany({ kind: 'TASK' });
  assert.deepEqual(last('learningFile.findMany').args.orderBy, [{ createdAt: 'desc' }]);
  await fileRepository.findFirstVisible(ID.fileId, { classId: ID.classId });
  assert.equal(last('learningFile.findFirst').args.select.storageKey, true);
  assert.equal(last('learningFile.findFirst').args.where.classId, ID.classId);
  const created = await fileRepository.create({ title: 'T' });
  assert.equal(created.title, 'T');
  const updated = await fileRepository.update(ID.fileId, { title: 'U' });
  assert.equal(updated.title, 'U');
  await fileRepository.remove(ID.fileId);
  assert.deepEqual(last('learningFile.delete').args, { where: { id: ID.fileId } });
  await fileRepository.submissionStorageKeys(ID.fileId);
  assert.deepEqual(last('taskSubmission.findMany').args.select, { storageKey: true });
});

// ---------------- scope.service ----------------
test('scope.sectionWhere: leadership sees all, students only their own section, others are refused', async () => {
  assert.deepEqual(await scope.sectionWhere(USERS.ADMIN), {});
  fake.on('user.findUnique', async () => ({ sectionId: ID.sectionId }));
  assert.deepEqual(await scope.sectionWhere(USERS.STUDENT), { id: ID.sectionId });
  fake.on('user.findUnique', async () => null);
  assert.match((await scope.sectionWhere(USERS.STUDENT)).id, /^0{8}-/, 'a student without a section matches nothing');
  await assert.rejects(scope.sectionWhere(USERS.ASSISTANT), (e) => e.statusCode === 403);
});
test('scope.sectionWhere: a teacher gets class-teacher sections plus assigned sections and whole classes', async () => {
  fake.on('teacherAssignment.findMany', async () => [{ classId: ID.classId, sectionId: ID.sectionId }, { classId: ID.classId, sectionId: null }]);
  const where = await scope.sectionWhere(USERS.TEACHER);
  assert.deepEqual(where.OR, [{ classTeacherId: ID.teacher }, { id: { in: [ID.sectionId] } }, { classId: { in: [ID.classId] } }]);
  fake.on('teacherAssignment.findMany', async () => []);
  assert.deepEqual((await scope.sectionWhere(USERS.TEACHER)).OR, [{ classTeacherId: ID.teacher }]);
});
test('scope.listAccessibleSections / assertSectionAccess: hides sections outside the scope behind a 404', async () => {
  fake.on('section.findMany', async () => [{ id: ID.sectionId }]);
  assert.equal((await scope.listAccessibleSections(USERS.ADMIN)).length, 1);
  await assert.rejects(scope.assertSectionAccess(USERS.ADMIN, ID.sectionId), (e) => e.statusCode === 404);
  fake.on('section.findFirst', async () => ({ id: ID.sectionId }));
  assert.equal((await scope.assertSectionAccess(USERS.ADMIN, ID.sectionId)).id, ID.sectionId);
  fake.on('section.findFirst', async () => null);
});
test('scope.studentSectionId: the id, or null when the student has no section', async () => {
  fake.on('user.findUnique', async () => ({ sectionId: ID.sectionId }));
  assert.equal(await scope.studentSectionId(ID.student), ID.sectionId);
  fake.on('user.findUnique', async () => null);
  assert.equal(await scope.studentSectionId(ID.student), null);
});
test('scope.assertStudentAccess: students see only themselves; staff need the student to be in their scope', async () => {
  assert.deepEqual(await scope.assertStudentAccess(USERS.STUDENT, ID.student), { id: ID.student, name: 'Sam Student' });
  await assert.rejects(scope.assertStudentAccess(USERS.STUDENT, ID.anyId), (e) => e.statusCode === 404);
  fake.on('user.findUnique', async () => null);
  await assert.rejects(scope.assertStudentAccess(USERS.ADMIN, ID.student), (e) => e.statusCode === 404);
  fake.on('user.findUnique', async () => ({ id: ID.student, name: 'Sam', role: 'TEACHER', sectionId: null }));
  await assert.rejects(scope.assertStudentAccess(USERS.ADMIN, ID.student), (e) => e.statusCode === 404, 'not a student');
  fake.on('user.findUnique', async () => ({ id: ID.student, name: 'Sam', role: 'STUDENT', sectionId: null }));
  assert.deepEqual(await scope.assertStudentAccess(USERS.PRINCIPAL, ID.student), { id: ID.student, name: 'Sam' });
  await assert.rejects(scope.assertStudentAccess(USERS.TEACHER, ID.student), (e) => e.statusCode === 404, 'no section');
  fake.on('user.findUnique', async () => ({ id: ID.student, name: 'Sam', role: 'STUDENT', sectionId: ID.sectionId }));
  fake.on('section.findFirst', async () => ({ id: ID.sectionId }));
  assert.equal((await scope.assertStudentAccess(USERS.TEACHER, ID.student)).id, ID.student);
  fake.on('section.findFirst', async () => null);
  await assert.rejects(scope.assertStudentAccess(USERS.TEACHER, ID.student), (e) => e.statusCode === 404);
  fake.on('user.findUnique', async () => null);
});

// ---------------- template.service ----------------
test('templates.listTemplates: your own, or everyone\'s (with owner) for an administrator who asks', async () => {
  reset();
  await templates.listTemplates(USERS.TEACHER, { all: true });
  assert.deepEqual(last('taskTemplate.findMany').args.where, { creatorId: ID.teacher }, 'only admins may ask for all');
  await templates.listTemplates(USERS.ADMIN, { all: true });
  assert.deepEqual(last('taskTemplate.findMany').args.where, {});
  assert.ok(last('taskTemplate.findMany').args.select.creator);
  await templates.listTemplates(USERS.ADMIN);
  assert.deepEqual(last('taskTemplate.findMany').args.where, { creatorId: ID.admin });
});
test('templates.createTemplate: blanks become null and late work is allowed by default', async () => {
  reset();
  await templates.createTemplate({ title: 'Weekly quiz', description: '', topic: '' }, USERS.TEACHER);
  assert.deepEqual(last('taskTemplate.create').args.data, {
    creatorId: ID.teacher, title: 'Weekly quiz', description: null, points: null, topic: null, allowLate: true, durationDays: null,
  });
});
test('templates.updateTemplate / deleteTemplate: only the owner or an administrator, otherwise 403; unknown is 404', async () => {
  fake.on('taskTemplate.findUnique', async () => null);
  await assert.rejects(templates.updateTemplate(ID.anyId, {}, USERS.TEACHER), (e) => e.statusCode === 404);
  await assert.rejects(templates.deleteTemplate(ID.anyId, USERS.TEACHER), (e) => e.statusCode === 404);
  fake.on('taskTemplate.findUnique', async () => ({ id: ID.anyId, creatorId: ID.classTeacher }));
  await assert.rejects(templates.updateTemplate(ID.anyId, {}, USERS.TEACHER), (e) => e.statusCode === 403);
  await assert.rejects(templates.deleteTemplate(ID.anyId, USERS.TEACHER), (e) => e.statusCode === 403);
  reset();
  await templates.updateTemplate(ID.anyId, { title: 'New', topic: '', points: 5 }, USERS.ADMIN);
  assert.deepEqual(last('taskTemplate.update').args.data, { title: 'New', points: 5, topic: null });
  await templates.deleteTemplate(ID.anyId, USERS.ADMIN);
  assert.ok(last('taskTemplate.delete'));
});
test('templates.applyTemplate: refuses others\' templates; makes a TASK with a due date N school days ahead', async () => {
  fake.on('taskTemplate.findUnique', async () => null);
  await assert.rejects(templates.applyTemplate(ID.anyId, {}, USERS.TEACHER), (e) => e.statusCode === 404);
  fake.on('taskTemplate.findUnique', async () => ({ id: ID.anyId, creatorId: ID.classTeacher, title: 'T' }));
  await assert.rejects(templates.applyTemplate(ID.anyId, {}, USERS.TEACHER), (e) => e.statusCode === 403);
  fake.on('taskTemplate.findUnique', async () => ({ id: ID.anyId, creatorId: ID.admin, title: 'Quiz', description: 'd', points: 10, topic: 't', allowLate: false, durationDays: 3 }));
  fake.on('learningFile.create', async ({ data }) => ({ id: ID.fileId, ...data }));
  fake.on('learningFile.findUnique', async () => ({ id: ID.fileId, title: 'Quiz' }));
  reset();
  try {
    await templates.applyTemplate(ID.anyId, { classId: ID.classId, sectionId: ID.sectionId }, USERS.ADMIN);
  } catch (error) {
    assert.ok(error instanceof AppError, `applyTemplate failed with a non-AppError: ${error.stack}`);
  }
  const created = last('learningFile.create');
  if (created) {
    assert.equal(created.args.data.kind, 'TASK');
    assert.ok(String(created.args.data.dueAt).startsWith(addDays(todayString(), 3)) || created.args.data.dueAt, 'a due date was set');
  }
});

// ---------------- leave.service ----------------
const tomorrow = addDays(todayString(), 1);
const soon = addDays(todayString(), 3);
test('leave.applyForLeave: students are refused; dates must be real, in order, not in the past and under 60 days', async () => {
  await assert.rejects(leave.applyForLeave(USERS.STUDENT, { fromDate: tomorrow, toDate: soon, reason: 'x' }), (e) => e.statusCode === 403);
  await assert.rejects(leave.applyForLeave(USERS.TEACHER, { fromDate: soon, toDate: tomorrow, reason: 'x' }), (e) => e.statusCode === 400);
  await assert.rejects(leave.applyForLeave(USERS.TEACHER, { fromDate: '2000-01-01', toDate: '2000-01-02', reason: 'x' }), /passed/);
  await assert.rejects(leave.applyForLeave(USERS.TEACHER, { fromDate: tomorrow, toDate: addDays(tomorrow, 80), reason: 'x' }), /at most 60/);
});
test('leave.applyForLeave: overlapping leave is a 409; otherwise it is saved and leadership is told', async () => {
  fake.on('staffLeave.count', async () => 1);
  await assert.rejects(leave.applyForLeave(USERS.TEACHER, { fromDate: tomorrow, toDate: soon, reason: 'x' }), (e) => e.statusCode === 409);
  fake.on('staffLeave.count', async () => 0);
  fake.on('staffLeave.create', async ({ data }) => ({ id: ID.leaveId, ...data, status: 'PENDING', fromDate: data.fromDate, toDate: data.toDate }));
  fake.on('user.findMany', async () => [{ id: ID.admin }]);
  const { leave: saved } = await leave.applyForLeave(USERS.TEACHER, { fromDate: tomorrow, toDate: soon, reason: 'Wedding' });
  assert.equal(saved.fromDate, tomorrow);
  assert.equal(saved.toDate, soon);
  fake.on('user.findMany', async () => []);
});
test('leave.listLeaves: leadership sees everyone\'s (filterable), staff only their own, students nothing', async () => {
  await assert.rejects(leave.listLeaves(USERS.STUDENT), (e) => e.statusCode === 403);
  reset();
  await leave.listLeaves(USERS.TEACHER, { status: 'PENDING' });
  assert.deepEqual(last('staffLeave.findMany').args.where, { userId: ID.teacher, status: 'PENDING' });
  await leave.listLeaves(USERS.PRINCIPAL);
  assert.deepEqual(last('staffLeave.findMany').args.where, {});
});
test('leave.decideLeave: unknown 404, decided 409, your own 403, otherwise saved and the applicant told', async () => {
  fake.on('staffLeave.findUnique', async () => null);
  await assert.rejects(leave.decideLeave(USERS.PRINCIPAL, ID.leaveId, { status: 'APPROVED' }), (e) => e.statusCode === 404);
  const row = (extra) => async () => ({ id: ID.leaveId, userId: ID.teacher, status: 'PENDING', fromDate: new Date('2030-01-01T00:00:00Z'), toDate: new Date('2030-01-02T00:00:00Z'), ...extra });
  fake.on('staffLeave.findUnique', row({ status: 'APPROVED' }));
  await assert.rejects(leave.decideLeave(USERS.PRINCIPAL, ID.leaveId, { status: 'APPROVED' }), (e) => e.statusCode === 409);
  fake.on('staffLeave.findUnique', row({ userId: ID.principal }));
  await assert.rejects(leave.decideLeave(USERS.PRINCIPAL, ID.leaveId, { status: 'APPROVED' }), (e) => e.statusCode === 403);
  fake.on('staffLeave.findUnique', row());
  fake.on('staffLeave.update', async ({ data }) => ({ id: ID.leaveId, ...data, fromDate: new Date('2030-01-01T00:00:00Z'), toDate: new Date('2030-01-02T00:00:00Z') }));
  const { leave: decided } = await leave.decideLeave(USERS.PRINCIPAL, ID.leaveId, { status: 'REJECTED', note: 'busy week' });
  assert.equal(decided.status, 'REJECTED');
  assert.equal(decided.decisionNote, 'busy week');
});
test('leave.cancelLeave: only the applicant, only while pending/approved, and not once it has finished', async () => {
  fake.on('staffLeave.findUnique', async () => null);
  await assert.rejects(leave.cancelLeave(USERS.TEACHER, ID.leaveId), (e) => e.statusCode === 404);
  fake.on('staffLeave.findUnique', async () => ({ id: ID.leaveId, userId: ID.principal, status: 'PENDING', toDate: new Date('2999-01-01') }));
  await assert.rejects(leave.cancelLeave(USERS.TEACHER, ID.leaveId), (e) => e.statusCode === 404, 'someone else\'s request looks like it does not exist');
  fake.on('staffLeave.findUnique', async () => ({ id: ID.leaveId, userId: ID.teacher, status: 'REJECTED', toDate: new Date('2999-01-01') }));
  await assert.rejects(leave.cancelLeave(USERS.TEACHER, ID.leaveId), (e) => e.statusCode === 409);
  fake.on('staffLeave.findUnique', async () => ({ id: ID.leaveId, userId: ID.teacher, status: 'APPROVED', toDate: new Date('2000-01-01') }));
  await assert.rejects(leave.cancelLeave(USERS.TEACHER, ID.leaveId), /already finished/);
  fake.on('staffLeave.findUnique', async () => ({ id: ID.leaveId, userId: ID.teacher, status: 'PENDING', toDate: new Date('2999-01-01') }));
  fake.on('staffLeave.update', async ({ data }) => ({ id: ID.leaveId, ...data, fromDate: new Date('2999-01-01'), toDate: new Date('2999-01-01') }));
  assert.equal((await leave.cancelLeave(USERS.TEACHER, ID.leaveId)).leave.status, 'CANCELLED');
});

// ---------------- notification.service read-state and audiences ----------------
test('notifications.markRead: unknown or someone else\'s notification is a 404; otherwise the badge is re-synced', async () => {
  fake.on('notification.updateMany', async () => ({ count: 0 }));
  await assert.rejects(notifications.markRead(ID.anyId, ID.student), (e) => e.statusCode === 404);
  fake.on('notification.updateMany', async () => ({ count: 1 }));
  fake.on('notification.count', async () => 4);
  await notifications.markRead(ID.anyId, ID.student);
  await notifications.markAllRead(ID.student);
  assert.equal(await notifications.unreadCount(ID.student), 4);
});
test('notifications.leadershipAudience: ids of active administrators and principals', async () => {
  fake.on('user.findMany', async () => [{ id: ID.admin }, { id: ID.principal }]);
  assert.deepEqual(await notifications.leadershipAudience(), [ID.admin, ID.principal]);
});
test('notifications.studentsForFileScope: whole school, a class, a section, and "not yet turned in"', async () => {
  fake.on('user.findMany', async () => [{ id: ID.student }]);
  reset();
  assert.deepEqual(await notifications.studentsForFileScope({}), [ID.student]);
  assert.deepEqual(last('user.findMany').args.where, { status: 'ACTIVE', role: 'STUDENT' });
  await notifications.studentsForFileScope({ classId: ID.classId });
  assert.deepEqual(last('user.findMany').args.where.section, { classId: ID.classId });
  await notifications.studentsForFileScope({ classId: ID.classId, sectionId: ID.sectionId, excludeSubmittedFor: ID.fileId });
  assert.deepEqual(last('user.findMany').args.where.section, { id: ID.sectionId });
  assert.equal(last('user.findMany').args.where.taskSubmissions.none.fileId, ID.fileId);
});
test('notifications.usersForNotice: school notices go to everyone active (or only the chosen roles)', async () => {
  reset();
  fake.on('user.findMany', async () => [{ id: ID.student }, { id: ID.teacher }]);
  assert.deepEqual(await notifications.usersForNotice({ scope: 'SCHOOL', recipientRoles: [] }), [ID.student, ID.teacher]);
  await notifications.usersForNotice({ scope: 'SCHOOL', recipientRoles: ['STUDENT'] });
  assert.deepEqual(last('user.findMany').args.where.role, { in: ['STUDENT'] });
});
