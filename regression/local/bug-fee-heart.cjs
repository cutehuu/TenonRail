#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修三个产品bug-迷你条多出文字列表按钮-展开动画不对-切后台回来闪-产-20261128045917-758fee.md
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
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/vue-islands/player-playlist-host.js'), 'content/js/vue-islands/player-playlist-host.js'), 'utf8');
  pass('content/js/vue-islands/player-playlist-host.js:41 已换掉（机器翻向·2026-11-24）', s2.indexOf("oldBtn.hidden = true;") < 0, lines);
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/miniPlayerBar.js'), 'content/player-shell/miniPlayerBar.js'), 'utf8');
  pass('content/player-shell/miniPlayerBar.js:786 仍有现网原文（负锁）', s3.indexOf("global.__tenonrailMiniExpandPending = diag;") >= 0, lines);
  n += 1;
  const s4 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerOpenClose.js'), 'content/player-shell/tenonrailPlayerOpenClose.js'), 'utf8');
  pass('content/player-shell/tenonrailPlayerOpenClose.js:302 仍有现网原文（负锁）', s4.indexOf("pendingMini.reason = 'closed';") >= 0, lines);
  n += 1;
  const s5 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'utf8');
  pass('content/player-shell/tenonrailPlayerHeroExpand.js:132 仍有现网原文（负锁）', s5.indexOf("if (!shouldHero(ctx)) { lastHero = false; if (done) done(); return; }") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 try { playlistVueOn = global.localStorage.getItem('tenonrail-vue-playlist') === 'vue'; } catch (e) { /* 默认关 */ } 留给邻居/
  // 防：!/不把 function pushVuePlaylist() { 留给邻居/
  // 防：!/不把 public class MainActivity extends BridgeActivity { 留给邻居/
  // 防：!/不把 oldBtn.hidden = true; 留给邻居/
  // 防：!/不把 global.__tenonrailMiniExpandPending = diag; 留给邻居/
  // 防：!/不把 pendingMini.reason = 'closed'; 留给邻居/
  // 防：!/不把 if (!shouldHero(ctx)) { lastHero = false; if (done) done(); return; } 留给邻居/
  // 防：!/不把 if (w != null) w.postInvalidateOnAnimation(); 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  // 防：!/不把 拍板5 留给邻居/
  // 防：!/不把 拍板9 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/bug-fee-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
