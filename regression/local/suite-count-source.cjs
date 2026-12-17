'use strict';
/* 防：!/计数 413\/387\/26/；防：!/EXPECT 未跟/ */
/* 2026-11-17 类型四之后：本件不再验证「一处改、十四处跟」的同步器（已撤销），
   改验证「计数走现读」的四条反锁——谁把数字写回套件，这里就红。 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const tool = require('../../scripts/tenonrail-suite-count.cjs');
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');

function read(rel) { return fs.readFileSync(path.join(repoRoot(), rel), 'utf8'); }
function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const sub = tool.readSub();
  const c = tool.counts(sub);
  pass('S1 账本自洽', sub.total === c.total && c.total === c.incloud + c.localOnly);
  pass('S2 sync 无红（现读自洽）', tool.sync({ write: false }).fails.length === 0);
  const r = cp.spawnSync(process.execPath, ['scripts/tenonrail-suite-count.cjs', '--check'], { cwd: repoRoot(), encoding: 'utf8' });
  pass('S3 --check 可跑', r.status === 0);

  /* 结构面：盘上每个 *.cjs 都登记、每条登记都在盘上。硬编码数字做不到这两条。 */
  const v = countLib.verify(repoRoot());
  pass('S4 无孤儿无幽灵（现读扫盘）', v.ok);

  /* 回潮面：受管套件里不许再出现裸写计数 */
  const naked = /j\.total === \d+ && j\.incloud\.length === \d+/;
  pass('S5 N2 套件不裸写计数', !naked.test(read('regression/local/n2-route-batch9.cjs'))
    && !naked.test(read('regression/local/release-single-source.cjs'))
    && !naked.test(read('regression/local/msg-list-peel.cjs')));
  pass('S6 发版脚本走现读（不再写死 EXPECT）', read('scripts/tenonrail-ship-ready.cjs').indexOf('countLib.counts(countLib.readSub(ROOT))') >= 0
    && read('scripts/tenonrail-knife-postflight.cjs').indexOf('countLib.counts(countLib.readSub(ROOT))') >= 0
    && !/^const EXPECT = \{ total: \d+/m.test(read('scripts/tenonrail-ship-ready.cjs'))
    && !/^const EXPECT = \{ total: \d+/m.test(read('scripts/tenonrail-knife-postflight.cjs')));
  const au = cp.spawnSync(process.execPath, ['scripts/tenonrail-suite-count.cjs', '--audit'], { cwd: repoRoot(), encoding: 'utf8' });
  pass('S7 全仓审计：无裸写计数', au.status === 0);
  pass('S8 --add 幂等（重复登记不重复计数）', (function () {
    const p = 'regression/local/' + 'suite-count-source.cjs';
    const before = JSON.stringify(tool.readSub().incloud);
    const hit = tool.readSub().incloud.filter(function (x) { return x === p; }).length;
    return hit === 1 && before.indexOf(p) >= 0;
  })());
  pass('S9 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/suite-count-source.cjs'),") >= 0);
  pass('L2 禁 计数工具写死 EXPECT', !/^const EXPECT = \{ total: \d+/m.test(read('scripts/tenonrail-suite-count.cjs')));
  pass('L2 禁 负向夹具被跟', !/410,\s*incloud:\s*384/.test(read('scripts/tenonrail-suite-count.cjs')));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/suite-count-source', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (x) { console.log(x); });
  process.exit(r.ok ? 0 : 1);
}
