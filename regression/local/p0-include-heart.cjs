#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* tenonrail:suite-machine repaired=2026-12-01T07:06:49.490Z */
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/修复-P0-正式目录切换失败会丢失在用正式版本-改产品件-include-20261201063446-60813c.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  results.length = 0;
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'includes/tenonrail_release_promote_run.php'), 'includes/tenonrail_release_promote_run.php'), 'utf8');
  pass('includes/tenonrail_release_promote_run.php:146 仍有现网原文（负锁）', s0.indexOf("function tenonrail_release_promote_run(string $webroot, string $token = ''): array") >= 0, lines);
  n += 1;
  const s1 = fs.readFileSync(path.join(baseFor(ROOT, 'includes/tenonrail_release_channel.php'), 'includes/tenonrail_release_channel.php'), 'utf8');
  n += 1;
  let plan = null;
  try { plan = fs.readFileSync(path.join(ROOT, "docs/wip/_drafts/修复-P0-正式目录切换失败会丢失在用正式版本-改产品件-include-20261201063446-60813c.md"), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const beforeCut = plan !== null && !require('../../scripts/lib/tenonrail-draft-check.cjs').headOpened(plan);
  pass("includes/tenonrail_release_channel.php:348 替换锚符合开刀相位（负锁/反向锁）", s1.includes("function tenonrail_release_write_stable_channel_from_latest(string $webroot): array") === beforeCut, lines);
  // 网页枝 七个按钮
  // 防：!/不把 function tenonrail_release_promote_run(string $webroot, string $token = ''): array 留给邻居/
  // 防：!/不把 function tenonrail_release_write_stable_channel_from_latest(string $webroot): array 留给邻居/
  // 防：!/不把 拍板3 留给邻居/
  // 防：!/不把 拍板4 留给邻居/
  const selfSrc = (function () { try { return fs.readFileSync(__filename, 'utf8'); } catch (e) { return ''; } })();
  pass('L2 套件断言不许被删空', selfSrc.indexOf('function pass(') >= 0 && !/assert\s*\.\s*ok\s*=\s*true/.test(selfSrc), lines);
  pass('L2 套件不许恒真放行', !/results\.push\(\{\s*ok:\s*true\s*\}\)/.test(selfSrc), lines);
  if (n < 1) results.push({ name: '套件没读到产品文件', ok: false });
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: "local/p0-include-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
