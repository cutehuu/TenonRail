'use strict';
/** 落刀成功后：稿面点名 rebuild island 时调建岛器。 */
const fs = require('fs');
const path = require('path');
const lib = require('./tenonrail-island-build-lib.cjs');

const ROOT = lib.ROOT;

function runAfterApply(planRel, mdOpt) {
  let md = mdOpt;
  if (md == null) {
    const rel = String(planRel || '').replace(/\\/g, '/');
    const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
    if (!fs.existsSync(abs)) return { ok: true, skipped: true, lines: ['[post-cut-islands] 无稿，跳过'] };
    md = fs.readFileSync(abs, 'utf8');
  }
  const keys = lib.toolsFromPlanMd(md);
  if (!keys.length) return { ok: true, skipped: true, lines: [] };
  const lines = ['[post-cut-islands] 稿点名 rebuild island：' + keys.join('、')];
  const r = lib.buildFromPlan(md, {});
  lines.push.apply(lines, r.lines || []);
  return { ok: !!r.ok, skipped: false, lines: lines, keys: keys, copied: r.copied };
}

module.exports = { runAfterApply: runAfterApply };

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。边界诚实：只验下面这些纯判定，不真跑跑器。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  ck('无稿且文件不存在 ⇒ skipped，不报错（不把链搞红）', (function () { const r = runAfterApply('__no_such_plan__.md'); return r.ok === true && r.skipped === true && /无稿，跳过/.test((r.lines || []).join(' ')); })());
  ck('空稿 ⇒ skipped，lines 为空', (function () { const r = runAfterApply('', ''); return r.ok === true && r.skipped === true && (r.lines || []).length === 0; })());
  ck('反向自证：两种情况都 skipped，但 lines 内容不同（不是恒返回同一对象）', (function () { const a = runAfterApply('__no_such_plan__.md'); const b = runAfterApply('', ''); return JSON.stringify(a.lines) !== JSON.stringify(b.lines); })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
