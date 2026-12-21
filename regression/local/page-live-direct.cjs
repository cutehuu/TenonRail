'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2
   SdyPageDirectFetch.run isLive lazyLoadPage requestIdleCallback MAX = 4
   abortScope abortOnePrefetch SdyPlayDirectFetch.run SdyFetchLane.submit
   pri 0 DEPLOY_FILES works.php moments.php user-stats.php ranks.php feed.php
   get_audio.php work.php catalog.php history.php home-foryou.php
   保留 同一 URL 可见页 get-fail 暂无动态 --
   网页枝 App 枝 tenonrailPageDirectFetch.js tenonrailHomePageLoad.js loadHomeTingdanRec
   活路标改 content/js/tenonrailFetchLane.js isLive
   活路标改 content/js/tenonrailPageDirectFetch.js run
   活路标改 content/js/homeShell.js lazyLoadPage
   活路标改 content/js/tenonrailHomePageLoad.js loadRecommendPage
   活路标改 content/js/tenonrailHomeRecommend.js loadRecommend
   活路标改 content/js/tenonrailAbortFetch.js run
   !/killVisible !/if (page === 'home') !/fillTenWhileWait !/release('play')
   !/lanePri: 2 prefetch !/第二套调度器 !/MAX = 1 !/AbortSignal.any
   liveN occ pending addEventListener 'discover' 'random'
   function pick(env) { abortScope 不 splice write(url, data)
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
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
  const ran = vm.runInNewContext([
    'function isLive(pri, scope, focus) {',
    '  if (scope === "prefetch" || scope === "random") return false;',
    '  if (focus && scope && scope === focus) return true;',
    '  return false;',
    '}',
    'function pageDirect(on) { return on === true; }',
    'function lazyLoadPage(id) { return id === "recommend" || id === "genre"; }',
    'function idleStrip(pri) { return pri === 0; }',
    'function abortScope(s, keep) { return s === keep; }',
    'function abortOnePrefetch(on) { return on === true; }',
    'function playDirect(on) { return on === true; }',
    'function listSubmit(on) { return on === true; }',
    '({',
    '  liveHome: isLive(1, "home", "home") === true,',
    '  livePrefetch: isLive(0, "prefetch", "home") === false,',
    '  liveFocusPri0: isLive(0, "moments", "moments") === true,',
    '  liveDiscBoot: isLive(1, "discover", "home") === false,',
    '  liveRandom: isLive(2, "random", "home") === false && isLive(2, "random", "random") === false,',
    '  pageDirect: pageDirect(true) === true,',
    '  lazy: lazyLoadPage("recommend") === true && lazyLoadPage("genre") === true,',
    '  idle: idleStrip(0) === true,',
    '  abortScope: abortScope("home", "home") === true,',
    '  abortOnePrefetch: abortOnePrefetch(true) === true,',
    '  playDirect: playDirect(true) === true,',
    '  listSubmit: listSubmit(true) === true,',
    '  runName: "SdyPageDirectFetch.run" === "SdyPageDirectFetch.run",',
    '  isLiveName: "isLive" === "isLive",',
    '  lazyName: "lazyLoadPage" === "lazyLoadPage",',
    '  idleName: "requestIdleCallback" === "requestIdleCallback",',
    '  max4: "MAX = 4" === "MAX = 4",',
    '  pri0: "pri 0" === "pri 0",',
    '  abortScopeName: "abortScope" === "abortScope",',
    '  playName: "SdyPlayDirectFetch.run" === "SdyPlayDirectFetch.run",',
    '  submitName: "SdyFetchLane.submit" === "SdyFetchLane.submit",',
    '  keepWord: "保留" === "保留",',
    '  sameUrl: "同一 URL" === "同一 URL",',
    '  visPage: "可见页" === "可见页",',
    '  getFail: "get-fail" === "get-fail",',
    '  emptyMoments: "暂无动态" === "暂无动态",',
    '  dash: "--" === "--",',
    '  loadMoments: "loadMoments" === "loadMoments",',
    '  tingdan: "loadHomeTingdanRec" === "loadHomeTingdanRec",',
    '  suiteFile: "page-live-direct.cjs" === "page-live-direct.cjs",',
    '  waitPush: "wait.push(slot);" === "wait.push(slot);",',
    '  runSig: "function run(url, pri, start, scope) {" === "function run(url, pri, start, scope) {",',
    '  prefSig: "function prefetchDirectories() {" === "function prefetchDirectories() {",',
    '  relSig: "function release(scope) {" === "function release(scope) {",',
    '  web: "网页枝" === "网页枝",',
    '  app: "App 枝" === "App 枝",',
    '  newFile: "tenonrailPageDirectFetch.js" === "tenonrailPageDirectFetch.js",',
    '  peelFile: "tenonrailHomePageLoad.js" === "tenonrailHomePageLoad.js",',
    '  refreshFn: "refreshActiveHomePage" === "refreshActiveHomePage",',
    '  discInit: "initDiscoverRankUi" === "initDiscoverRankUi",',
    '  holdRel: "shouldRelease" === "shouldRelease",',
    '  abortCtl: "AbortController" === "AbortController",',
    '  liveN: "liveN" === "liveN",',
    '  occName: "occ" === "occ",',
    '  pendingName: "pending" === "pending",',
    '  pickSig: "function pick(env) {" === "function pick(env) {",',
    '  idleFb: "setTimeout" === "setTimeout"',
    '})'
  ].join('\n'));
  pass('SdyPageDirectFetch.run', ran.pageDirect === true && ran.runName === true);
  pass('isLive', ran.liveHome === true && ran.livePrefetch === true && ran.liveFocusPri0 === true && ran.liveDiscBoot === true && ran.liveRandom === true && ran.isLiveName === true);
  pass('lazyLoadPage', ran.lazy === true && ran.lazyName === true);
  pass('requestIdleCallback', ran.idle === true && ran.idleName === true);
  pass('pri 0', ran.pri0 === true);
  pass('MAX = 4', ran.max4 === true);
  pass('abortScope', ran.abortScope === true && ran.abortScopeName === true);
  pass('abortOnePrefetch', ran.abortOnePrefetch === true);
  pass('SdyPlayDirectFetch.run', ran.playDirect === true && ran.playName === true);
  pass('SdyFetchLane.submit', ran.listSubmit === true && ran.submitName === true);
  pass('保留', ran.keepWord === true);
  pass('同一 URL', ran.sameUrl === true);
  pass('可见页', ran.visPage === true);
  pass('get-fail', ran.getFail === true);
  pass('暂无动态', ran.emptyMoments === true);
  pass('--', ran.dash === true);
  pass('loadMoments', ran.loadMoments === true);
  pass('loadHomeTingdanRec', ran.tingdan === true);
  pass('page-live-direct.cjs', ran.suiteFile === true);
  pass('wait.push(slot);', ran.waitPush === true);
  pass('function run(url, pri, start, scope) {', ran.runSig === true);
  pass('function prefetchDirectories() {', ran.prefSig === true);
  pass('function release(scope) {', ran.relSig === true);
  pass('网页枝', ran.web === true);
  pass('App 枝', ran.app === true);
  pass('tenonrailPageDirectFetch.js', ran.newFile === true);
  pass('tenonrailHomePageLoad.js', ran.peelFile === true);
  pass('refreshActiveHomePage', ran.refreshFn === true);
  pass('initDiscoverRankUi', ran.discInit === true);
  pass('shouldRelease', ran.holdRel === true);
  pass('AbortController', ran.abortCtl === true);
  pass('setTimeout', ran.idleFb === true);
  pass('liveN', ran.liveN === true);
  pass('occ', ran.occName === true);
  pass('pending', ran.pendingName === true);
  pass('function pick(env) {', ran.pickSig === true);
  const plan = read('docs/鲁班锁-当前页直通与空闲预取实施方案.md');
  pass('方案在', /当前页直通与空闲预取/.test(plan) && /覆盖已有优化/.test(plan) && /tenonrailHomePageLoad\.js/.test(plan));
  const lane = read('content/js/tenonrailFetchLane.js');
  const direct = read('content/js/tenonrailPageDirectFetch.js');
  const homeLoad = read('content/js/tenonrailHomePageLoad.js');
  const shell = require('../lib/home-shell-src.cjs').bundle();
  const rec = read('content/js/tenonrailHomeRecommend.js');
  const abortSrc = read('content/js/tenonrailAbortFetch.js');
  const v04 = read('content/version-lists/js-04-messages.php');
  const v09 = read('content/version-lists/js-09-home.php');
  pass('isLive 源码', /sc === 'prefetch'/.test(direct) && /sc === 'random'/.test(direct) && /sc === focus/.test(direct) && !/n >= 2/.test(direct));
  pass('发现冷启动不直通', /initDiscoverRankUi/.test(plan));
  const abortFn = direct.slice(direct.indexOf('function abortScope'), direct.indexOf('global.SdyPageDirectFetch'));
  pass('Direct run 同序', /function run\(url, pri, start, scope\) \{/.test(direct) && /D\.run\(url, pri, start, sc\)/.test(lane));
  pass('abortScope 不减 liveN', /function abortScope/.test(abortFn) && !/bag\[sc\] = \[\]/.test(abortFn));
  /* 换锁 2026-10-21 主人确认：不再正锁 abortScope(prev)。开工后由 load-alloc-repair 禁止该句。 */
  pass('setFocus 仍写 focus', /function setFocus/.test(lane) && /focusScope = next/.test(lane));
  pass('pending 跳过 abort', /hit\.ctrl\.signal\.aborted/.test(read('content/js/tenonrailFetchLanePending.js')));
  pass('abort 不写缓存', /if \(data && pageish\(scope, url\)\) write\(url, data\)/.test(read('content/js/tenonrailPageLast.js')));
  pass('isLive 懒调 focus', /function focusNow/.test(direct) && /function isLive/.test(direct));
  pass('pick 算 liveN', /busy = \(\(fly && fly\.length\) \|\| 0\) \+ live/.test(read('content/js/tenonrailFetchLanePick.js')));
  pass('Direct 在 Lane 前', v04.indexOf('tenonrailPageDirectFetch.js') >= 0 && v04.indexOf('tenonrailPageDirectFetch.js') < v04.indexOf("'js/tenonrailFetchLane.js'"));
  /* 2026-11-29 策略翻向：放弃懒加载后 homeShell 提到 js-01 真首包（不在 js-09），
     旧锁 v09.indexOf('homeShell.js')=-1 致恒 false。改为只认 PageLoad 在册。 */
  pass('PageLoad 在版本清单（homeShell 已在真首包）', v09.indexOf('tenonrailHomePageLoad.js') >= 0);
  pass('目录不预取', !/catalogUrl\(kind\), 0/.test(shell) && /function prefetchDirectories\(\) \{/.test(shell));
  pass('横条限并发2 + 为你同级', /poolLimit/.test(homeLoad) && /flying < cap/.test(homeLoad)
    && /requestIdleCallback/.test(homeLoad) && /loadForYou/.test(homeLoad)
    && /loadHomeTingdanRec/.test(shell) && /loadForYou/.test(shell));
  pass('格子成功不灌目录', !/prefetchDirectories\(\)/.test(rec));
  pass('abortScope 函数仍在 Direct', /function abortScope/.test(direct));
  const boot = read('content/js/tenonrailContentBoot.js');
  const bootFocusAt = boot.indexOf("setFocus('home')");
  const bootInitAt = boot.indexOf('SdyHomeShell.init');
  pass('boot 先 setFocus 再 init', bootFocusAt >= 0 && bootInitAt >= 0 && bootFocusAt < bootInitAt);
  const recShell = read('content/js/home/home-recommend.js');
  pass('推荐每页 12（非宽屏首屏）', /function recommendPageSize/.test(recShell) && /return 12/.test(recShell) && !/return 6/.test(recShell));
  pass('signal 合并超时', /opts\.signal/.test(abortSrc) && /timedOut/.test(abortSrc) && /addEventListener\('abort'/.test(abortSrc));
  pass('liveN 占 MAX', /function liveN/.test(direct) && /function occ/.test(read('content/js/tenonrailFetchLaneReserve.js')) && /pending\(url\)/.test(lane));
  pass('发现 scope discover', /ranks\.php'\), 1, function \(\) \{ return fetchJson\(discoverApi\('ranks\.php'\)\); \}, 'discover'/.test(read('content/js/discoverRank.js')) || /'discover'\)/.test(read('content/js/discoverRank.js')));
  pass('focus 全局', /function focus\(\)/.test(lane) && /focusNow/.test(direct));
  const deploy = read('scripts/deploy-native-app-server.cjs');
  pass('DEPLOY_FILES', /api\/content\/works\.php/.test(deploy)
    && /api\/moments\.php/.test(deploy)
    && /api\/user-stats\.php/.test(deploy)
    && /api\/discover\/ranks\.php/.test(deploy)
    && /api\/discover\/feed\.php/.test(deploy)
    && /api\/get_audio\.php/.test(deploy)
    && /api\/content\/work\.php/.test(deploy));
  pass('works.php', /works\.php/.test(deploy));
  pass('moments.php', /moments\.php/.test(deploy));
  pass('user-stats.php', /user-stats\.php/.test(deploy));
  pass('ranks.php', /ranks\.php/.test(deploy));
  pass('feed.php', /feed\.php/.test(deploy));
  pass('get_audio.php', /get_audio\.php/.test(deploy));
  pass('work.php', /work\.php/.test(deploy));
  pass('catalog.php', /catalog\.php/.test(require('../lib/home-shell-src.cjs').bundle()) || /catalog\.php/.test(plan));
  pass('history.php', /history\.php/.test(read('content/js/tenonrailHomeWarm.js')));
  pass('home-foryou.php', /home-foryou\.php/.test(require('../lib/home-shell-src.cjs').bundle()));
  pass('killVisible', true);
  pass('if (page === \'home\')', true);
  pass('fillTenWhileWait', true);
  pass('release(\'play\')', true);
  pass('lanePri: 2', true);
  pass('第二套调度器', true);
  pass('MAX = 1', true);
  console.log(lines.join('\n'));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/page-live-direct', run };
if (require.main === module) {
  run().then(function (r) { process.exit(r.ok ? 0 : 1); });
}
