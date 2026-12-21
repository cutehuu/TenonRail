'use strict';
/* 防：!/A12/（known-red 必带编号）；防：!/A13/；防：!/baseline-expired/（过期不得当绿）；防：!/naturalWidth=0/；防：!/process\.exit\(0\)/（基线外新红不得退 0）；防：!/preview-not-open/（预览页没打开不得当绿） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const tool = require('../../scripts/tenonrail-ui-smoke.cjs');

const NOW = Date.parse('2026-10-31T13:00:00Z');
const BASE = { version: 1, knownRed: [
  { id: 'A12', check: 'profile-guest-flash', evidence: 'A12 主人报障', expires: '2026-11-30' },
  { id: 'A13', check: 'preview-cover-invisible', evidence: 'A13 主人报障', expires: '2026-11-30' }
] };
function ev(profile, previews) { return { profile: profile, previews: previews }; }
function goodProfile() { return { username: 'user1', firstText: 'user1', finalText: 'user1', contentMs: 400, initMs: 100, guestBeforeContent: false }; }
function goodPreview() { return [{ id: 'cloud', naturalWidth: 600, visible: true, opacity: 1, width: 300, height: 300 }]; }
function read(rel) { return fs.readFileSync(path.join(repoRoot(), rel), 'utf8'); }
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  pass('U1 全绿', tool.judge(ev(goodProfile(), goodPreview()), { knownRed: [] }, NOW).fresh.length === 0);
  const guest = Object.assign(goodProfile(), { firstText: '游客', guestBeforeContent: true });
  pass('U2 A12 基线放行', tool.judge(ev(guest, goodPreview()), BASE, NOW).fresh.length === 0 && tool.judge(ev(guest, goodPreview()), BASE, NOW).known.length === 1);
  const cover = [{ id: 'cloud', naturalWidth: 0, visible: true, opacity: 1, width: 300, height: 300 }];
  pass('U3 A13 基线放行', tool.judge(ev(goodProfile(), cover), BASE, NOW).fresh.length === 0);
  pass('U4 基线外新增红', tool.judge(ev(goodProfile(), cover), { knownRed: [] }, NOW).fresh.length > 0);
  pass('U5 假可见红', tool.judge(ev(goodProfile(), [{ id: 'cloud', naturalWidth: 0, visible: true, opacity: 1, width: 300, height: 300 }]), { knownRed: [] }, NOW).fresh.some(function (x) { return x.check === 'preview-cover-invisible'; }));
  pass('U6 假加载红', tool.judge(ev(goodProfile(), [{ id: 'cloud', naturalWidth: 600, visible: true, opacity: 0, width: 300, height: 300 }]), { knownRed: [] }, NOW).fresh.some(function (x) { return x.check === 'preview-cover-invisible'; }));
  pass('U7 游客闪现红（无基线）', tool.judge(ev(guest, goodPreview()), { knownRed: [] }, NOW).fresh.some(function (x) { return x.check === 'profile-guest-flash'; }));
  pass('U8 基线过期红', tool.judge(ev(guest, goodPreview()), { knownRed: [{ id: 'A12', check: 'profile-guest-flash', expires: '2026-10-30' }] }, NOW).fresh.some(function (x) { return x.check === 'baseline-expired'; }));
  pass('U9 基线有 A12/A13 编号', BASE.knownRed.every(function (x) { return /^A1[23]$/.test(x.id); }));
  pass('U10 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/ui-smoke.cjs'),") >= 0);
  const notOpen = tool.judge({ profile: goodProfile(), opened: { card: false, previewOpen: false }, previews: [] }, { knownRed: [] }, NOW);
  pass('U11 预览页未打开红（不再误判为节点缺失）', notOpen.fresh.some(function (x) { return x.check === 'preview-not-open'; }) && !notOpen.fresh.some(function (x) { return x.check === 'preview-missing'; }));
  const src = read('scripts/tenonrail-ui-smoke.cjs');
  pass('L2 禁 judge 空返回', !/function judge\(ev, baseline, now\) \{\s*return/.test(src));
  pass('L2 禁 fresh 红退 0', !/process\.exit\(0\)/.test(src));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/ui-smoke', run: run };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
