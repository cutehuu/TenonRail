'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 付费部件常驻 · 预修改负锁。未开刀：现网仍按免费摘 PAY 脚本。
 * 开刀后本套件翻正锁（恒返回 $js），见方案「翻正锁时机」。
 *
 * 活路必改（预写闸进套件）：listingJsFilesForExport(array $js): array
 * 活路必改：return $js
 * 活路必改：fetchBootstrapFromServer()
 * 活路必改：#profile-about-overlay
 * 活路必改：tenonrail_pay_channel_config_ready(array $lantuConfig)
 * 防：!/strpos\(\$f, 'vipIntroModule'\) === false/ 开刀后免费不得再摘购买脚本
 * 防：!/tenonrail_pay_config_ready\(\$config\)/ 开刀后货架不得绕开通道函数
 * 防：!/ship:listing-free/ 日常不靠再打免费包摘脚本
 * 防：!/isFree\(\)/ 禁止只改 class 让 isFree 继续信包内死值
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const PLAN = 'docs/02-在途-鲁班锁-付费常驻与七平台包-2026-11-18.md';

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, '/')), 'utf8');
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const php = read('includes/tenonrail_listing_free.php');
  const boot = read('content/js/native/native-bootstrap.js');
  const paint = read('content/js/tenonrailListingFreePaint.js');
  const works = read('content/partials/profile-overlays/works.php');
  const about = read('content/partials/profile-overlays/about-legal.php');
  const shelf = read('api/vip-shelf.php');
  const plan = read(PLAN);
  const shipBook = read('docs/鲁班锁-发版机技术手册-2026-11-18.md');

  pass('P1 稿在盘且已开刀', /体裁：子稿/.test(plan) && /状态：已开刀/.test(plan.slice(0, 800)));
  pass('P2 导出不再按免费摘 PAY',
    /function listingJsFilesForExport\(array \$js\): array/.test(php)
    && /return \$js;/.test(php)
    && !/strpos\(\$f, 'vipIntroModule'\) === false/.test(php));
  pass('P3 isFree 仍先信 boot.listing_free',
    /hasOwnProperty\.call\(boot, 'listing_free'\)/.test(paint));
  /* 2026-11-23 口径改（§4.2-605 只打带开关的付费版）：bootstrap 不再"只改 html class"——
     它必须把服务端实时 listing_free **写回** TENONRAIL_SERVER_BOOT，让 13 处判据跟着站长开关走。
     旧负锁（不许写 TENONRAIL_SERVER_BOOT）正是"开关点了没用"的成因，整条反过来。 */
  pass('P4 bootstrap 改 html class 且回填 TENONRAIL_SERVER_BOOT（正锁）',
    /classList\.toggle\('tenonrail-listing-free', !!data\.listing_free\)/.test(boot)
    && /global\.TENONRAIL_SERVER_BOOT\.listing_free = !!data\.listing_free;/.test(boot));
  /* 2026-11-19 刀 E（拍板 6）翻面：原来是「商店免费版按钮仍在」的负锁，刀 E 已把死钮删掉，
     改成断言「不许再出现」——留着负锁会挡住正确的删除。 */
  pass('P5 商店免费版按钮已删（负锁翻正）', !/商店免费版/.test(works));
  pass('P6 关于页还没有付费胶囊（负锁）', !/listing-free-toggle|付费版/.test(about));
  pass('P7 货架按通道分流（正锁：商店 UA 落 pay/app-order.php，官网仍是蓝兔）',
    /tenonrail_pay_channel_config_ready\(\$config\)/.test(shelf)
    && /tenonrail_pay_channel_pay_mode\(tenonrail_pay_page_mode\(\)\)/.test(shelf)
    && /tenonrail_pay_channel_gateway\(tenonrail_pay_public_base\(\), tenonrail_pay_gateway_script\(\)\)/.test(shelf)
    && !/tenonrail_pay_config_ready\(\$config\)/.test(shelf));
  pass('P8 发版手册仍把中途刀挡在 --once 外',
    /中途刀/.test(shipBook) && /--once/.test(shipBook));
  pass('P9 发版机手册约定最后一刀才 --once',
    shipBook.indexOf('最后一刀才') >= 0 && shipBook.indexOf('--once') >= 0);
  pass('P10 导出函数整段返回 $js', /function listingJsFilesForExport\(array \$js\): array[\s\S]*?return \$js;/.test(php));

  /* 防：开工前日常不靠 listing-free 通道摘包；中途不打包装 */
  pass('L2 禁 中途刀去打包装', /中途刀/.test(shipBook) && /ota_fast/.test(shipBook));
  pass('L2 禁 日常 listing-free 通道摘包', /日常不跑/.test(shipBook) && /ship:listing-\*/.test(shipBook));

  const bad = lines.filter(function (ln) { return ln.indexOf('[FAIL]') === 0; });
  if (!bad.length) lines.push('[OK] listing-resident');
  return { ok: ok && bad.length === 0, lines: lines };
}

module.exports = { name: 'local/listing-resident', run: run };
