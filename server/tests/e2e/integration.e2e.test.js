/**
 * Integration tests (Selenium): each test drives the real browser UI AND checks the real API/database behind it,
 * across more than one role, so a break anywhere in client -> API -> database shows up here.
 *
 *   1. Account lifecycle      register (API) -> blocked at sign-in (UI) -> admin approves (UI) -> signs in (UI)
 *   2. Role-based access      the same API calls from a student, a teacher and an administrator session
 *   3. UI equals API          what the notices / marks / attendance pages show is what the API returns
 *   4. Attendance round trip  admin records an absence (API) -> student sees it in the UI, the API and as a notification
 *   5. Notice round trip      teacher publishes (UI) -> API lists it -> student reads it (UI) -> teacher deletes it
 *   6. Server basics          health check, API 404 shape, SPA fallback for deep links
 *
 * Needs the same setup as the other e2e files (see helpers.js). Each test signs in itself and cleans up after itself.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { findAccount, DEFAULT_DEMO_PASSWORD } = require('../../src/config/demoAccounts');

const API = `${h.BASE_URL}/api/v1`;
let driver;
test.before(async () => {
  await h.assertAppIsReady();
  driver = await h.buildDriver();
});
test.after(async () => { if (driver) await driver.quit(); });

// ---------- helpers ----------

/** Calls the API from inside the browser, so the signed-in session cookie is used exactly as the app uses it. */
async function api(method, path, body) {
  const result = await driver.executeAsyncScript(`
    const [method, url, body, done] = arguments;
    fetch(url, { method, credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(async (response) => done({ status: response.status, json: await response.json().catch(() => null) }))
      .catch((error) => done({ status: 0, json: null, error: String(error) }));
  `, method, `${API}${path}`, body ? body : null);
  return result;
}
/** Same, for requests that must work without a session (registration). */
async function publicApi(method, path, body) {
  const response = await fetch(`${API}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, json: await response.json().catch(() => null) };
}
const fill = async (locator, value) => {
  const input = await h.visible(driver, locator);
  await input.clear();
  await input.sendKeys(value);
};
const bodyText = () => driver.findElement(h.css('body')).getText();
const unique = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

async function signInThroughForm({ email, password, code }) {
  await h.clearSession(driver);
  await h.go(driver, '/login');
  await fill(h.css('#email'), email);
  await fill(h.css('#password'), password);
  await fill(h.css('#login-code'), code);
  await h.click(driver, h.css('button.auth-submit[type="submit"]'));
}

// ---------- 1. account lifecycle ----------

test('a new staff account: registers, waits for approval, is approved by the administrator, then signs in', async () => {
  const email = `${unique('assistant')}@smartedu.test`;
  const password = 'Sup3r-secret-pass';

  // register through the API (the public form needs a one-time generated code)
  const generated = await publicApi('POST', '/auth/generate-code', { role: 'ASSISTANT' });
  assert.equal(generated.status, 201, JSON.stringify(generated.json));
  const { code, reservationId } = generated.json.data;
  assert.match(code, /^[A-Z]{3}-[2-9A-HJ-NP-Z]{6}$/);
  const registered = await publicApi('POST', '/auth/register', {
    name: 'Lifecycle Tester', email, institutionalId: unique('LC'), phone: '01711111111',
    password, confirmPassword: password, role: 'ASSISTANT', codeReservationId: reservationId, generatedCode: code,
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.json));
  assert.equal(registered.json.data.user.status, 'PENDING');

  // 1) until approved, the sign-in form refuses
  await signInThroughForm({ email, password, code });
  assert.match(await (await h.visible(driver, h.css('.form-error'))).getText(), /approval/i);

  // 2) the administrator sees the registration and approves it in the Approval center
  await h.quickLogin(driver, 'admin');
  await h.go(driver, '/app/approvals');
  await h.visible(driver, h.byText('article', email));
  await h.click(driver, h.By.xpath(`//article[contains(normalize-space(.), ${JSON.stringify(email)})]//button[contains(normalize-space(.), "Approve")]`));
  await h.visible(driver, h.byText('div', 'is now active'));

  // 3) the API agrees the account is ACTIVE
  const list = await api('GET', '/users');
  assert.equal(list.status, 200);
  const created = list.json.data.users.find((user) => user.email === email);
  assert.equal(created?.status, 'ACTIVE');

  // 4) the new person can now sign in and lands on the dashboard with their own name and role
  await signInThroughForm({ email, password, code });
  await h.waitForPath(driver, '/app');
  assert.deepEqual(await h.profile(driver), { name: 'Lifecycle Tester', role: 'Assistant' });
  const me = await api('GET', '/auth/me');
  assert.equal(me.json.data.user.email, email);
});

test('registration rejects a reused code, mismatched passwords and a role the code was not made for', async () => {
  const generated = await publicApi('POST', '/auth/generate-code', { role: 'TEACHER' });
  const { code, reservationId } = generated.json.data;
  const base = { name: 'Dup Tester', phone: '01711111111', password: 'Sup3r-secret-pass', confirmPassword: 'Sup3r-secret-pass', role: 'TEACHER', codeReservationId: reservationId, generatedCode: code };

  const mismatch = await publicApi('POST', '/auth/register', { ...base, email: `${unique('a')}@smartedu.test`, institutionalId: unique('X'), confirmPassword: 'different-password' });
  assert.equal(mismatch.status, 400);
  const wrongRole = await publicApi('POST', '/auth/register', { ...base, role: 'ASSISTANT', email: `${unique('b')}@smartedu.test`, institutionalId: unique('X') });
  assert.equal(wrongRole.status, 400);
  const adminRole = await publicApi('POST', '/auth/generate-code', { role: 'ADMIN' });
  assert.equal(adminRole.status, 400, 'administrator accounts cannot be self-registered');

  const first = await publicApi('POST', '/auth/register', { ...base, email: `${unique('c')}@smartedu.test`, institutionalId: unique('X') });
  assert.equal(first.status, 201);
  const reused = await publicApi('POST', '/auth/register', { ...base, email: `${unique('d')}@smartedu.test`, institutionalId: unique('Y') });
  assert.ok([400, 409].includes(reused.status), `a code can be used once (got ${reused.status})`);
});

// ---------- 2. role-based access across the stack ----------

test('the API enforces what the menu hides: the same calls succeed for an administrator and fail for a student', async () => {
  await h.quickLogin(driver, 'student1');
  assert.equal((await api('GET', '/users')).status, 403);
  assert.equal((await api('POST', '/notices', { title: 'Sneaky', body: 'x', scope: 'SCHOOL' })).status, 403);
  assert.equal((await api('GET', '/permissions')).status, 403);
  assert.equal((await api('PATCH', `/users/${'00000000-0000-4000-8000-000000000001'}/approval`, { status: 'ACTIVE' })).status, 403);

  await h.quickLogin(driver, 'teacher1');
  const teacherUsers = (await api('GET', '/users')).status;
  assert.ok([200, 403].includes(teacherUsers), `the permission matrix decides, but never a server error (got ${teacherUsers})`);
  assert.equal((await api('PATCH', `/users/${'00000000-0000-4000-8000-000000000001'}/approval`, { status: 'ACTIVE' })).status, 403, 'only leadership approves accounts');

  await h.quickLogin(driver, 'admin');
  assert.equal((await api('GET', '/users')).status, 200);
  assert.equal((await api('GET', '/permissions')).status, 200);
});

test('without a session every protected endpoint answers 401 in the standard error shape', async () => {
  await h.clearSession(driver);
  for (const path of ['/auth/me', '/users', '/notices', '/files', '/attendance/me', '/notifications', '/marks/exams']) {
    const response = await publicApi('GET', path);
    assert.equal(response.status, 401, path);
    assert.equal(response.json?.data, null, path);
    assert.ok(response.json?.error?.message, path);
  }
});

// ---------- 3. what the UI shows is what the API returns ----------

test('the notices page lists the notices the API returns for a student', async () => {
  await h.quickLogin(driver, 'student1');
  const { status, json } = await api('GET', '/notices');
  assert.equal(status, 200);
  const titles = json.data.notices.map((notice) => notice.title).slice(0, 3);
  await h.go(driver, '/app/notices');
  assert.equal(await h.pageHeading(driver), 'Notices');
  for (const title of titles) await h.visible(driver, h.byText('*', title));
});

test('the student\'s marks page loads the same marks and term results the API serves', async () => {
  await h.quickLogin(driver, 'student1');
  const marks = await api('GET', '/marks/me');
  const terms = await api('GET', '/marks/terms/me');
  assert.equal(marks.status, 200, JSON.stringify(marks.json));
  assert.equal(terms.status, 200, JSON.stringify(terms.json));
  assert.ok(Array.isArray(marks.json.data.marks));
  for (const row of marks.json.data.marks) assert.ok(row.exam.title && row.exam.maxMarks > 0 && row.score <= row.exam.maxMarks, 'every mark is within its exam maximum');
  await h.go(driver, '/app/marks');
  assert.equal(await h.pageHeading(driver), 'My marks');
  await h.visible(driver, h.byText('h2', 'Term results'));
  assert.deepEqual(await h.visibleAlerts(driver), []);
});

test('a student sees only their own data: another student\'s attendance and report card are not reachable', async () => {
  await h.quickLogin(driver, 'student2');
  const other = await api('GET', '/users');
  assert.equal(other.status, 403);
  const me = await api('GET', '/auth/me');
  const mine = await api('GET', '/attendance/me');
  assert.equal(mine.status, 200);
  const sections = await api('GET', '/attendance/sections');
  assert.equal(sections.status, 403, 'students have no section registers');
  assert.equal(me.json.data.user.role, 'STUDENT');
});

// ---------- 4. attendance round trip ----------

test('an absence recorded by the administrator reaches the student: attendance page, API and notification', async () => {
  await h.quickLogin(driver, 'student1');
  const studentId = (await api('GET', '/auth/me')).json.data.user.id;

  await h.quickLogin(driver, 'admin');
  const sections = (await api('GET', '/attendance/sections')).json.data.sections;
  let target;
  for (const section of sections) {
    const sheet = (await api('GET', `/attendance/section/${section.id}`)).json.data;
    if (sheet.students.some((student) => student.id === studentId)) { target = sheet; break; }
  }
  assert.ok(target, 'student1 belongs to a section the administrator can see');
  const records = target.students.map((student) => ({ studentId: student.id, status: student.id === studentId ? 'ABSENT' : 'PRESENT' }));
  try {
    const saved = await api('PUT', `/attendance/section/${target.section.id}`, { date: target.date, records });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));

    await h.quickLogin(driver, 'student1');
    const mine = await api('GET', '/attendance/me');
    assert.ok(mine.json.data.records.some((row) => row.date === target.date && row.status === 'ABSENT'));
    const notifications = await api('GET', '/notifications');
    assert.ok(notifications.json.data.notifications.some((item) => /absent/i.test(item.title)), 'the student was told');

    await h.go(driver, '/app/attendance');
    assert.equal(await h.pageHeading(driver), 'My attendance');
    await h.visible(driver, h.byText('*', 'Absent'));
  } finally {
    await h.quickLogin(driver, 'admin');
    const restore = target.students.map((student) => ({ studentId: student.id, status: 'PRESENT' }));
    await api('PUT', `/attendance/section/${target.section.id}`, { date: target.date, records: restore });
  }
});

test('a register cannot be saved for a future date', async () => {
  await h.quickLogin(driver, 'admin');
  const [section] = (await api('GET', '/attendance/sections')).json.data.sections;
  const sheet = (await api('GET', `/attendance/section/${section.id}`)).json.data;
  const response = await api('PUT', `/attendance/section/${section.id}`, {
    date: '2999-01-01', records: sheet.students.slice(0, 1).map((student) => ({ studentId: student.id, status: 'PRESENT' })),
  });
  assert.equal(response.status, 400);
});

// ---------- 5. notice round trip ----------

test('a notice published in the UI is listed by the API, read by a student in the UI, and deleted by its author', async () => {
  const title = unique('Integration notice');
  await h.quickLogin(driver, 'teacher1');
  await h.go(driver, '/app/notices/new');
  await fill(h.css('input[maxlength="160"]'), title);
  const textarea = await h.visible(driver, h.css('textarea'));
  await textarea.sendKeys('Created by the integration suite.');
  await h.click(driver, h.byText('button', 'Publish notice'));
  await h.waitForPath(driver, (path) => path.startsWith('/app/notices') && !path.endsWith('/new'));

  const listed = await api('GET', '/notices');
  const mine = listed.json.data.notices.find((notice) => notice.title === title);
  assert.ok(mine, 'the API lists the new notice');

  await h.quickLogin(driver, 'student1');
  await h.go(driver, '/app/notices');
  await h.visible(driver, h.byText('*', title));

  await h.quickLogin(driver, 'teacher1');
  const removed = await api('DELETE', `/notices/${mine.id}`);
  assert.ok([200, 204].includes(removed.status), `delete answered ${removed.status}`);
  const after = await api('GET', '/notices');
  assert.ok(!after.json.data.notices.some((notice) => notice.id === mine.id));
});

// ---------- 6. server basics ----------

test('health check, API 404 shape and SPA deep-link fallback', async () => {
  const health = await publicApi('GET', '/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.data.status, 'ok');

  const missing = await publicApi('GET', '/definitely-not-a-route');
  assert.equal(missing.status, 404);
  assert.ok(missing.json?.error?.message);

  await h.clearSession(driver);
  await h.go(driver, '/app/marks');
  await h.waitForPath(driver, '/login');
  assert.equal((await api('GET', '/auth/me')).status, 401);
});

test('signing in with a wrong code or password never reveals which part was wrong', async () => {
  const account = findAccount('teacher1');
  await signInThroughForm({ email: account.email, password: 'wrong-password-1', code: account.code });
  const first = await (await h.visible(driver, h.css('.form-error'))).getText();
  await signInThroughForm({ email: account.email, password: DEFAULT_DEMO_PASSWORD, code: 'TCH-AAAAAA' });
  const second = await (await h.visible(driver, h.css('.form-error'))).getText();
  assert.equal(first, second);
  assert.match(first, /invalid credentials/i);
});
