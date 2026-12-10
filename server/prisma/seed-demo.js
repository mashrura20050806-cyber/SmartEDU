/**
 * Demo / sample data for LOCAL DEVELOPMENT ONLY.
 *
 *   cd server && npm run seed        # permissions + admin from .env (once)
 *   cd server && npm run seed:demo   # this file   (or: npm run seed:all)
 *
 * Creates one sample account per role (plus a pending teacher), two classes with sections,
 * subjects, teacher assignments, notices, class tasks with student submissions and grades,
 * marks, a weekly timetable, two weeks of student and staff attendance, notifications, task templates and a few
 * audit-log entries. Safe to re-run: it updates existing demo rows and resets the demo
 * accounts' password and sign-in code.
 *
 * Every demo account uses the SAME known password and a predictable sign-in code, so it must
 * never be run against a real database. Accounts are defined in src/config/demoAccounts.js.
 */
require('dotenv').config();
const { createHmac, randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const CodeFactory = require('../src/core/factories/CodeFactory');
const fileStorage = require('../src/utils/fileStorage');
const demo = require('../src/config/demoAccounts');

const {
  ACADEMIC_YEAR, CLASSES, SECTIONS, SUBJECTS, STAFF, STUDENTS, ALL_ACCOUNTS,
} = demo;

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo accounts: NODE_ENV is "production".');
  process.exit(1);
}
if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is not set. Add it to server/.env first (the same value the API uses).');
  process.exit(1);
}

const prisma = new PrismaClient();
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || demo.DEFAULT_DEMO_PASSWORD;
const CODE_PATTERN = /^[A-Z]{3}-[2-9A-HJ-NP-Z]{6}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (days) => new Date(Date.now() + days * DAY_MS);

function digest(code) {
  return createHmac('sha256', process.env.JWT_SECRET).update(code).digest('hex');
}

function scopeKey({ teacherId, classId, sectionId, subjectId }) {
  // Must match scopeKey() in src/services/assignment.service.js.
  return JSON.stringify([teacherId, classId, sectionId || '', subjectId || '']);
}

function assertCodes(accounts) {
  for (const account of accounts) {
    if (!CODE_PATTERN.test(account.code) || !CodeFactory.hasRolePrefix(account.role, account.code)) {
      throw new Error(`Demo code ${account.code} is not valid for role ${account.role}.`);
    }
  }
}

/** Today's calendar date in the school's timezone, as YYYY-MM-DD (matches attendance.service). */
function schoolToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.SCHOOL_TIMEZONE || 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

/** The last `count` school days (Sunday-Thursday) up to and including today, oldest first. */
function recentSchoolDays(count) {
  const days = [];
  let cursor = new Date(`${schoolToday()}T00:00:00.000Z`);
  while (days.length < count) {
    const weekday = cursor.getUTCDay(); // 5 = Friday, 6 = Saturday (weekend in Bangladesh)
    if (weekday !== 5 && weekday !== 6) days.push(new Date(cursor));
    cursor = new Date(cursor.getTime() - DAY_MS);
  }
  return days.reverse();
}

async function upsertClassStructure() {
  const classes = {};
  const sections = {};
  const subjects = {};
  for (const item of CLASSES) {
    const schoolClass = await prisma.schoolClass.upsert({
      where: { name_academicYear: { name: item.name, academicYear: ACADEMIC_YEAR } },
      create: { name: item.name, grade: item.grade, academicYear: ACADEMIC_YEAR },
      update: { grade: item.grade },
    });
    classes[item.key] = schoolClass;
    for (const name of SECTIONS) {
      sections[`${item.key}:${name}`] = await prisma.section.upsert({
        where: { classId_name: { classId: schoolClass.id, name } },
        create: { classId: schoolClass.id, name },
        update: {},
      });
    }
    for (const subject of SUBJECTS) {
      subjects[`${item.key}:${subject.code}`] = await prisma.subject.upsert({
        where: { classId_name: { classId: schoolClass.id, name: subject.name } },
        create: { classId: schoolClass.id, name: subject.name, code: subject.code },
        update: { code: subject.code },
      });
    }
  }
  return { classes, sections, subjects };
}

async function upsertUsers(sections) {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const users = {};
  for (const account of ALL_ACCOUNTS) {
    const loginCodeHash = await bcrypt.hash(account.code, 12);
    const sectionId = account.role === 'STUDENT' ? sections[`${account.cls}:${account.section}`].id : null;
    const data = {
      name: account.name,
      institutionalId: account.id,
      phone: account.phone,
      passwordHash,
      loginCodeHash,
      loginCodeDigest: digest(account.code),
      role: account.role,
      status: account.status || 'ACTIVE',
      failedLogins: 0,
      lockedUntil: null,
      ...(account.role === 'STUDENT'
        ? { guardianPhone: account.guardianPhone, rollNumber: account.roll, sectionId }
        : {}),
    };
    users[account.key] = await prisma.user.upsert({
      where: { email: account.email },
      create: { email: account.email, ...data },
      update: data,
    });
  }
  return users;
}

async function assignTeachers({ classes, sections, subjects, users }) {
  await prisma.section.update({ where: { id: sections['c5:SEC-A'].id }, data: { classTeacherId: users.classTeacher1.id } });
  await prisma.section.update({ where: { id: sections['c6:SEC-A'].id }, data: { classTeacherId: users.classTeacher2.id } });

  const assignments = [
    ['teacher1', 'c5', 'SEC-A', 'MATH'],
    ['teacher1', 'c5', 'SEC-B', 'MATH'],
    ['teacher1', 'c6', 'SEC-A', 'MATH'],
    ['teacher2', 'c5', 'SEC-A', 'ENG'],
    ['teacher2', 'c6', 'SEC-A', 'ENG'],
    ['teacher2', 'c6', 'SEC-B', 'ENG'],
    ['classTeacher1', 'c5', 'SEC-A', 'SCI'],
    ['classTeacher2', 'c6', 'SEC-A', 'SCI'],
  ];
  for (const [teacherKey, classKey, sectionName, subjectCode] of assignments) {
    const input = {
      teacherId: users[teacherKey].id,
      classId: classes[classKey].id,
      sectionId: sections[`${classKey}:${sectionName}`].id,
      subjectId: subjects[`${classKey}:${subjectCode}`].id,
    };
    await prisma.teacherAssignment.upsert({
      where: { scopeKey: scopeKey(input) },
      create: { ...input, scopeKey: scopeKey(input) },
      update: {},
    });
  }
}

async function ensureNotice({ title, body, scope, authorId, ...audience }) {
  const existing = await prisma.notice.findFirst({ where: { title, authorId } });
  if (existing) return existing;
  return prisma.notice.create({ data: { title, body, scope, authorId, recipientRoles: [], ...audience } });
}

async function seedNotices({ classes, sections, users }) {
  await ensureNotice({
    title: 'Welcome to the new academic year',
    body: 'Classes begin on Sunday at 8:30 AM. Please bring your timetable and ID card.',
    scope: 'SCHOOL',
    authorId: users.principal.id,
  });
  await ensureNotice({
    title: 'Annual sports day',
    body: 'Sports day is on the last Thursday of the month. Wear your house colours and bring a water bottle.',
    scope: 'SCHOOL',
    authorId: users.admin.id,
  });
  await ensureNotice({
    title: 'Staff meeting on Wednesday',
    body: 'All teachers: staff meeting at 2:00 PM in the library to plan the half-yearly exams.',
    scope: 'SCHOOL',
    recipientRoles: ['TEACHER', 'CLASS_TEACHER', 'ASSISTANT'],
    authorId: users.principal.id,
  });
  await ensureNotice({
    title: 'Class 5 parent-teacher meeting',
    body: 'The meeting for all Class 5 guardians is on Thursday at 10:00 AM in the main hall.',
    scope: 'CLASS',
    authorId: users.classTeacher1.id,
    classId: classes.c5.id,
  });
  await ensureNotice({
    title: 'Class 6 SEC-A science project',
    body: 'Submit your science project model by the end of next week.',
    scope: 'SECTION',
    authorId: users.classTeacher2.id,
    classId: classes.c6.id,
    sectionId: sections['c6:SEC-A'].id,
  });
  await ensureNotice({
    title: 'Library book overdue',
    body: 'Please return "The Little Prince" to the library this week.',
    scope: 'STUDENT',
    authorId: users.assistant.id,
    studentId: users.student1.id,
  });
}

function samplePdf(title) {
  const text = `BT /F1 18 Tf 50 740 Td (${title.replace(/[()\\]/g, '')}) Tj ET`;
  return Buffer.from([
    '%PDF-1.4',
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj',
    `4 0 obj<</Length ${text.length}>>stream\n${text}\nendstream endobj`,
    '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj',
    'trailer<</Root 1 0 R>>',
    '%%EOF',
  ].join('\n'));
}

async function ensureFile({
  title, description, kind, uploaderId, dueInDays, points = null, topic = null, attachment = true, ...scope
}) {
  const existing = await prisma.learningFile.findFirst({ where: { title, uploaderId } });
  if (existing) return existing;
  const storageKey = attachment ? `${randomUUID()}.pdf` : null;
  const buffer = attachment ? samplePdf(title) : null;
  if (attachment) await fileStorage.save(storageKey, buffer);
  return prisma.learningFile.create({
    data: {
      title,
      description,
      kind,
      originalName: attachment ? `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf` : null,
      storageKey,
      mimeType: attachment ? 'application/pdf' : null,
      sizeBytes: attachment ? buffer.length : null,
      dueAt: kind === 'TASK' ? daysFromNow(dueInDays) : null,
      points: kind === 'TASK' ? points : null,
      topic,
      uploaderId,
      ...scope,
    },
  });
}

// Class tasks and study materials, so every role's dashboard and the classwork stream have content.
async function seedFiles({ classes, sections, users }) {
  const files = {};
  files.math3 = await ensureFile({
    title: 'Math worksheet 3', description: 'Fractions practice. Show your working.', kind: 'TASK', points: 20, topic: 'Fractions',
    uploaderId: users.teacher1.id, dueInDays: 5, classId: classes.c5.id, sectionId: sections['c5:SEC-A'].id,
  });
  files.math2 = await ensureFile({
    title: 'Math worksheet 2', description: 'Addition and subtraction of mixed numbers.', kind: 'TASK', points: 20, topic: 'Fractions',
    uploaderId: users.teacher1.id, dueInDays: -4, classId: classes.c5.id, sectionId: sections['c5:SEC-A'].id,
  });
  files.reading = await ensureFile({
    title: 'Reading journal week 2', description: 'Write five sentences about the book you are reading.', kind: 'TASK', points: 10, topic: 'Reading',
    uploaderId: users.teacher2.id, dueInDays: 8, classId: classes.c5.id, attachment: false,
  });
  files.science = await ensureFile({
    title: 'Science project outline', description: 'One page outline of your model.', kind: 'TASK', points: 15, topic: 'Project',
    uploaderId: users.classTeacher2.id, dueInDays: 6, classId: classes.c6.id, sectionId: sections['c6:SEC-A'].id,
  });
  files.essay = await ensureFile({
    title: 'English essay: My hero', description: 'Write a short essay (150 words) about someone you admire.', kind: 'TASK', points: 25, topic: 'Writing',
    uploaderId: users.teacher2.id, dueInDays: 3, classId: classes.c6.id, sectionId: sections['c6:SEC-A'].id, attachment: false,
  });
  files.syllabus = await ensureFile({
    title: 'Class 5 term syllabus', description: 'Topics covered this term.', kind: 'MATERIAL', topic: 'Syllabus',
    uploaderId: users.classTeacher1.id, dueInDays: 0, classId: classes.c5.id,
  });
  files.formulas = await ensureFile({
    title: 'Math formula sheet', description: 'Quick reference for area and perimeter.', kind: 'MATERIAL', topic: 'Fractions',
    uploaderId: users.teacher1.id, dueInDays: 0, classId: classes.c5.id, sectionId: sections['c5:SEC-A'].id,
  });
  return files;
}

async function upsertSubmission(file, student, data) {
  return prisma.taskSubmission.upsert({
    where: { fileId_studentId: { fileId: file.id, studentId: student.id } },
    create: { fileId: file.id, studentId: student.id, ...data },
    update: data,
  });
}

// Every submission state the UI knows about: graded, returned, submitted, late and draft (plus "missing").
async function seedSubmissions({ files, users }) {
  const graded = await upsertSubmission(files.math2, users.student1, {
    textResponse: 'Worked through all ten problems. Problem 7 gave 3/4.',
    status: 'GRADED', grade: 18, feedback: 'Great work, watch the sign on problem 4.',
    submittedAt: daysFromNow(-5), gradedById: users.teacher1.id, gradedAt: daysFromNow(-3),
  });
  await upsertSubmission(files.math2, users.student2, {
    textResponse: 'Finished late, sorry!', status: 'LATE', submittedAt: daysFromNow(-2),
  });
  await upsertSubmission(files.math3, users.student1, {
    textResponse: 'Answers: 1) 1/2  2) 3/4  3) 5/6', status: 'SUBMITTED', submittedAt: daysFromNow(-1),
  });
  await upsertSubmission(files.math3, users.student2, {
    textResponse: 'Halfway done, will finish tomorrow.', status: 'DRAFT', submittedAt: daysFromNow(-1),
  });
  await upsertSubmission(files.reading, users.student3, {
    textResponse: 'I am reading Charlotte\'s Web. Wilbur is a pig. Charlotte is a spider. They are friends. I like it.',
    status: 'RETURNED', grade: 7, feedback: 'Lovely sentences. Add a capital letter to the title next time.',
    submittedAt: daysFromNow(-2), gradedById: users.teacher2.id, gradedAt: daysFromNow(-1),
  });
  await upsertSubmission(files.science, users.student5, {
    textResponse: 'My model shows the water cycle using a clear box and cotton.', status: 'SUBMITTED', submittedAt: daysFromNow(-1),
  });
  await upsertSubmission(files.essay, users.student6, {
    textResponse: 'My hero is my grandmother. She taught me to be kind and to work hard.', status: 'SUBMITTED', submittedAt: daysFromNow(-0.5),
  });

  const hasComments = await prisma.submissionComment.count({ where: { submissionId: graded.id } });
  if (!hasComments) {
    await prisma.submissionComment.createMany({
      data: [
        { submissionId: graded.id, authorId: users.student1.id, body: 'Thank you! Could you explain problem 4 in class?' },
        { submissionId: graded.id, authorId: users.teacher1.id, body: 'Of course, we will go through it on Sunday.' },
      ],
    });
  }
}

async function seedMarks({ classes, subjects, users }) {
  const subjectCodes = SUBJECTS.map((subject) => subject.code);
  for (const [studentIndex, student] of STUDENTS.entries()) {
    for (const [subjectIndex, code] of subjectCodes.entries()) {
      const subject = subjects[`${student.cls}:${code}`];
      const score = (term) => 55 + ((studentIndex * 7 + subjectIndex * 11 + term * 5) % 40);
      const marks = { mt1Mark: score(1), hyMark: score(2), mt2Mark: studentIndex % 2 === 0 ? score(3) : null };
      await prisma.termMark.upsert({
        where: {
          studentId_subjectId_academicYear: {
            studentId: users[student.key].id,
            subjectId: subject.id,
            academicYear: ACADEMIC_YEAR,
          },
        },
        create: { studentId: users[student.key].id, subjectId: subject.id, academicYear: ACADEMIC_YEAR, ...marks },
        update: marks,
      });
    }
  }

  // Results that already happened, spread over the year and across kinds of assessment, so every student's
  // performance graph has a real shape and the quiz / class test / exam / project tabs all have something in them.
  const past = [
    { title: 'Maths Quiz 1', code: 'MATH', category: 'QUIZ', creator: users.teacher1, max: 20, date: '2026-01-20T04:00:00.000Z' },
    { title: 'Class Test 1', code: 'MATH', category: 'CLASS_TEST', creator: users.teacher1, max: 50, date: '2026-02-15T04:00:00.000Z' },
    { title: 'English Quiz 1', code: 'ENG', category: 'QUIZ', creator: users.teacher2, max: 30, date: '2026-03-01T04:00:00.000Z' },
    { title: 'Science Quiz 1', code: 'SCI', category: 'QUIZ', creator: users.classTeacher1, max: 20, date: '2026-03-18T04:00:00.000Z' },
    { title: 'Bangla Class Test 1', code: 'BAN', category: 'CLASS_TEST', creator: users.admin, max: 40, date: '2026-04-12T04:00:00.000Z' },
    { title: 'English Class Test 1', code: 'ENG', category: 'CLASS_TEST', creator: users.teacher2, max: 40, date: '2026-05-10T04:00:00.000Z' },
    { title: 'Unit Exam 1', code: 'MATH', category: 'EXAM', creator: users.teacher1, max: 100, date: '2026-07-20T04:00:00.000Z' },
    { title: 'Unit Exam 1', code: 'SCI', category: 'EXAM', creator: users.classTeacher1, max: 100, date: '2026-07-22T04:00:00.000Z' },
    { title: 'Science Project', code: 'SCI', category: 'PROJECT', creator: users.classTeacher1, max: 30, date: '2026-09-05T04:00:00.000Z' },
    { title: 'Maths Quiz 2', code: 'MATH', category: 'QUIZ', creator: users.teacher1, max: 20, date: '2026-10-12T04:00:00.000Z' },
    { title: 'English Exam 1', code: 'ENG', category: 'EXAM', creator: users.teacher2, max: 100, date: '2026-10-28T04:00:00.000Z' },
  ];
  // Still to come, dated relative to now each time the seed runs, so the notification priority dots show every colour.
  const upcoming = [
    { title: 'Maths Quiz 3', code: 'MATH', category: 'QUIZ', creator: users.teacher1, max: 20, inHours: 20 },
    { title: 'English Class Test 2', code: 'ENG', category: 'CLASS_TEST', creator: users.teacher2, max: 40, inHours: 52 },
    { title: 'Half-yearly Exam', code: 'SCI', category: 'EXAM', creator: users.classTeacher1, max: 100, inHours: 24 * 12 },
  ];
  for (const classKey of ['c5', 'c6']) {
    for (const [itemIndex, item] of past.entries()) {
      const subject = subjects[`${classKey}:${item.code}`];
      const data = {
        category: item.category, maxMarks: item.max, examDate: new Date(item.date), createdById: item.creator.id,
      };
      const found = await prisma.exam.findFirst({ where: { title: item.title, classId: classes[classKey].id, subjectId: subject.id } });
      const exam = found
        ? await prisma.exam.update({ where: { id: found.id }, data })
        : await prisma.exam.create({ data: { title: item.title, classId: classes[classKey].id, subjectId: subject.id, ...data } });
      const subjectIndex = subjectCodes.indexOf(item.code);
      for (const [studentIndex, student] of STUDENTS.entries()) {
        if (student.cls !== classKey) continue;
        // Mostly a gentle climb through the year with a student-specific level, so trends read as improving / steady.
        const percent = Math.min(98, 50 + ((studentIndex * 7 + subjectIndex * 5 + itemIndex * 9) % 30) + itemIndex * 1.5);
        const score = Math.min(item.max, Math.round((item.max * percent) / 100));
        await prisma.mark.upsert({
          where: { examId_studentId: { examId: exam.id, studentId: users[student.key].id } },
          create: { examId: exam.id, studentId: users[student.key].id, score },
          update: { score },
        });
      }
    }

    for (const item of upcoming) {
      const subject = subjects[`${classKey}:${item.code}`];
      const examDate = new Date(Date.now() + item.inHours * 60 * 60 * 1000);
      const data = {
        category: item.category, maxMarks: item.max, examDate, createdById: item.creator.id,
      };
      const found = await prisma.exam.findFirst({ where: { title: item.title, classId: classes[classKey].id, subjectId: subject.id } });
      const exam = found
        ? await prisma.exam.update({ where: { id: found.id }, data })
        : await prisma.exam.create({ data: { title: item.title, classId: classes[classKey].id, subjectId: subject.id, ...data } });
      const kind = { QUIZ: 'quiz', CLASS_TEST: 'class test', EXAM: 'exam', PROJECT: 'project' }[item.category];
      for (const student of STUDENTS.filter((candidate) => candidate.cls === classKey)) {
        await upsertDemoNotification(users[student.key].id, `exam-new:${exam.id}`, {
          type: 'EXAM_NEW',
          title: `New ${kind}: ${exam.title}`,
          body: `${subject.name} \u00b7 ${dueText(examDate).replace('Due ', '')} \u00b7 out of ${item.max}`,
          link: '/app/marks',
          dueAt: examDate,
          priority: item.inHours <= 3 ? 'HIGH' : 'NORMAL',
        });
      }
    }
  }
}

// Two weeks of student attendance. Pattern is deterministic: mostly present, a few late/absent/excused,
// and one student (Tanvir) deliberately below the 75% warning line so that banner can be seen.
async function seedAttendance({ sections, users }) {
  const days = recentSchoolDays(14);
  const markerFor = { c5: users.classTeacher1, c6: users.classTeacher2 };
  const rows = [];
  for (const [studentIndex, student] of STUDENTS.entries()) {
    for (const [dayIndex, date] of days.entries()) {
      let status = 'PRESENT';
      if ((dayIndex + studentIndex * 3) % 9 === 0) status = 'LATE';
      if ((dayIndex * 2 + studentIndex) % 11 === 0) status = 'ABSENT';
      if ((dayIndex + studentIndex) % 13 === 5) status = 'EXCUSED';
      if (student.key === 'student3' && dayIndex % 3 !== 0) status = 'ABSENT';
      rows.push({
        studentId: users[student.key].id,
        sectionId: sections[`${student.cls}:${student.section}`].id,
        date,
        status,
        remark: status === 'EXCUSED' ? 'Medical leave' : null,
        markedById: markerFor[student.cls].id,
      });
    }
  }
  for (const row of rows) {
    await prisma.attendanceRecord.upsert({
      where: { studentId_date_period: { studentId: row.studentId, date: row.date, period: 0 } },
      create: row,
      update: { sectionId: row.sectionId, status: row.status, remark: row.remark, markedById: row.markedById },
    });
  }

  // Staff check-in / check-out. The assistant is sometimes late (after 09:15).
  const staffKeys = ['principal', 'teacher1', 'teacher2', 'classTeacher1', 'classTeacher2', 'assistant'];
  for (const [staffIndex, key] of staffKeys.entries()) {
    for (const [dayIndex, date] of days.entries()) {
      const isToday = dayIndex === days.length - 1;
      const late = (dayIndex + staffIndex) % 6 === 0;
      const absent = key !== 'principal' && (dayIndex * 3 + staffIndex) % 17 === 0;
      const status = absent ? 'ABSENT' : late ? 'LATE' : 'PRESENT';
      const at = (hour, minute) => new Date(date.getTime() + ((hour - 6) * 60 + minute) * 60 * 1000); // Dhaka = UTC+6
      const data = {
        status,
        checkInAt: absent ? null : late ? at(9, 25 + staffIndex) : at(8, 10 + staffIndex * 4),
        checkOutAt: absent || isToday ? null : at(15, 30 + staffIndex),
        remark: absent ? 'Sick leave' : null,
        markedById: users.principal.id,
      };
      await prisma.staffAttendance.upsert({
        where: { userId_date: { userId: users[key].id, date } },
        create: { userId: users[key].id, date, ...data },
        update: data,
      });
    }
  }
}

/**
 * Sample notifications are written exactly the way the live code writes them (same titles, bodies, links and
 * types as submission.service, attendance.service, notice.controller, ...) and are derived from the rows
 * seeded above, so every name, score, task and date in the bell matches what the person finds when they click.
 * Each one carries a `demo:` dedupeKey, so re-running the seed refreshes them in place instead of piling up
 * duplicates or leaving stale text behind.
 */
async function upsertDemoNotification(userId, key, { type, title, body = null, link = null, isRead = false, createdAt = new Date(), priority = 'NORMAL', dueAt = null }) {
  const dedupeKey = `demo:${key}`;
  return prisma.notification.upsert({
    where: { userId_dedupeKey: { userId, dedupeKey } },
    create: { userId, dedupeKey, type, title, body, link, isRead, createdAt, priority, dueAt },
    update: { type, title, body, link, isRead, createdAt, priority, dueAt },
  });
}

// What the first (hand-written, hard-coded) version of this seed wrote. Removed so old databases don't keep them.
const LEGACY_DEMO_TITLES = [
  'Math worksheet 2 was graded',
  'New task: Math worksheet 3',
  'Class 5 parent-teacher meeting',
  'Marked absent recently',
  'Rafiq Ahmed turned in Math worksheet 3',
  'Imran Hossain turned in English essay: My hero',
  'New registration awaiting approval',
];

const dueText = (date) => `Due ${new Intl.DateTimeFormat('en-US', {
  timeZone: process.env.SCHOOL_TIMEZONE || 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short',
}).format(date)}`;

async function seedNotifications({ users, files }) {
  const demoUserIds = Object.values(users).map((user) => user.id);
  await prisma.notification.deleteMany({ where: { userId: { in: demoUserIds }, dedupeKey: null, title: { in: LEGACY_DEMO_TITLES } } });

  const submissions = await prisma.taskSubmission.findMany({
    where: { fileId: { in: Object.values(files).map((file) => file.id) } },
    select: { fileId: true, studentId: true, status: true, grade: true, submittedAt: true, gradedAt: true },
  });
  const submissionFor = (file, student) => submissions.find((row) => row.fileId === file.id && row.studentId === student.id);
  const meeting = await prisma.notice.findFirst({ where: { title: 'Class 5 parent-teacher meeting' } });
  const comments = await prisma.submissionComment.findMany({
    where: { submission: { fileId: files.math2.id, studentId: users.student1.id } },
    orderBy: { createdAt: 'asc' },
    select: { body: true, createdAt: true, authorId: true },
  });
  const lastAbsence = await prisma.attendanceRecord.findFirst({ where: { studentId: users.student3.id, status: 'ABSENT' }, orderBy: { date: 'desc' } });

  // --- Student 1 (Rafiq Ahmed) ---
  const math2 = submissionFor(files.math2, users.student1);
  await upsertDemoNotification(users.student1.id, 'math2-graded', {
    type: 'TASK_GRADED', title: `"${files.math2.title}" was graded`, body: `Score: ${math2.grade}`,
    link: `/app/tasks/${files.math2.id}`, createdAt: math2.gradedAt,
  });
  await upsertDemoNotification(users.student1.id, 'math3-new', {
    type: 'TASK_NEW', title: `New task: ${files.math3.title}`, body: dueText(files.math3.dueAt),
    link: `/app/tasks/${files.math3.id}`, isRead: true, createdAt: files.math3.createdAt, dueAt: files.math3.dueAt,
  });
  if (meeting) {
    await upsertDemoNotification(users.student1.id, 'meeting-notice', {
      type: 'NOTICE', title: 'New notice', body: meeting.title, link: '/app/notices', createdAt: meeting.createdAt,
    });
  }
  const teacherReply = comments.find((comment) => comment.authorId === users.teacher1.id);
  if (teacherReply) {
    await upsertDemoNotification(users.student1.id, 'math2-comment', {
      type: 'SUBMISSION_COMMENT', title: `New comment on "${files.math2.title}"`, body: teacherReply.body,
      link: `/app/tasks/${files.math2.id}`, isRead: true, createdAt: teacherReply.createdAt,
    });
  }

  // --- Student 3 (Tanvir Hasan): absence + a returned task ---
  if (lastAbsence) {
    await upsertDemoNotification(users.student3.id, 'absent', {
      type: 'ATTENDANCE', title: `Marked absent on ${lastAbsence.date.toISOString().slice(0, 10)}`,
      body: 'If this is a mistake, please tell your class teacher.', link: '/app/attendance', createdAt: lastAbsence.date,
    });
  }
  const reading = submissionFor(files.reading, users.student3);
  await upsertDemoNotification(users.student3.id, 'reading-returned', {
    type: 'TASK_GRADED', title: `"${files.reading.title}" was graded`, body: `Score: ${reading.grade}`,
    link: `/app/tasks/${files.reading.id}`, createdAt: reading.gradedAt,
  });

  // --- Teachers: work that was turned in ---
  const turnedIn = [
    { key: 'math3-rafiq', teacher: users.teacher1, student: users.student1, file: files.math3 },
    { key: 'math2-sadia', teacher: users.teacher1, student: users.student2, file: files.math2 },
    { key: 'essay-imran', teacher: users.teacher2, student: users.student6, file: files.essay },
    { key: 'science-nabila', teacher: users.classTeacher2, student: users.student5, file: files.science },
  ];
  for (const { key, teacher, student, file } of turnedIn) {
    const submission = submissionFor(file, student);
    await upsertDemoNotification(teacher.id, key, {
      type: 'TASK_SUBMITTED', title: `${student.name} turned in "${file.title}"`,
      body: submission.status === 'LATE' ? 'Turned in after the due date.' : 'Ready to review.',
      link: `/app/files/${file.id}/submissions`, createdAt: submission.submittedAt,
    });
  }
  const studentComment = comments.find((comment) => comment.authorId === users.student1.id);
  if (studentComment) {
    await upsertDemoNotification(users.teacher1.id, 'math2-comment', {
      type: 'SUBMISSION_COMMENT', title: `New comment on "${files.math2.title}"`, body: studentComment.body,
      link: `/app/files/${files.math2.id}/submissions`, isRead: true, createdAt: studentComment.createdAt,
    });
  }

  // --- Leadership: the pending teacher registration is a real PENDING account in this seed ---
  const pending = users.pending;
  if (pending) {
    for (const key of ['admin', 'principal']) {
      await upsertDemoNotification(users[key].id, 'pending-teacher', {
        type: 'REGISTRATION_PENDING', title: 'New registration awaiting approval',
        body: `${pending.name} (${pending.role}) is waiting to be approved.`, link: '/app/approvals', createdAt: pending.createdAt,
      });
    }
  }
}

async function seedTemplates({ users }) {
  const templates = [
    { creatorId: users.teacher1.id, title: 'Weekly practice sheet', description: 'Ten problems on this week\'s topic. Show your working.', points: 20, topic: 'Practice', durationDays: 7 },
    { creatorId: users.teacher2.id, title: 'Reading response', description: 'Write five sentences about what you read.', points: 10, topic: 'Reading', durationDays: 5 },
  ];
  for (const template of templates) {
    const existing = await prisma.taskTemplate.findFirst({ where: { creatorId: template.creatorId, title: template.title } });
    if (!existing) await prisma.taskTemplate.create({ data: template });
  }
}

async function seedAudit({ users }) {
  if (await prisma.auditLog.count({ where: { summary: { startsWith: '[demo]' } } })) return;
  const entries = [
    { actor: users.admin, action: 'USER_CREATED', entityType: 'User', entityId: users.teacher1.id, summary: '[demo] Demo Administrator created the account for Abdul Karim.' },
    { actor: users.admin, action: 'PERMISSION_UPDATED', entityType: 'Permission', entityId: null, summary: '[demo] Demo Administrator reviewed the role permission matrix.' },
    { actor: users.principal, action: 'NOTICE_CREATED', entityType: 'Notice', entityId: null, summary: '[demo] Farhana Rahman published "Welcome to the new academic year".' },
    { actor: users.teacher1, action: 'FILE_UPLOADED', entityType: 'LearningFile', entityId: null, summary: '[demo] Abdul Karim posted "Math worksheet 3".' },
    { actor: users.teacher1, action: 'SUBMISSION_GRADED', entityType: 'TaskSubmission', entityId: null, summary: '[demo] Abdul Karim graded a submission for "Math worksheet 2".' },
    { actor: users.classTeacher1, action: 'ATTENDANCE_MARKED', entityType: 'Section', entityId: null, summary: '[demo] Shamim Hossain recorded attendance for Class 5 SEC-A.' },
  ];
  await prisma.auditLog.createMany({
    data: entries.map((entry) => ({
      actorId: entry.actor.id,
      actorName: entry.actor.name,
      actorRole: entry.actor.role,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      summary: entry.summary,
    })),
  });
}

async function seedSectionInfo({ sections, users }) {
  const entries = [
    ['c5:SEC-A', users.classTeacher1, {
      routine: 'Sunday-Thursday, 9:00-15:00. Maths and English in the morning, Science and Art after lunch.',
      syllabus: 'Term 1: Maths chapters 1-6, English units 1-4, Science chapters 1-3. Term 2 outline will be shared in October.',
      examNotes: 'Half-yearly exam starts in the first week of December. Bring a geometry box; calculators are not allowed.',
      remarks: 'The class is doing well overall. Please encourage daily reading at home.',
    }],
    ['c6:SEC-A', users.classTeacher2, {
      routine: 'Sunday-Thursday, 9:00-15:30. Lab sessions every Tuesday.',
      syllabus: 'Term 1: Maths chapters 1-5, English units 1-3, Science chapters 1-4.',
      examNotes: 'Mid-term 2 practice papers are posted under Files & tasks.',
      remarks: 'Science project groups were announced this week.',
    }],
  ];
  for (const [key, teacher, info] of entries) {
    const sectionId = sections[key].id;
    await prisma.sectionInfo.upsert({
      where: { sectionId },
      create: { sectionId, ...info, updatedById: teacher.id },
      update: { ...info, updatedById: teacher.id },
    });
  }
}

/**
 * Sample weekly timetable: a bell schedule (only if none exists yet) and Sunday-Thursday lessons for
 * every demo section (only for sections that have no lessons yet, so edits made in the app survive a re-run).
 * Subjects rotate so that no two sections have the same subject in the same slot, which keeps a teacher
 * from being booked twice at once. Subjects without an assigned teacher are listed with no teacher.
 */
const BELL_SCHEDULE = [
  { number: 1, startTime: '09:00', endTime: '09:45' },
  { number: 2, startTime: '09:45', endTime: '10:30' },
  { number: 3, startTime: '10:30', endTime: '11:15' },
  { number: 4, label: 'Break', startTime: '11:15', endTime: '11:45', isBreak: true },
  { number: 5, startTime: '11:45', endTime: '12:30' },
  { number: 6, startTime: '12:30', endTime: '13:15' },
  { number: 7, startTime: '13:15', endTime: '14:00' },
];

async function seedTimetable({ sections, subjects, users, classes }) {
  if (await prisma.timetablePeriod.count() === 0) {
    await prisma.timetablePeriod.createMany({
      data: BELL_SCHEDULE.map((period) => ({ label: null, isBreak: false, ...period })),
    });
  }

  const teacherBySlot = new Map();
  const assignments = await prisma.teacherAssignment.findMany({
    where: { teacherId: { in: Object.values(users).map((user) => user.id) } },
    select: { teacherId: true, sectionId: true, subjectId: true },
  });
  for (const row of assignments) teacherBySlot.set(`${row.sectionId}:${row.subjectId}`, row.teacherId);

  const teaching = BELL_SCHEDULE.filter((period) => !period.isBreak);
  const sectionKeys = Object.keys(sections);
  for (const [sectionIndex, key] of sectionKeys.entries()) {
    const [classKey] = key.split(':');
    const section = sections[key];
    if (await prisma.timetableEntry.count({ where: { sectionId: section.id } }) > 0) continue;
    const subjectList = SUBJECTS.map((subject) => subjects[`${classKey}:${subject.code}`]);
    const grade = classes[classKey].grade;
    const room = `Room ${grade}0${(sectionIndex % SECTIONS.length) + 1}`;
    const data = [];
    for (let day = 0; day <= 4; day += 1) { // Sunday-Thursday
      teaching.forEach((period, slot) => {
        const subject = subjectList[(slot + day + sectionIndex) % subjectList.length];
        data.push({
          sectionId: section.id,
          dayOfWeek: day,
          periodNumber: period.number,
          subjectId: subject.id,
          teacherId: teacherBySlot.get(`${section.id}:${subject.id}`) || null,
          room,
        });
      });
    }
    await prisma.timetableEntry.createMany({ data });
  }
}

async function main() {
  assertCodes(ALL_ACCOUNTS);
  const permissionCount = await prisma.permission.count();
  if (permissionCount === 0) {
    throw new Error('No role permissions found. Run "npm run seed" first, then run this again.');
  }

  const structure = await upsertClassStructure();
  const users = await upsertUsers(structure.sections);
  const context = { ...structure, users };
  await assignTeachers(context);
  await seedSectionInfo(context);
  await seedTimetable(context);
  await seedNotices(context);
  context.files = await seedFiles(context);
  await seedSubmissions(context);
  await seedMarks(context);
  await seedAttendance(context);
  await seedNotifications(context);
  await seedTemplates(context);
  await seedAudit(context);

  console.log('\nDemo data ready. LOCAL DEVELOPMENT ONLY - these accounts share one known password.\n');
  console.table(ALL_ACCOUNTS.map((account) => ({
    role: account.role,
    name: account.name,
    email: account.email,
    password: DEMO_PASSWORD,
    code: account.code,
    status: account.status || 'ACTIVE',
  })));
  console.log('Skip the typing: open http://localhost:5174/quick to sign in with one click.');
}

main()
  .catch((error) => {
    console.error('Demo seed failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
