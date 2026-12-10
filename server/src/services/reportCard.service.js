const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const scope = require('./scope.service');
const { summarizeResults, PASS_PERCENT } = require('../utils/results');
const attendanceService = require('./attendance.service');

const db = () => DatabaseConnection.getInstance().getClient();
const MAX_SECTION_CARDS = 200;

/** One student's report card for an academic year (default: the year of their current class). */
async function buildCard(studentId, requestedYear) {
  const student = await db().user.findUnique({
    where: { id: studentId },
    select: {
      id: true, name: true, institutionalId: true, rollNumber: true,
      section: { select: { id: true, name: true, classTeacher: { select: { name: true } }, schoolClass: { select: { id: true, name: true, academicYear: true } } } },
    },
  });
  if (!student) throw new AppError('Student not found.', 404);
  const current = student.section?.schoolClass || null;
  const year = requestedYear || current?.academicYear;
  if (!year) throw new AppError('This student is not in a class yet, so there is no report card.', 404);

  const termMarks = await db().termMark.findMany({
    where: { studentId, academicYear: year },
    select: {
      subjectId: true, mt1Mark: true, hyMark: true, mt2Mark: true,
      subject: { select: { id: true, name: true, code: true, classId: true, mt1MaxMarks: true, hyMaxMarks: true, mt2MaxMarks: true, schoolClass: { select: { name: true } } } },
    },
  });
  const isCurrent = current?.academicYear === year;
  let subjects;
  let className;
  if (isCurrent) {
    subjects = await db().subject.findMany({
      where: { classId: current.id },
      select: { id: true, name: true, code: true, mt1MaxMarks: true, hyMaxMarks: true, mt2MaxMarks: true },
      orderBy: { name: 'asc' },
    });
    className = current.name;
  } else {
    // A past year: the subjects are whichever ones the student has recorded marks for.
    subjects = termMarks.map((row) => row.subject).sort((a, b) => a.name.localeCompare(b.name));
    className = termMarks[0]?.subject.schoolClass.name || null;
  }
  if (!isCurrent && !termMarks.length) throw new AppError(`There are no recorded marks for ${year}.`, 404);
  const results = summarizeResults(subjects, termMarks);

  const [exams, attendance, promotion] = await Promise.all([
    isCurrent
      ? db().mark.findMany({
        where: { studentId, exam: { classId: current.id } },
        select: { score: true, exam: { select: { title: true, maxMarks: true, examDate: true, subject: { select: { name: true } } } } },
        orderBy: { exam: { examDate: 'asc' } },
      })
      : [],
    isCurrent
      ? db().attendanceRecord.findMany({ where: { studentId }, select: { studentId: true, date: true, status: true, period: true } })
      : [],
    db().promotionRecord.findFirst({ where: { studentId, fromYear: year }, select: { action: true, toClassName: true, toYear: true } }),
  ]);
  const days = attendanceService.collapseDays(attendance);

  return {
    student: { id: student.id, name: student.name, institutionalId: student.institutionalId, rollNumber: student.rollNumber },
    academicYear: year,
    className,
    sectionName: isCurrent ? student.section.name : null,
    classTeacher: isCurrent ? student.section.classTeacher?.name || null : null,
    results,
    passPercent: PASS_PERCENT,
    exams: exams.map((row) => ({
      title: row.exam.title,
      subject: row.exam.subject.name,
      date: row.exam.examDate,
      score: row.score,
      maxMarks: row.exam.maxMarks,
      percentage: row.exam.maxMarks > 0 ? Math.round((row.score / row.exam.maxMarks) * 1000) / 10 : null,
    })),
    attendance: isCurrent && days.length ? attendanceService.summarize(days) : null,
    outcome: promotion ? { action: promotion.action, toClassName: promotion.toClassName, toYear: promotion.toYear } : null,
    generatedAt: new Date().toISOString(),
  };
}

async function getStudentCard(user, studentId, year) {
  if (user.role === 'ASSISTANT') throw new AppError('You are not allowed to view report cards.', 403);
  await scope.assertStudentAccess(user, studentId);
  return buildCard(studentId, year);
}

async function getSectionCards(user, sectionId, year) {
  if (user.role === 'STUDENT' || user.role === 'ASSISTANT') throw new AppError('You are not allowed to view class report cards.', 403);
  const section = await scope.assertSectionAccess(user, sectionId);
  const students = await db().user.findMany({
    where: { sectionId, role: 'STUDENT', status: 'ACTIVE' },
    select: { id: true },
    orderBy: [{ rollNumber: 'asc' }, { name: 'asc' }],
    take: MAX_SECTION_CARDS,
  });
  const cards = [];
  for (const student of students) {
    try {
      cards.push(await buildCard(student.id, year));
    } catch (error) {
      if (error.statusCode !== 404) throw error;
    }
  }
  return { section: { id: sectionId, name: section.name }, cards };
}

module.exports = { getStudentCard, getSectionCards, buildCard };
