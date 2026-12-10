const { sendMail } = require('../utils/mailer');
const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const { env } = require('../config/env');
const auditService = require('./audit.service');
const notificationService = require('./notification.service');

const db = () => DatabaseConnection.getInstance().getClient();
const DAY_MS = 86400000;
const STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'EXCUSED'];
const LEADERSHIP = ['ADMIN', 'PRINCIPAL'];
const TEACHING = ['TEACHER', 'CLASS_TEACHER'];

// ---------- dates ----------
/** Today's calendar date at the school (not the server), as YYYY-MM-DD. */
function todayString(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: env.SCHOOL_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function localTimeString(now = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: env.SCHOOL_TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
}
const toDate = (value) => new Date(`${value}T00:00:00.000Z`);
const toDateString = (date) => date.toISOString().slice(0, 10);
const addDays = (value, days) => toDateString(new Date(toDate(value).getTime() + days * DAY_MS));

function resolveRange({ from, to }, defaultDays = 90) {
  const end = to || todayString();
  const start = from || addDays(end, -(defaultDays - 1));
  if (start > end) throw new AppError('The start date must be on or before the end date.', 400);
  if ((toDate(end) - toDate(start)) / DAY_MS > 366) throw new AppError('Choose a range of one year or less.', 400);
  return { from: start, to: end };
}

// ---------- periods ----------
// period 0 is the whole-day register; 1..MAX_PERIOD are single teaching periods taken by the subject teacher.
const MAX_PERIOD = 12;

/**
 * Reduce per-period records to one status per student per day, so percentages count days, not periods.
 * A whole-day register (period 0) wins. Otherwise the day is ABSENT when the student missed half or more of
 * the (non-excused) periods recorded, LATE when any period was late, EXCUSED when every period was excused.
 */
function collapseDays(records) {
  const groups = new Map();
  for (const record of records) {
    const key = `${record.studentId}|${record.date instanceof Date ? toDateString(record.date) : record.date}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  return [...groups.values()].map((rows) => {
    const whole = rows.find((row) => (row.period ?? 0) === 0);
    const periods = rows.filter((row) => (row.period ?? 0) > 0).sort((a, b) => a.period - b.period);
    let status;
    if (whole) {
      status = whole.status;
    } else {
      const counted = periods.filter((row) => row.status !== 'EXCUSED');
      if (!counted.length) status = 'EXCUSED';
      else if (counted.filter((row) => row.status === 'ABSENT').length / counted.length >= 0.5) status = 'ABSENT';
      else if (counted.some((row) => row.status === 'LATE')) status = 'LATE';
      else status = 'PRESENT';
    }
    const first = whole || periods[0];
    return {
      studentId: first.studentId, date: first.date, status, remark: first.remark,
      periods: periods.map((row) => ({ period: row.period, status: row.status })),
    };
  });
}

// ---------- summaries ----------
function summarize(records) {
  const counts = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
  for (const record of records) counts[record.status] += 1;
  const total = records.length;
  // Excused days are not held against the student: percentage = (present + late) / (days - excused).
  const counted = total - counts.EXCUSED;
  const percentage = counted > 0 ? Math.round(((counts.PRESENT + counts.LATE) / counted) * 1000) / 10 : null;
  return { total, counts, percentage, belowThreshold: percentage != null && percentage < env.ATTENDANCE_WARNING_PERCENT };
}

// ---------- scope ----------
async function hasModify(user) {
  const permission = await db().permission.findUnique({
    where: { role_module: { role: user.role, module: 'ATTENDANCE' } },
    select: { canModify: true },
  });
  return Boolean(permission?.canModify);
}

async function isClassTeacherOf(user, sectionId) {
  const section = await db().section.findFirst({ where: { id: sectionId, classTeacherId: user.id }, select: { id: true } });
  return Boolean(section);
}

const SECTION_SELECT = {
  id: true,
  name: true,
  classId: true,
  schoolClass: { select: { name: true, academicYear: true } },
  _count: { select: { students: true } },
};

async function sectionsForUser(user) {
  if (user.role === 'STUDENT') throw new AppError('Students can only view their own attendance.', 403);
  // Assistants have no part in student attendance (they only check themselves in as staff).
  if (user.role === 'ASSISTANT') return [];
  let where = {};
  if (TEACHING.includes(user.role)) {
    const assignments = await db().teacherAssignment.findMany({ where: { teacherId: user.id }, select: { classId: true, sectionId: true } });
    where = {
      OR: [
        { classTeacherId: user.id },
        ...assignments.map(({ classId, sectionId }) => (sectionId ? { id: sectionId } : { classId })),
      ],
    };
  } else if (!LEADERSHIP.includes(user.role)) {
    return [];
  }
  const rows = await db().section.findMany({
    where,
    select: SECTION_SELECT,
    orderBy: [{ schoolClass: { grade: 'asc' } }, { schoolClass: { name: 'asc' } }, { name: 'asc' }],
  });
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    classId: row.classId,
    className: row.schoolClass.name,
    academicYear: row.schoolClass.academicYear,
    studentCount: row._count.students,
  }));
}

async function requireSection(user, sectionId) {
  const sections = await sectionsForUser(user);
  const section = sections.find((row) => row.id === sectionId);
  if (!section) throw new AppError('Section not found, or it is not assigned to you.', 404);
  return section;
}

// ---------- student attendance ----------
async function getSectionSheet(user, sectionId, date, period = 0) {
  const section = await requireSection(user, sectionId);
  const day = date || todayString();
  let [students, records] = await Promise.all([
    db().user.findMany({
      where: { sectionId, role: 'STUDENT', status: 'ACTIVE' },
      select: { id: true, name: true, rollNumber: true },
      orderBy: [{ rollNumber: 'asc' }, { name: 'asc' }],
    }),
    db().attendanceRecord.findMany({ where: { sectionId, date: toDate(day) }, select: { studentId: true, status: true, remark: true, period: true, markedBy: { select: { name: true } } } }),
  ]);
  const markedPeriods = [...new Set(records.map((record) => record.period))].sort((a, b) => a - b);
  records = records.filter((record) => record.period === period);
  const byStudent = new Map(records.map((record) => [record.studentId, record]));
  const rows = students.map((student) => ({
    ...student,
    status: byStudent.get(student.id)?.status || null,
    remark: byStudent.get(student.id)?.remark || '',
  }));
  return {
    section,
    date: day,
    period,
    markedPeriods,
    markedBy: records.find((record) => record.markedBy)?.markedBy?.name || null,
    marked: records.length > 0,
    students: rows,
    summary: summarize(records),
  };
}

/** Best effort: a failed email must never fail the attendance save. */
async function emailGuardians(studentIds, date, section) {
  if (!studentIds.length) return;
  const students = await db().user.findMany({
    where: { id: { in: studentIds }, guardianEmail: { not: null } },
    select: { name: true, guardianEmail: true },
  });
  for (const student of students) {
    try {
      await sendMail({
        to: student.guardianEmail,
        subject: `${student.name} was marked absent on ${date}`,
        text: `Hello,\n\n${student.name} (${section.className} ${section.name}) was marked absent on ${date}.\nIf this is a mistake, please contact the class teacher.\n\n- SmartEDU`,
      });
    } catch (error) {
      require('../core/singletons/Logger').getInstance().warn('Guardian email failed', { error: error.message });
    }
  }
}

async function markSection(user, sectionId, { date, period = 0, records }) {
  const section = await requireSection(user, sectionId);
  const today = todayString();
  if (date > today) throw new AppError('You cannot take attendance for a future date.', 400);
  const ageDays = (toDate(today) - toDate(date)) / DAY_MS;
  if (ageDays > env.ATTENDANCE_EDIT_WINDOW_DAYS && !(await hasModify(user))) {
    throw new AppError(`Attendance older than ${env.ATTENDANCE_EDIT_WINDOW_DAYS} days can only be changed by someone with modify access.`, 403);
  }

  const ids = [...new Set(records.map((record) => record.studentId))];
  if (ids.length !== records.length) throw new AppError('Each student can appear only once.', 400);
  const students = await db().user.findMany({ where: { id: { in: ids }, sectionId, role: 'STUDENT', status: 'ACTIVE' }, select: { id: true } });
  if (students.length !== ids.length) throw new AppError('Every student must be an active student of this section.', 400);

  const day = toDate(date);
  const before = await db().attendanceRecord.findMany({ where: { sectionId, date: day, period }, select: { studentId: true, status: true, markedById: true } });
  const previous = new Map(before.map((row) => [row.studentId, row.status]));

  // There is one record per student per day per period, so a second teacher silently replacing the first one's sheet
  // would be "last save wins". Changing someone else's entries is for the section's class teacher or a user with modify access.
  const touchesOthers = records.some((record) => {
    const existing = before.find((row) => row.studentId === record.studentId);
    return existing && existing.markedById && existing.markedById !== user.id && existing.status !== record.status;
  });
  if (touchesOthers && !(await hasModify(user)) && !(await isClassTeacherOf(user, sectionId))) {
    throw new AppError('This register was already recorded by another teacher. Ask the class teacher to change it.', 403);
  }

  await db().$transaction(records.map((record) => db().attendanceRecord.upsert({
    where: { studentId_date_period: { studentId: record.studentId, date: day, period } },
    create: { studentId: record.studentId, sectionId, date: day, period, status: record.status, remark: record.remark || null, markedById: user.id },
    update: { sectionId, status: record.status, remark: record.remark || null, markedById: user.id },
  })));

  // Let students know about an absence or late arrival, but only when it is news to them.
  const flagged = records.filter((record) => ['ABSENT', 'LATE'].includes(record.status) && previous.get(record.studentId) !== record.status);
  for (const status of ['ABSENT', 'LATE']) {
    const ids2 = flagged.filter((record) => record.status === status).map((record) => record.studentId);
    if (ids2.length) {
      notificationService.notify(ids2, {
        type: 'ATTENDANCE',
        title: `Marked ${status === 'ABSENT' ? 'absent' : 'late'}${period ? ` in period ${period}` : ''} on ${date}`,
        body: 'If this is a mistake, please tell your class teacher.',
        link: `/app/attendance?date=${date}`,
      }).catch(() => {});
    }
  }
  // Guardians who gave an email address hear about a whole-day absence (never about single periods or lateness).
  if (period === 0) {
    emailGuardians(flagged.filter((record) => record.status === 'ABSENT').map((record) => record.studentId), date, section).catch(() => {});
  }
  auditService.record({
    actor: user,
    action: 'ATTENDANCE_MARKED',
    entityType: 'Section',
    entityId: sectionId,
    summary: `${user.name} recorded ${period ? `period ${period}` : 'whole-day'} attendance for ${section.className} ${section.name} on ${date}.`,
    metadata: { date, period, ...summarize(records).counts },
  }).catch(() => {});

  return getSectionSheet(user, sectionId, date, period);
}

async function getSectionReport(user, sectionId, query) {
  const section = await requireSection(user, sectionId);
  const range = resolveRange(query);
  let [students, records] = await Promise.all([
    db().user.findMany({
      where: { sectionId, role: 'STUDENT', status: 'ACTIVE' },
      select: { id: true, name: true, rollNumber: true },
      orderBy: [{ rollNumber: 'asc' }, { name: 'asc' }],
    }),
    db().attendanceRecord.findMany({
      where: { sectionId, date: { gte: toDate(range.from), lte: toDate(range.to) } },
      select: { studentId: true, date: true, status: true, period: true },
    }),
  ]);
  records = collapseDays(records);
  const byStudent = new Map();
  const byDay = new Map();
  for (const record of records) {
    if (!byStudent.has(record.studentId)) byStudent.set(record.studentId, []);
    byStudent.get(record.studentId).push(record);
    const key = toDateString(record.date);
    const day = byDay.get(key) || { date: key, PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 };
    day[record.status] += 1;
    byDay.set(key, day);
  }
  return {
    section,
    range,
    threshold: env.ATTENDANCE_WARNING_PERCENT,
    students: students.map((student) => ({ ...student, ...summarize(byStudent.get(student.id) || []) })),
    days: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
    overall: summarize(records),
  };
}

async function getMyAttendance(user, query) {
  if (user.role !== 'STUDENT') throw new AppError('This view is for students.', 403);
  const range = resolveRange(query);
  const records = await db().attendanceRecord.findMany({
    where: { studentId: user.id, date: { gte: toDate(range.from), lte: toDate(range.to) } },
    select: { studentId: true, date: true, status: true, remark: true, period: true },
    orderBy: { date: 'asc' },
  });
  const days = collapseDays(records).sort((a, b) => a.date - b.date);
  return {
    range,
    threshold: env.ATTENDANCE_WARNING_PERCENT,
    records: days.map((record) => ({ date: toDateString(record.date), status: record.status, remark: record.remark, periods: record.periods })),
    summary: summarize(days),
  };
}

// ---------- staff attendance ----------
function requireStaff(user) {
  if (user.role === 'STUDENT') throw new AppError('Staff attendance is not available to students.', 403);
}
function requireLeadership(user) {
  if (!LEADERSHIP.includes(user.role)) throw new AppError('Only the administrator or principal can manage staff attendance.', 403);
}

async function getMyStaffAttendance(user, query) {
  requireStaff(user);
  const range = resolveRange(query, 30);
  const records = await db().staffAttendance.findMany({
    where: { userId: user.id, date: { gte: toDate(range.from), lte: toDate(range.to) } },
    select: { date: true, status: true, checkInAt: true, checkOutAt: true, remark: true },
    orderBy: { date: 'asc' },
  });
  const rows = records.map((record) => ({ ...record, date: toDateString(record.date) }));
  return {
    range,
    today: rows.find((row) => row.date === todayString()) || null,
    records: rows,
    summary: summarize(rows),
    lateAfter: env.STAFF_LATE_AFTER,
  };
}

async function checkIn(user) {
  requireStaff(user);
  const now = new Date();
  const day = toDate(todayString(now));
  const existing = await db().staffAttendance.findUnique({ where: { userId_date: { userId: user.id, date: day } } });
  if (existing?.checkInAt) return existing;
  const status = localTimeString(now) > env.STAFF_LATE_AFTER ? 'LATE' : 'PRESENT';
  return db().staffAttendance.upsert({
    where: { userId_date: { userId: user.id, date: day } },
    create: { userId: user.id, date: day, status, checkInAt: now, markedById: user.id },
    // A leader may have pre-marked the day (e.g. on leave); checking in overrides that.
    update: { status, checkInAt: now },
  });
}

async function checkOut(user) {
  requireStaff(user);
  const now = new Date();
  const day = toDate(todayString(now));
  const existing = await db().staffAttendance.findUnique({ where: { userId_date: { userId: user.id, date: day } } });
  if (!existing?.checkInAt) throw new AppError('Check in first.', 400);
  return db().staffAttendance.update({ where: { id: existing.id }, data: { checkOutAt: now } });
}

async function getStaffSheet(user, date) {
  requireLeadership(user);
  const day = date || todayString();
  const [staff, records] = await Promise.all([
    db().user.findMany({
      where: { role: { not: 'STUDENT' }, status: 'ACTIVE' },
      select: { id: true, name: true, role: true, institutionalId: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    }),
    db().staffAttendance.findMany({ where: { date: toDate(day) } }),
  ]);
  const byUser = new Map(records.map((record) => [record.userId, record]));
  return {
    date: day,
    staff: staff.map((member) => {
      const record = byUser.get(member.id);
      return {
        ...member,
        status: record?.status || null,
        checkInAt: record?.checkInAt || null,
        checkOutAt: record?.checkOutAt || null,
        remark: record?.remark || '',
      };
    }),
  };
}

async function markStaff(user, { date, records }) {
  requireLeadership(user);
  if (!(await hasModify(user))) throw new AppError('You do not have permission to mark staff attendance.', 403);
  if (date > todayString()) throw new AppError('You cannot mark attendance for a future date.', 400);
  const ids = [...new Set(records.map((record) => record.userId))];
  const staff = await db().user.findMany({ where: { id: { in: ids }, role: { not: 'STUDENT' } }, select: { id: true } });
  if (staff.length !== ids.length) throw new AppError('Every person must be a staff member.', 400);
  const day = toDate(date);
  await db().$transaction(records.map((record) => db().staffAttendance.upsert({
    where: { userId_date: { userId: record.userId, date: day } },
    create: { userId: record.userId, date: day, status: record.status, remark: record.remark || null, markedById: user.id },
    update: { status: record.status, remark: record.remark || null, markedById: user.id },
  })));
  auditService.record({
    actor: user,
    action: 'STAFF_ATTENDANCE_MARKED',
    entityType: 'StaffAttendance',
    summary: `${user.name} updated staff attendance for ${date} (${records.length} people).`,
    metadata: { date },
  }).catch(() => {});
  return getStaffSheet(user, date);
}

async function getStaffReport(user, query) {
  requireLeadership(user);
  const range = resolveRange(query, 30);
  const [staff, records] = await Promise.all([
    db().user.findMany({
      where: { role: { not: 'STUDENT' }, status: 'ACTIVE' },
      select: { id: true, name: true, role: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    }),
    db().staffAttendance.findMany({
      where: { date: { gte: toDate(range.from), lte: toDate(range.to) } },
      select: { userId: true, status: true },
    }),
  ]);
  const byUser = new Map();
  for (const record of records) {
    if (!byUser.has(record.userId)) byUser.set(record.userId, []);
    byUser.get(record.userId).push(record);
  }
  return { range, threshold: env.ATTENDANCE_WARNING_PERCENT, staff: staff.map((member) => ({ ...member, ...summarize(byUser.get(member.id) || []) })) };
}

module.exports = {
  STATUSES, MAX_PERIOD, collapseDays, todayString, summarize, resolveRange, sectionsForUser, getSectionSheet, markSection, getSectionReport,
  getMyAttendance, getMyStaffAttendance, checkIn, checkOut, getStaffSheet, markStaff, getStaffReport,
};
