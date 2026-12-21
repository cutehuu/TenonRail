#!/usr/bin/env node
'use strict';
/**
 * qa_local 的 gate 断点解释器（2026-11-23）
 *
 * 为什么有这件：交接时主人问「断点续跑现在真的能实现了是吧」——这种问题不该靠「我改过代码」回答，
 * 得能当场算出「下一轮 resume 会跳过哪几个门、为什么」。本件读 `.qa-gates.json`（跨轮持久账），
 * 用与编排器**同一份** scopes 与指纹算法复算，逐门给结论。
 *
 * 用法：
 *   node scripts/tenonrail-qa-gates-explain.cjs           人读
 *   node scripts/tenonrail-qa-gates-explain.cjs --json    机器读
 *
 * 退出码：0＝所有上次 ok 且输入未变的门都会被跳过（或压根没有 ok 的门可跳）；
 *         1＝有门「上次 ok、指纹也已知、却没被判跳过」——那是判据出了偏差，要查。
 */
const fs = require('fs');
const path = require('path');
const lib = require('./lib/tenonrail-qa-gate-skip.cjs');

const ROOT = path.resolve(__dirname, '..');
const LEDGER = path.join(ROOT, 'docs', 'plan-exec', '发布记录', '.qa-gates.json');

function main() {
  const argv = process.argv.slice(2);
  let led = { gates: {}, inputs: {} };
  let exists = true;
  try { led = JSON.parse(fs.readFileSync(LEDGER, 'utf8')); } catch (e) { exists = false; }

  const rows = lib.explainGates(led, null);
  const skips = rows.filter(function (r) { return r.skip; });
  const wouldRun = rows.filter(function (r) { return !r.skip; });

  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({ ledger: LEDGER, exists: exists, at: led.at || '', rows: rows }, null, 2));
    return 0;
  }

  console.log('[qa-gates] 账：' + (exists ? LEDGER + '（' + (led.at || '无 at') + '）' : '不存在（首次跑，没有可跳的门）'));
  rows.forEach(function (r) {
    console.log('  ' + (r.skip ? '[跳过]' : '[要跑]') + ' ' + r.gate
      + '　上次=' + r.prevGate
      + '　输入' + (r.known ? '已知' : '未知')
      + (r.skip ? '（指纹未变）' : ''));
  });
  console.log('[qa-gates] 会跳过 ' + skips.length + ' 门／要跑 ' + wouldRun.length + ' 门');
  if (skips.length) console.log('[qa-gates] 跳过：' + skips.map(function (r) { return r.gate; }).join('、'));

  /* 自洽检查：凡是「上次 ok 且指纹已知且相等」却没被判跳过的，就是判据偏差 */
  const bad = rows.filter(function (r) {
    return r.prevGate === 'ok' && r.known && r.skip !== true && String(r.prevInput) === String(r.curInput);
  });
  if (bad.length) {
    console.log('[qa-gates] 判红：以下门满足跳过条件却没被跳过 —— ' + bad.map(function (r) { return r.gate; }).join('、'));
    return 1;
  }
  return 0;
}

process.exit(main());
