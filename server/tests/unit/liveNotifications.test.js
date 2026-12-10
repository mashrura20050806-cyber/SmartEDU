process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5433/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret-unit-test-secret-unit-test';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');

// The Prisma client is generated per machine; these tests never talk to a real database, so a stub is enough.
const realLoad = Module._load;
Module._load = function load(request, ...rest) {
  if (request === '@prisma/client') return { PrismaClient: class PrismaClient {} };
  return realLoad.call(this, request, ...rest);
};

const express = require('express');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const hub = require('../../src/services/notificationHub');
const notificationService = require('../../src/services/notification.service');
const dueSoon = require('../../src/services/dueSoon.service');
const controller = require('../../src/controllers/notification.controller');

const HOUR = 60 * 60 * 1000;

function fakeResponse() {
  const frames = [];
  return { frames, write: (chunk) => { frames.push(chunk); return true; } };
}

/** Installs a fake Prisma client for one test and returns it plus a restore function. */
function useFakeDb(overrides = {}) {
  const calls = { createManyAndReturn: [] };
  const client = {
    notification: {
      createManyAndReturn: async (args) => {
        calls.createManyAndReturn.push(args);
        return args.data.map((row, index) => ({
          id: `n-${calls.createManyAndReturn.length}-${index}`, isRead: false, createdAt: new Date('2026-11-27T10:00:00Z'), ...row,
        }));
      },
      count: async () => 3,
      updateMany: async () => ({ count: 1 }),
    },
    ...overrides,
  };
  const previous = DatabaseConnection.instance;
  DatabaseConnection.instance = { getClient: () => client };
  return { client, calls, restore: () => { DatabaseConnection.instance = previous; } };
}

test('hub delivers only to the addressed user and forgets closed connections', () => {
  const alice = fakeResponse();
  const bob = fakeResponse();
  const stopAlice = hub.subscribe('alice', alice);
  const stopBob = hub.subscribe('bob', bob);
  try {
    assert.equal(hub.publish('alice', 'notification', { title: 'Hello' }), 1);
    assert.match(alice.frames[0], /^event: notification\ndata: {"title":"Hello"}\n\n$/);
    assert.equal(bob.frames.length, 0);
    assert.equal(hub.publish('nobody', 'notification', {}), 0);

    stopAlice();
    assert.equal(hub.connectionCount('alice'), 0);
    assert.equal(hub.publish('alice', 'notification', {}), 0);
  } finally {
    stopAlice();
    stopBob();
  }
  assert.equal(hub.connectionCount(), 0);
});

test('hub reaches every open tab of one user and drops a dead socket', () => {
  const tabOne = fakeResponse();
  const tabTwo = { write: () => { throw new Error('socket closed'); } };
  const stops = [hub.subscribe('carol', tabOne), hub.subscribe('carol', tabTwo)];
  try {
    assert.equal(hub.publish('carol', 'sync', { unread: 0 }), 1);
    assert.equal(hub.connectionCount('carol'), 1, 'the dead tab is removed');
  } finally {
    stops.forEach((stop) => stop());
  }
});

test('notify() writes priority and dedupeKey, skips duplicates, and pushes each row to its user', async () => {
  const { calls, restore } = useFakeDb();
  const student = fakeResponse();
  const stop = hub.subscribe('student-1', student);
  try {
    const created = await notificationService.notify(['student-1', 'student-2', 'student-1'], {
      type: 'TASK_DUE_SOON', title: 'Due very soon', priority: 'HIGH', dedupeKey: 'due:t1:urgent', link: '/app/tasks/t1',
    });
    assert.equal(created.length, 2, 'duplicate ids are collapsed');
    const [args] = calls.createManyAndReturn;
    assert.equal(args.skipDuplicates, true);
    assert.deepEqual(args.data.map((row) => [row.userId, row.priority, row.dedupeKey]), [
      ['student-1', 'HIGH', 'due:t1:urgent'], ['student-2', 'HIGH', 'due:t1:urgent'],
    ]);
    assert.equal(student.frames.length, 1, 'only student-1 has a tab open');
    const pushed = JSON.parse(student.frames[0].split('data: ')[1]);
    assert.equal(pushed.priority, 'HIGH');
    assert.equal(pushed.title, 'Due very soon');
    assert.equal('userId' in pushed, false, 'the owner id is not leaked into the payload');
  } finally {
    stop();
    restore();
  }
});

test('markAllRead and markRead tell every tab the new unread count', async () => {
  const { restore } = useFakeDb();
  const tab = fakeResponse();
  const stop = hub.subscribe('dana', tab);
  try {
    await notificationService.markRead('n-1', 'dana');
    await notificationService.markAllRead('dana');
    const [first, second] = tab.frames.map((frame) => JSON.parse(frame.split('data: ')[1]));
    assert.deepEqual(first, { unread: 3, read: ['n-1'] });
    assert.deepEqual(second, { unread: 3, read: 'all' });
  } finally {
    stop();
    restore();
  }
});

test('due-soon tiers: very soon inside 3 hours, soon inside 24, nothing otherwise', () => {
  assert.equal(dueSoon.tierFor(30 * 60 * 1000), 'urgent');
  assert.equal(dueSoon.tierFor(3 * HOUR), 'urgent');
  assert.equal(dueSoon.tierFor(3 * HOUR + 1), 'soon');
  assert.equal(dueSoon.tierFor(24 * HOUR), 'soon');
  assert.equal(dueSoon.tierFor(24 * HOUR + 1), null);
  assert.equal(dueSoon.tierFor(0), null);
  assert.equal(dueSoon.tierFor(-5), null);
  assert.equal(dueSoon.messageFor('urgent', { title: 'Quiz', dueAt: new Date() }).priority, 'HIGH');
  assert.equal(dueSoon.messageFor('soon', { title: 'Quiz', dueAt: new Date() }).priority, 'NORMAL');
});

test('the scheduler alerts students who have not turned in, one tier per task, high priority when very soon', async () => {
  const now = new Date('2026-11-27T10:00:00Z');
  const tasks = [
    { id: 'quiz', title: 'Vocabulary quick check', dueAt: new Date(now.getTime() + 2 * HOUR), classId: 'c5', sectionId: 'c5a' },
    { id: 'essay', title: 'Essay', dueAt: new Date(now.getTime() + 10 * HOUR), classId: 'c6', sectionId: null },
  ];
  let userQueries = [];
  const { calls, restore } = useFakeDb({
    learningFile: { findMany: async () => tasks },
    user: { findMany: async (query) => { userQueries.push(query); return [{ id: 's1' }, { id: 's2' }]; } },
  });
  try {
    const sent = await dueSoon.runOnce(now);
    assert.equal(sent, 4);
    const [quiz, essay] = calls.createManyAndReturn;
    assert.equal(quiz.data[0].priority, 'HIGH');
    assert.equal(quiz.data[0].dedupeKey, 'due:quiz:urgent');
    assert.equal(quiz.data[0].link, '/app/tasks/quiz');
    assert.equal(essay.data[0].priority, 'NORMAL');
    assert.equal(essay.data[0].dedupeKey, 'due:essay:soon');
    // Students who already turned the task in are filtered out by the query itself.
    assert.deepEqual(userQueries[0].where.taskSubmissions, { none: { fileId: 'quiz', status: { in: ['SUBMITTED', 'LATE', 'GRADED'] } } });
    assert.deepEqual(userQueries[0].where.section, { id: 'c5a' });
    assert.deepEqual(userQueries[1].where.section, { classId: 'c6' });
  } finally {
    restore();
  }
});

test('GET /notifications/stream: ready frame on connect, live push, and cleanup on close', async () => {
  const { restore } = useFakeDb();
  const app = express();
  app.get('/stream', (req, _res, next) => { req.user = { id: 'erin' }; next(); }, controller.stream);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const { port } = server.address();

  try {
    const received = [];
    let headers;
    const request = await new Promise((resolve, reject) => {
      const req = http.get({ port, path: '/stream' }, (res) => {
        headers = res.headers;
        res.setEncoding('utf8');
        res.on('data', (chunk) => received.push(chunk));
        resolve(req);
      });
      req.on('error', reject);
    });

    const waitFor = async (predicate) => {
      for (let i = 0; i < 100; i += 1) {
        if (predicate(received.join(''))) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error(`timed out; got: ${JSON.stringify(received.join(''))}`);
    };

    assert.match(headers['content-type'], /text\/event-stream/);
    assert.match(headers['cache-control'], /no-cache/);
    await waitFor((text) => text.includes('event: ready'));
    assert.match(received.join(''), /event: ready\ndata: {"unread":3}/);
    assert.equal(hub.connectionCount('erin'), 1);

    await notificationService.notify('erin', { type: 'NOTICE', title: 'New notice', body: 'Sports day' });
    await waitFor((text) => text.includes('event: notification'));
    assert.match(received.join(''), /"title":"New notice"/);

    request.destroy();
    for (let i = 0; i < 100 && hub.connectionCount('erin') > 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(hub.connectionCount('erin'), 0, 'closing the tab unsubscribes it');
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    restore();
    hub.stopHeartbeat();
  }
});

test.after(() => { Module._load = realLoad; });
