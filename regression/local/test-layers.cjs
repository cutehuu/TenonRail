'use strict';
/* 完美 3 刀 3-5：测试分层清单文件化——清单 regression/manifests/test-layers.json 与盘上对账，漂移即红 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const T = require('../../scripts/tenonrail-test-layers.cjs');

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const root = repoRoot();
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  const checkerSrc = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-test-layers.cjs'), 'utf8');
  const reg = fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8');
  const invSrc = fs.readFileSync(path.join(root, T.INVENTORY), 'utf8');
  const inv = JSON.parse(invSrc);

  pass('S1 清单声明 ≥4 层（单元/集成/锁/端到端）', Array.isArray(inv.layers) && inv.layers.length >= 4);
  pass('S1 每层都有 id/name/runner/dir', inv.layers.every(function (l) {
    return l && l.id && l.name && l.runner && l.dir;
  }));

  const out = T.plan();
  pass('S2 清单与盘上一致（文件数/注册件真实存在）', out.ok);
  if (!out.ok) out.errors.forEach(function (e) { lines.push('[INFO] ' + e); });
  lines.push('[INFO] 盘上实测 unit=' + out.actual.unit + ' integration=' + out.actual.integration +
    ' locks=' + out.actual.locks + ' emu=' + out.actual['e2e-emu'] + ' remote=' + out.actual['e2e-remote']);

  pass('S3 本套件已注册进 run.cjs', reg.indexOf("require('./local/test-layers.cjs')") >= 0);

  /* 负向夹具：判据必须对坏输入报红，不许空转 */
  const exists = function () { return true; };
  const actual = T.collect();
  const bad1 = JSON.parse(JSON.stringify(inv));
  bad1.layers.filter(function (l) { return l.id === 'unit'; })[0].files = 999;
  pass('N1 层内文件数与盘上不符必红', T.check(bad1, actual, exists).length > 0);
  const bad2 = { layers: inv.layers.slice(0, 3) };
  pass('N2 层数不足 4 层必红', T.check(bad2, actual, exists).length > 0);
  const fake = 'regression/local/不存在的套件.cjs';
  const bad3 = Object.assign({}, actual, { registeredPaths: [fake] });
  pass('N3 注册件在盘上缺席必红', T.check(inv, bad3, function (p) { return p !== fake; }).length > 0);
  pass('N4 层目录不存在必红', T.check(inv, actual, function () { return false; }).length > 0);

  /* 反锁：检查器只读；读清单失败不得判绿 */
  pass('!/ 检查器不得写盘 fs.writeFile', !/fs\.writeFile(?:Sync)?\s*\(/.test(checkerSrc));
  pass('!/ 读清单失败不得静默退出 0', !/catch\s*\([\s\S]{0,200}process\.exit\(0\)/.test(checkerSrc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/test-layers', run: run };
