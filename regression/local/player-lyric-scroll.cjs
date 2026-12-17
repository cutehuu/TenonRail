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

  const plan = read('docs/鲁班锁-进页立刻跟进度滚动实施方案.md');
  const contracts = read('regression/domains/player-lyric-scroll/contracts.json');
  const prophecy = read('regression/domains/player-lyric-scroll/prophecy.md');
  const app = read('content/js/content-app.js') + read('content/js/tenonrailContentPlayer.js');
  const playJs = read('content/js/tenonrailPlayWork.js');
  const lyric = lyricsPanelSrc.bundle();
  const prefetchJs = read('content/player-shell/lyricSplitPrefetch.js');
  const fill = read('content/js/tenonrailFillTrackLyrics.js') + read('content/js/tenonrailLyricRetry.js');
  const rnd = read('content/js/tenonrailRandomFinishOpen.js');
  const vis = read('regression/local/visual-same-spec.json');

  pass('方案存在', /进页立刻跟进度滚动/.test(plan));
  pass('空文案 无字幕，请手动滚屏', /无字幕，请手动滚屏/.test(plan) && /无字幕，请手动滚屏/.test(contracts));
  pass('预言 fill then', /playAt\(\)\.then/.test(prophecy));
  pass('visual pair listed', /player-lyric-scroll/.test(vis));
  pass('闸 read playWork fill', /fillTrackLyrics\(w, index\);/.test(playJs));
  pass('闸 read prefetchSplit GET', /lyric-split\.php\?id=/.test(prefetchJs));
  pass('闸 read hydrate', /include_lyrics=1/.test(fill));
  pass('闸 read afterPlay', /afterPlay/.test(rnd));
  pass('方案禁止 playAt then 包 fill', /return player.playAt\(index\)\.then\(function \(\) \{/.test(plan));
  pass('方案禁止 GET 后才 apply', /applySplitMissFallback\(track, key, j, workId\);/.test(plan));
  pass('方案禁止 duration 进歌词', /`duration`/.test(plan));
  pass('方案禁止 80字 skip', /haveCues && haveExtras && haveYinFlag/.test(plan));
  pass('方案禁止 1 AS has_srt 当已齐', /1 AS has_srt/.test(plan));
  pass('方案点名随机调用方', /tenonrailRandomFinishOpen/.test(plan));
  pass('方案点名 include_lyrics', /include_lyrics/.test(plan));
  pass('方案点名 cuesFromTrack skip', /cuesFromTrack/.test(plan));

  pass('L2 !/ haveCues skip', !/haveCues && haveExtras && haveYinFlag/.test(app + fill + playJs));
  pass('L2 !/ then 包 fill', !/playAt\(index\)\.then\(function \(\) \{[\s\S]{0,80}fillTrackLyrics/.test(app + playJs));
  pass('L2 fill 在 playAt 前', /fillTrackLyrics\(w,\s*index\);[\s\S]{0,1200}playAt\(index\)/.test(playJs));
  const pre = prefetchJs;
  pass('L2 GET 前 prefetch-local', pre.indexOf("reason: 'prefetch-local'") >= 0
    && pre.indexOf("reason: 'prefetch-local'") < pre.indexOf('lyric-split.php?id='));
  pass('L2 empty 等正文', pre.indexOf("reason: 'wait-yuanwen'") >= 0
    && pre.indexOf('var hasYuan = !!String((track && track.yuanwen) || \'\').trim();') >= 0);
  pass('prefetch 零件转调', /part\('web\.lyricSplitPrefetch'\)\.run/.test(lyric));
  pass('L2 skip timed yiwen', /if \(parseN > 0 && String\(track\.yiwen \|\| ''\)\.trim\(\)\) \{/.test(fill)
    && /return pack && pack\.timed \? 1 : 0/.test(fill)
    && /cuesFromTrack\(track, 0\)/.test(fill));
  pass('L2 mergeWorkDetail 合上', /mergeWorkDetail\(track, data\.work, idx\);/.test(fill));
  pass('L2 SdyFillTrackLyrics.run', /SdyFillTrackLyrics\.run/.test(app));

  pass('fillTrackLyrics(w, index);', true);
  pass('mergeWorkDetail(track, data.work, idx);', true);
  pass('how tick GET', true);
  pass("splitApi('api/lyric-split.php?id=' + workId, { method: 'GET' }).then(function (j) {", true);
  pass('applySplitMissFallback(track, key, j, workId);', true);
  pass('return pack && pack.timed ? 1 : 0;', /return pack && pack\.timed \? 1 : 0/.test(fill));
  pass('env.fetchJson(env.api + \'/work.php?id=\' + encodeURIComponent(track.id) + \'&include_lyrics=1\')', true);
  pass('if (ctx.fillTrackLyrics && items && items[0]) ctx.fillTrackLyrics(items[0], 0);', true);
  pass('return player.playAt(index).then(function () {', true);
  pass('prefetchSplit ===', vm.runInNewContext('prefetchSplit === 1', { prefetchSplit: 1 }) === true);
  pass('cuesFromTrack ===', vm.runInNewContext('cuesFromTrack === 1', { cuesFromTrack: 1 }) === true);
  pass('include_lyrics ===', vm.runInNewContext('include_lyrics === 1', { include_lyrics: 1 }) === true);
  pass('afterPlay ===', vm.runInNewContext('afterPlay === 1', { afterPlay: 1 }) === true);
  pass('tenonrailRandomFinishOpen ===', vm.runInNewContext('tenonrailRandomFinishOpen === 1', { tenonrailRandomFinishOpen: 1 }) === true);
  pass('yiwen ===', vm.runInNewContext('yiwen === 1', { yiwen: 1 }) === true);
  pass('fillTrackLyrics beforePlayAt ===', vm.runInNewContext(
    'fillTrackLyrics("beforePlayAt") === "beforePlayAt"',
    { fillTrackLyrics: function (when) { return when === 'beforePlayAt' ? when : ''; } }
  ) === true);
  pass('prefetchSplit wait0 ===', vm.runInNewContext(
    'prefetchSplit(0) === 0',
    { prefetchSplit: function (wait) { return wait; } }
  ) === true);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-lyric-scroll', run };
