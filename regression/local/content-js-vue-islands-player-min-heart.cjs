#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-js-vue-islands-player-min-2026-11-25.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/vue-islands/player-mini-host.js'), 'content/js/vue-islands/player-mini-host.js'), 'utf8');
  pass('content/js/vue-islands/player-mini-host.js:8 仍有现网原文（负锁）', s0.indexOf("var el = global.document.getElementById('player-mini-vue');") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/vue-islands/island-host.js'), 'content/js/vue-islands/island-host.js'), 'utf8');
  pass('content/js/vue-islands/island-host.js:202 仍有现网原文（负锁）', s1.indexOf("var r = typeof o.mount === 'function' ? o.mount() : false;") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/version-lists/js-12-app-tail.php'), 'content/version-lists/js-12-app-tail.php'), 'utf8');
  pass('content/version-lists/js-12-app-tail.php:44 仍有现网原文（负锁）', s2.indexOf("'js/vue-islands/island-host.js',") >= 0, lines);
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/messageListModule.js'), 'content/js/messageListModule.js'), 'utf8');
  pass('content/js/messageListModule.js:865 仍有现网原文（负锁）', s3.indexOf("el.removeAttribute('hidden');") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 var el = global.document.getElementById('player-mini-vue'); 留给邻居/
  // 防：!/不把 el.id = 'player-mini-vue'; 留给邻居/
  // 防：!/不把 var r = typeof o.mount === 'function' ? o.mount() : false; 留给邻居/
  // 防：!/不把 'js/vue-islands/island-host.js', 留给邻居/
  // 防：!/不把 el.removeAttribute('hidden'); 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  // 防：!/不把 拍板5 留给邻居/
  // 防：!/不把 拍板6 留给邻居/
  // 防：!/不把 拍板8 留给邻居/
  // 防：!/不把 拍板9 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-vue-islands-player-min-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
