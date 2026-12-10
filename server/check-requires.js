#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const SCAN_DIRS = ['src', 'prisma'];

function listJsFiles(dir) {
  let results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      results = results.concat(listJsFiles(full));
    } else if (entry.isFile() && full.endsWith('.js')) {
      results.push(full);
    }
  }
  return results;
}

function resolveRequire(fromFile, reqPath) {
  const base = path.resolve(path.dirname(fromFile), reqPath);
  const candidates = [base, `${base}.js`, path.join(base, 'index.js')];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

const files = SCAN_DIRS.flatMap(listJsFiles);
const requireRe = /require\(['"](\.{1,2}\/[^'"]+)['"]\)/g;
const missing = [];
const empty = [];
const seen = new Set();

for (const file of files) {
  const content = fs.readFileSync(file, 'utf8');
  let match;
  while ((match = requireRe.exec(content))) {
    const reqPath = match[1];
    const key = `${file} -> ${reqPath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const resolved = resolveRequire(file, reqPath);
    if (!resolved) {
      missing.push(`MISSING  ${path.relative(ROOT, file)}  requires  '${reqPath}'  (no file found)`);
    } else if (fs.statSync(resolved).size === 0) {
      empty.push(`EMPTY    ${path.relative(ROOT, file)}  requires  '${reqPath}'  ->  ${path.relative(ROOT, resolved)}`);
    }
  }
}

console.log(`Scanned ${files.length} files.\n`);
if (missing.length) {
  console.log('--- MISSING (require() points to a file that does not exist at all) ---');
  missing.forEach((l) => console.log(l));
} else {
  console.log('No missing requires.');
}
console.log('');
if (empty.length) {
  console.log('--- EMPTY (the file exists but is 0 bytes - a placeholder) ---');
  empty.forEach((l) => console.log(l));
} else {
  console.log('No empty required files.');
}
