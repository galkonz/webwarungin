import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');

function existsExactCase(baseDir, relPath) {
  const clean = relPath.replace(/^\.\//, '').split('?')[0].split('#')[0];
  if (!clean) return true;
  const parts = clean.split('/').filter(Boolean);
  let cur = path.resolve(baseDir);
  for (const part of parts) {
    if (part === '.') continue;
    if (part === '..') {
      cur = path.dirname(cur);
      continue;
    }
    if (!fs.existsSync(cur)) return false;
    const entries = fs.readdirSync(cur);
    if (!entries.includes(part)) return false;
    cur = path.join(cur, part);
  }
  return true;
}

const errors = [];

// 1. Wajib ada untuk GitHub Pages
for (const reqFile of [
  'index.html',
  '404.html',
  '.nojekyll',
  'public/index.html',
  'public/404.html',
  'public/.nojekyll',
  '.github/workflows/deploy-pages.yml',
]) {
  if (!existsExactCase(ROOT, reqFile)) errors.push(`Missing required file: ${reqFile}`);
}

// 2. Cek public/index.html
const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
  const u = m[1];
  if (u.startsWith('http://') || u.startsWith('https://') || u.startsWith('data:')) continue;
  if (u.startsWith('/')) errors.push(`public/index.html uses root-absolute path: ${u}`);
  else if (!existsExactCase(PUBLIC, u)) errors.push(`public/index.html missing/case mismatch: ${u}`);
}

// 3. Cek public/manifest.webmanifest
const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'manifest.webmanifest'), 'utf8'));
for (const [k, v] of [['start_url', manifest.start_url], ['scope', manifest.scope]]) {
  if (String(v).startsWith('/')) errors.push(`manifest ${k} uses root-absolute path: ${v}`);
}
for (const ic of manifest.icons) {
  if (ic.src.startsWith('/')) errors.push(`manifest icon uses root-absolute path: ${ic.src}`);
  else if (!existsExactCase(PUBLIC, ic.src)) errors.push(`manifest icon missing/case mismatch: ${ic.src}`);
}

// 4. Cek public/sw.js APP_SHELL
const sw = fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8');
const shellMatch = sw.match(/APP_SHELL = \[([\s\S]*?)\];/);
const shellPaths = shellMatch ? [...shellMatch[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
if (shellPaths.length === 0) errors.push('APP_SHELL empty or missing in public/sw.js');
for (const p of shellPaths) {
  if (p.startsWith('/')) errors.push(`sw.js APP_SHELL uses root-absolute path: ${p}`);
  else if (!existsExactCase(PUBLIC, p)) errors.push(`sw.js APP_SHELL missing/case mismatch: ${p}`);
}

// 5. Cek semua import ES module relatif di public/js
function walkJs(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkJs(p));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
const jsFiles = walkJs(path.join(PUBLIC, 'js'));
for (const file of jsFiles) {
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
    const rel = m[1];
    if (!existsExactCase(path.dirname(file), rel)) {
      errors.push(`${path.relative(ROOT, file)} broken/case-mismatch import: ${rel}`);
    }
  }
}

// 6. Simulasi server statis GitHub Pages di subpath /-webwarungin/
const REPO_PREFIX = '/-webwarungin/';
const staticServer = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (!pathname.startsWith(REPO_PREFIX)) {
    res.statusCode = 404;
    return res.end('Outside repo prefix');
  }
  let rel = pathname.slice(REPO_PREFIX.length);
  if (!rel || rel.endsWith('/')) rel += 'index.html';
  const filePath = path.join(PUBLIC, rel);
  if (!filePath.startsWith(PUBLIC) || !existsExactCase(PUBLIC, rel) || !fs.statSync(filePath).isFile()) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(fs.readFileSync(path.join(PUBLIC, '404.html')));
  }
  res.statusCode = 200;
  res.end(fs.readFileSync(filePath));
});

await new Promise((resolve) => staticServer.listen(0, '127.0.0.1', resolve));
const port = staticServer.address().port;
const base = `http://127.0.0.1:${port}${REPO_PREFIX}`;

let checkedHttp = 0;
try {
  for (const p of shellPaths) {
    const url = new URL(p, base).href;
    const r = await fetch(url);
    checkedHttp += 1;
    if (r.status !== 200) errors.push(`Subpath HTTP ${r.status} for ${url}`);
  }
  // Cek fallback 404.html pada deep route
  const deep = await fetch(`${base}dashboard`);
  if (deep.status !== 404) errors.push(`Expected 404 HTML fallback for deep route, got ${deep.status}`);
  const deepBody = await deep.text();
  if (!deepBody.includes('window.location.replace')) errors.push('public/404.html redirect script missing');
} finally {
  await new Promise((resolve) => staticServer.close(resolve));
}

console.log(`Checked required files, ${shellPaths.length} APP_SHELL paths, ${jsFiles.length} JS modules, and ${checkedHttp} subpath HTTP requests under ${REPO_PREFIX}.`);
if (errors.length > 0) {
  console.error('ERRORS:');
  for (const e of errors) console.error(' -', e);
  process.exit(1);
}
console.log('ALL GITHUB PAGES CHECKS PASSED!');
