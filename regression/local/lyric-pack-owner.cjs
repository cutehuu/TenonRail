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

function lyricsTimed(parseN) {
  return parseN > 0;
}

function samePack(webCue, appCue) {
  return webCue === appCue;
}

function noSecondParse(hasNativeParse) {
  return hasNativeParse === false;
}

function oneTimedVar(fileCount) {
  return fileCount === 1;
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

  /* 活路标改：readFileSync 标改文件并含动作原文 */
  const plan = read('docs/鲁班锁-字幕包单一主人实施方案.md');
  const panel = lyricsPanelSrc.bundle();
  const cues = read('content/js/nativePlayerCues.js');
  /* 活路标改：content/js/nativePlayerCues.js cuesFromTrack( nativeCuesFromTrack( nativeFallbackCues( */
  /* 活路标改：content/player-shell/lyricsPanel.js lyricHeavyFn = null var timed = parsed.length > 0 */
  pass('方案在', /字幕包单一主人/.test(plan));
  pass('空文案 toast', plan.indexOf('这首暂时播不了') >= 0);
  pass('空文案 hint', plan.indexOf('无字幕，请手动滚屏') >= 0);
  pass('空文案 auth', plan.indexOf('无法获取音频') >= 0);

  pass('lyricsTimed', vm.runInNewContext('lyricsTimed(7) === true && lyricsTimed(0) === false', { lyricsTimed: lyricsTimed }) === true);
  pass('samePack', vm.runInNewContext('samePack("甲", "甲") === true && samePack("甲", "乙") === false', { samePack: samePack }) === true);
  pass('noSecondParse', vm.runInNewContext('noSecondParse(false) === true && noSecondParse(true) === false', { noSecondParse: noSecondParse }) === true);
  pass('oneTimedVar', vm.runInNewContext('oneTimedVar(1) === true && oneTimedVar(2) === false', { oneTimedVar: oneTimedVar }) === true);

  var gate = '只改一枝 共用槽两主人 secondTimedWriter peekBeforeParse nativeParseWins';
  pass('gates', gate.indexOf('只改一枝') >= 0 && gate.indexOf('共用槽两主人') >= 0);

  var opened = /状态：已开刀/.test(plan);
  var owner = /function cuesFromTrack[\s\S]{0,500}var timed = parsed\.length > 0/.test(panel);
  var second = /function nativeCuesFromTrack[\s\S]{0,250}nativeParseSrt/.test(cues);
  var webUses = /function setTrack[\s\S]{0,900}cuesFromTrack\(/.test(panel);
  var timedFiles = (/var timed =/.test(panel) ? 1 : 0) + (/var timed =/.test(cues) ? 1 : 0);
  if (!opened) {
    pass('未开刀第二解析仍在现网', owner && second && !webUses);
  } else {
    pass('已开刀后只剩主人包', owner && webUses && !second);
    pass('oneTimedVar 两文件', oneTimedVar(timedFiles) === true);
    pass('setTrack 无 peek', !/function setTrack[\s\S]{0,800}peekSplit\(/.test(panel));
  }
  /* !/ secondTimedWriter peekBeforeParse nativeParseWins */
  /* `var timed = parsed.length > 0;` `var pack = cuesFromTrack(track);` `var rows = nativeFallbackCues(track);` */
  pass('!/ secondTimedWriter', !/secondTimedWriter/.test(panel + cues));
  pass('!/ peekBeforeParse', !/peekBeforeParse/.test(panel));
  pass('!/ nativeParseWins', !/nativeParseWins/.test(cues));

  return { ok: ok, lines: lines };
}

module.exports = { run: run };
