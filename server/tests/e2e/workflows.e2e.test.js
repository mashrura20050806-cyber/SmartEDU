/**
 * End-to-end: real workflows across roles, using the seeded sample data.
 * Each test signs in through Quick login, so none depends on another test's session.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { findAccount, DEFAULT_DEMO_PASSWORD } = require('../../src/config/demoAccounts');

let driver;
test.before(async () => {
  await h.assertAppIsReady();
  driver = await h.buildDriver();
});
test.after(async () => { if (driver) await driver.quit(); });

const fill = async (locator, value) => {
  const input = await h.visible(driver, locator);
  await input.clear();
  await input.sendKeys(value);
};
const clickText = (tag, text) => h.click(driver, h.byText(tag, text));

// ---------- the normal sign-in form ----------

test('the regular sign-in form accepts the demo credentials', async () => {
  const account = findAccount('teacher2');
  await h.clearSession(driver);
  await h.go(driver, '/login');
  await fill(h.css('#email'), account.email);
  await fill(h.css('#password'), DEFAULT_DEMO_PASSWORD);
  await fill(h.css('#login-code'), account.code);
  await h.visible(driver, h.css('.role-detect-ok'));
  await h.click(driver, h.css('button.auth-submit[type="submit"]'));
  await h.waitForPath(driver, '/app');
  assert.equal((await h.profile(driver)).name, account.name);
});

test('a wrong password is rejected with a generic message', async () => {
  const account = findAccount('student2');
  await h.clearSession(driver);
  await h.go(driver, '/login');
  await fill(h.css('#email'), account.email);
  await fill(h.css('#password'), 'definitely-wrong');
  await fill(h.css('#login-code'), account.code);
  await h.click(driver, h.css('button.auth-submit[type="submit"]'));
  const alert = await h.visible(driver, h.css('.form-error'));
  assert.match(await alert.getText(), /Invalid credentials/);
  assert.equal(await h.currentPath(driver), '/login');
});

test('the pending teacher cannot sign in until approved', async () => {
  const account = findAccount('pending');
  await h.clearSession(driver);
  await h.go(driver, '/login');
  await fill(h.css('#email'), account.email);
  await fill(h.css('#password'), DEFAULT_DEMO_PASSWORD);
  await fill(h.css('#login-code'), account.code);
  await h.click(driver, h.css('button.auth-submit[type="submit"]'));
  const alert = await h.visible(driver, h.css('.form-error'));
  assert.match(await alert.getText(), /approval/i);
});

// ---------- notices: teacher publishes, student reads ----------

test('a teacher publishes a school notice and a student can read it', async () => {
  const title = `E2E notice ${Date.now()}`;
  await h.quickLogin(driver, 'teacher1');
  await h.go(driver, '/app/notices/new');
  await fill(h.css('input[maxlength="160"]'), title);
  await fill(h.css('textarea'), 'Created by the Selenium end-to-end test.');
  await clickText('button', 'Publish notice');
  await h.waitForPath(driver, '/app/notices');
  await h.visible(driver, h.byText('h2', title));

  await h.quickLogin(driver, 'student1');
  await h.go(driver, '/app/notices');
  await h.visible(driver, h.byText('h2', title));
});

test('students do not get a "Create notice" button', async () => {
  await h.quickLogin(driver, 'student1');
  await h.go(driver, '/app/notices');
  await h.pageHeading(driver);
  assert.equal((await driver.findElements(h.byText('a', 'Create notice'))).length, 0);
});

// ---------- tasks: student turns in work, teacher sees it ----------

test('a student turns in a task and can unsubmit it again', async () => {
  await h.quickLogin(driver, 'student1');
  await h.go(driver, '/app/files');
  await h.click(driver, h.byText('a', 'Reading journal week 2'));
  await h.waitForPath(driver, (path) => path.startsWith('/app/tasks/'));
  assert.equal(await h.pageHeading(driver), 'Reading journal week 2');

  // Start from a clean slate if an earlier run left the work turned in.
  const unsubmit = await driver.findElements(h.byText('button', 'Unsubmit'));
  if (unsubmit.length) { await h.retry(() => unsubmit[0].click()); await h.visible(driver, h.css('textarea')); }

  await fill(h.css('textarea'), 'I am reading Matilda. Matilda loves books. She is very clever.');
  await clickText('button', 'Turn in');
  await h.visible(driver, h.byText('p', 'Turned in'));
  assert.deepEqual(await h.visibleAlerts(driver), []);

  await clickText('button', 'Unsubmit');
  await h.visible(driver, h.css('textarea'));
});

test('a teacher opens the student-work reviewer for a task', async () => {
  await h.quickLogin(driver, 'teacher1');
  await h.go(driver, '/app/files');
  await h.click(driver, h.byText('a', 'Math worksheet 3'));
  await h.waitForPath(driver, (path) => path.startsWith('/app/tasks/'));
  const taskPath = await h.currentPath(driver);
  const id = taskPath.split('/').pop();
  await h.go(driver, `/app/files/${id}/submissions`);
  await h.waitForPath(driver, `/app/files/${id}/submissions`);
  await h.visible(driver, h.byText('*', 'Rafiq Ahmed'));
  assert.deepEqual(await h.visibleAlerts(driver), []);
});

// ---------- attendance ----------

test('a class teacher records attendance for their section', async () => {
  await h.quickLogin(driver, 'classTeacher1');
  await h.go(driver, '/app/attendance');
  await h.visible(driver, h.byText('button', 'Mark rest present'));
  await clickText('button', 'Mark rest present');
  await clickText('button', 'Save attendance');
  await h.visible(driver, h.byText('span', 'All changes saved'));
  assert.deepEqual(await h.visibleAlerts(driver), []);
});

test('a student sees their own attendance, and the principal sees the staff roster', async () => {
  await h.quickLogin(driver, 'student1');
  await h.go(driver, '/app/attendance');
  assert.equal(await h.pageHeading(driver), 'My attendance');
  assert.deepEqual(await h.visibleAlerts(driver).then((a) => a.filter((t) => !/below|attendance/i.test(t))), []);

  await h.quickLogin(driver, 'principal');
  await h.go(driver, '/app/attendance');
  await clickText('button', 'Staff');
  await h.visible(driver, h.byText('*', 'Abdul Karim'));
});

// ---------- marks ----------

test('a student sees term results and a teacher sees the exam list', async () => {
  await h.quickLogin(driver, 'student1');
  await h.go(driver, '/app/marks');
  assert.equal(await h.pageHeading(driver), 'My marks');
  await h.visible(driver, h.byText('h2', 'Term results'));

  await h.quickLogin(driver, 'teacher1');
  await h.go(driver, '/app/marks');
  assert.equal(await h.pageHeading(driver), 'Marks & exams');
  await h.visible(driver, h.byText('h2', 'Class Test 1'));
});

// ---------- admin ----------

test('the administrator sees pending approvals and the permission matrix', async () => {
  await h.quickLogin(driver, 'admin');
  await h.go(driver, '/app/approvals');
  await h.visible(driver, h.byText('h2', 'Tania Sultana'));
  await h.visible(driver, h.byText('button', 'Approve'));

  await h.go(driver, '/app/permissions');
  assert.equal(await h.pageHeading(driver), 'Role permissions');
  await h.visible(driver, h.byText('h2', 'STUDENT'));
});

test('the administrator can list people and the seeded students are on the list', async () => {
  await h.quickLogin(driver, 'admin');
  await h.go(driver, '/app/users');
  await h.visible(driver, h.byText('*', 'Rafiq Ahmed'));
  await h.visible(driver, h.byText('*', 'Farhana Rahman'));
});
