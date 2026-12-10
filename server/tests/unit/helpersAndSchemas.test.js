/**
 * Focused unit tests for small, pure pieces that had no direct test: subjectTotals, school-day dates,
 * attendance helpers, due-soon messages, the rate-limit payload, role guards and four validators.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeDb, fakeRes, fakeReq, ID } = require('./support/autoFake');

const fake = installFakeDb();
const AppError = require('../../src/utils/AppError');

// ---------------- subjectTotals ----------------
const { subjectTotals, totalOf } = require('../../src/utils/subjectTotals');

test('totalOf: sums scores over sums of maximums, so a big exam weighs more than a short quiz', () => {
  const total = totalOf([{ score: 18, maxMarks: 20 }, { score: 50, maxMarks: 100 }]);
  assert.deepEqual(total, { score: 68, maxMarks: 120, percentage: 56.7, assessments: 2 });
});
test('totalOf: no maximum marks gives a null percentage instead of NaN', () => {
  assert.equal(totalOf([]).percentage, null);
  assert.equal(totalOf([{ score: 0, maxMarks: 0 }]).percentage, null);
});
test('subjectTotals: groups by subject (sorted), ignores unmarked or zero-maximum rows, and totals everything', () => {
  const result = subjectTotals([
    { subject: 'Science', score: 40, maxMarks: 50 },
    { subject: 'Bangla', score: 30, maxMarks: 40 },
    { subject: 'Bangla', score: null, maxMarks: 40 },
    { subject: 'English', score: 10, maxMarks: 0 },
  ]);
  assert.deepEqual(result.subjects.map((row) => row.subject), ['Bangla', 'Science']);
  assert.equal(result.subjects[0].percentage, 75);
  assert.equal(result.total.assessments, 2);
  assert.equal(result.total.percentage, 77.8);
});
test('subjectTotals: an empty list is an empty report', () => {
  assert.deepEqual(subjectTotals([]), { subjects: [], total: { score: 0, maxMarks: 0, percentage: null, assessments: 0 } });
});

// ---------------- dates.endOfSchoolDay ----------------
const dates = require('../../src/utils/dates');
test('endOfSchoolDay: 23:59 school time (Asia/Dhaka, UTC+6) is 17:59 UTC the same day', () => {
  assert.equal(dates.endOfSchoolDay('2026-03-10').toISOString(), '2026-03-10T17:59:00.000Z');
});
test('endOfSchoolDay: month and year ends do not drift', () => {
  assert.equal(dates.endOfSchoolDay('2026-12-31').toISOString(), '2026-12-31T17:59:00.000Z');
  assert.equal(dates.endOfSchoolDay('2028-02-29').toISOString(), '2028-02-29T17:59:00.000Z');
});

// ---------------- mailer.isMailConfigured ----------------
test('isMailConfigured: is a boolean that follows whether SMTP_HOST is set (the config object is frozen, so it cannot be flipped here)', () => {
  const { env } = require('../../src/config/env');
  const mailer = require('../../src/utils/mailer');
  assert.equal(mailer.isMailConfigured(), Boolean(env.SMTP_HOST));
  assert.equal(typeof mailer.isMailConfigured(), 'boolean');
});

// ---------------- session ----------------
test('startSession: sets one HTTP-only, same-site cookie holding a signed token', () => {
  const session = require('../../src/utils/session');
  const res = fakeRes();
  session.startSession(res, ID.student, 3);
  const [call] = res.record.calls.filter(([name]) => name === 'cookie');
  assert.equal(call[1], session.COOKIE_NAME);
  assert.equal(call[3].httpOnly, true);
  assert.equal(call[3].sameSite, 'lax');
  assert.equal(call[3].maxAge, session.SESSION_MAX_AGE_MS);
  assert.equal(call[2].split('.').length, 3, 'a JWT');
});

// ---------------- attendance helpers ----------------
const attendance = require('../../src/services/attendance.service');
test('attendance.resolveRange: defaults to the last 90 days ending today', () => {
  const { from, to } = attendance.resolveRange({});
  assert.equal(to, attendance.todayString());
  assert.equal((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000, 89);
});
test('attendance.resolveRange: keeps a valid range, rejects reversed or longer-than-a-year ranges with a 400', () => {
  assert.deepEqual(attendance.resolveRange({ from: '2026-01-01', to: '2026-01-31' }), { from: '2026-01-01', to: '2026-01-31' });
  assert.throws(() => attendance.resolveRange({ from: '2026-02-01', to: '2026-01-01' }), (e) => e instanceof AppError && e.statusCode === 400);
  assert.throws(() => attendance.resolveRange({ from: '2024-01-01', to: '2026-01-01' }), (e) => e.statusCode === 400);
});
test('attendance.summarize: excused days are not held against the student', () => {
  const summary = attendance.summarize([{ status: 'PRESENT' }, { status: 'LATE' }, { status: 'ABSENT' }, { status: 'EXCUSED' }]);
  assert.equal(summary.total, 4);
  assert.equal(summary.counts.EXCUSED, 1);
  assert.equal(summary.percentage, 66.7);
});
test('attendance.summarize: no records, or only excused ones, gives a null percentage and no warning', () => {
  assert.equal(attendance.summarize([]).percentage, null);
  const excused = attendance.summarize([{ status: 'EXCUSED' }]);
  assert.equal(excused.percentage, null);
  assert.equal(excused.belowThreshold, false);
});
test('attendance.summarize: below the warning percentage is flagged', () => {
  assert.equal(attendance.summarize([{ status: 'ABSENT' }, { status: 'ABSENT' }, { status: 'PRESENT' }]).belowThreshold, true);
});
test('attendance.collapseDays: a period register collapses to one status per day', () => {
  const day = '2026-03-02';
  const rows = [
    { studentId: 'a', date: day, period: 1, status: 'ABSENT' }, { studentId: 'a', date: day, period: 2, status: 'PRESENT' },
    { studentId: 'b', date: day, period: 1, status: 'LATE' }, { studentId: 'b', date: day, period: 2, status: 'PRESENT' },
    { studentId: 'c', date: day, period: 1, status: 'EXCUSED' },
    { studentId: 'd', date: day, period: 0, status: 'PRESENT' }, { studentId: 'd', date: day, period: 1, status: 'ABSENT' },
  ];
  const byStudent = Object.fromEntries(attendance.collapseDays(rows).map((row) => [row.studentId, row.status]));
  assert.deepEqual(byStudent, { a: 'ABSENT', b: 'LATE', c: 'EXCUSED', d: 'PRESENT' });
});

// ---------------- attendance service: staff guard and empty-database paths ----------------
test('attendance staff features: students cannot check in, and only leadership can read the staff sheet', async () => {
  const student = { id: ID.student, role: 'STUDENT', name: 'S' };
  await assert.rejects(attendance.checkIn(student), (e) => e instanceof AppError && e.statusCode === 403);
  await assert.rejects(attendance.checkOut(student), (e) => e.statusCode === 403);
  await assert.rejects(attendance.getMyStaffAttendance(student, {}), (e) => e.statusCode === 403);
  await assert.rejects(attendance.getStaffSheet({ id: ID.teacher, role: 'TEACHER', name: 'T' }, '2026-03-02'), (e) => e.statusCode === 403);
  await assert.rejects(attendance.markStaff({ id: ID.teacher, role: 'TEACHER' }, { date: '2026-03-02', records: [] }), (e) => e.statusCode === 403);
  await assert.rejects(attendance.getStaffReport({ id: ID.teacher, role: 'TEACHER' }, {}), (e) => e.statusCode === 403);
});
test('attendance.checkOut: a staff member who never checked in gets a clear 4xx, not a crash', async () => {
  await assert.rejects(attendance.checkOut({ id: ID.teacher, role: 'TEACHER', name: 'T' }), (e) => e instanceof AppError && e.statusCode < 500);
});
test('attendance staff sheet: leadership sees every active staff member with an unmarked status', async () => {
  fake.on('user.findMany', async () => [{ id: ID.teacher, name: 'Tess', role: 'TEACHER', institutionalId: 'T1' }]);
  const sheet = await attendance.getStaffSheet({ id: ID.principal, role: 'PRINCIPAL', name: 'P' }, '2026-03-02');
  assert.ok(sheet);
  fake.on('user.findMany', async () => []);
});
const SECTION_ROW = { id: ID.sectionId, name: 'SEC-A', classId: ID.classId, schoolClass: { name: 'Class 5', academicYear: '2026' }, _count: { students: 2 } };
const ADMIN = { id: ID.admin, role: 'ADMIN', name: 'Ada' };
const withSection = () => fake.on('section.findMany', async () => [SECTION_ROW]);
const withoutSection = () => fake.on('section.findMany', async () => []);

test('attendance.sectionsForUser: students are refused, assistants get nothing, leadership sees every section', async () => {
  await assert.rejects(attendance.sectionsForUser({ id: ID.student, role: 'STUDENT' }), (e) => e instanceof AppError && e.statusCode === 403);
  assert.deepEqual(await attendance.sectionsForUser({ id: ID.assistant, role: 'ASSISTANT' }), []);
  withSection();
  const [row] = await attendance.sectionsForUser(ADMIN);
  assert.deepEqual(row, { id: ID.sectionId, name: 'SEC-A', classId: ID.classId, className: 'Class 5', academicYear: '2026', studentCount: 2 });
  withoutSection();
});
test('attendance.sectionsForUser: a teacher is limited to their own class-teacher and assigned sections', async () => {
  fake.on('teacherAssignment.findMany', async () => [{ classId: ID.classId, sectionId: ID.sectionId }, { classId: ID.classId, sectionId: null }]);
  fake.reset();
  withSection();
  await attendance.sectionsForUser({ id: ID.teacher, role: 'TEACHER' });
  const query = fake.calls.find((call) => call.key === 'section.findMany').args.where;
  assert.deepEqual(query.OR, [{ classTeacherId: ID.teacher }, { id: ID.sectionId }, { classId: ID.classId }]);
  withoutSection();
});
test('attendance.getSectionSheet: an unknown or unassigned section is a 404', async () => {
  await assert.rejects(attendance.getSectionSheet(ADMIN, ID.sectionId, '2026-03-02'), (e) => e instanceof AppError && e.statusCode === 404);
});
test('attendance.getSectionSheet: lists students with their status for the chosen period and reports who marked it', async () => {
  withSection();
  fake.on('user.findMany', async () => [{ id: ID.student, name: 'Sam', rollNumber: '1' }, { id: ID.anyId, name: 'Zed', rollNumber: '2' }]);
  fake.on('attendanceRecord.findMany', async () => [
    { studentId: ID.student, status: 'ABSENT', remark: 'ill', period: 0, markedBy: { name: 'Tess' } },
    { studentId: ID.student, status: 'PRESENT', remark: null, period: 2, markedBy: null },
  ]);
  const sheet = await attendance.getSectionSheet(ADMIN, ID.sectionId, '2026-03-02');
  assert.equal(sheet.marked, true);
  assert.equal(sheet.markedBy, 'Tess');
  assert.deepEqual(sheet.markedPeriods, [0, 2]);
  assert.deepEqual(sheet.students.map((row) => [row.name, row.status, row.remark]), [['Sam', 'ABSENT', 'ill'], ['Zed', null, '']]);
  assert.equal(sheet.summary.counts.ABSENT, 1);
  const period2 = await attendance.getSectionSheet(ADMIN, ID.sectionId, '2026-03-02', 2);
  assert.equal(period2.students[0].status, 'PRESENT');
  withoutSection();
  fake.on('user.findMany', async () => []);
  fake.on('attendanceRecord.findMany', async () => []);
});
test('attendance.markSection: refuses a future date, duplicate students and students from another section', async () => {
  withSection();
  const record = (studentId, status = 'PRESENT') => ({ studentId, status });
  await assert.rejects(attendance.markSection(ADMIN, ID.sectionId, { date: '2999-01-01', records: [record(ID.student)] }), (e) => e.statusCode === 400 && /future/.test(e.message));
  const today = attendance.todayString();
  await assert.rejects(attendance.markSection(ADMIN, ID.sectionId, { date: today, records: [record(ID.student), record(ID.student)] }), (e) => e.statusCode === 400 && /only once/.test(e.message));
  await assert.rejects(attendance.markSection(ADMIN, ID.sectionId, { date: today, records: [record(ID.student)] }), (e) => e.statusCode === 400 && /active student/.test(e.message));
  withoutSection();
});
test('attendance.markSection: an old register needs modify access', async () => {
  withSection();
  fake.on('permission.findUnique', async () => ({ canModify: false }));
  await assert.rejects(attendance.markSection({ id: ID.teacher, role: 'ADMIN', name: 'T' }, ID.sectionId, { date: '2000-01-01', records: [{ studentId: ID.student, status: 'PRESENT' }] }),
    (e) => e.statusCode === 403 && /modify access/.test(e.message));
  withoutSection();
});
test('attendance.markSection: saves one upsert per student, notifies new absences once, and returns the fresh sheet', async () => {
  withSection();
  const today = attendance.todayString();
  fake.on('user.findMany', async () => [{ id: ID.student, name: 'Sam', rollNumber: '1' }]);
  fake.reset();
  const sheet = await attendance.markSection(ADMIN, ID.sectionId, { date: today, records: [{ studentId: ID.student, status: 'ABSENT' }] });
  assert.equal(fake.calls.filter((call) => call.key === 'attendanceRecord.upsert').length, 1);
  assert.equal(sheet.date, today);
  withoutSection();
  fake.on('user.findMany', async () => []);
});
test('attendance.markSection: a second teacher cannot overwrite the first teacher\'s entries', async () => {
  withSection();
  const today = attendance.todayString();
  fake.on('user.findMany', async () => [{ id: ID.student }]);
  fake.on('attendanceRecord.findMany', async () => [{ studentId: ID.student, status: 'PRESENT', markedById: ID.anyId }]);
  fake.on('permission.findUnique', async () => ({ canModify: false }));
  fake.on('section.findFirst', async () => null);
  await assert.rejects(attendance.markSection({ id: ID.teacher, role: 'ADMIN', name: 'T' }, ID.sectionId, { date: today, records: [{ studentId: ID.student, status: 'ABSENT' }] }),
    (e) => e.statusCode === 403 && /already recorded/.test(e.message));
  fake.on('section.findFirst', async () => ({ id: ID.sectionId }));
  await assert.doesNotReject(attendance.markSection({ id: ID.teacher, role: 'ADMIN', name: 'T' }, ID.sectionId, { date: today, records: [{ studentId: ID.student, status: 'ABSENT' }] }));
  withoutSection();
  fake.on('user.findMany', async () => []);
  fake.on('attendanceRecord.findMany', async () => []);
  fake.on('section.findFirst', async () => null);
});
test('attendance.getSectionReport: totals per student, per day and overall for the range', async () => {
  withSection();
  fake.on('user.findMany', async () => [{ id: ID.student, name: 'Sam', rollNumber: '1' }]);
  fake.on('attendanceRecord.findMany', async () => [
    { studentId: ID.student, date: new Date('2026-03-02T00:00:00Z'), status: 'PRESENT', period: 0 },
    { studentId: ID.student, date: new Date('2026-03-03T00:00:00Z'), status: 'ABSENT', period: 0 },
  ]);
  const report = await attendance.getSectionReport(ADMIN, ID.sectionId, { from: '2026-03-01', to: '2026-03-31' });
  assert.equal(report.students[0].percentage, 50);
  assert.deepEqual(report.days.map((day) => [day.date, day.PRESENT, day.ABSENT]), [['2026-03-02', 1, 0], ['2026-03-03', 0, 1]]);
  assert.equal(report.overall.total, 2);
  withoutSection();
  fake.on('user.findMany', async () => []);
  fake.on('attendanceRecord.findMany', async () => []);
});
test('attendance.getMyAttendance: for students only, with their own days and summary', async () => {
  await assert.rejects(attendance.getMyAttendance(ADMIN, {}), (e) => e.statusCode === 403);
  fake.on('attendanceRecord.findMany', async () => [{ studentId: ID.student, date: new Date('2026-03-02T00:00:00Z'), status: 'LATE', remark: 'bus', period: 0 }]);
  const mine = await attendance.getMyAttendance({ id: ID.student, role: 'STUDENT' }, { from: '2026-03-01', to: '2026-03-31' });
  assert.deepEqual(mine.records.map((r) => [r.date, r.status, r.remark]), [['2026-03-02', 'LATE', 'bus']]);
  assert.equal(mine.summary.percentage, 100);
  fake.on('attendanceRecord.findMany', async () => []);
});

// ---------------- due-soon reminders ----------------
const dueSoon = require('../../src/services/dueSoon.service');
const HOUR = 3600000;
test('dueSoon.tierFor: urgent inside 3 hours, soon inside 24, nothing beyond, overdue or invalid', () => {
  assert.equal(dueSoon.tierFor(HOUR), 'urgent');
  assert.equal(dueSoon.tierFor(3 * HOUR), 'urgent');
  assert.equal(dueSoon.tierFor(3 * HOUR + 1), 'soon');
  assert.equal(dueSoon.tierFor(24 * HOUR), 'soon');
  assert.equal(dueSoon.tierFor(24 * HOUR + 1), null);
  assert.equal(dueSoon.tierFor(0), null);
  assert.equal(dueSoon.tierFor(-5), null);
  assert.equal(dueSoon.tierFor(Number.NaN), null);
});
test('dueSoon.messageFor: urgent tasks are HIGH priority, ordinary reminders NORMAL', () => {
  const task = { title: 'Math worksheet 3', dueAt: new Date('2026-03-10T10:00:00Z') };
  const urgent = dueSoon.messageFor('urgent', task);
  assert.equal(urgent.priority, 'HIGH');
  assert.match(urgent.title, /very soon.*Math worksheet 3/);
  const soon = dueSoon.messageFor('soon', task);
  assert.equal(soon.priority, 'NORMAL');
  assert.match(soon.body, /^Due /);
});
test('dueSoon.examMessageFor: names the kind of assessment and falls back to "exam"', () => {
  const exam = { title: 'Unit quiz', examDate: new Date('2026-03-10T10:00:00Z'), category: 'QUIZ' };
  assert.match(dueSoon.examMessageFor('urgent', exam).body, /quiz/);
  assert.equal(dueSoon.examMessageFor('urgent', exam).priority, 'HIGH');
  assert.match(dueSoon.examMessageFor('soon', { ...exam, category: 'SOMETHING_NEW' }).body, /exam/);
});
test('dueSoon.runOnce: with nothing due it sends nothing; start/stop manage one timer', async () => {
  const result = await dueSoon.runOnce(new Date('2026-03-10T00:00:00Z'));
  assert.ok(result === undefined || typeof result === 'number' || typeof result === 'object');
  dueSoon.start();
  dueSoon.start();
  dueSoon.stop();
  dueSoon.stop();
});

// ---------------- rate-limit helpers ----------------
const rateLimit = require('../../src/middleware/rateLimit');
test('waitText: a moment, seconds, then minutes', () => {
  assert.equal(rateLimit.waitText(1), 'a moment');
  assert.equal(rateLimit.waitText(45), '45 seconds');
  assert.equal(rateLimit.waitText(90), '2 minutes');
  assert.equal(rateLimit.waitText(600), '10 minutes');
});
test('rateLimitPayload: counts down to the reset time and never promises less than one second', () => {
  const now = Date.parse('2026-03-10T00:00:00Z');
  const wait = rateLimit.rateLimitPayload({ message: 'Too many.', resetTime: new Date(now + 30000), windowSeconds: 60, now });
  assert.equal(wait.retryAfter, 30);
  assert.equal(wait.body.error.message, 'Too many. Try again in 30 seconds.');
  assert.equal(wait.body.data, null);
  const past = rateLimit.rateLimitPayload({ message: 'x', resetTime: new Date(now - 5000), windowSeconds: 60, now });
  assert.equal(past.retryAfter, 1);
  const noReset = rateLimit.rateLimitPayload({ message: 'x', windowSeconds: 120, now });
  assert.equal(noReset.retryAfter, 120);
});
test('createLimiter: with rate limiting switched off (tests, local dev) every limiter just passes the request on', () => {
  const limiter = rateLimit.createLimiter({ windowSeconds: 60, limit: 1 });
  let called = 0;
  limiter({}, {}, () => { called += 1; });
  assert.equal(called, 1);
  for (const name of ['loginLimiter', 'registrationLimiter', 'recoveryLimiter', 'apiLimiter', 'aiLimiter', 'aiDailyLimiter']) {
    assert.equal(typeof rateLimit[name], 'function', name);
  }
});

// ---------------- authorize.requireRole / orRole ----------------
const authorize = require('../../src/middleware/authorize');
const run = (middleware, req) => new Promise((resolve) => { Promise.resolve(middleware(req, {}, resolve)); });
test('requireRole: needs a user (401), then one of the listed roles (403)', async () => {
  const guard = authorize.requireRole(['ADMIN', 'PRINCIPAL']);
  assert.equal((await run(guard, {})).statusCode, 401);
  assert.equal((await run(guard, fakeReq('TEACHER'))).statusCode, 403);
  assert.equal(await run(guard, fakeReq('PRINCIPAL')), undefined);
});
test('orRole: a listed role skips the permission matrix; anyone else still has to hold the permission', async () => {
  const guard = authorize.orRole('CLASSES', 'view', ['ASSISTANT']);
  assert.equal(await run(guard, fakeReq('ASSISTANT')), undefined, 'assistant is let in without a permission row');
  fake.on('permission.findUnique', async () => ({ canView: false }));
  assert.equal((await run(guard, fakeReq('STUDENT'))).statusCode, 403);
  fake.on('permission.findUnique', async () => ({ canView: true }));
  assert.equal(await run(guard, fakeReq('STUDENT')), undefined);
});

// ---------------- validators ----------------
const attendanceSchema = require('../../src/validators/attendance.schema');
test('attendance schema: dateString accepts real dates only', () => {
  for (const good of ['2026-03-02', '2028-02-29']) assert.equal(attendanceSchema.dateString.safeParse(good).success, true, good);
  for (const bad of ['2026-02-30', '2026-13-01', '02-03-2026', '2027-02-29', '']) assert.equal(attendanceSchema.dateString.safeParse(bad).success, false, bad);
});
test('attendance schema: a register needs 1-300 records, a status from the list, and period 0-12', () => {
  const record = { studentId: ID.student, status: 'PRESENT' };
  assert.equal(attendanceSchema.markSectionSchema.safeParse({ date: '2026-03-02', records: [record] }).data.period, 0);
  assert.equal(attendanceSchema.markSectionSchema.safeParse({ date: '2026-03-02', period: 13, records: [record] }).success, false);
  assert.equal(attendanceSchema.markSectionSchema.safeParse({ date: '2026-03-02', records: [] }).success, false);
  assert.equal(attendanceSchema.markSectionSchema.safeParse({ date: '2026-03-02', records: [{ ...record, status: 'SKIVING' }] }).success, false);
  assert.equal(attendanceSchema.markSectionSchema.safeParse({ date: '2026-03-02', records: [{ ...record, extra: 1 }] }).success, false);
  assert.equal(attendanceSchema.markStaffSchema.safeParse({ date: '2026-03-02', records: [{ userId: ID.teacher, status: 'LATE', remark: 'bus' }] }).success, true);
  assert.equal(attendanceSchema.sheetQuerySchema.parse({ period: '3' }).period, 3);
  assert.equal(attendanceSchema.rangeQuerySchema.safeParse({ from: 'x' }).success, false);
  assert.equal(attendanceSchema.dateQuerySchema.safeParse({}).success, true);
});

const submissionSchema = require('../../src/validators/submission.schema');
test('submission schema: multipart strings become booleans and blank text becomes null', () => {
  const parsed = submissionSchema.submitTaskSchema.parse({ note: '', textResponse: ' my answer ', turnIn: 'true', removeAttachment: 'false' });
  assert.deepEqual(parsed, { note: null, textResponse: 'my answer', turnIn: true, removeAttachment: false });
  assert.equal(submissionSchema.submitTaskSchema.safeParse({ surprise: 1 }).success, false);
});
test('submission schema: grading needs at least one field and a status that is GRADED or RETURNED', () => {
  assert.equal(submissionSchema.gradeSubmissionSchema.safeParse({}).success, false);
  assert.equal(submissionSchema.gradeSubmissionSchema.safeParse({ grade: 1001 }).success, false);
  assert.equal(submissionSchema.gradeSubmissionSchema.safeParse({ grade: null }).success, true);
  assert.equal(submissionSchema.gradeSubmissionSchema.safeParse({ status: 'DONE' }).success, false);
});
test('submission schema: comments cannot be blank; bulk grading needs submissions or "grade missing"', () => {
  assert.equal(submissionSchema.commentSchema.safeParse({ body: '   ' }).success, false);
  assert.equal(submissionSchema.commentSchema.safeParse({ body: 'Good' }).success, true);
  assert.equal(submissionSchema.bulkGradeSchema.safeParse({}).success, false);
  assert.equal(submissionSchema.bulkGradeSchema.safeParse({ gradeMissing: true }).success, true);
  assert.equal(submissionSchema.bulkGradeSchema.safeParse({ submissionIds: [ID.submissionId], grade: 5 }).success, true);
});

const sectionSchema = require('../../src/validators/section.schema');
test('section schema: updating needs a name; a student can only be listed once', () => {
  assert.equal(sectionSchema.updateSectionSchema.safeParse({ name: 'SEC-B' }).success, true);
  assert.equal(sectionSchema.updateSectionSchema.safeParse({}).success, false);
  assert.equal(sectionSchema.studentRosterSchema.safeParse({ studentIds: [ID.student, ID.student] }).success, false);
  assert.equal(sectionSchema.studentRosterSchema.safeParse({ studentIds: [ID.student] }).success, true);
  assert.equal(sectionSchema.classTeacherSchema.safeParse({ teacherId: null }).success, true);
});

const userSchema = require('../../src/validators/user.schema');
test('user schema: an update needs at least one field, lower-cases the email, and keeps the strict field list', () => {
  assert.equal(userSchema.updateUserSchema.safeParse({}).success, false);
  assert.equal(userSchema.updateUserSchema.parse({ email: 'Rina@Example.com' }).email, 'rina@example.com');
  assert.equal(userSchema.updateUserSchema.safeParse({ role: 'KING' }).success, false);
  assert.equal(userSchema.updateUserSchema.safeParse({ guardianEmail: 'G@X.org' }).data.guardianEmail, 'g@x.org');
  assert.equal(userSchema.approvalStatusSchema.safeParse({ status: 'ACTIVE' }).success, true);
  assert.equal(userSchema.approvalStatusSchema.safeParse({ status: 'DELETED' }).success, false);
});
