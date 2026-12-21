#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine repaired=2026-11-28T05:59:06.484Z */
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修展开动画bug-用户要求点击迷你条后播放页从屏幕70-淡入并升到顶部--20261128041305-a07ec8.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerOpenClose.js'), 'content/player-shell/tenonrailPlayerOpenClose.js'), 'utf8');
  /* 2026-11-29 语义化改造（全域纲领：不钉字面钉行为）：
     旧锁钉死"pendingMini.reason = 'closed'; 字面必须彻底消失"——但产品做了正确行为修复：
     点击 pending（reason='click'）时不改写，交 Hero 展开；非点击场景仍写 closed（关闭日志照记）。
     旧锁在正确实现上假红。改为验语义：①置 closed 的语句存在（不是删了事）②被 clickExpandPending 守卫挡住
     ③守卫取的就是 reason==='click'。认结构与行为，不认整行字面消失。 */
  const hasWrite = /pendingMini\s*\.\s*reason\s*=\s*['"]closed['"]/.test(s0);
  const hasGuard = /var\s+clickExpandPending\s*=[\s\S]{0,80}reason\s*===\s*['"]click['"]/.test(s0);
  const guardCoversWrite = hasGuard && /!clickExpandPending[\s\S]{0,200}pendingMini\s*\.\s*reason\s*=\s*['"]closed['"]/.test(s0);
  pass('语义锁：点击 pending 不被改写成 closed（非点击场景保留关闭日志）',
    hasWrite && hasGuard && guardCoversWrite,
    '写closed=' + hasWrite + ' 守卫=' + hasGuard + ' 守卫覆盖=' + guardCoversWrite);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 pendingMini.reason = 'closed'; 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/bug-a07ec8-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
