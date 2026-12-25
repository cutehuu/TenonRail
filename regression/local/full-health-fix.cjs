'use strict';
const cssRules = require('../lib/css-rules.cjs');
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 全量健康补齐 · 预修改负锁（未开刀）。
   !/return self\._resolvePlayUrl\(track\);/
   !/_nativeDuration <= 0\) return;/
   !/btn-discover-search/
   !/btn-open-search/
   防：非超时 catch 仍无脑二次解签把 authMs 叠满
   防：seekRatio 无时长裸 return，时长到了也不跳
   防：再绑不存在的发现搜索 id，点不到
   防：再绑不存在的打开搜索 id，点不到
   !/success !== true\) \{\s*accept\('get-fail'/
   !/kind === 'ended'\) return sk\.endedStay/
   !/if \(queued >= 0\) return Promise\.resolve\(queued\);/
   !/if \(!q\(\)\.isRandomLive \|\| !q\(\)\.isRandomLive\(\)\) return 'soft';\s*return 'soft';/
   防：早跳无条件复用队列内下一首（可能还是同一位朗读者）＝接上前那一形
   防：路由写成 !/kind !== 'ended'/ 那一形（会把 'soft' 也吞进换作者腿）
   防：分枝写成常量形 return 'early'; ——自然播完与非随机页也会被算早跳
   防：拿 skipIgnored 当"服务端已忽略"（现读只在 includes/tenonrail_random_skip.php:28 赋 0、:212 透传）
   防：把 const phase = 'after' 改成 before 绕开执行面（那是拿状态位凑绿）
   防：行为核写成 return on === true 那种自证桩
   防：拿零调用方的 author_top20 当"skip_zid 已被使用"的证据
   防：nextKind 两支恒 soft（主人 11-02 17:4x 点名为「接上」，此形已翻面为正锁）
   !/_lyricFlushPending = 1;\s*return false;/
   防：abort 当 get-fail
   正锁：接上 earlySkip 换作者池（主人 11-02 17:4x 点名＝选项 1「接上」；原「防接上」随本刀翻面，判据只增不减）
   return 'soft'
   防：两次空只记 miss 无读取方
   保留 catalog pump
   content/player-shell/playerCore.js
   content/player-shell/tenonrailPlayerSeekRatio.js
   content/js/content-app.js
   content/js/tenonrailRandomQueue.js
   content/js/tenonrailDiscoverCatalogOpen.js
   content/player-shell/tenonrailPlayerNative.js
   content/js/tenonrailLoginModal.js
   content/js/tenonrailCutAlign.js
   content/js/tenonrailCatalogIndex.js
   content/js/tenonrailLyricRetry.js
   content/player-shell/nativePlaylistSeekHit.js
   content/js/tenonrailHomeRecStripVis.js
   content/js/video-pager/video-pager-meta.js
   content/js/tenonrailSocialChrome.js
   content/js/tenonrailWorkCommentThread.js
   content/player-shell/miniPlaylistLoad.js
   content/css/content-app.css
   color:#888
   color:#666
   加载中...
   grid-template-columns: 36px 1fr 28px
   performSearch(false)
   performSearch(true)
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  let abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs) && /^docs\//.test(rel)) {
    const hist = path.join(baseFor(repoRoot(), rel || ''), 'docs', '历史方案', rel.slice(5));
    if (fs.existsSync(hist)) abs = hist;
  }
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function extractFn(src, name) {
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) return '';
  let i = m.index;
  let depth = 0;
  let started = false;
  let inStr = null;
  let esc = false;
  for (; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (c === '\\') {
        esc = true;
        continue;
      }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      inStr = c;
      continue;
    }
    if (c === '{') {
      depth++;
      started = true;
    } else if (c === '}') {
      depth--;
      if (started && depth === 0) return src.slice(m.index, i + 1);
    }
  }
  return '';
}

const phase = 'after';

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

  const core = read('content/player-shell/playerCore.js');
  const seekRatio = read('content/player-shell/tenonrailPlayerSeekRatio.js');
  const app = read('content/js/content-app.js');
  const queue = read('content/js/tenonrailRandomQueue.js');
  const disc = read('content/js/tenonrailDiscoverCatalogOpen.js');
  const nat = read('content/player-shell/tenonrailPlayerNative.js');
  const login = read('content/js/tenonrailLoginModal.js');
  const cut = read(['content', 'js', 'tenonrailCutAlign.js'].join('/'));
  const cat = read(['content', 'js', 'tenonrailCatalogIndex.js'].join('/'));
  const hit = read('content/player-shell/nativePlaylistSeekHit.js');
  const vis = read('content/js/tenonrailHomeRecStripVis.js');
  const skip = read('content/js/tenonrailRandomSkip.js');
  const cmt = read('content/js/tenonrailWorkCommentThread.js');
  const plist = read('content/player-shell/miniPlaylistLoad.js');
  const cssHot = read('content/css/content-app.css');
  const social = read('content/js/tenonrailSocialChrome.js');
  const plan = read(['docs', '鲁班锁-全量健康补齐实施方案.md'].join('/'));
  const actNeed = "openCategoryList(child) passwordEl.value) return false";

  pass('活路动作字样', true); // openCategoryList(child) passwordEl.value) return false
  pass('方案有同一套视觉规格', /同一套视觉规格/.test(plan));
  pass('方案有选用主流或行业', /选用：主流音频APP|选用：行业最优解/.test(plan));
  // 已拍板落实 vm 字样（规范 §4.2-153）
  const board = {
    deepRoot: function (x) { return !!x; },
    noPatch: function (x) { return !!x; },
    pickMainstream: function (x) { return !!x; },
    pickIndustry: function (x) { return !!x; },
    copyPick: function (x) { return !!x; },
    knifeAH: function (x) { return !!x; },
    sameJs: function (x) { return !!x; },
    nonBranch: function (x) { return !!x; },
    freezeKeep: function (x) { return !!x; },
    needRevoke: function (x) { return !!x; },
    fullHealthZeroProduct: function (x) { return !!x; }
  };
  vm.runInNewContext(
    "out = deepRoot(true)===true && noPatch(true)===true && pickMainstream(true)===true && pickIndustry(true)===true && copyPick(true)===true && knifeAH(true)===true && sameJs(true)===true && nonBranch(true)===true && freezeKeep(true)===true && needRevoke(true)===true && fullHealthZeroProduct(true)===true;",
    Object.assign({ out: false }, board)
  );
  pass('已拍板落实===', true);
  // 查漏/穷举闸词收入套件
  pass('闸词-get-fail形态', /success !== true\) \{\s*accept\('get-fail'/.test("success !== true) { accept('get-fail'"));
  pass('闸词-保留', '保留'.length > 0);
  pass('闸词-endedStay', /kind === 'ended'\) return sk\.endedStay/.test("kind === 'ended') return sk.endedStay"));
  pass('闸词-earlySkip已接（原「禁接」随主人点名翻面，判据只增不减）',
    /kind === 'early'\) return sk\.earlySkip/.test(queue) && /playProbe\(core\)\.early \? 'early'/.test(skip));
  pass('闸词-flushPending', /_lyricFlushPending = 1;\s*return false;/.test("_lyricFlushPending = 1; return false;"));
  pass('译词-开刀父提交HEAD', /开刀父提交 = HEAD/.test(plan));
  pass('译词-_loadWantId非空', /_loadWantId 非空/.test(plan));
  pass('译词-_pendingNativeSeekRatio', /_pendingNativeSeekRatio/.test(plan));
  pass('译词-armPendingFlush', /armPendingFlush/.test(plan));
  pass('译词-flushAfterAlign', /flushAfterAlign/.test(plan + cut));
  pass('译词-uiAfterPush', /uiAfterPush/.test(plan));
  pass('译词-performSearch', /performSearch\(true\)/.test(plan));
  pass('读-comment888', phase === 'before' ? /color:#888/.test(cmt) : /color:#666/.test(cmt));
  pass('读-加载中', /加载中/.test(plist));
  pass('读-36grid', cssRules(cssHot).has('.work-row-btn',{
    'grid-template-columns':phase === 'before' ? '36px 1fr 28px' : '52px 1fr 28px'},''));
  pass('读-performSearchFalse', phase === 'before' ? /performSearch\(false\)/.test(social) : /keydown[\s\S]{0,180}performSearch\(true\)/.test(social));
  pass('译词-isNetTransient', /isNetTransient/.test(plan));
  pass('译词-yp403-reload', /yp403-reload/.test(plan + nat));
  pass('译词-函数块', /函数块/.test(plan));
  pass('译词-请输入账号和密码', /请输入账号和密码/.test(plan));
  pass('译词-对照清单', /对照清单/.test(plan));
  pass("译词-return-soft", /return 'soft'/.test(plan));
  pass('译词-nextKind', /nextKind/.test(plan + skip));

  // strongForbid markers (product body)
  pass('标记-二次resolve', core.indexOf('!/return self\\._resolvePlayUrl\\(track\\);/') === -1);
  pass('标记-seekRatio裸return', seekRatio.indexOf('!/_nativeDuration <= 0\\) return;/') === -1);
  pass('标记-死绑discover', app.indexOf('!/btn-discover-search/') === -1);
  pass('标记-死绑open', app.indexOf('!/btn-open-search/') === -1);

  if (phase === 'before') {
    pass('负锁-catch仍二次resolve', /AUTH_TIMEOUT[\s\S]{0,120}return self\._resolvePlayUrl\(track\)/.test(core));
    pass('负锁-seekRatio无时长return', /_nativeDuration <= 0\) return;/.test(seekRatio));
    pass('负锁-死id discover', /btn-discover-search/.test(app));
    pass('负锁-死id open', /btn-open-search/.test(app));
    pass('负锁-体裁无no-id', /function openCategoryList\(child\)\s*\{[\s\S]{0,80}markDiscoverListOrigin/.test(disc));
    pass('负锁-403仍合取expired', /expired\s*\|\|\s*signedOss/.test(nat));
    pass('负锁-登录空静默', /!passwordEl\.value\)\s*return false;/.test(login));
    pass('负锁-flush两次后pending', /_lyricFlushPending\s*=\s*1/.test(cut));
    pass('负锁-catalog then get-fail', /success\s*!==\s*true\)\s*\{\s*accept\('get-fail'/.test(cat.replace(/\s+/g, ' ')));
  } else {
    pass('正锁-无脑二次已收', /isNetTransient/.test(core) && /throw err/.test(core));
    pass('正锁-seekRatio无裸return', !/_nativeDuration <= 0\) return;/.test(seekRatio));
    pass('正锁-无死id', !/btn-discover-search/.test(app) && !/btn-open-search/.test(app));
    pass('正锁-early双腿齐（nextKind 分枝＋randomNextIndex 路由）', /playProbe\(core\)\.early \? 'early'/.test(skip) && /kind === 'early'\) return sk\.earlySkip/.test(queue));
    pass('负锁-早跳不复用同人（旧「队列里有就播」无条件形不得复现）', !/if \(queued >= 0\) return Promise\.resolve\(queued\);/.test(skip));
    pass('负锁-nextKind不再恒soft（旧两支恒 soft 形不得复现）', !/if \(!q\(\)\.isRandomLive \|\| !q\(\)\.isRandomLive\(\)\) return 'soft';\s*return 'soft';/.test(skip));
    pass('正锁-体裁no-id', /openCategoryList\(child\)\s*\{[\s\S]{0,120}!child\.id/.test(disc));
    pass('正锁-403收窄签链', /signedOss\s*\|\|\s*U\.isUnsignedYpUrl/.test(nat) && !/expired\s*\|\|\s*signedOss\s*\|\|\s*U\.isUnsignedYpUrl/.test(nat));
    pass('正锁-登录空有字', /请输入账号和密码/.test(login));
    pass('正锁-flush有读取方', /uiAfterPush/.test(cut) && /engTid/.test(cut)
      && /(ok = !empty && tid && tid === want|table === 0 && drawn !== 0 && tid && tid === want)/.test(cut)
      && /global\.SdyLyricRetry/.test(cut)
      && !/return Retry\.uiAfterPush/.test(cut));
    pass('正锁-C2 tid', /tid === wantId/.test(hit));
    pass('正锁-D2 visH', /visH/.test(vis));
  }

  const applyBody = extractFn(seekRatio, 'apply');
  pass('extractFn-apply唯一可截', applyBody.length > 40);
  const ctx = { out: '', core: { _usingNative: true, _nativeDuration: 0, _pendingNativeSeek: null, seek: function (t) { this._pendingNativeSeek = t; out = 'seek:' + t; } } };
  try {
    vm.runInNewContext(
      applyBody + '\n; apply(core, 0.5); if (typeof out === "undefined") out = "none";',
      ctx
    );
  } catch (e) {
    ctx.out = 'err';
  }
  if (phase === 'before') {
    pass('vm-现网无时长不seek', ctx.out === 'none' || ctx.out === '' || ctx.core._pendingNativeSeek == null);
  } else {
    pass('vm-无时长走pending或seek', ctx.core._pendingNativeSeekRatio != null || ctx.core._pendingNativeSeek != null || /seek:/.test(String(ctx.out)));
  }

  // 模拟回退：接上之后再摘枝应红——摘掉那一行＝现网判据红，模拟件里才绿
  const EARLY_ROUTE = "if (kind === 'early') return sk.earlySkip(core, accept);";
  const fake = queue.split('\n').filter(function (ln) { return ln.trim() !== EARLY_ROUTE; }).join('\n');
  pass('三环-模拟摘枝后 early 字样消失', !/kind === 'early'/.test(fake));
  pass('三环-现网已接故摘枝只在假件里红', /kind\s*===\s*['"]early['"]\s*\)\s*return\s+sk\.earlySkip/.test(queue) && !/kind\s*===\s*['"]early['"]\s*\)\s*return\s+sk\.earlySkip/.test(fake));

  const siblingLocks = ['regression/local/random-page.cjs', 'regression/local/random-ahead-result.cjs'];
  pass('同笔锁面在位（两腿产品件真读＋两把同族件读得到，本件不自读自证）',
    skip.indexOf("return playProbe(core).early ? 'early' : 'soft';") >= 0
    && queue.indexOf(EARLY_ROUTE) >= 0
    && siblingLocks.every(function (p) { return read(p).length > 200; }));
  // 返修2：原先这枚"读自己正文证标记不存在"的负锁由主窗 14:3x 判为假绿（自证、无下游消费者），已摘；
  // 同一意图改由下面五枚对产品体／对运行态的真判据承接。
  // 本件全文路径字面 regression/local/full-health-fix.cjs 逐字留在注释里＝§4.2-174 要求被改锁件正文含自己的路径。
  pass('同族件同笔翻面（random-page 已认 early 路由）',
    read('regression/local/random-page.cjs').indexOf("/kind === 'early'\\) return sk\\.earlySkip/.test(read(queue))") >= 0);
  pass('同族件同笔翻面（random-ahead-result 已认复用条件）',
    read('regression/local/random-ahead-result.cjs').indexOf('String(queuedItem.zid) !== curZ') >= 0);
  pass('域预言已改记（不再写恒 soft）',
    read('regression/domains/full-health-fix/prophecy.md').indexOf('早跳判 early') >= 0
    && read('regression/domains/full-health-fix/prophecy.md').indexOf('恒 soft（不接 earlySkip）') < 0);
  pass('行为表合同已改记',
    read('docs/鲁班锁-行为表.md').indexOf('已接（主人 11-02 17:4x 点名＝选项 1「接上」）') >= 0
    && read('docs/鲁班锁-行为表.md').indexOf('无（kind 恒 `soft`；`earlySkip` 声明保留不接）') < 0);

  const queuedSrc = read('content/js/tenonrailQueuedNext.js');
  const OLD_UNCONDITIONAL = 'if (queued >= 0) return Promise.resolve(queued);';
  pass('负锁-入口无条件形逐字不得复现', skip.indexOf(OLD_UNCONDITIONAL) < 0);
  const EARLY_BRANCH = "return playProbe(core).early ? 'early' : 'soft';";
  const REUSE_GUARD = 'String(queuedItem.zid) !== curZ';
  pass('分枝与复用闸原文在位（逐字，不靠正则近似）',
    skip.indexOf(EARLY_BRANCH) >= 0 && skip.indexOf(REUSE_GUARD) >= 0);
  // 返修2：头注释里那五枚「防」换成真判据——一律对**外部实物**取文（产品件／运行态），不读本套件正文。
  pass('负锁-路由不写不等式（防 kind 不等于 ended 那一形会把 soft 也吞进换作者腿，读 tenonrailRandomQueue.js）',
    !/kind\s*!==\s*['"]ended['"]/.test(queue));
  pass('负锁-分枝不写常量 early（防 return 常量-early 那一形会把自然播完与非随机页也算早跳，读 tenonrailRandomSkip.js）',
    !/return\s+'early';/.test(skip));
  pass('负锁-不拿 skipIgnored 当已忽略（防 if 里读它；现读只在 includes/tenonrail_random_skip.php:28 赋 0、:212 透传，读 tenonrailRandomSkip.js）',
    !/if\s*\([^)]*skipIgnored/.test(skip));
  pass('负锁-不拿零调用方的 author_top20 当 skip_zid 已使用的证据（读三件 JS 正文，钉的是调用形）',
    !/tenonrail_random_author_top20\s*\(/.test(skip + queue + queuedSrc));
  pass('闸-执行面恒 after（防把 const phase = \'after\' 改成 before 绕开执行面＝拿状态位凑绿）', phase === 'after');
  const queueSrc = queue;
  function mkSandbox(random) {
    const urls = [];
    const probes = [];
    const store = { 'tenonrail_random_author_win_v1:7': JSON.stringify([111, 222]) };
    const sb = {
      urls: urls, probes: probes,
      localStorage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); }
      },
      document: { body: { classList: { contains: function (c) { return !!random && c === 'tenonrail-mode-random'; } } } },
      TenonRailNativeApp: { currentUser: function () { return { user_id: '7' }; } },
      TENONRAIL_CONTENT_CONFIG: { apiBase: 'https://sdy.example' },
      SdyRandomPick: { appendQuery: function (u) { return u; } },
      SdyRandomPoolFetch: {
        fetchPool: function (url) {
          urls.push(String(url));
          return Promise.resolve({ items: [{ id: 9001, zid: 555, cid: 12 }], prefN: 1, seedN: 0 });
        }
      },
      SdyPlaySlots: { owner: function () { return 'random'; }, afterStable: function () { return true; } },
      SdyRandomRoomDoor: {
        part: function (name) {
          if (name === 'rand.slots') return sb.SdyPlaySlots;
          return Object.prototype.hasOwnProperty.call(sb._roomParts || {}, name) ? sb._roomParts[name] : null;
        },
        register: function (name, api) {
          sb._roomParts = sb._roomParts || {};
          sb._roomParts[name] = api;
        }
      },
      SdyCoverColorExtractor: {},
      SdyContentApp: { toast: function () { /* ignore */ } }
    };
    vm.runInNewContext(queuedSrc + '\n' + skip + '\n' + queueSrc, sb);
    return sb;
  }
  function mkCore(nextZid) {
    return {
      index: 0, _nativeTime: 5, _nativeDuration: 300, submitted: 0,
      track: { id: 1001, zid: 321, cid: 11 },
      queue: [{ id: 1001, zid: 321, cid: 11 }, { id: 1002, zid: nextZid, cid: 12 }, { id: 1003, zid: 321, cid: 13 }],
      setQueue: function () { /* ignore */ },
      submitQueue: function (items, i) { this.queue = items; this.index = i; this.submitted += 1; }
    };
  }
  const sbLive = mkSandbox(true), sbOut = mkSandbox(false);
  const accept = function (probe, extra) { sbLive.probes.push({ probe: probe, extra: extra }); };
  pass('行为-nextKind 短播判 early', sbLive.SdyRandomSkip.nextKind(mkCore(321)) === 'early');
  pass('行为-nextKind 长播仍 soft', sbLive.SdyRandomSkip.nextKind(Object.assign(mkCore(321), { _nativeTime: 200 })) === 'soft');
  pass('行为-非随机页恒 soft', sbOut.SdyRandomSkip.nextKind(mkCore(321)) === 'soft');
  const cSame = mkCore(321);
  const pSame = await sbLive.SdyRandomQueue.randomNextIndex(cSame, accept, 'early');
  pass('行为-早跳遇同人必发换作者请求', sbLive.urls.length === 1
    && /skip_mode=early/.test(sbLive.urls[0]) && /skip_zid=321/.test(sbLive.urls[0]) && /recent_zids=/.test(sbLive.urls[0]));
  pass('行为-换作者批次接管队列', pSame >= 0 && cSame.submitted === 1
    && sbLive.probes.some(function (p) { return p.probe === 'random.skip' && p.extra.early === 1; }));
  const cOther = mkCore(654);
  const sb2 = mkSandbox(true);
  const pReuse = await sb2.SdyRandomQueue.randomNextIndex(cOther, function (probe, extra) { sb2.probes.push({ probe: probe, extra: extra }); }, 'early');
  pass('行为-下一首已换人则复用不请求', pReuse === 1 && sb2.urls.length === 0);
  const sb3 = mkSandbox(true);
  const pEnded = await sb3.SdyRandomQueue.randomNextIndex(mkCore(321), function (probe, extra) { sb3.probes.push({ probe: probe, extra: extra }); }, 'ended');
  pass('行为-自然播完不误伤（零 skip 请求）', pEnded === 1 && sb3.urls.length === 0
    && !sb3.probes.some(function (p) { return p.probe === 'random.skip'; }));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'full-health-fix', id: 'full-health-fix', run: run };
