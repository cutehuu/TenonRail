'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 本方案按刀序分批落：撞面的 D/F/G/J/Q 要等那三份收口，所以状态位一 ring 一个。
   LANDED.x = true 即该环的现网负锁翻成目标句锁（改前形态不再认）。
   OPENED 保留给尚未落刀的环；整案收口时全表置 true。 */
const OPENED = false;
const LANDED = {
  a: true, b: true, c: true, e: true, h: true, i: true, k: true, n: true,
  d: true, f: true, g: false, j: false, m: false, l: true,
  o: false, p: true, q: false, r: true, s: true,
};
const openedLock = require('../../scripts/lib/tenonrail-opened-lock.cjs').openedLock;
/* L2 译闸：rebuildPlaylistTabs queueSheet.hidden = false is-open btn.click() primeCache
   around_id flushPending nextMediaId _cutPending get_audio lastAuth has_srt parseSrt
   sdy_lyric_split_hash_from_row highlightIndex tab.data-first tenonrail_session_release
   per_page=200 SAMPLE_MS curV: listN ? 1 : 0
   活路标改 content/player-shell/miniPlayerBar.js rebuildPlaylistTabs(); 挪到揭页之后
   活路标改 content/player-shell/miniPlayerBar.js queueSheet.hidden = false; 提到重建标签之前
   活路标改 content/player-shell/tenonrailPlaylistPadCenter.js 量到才算不再猜
   活路标改 content/player-shell/tenonrailPlaylistOpenPinGate.js 删掉改成请求那一页数据
   活路标改 content/js/tenonrailCatalogIndex.js 加一道闸全量清单不进列表渲染
   活路标改 content/player-shell/miniPlaylistWindow.js 被杀时重试这一条
   活路标改 content/js/tenonrailQueueActivate.js 加两个调用者
   活路标改 mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java 队尾回空带原因
   活路标改 content/js/tenonrailLoadCut.js 异 id 落地与超时都清
   活路标改 content/js/tenonrailAudioAccess.js 挂本次请求的计时袋
   活路标改 content/js/tenonrailPlayWorkSettle.js 快样也记不再阈值早退
   活路标改 includes/media/works_query.php 换成与内容同真
   活路标改 content/player-shell/lyrics-panel/lyrics-srt.js 加同串只算一次的缓存
   活路标改 api/lyric-split.php 把这把键回给客户端复用
   活路标改 content/player-shell/lyrics-panel/lyrics-render.js 不命中贴最近一句
   活路标改 content/js/tenonrailContentNav.js 加三段时间与行数
   活路标改 api/_session.php 读身份之后立刻放锁
   活路标改 includes/media/works_around.php 加限行
   活路标改 content/js/discoverListChrome.js 删掉重写
   活路标改 content/js/tenonrailCrashLog.js 验收判据不许被采样吞
   活路标改 content/player-shell/tenonrailPlaylistSheetKeep.js 换成真量或删字段
   保持 content/js/tenonrailLoadCut.js core._loadWantId = core._cutNextId; 唯一写入不动
   保持 content/js/tenonrailPlaySlots.js function gate(items, index) { 放行语义不动
   防：面板还藏着就先建列表再靠重试猜尺寸
   防：判据靠模拟用户点击翻页
   防：本地全量清单当列表行渲染
   防：队尾为空静默不补装
   防：切曲只认同一条 id 才退出
   防：并发请求的耗时记到同一次点击头上
   防：标志位说有声而正文没带
   防：同一篇正文一次进页被拆五遍
   防：两端各一把缓存键
   防：不命中时字幕静默不高亮
   防：现象类探针只在超阈值才记导致分母不全
   防：读身份之后不放会话锁
   防：定位查询整表取 id
   防：探针字段写死常量冒充读数
   防：为拆句而拆句
   !/btn.click();
   !/1 AS has_srt
   !/第二套居中
   !/第二套补装队列
   !/抬阈值当修好
   !/per_page=200
   !/只 return ""
   !/从 lastAuth 读本次
   !/同一表达式两趟 parseSrt
   !/静默 return
   !/把 duration 抄进列表 SELECT
   !/整表 fetchAll 当窗口
   !/新写第二套放锁
   逻辑链必改 rebuildPlaylistTabs(); queueSheet.hidden = false; var midY = Math.round(hostBox.top + hostBox.height / 2);
   逻辑链必改 function setPlaylistTab(type) { function primeCache(box) { function flushPending(player) {
   逻辑链必改 private String nextMediaId() { core._cutPending = core._usingNative ? 1 : 0; resolveTrackUrl
   逻辑链必改 var src = String(srtContent) function splitFingerprint(track) { function highlightIndex(index, scroll) {
   逻辑链必改 tenonrail_session_start(); function tenonrail_session_release var INTERVAL = 15000;
   逻辑链必改 curV: listN ? 1 : 0, duration reqMs firstMs settleMs LIMIT tailReason
   逻辑链必改 retryAround releaseCut authBag srtMemo serverHash nearestCue neverSample
*/
const fs = require('fs');
const path = require('path');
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
  const plan = read('docs/鲁班锁-全站真速度优化补充实施方案.md');
  const bar = read('content/player-shell/miniPlayerBar.js');
  const pad = read('content/player-shell/tenonrailPlaylistPadCenter.js');
  const edge = read('content/player-shell/tenonrailPlaylistEdgeScroll.js');
  const gate = read('content/player-shell/tenonrailPlaylistOpenPinGate.js');
  const keep = read('content/player-shell/tenonrailPlaylistSheetKeep.js');
  const gapProbe = read('content/player-shell/nativePlaylistTimeout.js');
  const cat = read('content/js/tenonrailCatalogIndex.js');
  const win = read('content/player-shell/miniPlaylistWindow.js');
  const load = read('content/player-shell/miniPlaylistLoad.js');
  const qa = read('content/js/tenonrailQueueActivate.js');
  const eng = read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java');
  const cut = read('content/js/tenonrailLoadCut.js');
  const pn = read('content/player-shell/tenonrailPlayerNative.js');
  const acc = read('content/js/tenonrailAudioAccess.js');
  const settle = read('content/js/tenonrailPlayWorkSettle.js');
  const coreJs = read('content/player-shell/playerCore.js');
  const nativeJs = read('content/player-shell/tenonrailPlayerNative.js');
  const source = read('content/player-shell/tenonrailPlayerSource.js');
  const startAcc = read('content/player-shell/tenonrailPlayStartAccept.js');
  const wq = read('includes/media/works_query.php');
  const srt = read('content/player-shell/lyrics-panel/lyrics-srt-pure.js');
  const lsplit = read('content/player-shell/lyrics-panel/lyrics-split.js');
  const lapi = read('api/lyric-split.php');
  const lrender = read('content/player-shell/lyrics-panel/lyrics-render.js');
  const nav = read('content/js/tenonrailContentNav.js');
  const chrome = read('content/js/discoverListChrome.js');
  const sess = read('api/_session.php');
  const around = read('includes/media/works_around.php');
  const disc = read('content/js/discoverListChrome.js');
  const log = read('content/js/tenonrailCrashLog.js');
  const hold = read('content/js/tenonrailPlaySlots.js');
  const gridItem = read('content/js/homeWorkGridItem.js');
  const idleAhead = read('content/js/tenonrailHomeIdleAhead.js');

  pass('方案在', /全站真速度优化补充实施方案/.test(plan));
  pass('主人原句在', /只显示体裁标签，并把当前作品居中/.test(plan));
  pass('十六条线在', /点下一首点不出来/.test(plan) && /动态页面出内容慢/.test(plan));

  pass('先建列表后揭页（现网负锁）', openedLock(
    LANDED.a,
    bar,
    /rebuildPlaylistTabs\(\);[\s\S]{0,1200}?queueSheet\.hidden = false;/,
    /SdyStateWrite\.reveal\(queueSheet\);[\s\S]{0,1200}?rebuildPlaylistTabs\(\);/
  ));
  pass('居中仍只有一处主人', /function center\(host, curId\)/.test(edge));
  pass('重试仍靠猜（现网负锁）', openedLock(
    LANDED.a,
    pad,
    /n < 12/,
    function (s) { return s.indexOf('n < 12') < 0 && s.indexOf('PAD_CENTER_WAIT_TRIES = 12') >= 0; }
  ));
  pass('pin 仍模拟点击（现网负锁）', openedLock(
    LANDED.b,
    gate,
    /btn\.click\(\);/,
    function (s) {
      /* 主人裁定（2026-10-23）：行为表 docs/鲁班锁-行为表.md:157「开层只拉当前页签」与规范
         §4.2-400「当前曲不在本页须切邻窗」不冲突——先拉当前页签，找不到才降级，
         降级链第一步永远是体裁。换页签走唯一主人（goToType），不许模拟点击。 */
      return s.indexOf('btn.click();') < 0
        && s.indexOf('function switchTab(kind) {') >= 0
        && /var chain = \['genre', 'author', 'collection', 'book'\]\.filter/.test(s)
        && s.indexOf('var i = names.indexOf(kind) + 1;') < 0;
    }
  ));
  pass('整本清单不再直接灌进渲染（现网负锁）', openedLock(
    LANDED.c,
    load,
    /global\.SdyCatalogIndex && typeof global\.SdyCatalogIndex\.listFor/,
    function (s) { return s.indexOf('SdyCatalogIndex.listFor') < 0 && s.indexOf('aroundFromLocal') >= 0; }
  ));
  pass('邻窗回退也带行数上限（现网负锁）', openedLock(
    LANDED.c,
    win,
    /&per_page=100/,
    function (s) { return s.indexOf('&per_page=100') < 0 && s.indexOf('AROUND_ROWS = 21') >= 0; }
  ));
  pass('索引只当索引', /function primeCache\(box\) \{/.test(cat));
  pass('around 仍不重试（现网负锁）', openedLock(
    LANDED.c,
    win,
    /&around_id=/,
    /retryAround/
  ));
  pass('flushPending 仍无人调（现网负锁）', openedLock(
    OPENED,
    qa,
    /function flushPending\(player\) \{/,
    function (s) { return (s.match(/flushPending\(player\)/g) || []).length >= 3; }
  ));
  pass('队尾仍静默回空（现网负锁）', openedLock(
    OPENED,
    eng,
    /if \(idx \+ 1 >= n\) \{\s*\n\s*return "";/,
    /nextTailEmpty|tailReason|reason/
  ));
  /* 2026-11-27：超时块拆进 cutGuard.noteCutTimeout（质量棘轮），钉「1秒阈值+代际重计时」语义。 */
  pass('切曲仍只认同一条 id（现网负锁）', openedLock(
    LANDED.e,
    pn,
    /cutPMs\s*>=\s*1000|ms\s*<\s*1000/,
    /_cutNextId[^\n]{0,80}_cutLastWantId/
  ));
  pass('切曲退出走同一个出口（目标句 releaseCut）',
    /function releaseCut\(core, reason\) \{/.test(read('content/js/tenonrailCutAlign.js'))
      && /releaseCut\(self, 'cut-timeout'\)/.test(pn)
      && !/releaseCut\(self, 'cut-other-id'\)/.test(pn));
  pass('出声仍挂全局袋（现网负锁）', openedLock(
    OPENED,
    acc,
    /var url = apiBase\(\) \+ '\/api\/get_audio\.php\?'/,
    /var url = apiBase\(\) \+ '\/api\/get_audio\.php\?'/
  ));
  pass('快样仍被阈值吞（环 R 已落＝认目标句：改前那句早退不得回流）', openedLock(
    LANDED.r,
    settle,
    /if \(ok && total < 500 && !nativeMiss && !engineReuse\) return;/,
    function (s) { return s.indexOf('if (ok && total < 500 && !nativeMiss && !engineReuse) return;') < 0
      && s.indexOf("reason: 'fast', totalMs: total, clickMs: clickMs || 0,") >= 0; }
  ));
  pass('标志位仍恒真（现网负锁）', openedLock(
    OPENED,
    wq,
    /'1 AS has_srt';/,
    function (s) { return s.indexOf("'1 AS has_srt';") < 0; }
  ));
  pass('解析仍无 memo（现网负锁）', openedLock(
    LANDED.h,
    srt,
    /var src = String\(srtContent\)/,
    /srtMemo/
  ));
  pass('同一表达式两趟 parseSrt（现网负锁）', openedLock(
    LANDED.h,
    lsplit,
    /parseSrt\(track\.srt\)[\s\S]{0,60}parseSrt\(track\.srt\)\.length/,
    function (s) { return !/parseSrt\(track\.srt\)[\s\S]{0,60}parseSrt\(track\.srt\)\.length/.test(s); }
  ));
  pass('服务端键仍不外发（现网负锁）', openedLock(
    LANDED.i,
    lapi,
    /\$hash = sdy_lyric_split_hash_from_row\(\$yp\);/,
    /\$hash = sdy_lyric_split_hash_from_row\(\$yp\);/
  ));
  pass('键一变就丢旧拆句（目标句 serverHash）',
    /function noteServerHash\(key, hash\) \{/.test(lsplit)
      && /deps\.noteServerHash\(key, j\.hash\)/.test(read('content/player-shell/lyricSplitMiss.js'))
      && /serverHash: \(j && j\.hash\) \|\| ''/.test(read('content/player-shell/lyricSplitMiss.js')));
  pass('不命中仍静默（现网负锁）', openedLock(
    OPENED,
    lrender,
    /function highlightIndex\(index, scroll\) \{/,
    /function highlightIndex\(index, scroll\) \{/
  ));
  pass('动态页仍无毫秒（现网负锁）', openedLock(
    LANDED.k,
    nav,
    /accept\('tab\.data-first', \{/,
    function (s) {
      return /reqMs/.test(s) && /firstMs/.test(s) && /settleMs/.test(s)
        && s.indexOf('n: name ? 1 : 0,') < 0;
    }
  ));
  /* 2026-10-23 补笔：光有三段时间还是定性不了——现网两版候选的 tab.data-first 全是
     reason:"no-content"、三段 -1、n=0，因为"面板不存在／还在转圈／真的空／量不到"被压成同一句。
     所以这一环的判据加上四路分诊，且 class 出处必须锁到造它的那一行（.moment-card 那种假 class 不再许）。 */
  pass('探针分四路（面板缺失／转圈中／空态／无量）', /'no-panel'/.test(nav) && /'still-loading'/.test(nav)
    && /'empty'/.test(nav) && /reason: reason,/.test(nav));
  pass('探针交出分诊字段 sh／pending／tries', /sh: lastSh,/.test(nav) && /pending: lastPending,/.test(nav) && /tries: tries,/.test(nav));
  /* 只核选择器字面量本身，不核整份文件——注释里写着"这两个 class 现网没造出来"是教学，不是回退。 */
  const navRowLit = (/NAV_ROW_SELECTOR = '([^']*)'/.exec(nav) || ['', ''])[1];
  const chromeRowLit = (/querySelector\('([^']*)'\)/.exec(chrome) || ['', ''])[1];
  pass('行选择器只认现网真造出来的 class', navRowLit.indexOf('.moment-item') >= 0
    && navRowLit.indexOf('.user-moment-item') >= 0
    && navRowLit.indexOf('.moment-card') < 0 && !/(^|[,\s])\.work-item\b/.test(navRowLit));
  pass('动态页再进时两种列表都认（不再只猜一个 class）', /querySelector\('\.moment-item, \.user-moment-item'\)/.test(nav));
  pass('量行高不再用假 class 兜底成常数', chromeRowLit.indexOf('#panel-discover .work-row') >= 0
    && chromeRowLit.indexOf('.moment-card') < 0 && !/(^|[,\s])\.work-item\b/.test(chromeRowLit));
  pass('热路径仍不放锁（现网负锁）', openedLock(
    LANDED.l,
    sess,
    /tenonrail_session_start\(\);/,
    function (s) { return s.indexOf('tenonrail_session_start_for_read();') >= 0; }
  ));
  pass('定位查询仍不限行（现网负锁）', openedLock(
    OPENED,
    around,
    /\$idSql = "SELECT y\.id FROM yp y LEFT JOIN ypf ON y\.id = ypf\.id WHERE \$whereClause \$orderClause";/,
    /LIMIT/
  ));
  pass('前端仍硬写每页两百（现网负锁）', openedLock(
    LANDED.n,
    disc,
    /'per_page=200'/,
    function (s) { return s.indexOf("'per_page=200'") < 0 && s.indexOf('pageRowsForScreen()') >= 0; }
  ));
  pass('验收判据仍可被采样吞（现网负锁）', openedLock(
    OPENED,
    log,
    /var SAMPLE_MS = 6 \* 3600 \* 1000;/,
    /var SAMPLE_MS = 6 \* 3600 \* 1000;/
  ));
  pass('探针字段仍写死常量（环 R 已落＝认目标句）', openedLock(
    LANDED.r,
    keep,
    /curV: listN \? 1 : 0,/,
    function (s) { return s.indexOf('curV: listN ? 1 : 0,') < 0; }
  ));
  pass('跨段差值不再冒充准备耗时（环 R 已落＝认目标句）', openedLock(
    LANDED.r,
    gapProbe,
    /nextPrepMs: gapMs, standbyHit: 0/,
    function (s) { return s.indexOf('nextPrepMs: gapMs') < 0 && s.indexOf('standbyHit: 0') < 0 && s.indexOf('gapMs: gapMs,') >= 0; }
  ));
  pass('门槛没被抬去藏慢（环 R 降低项）', /if \(gapMs >= 2500 &&/.test(gapProbe));

  pass('唯一写入仍在', /SdyStateWrite\.loadWantId\(core, core\._cutNextId\)/.test(cut));
  pass('放行不动', /function gate\(items, index(?:, ownerArg)?\) \{/.test(hold));
  pass('上一刀按下直取不回退', /Number\(opts\.press\) === 1/.test(read('content/js/tenonrailPlayDirectFetch.js')));
  pass('客户端第二把键仍在（现网负锁）', openedLock(
    LANDED.i,
    lsplit,
    /function splitFingerprint\(track\) \{/,
    /function splitFingerprint\(track\) \{/
  ));
  pass('写会话的入口逐条标出（未落＝认旧句，落刀后＝认转调）', LANDED.l
    ? (/function tenonrail_session_writer_scripts\(\): array/.test(read('includes/tenonrail_session.php'))
      && /tenonrail_session_start_for_read\(\);/.test(sess)
      && /function tenonrail_session_write_acquire\(\): void/.test(read('includes/tenonrail_session.php')))
    : (sess.indexOf('tenonrail_session_start();') >= 0
      && sess.indexOf('tenonrail_session_start_for_read();') < 0));
  pass('禁止藏慢（不许把阈值抬到三千）', !/total < 3000/.test(settle));
  pass('居中标改只一处主人', (edge.match(/function center\(/g) || []).length === 1);
  pass('车道 MAX = 4 不许改小', /var MAX = 4/.test(read('content/js/tenonrailFetchLane.js')));
  pass('刀 D：切曲退出后清暂存队列（flushPending 两处调用）',
    /release\(core\);[\s\S]{0,300}SdyQueueActivate\.flushPending\(core\)/.test(read('content/js/tenonrailCutAlign.js'))
      && /SdyQueueActivate\.flushPending\(core\)/.test(read('content/player-shell/miniPlayerBar.js')));
  /* 刀 D 的 Java 队尾原因已撤回：探针 0 条 gap-empty，不为一条不出现的症状升壳号；
     flushPending 两处调用保留（死路补装，不升壳） */
  pass('刀 E：交接期还在响的上一首不算「落到别的曲目」',
    /core\._cutFromId = core\._nativeTrackId/.test(cut)
      && /engineTid === cutFrom/.test(pn)
      && /engineTid !== wantTid/.test(pn)
      && /core\._cutFromId = '';/.test(read('content/js/tenonrailCutAlign.js')));
  pass('反向：没有 cutFrom 守卫时判红', (function () {
    var bad = "if (engineTid && wantTid && engineTid !== wantTid) releaseCut(self, 'cut-other-id');";
    return !(/engineTid === cutFrom/.test(bad) && /engineTid !== wantTid/.test(bad));
  })());
  pass('刀 F：计时袋随这一次 resolveTrackUrl 传递',
    /function resolveTrackUrl\(track, laneOpts, authBag\)/.test(acc)
      && /bag: (authBag|callBag)/.test(acc)
      && /track\._authBag = \{\}/.test(source)
      && /mark\.authBag = track\._authBag/.test(coreJs));
  pass('刀 F：结算只从袋读本次耗时', (function () {
    var okRead = /authNum\('sessMs'\)/.test(settle) && /authNum\('fetchMs'\)/.test(settle)
      && /authNum\('laneMs'\)/.test(settle) && /authNum\('http'\)/.test(settle);
    var noGlobal = !/authX\.(sessMs|fetchMs|laneMs|http)/.test(settle);
    var failBag = /mark\.authBag/.test(startAcc) && /bagNum\('sessMs'\)/.test(startAcc);
    return okRead && noGlobal && failBag;
  })());
  pass('反向：结算退回 lastAuth 读本次耗时判红',
    !/authNum\('sessMs'\)/.test("sessMs: Number((authX && authX.sessMs) || 0),")
      && !!/authX\.sessMs/.test("sessMs: Number((authX && authX.sessMs) || 0),"));
  pass('首页画格预签前两格（游客不签）',
    /if \(!bootUser\.logged_in\) return;/.test(gridItem)
      && /PAINT_N = 2/.test(gridItem)
      && /__tenonrailHomePaintIds/.test(gridItem)
      && /pressPrefetch/.test(gridItem));
  pass('首页闲时预取只 1 条（游客不签）',
    /var DEPTH = 1;/.test(idleAhead)
      && /!bootUser\.logged_in\) return/.test(idleAhead)
      && /__tenonrailHomePrefetchClaimed/.test(idleAhead)
      && /__tenonrailHomePrefetchClaimed/.test(gridItem)
      && /__tenonrailHomePrefetchClaimed/.test(read('content/js/tenonrailHomeWarmPull.js')));
  pass('反向：闲时预取回到 10 条判红', !/var DEPTH = 1;/.test('var DEPTH = 10;'));
  pass('反向：退回每格都预签判红', !/now - lastPaintAt < 1500/.test('paintPrefetch(item, ctx);'));
  pass('刀 F：插件没注册时先等再决定（不许一脚踩网页播放器）',
    /_waitNativePlug = function/.test(nativeJs)
      && /_waitNativePlug\(1200\)/.test(coreJs)
      && /!self\._nativePlug\(\)/.test(coreJs));
  pass('反向：不等插件直接判红', !/_waitNativePlug/.test('if (self._canUseNativeEngine(playUrl)) {'));
  pass('刀 F：点播不排在未开跑的预取后面',
    /playNow && !bag\.fired\) return resolveFresh/.test(acc));
  pass('反向：点播重新去等没开跑的预取判红',
    !/playNow && !bag\.fired\) return resolveFresh/.test('if (bag && bag.p && (playNow && !bag.fired)) { return bag.p; }'));
  pass('刀 F：离线库答得慢也不拖出声（300ms 上限）',
    /var offlineWait = new Promise/.test(source)
      && /offlineTimedOut/.test(source)
      && /}, 300\);/.test(source)
      && /return offlineWait\.then/.test(source));
  pass('反向：退回无上限等离线库判红',
    !/var offlineWait = new Promise/.test('return offlineStep.then(function (offlineUrl) {'));
  pass('反向：没有 flushPending 调用时判红',
    !/release\(core\);[\s\S]{0,300}SdyQueueActivate\.flushPending\(core\)/.test('function releaseCut(core){return release(core);}'));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/site-speed-supplement', run };
if (require.main === module) {
  run().then(function (r) { process.exit(r.ok ? 0 : 1); });
}
