#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine repaired=2026-11-28T05:59:08.286Z */
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修三个产品bug-迷你条多出文字列表按钮-展开动画不对-切后台回来闪-产-20261128045232-ad5484.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerSyncUi.js'), 'content/player-shell/tenonrailPlayerSyncUi.js'), 'utf8');
  pass('content/player-shell/tenonrailPlayerSyncUi.js:238 已换掉（机器翻向·2026-11-24）', s0.indexOf("try { playlistVueOn = global.localStorage.getItem('tenonrail-vue-playlist') === 'vue'; } catch (e) { /* 默认关 */ }") < 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java'), 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java'), 'utf8');
  pass('mobile/android/app/src/main/java/com/your-project/app/MainActivity.java:16 仍有现网原文（负锁）', s1.indexOf("public class MainActivity extends BridgeActivity {") >= 0, lines);
  n += 1;
  /* 2026-11-29 策略配合（同按钮案：产品策略调整、断言跟着走）：
     旧锁守"不装 installSplashScreen"（Android10 开屏主题初版），但 commit 5ba9a9232
     已翻策略为"Android 12 开屏走 installSplashScreen，API31 属性迁 values-v31，壳号 698"，
     现网 MainActivity 与 values-v31 均按新策略实现。翻锁为正：要求开屏安装调用存在且在 super.onCreate 之前。 */
  pass('L2 走 SplashScreen.installSplashScreen(this)（Android12+ 开屏正路）',
    /SplashScreen\.installSplashScreen\(this\);/.test(s1)
    && s1.indexOf('SplashScreen.installSplashScreen(this);') < s1.indexOf('super.onCreate(savedInstanceState);'), lines);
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
module.exports = { name: "local/bug-ad5484-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
