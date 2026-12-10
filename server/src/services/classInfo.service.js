const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const { env } = require('../config/env');
const { paginate } = require('../utils/pagination');
const { average } = require('../utils/graphData');
const scope = require('./scope.service');
const { redactContact } = require('../utils/privacy');
const marksService = require('./marks.service');
const auditService = require('./audit.service');
const { collapseDays } = require('./attendance.service');

const db = () => DatabaseConnection.getInstance().getClient();

const TEACHER_CONTACT = { id: true, name: true, email: true, phone: true };
const INFO_FIELDS = ['routine', 'syllabus', 'examNotes', 'remarks'];
const STRUGGLING_PERCENT = 50;
// Attendance on the progress table covers recent days only, so an old bad patch does not flag a student forever.
const PROGRESS_WINDOW_DAYS = 90;

const canEditInfo = (user, section) => scope.isLeadership(user) || section.classTeacherId === user.id;

const uniqueTeachers = (rows) => {
  const seen = new Set();
  return rows.map((row) => row.teacher).filter((teacher) => !seen.has(teacher.id) && seen.add(teacher.id));
};

/**
 * Groups teaching assignments under each subject of the class. A subject lists the teachers assigned to it;
 * only a subject nobody is specifically assigned to falls back to the teachers who have no subject set,
 * so a general assignment never masquerades as being the teacher of every subject.
 */
function groupSubjectTeachers(subjects, assignments) {
  const general = assignments.filter((row) => !row.subjectId);
  return subjects.map((subject) => {
    const specific = assignments.filter((row) => row.subjectId === subject.id);
    return {
      subject: { id: subject.id, name: subject.name, code: subject.code },
      teachers: uniqueTeachers(specific.length ? specific : general),
    };
  });
}

/** Students never see staff email or phone numbers; staff see peers and juniors only (utils/privacy.js). */
const withPrivacy = (user, teacher, role) => (teacher ? redactContact(user, teacher, role) : teacher);

/**
 * Everything the "My class" page shows: who the class teacher is, which teacher takes which
 * subject, and the academic information the class teacher keeps for the section.
 */
async function getOverview(user, sectionId) {
  await scope.assertSectionAccess(user, sectionId);
  const section = await db().section.findUnique({
    where: { id: sectionId },
    select: {
      id: true,
      name: true,
      classId: true,
      classTeacherId: true,
      schoolClass: {
        select: {
          id: true, name: true, academicYear: true,
          subjects: { select: { id: true, name: true, code: true }, orderBy: { name: 'asc' } },
        },
      },
      classTeacher: { select: TEACHER_CONTACT },
      info: { select: { routine: true, syllabus: true, examNotes: true, remarks: true, updatedAt: true, updatedBy: { select: { id: true, name: true } } } },
    },
  });
  if (!section) throw new AppError('Section not found.', 404);

  const [assignments, studentCount] = await Promise.all([
    db().teacherAssignment.findMany({
      where: { classId: section.classId, OR: [{ sectionId }, { sectionId: null }] },
      select: { subjectId: true, teacher: { select: TEACHER_CONTACT } },
    }),
    db().user.count({ where: { sectionId, role: 'STUDENT', status: 'ACTIVE' } }),
  ]);

  return {
    section: { id: section.id, name: section.name },
    schoolClass: { id: section.schoolClass.id, name: section.schoolClass.name, academicYear: section.schoolClass.academicYear },
    classTeacher: withPrivacy(user, section.classTeacher, 'CLASS_TEACHER'),
    subjectTeachers: groupSubjectTeachers(section.schoolClass.subjects, assignments)
      .map((group) => ({ ...group, teachers: group.teachers.map((teacher) => withPrivacy(user, teacher, 'TEACHER')) })),
    info: section.info || { routine: null, syllabus: null, examNotes: null, remarks: null, updatedAt: null, updatedBy: null },
    studentCount,
    canEdit: canEditInfo(user, section),
  };
}

/** The overview of the signed-in student's own section. */
async function getMyOverview(user) {
  const sectionId = await scope.studentSectionId(user.id);
  if (!sectionId) throw new AppError('You have not been placed in a class and section yet.', 404);
  return getOverview(user, sectionId);
}

async function updateInfo(user, sectionId, input) {
  const section = await scope.assertSectionAccess(user, sectionId);
  if (!canEditInfo(user, section)) {
    throw new AppError('Only the class teacher of this section can edit its class information.', 403);
  }
  // An empty string clears a field.
  const changes = Object.fromEntries(INFO_FIELDS.filter((field) => input[field] !== undefined)
    .map((field) => [field, input[field] || null]));
  const info = await db().sectionInfo.upsert({
    where: { sectionId },
    create: { sectionId, ...changes, updatedById: user.id },
    update: { ...changes, updatedById: user.id },
    select: { routine: true, syllabus: true, examNotes: true, remarks: true, updatedAt: true, updatedBy: { select: { id: true, name: true } } },
  });
  auditService.record({
    actor: user,
    action: 'CLASS_INFO_UPDATED',
    entityType: 'SECTION',
    entityId: sectionId,
    summary: `${user.name} updated class information for ${section.schoolClass.name} ${section.name}.`,
    metadata: { fields: Object.keys(changes) },
  });
  return info;
}

function attendancePercent(records) {
  const counted = records.filter((record) => record.status !== 'EXCUSED');
  if (!counted.length) return null;
  const attended = counted.filter((record) => record.status === 'PRESENT' || record.status === 'LATE').length;
  return Number(((attended / counted.length) * 100).toFixed(1));
}

const SORTERS = {
  roll: (a, b) => String(a.rollNumber ?? '').localeCompare(String(b.rollNumber ?? ''), undefined, { numeric: true }) || a.name.localeCompare(b.name),
  name: (a, b) => a.name.localeCompare(b.name),
  average: (a, b) => (a.averagePercentage ?? Infinity) - (b.averagePercentage ?? Infinity),
  attendance: (a, b) => (a.attendancePercentage ?? Infinity) - (b.attendancePercentage ?? Infinity),
};

/** Per-student progress for one section, for the staff who monitor it. Students never get this. */
async function getProgress(user, sectionId, { search, sort = 'roll', page = 1, limit = 10 } = {}) {
  if (user.role === 'STUDENT') throw new AppError('You are not allowed to view class progress.', 403);
  const section = await scope.assertSectionAccess(user, sectionId);
  const students = await db().user.findMany({
    where: { sectionId, role: 'STUDENT', status: 'ACTIVE' },
    select: { id: true, name: true, rollNumber: true, institutionalId: true },
  });
  const ids = students.map((student) => student.id);
  const [performance, attendance] = await Promise.all([
    marksService.getPerformanceForStudents(ids),
    ids.length
      ? db().attendanceRecord.findMany({
        where: { studentId: { in: ids }, date: { gte: new Date(Date.now() - PROGRESS_WINDOW_DAYS * 86400000) } },
        select: { studentId: true, date: true, status: true, period: true },
      })
      : [],
  ]);
  const attendanceByStudent = new Map();
  collapseDays(attendance).forEach((record) => {
    if (!attendanceByStudent.has(record.studentId)) attendanceByStudent.set(record.studentId, []);
    attendanceByStudent.get(record.studentId).push(record);
  });

  const rows = students.map((student) => {
    const result = performance.get(student.id);
    const attendancePercentage = attendancePercent(attendanceByStudent.get(student.id) || []);
    const averagePercentage = result?.averagePercentage ?? null;
    return {
      id: student.id,
      name: student.name,
      rollNumber: student.rollNumber,
      institutionalId: student.institutionalId,
      averagePercentage,
      assessments: result?.results.length || 0,
      change: result?.graph.summary.overallChange ?? null,
      trend: result?.graph.summary.trend ?? null,
      attendancePercentage,
      needsAttention: (averagePercentage !== null && averagePercentage < STRUGGLING_PERCENT)
        || (attendancePercentage !== null && attendancePercentage < env.ATTENDANCE_WARNING_PERCENT),
    };
  });

  const summary = {
    studentCount: rows.length,
    averagePercentage: average(rows.map((row) => row.averagePercentage).filter((value) => value !== null)),
    attendancePercentage: average(rows.map((row) => row.attendancePercentage).filter((value) => value !== null)),
    needAttention: rows.filter((row) => row.needsAttention).length,
    improving: rows.filter((row) => row.trend === 'improving').length,
    declining: rows.filter((row) => row.trend === 'declining').length,
  };

  const needle = (search || '').toLowerCase();
  const filtered = rows
    .filter((row) => !needle || `${row.name} ${row.rollNumber ?? ''} ${row.institutionalId}`.toLowerCase().includes(needle))
    .sort(SORTERS[sort] || SORTERS.roll);
  const { items, pagination } = paginate(filtered, { page, limit });

  return {
    section: { id: section.id, name: section.name, className: section.schoolClass.name },
    summary,
    attendanceWindowDays: PROGRESS_WINDOW_DAYS,
    students: items,
    pagination,
  };
}

module.exports = {
  getOverview, getMyOverview, updateInfo, getProgress, groupSubjectTeachers, attendancePercent, canEditInfo,
};
