/**
 * Shared helpers for the Selenium end-to-end suite.
 *
 * Before running:  1) PostgreSQL up, `npx prisma db push`, `npm run seed:all`
 *                  2) `npm run dev` from the project root (API + Vite)
 *                  3) set RATE_LIMIT_DISABLED=true in server/.env (a full run makes many requests)
 * Then, from server/:  npm run test:e2e
 *
 * Environment:  E2E_BASE_URL (default: CLIENT_URL from server/.env, else http://localhost:5174)
 *               E2E_HEADED=true to watch the browser   E2E_COVERAGE=true to collect browser (client) coverage
 */
const { Builder, By, until } = require('selenium-webdriver');
const coverage = require('./coverage');
const chrome = require('selenium-webdriver/chrome');

const fs = require('node:fs');
const path = require('node:path');

/** CLIENT_URL from server/.env, so the suite follows whatever port the app was configured with. */
function clientUrlFromEnvFile() {
  try {
    const text = fs.readFileSync(path.resolve(__dirname, '../../.env'), 'utf8');
    const match = text.match(/^\s*CLIENT_URL\s*=\s*([^#\s]+)/m);
    return match ? match[1].replace(/^["']|["']$/g, '') : undefined;
  } catch { return undefined; }
}

const BASE_URL = (process.env.E2E_BASE_URL || clientUrlFromEnvFile() || 'http://localhost:5174').replace(/\/$/, '');
const TIMEOUT = Number(process.env.E2E_TIMEOUT_MS) || 15000;

async function buildDriver() {
  const options = new chrome.Options();
  if (process.env.E2E_HEADED !== 'true') options.addArguments('--headless=new');
  options.addArguments('--no-sandbox', '--disable-dev-shm-usage', '--window-size=1440,1000', '--lang=en-US');
  if (process.env.CHROME_BIN) options.setChromeBinaryPath(process.env.CHROME_BIN);
  const builder = new Builder().forBrowser('chrome').setChromeOptions(options);
  const driver = await builder.build();
  await driver.manage().setTimeouts({ implicit: 0, pageLoad: 60000, script: 30000 });
  return coverage.attach(driver);
}

/** Fails early, with a message that says what to start, instead of 40 confusing browser timeouts. */
async function assertAppIsReady() {
  let response;
  try {
    response = await fetch(`${BASE_URL}/api/v1/auth/quick-accounts`);
  } catch (error) {
    throw new Error(`Cannot reach ${BASE_URL}. Start the app with "npm run dev" from the project root. (${error.message})`);
  }
  if (response.status === 404) throw new Error('Quick login is switched off on the server (NODE_ENV=production or QUICK_LOGIN=false).');
  if (!response.ok) throw new Error(`The API answered ${response.status}. Is PostgreSQL running and the schema applied?`);
  const { data } = await response.json();
  const missing = data.accounts.filter((account) => !account.available).map((account) => account.key);
  if (missing.length) throw new Error(`Demo accounts missing (${missing.join(', ')}). Run "npm run seed:all" in server/.`);
}

/** Re-runs `fn` when React re-renders the element under it (the page changes under Selenium's feet). */
async function retry(fn, attempts = 6) {
  let lastError;
  for (let i = 0; i < attempts; i += 1) {
    try { return await fn(); } catch (error) {
      if (error.name !== 'StaleElementReferenceError') throw error;
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  throw lastError;
}

const visible = async (driver, locator, timeout = TIMEOUT) => {
  const element = await driver.wait(until.elementLocated(locator), timeout);
  await driver.wait(until.elementIsVisible(element), timeout);
  return element;
};

/** Find, wait until visible, and click - retrying if the element is replaced mid-way. */
const click = (driver, locator) => retry(async () => {
  const element = await visible(driver, locator);
  await element.click();
});

const css = (selector) => By.css(selector);
const byTestId = (id) => By.css(`[data-testid="${id}"]`);
const byText = (tag, text) => By.xpath(`//${tag}[contains(normalize-space(.), ${JSON.stringify(text)})]`);

async function go(driver, path) {
  await driver.get(`${BASE_URL}${path}`);
}

async function currentPath(driver) {
  return new URL(await driver.getCurrentUrl()).pathname;
}

async function waitForPath(driver, expected, timeout = TIMEOUT) {
  await driver.wait(async () => {
    const path = await currentPath(driver);
    return typeof expected === 'function' ? expected(path) : path === expected;
  }, timeout, `Timed out waiting for path ${expected}`);
}

/** Forget the session cookie (it is HTTP-only, so it has to be removed through WebDriver). */
async function clearSession(driver) {
  await driver.get(`${BASE_URL}/login`);
  await driver.manage().deleteAllCookies();
}

async function quickLogin(driver, key) {
  await clearSession(driver);
  await go(driver, '/quick');
  await visible(driver, byTestId(`quick-${key}`));
  await driver.wait(() => retry(async () => (await driver.findElement(byTestId(`quick-${key}`))).isEnabled()), TIMEOUT);
  await click(driver, byTestId(`quick-${key}`));
  await waitForPath(driver, '/app');
  await visible(driver, css('.sidebar .profile-card'));
}

async function signOut(driver) {
  await click(driver, css('.sidebar .logout-button'));
  await waitForPath(driver, '/login');
}

/**
 * The first real <h1>. While the session loads, the app shows a start-up screen with its own
 * <h1>SmartEDU</h1>; that is skipped, and elements replaced during rendering are retried.
 */
async function pageHeading(driver, timeout = TIMEOUT) {
  let text = '';
  await driver.wait(async () => {
    try {
      for (const heading of await driver.findElements(css('h1'))) {
        const value = (await heading.getText()).trim();
        if (value && value !== 'SmartEDU') { text = value; return true; }
      }
    } catch (error) {
      if (error.name !== 'StaleElementReferenceError') throw error;
    }
    return false;
  }, timeout, 'No page heading appeared');
  return text;
}

async function profile(driver) {
  await visible(driver, css('.sidebar .profile-card'));
  return retry(async () => {
    const card = await driver.findElement(css('.sidebar .profile-card'));
    return {
      name: (await card.findElement(css('strong')).getText()).trim(),
      role: (await card.findElement(css('small')).getText()).trim(),
    };
  });
}

async function navLabels(driver) {
  await visible(driver, css('.sidebar .side-nav .nav-item'));
  // The sidebar items fade in one after another, and Selenium reads an invisible element's text as ''.
  // Wait until every label has rendered instead of reading them as soon as the first one shows.
  let labels = [];
  await driver.wait(async () => {
    labels = await retry(async () => {
      const links = await driver.findElements(css('.sidebar .side-nav .nav-item span'));
      const texts = [];
      for (const link of links) texts.push((await link.getText()).trim());
      return texts;
    });
    return labels.length > 0 && labels.every(Boolean);
  }, TIMEOUT, 'The sidebar labels never finished rendering');
  return labels;
}

/** Visible error banners (role="alert") on the current page. */
async function visibleAlerts(driver) {
  return retry(async () => {
    const texts = [];
    for (const alert of await driver.findElements(css('[role="alert"], .form-error'))) {
      if (await alert.isDisplayed()) texts.push((await alert.getText()).trim());
    }
    return texts;
  });
}

module.exports = {
  By, until, BASE_URL, TIMEOUT,
  buildDriver, assertAppIsReady, retry, click, visible, css, byTestId, byText,
  go, currentPath, waitForPath, clearSession, quickLogin, signOut, pageHeading, profile, navLabels, visibleAlerts,
};
