#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine repaired=2026-11-28T05:59:10.113Z */
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修三个产品bug-迷你条多出文字列表按钮-展开动画不对-切后台回来闪-产-20261128050836-de0992.md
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
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerOpenClose.js'), 'content/player-shell/tenonrailPlayerOpenClose.js'), 'utf8');
  /* 2026-11-29 语义化（与 bug-a07ec8 同型：不钉字面钉行为）：
     产品做了正确修复——点击 pending（reason='click'）不被改写成 closed，交 Hero 展开；
     非点击场景仍写 closed（关闭日志照记）。旧锁钉"这行字面必须消失"在正确实现上假红。
     改为验语义：改写语句存在 + clickExpandPending 守卫取 reason==='click' + 守卫覆盖改写。 */
  const hasWrite = /pendingMini\s*\.\s*reason\s*=\s*['"]closed['"]/.test(s3);
  const hasGuard = /var\s+clickExpandPending\s*=[\s\S]{0,80}reason\s*===\s*['"]click['"]/.test(s3);
  const guardCoversWrite = hasGuard && /!clickExpandPending[\s\S]{0,200}pendingMini\s*\.\s*reason\s*=\s*['"]closed['"]/.test(s3);
  pass('语义锁：点击 pending 不被改写成 closed（非点击场景保留关闭日志）',
    hasWrite && hasGuard && guardCoversWrite,
    '写closed=' + hasWrite + ' 守卫=' + hasGuard + ' 覆盖=' + guardCoversWrite);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 try { playlistVueOn = global.localStorage.getItem('tenonrail-vue-playlist') === 'vue'; } catch (e) { /* 默认关 */ } 留给邻居/
  // 防：!/不把 function pushVuePlaylist() { 留给邻居/
  // 防：!/不把 public class MainActivity extends BridgeActivity { 留给邻居/
  // 防：!/不把 oldBtn.hidden = true; 留给邻居/
  // 防：!/不把 pendingMini.reason = 'closed'; 留给邻居/
  // 防：!/不把 if (w != null) w.postInvalidateOnAnimation(); 留给邻居/
  // 防：!/不把 拍板5 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/bug-de0992-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
