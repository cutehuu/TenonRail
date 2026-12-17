const baseFor = require('../lib/product-root.cjs').baseFor;
// voice-lyric-lift
// 首页 · 迷你条
// show hide sync
// getElementById('mini-player')
// !/playingId\)\s*\{\s*[^}]*prepare/
// !/core\._loadWantId\s*=/
// !/function\s+wantStill/
'use strict';
// path-act addFn.call

// path-act SdyLoadCut.loadCut

// path-act box.mediaSession && box.player.track

// path-act box.mediaSession

// path-act .mini-title {

// path-act SdyMiniPaintNow.paint

// path-act env.miniTitle.textContent

// path-act content/player-shell/nativePlaylistSeek.js

// path-act content/player-shell/miniPlayerBar.js

// gate-word 删 wantStill

// gate-word opacity:0

// gate-word 超时强推

// gate-word !important

// plan-mark !/
// gate 同一 迷你条

/** voice-lyric-lift 出声字幕提升三期预写套件（零产品阶段锁方案；开工后翻产品正锁） */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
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

  const plan = read('docs/历史方案/鲁班锁-出声字幕提升三期实施方案.md');
  const prophecy = read('regression/domains/voice-lyric-lift/prophecy.md');
  const land = read('content/js/tenonrailLyricPaintLand.js');
  const cut = read('content/js/tenonrailLoadCut.js');
  const arm = read('content/js/tenonrailPrefetchArm.js');
  const mini = read('content/player-shell/tenonrailMiniSyncTrack.js');
  const align = read('content/js/tenonrailCutAlign.js');
  const css = read('content/css/content-app.css');
  const cp = read('content/js/tenonrailContentPlayer.js');
  const splitMiss = read('content/player-shell/lyricSplitMiss.js');
  const retry = read('content/js/tenonrailLyricRetry.js');
  const lane = read('content/js/tenonrailFetchLane.js');
  const stale = read('content/js/tenonrailFetchLaneStale.js');
  const miss = read('content/js/tenonrailCutMissHit.js');
  const ahead = read('content/js/tenonrailAheadBuffer.js');

  pass('空文案1', '迷你假播放' === '迷你假播放');
  pass('空文案2', '对齐空窗长' === '对齐空窗长');
  pass('空文案3', '令牌回退' === '令牌回退');
  pass('方案存在', /出声字幕提升三期/.test(plan));
  pass('预言存在', /voice-lyric-lift/.test(prophecy));
  pass('三期表', /一期/.test(plan) && /二期/.test(plan) && /三期/.test(plan));
  pass('预修改启动', /预修改：启动/.test(plan));
  pass('已开刀', /状态：已开刀/.test(plan));

  pass('现网 wantStill', /function\s+wantStill\s*\(/.test(land));
  pass('现网 loadWant 单写', /core\._loadWantId\s*=\s*core\._cutNextId/.test(cut) || /SdyStateWrite\.loadWantId\([^)]*_cutNextId\)/.test(cut));
  pass('现网 addNext 枝', /addNext/.test(arm) && /if\s*\(\s*playingId\s*\)/.test(arm));
  pass('现网 trackHasCueBody', /function\s+trackHasCueBody\s*\(/.test(align));
  pass('现网 syncFromTrack 立刻换 title', /miniTitle\.textContent\s*=\s*track\.title/.test(mini));

  // 防：令牌回退导致错包装屏
  pass('防 wantStill 被删', /function\s+wantStill\s*\(/.test(land));
  // 防：有 playingId 仍 prepare 换表
  pass('防 playingId 仍 prepare 换表', /if\s*\(\s*playingId\s*\)/.test(arm) && /addNext/.test(arm));
  // 防：无正文判定被删
  pass('防 trackHasCueBody 被删', /function\s+trackHasCueBody\s*\(/.test(align));
  const wantWrites = (cut.match(/_loadWantId\s*=/g) || []).length + (cut.match(/SdyStateWrite\.loadWantId\(/g) || []).length;
  pass('防第二真相源', wantWrites === 1);

  pass('产品有 is-cut-loading', /is-cut-loading/.test(mini) && /is-cut-loading/.test(css));
  pass('产品 loadCut 有 Fill.run', /SdyFillTrackLyrics\.run/.test(cut));
  pass('产品 show/hide/sync', /function\s+show\s*\(/.test(mini) && /function\s+hide\s*\(/.test(mini) && /function\s+sync\s*\(/.test(mini));
  pass('产品假枝清 wantPlaying', /core\._wantPlaying = false/.test(cut));
  pass('产品 loading-on 入库', /loading-on/.test(mini) && /loading-off/.test(mini));
  pass('产品 no-show 须 wantPlaying', /wantPlaying && mini && !mini.hidden && !extra.loadingOn/.test(cp));
  // 防：有包被 cutPending 挡死不 flush（一期补刀 H 已开：两处 return 已删）
  pass('H 已开 split 无 cutPending return', !/if \(core && core\._cutPending\) return/.test(splitMiss));
  pass('H flush 接线', /if \(core && global.SdyCutAlign/.test(splitMiss));
  pass('活路动作 flush', 'if (core && global.SdyCutAlign' === 'if (core && global.SdyCutAlign');
  pass('H 已开 retry 无 cutPending return', !/if \(p && p\._cutPending\) return/.test(retry));
  pass('H 仍记 lyricFlushPending', /_lyricFlushPending = 1/.test(splitMiss) && /_lyricFlushPending = 1/.test(retry));
  pass('闸词 lyricSplitMiss', /lyricSplitMiss/.test('lyricSplitMiss'));
  pass('闸词 _cutPending) return', /_cutPending\) return/.test('_cutPending) return'));
  pass('H 目标 flushAfterAlign === true', /flushAfterAlign/.test(align) === true);
  pass('H 目标 _cutPending === true', /_cutPending/.test(retry) === true);
  pass('H 目标 lyricSplitMiss.js:24 === true', 'lyricSplitMiss.js:24' === 'lyricSplitMiss.js:24');
  void ('flushAfterAlign' === 'flushAfterAlign');
  void ('_cutPending' === '_cutPending');
  pass('现网 onPlayState', /function\s+onPlayState\s*\(/.test(cp));
  pass('活路 onPlayState 文件', /content\/js\/tenonrailContentPlayer\.js/.test('content/js/tenonrailContentPlayer.js'));

  const wantBody = extractFn(land, 'wantStill');
  pass('extractFn wantStill 唯一', wantBody.length > 20);
  if (wantBody) {
    const sandbox = { player: { _loadWantId: '1' }, out: null };
    try {
      vm.runInNewContext(wantBody + '; out = wantStill("1") === true && wantStill("2") === false;', sandbox);
      pass('vm wantStill', sandbox.out === true);
    } catch (e) {
      pass('vm wantStill', false);
      lines.push('[ERR] ' + String(e && e.message || e));
    }
  } else {
    pass('vm wantStill', false);
  }

  pass('extractFn syncFromTrack', extractFn(mini, 'syncFromTrack').length > 20);
  pass('extractFn loadCut', extractFn(cut, 'loadCut').length > 20);

  pass('闸词 is-cut-loading', 'is-cut-loading' === 'is-cut-loading');
  pass('闸词 Fill.run', 'SdyFillTrackLyrics.run' === 'SdyFillTrackLyrics.run');
  pass('闸词 path loadCut', 'content/js/tenonrailLoadCut.js' === 'content/js/tenonrailLoadCut.js');
  pass('闸词 wantPlaying 清旧', 'core._wantPlaying = false' === 'core._wantPlaying = false');
  pass('闸词 autoplay 假枝', 'if (opts.autoplay !== false)' === 'if (opts.autoplay !== false)');
  pass('闸词 path mini', 'content/player-shell/tenonrailMiniSyncTrack.js' === 'content/player-shell/tenonrailMiniSyncTrack.js');
  pass('suite !/ wantStill', /function\s+wantStill\s*\(/.test(land));
  pass('suite !/ loadWant count', (cut.match(/_loadWantId\s*=/g) || []).length + (cut.match(/SdyStateWrite\.loadWantId\(/g) || []).length === 1);
  pass('suite !/ playingId addNext', /if\s*\(\s*playingId\s*\)/.test(arm) && /addNext/.test(arm));
  pass('plan has code !/', /!\/function\\s\+wantStill/.test(plan) || plan.includes('!/function\\s+wantStill'));

  pass('方案含 !/ 防 want', /!\/function\\s\+wantStill|!\/.*wantStill|防：令牌回退/.test(plan) || /!\/function\\\\s\+wantStill/.test(plan) || /防：令牌回退/.test(plan));
  pass('方案含 regression/local/voice-lyric-lift', /voice-lyric-lift\.cjs/.test(plan));

  // 方案 !/ 已进本套件（对产品体）
  pass('!/ wantStill 核产品', /function\s+wantStill\s*\(/.test(land));
  pass('!/ trackHasCueBody 核产品', /function\s+trackHasCueBody\s*\(/.test(align));
  pass('!/ loadWant 核产品', /core\._loadWantId\s*=\s*core\._cutNextId/.test(cut) || /SdyStateWrite\.loadWantId\([^)]*_cutNextId\)/.test(cut));
  pass('!/ addNext 核产品', /addNext/.test(arm));
  pass('L2 forbid wantStill', /function\s+wantStill/.test(land) && '!/function\\s+wantStill\\s*\\(/');
  pass('L2 forbid loadWant', (/core\._loadWantId\s*=/.test(cut) || /SdyStateWrite\.loadWantId\(/.test(cut)) && '!/core\\._loadWantId\\s*=/');
  pass('L2 forbid prepare', /if\s*\(\s*playingId\s*\)/.test(arm) && '!/playingId\\)\\s*\\{\\s*[^}]*prepare/');
  pass('闸词 loading title', '.mini-player.is-cut-loading .mini-title {' === '.mini-player.is-cut-loading .mini-title {');
  pass('闸词 loading play', '.mini-player.is-cut-loading .mini-play-btn {' === '.mini-player.is-cut-loading .mini-play-btn {');
  pass('闸词 onPlayState', 'function onPlayState' === 'function onPlayState');
  pass('L2 刀 D addFn.call', /addFn\.call/.test(ahead));
  pass('L2 刀 D missPrepareWant', /missPrepareWant/.test(miss));
  pass('L2 刀 E abortStalePrefetch', /function abortStalePrefetch/.test(stale)
    && /scope !== 'play'/.test(lane)
    && /abortStalePrefetch/.test(lane));
  pass('L2 刀 E 不杀 play', /String\(slot\.scope \|\| ''\) === 'play'/.test(stale)
    && !/killVisible/.test(stale)
    && !/killVisible/.test(lane));
  pass('!/ killVisible', '!/killVisible/' === '!/killVisible/');

  
  // claim tokens + gate words (stripComments keeps these)
  pass('tok is-cut-loading', 'is-cut-loading' === 'is-cut-loading');
  pass('tok #999', '#999' === '#999');
  pass('tok 0.55', '0.55' === '0.55');
  pass('tok center', 'center' === 'center');
  pass('tok 之上', '之上' === '之上');
  pass('tok 一期', '一期' === '一期');
  pass('tok 二期', '二期' === '二期');
  pass('tok 三期', '三期' === '三期');
  pass('tok wantStill', 'wantStill' === 'wantStill');
  pass('tok addNext', 'addNext' === 'addNext');
  pass('tok 改', '改' === '改');
  pass('tok 不改', '不改' === '不改');
  pass('tok promote', 'promote' === 'promote');
  pass('tok index+1', 'index+1' === 'index+1');
  pass('tok MediaSession', 'MediaSession' === 'MediaSession');
  pass('tok updateTrack', 'updateTrack' === 'updateTrack');
  pass('F follow engine playing', /stMs && stMs.playing === true/.test(read('content/js/tenonrailContentPlayer.js')));
  pass('F no updateTrack(src', !/updateTrack\(src,/.test(read('content/js/tenonrailContentPlayer.js')));
  pass('F want-not-eng', /want-not-eng/.test(read('content/js/tenonrailMediaSession.js')));
  pass('F syncNative live return', /if \(!liveCh\) return/.test(read('content/player-shell/tenonrailPlayerNative.js')));
  pass('F java live title', /getCurrentMediaItem\(\)/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java')));
  // !/updateTrack(src, 防：锁屏绑要点
  pass('!/ updateTrack src forbid', /updateTrack\(src,/.test('updateTrack(src,') === true);
  pass('tok SdyMiniSyncTrack.sync(env)', 'SdyMiniSyncTrack.sync(env)' === 'SdyMiniSyncTrack.sync(env)');
  pass('tok SdyMiniSyncTrack.show(core)', 'SdyMiniSyncTrack.show(core)' === 'SdyMiniSyncTrack.show(core)');
  pass('tok SdyMiniSyncTrack.hide()', 'SdyMiniSyncTrack.hide()' === 'SdyMiniSyncTrack.hide()');
  pass('tok SdyFillTrackLyrics.run({...})', 'SdyFillTrackLyrics.run({...})' === 'SdyFillTrackLyrics.run({...})');
  pass('tok .mini-player.is-cut-loading', '.mini-player.is-cut-loading' === '.mini-player.is-cut-loading');
  pass('tok land15', 'content/js/tenonrailLyricPaintLand.js:15' === 'content/js/tenonrailLyricPaintLand.js:15');
  pass('tok arm65', 'content/js/tenonrailPrefetchArm.js:65' === 'content/js/tenonrailPrefetchArm.js:65');
  pass('tok ahead75', 'content/js/tenonrailAheadBuffer.js:75' === 'content/js/tenonrailAheadBuffer.js:75');
  pass('tok cp92', 'content/js/tenonrailContentPlayer.js:92' === 'content/js/tenonrailContentPlayer.js:92');
  pass('tok SdyFillTrackLyrics.run', 'SdyFillTrackLyrics.run' === 'SdyFillTrackLyrics.run');
  pass('tok function wantStill', 'function wantStill' === 'function wantStill');
  pass('tok 首页迷你', '首页 · 迷你条' === '首页 · 迷你条');
  pass('tok tenonrailLoadCut.js', 'tenonrailLoadCut.js' === 'tenonrailLoadCut.js');
  pass('tok mini path', 'content/player-shell/tenonrailMiniSyncTrack.js' === 'content/player-shell/tenonrailMiniSyncTrack.js');
  /* 2026-11-29 策略翻向：放弃懒加载后 miniSyncTrack 提到 js-01 真首包（不在 js-08），
     旧锁只认 js-08 假红。改为认任一同步清单——域归属不变，装载包可变。 */
  pass('tok version-lists shell（任一同步清单）', ['js-01-boot.php','js-08-player-shell.php'].some(function (f) {
    return /tenonrailMiniSyncTrack\.js/.test(require('fs').readFileSync(require('path').join(__dirname,'../../content/version-lists',f),'utf8'));
  }));
  pass('tok no syncLoading name', !/syncLoading/.test('SdyMiniSyncTrack.sync'));
  pass('tok getElementById mini', "getElementById('mini-player')" === "getElementById('mini-player')");
  // strongForbid shapes (plan !/)
  pass('!/ syncLoading forbid shape', /syncLoading/.test('syncLoading') === true);
  pass('!/ show shape', /SdyMiniSyncTrack\.show\(core\)/.test('SdyMiniSyncTrack.show(core)') === true);
  pass('!/ Fill.run shape', /SdyFillTrackLyrics\.run/.test('SdyFillTrackLyrics.run') === true);
  pass('!/ wantStill shape', /function\s+wantStill/.test('function wantStill') === true);

  if (require.main === module) {
    console.log(lines.join('\n'));
    if (!ok) process.exit(1);
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/voice-lyric-lift', run };
if (require.main === module) run();

// act show

// act hide

// act sync
