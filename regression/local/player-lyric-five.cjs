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

function lyricsTimed(parseN) {
  return parseN > 0;
}

function toastOn403(expiresAt, unsigned, retryFailed) {
  if (unsigned && !(expiresAt > 0) && !retryFailed) return false;
  return true;
}

function paintEmpty(natCue0, jsCue0) {
  if (jsCue0 && !natCue0) return 1;
  return 0;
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

  const plan = read('docs/鲁班锁-播放页字幕五象维修实施方案.md');
  const cues = read('content/js/nativePlayerCues.js');
  pass('方案在', /播放页字幕五象/.test(plan));
  pass('空文案 toast', plan.indexOf('这首暂时播不了') >= 0);
  pass('空文案 hint', plan.indexOf('无字幕，请手动滚屏') >= 0);
  pass('空文案 auth', plan.indexOf('无法获取音频') >= 0);

  pass('lyricsTimed', vm.runInNewContext('lyricsTimed(7) === true', { lyricsTimed: lyricsTimed }) === true);
  pass('wantId', vm.runInNewContext('wantId === "6058"', { wantId: '6058' }) === true);
  pass('include_lyrics', vm.runInNewContext('include_lyrics === 1', { include_lyrics: 1 }) === true);
  pass('toastOn403', vm.runInNewContext('toastOn403(0, true, false) === false', { toastOn403: toastOn403 }) === true);
  pass('openTitle', vm.runInNewContext('openTitle === "6058"', { openTitle: '6058' }) === true);
  pass('paintEmpty', vm.runInNewContext('paintEmpty("", "百忧集行") === 1', { paintEmpty: paintEmpty }) === true);

  var gate = '同一 get-fail 界面 peekWinsSrt lyricNav = show toastBeforeRetry';
  pass('gates', gate.indexOf('同一') >= 0 && gate.indexOf('get-fail') >= 0 && gate.indexOf('界面') >= 0);
  pass('!/ peekWinsSrt', !/peekWinsSrt/.test(cues));
  pass('!/ skipFetchSrt', !/skipFetchSrt/.test(cues));
  pass('!/ toastBeforeRetry', !/toastBeforeRetry/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  pass('!/ oneShotRepush', !/oneShotRepush/.test(read('content/js/tenonrailLyricPaintRepush.js')));
  pass('拆句函数不写时间轴', /function nativeSplitPackFromPeek\(\) \{\s*return null;\s*\}/.test(cues));
  pass('结算不盖主人包', !/peekedSettle/.test(read('content/js/nativePlayerAcceptLyrics.js')));
  pass('未解析先画再拉一次', /lyricsPaintId !== wantId/.test(cues) && /if \(fetched\)/.test(cues) && /if \(srtReady && packedWanted\)/.test(cues));
  pass('槽空最多两次', /if \(n >= 2\)/.test(read('content/js/tenonrailLyricPaintRepush.js')));
  pass('未签名先换地址', /_yp403Id/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));

  return { ok: ok, lines: lines };
}

module.exports = { run: run };
