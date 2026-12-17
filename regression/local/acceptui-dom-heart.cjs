#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/AcceptUi收DOM写者-2026-11-23.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/nativePlayerAcceptClose.js'), 'content/js/nativePlayerAcceptClose.js'), 'utf8');
  pass('content/js/nativePlayerAcceptClose.js:1 仍有现网原文（负锁）', s0.indexOf("/**") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/nativePlayerAcceptCloud.js'), 'content/js/nativePlayerAcceptCloud.js'), 'utf8');
  pass('content/js/nativePlayerAcceptCloud.js:1 仍有现网原文（负锁）', s1.indexOf("/**") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/nativePlayerAcceptSheet.js'), 'content/js/nativePlayerAcceptSheet.js'), 'utf8');
  pass('content/js/nativePlayerAcceptSheet.js:1 仍有现网原文（负锁）', s2.indexOf("/**") >= 0, lines);
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/nativePlayerAcceptFog.js'), 'content/js/nativePlayerAcceptFog.js'), 'utf8');
  pass('content/js/nativePlayerAcceptFog.js:1 仍有现网原文（负锁）', s3.indexOf("/**") >= 0, lines);
  n += 1;
  const s4 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/nativePlayerAcceptUi.js'), 'content/js/nativePlayerAcceptUi.js'), 'utf8');
  pass('content/js/nativePlayerAcceptUi.js:1 仍有现网原文（负锁）', s4.indexOf("/**") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 /** 留给邻居/
  // 防：!/不把 /** 留给邻居/
  // 防：!/不把 /** 留给邻居/
  // 防：!/不把 /** 留给邻居/
  // 防：!/不把 /** 留给邻居/
  // 防：!/不把 regression/local/accept-dom-single-writer.cjs 留给邻居/
  // 防：!/不把 拍板1 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  // 防：!/不把 拍板5 留给邻居/
  // 防：!/不把 拍板6 留给邻居/
  // 防：!/不把 拍板8 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/acceptui-dom-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
