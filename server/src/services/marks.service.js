const DatabaseConnection = require('../core/singletons/DatabaseConnection');
const AppError = require('../utils/AppError');
const {
  buildGraph, sortKey, filterResults, buildFacets,
} = require('../utils/graphData');
const { subjectTotals } = require('../utils/subjectTotals');
const auditService = require('./audit.service');
const notificationService = require('./notification.service');

const db = () => DatabaseConnection.getInstance().getClient();
const EXAM_DETAILS = {
  id: true,
  title: true,
  classId: true,
  subjectId: true,
  maxMarks: true,
  category: true,
  examDate: true,
  createdById: true,
  schoolClass: { select: { id: true, name: true, academicYear: true } },
  subject: { select: { id: true, name: true, code: true } },
  // The exam list renders "N marks recorded", so every exam we return - including a freshly created one - carries the count.
  _count: { select: { marks: true } },
};

async function assignmentsFor(user, classId, subjectId) {
  return db().teacherAssignment.findMany({
    where: {
      teacherId: user.id,
      classId,
      OR: [{ subjectId: null }, { subjectId }],
    },
    select: { sectionId: true },
  });
}

async function requireAssignment(user, classId, subjectId) {
  if (['ADMIN', 'PRINCIPAL'].includes(user.role)) return null;
  if (!['TEACHER', 'CLASS_TEACHER'].includes(user.role)) {
    throw new AppError('You are not allowed to manage marks for this class.', 403);
  }
  const assigned = await assignmentsFor(user, classId, subjectId);
  // A class teacher also looks after every subject of the section they are in charge of, with or without a separate assignment row.
  const inCharge = user.role === 'CLASS_TEACHER'
    ? await db().section.findMany({ where: { classTeacherId: user.id, classId }, select: { id: true } })
    : [];
  const assignments = [...assigned, ...inCharge.map(({ id }) => ({ sectionId: id }))];
  if (!assignments.length) throw new AppError('This class or subject is not assigned to you.', 403);
  return assignments;
}

async function listExams(user) {
  let where = {};
  if (user.role === 'STUDENT') {
    const student = await db().user.findUnique({
      where: { id: user.id },
      select: { section: { select: { classId: true } } },
    });
    if (!student?.section) return [];
    where = { classId: student.section.classId };
  } else if (user.role === 'TEACHER' || user.role === 'CLASS_TEACHER') {
    const assignments = await db().teacherAssignment.findMany({
      where: { teacherId: user.id },
      select: { classId: true, subjectId: true },
    });
    const inCharge = user.role === 'CLASS_TEACHER'
      ? await db().section.findMany({ where: { classTeacherId: user.id }, select: { classId: true } })
      : [];
    where = {
      OR: [
        ...assignments.map(({ classId, subjectId }) => ({
          classId,
          ...(subjectId ? { subjectId } : {}),
        })),
        ...inCharge.map(({ classId }) => ({ classId })),
      ],
    };
  }
  return db().exam.findMany({
    where,
    select: {
      ...EXAM_DETAILS,
      _count: { select: { marks: true } },
    },
    orderBy: [{ examDate: 'desc' }],
  });
}

const CATEGORY_NAME = { QUIZ: 'quiz', CLASS_TEST: 'class test', EXAM: 'exam', PROJECT: 'project' };
const HOUR_MS = 60 * 60 * 1000;

/**
 * Tells every active student in the exam's class that it was scheduled. The notification carries the exam
 * date as `dueAt`, so the bell can colour its priority dot by how close the exam is right now. Exams dated
 * in the past (results being entered afterwards) are not announced. Fire-and-forget: it never fails the request.
 */
function announceExam(exam) {
  const dueAt = new Date(exam.examDate);
  const msLeft = dueAt.getTime() - Date.now();
  if (!(msLeft > 0)) return;
  const when = new Intl.DateTimeFormat('en-US', {
    timeZone: process.env.SCHOOL_TIMEZONE || 'Asia/Dhaka', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(dueAt);
  const kind = CATEGORY_NAME[exam.category] || 'exam';
  notificationService.studentsForFileScope({ classId: exam.classId })
    .then((studentIds) => notificationService.notify(studentIds, {
      type: 'EXAM_NEW',
      title: `New ${kind}: ${exam.title}`,
      body: `${exam.subject?.name || 'Subject'} · ${when} · out of ${exam.maxMarks}`,
      link: '/app/marks',
      priority: msLeft <= 3 * HOUR_MS ? 'HIGH' : 'NORMAL',
      dueAt,
      dedupeKey: `exam-new:${exam.id}`,
    }))
    .catch(() => {});
}

async function createExam(input, user) {
  const subject = await db().subject.findUnique({
    where: { id: input.subjectId },
    select: { classId: true },
  });
  if (!subject || subject.classId !== input.classId) {
    throw new AppError('Choose a subject that belongs to the selected class.', 400);
  }
  await requireAssignment(user, input.classId, input.subjectId);
  const exam = await db().exam.create({
    data: { ...input, examDate: new Date(input.examDate), createdById: user.id },
    select: EXAM_DETAILS,
  });
  auditService.record({
    actor: user,
    action: 'EXAM_CREATED',
    entityType: 'Exam',
    entityId: exam.id,
    summary: `${user.name} created the exam "${exam.title}" (${exam.subject?.name || 'subject'}, ${exam.schoolClass?.name || 'class'}).`,
    metadata: { maxMarks: exam.maxMarks, examDate: exam.examDate },
  }).catch(() => {});
  announceExam(exam);
  return exam;
}

async function getExamMarks(examId, user) {
  const exam = await db().exam.findUnique({ where: { id: examId }, select: EXAM_DETAILS });
  if (!exam) throw new AppError('Exam not found.', 404);

  let sectionIds = null;
  if (user.role === 'STUDENT') {
    const student = await db().user.findUnique({
      where: { id: user.id },
      select: { sectionId: true, section: { select: { classId: true } } },
    });
    if (student?.section?.classId !== exam.classId) throw new AppError('Exam not found.', 404);
  } else if (!['ADMIN', 'PRINCIPAL'].includes(user.role)) {
    const assignments = await requireAssignment(user, exam.classId, exam.subjectId);
    sectionIds = assignments.some(({ sectionId }) => sectionId === null)
      ? null
      : assignments.map(({ sectionId }) => sectionId).filter(Boolean);
  }

  const studentWhere = user.role === 'STUDENT'
    ? { id: user.id }
    : {
      role: 'STUDENT',
      status: 'ACTIVE',
      section: {
        classId: exam.classId,
        ...(sectionIds ? { id: { in: sectionIds } } : {}),
      },
    };
  const students = await db().user.findMany({
    where: studentWhere,
    select: {
      id: true,
      name: true,
      institutionalId: true,
      section: { select: { id: true, name: true } },
      marks: { where: { examId }, select: { id: true, score: true, comment: true } },
    },
    orderBy: { name: 'asc' },
  });
  return { exam, students };
}

async function createMark(examId, input, user) {
  const exam = await db().exam.findUnique({
    where: { id: examId },
    select: { id: true, title: true, classId: true, subjectId: true, maxMarks: true, examDate: true },
  });
  if (!exam) throw new AppError('Exam not found.', 404);
  if (exam.examDate && new Date(exam.examDate) > new Date()) {
    throw new AppError('Marks cannot be entered before the exam has taken place.', 400);
  }
  if (input.score > exam.maxMarks) throw new AppError('Score cannot exceed the exam maximum.', 400);
  const assignments = await requireAssignment(user, exam.classId, exam.subjectId);
  const student = await db().user.findUnique({
    where: { id: input.studentId },
    select: { name: true, role: true, status: true, sectionId: true, section: { select: { classId: true } } },
  });
  if (!student || student.role !== 'STUDENT' || student.status !== 'ACTIVE' || student.section?.classId !== exam.classId) {
    throw new AppError('Choose an active student in this exam class.', 400);
  }
  if (assignments && !assignments.some(({ sectionId }) => sectionId === null || sectionId === student.sectionId)) {
    throw new AppError('This student is outside your assigned sections.', 403);
  }
  try {
    const mark = await db().mark.create({
      data: { ...input, examId, comment: input.comment || null },
      select: { id: true, studentId: true, score: true, comment: true, updatedAt: true },
    });
    auditService.record({
      actor: user,
      action: 'MARK_RECORDED',
      entityType: 'Mark',
      entityId: mark.id,
      summary: `${user.name} recorded ${mark.score}/${exam.maxMarks} for ${student.name} in "${exam.title}".`,
      metadata: { examId, studentId: mark.studentId, score: mark.score },
    }).catch(() => {});
    return mark;
  } catch (error) {
    if (error.code === 'P2002') throw new AppError('A mark already exists for this student and exam.', 409);
    throw error;
  }
}

async function updateMark(markId, changes, user) {
  const mark = await db().mark.findUnique({
    where: { id: markId },
    select: {
      score: true,
      exam: { select: { title: true, classId: true, subjectId: true, maxMarks: true } },
      student: { select: { name: true, sectionId: true } },
    },
  });
  if (!mark) throw new AppError('Mark not found.', 404);
  const assignments = await requireAssignment(user, mark.exam.classId, mark.exam.subjectId);
  if (changes.score !== undefined && changes.score > mark.exam.maxMarks) {
    throw new AppError('Score cannot exceed the exam maximum.', 400);
  }
  if (assignments && !assignments.some(({ sectionId }) => sectionId === null || sectionId === mark.student.sectionId)) {
    throw new AppError('This student is outside your assigned sections.', 403);
  }
  const updated = await db().mark.update({
    where: { id: markId },
    data: changes,
    select: { id: true, studentId: true, score: true, comment: true, updatedAt: true },
  });
  const scoreChanged = changes.score !== undefined && changes.score !== mark.score;
  auditService.record({
    actor: user,
    action: 'MARK_UPDATED',
    entityType: 'Mark',
    entityId: updated.id,
    summary: scoreChanged
      ? `${user.name} changed ${mark.student.name}'s mark in "${mark.exam.title}" from ${mark.score} to ${updated.score}.`
      : `${user.name} updated the feedback on ${mark.student.name}'s mark in "${mark.exam.title}".`,
    metadata: { studentId: updated.studentId, from: mark.score, to: updated.score },
  }).catch(() => {});
  return updated;
}

async function hasModify(user) {
  if (user.role === 'ADMIN') return true;
  const permission = await db().permission.findUnique({
    where: { role_module: { role: user.role, module: 'MARKS' } },
    select: { canModify: true },
  });
  return Boolean(permission?.canModify);
}

async function loadExamForManage(examId, user) {
  const exam = await db().exam.findUnique({
    where: { id: examId },
    select: { id: true, classId: true, subjectId: true, maxMarks: true, examDate: true, createdById: true, _count: { select: { marks: true } } },
  });
  if (!exam) throw new AppError('Exam not found.', 404);
  const assignments = await requireAssignment(user, exam.classId, exam.subjectId);
  return { exam, assignments };
}

const inScope = (assignments, sectionId) => !assignments
  || assignments.some((row) => row.sectionId === null || row.sectionId === sectionId);

/** Fix a wrong title, date or maximum. The maximum cannot drop below a score that is already recorded. */
async function updateExam(examId, changes, user) {
  const { exam } = await loadExamForManage(examId, user);
  if (changes.maxMarks !== undefined && exam._count.marks) {
    const top = await db().mark.aggregate({ where: { examId }, _max: { score: true } });
    if (top._max.score != null && top._max.score > changes.maxMarks) {
      throw new AppError(`A recorded score of ${top._max.score} is higher than ${changes.maxMarks}. Correct that mark first.`, 400);
    }
  }
  return db().exam.update({
    where: { id: examId },
    data: {
      ...(changes.title !== undefined ? { title: changes.title } : {}),
      ...(changes.category !== undefined ? { category: changes.category } : {}),
      ...(changes.maxMarks !== undefined ? { maxMarks: changes.maxMarks } : {}),
      ...(changes.examDate !== undefined ? { examDate: new Date(changes.examDate) } : {}),
    },
    select: EXAM_DETAILS,
  });
}

/** An exam with no marks can be removed by whoever manages it; one with marks needs modify access. */
async function deleteExam(examId, user) {
  const { exam } = await loadExamForManage(examId, user);
  if (exam._count.marks && !(await hasModify(user))) {
    throw new AppError('This exam already has marks. Ask the class teacher or an administrator to delete it.', 403);
  }
  await db().exam.delete({ where: { id: examId } });
  return { id: examId, marksRemoved: exam._count.marks };
}

async function deleteMark(markId, user) {
  const mark = await db().mark.findUnique({
    where: { id: markId },
    select: { id: true, exam: { select: { classId: true, subjectId: true } }, student: { select: { sectionId: true } } },
  });
  if (!mark) throw new AppError('Mark not found.', 404);
  const assignments = await requireAssignment(user, mark.exam.classId, mark.exam.subjectId);
  if (!inScope(assignments, mark.student.sectionId)) {
    throw new AppError('This student is outside your assigned sections.', 403);
  }
  await db().mark.delete({ where: { id: markId } });
  return { id: markId };
}

/** Save a whole sheet in one request. Rows with a null score are skipped, so a half-filled sheet is fine. */
async function saveExamMarks(examId, { marks }, user) {
  const { exam, assignments } = await loadExamForManage(examId, user);
  if (exam.examDate && new Date(exam.examDate) > new Date()) {
    throw new AppError('Marks cannot be entered before the exam has taken place.', 400);
  }
  const rows = marks.filter((row) => row.score !== null);
  if (!rows.length) return { saved: 0 };
  const over = rows.find((row) => row.score > exam.maxMarks);
  if (over) throw new AppError(`Scores cannot exceed the exam maximum of ${exam.maxMarks}.`, 400);

  const students = await db().user.findMany({
    where: { id: { in: rows.map((row) => row.studentId) }, role: 'STUDENT', status: 'ACTIVE', section: { classId: exam.classId } },
    select: { id: true, sectionId: true },
  });
  if (students.length !== rows.length) throw new AppError('Every mark must belong to an active student in this exam class.', 400);
  if (students.some((student) => !inScope(assignments, student.sectionId))) {
    throw new AppError('One or more students are outside your assigned sections.', 403);
  }
  await db().$transaction(rows.map((row) => db().mark.upsert({
    where: { examId_studentId: { examId, studentId: row.studentId } },
    create: { examId, studentId: row.studentId, score: row.score, comment: row.comment || null },
    update: { score: row.score, comment: row.comment || null },
  })));
  return { saved: rows.length };
}

async function getMyMarks(user) {
  const marks = await db().mark.findMany({
    where: { studentId: user.id },
    select: {
      id: true,
      score: true,
      comment: true,
      updatedAt: true,
      exam: {
        select: {
          id: true,
          title: true,
          maxMarks: true,
          category: true,
          examDate: true,
          subject: { select: { id: true, name: true } },
          schoolClass: { select: { id: true, name: true, academicYear: true } },
        },
      },
    },
    orderBy: [{ exam: { examDate: 'asc' } }],
  });
  return marks;
}

function getMyTermMarks(user) {
  return db().termMark.findMany({
    where: { studentId: user.id },
    select: {
      academicYear: true,
      mt1Mark: true,
      hyMark: true,
      mt2Mark: true,
      subject: {
        select: {
          id: true,
          name: true,
          mt1MaxMarks: true,
          hyMaxMarks: true,
          mt2MaxMarks: true,
          schoolClass: { select: { name: true, academicYear: true } },
        },
      },
    },
    orderBy: [{ academicYear: 'desc' }, { subject: { name: 'asc' } }],
  });
}

/** Flattens exam marks and MT1/HY/MT2 term marks into one list of { subject, exam, score, maxMarks, percentage }. */
function toResultRows(marks, termMarks) {
  const examResults = marks.map((mark) => ({
    examId: mark.exam.id,
    exam: mark.exam.title,
    subject: mark.exam.subject.name,
    category: mark.exam.category || 'EXAM',
    date: mark.exam.examDate,
    score: mark.score,
    maxMarks: mark.exam.maxMarks,
    percentage: Number(((mark.score / mark.exam.maxMarks) * 100).toFixed(1)),
  }));
  const fixedResults = termMarks.flatMap((mark) => [
    ['MT1', mark.mt1Mark, mark.subject.mt1MaxMarks],
    ['HY', mark.hyMark, mark.subject.hyMaxMarks],
    ['MT2', mark.mt2Mark, mark.subject.mt2MaxMarks],
  ].filter(([, score]) => score !== null).map(([assessment, score, maxMarks]) => ({
    examId: `${mark.subject.id}-${mark.academicYear}-${assessment}`,
    exam: assessment,
    subject: mark.subject.name,
    category: 'TERM',
    date: null,
    academicYear: mark.academicYear,
    score,
    maxMarks,
    percentage: Number(((score / maxMarks) * 100).toFixed(1)),
  })));
  // `at` is the moment the assessment belongs to, so every screen sorts them the same way.
  return [...examResults, ...fixedResults].map((row) => ({ ...row, at: sortKey(row) }));
}

function summarise(results) {
  return {
    results,
    averagePercentage: results.length
      ? Number((results.reduce((sum, item) => sum + item.percentage, 0) / results.length).toFixed(1))
      : null,
    // Chronological series for the improvement graph (see utils/graphData.js).
    graph: buildGraph(results),
  };
}

/**
 * A student's results, graph and summary. `filters` ({ category, subject }) narrows what is graphed and listed;
 * `facets` always describes everything the student has, so the screen can show a stable set of tabs.
 * The signed-in student's own page and a teacher's view of that student both come through here, so they always agree.
 */
async function getMyPerformance(user, filters = {}) {
  const [marks, termMarks] = await Promise.all([getMyMarks(user), getMyTermMarks(user)]);
  const all = toResultRows(marks, termMarks);
  const picked = { category: filters.category || null, subject: filters.subject || null };
  return {
    ...summarise(filterResults(all, picked)),
    filters: picked,
    facets: buildFacets(all),
  };
}

const SECTION_LABEL = { select: { id: true, name: true, schoolClass: { select: { id: true, name: true, academicYear: true } } } };
const sectionSummary = (section) => (section
  ? { id: section.id, name: section.name, className: section.schoolClass?.name || null, academicYear: section.schoolClass?.academicYear || null }
  : null);

/**
 * A student's own marks added up per subject, with the section they are in.
 * Always about the signed-in student: there is no way to ask for someone else's.
 */
async function getMySubjectSummary(user) {
  if (user.role !== 'STUDENT') throw new AppError('This view is for students.', 403);
  const [account, marks, termMarks] = await Promise.all([
    db().user.findUnique({
      where: { id: user.id },
      select: { id: true, name: true, institutionalId: true, rollNumber: true, section: SECTION_LABEL },
    }),
    getMyMarks(user),
    getMyTermMarks(user),
  ]);
  if (!account) throw new AppError('Student not found.', 404);
  const { subjects, total } = subjectTotals(toResultRows(marks, termMarks));
  return {
    student: { id: account.id, name: account.name, institutionalId: account.institutionalId, rollNumber: account.rollNumber },
    section: sectionSummary(account.section),
    subjects,
    total,
  };
}

/**
 * Every active student with their total marks in each subject (exams plus MT1 / HY / MT2), their name and their
 * section. For the principal and administrators only; optionally narrowed to one class or section.
 */
async function getSchoolSubjectSummary(user, { classId, sectionId } = {}) {
  if (!['ADMIN', 'PRINCIPAL'].includes(user.role)) throw new AppError('You are not allowed to view this.', 403);
  const students = await db().user.findMany({
    where: {
      role: 'STUDENT',
      status: 'ACTIVE',
      ...(sectionId ? { sectionId } : {}),
      ...(classId ? { section: { classId } } : {}),
    },
    select: { id: true, name: true, institutionalId: true, rollNumber: true, section: SECTION_LABEL },
  });
  const performance = await getPerformanceForStudents(students.map((student) => student.id));
  const rows = students.map((student) => ({
    id: student.id,
    name: student.name,
    institutionalId: student.institutionalId,
    rollNumber: student.rollNumber,
    section: sectionSummary(student.section),
    ...subjectTotals(performance.get(student.id)?.results || []),
  })).sort((a, b) => (a.section?.className || '').localeCompare(b.section?.className || '', undefined, { numeric: true })
    || (a.section?.name || '').localeCompare(b.section?.name || '', undefined, { numeric: true })
    || String(a.rollNumber || '').localeCompare(String(b.rollNumber || ''), undefined, { numeric: true })
    || a.name.localeCompare(b.name));
  const subjects = [...new Set(rows.flatMap((row) => row.subjects.map((item) => item.subject)))].sort((a, b) => a.localeCompare(b));
  return { subjects, students: rows };
}

/**
 * Performance for many students in two queries (used by the class progress table).
 * Returns a Map of studentId -> { results, averagePercentage, graph }.
 */
async function getPerformanceForStudents(studentIds) {
  const byStudent = new Map(studentIds.map((id) => [id, { marks: [], termMarks: [] }]));
  if (!studentIds.length) return new Map();
  const [marks, termMarks] = await Promise.all([
    db().mark.findMany({
      where: { studentId: { in: studentIds } },
      select: {
        studentId: true,
        score: true,
        exam: { select: { id: true, title: true, maxMarks: true, category: true, examDate: true, subject: { select: { id: true, name: true } } } },
      },
    }),
    db().termMark.findMany({
      where: { studentId: { in: studentIds } },
      select: {
        studentId: true, academicYear: true, mt1Mark: true, hyMark: true, mt2Mark: true,
        subject: { select: { id: true, name: true, mt1MaxMarks: true, hyMaxMarks: true, mt2MaxMarks: true } },
      },
    }),
  ]);
  marks.forEach((mark) => byStudent.get(mark.studentId)?.marks.push(mark));
  termMarks.forEach((mark) => byStudent.get(mark.studentId)?.termMarks.push(mark));
  return new Map([...byStudent.entries()].map(([id, rows]) => [id, summarise(toResultRows(rows.marks, rows.termMarks))]));
}

/** Every ACTIVE student this user can see marks for: all of them for leadership, assigned classes for staff. */
async function studentsInScope(user) {
  if (['ADMIN', 'PRINCIPAL'].includes(user.role)) {
    return db().user.findMany({
      where: { role: 'STUDENT', status: 'ACTIVE' },
      select: { id: true, name: true, rollNumber: true, section: { select: { id: true, name: true, classId: true, schoolClass: { select: { name: true } } } } },
    });
  }
  if (!['TEACHER', 'CLASS_TEACHER'].includes(user.role)) return [];
  const assignments = await db().teacherAssignment.findMany({ where: { teacherId: user.id }, select: { classId: true, sectionId: true } });
  const classTeacherSections = await db().section.findMany({ where: { classTeacherId: user.id }, select: { id: true } });
  // Only a whole-class assignment (no section) opens the whole class; a section assignment opens just that section.
  const classIds = [...new Set(assignments.filter((row) => !row.sectionId).map((row) => row.classId))];
  const sectionIds = [...new Set([...assignments.map((row) => row.sectionId).filter(Boolean), ...classTeacherSections.map((row) => row.id)])];
  if (!classIds.length && !sectionIds.length) return [];
  return db().user.findMany({
    where: {
      role: 'STUDENT',
      status: 'ACTIVE',
      OR: [
        ...(sectionIds.length ? [{ sectionId: { in: sectionIds } }] : []),
        ...(classIds.length ? [{ section: { classId: { in: classIds } } }] : []),
      ],
    },
    select: { id: true, name: true, rollNumber: true, section: { select: { id: true, name: true, classId: true, schoolClass: { select: { name: true } } } } },
  });
}

/** Students whose overall average (across every exam and term mark) is below the threshold, worst first. */
async function getStrugglingStudents(user, { threshold = 50, limit = 25 } = {}) {
  if (!['ADMIN', 'PRINCIPAL', 'TEACHER', 'CLASS_TEACHER'].includes(user.role)) {
    throw new AppError('You are not allowed to view this.', 403);
  }
  const students = await studentsInScope(user);
  if (!students.length) return [];
  const studentIds = students.map((student) => student.id);

  const [marks, termMarks] = await Promise.all([
    db().mark.findMany({
      where: { studentId: { in: studentIds } },
      select: { studentId: true, score: true, exam: { select: { maxMarks: true } } },
    }),
    db().termMark.findMany({
      where: { studentId: { in: studentIds } },
      select: {
        studentId: true, mt1Mark: true, hyMark: true, mt2Mark: true,
        subject: { select: { mt1MaxMarks: true, hyMaxMarks: true, mt2MaxMarks: true } },
      },
    }),
  ]);

  const percentagesByStudent = new Map(studentIds.map((id) => [id, []]));
  for (const mark of marks) {
    if (mark.score == null || !mark.exam?.maxMarks) continue;
    percentagesByStudent.get(mark.studentId)?.push((mark.score / mark.exam.maxMarks) * 100);
  }
  for (const row of termMarks) {
    [[row.mt1Mark, row.subject.mt1MaxMarks], [row.hyMark, row.subject.hyMaxMarks], [row.mt2Mark, row.subject.mt2MaxMarks]]
      .filter(([score, max]) => score != null && max)
      .forEach(([score, max]) => percentagesByStudent.get(row.studentId)?.push((score / max) * 100));
  }

  return students
    .map((student) => {
      const percentages = percentagesByStudent.get(student.id) || [];
      if (!percentages.length) return null;
      const average = Number((percentages.reduce((sum, value) => sum + value, 0) / percentages.length).toFixed(1));
      return {
        studentId: student.id,
        name: student.name,
        rollNumber: student.rollNumber,
        section: student.section ? `${student.section.schoolClass?.name || ''} · ${student.section.name}` : null,
        average,
        assessmentsGraded: percentages.length,
      };
    })
    .filter((row) => row && row.average < threshold)
    .sort((a, b) => a.average - b.average)
    .slice(0, limit);
}

const { audited } = require('./audit.service');

module.exports = {
  listExams,
  createExam, // audited inline (EXAM_CREATED) with subject/class names
  updateExam: audited(updateExam, { action: 'EXAM_UPDATED', entityType: 'Exam', summary: ([id], _r, actor) => `${actor?.name || 'Someone'} changed exam ${id}.` }),
  deleteExam: audited(deleteExam, { action: 'EXAM_DELETED', entityType: 'Exam', summary: ([id], result, actor) => `${actor?.name || 'Someone'} deleted exam ${id} and ${result?.marksRemoved ?? 0} mark(s).` }),
  getExamMarks,
  createMark, // audited inline (MARK_RECORDED)
  updateMark, // audited inline (MARK_UPDATED)
  deleteMark: audited(deleteMark, { action: 'MARKS_CHANGED', entityType: 'Mark', summary: ([id], result, actor) => `${actor?.name || 'Someone'} deleted mark ${id}.` }),
  saveExamMarks: audited(saveExamMarks, { action: 'MARKS_CHANGED', entityType: 'Exam', summary: ([id], result, actor) => `${actor?.name || 'Someone'} saved ${result?.saved ?? 0} mark(s) for exam ${id}.` }),
  getMyMarks, getMyTermMarks, getMyPerformance, getPerformanceForStudents, getStrugglingStudents,
  getMySubjectSummary, getSchoolSubjectSummary,
};