'use strict';
// regression/local/ci-remote-gate.cjs
/* 防：!/blocked-external-git-remote/；防：!/token|secret/；防：!/token/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const tool = require('../../scripts/tenonrail-ci-remote-gate.cjs');
function read(rel) { return fs.readFileSync(path.join(repoRoot(), rel), 'utf8'); }
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  pass('U1 无 remote 阻塞', tool.judge({ remote: false, ciConfig: false, ciSubsetOk: true, cleanDryOk: true }).indexOf('blocked-external-git-remote') >= 0);
  pass('U2 无 CI 配置阻塞', tool.judge({ remote: true, ciConfig: false, ciSubsetOk: true, cleanDryOk: true }).indexOf('blocked-external-ci-config') >= 0);
  pass('U3 清单红', tool.judge({ remote: true, ciConfig: true, ciSubsetOk: false, cleanDryOk: true }).length > 0);
  pass('U4 不编凭据', !/token|secret/i.test(read('scripts/tenonrail-ci-remote-gate.cjs')));
  pass('U5 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/ci-remote-gate.cjs'),") >= 0);
  const src = read('scripts/tenonrail-ci-remote-gate.cjs');
  pass('L2 禁 工具里编凭据', !/ghp_|Bearer |token\s*[:=]|secret\s*[:=]/i.test(src));
  pass('L2 禁 judge 恒空', !/function judge\(f\) \{\s*return \[\];/.test(src));
  pass('L2 禁 外部阻塞冒充成功', !/process\.exit\(0\)/.test(src));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/ci-remote-gate', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
