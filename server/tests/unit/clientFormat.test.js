const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// The client's pure helpers are plain ES modules, so the server's test runner can load them directly.
const FILE = path.resolve(__dirname, '../../../client/src/utils/format.js');
const skip = fs.existsSync(FILE) ? false : 'client folder not present next to server/';
const load = () => import(pathToFileURL(FILE).href);

test('csvCell neutralises spreadsheet formulas typed into a name or answer', { skip }, async () => {
  const { csvCell } = await load();
  for (const evil of ['=HYPERLINK("http://x","click")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd', '\rcmd']) {
    assert.ok(csvCell(evil).replace(/^"/, '').startsWith("'"), `${JSON.stringify(evil)} must start with an apostrophe`);
  }
});

test('csvCell leaves ordinary text, numbers (even negative ones) and blanks alone', { skip }, async () => {
  const { csvCell } = await load();
  assert.equal(csvCell('Rina Rahman'), 'Rina Rahman');
  assert.equal(csvCell(42), '42');
  assert.equal(csvCell(-3.5), '-3.5', 'a real negative number is not a formula');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
  assert.equal(csvCell(0), '0');
});

test('csvCell quotes cells containing commas, quotes or line breaks, and doubles inner quotes', { skip }, async () => {
  const { csvCell } = await load();
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
});

test('csvCell writes dates as ISO text', { skip }, async () => {
  const { csvCell } = await load();
  assert.equal(csvCell(new Date('2026-03-05T10:00:00.000Z')), '2026-03-05T10:00:00.000Z');
});

test('parseCsv reads quoted commas, doubled quotes, CRLF and LF, and ignores blank lines', { skip }, async () => {
  const { parseCsv } = await load();
  assert.deepEqual(parseCsv('name,email\r\n"Rahman, Rina",r@x.test\n\n"say ""hi""",b@x.test\n'), [
    ['name', 'email'], ['Rahman, Rina', 'r@x.test'], ['say "hi"', 'b@x.test'],
  ]);
});

test('parseCsv drops a leading byte-order mark (Excel adds one) and keeps newlines inside quotes', { skip }, async () => {
  const { parseCsv } = await load();
  assert.deepEqual(parseCsv('\uFEFFa,b\n"x\ny",z'), [['a', 'b'], ['x\ny', 'z']]);
});

test('parseCsv copes with no trailing newline, empty cells, and an empty file', { skip }, async () => {
  const { parseCsv } = await load();
  assert.deepEqual(parseCsv('a,,c'), [['a', '', 'c']]);
  assert.deepEqual(parseCsv(''), []);
  assert.deepEqual(parseCsv('\n\n  \n'), []);
});

test('what csvCell writes, parseCsv reads back (round trip), apart from the deliberate formula apostrophe', { skip }, async () => {
  const { csvCell, parseCsv } = await load();
  const rows = [['Name', 'Note'], ['Rahman, Rina', 'said "hello"'], ['Multi', 'two\nlines'], ['Plain', '']];
  const text = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  assert.deepEqual(parseCsv(text), rows);
  assert.deepEqual(parseCsv(['=1+1', 'ok'].map(csvCell).join(',')), [["'=1+1", 'ok']]);
});

test('date helpers: shiftDate moves across month and year ends without timezone drift', { skip }, async () => {
  const { shiftDate } = await load();
  assert.equal(shiftDate('2026-03-31', 1), '2026-04-01');
  assert.equal(shiftDate('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDate('2026-01-01', -1), '2025-12-31');
  assert.equal(shiftDate('2028-02-28', 1), '2028-02-29', 'leap day');
});

test('formatSize prints human-readable sizes', { skip }, async () => {
  const { formatSize } = await load();
  assert.match(formatSize(512), /512/);
  assert.match(formatSize(2048), /2(\.0)? ?KB/i);
  assert.match(formatSize(5 * 1024 * 1024), /5(\.0)? ?MB/i);
});
