process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';
process.env.CLIENT_URL ||= 'http://localhost:5173';
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.SCHOOL_TIMEZONE = 'Asia/Dhaka';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createFileSchema, updateFileSchema } = require('../../src/validators/file.schema');
const { submitTaskSchema, gradeSubmissionSchema } = require('../../src/validators/submission.schema');
const { markSectionSchema, dateString } = require('../../src/validators/attendance.schema');
const attendance = require('../../src/services/attendance.service');
const { rateLimitPayload, waitText } = require('../../src/middleware/rateLimit');
const { DEFAULT_PERMISSIONS, ROLES } = require('../../src/config/defaultPermissions');
const { MODULES } = require('../../src/config/modules');

const uuid = '3f0f1c58-5f0a-4c75-9a4e-0e9e9a4a0f11';

// ---------- rate limiting ----------
test('rate limit response tells people exactly how long to wait', () => {
  const { retryAfter, body } = rateLimitPayload({ message: 'Too many sign-in attempts.', resetTime: 1_000_000 + 42_000, windowSeconds: 60, now: 1_000_000 });
  assert.equal(retryAfter, 42);
  assert.equal(body.error.retryAfter, 42);
  assert.match(body.error.message, /Try again in 42 seconds\./);
  assert.equal(body.data, null);
});

test('rate limit waits are never zero and switch to minutes when long', () => {
  assert.equal(rateLimitPayload({ message: 'x', resetTime: 1000, windowSeconds: 60, now: 5000 }).retryAfter, 1);
  assert.equal(waitText(1), 'a moment');
  assert.equal(waitText(45), '45 seconds');
  assert.equal(waitText(150), '3 minutes');
});

// ---------- permissions ----------
test('every module has a default for every role, so nothing is silently denied after an upgrade', () => {
  for (const module of MODULES) {
    assert.ok(DEFAULT_PERMISSIONS[module], `missing defaults for ${module}`);
    for (const role of ROLES) assert.equal(typeof DEFAULT_PERMISSIONS[module][role], 'string', `${module}/${role}`);
  }
  assert.deepEqual(Object.keys(DEFAULT_PERMISSIONS).sort(), [...MODULES].sort());
});

test('students can see their own attendance but never take it', () => {
  assert.ok(DEFAULT_PERMISSIONS.ATTENDANCE.STUDENT.includes('V'));
  assert.ok(!DEFAULT_PERMISSIONS.ATTENDANCE.STUDENT.includes('W'));
  assert.ok(!DEFAULT_PERMISSIONS.AI.STUDENT.includes('W'));
});

// ---------- tasks ----------
test('a task can be posted without an attachment, with points, topic and a late policy', () => {
  const parsed = createFileSchema.safeParse({
    title: 'Fractions worksheet', kind: 'TASK', dueAt: '2026-12-01T10:00:00.000Z',
    points: '20', topic: 'Unit 3', allowLate: 'false', classId: uuid, sectionId: '', description: '',
  });
  assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
  assert.equal(parsed.data.points, 20);
  assert.equal(parsed.data.allowLate, false);
  assert.equal(parsed.data.sectionId, null);
});

test('tasks still need a due date and sensible points', () => {
  assert.equal(createFileSchema.safeParse({ title: 'T', kind: 'TASK' }).success, false);
  assert.equal(createFileSchema.safeParse({ title: 'T', kind: 'TASK', dueAt: '2026-12-01T10:00:00.000Z', points: '-1' }).success, false);
  assert.equal(createFileSchema.safeParse({ title: 'T', kind: 'TASK', dueAt: '2026-12-01T10:00:00.000Z', points: '1001' }).success, false);
  assert.equal(createFileSchema.safeParse({ title: 'T', kind: 'TASK', dueAt: '2026-12-01T10:00:00.000Z', points: '' }).success, true);
});

test('editing accepts multipart strings, including removing the attachment', () => {
  const parsed = updateFileSchema.safeParse({ title: 'New', points: '', removeAttachment: 'true' });
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.removeAttachment, true);
  assert.equal(parsed.data.points, null);
});

test('students can save a draft or turn in typed work', () => {
  const draft = submitTaskSchema.safeParse({ textResponse: 'My answer', turnIn: 'false' });
  assert.equal(draft.success, true);
  assert.equal(draft.data.turnIn, false);
  assert.equal(submitTaskSchema.safeParse({ note: '', turnIn: 'true' }).data.note, null);
  assert.equal(submitTaskSchema.safeParse({ surprise: 1 }).success, false);
});

test('grading needs at least one field and a legal status', () => {
  assert.equal(gradeSubmissionSchema.safeParse({}).success, false);
  assert.equal(gradeSubmissionSchema.safeParse({ grade: 8, status: 'GRADED' }).success, true);
  assert.equal(gradeSubmissionSchema.safeParse({ status: 'DRAFT' }).success, false);
});

// ---------- attendance ----------
test('attendance dates must be real calendar days', () => {
  assert.equal(dateString.safeParse('2026-02-28').success, true);
  assert.equal(dateString.safeParse('2026-02-30').success, false);
  assert.equal(dateString.safeParse('28/02/2026').success, false);
});

test('a roster submission needs valid ids and statuses', () => {
  assert.equal(markSectionSchema.safeParse({ date: '2026-11-20', records: [{ studentId: uuid, status: 'PRESENT' }] }).success, true);
  assert.equal(markSectionSchema.safeParse({ date: '2026-11-20', records: [] }).success, false);
  assert.equal(markSectionSchema.safeParse({ date: '2026-11-20', records: [{ studentId: 'nope', status: 'PRESENT' }] }).success, false);
  assert.equal(markSectionSchema.safeParse({ date: '2026-11-20', records: [{ studentId: uuid, status: 'SICK' }] }).success, false);
});

test('attendance percentage ignores excused days and counts late as attended', () => {
  const summary = attendance.summarize([
    { status: 'PRESENT' }, { status: 'PRESENT' }, { status: 'LATE' }, { status: 'ABSENT' }, { status: 'EXCUSED' },
  ]);
  assert.equal(summary.total, 5);
  assert.equal(summary.percentage, 75);
  assert.deepEqual(summary.counts, { PRESENT: 2, ABSENT: 1, LATE: 1, EXCUSED: 1 });
});

test('attendance percentage is empty until something is recorded, and flags low attendance', () => {
  assert.equal(attendance.summarize([]).percentage, null);
  assert.equal(attendance.summarize([{ status: 'EXCUSED' }]).percentage, null);
  const low = attendance.summarize([{ status: 'ABSENT' }, { status: 'ABSENT' }, { status: 'PRESENT' }]);
  assert.equal(low.belowThreshold, true);
});

test('attendance ranges default to 90 days and refuse backwards or huge spans', () => {
  const range = attendance.resolveRange({ to: '2026-11-20' });
  assert.equal(range.to, '2026-11-20');
  assert.equal(range.from, '2026-08-23');
  assert.throws(() => attendance.resolveRange({ from: '2026-11-20', to: '2026-11-01' }), { statusCode: 400 });
  assert.throws(() => attendance.resolveRange({ from: '2020-01-01', to: '2026-11-01' }), { statusCode: 400 });
});

test("today's date is read in the school's timezone, not the server's", () => {
  assert.match(attendance.todayString(), /^\d{4}-\d{2}-\d{2}$/);
  // 20:00 UTC on 20 Nov is already 21 Nov in Dhaka (UTC+6).
  assert.equal(attendance.todayString(new Date('2026-11-20T20:00:00Z')), '2026-11-21');
  assert.equal(attendance.todayString(new Date('2026-11-20T17:59:00Z')), '2026-11-20');
});

test('editing only the title leaves every other field untouched (absent is not the same as cleared)', () => {
  const parsed = updateFileSchema.safeParse({ title: 'Only the title' });
  assert.equal(parsed.success, true);
  assert.deepEqual(Object.keys(parsed.data), ['title']);
  assert.equal(updateFileSchema.safeParse({}).success, false);
  // ...but an explicit blank clears the field.
  assert.equal(updateFileSchema.safeParse({ description: '' }).data.description, null);
});
