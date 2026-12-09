const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');

const db = () => DatabaseConnection.getInstance().getClient();

const LEADERSHIP_ROLES = ['ADMIN', 'PRINCIPAL'];
const TEACHING_ROLES = ['TEACHER', 'CLASS_TEACHER'];

const SECTION_SUMMARY = {
  id: true,
  name: true,
  classId: true,
  classTeacherId: true,
  schoolClass: { select: { id: true, name: true, academicYear: true } },
  classTeacher: { select: { id: true, name: true } },
};

const isLeadership = (user) => LEADERSHIP_ROLES.includes(user.role);
const isTeaching = (user) => TEACHING_ROLES.includes(user.role);

/**
 * The single answer to "which sections can this person see?", as a Prisma `where` for Section.
 *  - admin / principal: every section
 *  - teacher / class teacher: sections they are in charge of, taught in, or whose whole class they teach
 *  - student: their own section
 * Anyone else (e.g. an assistant) has no section scope, and gets a 403 from the callers below.
 */
async function sectionWhere(user) {
  if (isLeadership(user)) return {};
  if (user.role === 'STUDENT') {
    const account = await db().user.findUnique({ where: { id: user.id }, select: { sectionId: true } });
    return { id: account?.sectionId || '00000000-0000-0000-0000-000000000000' };
  }
  if (isTeaching(user)) {
    const assignments = await db().teacherAssignment.findMany({
      where: { teacherId: user.id },
      select: { classId: true, sectionId: true },
    });
    const wholeClassIds = [...new Set(assignments.filter((row) => !row.sectionId).map((row) => row.classId))];
    const sectionIds = [...new Set(assignments.map((row) => row.sectionId).filter(Boolean))];
    return {
      OR: [
        { classTeacherId: user.id },
        ...(sectionIds.length ? [{ id: { in: sectionIds } }] : []),
        ...(wholeClassIds.length ? [{ classId: { in: wholeClassIds } }] : []),
      ],
    };
  }
  throw new AppError('You do not have access to class information.', 403);
}

async function listAccessibleSections(user) {
  return db().section.findMany({
    where: await sectionWhere(user),
    select: SECTION_SUMMARY,
    orderBy: [{ schoolClass: { name: 'asc' } }, { name: 'asc' }],
  });
}

/** Returns the section when the user may see it; otherwise a 404 (so ids cannot be probed). */
async function assertSectionAccess(user, sectionId) {
  const section = await db().section.findFirst({
    where: { id: sectionId, ...await sectionWhere(user) },
    select: SECTION_SUMMARY,
  });
  if (!section) throw new AppError('Section not found.', 404);
  return section;
}

/** The id of the section a student belongs to, or null. */
async function studentSectionId(userId) {
  const account = await db().user.findUnique({ where: { id: userId }, select: { sectionId: true } });
  return account?.sectionId || null;
}

/** May `user` look at this student's academic records? Students: themselves only. Returns { id, name }. */
async function assertStudentAccess(user, studentId) {
  if (user.role === 'STUDENT') {
    if (user.id !== studentId) throw new AppError('Student not found.', 404);
    return { id: user.id, name: user.name };
  }
  const student = await db().user.findUnique({
    where: { id: studentId },
    select: { id: true, name: true, role: true, sectionId: true },
  });
  if (!student || student.role !== 'STUDENT') throw new AppError('Student not found.', 404);
  if (isLeadership(user)) return { id: student.id, name: student.name };
  if (!student.sectionId) throw new AppError('Student not found.', 404);
  await assertSectionAccess(user, student.sectionId);
  return { id: student.id, name: student.name };
}

module.exports = {
  LEADERSHIP_ROLES, TEACHING_ROLES, isLeadership, isTeaching,
  sectionWhere, listAccessibleSections, assertSectionAccess, studentSectionId, assertStudentAccess,
};
