#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修四个产品件-方案C重划懒载边界-两症状-content-player--2026-11-26.md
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
  pass('content/version-lists/js-07-sync-library.php:20 原文已换掉（反向锁）', s0.indexOf("'js/tenonrailPlayAuthFetch.js',") < 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerSource.js'), 'content/player-shell/tenonrailPlayerSource.js'), 'utf8');
  pass('content/player-shell/tenonrailPlayerSource.js:13 原文已换掉（反向锁）', s1.indexOf("if (!global.TenonRailAudioAccess && !this._tenonrailAudioEnsured") < 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailLazyLists.js'), 'content/js/tenonrailLazyLists.js'), 'utf8');
  pass('content/js/tenonrailLazyLists.js:30 原文已换掉（反向锁）', s2.indexOf("s.src = (/^(?:https?:|\\/|js\\/)/.test(key) ? '' : String((global.TENONRAIL_CONTENT_CONFIG || {}).contentJsBase || 'js/')) + key") < 0, lines);
  pass('动作 s.src 用 prefix 变量拼 sync/ 相对路径（10-29根修，旧内联写法作废）', /var prefix = .*test\(key\)/.test(s2), lines);
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'content/player-shell/tenonrailPlayerHeroExpand.js'), 'utf8');
  pass('content/player-shell/tenonrailPlayerHeroExpand.js:145 仍有现网原文（负锁）', s3.indexOf("if (panel) { panel.classList.remove('is-hero-opening'); panel.classList.add('is-expanded'); }") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 'js/tenonrailPlayAuthFetch.js', 留给邻居/
  // 防：!/不把 if (!global.TenonRailAudioAccess && !this._tenonrailAudioEnsured 留给邻居/
  // 防：!/不把 s.src = (/^(?:https?:|\/|js\/)/.test(key) ? '' : String((global.TENONRAIL_CONTENT_CONFIG || {}).contentJsBase || 'js/')) + key; 留给邻居/
  // 防：!/不把 if (panel) { panel.classList.remove('is-hero-opening'); panel.classList.add('is-expanded'); } 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  // 防：!/不把 拍板6 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-player-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
