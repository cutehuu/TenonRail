#!/usr/bin/env node
'use strict';
/**
 * content-overlay-gate · 内容浮层门（窄读守门，2026-11-25 Gap A 修复）
 *
 * 为什么有这件：收口总图纸 §主干 的 `content/js/tenonrailContentOverlay.js` 是跨块文件
 * （首页/发现打开听单都经它），窄读套件认领数=0——唯一真核它的 `ship-spec-lock`
 * 是 wide 扫描型（按设计不登记 reads、不参与按文件缩包）。发版若按改动面缩包，
 * 改坏这个文件不会被选中任何判据 ⇒ 漏挡。本件把它和搭档 `overlayStack.js` 的
 * 浮层门契约做成窄读套件，让 `--changed-file` 能选中真核它的判据。
 *
 * 断言取自 `ship-spec-lock.cjs:3988` 的同名 pass（不另造口径），只缩到这两个文件。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');

function readRel(rel) {
  try { return String(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch (e) { return ''; }
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const overlay = readRel('content/js/tenonrailContentOverlay.js');
  const stack = readRel('content/js/overlayStack.js');
  pass('两文件在盘（窄读认领的本体）', !!overlay && !!stack);
  pass("关搜索改经 shell.overlay（part('shell.overlay') 仍在原件）",
    /part\('shell\.overlay'\)/.test(overlay));
  pass('写点仍在原件：SdyContentOverlay 对外导出 install',
    /global\.SdyContentOverlay = \{/.test(overlay));
  pass('关搜索走 leaveSearchPage（不是绕开浮层门）',
    /leaveSearchPage/.test(overlay));
  pass('浮层栈在册：SdyOverlayStack + register(shell.overlay) + SdyContentApp',
    /global\.SdyOverlayStack = \{/.test(stack)
    && /register\('shell\.overlay'/.test(stack)
    && /global\.SdyContentApp/.test(stack));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/content-overlay-gate', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (x) { console.log(x); });
  process.exit(r.ok ? 0 : 1);
}
