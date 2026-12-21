#!/usr/bin/env node
'use strict';
/* 线上合成监控：只读请求 version/manifest/失败体，真红落 known-red；不空跑。 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const { SITE_ENTRY_FILES } = require('./lib/tenonrail-product-surface.cjs');
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE = 'regression/emu/evidence/synthetic-2026-10-31.json';
const BASE = 'regression/domains/synthetic-baseline.json';
/* 2026-12-08 拆耦合：站点根读 registry（server.host），缺键就炸，不再写死域名。 */
const SITE = 'https://' + require('./lib/tenonrail-project-config.cjs').get(undefined, 'server.host') + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase');
const VERSION = SITE + '/version_sample-project.php';
const MANIFEST = SITE + '/app/mobile/native/manifest.json';
const FAIL = SITE + '/api/get-unread-messages.php';
function readJson(rel) { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
function readText(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function get(url, timeout) {
  return new Promise(function (resolve) {
    const req = https.get(url, { timeout: timeout || 8000, headers: { 'User-Agent': 'tenonrail-synthetic/1' } }, function (res) {
      let b = '';
      res.on('data', function (d) { b += d; });
      res.on('end', function () { resolve({ status: res.statusCode || 0, body: b }); });
    });
    req.on('timeout', function () { req.destroy(); resolve({ status: 0, error: 'timeout' }); });
    req.on('error', function (e) { resolve({ status: 0, error: String(e && e.message || e) }); });
  });
}
function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
function deploymentIncludesVersion(deploy, siteEntries = SITE_ENTRY_FILES) {
  return siteEntries.includes('version_sample-project.php')
    && deploy.includes("...require('./lib/tenonrail-product-surface.cjs').SITE_ENTRY_FILES");
}
async function collect() {
  const checks = [];
  const v = await get(VERSION); const vj = parse(v.body);
  checks.push({ check: 'version-status', ok: v.status === 200, detail: String(v.status) });
  checks.push({ check: 'version-shape', ok: !!(vj && vj.success === true && vj.version_name && vj.version_code), detail: vj ? vj.version_name + '/' + vj.version_code : '' });
  const m = await get(MANIFEST); const mj = parse(m.body);
  checks.push({ check: 'manifest-status', ok: m.status === 200, detail: String(m.status) });
  checks.push({ check: 'manifest-shape', ok: !!(mj && mj.revision), detail: mj ? String(mj.revision) : '' });
  checks.push({ check: 'revision-match', ok: !!(vj && mj && vj.ota_revision === mj.revision), detail: (vj && vj.ota_revision) + '/' + (mj && mj.revision) });
  checks.push({ check: 'release-version', ok: !!(vj && vj.version_name === '2.0.5' && vj.version_code === 684), detail: vj ? vj.version_name + '/' + vj.version_code : '' });
  const f = await get(FAIL); const fj = parse(f.body);
  checks.push({ check: 'failure-shape', ok: !!(f.status >= 400 && fj && fj.success === false), detail: f.status + '/' + (fj && fj.success) });
  const deploy = readText('scripts/deploy-native-app-server.cjs');
  const failBody = readText('api/get-unread-messages.php');
  checks.push({ check: 'version-anchor', ok: deploymentIncludesVersion(deploy), detail: 'deploy-native-app-server.cjs + SITE_ENTRY_FILES' });
  checks.push({ check: 'failure-anchor', ok: failBody.indexOf('tenonrail_api_error') >= 0, detail: 'api/get-unread-messages.php' });
  return checks;
}
function baselineOf(checks) {
  return checks.filter(function (c) { return !c.ok; }).map(function (c) {
    return { check: c.check, evidence: String(c.detail || ''), expires: '2026-12-31' };
  });
}
async function main() {
  if (process.argv.indexOf('--run') >= 0) {
    const checks = await collect();
    fs.mkdirSync(path.dirname(path.join(ROOT, EVIDENCE)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, EVIDENCE), JSON.stringify({ version: 1, at: new Date().toISOString(), checks: checks }, null, 2) + '\n');
    console.log('[run] checks=' + checks.length + ' red=' + baselineOf(checks).length);
    return;
  }
  const ev = readJson(EVIDENCE);
  const checks = (ev && ev.checks) || [];
  const reds = checks.filter(function (c) { return !c.ok; });
  if (process.argv.indexOf('--write') >= 0) {
    fs.mkdirSync(path.dirname(path.join(ROOT, BASE)), { recursive: true });
    const out = { version: 1, 'known-red': baselineOf(checks) };
    fs.writeFileSync(path.join(ROOT, BASE), JSON.stringify(out, null, 2) + '\n');
    console.log('[write] known-red=' + out['known-red'].length);
    return;
  }
  const base = readJson(BASE);
  const known = (base && base['known-red']) || [];
  const fresh = reds.filter(function (r) { return !known.some(function (b) { return b && b.check === r.check; }); });
  checks.forEach(function (c) { console.log('[' + (c.ok ? 'OK' : 'RED') + '] ' + c.check + ' ' + String(c.detail || '')); });
  console.log('[synthetic] checks=' + checks.length + ' reds=' + reds.length + ' known=' + known.length + ' fresh=' + fresh.length);
  if (fresh.length) process.exit(1);
}
if (require.main === module) main();
module.exports = { collect, baselineOf, deploymentIncludesVersion };
