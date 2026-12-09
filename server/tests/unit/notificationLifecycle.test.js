const test = require('node:test');
const assert = require('node:assert/strict');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const service = require('../../src/services/notification.service');

/** Runs `fn` with a stand-in `notification` table; returns whatever it recorded. */
async function withTable(table, fn) {
  const previous = DatabaseConnection.instance;
  const calls = [];
  const record = (name, handler) => async (args) => { calls.push({ name, args }); return handler ? handler(args) : undefined; };
  DatabaseConnection.instance = {
    getClient: () => ({
      notification: Object.fromEntries(Object.entries(table).map(([name, handler]) => [name, record(name, handler)])),
    }),
  };
  try { return { result: await fn(), calls }; } finally { DatabaseConnection.instance = previous; }
}

const row = (id, minute, extra = {}) => ({ id, title: id, isRead: false, createdAt: new Date(Date.UTC(2026, 2, 5, 10, minute)), ...extra });

test('notify sends one row per distinct recipient, ignoring blanks and duplicates', async () => {
  const { calls } = await withTable({ createManyAndReturn: async ({ data }) => data.map((d, i) => ({ ...d, id: `n${i}` })) }, () => service.notify(['a', 'a', null, '', 'b'], { title: 'Hello' }));
  assert.deepEqual(calls[0].args.data.map((d) => d.userId), ['a', 'b']);
  assert.equal(calls[0].args.skipDuplicates, true, 'a repeated dedupeKey is skipped, not an error');
});

test('notify carries priority and dedupeKey through, and defaults to NORMAL / GENERAL', async () => {
  const { calls } = await withTable({ createManyAndReturn: async ({ data }) => data }, async () => {
    await service.notify('u1', { title: 'Plain' });
    await service.notify('u1', { title: 'Soon', type: 'TASK_DUE_SOON', priority: 'HIGH', dedupeKey: 'task-1:2026-03-05' });
  });
  assert.equal(calls[0].args.data[0].priority, 'NORMAL');
  assert.equal(calls[0].args.data[0].type, 'GENERAL');
  assert.equal(calls[0].args.data[0].dedupeKey, null);
  assert.equal(calls[1].args.data[0].priority, 'HIGH');
  assert.equal(calls[1].args.data[0].dedupeKey, 'task-1:2026-03-05');
});

test('notify does nothing without recipients or a title (and never touches the database)', async () => {
  const { result, calls } = await withTable({ createManyAndReturn: async () => [] }, async () => [
    await service.notify([], { title: 'x' }), await service.notify('u', { title: '' }), await service.notify(null, { title: 'x' }),
  ]);
  assert.deepEqual(result, [[], [], []]);
  assert.equal(calls.length, 0);
});

test('a failing notification write never breaks the action that triggered it', async () => {
  const { result } = await withTable({ createManyAndReturn: async () => { throw new Error('db down'); } }, () => service.notify('u', { title: 'x' }));
  assert.deepEqual(result, []);
});

test('listForUser returns a page, and nextBefore is null on the last page', async () => {
  const rows = [row('a', 5), row('b', 4), row('c', 3)];
  const { result } = await withTable({ findMany: async () => rows }, () => service.listForUser('u', { take: 5 }));
  assert.equal(result.notifications.length, 3);
  assert.equal(result.nextBefore, null);
});

test('listForUser asks for one extra row to know whether another page exists, and hands back a marker', async () => {
  const rows = [row('a', 5), row('b', 4), row('c', 3)];
  const { result, calls } = await withTable({ findMany: async () => rows }, () => service.listForUser('u', { take: 2 }));
  assert.equal(calls[0].args.take, 3);
  assert.deepEqual(result.notifications.map((n) => n.id), ['a', 'b']);
  assert.equal(result.nextBefore, rows[1].createdAt.toISOString());
});

test('the marker is applied as "older than" on the next request, and unread-only filters', async () => {
  const marker = '2026-03-05T10:04:00.000Z';
  const { calls } = await withTable({ findMany: async () => [] }, () => service.listForUser('u', { before: marker, unreadOnly: true }));
  assert.equal(calls[0].args.where.userId, 'u');
  assert.equal(calls[0].args.where.isRead, false);
  assert.equal(calls[0].args.where.createdAt.lt.toISOString(), marker);
});

test('a garbage page marker is a 400, and the page size is clamped to 1-100', async () => {
  await assert.rejects(withTable({ findMany: async () => [] }, () => service.listForUser('u', { before: 'tomorrow-ish' })), (e) => e.statusCode === 400 || e.status === 400);
  const big = await withTable({ findMany: async () => [] }, () => service.listForUser('u', { take: 99999 }));
  assert.equal(big.calls[0].args.take, 101);
  const zero = await withTable({ findMany: async () => [] }, () => service.listForUser('u', { take: 0 }));
  assert.equal(zero.calls[0].args.take, 51, 'a zero or missing size falls back to 50');
});

test('one person can only remove their own notification; a stranger\'s id is a 404', async () => {
  const { calls } = await withTable({ deleteMany: async () => ({ count: 1 }) }, () => service.remove('n1', 'me'));
  assert.deepEqual(calls[0].args.where, { id: 'n1', userId: 'me' });
  await assert.rejects(withTable({ deleteMany: async () => ({ count: 0 }) }, () => service.remove('n1', 'someone-else')), (e) => (e.statusCode ?? e.status) === 404);
});

test('clearRead deletes only that person\'s read notifications and reports how many', async () => {
  const { result, calls } = await withTable({ deleteMany: async () => ({ count: 4 }) }, () => service.clearRead('me'));
  assert.deepEqual(calls[0].args.where, { userId: 'me', isRead: true });
  assert.deepEqual(result, { removed: 4 });
});

test('purgeOld: read notifications go after 60 days and anything after 180', async () => {
  const now = new Date('2026-06-01T00:00:00.000Z');
  const { result, calls } = await withTable({ deleteMany: async () => ({ count: 2 }) }, () => service.purgeOld(now));
  const day = 24 * 60 * 60 * 1000;
  assert.equal(service.READ_RETENTION_DAYS, 60);
  assert.equal(service.ANY_RETENTION_DAYS, 180);
  assert.equal(calls[0].args.where.isRead, true);
  assert.equal(calls[0].args.where.createdAt.lt.getTime(), now.getTime() - 60 * day);
  assert.equal(calls[1].args.where.isRead, undefined);
  assert.equal(calls[1].args.where.createdAt.lt.getTime(), now.getTime() - 180 * day);
  assert.deepEqual(result, { removed: 4 });
});

test('unreadCount only counts the person\'s own unread rows', async () => {
  const { result, calls } = await withTable({ count: async () => 7 }, () => service.unreadCount('me'));
  assert.equal(result, 7);
  assert.deepEqual(calls[0].args.where, { userId: 'me', isRead: false });
});
