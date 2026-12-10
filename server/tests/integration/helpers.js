/**
 * Shared harness for the integration tests: boots the real Express app on an ephemeral port with the
 * database replaced by an in-memory stub, so routing, authentication, the permission matrix, validation
 * and the error envelope are all exercised without PostgreSQL. (End-to-end tests against a real
 * database live in tests/e2e.)
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5433/test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-test-secret-integration-test-secret';
process.env.RATE_LIMIT_DISABLED = 'true';

const http = require('node:http');
const jwt = require('jsonwebtoken');
const DatabaseConnection = require('../../src/core/singletons/DatabaseConnection');
const PermissionRegistry = require('../../src/core/singletons/PermissionRegistry');
const { DEFAULT_PERMISSIONS } = require('../../src/config/defaultPermissions');
const { MODULES } = require('../../src/config/modules');

const ID = {
  admin: '00000000-0000-4000-8000-000000000001',
  principal: '00000000-0000-4000-8000-000000000002',
  teacher: '00000000-0000-4000-8000-000000000003',
  classTeacher: '00000000-0000-4000-8000-000000000004',
  assistant: '00000000-0000-4000-8000-000000000005',
  student: '00000000-0000-4000-8000-000000000006',
  classId: '00000000-0000-4000-8000-0000000000c1',
  sectionId: '00000000-0000-4000-8000-0000000000a1',
  otherSectionId: '00000000-0000-4000-8000-0000000000a2',
};

const USERS = {
  ADMIN: { id: ID.admin, name: 'Ada Admin', email: 'admin@x.test', institutionalId: 'ADM-1', role: 'ADMIN', status: 'ACTIVE' },
  PRINCIPAL: { id: ID.principal, name: 'Pat Principal', email: 'p@x.test', institutionalId: 'PRN-1', role: 'PRINCIPAL', status: 'ACTIVE' },
  TEACHER: { id: ID.teacher, name: 'Tess Teacher', email: 't@x.test', institutionalId: 'TCH-1', role: 'TEACHER', status: 'ACTIVE' },
  CLASS_TEACHER: { id: ID.classTeacher, name: 'Cal Classteacher', email: 'c@x.test', institutionalId: 'CLT-1', role: 'CLASS_TEACHER', status: 'ACTIVE' },
  ASSISTANT: { id: ID.assistant, name: 'Ash Assistant', email: 'a@x.test', institutionalId: 'AST-1', role: 'ASSISTANT', status: 'ACTIVE' },
  STUDENT: { id: ID.student, name: 'Sam Student', email: 's@x.test', institutionalId: 'STU-1', role: 'STUDENT', status: 'ACTIVE' },
};

const flagsFor = (role, module) => {
  const letters = DEFAULT_PERMISSIONS[module]?.[role] || '';
  return { canView: letters.includes('V'), canWrite: letters.includes('W'), canModify: letters.includes('M') };
};

/** A session token for a seeded user; `claims` lets a test forge variants (a stale `tv`, another `sub`). */
const signToken = (role, claims = {}, secret = process.env.JWT_SECRET) => jwt.sign({ sub: USERS[role].id, ...claims }, secret);

/** A Prisma stand-in: `handlers['model.method']` answers calls; anything unexpected fails loudly. */
function createStubDb(handlers = {}) {
  const calls = [];
  const all = {
    'user.findUnique': async ({ where }) => Object.values(USERS).find((user) => user.id === where.id) || null,
    'permission.findUnique': async ({ where }) => flagsFor(where.role_module.role, where.role_module.module),
    'permission.findMany': async ({ where }) => MODULES.map((module) => ({ module, ...flagsFor(where.role, module) })),
    'auditLog.create': async () => ({}),
    ...handlers,
  };
  const client = new Proxy({}, {
    get: (_target, model) => new Proxy({}, {
      get: (_inner, method) => async (args) => {
        const key = `${String(model)}.${String(method)}`;
        calls.push({ key, args });
        if (!all[key]) throw new Error(`Unexpected database call in test: ${key}`);
        return all[key](args);
      },
    }),
  });
  return { client, calls };
}

async function startApp(handlers) {
  const previous = DatabaseConnection.instance;
  const stub = createStubDb(handlers);
  DatabaseConnection.instance = { getClient: () => stub.client };
  PermissionRegistry.getInstance().invalidate();
  const app = require('../../src/app');
  const server = http.createServer(app);
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;

  async function request(method, path, { as, token, body, form } = {}) {
    const headers = {};
    if (token) headers.Cookie = `smartedu_session=${token}`;
    else if (as) headers.Cookie = `smartedu_session=${signToken(as)}`;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const response = await fetch(`${base}${path}`, { method, headers, body: payload });
    const json = await response.json().catch(() => null);
    return { status: response.status, body: json };
  }

  return {
    request,
    calls: stub.calls,
    async close() {
      await new Promise((resolve) => { server.close(resolve); });
      DatabaseConnection.instance = previous;
    },
  };
}

module.exports = { startApp, ID, USERS, flagsFor, signToken };
