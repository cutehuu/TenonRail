'use strict';
/* 防：!/vuln-hit/；防：!/rotation-secret-leak/；防：!/pending-panel/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const tool = require('../../scripts/tenonrail-supply-scan.cjs');
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function good() { return { dbOk: true, dbExpired: false, hits: [], rotationMissing: false, rotationLeak: false, rotationDue: false, xssBaselineMissing: false }; }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  pass('U1 快照缺失红', tool.judge(Object.assign(good(), { dbOk: false })).indexOf('vuln-db-missing') >= 0);
  pass('U2 快照过期红', tool.judge(Object.assign(good(), { dbExpired: true })).indexOf('vuln-db-stale') >= 0);
  pass('U3 漏洞命中红', tool.judge(Object.assign(good(), { hits: [{ id: 'ADV-1' }] })).indexOf('vuln-hit') >= 0);
  pass('U4 轮换表缺失红', tool.judge(Object.assign(good(), { rotationMissing: true })).indexOf('rotation-missing') >= 0);
  pass('U5 凭据值入库红', tool.judge(Object.assign(good(), { rotationLeak: true })).indexOf('rotation-secret-leak') >= 0);
  pass('U6 done 无日期红', tool.judge(Object.assign(good(), { rotationDue: true })).indexOf('rotation-due') >= 0);
  pass('U7 XSS 基线缺失红', tool.judge(Object.assign(good(), { xssBaselineMissing: true })).indexOf('xss-baseline-missing') >= 0);
  pass('U8 好夹具全绿', tool.judge(good()).length === 0);
  pass('U9 套件已注册', read('regression/run.cjs').indexOf("require('./local/supply-scan.cjs'),") >= 0);
  const rotText = read('regression/manifests/credential-rotation.json');
  pass('U10 轮换表 pending-panel', rotText.indexOf('pending-panel') >= 0 && rotText.indexOf('secret') < 0);
  pass('L2 禁凭据样值入轮换表', !/"rotated"\s*:\s*"[A-Za-z0-9+/=_-]{24,}"/.test(rotText) && !/sk_live_|AKID|LTAI/.test(rotText));
  const dbText = read('regression/manifests/dep-vuln-db.json');
  pass('L2 禁漏洞库里写凭据', !/"(?:password|secret|token)"\s*:/i.test(dbText));
  const real = tool.facts();
  pass('L3 现网清单真数据全绿', real.dbOk === true && real.dbExpired === false && real.hits.length === 0 && real.rotationMissing === false && real.rotationLeak === false && real.rotationDue === false && real.xssBaselineMissing === false);
  pass('L3 扫描器读到真依赖', (require('fs').existsSync(path.join(repoRoot(), 'mobile/package.json'))) && typeof tool.facts === 'function');
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/supply-scan', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
