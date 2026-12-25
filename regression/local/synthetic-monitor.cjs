'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/const checks = \[\];\s*\n\s*checks\.push\(\{ check: 'version-status', ok: true/；防：!/ok: true\s*\}/；防：!/http_response_code\(500\);\s*\n\s*echo/；防：!/known-red/（基线只降不升） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { deploymentIncludesVersion } = require('../../scripts/tenonrail-synthetic-monitor.cjs');
const EVIDENCE = 'regression/emu/evidence/synthetic-2026-10-31.json';
const BASE = 'regression/domains/synthetic-baseline.json';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }
function json(rel) { return JSON.parse(read(rel)); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const ev = json(EVIDENCE);
  const base = json(BASE);
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const failBody = read('api/get-unread-messages.php');
  const src = read('scripts/tenonrail-synthetic-monitor.cjs');
  const checks = (ev && ev.checks) || [];
  const by = {};
  checks.forEach(function (c) { by[c.check] = c; });
  pass('E1 真实请求证据', checks.length >= 9 && !!by['version-status'] && !!by['manifest-status'] && !!by['failure-shape']);
  pass('E2 产品/服务锚行级', deploymentIncludesVersion(deploy) && failBody.indexOf('tenonrail_api_error') >= 0);
  pass('E2 缺共享入口或缺版本接口都会红', !deploymentIncludesVersion(deploy, [])
    && !deploymentIncludesVersion('const files = [];'));
  pass('E3 版本/清单同 revision', by['revision-match'] && by['revision-match'].ok === true);
  pass('E4 失败体非 2xx+success=false', by['failure-shape'] && by['failure-shape'].ok === true);
  pass('E5 基线非空且对应真红', Array.isArray(base['known-red']) && base['known-red'].length >= 1 && base['known-red'].every(function (b) { return by[b.check] && by[b.check].ok === false; }));
  pass('L2 禁硬编码 ok:true', !/const checks = \[\];\s*\n\s*checks\.push\(\{ check: 'version-status', ok: true/.test(src) && !/ok: true\s*\}/.test(src));
  pass('L2 禁吞失败体', !/http_response_code\(500\);\s*\n\s*echo/.test(failBody));
  pass('E6 注册', read('regression/run.cjs').indexOf("require('./local/synthetic-monitor.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/synthetic-monitor', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
