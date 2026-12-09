process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';
process.env.CLIENT_URL ||= 'http://localhost:5173';
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.SCHOOL_TIMEZONE = 'Asia/Dhaka';

const test = require('node:test');
const assert = require('node:assert/strict');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const dates = require('../../src/utils/dates');
const timetable = require('../../src/services/timetable.service');
const leave = require('../../src/services/leave.service');
const { periodsSchema, sectionTimetableSchema, substitutionSchema } = require('../../src/validators/timetable.schema');

async function withDb(client, run) {
  const previous = DatabaseConnection.instance;
  DatabaseConnection.instance = { getClient: () => client };
  try { return await run(); } finally { DatabaseConnection.instance = previous; }
}
const admin = { id: 'admin', role: 'ADMIN', name: 'Ada' };
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('dates: week starts on Sunday, real calendar days only', () => {
  assert.equal(dates.weekStart('2026-11-28'), '2026-11-22'); // Saturday -> the Sunday before
  assert.equal(dates.weekStart('2026-11-22'), '2026-11-22');
  assert.equal(dates.dayOfWeek('2026-11-22'), 0);
  assert.equal(dates.addDays('2026-12-30', 3), '2027-01-02');
  assert.throws(() => dates.parseDay('2026-02-30'), { statusCode: 400 });
  assert.throws(() => dates.parseDay('tomorrow'), { statusCode: 400 });
});

test('validators: periods and lessons are range-checked', () => {
  assert.equal(periodsSchema.safeParse({ periods: [{ number: 1, startTime: '08:00', endTime: '08:45' }] }).success, true);
  assert.equal(periodsSchema.safeParse({ periods: [{ number: 13, startTime: '08:00', endTime: '08:45' }] }).success, false);
  assert.equal(periodsSchema.safeParse({ periods: [{ number: 1, startTime: '8am', endTime: '08:45' }] }).success, false);
  assert.equal(sectionTimetableSchema.safeParse({ entries: [{ dayOfWeek: 7, periodNumber: 1 }] }).success, false);
  assert.equal(substitutionSchema.safeParse({ entryId: uuid(1), date: '2026-11-29' }).success, true);
  assert.equal(substitutionSchema.safeParse({ entryId: 'nope', date: '2026-11-29' }).success, false);
});

test('bell schedule: overlaps, backwards times and removing a used period are refused', async () => {
  const client = { timetableEntry: { count: async () => 0 }, timetablePeriod: {} };
  await withDb(client, async () => {
    await assert.rejects(timetable.savePeriods(admin, { periods: [{ number: 1, startTime: '09:00', endTime: '08:00', isBreak: false }] }), { statusCode: 400 });
    await assert.rejects(timetable.savePeriods(admin, { periods: [
      { number: 1, startTime: '08:00', endTime: '09:00', isBreak: false },
      { number: 2, startTime: '08:30', endTime: '09:30', isBreak: false },
    ] }), { statusCode: 400 });
    await assert.rejects(timetable.savePeriods(admin, { periods: [
      { number: 1, startTime: '08:00', endTime: '09:00', isBreak: false },
      { number: 1, startTime: '09:00', endTime: '10:00', isBreak: false },
    ] }), { statusCode: 400 });
  });
  await withDb({ timetableEntry: { count: async () => 4 } }, async () => {
    await assert.rejects(timetable.savePeriods(admin, { periods: [{ number: 1, startTime: '08:00', endTime: '09:00', isBreak: false }] }), { statusCode: 409 });
  });
});

function editClient({ existingElsewhere = [], teachers = [{ id: uuid(2), name: 'Tess' }], subjectCount = 1, periods }) {
  const calls = { upserts: [], deletes: [] };
  const client = {
    teacherAssignment: { findMany: async () => [] },
    section: {
      findUnique: async () => ({ id: uuid(9), name: 'A', classId: uuid(8), classTeacherId: uuid(7), schoolClass: { name: 'Class 5' } }),
      findFirst: async () => ({ id: uuid(9), name: 'A', classId: uuid(8), classTeacherId: uuid(7), schoolClass: { name: 'Class 5' } }),
    },
    timetablePeriod: { findMany: async () => periods || [{ number: 1, isBreak: false }, { number: 2, isBreak: true }, { number: 3, isBreak: false }] },
    subject: { count: async () => subjectCount },
    user: { findMany: async ({ where }) => (where.role?.in ? teachers : [{ id: 'stu' }]) },
    timetableEntry: {
      findMany: async (args) => (args.select?.substitutions || args.where?.sectionId?.not ? existingElsewhere : []),
      deleteMany: async (a) => { calls.deletes.push(a); },
      upsert: async (a) => { calls.upserts.push(a); return a; },
    },
    timetableSubstitution: { findMany: async () => [] },
    $transaction: async (ops) => Promise.all(ops),
    notification: { createManyAndReturn: async () => [] },
    auditLog: { create: async () => ({}) },
  };
  return { client, calls };
}

test('section timetable: only leadership or that section\'s class teacher may edit; teachers cannot be double-booked', async () => {
  const entry = { dayOfWeek: 0, periodNumber: 1, subjectId: uuid(3), teacherId: uuid(2) };
  const { client, calls } = editClient({});
  await withDb(client, async () => {
    await assert.rejects(timetable.saveSectionTimetable({ id: uuid(5), role: 'TEACHER', name: 'T' }, uuid(9), { entries: [entry] }), { statusCode: 403 });
    await assert.rejects(timetable.saveSectionTimetable(admin, uuid(9), { entries: [{ ...entry, periodNumber: 2 }] }), { statusCode: 400 }); // a break
    await assert.rejects(timetable.saveSectionTimetable(admin, uuid(9), { entries: [entry, entry] }), { statusCode: 400 }); // duplicate slot
    await timetable.saveSectionTimetable({ id: uuid(7), role: 'CLASS_TEACHER', name: 'Ct' }, uuid(9), { entries: [entry] });
  });
  assert.equal(calls.upserts.length, 1, 'lessons are upserted so ids (and substitutions) are kept');

  const clash = editClient({ existingElsewhere: [{ teacherId: uuid(2), dayOfWeek: 0, periodNumber: 1, section: { name: 'B', schoolClass: { name: 'Class 6' } } }] });
  await withDb(clash.client, async () => {
    await assert.rejects(timetable.saveSectionTimetable(admin, uuid(9), { entries: [entry] }), (error) => error.statusCode === 409 && /Tess is already teaching Class 6 B on Sunday, period 1/.test(error.message));
  });
  assert.equal(clash.calls.upserts.length, 0);

  const wrongSubject = editClient({ subjectCount: 0 });
  await withDb(wrongSubject.client, async () => {
    await assert.rejects(timetable.saveSectionTimetable(admin, uuid(9), { entries: [entry] }), { statusCode: 400 });
  });
});

function substitutionClient({ busy = [], covering = [], leaves = [] } = {}) {
  const saved = [];
  const client = {
    timetableEntry: {
      findUnique: async () => ({ id: uuid(1), sectionId: uuid(9), dayOfWeek: dates.dayOfWeek('2099-01-04'), periodNumber: 2, subject: { name: 'Maths' }, teacher: { id: uuid(2), name: 'Tess' }, section: { id: uuid(9), name: 'A', schoolClass: { name: 'Class 5' } } }),
      findMany: async () => busy.map((teacherId) => ({ teacherId, substitutions: [] })),
    },
    timetableSubstitution: {
      findMany: async () => covering.map((substituteId) => ({ substituteId })),
      upsert: async (args) => { saved.push(args); return { id: 'sub1', entryId: uuid(1), date: args.create.date, cancelled: args.create.cancelled, note: null, substitute: null }; },
    },
    user: { findMany: async ({ where }) => (where.role?.in ? [{ id: uuid(2), name: 'Tess' }, { id: uuid(4), name: 'Sam' }, { id: uuid(6), name: 'Lia' }] : [{ id: 'stu' }]) },
    staffLeave: { findMany: async () => leaves },
    notification: { createManyAndReturn: async () => [] },
    auditLog: { create: async () => ({}) },
  };
  return { client, saved };
}

test('substitutions: only free teachers on the right weekday; cancellation needs no substitute; the past is refused', async () => {
  const date = '2099-01-04'; // a Sunday
  const { client, saved } = substitutionClient({ busy: [uuid(4)], leaves: [{ userId: uuid(6), fromDate: new Date('2099-01-01T00:00:00Z'), toDate: new Date('2099-01-10T00:00:00Z') }] });
  await withDb(client, async () => {
    const free = await timetable.availableTeachers(admin, { date, period: 2 });
    assert.deepEqual(free.map((teacher) => teacher.name), ['Tess'], 'Sam teaches that period, Lia is on leave');
    await assert.rejects(timetable.createSubstitution(admin, { entryId: uuid(1), date, cancelled: false, substituteId: uuid(4) }), { statusCode: 409 });
    await assert.rejects(timetable.createSubstitution(admin, { entryId: uuid(1), date, cancelled: false, substituteId: uuid(6) }), { statusCode: 409 });
    await assert.rejects(timetable.createSubstitution(admin, { entryId: uuid(1), date, cancelled: false }), { statusCode: 400 });
    await assert.rejects(timetable.createSubstitution(admin, { entryId: uuid(1), date: '2099-01-05', cancelled: true }), { statusCode: 400 }); // wrong weekday
    await assert.rejects(timetable.createSubstitution(admin, { entryId: uuid(1), date: '2000-01-02', cancelled: true }), { statusCode: 400 }); // past
    await timetable.createSubstitution(admin, { entryId: uuid(1), date, cancelled: true });
  });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].create.cancelled, true);
  assert.equal(saved[0].create.substituteId, null);
});

test('my week: staff see covering, covered and cancelled lessons and their leave', async () => {
  const sunday = '2026-11-22';
  const me = { id: uuid(2), role: 'TEACHER', name: 'Tess' };
  const slot = (id, day, period, substitutions = []) => ({ id, sectionId: uuid(9), dayOfWeek: day, periodNumber: period, room: null, subject: { id: 's', name: 'Maths' }, teacher: { id: me.id, name: me.name }, section: { id: uuid(9), name: 'A', schoolClass: { name: 'Class 5' } }, substitutions });
  const client = {
    timetablePeriod: { findMany: async () => [] },
    timetableEntry: {
      findMany: async () => [
        slot('regular', 0, 1),
        slot('covered', 1, 1, [{ id: 'x', date: new Date('2026-11-23T00:00:00Z'), cancelled: false, note: null, substitute: { id: 'o', name: 'Omar' } }]),
        slot('cancelled', 2, 1, [{ id: 'y', date: new Date('2026-11-24T00:00:00Z'), cancelled: true, note: 'Sports day', substitute: null }]),
      ],
    },
    timetableSubstitution: { findMany: async () => [{ id: 'z', date: new Date('2026-11-25T00:00:00Z'), cancelled: false, note: null, substitute: { id: me.id, name: me.name }, entry: { ...slot('other', 3, 2), teacher: { id: 'o', name: 'Omar' } } }] },
    staffLeave: { findMany: async () => [{ userId: me.id, fromDate: new Date('2026-11-26T00:00:00Z'), toDate: new Date('2026-11-26T00:00:00Z') }] },
  };
  const week = await withDb(client, () => timetable.getMyWeek(me, sunday));
  assert.equal(week.kind, 'staff');
  assert.deepEqual(week.slots.map((row) => `${row.date}:${row.kind}`), [
    '2026-11-22:regular', '2026-11-23:covered', '2026-11-24:cancelled', '2026-11-25:covering',
  ]);
  assert.equal(week.slots[1].coveredBy.name, 'Omar');
  assert.deepEqual(week.leave, [{ fromDate: '2026-11-26', toDate: '2026-11-26' }]);
});

test('leave: staff only, no overlaps, cannot decide your own, only leadership lists everyone', async () => {
  const teacher = { id: uuid(2), role: 'TEACHER', name: 'Tess' };
  let created;
  const client = {
    staffLeave: {
      count: async () => 0,
      create: async ({ data }) => { created = data; return { id: 'l1', ...data, status: 'PENDING', user: { id: teacher.id, name: 'Tess', role: 'TEACHER' } }; },
      findUnique: async () => ({ id: 'l1', userId: teacher.id, status: 'PENDING', fromDate: new Date('2099-01-01T00:00:00Z'), toDate: new Date('2099-01-02T00:00:00Z') }),
      findMany: async ({ where }) => { client.lastWhere = where; return []; },
      update: async ({ data }) => ({ id: 'l1', ...data, fromDate: new Date('2099-01-01T00:00:00Z'), toDate: new Date('2099-01-02T00:00:00Z'), user: { id: teacher.id, name: 'Tess', role: 'TEACHER' } }),
    },
    user: { findMany: async () => [{ id: 'admin' }] },
    notification: { createManyAndReturn: async () => [] },
    auditLog: { create: async () => ({}) },
  };
  await withDb(client, async () => {
    await assert.rejects(leave.applyForLeave({ id: 's', role: 'STUDENT', name: 'S' }, { fromDate: '2099-01-01', toDate: '2099-01-02', reason: 'x' }), { statusCode: 403 });
    await assert.rejects(leave.applyForLeave(teacher, { fromDate: '2099-01-03', toDate: '2099-01-02', reason: 'abc' }), { statusCode: 400 });
    await assert.rejects(leave.applyForLeave(teacher, { fromDate: '2000-01-01', toDate: '2000-01-02', reason: 'abc' }), { statusCode: 400 });
    await assert.rejects(leave.applyForLeave(teacher, { fromDate: '2099-01-01', toDate: '2099-06-30', reason: 'abc' }), { statusCode: 400 });
    const result = await leave.applyForLeave(teacher, { fromDate: '2099-01-01', toDate: '2099-01-02', reason: 'Family event' });
    assert.equal(result.leave.fromDate, '2099-01-01');
    assert.equal(created.userId, teacher.id);
    await assert.rejects(leave.decideLeave(teacher, 'l1', { status: 'APPROVED' }), { statusCode: 403 });
    const decided = await leave.decideLeave(admin, 'l1', { status: 'APPROVED', note: 'ok' });
    assert.equal(decided.leave.status, 'APPROVED');
    await leave.listLeaves(teacher);
    assert.equal(client.lastWhere.userId, teacher.id, 'teachers only list their own');
    await leave.listLeaves(admin);
    assert.ok(!client.lastWhere.userId, 'leadership lists everyone');
  });
});
