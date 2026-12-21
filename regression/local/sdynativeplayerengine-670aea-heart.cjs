#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
function pass(name, ok, lines, results) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  const lines = [];
  const results = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'), 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java'), 'utf8');
  pass('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java:196 仍有现网原文（负锁）', s0.indexOf("public void onMediaItemTransition(MediaItem mediaItem, int reason) {") >= 0, lines, results);
  pass('动作 onMediaItemTransition', s0.indexOf("onMediaItemTransition") >= 0, lines, results);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerNative.js'), 'content/player-shell/tenonrailPlayerNative.js'), 'utf8');
  pass('content/player-shell/tenonrailPlayerNative.js:855 仍有现网原文（负锁）', s1.indexOf("PlayerCore.prototype._noteEngineTrack = function (tid) {") >= 0, lines, results);
  pass('动作 prototype._noteEngineTrack', s1.indexOf("prototype._noteEngineTrack") >= 0, lines, results);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/playerCore.js'), 'content/player-shell/playerCore.js'), 'utf8');
  pass('content/player-shell/playerCore.js:187 仍有现网原文（负锁）', s2.indexOf("if (qGen !== selfQ._queueGen || selfQ._cutPending || !selfQ._usingNative || !sel") >= 0, lines, results);
  pass('动作 selfQ._queueGen', s2.indexOf("selfQ._queueGen") >= 0, lines, results);
  n += 1;
  pass('L2 不装 SplashScreen.installSplashScreen(this)', !/SplashScreen\.installSplashScreen\(this\);/.test(s0), lines, results);
  // 网页枝 七个按钮
  // 防：!/不把 onMediaItemTransition 留给邻居/
  // 防：!/不把 prototype._noteEngineTrack 留给邻居/
  // 防：!/不把 selfQ._queueGen 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  // 防：!/不把 拍板5 留给邻居/
  // 防：!/不把 拍板6 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/sdynativeplayerengine-670aea-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
