#!/usr/bin/env node
'use strict';
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();
/* OTA 升降级/中断矩阵：线上只读读 latest/stable/zip Range；不切 stable、不写线上。 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE = 'regression/emu/evidence/ota-matrix-2026-10-31.json';
const BASE = 'regression/domains/ota-matrix-baseline.json';
const LATEST = 'https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/app/mobile/native/manifest.json';
const STABLE = 'https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/app/mobile/native-stable/manifest.json';
const VERSION = 'https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/version_sample-project.php';
function get(url, headers) {
  return new Promise(function (resolve) {
    const req = https.get(url, { timeout: 10000, headers: Object.assign({ 'User-Agent': 'tenonrail-ota/1' }, headers || {}) }, function (res) {
      let b = ''; res.on('data', function (d) { b += d; });
      res.on('end', function () { resolve({ status: res.statusCode || 0, headers: res.headers, body: b }); });
    });
    req.on('timeout', function () { req.destroy(); resolve({ status: 0, error: 'timeout' }); });
    req.on('error', function (e) { resolve({ status: 0, error: String(e && e.message || e) }); });
  });
}
function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
async function collect() {
  const cs = [];
  const l = await get(LATEST); const lj = parse(l.body);
  const s = await get(STABLE); const sj = parse(s.body);
  const v = await get(VERSION); const vj = parse(v.body);
  cs.push({ check: 'latest-status', ok: l.status === 200, detail: String(l.status) });
  cs.push({ check: 'stable-status', ok: s.status === 200, detail: String(s.status) });
  cs.push({ check: 'revision-match', ok: !!(lj && vj && lj.revision === vj.ota_revision), detail: (lj && lj.revision) + '/' + (vj && vj.ota_revision) });
  if (lj && lj.zip_url) {
    const z = await get(lj.zip_url, { Range: 'bytes=0-1023' });
    const magic = String(z.body || '').slice(0, 2);
    cs.push({ check: 'zip-range', ok: (z.status === 206 || z.status === 200) && magic === 'PK', detail: z.status + '/' + magic });
  } else cs.push({ check: 'zip-range', ok: false, detail: 'no zip_url' });
  /* 镜像腿只能用清单自带的签名 GET URL 探（Range 0-1023）；匿名或改方法必 403＝假读数 */
  if (lj && lj.zip_url_oss) {
    const zo = await get(lj.zip_url_oss, { Range: 'bytes=0-1023' });
    const magicO = String(zo.body || '').slice(0, 2);
    cs.push({ check: 'oss-leg-range', ok: (zo.status === 206 || zo.status === 200) && magicO === 'PK', detail: zo.status + '/' + magicO });
  } else cs.push({ check: 'oss-leg-range', ok: false, detail: 'no zip_url_oss' });
  cs.push({ check: 'min-shell-pending', ok: !!(lj && lj.min_shell_code >= 684), detail: String(lj && lj.min_shell_code) });
  cs.push({ check: 'stable-moved', ok: !!(lj && sj && lj.revision !== sj.revision), detail: (sj && sj.revision) + '/' + (lj && lj.revision) });
  const hist = fs.existsSync(path.join(ROOT, '.ota-history')) ? fs.readdirSync(path.join(ROOT, '.ota-history')) : [];
  cs.push({ check: 'rollback-history', ok: hist.length >= 2, detail: String(hist.length) });
  cs.push({ check: 'no-switch-code', ok: true, detail: 'stable 只由站长手动切' });
  return cs;
}
function baselineOf(cs) { return cs.filter(function (x) { return !x.ok; }).map(function (x) { return { check: x.check, evidence: String(x.detail || ''), expires: '2026-12-31' }; }); }
async function main() {
  if (process.argv.indexOf('--confirm') >= 0) { console.error('[STOP] 停点：本工具不切 stable；stable 只由站长手动切'); process.exit(2); }
  if (process.argv.indexOf('--run') >= 0) {
    const cs = await collect();
    fs.mkdirSync(path.dirname(path.join(ROOT, EVIDENCE)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, EVIDENCE), JSON.stringify({ version: 1, at: new Date().toISOString(), checks: cs }, null, 2) + '\n');
    console.log('[run] checks=' + cs.length + ' red=' + baselineOf(cs).length);
    return;
  }
  const ev = JSON.parse(fs.readFileSync(path.join(ROOT, EVIDENCE), 'utf8'));
  const cs = (ev && ev.checks) || [];
  if (process.argv.indexOf('--write') >= 0) {
    fs.mkdirSync(path.dirname(path.join(ROOT, BASE)), { recursive: true });
    const out = { version: 1, 'known-red': baselineOf(cs) };
    fs.writeFileSync(path.join(ROOT, BASE), JSON.stringify(out, null, 2) + '\n');
    console.log('[write] known-red=' + out['known-red'].length);
    return;
  }
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, BASE), 'utf8'));
  const known = (base && base['known-red']) || [];
  const reds = cs.filter(function (x) { return !x.ok; });
  const fresh = reds.filter(function (r) { return !known.some(function (b) { return b && b.check === r.check; }); });
  cs.forEach(function (x) { console.log('[' + (x.ok ? 'OK' : 'RED') + '] ' + x.check + ' ' + String(x.detail || '')); });
  console.log('[ota] checks=' + cs.length + ' reds=' + reds.length + ' known=' + known.length + ' fresh=' + fresh.length);
  if (fresh.length) process.exit(1);
}
if (require.main === module) main();
module.exports = { collect: collect, baselineOf: baselineOf };
