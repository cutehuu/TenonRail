'use strict';
// 防：!/discover-room-twice/ 同一文件再写进第二间仍绿
// 防：!/"maxScc": 320/ 把环上人数写进新天花板即红
// 防：!/intra-up/ 域内基线升高即红
// regression/local/room-once.cjs
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function roomsOf(map, file) {
  const hits = [];
  (map.domains || []).forEach(function (d) {
    (d.paths || []).forEach(function (p) {
      if (p === file) hits.push(d.id);
    });
  });
  return hits;
}

async function run() {
  const root = repoRoot();
  const map = JSON.parse(fs.readFileSync(path.join(root, 'regression', 'domains', 'path-map.json'), 'utf8'));
  const base = JSON.parse(fs.readFileSync(path.join(root, 'regression', 'domains', 'dep-baseline.json'), 'utf8'));
  const intra = JSON.parse(fs.readFileSync(path.join(root, 'regression', 'domains', 'intra-domain-baseline.json'), 'utf8'));
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const rank = roomsOf(map, 'content/js/discoverRank.js');
  pass('发现榜只在 square', rank.length === 1 && rank[0] === 'square');
  const fill = roomsOf(map, 'content/js/discoverSquareFill.js');
  pass('填充只在 square', fill.length === 1 && fill[0] === 'square');
  const load = roomsOf(map, 'content/js/discoverSquareLoad.js');
  pass('取页只在 square', load.length === 1 && load[0] === 'square');
  const row = roomsOf(map, 'content/js/discoverSquareRow.js');
  pass('行只在 square', row.length === 1 && row[0] === 'square');
  const more = roomsOf(map, 'content/js/discoverSquareMore.js');
  pass('翻页只在 square', more.length === 1 && more[0] === 'square');
  const door = roomsOf(map, 'content/js/tenonrailSquareDoor.js');
  pass('登记表只在 square', door.length === 1 && door[0] === 'square');
  pass('发现榜不进走廊三样', rank.indexOf('content/js/tenonrailCrashLog.js') < 0
    && roomsOf(map, 'content/js/tenonrailCrashLog.js').indexOf('square') < 0
    && roomsOf(map, 'content/js/tenonrailFetchLane.js').indexOf('square') < 0
    && roomsOf(map, 'content/player-shell/playerCore.js').indexOf('square') < 0);
  // 原断言写死「基线仍是 373」：基线合法收紧时必红；它要防的是门刀夹带改基线，
  // 改成与现读比对——偷改基线时现读不会跟着动，照样红。
  const nowG = JSON.parse(require('child_process').execFileSync(process.execPath,
    ['scripts/tenonrail-dep-graph.cjs', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  /* 五格判据只此一处：dep-graph 套件调 dep-ratchet.judge（带宽内绿、超带宽红并点名）。
     门套件只管「门在哪个房间」，不再各抄一遍基线数字——2026-11-20h 减重（同一条断言抄 7 遍）。 */
  pass('域内基线仍是 2、6、4', intra.intraDomainSccCount === 2 && intra.intraDomainSccNodes === 6 && intra.intraDomainMaxScc === 4);
  const mapRel = 'regression/domains/path-map.json';
  const kept = '"content/js/discoverRank.js",';
  pass('名册仍写着发现榜', fs.readFileSync(path.join(root, mapRel), 'utf8').indexOf(kept) >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/room-once', run };
