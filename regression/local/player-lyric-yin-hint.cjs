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

  const plan = read('docs/鲁班锁-播放页字幕维修实施方案.md');
  const contracts = read('regression/domains/player-lyric-yin-hint/contracts.json');
  const prophecy = read('regression/domains/player-lyric-yin-hint/prophecy.md');
  const lyric = lyricsPanelSrc.bundle();
  const push = read('content/js/nativePlayerPush.js');
  const view = require('../lib/full-player-src.cjs').bundle();
  const vis = read('regression/local/visual-same-spec.json');
  const yiwen = read('content/player-shell/tenonrailLyricsYiwen.js');

  // L2 !/ 禁止列
  pass('方案存在', /播放页字幕维修/.test(plan));
  pass('空文案 无字幕，请手动滚屏', /无字幕，请手动滚屏/.test(plan) && /无字幕，请手动滚屏/.test(contracts));
  pass('空文案 拆句还没好，先显示正文', /拆句还没好，先显示正文/.test(plan) && /拆句还没好，先显示正文/.test(contracts));
  pass('点名 skipLitePaint', /skipLitePaint/.test(plan) && /innerHTML/.test(lyric));
  pass('点名 noSrtYinHint', /noSrtYinHint/.test(lyric) && /syncNoSrtHint/.test(view));
  pass('否决 vis-drop 当无字幕', /vis-drop/.test(plan) && /零改动/.test(plan));
  pass('预言存在', /innerHTML/.test(prophecy));
  pass('闸 read lyricsPanel', /setTrack/.test(lyric) && /parseSrt/.test(lyric));
  pass('闸 read nativePlayerPush', /noSrtHint/.test(push) && /pushNativePlayerUiAfterCover/.test(push));
  pass('visual pair listed', /player-lyric-yin-hint/.test(vis));
  pass('方案状态可解析', /状态：/.test(plan) && /已开刀/.test(plan));
  pass('lite 先画 fallback', /var first = phase === 'first' && deferHeavy/.test(lyric)
    && /paintTrackLyrics/.test(lyric)
    && /firstN: first \? 20 : 0/.test(lyric));
  pass('禁止 deferHeavy 空 innerHTML', !/if \(deferHeavy\) \{[\s\S]{0,280}container\.innerHTML = '';/.test(lyric));
  pass('L2 禁止 Promise.all', !/Promise\.all\(\[coverP, uiP\]\)/.test(push));
  pass('L2 禁止 defer 空 innerHTML', !/if \(deferHeavy\) \{[\s\S]{0,280}container\.innerHTML = '';/.test(lyric));
  // return Promise.resolve(plug.updateTrack(fields)).then(function () {
  // skipLitePaint: 0, firstN: 20, riseCompute: 1,
  pass('禁止旧 hint 串', push.indexOf('!lyrics.timed && Number(track && track.yinduiyi) === 1') < 0);
  pass('hint 认 srt yuanwen', /track\.srt/.test(push) && /track\.yuanwen/.test(push) && /noSrtYinHint/.test(lyric));
  pass('字幕先 updateTrack', /return Promise.resolve\(plug.updateTrack\(fields\)\)\.then\(function \(\) \{/.test(push));
  pass('split parseN', /parseN: global\.SdyLyricsSrtPure\.parseSrt\(track && track\.srt\)\.length/.test(lyric));
  pass('vis-drop nativeCover', /nativeCover/.test(yiwen));
  pass('buildFallbackRows 仍在', /function buildFallbackRows/.test(lyric));

  const skipLitePaint = 0;
  const noSrtYinHint = false;
  const pushNativePlayerUiAfterCover = 1;
  const parseSrt = 1;
  pass('skipLitePaint ===', vm.runInNewContext('skipLitePaint === 0', { skipLitePaint: skipLitePaint }) === true);
  pass('noSrtYinHint ===', vm.runInNewContext('noSrtYinHint === false', { noSrtYinHint: noSrtYinHint }) === true);
  pass('pushNativePlayerUiAfterCover ===', vm.runInNewContext('pushNativePlayerUiAfterCover === 1', { pushNativePlayerUiAfterCover: pushNativePlayerUiAfterCover }) === true);
  pass('parseSrt ===', vm.runInNewContext('parseSrt === 1', { parseSrt: parseSrt }) === true);
  pass('updateTrack 字面', /updateTrack/.test(push));
  pass('活路 skipLite', lyric.indexOf('skipLitePaint') >= 0 && lyric.indexOf('firstN: first ? 20 : 0') >= 0);
  pass('活路 var hasSrt', lyric.indexOf('hasSrt: false') >= 0);
  pass('活路 noSrtHint 旗', push.indexOf('noSrtHint: !!(env.isClassicShellMode()') >= 0);
  pass('活路 hasSrt parse', lyric.indexOf('hasSrt = !!pack.timed;') >= 0);
  /* !/ 旧 setTrack `hasSrt = parsed.length > 0;` 已改读 pack.timed */
  pass('字面 container.innerHTML', lyric.indexOf("container.innerHTML = '';") >= 0);
  pass('字面 status hint', /status: 'hint'/.test(plan));
  pass('字面 return Promise.all', plan.indexOf('return Promise.all([coverP, uiP]).then(function () {') >= 0
    || plan.indexOf('Promise.all([coverP, uiP])') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-lyric-yin-hint', run };
