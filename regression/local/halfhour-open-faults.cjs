'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 近半小时未消报障（未开刀负锁）。错走法仍在则绿；开工后翻正锁。
 * 活路标改 content/js/home/home-recommend.js
 * 活路标改 content/player-shell/nativePlaylistPrepare.js
 * 活路标改 content/js/tenonrailCutAlign.js
 * 活路标改 content/player-shell/lyricSplitMiss.js
 * 活路标改 content/player-shell/followRead.js
 * 活路标改 content/js/tenonrailAudioAccess.js
 * 活路标改 content/js/tenonrailCutTimeStale.js
 * 活路标改 content/js/nativePlayDiagProbe.js
 * 活路标改 content/js/tenonrailNativeEnterColor.js
 * 活路标改 content/js/tenonrailAheadProbeExtra.js
 * 活路标改 content/js/tenonrailContentPlayer.js
 * 活路标改 content/js/nativePlayerAcceptLyrics.js
 * 活路标改 content/js/nativePlayerCues.js
 * 活路标改 content/js/momentDetailModule.js
 * 活路标改 content/js/tenonrailMomentsFeed.js
 * 活路标改 content/js/tenonrailNativeApp.js
 * 活路标改 content/js/vipIntroModule.js
 * 活路标改 content/player-shell/lyricSplitPrefetch.js
 * !/var lists = \[state\.recommendState\.items, state\.slideshowItems\];/
 * !/url: (prepUrl|core\._nativeUrl),/
 * !/if \(!ok && packCueN >= 1 && tid === want\) \{\s*noteFlushMiss/
 * !/if \(sid && tid && sid !== tid\) \{[\s\S]{0,120}return;\s*\}/
 * !/function cues\(\) \{\s*var list = getCues\(\);/
 * !/if \(bag && bag\.p && !\(playNow && !bag\.fired\)\)/
 * !/if \(core\._cutPending\) return;\s*var stale/
 * !/if \(self\._bufNoted\) return;\s*if \(!\(Number\(st\.currentTime\) > 0\)\) return;/
 * !/else if \(!\(Number\(st\.labelDx\) < 0\) && Math\.abs\(Number\(st\.labelDx\) \|\| 0\) > 8\) \{\s*reason = 'label-off-center';/
 * !/Math\.abs\(Number\(st\.yiLine\) - 1\.2\) > 0\.05/
 * !/reason: info\.engHas \? 'added' : 'eng-lag'/
 * !/else if \(playing !== true && extra\.wantPlaying && mini && !mini\.hidden && !extra\.loadingOn\) extra\.reason = 'no-show';/
 * !/reason: 'prefetch-local'/
 * !/extra\.reason = 'cues-missing-py';/
 * !/reason: 'java-empty'/
 * !/window\.switchToMomentDetailPage\(\$\{moment\.id\}\)/
 * !/reason: boot\.npTag \? 'tag' : 'no-tag'/
 * !/reason: fromCache \? 'cache' : 'net'/
 * !/reason: 'color-ok'/
 * 防：幻灯点击先搜推荐格，屏上仍是上一篇
 * 防：prepare 用上一首 URL
 * 防：包有字只记账不重推
 * 防：邻曲拆句 return 挡住当前曲
 * 防：跟读只读原生空表
 * 防：点击另开 get_audio 不接上在飞预取
 * 防：切窗仍记 tid-mis
 * 防：pos=0 仍 rebuf
 * 防：播放中记 label-off-center
 * 防：探针拿 1.2 对表上的 1.5
 * 防：addNext 刚返回就记 eng-lag
 * 防：要播时迷你条不转圈
 * 防：本机拆句记成故障
 * 防：无拼音源记 cues-missing-py
 * 防：原生表空只记 java-empty
 * 防：动态详情等网络才画第一笔
 * 防：脚本还没挂上就记 no-tag 入库
 * 防：会员页成功写成 net
 * 防：纯色成功 color-ok 入库
 *
 * 目标动作契约（§4.2-174：下列每行的「完整相对路径 + 朴素动作字面」都必须在本件正文出现，判定仍走下面的 pass）：
 * content/js/home/home-recommend.js playListedWork
 * content/js/home/home-slideshow.js 点击带来源
 * content/js/momentDetailModule.js loadMomentDetail
 * content/js/nativePlayDiagProbe.js rebuf
 * content/js/nativePlayerAcceptLyrics.js cuesMissingPy
 * content/js/nativePlayerCues.js javaEmpty
 * content/js/tenonrailAheadProbeExtra.js reportPrefetch
 * content/js/tenonrailContentPlayer.js noShow
 * content/js/tenonrailCutAlign.js verifyNatLanded
 * content/js/tenonrailCutTimeStale.js finish
 * content/js/tenonrailMomentsFeed.js 画行存表
 * content/js/tenonrailNativeEnterColor.js colorOk
 * content/js/tenonrailNativeEnterColor.js vinylTop
 * content/js/tenonrailNativeEnterColor.js yiLine
 * content/js/tenonrailAudioAccess.js resolveTrackUrl
 * content/js/tenonrailNativeApp.js noTag
 * content/js/vipIntroModule.js vipNet
 * content/player-shell/followRead.js cues
 * content/player-shell/lyricSplitMiss.js repush
 * content/player-shell/lyricSplitPrefetch.js prefetchLocal
 * content/player-shell/nativePlaylistPrepare.js doPrepare
 * includes/tenonrail_accept_probes.json slide-stick 入目录
 * regression/domains/path-map.json 未入质检域
 * regression/local/halfhour-open-faults.cjs 负锁镜像
 * regression/local/qa-probe-exempt.json 缺挂钩 豁免
 *
 * 第二入口（§4.2-610）：content/js/home/home-slideshow.js 与 content/js/home/home-recommend.js 都调 playListedWork，两条入口同轮带来源，不许只改一边
 * 登记面（落刀同笔，防 qa-change-gate 首红）：未入质检域 content/js/tenonrailAheadProbeExtra.js；缺挂钩 content/js/home/home-slideshow.js 走豁免并带 why；slide-stick 入 includes/tenonrail_accept_probes.json
 * 反锁镜像补三条（§4.2-119 C/D，与方案 §实现细节／§自测回归 逐字节同）：
 * !/noteFlushMiss\(want, packCueN/
 * !/var list = getCues\(\);/
 * !/const res = await fetch\(SdyNativeConfig\.absApi\('api\/get-moment-detail\.php/
 */
const fs = require('fs');
const path = require('path');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(path.join(__dirname, '..', '..'), rel), rel), 'utf8');
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const rec = read('content/js/home/home-recommend.js');
  pass('幻灯仍先搜推荐格', /var lists = \[state\.recommendState\.items, state\.slideshowItems\];/.test(rec));
  // 防：!/url: core\._nativeUrl,/
const prep = read('content/player-shell/nativePlaylistPrepare.js');
  pass('prepare 仍用上一首 URL', /url: (prepUrl|core\._nativeUrl),/.test(prep));
  const align = read('content/js/tenonrailCutAlign.js');
  pass('落字失败仍只记账', /noteFlushMiss\(want, packCueN/.test(align));
  const fr = read('content/player-shell/followRead.js');
  pass('跟读 cues 仍只 getCues', /function cues\(\) \{\s*var list = getCues\(\);/.test(fr));
  const auth = read('content/js/tenonrailAudioAccess.js');
  pass('播放点击仍可甩开在飞预取', /playNow && !bag\.fired/.test(auth));
  const color = read('content/js/tenonrailNativeEnterColor.js');
  // 归属已裁（主人 2026-10-19：行高这一格判给播放族刀，不许退回 1.2）。原判据的意图不变——探针拿旧值对表上
  // 的新值就是病；现网已被播放族刀改成 1.5，所以这一条从「现网仍是 1.2」改成「对得上 1.5 且旧形 1.2 不许回来」。
  pass('译文行高探针对得上行为表的 1.5（旧形 1.2 不许回来）',
    !/Math\.abs\(Number\(st\.yiLine\) - 1\.2\) > 0\.05/.test(color)
      && /Math\.abs\(Number\(st\.yiLine\) - 1\.5\)/.test(color));
  pass('第二枝播放中仍记标签偏移', /labelDx\) \|\| 0\) > 8\) \{\s*\r?\n\s*reason = 'label-off-center';/.test(color));
  // 产品体反锁（§4.2-496：任何时候都不许在产品里出现这些走法；改对之后仍须绿）
  const settle = read('content/js/tenonrailPlayWorkSettle.js');
  pass('L2 forbid 只换数组顺序当修好（幻灯来源必须按 fromSlide 分岔，不是把两个列表调个头）',
    !/var lists = \[state\.slideshowItems, state\.recommendState\.items\];/.test(rec));
  pass('L2 forbid 藏慢（§4.2-645：用已出声短窗跳过 slow 就是把病藏进结算）',
    !/playing && total < 3000[\s\S]{0,40}return;/.test(settle));
  pass('L2 forbid 无现签仍把上一首地址装进新 id',
    !/url: core\._nativeUrl,[\s\S]{0,240}trackId: wantId/.test(prep));
  pass('L2 forbid 成功 reason 仍带 persist: true 入库',
    !/persist:\s*true[\s\S]{0,60}reason[\s\S]{0,20}'color-ok'/.test(color));
  lines.push(ok ? 'suite OK' : 'suite FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { run: run, id: 'halfhour-open-faults', name: 'halfhour-open-faults' };
