#!/usr/bin/env node
'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 消息滑动曲线 —— 正锁（2026-11-19）
 *
 * 对应拍板 1／2／3。主人 2026-11-19 20:01 的原话：
 *   「滑动曲线还是很奇怪，不是平滑的曲线，也不是逐渐减速，感觉是突然减速，
 *     而且收起的时候不需要逐渐减速」
 *
 * 原来三处都是 `0.3s ease` —— 等于用 CSS 默认值（cubic-bezier(.25,.1,.25,1)），
 * 中段加速、末段长尾减速，观感就是「冲过去突然刹住」。ease 不是设计，是没设计。
 *
 * 行业口径（写进断言，防再退回默认值）：
 *   进入/展开 = decelerate，Material 3 emphasized: cubic-bezier(0.05, 0.7, 0.1, 1)
 *   退出/收起 = accelerate: cubic-bezier(0.3, 0, 1, 1)（收起不许逐渐减速）
 *   Tab 横滑  = standard: cubic-bezier(0.2, 0, 0, 1)，两向同手感
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  const abs = path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function run() {
  const fails = [], lines = [];
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
    if (!ok) fails.push(name);
  }
  const css = read('content/css/moment-detail.css');

  /* 拍板 1：底部面板收起用加速曲线，不许逐渐减速 */
  pass('收起=加速曲线（cubic-bezier(0.3, 0, 1, 1)）',
    /transition:\s*transform\s*0\.22s\s*cubic-bezier\(0\.3,\s*0,\s*1,\s*1\)/.test(css));
  pass('防：!/收起退回默认 ease/（0.3s ease 就是「突然减速」的根源）',
    !/transition:\s*transform\s*0?\.3s\s*ease\b/.test(css));

  /* 拍板 1：展开用减速曲线 */
  pass('展开=减速曲线（cubic-bezier(0.05, 0.7, 0.1, 1)）',
    /\.share-panel\.show\s*\{[\s\S]{0,600}cubic-bezier\(0\.05,\s*0\.7,\s*0\.1,\s*1\)/.test(css));

  /* 拍板 2：列表项进场同口径 */
  pass('列表进场动画=减速曲线 0.28s',
    /animation:\s*slideUp\s*0\.28s\s*cubic-bezier\(0\.05,\s*0\.7,\s*0\.1,\s*1\)/.test(css));
  pass('防：!/进场仍用默认 ease/', !/animation:\s*slideUp\s*0\.3s\s*ease\b/.test(css));

  /* 拍板 3：Tab 横滑 */
  pass('Tab 横滑=standard 曲线 0.26s',
    /transition:\s*transform\s*0\.26s\s*cubic-bezier\(0\.2,\s*0,\s*0,\s*1\)/.test(css));

  return { ok: fails.length === 0, fails: fails, lines: lines };
}

module.exports = { name: 'message-motion-curve-heart', run: run };
if (require.main === module) {
  const outcome = run();
  outcome.lines.forEach(function (line) { console.log(line); });
  process.exitCode = outcome.ok ? 0 : 1;
}
