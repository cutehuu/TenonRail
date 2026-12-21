#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/D2歌词切曲归位-2026-11-23.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/version-lists/js-02-native-player.php'), 'content/version-lists/js-02-native-player.php'), 'utf8');
  pass('content/version-lists/js-02-native-player.php:21 仍有现网原文（负锁）', s0.indexOf("'js/tenonrailLyricNextPrefetch.js',") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/version-lists/js-08-player-shell.php'), 'content/version-lists/js-08-player-shell.php'), 'utf8');
  pass('content/version-lists/js-08-player-shell.php:53 仍有现网原文（负锁）', s1.indexOf("'js/tenonrailCutWantWatch.js',") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/version-lists/js-12-app-tail.php'), 'content/version-lists/js-12-app-tail.php'), 'utf8');
  pass('content/version-lists/js-12-app-tail.php:1 仍有现网原文（负锁）', s2.indexOf("<?php") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 'js/tenonrailLyricNextPrefetch.js', 留给邻居/
  // 防：!/不把 'js/tenonrailCutWantWatch.js', 留给邻居/
  // 防：!/不把 <?php 留给邻居/
  // 防：!/不把 <?php 留给邻居/
  // 防：!/不把 <?php 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/d2-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
