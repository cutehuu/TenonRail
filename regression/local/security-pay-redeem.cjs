'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 安全批 A+B · 出站 TLS / 兑换码原子 / 回调金额与时效 / 会期现算（A5/B3/B4/B5）
 * 改：pay/common/function.php `curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);`
 * 改：pay/common/function.php `curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);`
 * 改：includes/tenonrail_redemption.php `'UPDATE redemption_codes SET is_used = 1, used_at = NOW(), used_by_user_id = :user_id WHERE id = :code_id'`
 * 改：includes/tenonrail_redemption.php `if ((int) ($row['is_used'] ?? 0) === 1) {`；查找须放行 reusable=1
 * 改：pay/notify_url.php `$logFile = __DIR__ . '/notify_url.log';`
 * 改：pay/notify_url.php `if (tenonrail_pay_fulfill_notify($pdo, $outTradeNo, $transactionId)) {`
 * 改：includes/tenonrail_pay_core.php `$lvStmt = $pdo->prepare('SELECT user_level FROM users WHERE id = ? LIMIT 1');`
 * 改：includes/tenonrail_pay_core.php `$updUser->execute([(int) $order['vip_time'], $userLevel, $buyerId]);`
 * 调用方：pay/notify_url.php:72 是 `tenonrail_pay_fulfill_notify` 仓内唯一调用方。
 * 防：!/CURLOPT_SSL_VERIFYPEER, false/ 出站不得再关证书校验。
 * 防：!/UPDATE redemption_codes SET is_used = 1, used_at = NOW\(\), used_by_user_id = :user_id WHERE id = :code_id/ 一次性兑换更新不得再缺原子守卫，可复用码不得套一次性失败判据。
 * 防：!/notify_url\.log/ 回调日志不得再落 webroot 根。
 * 防：after 时效只锁窗宽 `> 300` 与未付才判；秒公式与 `/1000` 毫秒公式两句都绿，禁止只锁秒。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const phase = 'after';

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const fn = read('pay/common/function.php');
  const redeem = read('includes/tenonrail_redemption.php');
  const notify = read('pay/notify_url.php');
  const core = read('includes/tenonrail_pay_core.php');

  if (phase === 'before') {
    pass('旧：出站关证书校验两行', fn.indexOf('curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);') >= 0
      && fn.indexOf('curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, false);') >= 0);
    pass('旧：兑换 UPDATE 无 is_used 守卫', redeem.indexOf("'UPDATE redemption_codes SET is_used = 1, used_at = NOW(), used_by_user_id = :user_id WHERE id = :code_id'") >= 0
      && redeem.indexOf('is_used = 0') < 0
      && redeem.indexOf('rowCount()') < 0);
    pass('旧：回调先落盘后验签', notify.indexOf("$logFile = __DIR__ . '/notify_url.log';") >= 0
      && notify.indexOf('file_put_contents(') >= 0
      && notify.indexOf('file_put_contents(') < notify.indexOf('hash_equals($sign'));
    pass('旧：回调 3 参调用、无金额无时效', notify.indexOf('if (tenonrail_pay_fulfill_notify($pdo, $outTradeNo, $transactionId)) {') >= 0
      && notify.indexOf('tenonrail_private_storage_dir') < 0);
    pass('旧：fulfill 只读 level、会期回写下单旧值', core.indexOf("$lvStmt = $pdo->prepare('SELECT user_level FROM users WHERE id = ? LIMIT 1');") >= 0
      && core.indexOf("$updUser->execute([(int) $order['vip_time'], $userLevel, $buyerId]);") >= 0
      && core.indexOf('?float $notifyAmount = null') < 0);
  } else {
    pass('新：出站校验证书', fn.indexOf('CURLOPT_SSL_VERIFYPEER, false') < 0
      && fn.indexOf('CURLOPT_SSL_VERIFYHOST, false') < 0
      && fn.indexOf('CURLOPT_SSL_VERIFYPEER, true') >= 0
      && fn.indexOf('CURLOPT_SSL_VERIFYHOST, 2') >= 0);
    pass('新：一次性码原子更新、可复用码放行', redeem.indexOf('WHERE id = :code_id AND (is_used = 0 OR reusable = 1)') >= 0
      && redeem.indexOf("if ($updCode->rowCount() !== 1 && (int) ($row['reusable'] ?? 0) !== 1) {") >= 0
      && redeem.indexOf("if ((int) ($row['is_used'] ?? 0) === 1 && (int) ($row['reusable'] ?? 0) !== 1) {") >= 0
      && redeem.indexOf("throw new RuntimeException('兑换码已被使用');") >= 0);
    pass('新：回调先验签再落盘到私密目录', notify.indexOf('hash_equals($sign') >= 0
      && notify.indexOf('file_put_contents(') > notify.indexOf('hash_equals($sign')
      && notify.indexOf('tenonrail_private_storage_dir(') >= 0
      && notify.indexOf('notify_url.log') >= 0
      && notify.indexOf('> 300') >= 0);
    const stateAt = notify.indexOf('SELECT state FROM orders WHERE out_trade_no = ?');
    const paidAt = notify.indexOf("if ((string) $stateStmt->fetchColumn() === '1') {");
    const successAt = notify.indexOf("die('SUCCESS');", paidAt);
    const windowSec = notify.indexOf("if (abs(time() - (int) ($data['timestamp'] ?? 0)) > 300) {");
    const windowMs = notify.indexOf("if (abs(time() - (int) (((int) ($data['timestamp'] ?? 0)) / 1000)) > 300) {");
    const windowAt = windowSec >= 0 ? windowSec : windowMs;
    const fulfillAt = notify.indexOf('if (tenonrail_pay_fulfill_notify(');
    pass('新：验签后查已付 SUCCESS，未付才判时效', stateAt > notify.indexOf('hash_equals($sign')
      && paidAt > stateAt && successAt > paidAt && windowAt > successAt && fulfillAt > windowAt
      && /if \(\(string\) \$stateStmt->fetchColumn\(\) === '1'\) \{\s*die\('SUCCESS'\);\s*\}/.test(notify));
    pass('新：回调带金额第 4 参', notify.indexOf("tenonrail_pay_fulfill_notify($pdo, $outTradeNo, $transactionId, (float) ($data['total_fee'] ?? 0))") >= 0);
    pass('新：fulfill 读现库现算会期', core.indexOf('SELECT user_level, vip_time FROM users WHERE id = ? LIMIT 1 FOR UPDATE') >= 0
      && core.indexOf('abs($notifyAmount - $payAmount) > 0.01') >= 0
      && core.indexOf("tenonrail_pay_calc_target_vip_time((int) ($prevRow['vip_time'] ?? 0), $days)") >= 0
      && /\$newVip = \(int\) \(\$order\['usertype_id'\] \?\? 0\) === 4\s*\? \(int\) \(\$order\['vip_time'\] \?\? 0\)\s*: tenonrail_pay_calc_target_vip_time/.test(core)
      && core.indexOf("$updUser->execute([(int) $order['vip_time'], $userLevel, $buyerId]);") < 0);
  }

  pass('L2 禁出站关证书', !/CURLOPT_SSL_VERIFYPEER,\s*false/.test(fn));
  pass('L2 禁兑换无守卫 UPDATE', !/WHERE id = :code_id AND \(is_used = 0 OR reusable = 1\)/.test(redeem) === false);
  pass('L2 禁回调日志落 webroot', !/__DIR__ \. '\/notify_url\.log'/.test(notify));
  pass('契约：订单幂等保留', core.indexOf("if ((string) ($order['state'] ?? '0') === '1') {") >= 0);
  pass('契约：授予 SQL 原样（channel-plug 锁）', core.indexOf('UPDATE users SET vip_time = ?, user_level = ? WHERE id = ?') >= 0);
  pass('契约：通知仍走 fulfill（channel-plug 锁）', notify.indexOf('tenonrail_pay_fulfill_notify(') >= 0);
  pass('契约：老板 DM 文案链在（vip-pay-debt 锁）', core.indexOf('Y年n月j日') >= 0 && core.indexOf('有效期永久') >= 0);
  pass('契约：退款不调 on_refund（vip-pay-debt 锁）', notify.indexOf('tenonrail_pay_refund_notify') < 0
    && notify.indexOf('tenonrail_promoter_on_refund') < 0);
  pass('契约：httpPost 出口仍在（蓝兔下单锁）', fn.indexOf('function httpPost(') >= 0
    && read('includes/tenonrail_pay_lantu.php').indexOf('$raw = httpPost($api, $payload);') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'security-pay-redeem', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
