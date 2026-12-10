/**
 * Browser (client) code coverage for the Selenium suite, through Chrome's DevTools Profiler.
 *
 * Switched on with E2E_COVERAGE=true. helpers.buildDriver() calls attach(driver); from then on every page
 * navigation first saves what ran on the page it is leaving, and driver.quit() saves the last page. Dumps are
 * written as coverage/e2e-client/coverage-<n>.json in the same format Node uses, so
 * scripts/coverage-report.js reads server and client coverage alike.
 *
 * The output folder is emptied by scripts/e2e-coverage.js before a run, not here (each test file builds its own driver).
 * Only Vite-served project files are kept (/src/...); libraries and Vite's own modules are ignored.
 */
const fs = require('node:fs');
const path = require('node:path');

const ENABLED = process.env.E2E_COVERAGE === 'true';
const OUT_DIR = path.resolve(__dirname, '../../coverage/e2e-client');
let counter = 0;

const isProjectScript = (url) => /^https?:\/\/[^/]+\/src\/.+\.(jsx?|tsx?)(\?|$)/.test(url || '');

async function start(driver) {
  await driver.sendDevToolsCommand('Profiler.enable', {});
  await driver.sendDevToolsCommand('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
}

/** Saves the coverage of the current page and starts counting again (the next page is a fresh script context). */
async function flush(driver) {
  if (!ENABLED) return 0;
  let taken;
  try {
    taken = await driver.sendDevToolsCommand('Profiler.takePreciseCoverage', {});
  } catch {
    return 0; // the page was not ready (about:blank, an error page): nothing to save
  }
  const result = (taken.result || [])
    .filter((script) => isProjectScript(script.url))
    .map((script) => ({ ...script, url: script.url.replace(/\?.*$/, '') }));
  if (!result.length) return 0;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  counter += 1;
  fs.writeFileSync(path.join(OUT_DIR, `coverage-${process.pid}-${counter}.json`), JSON.stringify({ result }));
  return result.length;
}

/** Wires coverage into a driver: starts the profiler, flushes before each navigation and before quit(). */
async function attach(driver) {
  if (!ENABLED) return driver;
  await start(driver);
  const originalGet = driver.get.bind(driver);
  driver.get = async (url) => {
    await flush(driver);
    // Counting must already be on while the next page loads, or the code that runs at start-up would be missed.
    await start(driver).catch(() => {});
    await originalGet(url);
  };
  const originalQuit = driver.quit.bind(driver);
  driver.quit = async () => {
    await flush(driver);
    return originalQuit();
  };
  return driver;
}

module.exports = { ENABLED, OUT_DIR, attach, flush, isProjectScript };
