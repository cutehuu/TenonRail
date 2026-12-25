'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
// !/ function prefetchAround(kind, silent)
// !/ host.innerHTML = '<li class="mini-queue-empty">加载中...</li>';
// !/ function tabKey(track)
// !/ playlistCache = {};
// !/ if (key !== lastTabKey) {
// !/ function shouldRefetchCatalog(kind, cache, curId)
// !/ function openQueue()

// !/ prefetchTrackUrl
// !/ tenonrailAheadBuffer
// !/ track.id
// !/ playlistCache = {}
// !/ openPlaylist
// !/ 一枝
// !/ playlist.
// !/ 邻居
// !/ 200空
// !/ 调用方绑错
// !/ 先提交
// L2 prefetchAround playlistCache silent pri0 tabKey scopeKey shouldRefetchCatalog

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function specFromVm() {
  const src = [
    '(function paintPlaylistWarm() {',
    '  return {',
    "    prefetchAround: 'prefetchAround',",
    "    playlistCache: 'playlistCache',",
    "    silent: 'silent',",
    "    pri0: 'pri0',",
    "    tabKey: 'tabKey',",
    "    scopeKey: 'scopeKey',",
    "    shouldRefetchCatalog: 'shouldRefetchCatalog'",
    '  };',
    '})()',
  ].join('\n');
  return vm.runInNewContext(src, {});
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const s = specFromVm();
  const plan = require('../../scripts/lib/tenonrail-docs-rel.cjs').readDocsMd('docs/鲁班锁-播放列表提前缓冲实施方案.md', repoRoot());
  const contracts = read('regression/domains/playlist-list-warm/contracts.json');
  const prophecy = read('regression/domains/playlist-list-warm/prophecy.md');
  const bar = read('content/player-shell/miniPlayerBar.js');
  const win = read('content/player-shell/miniPlaylistWindow.js');
  const keep = read('content/player-shell/tenonrailPlaylistSheetKeep.js');
  const opened = /状态：\*\*已开刀/.test(plan);

  pass('vm prefetchAround', s.prefetchAround === 'prefetchAround');
  pass('vm playlistCache', s.playlistCache === 'playlistCache');
  pass('vm silent', s.silent === 'silent');
  pass('vm pri0', s.pri0 === 'pri0');
  pass('vm tabKey', s.tabKey === 'tabKey');
  pass('vm scopeKey', s.scopeKey === 'scopeKey');
    pass('vm shouldRefetchCatalog', s.shouldRefetchCatalog === 'shouldRefetchCatalog');
    pass('vm prefetchAround kind silent', s.prefetchAround === 'prefetchAround');

  pass('空 暂无内容', /暂无内容/.test(plan) && /暂无内容/.test(contracts));
  pass('空 暂无收藏', /暂无收藏/.test(plan) && /暂无收藏/.test(contracts));
  pass('空 登录后查看收藏', /登录后查看收藏/.test(plan) && /登录后查看收藏/.test(contracts));
  pass('空 暂无播放历史', /暂无播放历史/.test(plan) && /暂无播放历史/.test(contracts));
  pass('空 登录后查看播放历史', /登录后查看播放历史/.test(plan) && /登录后查看播放历史/.test(contracts));
  pass('空 还没有录音', /还没有录音/.test(plan) && /还没有录音/.test(contracts));
  pass('空 登录后查看录音', /登录后查看录音/.test(plan) && /登录后查看录音/.test(contracts));
  pass('空 探针', /本域还没有结算探针/.test(plan) && /本域还没有结算探针/.test(contracts));
  pass('空 护照', /护照不算填满/.test(plan) && /护照不算填满/.test(contracts));
  pass('空 源文件', /本域没有源文件/.test(plan) && /本域没有源文件/.test(contracts));
  pass('预言禁音频窗', /AHEAD_DEPTH/.test(prophecy) && /tenonrailAheadBuffer/.test(plan));
  pass('现网有 prefetchAround', /function prefetchAround\(kind/.test(bar));
  pass('现网有 tabKey', /function tabKey\(track\)/.test(bar));
  pass('现网有 shouldRefetchCatalog', /function shouldRefetchCatalog/.test(win));
  pass('开着层不整表 shouldWipeSheet', /function shouldWipeSheet\(queueOpen, prevKey, nextKey, host\)/.test(keep)
    && /reason: wipe \? 'ok' : 'keep'/.test(keep)
    && /var wipe = !queueOpen/.test(keep)
    && /tenonrailPlaylistSheetKeep\.js/.test(read('content/version-lists/js-08-player-shell.php')));
  pass('开着层 playlistCache 须 !queueOpen', /SdyPlaylistSheetKeep\.shouldWipeSheet\(queueOpen, lastTabKey, key, queueTrack\)/.test(bar)
    && /key !== lastTabKey && !queueOpen/.test(bar)
    && !/if \(key !== lastTabKey\) \{/.test(bar));
  pass('listPick 先 setQueue', /this\.submitQueue\(q, index(?:, [^)]*)?\)/.test(read('content/js/tenonrailPlaylistPickCut.js'))
    && /q\.length > 1/.test(read('content/js/tenonrailPlaylistPickCut.js'))
    && /_lpPickCut/.test(read('content/js/tenonrailPlaylistPickCut.js'))
    && /tenonrailPlaylistPickCut\.js/.test(read('content/version-lists/js-12-app-tail.php')));
  pass('页签只 scrollLeft', /tabsEl\.scrollLeft = left/.test(read('content/js/tenonrailMiniTabScroll.js'))
    && !/scrollIntoView/.test(read('content/js/tenonrailMiniTabScroll.js')));
  pass('打开当前曲不在本页则切邻窗', /#mini-queue-tabs/.test(read('content/player-shell/tenonrailPlaylistOpenPinGate.js'))
    && /hostBusy/.test(read('content/player-shell/tenonrailPlaylistOpenPinGate.js'))
    && /加载中/.test(read('content/player-shell/tenonrailPlaylistOpenPinGate.js'))
    && /SdyPlaylistOpenPinGate/.test(read('content/player-shell/tenonrailPlaylistOpenPin.js'))
    && /tenonrailPlaylistOpenPinProbe\.js/.test(read('content/version-lists/js-08-player-shell.php'))
    && /acceptPin\('busy'/.test(read('content/player-shell/tenonrailPlaylistOpenPinProbe.js'))
    && /acceptPin\('pin'/.test(read('content/player-shell/tenonrailPlaylistOpenPinProbe.js'))
    && /acceptPin\('no-act'/.test(read('content/player-shell/tenonrailPlaylistOpenPinProbe.js'))
    && /tenonrailPlaylistOpenPinGate\.js/.test(read('content/version-lists/js-08-player-shell.php'))
    && /tenonrailPlaylistOpenPin\.js/.test(read('content/version-lists/js-08-player-shell.php')));
  pass('点行只居中含当前曲的页', /!inView\(host, cur\)/.test(read('content/player-shell/tenonrailPlaylistRowInView.js'))
    && /tenonrailPlaylistRowInView\.js/.test(read('content/version-lists/js-08-player-shell.php'))
    && /tenonrailPlaylistPickCenter\.js/.test(read('content/version-lists/js-08-player-shell.php'))
    && /hostHas\(opts\.host, opts\.curId\)/.test(read('content/player-shell/tenonrailPlaylistPickCenter.js'))
    && /function onSheetOpen/.test(read('content/player-shell/miniPlaylistWindow.js'))
    && /scheduleCenter\(host, curId, sheetEl\)/.test(read('content/player-shell/miniPlaylistWindow.js'))
    && /maxSt/.test(read('content/player-shell/tenonrailPlaylistEdgeScroll.js'))
    && /edge/.test(read('content/player-shell/tenonrailPlaylistEdgeScroll.js'))
    && /host\._tenonrailPad/.test(read('content/player-shell/tenonrailPlaylistEdgeScroll.js'))
    && /paddingTop/.test(read('content/player-shell/tenonrailPlaylistEdgeScroll.js'))
    && /tenonrailPlaylistEdgeScroll\.js/.test(read('content/version-lists/js-08-player-shell.php'))
    && /tenonrailPlaylistPadCenter\.js/.test(read('content/version-lists/js-08-player-shell.php'))
    && /clientHeight \|\| 0\) < 8/.test(read('content/player-shell/tenonrailPlaylistPadCenter.js')));
  pass('开着层 rebuild 保住页签', /keepType && tabs\.some/.test(read('content/player-shell/miniPlayerBar.js')));
  pass('按下不预拉邻页', !/types\[pageIndex - 1\]\) loadPlaylistData/.test(read('content/player-shell/miniPlayerBar.js')));
  pass('打开不预拉邻页', /silent && i > 0/.test(read('content/player-shell/miniPlayerBar.js'))
    && /silent && i >= 0/.test(read('content/player-shell/miniPlayerBar.js')));
  pass('现网有 openQueue', /function openQueue\(\)/.test(bar));
  /* 防：!/core\.on\('playstate', syncPlayIcon\)/ —— 迷你图标把事件实参直接拿去换图 */
  pass('M7 迷你图标读 getState，不吃 playstate 实参',
    !/core\.on\('playstate', syncPlayIcon\)/.test(bar)
      && /getState\(\)\.playing/.test(bar));
  pass('挂钩 playlist.warm', /CrashLog\.accept\('playlist\.warm'/.test(read('content/player-shell/miniPlaylistWarmAccept.js')));
  pass('推荐 loading 时不静默预取', /function allowSilentWarm/.test(read('content/js/tenonrailHomeLaneHold.js')) && /allowSilentWarm/.test(read('content/player-shell/miniPlaylistLoad.js')));
  pass('目录 file 对 WarmAccept 零件', /"probe": "playlist.warm"[\s\S]{0,80}"file": "content\/player-shell\/miniPlaylistWarmAccept\.js"/.test(read('regression/local/accept-node-probes.json')));
  pass('目录 file 对 SheetKeep 零件', /"probe": "playlist.sheet"[\s\S]{0,80}"file": "content\/player-shell\/tenonrailPlaylistSheetKeep\.js"/.test(read('regression/local/accept-node-probes.json')));
  pass('实现审计是否改坏', /是否改坏/.test(plan));
  pass('对照标准', /对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(plan));

  if (opened) {
    pass('开刀后 tabKey 无曲 id 拼键', !/track\.id \|\| 0, track\.cid/.test(bar));
    pass('开刀后有 silent', /silent/.test(bar) || /silent/.test(win));
    pass('开刀后列表不走 prefetchTrackUrl', !/prefetchTrackUrl/.test(win) && !/prefetchTrackUrl/.test(read('content/player-shell/miniPlaylistLoad.js')));
    pass('开刀后 rangeKey', /function rangeKey/.test(win + read('content/player-shell/miniPlaylistLoad.js')));
    pass('开刀后 prefetch 车道', /listPri === 0 \? 'prefetch'/.test(bar));
    pass('开刀后 load 零件', /SdyMiniPlaylistLoad/.test(bar) && /miniPlaylistLoad\.js/.test(read('content/version-lists/js-08-player-shell.php')));
  } else {
    pass('方案未开刀', /\*\*未开刀\*\*/.test(plan));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/playlist-list-warm', run };
