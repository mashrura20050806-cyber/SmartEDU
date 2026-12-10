process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5433/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret-unit-test-secret-1234';

const test = require('node:test');
const assert = require('node:assert/strict');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const audit = require('../../src/services/audit.service');

async function withAuditTable(handlers, fn) {
  const previous = DatabaseConnection.instance;
  const calls = [];
  DatabaseConnection.instance = {
    getClient: () => ({
      auditLog: new Proxy({}, { get: (_t, method) => async (args) => { calls.push({ method, args }); return handlers[method] ? handlers[method](args) : []; } }),
    }),
  };
  try { return { result: await fn(), calls }; } finally { DatabaseConnection.instance = previous; }
}
const flush = () => new Promise((resolve) => { setImmediate(resolve); });
const status = (error) => error.statusCode ?? error.status;

test('the action list has no duplicates and includes the events of both merged archives', () => {
  assert.equal(new Set(audit.AUDIT_ACTIONS).size, audit.AUDIT_ACTIONS.length);
  for (const action of [
    'MARK_RECORDED', 'MARK_UPDATED', 'TERM_MARKS_SAVED', 'USER_CREATED',
    'MARKS_CHANGED', 'EXAM_UPDATED', 'EXAM_DELETED', 'YEAR_ROLLOVER', 'PASSWORD_CHANGED', 'PASSWORD_RESET', 'USERS_IMPORTED', 'LEAVE_DECIDED', 'TIMETABLE_CHANGED',
  ]) assert.ok(audit.AUDIT_ACTIONS.includes(action), action);
  assert.equal(audit.ACTIONS, audit.AUDIT_ACTIONS, 'the older name still works');
});

test('an unknown action, a malformed actor id or an impossible date is a 400 and never reaches the database', async () => {
  for (const filters of [
    { action: 'DROP_TABLE' }, { actorId: 'not-a-uuid' }, { actorId: "1' OR '1'='1" },
    { from: '05/03/2026' }, { from: '2026-3-5' }, { to: '2026-13-45' }, { from: 'yesterday' },
  ]) {
    const { calls } = await withAuditTable({}, async () => {
      await assert.rejects(audit.listAuditLogs(filters), (error) => status(error) === 400, JSON.stringify(filters));
    });
    assert.equal(calls.length, 0, `${JSON.stringify(filters)} must not query`);
  }
});

test('valid filters are passed to the query', async () => {
  const actorId = '00000000-0000-4000-8000-000000000001';
  const { calls } = await withAuditTable({ findMany: async () => [] }, () => audit.listAuditLogs({ action: 'MARK_UPDATED', actorId, entityType: 'Mark', from: '2026-03-05', to: '2026-03-06', take: 10 }));
  const where = JSON.stringify(calls[0].args.where);
  assert.match(where, /MARK_UPDATED/);
  assert.match(where, new RegExp(actorId));
  assert.match(where, /Mark/);
});

test('"from 5 March" means 5 March at the school, not in UTC (Dhaka is UTC+6)', () => {
  const start = audit.schoolDayBoundary('2026-03-05', { timeZone: 'Asia/Dhaka' });
  const end = audit.schoolDayBoundary('2026-03-05', { end: true, timeZone: 'Asia/Dhaka' });
  assert.equal(start.toISOString(), '2026-03-04T18:00:00.000Z');
  assert.equal(end.toISOString(), '2026-03-05T17:59:59.999Z');
});

test('day boundaries follow daylight-saving changes (New York, 8 March 2026 is the spring-forward day)', () => {
  const start = audit.schoolDayBoundary('2026-03-08', { timeZone: 'America/New_York' });
  const end = audit.schoolDayBoundary('2026-03-08', { end: true, timeZone: 'America/New_York' });
  assert.equal(start.toISOString(), '2026-03-08T05:00:00.000Z', 'midnight is still EST (UTC-5)');
  assert.equal(end.toISOString(), '2026-03-09T03:59:59.999Z', 'the day ends in EDT (UTC-4)');
});

test('record writes who did what, labels system actions "System", and stringifies ids', async () => {
  const { calls } = await withAuditTable({ create: async () => ({}) }, async () => {
    await audit.record({ actor: { id: 'u1', name: 'Ada', role: 'ADMIN' }, action: 'USER_CREATED', entityType: 'User', entityId: 42, summary: 'Created.' });
    await audit.record({ action: 'YEAR_ROLLOVER', entityType: 'School', summary: 'Rolled over.' });
  });
  const [byAda, bySystem] = calls.map((call) => call.args.data ?? call.args);
  assert.equal(byAda.actorName, 'Ada');
  assert.equal(byAda.actorRole, 'ADMIN');
  assert.equal(byAda.entityId, '42');
  assert.equal(bySystem.actorName, 'System');
  assert.equal(bySystem.actorId, null);
  assert.equal(bySystem.entityId, null);
});

test('a failing audit write is swallowed: the real action must never fail because logging failed', async () => {
  await withAuditTable({ create: async () => { throw new Error('disk full'); } }, async () => {
    await assert.doesNotReject(audit.record({ actor: null, action: 'USER_CREATED', entityType: 'User', summary: 'x' }));
  });
});

test('audited() returns the original result and records once, taking the actor from the last argument by default', async () => {
  const wrapped = audit.audited(async (id) => ({ id, ok: true }), {
    action: 'EXAM_UPDATED', entityType: 'Exam', summary: ([id], result, actor) => `${actor.name} changed ${id}`,
  });
  const { result, calls } = await withAuditTable({ create: async () => ({}) }, async () => {
    const out = await wrapped('exam-1', { id: 'u9', name: 'Tess', role: 'TEACHER' });
    await flush();
    return out;
  });
  assert.deepEqual(result, { id: 'exam-1', ok: true });
  assert.equal(calls.length, 1);
  const written = calls[0].args.data ?? calls[0].args;
  assert.equal(written.summary, 'Tess changed exam-1');
  assert.equal(written.actorId, 'u9');
  assert.equal(written.entityId, 'exam-1');
});

test('audited() can read the actor from the first argument, and falls back to result.exam.id for the entity', async () => {
  const wrapped = audit.audited(async () => ({ exam: { id: 'e7' } }), {
    action: 'MARKS_CHANGED', entityType: 'Exam', actorAt: 'first', summary: (_args, _r, actor) => `by ${actor.name}`,
  });
  const { calls } = await withAuditTable({ create: async () => ({}) }, async () => {
    await wrapped({ id: 'a1', name: 'Cal', role: 'CLASS_TEACHER' }, 'ignored');
    await flush();
  });
  const written = calls[0].args.data ?? calls[0].args;
  assert.equal(written.actorName, 'Cal');
  assert.equal(written.entityId, 'e7');
});

test('audited() does not record anything when the wrapped action throws, and passes the error on', async () => {
  const wrapped = audit.audited(async () => { throw new Error('forbidden'); }, { action: 'EXAM_DELETED', entityType: 'Exam', summary: () => 'x' });
  const { calls } = await withAuditTable({ create: async () => ({}) }, async () => {
    await assert.rejects(wrapped('e1', { id: 'u', name: 'N', role: 'TEACHER' }), /forbidden/);
    await flush();
  });
  assert.equal(calls.length, 0);
});

test('audited() still succeeds when the audit write itself fails', async () => {
  const wrapped = audit.audited(async () => ({ id: 'ok' }), { action: 'EXAM_UPDATED', entityType: 'Exam', summary: () => 'x' });
  const { result } = await withAuditTable({ create: async () => { throw new Error('down'); } }, async () => {
    const out = await wrapped('e1', { id: 'u', name: 'N', role: 'ADMIN' });
    await flush();
    return out;
  });
  assert.deepEqual(result, { id: 'ok' });
});
