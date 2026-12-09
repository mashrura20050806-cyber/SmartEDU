const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const auditService = require('./audit.service');
const notificationService = require('./notification.service');
const { PASS_PERCENT, summarizeResults, gradeOf, nextAcademicYear } = require('../utils/results');

const db = () => DatabaseConnection.getInstance().getClient();
const ACTIONS = ['PROMOTED', 'REPEATED', 'GRADUATED', 'HELD'];

/**
 * Academic-year rollover. The generic policy:
 *  - A student's overall result for the year is the average of their subject percentages (see utils/results.js).
 *  - 60% and above passes. Passed students move up to the next grade, in the section with the same name.
 *  - Students in the final grade who pass graduate: their account is deactivated (history is kept).
 *  - Students below 60%, repeat the same grade in the new year (same section name).
 *  - A student with marks missing in any subject is held: nothing happens until an administrator decides.
 *  - The administrator can override any single student before applying, and every outcome is recorded.
 *  - Old classes, exams and marks stay as history; only the student's current section changes.
 */
function requireAdmin(user) {
  if (user.role !== 'ADMIN') throw new AppError('Only an administrator can run the academic-year rollover.', 403);
}

function checkYears(fromYear, toYear) {
  if (!fromYear || !toYear) throw new AppError('Choose both the year to close and the new year.', 400);
  if (fromYear === toYear) throw new AppError('The new academic year must differ from the year being closed.', 400);
}

const streamKey = (name) => String(name).replace(/\d+/g, '').trim().toLowerCase();

const CLASS_SELECT = {
  id: true,
  name: true,
  grade: true,
  academicYear: true,
  sections: { select: { id: true, name: true, classTeacherId: true }, orderBy: { name: 'asc' } },
  subjects: { select: { id: true, name: true, code: true, mt1MaxMarks: true, hyMaxMarks: true, mt2MaxMarks: true }, orderBy: { name: 'asc' } },
};

const loadYear = (year) => db().schoolClass.findMany({
  where: { academicYear: year },
  select: CLASS_SELECT,
  orderBy: [{ grade: 'asc' }, { name: 'asc' }],
});

function classAt(candidates, source) {
  if (!candidates.length) return null;
  return candidates.find((row) => streamKey(row.name) === streamKey(source.name)) || candidates[0];
}

const nextClassFor = (source, toClasses) => {
  const grade = gradeOf(source);
  return grade == null ? null : classAt(toClasses.filter((row) => gradeOf(row) === grade + 1), source);
};
const sameClassFor = (source, toClasses) => (
  toClasses.find((row) => row.name === source.name) || classAt(toClasses.filter((row) => gradeOf(row) === gradeOf(source)), source)
);
const isFinalGrade = (source, fromClasses, toClasses) => {
  const grade = gradeOf(source);
  return grade != null && ![...fromClasses, ...toClasses].some((row) => gradeOf(row) === grade + 1);
};

function suggest(result, final) {
  if (!result.complete) return 'HELD';
  if (!result.passed) return 'REPEATED';
  return final ? 'GRADUATED' : 'PROMOTED';
}

async function buildPlan(fromYear, toYear) {
  const [fromClasses, toClasses] = await Promise.all([loadYear(fromYear), loadYear(toYear)]);
  if (!fromClasses.length) throw new AppError(`There are no classes in academic year ${fromYear}.`, 404);
  const students = await db().user.findMany({
    where: { role: 'STUDENT', status: 'ACTIVE', section: { classId: { in: fromClasses.map((row) => row.id) } } },
    select: { id: true, name: true, rollNumber: true, sectionId: true, section: { select: { name: true, classId: true } } },
    orderBy: [{ name: 'asc' }],
  });
  const ids = students.map((student) => student.id);
  const [termMarks, processed] = await Promise.all([
    ids.length ? db().termMark.findMany({ where: { academicYear: fromYear, studentId: { in: ids } } }) : [],
    db().promotionRecord.groupBy({ by: ['fromClassName', 'action'], where: { fromYear }, _count: { _all: true } }),
  ]);
  const marksByStudent = new Map();
  for (const row of termMarks) {
    if (!marksByStudent.has(row.studentId)) marksByStudent.set(row.studentId, []);
    marksByStudent.get(row.studentId).push(row);
  }
  const classes = fromClasses.map((source) => {
    const final = isFinalGrade(source, fromClasses, toClasses);
    const promoteTo = final ? null : nextClassFor(source, toClasses);
    const repeatTo = sameClassFor(source, toClasses);
    const rows = students.filter((student) => student.section.classId === source.id).map((student) => {
      const result = summarizeResults(source.subjects, marksByStudent.get(student.id) || []);
      return {
        id: student.id,
        name: student.name,
        rollNumber: student.rollNumber,
        section: student.section.name,
        percentage: result.percentage,
        passed: result.passed,
        complete: result.complete,
        missing: result.missing,
        subjects: result.subjects.map((row) => ({ name: row.name, percentage: row.percentage })),
        suggested: suggest(result, final),
      };
    });
    return {
      id: source.id,
      name: source.name,
      grade: gradeOf(source),
      final,
      promoteTo: promoteTo ? { id: promoteTo.id, name: promoteTo.name } : null,
      repeatTo: repeatTo ? { id: repeatTo.id, name: repeatTo.name } : null,
      processed: processed.filter((row) => row.fromClassName === source.name).map((row) => ({ action: row.action, count: row._count._all })),
      students: rows,
      _source: source,
      _promoteTo: promoteTo,
      _repeatTo: repeatTo,
    };
  });
  return { fromYear, toYear, passPercent: PASS_PERCENT, classes, toClasses };
}

const stripPrivate = (plan) => ({
  fromYear: plan.fromYear,
  toYear: plan.toYear,
  passPercent: plan.passPercent,
  toYearClassCount: plan.toClasses.length,
  classes: plan.classes.map(({ _source, _promoteTo, _repeatTo, ...rest }) => rest),
});

/** Academic years that have classes, with the next year to suggest. */
async function listYears(user) {
  requireAdmin(user);
  const rows = await db().schoolClass.groupBy({ by: ['academicYear'], _count: { _all: true }, orderBy: { academicYear: 'desc' } });
  return {
    years: rows.map((row) => ({ academicYear: row.academicYear, classes: row._count._all, next: nextAcademicYear(row.academicYear) })),
    passPercent: PASS_PERCENT,
  };
}

async function previewRollover(user, { fromYear, toYear }) {
  requireAdmin(user);
  checkYears(fromYear, toYear);
  return stripPrivate(await buildPlan(fromYear, toYear));
}

/** Copy the structure of a year (classes, sections, subjects, class teachers, teacher assignments) into the next one. */
async function prepareYear(user, { fromYear, toYear }) {
  requireAdmin(user);
  checkYears(fromYear, toYear);
  const fromClasses = await loadYear(fromYear);
  if (!fromClasses.length) throw new AppError(`There are no classes in academic year ${fromYear}.`, 404);
  const assignments = await db().teacherAssignment.findMany({ where: { classId: { in: fromClasses.map((row) => row.id) } } });
  const created = { classes: 0, sections: 0, subjects: 0, assignments: 0 };

  for (const source of fromClasses) {
    let target = await db().schoolClass.findUnique({ where: { name_academicYear: { name: source.name, academicYear: toYear } }, select: { id: true } });
    if (!target) {
      target = await db().schoolClass.create({ data: { name: source.name, grade: source.grade, academicYear: toYear }, select: { id: true } });
      created.classes += 1;
    }
    const sectionIds = new Map();
    for (const section of source.sections) {
      let next = await db().section.findUnique({ where: { classId_name: { classId: target.id, name: section.name } }, select: { id: true } });
      if (!next) {
        next = await db().section.create({ data: { classId: target.id, name: section.name, classTeacherId: section.classTeacherId }, select: { id: true } });
        created.sections += 1;
      }
      sectionIds.set(section.id, next.id);
    }
    const subjectIds = new Map();
    for (const subject of source.subjects) {
      let next = await db().subject.findUnique({ where: { classId_name: { classId: target.id, name: subject.name } }, select: { id: true } });
      if (!next) {
        next = await db().subject.create({
          data: {
            classId: target.id, name: subject.name, code: subject.code,
            mt1MaxMarks: subject.mt1MaxMarks, hyMaxMarks: subject.hyMaxMarks, mt2MaxMarks: subject.mt2MaxMarks,
          },
          select: { id: true },
        });
        created.subjects += 1;
      }
      subjectIds.set(subject.id, next.id);
    }
    const rows = assignments.filter((row) => row.classId === source.id).map((row) => {
      const next = {
        teacherId: row.teacherId,
        classId: target.id,
        sectionId: row.sectionId ? sectionIds.get(row.sectionId) || null : null,
        subjectId: row.subjectId ? subjectIds.get(row.subjectId) || null : null,
      };
      return { ...next, scopeKey: JSON.stringify([next.teacherId, next.classId, next.sectionId || '', next.subjectId || '']) };
    });
    if (rows.length) {
      const result = await db().teacherAssignment.createMany({ data: rows, skipDuplicates: true });
      created.assignments += result.count;
    }
  }
  auditService.record({
    actor: user,
    action: 'YEAR_PREPARED',
    entityType: 'SchoolClass',
    entityId: toYear,
    summary: `${user.name} set up academic year ${toYear} from ${fromYear}.`,
    metadata: created,
  }).catch(() => {});
  return created;
}

async function ensureSection(cache, classId, name) {
  const key = `${classId}|${name}`;
  if (cache.has(key)) return cache.get(key);
  let section = await db().section.findUnique({ where: { classId_name: { classId, name } }, select: { id: true } });
  if (!section) section = await db().section.create({ data: { classId, name }, select: { id: true } });
  cache.set(key, section.id);
  return section.id;
}

/** Give students who arrived without a roll number the next free ones in each section, in name order. */
async function numberNewcomers(sectionIds) {
  for (const sectionId of sectionIds) {
    const people = await db().user.findMany({
      where: { sectionId, role: 'STUDENT', status: 'ACTIVE' },
      select: { id: true, name: true, rollNumber: true },
      orderBy: { name: 'asc' },
    });
    let next = Math.max(0, ...people.map((person) => Number.parseInt(person.rollNumber, 10)).filter(Number.isFinite)) + 1;
    const used = new Set(people.map((person) => person.rollNumber).filter(Boolean));
    for (const person of people.filter((row) => !row.rollNumber)) {
      while (used.has(String(next))) next += 1;
      await db().user.update({ where: { id: person.id }, data: { rollNumber: String(next) } });
      used.add(String(next));
      next += 1;
    }
  }
}

async function applyRollover(user, { fromYear, toYear, decisions = [] }) {
  requireAdmin(user);
  checkYears(fromYear, toYear);
  const plan = await buildPlan(fromYear, toYear);
  const overrides = new Map();
  for (const decision of decisions) {
    if (!ACTIONS.includes(decision.action)) throw new AppError(`Unknown action "${decision.action}".`, 400);
    overrides.set(decision.studentId, decision.action);
  }
  const known = new Set(plan.classes.flatMap((row) => row.students.map((student) => student.id)));
  const stranger = [...overrides.keys()].find((id) => !known.has(id));
  if (stranger) throw new AppError('A decision refers to a student who is not in the year being closed.', 400);

  const moves = [];
  const unready = new Set();
  for (const entry of plan.classes) {
    for (const student of entry.students) {
      const action = overrides.get(student.id) || student.suggested;
      if (action === 'HELD') continue;
      const target = action === 'PROMOTED' ? entry._promoteTo : action === 'REPEATED' ? entry._repeatTo : null;
      if (action === 'PROMOTED' && !target) {
        if (entry.final) throw new AppError(`${entry.name} is the final grade, so its students graduate rather than being promoted.`, 400);
        unready.add(entry.name);
        continue;
      }
      if (action === 'REPEATED' && !target) { unready.add(entry.name); continue; }
      moves.push({ student, entry, action, target });
    }
  }
  if (unready.size) {
    throw new AppError(`Set up academic year ${toYear} first: no matching class exists for ${[...unready].join(', ')}.`, 409);
  }
  if (!moves.length) return { applied: 0, promoted: 0, repeated: 0, graduated: 0, held: plan.classes.reduce((n, row) => n + row.students.length, 0) };

  const cache = new Map();
  const operations = [];
  const touchedSections = new Set();
  const notices = [];
  for (const { student, entry, action, target } of moves) {
    let sectionId = null;
    if (target) {
      sectionId = await ensureSection(cache, target.id, student.section);
      touchedSections.add(sectionId);
    }
    operations.push(action === 'GRADUATED'
      ? db().user.update({ where: { id: student.id }, data: { status: 'INACTIVE' } })
      : db().user.update({ where: { id: student.id }, data: { sectionId, rollNumber: null } }));
    operations.push(db().promotionRecord.create({
      data: {
        studentId: student.id, fromYear, toYear, fromClassName: entry.name, toClassName: target?.name || null,
        sectionName: student.section, percentage: student.percentage, passed: student.passed, action,
        overridden: action !== student.suggested, decidedById: user.id,
      },
    }));
    notices.push({ studentId: student.id, action, to: target?.name, from: entry.name });
  }
  try {
    await db().$transaction(operations);
  } catch (error) {
    if (error.code === 'P2002') throw new AppError('Some of these students were already processed for this year. Reload the preview.', 409);
    throw error;
  }
  await numberNewcomers([...touchedSections]);

  const count = (action) => moves.filter((move) => move.action === action).length;
  const summary = { applied: moves.length, promoted: count('PROMOTED'), repeated: count('REPEATED'), graduated: count('GRADUATED') };
  summary.held = plan.classes.reduce((n, row) => n + row.students.length, 0) - moves.length;

  const message = {
    PROMOTED: (n) => ({ title: `Promoted to ${n.to}`, body: `Congratulations! You will be in ${n.to} for ${toYear}.` }),
    REPEATED: (n) => ({ title: `You will repeat ${n.to}`, body: `You stay in ${n.to} for ${toYear}. Your teachers will help you prepare.` }),
    GRADUATED: (n) => ({ title: `You have completed ${n.from}`, body: 'Congratulations on completing your studies at this school.' }),
  };
  for (const item of notices) {
    // Graduated accounts are inactive now; their notification is simply kept for the record.
    notificationService.notify(item.studentId, { type: 'GENERAL', ...message[item.action](item) }).catch(() => {});
  }
  auditService.record({
    actor: user,
    action: 'YEAR_ROLLOVER',
    entityType: 'SchoolClass',
    entityId: toYear,
    summary: `${user.name} rolled ${fromYear} over to ${toYear}: ${summary.promoted} promoted, ${summary.repeated} repeating, ${summary.graduated} graduated, ${summary.held} held.`,
    metadata: { ...summary, passPercent: PASS_PERCENT },
  }).catch(() => {});
  return summary;
}

module.exports = { listYears, previewRollover, prepareYear, applyRollover, buildPlan, ACTIONS };
