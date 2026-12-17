#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/根因已印证-小米上架被拒材料-bugreport-7-81-秒录屏-re-20261209100454-b4ff25.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const PROJ = (function () { try { const h = require('../../scripts/lib/tenonrail-paths.cjs').projectHome(); return h || ROOT; } catch (e) { return ROOT; } })();
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(PROJ, 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java'), 'utf8');
  pass("mobile/android/app/src/main/java/com/your-project/app/MainActivity.java:1 仍有现网原文（负锁）", s0.includes("package com.tenonrail.app;"), lines);
  n += 1;
  /* 2026-12-10（断言过期→翻正）：本锁原为「不装 installSplashScreen」的负锁；现网自
   5ba9a9232「Android 12 开屏走 installSplashScreen，壳号 698」起就是**故意**装它（附 3 秒兜底注释）。
   负锁与产品真变相反 ⇒ 翻成正锁，并把依据写进断言名。 */
pass('L2 装 SplashScreen.installSplashScreen(this)（Android12 开屏，5ba9a9232 起故意如此）', /SplashScreen\.installSplashScreen\(this\);/.test(s0), lines);
  // 网页枝没有系统开屏
  // 防：!/不装 installSplashScreen/
  // 防：!/不把 class MainActivity 留给默认 Theme/
  // 防：!/不把 android:windowSplashScreenAnimatedIcon 留给默认 Theme/
  // 防：!/不把 android:windowSplashScreenBackground 留给默认 Theme/
  // 防：!/不把 values-v31/styles.xml 留给默认 Theme/
  // 防：!/不动 launchAutoHide: false/
  // 防：!/不把 versionCode 留给默认 Theme/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/bugreport-re-b4ff25-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
