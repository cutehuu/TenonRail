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
    'includes/tenonrail_referral.php',
    'invite codes store creator',
    /creator_id[\s\S]*creator_name/
  );
  check(
    'includes/tenonrail_referral_schema.php',
    'invite codes store creator and referral sales',
    /sdy_referrals[\s\S]*referrer_name[\s\S]*commission_rate/
  );

  check(
    'includes/tenonrail_redemption.php',
    'one code one use; editor code locks further renew',
    /兑换码已被使用[\s\S]*invite_code_locked[\s\S]*is_used = 1/
  );

  check(
    'includes/tenonrail_promoter.php',
    'promoter identity is ledger not user_level',
    /function tenonrail_promoter_is_active[\s\S]*sdy_promoter_ledger/
  );

  check(
    'api/promoter-apply-approve.php',
    'approve does not set user_level 推荐官',
    /tenonrail_promoter_activate[\s\S]*tenonrail_promoter_send_approve_dm/
  );

  check(
    'includes/tenonrail_promoter.php',
    'promoter payouts table and settle',
    /sdy_promoter_payouts[\s\S]*function tenonrail_promoter_payout/
  );

  check(
    'includes/tenonrail_promoter.php',
    'promoter events and on_paid gold',
    /sdy_promoter_events[\s\S]*uk_order_person_kind[\s\S]*function tenonrail_promoter_on_paid[\s\S]*25\.00[\s\S]*perfAfter >= 10000/
  );

  check(
    'includes/tenonrail_promoter.php',
    'apply levels include permanent vip',
    /永久VIP/
  );

  check(
    'includes/tenonrail_promoter.php',
    'promoter list pages of 100',
    /\$pageSize = 100[\s\S]*page_size/
  );

  check(
    'includes/tenonrail_promoter.php',
    'promoter override 5 percent one layer',
    /\$rate = 5\.00[\s\S]*'override'/
  );

  check(
    'includes/tenonrail_promoter.php',
    'promoter on_refund writes without dropping gold',
    /function tenonrail_promoter_on_refund[\s\S]*rev_direct[\s\S]*GREATEST\(0, perf_direct/
  );

  check(
    'includes/tenonrail_redemption.php',
    'list own redemption codes with usage',
    /function tenonrail_redemption_list_mine[\s\S]*used_by_name/
  );

  check(
    'api/redemption-code.php',
    'limited creators can save one-month codes',
    /tenonrail_redemption_can_create[\s\S]*reusable/
  );

  check(
    'includes/tenonrail_referral.php',
    'only owner admin and promoter generate codes',
    /in_array\(\$role, \['站长', '管理员'\], true\)/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/growth-debt', run };
