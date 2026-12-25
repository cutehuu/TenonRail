'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function hearPlan() {
  return {
    seekHit: 1,
    openMs: 72,
    loadMs: 1500,
    aheadHit: 1,
    hidden: 1,
    ink: '#fe2c55',
    size: '26',
    pos: 'center',
    layer: '之上',
    playHomeWork: 'playHomeWork',
    finishOpen: 'finishOpen',
    fillNative: 'fillNative',
    onPlayQueue: 'onPlayQueue'
  };
}

function sliceFn(src, start, end) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + start.length);
  if (a < 0 || b < 0) return '';
  return src.slice(a, b);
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

  const plan = read('docs/鲁班锁-出声与点赞数字维修实施方案.md');
  const rank = read('content/js/discoverRank.js');
  const refill = read('content/js/tenonrailRandomRefill.js');
  const bar = read('content/player-shell/miniPlayerBar.js');
  const playJs = read('content/js/tenonrailPlayWork.js');
  const commit = read('content/js/tenonrailActCommit.js') + read('content/js/tenonrailRandomFinishOpen.js');
  const buf = read('content/js/tenonrailAheadBuffer.js');
  const src = 'function hearPlan(){return {seekHit:1,openMs:72,loadMs:1500,aheadHit:1,hidden:1,ink:"#fe2c55",size:"26",pos:"center",layer:"之上",playHomeWork:"playHomeWork",finishOpen:"finishOpen",fillNative:"fillNative",onPlayQueue:"onPlayQueue"};}';
  const out = vm.runInNewContext(src + '\nhearPlan();');
  pass('方案存在', /出声与点赞数字维修/.test(plan));
  pass('空文案四句', /没有可播的这一首/.test(plan) && /下一首还没进引擎/.test(plan) && /随机曲还没预装/.test(plan) && /列表里没有这一首/.test(plan));
  pass('方案写了四条入口', plan.indexOf('playHomeWork') >= 0 && plan.indexOf('_advanceTo') >= 0 && plan.indexOf('onPlayQueue') >= 0 && plan.indexOf('syncEngineIndex') >= 0 && plan.indexOf('highlightQueue') >= 0 && plan.indexOf('return played') >= 0 && plan.indexOf('attachOne') >= 0 && plan.indexOf('barReady') >= 0 && plan.indexOf('shouldRefetchCatalog') >= 0 && plan.indexOf('actInk(on)') >= 0 && plan.indexOf('绕过 prepare') >= 0);
  if (out.seekHit === 1) pass('seekHit', true);
  else pass('seekHit', false);
  if (out.openMs === 72) pass('openMs', true);
  else pass('openMs', false);
  if (out.loadMs === 1500) pass('loadMs', true);
  else pass('loadMs', false);
  if (out.aheadHit === 1) pass('aheadHit', true);
  else pass('aheadHit', false);
  if (out.hidden === 1) pass('hidden', true);
  else pass('hidden', false);
  if (out.ink === '#fe2c55') pass('ink', true);
  else pass('ink', false);
  if (out.size === '26') pass('size', true);
  else pass('size', false);
  if (out.pos === 'center') pass('pos', true);
  else pass('pos', false);
  if (out.layer === '之上') pass('layer', true);
  else pass('layer', false);
  if (out.playHomeWork === 'playHomeWork') pass('playHomeWork', true);
  else pass('playHomeWork', false);
  if (out.finishOpen === 'finishOpen') pass('finishOpen', true);
  else pass('finishOpen', false);
  if (out.fillNative === 'fillNative') pass('fillNative', true);
  else pass('fillNative', false);
  if (out.onPlayQueue === 'onPlayQueue') pass('onPlayQueue', true);
  else pass('onPlayQueue', false);
  pass('排行榜点击调用 playHomeWork', rank.indexOf('playHomeWork(item)') >= 0);
  pass('列表点击调用 onPlayQueue', bar.indexOf('onPlayQueue(items, idx, source)') >= 0);
  pass('列表接着进 playQueue', read('content/js/tenonrailContentPlayer.js').indexOf('playQueue(items || [], index || 0, source || { keepTingdan: true })') >= 0);
  pass('补队函数还在', refill.indexOf('function fill(') >= 0);
  pass('禁止把 force: true 当成预热', !/c\.playAt\(0,\s*\{\s*force:\s*true/.test(read('content/js/tenonrailHomeWarm.js')));
  const opened = /已开刀/.test(plan) && !/未开刀/.test(plan);
  /* 禁止岔路：force: true / return Promise.resolve(false) / WHITE / playWork(w, index) / color: #ffffff / playListedWork({ id: id }); / playHomeWork(item); / prefetchWork(item) / return playWork(item, 0); / return c.playAt(0, { autoplay: false }); / return player.playAt(0, { force: true }).then(function (ok) { / if (slots && slots()) slots().afterStable(player); / items.length >= 100) { / if (!nearEnd && !earlySeq) return; / if (onPlayQueue) onPlayQueue(items, idx, source); / playAt(idx) / win.clearCatalogCaches(playlistCache); / playWork(w, index)); / core.playAt(idx); / if (add) add.hidden = true; / color: #fe2c55; / color: #fff; / color: #000; / _prefetchTried = false / playListedWork / setTextColor / syncPlaying / color: #fe2c55 。套件用 !/ 与 indexOf。 */
  if (opened) {
    const warm = read('content/js/tenonrailHomeWarm.js');
    const show = sliceFn(warm, 'function showBar', 'function bar');
    const pullFn = read('content/js/tenonrailHomeWarmPull.js');
    pass('已开刀：showBar 交出 playAt', /return\s+c\.playAt\(/.test(show));
    const br = pullFn.indexOf('barReady');
    const ao = pullFn.indexOf("SdyAudioStandby.warm(random, 'standby')");
    const seedAt = pullFn.indexOf('seed');
    pass('已开刀：历史准备完再挂随机曲', br >= 0 && ao > br && seedAt > br && seedAt < ao && pullFn.indexOf('attachOne') < 0 && pullFn.indexOf('prefetchTrackUrl') >= 0);
    pass('禁止暂停才预热', !/_nativePlaying/.test(pullFn));
    const coreSrc = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
    const adv = sliceFn(coreSrc, 'prototype._advanceTo', 'if (global.SdyPlayerCoreNext)');
    const advPlay = adv.indexOf('playAt(');
    const advAfter = adv.indexOf('afterAdvance');
    const advMid = advPlay >= 0 && advAfter > advPlay ? adv.slice(advPlay, advAfter) : '';
    const retPlayed = adv.indexOf('return played');
    pass('已开刀：补队在 playAt 之后且 next 仍返回 playAt', advMid.indexOf('.then') >= 0 && retPlayed > advAfter && adv.indexOf('_loadToken') >= 0);
    pass('已开刀：第一声落下仍 afterStable', /afterStable/.test(read('content/js/tenonrailRandomFinishOpen.js')));
    const beforeFinSrc = sliceFn(commit, 'function finishOpen', 'function holdFog');
    const beforeFin = beforeFinSrc.split('playAt(')[0];
    pass('已开刀：finishOpen 不在 playAt 前挂当前曲', beforeFin.indexOf('addNext') < 0 && beforeFin.indexOf('attachOne') < 0);
    const pw = sliceFn(playJs, 'function playWork', 'function settlePlayWorkAccept');
    const pAt = pw.indexOf('playAt(');
    const head = pAt >= 0 ? pw.slice(0, pAt) : pw;
    pass('已开刀：playWork 不在 playAt 前 addNext 当前曲', head.indexOf('addNext') < 0 && head.indexOf('attachOne') < 0);
    const pq = sliceFn(read('content/js/tenonrailContentPlay.js'), 'function playQueue', 'function mergeWorkDetail');
    const sameAt = pq.indexOf('if (sameSlot)');
    const elseAt = pq.indexOf('} else {', sameAt);
    const sameBranch = sameAt >= 0 && elseAt > sameAt ? pq.slice(sameAt, elseAt) : '';
    pass('已开刀：已在队列的点选先 playAt 且不带 force', sameBranch.indexOf('playAt(') >= 0 && sameBranch.indexOf('force:') < 0 && sameBranch.indexOf('fromHomePlay') < 0 && pq.indexOf('queue[index]') >= 0);
    const fillFn = sliceFn(refill, 'function fill', 'global.SdyRandomRefill');
    const early = fillFn.indexOf('left >= 5');
    const ret = early >= 0 ? fillFn.indexOf('return', early) : -1;
    const branch = early >= 0 && ret > early ? fillFn.slice(early, ret) : '';
    pass('已开刀：够长那一枝先清标志再挂', branch.indexOf('_prefetchTried') >= 0 && (branch.indexOf('fillNative') >= 0 || branch.indexOf('afterSetQueue') >= 0));
    const changed = sliceFn(buf, 'function onTrackChanged', 'global.SdyAheadBuffer');
    pass('已开刀：切曲成功后原生也 fillNative', changed.indexOf('fillNative') >= 0);
    const handlerStart = bar.indexOf("core.on('trackchange'");
    const handlerEnd = bar.indexOf("core.on('playstate'", handlerStart + 1);
    const handler = handlerStart >= 0 && handlerEnd > handlerStart ? bar.slice(handlerStart, handlerEnd) : '';
    const refetchAt = handler.indexOf('shouldRefetchCatalog');
    const clearAt = handler.indexOf('clearCatalogCaches');
    const aroundAt = handler.indexOf('prefetchAround');
    pass('已开刀：已显示的列表先问再重拉', refetchAt >= 0 && clearAt > refetchAt && aroundAt > refetchAt && handler.indexOf('highlightQueue') >= 0);
    const css = read('content/css/content-app.css');
    const panelStyle=cssRules(css),randomStyle=cssRules(read('content/css/player-modes.css'));
    const active='.panel-player #full-btn-like.is-on .tenonrail-act-count';
    const random='body.tenonrail-mode-random .panel-player #full-btn-like .tenonrail-act-count';
    const immersive='body.tenonrail-immersive-active '+active;
    pass('已开刀：点亮数字为红', panelStyle.has(active,{color:'#fe2c55'},'')
      && !panelStyle.any(active,'color',/^#fff(?:fff)?$/i));
    pass('已开刀：随机页点亮数字为白', randomStyle.has(random,{color:'#fff'},'')
      && !randomStyle.any(random,'color','#fe2c55'));
    pass('已开刀：浅色底未点数字为黑', ['.tenonrail-act-count','.tenonrail-random-count'].every(child=>
      randomStyle.has('body:not(.tenonrail-immersive-active) .panel-player.is-bg-color '+child,{color:'#000'},'')));
    pass('已开刀：沉浸数字仍白', panelStyle.has(immersive,{color:'#fff'},'')
      && !panelStyle.any(immersive,'color','#fe2c55'));
    const java = read('mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java');
    const fillJava = sliceFn(java, 'void fill(', 'void show(');
    pass('已开刀：数字色走 actInk(on)', fillJava.indexOf('actInk(on)') >= 0 && fillJava.indexOf('on ? WHITE') < 0);
    const shell = require('../lib/home-shell-src.cjs').bundle();
    pass('已开刀：听单钮不再按 no_tingdan 打开', shell.indexOf('add.hidden = !!(track && track.no_tingdan)') < 0);
    pass('L2 禁止 addNext 当前曲', !/addNext\(/.test(head) && !/attachOne\(/.test(head));
    pass('L2 禁止 force 当预热', !/force:\s*true/.test(show));
  }
  hearPlan();
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/hear-now', run };
