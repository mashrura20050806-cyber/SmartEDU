process.env.DATABASE_URL ||= 'postgresql://smartedu:test@localhost:5432/smartedu';
process.env.JWT_SECRET ||= 'unit-test-secret-long-enough-for-authentication';
process.env.CLIENT_URL ||= 'http://localhost:5173';
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_DISABLED = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const notificationService = require('../../src/services/notification.service');
const classService = require('../../src/services/class.service');
const templateService = require('../../src/services/template.service');
const attendanceService = require('../../src/services/attendance.service');

async function withDb(client, run) {
  const previous = DatabaseConnection.instance;
  DatabaseConnection.instance = { getClient: () => client };
  try { return await run(); } finally { DatabaseConnection.instance = previous; }
}

test('notifications: paged newest-first, own rows only for delete, old ones purged', async () => {
  const calls = [];
  const rows = Array.from({ length: 4 }, (_, index) => ({ id: `n${index}`, createdAt: new Date(2026, 10, 10 - index) }));
  const client = {
    notification: {
      findMany: async (args) => { calls.push(args); return rows.slice(0, args.take); },
      deleteMany: async (args) => { calls.push(args); return { count: args.where.id === 'mine' ? 1 : 0 }; },
    },
  };
  await withDb(client, async () => {
    const page = await notificationService.listForUser('u1', { take: 3 });
    assert.equal(page.notifications.length, 3);
    assert.ok(page.nextBefore, 'a full page points to the next one');
    const last = await notificationService.listForUser('u1', { take: 10 });
    assert.equal(last.nextBefore, null);
    await assert.rejects(notificationService.listForUser('u1', { before: 'not-a-date' }), { statusCode: 400 });
    await assert.rejects(notificationService.remove('theirs', 'u1'), { statusCode: 404 });
    await notificationService.remove('mine', 'u1');
    const cleared = await notificationService.purgeOld(new Date('2026-11-29T00:00:00Z'));
    assert.equal(cleared.removed, 0);
  });
  const del = calls.filter((call) => call.where?.userId === undefined && call.where?.isRead === true);
  assert.equal(del.length, 1);
  assert.ok(del[0].where.createdAt.lt < new Date('2026-10-01'), 'read notifications are kept about 60 days');
  assert.ok(calls.some((call) => call.where?.id === 'mine' && call.where?.userId === 'u1'), 'deleting is always limited to the caller');
});

test('classes: a class with active students cannot be archived, and can be restored', async () => {
  let active = 2;
  const updates = [];
  const client = {
    schoolClass: {
      findUnique: async () => ({ id: 'c1', name: 'Class 5', academicYear: '2025', archivedAt: null }),
      update: async (args) => { updates.push(args.data); return { id: 'c1', ...args.data }; },
    },
    user: { count: async () => active },
    auditLog: { create: async () => ({}) },
  };
  await withDb(client, async () => {
    await assert.rejects(classService.setArchived('c1', true, { id: 'a', name: 'Ada' }), { statusCode: 409 });
    active = 0;
    await classService.setArchived('c1', true, { id: 'a', name: 'Ada' });
    await classService.setArchived('c1', false, { id: 'a', name: 'Ada' });
  });
  assert.ok(updates[0].archivedAt instanceof Date);
  assert.equal(updates[1].archivedAt, null);
});

test('templates: only the creator or an administrator may change one', async () => {
  const client = {
    taskTemplate: {
      findUnique: async () => ({ id: 't1', creatorId: 'owner' }),
      update: async ({ data }) => ({ id: 't1', ...data }),
    },
  };
  await withDb(client, async () => {
    await assert.rejects(templateService.updateTemplate('t1', { title: 'x' }, { id: 'other', role: 'TEACHER' }), { statusCode: 403 });
    assert.equal((await templateService.updateTemplate('t1', { title: 'New' }, { id: 'owner', role: 'TEACHER' })).title, 'New');
    assert.equal((await templateService.updateTemplate('t1', { title: 'Admin' }, { id: 'boss', role: 'ADMIN' })).title, 'Admin');
  });
});
