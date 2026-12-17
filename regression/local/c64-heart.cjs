#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/快稿小改-直接改产品代码-个人资料与收听历史退出通用页面缓存并清除这类旧-20261201182436-815c64.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailPageLast.js'), 'content/js/tenonrailPageLast.js'), 'utf8');
  pass('content/js/tenonrailPageLast.js:97 仍有现网原文（负锁）', s0.indexOf("function deliver(url, scope, net) {") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 function deliver(url, scope, net) { 留给邻居/
  // 防：!/不把 function ensureBag() { 留给邻居/
  // 防：!/不把 if (!hit) return fresh; 留给邻居/
  // 防：!/不把 accept('page.last', { via: 'js', ms: Date.now() - t0, kb: kb, n: Object.keys(bagCache).length, key: 'page.last' }); 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/c64-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
