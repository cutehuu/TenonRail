#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* @forge-generated level=4 — 写稿机 --fill 按稿内拍板产出的预修改负锁；被测即产品文件文本 */
/** 写稿机 --fill 焊的预修改负锁。替换锚按开刀相位核验。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。 */
// 源稿：docs/wip/_drafts/应用宝商店包付款仍落蓝兔-根因-api-vip-shelf-php-45-20261204162003-f5326e.md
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
  const s0 = fs.readFileSync(path.join(baseFor(ROOT, 'api/vip-shelf.php'), 'api/vip-shelf.php'), 'utf8');
  n += 1;
  let plan = null;
  try { plan = fs.readFileSync(path.join(ROOT, "docs/wip/_drafts/应用宝商店包付款仍落蓝兔-根因-api-vip-shelf-php-45-20261204162003-f5326e.md"), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const beforeCut = plan !== null && !require('../../scripts/lib/tenonrail-draft-check.cjs').headOpened(plan);
  pass("api/vip-shelf.php:45 替换锚符合开刀相位（负锁/反向锁）", beforeCut ? (s0.includes("'config_ready' => tenonrail_pay_config_ready($config),") || require('../../scripts/lib/tenonrail-draft-fill-heart.cjs').equivalentCut(ROOT, "docs/wip/_drafts/应用宝商店包付款仍落蓝兔-根因-api-vip-shelf-php-45-20261204162003-f5326e.md", plan)) : (!s0.includes("'config_ready' => tenonrail_pay_config_ready($config),") && s0.replace(/\r\n/g,'\n').includes("        /* 通道分流（2026-12-04）：商店 UA 走官方直连 pay/app-order.php，官网/Web/微信内仍是蓝兔。 */\n        'config_ready' => tenonrail_pay_channel_config_ready($config),\n        'pay_mode' => tenonrail_pay_channel_pay_mode(tenonrail_pay_page_mode()),\n        'gateway' => tenonrail_pay_channel_gateway(tenonrail_pay_public_base(), tenonrail_pay_gateway_script()),")), lines);
  // 网页枝 七个按钮
  // 防：!/不把 'config_ready' => tenonrail_pay_config_ready($config), 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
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
module.exports = { name: "local/api-vip-shelf-php-f5326e-heart", run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\\n'));
  process.exit(r.ok ? 0 : 1);
}
