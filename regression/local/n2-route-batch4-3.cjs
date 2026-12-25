'use strict';
/* 防：!/success/（失败体不得仍带成功）；防：!/200错误体/；防：!/$row = false;/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const CONV = 'api/get-conversations.php';
const MSG = 'api/get-messages.php';
const UNREAD = 'api/get-unread-messages.php';
const EXTRA = 'api/work-extras.php';
const CLIENT = 'content/js/messageListModule.js';

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8').replace(/\r\n/g, '\n'); }
function judge(src) {
  const f = [];
  if (src.conv.indexOf("tenonrail_api_error('会话列表加载失败', 500, ['conversations' => [], 'error' => 'conversations_failed']);") < 0) f.push('会话失败体缺 500');
  if (src.conv.indexOf("} catch (PDOException $e) {\n            throw $e;\n        }") < 0) f.push('会话内层 catch 未上抛');
  if (src.msg.indexOf("} catch (Exception $e) {\n                throw $e;\n            }") < 0) f.push('消息屏蔽过滤未上抛');
  if (src.msg.indexOf("'success' => true,") < 0) f.push('消息成功体缺 success');
  if (src.unread.indexOf("tenonrail_api_error('未读消息加载失败', 500, ['unread_count' => 0, 'error' => 'unread_failed']);") < 0) f.push('未读失败体缺 500');
  if (src.extra.indexOf("tenonrail_api_error('资料加载失败', 500, ['error' => 'extras_failed']);") < 0) f.push('作品资料失败体缺 500');
  if (src.extra.indexOf("    $row = false;\n") >= 0) f.push('作品资料仍吞成空成功');
  if (src.client.indexOf("if (data && data.success === false) {\n                return;\n            }") < 0) f.push('客户端未读未拦 success=false');
  return f;
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const src = { conv: read(CONV), msg: read(MSG), unread: read(UNREAD), extra: read(EXTRA), client: read(CLIENT) };
  const f = judge(src);
  pass('F1 会话失败体', f.indexOf('会话失败体缺 500') < 0);
  pass('F2 会话内层上抛', f.indexOf('会话内层 catch 未上抛') < 0);
  pass('F3 消息屏蔽过滤上抛', f.indexOf('消息屏蔽过滤未上抛') < 0 && f.indexOf('消息成功体缺 success') < 0);
  pass('F4 未读失败体', f.indexOf('未读失败体缺 500') < 0);
  pass('F5 作品资料失败体', f.indexOf('作品资料失败体缺 500') < 0 && f.indexOf('作品资料仍吞成空成功') < 0);
  pass('F6 客户端未读拦截', f.indexOf('客户端未读未拦 success=false') < 0);
  if (f.length) f.forEach(function (x) { lines.push('[FAIL] ' + x); });
  const old = { conv: '', msg: '', unread: '', extra: "    $row = false;\n", client: '' };
  pass('F7 负向：旧空成功红', judge(old).length >= 5);
  pass('F8 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch4-3.cjs'),") >= 0);
  pass('L2 禁 会话内层 catch 回退成只记日志', !/} catch \(PDOException \$e\) \{\n            error_log\(/.test(src.conv));
  pass('L2 禁 未读失败体重吞 0', !/unreadCount = 0;\n    notificationCount = 0;/.test(src.unread));
  pass('L2 禁 作品资料重吞成空成功', !/\$row = false;/.test(src.extra));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch4-3', run: run, judge: judge };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
