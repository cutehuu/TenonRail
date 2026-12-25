'use strict';
/* 防：近端闸恢复入口向暂存区或工作文件写入；防：!/versionCode/（原生改动须升号）；防：!/ci-subset/（新套件须登记） */
/**
 * 近端闸两道 + 回滚口径（2026-11-17 类型一／三）。
 *   A 原生改动未升号  —— 2026-11-16 改了两处 Java 常量却没升号，APK 与上一版同号
 *   B 新增套件未登记  —— 五个新套件没进 ci-subset，--shards 判它们「不存在」，绿灯是假的
 *   C 恢复入口拒写    —— 机器件由中控直写者按点名恢复
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('node:child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const gate = require('../../scripts/lib/tenonrail-near-gate.cjs');

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }

  /* N1 自检全绿（含五条负向：未动 gradle / 号没变 / 号降 / 未登记 / 不点名就回滚） */
  const sc = gate.selfCheck();
  pass('N1 部件自检全绿（含负向）', sc.ok);

  /* N2 真仓现状：原生件到底动没动、号到底升没升（不是看名字，是看纯函数判定） */
  pass('N2 判据认原生面（.java/.kt/gradle）',
    gate.NATIVE_RE.test('mobile/android/app/src/main/java/com/your-project/app/SdyBootEntry.java')
    && gate.NATIVE_RE.test('mobile/android/app/build.gradle')
    && gate.NATIVE_RE.test('content/js/tenonrailPlayerNative.js') === false);

  /* N3 pre-commit 真的挂上了：不是「有个文件叫 near-gate」，是执行路径里调了 judge */
  const sw = read('scripts/tenonrail-single-writer.cjs');
  /* 2026-11-20：原来锁整表达式 ng.native.fails.concat(ng.subset.fails)，一加第三道
     （assertSync.fails）就红——典型的「断言锁死字面」。改成分别核两处都在、且拼接处
     同时带着这两项，不锁整行顺序与后续参数。 */
  pass('N3 pre-commit 调了 nearGate.judge', sw.indexOf("require('./lib/tenonrail-near-gate.cjs')") >= 0
    && sw.indexOf('nearGate.judge(root)') >= 0
    /* 2026-11-25：近端闸改成「原生升号硬拦、其余四项告警」后，四项不再拼在一条 concat 里，
       判据改为：原生 fails 有打印路径 + 其余四项被收进告警集合（ng.subset 等仍被引用）。 */
    && /ng\.native\.fails/.test(sw)
    && /ng\.subset/.test(sw));
  pass('N3b 第三道（断言同步）的红也会被打印出来（否则 c.ok=false 却没人知道为什么）',
    sw.indexOf('assertSync') >= 0);

  const src = read('scripts/lib/tenonrail-near-gate.cjs');
  const root = repoRoot();
  const rel = 'regression/local/near-gate-precommit.cjs';
  const blocked = gate.restore(root,[rel]);
  pass('N4 点名恢复也须经中控，模块方法明确拒写', !blocked.ok && blocked.reason.startsWith('[BLOCKED]'));
  pass('N4b 不点名恢复明确拒写', gate.restore(root,[]).reason.startsWith('[BLOCKED]'));
  const direct = spawnSync(process.execPath,['--permission','--allow-fs-read='+root,'scripts/lib/tenonrail-near-gate.cjs','--restore',rel],
    {cwd:root,encoding:'utf8',windowsHide:true,timeout:8000});
  pass('L2 旧命令须在写入和子进程之前明确拒绝，隔离自检核验原文件与暂存不变',
    direct.status===7 && /\[BLOCKED\]/.test(direct.stderr) && sc.lines.some(line=>line.startsWith('[OK]')&&line.includes('不改工作文件和暂存索引')));
  pass('L2 禁 版本号读不到就猜默认值', !/versionCode\s*[:=]\s*0\s*[,}]/.test(src));

  /* N5 版本号解析认两种写法，读不到就 null（不许猜一个默认号）。
     2026-11-19 实证：这里原来拿真实号（698／2.0.19）当样本，`tenonrail-shell-version --apply`
     按「与当前号差 ≤2」把它一起统一成 699／2.0.20，断言就永远红了。样本号必须远离当前号。 */
  pass('N5 版本号解析', (function () {
    const a = gate.versionOf('defaultConfig {\n versionCode 601\n versionName "9.0.1"\n}');
    const b = gate.versionOf('nothing here');
    return a && a.code === 601 && a.name === '9.0.1' && b === null;
  })());

  /* N6 当前真仓：这两道闸都不误红（今天没有原生改动、没有新套件） */
  const v = gate.judge(repoRoot());
  pass('N6 真仓不误红', v.ok);

  pass('N7 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/near-gate-precommit.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/near-gate-precommit', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (x) { console.log(x); });
  process.exit(r.ok ? 0 : 1);
}
