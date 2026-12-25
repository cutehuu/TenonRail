#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 开屏刀落地后正锁。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
/* 2026-11-28 修：旧版 pass 里引用了 run() 作用域的 lines ⇒ ReferenceError，
   heart-smoke 只查"跑得起来"本该抓到却因昨晚清债漏改一直藏着。
   改成套件机单点形状：pass 记结果不抛错，ok 由结果算。 */
const results = [];
function pass(name, ok) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java'), 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java'), 'utf8');
  pass('mobile/android/app/src/main/java/com/your-project/app/MainActivity.java:16 仍有现网原文（负锁）', s0.indexOf("public class MainActivity extends BridgeActivity {") >= 0);
  pass('动作 class MainActivity', s0.indexOf("class MainActivity") >= 0);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/res/values/styles.xml'), 'mobile/android/app/src/main/res/values/styles.xml'), 'utf8');
  pass('默认 styles 不留 android:windowSplashScreenAnimatedIcon', s1.indexOf('android:windowSplashScreenAnimatedIcon') < 0);
  pass('动作 windowSplashScreenAnimatedIcon 兼容属性仍在', s1.indexOf('windowSplashScreenAnimatedIcon') >= 0);
  n += 1;
  const v31p = path.join(baseFor(ROOT, 'mobile/android/app/src/main/res/values-v31/styles.xml'), 'mobile/android/app/src/main/res/values-v31/styles.xml');
  const v31 = fs.existsSync(v31p) ? fs.readFileSync(v31p, 'utf8') : '';
  pass('values-v31 有 android:windowSplashScreenAnimatedIcon', v31.indexOf('android:windowSplashScreenAnimatedIcon') >= 0);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/native/native-splash.js'), 'content/js/native/native-splash.js'), 'utf8');
  pass('content/js/native/native-splash.js:157 仍有现网原文（负锁）', s2.indexOf("function hideNativeSplash() {") >= 0);
  pass('动作 function hideNativeSplash', s2.indexOf("function hideNativeSplash") >= 0);
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/capacitor.config.ts'), 'mobile/capacitor.config.ts'), 'utf8');
  pass('mobile/capacitor.config.ts:25 仍有现网原文（负锁）', s3.indexOf("launchAutoHide: false,") >= 0, lines);
  pass('动作 launchAutoHide: false', s3.indexOf("launchAutoHide: false") >= 0);
  n += 1;
  const s4 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailHomeChromeReady.js'), 'content/js/tenonrailHomeChromeReady.js'), 'utf8');
  pass('content/js/tenonrailHomeChromeReady.js:43 仍有现网原文（负锁）', s4.indexOf("function shellReady(shell) {") >= 0);
  pass('动作 function shellReady', s4.indexOf("function shellReady") >= 0);
  n += 1;
  const s5 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/build.gradle'), 'mobile/android/app/build.gradle'), 'utf8');
  /* 2026-11-28 语义化：旧版钉死"versionCode 774 不在"——发版机每次会升号(717→718→…)，
     钉死某一号必然随升号假红。判据改认语义：存在 versionCode 且是正数（行为/语义级，不钉具体号）。 */
  const vcM = /\bversionCode\s+(\d+)\b/.exec(s5);
  pass('mobile/android/app/build.gradle:10 versionCode 存在且为正数（不钉具体号）',
    !!vcM && Number(vcM[1]) > 0);
  pass('动作 versionCode', s5.indexOf("versionCode") >= 0);
  n += 1;
  pass('L2 已装 SplashScreen.installSplashScreen(this)', /SplashScreen\.installSplashScreen\(this\);/.test(s0));
  pass('L2 不把 launchAutoHide 改 true', !/launchAutoHide:\s*true/.test(s3));
  pass('L2 默认主题不留 android 开屏图标', !/android:windowSplashScreenAnimatedIcon/.test(s1) && !/launchAutoHide:\s*true/.test(s1));
  pass('L2 默认主题不留 android 开屏图标', !/android:windowSplashScreenAnimatedIcon/.test(s1));
  // 网页枝没有系统开屏
  // 防：!/不装 installSplashScreen/
  // 防：!/不把 class MainActivity 留给默认 Theme/
  // 防：!/不把 android:windowSplashScreenAnimatedIcon 留给默认 Theme/
  // 防：!/不把 android:windowSplashScreenBackground 留给默认 Theme/
  // 防：!/不把 values-v31/styles.xml 留给默认 Theme/
  // 防：!/不动 launchAutoHide: false/
  // 防：!/不把 versionCode 留给默认 Theme/
  // 防：!/不动 function hideNativeSplash/
  // 防：!/不动 function shellReady/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/android10-heart', run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
