'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/srt-timeout[\s\S]{0,80}"ok":\s*true/；防：!/function waitLyric\([^)]*\)\s*\{\s*return/；防：!/_onNativeEngineSkip\s*=\s*function[^{]*\{\s*return;/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const tool = require('../../scripts/tenonrail-subtitle-cold.cjs');
const EVIDENCE = 'regression/emu/evidence/golden-2026-10-31-19xx.json';
const BASE = 'regression/domains/a4-subtitle-baseline.json';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }
function json(rel) { return JSON.parse(read(rel)); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const ev = json(EVIDENCE);
  const evText = read(EVIDENCE);
  const base = json(BASE);
  const measure = read('regression/emu/lib/measure.cjs');
  const native = read('content/player-shell/tenonrailPlayerNative.js');
  const golden = read('regression/emu/suites/golden.cjs');
  const src = read('scripts/tenonrail-subtitle-cold.cjs');
  const reds = tool.collect(ev, { measure: measure, native: native, golden: golden });
  const checks = reds.map(function (r) { return r.check; });
  pass('A1 cold/warm 证据在', ev.rows.some(function (r) { return r.case === 'cold'; }) && ev.rows.some(function (r) { return r.case === 'warm'; }));
  pass('A2 cold 字幕超时真红', checks.indexOf('cold-srt-timeout') >= 0);
  pass('A3 warm 出声超线真红', checks.indexOf('warm-over-fast') >= 0);
  pass('A4 next 无样本阻塞', checks.indexOf('next-no-sample') >= 0);
  pass('A5 产品锚行级', measure.indexOf('function waitLyric(') >= 0 && native.indexOf('_onNativeEngineSkip = function') >= 0 && native.indexOf('_adoptNativeTrackId = function') >= 0 && golden.indexOf('srt-timeout') >= 0 && golden.indexOf('lyricLimit') >= 0);
  pass('A6 基线非空且对应真红', Array.isArray(base['known-red']) && base['known-red'].length >= 3 && base['known-red'].every(function (b) { return checks.indexOf(b.check) >= 0; }));
  pass('A7 负向：空证据红', tool.collect({ rows: [] }, { measure: '', native: '', golden: '' }).length >= 2);
  pass('L2 禁 cold 超时当绿', !/srt-timeout[\s\S]{0,80}"ok":\s*true/.test(evText));
  pass('L2 禁 waitLyric 空返回', !/function waitLyric\([^)]*\)\s*\{\s*return/.test(measure));
  pass('L2 禁 skip 空处理', !/_onNativeEngineSkip\s*=\s*function[^{]*\{\s*return;/.test(native));
  pass('A8 注册', read('regression/run.cjs').indexOf("require('./local/a4-subtitle-cold.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/a4-subtitle-cold', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
