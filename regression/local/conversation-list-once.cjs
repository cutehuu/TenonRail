'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
// regression/local/conversation-list-once.cjs
// 活路动作名：conversationListOnce
// 防：!/INSERT INTO conversations/　防：!/DELETE FROM conversations/　防：!/$convStmt->execute/
//   （这三条字面按 §4.2-119C/119D 裸形登记；跑起来用的是下面 pass 里对产品体的正则形态，中文与裸标识不算反锁）
// 正锁字面：c.last_message / c.id AS conversation_id / c.user1_id / c.user2_id / c.user1_unread_count / c.user2_unread_count / intval / loadMessageList
// 状态位：开刀当天只把 OPENED 从 false 翻成 true，下面每条断言一字不改。
// 2026-11-01 N2 9a：出口收 tenonrail_api_json 后，401 与 conversations 键两条锚随形态改钉，语义不变。
// vm 是主反锁：布尔全部由真文件字节算出；`!/` 正则只锁固定形态，不替代 vm。

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const OPENED = true;

function read(rel) {
  return fs.readFileSync(path.join(baseFor(path.join(__dirname, '..', '..'), rel), rel), 'utf8');
}

// 截取口径：本刀产品件是 PHP 顶层脚本，没有 function 声明可截，产品函数体＝整个文件字节。
// 两段用 indexOf 锚取，不靠花括号深度（字符串/注释内花括号不计入深度，本套件根本不数深度）：
//   SELECT 列清单 = 从 `$sql = "SELECT` 到第一个 `\n                FROM `（只有这段能证「列已进主查询」）
//   SQL 字面全段  = 从 `$sql = "SELECT` 到 `DESC";`（数占位符用这段）
//   循环段        = 从 `// 查询数据库获取真实的 conversation_id` 到 `$conversations[] = $row;`
// 列清单不拿整条 SQL 核：`c.user1_id` 本来就在 JOIN 与 WHERE 里，拿全段核会让未开刀态也判「已带列」。
function sliceSelectList(src) {
  const a = src.indexOf('$sql = "SELECT');
  const b = src.indexOf('\n                FROM ', a);
  return a >= 0 && b > a ? src.slice(a, b) : '';
}

function sliceSql(src) {
  const a = src.indexOf('$sql = "SELECT');
  const b = src.indexOf('DESC";');
  return a >= 0 && b > a ? src.slice(a, b + 5) : '';
}

function sliceLoop(src) {
  const a = src.indexOf('// 查询数据库获取真实的 conversation_id');
  const b = src.indexOf('$conversations[] = $row;');
  return a >= 0 && b > a ? src.slice(a, b) : '';
}

function conversationListOnce(src, list, deploy) {
  const sel = sliceSelectList(src);
  const sql = sliceSql(src);
  const loop = sliceLoop(src);
  const cols = ['c.user1_id', 'c.user2_id', 'c.user1_unread_count', 'c.user2_unread_count'];
  return vm.runInNewContext(
    '({ mainHasId: mainHasId, mainHasCols: mainHasCols, qmark: qmark, oldInner: oldInner,' +
      ' oldExecute: oldExecute, oldVars: oldVars, tempId: tempId, guest: guest,' +
      ' emptyList: emptyList, fetchOnce: fetchOnce, hasLoad: hasLoad, listed: listed,' +
      ' writes: writes, drops: drops })',
    {
      mainHasId: /c\.id\s+AS\s+conversation_id/i.test(sel),
      mainHasCols: cols.every(function (t) { return sel.indexOf(t) >= 0; }),
      qmark: (sql.match(/\?/g) || []).length,
      oldInner: loop.indexOf('SELECT id, user1_id, user2_id, user1_unread_count, user2_unread_count FROM conversations') >= 0,
      oldExecute: /\$convStmt\s*->\s*execute\s*\(/.test(loop),
      oldVars: /\$db_user[12]_(id|unread)/.test(loop),
      tempId: src.indexOf("$user1_id . '_' . $user2_id") >= 0,
      guest: src.indexOf("tenonrail_api_json(['success' => false, 'error' => '请先登录'], 401)") >= 0,
      emptyList: src.indexOf("tenonrail_api_json(['conversations' => $conversations])") >= 0,
      fetchOnce: list.indexOf('api/get-conversations.php') >= 0,
      hasLoad: list.indexOf('loadMessageList') >= 0,
      listed: deploy.indexOf("'api/get-conversations.php',") >= 0,
      writes: /INSERT\s+INTO\s+conversations/.test(src),
      drops: /DELETE\s+FROM\s+conversations/.test(src)
    }
  );
}

function run() {
  const fails = [];
  const lines = [];
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
    if (!ok) fails.push(name);
  }
  const src = read('api/get-conversations.php');
  const list = read('content/js/messageListModule.js');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const got = conversationListOnce(src, list, deploy);

  // 两态都锁的形状：这个只读列表接口永不许写库
  pass('L2 禁写库', !/INSERT\s+INTO\s+conversations\b/.test(src));
  pass('L2 禁删表', !/DELETE\s+FROM\s+conversations\b/.test(src));
  // 逐行再查不许留给下一任：未开刀它还在，开刀后必须为假
  pass('L2 禁旧：逐行 execute 不得留到开刀后', !/\$convStmt\s*->\s*execute\s*\(/.test(src) || !OPENED);

  // 状态位一致：OPENED 翻 true 即「主查询已带五字段、循环已清」
  pass('主查询带 c.id AS conversation_id', got.mainHasId === OPENED);
  pass('主查询带四列 user1_id/user2_id/两边未读', got.mainHasCols === OPENED);
  pass('循环不再逐行 prepare 同一张表', got.oldInner === !OPENED);
  pass('循环不再逐行 execute', got.oldExecute === !OPENED);
  pass('循环不残留 $db_user*_ 中转变量', got.oldVars === !OPENED);

  // 主查询新增列一律裸列名，SELECT 段占位符改前后都只许 6 个
  pass('主查询占位符仍 6 个', got.qmark === 6);

  // 不改的三样：临时号兜底、401、最终 JSON 键，加调用侧两件
  pass('临时号字面仍在（改后为不可达兜底，见方案 §论证）', got.tempId === true);
  pass('未登录仍 401', got.guest === true);
  pass('空列表仍是 conversations 键', got.emptyList === true);
  pass('列表仍只 fetch 这一次接口', got.fetchOnce === true && got.hasLoad === true);
  pass('发版名单仍有 get-conversations.php', got.listed === true);
  return { ok: fails.length === 0, lines: lines, fails: fails };
}

module.exports = { name: 'conversation-list-once', run: run, conversationListOnce: conversationListOnce };
