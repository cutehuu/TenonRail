#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/home/home-guji.js'), 'content/js/home/home-guji.js'), 'utf8');
  pass('content/js/home/home-guji.js:168 仍有现网原文（负锁）', s0.indexOf("font.ensureGujiFace(text)") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/home/home-strips.js'), 'content/js/home/home-strips.js'), 'utf8');
  pass('content/js/home/home-strips.js:51 仍有现网原文（负锁）', s1.indexOf("function paintHomeTingdanRec(items, poolN, reason) {") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailHomeLaneHold.js'), 'content/js/tenonrailHomeLaneHold.js'), 'utf8');
  /* 2026-11-23 落刀后翻正锁：这一行已被本刀改过（旧形 `…applyTingdan: applyTingdan };` 不再成立），
     改为断言落刀后的新形——导出表多了 afterTingdan／markTingdan 两枚，且仍在第 51 行那一处。 */
  pass('content/js/tenonrailHomeLaneHold.js:121 新形已落（正锁）', s2.indexOf('global.SdyHomeLaneHold = {') >= 0
    && s2.indexOf('afterTingdan: afterTingdan') >= 0
    && s2.indexOf('markTingdan: markTingdan') >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 font.ensureGujiFace(text) 留给邻居/
  // 防：!/不把 function gujiFaceReady(text) { 留给邻居/
  // 防：!/不把 function paintHomeTingdanRec(items, poolN, reason) { 留给邻居/
  // 防：!/不把 global.SdyHomeLaneHold = { shouldRelease: shouldRelease, allowSilentWarm: allowSilentWarm, applyTingdan: applyTingdan }; 留给邻居/
  // 防：!/不把 拍板1 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/home-guji-221dcd-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
