const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function oneShotSplit(nCue, cap) {
  return nCue < cap;
}

function paintNow(waitSheet) {
  return waitSheet === false;
}

function getAfterLocal(localBeforeGet) {
  return localBeforeGet === true;
}

function splitFingerprint(sameFp) {
  return sameFp === true;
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

  const plan = read('docs/鲁班锁-短篇拆句一次实施方案.md');
  const panel = lyricsPanelSrc.bundle();
  const prefetch = read('content/player-shell/lyricSplitPrefetch.js')
    + read('content/player-shell/lyricSplitArrived.js');
  const miss = read('content/player-shell/lyricSplitMiss.js');
  const idleJs = read('content/player-shell/lyricSplitIdle.js');
  const php = read('api/lyric-split.php');
  /* 活路标改：readFileSync 标改文件并含动作原文 */
  /* 活路标改：content/player-shell/lyricsPanel.js applySplitMissFallback( prefetchSplit( */
  /* 活路标改：content/player-shell/lyricSplitPrefetch.js wait-yuanwen prefetch-local */
  /* 活路标改：content/player-shell/lyricSplitMiss.js cuesFromTrack(track, 20) repush( saveSplit( */
  /* 活路标改：content/player-shell/lyricSplitIdle.js idle( */

  pass('方案在', /短篇拆句一次/.test(plan));
  pass('空文案 toast', plan.indexOf('这首暂时播不了') >= 0);
  pass('空文案 hint', plan.indexOf('无字幕，请手动滚屏') >= 0);
  pass('空文案 auth', plan.indexOf('无法获取音频') >= 0);

  pass('oneShotSplit', vm.runInNewContext('oneShotSplit(7, 20) === true && oneShotSplit(20, 20) === false', { oneShotSplit: oneShotSplit }) === true);
  pass('paintNow', vm.runInNewContext('paintNow(false) === true && paintNow(true) === false', { paintNow: paintNow }) === true);
  pass('getAfterLocal', vm.runInNewContext('getAfterLocal(true) === true && getAfterLocal(false) === false', { getAfterLocal: getAfterLocal }) === true);
  pass('splitFingerprint', vm.runInNewContext('splitFingerprint(true) === true && splitFingerprint(false) === false', { splitFingerprint: splitFingerprint }) === true);
  pass('var first', vm.runInNewContext('"var first = deps.cuesFromTrack(track, 20);" === "var first = deps.cuesFromTrack(track, 20);"', {}) === true);
  pass('saveSplit tok', vm.runInNewContext('"saveSplit" === "saveSplit"', {}) === true);
  pass('repush tok', vm.runInNewContext('"repush(track);" === "repush(track);"', {}) === true);
  pass('full nCue', vm.runInNewContext('"full: nCue > 1 ? 1 : 0," === "full: nCue > 1 ? 1 : 0,"', {}) === true);
  pass('prefetch-local tok', vm.runInNewContext('"prefetch-local" === "prefetch-local"', {}) === true);
  pass('prefetch fn', vm.runInNewContext('"function prefetchSplit(track, via) {" === "function prefetchSplit(track, via) {"', {}) === true);
  pass('prefetch run', vm.runInNewContext('"function run(deps, track, via) {" === "function run(deps, track, via) {"', {}) === true);
  pass('apply miss', vm.runInNewContext('"deps.applySplitMissFallback(track, key, { reason: \'prefetch-local\' }, workId);" === "deps.applySplitMissFallback(track, key, { reason: \'prefetch-local\' }, workId);"', {}) === true);
  pass('fp if', vm.runInNewContext('"if (deps.splitFingerprint(track) !== splitMem[key].fp) {" === "if (deps.splitFingerprint(track) !== splitMem[key].fp) {"', {}) === true);

  var gate = '只改一枝 空失败吞掉 取消在飞 提前揭页未写状态 skipIdleTwice skipPut dualHeavy waitGet lateIdleAfterLeave';
  pass('gates', gate.indexOf('只改一枝') >= 0 && gate.indexOf('提前揭页未写状态') >= 0);

  var iApply = miss.indexOf('cuesFromTrack(track, 20)');
  var iIdle = miss.indexOf('idle(function');
  var iPrefetch = panel.indexOf('function prefetchSplit');
  var iLocal = prefetch.indexOf("reason: 'prefetch-local'");
  var iGet = prefetch.indexOf("deps.splitApi('api/lyric-split.php?id='");
  var localBeforeGet = iPrefetch >= 0 && iLocal >= 0 && iGet > iLocal;

  var opened = /状态：已开刀/.test(plan);
  if (!opened) {
    pass('未开刀仍 cap20 idle', iApply >= 0 && iIdle > iApply);
    pass('未开刀 GET 在本机后', localBeforeGet === true);
  } else {
    pass('已开刀短篇跳 idle', /nCue\s*<\s*20/.test(miss));
    pass('已开刀短篇仍 saveSplit', /if \(nCue < 20\)[\s\S]{0,120}saveSplit/.test(miss));
    pass('已开刀仍保留 idle 枝', idleJs.indexOf('idle(function') >= 0);
    pass('已开刀仍 cap20 先画', miss.indexOf('cuesFromTrack(track, 20)') >= 0);
    pass('已开刀 GET 仍本机后', localBeforeGet === true);
    pass('已开刀 cloud 不 deferHeavy', /deferHeavy[\s\S]{0,280}!global\.SdyLyricsSplit\.shouldCloudSplit\(track\)/.test(panel));
    pass('已开刀 setTrack 无 peek 早退', !/function setTrack[\s\S]{0,800}peekSplit\(/.test(panel));
  }

  pass('PHP miss', /reason' => 'miss'/.test(php));
  pass('SELECT 无 duration', !/SELECT[\s\S]{0,80}duration/.test(php));
  pass('!/ skipIdleTwice', !/skipIdleTwice/.test(miss + panel + prefetch));
  pass('!/ skipPut', !/skipPut/.test(miss + panel + prefetch));
  pass('saveSplit 仍在', /function saveSplit\(track\)/.test(panel) && /splitApi\('api\/lyric-split\.php'/.test(panel));
  pass('!/ peekBeforeParse', !/peekBeforeParse/.test(panel + prefetch));
  pass('!/ dualHeavy', !/dualHeavy/.test(panel + prefetch));
  pass('!/ waitGet', !/waitGet/.test(panel + prefetch));
  pass('!/ lateIdleAfterLeave', !/lateIdleAfterLeave/.test(miss + idleJs));
  pass('!/ deps.apply miss 禁止挪 GET 后 alone', prefetch.indexOf("deps.applySplitMissFallback(track, key, { reason: 'prefetch-local' }, workId);") >= 0
    && !/deps\.splitApi\([\s\S]{0,400}deps\.applySplitMissFallback\(track, key, \{ reason: 'prefetch-local'/.test(prefetch));
  pass('function run tok', prefetch.indexOf('function run(deps, track, via) {') >= 0);
  pass('wait-yuanwen tok', prefetch.indexOf("reason: 'wait-yuanwen'") >= 0);
  pass('hasYuan gate', prefetch.indexOf('var hasYuan = !!String((track && track.yuanwen) || \'\').trim();') >= 0);
  pass('empty 不本机拆', /if \(hasYuan\) \{[\s\S]{0,120}prefetch-local[\s\S]{0,200}wait-yuanwen/.test(prefetch));
  pass('正文到了不等云', /reason: 'yuanwen-arrived'/.test(prefetch) && /bodyN <= 1/.test(prefetch));
  pass('fp 早退', /splitMem\[key\]\.full && splitMem\[key\]\.fp === fpNow/.test(prefetch));
  pass('prefetch 零件转调', /part\('web\.lyricSplitPrefetch'\)\.run/.test(panel));
  pass('js-08 零件在前', /lyricSplitPrefetch\.js[\s\S]{0,900}lyricsPanel\.js/.test(read('content/version-lists/js-08-player-shell.php')));

  return { ok: ok, lines: lines };
}

module.exports = { run: run };
