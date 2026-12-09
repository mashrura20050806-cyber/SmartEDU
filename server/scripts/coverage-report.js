#!/usr/bin/env node
/**
 * Function-coverage report from raw V8 coverage dumps.
 *
 *   node scripts/coverage-report.js <dir> [<dir> ...] [--include=<substring>] [--min=80] [--json=<file>]
 *
 * Reads every coverage-*.json file in the given directories. Both sources write the same format:
 *   - the API server, started with NODE_V8_COVERAGE=<dir> (see "npm run start:coverage"), and
 *   - the browser, collected by tests/e2e/coverage.js when the Selenium suite runs with E2E_COVERAGE=true.
 * A function counts as covered when any run executed it at least once. Exits 1 when --min is not reached.
 */
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

function parseArgs(argv) {
  const options = { dirs: [], include: [], min: null, json: null };
  for (const arg of argv) {
    if (arg.startsWith('--include=')) options.include.push(arg.slice(10));
    else if (arg.startsWith('--min=')) options.min = Number(arg.slice(6));
    else if (arg.startsWith('--json=')) options.json = arg.slice(7);
    else options.dirs.push(arg);
  }
  return options;
}

/** Turns a script URL into a readable key, or null when it is not project code. */
function normalise(url, include) {
  if (!url) return null;
  let name = url;
  let fromBrowser = false;
  if (url.startsWith('file://')) name = fileURLToPath(url);
  else if (/^https?:\/\//.test(url)) { name = new URL(url).pathname; fromBrowser = true; }
  if (/node_modules|node:|\/@vite\/|\/@react-refresh|\/@fs\//.test(name) || name.includes('\0')) return null;
  const relative = (!fromBrowser && path.isAbsolute(name) ? path.relative(process.cwd(), name) : name.replace(/^\//, ''))
    .split(path.sep).join('/'); // forward slashes first, so --include=src/ also matches on Windows
  if (include.length && !include.some((part) => relative.includes(part))) return null;
  return relative;
}

/** Merges all dumps into Map<file, Map<functionKey, covered>>. */
function collect(dirs, include) {
  const files = new Map();
  let dumps = 0;
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!/^coverage.*\.json$/.test(name)) continue;
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      dumps += 1;
      for (const script of parsed.result || []) {
        const file = normalise(script.url, include);
        if (!file) continue;
        const functions = files.get(file) || new Map();
        files.set(file, functions);
        for (const fn of script.functions || []) {
          // The outermost "function" of a script is the module wrapper, not a function the developers wrote.
          if (fn.functionName === '' && fn.ranges[0].startOffset === 0) continue;
          const key = `${fn.functionName}@${fn.ranges[0].startOffset}`;
          const covered = fn.ranges[0].count > 0;
          functions.set(key, Boolean(functions.get(key)) || covered);
        }
      }
    }
  }
  return { files, dumps };
}

function summarise(files) {
  const rows = [...files.entries()]
    .map(([file, functions]) => ({ file, total: functions.size, covered: [...functions.values()].filter(Boolean).length }))
    .filter((row) => row.total > 0)
    .sort((a, b) => a.file.localeCompare(b.file));
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  const covered = rows.reduce((sum, row) => sum + row.covered, 0);
  return { rows, total, covered, percent: total ? Math.round((covered / total) * 1000) / 10 : 0 };
}

function main(argv) {
  const options = parseArgs(argv);
  if (!options.dirs.length) {
    console.error('Usage: node scripts/coverage-report.js <dir> [...] [--include=src/] [--min=80] [--json=out.json]');
    return 2;
  }
  const { files, dumps } = collect(options.dirs, options.include);
  const report = summarise(files);
  if (!dumps) {
    console.error(`No coverage-*.json files found in: ${options.dirs.join(', ')}`);
    return 2;
  }
  const width = Math.max(10, ...report.rows.map((row) => row.file.length));
  console.log(`${'file'.padEnd(width)}  funcs  covered      %`);
  for (const row of report.rows) {
    console.log(`${row.file.padEnd(width)}  ${String(row.total).padStart(5)}  ${String(row.covered).padStart(7)}  ${(Math.round((row.covered / row.total) * 1000) / 10).toFixed(1).padStart(5)}`);
  }
  console.log(`\n${dumps} dump(s), ${report.rows.length} file(s): ${report.covered}/${report.total} functions = ${report.percent}%`);
  if (options.json) fs.writeFileSync(options.json, JSON.stringify(report, null, 2));
  if (options.min != null && report.percent < options.min) {
    console.error(`Function coverage ${report.percent}% is below the required ${options.min}%.`);
    return 1;
  }
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { parseArgs, normalise, collect, summarise, main };