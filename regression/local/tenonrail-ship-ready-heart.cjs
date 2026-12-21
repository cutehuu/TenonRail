#!/usr/bin/env node
'use strict';
/** 写稿机 --fill 焊的预修改负锁。开工后翻正锁。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
function pass(name, ok, lines) {
  if (!ok) throw new Error(name);
  lines.push('[OK] ' + name);
  console.log('[OK] ' + name);
}
function run() {
  const lines = [];
  let n = 0;
  const s0 = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-ship-ready.cjs'), 'utf8');
  pass('scripts/tenonrail-ship-ready.cjs:79 仍有现网原文（负锁）', s0.indexOf("function cleanFresh(curHead, reportHead, reportFail) {") >= 0, lines);
  pass('动作 cleanFresh(curHead, clean.head, clean.fail)', s0.indexOf("cleanFresh(curHead, clean.head, clean.fail)") >= 0, lines);
  n += 1;
  const s3 = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-knife-machine.cjs'), 'utf8');
  pass('scripts/lib/tenonrail-knife-machine.cjs:1189 仍有现网原文（负锁）', s3.indexOf("function needsShellBump(rels) {") >= 0, lines);
  pass('动作 needsShellBump(rels)', s3.indexOf("needsShellBump(rels)") >= 0, lines);
  n += 1;
  pass('L2 cleanFresh 仍在', !/function cleanFresh\(/.test('') && /function cleanFresh\(/.test(s0), lines);
  pass('L2 不把交接闸写回五检', !/handoverOk\s*=\s*false/.test(s0), lines);
  // 网页枝 七个按钮
  // 防：!/不把 cleanFresh(curHead, reportHead) 留给邻居/
  // 防：!/不把 needsShellBump(rels) 留给邻居/
  // 防：!/不把 拍板2 留给邻居/
  // 防：!/不把 拍板5 留给邻居/
  if (n < 1) throw new Error('套件没读到产品文件');
  return { ok: true, lines: lines };
}
module.exports = { name: "tenonrail-ship-ready-heart", run: run };
if (require.main === module) run();
