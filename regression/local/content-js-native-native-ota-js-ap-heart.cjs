#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/改-content-js-native-native-ota-js-ap-2026-11-25.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'includes/tenonrail_release_channel.php'), 'includes/tenonrail_release_channel.php'), 'utf8');
  pass('includes/tenonrail_release_channel.php:102 仍有现网原文（负锁）', s0.indexOf("function tenonrail_release_use_latest(): bool") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'api/native-ota-manifest.php'), 'api/native-ota-manifest.php'), 'utf8');
  pass('api/native-ota-manifest.php:36 仍有现网原文（负锁）', s1.indexOf("$out = tenonrail_native_ota_read_manifest_for_request();") >= 0, lines);
  n += 1;
  const s2 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/native/native-ota.js'), 'content/js/native/native-ota.js'), 'utf8');
  pass('content/js/native/native-ota.js:870 仍有现网原文（负锁）', s2.indexOf("function bindOtaLifecycleCheck() {") >= 0, lines);
  n += 1;
  const s3 = fs.readFileSync(path.join(baseFor(ROOT, 'content/js/tenonrailAppBuildInfo.js'), 'content/js/tenonrailAppBuildInfo.js'), 'utf8');
  pass('content/js/tenonrailAppBuildInfo.js:465 仍有现网原文（负锁）', s3.indexOf("var opts = { credentials: 'omit', cache: 'no-store' };") >= 0, lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 function tenonrail_release_use_latest(): bool 留给邻居/
  // 防：!/不把 $out = tenonrail_native_ota_read_manifest_for_request(); 留给邻居/
  // 防：!/不把 if ($stable > 0 && $apk > $stable) { 留给邻居/
  // 防：!/不把 function bindOtaLifecycleCheck() { 留给邻居/
  // 防：!/不把 var opts = { credentials: 'omit', cache: 'no-store' }; 留给邻居/
  /* L2 真禁形（ASCII 才对得上 §4.2-496）：本刀的两个「别这么做」——
     ① 清单取数不许为拿内测线改成带 cookie（匿名清单是壳的既有契约，改成 include 会把预检打红）；
     ② 登录后重取只许挂生命周期事件，不许新开轮询定时器。 */
  pass('L2 禁 清单取数改成带 cookie（credentials include）', !/credentials:\s*'include'/.test(s3));
  pass('L2 禁 登录后重取新开轮询（setInterval）', !/setInterval\(/.test(s2));
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-native-native-ota-js-ap-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
