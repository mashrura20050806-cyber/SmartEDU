const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const CodeFactory = require('../../src/core/factories/CodeFactory');
const auth = require('../../src/validators/auth.schema');
const marks = require('../../src/validators/marks.schema');

const SERVER_ROOT = path.resolve(__dirname, '../..');
const GOOD_SECRET = 'q8Zr2LmN7vXc4HtB9KpW3sDfG6yJ1aEu0RiOxTnMbVhCzY5';

/** Loads src/config/env.js in a clean child process, so each case sees exactly the variables it names. */
function loadEnv(vars) {
  const probe = "try { const { env } = require('./src/config/env'); console.log('OK ' + JSON.stringify(env)); } catch (error) { console.log('ERR ' + error.message); }";
  const result = spawnSync(process.execPath, ['-e', probe], { cwd: SERVER_ROOT, env: { PATH: process.env.PATH, ...vars }, encoding: 'utf8' });
  const line = result.stdout.trim().split('\n').pop();
  return line.startsWith('OK ') ? { ok: true, env: JSON.parse(line.slice(3)) } : { ok: false, message: line.slice(4) };
}
const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db', JWT_SECRET: GOOD_SECRET };

test('with no NODE_ENV the server assumes production (fails closed)', () => {
  const loaded = loadEnv(base);
  assert.equal(loaded.ok, true);
  assert.equal(loaded.env.NODE_ENV, 'production');
});

test('production refuses to start with rate limiting switched off', () => {
  const loaded = loadEnv({ ...base, NODE_ENV: 'production', RATE_LIMIT_DISABLED: 'true' });
  assert.equal(loaded.ok, false);
  assert.match(loaded.message, /RATE_LIMIT_DISABLED/);
});

test('development and test may switch rate limiting off', () => {
  for (const NODE_ENV of ['development', 'test']) {
    assert.equal(loadEnv({ ...base, NODE_ENV, RATE_LIMIT_DISABLED: 'true' }).ok, true, NODE_ENV);
  }
});

test('production refuses placeholder or low-entropy JWT secrets', () => {
  for (const JWT_SECRET of ['replace-with-a-long-random-secret-value-0000', 'change-me-change-me-change-me-change-me', 'secret-key-secret-key-secret-key-secret', 'a'.repeat(40)]) {
    const loaded = loadEnv({ ...base, JWT_SECRET, NODE_ENV: 'production' });
    assert.equal(loaded.ok, false, JWT_SECRET);
    assert.match(loaded.message, /placeholder/);
  }
});

test('a JWT secret under 32 characters, a missing DATABASE_URL, or an unknown NODE_ENV all stop startup', () => {
  assert.match(loadEnv({ ...base, JWT_SECRET: 'too-short' }).message, /at least 32 characters/);
  assert.match(loadEnv({ JWT_SECRET: GOOD_SECRET }).message, /DATABASE_URL/);
  assert.equal(loadEnv({ ...base, NODE_ENV: 'staging' }).ok, false);
});

test('defaults: port 4001, 150 AI requests a day, Dhaka time, 75% attendance warning', () => {
  const { env } = loadEnv({ ...base, NODE_ENV: 'development' });
  assert.equal(env.PORT, 4001);
  assert.equal(env.AI_DAILY_LIMIT, 150);
  assert.equal(env.SCHOOL_TIMEZONE, 'Asia/Dhaka');
  assert.equal(env.ATTENDANCE_WARNING_PERCENT, 75);
  assert.equal(env.ALLOW_DEV_RECOVERY_LINK, false);
});

test('the PORT and CLIENT_URL a developer sets are honoured', () => {
  const { env } = loadEnv({ ...base, NODE_ENV: 'development', PORT: '4101', CLIENT_URL: 'http://localhost:5274' });
  assert.equal(env.PORT, 4101);
  assert.equal(env.CLIENT_URL, 'http://localhost:5274');
});

// --- registration -----------------------------------------------------------------------------------------

const register = (role, extra = {}) => ({
  name: 'Rina Rahman', email: 'Rina@Example.com', institutionalId: 'X-1', phone: '01700000000',
  password: 'Password1!', confirmPassword: 'Password1!', role,
  codeReservationId: '00000000-0000-4000-8000-000000000001', generatedCode: CodeFactory.create(role).generate(), ...extra,
});
const studentExtras = {
  guardianPhone: '01800000000', rollNumber: '12',
  classId: '00000000-0000-4000-8000-0000000000c1', sectionId: '00000000-0000-4000-8000-0000000000a1',
};

test('nobody can self-register as ADMIN or PRINCIPAL, or even generate a code for those roles', () => {
  for (const role of ['ADMIN', 'PRINCIPAL']) {
    assert.equal(auth.registerSchema.safeParse(register(role)).success, false, role);
    assert.equal(auth.generateCodeSchema.safeParse({ role }).success, false, role);
  }
  for (const role of ['TEACHER', 'CLASS_TEACHER', 'ASSISTANT']) {
    assert.equal(auth.registerSchema.safeParse(register(role)).success, true, role);
    assert.equal(auth.generateCodeSchema.safeParse({ role }).success, true, role);
  }
});

test('a student must supply guardian phone, roll number, class and section', () => {
  assert.equal(auth.registerSchema.safeParse(register('STUDENT', studentExtras)).success, true);
  for (const missing of Object.keys(studentExtras)) {
    const { [missing]: _removed, ...partial } = studentExtras;
    assert.equal(auth.registerSchema.safeParse(register('STUDENT', partial)).success, false, `without ${missing}`);
  }
});

test('the guardian email is optional, normalised to lower case, and an empty box counts as "not given"', () => {
  const ok = auth.registerSchema.parse(register('STUDENT', { ...studentExtras, guardianEmail: 'Parent@Example.com' }));
  assert.equal(ok.guardianEmail, 'parent@example.com');
  const empty = auth.registerSchema.parse(register('STUDENT', { ...studentExtras, guardianEmail: '' }));
  assert.equal(empty.guardianEmail, undefined);
  assert.equal(auth.registerSchema.safeParse(register('STUDENT', { ...studentExtras, guardianEmail: 'not-an-email' })).success, false);
});

test('registration rejects mismatched passwords, short passwords and a code from another role', () => {
  assert.equal(auth.registerSchema.safeParse(register('TEACHER', { confirmPassword: 'Different1!' })).success, false);
  assert.equal(auth.registerSchema.safeParse(register('TEACHER', { password: 'short', confirmPassword: 'short' })).success, false);
  assert.equal(auth.registerSchema.safeParse(register('TEACHER', { generatedCode: CodeFactory.create('STUDENT').generate() })).success, false);
});

test('the email is trimmed and lower-cased so "Rina@Example.com" and "rina@example.com" are one account', () => {
  assert.equal(auth.registerSchema.parse(register('TEACHER', { email: '  Rina@Example.com ' })).email, 'rina@example.com');
});

// --- marks ------------------------------------------------------------------------------------------------

const UUID = '00000000-0000-4000-8000-000000000009';

test('exam and mark limits: maxMarks positive and at most 100, scores never negative', () => {
  const exam = { title: 'Mid', classId: UUID, subjectId: UUID, examDate: '2026-03-05T09:00:00.000Z' };
  for (const maxMarks of [1, 50, 99, 100]) assert.equal(marks.createExamSchema.safeParse({ ...exam, maxMarks }).success, true, String(maxMarks));
  for (const maxMarks of [0, -5, 101, 500, 100000, Infinity, NaN]) assert.equal(marks.createExamSchema.safeParse({ ...exam, maxMarks }).success, false, String(maxMarks));
  assert.equal(marks.createMarkSchema.safeParse({ studentId: UUID, score: -1 }).success, false);
  assert.equal(marks.createMarkSchema.safeParse({ studentId: UUID, score: 0 }).success, true);
});

test('unknown fields are refused (mass-assignment guard) on every marks payload', () => {
  assert.equal(marks.createMarkSchema.safeParse({ studentId: UUID, score: 5, graderId: UUID }).success, false);
  assert.equal(marks.updateMarkSchema.safeParse({ score: 5, studentId: UUID }).success, false);
  assert.equal(marks.updateExamSchema.safeParse({ title: 'x', classId: UUID }).success, false);
});

test('updating an exam or a mark needs at least one field, and honours the same limits', () => {
  assert.equal(marks.updateExamSchema.safeParse({}).success, false);
  assert.equal(marks.updateMarkSchema.safeParse({}).success, false);
  assert.equal(marks.updateExamSchema.safeParse({ maxMarks: 100 }).success, true);
  assert.equal(marks.updateExamSchema.safeParse({ maxMarks: 101 }).success, false);
  assert.equal(marks.updateExamSchema.safeParse({ examDate: 'yesterday' }).success, false);
});

test('bulk entry: 1-500 rows, each student once, a null score means "leave alone", never negative', () => {
  const row = (n, score = 10) => ({ studentId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, score });
  assert.equal(marks.bulkMarksSchema.safeParse({ marks: [row(1), row(2, null)] }).success, true);
  assert.equal(marks.bulkMarksSchema.safeParse({ marks: [] }).success, false, 'empty');
  assert.equal(marks.bulkMarksSchema.safeParse({ marks: [row(1), row(1)] }).success, false, 'duplicate student');
  assert.equal(marks.bulkMarksSchema.safeParse({ marks: [row(1, -2)] }).success, false, 'negative');
  assert.equal(marks.bulkMarksSchema.safeParse({ marks: Array.from({ length: 501 }, (_, i) => row(i + 1)) }).success, false, '501 rows');
  assert.equal(marks.bulkMarksSchema.safeParse({ marks: Array.from({ length: 500 }, (_, i) => row(i + 1)) }).success, true, '500 rows');
  assert.equal(marks.bulkMarksSchema.safeParse({ marks: [row(1)], extra: true }).success, false, 'unknown key');
});
