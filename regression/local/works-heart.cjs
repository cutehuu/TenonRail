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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'content/partials/profile-overlays/works.php'), 'content/partials/profile-overlays/works.php'), 'utf8');
  pass('content/partials/profile-overlays/works.php:70 已换掉（机器翻向）', s0.indexOf("<a class=\"btn-primary btn--wide\" id=\"profile-download-apk\" data-tenonrail-apk=\"official\" href=\"<?php echo htmlspecialchars($sd") < 0, lines);
  pass("content/partials/profile-overlays/works.php:59 官方下载按钮等待通道提供地址", s0.indexOf("<a class=\"btn-primary btn--wide\" id=\"profile-download-apk\" data-tenonrail-apk=\"official\" aria-disabled=\"true\">官方版</a>") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 <a class="btn-primary btn--wide" id="profile-download-apk" data-tenonrail-apk="official" href="<?php echo htmlspecialchars($tenonrailApkHref, ENT_QUOTES, 'UTF-8'); ?>">官方版</a> 留给邻居/
  // 防：!/不把 regression/local/store-buttons-heart.cjs 留给邻居/
  // 防：!/不把 拍板1 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/works-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
