'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'includes/tenonrail_pay_core.php',
    'vip package list selects state for allow filter',
    /function tenonrail_pay_list_usertypes[\s\S]*real_price, weigh, state FROM usertype/
  );

  check(
    'includes/tenonrail_pay_core.php',
    'paid notify sends owner dm with wechat cutehuu',
    /function tenonrail_pay_send_owner_paid_message[\s\S]*有效期永久[\s\S]*cutehuu[\s\S]*function tenonrail_pay_fulfill_notify[\s\S]*Y年n月j日/
  );

  check(
    'includes/tenonrail_pay_core.php',
    'fulfill notify posts promoter on_paid',
    /tenonrail_promoter_on_paid[\s\S]*\[accept\] promoter\.paid/
  );

  check(
    'includes/tenonrail_pay_core.php',
    'paid ledger before owner dm',
    /tenonrail_promoter_on_paid[\s\S]*tenonrail_referral_record_sale[\s\S]*tenonrail_pay_send_owner_paid_message/
  );

  check(
    'includes/tenonrail_pay_core.php',
    'pay_core refund notify calls on_refund',
    /function tenonrail_pay_refund_notify[\s\S]*tenonrail_promoter_on_refund/
  );

  check(
    'content/js/vipIntroModule.js',
    'vip intro caches shelf json and pays top-level',
    /sdy_vip_shelf_v1[\s\S]*pay\.vip-intro[\s\S]*pay\.vip-pay[\s\S]*form\.method = 'POST'/
  );

  check(
    'content/js/vipIntroModule.js',
    'vip pack title then left origin/discount right price',
    /tenonrail-vip-pack__title[\s\S]*tenonrail-vip-pack__row[\s\S]*tenonrail-vip-pack__left[\s\S]*tenonrail-vip-pack__num/
  );

  check(
    'content/js/vipIntroModule.js',
    'vip strike price sits above the current price',
    /tenonrail-vip-pack__price[\s\S]*tenonrail-vip-pack__was[\s\S]*tenonrail-vip-pack__num/
  );

  check(
    'content/css/content-app.css',
    'vip discount badge stays one line',
    /\.other-project-vip-discount-badge \{[\s\S]*white-space: nowrap/
  );

  check(
    'includes/tenonrail_vip_packages.php',
    'permanent pack title marked 即将下架',
    /永久\[即将下架\]/
  );

  check(
    'includes/tenonrail_vip_privileges.php',
    'vip privilege cards include offline cache download and follow',
    /下载文档[\s\S]*发布动态[\s\S]*离线音频[\s\S]*下载音频[\s\S]*跟读功能[\s\S]*缓存到软件内离线听/
  );

  check(
    'api/vip-shelf.php',
    'vip shelf json has types and vip_time',
    /vip_time[\s\S]*tenonrail_pay_list_usertypes/
  );

  check(
    'content/js/vipIntroModule.js',
    'staff keeps packages and only hides buy',
    /if \(!types\.length\)[\s\S]*if \(!data\.can_purchase\)[\s\S]*buy\.hidden = true[\s\S]*无需购买/
  );

  check(
    'pay/vip.php',
    'vip page has become promoter',
    /id="tenonrail-vip-become-promoter"[\s\S]*id="tenonrail-vip-promoter-overlay"/
  );

  check(
    'pay/vip.php',
    'promoter apply is a fullscreen overlay not inline expand',
    /tenonrail-vip-promoter-overlay[\s\S]*setOverlayOpen\(true\)[\s\S]*promoter\.apply/
  );

  checkNot(
    'pay/notify_url.php',
    'lantu refund notify does not call on_refund',
    /tenonrail_pay_refund_notify|tenonrail_promoter_on_refund/
  );

  checkNot(
    'pay/vip.php',
    'vip page must not keep contact-owner button',
    /id="tenonrail-vip-contact-owner"/
  );

  check(
    'pay/vip.php',
    'vip web page always lists packages then staff or buy footer',
    /if \(\!\$types\)[\s\S]*foreach \(\$types as \$row\)[\s\S]*elseif \(\!\$canPurchase\)[\s\S]*您是「/
  );
  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/vip-pay-debt', run };
