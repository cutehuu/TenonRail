#!/usr/bin/env node
'use strict';
/**
 * SEC-ESCAPE-4 独立反证（不依赖任何一次变异运行的记忆，可随时复跑）
 *
 * 验三件事：
 *   ① **修复在源码位真的存在**（不是只改了套件让断言变绿）；
 *   ② **套件里的锁真的存在**（防止有人把断言删掉，让回归悄悄通过）；
 *   ③ **两个套件现在跑绿**（修复没弄坏原有 29 / 24 条）。
 *
 * 用法：node docs/wip/_int/_sec-escape-counterproof.cjs
 * 退出：0 全绿；1 有红。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const NM = 'content/js/notificationModule.js';
const LIB = 'content/js/tenonrailLibrary.js';
const SUITE_NM = 'regression/local/notifications.cjs';
const SUITE_LIB = 'regression/local/library.cjs';

function read(rel) {
  const p = path.join(ROOT, rel);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

const lines = [];
let ok = 0;
let bad = 0;
function ck(name, cond, extra) {
  if (cond) { ok += 1; lines.push('[OK] ' + name); return; }
  bad += 1;
  lines.push('[FAIL] ' + name + (extra ? '  ← ' + extra : ''));
}
function count(hay, needle) { return String(hay).split(needle).length - 1; }

const nm = read(NM);
const lib = read(LIB);
const suiteNm = read(SUITE_NM);
const suiteLib = read(SUITE_LIB);

ck('文件齐备（2 产品件 + 2 套件）', [nm, lib, suiteNm, suiteLib].every(function (s) { return s.length > 1000; }));

/* ── ① notifications：URL 位 3 处 encodeURIComponent（COMMENT 两分支 + LIKE 一支）── */
ck('notifications：href 三处都走 encodeURIComponent',
  count(nm, 'encodeURIComponent(String(notif.') === 3,
  '实测 ' + count(nm, 'encodeURIComponent(String(notif.') + ' 处');

/* 属性位：data-moment-id / data-comment-id 都包了 escapeHtml */
ck('notifications：data-moment-id 走 escapeHtml',
  count(nm, 'data-moment-id="\' + escapeHtml(notif.moment_id') >= 1);
ck('notifications：data-comment-id 走 escapeHtml',
  count(nm, 'data-comment-id="\' + escapeHtml(notif.parent_comment_id') >= 1);

/* 反证：不许再有裸拼（旧形态） */
ck('notifications：不得回退成裸拼 data-moment-id',
  count(nm, 'data-moment-id="\' + (notif.moment_id') === 0);
ck('notifications：不得回退成裸拼 href id',
  count(nm, "'/moment-detail.php?id=' + notif.moment_id") === 0
  && count(nm, "'/comment-detail.php?id=' + notif.parent_comment_id") === 0);

/* 时间兜底 */
ck('notifications：formatTime 有脏值兜底（isNaN + 空串）',
  /if \(!timeStr \|\| isNaN\(time\.getTime\(\)\)\) return ''/.test(nm));

/* ── ② library：escapeHtml 五字符全转 + data-pl-id 转义 ── */
ck('library：escapeHtml 转双引号',
  /\.replace\(\/"\/g, '&quot;'\)/.test(lib));
ck('library：escapeHtml 转单引号',
  /\.replace\(\/'\/g, '&#39;'\)/.test(lib));
ck('library：data-pl-id 走 escapeHtml',
  count(lib, 'data-pl-id="\' + escapeHtml(pl.id)') === 1);
ck('library：不得回退成裸拼 data-pl-id',
  count(lib, 'data-pl-id="\' + pl.id + ') === 0);

/* ── ③ 套件里的锁必须存在（删断言即红）── */
ck('套件锁：notifications 含「属性位」断言',
  suiteNm.indexOf('属性位：moment_id / comment_id 带引号时') >= 0);
ck('套件锁：notifications 含「URL 位百分号编码」断言',
  suiteNm.indexOf('URL 位：id 必须百分号编码') >= 0);
ck('套件锁：notifications 含「脏时间不吐 Invalid Date」断言',
  suiteNm.indexOf('时间：脏时间串不吐 Invalid Date') >= 0);
ck('套件锁：library 含「pl.id 属性位」断言',
  suiteLib.indexOf('属性位：pl.id 带引号时') >= 0);
ck('套件锁：library 含「引号必须转实体」断言',
  suiteLib.indexOf('文本位：听单名里的引号必须转成实体') >= 0);

/* ── ④ 两个套件跑绿 + 断言条数没缩水 ── */
function runSuite(file) {
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, file)], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const out = String(r.stdout || '') + String(r.stderr || '');
  return { status: r.status, okN: (out.match(/^\[OK\]/gm) || []).length, failN: (out.match(/^\[FAIL\]/gm) || []).length };
}
const rNm = runSuite(SUITE_NM);
const rLib = runSuite(SUITE_LIB);
ck('notifications 套件跑绿且断言数 ≥ 32（原 29 + 新 3）',
  rNm.status === 0 && rNm.failN === 0 && rNm.okN >= 32, 'ok=' + rNm.okN + ' fail=' + rNm.failN);
ck('library 套件跑绿且断言数 ≥ 26（原 24 + 新 2）',
  rLib.status === 0 && rLib.failN === 0 && rLib.okN >= 26, 'ok=' + rLib.okN + ' fail=' + rLib.failN);

lines.forEach(function (l) { console.log(l); });
console.log('');
console.log('[SEC-ESCAPE-4 反证] ' + ok + '/' + (ok + bad) + (bad ? ' 有红 ' + bad : ' 全绿'));
process.exit(bad ? 1 : 0);
