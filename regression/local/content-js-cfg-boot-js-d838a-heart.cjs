#!/usr/bin/env node
'use strict';
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-content-js-cfg-boot-js-独立域首页古籍装订线-20261212130431-3d838a.md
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
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(PROJ, 'content/js/cfg-boot.js'), 'utf8');
  pass("content/js/cfg-boot.js:48 替换锚符合开刀相位（负锁/反向锁）", require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').lateReplacementMatches(ROOT, "docs/wip/_drafts/修复-content-js-cfg-boot-js-独立域首页古籍装订线-20261212130431-3d838a.md", s0, "global.TENONRAIL_CFG_BOOT = { apiBase: apiBase.replace(/\\/+$/, '') };", ["    var isBrand = host === 'example.invalid' || host === 'www.example.invalid';\n    if (isBrand) {\n        apiBase = origin;\n    } else if (origin && /songduke\\.com/i.test(origin)) {\n        var m = path.match(/^(\\/[^/]+)/);\n        if (m && m[1] !== '/content') {\n            apiBase = origin + m[1];\n        } else if (path.indexOf('/tenonrail') === 0) {\n            apiBase = origin + '/tenonrail';\n        }\n    }\n\n    global.TENONRAIL_CFG_BOOT = { isBrand: isBrand, apiBase: apiBase.replace(/\\/+$/, '') };"]), lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(PROJ, 'content/js/config.js'), 'utf8');
  pass("content/js/config.js:1 仍有现网原文（负锁）", s1.includes(").replace(/\\/+$/, '');"), lines);
  n += 1;
  // 网页枝 七个按钮
  // 防：!/不把 global.TENONRAIL_CFG_BOOT = { apiBase: apiBase.replace(/\/+$/, '') }; 留给邻居/
  // 防：!/不把 ).replace(/\/+$/, ''); 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  // 防：!/不把 拍板5 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/content-js-cfg-boot-js-d838a-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
