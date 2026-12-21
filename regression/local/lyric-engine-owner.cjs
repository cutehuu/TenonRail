'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 窗关后字幕跟引擎曲 id。已开刀锁旧字面不在。
 * 防：窗关后把请求曲的字推上去。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

function sliceFn(src, start, end) {
  const i = src.indexOf(start);
  if (i < 0) return '';
  const j = src.indexOf(end, i + start.length);
  return j < 0 ? src.slice(i) : src.slice(i, j);
}

function wantStillNow(engineId, loadWant, id) {
  var eng = engineId != null ? String(engineId) : '';
  var w = eng || (loadWant != null ? String(loadWant) : '');
  var tid = id != null ? String(id) : '';
  return !tid || !w || w === tid;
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
  const align = read('content/js/tenonrailCutAlign.js');
  const land = read('content/js/tenonrailLyricPaintLand.js');
  const after = read('content/js/tenonrailLyricPaintAfter.js');
  const retry = read('content/js/tenonrailLyricRetry.js');
  const flush = sliceFn(align, 'function flushAfterAlign', 'function release');
  pass('readFileSync', flush.length > 0 && land.length > 0 && after.length > 0 && retry.length > 0);
  pass('flush 不再按请求曲取包', flush.indexOf('pushWantCue(core, core.track)') < 0);
  pass('无引擎退路仍 pushWantCue', align.indexOf('return global.SdyNextLane.pushWantCue(core, core.track)') >= 0);
  pass('flush 的 want 是 lyricOwnerId', /var want = lyricOwnerId\(core\)/.test(flush));
  pass('flush 的 src 是 cueForLyric', /var src = cueForLyric\(core\)/.test(flush));
  pass('flush 仍比 src.id', /String\(src\.id\) !== want/.test(flush));
  pass('flush 切曲窗仍不推', /if \(core\._cutPending\)/.test(flush));
  async function delayedFlush(change) {
    let timer, visits = 0;
    const sent = [];
    const app = {isNativePlayerUiOpen() { visits++; return false; },
      updateNativePlayerUi(track) { sent.push(track.id); return true; }};
    const window = {TenonRailNativeApp:app, setTimeout(fn, delay) { if (delay === 300) timer = fn; }};
    vm.runInNewContext(align, {window}, {timeout:1000});
    const core = {_engineTrackId:'B', _loadWantId:'A', _loadToken:1, _lastFlushWant:'B', _lastFlushAt:Date.now(),
      _engineQueueTrack() { return {id:this._engineTrackId, yuanwen:'歌词'}; }};
    await window.SdyCutAlign.flushAfterAlign(core);
    if (!timer || visits !== 1 || sent.length) throw new Error('未进入同一首歌的延时重推');
    Object.assign(core, {_lastFlushAt:0}, change);
    timer();
    return {visits, sent};
  }
  const same = await delayedFlush({});
  pass('同一播放任务超时后按引擎曲重推一次', same.visits === 2 && same.sent.join(',') === 'B');
  for (const [name, change] of [['引擎换曲',{_engineTrackId:'C'}],['同曲新请求',{_loadToken:2}],['开始切曲',{_cutPending:1}]]) {
    const stale = await delayedFlush(change);
    pass(name + '使旧字幕定时器失效', stale.visits === 1 && stale.sent.length === 0);
  }
  pass('空包重推不再先取请求曲再盖 liveWant', !/pushWantCue\(player, track\)\) \|\| track;\r?\n\s*var liveWant = player && player\._loadWantId/.test(land));
  pass('空包重推有引擎 id 时用引擎曲', /var engNow = player && player\._engineTrackId/.test(land) && /liveWant = engNow/.test(land));
  pass('wantStill 先读引擎 id', /var engW = player && player\._engineTrackId/.test(land));
  pass('noteShown 不再记 landWant', land.indexOf('noteShown(landWant)') < 0);
  pass('noteShown 记推出的 id', land.indexOf('noteShown(srcId0)') >= 0);
  pass('runPaintEmpty 切曲窗仍 emptyRepush', /if \(player && player\._cutPending\) return emptyRepush\(\);/.test(land));
  pass('screenId 先取引擎 id', /var engHeld = wavePlayer && wavePlayer\._engineTrackId/.test(after));
  pass('screenId 不再只读请求曲', !/var screenId = wavePlayer && wavePlayer\._loadWantId/.test(after));
  pass('screen-miss 仍在', after.indexOf('screen-miss') >= 0 && after.indexOf('screenId:') >= 0);
  pass('loadedPush 仍在 want 不等于 track 时返回', /wantP !== tidP\) return/.test(retry));
  pass('引擎包留下', vm.runInNewContext('wantStillNow("B", "A", "B") === true', { wantStillNow: wantStillNow }) === true);
  pass('有引擎 id 时请求曲包丢掉', vm.runInNewContext('wantStillNow("B", "A", "A") === false', { wantStillNow: wantStillNow }) === true);
  pass('没有引擎 id 时请求曲留下', vm.runInNewContext('wantStillNow("", "A", "A") === true', { wantStillNow: wantStillNow }) === true);
  /* !/pushWantCue(core, core.track)/ 防：窗关后仍把请求曲的字推上去 */
  /* !/noteShown(landWant)/ 防：把刚点的那首记成已经显示的字幕 */
  /* !/var w = player && player._loadWantId/ 防：引擎曲的包被当成过期丢掉 */
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lyric-engine-owner', run: run };
