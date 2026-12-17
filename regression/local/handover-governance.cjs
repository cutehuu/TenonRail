'use strict';
/* 防：!/#18/（下轮开工点不得写死 #18）；防：!/只留两轮/（轮转口径不得丢）；防：!/nextPointsFromBoard/；防：!/pruneRounds/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const tool = require('../../scripts/tenonrail-handover.cjs');

const ZERO = [
  '## 零、当前队列',
  '1. **#18 大 SCC**——已收（11:50）',
  '2. **发版**——已收（12:34）',
  '3. **#37 E2E**——已收（12:50）',
  '4. **T1 ship-ready**——代写窗写稿→托管验收/开刀',
  '5. **T2 knife-postflight**——同上',
  '6. **T3 交接治理**——同上',
  '## 一、方案总清单'
].join('\n');
const ROUNDS = [
  '## 本轮产出（2026-10-31 01:00–01:10，一件）',
  'A',
  '## 本轮产出（2026-10-31 02:00–02:10，一件）',
  'B',
  '## 本轮产出（2026-10-31 03:00–03:10，一件）',
  'C',
  '## 本轮产出（2026-10-31 04:00–04:10，一件）',
  'D'
].join('\n');
function read(rel) { return fs.readFileSync(path.join(repoRoot(), rel), 'utf8'); }
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const pts = tool.nextPointsFromBoard(ZERO, 2);
  pass('G1 派生 T1/T2', pts.length === 2 && pts[0].indexOf('T1 ship-ready') === 0 && pts[1].indexOf('T2 knife-postflight') === 0);
  pass('G2 已收跳过', pts.every(function (x) { return x.indexOf('#18') < 0 && x.indexOf('发版') < 0; }));
  const pr = tool.pruneRounds(ROUNDS, 2);
  pass('G3 只留最近两轮', (pr.md.match(/^## 本轮产出/gm) || []).length === 2 && pr.md.indexOf('03:00') >= 0 && pr.md.indexOf('04:00') >= 0);
  pass('G4 旧轮归档', (pr.archived.match(/^## 本轮产出/gm) || []).length === 2 && pr.archived.indexOf('01:00') >= 0 && pr.archived.indexOf('02:00') >= 0);
  pass('G5 两轮内幂等', tool.pruneRounds(pr.md, 2).archived === '');
  const NEWFIRST = [
    '## 本轮产出（2026-10-31 13:07–13:43，新）',
    'N1',
    '## 本轮产出（2026-10-31 12:36–13:30，次新）',
    'N2',
    '## 本轮产出（2026-10-31 10:59–11:35，旧）',
    'O1'
  ].join('\n');
  pass('G5b 新→旧排也留最新两轮', tool.pruneRounds(NEWFIRST, 2).md.indexOf('13:07') >= 0 && tool.pruneRounds(NEWFIRST, 2).md.indexOf('12:36') >= 0 && tool.pruneRounds(NEWFIRST, 2).archived.indexOf('10:59') >= 0);
  pass('G6 归档路径', tool.ARCHIVE === 'docs/wip/_托管交接归档-2026-10-31.md');
  pass('G7 工具导出', typeof tool.nextPointsFromBoard === 'function' && typeof tool.pruneRounds === 'function');
  pass('G8 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/handover-governance.cjs'),") >= 0);
  const src = read('scripts/tenonrail-handover.cjs');
  pass('L2 禁 派生回落到写死正文', !/const points = parsed\.latest \? parsed\.latest\.nextPoints\.slice\(0, 2\) : \[\];/.test(src));
  pass('L2 禁 pruneRounds 只删不归档', !/return \{ md: text\.slice\(0, starts\[0\]\) \+ text\.slice\(cut\), archived: '' \};/.test(src));
  pass('L2 禁 --rotate 跳过归档直接落盘', /fs\.appendFileSync\(ap/.test(src) && src.indexOf('fs.appendFileSync(ap') < src.indexOf('fs.writeFileSync(path.join(ROOT, HANDOVER_REL), pr.md)'));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/handover-governance', run: run };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
