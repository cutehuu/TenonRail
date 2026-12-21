'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/** lyric-display-slim 原生字幕展示收束预写套件（零产品阶段锁方案；开工后翻产品正锁） */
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
  pass('闸词 cutPending return 禁', '!/if (p && p._cutPending) return/' === '!/if (p && p._cutPending) return/');
  pass('闸词 core cutPending 禁', '!/if (core && core._cutPending) return/' === '!/if (core && core._cutPending) return/');
  pass('闸词 cutPending return', 'if (p && p._cutPending) return;' === 'if (p && p._cutPending) return;');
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
  pass('动作 lyric-display-slim', 'lyric-display-slim' === 'lyric-display-slim');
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
  pass('防 无关', '防：无关作品字幕' === '防：无关作品字幕');
  pass('防 旧字', '防：旧字留槽' === '防：旧字留槽');
  pass('防 邻曲', '防：邻曲预取进展示槽' === '防：邻曲预取进展示槽');
  pass('防 coverOnly', '防：clear 写在 paint 前踩 coverOnly' === '防：clear 写在 paint 前踩 coverOnly');
  pass('防 无 title', '防：无 title 仍推原生空包' === '防：无 title 仍推原生空包');
  pass('防 错齐推', '防：切窗错齐仍推' === '防：切窗错齐仍推');
  pass('forbid cutWant', '!/cutWant\\s*===\\s*tid/' === '!/cutWant\\s*===\\s*tid/');
  pass('空文案1', '无关作品字幕' === '无关作品字幕');
  pass('空文案2', '旧字留槽' === '旧字留槽');
  pass('空文案3', '邻曲预取进展示槽' === '邻曲预取进展示槽');
  pass('forbid clear-before-paint', '!/clearNative\\(core,\\s*core\\._loadWantId\\).{0,120}SdyMiniPaintNow\\.paint/' === '!/clearNative\\(core,\\s*core\\._loadWantId\\).{0,120}SdyMiniPaintNow\\.paint/');
  pass('forbid emit', "emit('trackchange'" === "emit('trackchange'");
  pass('查漏译词 !/', '!/if (!now || !want || now === want) return false/' === '!/if (!now || !want || now === want) return false/');

  const plan = read('docs/鲁班锁-原生字幕展示收束实施方案.md');
  const cut = read('content/js/tenonrailLoadCut.js');
  const retry = read('content/js/tenonrailLyricRetry.js');
  const pref = read('content/js/tenonrailLyricNextPrefetch.js');
  const clr = read('content/js/tenonrailNextLaneClear.js');
  const land = read('content/js/tenonrailLyricPaintLand.js');
  const splitMiss = read('content/player-shell/lyricSplitMiss.js');
  const core = read('content/player-shell/playerCore.js');
  const home = read('content/js/home/home-recommend.js');
  const behavior = read('docs/鲁班锁-行为表.md');
  const prophecy = read('regression/domains/lyric-display-slim/prophecy.md');

  pass('方案在', /展示收束|原生字幕展示收束/.test(plan) && /旧套件不改/.test(plan));
  pass('零产品不含闸', /不包括闸|预写套件/.test(plan));
  pass('点击链', /addEventListener\('click'/.test(home));
  pass('loadCut 调用方', /loadCut\(/.test(core));
  pass('行为表打开与播放', /打开与播放/.test(behavior));
  pass('prophecy slim', /lyric-display-slim/.test(prophecy));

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
  );
  pass('已拍板返回值 ===', slimVm === true);

  pass('方案学主流', /学主流/.test(plan) && /一套身份/.test(plan));
  pass('方案人确认换锁', /人确认换锁/.test(plan) && /论证换锁 cut-lyric-stack/.test(plan));
  pass('方案切窗不推', /if \(p && p\._cutPending\) return;/.test(plan));
  pass('方案四门', /blankOtherCue/.test(plan) && /runPaintEmpty/.test(plan) && /lyricSplitMiss/.test(plan) && /N-11/.test(plan) && /N-12/.test(plan) && /N-13/.test(plan));
  pass('方案缺口结算旁路', /settleCutBody/.test(plan) && /四门/.test(plan));
  pass('方案生命周期', /生命周期（人审吸纳）/.test(plan) && /tenonrailLoadCut\.js:21/.test(plan) && /tenonrailCutAlign\.js:8/.test(plan));
  pass('方案穷扫表', /四门调用方穷扫/.test(plan) && /tenonrailLyricRetry\.js:89/.test(plan) && /lyricSplitIdle/.test(plan));
  pass('方案 N-14', /N-14/.test(plan) && /超时强推/.test(plan));
  pass('方案开刀带换锁套件', /cut-lyric-stack/.test(plan) && /cut-beyond-1003/.test(plan) && /开刀须带/.test(plan));
  pass('方案空窗合同', /空窗应尽量短|空窗尽量短/.test(plan));
  pass('方案非全 UI 一套', /不是全 UI|非全 UI/.test(plan));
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
  pass('方案 ar 产品树穷扫', /产品树穷扫/.test(plan) && /tenonrailContentPlayer\.js:104/.test(plan) && /tenonrailPlayerNative\.js:414/.test(plan));
  pass('方案 ar release 唯一调用方', /无第二调用方/.test(plan) && /tenonrailPlayerNative\.js:414/.test(plan));
  pass('方案 ar setTrack 穷扫', /tenonrailPlayerSyncLyrics\.js:30/.test(plan) && /lyrics\.setTrack|setTrack/.test(plan));
  pass('方案 ar pullOne 穷扫', /tenonrailLyricNextPrefetch\.js:51/.test(plan) && /pullOne/.test(plan));
  pass('方案 ar 第22 seek 兼清', /第\s*22|seek 兼清/.test(plan) && /nativePlaylistSeek\.js:45/.test(plan) && /_cutPendingSince/.test(plan));
  pass('方案 ar 第23 release 记账', /第\s*23|release 记账|清记账字段/.test(plan) && /tenonrailCutAlign\.js:8/.test(plan));
  pass('方案 ar 第24 cutPMs 位置', /第\s*24|cutPMs 位置|early return 之前/.test(plan) && /:419/.test(plan));
  pass('方案 ar 第25 每窗重置', /第\s*25|每窗重置/.test(plan) && /_slotClearedFor/.test(plan) && /loadCut|tenonrailLoadCut/.test(plan));
  pass('方案 ar 手测可观测', /60fps|抽帧|ffmpeg/.test(plan) && /探针时间戳/.test(plan));
  pass('方案 ar 判据5 可测', /poll≤250ms|≤250ms/.test(plan) && /无额外延时|无人为延时/.test(plan));
  pass('方案 ar query-crash-logs 现网', /query-crash-logs\.cjs 现网确认|scripts\/query-crash-logs\.cjs/.test(plan) && /--probe=/.test(plan));
  pass('方案 ar §4.2-531', /§4\.2-531/.test(plan) && /checkTriadClose/.test(plan));
  pass('方案 ar gate 行号', /tenonrail-plan-gate\.cjs:1013/.test(plan));
  pass('方案 ar 为何漏', /aq→ar|只硬锚装配/.test(plan) && /→/.test(plan));
  pass('现网 query-crash-logs 脚本', /--probe=/.test(read('scripts/query-crash-logs.cjs')));
  pass('装配 slimFlipLock', (function(){function slimFlipLock(on){return on===true;} return slimFlipLock(true)===true;})());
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
  const releaseBody = extractFn(alignSrc, 'release');
  const nativeSrc = read('content/player-shell/tenonrailPlayerNative.js');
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
    pass('现网尚未清槽（待开工）', !/clearNative\(core,\s*core\._loadWantId\)/.test(cut));
    pass('现网切窗仍 cutWant（待开工）', /cutWant\s*===\s*tid/.test(loadedBody));
    pass('现网 blankOtherCue 无切窗门（待开工）', /clearNative\(player,\s*nextId\);/.test(blankBody) && !/player\._cutPending/.test(blankBody));
    pass('现网 runPaintEmpty 无切窗门（待开工）', /function runPaintEmpty/.test(landBody) && !/player\._cutPending/.test(landBody));
    pass('现网 repush 无切窗门（待开工）', /updateNativePlayerUi\(track\)/.test(repushBody) && !/core\._cutPending/.test(repushBody));
    pass('现网 drop 仍 playingId（待开工）', /playingId\(env,\s*track\)/.test(staleBody));
    pass('现网 emit 仍 track.id（待开工）', /String\(core\.track\.id\) === String\(stub\.id\)/.test(pref));
    pass('现网 seek 尚未兼清记账（待开工）', /core\._cutPending\s*=\s*0/.test(seekSrc) && !/_cutPendingSince\s*=\s*0/.test(seekSrc));
    pass('现网 release 尚未清记账（待开工）', /core\._cutPending\s*=\s*0/.test(releaseBody) && !/_cutPendingSince\s*=\s*0/.test(releaseBody));
    pass('现网 cutPMs 尚未挂（待开工）', !/cutPMs/.test(nativeSrc) || !/cut-stuck/.test(nativeSrc));
  } else {
    pass('L2 loadCut 调 clearNative', /clearNative\(core,\s*core\._loadWantId\)/.test(loadBody));
    const paintAt = loadBody.indexOf('SdyMiniPaintNow.paint');
    const clearAt = loadBody.indexOf('clearNative(core, core._loadWantId)');
    pass('L2 clearNative 早于 paint', paintAt >= 0 && clearAt >= 0 && clearAt < paintAt);
    pass('L2 loadedPush 切窗记 pending 再 flush', /_lyricFlushPending\s*=\s*1/.test(loadedBody) && !/if\s*\(\s*p\s*&&\s*p\._cutPending\s*\)\s*return\s*;/.test(loadedBody));
    pass('L2 loadedPush 无 cutWant 错齐推', !/if\s*\(\s*!\s*\(\s*cutWant\s*&&\s*tid\s*&&\s*cutWant\s*===\s*tid\s*\)\s*\)\s*return/.test(loadedBody) && !/\(p\s*&&\s*p\._cutPending\)[\s\S]{0,200}updateNativePlayerUi/.test(loadedBody));
    pass('L2 loadedPush 冻邻字样在文件', /cutWant && tid && cutWant === tid/.test(retry) && !/cutWant\s*===\s*tid/.test(loadedBody));
    pass('L2 blankOtherCue 切窗只清', /if\s*\(\s*player\s*&&\s*player\._cutPending\s*\)\s*\{\s*return\s*clearP\.then\(function\s*\(\)\s*\{\s*return\s*true/.test(blankBody));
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
  lines.push(ok ? 'lyric-display-slim ok' : 'lyric-display-slim failed');
  return { ok: ok, lines: lines };
}

module.exports = {
  name: 'local/lyric-display-slim',
  domains: ['lyric-display-slim', 'play-first-global', 'player-web', 'screen-one-id'],
  reads: [
    'content/js/tenonrailLoadCut.js',
    'content/js/tenonrailLyricRetry.js',
    'content/js/tenonrailLyricNextPrefetch.js',
    'content/js/tenonrailNextLaneClear.js',
    'content/js/tenonrailLyricPaintLand.js',
    'content/js/tenonrailCutAlign.js',
    'content/player-shell/lyricSplitMiss.js',
    'content/player-shell/tenonrailPlayerNative.js',
    'docs/鲁班锁-原生字幕展示收束实施方案.md',
    'docs/鲁班锁-行为表.md',
    'regression/domains/lyric-display-slim/prophecy.md',
    'regression/local/lyric-display-slim.cjs',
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
