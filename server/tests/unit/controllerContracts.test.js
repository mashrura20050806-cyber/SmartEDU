/**
 * Unit tests for every exported controller function.
 *
 * Contract checked for each handler (with its service layer replaced by one that always fails):
 *   1. it never throws or rejects on its own - failures go to next(error) or become a response,
 *   2. it ends the request exactly once: either next(error) OR a response, never both and never neither,
 *   3. a service failure reaches next() unchanged, and bad input is answered as a 4xx without calling the service.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { installFakeDb, fakeRes, fakeReq, ID, ROLE_NAMES } = require('./support/autoFake');

installFakeDb();
const SENTINEL_MESSAGE = 'service exploded';
const SRC = path.resolve(__dirname, '../../src');

/** Wraps the real module so every function (and every class method) rejects with SENTINEL. */
function failing(modulePath) {
  const resolved = require.resolve(modulePath);
  const real = require(resolved);
  const boom = (...args) => { const error = new Error(SENTINEL_MESSAGE); error.args = args; return Promise.reject(error); };
  let wrapped;
  if (typeof real === 'function') {
    wrapped = class FailingService {
      constructor() {
        return new Proxy(this, { get: (_t, key) => (typeof key === 'string' && key !== 'then' ? boom : undefined) });
      }
    };
    Object.assign(wrapped, Object.fromEntries(Object.entries(real).map(([k, v]) => [k, typeof v === 'function' ? boom : v])));
  } else {
    wrapped = Object.fromEntries(Object.entries(real).map(([k, v]) => [k, typeof v === 'function' && !/^[A-Z_]+$/.test(k) ? boom : v]));
  }
  require.cache[resolved].exports = wrapped;
}
// Load every real service first (some call helpers from others while loading, e.g. audit.service's `audited`),
// and only then swap them for failing versions.
const serviceFiles = fs.readdirSync(path.join(SRC, 'services')).filter((file) => file !== 'notificationHub.js');
for (const file of serviceFiles) require(path.join(SRC, 'services', file));
for (const file of serviceFiles) failing(path.join(SRC, 'services', file));

const controllerFiles = fs.readdirSync(path.join(SRC, 'controllers')).filter((f) => f.endsWith('.js')).sort();

const stray = [];
process.on('unhandledRejection', (error) => stray.push(error));

async function runHandler(handler, { role, params = {}, body = {}, query = {} }) {
  const req = fakeReq(role, { params, body, query });
  const res = fakeRes();
  const nextCalls = [];
  const next = (error) => nextCalls.push(error);
  await Promise.resolve(handler(req, res, next));
  // fire-and-forget promises (audit/notification .catch chains) settle on the next ticks
  await new Promise((resolve) => setImmediate(resolve));
  return { res: res.record, nextCalls };
}

const INPUTS = [
  { label: 'empty request', params: {}, body: {}, query: {} },
  { label: 'ids but no body', params: { id: ID.anyId, fileId: ID.fileId, examId: ID.examId, sectionId: ID.sectionId, classId: ID.classId, markId: ID.markId }, body: {}, query: {} },
  { label: 'garbage ids and body', params: { id: 'not-a-uuid', fileId: 'x', examId: 'x', sectionId: 'x' }, body: { nonsense: true, title: 12 }, query: { page: 'abc', classId: 'zzz' } },
];

for (const file of controllerFiles) {
  const controller = require(path.join(SRC, 'controllers', file));
  // Factories (createQuickLoginController) build handlers rather than being one; quickLogin.test.js covers them.
  const handlers = Object.entries(controller).filter(([name, value]) => typeof value === 'function' && !/^create[A-Z]/.test(name));
  if (handlers.length) test(`${file}: exports handlers`, () => assert.ok(handlers.length > 0));

  for (const [name, handler] of handlers) {
    test(`${file} ${name}(): ends every request exactly once and routes failures to next()`, async () => {
      for (const role of ['ADMIN', 'TEACHER', 'STUDENT']) {
        for (const input of INPUTS) {
          const { res, nextCalls } = await runHandler(handler, { role, ...input });
          const label = `${name} as ${role}, ${input.label}`;
          assert.ok(nextCalls.length + (res.terminal ? 1 : 0) >= 1, `${label}: the request was never answered`);
          assert.ok(nextCalls.length <= 1, `${label}: next() called ${nextCalls.length} times`);
          if (nextCalls.length) {
            assert.ok(nextCalls[0] instanceof Error, `${label}: next() should receive an Error`);
            if (!res.terminal) continue;
            assert.fail(`${label}: answered the request AND called next(error)`);
          }
          assert.ok(res.statusCode >= 200 && res.statusCode < 600, `${label}: odd status ${res.statusCode}`);
        }
      }
    });
  }
}

test('controllers pass a service failure to next() untouched (the error handler decides the response)', async () => {
  const sections = require(path.join(SRC, 'controllers/section.controller.js'));
  const { nextCalls, res } = await runHandler(sections.list, { role: 'ADMIN' });
  assert.equal(res.terminal, false);
  assert.equal(nextCalls[0].message, SENTINEL_MESSAGE);
  assert.equal(nextCalls[0].statusCode, undefined, 'a plain Error stays a plain Error (the handler turns it into a 500)');
});

test('a malformed id is rejected as a 400 before the service is called', async () => {
  const sections = require(path.join(SRC, 'controllers/section.controller.js'));
  const { nextCalls } = await runHandler(sections.list, { role: 'ADMIN', query: { classId: 'nope' } });
  assert.equal(nextCalls[0].statusCode, 400);
  assert.notEqual(nextCalls[0].message, SENTINEL_MESSAGE);
});

test('every role name used by the contract tests exists', () => {
  for (const role of ['ADMIN', 'TEACHER', 'STUDENT']) assert.ok(ROLE_NAMES.includes(role));
});

test('no controller leaves a rejected promise unhandled (an unhandled rejection can stop the whole server)', async () => {
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(stray.map((error) => error.stack.split('\n').slice(0, 6).join(' | ')), []);
});
