'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 安全批 A · 私信读写双越权归属校验（H3/A3）
 * 改：api/get-messages.php `$directConvSql = "SELECT id FROM conversations WHERE id = :conversationId";`
 * 改：api/get-messages.php `if (empty($conversationIds) && $conversationId > 0) {`
 * 改：api/get-messages.php `$conversationIds[] = $conversationId;`
 * 改：api/send-message.php `$verifyConversationSql = "SELECT id FROM conversations WHERE id = :conversationId";`
 * 改：api/send-message.php `if (!$conversationExists || !$conversationId) {`
 * 防：!/\$conversationIds\[\] = \$conversationId;/ 读兜底直采整数 id 不得回。
 * 防：!/WHERE id = :conversationId";/ 裸会话直查不得回（读与写都要带归属）。
 * 防：!/user2_id = :uid/ 归属不得再写成重复命名占位符（native PDO 会 HY093，详情 500）。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const phase = 'after';
const guardRe = /AND \(user1_id = :uid OR user2_id = :uid\)/;

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const gm = read('api/get-messages.php');
  const sm = read('api/send-message.php');

  if (phase === 'before') {
    pass('旧：读会话直查无归属', gm.indexOf('$directConvSql = "SELECT id FROM conversations WHERE id = :conversationId";') >= 0
      && !guardRe.test(gm));
    pass('旧：读兜底直采整数 id', gm.indexOf('if (empty($conversationIds) && $conversationId > 0) {') >= 0
      && gm.indexOf('$conversationIds[] = $conversationId;') >= 0);
    pass('旧：写会话只查存在', sm.indexOf('$verifyConversationSql = "SELECT id FROM conversations WHERE id = :conversationId";') >= 0
      && !guardRe.test(sm));
    pass('旧：写非法会话并入找建分支', sm.indexOf('if (!$conversationExists || !$conversationId) {') >= 0);
    pass('旧：两处均无 403 文案', gm.indexOf('无权访问该会话') < 0 && sm.indexOf('无权访问该会话') < 0);
  } else {
    pass('新：读带归属', gm.indexOf('SELECT id FROM conversations WHERE id = ? AND (user1_id = ? OR user2_id = ?)') >= 0
      && gm.indexOf('[$conversationId, $userId, $userId]') >= 0
      && gm.indexOf('[$userId, $targetUserId, $targetUserId, $userId]') >= 0
      && gm.indexOf('user2_id = :uid') < 0);
    pass('新：读兜底换 403', gm.indexOf('$conversationIds[] = $conversationId;') < 0
      && gm.indexOf('无权访问该会话') >= 0);
    pass('新：写带归属', sm.indexOf('SELECT id FROM conversations WHERE id = ? AND (user1_id = ? OR user2_id = ?)') >= 0
      && sm.indexOf('[$conversationId, $senderId, $senderId]') >= 0
      && sm.indexOf('user2_id = :uid') < 0);
    pass('新：写非法会话 403 回滚', sm.indexOf('if ($conversationId && !$conversationExists) {') >= 0
      && sm.indexOf('$link->rollBack();') >= 0
      && sm.indexOf('无权访问该会话') >= 0
      && sm.indexOf('if (!$conversationId) {') >= 0
      && sm.indexOf('if (!$conversationExists || !$conversationId) {') < 0);
  }

  pass('L2 禁读兜底直采 id', !/\$conversationIds\[\]\s*=\s*\$conversationId;/.test(gm));
  pass('L2 禁裸会话直查', !/WHERE id = :conversationId";/.test(gm) && !/WHERE id = :conversationId";/.test(sm));
  pass('L2 禁同一命名占位符写两次', !/user2_id = :uid/.test(gm) && !/user2_id = :uid/.test(sm));
  pass('契约：限读 500 在', gm.indexOf('$messageLimit = 500;') >= 0);
  pass('契约：敏感词入口在', sm.indexOf('checkSensitiveWords(') >= 0);
  pass('契约：会话唯一性 min/max 保留', sm.indexOf('$user1Id = min($senderId, $receiverId);') >= 0
    && sm.indexOf('$user2Id = max($senderId, $receiverId);') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'security-idor-msg', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
