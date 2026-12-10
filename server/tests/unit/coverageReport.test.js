/** Unit tests for scripts/coverage-report.js, the tool that merges server and browser V8 coverage dumps. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const report = require('../../scripts/coverage-report');

const fn = (functionName, startOffset, count) => ({ functionName, ranges: [{ startOffset, endOffset: startOffset + 10, count }], isBlockCoverage: true });
const dump = (dir, name, result) => fs.writeFileSync(path.join(dir, name), JSON.stringify({ result }));

test('parseArgs separates directories from options', () => {
  assert.deepEqual(report.parseArgs(['a', 'b', '--include=src/', '--min=80', '--json=o.json']), { dirs: ['a', 'b'], include: ['src/'], min: 80, json: 'o.json' });
});
test('normalise: keeps project files from disk and from the browser, drops libraries, Vite internals and Node internals', () => {
  assert.equal(report.normalise('http://localhost:5174/src/pages/Home.jsx', ['src/']), 'src/pages/Home.jsx');
  assert.equal(report.normalise(pathToFileURL(path.join(process.cwd(), 'src', 'app.js')).href, ['src/']), 'src/app.js');
  assert.equal(report.normalise('http://localhost:5174/node_modules/.vite/deps/react.js', []), null);
  assert.equal(report.normalise('http://localhost:5174/@vite/client', []), null);
  assert.equal(report.normalise('node:internal/timers', []), null);
  assert.equal(report.normalise('', []), null);
  assert.equal(report.normalise('http://localhost:5174/other/file.js', ['src/']), null, 'outside --include');
});
test('collect merges runs: a function is covered when ANY run executed it, and the module wrapper is not counted', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-'));
  const url = 'http://localhost:5174/src/a.js';
  dump(dir, 'coverage-1.json', [{ url, functions: [fn('', 0, 1), fn('one', 10, 1), fn('two', 30, 0)] }]);
  dump(dir, 'coverage-2.json', [{ url, functions: [fn('', 0, 1), fn('one', 10, 0), fn('two', 30, 4)] }, { url: 'http://x/node_modules/lib.js', functions: [fn('lib', 5, 1)] }]);
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignored');
  const { files, dumps } = report.collect([dir], ['src/']);
  assert.equal(dumps, 2);
  assert.deepEqual([...files.keys()], ['src/a.js']);
  assert.deepEqual([...files.get('src/a.js').values()], [true, true]);
  fs.rmSync(dir, { recursive: true });
});
test('collect: a missing directory is skipped rather than fatal', () => {
  assert.equal(report.collect([path.join(os.tmpdir(), 'does-not-exist-xyz')], []).dumps, 0);
});
test('summarise: totals per file and overall, files without functions are left out', () => {
  const files = new Map([
    ['src/a.js', new Map([['f@1', true], ['g@2', false]])],
    ['src/b.js', new Map([['h@1', true]])],
    ['src/empty.js', new Map()],
  ]);
  const summary = report.summarise(files);
  assert.deepEqual(summary.rows.map((row) => [row.file, row.total, row.covered]), [['src/a.js', 2, 1], ['src/b.js', 1, 1]]);
  assert.equal(summary.percent, 66.7);
  assert.equal(report.summarise(new Map()).percent, 0);
});
test('main: exit code 2 without input or dumps, 1 below --min, 0 at or above it', () => {
  const log = console.log; const error = console.error;
  console.log = () => {}; console.error = () => {};
  try {
    assert.equal(report.main([]), 2);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cov-'));
    assert.equal(report.main([dir]), 2, 'no dumps');
    dump(dir, 'coverage-1.json', [{ url: 'http://h/src/a.js', functions: [fn('a', 5, 1), fn('b', 20, 0)] }]);
    assert.equal(report.main([dir, '--include=src/', '--min=80']), 1);
    assert.equal(report.main([dir, '--include=src/', '--min=50']), 0);
    fs.rmSync(dir, { recursive: true });
  } finally { console.log = log; console.error = error; }
});