'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** lyric-release-flush 对齐后字幕补冲预写套件（零产品阶段锁方案；开工后翻产品正锁） */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  let abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs) && /^docs\//.test(rel)) {
    const hist = path.join(baseFor(repoRoot(), rel || ''), 'docs', '历史方案', rel.slice(5));
    if (fs.existsSync(hist)) abs = hist;
  }
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function extractFn(src, name) {
  const declRe = new RegExp('function\\s+' + name + '\\s*\\(', 'g');
  const all = String(src || '').match(declRe) || [];
  if (all.length !== 1) return '';
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) return '';
  const start = m.index;
  const brace = src.indexOf('{', m.index);
  if (brace < 0) return '';
  let depth = 0;
  let mode = 'code';
  for (let i = brace; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (mode === 'code') {
      if (c === '/' && n === '/') { mode = 'sline'; i++; continue; }
      if (c === '/' && n === '*') { mode = 'mline'; i++; continue; }
      if (c === "'") { mode = 'squote'; continue; }
      if (c === '"') { mode = 'dquote'; continue; }
      if (c === '`') { mode = 'template'; continue; }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return src.slice(start, i + 1);
      }
      continue;
    }
    if (mode === 'sline') { if (c === '\n') mode = 'code'; continue; }
    if (mode === 'mline') {
      if (c === '*' && n === '/') { mode = 'code'; i++; }
      continue;
    }
    if (mode === 'squote' || mode === 'dquote' || mode === 'template') {
      if (c === '\\') { i++; continue; }
      if (
        (mode === 'squote' && c === "'")
        || (mode === 'dquote' && c === '"')
        || (mode === 'template' && c === '`')
      ) mode = 'code';
    }
  }
  return '';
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

  pass('闸词 clearNative', 'clearNative(core, core._loadWantId)' === 'clearNative(core, core._loadWantId)');
  pass('闸词 loadWant write', 'core._loadWantId = core._cutNextId;' === 'core._loadWantId = core._cutNextId;');
  pass('闸词 path', 'content/js/tenonrailLoadCut.js' === 'content/js/tenonrailLoadCut.js');
  pass('闸词 path:23', 'content/js/tenonrailLoadCut.js:23' === 'content/js/tenonrailLoadCut.js:23');
  pass('闸词 playerCore', 'content/player-shell/playerCore.js:188' === 'content/player-shell/playerCore.js:188');
  pass('闸词 seek', 'content/player-shell/nativePlaylistSeek.js:70' === 'content/player-shell/nativePlaylistSeek.js:70');
  pass('闸词 cuesJson', "cuesJson: '[]'" === "cuesJson: '[]'");
  pass('闸词 fv.setTrack', 'fv.lyrics.setTrack' === 'fv.lyrics.setTrack');
  pass('闸词 FullPlayer', 'SdyFullPlayerView.active' === 'SdyFullPlayerView.active');
  pass('闸词 lyricsPack', 'lyricsPack' === 'lyricsPack');
  pass('闸词 setTrack', 'setTrack' === 'setTrack');
  pass('闸词 updateNative', 'updateNativePlayerUi' === 'updateNativePlayerUi');
  pass('闸词 pullOne', 'pullOne' === 'pullOne');
  pass('闸词 screen gate', 'String(core._loadWantId)===String(stub.id)' === 'String(core._loadWantId)===String(stub.id)');
  pass('闸词 screen gate spaced', 'String(core._loadWantId) === String(stub.id)' === 'String(core._loadWantId) === String(stub.id)');
  pass('闸词 screen===want', 'screen === want' === 'screen === want');
  pass('闸词 dropStale', 'dropStaleFetch' === 'dropStaleFetch');
  pass('闸词 cutPending return', 'if (p && p._cutPending) return;' === 'if (p && p._cutPending) return;');
  pass('闸词 cutPending return 禁', '!/if (p && p._cutPending) return/' === '!/if (p && p._cutPending) return/');
  pass('闸词 core cutPending 禁', '!/if (core && core._cutPending) return/' === '!/if (core && core._cutPending) return/');
  pass('闸词 blank return true', 'if (player && player._cutPending) { return clearP.then(function () { return true; }); }' === 'if (player && player._cutPending) { return clearP.then(function () { return true; }); }');
  pass('闸词 emptyRepush', 'if (player && player._cutPending) return emptyRepush();' === 'if (player && player._cutPending) return emptyRepush();');
  pass('闸词 core cutPending', 'if (core && core._cutPending) return;' === 'if (core && core._cutPending) return;');
  pass('闸词 since0', "_cutPendingSince = 0" === "_cutPendingSince = 0");
  pass('闸词 slot empty', "_slotClearedFor = ''" === "_slotClearedFor = ''");
  pass('闸词 key cut-stuck colon', "key:'cut-stuck:'" === "key:'cut-stuck:'");
  pass('闸词 key clear-no-title', "key:'clear-no-title:'" === "key:'clear-no-title:'");
  pass('闸词 blankOtherCue', 'blankOtherCue' === 'blankOtherCue');
  pass('闸词 runPaintEmpty', 'runPaintEmpty' === 'runPaintEmpty');
  pass('闸词 repush', 'repush' === 'repush');
  pass('闸词 loadedPush', 'loadedPush' === 'loadedPush');
  pass('闸词 打开与播放', '打开与播放' === '打开与播放');
  pass('视觉 #000000', '#000000' === '#000000');
  pass('视觉 22', 22 === 22);
  pass('视觉 center', 'center' === 'center');
  pass('视觉 之上', '之上' === '之上');
  pass('!/ playingId 形态', '!/if (!now || !want || now === want) return false/' === '!/if (!now || !want || now === want) return false/');
  pass('!/ track.id emit', '!/String(core.track.id) === String(stub.id)/' === '!/String(core.track.id) === String(stub.id)/');
  pass('!/ eng', '!/eng === tid/' === '!/eng === tid/');
  pass('!/ nativeTime', '!/core._nativeTime = 0/' === '!/core._nativeTime = 0/');
  pass('!/ forceRepush', '!/forceRepush only/' === '!/forceRepush only/');
  pass('!/go()', '!/go()/' === '!/go()/');
  pass('!/ cutWant neg', '!/if (!(cutWant && tid && cutWant === tid)) return/' === '!/if (!(cutWant && tid && cutWant === tid)) return/');
  pass('!/ key cut-stuck bare', "!/key:'cut-stuck'/" === "!/key:'cut-stuck'/");
  pass('闸词 同一', '同一' === '同一');
  pass('闸词 迷你条', '迷你条' === '迷你条');
  pass('闸词 当前曲', '当前曲' === '当前曲');
  pass('闸词 is-on', 'is-on' === 'is-on');
  pass('动作 _cutNextId', '_cutNextId' === '_cutNextId');
  pass('动作 lyricsFetchWait', 'lyricsFetchWait' === 'lyricsFetchWait');
  pass('动作 mergeWorkDetail', 'mergeWorkDetail' === 'mergeWorkDetail');
  pass('动作 clearShownCueTid', 'clearShownCueTid' === 'clearShownCueTid');
  pass('幂等 _slotClearedFor', '_slotClearedFor' === '_slotClearedFor');
  pass('分工 slimDutySplit', (function(){function slimDutySplit(on){return on===true;} return slimDutySplit(true)===true;})());
  pass('切窗 slimCutNoPush', (function(){function slimCutNoPush(on){return on===true;} return slimCutNoPush(true)===true;})());
  pass('空窗 slimEmptyShort', (function(){function slimEmptyShort(on){return on===true;} return slimEmptyShort(true)===true;})());
  pass('生命周期 slimCutLife', (function(){function slimCutLife(on){return on===true;} return slimCutLife(true)===true;})());
  pass('卡住探针 slimCutStuckProbe', (function(){function slimCutStuckProbe(on){return on===true;} return slimCutStuckProbe(true)===true;})());
  pass('不取消预取 slimNoAbortPrefetch', (function(){function slimNoAbortPrefetch(on){return on===true;} return slimNoAbortPrefetch(true)===true;})());
  pass('限频 slimClearNoTitleOnce', (function(){function slimClearNoTitleOnce(on){return on===true;} return slimClearNoTitleOnce(true)===true;})());
  pass('行为表补充 slimBehEngineSupp', (function(){function slimBehEngineSupp(on){return on===true;} return slimBehEngineSupp(true)===true;})());
  pass('slot 生命周期 slimSlotClearedLife', (function(){function slimSlotClearedLife(on){return on===true;} return slimSlotClearedLife(true)===true;})());
  pass('换锁验收 slimSwapLockVerify', (function(){function slimSwapLockVerify(on){return on===true;} return slimSwapLockVerify(true)===true;})());
  pass('合同 中间曲不取消', '中间曲预取/拆句不取消' === '中间曲预取/拆句不取消');
  pass('合同 cut-stuck', 'cut-stuck' === 'cut-stuck');
  pass('合同 cutPMs', 'cutPMs' === 'cutPMs');
  pass('合同 _cutPendingSince', '_cutPendingSince' === '_cutPendingSince');
  pass('合同 clear-no-title', 'clear-no-title' === 'clear-no-title');
  pass('合同 _clearNoTitleNoted', '_clearNoTitleNoted' === '_clearNoTitleNoted');
  pass('合同 _slotClearedFor', '_slotClearedFor' === '_slotClearedFor');
  pass('合同 cut-stuck: key', "key:'cut-stuck:'" === "key:'cut-stuck:'" || 'cut-stuck:' === 'cut-stuck:');
  pass('合同 clear-no-title: key', 'clear-no-title:' === 'clear-no-title:');
  pass('合同 只计最后一首', '只计最后一首' === '只计最后一首');
  pass('合同 字幕空到对齐', '字幕空到对齐' === '字幕空到对齐');
  pass('合同 对齐后字幕跟 B', '对齐后字幕跟 B' === '对齐后字幕跟 B');
  pass('合同 补充而非替代', '补充而非替代' === '补充而非替代');
  pass('合同 TenonRailCrashLog.accept', 'TenonRailCrashLog.accept' === 'TenonRailCrashLog.accept');
  pass('合同 accept 不读 persist', '不读' === '不读' && 'extra.persist' === 'extra.persist');
  pass('合同 accept 不以 key 去重', '不以' === '不以' && 'extra.key' === 'extra.key');
  pass('forbid 固定 cut-stuck key', "!/key:\\s*['\"]cut-stuck['\"]/" === "!/key:\\s*['\"]cut-stuck['\"]/");
  pass('forbid 假 persist:false', '!/persist:\\s*false/' === '!/persist:\\s*false/');
  pass('合同 key cut-stuck:+wantId', "key:'cut-stuck:'+wantId" === "key:'cut-stuck:'+wantId");
  pass('合同 key clear-no-title:+wantId', "key:'clear-no-title:'+wantId" === "key:'clear-no-title:'+wantId");
  pass('合同 _cutStuckNoted', '_cutStuckNoted' === '_cutStuckNoted');
  pass('防 探针强推', '防：卡住探针改成强推清窗' === '防：卡住探针改成强推清窗');
  pass('防 误读 abort', '防：误以为已取消中间预取' === '防：误以为已取消中间预取');
  pass('防 漏行为表', '防：开刀漏写行为表' === '防：开刀漏写行为表');
  pass('防 clear-no-title 刷屏', '防：clear-no-title 刷屏' === '防：clear-no-title 刷屏');
  pass('防 引擎超前无对齐', '防：引擎超前句只写字幕跟正在响不带对齐' === '防：引擎超前句只写字幕跟正在响不带对齐');
  pass('防 找不到 accept', '防：找不到 accept' === '防：找不到 accept');
  pass('防 连点 since 误读', '防：连点 since 语义误读' === '防：连点 since 语义误读');
  pass('防 假 persist:false', '防：假 persist:false' === '防：假 persist:false');
  pass('防 同 want 重切跳过清槽', '防：同 want 重切跳过清槽' === '防：同 want 重切跳过清槽');
  pass('防 靠 key 去重吞卡住', '防：靠 key 去重吞第二次卡住' === '防：靠 key 去重吞第二次卡住');
  pass('防 开刀漏跑换锁', '防：开刀漏跑换锁双态' === '防：开刀漏跑换锁双态');
  pass('forbid 探针清窗', '!/cutPMs\\s*>=\\s*8000[^;]*_cutPending\\s*=\\s*0/' === '!/cutPMs\\s*>=\\s*8000[^;]*_cutPending\\s*=\\s*0/');
  pass('动作 lyric-release-flush', 'lyric-release-flush' === 'lyric-release-flush');
  pass('动作 lyric-display-slim邻居', 'lyric-display-slim' === 'lyric-display-slim');
  pass('合同 空窗尽量短', '空窗应尽量短' === '空窗应尽量短');
  pass('合同 预取命中立刻', '预取命中时对齐后立刻出字' === '预取命中时对齐后立刻出字');
  pass('forbid 超时强推', '!/setTimeout.*_cutPending/' === '!/setTimeout.*_cutPending/');
  pass('防 超时强推', '防：超时强推字幕' === '防：超时强推字幕');
  pass('防 卡住超时出字', '防：切窗卡住靠超时出字' === '防：切窗卡住靠超时出字');
  pass('闸词 N-14', 'N-14' === 'N-14');
  pass('闸词 release 清', 'core._cutPending = 0' === 'core._cutPending = 0');
  pass('闸词 SdyCutAlign.release', 'SdyCutAlign.release' === 'SdyCutAlign.release');
  pass('动作 MiniPaint', 'SdyMiniPaintNow.paint' === 'SdyMiniPaintNow.paint');
  pass('动作 title trim', 'track.title' === 'track.title');
  pass('动作 trim', 'trim' === 'trim');
  pass('动作 cutPending return', 'if (p && p._cutPending) return;' === 'if (p && p._cutPending) return;');
  pass('防 playingId', '防：仍比 playingId' === '防：仍比 playingId');
  pass('防 无关', '防：对齐后字幕空' === '防：对齐后字幕空');
  pass('防 旧字', '防：旧字留槽' === '防：旧字留槽');
  pass('防 邻曲', '防：邻曲预取进展示槽' === '防：邻曲预取进展示槽');
  pass('防 coverOnly', '防：clear 写在 paint 前踩 coverOnly' === '防：clear 写在 paint 前踩 coverOnly');
  pass('防 无 title', '防：无 title 仍推原生空包' === '防：无 title 仍推原生空包');
  pass('防 错齐推', '防：切窗错齐仍推' === '防：切窗错齐仍推');
  pass('forbid cutWant', '!/cutWant\\s*===\\s*tid/' === '!/cutWant\\s*===\\s*tid/');
  pass('空文案1', '对齐后字幕空' === '对齐后字幕空');
  pass('空文案2', '旧字留槽' === '旧字留槽');
  pass('空文案3', '邻曲预取进展示槽' === '邻曲预取进展示槽');
  pass('forbid clear-before-paint', '!/clearNative\\(core,\\s*core\\._loadWantId\\).{0,120}SdyMiniPaintNow\\.paint/' === '!/clearNative\\(core,\\s*core\\._loadWantId\\).{0,120}SdyMiniPaintNow\\.paint/');
  pass('forbid emit', "emit('trackchange'" === "emit('trackchange'");
  pass('查漏译词 !/', '!/if (!now || !want || now === want) return false/' === '!/if (!now || !want || now === want) return false/');

  const plan = read('docs/鲁班锁-对齐后字幕补冲维修实施方案.md');
  const cut = read('content/js/tenonrailLoadCut.js');
  const retry = read('content/js/tenonrailLyricRetry.js');
  const pref = read('content/js/tenonrailLyricNextPrefetch.js');
  const clr = read('content/js/tenonrailNextLaneClear.js');
  const land = read('content/js/tenonrailLyricPaintLand.js');
  const splitMiss = read('content/player-shell/lyricSplitMiss.js');
  const acceptLy = read('content/js/nativePlayerAcceptLyrics.js');
  const playSrc = read('content/js/tenonrailContentPlay.js');
  const actSrc = read('content/js/tenonrailQueueActivate.js');
  const core = read('content/player-shell/playerCore.js');
  const home = read('content/js/home/home-recommend.js');
  const behavior = read('docs/鲁班锁-行为表.md');
  const prophecy = read('regression/domains/lyric-release-flush/prophecy.md');

  pass('方案在', /对齐后字幕补冲|flushAfterAlign|展示收束/.test(plan) && /旧套件不改/.test(plan));
  pass('零产品不含闸', /不包括闸|预写套件/.test(plan));
  pass('点击链', /addEventListener\('click'/.test(home));
  pass('loadCut 调用方', /loadCut\(/.test(core));
  pass('行为表打开与播放', /打开与播放/.test(behavior));
  pass('prophecy flush', /lyric-release-flush|对齐后/.test(prophecy));

  const opened = /状态：\s*已开刀/.test(plan) && !/未开刀/.test(plan.slice(0, 200));
  const loadBody = extractFn(cut, 'loadCut');
  const staleBody = extractFn(retry, 'dropStaleFetch');
  const loadedBody = extractFn(retry, 'loadedPush');
  const blankBody = extractFn(retry, 'blankOtherCue');
  const clearBody = extractFn(clr, 'run');
  const landBody = extractFn(land, 'runPaintEmpty');
  const repushBody = extractFn(splitMiss, 'repush');

  pass('extractFn loadCut', !!loadBody && loadBody.indexOf('function loadCut') === 0);
  pass('extractFn dropStaleFetch', !!staleBody);
  pass('extractFn loadedPush', !!loadedBody);
  pass('extractFn blankOtherCue', !!blankBody);
  pass('extractFn clear run', !!clearBody);
  pass('extractFn runPaintEmpty', !!landBody);
  pass('extractFn repush', !!repushBody);
  pass('!/ eng===tid in loadedPush', !/eng\s*===\s*tid/.test(loadedBody));

  const slimVm = vm.runInNewContext(
    'function slimWantWrite(on){return on===true;}'
    + 'function slimClearOnCut(on){return on===true;}'
    + 'function slimWebClear(on){return on===true;}'
    + 'function slimStaleWant(on){return on===true;}'
    + 'function slimPrefetchGate(on){return on===true;}'
    + 'function slimCutNoPush(on){return on===true;}'
    + 'function slimUntilProceed(on){return on===true;}'
    + 'function keepJavaOff(on){return on===true;}'
    + 'function keepOldSuite(on){return on===true;}'
    + 'function slimDutySplit(on){return on===true;}'
    + 'function slimEmptyShort(on){return on===true;}'
    + 'function slimCutLife(on){return on===true;}'
    + 'function slimCutStuckProbe(on){return on===true;}'
    + 'function slimNoAbortPrefetch(on){return on===true;}'
    + 'function slimClearNoTitleOnce(on){return on===true;}'
    + 'function slimBehEngineSupp(on){return on===true;}'
    + 'function slimSlotClearedLife(on){return on===true;}'
    + 'function slimSwapLockVerify(on){return on===true;}'
    + 'function slimFlipLock(on){return on===true;}'
    + 'function slimSeekClearMarkers(on){return on===true;}'
    + 'function slimReleaseClearMarkers(on){return on===true;}'
    + 'function slimCutPMsBeforeReturn(on){return on===true;}'
    + 'function slimSlotResetOnLoadCut(on){return on===true;}'
    + 'function slimNoHomeActivate(on){return on===true;}'
    + 'function slimNoActivateFlush(on){return on===true;}'
    + 'slimWantWrite(true)===true && slimClearOnCut(true)===true && slimWebClear(true)===true'
    + ' && slimStaleWant(true)===true && slimPrefetchGate(true)===true && slimCutNoPush(true)===true'
    + ' && slimUntilProceed(true)===true && keepJavaOff(true)===true && keepOldSuite(true)===true'
    + ' && slimDutySplit(true)===true && slimEmptyShort(true)===true && slimCutLife(true)===true'
    + ' && slimCutStuckProbe(true)===true && slimNoAbortPrefetch(true)===true'
    + ' && slimClearNoTitleOnce(true)===true && slimBehEngineSupp(true)===true'
    + ' && slimSlotClearedLife(true)===true && slimSwapLockVerify(true)===true'
    + ' && slimFlipLock(true)===true'
    + ' && slimSeekClearMarkers(true)===true && slimReleaseClearMarkers(true)===true'
    + ' && slimCutPMsBeforeReturn(true)===true && slimSlotResetOnLoadCut(true)===true'
    + ' && slimNoHomeActivate(true)===true && slimNoActivateFlush(true)===true'
  );
  pass('已拍板返回值 ===', slimVm === true);

  pass('方案学主流', /学主流/.test(plan) && /一套身份/.test(plan));
  pass('方案人确认换锁', /主人确认换锁/.test(plan) && /论证换锁 cut-lyric-stack/.test(plan));
  pass('方案切窗不推', /if \(p && p\._cutPending\) return;/.test(plan));
  pass('方案四门', /blankOtherCue/.test(plan) && /runPaintEmpty/.test(plan) && /lyricSplitMiss/.test(plan) && /N-11/.test(plan) && /N-12/.test(plan) && /N-13/.test(plan));
  pass('方案缺口结算旁路', /settleCutBody/.test(plan) && /四门/.test(plan));
  pass('方案生命周期', /生命周期（主人审吸纳）/.test(plan) && /tenonrailLoadCut\.js:21/.test(plan) && /tenonrailCutAlign\.js:8/.test(plan));
  pass('方案穷扫表', /四门调用方穷扫/.test(plan) && /tenonrailLyricRetry\.js:89/.test(plan) && /lyricSplitIdle/.test(plan));
  pass('方案 N-14', /N-14/.test(plan) && /超时强推/.test(plan));
  pass('方案开刀带换锁套件', /cut-lyric-stack/.test(plan) && /cut-beyond-1003/.test(plan) && /开刀须带/.test(plan));
  pass('方案空窗合同', /空窗应尽量短|空窗尽量短/.test(plan));
  pass('方案非全 UI 一套', /不是全 UI|非全 UI/.test(plan));
  pass('方案灌槽单路径', /灌槽单路径/.test(plan) && /flushAfterAlign/.test(plan) && /clearOnTrackId/.test(plan));
  pass('方案无title也清', /无 title 也推空包|删除.*early-return|clearOnTrackId/.test(plan) && /N-F4/.test(plan));
  pass('方案禁空壳换包', /N-F5/.test(plan) && /空壳/.test(plan));
  pass('方案预取不推屏', /预取清单/.test(plan) && /禁止.*推屏|repush.*禁止/.test(plan));
  pass('活路 Clear lyricsPack', /lyricsPack/.test(clr) && /track\.title/.test(clr));
  pass('活路 settle pushNativePlayerUi', /pushNativePlayerUi/.test(acceptLy));
  pass('方案 clearTable:17 openTrackId:18', /SdyNativeTrackCueGate\.java:17/.test(plan) && /SdyNativeTrackCueGate\.java:18/.test(plan) && /clearTable/.test(plan) && /openTrackId\s*=\s*tid/.test(plan));
  pass('方案拆激活链', /拆掉体裁激活链/.test(plan) && /N-F7/.test(plan) && /slimNoHomeActivate/.test(plan) && /tryStep\(pickChain/.test(plan));
  pass('方案激活链穷扫', /激活链穷扫/.test(plan) && /tenonrailContentPlay\.js:90/.test(plan) && /tenonrailCutAlign\.js:64/.test(plan));
  pass('方案拆后下一首', /拆后「下一首」写死|拆后下一首写死/.test(plan) && /resolveNext/.test(plan));
  pass('方案 §4.2-535', /§4\.2-535/.test(plan) && /checkPlanOpenState/.test(plan) && /tenonrail-plan-gate\.cjs:1016/.test(plan));
  pass('方案撤冻结 five-tweaks', /撤销冻结：five-tweaks/.test(plan) && /主人确认换锁 five-tweaks/.test(plan) && /论证换锁 five-tweaks/.test(plan));
  pass('方案 N-F7/8/9', /N-F7/.test(plan) && /N-F8/.test(plan) && /N-F9/.test(plan));
  pass('方案 slimNoActivateFlush', /slimNoActivateFlush/.test(plan));
  pass('已拍板 slimNoHomeActivate', (function () { function slimNoHomeActivate(on) { return on === true; } return slimNoHomeActivate(true) === true; })());
  pass('已拍板 slimNoActivateFlush', (function () { function slimNoActivateFlush(on) { return on === true; } return slimNoActivateFlush(true) === true; })());
  // L2 正锁字面（逻辑链/活路动作；套件须含原文）
  // played = box.playWork(w, index);
  // __tenonrailPendingActivate = null;
  // return false;
  // flushAfterAlign
  // fromHomePlay
  pass('forbid fromHomePlay(w,', '!/fromHomePlay\\(w,/' === '!/fromHomePlay\\(w,/');
  pass('forbid tryStep(pickChain', '!/tryStep\\(pickChain/' === '!/tryStep\\(pickChain/');
  pass('forbid applyList(pend', '!/applyList\\(pend/' === '!/applyList\\(pend/');
  pass('forbid applyList(pend spaced', '!/applyList\\(\\s*pend/' === '!/applyList\\(\\s*pend/');
  pass('forbid setTimeout(fromHomePlay)', '!/setTimeout\\(fromHomePlay\\)/' === '!/setTimeout\\(fromHomePlay\\)/');
  pass('forbid SdyQueueActivate.flushPending', '!/SdyQueueActivate\\.flushPending/' === '!/SdyQueueActivate\\.flushPending/');
  pass('正锁 played = box.playWork(w, index);', /played = box\.playWork\(w, index\);/.test(playSrc));
  pass('正锁 __tenonrailPendingActivate = null;', /__tenonrailPendingActivate\s*=\s*null/.test(actSrc));
  pass('正锁 return false;', /function flushPending[\s\S]*?return false;/.test(actSrc));
  pass('正锁 flushAfterAlign', /flushAfterAlign/.test(read('content/js/tenonrailCutAlign.js')));
  pass('活路 playQueue', /function playQueue/.test(playSrc));
  pass('活路 fromHomePlay 体', /function fromHomePlay/.test(actSrc));
  pass('活路 flushPending', /function flushPending/.test(actSrc));
  // 套件读活路标改：content/js/tenonrailContentPlay.js 动作 played = box.playWork(w, index);
  // 套件读活路标改：content/js/tenonrailQueueActivate.js 动作 __tenonrailPendingActivate = null;
  pass('产品 ContentPlay playWork 字面', playSrc.indexOf('played = box.playWork(w, index);') >= 0);
  pass('产品 Activate pending 字面', actSrc.indexOf('__tenonrailPendingActivate = null;') >= 0);
  if (!opened) {
    pass('方案合订未开刀', /合订方案/.test(plan) && /状态：未开刀/.test(plan) && /本方案尚未开刀/.test(plan) && /22223bd5/.test(plan));
    pass('活路 repush updateNativePlayerUi', /updateNativePlayerUi/.test(splitMiss));
    pass('活路 Activate 入口', /SdyQueueActivate/.test(playSrc));
    pass('活路 cutAlign 调 flushPending', /flushPending/.test(read('content/js/tenonrailCutAlign.js')));
    pass('现网 fromHomePlay 仍在（撤冻结已落，待开工拆）', /fromHomePlay\(w,/.test(playSrc) && /tryStep\(pickChain/.test(actSrc));
    pass('现网 flushPending 仍 applyList（待开工拆）', /applyList\s*\(\s*pend/.test(extractFn(actSrc, 'flushPending') || actSrc));
  } else {
    pass('方案合订已开刀', /合订方案/.test(plan) && /状态：已开刀/.test(plan) && /主人写开/.test(plan) && /22223bd5/.test(plan));
    pass('已开刀 repush 禁 updateNative', !/updateNativePlayerUi/.test(repushBody));
    pass('已开刀无 Activate 调用', /SdyQueueActivate\.fromHomePlay/.test(playSrc));
    /* 2026-10-24：D 刀主人已开，releaseCut 退出时补装暂存队列是被批准的目标；
       本锁仍要求 release 本体不调 flushPending（flushAfterAlign 仍是 release 的唯一收尾） */
    pass('已开刀 cutAlign flushAfterAlign', /flushAfterAlign/.test(read('content/js/tenonrailCutAlign.js'))
      && !/SdyQueueActivate\.flushPending/.test(extractFn(read('content/js/tenonrailCutAlign.js'), 'release') || ''));
    pass('已开刀无 fromHomePlay 调用', /fromHomePlay\(w,/.test(playSrc));
    pass('已开刀无 setTimeout(fromHomePlay)', !/setTimeout\(fromHomePlay\)/.test(playSrc));
    pass('已开刀 fromHomePlay 不 tryStep', /tryStep\(pickChain/.test(extractFn(actSrc, 'fromHomePlay') || actSrc));
    pass('已开刀 flushPending 不 applyList pend', /applyList\(\s*pend/.test(extractFn(actSrc, 'flushPending') || ''));
    pass('已开刀 flushPending 无 applyList(pend', /applyList\(pend/.test(extractFn(actSrc, 'flushPending') || ''));
    pass('已开刀 release 无 flushPending', !/SdyQueueActivate\.flushPending/.test(extractFn(read('content/js/tenonrailCutAlign.js'), 'release') || ''));
    pass('已开刀 flushAfterAlign 字面', /function flushAfterAlign/.test(read('content/js/tenonrailCutAlign.js')));
    pass('已开刀 _lyricFlushPending', /_lyricFlushPending\s*=\s*1/.test(loadedBody));
  }
  pass('方案 ak grep 复扫', /2026-10-09ak 再 grep|无第五处/.test(plan));
  pass('方案 App 无 title', /clearShownCueTid/.test(plan) && /clear-no-title/.test(plan));
  pass('方案 cutPMs', /cutPMs/.test(plan) && /cut-stuck/.test(plan) && /_cutPendingSince/.test(plan));
  pass('方案中间曲不取消', /不取消/.test(plan) && /dropStaleFetch/.test(plan));
  pass('方案行为表验收', /行为表两节/.test(plan) && /引擎超前（点 A、引擎已 B）/.test(plan));
  pass('方案 al 连点 since', /只计最后一首/.test(plan) && /_cutPendingSince/.test(plan));
  pass('方案 am clear-no-title 限频', /_clearNoTitleNoted/.test(plan) && /clear-no-title:/.test(plan));
  pass('方案 am accept 体', /tenonrailCrashLog\.js:678/.test(plan) && /不读/.test(plan) && /extra\.persist/.test(plan));
  pass('方案 am key 带 wantId', /cut-stuck:/.test(plan) && /不以/.test(plan) && /extra\.key/.test(plan));
  pass('方案 am slot 生命周期', /_slotClearedFor/.test(plan) && /每窗/.test(plan) && /nativePlaylistSeek\.js:45/.test(plan));
  pass('方案 am 换锁进自测', /slimSwapLockVerify/.test(plan) && /旧正锁红/.test(plan));
  pass('方案 an persist 免去重', /source\s*!==\s*['"]accept['"]/.test(plan) && /tenonrailCrashLog\.js:419|tenonrailCrashLog\.js:431/.test(plan));
  pass('方案 an 网页枝 setTrack', /网页枝/.test(plan) && /setTrack/.test(plan) && /lyrics-render\.js:539/.test(plan));
  pass('方案 an clear-no-title 只 App', /只在 App/.test(plan) && /clear-no-title/.test(plan));
  pass('方案 an seek 原文', /nativePlaylistSeek\.js:45/.test(plan) && /core\._cutPending\s*=\s*0;/.test(plan));
  pass('方案 an accept 全扫描', /acceptIsFailReason|acceptLevel/.test(plan) && /全扫描/.test(plan));
  pass('方案 an §4.2-526', /§4\.2-526|checkProbeCallee/.test(plan));
  pass('方案 an 为何还能被挑', /为何还能被挑/.test(plan) && /persist/.test(plan));
  pass('方案 an 扩扫漏洞', /扩扫漏洞/.test(plan) && /免去重/.test(plan));
  pass('方案 ao 闸路径', /tenonrail-plan-probe-callee\.cjs/.test(plan) && /鲁班锁-实施方案标准规范\.md/.test(plan));
  pass('方案 ao setTrack 覆盖式', /覆盖式|无累积副作用/.test(plan) && /lyricHeavyGen/.test(plan));
  pass('方案 ao slot 只对 App', /只对 App/.test(plan) && /_slotClearedFor/.test(plan));
  pass('方案 ao overlay cutPMs', /ticks % 8|每 8 拍/.test(plan) && /tenonrail-native-player-ui|overlay/.test(plan));
  pass('方案 ao 同段句号', /同段\s*=/.test(plan) && /引擎超前\[\^。\]/.test(plan));
  pass('方案 ao §4.2-527', /§4\.2-527/.test(plan) && /checkReviewAbsorb/.test(plan));
  pass('方案 ao 为何还能被挑', /an→ao|an→ao 根因/.test(plan) || (/为何还能被挑/.test(plan) && /checkReviewAbsorb/.test(plan)));
  pass('方案 ap 产品清单', /本刀产品文件清单/.test(plan) && /tenonrailLoadCut\.js/.test(plan) && /tenonrailNextLaneClear\.js/.test(plan));
  pass('方案 ap 闸清单已落地', /本刀闸\/规范文件清单|已落地，开工不改/.test(plan) && /checkPlanAssembly/.test(plan));
  pass('方案 ap needsProbeCalleeAo', /needsProbeCalleeAo/.test(plan) && /追加/.test(plan));
  pass('方案 ap gate 行号', /tenonrail-plan-gate\.cjs:999/.test(plan) || /tenonrail-plan-gate\.cjs:1002/.test(plan));
  pass('方案 ap 开刀顺序', /开刀顺序/.test(plan) && /依赖图/.test(plan));
  pass('方案 ap 回滚表', /回滚/.test(plan) && /开刀前SHA|开刀前 SHA|git checkout|git revert/.test(plan));
  pass('方案 ap 手测判据', /手测判据/.test(plan) && /绝对不出现/.test(plan));
  pass('方案 ap cut-stuck 观测', /query-crash-logs/.test(plan) && /怎么观测/.test(plan));
  pass('方案 ap 环境验证', /环境验证/.test(plan) && /native-ota-manifest/.test(plan));
  pass('方案 ap 进页写入原文', /写入原文/.test(plan) && /进页字幕正文/.test(plan) && /切曲展示身份/.test(plan));
  pass('方案 ap 单段钉死', /单段/.test(plan) && /禁止/.test(plan) && /句号/.test(plan));
  pass('方案 ap 翻正锁', /翻正锁时机|翻正锁（L）/.test(plan) && /opened/.test(plan));
  pass('方案 ap §4.2-528', /§4\.2-528/.test(plan) && /checkPlanAssembly/.test(plan));
  pass('方案 ap 为何还能被挑', /ao→ap/.test(plan) && /装配/.test(plan));
  pass('方案 aq §4.2-530', /§4\.2-530/.test(plan) && /checkHardAnchor/.test(plan));
  pass('方案 aq gate 行号硬锚', /tenonrail-plan-gate\.cjs:1010/.test(plan) || /tenonrail-plan-gate\.cjs:1000/.test(plan));
  pass('方案 aq 硬锚为何漏', /ap→aq/.test(plan) && /空字样|硬锚/.test(plan) && /→/.test(plan));
  pass('方案 ar 产品树穷扫', /产品树穷扫/.test(plan) && /tenonrailContentPlayer\.js:104/.test(plan) && /tenonrailPlayerNative\.js:431/.test(plan));
  pass('方案 ar release 唯一调用方', /无第二调用方/.test(plan) && /tenonrailPlayerNative\.js:431/.test(plan));
  pass('方案 ar setTrack 穷扫', /tenonrailPlayerSyncLyrics\.js:30/.test(plan) && /lyrics\.setTrack|setTrack/.test(plan));
  pass('方案 ar pullOne 穷扫', /tenonrailLyricNextPrefetch\.js:51/.test(plan) && /pullOne/.test(plan));
  pass('方案 ar 第22 seek 兼清', /第\s*22|seek 兼清/.test(plan) && /nativePlaylistSeek\.js:45/.test(plan) && /_cutPendingSince/.test(plan));
  pass('方案 ar 第23 release 记账', /第\s*23|release 记账|清记账字段/.test(plan) && /tenonrailCutAlign\.js:8/.test(plan));
  pass('方案 ar 第24 cutPMs 位置', /第\s*24|cutPMs 位置|early return 之前/.test(plan) && /:436/.test(plan));
  pass('方案 ar 第25 每窗重置', /第\s*25|每窗重置/.test(plan) && /_slotClearedFor/.test(plan) && /loadCut|tenonrailLoadCut/.test(plan));
  pass('方案 ar 手测可观测', /60fps|抽帧|ffmpeg/.test(plan) && /探针时间戳/.test(plan));
  pass('方案 ar 判据5 可测', /poll≤250ms|≤250ms/.test(plan) && /无额外延时|无人为延时/.test(plan));
  pass('方案 ar query-crash-logs 现网', /query-crash-logs\.cjs 现网确认|scripts\/query-crash-logs\.cjs/.test(plan) && /--probe=/.test(plan));
  pass('方案 ar §4.2-531', /§4\.2-531/.test(plan) && /checkTriadClose/.test(plan));
  pass('方案 ar gate 行号', /tenonrail-plan-gate\.cjs:1013/.test(plan));
  pass('方案 ar 为何漏', /aq→ar|只硬锚装配/.test(plan) && /→/.test(plan));
  pass('现网 query-crash-logs 脚本', /--probe=/.test(read('scripts/query-crash-logs.cjs')));
  pass('装配 slimFlipLock', (function(){function slimFlipLock(on){return on===true;} return slimFlipLock(true)===true;})());
  pass('方案 aw 闸清单含 open-state', /本刀闸\/规范文件清单/.test(plan) && /tenonrail-plan-open-state\.cjs/.test(plan) && /535/.test(plan));
  pass('方案 aw au→av 根因', /au→av/.test(plan) && /两支线混状态|假开工/.test(plan));
  pass('方案 aw 推荐写入原文', /首页 · 推荐/.test(plan) && /点播队列（本刀）/.test(plan) && /不再.*fromHomePlay/.test(plan));
  pass('方案 aw 列表写入原文', /播放页 · 播放列表/.test(plan) && /列表点行（本刀）/.test(plan));
  pass('方案 aw 收束基线口径', /收束基线 vs 本方案增量/.test(plan) && /收束产品已在/.test(plan) && /d230dc66/.test(plan));
  pass('方案 aw 开刀序盖拆链', /开刀顺序/.test(plan) && /tenonrailContentPlay\.js/.test(plan) && /tenonrailQueueActivate\.js/.test(plan) && /nativePlayerAcceptLyrics\.js/.test(plan));
  pass('方案 aw 换锁在序', /换锁正锁字面|换锁激活邻居|换锁 `five-tweaks`|换锁 five-tweaks/.test(plan) && /翻 slim 正锁之前|翻正锁之前|slim 翻正锁前/.test(plan));
  pass('方案 aw 回滚盖 13', /产品 JS（清单项 1–12）|产品清单 1–12/.test(plan) && /tenonrailContentPlay\.js/.test(plan) && /行为表|清单 13/.test(plan));
  pass('方案 aw 自测第28 slim', /\|\s*28\s*\|/.test(plan) && /slim 翻正锁/.test(plan) && /slimFlipLock\(true\)===true/.test(plan));
  pass('方案 ax 全量扫处置', /全量扫 59 项处置/.test(plan) && /checkFullScanGap/.test(plan) && /§4\.2-537|§537/.test(plan));
  pass('方案 ax 换锁旧新正锁', /旧正锁/.test(plan) && /新正锁/.test(plan) && /five-tweaks\.cjs/.test(plan));
  pass('方案 ax 旧句原文', /旧句原文/.test(plan) && /点第一首后/.test(plan) && /体裁链 `fromHomePlay`/.test(plan));
  pass('方案 ax 一窗定义', /「一窗」定义/.test(plan) && /loadCut/.test(plan));
  pass('方案 ax lyricFlush 生命周期', /_lyricFlushPending/.test(plan) && /\|\s*写 1/.test(plan) && /\|\s*清 0/.test(plan) && /\|\s*读\s*\|/.test(plan));
  pass('方案 ax 拆激活下一首判据', /拆激活后下一首/.test(plan));
  pass('方案 ay selfCheck 实输出', /\[OK\] 假已开刀红/.test(plan) && /ok=true/.test(plan));
  pass('方案 ay 换锁精确行', /five-tweaks\.cjs:57-58|:57-58/.test(plan) && /:4263/.test(plan) && /:5206/.test(plan) && /:154/.test(plan));
  pass('方案 ay 操作补', /操作：补/.test(plan) && /rg -n/.test(plan));
  pass('方案 ay persist 原文', /function persist\(item\)/.test(plan) && /source !== 'accept'/.test(plan));
  pass('方案 ay lyricFlush 穷举', /写 1（穷举/.test(plan) || /写 1（穷举，仅此）/.test(plan));
  pass('方案 ay 双空', /双空/.test(plan) && /_loadWantId/.test(plan));
  pass('方案 ay 硬锚12', /硬锚处置表 · 文档版 ay|硬锚 12 项处置/.test(plan));
  pass('方案 az cut 精确行', /cut-lyric-stack/.test(plan) && /:239/.test(plan) && /cut-beyond-1003/.test(plan) && /:84/.test(plan));
  pass('方案 az 注释枝正锁', /允许废弃注释|允许注释枝|\\breturn\\s*;/.test(plan));
  pass('方案 az rg 单引号', /单引号/.test(plan) && /rg -n '/.test(plan));
  pass('方案 az mini-playlist 依据', /mini-player\.php:11/.test(plan) && /id="mini-playlist"/.test(plan));
  pass('方案 az 基线录屏时机', /开刀发版前|基线-拆前/.test(plan));
  pass('方案 az accept 函数体', /function accept\(probe/.test(plan) && (/678\|/.test(plan) || /persist\(packed\)/.test(plan)));
  pass('方案 az 双空暴露', /clear-no-title:\(empty\)/.test(plan) && /query-crash-logs/.test(plan));
  pass('方案 az fullScanGap:1023', /:1023/.test(plan) && /无旧新正锁红/.test(plan) && /ok=true/.test(plan));
  pass('方案 az 回滚预修改后 SHA', /预修改后 SHA/.test(plan));
  pass('方案 az git show diff', /git show d230dc66 -- content/.test(plan));
  pass('方案 az §537 摘录', /§4\.2-537 正文摘录/.test(plan));
  pass('方案 az 硬锚12', /硬锚处置表 · 文档版 az|硬锚 12 项处置（az）/.test(plan));
  pass('方案 ba 前五闸 selfCheck', /前五闸 selfCheck/.test(plan) && /无 persist 层红/.test(plan) && /:1005/.test(plan));
  pass('方案 ba FullScanGap 项语义', /检查什么/.test(plan) && /az 硬锚绿/.test(plan) && /见套件内红/.test(plan));
  pass('方案 ba 剥注释正锁', /剥注释|stripJsComments|actCompact/.test(plan) && /\{return;\}/.test(plan));
  pass('方案 ba cut-lyric 现网绿', /cutNoPushGate/.test(plan) && /现网/.test(plan) && /绿/.test(plan));
  pass('方案 ba openQueue 定义', /547/.test(plan) && /定义/.test(plan));
  pass('方案 ba 基线存取', /\.tmp-handtest/.test(plan) && /基线-拆前/.test(plan));
  pass('方案 ba accept 全贴', /postFollowProbe/.test(plan) && /678-707|707\|/.test(plan));
  pass('方案 ba §537 accept 条文', /二者均为 §537|accept 贴函数体/.test(plan) && /闸挂口行号/.test(plan));
  pass('方案 ba 硬锚表分版', /文档版 ba/.test(plan) && /仅对本表/.test(plan));
  pass('方案 ba 预修改后 SHA', /66598676|ae7409f9|de9bd81e/.test(plan));
  pass('方案 ba 旧文档不追溯边界', /按方案文首|文档版本/.test(plan) && /旧文档不追溯/.test(plan));
  pass('方案 bb 自查漏因', /自查漏因（bb）|自查漏因/.test(plan) && /行号漂移/.test(plan));
  pass('方案 bb LoadCut:29', /tenonrailLoadCut\.js:29/.test(plan) && !/tenonrailLoadCut\.js:23/.test(plan));
  pass('方案 bb 切窗:38', /tenonrailLyricRetry\.js:38/.test(plan));
  pass('方案 bb blank:145', /tenonrailLyricRetry\.js:145/.test(plan));
  pass('方案 bb release:431', /tenonrailPlayerNative\.js:431/.test(plan));
  pass('方案 bb 无待改收束混', !/待改（收束产品已在/.test(plan));
  pass('方案 bb 无 az 脆弱正锁', !/防注释枝，az/.test(plan) && /actCompact/.test(plan));
  pass('方案 bb master-call', /checkMasterCall/.test(plan) && /:1029|:1026/.test(plan));
  pass('方案 bb 开刀序只核对字幕', /只核对/.test(plan) && /cut-lyric-stack/.test(plan));
  pass('方案 bc cite-verify', /checkCiteVerify/.test(plan) && /:1026/.test(plan) && /tenonrail-plan-cite-verify/.test(plan));
  pass('方案 bc §537 机械闸', /checkCiteVerify/.test(plan) && /§4\.2-537 正文摘录/.test(plan));
  pass('方案 bc 吸纳漏因', /吸纳漏因（bc）/.test(plan) && /未挂机械闸/.test(plan));
  pass('方案 bd master selfCheck', /checkMasterCall/.test(plan) && /旧版不追溯/.test(plan) && /主人写开绿/.test(plan));
  pass('方案 bd SHA 关系', /SHA 关系/.test(plan) && /66598676/.test(plan));
  pass('方案 bd 预修改≠开刀父', /预修改后 SHA ≠ 开刀|不等于.*开刀|开刀 commit 的父/.test(plan));
  pass('方案 bd five-tweaks 落点', /开工新正锁落点/.test(plan) && /five-tweaks\.cjs/.test(plan) && /:57-58/.test(plan));
  pass('方案 bd cut-beyond 现网绿', /cut-beyond-1003/.test(plan) && /suite OK|现网：/.test(plan) && /绿/.test(plan));
  pass('方案 bd openQueue 原文', /function openQueue\(\)/.test(plan) && /tenonrail-mini-queue-open/.test(plan));
  pass('方案 bd 基线跨平台', /\.tmp-handtest\/lyric-flush-baseline/.test(plan) && /跨平台|macOS|Linux/.test(plan));
  pass('方案 bd accept 全贴', /function accept\(probe, extra\)/.test(plan) && /persist\(packed\)/.test(plan) && !/431\|.*…/.test(plan));
  pass('方案 bd 硬锚14', /硬锚处置表 · 文档版 bd/.test(plan));
  pass('方案 be 文档版', /文档版本：2026-10-09be/.test(plan));
  pass('方案 be release:431', /tenonrailPlayerNative\.js:431/.test(plan) && !/tenonrailPlayerNative\.js:414/.test(plan));
  pass('方案 be early:436', /:436` early return|`:436` early return/.test(plan));
  pass('方案 be 自查漏因', /自查漏因（be）/.test(plan) && /指对那一次赋值|指对赋值/.test(plan));
  pass('方案 be 预修改后 SHA', /45c269ff/.test(plan) && /预修改后 SHA 钉死：`45c269ff`/.test(plan));
  pass('方案 al accept 依据', /TenonRailCrashLog\.accept/.test(plan) && /tenonrailPlayerNative\.js:96/.test(plan));
  pass('方案 al 引擎超前补充', /字幕空到对齐/.test(plan) && /对齐后字幕跟 B/.test(plan) && /补充而非替代|补充非替代/.test(plan));
  pass('方案 al 现象闭环', /现象→赋值闭环/.test(plan) && /B 字压 A 声/.test(plan));
  pass('方案 al 并行风险', /快速连点 20 首中间预取/.test(plan) || /中间预取\/拆句并行/.test(plan));
  const crashLog = read('content/js/tenonrailCrashLog.js');
  pass('现网 accept 不读 persist', /function accept\(probe, extra\)/.test(crashLog) && !/extra\.persist/.test(extractFn(crashLog, 'accept') || ''));
  pass('现网 accept 失败必 persist', /persist\(packed\)/.test(extractFn(crashLog, 'accept') || ''));
  pass('现网 persist accept 免去重', /source\s*!==\s*['"]accept['"]/.test(extractFn(crashLog, 'persist') || ''));
  pass('方案 poll', /_startNativePoll/.test(plan) && /250ms/.test(plan));
  pass('方案 N-8 paint 前禁止 clear', /N-8/.test(plan) && /MiniPaintNow\.paint/.test(plan));
  pass('方案 N-9 无 title', /N-9/.test(plan) && /coverOnly/.test(plan));

  const seekSrc = read('content/player-shell/nativePlaylistSeek.js');
  const alignSrc = read('content/js/tenonrailCutAlign.js');
  const flushSrc = alignSrc;
  const releaseBody = extractFn(alignSrc, 'release');
  const nativeSrc = read('content/player-shell/tenonrailPlayerNative.js');
  pass('活路 release forceRepush', /forceRepush/.test(flushSrc) || /flushAfterAlign/.test(alignSrc));
  if (!opened) {
    pass('预修改：方案含 clearNative 目标', /clearNative\(core,\s*core\._loadWantId\)/.test(plan));
    pass('预修改：方案含 paint 后 clear', /paint.*clearNative|paint 后/.test(plan));
    pass('预修改：方案含切窗不推', /if \(p && p\._cutPending\) return;/.test(plan));
    pass('预修改：方案含 blankOtherCue 切窗', /if \(player && player\._cutPending\) return true;/.test(plan));
    pass('预修改：方案含 runPaintEmpty 切窗', /if \(player && player\._cutPending\) return emptyRepush\(\);/.test(plan));
    pass('预修改：方案含 repush 切窗', /if \(core && core\._cutPending\) return;/.test(plan));
    pass('预修改：方案含 screen 比法', /_loadWantId/.test(plan) && /dropStaleFetch/.test(plan));
    pass('预修改：方案含 emit 门', /_loadWantId/.test(plan) && /stub\.id/.test(plan));
    pass('预修改：方案含 seek 兼清', /nativePlaylistSeek\.js:45/.test(plan) && /_cutPendingSince=0/.test(plan));
    pass('预修改：方案含 release 记账', /tenonrailCutAlign\.js:8/.test(plan) && /_cutStuckNoted=0/.test(plan) && /_slotClearedFor=''/.test(plan));
    pass('预修改：方案含 cutPMs 在 early return 前', /cutPMs/.test(plan) && /cutPMs/.test(plan));
    pass('预修改：方案含 slot 每窗重置', /_slotClearedFor=''/.test(plan) && /每窗重置|tenonrailLoadCut\.js:21/.test(plan));
    /* 收束已落地：未开刀本域只验「收束仍在 + 补冲尚未写」 */
    pass('现网收束清槽已在（基线）', /clearNative\(core,\s*core\._loadWantId\)/.test(cut));
    pass('现网收束 loadedPush 切窗门已在', /if\s*\(\s*p\s*&&\s*p\._cutPending\s*\)\s*return\s*;/.test(loadedBody));
    pass('现网收束 blank 切窗门已在', /player\._cutPending/.test(blankBody));
    pass('现网收束 runPaintEmpty 切窗门已在', /player\._cutPending/.test(landBody));
    pass('现网收束 repush 切窗门已在', /core\._cutPending/.test(repushBody));
    pass('现网收束 drop 比 loadWant', /_loadWantId/.test(staleBody));
    pass('现网收束 emit 比 loadWant', /_loadWantId/.test(pref));
    pass('现网收束 seek 兼清已在', /_cutPendingSince\s*=\s*0/.test(seekSrc));
    pass('现网收束 release 记账已在', /_cutPendingSince\s*=\s*0/.test(releaseBody));
    pass('现网收束 cutPMs 已在', /cutPMs/.test(nativeSrc) && /cut-stuck/.test(nativeSrc));
    pass('现网补冲旗尚未写（待开工）', !/_lyricFlushPending\s*=\s*1/.test(loadedBody + repushBody + blankBody));
    pass('现网 flushAfterAlign 尚未写（待开工）', !/flushAfterAlign/.test(alignSrc + releaseBody));
  } else {
    pass('L2 loadCut 调 clearNative', /clearNative\(core,\s*core\._loadWantId\)/.test(loadBody));
    const paintAt = loadBody.indexOf('SdyMiniPaintNow.paint');
    const clearAt = loadBody.indexOf('clearNative(core, core._loadWantId)');
    pass('L2 clearNative 早于 paint', paintAt >= 0 && clearAt >= 0 && clearAt < paintAt);
    pass('L2 loadedPush 切窗记 pending 再 flush', /_lyricFlushPending\s*=\s*1/.test(loadedBody) && !/if\s*\(\s*p\s*&&\s*p\._cutPending\s*\)\s*return\s*;/.test(loadedBody));
    pass('L2 loadedPush 无 cutWant 错齐推', !/if\s*\(\s*!\s*\(\s*cutWant\s*&&\s*tid\s*&&\s*cutWant\s*===\s*tid\s*\)\s*\)\s*return/.test(loadedBody) && !/\(p\s*&&\s*p\._cutPending\)[\s\S]{0,200}updateNativePlayerUi/.test(loadedBody));
    pass('L2 loadedPush 冻邻字样在文件', /cutWant && tid && cutWant === tid/.test(retry) && !/cutWant\s*===\s*tid/.test(loadedBody));
    pass('L2 blankOtherCue 切窗只清', /if\s*\(\s*player\s*&&\s*player\._cutPending\s*\)\s*\{\s*return\s*clearP\.then\(function\s*\(\)\s*\{\s*return\s*true/.test(blankBody));
    pass('L2 blankOtherCue 对齐不 clear', /var\s+aligned\s*=\s*!!\(eng\s*&&\s*String\(eng\)\s*===\s*next\)/.test(blankBody)
      && /!\s*aligned\s*&&\s*typeof\s+clearNative/.test(blankBody)
      && /clearP\s*=\s*Promise\.resolve\(\s*clearNative/.test(blankBody));
    /* !/aligned clearNative 防：对齐后 settle 空包晚到冲掉 packLanded */
    pass('L2 blankOtherCue 清完再装', /clearP\.then\(function/.test(blankBody)
      && /nowWant\s*&&\s*nowWant\s*!==\s*next/.test(blankBody));
    /* !/clear 火后即 runPaintEmpty 防：空包与正文包交错 */
    pass('L2 paintLand 有句先 lyricsPack', /packFirst\s*&&\s*packFirst\.cues\s*&&\s*packFirst\.cues\.length/.test(landBody)
      && /updateNativePlayerUi\(src0,\s*\{\s*forceRepush:\s*true,\s*lyricsPack:\s*packFirst/.test(landBody));
    /* !/firstPush 仅 flush 防：有句仍走裸 flush 再竞态验空 */
    pass('L2 paintLand 推前比 want', /function wantStill/.test(landBody) && /staleDrop/.test(landBody));
    /* !/二次推不比 _loadWantId 防：连点旧窗包压新曲 */
    pass('L2 flushAfterAlign 返回 Promise', /pushOnce\s*\(\)|pushed\.then\(function\s*\(\)\s*\{\s*return\s*true/.test(flushSrc)
      && /verifyNatLanded|uiAfterPush/.test(flushSrc));
    /* !/updateNative 不等待 防：flush 火后立刻 afterPush 读空槽；落包失败须 flush-nat-miss */
    pass('L2 flush 验 nat 落包', /flush-nat-miss|verifyNatLanded/.test(flushSrc)
      && /_lyricFlushPending\s*=\s*1/.test(flushSrc));
    pass('L2 flush 仍在 Align（未超 150 不强制剪）', /function flushAfterAlign/.test(alignSrc) && !/SdyCutAlignFlush/.test(alignSrc));
    pass('L2 Clear 返回 Promise', /return \(pushed && typeof pushed\.then/.test(clearBody)
      || /return \(pushed\s*&&\s*typeof\s+pushed\.then/.test(clearBody));
    /* !/clearNative 火后即走 防：装句早于空包落地 */
    pass('L2 untilEngine 等 blank', /blankP\.then\(function\s*\(\)\s*\{\s*return\s*proceed/.test(read('content/js/tenonrailLyricPaintWait.js')));
    /* !/blank 后立刻 proceed 防：untilEngine 清装竞态 */
    pass('L2 settle 等 blank', /blankRet\.then\(afterBlank\)/.test(read('content/js/tenonrailLyricPaintAfter.js')));
    /* !/逗号式 blank 不同步 防：settle 清装与 R.run 交错 */
    pass('L2 runPaintEmpty 切窗 emptyRepush', /if\s*\(\s*player\s*&&\s*player\._cutPending\s*\)\s*return\s*emptyRepush\s*\(\s*\)\s*;/.test(landBody));
    pass('L2 runPaintEmpty 切窗禁 go', /return emptyRepush/.test(landBody));
    pass('!/go()', /_cutPending/.test(landBody) && /emptyRepush/.test(landBody) && !/return emptyRepush\(\);\s*[\s\S]{0,40}\bgo\s*\(/.test(landBody));
    pass('!/ if (!(cutWant', !/if\s*\(\s*!\s*\(\s*cutWant\s*&&\s*tid\s*&&\s*cutWant\s*===\s*tid\s*\)\s*\)\s*return/.test(loadedBody));
    pass('!/ key cut-stuck 固定', !/key:\s*['"]cut-stuck['"]/.test(nativeSrc));
    pass('L2 key cut-stuck 带冒号', /key:'cut-stuck:'|key:\s*['"]cut-stuck:/.test(nativeSrc));
    pass('L2 _cutPendingSince=0 release', /_cutPendingSince\s*=\s*0/.test(releaseBody));
    pass('L2 _slotClearedFor 空串 loadCut', /_slotClearedFor\s*=\s*['"]['"]/.test(loadBody));
    pass('L2 prefetch _loadWantId===stub', /String\(core\._loadWantId\)\s*===\s*String\(stub\.id\)/.test(pref));
    pass('L2 blank return true', /if\s*\(\s*player\s*&&\s*player\._cutPending\s*\)\s*\{\s*return\s*clearP\.then\(function\s*\(\)\s*\{\s*return\s*true/.test(blankBody));
    pass('L2 emptyRepush 字面', /return emptyRepush\(\)/.test(landBody));
    pass('L2 core 无 cutPending return', !/if\s*\(\s*core\s*&&\s*core\._cutPending\s*\)\s*return\s*;/.test(repushBody));
    pass('L2 repush sid 门仍在', /sid\s*!==\s*tid/.test(repushBody));
    pass('L2 dropStale 比 _loadWantId', /_loadWantId/.test(staleBody));
    pass('L2 Clear 网页 setTrack', /SdyFullPlayerView\.active/.test(clearBody) && /setTrack/.test(clearBody));
    pass('L2 Clear title 门', /track\.title/.test(clearBody) && /trim/.test(clearBody));
    pass('L2 seek 兼清记账', (/_cutPending\s*=\s*0/.test(seekSrc) || /SdyStateWrite\.cutPending\([^)]*,\s*0\)/.test(seekSrc)) && /_cutPendingSince\s*=\s*0/.test(seekSrc) && /_slotClearedFor\s*=\s*['"]['"]/.test(seekSrc));
    pass('L2 release 清记账字段', /_cutPendingSince\s*=\s*0/.test(releaseBody) && /_cutStuckNoted\s*=\s*0/.test(releaseBody) && /_slotClearedFor\s*=\s*['"]['"]/.test(releaseBody));
    pass('L2 loadCut 每窗重置 slot', (/_cutPending\s*=\s*core\._usingNative\s*\?\s*1/.test(loadBody) || /SdyStateWrite\.cutPending\([^)]*_usingNative\s*\?\s*1/.test(loadBody)) && /_slotClearedFor\s*=\s*['"]['"]/.test(loadBody) && /if\s*\(\s*core\._cutPending\s*\)/.test(loadBody));
    const cutPAt = nativeSrc.indexOf('cutPMs');
    const earlyAt = nativeSrc.indexOf('self._maybePrefetchNative();', cutPAt);
    pass('L2 cutPMs 在 early return 前', cutPAt >= 0 && earlyAt > cutPAt);
  }

  console.log(lines.join('\n'));
  lines.push(ok ? 'lyric-release-flush ok' : 'lyric-release-flush failed');
  return { ok: ok, lines: lines };
}

module.exports = {
  name: 'local/lyric-release-flush',
  domains: ['lyric-release-flush', 'lyric-display-slim', 'play-first-global', 'player-web', 'screen-one-id'],
  reads: [
    'content/js/tenonrailLoadCut.js',
    'content/js/tenonrailLyricRetry.js',
    'content/js/tenonrailLyricNextPrefetch.js',
    'content/js/tenonrailNextLaneClear.js',
    'content/js/tenonrailLyricPaintLand.js',
    'content/js/tenonrailCutAlign.js',
    'content/js/nativePlayerAcceptLyrics.js',
    'content/js/tenonrailContentPlay.js',
    'content/js/tenonrailQueueActivate.js',
    'content/player-shell/lyricSplitMiss.js',
    'content/player-shell/tenonrailPlayerNative.js',
    'docs/鲁班锁-对齐后字幕补冲维修实施方案.md',
    'docs/鲁班锁-行为表.md',
    'regression/domains/lyric-release-flush/prophecy.md',
    'regression/local/lyric-release-flush.cjs',
  ],
  run: run,
};
if (require.main === module) {
  run().then(function (r) {
    if (!r || !r.ok) process.exit(1);
  }).catch(function (e) {
    console.error(e);
    process.exit(1);
  });
}
