'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 收入保护修复 · 预写闸（鲁班锁-收入保护修复实施方案.md 第一刀）
 *
 * 覆盖三把产品刀（B/C/D）的目标赋值 + 一把「不改」契约锁（A-蓝兔）。
 * B：`includes/tenonrail_pay_core.php:228` 订单号加 user_id 段与 6 位随机
 *    `random_int(100000, 999999)`，禁旧 `random_int(1000, 9999)` 独立碰撞面。
 * C：`api/change_password.php:33` 改密长度下限统一 8 位
 *    `strlen($newPassword) < 8`，禁旧 `< 6` 弱化。
 * D：`api/block-user.php:12` 写动作 POST 门
 *    `REQUEST_METHOD !== 'POST'` 拒 block/unblock；但保留 `$_GET['action']` 让 check 走 GET。
 * A-蓝兔（不改）：`pay/notify_url.php` 蓝兔退款分支保持 `die('SUCCESS');`；
 *    禁本文件出现 `tenonrail_pay_refund_notify`（守 `security-pay-redeem.cjs:94`、`vip-pay-debt.cjs:125` 契约）。
 *
 * 防：!/random_int(1000, 9999)/ 防同秒订单号生日悖论碰撞导致支付网关重复拒或本地双行 VIP 双授。
 * 防：!/strlen($newPassword) < 6/ 防注册用户经改密口把 8 位密码降到 6 位绕过注册策略。
 * 防：!/block-user.php 无 REQUEST_METHOD 门/ 防 `<img src=api/block-user.php?action=block>` CSRF（写动作参数虽 POST-only，仍锁方法门纵深防御）。
 * 防：!/notify_url.php 里调 tenonrail_pay_refund_notify/ 防蓝兔口径偷偷接上退款处理、破坏 vip-pay-debt 契约。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const core = read('includes/tenonrail_pay_core.php');
  const chg = read('api/change_password.php');
  const blk = read('api/block-user.php');
  const notify = read('pay/notify_url.php');

  // B：目标赋值存在 + 旧形态禁止
  pass('B 目标：订单号含 str_pad user_id 段', core.indexOf('str_pad((string) $userId, 6, \'0\', STR_PAD_LEFT)') >= 0);
  pass('B 目标：random_int 六位数位', core.indexOf('random_int(100000, 999999)') >= 0);
  pass('B L2 禁旧：!/random_int(1000, 9999)/', !/time\(\) \. random_int\(1000, 9999\)/.test(core));

  // C：目标赋值存在 + 旧形态禁止
  pass('C 目标：改密下限 8', chg.indexOf('strlen($newPassword) < 8') >= 0);
  pass('C L2 禁旧：!/strlen($newPassword) < 6/', !/strlen\(\$newPassword\) < 6/.test(chg));

  // D：方法门存在（block/unblock 拒非 POST）；check GET 仍取 $_GET['action']
  pass('D 目标：REQUEST_METHOD 门写在 try 内', /REQUEST_METHOD[^\n]*!==[^\n]*'POST'/.test(blk));
  pass('D 目标：方法门只卡 block/unblock（防整接口一刀切砍掉 check GET）', /if \(\(\$action === 'block' \|\| \$action === 'unblock'\)/.test(blk));
  pass('D 契约：check 仍走 GET 取 action', blk.indexOf('$_GET[\'action\']') >= 0);
  pass('D L2 禁旧：!/整接口一刀切拒 GET/', !/if \(\$_SERVER\['REQUEST_METHOD'\] !== 'POST'\) \{\s*\n\s*echo json_encode\(\[[^\]]*仅支持 POST[^\]]*\]\);\s*\n\s*exit;\s*\n\s*\}\s*\n\s*\$action = \$_POST\['action'\]/.test(blk));

  // A-蓝兔（不改）：契约保持
  pass('A-蓝兔 契约：notify 不调 refund_notify', notify.indexOf('tenonrail_pay_refund_notify') < 0);
  pass('A-蓝兔 契约：notify 不调 promoter_on_refund', notify.indexOf('tenonrail_promoter_on_refund') < 0);
  pass('A-蓝兔 契约：蓝兔退款仍 die SUCCESS', /if \(\$isRefund\) \{\s*\n\s*die\('SUCCESS'\);\s*\n\s*\}/.test(notify));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'revenue-protect-fix', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
