#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-js-tenonrailCoverLocal-js-为你推荐及-20261212223949-400274.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const PROJ = (function () {
  const frozen = process.env.TENONRAIL_SHIP_READ_ROOT || process.env.TENONRAIL_CLEAN_VERIFY_ROOT;
  if (frozen && !path.relative(ROOT, frozen)) return ROOT;
  const owner=process.env.TENONRAIL_PROJECT || "your-project";
  const home=require('../../scripts/lib/tenonrail-paths.cjs').projectHome(owner);
  if (!home) throw Error('未登记套件所属项目：'+owner);
  return home;
})();
const results = [];
function pass(name, ok) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(PROJ, 'content/js/tenonrailCoverLocal.js'), 'utf8');
  pass("content/js/tenonrailCoverLocal.js:29 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-tenonrailCoverLocal-js-为你推荐及-20261212223949-400274.md", s0, "return 'avasuiji/' + n + '.webp';", ["    var js = String((global.TENONRAIL_CONTENT_CONFIG || {}).contentJsBase || 'js/');\n    return js.replace(/(^|\\/)js\\/?$/i, '$1') + 'avasuiji/' + n + '.webp';\n  }\n\n  function patchImage(img) {\n    var src = img.getAttribute('src') || '';\n    var local = localUrl(src);\n    if (local === src) return 0;\n    img.setAttribute('src', local);\n    return 1;\n  }\n\n  function patchImages(root) {\n    if (!ON || !global.document) return 0;\n    var target = root || global.document;\n    var count = target.tagName === 'IMG' ? patchImage(target) : 0;\n    var imgs = target.querySelectorAll ? target.querySelectorAll('img[src]') : [];\n    for (var i = 0; i < imgs.length; i++) count += patchImage(imgs[i]);\n    return count;\n  }\n\n  /* 卡片复用时只换 src。仅检查变动的图片，已是本地地址时不再赋值。 */\n  var watching = false;\n  function watch(root) {\n    if (!ON || watching || !global.document || !global.MutationObserver) return false;\n    var target = root || global.document.body;\n    if (!target) return false;\n    var mo = new global.MutationObserver(function (muts) {\n      for (var i = 0; i < muts.length; i++) {\n        var change = muts[i];\n        if (change.type === 'attributes') {\n          if (change.target.tagName === 'IMG') patchImage(change.target);\n          continue;\n        }\n        var added = change.addedNodes || [];\n        for (var j = 0; j < added.length; j++) {\n          if (added[j].nodeType === 1) patchImages(added[j]);\n        }\n      }\n    });\n    mo.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });\n    watching = true;\n    return true;\n  }"]), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 return 'avasuiji/' + n + '.webp'; 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-sdycoverlocal-js-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
