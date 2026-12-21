'use strict';

/**
 * regression/local/exact-cite-keep.cjs
 * 活路动作名：exactCiteKeep
 * 方案：docs/鲁班锁-精确实现行号回读实施方案.md（状态：未开刀）。
 *
 * 防：未分版本就把精确实现整段换成空标题，散文里的行号没人核。
 * 防：!/src.replace(/^##\s*精确实现[\s\S]*?(?=^##\s+)/im, '## 精确实现\n')/
 *
 * 状态位：开刀当天只把 OPENED 从 false 翻成 true，下面断言一字不改。
 */

const fs = require('fs');
const path = require('path');
const cv = require('../../scripts/lib/tenonrail-plan-cite-verify.cjs');

const OPENED = true;
const ROOT = path.join(__dirname, '..', '..');
const REL = 'scripts/lib/tenonrail-plan-cite-verify.cjs';
const SELF = 'regression/local/exact-cite-keep.cjs';

function run() {
  const fails = [], lines = [];
  function pass(name, ok) {
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
    if (!ok) fails.push(name);
  }
  const src = fs.readFileSync(path.join(ROOT, REL), 'utf8');
  fs.readFileSync(path.join(ROOT, SELF), 'utf8');
  const proseFake =
    '文档版本：2026-10-21j\n## 精确实现\n' + REL + ':45 `function notReally(md) {`\n## 下一\n';
  const failsNow = cv.checkCiteVerify(proseFake, { root: ROOT });
  const hit = failsNow.some(function (f) { return /原文不在现网/.test(f); });
  pass('21j 散文假原文须红（与 OPENED 同翻）', hit === OPENED);
  pass('假原文不是缺文件或行号越界', !failsNow.some(function (f) { return /路径不存在|行号越界/.test(f); }));
  const inFence =
    '文档版本：2026-10-21j\r\n## 精确实现\r\n```diff\r\n--- a/x.cjs\r\n+++ b/x.cjs\r\n@@ -1 +1 @@\r\n+' +
    REL + ':45 `function notReally(md) {`\r\n```\r\n## 下一\r\n';
  pass('回车换行围栏不拿去对现网', cv.checkCiteVerify(inFence, { root: ROOT }).length === 0);
  const oldDoc =
    '文档版本：2026-10-21i\n## 精确实现\n' + REL + ':45 `function notReally(md) {`\n## 下一\n';
  pass('21i 及更早仍整段拿掉', cv.checkCiteVerify(oldDoc, { root: ROOT }).length === 0);
  pass('版本门 needsExactCite 与 OPENED 同翻', /function needsExactCite\(/.test(src) === OPENED);
  pass('L2 禁止让 needsCiteVerify 恒假', !/function needsCiteVerify\(ver\) \{\s*return false; \}/.test(src));
  pass('L2 禁止跳过围栏', !/function skipMaskDiffFences\(/.test(src));
  return { ok: fails.length === 0, fails: fails, lines: lines };
}

module.exports = { name: 'exact-cite-keep', run: run, OPENED: OPENED };

if (require.main === module) {
  const outcome = run();
  if (outcome.ok) console.log('[exact-cite-keep] ok');
  else outcome.fails.forEach(function (f) { console.log('[FAIL] ' + f); });
  process.exit(outcome.ok ? 0 : 1);
}
