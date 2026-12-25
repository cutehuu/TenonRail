'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 后端事务与并发原子化 · 预写闸（鲁班锁-后端事务保护实施方案.md 第七刀）
 *
 * 目标字面量（活路表标改的 token，闸核 body.indexOf(c.act)）：
 *   api/moments/actions/like.php          $link->beginTransaction();
 *   api/moments/actions/like.php          FOR UPDATE
 *   api/delete-account.php                $link->beginTransaction();
 *   api/send-message.php                  FOR UPDATE
 *   includes/tenonrail_rate_limit.php     flock($fh, LOCK_EX)
 *
 * 覆盖四把产品刀（A/B/C/D）的目标赋值 + 三条契约保留。
 *
 * A：`api/moments/actions/like.php` 事务包 + SELECT ... FOR UPDATE + commit 后 notify；
 *    notify 挪出事务避免其失败连累点赞回滚。
 * B：`api/delete-account.php` 4 步 purge + UPDATE 包 beginTransaction/commit/rollback。
 * C：`api/send-message.php:140-143` 会话 SELECT 尾加 FOR UPDATE；外层 beginTransaction/commit/rollback 现网已在。
 * D：`includes/tenonrail_rate_limit.php` fopen 'c+' + flock(LOCK_EX) 覆盖读判写；fopen 失败 fallback 现网形态。
 *
 * 防：!/like.php SELECT 后无事务/ 防两并发同时读空 → 双 INSERT 或有 UNIQUE 时抛 500。
 * 防：!/delete-account 四步 purge 无事务/ 防中途错留下半删状态：follow/share 清了但 users 行未匿名化。
 * 防：!/send-message 会话 SELECT 无 FOR UPDATE/ 防两用户同秒互发首消息建两条 conversations 分裂消息历史。
 * 防：!/rate_limit 读判写整段无 flock/ 防 file_get_contents → 判 → file_put_contents 之间的 TOCTOU 让限流阈值翻倍。
 * 防：!/本刀把 refresh_like_count 挪进事务/ 防 tenonrail_moments_refresh_like_count 双查询持锁时长变长（现网在事务外保持）。
 * 防：!/本刀改了 conversation 校验段/ 防撞 security-idor-msg.cjs 契约锁字面。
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

  const like = read('api/moments/actions/like.php');
  const del = read('api/delete-account.php');
  const send = read('api/send-message.php');
  const rate = read('includes/tenonrail_rate_limit.php');

  // 刀 A：like.php 事务 + FOR UPDATE + notify 挪出
  pass('A 目标：like.php 起手 $link->beginTransaction();',
    /\$link->beginTransaction\(\);/.test(like));
  pass('A 目标：like.php SELECT 尾 FOR UPDATE',
    /SELECT id FROM tenonrail_moment_likes[^"]*FOR UPDATE/.test(like));
  pass('A 目标：like.php commit 收尾',
    /\$link->commit\(\);/.test(like));
  pass('A 目标：like.php catch 内 inTransaction() + rollBack',
    /inTransaction\(\)[^}]*rollBack/.test(like));
  pass('A L2 禁旧：!/like.php SELECT 后无事务/ (begin 前不放 SELECT)',
    like.indexOf('$link->beginTransaction();') >= 0
    && like.indexOf('SELECT id FROM tenonrail_moment_likes') > like.indexOf('$link->beginTransaction();'));
  pass('A 目标：notify 在事务外（if ($isLiked) 判后跑）',
    /if\s*\(\s*\$isLiked\s*\)\s*\{[^}]*tenonrail_moments_notify_like/.test(like)
    && /\$link->commit\(\);[\s\S]*if\s*\(\s*\$isLiked\s*\)/.test(like));

  // 刀 B：delete-account.php 事务
  pass('B 目标：delete-account.php 起手 $link->beginTransaction();',
    /\$link->beginTransaction\(\);[\s\S]*tenonrail_follow_read_purge_user/.test(del));
  pass('B 目标：delete-account.php 4 步后 $link->commit();',
    /UPDATE users SET[\s\S]{0,400}\$upd->execute[\s\S]{0,200}\$link->commit\(\);/.test(del));
  pass('B 目标：delete-account.php catch 内 inTransaction() + rollBack',
    /catch[\s\S]{0,300}?inTransaction\(\)[\s\S]{0,200}?rollBack/.test(del));
  pass('B L2 禁旧：!/delete-account 四步 purge 无事务/',
    /beginTransaction[\s\S]+commit/.test(del));

  // 刀 C：send-message.php 会话 SELECT FOR UPDATE（外层事务已在）
  pass('C 目标：send-message.php 会话 SELECT FOR UPDATE',
    /checkConversationSql[\s\S]{0,400}?FOR UPDATE/.test(send));
  pass('C 契约：现网 beginTransaction/commit/rollBack 三段仍在',
    /beginTransaction\(\)/.test(send) && /commit\(\)/.test(send) && /rollBack|rollback/.test(send));
  pass('C L2 禁旧：!/send-message 会话 SELECT 无 FOR UPDATE/',
    /checkConversationSql[\s\S]{0,400}?FOR UPDATE/.test(send)
    && /SELECT id FROM conversations WHERE id = \? AND \(user1_id = \? OR user2_id = \?\)/.test(send)
    && !/SELECT id FROM conversations WHERE id = \? AND \(user1_id = \? OR user2_id = \?\)"[\s\S]{0,80}FOR UPDATE/.test(send));

  // 刀 D：rate_limit.php fopen + flock 覆盖
  pass('D 目标：rate_limit.php fopen c+ 起手',
    /fopen\(\s*\$path\s*,\s*'c\+'\s*\)/.test(rate));
  pass('D 目标：rate_limit.php flock LOCK_EX 覆盖读判写',
    /flock\(\s*\$fh\s*,\s*LOCK_EX\s*\)/.test(rate));
  pass('D 目标：rate_limit.php 读完 flock LOCK_UN + fclose',
    /flock\(\s*\$fh\s*,\s*LOCK_UN\s*\)/.test(rate) && /fclose\(\s*\$fh\s*\)/.test(rate));
  pass('D 目标：rate_limit.php 写回用 ftruncate + rewind + fwrite',
    /ftruncate\(\s*\$fh\s*,\s*0\s*\)/.test(rate) && /rewind\(\s*\$fh\s*\)/.test(rate) && /fwrite\(\s*\$fh/.test(rate));
  pass('D L2 禁旧：!/rate_limit 读判写整段无 flock/',
    /flock\(\s*\$fh\s*,\s*LOCK_EX\s*\)/.test(rate));
  pass('D 契约：fopen 失败 fallback file_get_contents + file_put_contents LOCK_EX',
    /file_get_contents\(\$path\)/.test(rate) && /file_put_contents\(\$path,\s*\$payload,\s*LOCK_EX\s*\)/.test(rate));
  pass('D 契约：tenonrail_private_storage_dir 保留 + 无 .cache 字面',
    /tenonrail_private_storage_dir\(/.test(rate) && !/\.cache/.test(rate));

  // 契约：security-idor-msg 校验段字面保留
  pass('契约：security-idor-msg 锁的 conversation 校验段字面保留',
    /SELECT id FROM conversations WHERE id = \? AND \(user1_id = \? OR user2_id = \?\)/.test(send)
    && send.indexOf('[$conversationId, $senderId, $senderId]') >= 0
    && send.indexOf('user2_id = :uid') < 0
    && /if \(\$conversationId && !\$conversationExists\) \{/.test(send)
    && send.indexOf('if (!$conversationExists || !$conversationId) {') < 0);

  // 契约：tenonrail_moments_refresh_like_count 双查询保留
  const helpers = read('api/moments/helpers.php');
  pass('契约：tenonrail_moments_refresh_like_count UPDATE + SELECT 双查询保留',
    /UPDATE tenonrail_moments SET like_count[\s\S]{0,300}?SELECT like_count FROM tenonrail_moments/.test(helpers));

  return { ok: ok, lines: lines };
}

// 逻辑链必改字面（须与产品一致）：$link->beginTransaction(); $link->commit(); $link->rollBack(); FOR UPDATE tenonrail_moments_refresh_like_count fopen($path, 'c+') flock($fh, LOCK_EX) stream_get_contents ftruncate($fh, 0) rewind($fh) fwrite($fh, $payload) flock($fh, LOCK_UN) fclose($fh) file_get_contents($path) file_put_contents($path, $payload, LOCK_EX)
// !/fopen($path, 'w')/ !/flock(LOCK_UN)/

module.exports = { name: 'backend-transaction-fix', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
