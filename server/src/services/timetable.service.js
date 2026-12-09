const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const scopeService = require('./scope.service');
const notificationService = require('./notification.service');
const auditService = require('./audit.service');
const {
  todayString, parseDay, addDays, dayOfWeek, weekStart,
} = require('../utils/dates');

const db = () => DatabaseConnection.getInstance().getClient();

const TEACHING_ROLES = scopeService.TEACHING_ROLES;
const isLeader = (user) => scopeService.isLeadership(user);
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const ENTRY_DETAILS = {
  id: true,
  sectionId: true,
  dayOfWeek: true,
  periodNumber: true,
  room: true,
  subject: { select: { id: true, name: true, code: true } },
  teacher: { select: { id: true, name: true } },
};
const SUBSTITUTION_DETAILS = {
  id: true,
  entryId: true,
  date: true,
  cancelled: true,
  note: true,
  substitute: { select: { id: true, name: true } },
};

const dayString = (date) => date.toISOString().slice(0, 10);
const timeToMinutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));

// ---------- the bell schedule ----------

async function getPeriods() {
  return db().timetablePeriod.findMany({ orderBy: { number: 'asc' } });
}

/** Replaces the whole bell schedule. Periods that already hold lessons cannot be removed. */
async function savePeriods(user, { periods }) {
  const sorted = [...periods].sort((a, b) => a.number - b.number);
  if (new Set(sorted.map((period) => period.number)).size !== sorted.length) {
    throw new AppError('Each period number can only be used once.', 400);
  }
  let previousEnd = -1;
  for (const period of sorted) {
    const start = timeToMinutes(period.startTime);
    const end = timeToMinutes(period.endTime);
    if (end <= start) throw new AppError(`Period ${period.number} must end after it starts.`, 400);
    if (start < previousEnd) throw new AppError(`Period ${period.number} starts before the previous period ends.`, 400);
    previousEnd = end;
  }

  const keep = sorted.map((period) => period.number);
  const inUse = await db().timetableEntry.count({ where: { periodNumber: { notIn: keep } } });
  if (inUse) throw new AppError('Some lessons are scheduled in a period you are removing. Clear or move them first.', 409);
  const lessonsInBreaks = sorted.filter((period) => period.isBreak).map((period) => period.number);
  if (lessonsInBreaks.length && await db().timetableEntry.count({ where: { periodNumber: { in: lessonsInBreaks } } })) {
    throw new AppError('A period with lessons cannot be marked as a break.', 409);
  }

  await db().$transaction([
    db().timetablePeriod.deleteMany({ where: { number: { notIn: keep } } }),
    ...sorted.map((period) => db().timetablePeriod.upsert({
      where: { number: period.number },
      create: { number: period.number, label: period.label || null, startTime: period.startTime, endTime: period.endTime, isBreak: period.isBreak },
      update: { label: period.label || null, startTime: period.startTime, endTime: period.endTime, isBreak: period.isBreak },
    })),
  ]);
  auditService.record({
    actor: user, action: 'TIMETABLE_CHANGED', entityType: 'Timetable', summary: `${user.name} saved the bell schedule (${sorted.length} periods).`,
  }).catch(() => {});
  return { periods: await getPeriods() };
}

// ---------- reading ----------

async function approvedLeaves(userIds, fromDay, toDay) {
  if (!userIds.length) return [];
  return db().staffLeave.findMany({
    where: {
      userId: { in: userIds },
      status: 'APPROVED',
      fromDate: { lte: parseDay(toDay) },
      toDate: { gte: parseDay(fromDay) },
    },
    select: { userId: true, fromDate: true, toDate: true },
  });
}

const onLeaveOn = (leaves, userId, day) => leaves.some((leave) => (
  leave.userId === userId && dayString(leave.fromDate) <= day && dayString(leave.toDate) >= day
));

/** Anyone who is not limited to their own section (leadership and assistants) may read any class timetable. */
async function assertCanReadSection(user, sectionId) {
  if (isLeader(user) || user.role === 'ASSISTANT') {
    const section = await db().section.findUnique({
      where: { id: sectionId },
      select: { id: true, name: true, classId: true, classTeacherId: true, schoolClass: { select: { id: true, name: true, academicYear: true } }, classTeacher: { select: { id: true, name: true } } },
    });
    if (!section) throw new AppError('Section not found.', 404);
    return section;
  }
  return scopeService.assertSectionAccess(user, sectionId);
}

async function getSectionWeek(user, sectionId, date = todayString()) {
  const section = await assertCanReadSection(user, sectionId);
  const start = weekStart(date);
  const end = addDays(start, 6);
  const [periods, entries, substitutions] = await Promise.all([
    getPeriods(),
    db().timetableEntry.findMany({
      where: { sectionId },
      select: ENTRY_DETAILS,
      orderBy: [{ dayOfWeek: 'asc' }, { periodNumber: 'asc' }],
    }),
    db().timetableSubstitution.findMany({
      where: { entry: { sectionId }, date: { gte: parseDay(start), lte: parseDay(end) } },
      select: SUBSTITUTION_DETAILS,
    }),
  ]);
  return {
    section, periods, weekStart: start, weekEnd: end, entries,
    substitutions: substitutions.map((row) => ({ ...row, date: dayString(row.date) })),
  };
}

/**
 * "My timetable".
 *  - Students get their own section's week.
 *  - Staff get every lesson they teach, with the one-day changes laid over the week: lessons they are covering
 *    for someone else, lessons someone else is covering for them, cancellations and their own approved leave.
 */
async function getMyWeek(user, date = todayString()) {
  if (user.role === 'STUDENT') {
    const sectionId = await scopeService.studentSectionId(user.id);
    if (!sectionId) return { kind: 'student', weekStart: weekStart(date), weekEnd: addDays(weekStart(date), 6), periods: await getPeriods(), entries: [], substitutions: [], section: null };
    return { kind: 'student', ...await getSectionWeek(user, sectionId, date) };
  }

  const start = weekStart(date);
  const end = addDays(start, 6);
  const range = { gte: parseDay(start), lte: parseDay(end) };
  const slotInclude = { ...ENTRY_DETAILS, section: { select: { id: true, name: true, schoolClass: { select: { name: true } } } } };
  const [periods, own, covering, leaves] = await Promise.all([
    getPeriods(),
    db().timetableEntry.findMany({
      where: { teacherId: user.id },
      select: { ...slotInclude, substitutions: { where: { date: range }, select: SUBSTITUTION_DETAILS } },
      orderBy: [{ dayOfWeek: 'asc' }, { periodNumber: 'asc' }],
    }),
    db().timetableSubstitution.findMany({
      where: { substituteId: user.id, date: range },
      select: { ...SUBSTITUTION_DETAILS, entry: { select: slotInclude } },
    }),
    approvedLeaves([user.id], start, end),
  ]);

  const slots = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const day = addDays(start, offset);
    const weekday = dayOfWeek(day);
    for (const entry of own.filter((row) => row.dayOfWeek === weekday)) {
      const change = entry.substitutions.find((row) => dayString(row.date) === day);
      const { substitutions: _ignored, ...base } = entry;
      slots.push({
        ...base,
        date: day,
        kind: !change ? 'regular' : change.cancelled ? 'cancelled' : 'covered',
        coveredBy: change?.substitute || null,
        note: change?.note || null,
        onLeave: onLeaveOn(leaves, user.id, day),
      });
    }
    for (const change of covering.filter((row) => dayString(row.date) === day)) {
      slots.push({ ...change.entry, date: day, kind: 'covering', note: change.note, coveredBy: null, onLeave: false });
    }
  }
  slots.sort((a, b) => (a.date === b.date ? a.periodNumber - b.periodNumber : a.date.localeCompare(b.date)));
  return { kind: 'staff', weekStart: start, weekEnd: end, periods, slots, leave: leaves.map((leave) => ({ fromDate: dayString(leave.fromDate), toDate: dayString(leave.toDate) })) };
}

// ---------- writing a section's weekly timetable ----------

async function assertCanEditSection(user, sectionId) {
  const section = await db().section.findUnique({
    where: { id: sectionId },
    select: { id: true, name: true, classId: true, classTeacherId: true, schoolClass: { select: { name: true } } },
  });
  if (!section) throw new AppError('Section not found.', 404);
  if (!isLeader(user) && section.classTeacherId !== user.id) {
    throw new AppError('Only an administrator, the principal or the class teacher can change this timetable.', 403);
  }
  return section;
}

/**
 * Saves the whole week for one section. Lessons that keep their day and period keep their id, so any
 * one-day substitutions already arranged for them survive. A teacher cannot be in two sections at once.
 */
async function saveSectionTimetable(user, sectionId, { entries }) {
  const section = await assertCanEditSection(user, sectionId);
  const periods = await getPeriods();
  if (!periods.length) throw new AppError('Set up the school periods first.', 409);
  const lessonPeriods = new Set(periods.filter((period) => !period.isBreak).map((period) => period.number));

  const seen = new Set();
  for (const entry of entries) {
    const key = `${entry.dayOfWeek}:${entry.periodNumber}`;
    if (seen.has(key)) throw new AppError(`${DAY_NAMES[entry.dayOfWeek]} period ${entry.periodNumber} is listed twice.`, 400);
    seen.add(key);
    if (!lessonPeriods.has(entry.periodNumber)) throw new AppError(`Period ${entry.periodNumber} is not a lesson period.`, 400);
  }

  const subjectIds = [...new Set(entries.map((entry) => entry.subjectId).filter(Boolean))];
  if (subjectIds.length) {
    const found = await db().subject.count({ where: { id: { in: subjectIds }, classId: section.classId } });
    if (found !== subjectIds.length) throw new AppError('Every subject must belong to this class.', 400);
  }

  const teacherIds = [...new Set(entries.map((entry) => entry.teacherId).filter(Boolean))];
  if (teacherIds.length) {
    const teachers = await db().user.findMany({
      where: { id: { in: teacherIds }, role: { in: TEACHING_ROLES }, status: 'ACTIVE' },
      select: { id: true, name: true },
    });
    if (teachers.length !== teacherIds.length) throw new AppError('Every teacher must be an active teacher or class teacher.', 400);
    const names = new Map(teachers.map((teacher) => [teacher.id, teacher.name]));
    const clashes = await db().timetableEntry.findMany({
      where: { teacherId: { in: teacherIds }, sectionId: { not: sectionId } },
      select: { teacherId: true, dayOfWeek: true, periodNumber: true, section: { select: { name: true, schoolClass: { select: { name: true } } } } },
    });
    for (const entry of entries.filter((row) => row.teacherId)) {
      const clash = clashes.find((row) => row.teacherId === entry.teacherId && row.dayOfWeek === entry.dayOfWeek && row.periodNumber === entry.periodNumber);
      if (clash) {
        throw new AppError(`${names.get(entry.teacherId)} is already teaching ${clash.section.schoolClass.name} ${clash.section.name} on ${DAY_NAMES[entry.dayOfWeek]}, period ${entry.periodNumber}.`, 409);
      }
    }
  }

  const keep = entries.map((entry) => ({ dayOfWeek: entry.dayOfWeek, periodNumber: entry.periodNumber }));
  await db().$transaction([
    db().timetableEntry.deleteMany({
      where: {
        sectionId,
        ...(keep.length ? { NOT: { OR: keep } } : {}),
      },
    }),
    ...entries.map((entry) => db().timetableEntry.upsert({
      where: { sectionId_dayOfWeek_periodNumber: { sectionId, dayOfWeek: entry.dayOfWeek, periodNumber: entry.periodNumber } },
      create: { sectionId, dayOfWeek: entry.dayOfWeek, periodNumber: entry.periodNumber, subjectId: entry.subjectId || null, teacherId: entry.teacherId || null, room: entry.room || null },
      update: { subjectId: entry.subjectId || null, teacherId: entry.teacherId || null, room: entry.room || null },
    })),
  ]);

  auditService.record({
    actor: user, action: 'TIMETABLE_CHANGED', entityType: 'Section', entityId: sectionId,
    summary: `${user.name} saved the timetable of ${section.schoolClass.name} ${section.name} (${entries.length} lessons).`,
  }).catch(() => {});
  const students = await db().user.findMany({ where: { sectionId, role: 'STUDENT', status: 'ACTIVE' }, select: { id: true } });
  notificationService.notify([...students.map((student) => student.id), ...teacherIds], {
    type: 'TIMETABLE',
    title: `Timetable updated: ${section.schoolClass.name} ${section.name}`,
    link: '/app/timetable',
  }).catch(() => {});
  return getSectionWeek(user, sectionId);
}

// ---------- substitutions ----------

/** Teachers who are free for a given day and period: no lesson of their own, not covering, not on leave. */
async function availableTeachers(user, { date, period }) {
  const weekday = dayOfWeek(date);
  const day = parseDay(date);
  const [teachers, lessons, covering] = await Promise.all([
    db().user.findMany({ where: { role: { in: TEACHING_ROLES }, status: 'ACTIVE' }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    db().timetableEntry.findMany({
      where: { dayOfWeek: weekday, periodNumber: period, teacherId: { not: null } },
      select: { teacherId: true, substitutions: { where: { date: day }, select: { id: true } } },
    }),
    db().timetableSubstitution.findMany({
      where: { date: day, substituteId: { not: null }, cancelled: false, entry: { periodNumber: period } },
      select: { substituteId: true },
    }),
  ]);
  const leaves = await approvedLeaves(teachers.map((teacher) => teacher.id), date, date);
  // A teacher whose own lesson is already covered by someone else (or cancelled) is free for that period.
  const busy = new Set([
    ...lessons.filter((lesson) => !lesson.substitutions.length).map((lesson) => lesson.teacherId),
    ...covering.map((row) => row.substituteId),
  ]);
  return teachers.filter((teacher) => !busy.has(teacher.id) && !onLeaveOn(leaves, teacher.id, date));
}

async function createSubstitution(user, { entryId, date, cancelled, substituteId, note }) {
  const entry = await db().timetableEntry.findUnique({
    where: { id: entryId },
    select: { ...ENTRY_DETAILS, section: { select: { id: true, name: true, schoolClass: { select: { name: true } } } } },
  });
  if (!entry) throw new AppError('Lesson not found.', 404);
  if (dayOfWeek(date) !== entry.dayOfWeek) throw new AppError(`That lesson is on ${DAY_NAMES[entry.dayOfWeek]}s, not ${DAY_NAMES[dayOfWeek(date)]}.`, 400);
  if (date < todayString()) throw new AppError('Substitutions cannot be arranged for a day that has passed.', 400);

  if (!cancelled) {
    if (!substituteId) throw new AppError('Choose who is taking this lesson, or mark it cancelled.', 400);
    if (substituteId === entry.teacher?.id) throw new AppError('The lesson already belongs to that teacher.', 400);
    const free = await availableTeachers(user, { date, period: entry.periodNumber });
    if (!free.some((teacher) => teacher.id === substituteId)) {
      throw new AppError('That teacher is teaching, covering or on leave in this period.', 409);
    }
  }

  const data = {
    cancelled: Boolean(cancelled),
    substituteId: cancelled ? null : substituteId,
    note: note || null,
    createdById: user.id,
  };
  const saved = await db().timetableSubstitution.upsert({
    where: { entryId_date: { entryId, date: parseDay(date) } },
    create: { entryId, date: parseDay(date), ...data },
    update: data,
    select: SUBSTITUTION_DETAILS,
  });

  const where = `${entry.section.schoolClass.name} ${entry.section.name}, period ${entry.periodNumber}, ${date}`;
  const students = await db().user.findMany({ where: { sectionId: entry.sectionId, role: 'STUDENT', status: 'ACTIVE' }, select: { id: true } });
  notificationService.notify(students.map((student) => student.id), {
    type: 'TIMETABLE',
    title: cancelled ? 'A lesson is cancelled' : 'A lesson has a different teacher',
    body: `${entry.subject?.name || 'Lesson'}: ${where}${note ? ` (${note})` : ''}`,
    link: '/app/timetable',
  }).catch(() => {});
  notificationService.notify([substituteId, entry.teacher?.id], {
    type: 'TIMETABLE',
    title: cancelled ? 'Your lesson is cancelled' : 'Substitution arranged',
    body: `${entry.subject?.name || 'Lesson'}: ${where}`,
    link: '/app/timetable',
  }).catch(() => {});
  auditService.record({
    actor: user, action: 'SUBSTITUTION_CHANGED', entityType: 'Timetable', entityId: saved.id,
    summary: `${user.name} ${cancelled ? 'cancelled' : 'arranged cover for'} ${where}.`,
  }).catch(() => {});
  return { substitution: { ...saved, date } };
}

async function deleteSubstitution(user, id) {
  const row = await db().timetableSubstitution.findUnique({ where: { id }, select: { id: true, date: true } });
  if (!row) throw new AppError('Substitution not found.', 404);
  await db().timetableSubstitution.delete({ where: { id } });
  auditService.record({
    actor: user, action: 'SUBSTITUTION_CHANGED', entityType: 'Timetable', entityId: id, summary: `${user.name} removed a substitution on ${dayString(row.date)}.`,
  }).catch(() => {});
  return { id };
}

async function listSubstitutions(_user, { from, to } = {}) {
  const start = from || todayString();
  const end = to || addDays(start, 13);
  const rows = await db().timetableSubstitution.findMany({
    where: { date: { gte: parseDay(start), lte: parseDay(end) } },
    select: { ...SUBSTITUTION_DETAILS, entry: { select: { ...ENTRY_DETAILS, section: { select: { id: true, name: true, schoolClass: { select: { name: true } } } } } } },
    orderBy: [{ date: 'asc' }],
  });
  return { from: start, to: end, substitutions: rows.map((row) => ({ ...row, date: dayString(row.date) })) };
}

/** Lessons of teachers on approved leave that nobody is covering yet: the to-do list for arranging substitutes. */
async function listUncovered(_user, { from, to } = {}) {
  const start = from || todayString();
  const end = to || addDays(start, 13);
  const leaves = await db().staffLeave.findMany({
    where: { status: 'APPROVED', fromDate: { lte: parseDay(end) }, toDate: { gte: parseDay(start) } },
    select: { userId: true, fromDate: true, toDate: true, user: { select: { id: true, name: true } } },
  });
  if (!leaves.length) return { from: start, to: end, lessons: [] };
  const entries = await db().timetableEntry.findMany({
    where: { teacherId: { in: [...new Set(leaves.map((leave) => leave.userId))] } },
    select: { ...ENTRY_DETAILS, section: { select: { id: true, name: true, schoolClass: { select: { name: true } } } }, substitutions: { where: { date: { gte: parseDay(start), lte: parseDay(end) } }, select: { date: true } } },
  });
  const lessons = [];
  for (let offset = 0; addDays(start, offset) <= end; offset += 1) {
    const day = addDays(start, offset);
    for (const entry of entries.filter((row) => row.dayOfWeek === dayOfWeek(day))) {
      if (!onLeaveOn(leaves, entry.teacher.id, day)) continue;
      if (entry.substitutions.some((row) => dayString(row.date) === day)) continue;
      const { substitutions: _ignored, ...rest } = entry;
      lessons.push({ ...rest, date: day });
    }
  }
  lessons.sort((a, b) => a.date.localeCompare(b.date) || a.periodNumber - b.periodNumber);
  return { from: start, to: end, lessons };
}

module.exports = {
  DAY_NAMES,
  getPeriods, savePeriods, getSectionWeek, getMyWeek, saveSectionTimetable,
  availableTeachers, createSubstitution, deleteSubstitution, listSubstitutions, listUncovered,
};
