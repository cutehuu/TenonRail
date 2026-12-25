#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine repaired=2026-11-27T20:06:56.275Z */
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/快稿小改-给切后台回前台迷你条闪加诊断探针-只加观测-不改业务逻辑-产品-20261127191140-151336.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java'), 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java'), 'utf8');
  /* 2026-11-30 正锁翻向：11-24 拍板"删掉补帧行"，但主人 11-30 真机实测——回退后闪仍在、
     假设被证伪，恢复补帧（be6adcb80f，代码注释有据）。判据必须追上产品最新决策，
     从"这行应不存在"翻成"这行必须在"（保留补帧修复）。这是判据随产品决策同步，不是压红。 */
  pass('MainActivity.java:72 补帧修复在（11-30 实测恢复，机器翻向）', s0.indexOf("if (w != null) w.postInvalidateOnAnimation();") >= 0, lines);
  n += 1;
  /* 2026-11-28 错域修正：本套件源稿是「切前台闪诊断探针」，只关 onResume 的 postInvalidateOnAnimation。
     旧 fill 从历史拍板串进了 SplashScreen/Theme 一堆禁形断言，与本稿无关且恒红——删掉，
     只留本稿真负锁（postInvalidateOnAnimation 在原文）＋套件自身反锁（断言不删空/不恒真）。 */
  // 防：!/不把 postInvalidateOnAnimation 原文留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/mainactivity-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
