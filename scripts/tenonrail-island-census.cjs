#!/usr/bin/env node
'use strict';
/**
 * 重写摸底清单开头的岛数。已接入只认尾清单里的 *-island.js。
 *
 *   node scripts/tenonrail-island-census.cjs
 *
 * 版本清单校验结束时也会跑这一次。尾清单出现名单里没有的岛，本命令退出码 1。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TAIL = path.join(ROOT, 'content', 'version-lists', 'js-12-app-tail.php');
const CENSUS = path.join(ROOT, 'docs', 'wip', '_int', 'island-census.json');
const DOC = path.join(ROOT, 'docs', 'wip', '_int', '全站待绞杀模块摸底清单.md');
const END = '<!-- /island-census -->';

function wiredFiles(tail) {
  const out = [];
  const re = /js\/vue-islands\/[A-Za-z0-9._-]*-island\.js/g;
  let m;
  while ((m = re.exec(tail))) {
    if (out.indexOf(m[0]) < 0) out.push(m[0]);
  }
  return out;
}

function render(census, tail) {
  const wired = wiredFiles(tail);
  const known = {};
  census.islands.forEach(function (row) { known[row.file] = row.name; });
  const done = [];
  const unknown = [];
  wired.forEach(function (file) {
    if (known[file]) done.push(known[file]);
    else unknown.push(file);
  });
  const left = census.islands.filter(function (row) {
    return wired.indexOf(row.file) < 0;
  }).map(function (row) { return row.name; });
  const lines = [];
  lines.push(
    '已接入 ' + done.length + ' 座'
    + (done.length ? '：' + done.join('、') : '')
    + '。还剩 ' + left.length + ' 座'
    + (unknown.length ? '。尾清单另有未登记 ' + unknown.join('、') : '')
    + '。合计 ' + (done.length + left.length + unknown.length) + ' 座。'
  );
  lines.push('还剩：' + (left.length ? left.join('、') : '无') + '。');
  lines.push('不单建岛：' + (census.notIslands || '') + '一座岛等于一块会单独打开的面板或浮层。');
  lines.push('本段由 node scripts/tenonrail-island-census.cjs 按 content/version-lists/js-12-app-tail.php 重写，不要手改。');
  lines.push(END);
  return { text: lines.join('\n') + '\n', unknown: unknown };
}

function update() {
  const census = JSON.parse(fs.readFileSync(CENSUS, 'utf8'));
  const tail = fs.readFileSync(TAIL, 'utf8');
  const doc = fs.readFileSync(DOC, 'utf8');
  const rendered = render(census, tail);
  const endAt = doc.indexOf(END);
  const rest = endAt < 0 ? doc.replace(/^\uFEFF?/, '') : doc.slice(endAt + END.length).replace(/^\n/, '');
  const next = rendered.text + rest;
  if (next !== doc) fs.writeFileSync(DOC, next);
  return rendered.unknown;
}

if (require.main === module && process.argv.indexOf('--self-check') < 0) {
  const unknown = update();
  if (unknown.length) {
    console.error('[island-census] 尾清单有未登记的岛：' + unknown.join('、'));
    process.exit(1);
  }
  console.log('[island-census] 已写摸底清单首段');
}

module.exports = { update: update };

/* 2026-12-08：补形状自检 —— 本件原先完全无自检。
   范围诚实：只验导出齐全与类型；业务正确性由调用方/落刀自证承担。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('导出 update 可调用（形状自检，不验业务）', typeof update === 'function');
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
