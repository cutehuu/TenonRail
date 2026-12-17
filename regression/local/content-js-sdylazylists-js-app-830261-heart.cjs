#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/小改一行-content-js-tenonrailLazyLists-js-App个-2026-11-25.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailProfileNotify.js'), 'content/js/tenonrailProfileNotify.js'), 'utf8');
  pass('content/js/tenonrailProfileNotify.js:36 仍有现网原文（负锁）', s0.indexOf("s.src = String((global.TENONRAIL_CONTENT_CONFIG || {}).contentJsBase || 'js/') + 'vue-islands/notify-host.js';") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailLazyLists.js'), 'content/js/tenonrailLazyLists.js'), 'utf8');
  pass('content/js/tenonrailLazyLists.js:12 仍有现网原文（负锁）', s1.indexOf("if (!files.length) return Promise.resolve();") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 s.src = String((global.TENONRAIL_CONTENT_CONFIG || {}).contentJsBase || 'js/') + 'vue-islands/notify-host.js'; 留给邻居/
  // 防：!/不把 if (!files.length) return Promise.resolve(); 留给邻居/
  // 防：!/不把 pending[list] = new Promise(function (resolve) { 留给邻居/
  // 防：!/不把 拍板1 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-sdylazylists-js-app-830261-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
