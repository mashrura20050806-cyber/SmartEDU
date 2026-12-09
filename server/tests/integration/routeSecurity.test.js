const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, ID } = require('./helpers');

/** Every route the API registers, as [METHOD, '/path/with/:params'], read straight from the Express router. */
function listRoutes() {
  const app = require('../../src/app');
  const found = [];
  const walk = (stack, prefix) => {
    for (const layer of stack) {
      if (layer.route) {
        found.push([Object.keys(layer.route.methods)[0].toUpperCase(), `${prefix}${layer.route.path}`]);
      } else if (layer.name === 'router' && layer.handle.stack) {
        // Express stores a mount point as a regex such as ^\/auth\/?(?=\/|$); turn it back into '/auth'.
        const mount = layer.regexp.source.replace(/^\^/, '').split('\\/?(?=\\/|$)').join('').replace(/\\\//g, '/');
        walk(layer.handle.stack, `${prefix}${mount}`);
      }
    }
  };
  walk(app._router.stack, '');
  return found.map(([method, path]) => [method, path.replace(/^\/api\/v1/, '').replace(/\/$/, '') || '/']);
}

const fill = (path) => path.replace(/:\w+/g, ID.classId);

// The only things a signed-out visitor may reach: health, and the sign-in / registration / recovery flows.
const PUBLIC = new Set([
  'GET /health',
  'POST /auth/generate-code', 'GET /auth/registration-options', 'POST /auth/register', 'POST /auth/login',
  'GET /auth/quick-accounts', 'POST /auth/quick-login', 'POST /auth/logout',
  'POST /auth/forgot-password', 'POST /auth/reset-password', 'POST /auth/forgot-code', 'POST /auth/reset-code',
]);

test('the API still exposes every route from both merged archives', () => {
  const routes = listRoutes().map(([method, path]) => `${method} ${path}`);
  for (const expected of [
    'GET /notifications/stream', 'DELETE /notifications/read', 'GET /marks/summary', 'GET /marks/summary/me',
    'GET /marks/report-card/section/:sectionId', 'PUT /marks/exams/:examId/marks', 'DELETE /marks/exams/:examId',
    'POST /users/import', 'POST /classes/:id/archive', 'POST /rollover/apply', 'PUT /timetable/periods',
    'PATCH /timetable/leaves/:id/decision', 'GET /notices/:id/readers', 'PATCH /files/:fileId/submissions/bulk-grade',
    'POST /ai/search', 'GET /audit-logs', 'PUT /attendance/staff',
  ]) assert.ok(routes.includes(expected), `missing route: ${expected}`);
  assert.ok(routes.length >= 139, `expected at least 139 routes, found ${routes.length}`);
});

test('every route except the public allowlist rejects a request with no session (401)', async () => {
  const app = await startApp();
  try {
    const open = [];
    for (const [method, path] of listRoutes()) {
      if (PUBLIC.has(`${method} ${path}`)) continue;
      const response = await app.request(method, fill(path), method === 'GET' || method === 'DELETE' ? {} : { body: {} });
      if (response.status !== 401) open.push(`${method} ${path} -> ${response.status}`);
    }
    assert.deepEqual(open, [], 'these routes answered without a session');
  } finally { await app.close(); }
});

test('a student is refused (403) on every administrative or staff-only action', async () => {
  const staffOnly = [
    ['POST', '/users'], ['POST', '/users/import'], ['PATCH', '/users/:id'], ['PATCH', '/users/:id/approval'],
    ['PUT', '/permissions/:role/:module'],
    ['POST', '/classes'], ['POST', '/classes/standard-setup'], ['PATCH', '/classes/:id'], ['POST', '/classes/:id/archive'],
    ['POST', '/sections'], ['PUT', '/sections/:id/students'], ['PUT', '/sections/:id/class-teacher'], ['PUT', '/sections/:id/term-marks'],
    ['POST', '/subjects'], ['PATCH', '/subjects/:id'], ['POST', '/assignments'], ['PATCH', '/assignments/:id'],
    ['POST', '/marks/exams'], ['PATCH', '/marks/exams/:examId'], ['DELETE', '/marks/exams/:examId'],
    ['POST', '/marks/exams/:examId/marks'], ['PUT', '/marks/exams/:examId/marks'], ['PATCH', '/marks/:markId'], ['DELETE', '/marks/:markId'],
    ['GET', '/marks/struggling'], ['GET', '/marks/summary'], ['GET', '/audit-logs'],
    ['PUT', '/attendance/section/:sectionId'], ['PUT', '/attendance/staff'], ['POST', '/attendance/staff/check-in'],
    ['POST', '/rollover/prepare'], ['POST', '/rollover/apply'],
    ['PUT', '/timetable/periods'], ['PUT', '/timetable/section/:sectionId'], ['POST', '/timetable/substitutions'],
    ['PATCH', '/timetable/leaves/:id/decision'], ['POST', '/timetable/leaves'],
    ['PATCH', '/files/:fileId/submissions/bulk-grade'], ['POST', '/task-templates'], ['POST', '/ai/task-draft'], ['POST', '/ai/notice-draft'],
  ];
  const app = await startApp();
  try {
    const leaked = [];
    for (const [method, path] of staffOnly) {
      const response = await app.request(method, fill(path), { as: 'STUDENT', ...(method === 'GET' || method === 'DELETE' ? {} : { body: {} }) });
      if (response.status !== 403) leaked.push(`${method} ${path} -> ${response.status}`);
    }
    assert.deepEqual(leaked, [], 'a student got past the permission check');
  } finally { await app.close(); }
});

test('teachers, assistants and the principal cannot reach administrator-only controls', async () => {
  const adminOnly = [
    ['PUT', '/permissions/:role/:module'], ['POST', '/users'], ['POST', '/users/import'],
    ['POST', '/classes/:id/archive'], ['POST', '/rollover/apply'], ['POST', '/rollover/prepare'],
  ];
  const app = await startApp();
  try {
    const leaked = [];
    for (const role of ['TEACHER', 'ASSISTANT', 'PRINCIPAL']) {
      for (const [method, path] of adminOnly) {
        const response = await app.request(method, fill(path), { as: role, body: {} });
        if (response.status !== 403) leaked.push(`${role} ${method} ${path} -> ${response.status}`);
      }
    }
    assert.deepEqual(leaked, []);
  } finally { await app.close(); }
});

test('only the administration may approve, reject or suspend accounts: principal yes, teachers and assistants no', async () => {
  const app = await startApp();
  try {
    for (const role of ['TEACHER', 'CLASS_TEACHER', 'ASSISTANT', 'STUDENT']) {
      const response = await app.request('PATCH', fill('/users/:id/approval'), { as: role, body: { status: 'ACTIVE' } });
      assert.equal(response.status, 403, `${role} must not approve accounts`);
    }
    // The principal gets past the role check (this body fails validation instead, which is a 400, not a 403).
    const principal = await app.request('PATCH', fill('/users/:id/approval'), { as: 'PRINCIPAL', body: {} });
    assert.notEqual(principal.status, 403);
    assert.notEqual(principal.status, 401);
  } finally { await app.close(); }
});

test('every error response keeps the { data: null, error } envelope and never leaks a stack trace', async () => {
  const app = await startApp();
  try {
    for (const [method, path, options] of [
      ['GET', '/does-not-exist', {}], ['GET', '/marks/exams', {}], ['POST', '/marks/exams', { as: 'STUDENT', body: {} }],
      ['POST', '/auth/login', { body: { nope: true } }],
    ]) {
      const response = await app.request(method, path, options);
      assert.ok(response.status >= 400, `${method} ${path}`);
      assert.equal(response.body.data, null, `${method} ${path} data`);
      assert.equal(typeof response.body.error?.message, 'string', `${method} ${path} message`);
      assert.doesNotMatch(JSON.stringify(response.body), /node_modules|\.js:\d+|at \w+ \(/, `${method} ${path} leaked internals`);
    }
  } finally { await app.close(); }
});
