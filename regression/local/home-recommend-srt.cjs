'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;

  function read(rel) {
    const abs = path.join(baseFor(root, rel || ''), rel);
    if (!fs.existsSync(abs)) {
      ok = false;
      lines.push('[FAIL] missing ' + rel);
      return '';
    }
    return fs.readFileSync(abs, 'utf8');
  }

  const query = read('includes/media/works_query.php');
  if (query) {
    if (!/function tenonrailWorkHasSrtSqlCondition/.test(query) || !/TRIM\(y\.srt\)/.test(query)) {
      ok = false;
      lines.push('[FAIL] works_query must define SRT SQL for home recommend');
    } else {
      lines.push('[OK] works_query has SRT condition');
    }
    if (!/function tenonrailFetchHomeSlideshow/.test(query) || !/function tenonrailFetchHomeRecommendWorks/.test(query)) {
      ok = false;
      lines.push('[FAIL] works_query must fetch home slideshow + recommend with SRT');
    } else {
      lines.push('[OK] home slideshow + recommend fetchers exist');
    }
  }

  const pref = read('includes/tenonrail_user_listen_pref.php');
  if (pref) {
    if (!/function tenonrailBuildHomeRecommend/.test(pref) || !/CRC32/.test(pref) || /ORDER BY RAND\s*\(/.test(pref)) {
      ok = false;
      lines.push('[FAIL] listen pref recommend must use CRC32 and tenonrailBuildHomeRecommend');
    } else {
      lines.push('[OK] personalized recommend builder (CRC32, no RAND)');
    }
  }

  const worksApi = read('api/content/works.php');
  if (worksApi) {
    if (!/recommend=1/.test(worksApi) && !/\$isRecommend/.test(worksApi)) {
      ok = false;
      lines.push('[FAIL] works.php must expose recommend mode');
    } else {
      lines.push('[OK] works.php recommend mode');
    }
  }

  const index = require('../lib/index-src.cjs').bundle();
  if (index) {
    if (!/id="home-slideshow"/.test(index)) {
      ok = false;
      lines.push('[FAIL] homepage must have slideshow container');
    } else {
      lines.push('[OK] homepage slideshow markup');
    }
    if (/id="home-banner"/.test(index)) {
      ok = false;
      lines.push('[FAIL] homepage should not keep the old daily banner');
    } else {
      lines.push('[OK] old daily banner removed');
    }
    if (!/data-home-page="recommend"[\s\S]{0,280}data-home-page="video"/.test(index)) {
      ok = false;
      lines.push('[FAIL] video tab must sit after recommend');
    } else {
      lines.push('[OK] video tab after recommend');
    }
    if (!/\$isLoggedIn \? '' : ' hidden'/.test(index) || !/data-home-page="video"/.test(index)) {
      ok = false;
      lines.push('[FAIL] video tab visibility must follow \$isLoggedIn');
    } else {
      lines.push('[OK] video tab gated by login');
    }
    if (!/id="search-category-nav"/.test(index) || !/data-category="genre"/.test(index) || !/id="search-duration"/.test(index)) {
      ok = false;
      lines.push('[FAIL] search page must have category tabs and duration filters');
    } else {
      lines.push('[OK] search page has tea-house category + duration chrome');
    }
    if (/id="search-works-list"/.test(index)) {
      ok = false;
      lines.push('[FAIL] search results should not use cover work-row list');
    } else {
      lines.push('[OK] search results use grouped text hits');
    }
  }

  const shell = require('../lib/home-shell-src.cjs').bundle();
  if (shell) {
    try {
      new Function(shell);
      lines.push('[OK] homeShell.js parses');
    } catch (err) {
      ok = false;
      lines.push('[FAIL] homeShell.js syntax: ' + err.message);
    }
    if (!/works\.php\?recommend=1/.test(read('content/js/tenonrailHomeRecommend.js'))) {
      ok = false;
      lines.push('[FAIL] homeShell must load recommend=1 works');
    } else {
      lines.push('[OK] homeShell loads chazuo-style recommend API');
    }
    if (!/syncVideoTabPages\(\);\s*global\.SdyHomeTabs\.restoreHomeCat\(\)/.test(shell)) {
      ok = false;
      lines.push('[FAIL] homeShell must sync video PAGE_IDS before restoreHomeCat so refresh stays on video');
    } else {
      lines.push('[OK] video tab restored after PAGE_IDS includes video');
    }
    if (!/'video'/.test(shell) || !/get-videos\.php/.test(shell + read('content/js/tenonrailHomeVideo.js'))) {
      ok = false;
      lines.push('[FAIL] homeShell must load get-videos.php for the video tab');
    } else {
      lines.push('[OK] video tab loads get-videos.php');
    }
    const idxPhp = require('../lib/index-src.cjs').bundle();
    if (idxPhp && (!/tenonrail-home-cat-hold/.test(idxPhp) || !/--tenonrail-home-cat-x/.test(idxPhp) || !/data-tenonrail-home-cat/.test(idxPhp))) {
      ok = false;
      lines.push('[FAIL] index.php must first-paint any restored home cat, not only video');
    } else if (idxPhp) {
      lines.push('[OK] home cat first paint uses hold + translate for any tab');
    }
    if (!/home-work-image/.test(shell) || !/home-work-content/.test(shell) || /home-work-body/.test(shell)) {
      ok = false;
      lines.push('[FAIL] homeShell work card must match 乙项目 work-item-recommend structure');
    } else {
      lines.push('[OK] home work card matches 乙项目 recommend item');
    }
    if (!/function renderDynastyGroups/.test(shell) || !/home-dynasty-group/.test(shell) || !/function scrollDynastyTitleToTop/.test(shell)) {
      ok = false;
      lines.push('[FAIL] genre/author/collection/ancient must use tea-house dynasty directory and pin title to top');
    } else {
      lines.push('[OK] catalog pages use tea-house dynasty directory');
    }
    if (/load_genres\.php|load_authors\.php|load_collections\.php|load_ancients\.php|load_types\.php/.test(shell)) {
      ok = false;
      lines.push('[FAIL] directory tabs must not call slow tea-house load_*.php APIs');
    } else {
      lines.push('[OK] directory tabs no longer hit tea-house load_*.php');
    }
    if (!/function prefetchDirectories/.test(shell) || !/catalogUrl\(kind\)/.test(shell)) {
      ok = false;
      lines.push('[FAIL] directories must prefetch from local catalog.php');
    } else {
      lines.push('[OK] directories prefetch local catalog.php');
    }
    if (!/function sortByNameLen/.test(shell) || !/function fillTypeChips/.test(shell) || !/openCatalog: function \(kind, id\) \{ return global\.SdyHomeCatalog\.openCatalogFromList/.test(shell)) {
      ok = false;
      lines.push('[FAIL] type chips must sort by name length and export openCatalog');
    } else {
      lines.push('[OK] type page sorts by character count');
    }
    if (/\/feed\.php/.test(shell)) {
      ok = false;
      lines.push('[FAIL] home recommend should not use feed.php daily/hot as the homepage');
    } else {
      lines.push('[OK] homepage no longer driven by feed.php');
    }
  }

  const appJs = read('content/js/content-app.js');
  if (appJs) {
    try {
      new Function(appJs);
      lines.push('[OK] content-app.js parses');
    } catch (err) {
      ok = false;
      lines.push('[FAIL] content-app.js syntax: ' + err.message);
    }
    if (!/function renderSearchGroups/.test(appJs + read('content/js/searchPage.js')) || !/SEARCH_CATS/.test(appJs) || !/openSearchCatalog/.test(appJs + read('content/js/searchPage.js'))) {
      ok = false;
      lines.push('[FAIL] content-app search must render grouped tea-house results');
    } else {
      lines.push('[OK] content-app renders grouped search results');
    }
  }

  const css = read('content/css/content-app.css');
  if (css) {
    if (!cssRules(css).has('.home-browse-grid.home-dir-root.home-dir-root--flat',{'flex-direction':'row'},'')) {
      ok = false;
      lines.push('[FAIL] type chips must wrap in a row, not one per line');
    } else {
      lines.push('[OK] type chips wrap horizontally');
    }
  }

  const searchApi = read('api/content/search.php');
  if (searchApi) {
    if (!/tenonrailSearchCatalogGroups/.test(searchApi) || !/'genre'/.test(searchApi) || !/'tingdan'/.test(searchApi)) {
      ok = false;
      lines.push('[FAIL] search.php must return grouped catalog hits');
    } else {
      lines.push('[OK] search API returns grouped results');
    }
  }

  const catalog = read('includes/media/catalog_query.php');
  if (catalog) {
    if (!/FROM tuijian[\s\S]*ORDER BY id ASC/.test(catalog) || !/function tenonrailSearchCatalogGroups/.test(catalog) || !/function tenonrailCatalogListDirectory/.test(catalog)) {
      ok = false;
      lines.push('[FAIL] types list ORDER BY id; catalog search + directory helpers required');
    } else {
      lines.push('[OK] types ORDER BY id; catalog search + directory helpers present');
    }
  }

  const worksQuery = read('includes/media/works_query.php');
  if (worksQuery) {
    if (!/function tenonrailWorkDurationRangeSql/.test(worksQuery) || !/CHAR_LENGTH\(y\.zongmc\) ASC/.test(worksQuery)) {
      ok = false;
      lines.push('[FAIL] work search must rank by length and support duration ranges');
    } else {
      lines.push('[OK] work search duration + length rank');
    }
  }

  const vidPlay = read('api/get-video.php');
  if (vidPlay) {
    if (!/video_proxy\.php/.test(vidPlay) || !/VIDEO_QUOTA/.test(vidPlay) || /LOGIN_REQUIRED/.test(vidPlay) || !/next_id/.test(vidPlay)) {
      ok = false;
      lines.push('[FAIL] get-video.php must sign proxy URL, video quota, neighbors, and allow guest');
    } else {
      lines.push('[OK] get-video.php proxy + guest + quota');
    }
  }
  const vidJava = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyVideoPlugin.java');
  const vidEng = read('mobile/android/app/src/main/java/com/tenonrail/app/SdyNativeVideoEngine.java');
    if (vidJava) {
    if (!/TenonRailVideo/.test(vidJava) || !/pauseAudioEngine/.test(vidJava) || !/urlAllowed/.test(vidJava) || !/takePreload/.test(vidJava) || !/\bpreload\(/.test(vidJava) || !/notifyListeners\("progress"/.test(vidJava) || !/paintWebChrome/.test(vidJava)) {
      ok = false;
      lines.push('[FAIL] TenonRailVideo must pause audio, gate urls, preload, and push progress');
    } else {
      lines.push('[OK] native video plugin pauses audio + url gate + preload + progress push');
    }
  }
  if (vidEng && (!/video_proxy\.php/.test(vidEng) || !/standby/.test(vidEng) || !/VIDEO_SCALING_MODE_SCALE_TO_FIT/.test(vidEng))) {
    ok = false;
    lines.push('[FAIL] native video URL allowlist + standby player + fit scaling required');
  }
  const deployList = read('scripts/deploy-native-app-server.cjs');
  if (deployList) {
    if (!/api\/get-videos\.php/.test(deployList) || !/api\/get-video\.php/.test(deployList) || !/api\/video_proxy\.php/.test(deployList) || !/api\/work-like\.php/.test(deployList) || !/tenonrail-work-likes\.php/.test(deployList) || !/api\/library\/comments\.php/.test(deployList)) {
      ok = false;
      lines.push('[FAIL] video PHP must be in DEPLOY_FILES');
    } else {
      lines.push('[OK] video PHP in deploy whitelist');
    }
  }
  const homeCss = read('content/css/content-app.css');
  if (homeCss) {
    const grid = homeCss.match(/\.home-work-grid\s*\{[^}]+\}/);
    if (!grid || !/display:\s*grid/.test(grid[0]) || !/repeat\(2,\s*1fr\)/.test(grid[0])) {
      ok = false;
      lines.push('[FAIL] .home-work-grid must match 乙项目 .work-grid 2 x 1fr');
    } else {
      lines.push('[OK] home-work-grid 2-col');
    }
    if (!/home-video-waterfall/.test(homeCss) || !/home-video-col/.test(homeCss) || !/is-land \.home-video-cover/.test(homeCss)) {
      ok = false;
      lines.push('[FAIL] video feed must be two-column waterfall with landscape cover ratio');
    } else {
      lines.push('[OK] video feed waterfall + land cover ratio');
    }
    const styles=cssRules(homeCss);
    if (!styles.has('.home-work-item',{height:'180px',padding:'5px',margin:'3px'},'')
        || !styles.has('.home-category-item',{padding:'8px 2px'},'') || !styles.has('.home-work-image')) {
      ok = false;
      lines.push('[FAIL] home cards/category must match 乙项目 work-item-recommend + category-item');
    } else {
      lines.push('[OK] home cards from 乙项目 recommend');
    }
  }
  const vpx = read('api/video_proxy.php');
  if (vpx) {
    if (!/audioAccessSanitizeHttpRange/.test(vpx) || !/audioAccessTokenQuotaBlocked/.test(vpx) || !/CURLOPT_TIMEOUT, 600/.test(vpx) || !/\$onOss/.test(vpx) || !/\$access === 'full'/.test(vpx) || !/Location/.test(vpx) || !/songduke\.com/.test(vpx)) {
      ok = false;
      lines.push('[FAIL] video_proxy must sanitize Range, quota, cap timeout, HEAD OSS, 302 full, and origin fallback');
    } else {
      lines.push('[OK] video_proxy range + quota + timeout + VIP 302 + origin fallback');
    }
  }
  const pager = require('../lib/video-pager-src.cjs').bundle();
  if (pager && (!/tickListenDelta/.test(pager) || !/next_id/.test(pager) || !/video\.quota/.test(pager) || !/armNativePreload/.test(pager) || !/armHtmlPreload/.test(pager) || !/addListener\('progress'/.test(pager) || !/tenonrail-video-native/.test(pager) || !/video\.layer/.test(pager) || !/landSrc && !state\.land/.test(pager) || !/tenonrail-vp-play/.test(pager) || !/slideThen/.test(pager) || !/video\.wheel/.test(pager) || !/tenonrail-vp-share/.test(pager) || !/video\.sheet/.test(pager) || !/uncoverWhenReady/.test(pager) || !/feedNeighborId/.test(pager) || !/clearLandPosters/.test(pager))) {
    ok = false;
    lines.push('[FAIL] video pager must tick quota, next_id, preload, listen native progress, punch native hole, rotate only land src, html play overlay, slide switch');
  }
  const vidCss = read('content/css/content-app.css');
  if (vidCss && (!cssRules(vidCss).has('#tenonrail-video-pager',{'z-index':'1250'},'') || !cssRules(vidCss).has('html.tenonrail-video-native'))) {
    ok = false;
    lines.push('[FAIL] video pager CSS must sit above home and punch html/body for native surface');
  } else if (vidCss) {
    lines.push('[OK] video pager z-index + native hole');
  }
  const vidApi = read('api/get-videos.php');
  if (vidApi) {
    if (!/empty\(\$_SESSION\['user_id'\]\)/.test(vidApi) || /'sp'\s*=>/.test(vidApi) || /playback_url/.test(vidApi)) {
      ok = false;
      lines.push('[FAIL] get-videos.php must require login and must not return sp/playback_url');
    } else {
      lines.push('[OK] get-videos.php login + no playback path');
    }
    if (!/ORDER BY RAND\(/.test(vidApi)) {
      ok = false;
      lines.push('[FAIL] get-videos.php must shuffle with RAND(seed) so refresh can change the list');
    } else {
      lines.push('[OK] get-videos.php RAND(seed)');
    }
  }
  const likeApi = read('api/work-like.php');
  const likeInc = read('includes/tenonrail-work-likes.php');
  if (likeApi && likeInc) {
    if (!/tenonrail_work_likes/.test(likeInc) || /UPDATE\s+yp/.test(likeApi) || /users\.fav/.test(likeApi) || /tenonrail_moment_likes/.test(likeApi) || /UPDATE\s+yp/.test(likeInc) || !/tenonrail_work_like_at/.test(likeApi)) {
      ok = false;
      lines.push('[FAIL] work likes must use tenonrail_work_likes and must not write yp.zan / fav / moment likes');
    } else {
      lines.push('[OK] tenonrail_work_likes table + no yp.zan write');
    }
  }
  if (vidPlay && (!/like_count/.test(vidPlay) || !/comment_count/.test(vidPlay))) {
    ok = false;
    lines.push('[FAIL] get-video.php must return like_count and comment_count');
  }

  return { ok, lines };
}

module.exports = { name: 'local/home-recommend-srt', run };
