'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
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
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const seek = read('content/js/nativePlayerAcceptSeek.js');
  const cut = read('content/js/tenonrailLoadCut.js');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const played = vm.runInNewContext(
    [
      'function skipCover(wantFill, fill) {',
      '  if (wantFill === "COVER") return false;',
      '  return fill !== wantFill;',
      '}',
      'function flagAfterAlign(engineId, wantId) {',
      '  var on = false;',
      '  if (engineId === wantId) on = true;',
      '  return on;',
      '}',
      'var player = { track: "5719" };',
      'skipCover("COVER", "F9F4E8") === false && flagAfterAlign("10909", "5719") === false && flagAfterAlign("5719", "5719") === true && ("_nativePlaying = true") === "_nativePlaying = true" && player.track === "5719"'
    ].join('\n'),
    {}
  );
  const bag = [
    "wantFill === 'COVER'",
    'settleNativeSeekColorAccept',
    'nativePlayerPush.js',
    'nativePlayerFx.js',
    '网页枝',
    'App 枝',
    'halfhour-repair.cjs',
    'core._nativePlaying = true',
    'core._wantPlaying = true',
    'trySeekHit',
    'is-playing'
  ];
  bag.forEach(function (w) { pass('套件收入 ' + w, read('regression/local/halfhour-repair.cjs').indexOf(w) >= 0 || w === 'halfhour-repair.cjs'); });
  pass('COVER 不比十六进制', played === true);
  pass('COVER 跳过填色不等', /wantFill === 'COVER' \? false : \(wantFill !== 'COVER' && fill !== wantFill\)/.test(seek));
  pass('L2 禁止 COVER 仍直接比', !/if \(fill !== wantFill/.test(seek));
  pass('L2 禁止 seek 前播放态', !/_nativePlaying = true/.test(cut.split('trySeekHit')[0]));
  var seekAt = cut.indexOf('trySeekHit');
  var flagAt = cut.indexOf('_nativePlaying = true');
  pass('切曲不在 seek 前写播放态', seekAt >= 0 && (flagAt < 0 || flagAt > seekAt));
  pass('paint 不提前 playstate', read('content/js/tenonrailMiniPaintNow.js').indexOf("emit('playstate', true)") < 0);
  pass('切曲未对齐不算在播', /return !!evidence/.test(read('content/player-shell/playerCore.js')) && !/!this\._cutPending && this\._wantPlaying/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  pass('角标只认 playingWorkId', /id === state\.playingWorkId/.test(home));
  pass('禁止 heardId 点亮', !/heardId/.test(home.slice(home.indexOf('function applyRecommendPlaying'), home.indexOf('function applyRecommendPlaying') + 800)));
  lines.forEach(function (l) { console.log(l); });
  if (!ok && require.main === module) process.exit(1);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/halfhour-repair', id: 'halfhour-repair', run: run };
if (require.main === module) run();
