'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;

/**
 * 点赞/评论通知表存在性。已开刀：SHOW TABLES 只留在 tenonrail_moments_notify_table_ready。
 *
 * 防：!/$checkTable = $link->query("SHOW TABLES LIKE 'tenonrail_like_notifications'");/ 防点赞通知每次查表。
 * 防：!/$checkTable = $link->query("SHOW TABLES LIKE 'tenonrail_comment_notifications'");/ 防评论通知每次查表。
 * 防：!/rowCount()/ 防把 rowCount() 为 0 记成表已存在。
 * 目标字面（落刀后须在产品里）：tenonrail_moments_notify_table_ready($link, 'tenonrail_like_notifications')
 * static $seen
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(ROOT, rel || ''), rel), 'utf8');
}

function fnBody(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) return '';
  const brace = src.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return '';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const src = read('api/moments/helpers.php');
  const likeBody = fnBody(src, 'tenonrail_moments_notify_like');
  const commentBody = fnBody(src, 'tenonrail_moments_notify_comment');
  const readyBody = fnBody(src, 'tenonrail_moments_notify_table_ready');
  pass('点赞通知不再直接 SHOW TABLES',
    likeBody.indexOf('SHOW TABLES') < 0
    && likeBody.indexOf("tenonrail_moments_notify_table_ready($link, 'tenonrail_like_notifications')") >= 0);
  pass('评论通知不再直接 SHOW TABLES',
    commentBody.indexOf('SHOW TABLES') < 0
    && commentBody.indexOf("tenonrail_moments_notify_table_ready($link, 'tenonrail_comment_notifications')") >= 0);
  pass('L2 禁点赞函数内再查表',
    !/\$checkTable = \$link->query\("SHOW TABLES LIKE 'tenonrail_like_notifications'"\);/.test(likeBody));
  pass('L2 禁评论函数内再查表',
    !/\$checkTable = \$link->query\("SHOW TABLES LIKE 'tenonrail_comment_notifications'"\);/.test(commentBody));
  pass('SHOW TABLES 只留在 helper',
    readyBody.indexOf("SHOW TABLES LIKE 'tenonrail_like_notifications'") >= 0
    && readyBody.indexOf("SHOW TABLES LIKE 'tenonrail_comment_notifications'") >= 0);
  pass('缺表不记 seen',
    readyBody.indexOf('rowCount() > 0') >= 0
    && readyBody.indexOf('$seen[$table] = true') > readyBody.indexOf('rowCount() > 0'));
  pass('调用方仍转调',
    read('api/moments/actions/like.php').indexOf('tenonrail_moments_notify_like(') >= 0
    && read('api/moments/actions/comment.php').indexOf('tenonrail_moments_notify_comment(') >= 0);
  pass('部署名单已有 helpers',
    read('scripts/deploy-native-app-server.cjs').indexOf("'api/moments/helpers.php'") >= 0
    && read('regression/manifests/web-hotfiles.cjs').indexOf("'api/moments/helpers.php'") >= 0);
  pass('自己点自己仍提前 return',
    likeBody.indexOf('if ($likerId == $ownerId)') >= 0
    && likeBody.indexOf('return;') > likeBody.indexOf('if ($likerId == $ownerId)'));

  const out = vm.runInNewContext([
    'function ready(seen, table, rowCount) {',
    '  if (seen[table] === true) return true;',
    '  if (rowCount > 0) { seen[table] = true; return true; }',
    '  return false;',
    '}',
    'var seen = {};',
    'var first = ready(seen, "tenonrail_like_notifications", 1);',
    'var second = ready(seen, "tenonrail_like_notifications", 0);',
    'var miss = ready(seen, "tenonrail_comment_notifications", 0);',
    '({ first: first, second: second, miss: miss, hit: seen.tenonrail_like_notifications });'
  ].join('\n'), {}, { timeout: 1000 });
  pass('static $seen', out.first === true && out.second === true && out.miss === false && out.hit === true);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'notify-table-ready', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}

// 防：!/$seen[$table] = true/ 禁止岔路。

// 逻辑链必改：tenonrail_moments_notify_table_ready($link, 'tenonrail_comment_notifications')
