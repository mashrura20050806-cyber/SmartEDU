const test = require('node:test');
const assert = require('node:assert/strict');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const marksService = require('../../src/services/marks.service');
const noticeService = require('../../src/services/notice.service');

test('student notice queries include role, class, section, and individual targeting', async () => {
  const previous = DatabaseConnection.instance;
  let query;
  DatabaseConnection.instance = {
    getClient: () => ({
      user: {
        findUnique: async () => ({
          sectionId: 'e0411e7c-cb03-4817-9974-80d83d2225f7',
          section: { classId: '35326fba-0790-4a79-93d6-8ce121315095' },
        }),
      },
      notice: {
        findMany: async (args) => { query = args; return []; },
      },
    }),
  };
  try {
    await noticeService.listNotices({ id: 'student-id', role: 'STUDENT' });
    // where = { AND: [ <who may see it>, <not expired or written by me> ] }; a student's visibility is itself { AND: [role, audience] }
    const conditions = query.where.AND[0].AND;
    assert.deepEqual(conditions[0].OR, [
      { recipientRoles: { isEmpty: true } },
      { recipientRoles: { has: 'STUDENT' } },
    ]);
    assert.deepEqual(conditions[1].OR, [
      { scope: 'SCHOOL' },
      { scope: 'CLASS', classId: '35326fba-0790-4a79-93d6-8ce121315095' },
      { scope: 'SECTION', sectionId: 'e0411e7c-cb03-4817-9974-80d83d2225f7' },
      { scope: 'STUDENT', studentId: 'student-id' },
    ]);
  } finally {
    DatabaseConnection.instance = previous;
  }
});

test('a teacher cannot record a mark for a student outside assigned sections', async () => {
  const previous = DatabaseConnection.instance;
  let created = false;
  DatabaseConnection.instance = {
    getClient: () => ({
      exam: {
        findUnique: async () => ({
          id: 'exam-id',
          classId: '35326fba-0790-4a79-93d6-8ce121315095',
          subjectId: '512f871f-9815-41e3-8356-16ee765875ef',
          maxMarks: 100,
        }),
      },
      teacherAssignment: {
        findMany: async () => [{ sectionId: 'e0411e7c-cb03-4817-9974-80d83d2225f7' }],
      },
      user: {
        findUnique: async () => ({
          role: 'STUDENT',
          status: 'ACTIVE',
          sectionId: 'section-outside-assignment',
          section: { classId: '35326fba-0790-4a79-93d6-8ce121315095' },
        }),
      },
      mark: { create: async () => { created = true; } },
    }),
  };
  try {
    await assert.rejects(
      marksService.createMark('exam-id', { studentId: 'student-id', score: 85 }, {
        id: 'teacher-id',
        role: 'TEACHER',
      }),
      { statusCode: 403 },
    );
    assert.equal(created, false);
  } finally {
    DatabaseConnection.instance = previous;
  }
});

test('performance output computes per-assessment percentages and the overall average', async () => {
  const previous = DatabaseConnection.instance;
  DatabaseConnection.instance = {
    getClient: () => ({
      mark: {
        findMany: async () => [
          {
            id: 'mark-1',
            score: 80,
            comment: null,
            updatedAt: new Date('2026-06-15T00:00:00.000Z'),
            exam: {
              id: 'exam-1',
              title: 'Midterm',
              maxMarks: 100,
              examDate: new Date('2026-06-15T00:00:00.000Z'),
              subject: { id: 'subject-1', name: 'Math' },
              schoolClass: { id: 'class-1', name: 'Grade 8', academicYear: '2026-2027' },
            },
          },
          {
            id: 'mark-2',
            score: 60,
            comment: null,
            updatedAt: new Date('2026-06-16T00:00:00.000Z'),
            exam: {
              id: 'exam-2',
              title: 'Quiz',
              maxMarks: 80,
              examDate: new Date('2026-06-16T00:00:00.000Z'),
              subject: { id: 'subject-1', name: 'Math' },
              schoolClass: { id: 'class-1', name: 'Grade 8', academicYear: '2026-2027' },
            },
          },
        ],
      },
      termMark: {
        findMany: async () => [{
          academicYear: '2026-2027',
          mt1Mark: 45,
          hyMark: null,
          mt2Mark: null,
          subject: {
            id: 'subject-2',
            name: 'Science',
            mt1MaxMarks: 50,
            hyMaxMarks: 100,
            mt2MaxMarks: 100,
          },
        }],
      },
    }),
  };
  try {
    const result = await marksService.getMyPerformance({ id: 'student-id' });
    assert.deepEqual(result.results.map(({ percentage }) => percentage), [80, 75, 90]);
    assert.equal(result.results[2].exam, 'MT1');
    assert.equal(result.averagePercentage, 81.7);
  } finally {
    DatabaseConnection.instance = previous;
  }
});