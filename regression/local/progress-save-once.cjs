'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;

/**
 * 播放进度一次写入。已开刀：UPDATE 在 SELECT visit_id 之前。
 * 同一秒进度没变时 rowCount 为 0，有行则返回，不 INSERT。
 *
 * 防：!/SELECT visit_id FROM ypvisits WHERE user_id = :uid AND page_id = :pid LIMIT 1/ 防每次保存先读再写。
 * 防：!/$stmt = $pdo->prepare('SELECT visit_id FROM ypvisits WHERE user_id = :uid AND page_id = :pid LIMIT 1');/
 * 防：!/rowCount()/
 * 防：!/SELECT zongmc FROM yp/ 防首存丢掉标题查询。
 * 目标字面（落刀后须在产品里）：UPDATE ypvisits SET play_progress = :prog, visit_time = NOW() WHERE user_id = :uid AND page_id = :pid
 * $upd->rowCount()
 * INSERT INTO ypvisits
 * 第二入口 content/sync/syncEngine.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(ROOT, rel), rel), 'utf8');
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const src = read('includes/media/play_progress.php');
  const sel = src.indexOf('SELECT visit_id FROM ypvisits WHERE user_id = :uid AND page_id = :pid LIMIT 1');
  const upd = src.indexOf('UPDATE ypvisits SET play_progress = :prog, visit_time = NOW() WHERE user_id = :uid AND page_id = :pid');
  const rc = src.indexOf('if ($upd->rowCount() > 0)');
  pass('热路径：UPDATE 在 SELECT visit_id 之前', upd >= 0 && sel > upd && rc > upd && rc < sel);
  pass('防：!/SELECT visit_id 出现在 UPDATE 之前/', !(sel >= 0 && upd > sel));
  pass('L2 禁旧：!/SELECT visit_id[\\s\\S]{0,120}UPDATE ypvisits/', !/SELECT visit_id[\s\S]{0,120}UPDATE ypvisits/.test(src));
  pass('L2 禁旧：!/rowCount() 之后再 prepare UPDATE/', !/rowCount\(\)[\s\S]{0,40}prepare\('UPDATE/.test(src));
  pass('调用方仍进 tenonrailProgressSave',
    read('api/library/progress.php').indexOf('tenonrailProgressSave(') >= 0
    && read('sync/tenonrail_sync_push_core.php').indexOf('tenonrailProgressSave(') >= 0);
  pass('拉取不在本刀', src.indexOf('function tenonrailProgressPull(') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'progress-save-once', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
