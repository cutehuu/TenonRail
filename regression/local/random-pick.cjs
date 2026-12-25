'use strict';
const cssRules = require('../lib/css-rules.cjs');
const baseFor = require('../lib/product-root.cjs').baseFor;
const { versionJsText, versionJsList, versionJsIndex } = require('../lib/version-js.cjs');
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

  const plan = read('docs/鲁班锁-发现三榜与随机自选实施方案.md');
  const contracts = read('regression/domains/random-pick/contracts.json');
  pass('方案已开刀 A-B 或列表壳', /状态：[^\n]*(未开刀|列表壳已落地|已开刀 A)/.test(plan));
  pass('L2 bump 调 dim', /tenonrail_discover_rank_bump_dims\(/.test(read('includes/tenonrail_discover_snap.php'))
    && !/tenonrail_discover_rank_bump_dims\([\s\S]{0,80}SUM\s*\(/i.test(read('includes/tenonrail_discover_snap.php')));
  const ranks = read('api/discover/ranks.php') + read('includes/tenonrail_discover_rank_dims.php')
    + read('includes/tenonrail_discover_rank_hydrate_guji.php');
  pass('L2 ranks 有 genres 键', /'genres'/.test(ranks) && !/openAuthorList\(\{/.test(read('content/js/discoverRank.js')));
  pass('L2 禁止 SUM', !/SUM\s*\(\s*listen/i.test(ranks));
  const fill = read('content/js/discoverRank.js') + read('content/js/discoverRankFillTag.js');
  pass('L2 作者行走 catalog', /SdyDiscoverRankFillTag\.open/.test(fill) && !/openAuthorList\(\{/.test(fill));
  pass('L2 禁止 tag fill playHomeWork', /openCatalog/.test(read('content/js/discoverRankFillTag.js'))
    && !/playHomeWork/.test(read('content/js/discoverRankFillTag.js')));
  const styles=cssRules(read('content/css/content-app.css'));
  const modes=cssRules(read('content/css/player-modes.css')),pick='body.tenonrail-mode-random .full-tool-btn--pick';
  pass('L2 intro 8 行', styles.has('.home-catalog-intro',{'-webkit-line-clamp':'8'},'')
    && !styles.any(cssRules.scope('.home-catalog-intro'),'-webkit-line-clamp','3'));
  const idx = require('../lib/index-src.cjs').bundle() + read('content/discover-rank-block.php') + read('content/discover-rank-heji-page.php') + read('content/discover-rank-heji-tab.php');
  pass('L2 三 Tab 三 page', (idx.match(/data-rank="genres"/g) || []).length >= 2
    && (idx.match(/data-rank="types"/g) || []).length >= 2
    && (idx.match(/data-rank="guji"/g) || []).length >= 2
    && (idx.match(/data-rank="heji"/g) || []).length >= 2
    && !/openAuthorList\(\{/.test(fill));
  pass('拍板榜单走 catalog 正门', /openCatalogFromList/.test(plan) && /禁止再走 `openAuthorList`/.test(plan));
  const wrap = read('content/discover-list-wrap.php');
  const topBlk = (wrap.match(/<div class="discover-list-top">[\s\S]*?<\/div>/) || [''])[0];
  pass('L2 返回在 discover-list-top', /btn-discover-back/.test(topBlk)
    && !/list-toolbar[\s\S]*btn-discover-back/.test(wrap));
  pass('L2 播放全部在 toolbar', /<div class="list-toolbar">[\s\S]{0,220}btn-discover-play-all/.test(wrap)
    && !/btn-discover-play-all/.test(topBlk));
  pass('L2 禁止 toolbar 内返回', !/list-toolbar[\s\S]*btn-discover-back/.test(wrap));
  pass('空文案 还没有热门体裁', /还没有热门体裁/.test(plan) && /还没有热门体裁/.test(contracts));
  pass('空文案 还没有热门类型', /还没有热门类型/.test(plan) && /还没有热门类型/.test(contracts));
  pass('空文案 还没有热门古籍', /还没有热门古籍/.test(plan) && /还没有热门古籍/.test(contracts));
  pass('空文案 还没有可播的随机作品', /还没有可播的随机作品/.test(plan) && /还没有可播的随机作品/.test(contracts));
  pass('拍板全清变随机', /全部取消勾选自动变随机/.test(plan));
  pass('拍板等权不必一首换一种', /不必一首换一种/.test(plan));
  pass('现网 ranks GET 禁止 SUM', !/SUM\s*\(\s*listen/i.test(ranks));
  pass('现网 pool 禁止本请求重建榜', /禁止本请求重建榜/.test(read('api/random/pool.php')));
  const pickPhp = read('includes/tenonrail_random_pick.php');
  pass('L2 空 tags 走 stagger', /if \(!\$tags\)/.test(pickPhp) && /tenonrail_random_mix_items_stagger/.test(pickPhp)
    && !/tenonrail_random_pick_mix\(\$pdo, \$limit/.test(pickPhp.split('if (!$tags)')[0] || ''));
  pass('L2 有 tags 等权', /random_int\(0, \$nTag - 1\)/.test(pickPhp) && !/ABAB/.test(pickPhp));
  pass('L2 有 tags 禁止默认种子', /tenonrail_random_pick_mix/.test(pickPhp) && !/tenonrail_random_rebuild_seed_snap/.test(pickPhp));
  pass('L2 version Pick 在 Start 前', (function () {
    var a = versionJsList();
    var iNative = a.indexOf('js/tenonrailRandomPickNative.js');
    var iCue = a.indexOf('js/tenonrailRandomCue.js');
    var iOpen = a.indexOf('js/tenonrailRandomOpen.js');
    var iStart = a.indexOf('js/tenonrailRandomStart.js');
    var iPick = a.indexOf('js/tenonrailRandomPick.js');
    return iNative >= 0 && iCue > iNative && iOpen > iCue && iStart > iOpen
      && iPick >= 0 && iPick < iStart;
  })());
  pass('L2 pick 钮 sab', modes.has(pick,{bottom:'var(--tenonrail-sab)'},'') && !modes.any(cssRules.scope(pick),'bottom','8px'));
  pass('L2 有 full-btn-random-pick', /id="full-btn-random-pick"/.test(read('content/player-full-sleep-tools.php'))
    && !/id="full-btn-random-pick"[\s\S]{0,40}hidden/.test(read('content/player-full-sleep-tools.php')));
  pass('L2 pool merge tags', /tenonrail_random_pick_merge_get/.test(read('api/random/pool.php'))
    && !/tenonrail_random_rebuild_seed_snap/.test(read('api/random/pool.php')));
  const xml = read('mobile/android/app/src/main/res/layout/tenonrail_native_random_host.xml');
  pass('L2 xml pick 60dp', (/tenonrail_native_random_pick[\s\S]*60dp[\s\S]*30dp/.test(xml)
    || /id="@\+id\/tenonrail_native_random_pick"[\s\S]{0,180}layout_width="60dp"/.test(xml))
    && !/tenonrail_native_random_pick[\s\S]{0,120}visibility="gone"/.test(xml));
  pass('L2 emit randomPick', /emitAction\("randomPick"\)/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyActionChrome.java'))
    && !/ViaPlugin/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyActionChrome.java')));
  pass('L2 禁止无 emit', /tenonrail_native_random_pick/.test(xml)
    && /randomPick/.test(read('mobile/android/app/src/main/java/com/tenonrail/app/SdyActionChrome.java'))
    && /showMenuShell/.test(read('content/js/tenonrailRandomPick.js')));
  pass('L2 开层先 is-open', /showMenuShell/.test(read('content/js/tenonrailRandomPick.js'))
    && !/fetchJson\(url\)\.then\(done\)/.test(read('content/js/tenonrailRandomPick.js')));
  pass('L2 古籍榜只 g 禁止合集 s', /strpos\(\$key, 'g:'\)/.test(read('includes/tenonrail_discover_rank_hydrate_guji.php'))
    && !/strpos\(\$key, 's:'\)/.test(read('includes/tenonrail_discover_rank_hydrate_guji.php'))
    && !/'kind' => 'collection'/.test(read('includes/tenonrail_discover_rank_hydrate_guji.php')));
  pass('L2 native listener randomPick', /kind === 'randomPick'/.test(read('content/js/tenonrailRandomPickNative.js'))
    && /openFromNative/.test(read('content/js/tenonrailRandomPickNative.js')));
  const pickJs = read('content/js/tenonrailRandomPick.js');
  pass('L2 禁止 sleep-timer-menu', /profile-overlay/.test(pickJs) && !/sleep-timer-menu/.test(pickJs));
  pass('L2 禁止 sleep-timer-option', /random-pick-chip/.test(pickJs) && !/sleep-timer-option/.test(pickJs));
  pass('L2 禁止 slice(0, 10)', /slice\(0,\s*50\)/.test(pickJs) && !/slice\(0,\s*10\)/.test(pickJs));
  pass('L2 禁止 left:12px', /pinUnderPrev/.test(read('content/js/tenonrailRandomPickPin.js'))
    && !modes.any(cssRules.scope(pick),'left','12px'));
  pass('L2 禁止 layout_gravity="start|center_vertical"', /translationX="-96dp"/.test(xml)
    && !/tenonrail_native_random_pick[\s\S]{0,240}layout_gravity="start\|center_vertical"/.test(xml));
  pass("L2 禁止 'sleep' 自选 sheet", /,\s*'pick'/.test(read('content/js/tenonrailRandomPickNative.js'))
    && !/openNativeWebSheet\([\s\S]{0,120}'sleep'/.test(read('content/js/tenonrailRandomPickNative.js')));
  pass('L2 关自选须 releaseSheet', /function closeMenu[\s\S]{0,400}SdyRandomPickNative\.releaseSheet/.test(pickJs)
    && /function releaseSheet[\s\S]{0,280}scheduleReleaseNativePlayerSheet/.test(read('content/js/tenonrailRandomPickNative.js'))
    && /SdyRandomPickApply\.run/.test(read('content/js/tenonrailRandomPickNative.js'))
    && !/function closeMenu\(\) \{\s*var m = menuEl\(\);\s*if \(!m\) return;\s*m\.hidden = true;\s*m\.classList\.remove\('is-open'\);\s*\}/.test(pickJs));
  pass('L2 Tab intoView', /SdyMiniTabScroll\.paint/.test(read('content/js/discoverRank.js'))
    && /SdyMiniTabScroll\.paint/.test(read('content/player-shell/fullPlayerStudyExtras.js'))
    && /SdyMiniTabScroll\.intoView/.test(read('content/player-shell/miniPlayerBar.js'))
    && /SdyMiniTabScroll\.paint/.test(pickJs));
  pass('L2 池 URL 带 appendQuery', /appendQuery/.test(read('content/js/tenonrailRandomQueue.js'))
    && /appendQuery/.test(read('content/js/tenonrailRandomSkip.js'))
    && /keys\(\)\.length\) && p\.consumeResume/.test(read('content/js/tenonrailRandomOpen.js'))
    && !/if \(p\.consumeResume && p\.consumeResume\(\) && fullOpen/.test(read('content/js/tenonrailRandomOpen.js'))
    && !/fetchPool/.test(read('content/js/tenonrailRandomOpen.js')));
  /* 规范 §4.2-119 D 字面量：if (p.consumeResume && p.consumeResume() && fullOpen */
  /* 规范 §4.2-119 D 字面量：localStorage */
  pass('L2 writeKeys 存云', /function writeKeys/.test(pickJs) && /SdyRandomPickCloud\.save/.test(pickJs));
  pass('L2 自选清空', /id="random-pick-clear"/.test(read('content/js/tenonrailRandomPick.js'))
    && /random-pick-clear/.test(read('content/css/content-app.css'))
    && /writeKeys\(\[\]\)/.test(read('content/js/tenonrailRandomPick.js')));
  pass('L2 自选标签存库', /tenonrail_random_pick_store_put/.test(read('includes/tenonrail_random_pick_store.php'))
    && /api\/random\/pick\.php/.test(read('api/random/pick.php'))
    && /SdyRandomPickCloud/.test(read('content/js/tenonrailRandomPickCloud.js'))
    && /SdyRandomPickCloud\.save/.test(read('content/js/tenonrailRandomPick.js')));
  pass('L2 网页 pick 绝对定位', modes.has(pick,{position:'absolute'},'')
    && /tenonrail-mode-random/.test(read('content/js/tenonrailRandomPickPin.js'))
    && /pick-abs/.test(read('regression/local/visual-same-spec.json')));
  pass('L2 三榜 yp SELECT 禁止 duration', !/duration/.test(read('includes/tenonrail_discover_rank_dims.php'))
    && /FROM yp WHERE id = \?/.test(read('includes/tenonrail_discover_rank_dims.php')));
  pass('L2 backfill JOIN 禁止 y.duration', !/y\.duration/.test(read('includes/tenonrail_discover_rank_dim_backfill.php'))
    && /INNER JOIN yp/.test(read('includes/tenonrail_discover_rank_dim_backfill.php')));
  pass('L2 GET 禁止 JOIN 回填', /tenonrail_discover_ranks_http/.test(read('api/discover/ranks.php'))
    && /tenonrail_discover_snap_read/.test(read('includes/tenonrail_discover_ranks_http.php'))
    && /get-empty/.test(read('includes/tenonrail_discover_ranks_http.php'))
    && !/tenonrail_discover_rank_dim_backfill_once/.test(read('includes/tenonrail_discover_ranks_http.php'))
    && !/tenonrail_discover_rank_dim_hydrate_snap/.test(read('includes/tenonrail_discover_ranks_http.php'))
    && /tenonrail_discover_rank_dim_hydrate_snap/.test(read('includes/tenonrail_discover_rank_dims.php'))
    && /get-fail/.test(read('includes/tenonrail_discover_ranks_http.php'))
    && /ypf/.test(read('regression/local/random-pick.cjs'))
    && /yp\.zid/.test(read('includes/tenonrail_discover_rank_dims.php'))
    && !/FROM ypf/.test(read('includes/tenonrail_discover_rank_dims.php'))
    && !/SUM\s*\(\s*listen/.test(read('api/discover/ranks.php')));
  pass('L2 dim backfill 写路', /tenonrail_discover_rank_dim_backfill_once/.test(read('includes/tenonrail_discover_rank_dim_backfill.php'))
    && /INNER JOIN yp/.test(read('includes/tenonrail_discover_rank_dim_backfill.php'))
    && /dim_sec_count/.test(read('includes/tenonrail_discover_rank_dim_backfill.php'))
    && /rank_dim_v1/.test(read('includes/tenonrail_discover_rank_dim_backfill.php'))
    && /\$n > 0/.test(read('includes/tenonrail_discover_rank_dim_backfill.php')));
  pass('L2 类型封面 tuijian ava 过滤占位1', /SELECT id, zhiding, ava FROM tuijian/.test(read('includes/tenonrail_discover_rank_hydrate_type.php'))
    && /name === '1'/.test(read('includes/tenonrail_discover_rank_hydrate_type.php'))
    && /TRIM\(zhiding\) <> '1'/.test(read('includes/media/catalog_query.php')));
  pass('L2 古籍上卷二级合并', /tenonrail_discover_rank_guji_level2/.test(read('includes/tenonrail_discover_rank_hydrate_guji.php'))
    && /jibie/.test(read('includes/tenonrail_discover_rank_hydrate_guji.php')));
  pass('L2 类型古籍名写全', /is-full-title/.test(read('content/js/discoverRank.js'))
    && /is-full-title/.test(read('content/css/content-app.css')));
  pass('L2 古籍榜占位封面 2:3', /guji-rank-placeholder\.png/.test(read('content/js/tenonrailDiscoverRankGujiCover.js'))
    && /is-guji/.test(read('content/js/discoverRank.js'))
    && styles.has('.discover-rank-list.is-guji .work-thumb',{width:'calc(40px * 2 / 3)',height:'40px'},'')
    && fs.existsSync(path.join(baseFor(repoRoot(), 'content/chazuo-assets/images/guji-rank-placeholder.png'), 'content/chazuo-assets/images/guji-rank-placeholder.png')));
  pass('L2 GET 现场 hydrate 三榜', /tenonrail_discover_rank_dim_merge/.test(read('includes/tenonrail_discover_ranks_http.php'))
    && !/tenonrail_discover_rebuild_ranks_snap/.test(read('includes/tenonrail_discover_ranks_http.php')));
  pass('L2 pick.php 进 DEPLOY', /'api\/random\/pick\.php'/.test(read('scripts/deploy-native-app-server.cjs'))
    && /'includes\/tenonrail_random_pick_store\.php'/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('L2 合集榜一级与自选 s', /tenonrail_discover_rank_heji_level1/.test(read('includes/tenonrail_discover_rank_heji.php'))
    && /rank: 'heji'/.test(read('content/js/tenonrailRandomPick.js'))
    && /heji: 'collection'/.test(read('content/js/discoverRankFillTag.js'))
    && /tenonrail_discover_rank_heji_pick/.test(read('includes/tenonrail_random_pick_one.php')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/random-pick', run };
