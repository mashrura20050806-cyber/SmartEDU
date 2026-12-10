#!/usr/bin/env node
/**
 * Runs the Selenium suite with browser (client) coverage on, then prints function coverage.
 *
 *   npm run test:e2e:coverage
 *
 * Client coverage needs nothing extra. For API (server) coverage as well, start the API with
 * "npm run start:coverage" instead of "npm run dev" for the server half, and stop it (Ctrl+C) after the run;
 * V8 writes the server's dump when the process exits. Then:  npm run coverage:report
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const clientDir = path.join(root, 'coverage/e2e-client');
fs.rmSync(clientDir, { recursive: true, force: true });

const run = spawnSync(process.execPath, [
  '--test', '--test-concurrency=1', '--test-timeout=240000', ...fs.readdirSync(path.join(root, 'tests/e2e'))
    .filter((name) => name.endsWith('.e2e.test.js')).map((name) => path.join('tests/e2e', name)),
], { cwd: root, stdio: 'inherit', env: { ...process.env, E2E_COVERAGE: 'true' } });

console.log('\n=== Browser (client) function coverage ===');
const report = spawnSync(process.execPath, ['scripts/coverage-report.js', 'coverage/e2e-client', '--include=src/', '--json=coverage/e2e-client-summary.json'], { cwd: root, stdio: 'inherit' });
process.exit(run.status || report.status || 0);
