#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/起播就绪守卫-tenonrailPlayerSource-取址前若-SongDuYu-2026-11-25.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/version-lists/js-07-sync-library.php'), 'content/version-lists/js-07-sync-library.php'), 'utf8');
  /* 2026-11-27 方案C：AudioAccess 鉴权链从 js-07 移回 js-08 首包（解决发现页鉴权/切曲超时）。
     负锁「js-07 仍有原文」使命完成——改钉「鉴权链在首包」语义，不钉死一个文件。 */
  const js08 = fs.readFileSync(path.join(baseFor(ROOT, 'content/version-lists/js-08-player-shell.php'), 'content/version-lists/js-08-player-shell.php'), 'utf8');
  pass('鉴权链在首包（js-07 或 js-08；方案C后从 js-07 移回 js-08）',
    s0.indexOf("'js/tenonrailAudioAccess.js',") >= 0 || js08.indexOf("'js/tenonrailAudioAccess.js',") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 'js/tenonrailAudioAccess.js', 留给邻居/
  // 防：!/不把 拍板1 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/sdyplayersource-songduyu-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
