const { baseFor } = require('../lib/product-root.cjs');
'use strict';
// 防：!/SdyCorridorExtra/ 走廊文件再读一个新全局名即红
// 防：!/"maxScc": 320/ 把假装删掉回头之后的环上人数写进基线即红
const fs = require('fs');
const path = require('path');
const g = require('../../scripts/tenonrail-dep-graph.cjs');

const CEIL = {
  'content/js/tenonrailCrashLog.js': [
    'TENONRAIL_CFG_BOOT', 'fetch'
  ],
  'content/js/tenonrailFetchLane.js': [
    'TenonRailCrashLog', 'SdyShellDoor', 'SdyFetchLanePick', 'SdyFetchLaneLeave', 'SdyFetchLaneStale',
    'SdyPageDirectFetch', 'SdyFetchLaneReserve', 'SdyPageBound', 'SdyFetchLanePending', 'SdyPageLast'
  ],
  'content/player-shell/playerCore.js': [
    'SdyPlayerUtils', 'SdyStateWrite', 'SdyAudioBuffered', 'SdyPlaySlots', 'SdyCoverColorExtractor',
    'SdyPrefetchArm', 'SdyAudioStandby', 'TenonRailNativeApp', 'SdyVipGate', 'SdyNativePlaylist',
    'SdyNativePlaylistSeek', 'TenonRailCrashLog', 'SdyFollowPlayProbe', '__tenonrailStandbyHandoff',
    'SdyKeepPlay', 'SdyPlayerCoreNext', 'SdyPlayerCoreSeek', 'TenonRailUserWorks', 'SdyRandomPage', 'SdyPlayerSeekRatio',
    'SdyPlayerSource', 'SdyPlayerNative', 'SdyPlayerHtml', 'SdyShellDoor'
  ]
};

function walkJs(dir, out) {
  fs.readdirSync(dir).forEach(function (name) {
    const abs = path.join(dir, name);
    if (fs.statSync(abs).isDirectory()) {
      if (name === 'vendor' || name === 'three' || name === 'node_modules') return;
      walkJs(abs, out);
      return;
    }
    if (!/\.js$/i.test(name) || /\.min\.js$/i.test(name)) return;
    out.push(abs);
  });
}

function writersOf(root) {
  const files = [];
  walkJs(path.join(root, 'content'), files);
  const writes = {};
  files.forEach(function (abs) {
    const rel = abs.slice(root.length + 1).replace(/\\/g, '/');
    const src = fs.readFileSync(abs, 'utf8');
    const reW = new RegExp(g.WRITE_RE.source, 'g');
    let m;
    while ((m = reW.exec(src))) {
      (writes[m[1]] = writes[m[1]] || {});
      writes[m[1]][rel] = 1;
    }
  });
  return writes;
}

function inbound(root, rel, writes) {
  const src = fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8');
  const wrote = {};
  const reW = new RegExp(g.WRITE_RE.source, 'g');
  let m;
  while ((m = reW.exec(src))) wrote[m[1]] = 1;
  const seen = {};
  const out = [];
  const reR = new RegExp(g.READ_RE.source, 'g');
  while ((m = reR.exec(src))) {
    if (wrote[m[1]] || seen[m[1]]) continue;
    const ws = writes[m[1]] ? Object.keys(writes[m[1]]) : [];
    if (!ws.length) continue;
    seen[m[1]] = 1;
    out.push(m[1]);
  }
  return out;
}

function extraOf(live, ceiling) {
  return live.filter(function (s) { return ceiling.indexOf(s) < 0; });
}

function run() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const crash = 'content/js/tenonrailCrashLog.js';
  const fetchLane = 'content/js/tenonrailFetchLane.js';
  const play = 'content/player-shell/playerCore.js';
  const writes = writersOf(root);
  pass('崩溃记录回头不得超出当次名单', extraOf(inbound(root, crash, writes), CEIL[crash]).length === 0);
  pass('取数回头不得超出当次名单', extraOf(inbound(root, fetchLane, writes), CEIL[fetchLane]).length === 0);
  pass('播放回头不得超出当次名单', extraOf(inbound(root, play, writes), CEIL[play]).length === 0);
  pass('三份名单长度仍是 2、10、23',
    CEIL[crash].length === 2 && CEIL[fetchLane].length === 10 && CEIL[play].length === 24);
  pass('多一个回头名就红', extraOf(['TENONRAIL_CFG_BOOT', 'SdyCorridorExtra'], CEIL[crash]).join(',') === 'SdyCorridorExtra');
  const base = fs.readFileSync(path.join(root, 'regression/domains/dep-baseline.json'), 'utf8');
  /* 这里只留**源码锁**：防有人把伪造的小数字（历史上的 320）写进基线骗绿。
     「基线 = 现读」那半句是五格判据，已经统一到 dep-graph 套件调 dep-ratchet.judge
     （带宽内绿、超带宽红并点名超几点）。同一事实两处判据，改阈值要改两处，就是重量来源。
     顺带省掉一整趟 dep-graph --json（这条套件因此快很多）。 */
  pass('防：!/"maxScc": 320/——基线里不许钉旧数字', !/"maxScc": 320/.test(base));
  pass('防：!/SdyCorridorExtra/ 三份文件都没有这个新名',
    !/SdyCorridorExtra/.test(fs.readFileSync(path.join(root, crash), 'utf8'))
    && !/SdyCorridorExtra/.test(fs.readFileSync(path.join(root, fetchLane), 'utf8'))
    && !/SdyCorridorExtra/.test(fs.readFileSync(path.join(root, play), 'utf8')));
  const intra = fs.readFileSync(path.join(root, 'regression/domains/intra-domain-baseline.json'), 'utf8');
  pass('防：!/intra-up/ 域内基线仍是 2、6、4',
    /"intraDomainSccCount": 2/.test(intra)
    && /"intraDomainSccNodes": 6/.test(intra)
    && /"intraDomainMaxScc": 4/.test(intra));
  pass('防：!/player-room-door/ 播放装引擎留下',
    /global\.SdyPlayerNative\.install\(PlayerCore\)/.test(fs.readFileSync(path.join(root, play), 'utf8')));
  const runSrc = fs.readFileSync(path.join(root, 'regression/run.cjs'), 'utf8');
  pass('登记行在 regression/run.cjs', runSrc.indexOf("require('./local/corridor-one-way.cjs')") >= 0);
  const planSrc = fs.readFileSync(path.join(root, 'docs/wip/大块A-走廊收窄实施方案.md'), 'utf8');
  pass('方案已标已开刀', planSrc.indexOf('状态：已开刀') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/corridor-one-way', run: run, extraOf: extraOf, CEIL: CEIL };
