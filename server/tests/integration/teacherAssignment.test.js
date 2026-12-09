const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, ID, USERS } = require('./helpers');

const SUBJECT = '00000000-0000-4000-8000-0000000000b1';
const OTHER_CLASS = '00000000-0000-4000-8000-0000000000c2';
const ASSIGNMENT = '00000000-0000-4000-8000-0000000000d1';
const run = async (handlers, fn) => { const app = await startApp(handlers); try { return await fn(app); } finally { await app.close(); } };

/** The reference data every assignment is checked against: one class, one section and one subject in it. */
const referenceData = {
  'schoolClass.findUnique': async ({ where }) => (where.id === ID.classId ? { id: ID.classId } : null),
  'section.findUnique': async ({ where }) => ({ [ID.sectionId]: { classId: ID.classId }, [ID.otherSectionId]: { classId: OTHER_CLASS } }[where.id] ?? null),
  'subject.findUnique': async ({ where }) => (where.id === SUBJECT ? { classId: ID.classId } : null),
};

/** A tiny in-memory teacherAssignment table, so create -> list -> duplicate behave as they would for real. */
function assignmentTable() {
  const rows = [];
  const matches = (row, where) => Object.entries(where).every(([key, value]) => (
    value && typeof value === 'object' && 'not' in value ? row[key] !== value.not : row[key] === value
  ));
  return {
    rows,
    handlers: {
      ...referenceData,
      'teacherAssignment.findFirst': async ({ where }) => rows.find((row) => matches(row, where)) ?? null,
      'teacherAssignment.findUnique': async ({ where }) => rows.find((row) => row.id === where.id) ?? null,
      'teacherAssignment.create': async ({ data }) => {
        const row = { id: `a${rows.length + 1}`, sectionId: null, subjectId: null, ...data };
        rows.push(row);
        return row;
      },
      'teacherAssignment.update': async ({ where, data }) => Object.assign(rows.find((row) => row.id === where.id), data),
      'teacherAssignment.findMany': async ({ where }) => rows.filter((row) => matches(row, where)),
    },
  };
}

// --- assigning a teacher to a class, section and subject ----------------------------------------------------

test('the administrator assigns a teacher to a whole class, one section, or one subject, and the teacher then sees them', async () => {
  const table = assignmentTable();
  table.rows.push({ id: 'someone-elses', teacherId: ID.classTeacher, classId: ID.classId, sectionId: null, subjectId: null });
  await run(table.handlers, async (app) => {
    const wholeClass = await app.request('POST', '/assignments', { as: 'ADMIN', body: { teacherId: ID.teacher, classId: ID.classId } });
    const oneSection = await app.request('POST', '/assignments', { as: 'ADMIN', body: { teacherId: ID.teacher, classId: ID.classId, sectionId: ID.sectionId } });
    const oneSubject = await app.request('POST', '/assignments', { as: 'ADMIN', body: { teacherId: ID.teacher, classId: ID.classId, sectionId: ID.sectionId, subjectId: SUBJECT } });
    for (const response of [wholeClass, oneSection, oneSubject]) assert.ok([200, 201].includes(response.status), JSON.stringify(response.body));
    assert.equal(table.rows.filter((row) => row.teacherId === ID.teacher).length, 3);

    const mine = await app.request('GET', '/assignments', { as: 'TEACHER' });
    assert.equal(mine.status, 200);
    const ids = mine.body.data.assignments.map((row) => row.teacherId);
    assert.equal(ids.length, 3, 'a teacher sees their own three');
    assert.ok(ids.every((id) => id === ID.teacher), 'and never a colleague\'s');

    const everyone = await app.request('GET', '/assignments', { as: 'ADMIN' });
    assert.equal(everyone.body.data.assignments.length, 4, 'the administrator sees all four');
  });
});

test('assigning the same teacher to the same class, section and subject twice is a 409', async () => {
  const table = assignmentTable();
  await run(table.handlers, async (app) => {
    const body = { teacherId: ID.teacher, classId: ID.classId, sectionId: ID.sectionId };
    assert.ok([200, 201].includes((await app.request('POST', '/assignments', { as: 'ADMIN', body })).status));
    const again = await app.request('POST', '/assignments', { as: 'ADMIN', body });
    assert.equal(again.status, 409);
    assert.match(again.body.error.message, /already exists/i);
    assert.equal(table.rows.length, 1);
  });
});

test('two requests racing past the duplicate check still end in a 409 (database unique index)', async () => {
  const response = await run({
    ...referenceData,
    'teacherAssignment.findFirst': async () => null,
    'teacherAssignment.create': async () => { throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }); },
  }, (app) => app.request('POST', '/assignments', { as: 'ADMIN', body: { teacherId: ID.teacher, classId: ID.classId } }));
  assert.equal(response.status, 409);
});

test('the stored scope key is unique per teacher + class + section + subject', async () => {
  const table = assignmentTable();
  await run(table.handlers, async (app) => {
    await app.request('POST', '/assignments', { as: 'ADMIN', body: { teacherId: ID.teacher, classId: ID.classId } });
    await app.request('POST', '/assignments', { as: 'ADMIN', body: { teacherId: ID.teacher, classId: ID.classId, sectionId: ID.sectionId, subjectId: SUBJECT } });
  });
  assert.deepEqual(JSON.parse(table.rows[0].scopeKey), [ID.teacher, ID.classId, '', '']);
  assert.deepEqual(JSON.parse(table.rows[1].scopeKey), [ID.teacher, ID.classId, ID.sectionId, SUBJECT]);
});

test('only an active TEACHER or CLASS_TEACHER account can be assigned', async () => {
  await run({ ...assignmentTable().handlers }, async (app) => {
    for (const [label, teacherId] of [['student', ID.student], ['assistant', ID.assistant], ['principal', ID.principal], ['administrator', ID.admin]]) {
      const response = await app.request('POST', '/assignments', { as: 'ADMIN', body: { teacherId, classId: ID.classId } });
      assert.equal(response.status, 400, label);
      assert.match(response.body.error.message, /active teacher account/i, label);
    }
    for (const teacherId of [ID.teacher, ID.classTeacher]) {
      const response = await app.request('POST', '/assignments', { as: 'ADMIN', body: { teacherId, classId: ID.classId } });
      assert.ok([200, 201].includes(response.status), teacherId);
    }
  });
});

test('a teacher whose account is pending, suspended or rejected cannot be assigned', async () => {
  for (const status of ['PENDING', 'SUSPENDED', 'REJECTED']) {
    const table = assignmentTable();
    const response = await run({
      ...table.handlers,
      // Sign-in lookups ask for tokenVersion; the assignment check only asks for role and status.
      'user.findUnique': async ({ where, select }) => {
        const user = Object.values(USERS).find((candidate) => candidate.id === where.id);
        return select?.tokenVersion ? { ...user, tokenVersion: 0 } : { ...user, status: where.id === ID.teacher ? status : 'ACTIVE' };
      },
    }, (app) => app.request('POST', '/assignments', { as: 'ADMIN', body: { teacherId: ID.teacher, classId: ID.classId } }));
    assert.equal(response.status, 400, status);
    assert.equal(table.rows.length, 0, status);
  }
});

test('the class, section and subject must exist, and the section and subject must belong to the chosen class', async () => {
  const missingClass = '00000000-0000-4000-8000-0000000000c9';
  const cases = [
    [{ teacherId: ID.teacher, classId: missingClass }, /existing class/i],
    [{ teacherId: ID.teacher, classId: ID.classId, sectionId: ID.otherSectionId }, /section in the selected class/i],
    [{ teacherId: ID.teacher, classId: ID.classId, sectionId: '00000000-0000-4000-8000-0000000000a9' }, /section in the selected class/i],
    [{ teacherId: ID.teacher, classId: OTHER_CLASS, subjectId: SUBJECT }, /(existing class|subject in the selected class)/i],
    [{ teacherId: ID.teacher, classId: ID.classId, subjectId: '00000000-0000-4000-8000-0000000000b9' }, /subject in the selected class/i],
  ];
  await run(assignmentTable().handlers, async (app) => {
    for (const [body, message] of cases) {
      const response = await app.request('POST', '/assignments', { as: 'ADMIN', body });
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.match(response.body.error.message, message, JSON.stringify(body));
    }
  });
});

test('a malformed assignment request is rejected before anything is looked up', async () => {
  await run(assignmentTable().handlers, async (app) => {
    for (const body of [
      {}, { classId: ID.classId }, { teacherId: ID.teacher }, { teacherId: 'abc', classId: ID.classId },
      { teacherId: ID.teacher, classId: ID.classId, role: 'ADMIN' }, { teacherId: ID.teacher, classId: ID.classId, sectionId: 'nope' },
    ]) {
      assert.equal((await app.request('POST', '/assignments', { as: 'ADMIN', body })).status, 400, JSON.stringify(body));
    }
    assert.equal(app.calls.filter((call) => call.key.startsWith('teacherAssignment.')).length, 0);
  });
});

test('only the administrator can create or change assignments; others may at most look', async () => {
  await run(assignmentTable().handlers, async (app) => {
    for (const as of ['PRINCIPAL', 'TEACHER', 'CLASS_TEACHER', 'ASSISTANT', 'STUDENT']) {
      const create = await app.request('POST', '/assignments', { as, body: { teacherId: ID.teacher, classId: ID.classId } });
      const change = await app.request('PATCH', `/assignments/${ASSIGNMENT}`, { as, body: { classId: ID.classId } });
      assert.equal(create.status, 403, `${as} create`);
      assert.equal(change.status, 403, `${as} change`);
    }
    for (const as of ['ASSISTANT', 'STUDENT']) assert.equal((await app.request('GET', '/assignments', { as })).status, 403, `${as} list`);
    for (const as of ['PRINCIPAL', 'TEACHER', 'CLASS_TEACHER']) assert.equal((await app.request('GET', '/assignments', { as })).status, 200, `${as} list`);
  });
});

test('changing an assignment: not found is 404, an empty change is 400, moving onto an existing one is 409, a valid move re-keys it', async () => {
  const table = assignmentTable();
  table.rows.push(
    { id: ASSIGNMENT, teacherId: ID.teacher, classId: ID.classId, sectionId: null, subjectId: null, scopeKey: 'old' },
    { id: 'other', teacherId: ID.teacher, classId: ID.classId, sectionId: ID.sectionId, subjectId: null },
  );
  await run(table.handlers, async (app) => {
    assert.equal((await app.request('PATCH', `/assignments/${ID.classId}`, { as: 'ADMIN', body: { sectionId: ID.sectionId } })).status, 404);
    assert.equal((await app.request('PATCH', `/assignments/${ASSIGNMENT}`, { as: 'ADMIN', body: {} })).status, 400);
    const duplicate = await app.request('PATCH', `/assignments/${ASSIGNMENT}`, { as: 'ADMIN', body: { sectionId: ID.sectionId } });
    assert.equal(duplicate.status, 409);
    const moved = await app.request('PATCH', `/assignments/${ASSIGNMENT}`, { as: 'ADMIN', body: { subjectId: SUBJECT } });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
  });
  assert.deepEqual(JSON.parse(table.rows[0].scopeKey), [ID.teacher, ID.classId, '', SUBJECT]);
});

// --- class teacher of a section -----------------------------------------------------------------------------

/** section.update + a user lookup that honours the role/status filter the service asks for. */
const classTeacherHandlers = (state = {}) => ({
  'user.findFirst': async ({ where }) => {
    const user = Object.values(USERS).find((candidate) => candidate.id === where.id);
    return user && user.role === where.role && (where.status ? user.status === where.status : true) ? { id: user.id } : null;
  },
  'section.update': async ({ where, data }) => {
    if (where.id !== ID.sectionId) throw Object.assign(new Error('not found'), { code: 'P2025' });
    state.classTeacherId = data.classTeacherId;
    return { id: where.id, classTeacher: data.classTeacherId ? { id: data.classTeacherId, name: 'Cal Classteacher', phone: null } : null };
  },
});

test('the administrator makes a CLASS_TEACHER the class teacher of a section, and can clear it again', async () => {
  const state = {};
  await run(classTeacherHandlers(state), async (app) => {
    const set = await app.request('PUT', `/sections/${ID.sectionId}/class-teacher`, { as: 'ADMIN', body: { teacherId: ID.classTeacher } });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    assert.equal(set.body.data.section.classTeacher.id, ID.classTeacher);
    assert.equal(state.classTeacherId, ID.classTeacher);
    const cleared = await app.request('PUT', `/sections/${ID.sectionId}/class-teacher`, { as: 'ADMIN', body: { teacherId: null } });
    assert.equal(cleared.status, 200);
    assert.equal(state.classTeacherId, null);
  });
});

test('only an active account with the CLASS_TEACHER role can be a section\'s class teacher', async () => {
  await run(classTeacherHandlers(), async (app) => {
    for (const [label, teacherId] of [['an ordinary teacher', ID.teacher], ['a student', ID.student], ['the principal', ID.principal]]) {
      const response = await app.request('PUT', `/sections/${ID.sectionId}/class-teacher`, { as: 'ADMIN', body: { teacherId } });
      assert.equal(response.status, 400, label);
      assert.match(response.body.error.message, /active class teacher/i, label);
    }
  });
});

test('an unknown section is a 404, and a malformed request is a 400', async () => {
  await run(classTeacherHandlers(), async (app) => {
    const missing = await app.request('PUT', `/sections/${ID.classId}/class-teacher`, { as: 'ADMIN', body: { teacherId: ID.classTeacher } });
    assert.equal(missing.status, 404);
    for (const body of [{}, { teacherId: 'nope' }, { teacherId: ID.classTeacher, extra: 1 }, { teacherId: 5 }]) {
      assert.equal((await app.request('PUT', `/sections/${ID.sectionId}/class-teacher`, { as: 'ADMIN', body })).status, 400, JSON.stringify(body));
    }
  });
});

test('nobody but the administrator can name a class teacher, not even the class teacher themselves', async () => {
  await run(classTeacherHandlers(), async (app) => {
    for (const as of ['PRINCIPAL', 'TEACHER', 'CLASS_TEACHER', 'ASSISTANT', 'STUDENT']) {
      const response = await app.request('PUT', `/sections/${ID.sectionId}/class-teacher`, { as, body: { teacherId: ID.classTeacher } });
      assert.equal(response.status, 403, as);
    }
  });
});

// --- what an assignment actually grants ---------------------------------------------------------------------

test('a section-specific assignment opens only that section; only a whole-class assignment opens them all', async () => {
  let where;
  await run({ 'section.findMany': async (args) => { where = args.where; return []; } }, async (app) => {
    assert.equal((await app.request('GET', '/sections', { as: 'TEACHER' })).status, 200);
  });
  const clauses = JSON.stringify(where);
  assert.match(clauses, /classTeacherId/);
  const access = (where.AND ?? [where]).find((part) => Array.isArray(part.OR))?.OR ?? [];
  assert.equal(access.length, 3, 'class teacher, this section\'s assignment, whole-class assignment');
  const classLevel = access.filter((clause) => clause.schoolClass);
  assert.ok(classLevel.length > 0, 'a whole-class assignment must still open the class');
  for (const clause of classLevel) {
    assert.equal(clause.schoolClass.assignments.some.sectionId, null, 'class-level access requires sectionId: null, otherwise one section\'s teacher sees every section');
  }
  assert.equal(new Set(access.map((clause) => JSON.stringify(clause))).size, access.length, 'no clause is listed twice');
});

const markRow = { score: 10, exam: { title: 'Mid', classId: ID.classId, subjectId: SUBJECT, maxMarks: 20 }, student: { name: 'Sam', sectionId: ID.sectionId } };
const updatedMark = { id: ID.classId, studentId: ID.student, score: 10, comment: 'Well done', updatedAt: new Date() };
const markHandlers = (assignments, inCharge = []) => ({
  'mark.findUnique': async () => markRow,
  'mark.update': async () => updatedMark,
  'teacherAssignment.findMany': async () => assignments,
  'section.findMany': async () => inCharge,
});
const correct = (app, as = 'TEACHER') => app.request('PATCH', `/marks/${ID.classId}`, { as, body: { comment: 'Well done' } });

test('marks: a teacher assigned only to another section cannot touch this student\'s mark', async () => {
  const response = await run(markHandlers([{ sectionId: ID.otherSectionId }]), (app) => correct(app));
  assert.equal(response.status, 403);
  assert.match(response.body.error.message, /outside your assigned sections/i);
});

test('marks: a whole-class assignment (no section) reaches every section of the class', async () => {
  assert.equal((await run(markHandlers([{ sectionId: null }]), (app) => correct(app))).status, 200);
});

test('marks: an assignment to this exact section works', async () => {
  assert.equal((await run(markHandlers([{ sectionId: ID.sectionId }]), (app) => correct(app))).status, 200);
});

test('marks: a teacher with no assignment for this class and subject is refused', async () => {
  const response = await run(markHandlers([]), (app) => correct(app));
  assert.equal(response.status, 403);
  assert.match(response.body.error.message, /not assigned to you/i);
});

test('marks: a class teacher looks after their own section even with no assignment row, but not another section', async () => {
  assert.equal((await run(markHandlers([], [{ id: ID.sectionId }]), (app) => correct(app, 'CLASS_TEACHER'))).status, 200);
  assert.equal((await run(markHandlers([], [{ id: ID.otherSectionId }]), (app) => correct(app, 'CLASS_TEACHER'))).status, 403);
});
