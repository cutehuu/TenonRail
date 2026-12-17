'use strict';
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
async function run() {
  /* 《全站真速度优化补充实施方案》刀 K 把这行的两个常数读数换成了真量：
     旧句 `empty: name ? 0 : 1` 只要有页签名就永远报「不空」，正是刀 R 禁止的写死常量冒充读数。
     2026-10-23 同环再补一刀：只按 class 数行时，「面板不存在／还在转圈／真的空／量不到」在现网行里
     全被压成一句 no-content，所以「动态页一直加载中」定性不了。锁跟着翻成
     「empty 来自量到的 seen，且这一行必须同时交出 pending／sh／tries 三个分诊字段」。这是改锁，不是绕闸。 */
  const src = fs.readFileSync(path.join(repoRoot(), 'content', 'js', 'tenonrailContentNav.js'), 'utf8');
  const ok = /tab\.data-first/.test(src) && /empty: seen \? 0 : \(isEmpty \? 1 : -1\)/.test(src)
    && /reason: reason,/.test(src)
    && /pending: lastPending,/.test(src) && /sh: lastSh,/.test(src) && /tries: tries,/.test(src)
    && /'still-loading'/.test(src) && /'no-panel'/.test(src)
    && !/empty: name \? 0 : 1/.test(src) && !/empty: firstMs >= 0 \? 0 : 1/.test(src);
  return { ok: ok, lines: [ok ? '[OK] tab.data-first settlement' : '[FAIL] tab.data-first settlement'] };
}
module.exports = { name: 'locks/app-shell-settlement', run };
