const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const auditService = require('./audit.service');

const db = () => DatabaseConnection.getInstance().getClient();

function scopeFor(user) {
  if (user.role === 'STUDENT') {
    return { sections: { some: { students: { some: { id: user.id } } } } };
  }
  if (user.role === 'TEACHER' || user.role === 'CLASS_TEACHER') {
    return {
      OR: [
        { assignments: { some: { teacherId: user.id } } },
        { sections: { some: { classTeacherId: user.id } } },
      ],
    };
  }
  return {};
}

/**
 * Archived classes (a finished year) are left out unless asked for. Assistants get just enough to choose an
 * audience (class and section names), not subjects or counts.
 */
async function listClasses(user, { includeArchived = false } = {}) {
  const notArchived = includeArchived ? {} : { archivedAt: null };
  if (user.role === 'ASSISTANT') {
    return db().schoolClass.findMany({
      where: notArchived,
      select: { id: true, name: true, grade: true, academicYear: true, sections: { select: { id: true, name: true }, orderBy: { name: 'asc' } } },
      orderBy: [{ academicYear: 'desc' }, { name: 'asc' }],
    });
  }
  return db().schoolClass.findMany({
    where: { ...scopeFor(user), ...notArchived },
    include: {
      sections: user.role === 'STUDENT'
        ? {
          where: { students: { some: { id: user.id } } },
          select: { id: true, name: true },
        }
        : { select: { id: true, name: true } },
      subjects: { select: { id: true, name: true, code: true } },
      _count: { select: { sections: true, subjects: true } },
    },
    orderBy: [{ academicYear: 'desc' }, { name: 'asc' }],
  });
}

async function createClass(input) {
  try {
    return await db().schoolClass.create({ data: input });
  } catch (error) {
    if (error.code === 'P2002') throw new AppError('A class with that name already exists for this academic year.', 409);
    throw error;
  }
}

async function updateClass(id, input) {
  try {
    return await db().schoolClass.update({ where: { id }, data: input });
  } catch (error) {
    if (error.code === 'P2002') throw new AppError('A class with that name already exists for this academic year.', 409);
    if (error.code === 'P2025') throw new AppError('Class not found.', 404);
    throw error;
  }
}

/**
 * Archives (or restores) a class. A class that still has active students cannot be archived, so nobody
 * is left sitting in a class that no longer appears anywhere.
 */
async function setArchived(id, archived, actor) {
  const schoolClass = await db().schoolClass.findUnique({ where: { id }, select: { id: true, name: true, academicYear: true, archivedAt: true } });
  if (!schoolClass) throw new AppError('Class not found.', 404);
  if (archived) {
    const active = await db().user.count({ where: { role: 'STUDENT', status: 'ACTIVE', section: { classId: id } } });
    if (active) throw new AppError(`${active} active student${active === 1 ? ' is' : 's are'} still in this class. Promote or move them first.`, 409);
  }
  const saved = await db().schoolClass.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
  auditService.record({
    actor, action: 'CLASS_CHANGED', entityType: 'Class', entityId: id,
    summary: `${actor.name} ${archived ? 'archived' : 'restored'} ${schoolClass.name} (${schoolClass.academicYear}).`,
  }).catch(() => {});
  return saved;
}

async function setupStandardClasses(academicYear) {
  return db().$transaction(async (transaction) => {
    const classes = [];
    for (let grade = 1; grade <= 10; grade += 1) {
      const schoolClass = await transaction.schoolClass.upsert({
        where: { name_academicYear: { name: `Class ${grade}`, academicYear } },
        create: { name: `Class ${grade}`, grade, academicYear },
        update: { grade },
      });
      for (const name of ['SEC-A', 'SEC-B']) {
        await transaction.section.upsert({
          where: { classId_name: { classId: schoolClass.id, name } },
          create: { name, classId: schoolClass.id },
          update: {},
        });
      }
      classes.push(schoolClass);
    }
    return classes;
  });
}

module.exports = { listClasses, createClass, updateClass, setArchived, setupStandardClasses };
