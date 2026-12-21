#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DB = 'regression/manifests/dep-vuln-db.json';
const ROT = 'regression/manifests/credential-rotation.json';
const XSS = 'regression/manifests/security-scan-baseline.json';
function judge(f) {
  const out = [];
  if (!f || !f.dbOk) out.push('vuln-db-missing');
  if (f && f.dbExpired) out.push('vuln-db-stale');
  if (f && f.hits && f.hits.length) out.push('vuln-hit');
  if (f && f.rotationMissing) out.push('rotation-missing');
  if (f && f.rotationLeak) out.push('rotation-secret-leak');
  if (f && f.rotationDue) out.push('rotation-due');
  if (f && f.xssBaselineMissing) out.push('xss-baseline-missing');
  return out;
}
function readJson(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return null;
  try { return JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) { return null; }
}
function packageRows() {
  const pkg = readJson('mobile/package.json') || {};
  const lock = readJson('mobile/package-lock.json') || {};
  const root = (lock.packages && lock.packages['']) || {};
  const out = [];
  Object.keys(pkg.dependencies || {}).forEach(function (n) {
    out.push({ name: n, version: String((root.dependencies || {})[n] || '') });
  });
  const third = readJson('regression/manifests/third-party-baseline.json') || {};
  Object.keys(third.files || {}).forEach(function (p) {
    const row = third.files[p] || {};
    out.push({ name: String(row.name || ''), version: String(row.version || '') });
  });
  return out;
}
function scanHits(db, deps) {
  const entries = (db && db.entries) || [];
  return entries.filter(function (e) {
    return deps.some(function (d) {
      return d.name === e.package && (e.versions || []).map(String).indexOf(d.version) >= 0;
    });
  });
}
function secretLike(v) {
  const s = String(v || '');
  return s.length >= 24 && /^[A-Za-z0-9+/=_-]+$/.test(s) && !/^\d{4}-\d{2}-\d{2}/.test(s);
}
function facts() {
  const db = readJson(DB);
  const rot = readJson(ROT);
  const xss = readJson(XSS);
  const deps = packageRows();
  const rows = (rot && rot.rows) || [];
  const dbExpired = !!(db && db.expires && Date.parse(db.expires) < Date.now());
  return {
    dbOk: !!(db && Array.isArray(db.entries)),
    dbExpired: dbExpired,
    hits: scanHits(db, deps),
    rotationMissing: !Array.isArray(rows) || rows.length === 0,
    rotationLeak: rows.some(function (r) { return secretLike(r && r.rotated) || secretLike(r && r.evidence); }),
    rotationDue: rows.some(function (r) { return r && r.status === 'done' && !String(r.rotated || '').trim(); }),
    xssBaselineMissing: !xss || Object.keys(xss).length === 0,
  };
}
function main() {
  const f = facts();
  const fails = judge(f);
  if (fails.length) { fails.forEach(function (x) { console.error('[FAIL] ' + x); }); process.exit(1); }
  console.log('[OK] supply-scan: hits=' + f.hits.length + ' rotation=pending-panel xss-baseline=ok');
}
if (require.main === module) main();
module.exports = { judge: judge, facts: facts };
