#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-Android-迷你条展开旧动画-用户确认从约-70-展开位置淡入-20261201185808-215d88.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/nativePlayerOpen.js'), 'content/js/nativePlayerOpen.js'), 'utf8');
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java'), 'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java'), 'utf8');
  pass('mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java:209 仍有现网原文（负锁）', s1.indexOf("SdyNativePlayerPage.show(act, title, artist, cuesJson, timed, pinyin, translation, hasPinyin, hasTrans);") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java'), 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java'), 'utf8');
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java'), 'mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java'), 'utf8');
  pass('mobile/android/app/src/main/java/com/your-project/app/SdyPageVisual.java:44 仍有现网原文（负锁）', s3.indexOf("static void setSheetSlide(boolean on) {") >= 0, lines);
  n += 1;
  const s4 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java'), 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java'), 'utf8');
  pass('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerSession.java:46 仍有现网原文（负锁）', s4.indexOf("boolean sheetSlide = true;") >= 0, lines);
  n += 1;
  let plan = null;
  try { plan = fs.readFileSync(path.join(ROOT, "docs/wip/_drafts/修复-Android-迷你条展开旧动画-用户确认从约-70-展开位置淡入-20261201185808-215d88.md"), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const beforeCut = plan !== null && !require('../../scripts/lib/tenonrail-draft-check.cjs').headOpened(plan);
  pass("content/js/nativePlayerOpen.js:45 替换锚符合开刀相位（负锁/反向锁）", s0.includes("env.nativeOpenWait = Promise.resolve(plug.open(env.nativePlayerUiFields(curOpen, { lite: true }))).then(function (res) {") === beforeCut, lines);
  pass("mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java:149 替换锚符合开刀相位（负锁/反向锁）", s2.includes("s().overlay.post(SdyNativePlayerLife::playSheetIn);") === beforeCut, lines);
  // 网页枝 七个按钮
  // 防：!/不把 env.nativeOpenWait = Promise.resolve(plug.open(env.nativePlayerUiFields(curOpen, { lite: true }))).then(function (res) { 留给邻居/
  // 防：!/不把 SdyNativePlayerPage.show(act, title, artist, cuesJson, timed, pinyin, translation, hasPinyin, hasTrans); 留给邻居/
  // 防：!/不把 s().overlay.post(SdyNativePlayerLife::playSheetIn); 留给邻居/
  // 防：!/不把 .setInterpolator(new android.view.animation.DecelerateInterpolator()) 留给邻居/
  // 防：!/不把 static void setSheetSlide(boolean on) { 留给邻居/
  // 防：!/不把 s().overlay.setTranslationY(sheetHeightPx()); 留给邻居/
  // 防：!/不把 boolean sheetSlide = true; 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/android-d88-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
