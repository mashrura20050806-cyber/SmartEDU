/**
 * Shared test support: an "auto" fake database and role fixtures.
 *
 * installFakeDb() must run BEFORE a service is required (services read the client lazily through
 * DatabaseConnection.getInstance().getClient(), so replacing that module in the require cache is enough).
 * Every `db.<model>.<method>(...)` answers with a safe, empty-database default unless a test overrides it:
 *   findMany -> []   findFirst/findUnique -> null   count -> 0   create/update/upsert -> the data given (+ an id)
 *   delete -> {}     updateMany/deleteMany/createMany -> { count: 0 }   aggregate -> empty   groupBy -> []
 *   $transaction(fn | [promises]) -> runs the callback against the same fake / awaits the array.
 */
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5433/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret-unit-test-secret-unit-test-secret';
process.env.RATE_LIMIT_DISABLED = 'true';

const UUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ID = {
  admin: UUID(1), principal: UUID(2), teacher: UUID(3), classTeacher: UUID(4), assistant: UUID(5), student: UUID(6),
  classId: UUID(101), sectionId: UUID(201), otherSectionId: UUID(202), subjectId: UUID(301), examId: UUID(401),
  fileId: UUID(501), submissionId: UUID(601), noticeId: UUID(701), markId: UUID(801), leaveId: UUID(901), anyId: UUID(999),
};

const USERS = {
  ADMIN: { id: ID.admin, name: 'Ada Admin', email: 'admin@x.test', role: 'ADMIN', status: 'ACTIVE' },
  PRINCIPAL: { id: ID.principal, name: 'Pat Principal', email: 'p@x.test', role: 'PRINCIPAL', status: 'ACTIVE' },
  TEACHER: { id: ID.teacher, name: 'Tess Teacher', email: 't@x.test', role: 'TEACHER', status: 'ACTIVE' },
  CLASS_TEACHER: { id: ID.classTeacher, name: 'Cal Classteacher', email: 'c@x.test', role: 'CLASS_TEACHER', status: 'ACTIVE' },
  ASSISTANT: { id: ID.assistant, name: 'Ash Assistant', email: 'a@x.test', role: 'ASSISTANT', status: 'ACTIVE' },
  STUDENT: { id: ID.student, name: 'Sam Student', email: 's@x.test', role: 'STUDENT', status: 'ACTIVE' },
};
const ROLE_NAMES = Object.keys(USERS);

const EMPTY_AGGREGATE = { _avg: {}, _sum: {}, _min: {}, _max: {}, _count: 0 };
const DEFAULTS = {
  findMany: async () => [],
  findFirst: async () => null,
  findUnique: async () => null,
  findFirstOrThrow: async () => { throw new Error('not found'); },
  findUniqueOrThrow: async () => { throw new Error('not found'); },
  count: async () => 0,
  create: async ({ data } = {}) => ({ id: UUID(777), ...(data || {}) }),
  update: async ({ data, where } = {}) => ({ id: where?.id || UUID(777), ...(data || {}) }),
  upsert: async ({ create } = {}) => ({ id: UUID(778), ...(create || {}) }),
  delete: async () => ({}),
  deleteMany: async () => ({ count: 0 }),
  updateMany: async () => ({ count: 0 }),
  createMany: async () => ({ count: 0 }),
  aggregate: async () => EMPTY_AGGREGATE,
  groupBy: async () => [],
};

/** Replaces DatabaseConnection with the fake; returns { db, calls, on } (`on('user.findMany', fn)` overrides one call). */
function installFakeDb(initial = {}) {
  const overrides = { ...initial };
  const calls = [];
  const db = new Proxy({}, {
    get: (_t, model) => {
      if (model === '$transaction') {
        return async (arg) => (typeof arg === 'function' ? arg(db) : Promise.all(arg));
      }
      if (model === '$queryRaw' || model === '$executeRaw') return async () => [];
      if (model === 'then') return undefined;
      return new Proxy({}, {
        get: (_inner, method) => async (args) => {
          calls.push({ key: `${String(model)}.${String(method)}`, args });
          const handler = overrides[`${String(model)}.${String(method)}`] || DEFAULTS[method];
          if (!handler) throw new Error(`fake db: no default for ${String(model)}.${String(method)}`);
          return handler(args);
        },
      });
    },
  });
  const path = require.resolve('../../../src/core/singletons/DatabaseConnection');
  require.cache[path] = { id: path, filename: path, loaded: true, exports: { getInstance: () => ({ getClient: () => db }) } };
  return { db, calls, on: (key, fn) => { overrides[key] = fn; }, reset: () => { calls.length = 0; } };
}

/** A recording stand-in for an Express response. `terminal` is true once something was sent. */
function fakeRes() {
  const record = { calls: [], statusCode: 200, headers: {}, body: undefined, terminal: false };
  const TERMINAL = new Set(['json', 'send', 'end', 'sendFile', 'download', 'redirect', 'sendStatus', 'write']);
  const res = new Proxy({}, {
    get: (_t, name) => {
      if (name === 'record') return record;
      if (name === 'then') return undefined;
      return (...args) => {
        record.calls.push([name, ...args]);
        if (name === 'status') record.statusCode = args[0];
        if (name === 'setHeader' || name === 'set' || name === 'header') record.headers[String(args[0]).toLowerCase()] = args[1];
        if (name === 'json' || name === 'send') record.body = args[0];
        if (TERMINAL.has(name)) record.terminal = true;
        return res;
      };
    },
  });
  return res;
}

const fakeReq = (role = 'ADMIN', extra = {}) => ({
  user: USERS[role], params: {}, query: {}, body: {}, headers: {}, cookies: {}, ip: '127.0.0.1', get: () => undefined, ...extra,
});

module.exports = { UUID, ID, USERS, ROLE_NAMES, installFakeDb, fakeRes, fakeReq };
