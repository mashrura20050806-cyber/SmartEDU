/**
 * End-to-end: the Quick login page and what every role sees after using it.
 * Run with the app and the seeded demo data up (see helpers.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { QUICK_ACCOUNTS } = require('../../src/config/demoAccounts');
const { DEFAULT_PERMISSIONS } = require('../../src/config/defaultPermissions');

const roleLabel = (role) => role.toLowerCase().replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// Mirrors client/src/factories/menuFactory.js (same order) using the default permission matrix.
const MENU = [
  ['Notices', 'NOTICE'], ['My class', 'CLASSES'], ['Marks & performance', 'MARKS'], ['Report cards', 'MARKS'],
  ['Year rollover', 'CLASSES'], ['Files & tasks', 'FILES'], ['Attendance', 'ATTENDANCE'], ['Timetable', 'TIMETABLE'],
  ['Leave', 'LEAVE'], ['People', 'USERS'], ['Classes & sections', 'CLASSES'], ['Subjects', 'SUBJECTS'],
  ['Teacher assignments', 'ASSIGNMENTS'], ['Permissions', 'RBAC'],
];
function expectedMenu(role) {
  return MENU.filter(([label, module]) => {
    if (label === 'Permissions' || label === 'Year rollover') return role === 'ADMIN';
    if (label === 'People') return role !== 'STUDENT' && DEFAULT_PERMISSIONS.USERS[role].includes('V');
    return DEFAULT_PERMISSIONS[module][role].includes('V');
  }).map(([label]) => label);
}

const EXTRAS = ['Overview', 'Calendar', 'Approvals'];
const LEADERSHIP = ['ADMIN', 'PRINCIPAL'];

const ROUTES = {
  'Calendar': { path: '/app/calendar', heading: 'Calendar' },
  'Approvals': { path: '/app/approvals', heading: 'Approval center' },
  'Notices': { path: '/app/notices', heading: 'Notices' },
  'My class': { path: '/app/class', heading: 'My class' },
  'Marks & performance': { path: '/app/marks', heading: /^(Marks & exams|My marks|Marks & performance)$/ },
  'Report cards': { path: '/app/report-cards', heading: 'Report cards' },
  'Year rollover': { path: '/app/rollover', heading: 'Year rollover & promotion' },
  'Timetable': { path: '/app/timetable', heading: /\S/ },
  'Leave': { path: '/app/leave', heading: 'Leave' },
  'Files & tasks': { path: '/app/files', heading: 'Files & tasks' },
  'Attendance': { path: '/app/attendance', heading: /^(Attendance|My attendance)$/ },
  'People': { path: '/app/users', heading: 'People' },
  'Classes & sections': { path: '/app/classes', heading: 'Classes' },
  'Subjects': { path: '/app/subjects', heading: 'Subjects' },
  'Teacher assignments': { path: '/app/assignments', heading: 'Teacher assignments' },
  'Permissions': { path: '/app/permissions', heading: 'Role permissions' },
};
const matches = (heading, expected) => (expected instanceof RegExp ? expected.test(heading) : heading === expected);

let driver;
test.before(async () => {
  await h.assertAppIsReady();
  driver = await h.buildDriver();
});
test.after(async () => { if (driver) await driver.quit(); });

test('the sign-in page links to Quick login, and the page lists one card per role', async () => {
  await h.clearSession(driver);
  await h.go(driver, '/login');
  await h.click(driver, h.byTestId('quick-login-link'));
  await h.waitForPath(driver, '/quick');
  await h.visible(driver, h.byTestId('quick-login-page'));
  await h.visible(driver, h.byTestId(`quick-${QUICK_ACCOUNTS[0].key}`));

  const cards = await driver.findElements(h.css('[data-testid^="quick-"][data-role]'));
  assert.equal(cards.length, QUICK_ACCOUNTS.length);
  const roles = new Set();
  for (const card of cards) {
    roles.add(await card.getAttribute('data-role'));
    assert.equal(await card.isEnabled(), true, 'every seeded demo account should be clickable');
  }
  for (const role of ['ADMIN', 'PRINCIPAL', 'TEACHER', 'CLASS_TEACHER', 'ASSISTANT', 'STUDENT']) {
    assert.ok(roles.has(role), `no card for ${role}`);
  }
});

for (const account of QUICK_ACCOUNTS) {
  test(`quick login as ${account.key} (${account.role}) opens the dashboard with the right identity and menu`, async () => {
    await h.quickLogin(driver, account.key);

    const who = await h.profile(driver);
    assert.equal(who.name, account.name);
    assert.equal(who.role, roleLabel(account.role));

    // The sidebar also has Overview and Calendar for everyone, and Approvals for the school leadership.
    const labels = await h.navLabels(driver);
    assert.equal(labels[0], 'Overview');
    assert.ok(labels.includes('Calendar'), 'Calendar');
    assert.equal(labels.includes('Approvals'), LEADERSHIP.includes(account.role), 'Approvals is for admin and principal only');
    assert.deepEqual(labels.filter((label) => !EXTRAS.includes(label)), expectedMenu(account.role));
    assert.ok((await h.pageHeading(driver)).length > 0, 'dashboard heading');
    assert.deepEqual(await h.visibleAlerts(driver), [], 'dashboard should load without error banners');

    await h.signOut(driver);
  });

  test(`every page in the ${account.key} menu loads without an error banner`, async () => {
    await h.quickLogin(driver, account.key);
    const pages = [...expectedMenu(account.role), 'Calendar', ...(LEADERSHIP.includes(account.role) ? ['Approvals'] : [])];
    for (const label of pages) {
      const route = ROUTES[label];
      await h.go(driver, route.path);
      const heading = await h.pageHeading(driver);
      assert.ok(matches(heading, route.heading), `${label}: unexpected heading "${heading}"`);
      // Give lists a moment to load, then make sure nothing failed.
      await driver.sleep(400);
      assert.deepEqual(await h.visibleAlerts(driver), [], `${label} showed an error`);
      assert.equal(await h.currentPath(driver), route.path, `${label} redirected away`);
    }
  });
}

test('a student is bounced from staff-only pages back to the dashboard', async () => {
  await h.quickLogin(driver, 'student1');
  for (const path of ['/app/users', '/app/permissions', '/app/approvals', '/app/assignments']) {
    await h.go(driver, path);
    await h.waitForPath(driver, '/app');
  }
});

test('visiting the app signed out redirects to the sign-in page', async () => {
  await h.clearSession(driver);
  await h.go(driver, '/app/notices');
  await h.waitForPath(driver, '/login');
});

test('signing out really ends the session', async () => {
  await h.quickLogin(driver, 'teacher1');
  await h.signOut(driver);
  await h.go(driver, '/app');
  await h.waitForPath(driver, '/login');
});

test('the quick-login API refuses unknown keys and email addresses', async () => {
  for (const key of ['pending', 'nobody', 'admin@smartedu.test']) {
    const response = await fetch(`${h.BASE_URL}/api/v1/auth/quick-login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }),
    });
    assert.equal(response.status, 404, key);
    assert.equal(response.headers.get('set-cookie'), null, 'no session must be started');
  }
});
