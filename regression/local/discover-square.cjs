'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 发现广场 · 对着实施方案每一项。
 * 刀 0：锁现网不得被拆，以及发现 hidden 与 tenonrail-social 同向。
 * 某刀文件一旦出现：空态原文、鉴权、probe 挂钩必须绿。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function exists(rel) {
  return fs.existsSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)));
}

function phpFn(src, name) {
  const needle = 'function ' + name;
  const start = src.indexOf(needle);
  if (start < 0) return '';
  const next = src.indexOf('\nfunction ', start + needle.length);
  return next < 0 ? src.slice(start) : src.slice(start, next);
}

async function followListInBrowser(source) {
  const vm = require('node:vm');
  const nodes = {
    'follow-list-overlay': { hidden: true },
    'follow-list-title': { textContent: '' },
    'follow-list-body': { innerHTML: '' },
  };
  const requests = [];
  const stack = new Map();
  const sandbox = vm.createContext({
    document: { getElementById: id => nodes[id] },
    SdyOverlayStack: {
      push: (name, close) => stack.set(name, close),
      contains: name => stack.has(name),
      discard: name => stack.delete(name),
    },
    TenonRailNativeApp: { fetchJson(url) {
      requests.push(url);
      return Promise.resolve({ items: [] });
    } },
  });
  sandbox.window = sandbox;
  vm.runInContext(read('content/js/tenonrailStateWrite.js'), sandbox);
  vm.runInContext(source, sandbox);
  const page = sandbox.SdyPersonalHomeMessage.create({}, {}, { getTargetUserId: () => 72 });
  const cases = [];
  for (const [kind, title] of [['followers', '粉丝'], ['following', '关注']]) {
    page.openFollowList(kind);
    await Promise.resolve();
    const revealed = nodes['follow-list-overlay'].hidden === false;
    const requested = requests.at(-1) === 'api/follow/list.php?user_id=72&kind=' + kind;
    const pageTitle = nodes['follow-list-title'].textContent === title;
    const close = stack.get('follow-list');
    if (close) close();
    cases.push(revealed && requested && pageTitle && !!close && nodes['follow-list-overlay'].hidden && !stack.size);
  }
  return cases.every(Boolean) && requests.length === 2;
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

  const plan = read('docs/历史方案/鲁班锁-发现广场实施方案.md');
  const contractsRaw = read('regression/domains/discover-square/contracts.json');
  let contracts = { empty: {}, probes: [] };
  try {
    contracts = JSON.parse(contractsRaw || '{}');
  } catch (e) {
    pass('contracts.json parses', false);
  }
  pass('plan exists', plan.length > 200);
  pass('plan keeps 客栈 ypb.php', /ypb\.php/.test(plan) && /sdkshuo/.test(plan));
  pass('plan forbids 乙项目 as extras spec', /不是乙项目/.test(plan) || /禁止再拿乙项目/.test(plan));
  pass('plan page_id>1', /page_id>1/.test(plan) && /commitGlobalBeat/.test(plan));
  pass('plan forbids FIND_IN_SET on request', /FIND_IN_SET/.test(plan));
  pass('plan square audio is share_id', /square\/audio\.php\?share_id=/.test(plan));
  pass('plan forbids playTrack for 投稿', /SdyPlayTrackFromMoment/.test(plan) && /square_share_id/.test(plan));
  pass('plan bottom-nav 发现 forces browse', /强制 `mode=browse`/.test(plan) || /强制 browse/.test(plan));
  pass('plan knife A flips tenonrail-social', /tenonrail-social\.cjs/.test(plan));
  pass('plan uq_take is UPDATE', /覆盖同一行/.test(plan) && /uq_take/.test(plan));
  pass('plan delete take unpublish', /follow-read\/delete\.php/.test(plan));
  pass('contracts.json empty map', !!(contracts.empty && contracts.empty['square.feed'] && contracts.empty['square.audio']));

  const empty = contracts.empty || {};
  Object.keys(empty).forEach(function (k) {
    pass('plan mentions empty «' + empty[k] + '»', plan.indexOf(empty[k]) !== -1);
  });

  const index = require('../lib/index-src.cjs').bundle()
    + (exists('content/discover-square-block.php') ? read('content/discover-square-block.php') : '')
    + (exists('content/discover-square-page.php') ? read('content/discover-square-page.php') : '')
    + (exists('content/discover-rank-block.php') ? read('content/discover-rank-block.php') : '');
  const social = read('regression/local/tenonrail-social.cjs');
  const contentApp = read('content/js/content-app.js') + read('content/js/tenonrail-behavior-logger.js') + read('content/js/tenonrailContentNav.js') + read('content/js/tenonrailContentEnv.js') + read('content/js/tenonrailContentCategories.js') + read('content/js/discoverRank.js')
    + (exists('content/js/tenonrailDiscoverCatalogOpen.js') ? read('content/js/tenonrailDiscoverCatalogOpen.js') : '')
    + (exists('content/js/discoverSquareFill.js') ? read('content/js/discoverSquareFill.js') : '')
    + (exists('content/js/discoverSquareLoad.js') ? read('content/js/discoverSquareLoad.js') : '')
    + (exists('content/js/discoverSquareRow.js') ? read('content/js/discoverSquareRow.js') : '')
    + (exists('content/js/discoverSquareMore.js') ? read('content/js/discoverSquareMore.js') : '')
    + (exists('content/js/discoverListChrome.js') ? read('content/js/discoverListChrome.js') : '')
    + (exists('content/js/discoverRankFillTag.js') ? read('content/js/discoverRankFillTag.js') : '');
  pass('广场门步骤A已改向登记表取',
    exists('content/js/tenonrailSquareDoor.js')
    && /SdySquareDoor\.get\('square\.fill'\)/.test(read('content/js/discoverRank.js'))
    && /SdySquareDoor\.get\('square\.more'\)/.test(read('content/js/discoverRank.js'))
    && !/global\.SdyDiscoverSquareFill/.test(read('content/js/discoverRank.js'))
    && !/global\.SdyDiscoverSquareMore/.test(read('content/js/discoverRank.js'))
    && !/global\.SdyDiscoverSquareFill =/.test(read('content/js/discoverSquareFill.js'))
    && !/global\.SdyDiscoverSquareMore =/.test(read('content/js/discoverSquareMore.js'))
    && !/global\.SdyDiscoverSquareLoad =/.test(read('content/js/discoverSquareLoad.js'))
    && !/global\.SdyDiscoverSquareRow =/.test(read('content/js/discoverSquareRow.js'))
    && !/var fill = global\.SdyDiscoverSquareFill;/.test(read('content/js/discoverSquareMore.js'))
    && !/global\.SdyDiscoverSquareMore\.init/.test(read('content/js/discoverSquareLoad.js'))
    && !/global\.SdyDiscoverSquareFill\.coverEmpty/.test(read('content/js/discoverSquareRow.js'))
    && !/"maxScc": 375/.test(read('regression/domains/dep-baseline.json'))
    && /register\('square\.fill'/.test(read('content/js/discoverSquareFill.js'))
    && /register\('square\.more'/.test(read('content/js/discoverSquareMore.js'))
    && /register\('square\.load'/.test(read('content/js/discoverSquareLoad.js'))
    && /register\('square\.row'/.test(read('content/js/discoverSquareRow.js'))
    && /'js\/tenonrailSquareDoor\.js'/.test(read('content/version-lists/js-11-discover-search.php'))
    && /tenonrailSquareDoor\.js/.test(read('regression/domains/path-map.json')));
  /* !/global.SdyDiscoverSquareFill/ 防：发现榜仍按全局人名取广场填充 */
  /* !/global.SdyDiscoverSquareFill =/ 防：四个广场文件仍把人名写进全局 */
  /* !/js/tenonrailSquareDoor.js/ 防：登记表排到四个广场文件后面仍绿 */
  /* !/typeof squareMore.onBrowse === 'function'/ 防：get 交回空对象仍调用 onBrowse */
  /* 套件自名 regression/local/discover-square.cjs */
  (function lockSquareDoorEdges() {
    var depGraph = require('../../scripts/tenonrail-dep-graph.cjs');
    var FOUR = {
      'content/js/discoverSquareFill.js': 1,
      'content/js/discoverSquareMore.js': 1,
      'content/js/discoverSquareLoad.js': 1,
      'content/js/discoverSquareRow.js': 1
    };
    function walkJs(dir, out) {
      fs.readdirSync(dir).forEach(function (name) {
        var abs = path.join(dir, name);
        var st = fs.statSync(abs);
        if (st.isDirectory()) {
          if (name === 'vendor' || name === 'three' || name === 'node_modules') return;
          walkJs(abs, out);
          return;
        }
        if (!/\.js$/i.test(name) || /\.min\.js$/i.test(name)) return;
        out.push(abs);
      });
      return out;
    }
    function readersOf(symbol) {
      var out = [];
      walkJs(path.join(baseFor(repoRoot(), 'content'), 'content'), []).forEach(function (abs) {
        var src = fs.readFileSync(abs, 'utf8');
        var rel = path.relative(repoRoot(), abs).replace(/\\/g, '/');
        if (depGraph.fileReadsSymbol(src, symbol)) out.push(rel);
      });
      return out;
    }
    function outsideFour(list) {
      return list.filter(function (f) { return !FOUR[f]; });
    }
    function onlyRank(list) {
      return list.every(function (f) { return f === 'content/js/discoverRank.js'; });
    }
    var fillR = readersOf('SdyDiscoverSquareFill');
    var moreR = readersOf('SdyDiscoverSquareMore');
    var loadR = readersOf('SdyDiscoverSquareLoad');
    var rowR = readersOf('SdyDiscoverSquareRow');
    pass('Fill 与 More 的文件外读者只许发现榜',
      fillR.length === 0 && moreR.length === 0 && loadR.length === 0 && rowR.length === 0);
    pass('多一个读者就红',
      onlyRank(outsideFour(['content/js/discoverRank.js', 'content/js/planted-extra.js'])) === false
      && outsideFour(['content/js/planted-extra.js']).length !== 0);
    var listPhp = read('content/version-lists/js-11-discover-search.php');
    var doorAt = listPhp.indexOf("'js/tenonrailSquareDoor.js'");
    var orderOk = true;
    ['discoverSquareRow.js', 'discoverSquareFill.js', 'discoverSquareLoad.js', 'discoverSquareMore.js'].forEach(function (n) {
      if (doorAt < 0) return;
      var at = listPhp.indexOf("'js/" + n + "'");
      if (at < 0 || doorAt > at) orderOk = false;
    });
    pass('登记表一旦进清单必须排在四个广场文件之前', orderOk);
    var vm = require('vm');
    var takeSrc = [
      "var squareMore = global.SdySquareDoor && global.SdySquareDoor.get('square.more');",
      "if (squareMore && typeof squareMore.onBrowse === 'function') squareMore.onBrowse();",
      "var fill = global.SdySquareDoor && global.SdySquareDoor.get('square.fill');",
      "if (fill && typeof fill.load === 'function') { fill.load({}); }",
      "loadDiscoverRanks();",
      "loadDiscoverFeed();"
    ].join('\n');
    function runTake(build) {
      var calls = { onBrowse: 0, load: 0, ranks: 0, feed: 0 };
      var sandbox = {
        global: { SdySquareDoor: { get: function (key) { return build(key, calls); } } },
        loadDiscoverRanks: function () { calls.ranks += 1; },
        loadDiscoverFeed: function () { calls.feed += 1; }
      };
      vm.runInNewContext(takeSrc, sandbox);
      return calls;
    }
    var nil = runTake(function () { return null; });
    var blank = runTake(function () { return {}; });
    var full = runTake(function (key, calls) {
      if (key === 'square.more') return { onBrowse: function () { calls.onBrowse += 1; } };
      if (key === 'square.fill') return { load: function () { calls.load += 1; } };
      return null;
    });
    pass('get 交回 null 不调用 onBrowse 与 load 且榜与 feed 照常',
      nil.onBrowse === 0 && nil.load === 0 && nil.ranks === 1 && nil.feed === 1);
    pass('get 交回空对象不调用 onBrowse 与 load 且榜与 feed 照常',
      blank.onBrowse === 0 && blank.load === 0 && blank.ranks === 1 && blank.feed === 1);
    pass('get 交回完整对象才调用 onBrowse 与 load',
      full.onBrowse === 1 && full.load === 1 && full.ranks === 1 && full.feed === 1);
    var rankNow = read('content/js/discoverRank.js');
    if (/SdySquareDoor\.get\(/.test(rankNow)) {
      pass('开刀后取空仍先看 typeof 才调用',
        /typeof squareMore\.onBrowse === 'function'/.test(rankNow)
        && /typeof squareMoreNav\.onBrowse === 'function'/.test(rankNow)
        && /typeof fill\.load === 'function'/.test(rankNow));
    } else {
      pass('开工前发现榜尚未改走登记表', /global\.SdyDiscoverSquareFill/.test(rankNow));
    }
  })();
  const discoverHidden = /data-tab="discover" hidden/.test(index);
  const socialRequiresHidden = /discover tab must remain hidden/.test(social);
  pass('discover hidden and tenonrail-social lock agree', discoverHidden === socialRequiresHidden);
  if (discoverHidden) {
    pass('pre-A discover still hidden', true);
  } else {
    pass('A: tenonrail-social no longer requires hidden', !socialRequiresHidden);
    pass('A: discover browse shell', /id="discover-browse"/.test(index));
    pass('A: rank pager + four tabs', /id="discover-rank-pager"/.test(index)
      && /热门榜/.test(index)
      && /作者榜/.test(index)
      && /点赞榜/.test(index)
      && /收藏榜/.test(index)
      && /data-rank="works"/.test(index)
      && /data-rank="authors"/.test(index)
      && /data-rank="likes"/.test(index)
      && /data-rank="favs"/.test(index));
    pass('A: 会员投稿 empty hidden', /id="discover-square"[\s\S]{0,120}hidden/.test(index)
      && /function fillDiscoverSquare[\s\S]*sec\.hidden = true/.test(contentApp)
      && !/id="discover-square-list"[\s\S]{0,80}还没有会员投稿/.test(index));
    pass('A: feed placeholders hidden', /id="discover-feed-daily"[\s\S]{0,80}hidden/.test(index)
      && /id="discover-feed-playlists"[\s\S]{0,80}hidden/.test(index)
      && /id="discover-feed-collections"[\s\S]{0,80}hidden/.test(index));
    pass('A: no btn-discover-search', !/id="btn-discover-search"/.test(index));
    pass('A: bottom 发现 forces browse', /resetDiscoverBrowseFromNav/.test(contentApp)
      && /discoverFrom/.test(contentApp));
    pass('A: swipe on rank pager', /function bindDiscoverRankSwipe/.test(contentApp)
      && /getElementById\('discover-rank-pager'\)/.test(contentApp)
      && /axis !== 'x'/.test(contentApp));
    pass('A: swipe not on panel-discover', !/bindDiscoverRankSwipe\([^)]*panel-discover/.test(contentApp));
    pass('A: probe discover.open', /'discover\.open'/.test(contentApp));
  }
  pass('no btn-discover-search (tenonrail-social)', !/id="btn-discover-search"/.test(index));

  const appCss = read('content/css/content-app.css');
  const styles=cssRules(appCss);
  pass('guest CSS does not hide discover', !styles.any(/html:not\(\.tenonrail-logged-in\).*\[data-tab=["']?discover["']?\]/,'display','none'));

  pass('switchTab still has discover browse/list', /name === 'discover'/.test(contentApp)
    && /showDiscoverBrowse/.test(contentApp)
    && /showDiscoverList/.test(contentApp));
  pass('openAuthorList dumps into discover', /function openAuthorList/.test(contentApp)
    && /switchTab\('discover'\)/.test(contentApp));
  pass('commitGlobalBeat page_id 1', /function commitGlobalBeat/.test(contentApp)
    && /page_id:\s*1/.test(contentApp));

  const audio = read('api/follow-read/audio.php');
  pass('follow-read foreign 403', /不能看别人的录音/.test(audio) && /403/.test(audio));
  pass('follow-read assert_self', /tenonrail_follow_read_assert_self/.test(audio));
  pass('follow-read audio is not public square', !/tenonrail_square_share/.test(audio));

  const docExport = read('api/get-doc-export.php');
  pass('get-doc-export keeps VIP gate (extras must not reuse)', /永久会员可见/.test(docExport));
  pass('get-doc-export has no sdkshuo', !/sdkshuo/.test(docExport));

  const moments = read('api/moments/actions/publish.php');
  pass('moments track_id joins yp', /INSERT INTO tenonrail_moments/.test(moments)
    && /SELECT id FROM yp/.test(moments));

  const queue = read('content/player-shell/miniPlayerBar.js');
  pass('bindQueueSwipe splits axis x/y', /function bindQueueSwipe/.test(queue)
    && /axis !== 'x'/.test(queue));

  const deleteTake = read('api/follow-read/delete.php');
  pass('follow-read/delete exists', /DELETE FROM tenonrail_follow_read/.test(deleteTake));
  const deleteAccount = read('api/delete-account.php');
  pass('delete-account purges follow-read', /tenonrail_follow_read_purge_user/.test(deleteAccount));

  const browseJs = contentApp + require('../lib/home-shell-src.cjs').bundle();
  pass('C: browse must not render feed.hot', !/sections\.hot/.test(contentApp)
    && !/热门诵读/.test(contentApp));

  if (/function loadDiscoverFeed/.test(contentApp)) {
    pass('C: GET discover/feed.php snap', /discoverApi\('feed\.php'\)/.test(contentApp));
    pass('C: JS must not open content/feed.php', !/content\/feed\.php/.test(contentApp));
    pass('C: empty strip hidden', /sec\.hidden = n === 0/.test(contentApp));
    pass('C: playlist click openPlaylistFromHome', /kind === 'playlists'/.test(contentApp)
      && /openPlaylistFromHome/.test(contentApp));
    pass('C: 精选合集打开合集全屏页', /kind === 'collections'[\s\S]{0,240}SdyDiscoverRankFillTag[\s\S]{0,120}tag\.open\('heji'/.test(contentApp)
      && !/kind === 'collections'[\s\S]{0,180}openCategoryList\(/.test(contentApp));
    pass('C: collections skip cover image', /function discoverFeedCard[\s\S]*kind !== 'collections'/.test(contentApp)
      && styles.has('#discover-feed-collections-scroller .home-work-item',{height:'auto'},''));
    pass('C: daily click playHomeWork', /kind === 'daily'/.test(contentApp)
      && /playHomeWork/.test(contentApp));
    pass('C: probe discover.feed', /'discover\.feed'/.test(contentApp));
    pass('C: index has three feed scrollers', /id="discover-feed-daily-scroller"/.test(index)
      && /id="discover-feed-playlists-scroller"/.test(index)
      && /id="discover-feed-collections-scroller"/.test(index));
    pass('C: 新作 uses foryou groups', /function fillDiscoverDailyForYou/.test(contentApp)
      && /home-foryou-group/.test(contentApp)
      && /home-foryou-row/.test(contentApp)
      && /class="home-foryou-scroller" id="discover-feed-daily-scroller"/.test(index));
    pass('C: 新作 pool 300 srt shuffle 10x3', /function tenonrail_discover_daily_items/.test(read('includes/tenonrail_discover_snap.php'))
      && /LIMIT 300/.test(read('includes/tenonrail_discover_snap.php'))
      && /tenonrailWorkHasSrtSqlCondition/.test(read('includes/tenonrail_discover_snap.php'))
      && /shuffle\(\$rows\)/.test(read('includes/tenonrail_discover_snap.php'))
      && /min\(10, intdiv\(\$poolN, 3\)\)/.test(read('includes/tenonrail_discover_snap.php')));
  }

  if (exists('api/discover/ranks.php')) {
    const ranks = read('api/discover/ranks.php') + read('includes/tenonrail_discover_ranks_http.php') + read('includes/tenonrail_discover_rank_dims.php') + read('includes/tenonrail_discover_rank_heji.php');
    const rankInc = read('includes/tenonrail_discover_snap.php');
    const rankSrc = ranks + rankInc;
    pass('B: write path page_id>1', /page_id\s*>\s*1/.test(rankSrc));
    pass('B: ranks.php no FIND_IN_SET', !/FIND_IN_SET/.test(ranks));
    pass('B: GET ranks only snap_read', /tenonrail_discover_snap_read/.test(ranks) && !/SUM\s*\(/.test(ranks)
      && !/tenonrail_discover_rank_dim_backfill_once/.test(ranks) && !/tenonrail_discover_on_behavior/.test(ranks)
      && !/tenonrail_discover_prepare_ranks/.test(ranks));
    const deployPack = read('scripts/deploy-native-app-server.cjs');
    [
      'api/discover/ranks.php',
      'api/discover/feed.php',
      'api/square/feed.php',
      'api/square/mine.php',
      'api/work-extras.php',
      'includes/tenonrail_discover_snap.php',
      'includes/tenonrail_square_share.php',
      'includes/tenonrail_square_share_feed.php',
      'includes/tenonrail_square_share_feed_rows.php',
      'includes/tenonrail_user_follow.php',
    ].forEach(function (rel) {
      pass('deploy pack has ' + rel, deployPack.indexOf("'" + rel + "'") !== -1);
    });
    pass('B: empty counters hydrate on write path', /tenonrail_discover_prepare_ranks/.test(rankInc)
      && /tenonrail_discover_on_behavior/.test(rankInc)
      && /function tenonrail_discover_prepare_ranks/.test(rankInc)
      && /chazuo_behavior/.test(rankInc));
    pass('B: backfill caps duration not unix-ts', /duration_seconds < 86400/.test(rankInc)
      && /SUM\(LEAST\(duration_seconds, 120\)\)/.test(rankInc));
    pass('B: write path rebuilds ranks snap if empty', /n1 > 0 && !\$works/.test(rankInc)
      && /tenonrail_discover_rebuild_ranks_snap/.test(rankInc));
    pass('B: counters have indexes + ON DUPLICATE', /KEY idx_listen/.test(rankInc)
      && /ON DUPLICATE KEY UPDATE/.test(rankInc)
      && /tenonrail_rank_work/.test(rankInc)
      && /tenonrail_rank_author/.test(rankInc));
    pass('B: likes from tenonrail_work_likes not fav CSV', /tenonrail_work_likes/.test(rankInc) && !/FIND_IN_SET/.test(rankInc));
    pass('B: ranks empty copy', ranks.indexOf(empty['rank.works'] || '还没有热门作品') !== -1
      || contentApp.indexOf(empty['rank.works'] || '还没有热门作品') !== -1);
    pass('B: favs empty copy', (empty['rank.favs'] || '') !== ''
      && (ranks.indexOf(empty['rank.favs']) !== -1 || index.indexOf(empty['rank.favs']) !== -1));
    pass('B: GET ranks has favs no FIND_IN_SET', /'favs'/.test(ranks) && !/FIND_IN_SET/.test(ranks));
    pass('B: rank rows numbered no listen_label', /function fillDiscoverRankPage/.test(contentApp)
      && /\(idx \+ 1\) \+ '\.'/.test(contentApp)
      && !/function fillDiscoverRankPage[\s\S]{0,2200}listen_label/.test(contentApp));
    pass('B: pager height 18rem', styles.has('.discover-rank-pager',{height:'18rem'},''));
    pass('B: rank row matches foryou 40px', styles.has('.discover-rank-list .work-thumb',{width:'40px'},'')
      && styles.has('.home-foryou-cover',{width:'40px'},''));
    pass('B: rank row gap', styles.has('.discover-rank-list',{gap:'5px'},''));
    pass('B: web wide rank two columns odd-left', styles.has('html.tenonrail-web .discover-rank-list',{'grid-template-columns':'1fr 1fr'},/@media/)
      && /classList\.add\('tenonrail-web'\)/.test(index)
      && /function markWebRoot/.test(contentApp));
    pass('B: rank title ellipsis keeps play', styles.has('.discover-rank-list .work-main',{'min-width':'0'},'')
      && styles.has('.discover-rank-list .work-title',{'text-overflow':'ellipsis'},'')
      && styles.has('.discover-rank-list .work-row-btn',{'grid-template-columns':/minmax\(0,\s*1fr\)/},''));
    pass('B: author rank opens catalog', /SdyDiscoverRankFillTag/.test(contentApp)
      && /authors:\s*'author'/.test(contentApp)
      && /shell\.openCatalog/.test(contentApp)
      && !/openAuthorList\(\{\s*from:\s*'rank'/.test(contentApp));
    pass('B: author list overlay back', /function closeDiscoverListUi/.test(contentApp)
      && /SdyOverlayStack\.push\('discover-list'/.test(contentApp)
      && /closeUntil\('discover-list'\)/.test(contentApp)
      && /discard\('discover-list'\)/.test(contentApp)
      && /discover\.list\.close/.test(contentApp));
    pass('B: fav write path not GET csv', /tenonrail_work_fav_apply/.test(read('api/library/favorites.php'))
      && /tenonrail_discover_on_fav/.test(read('includes/tenonrail_work_count_bump.php'))
      && /tenonrail_work_favs/.test(rankInc)
      && !/FIND_IN_SET/.test(read('api/library/favorites.php')));
    pass('B: open reads stored like and fav counts', /FROM tenonrail_rank_work WHERE work_id/.test(read('includes/tenonrail_work_count_bump.php'))
      && /\+ VALUES\(/.test(read('includes/tenonrail_work_count_bump.php'))
      && !/SELECT COUNT\(\*\) FROM tenonrail_work_likes/.test(read('includes/tenonrail-work-likes.php'))
      && !/FIND_IN_SET/.test(read('includes/tenonrail_work_fav_count.php'))
      && !/SELECT COUNT\(\*\) FROM tenonrail_work_favs/.test(read('includes/tenonrail_work_count_bump.php')));
    pass('B: author top work in snap', /top_work_title/.test(rankInc) && /top_work_title/.test(contentApp));
    pass('B: four boards LIMIT 50', /TENONRAIL_DISCOVER_RANK_LIMIT = 50/.test(rankInc)
      && (rankInc.match(/LIMIT \{\$lim\}/g) || []).length >= 4);
    pass('B: JS fills pager from ranks.php', /discover\/ranks\.php/.test(contentApp)
      || /discoverApi\('ranks\.php'\)/.test(contentApp));
    pass('B: JS must not open feed.php live compute', !/content\/feed\.php/.test(contentApp));
    pass('B: probe discover.rank', /'discover\.rank'/.test(contentApp));
    const logEv = read('api/log-user-event.php');
    pass('B: listen write bumps counters', /tenonrail_discover_on_behavior/.test(logEv));
    pass('B: cleanup runs before rank bump', logEv.indexOf('tenonrail_chazuo_behavior_cleanup_guests') >= 0
      && logEv.indexOf('tenonrail_chazuo_behavior_cleanup_guests') < logEv.indexOf('tenonrail_discover_on_behavior'));
    const guestFn = phpFn(read('includes/tenonrail_chazuo_behavior.php'), 'tenonrail_chazuo_behavior_cleanup_guests');
    const rollFn = phpFn(read('includes/tenonrail_chazuo_behavior.php'), 'tenonrail_chazuo_behavior_rollup_stale');
    const backfillFn = phpFn(rankInc, 'tenonrail_discover_rank_backfill_once');
    const bumpFn = phpFn(rankInc, 'tenonrail_discover_rank_bump_listen');
    pass('B: guest cleanup deletes only chazuo_behavior', /DELETE FROM chazuo_behavior/.test(guestFn)
      && /user_id = 0/.test(guestFn)
      && !/tenonrail_rank_work/.test(guestFn)
      && !/tenonrail_rank_author/.test(guestFn)
      && !/tenonrail_discover_snap/.test(guestFn)
      && !/tenonrail_discover_meta/.test(guestFn));
    pass('B: rollup deletes only chazuo_behavior', /DELETE FROM chazuo_behavior/.test(rollFn)
      && /duration_commit/.test(rollFn)
      && !/tenonrail_rank_work/.test(rollFn)
      && !/tenonrail_rank_author/.test(rollFn)
      && !/tenonrail_discover_snap/.test(rollFn)
      && !/tenonrail_discover_meta/.test(rollFn));
    pass('B: meta 1 skips backfill before SUM', /rank_counters_v1/.test(backfillFn)
      && /=== '1'/.test(backfillFn)
      && backfillFn.indexOf("=== '1'") < backfillFn.indexOf('INSERT INTO tenonrail_rank_work')
      && backfillFn.indexOf('return;') < backfillFn.indexOf('INSERT INTO tenonrail_rank_work'));
    pass('B: bump adds listen_seconds', /listen_seconds = listen_seconds \+ VALUES\(listen_seconds\)/.test(bumpFn));
    pass('B: backfill does not read daily', /FROM chazuo_behavior/.test(backfillFn)
      && !/chazuo_behavior_daily/.test(backfillFn));
    const likesPhp = read('includes/tenonrail-work-likes.php');
    pass('B: like write sets like_count', /tenonrail_discover_on_like/.test(likesPhp));
  }

  if (exists('api/discover/feed.php')) {
    const dfeed = read('api/discover/feed.php');
    pass('C-data: GET feed only snap', /tenonrail_discover_snap_read/.test(dfeed) && !/shuffle/.test(dfeed)
      && !/SUM\s*\(/.test(dfeed) && !/tenonrail_discover_rebuild/.test(dfeed));
    pass('C-data: feed snap has no hot', /daily/.test(dfeed) && /playlists/.test(dfeed)
      && /collections/.test(dfeed) && !/'hot'/.test(dfeed));
  }

  if (exists('api/square/audio.php')) {
    const sqAudio = read('api/square/audio.php');
    const shareIncH = read('includes/tenonrail_square_share.php');
    const playerCore = ['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n');
    const accessJs = read('content/js/tenonrailAudioAccess.js');
    const adapter = read('content/js/tenonrailSocialPlay.js');
    const momentsJs = read('content/js/tenonrailMomentsFeed.js');
    const homeJs = read('content/js/personal-home/personal-home-moments.js');
    const detailJs = read('content/js/momentDetailModule.js');
    const frAudio = read('api/follow-read/audio.php');
    pass('H: square/audio share_id', /share_id/.test(sqAudio));
    pass('H: square/audio missing copy', sqAudio.indexOf(empty['square.audio'] || '还没有这首投稿') !== -1);
    pass('H: square/audio approved', /approved/.test(sqAudio));
    pass('H: square/audio not work_id bypass', !/tenonrail_follow_read_assert_self/.test(sqAudio)
      && !(/_GET\s*\[\s*['"]work_id['"]\s*\]/.test(sqAudio) && !/tenonrail_square_share/.test(sqAudio)));
    pass('H: square/audio does not include follow-read/audio.php', !/follow-read\/audio\.php/.test(sqAudio));
    pass('H: square ticket 3600 square-share', /3600/.test(shareIncH) && /square-share/.test(shareIncH));
    pass('H: follow-read audio still assert_self', /tenonrail_follow_read_assert_self/.test(frAudio)
      && frAudio.indexOf(empty['follow-read.foreign'] || '不能看别人的录音') !== -1);
    pass('H: SdyPlaySquareShare new fn', /SdyPlaySquareShare/.test(adapter)
      && /function playSquareShare/.test(contentApp));
    pass('H: playSquareShare not SdyPlayTrackFromMoment', /playSquareShare/.test(contentApp)
      && !/SdyPlayTrackFromMoment\(/.test((contentApp.match(/function playSquareShare[\s\S]{0,1200}/) || [''])[0]));
    pass('H: resolveSquareShareUrl', /resolveSquareShareUrl/.test(accessJs)
      && /playbackSource \|\| 'work'\) === 'square'/.test(playerCore));
    pass('H: setPlaybackSource square branch', /src === 'square'/.test(playerCore));
    pass('H: moments play square_share_id', /SdyPlaySquareShare/.test(momentsJs)
      && /SdyPlaySquareShare/.test(homeJs)
      && /SdyPlaySquareShare/.test(detailJs));
    pass('H: probe square.play', /'square\.play'/.test(contentApp));
  }

  if (exists('api/square/feed.php')) {
    const feed = read('api/square/feed.php');
    const shareIncF = read('includes/tenonrail_square_share.php')
      + (exists('includes/tenonrail_square_share_feed.php') ? read('includes/tenonrail_square_share_feed.php') : '')
      + (exists('includes/tenonrail_square_share_feed_rows.php') ? read('includes/tenonrail_square_share_feed_rows.php') : '');
    pass('H: square/feed approved only', /approved/.test(feed) || /approved/.test(shareIncF));
    pass('H: square/feed empty hides block', /function fillDiscoverSquare[\s\S]*sec\.hidden = true/.test(contentApp)
      && /SdyStateWrite\.reveal\(sec\)/.test(contentApp)
      && (empty['square.feed'] || '') !== '');
    pass('H: square/feed no FIND_IN_SET SUM GROUP', !/FIND_IN_SET/.test(feed) && !/SUM\s*\(/.test(feed)
      && !/GROUP BY/.test(feed) && !/FIND_IN_SET/.test(shareIncF) && !/SUM\s*\(/.test(shareIncF)
      && !/GROUP BY/.test(shareIncF));
    pass('H: square/feed join ready take', /status = 'ready'/.test(shareIncF)
      && /tenonrail_square_share_feed/.test(shareIncF));
    pass('H: 会员投稿封面走 tenonrailWorkCoverUrl', /tenonrailWorkCoverUrl\(/.test(shareIncF)
      && /LIMIT /.test(shareIncF)
      && /ORDER BY s\.created_at DESC/.test(shareIncF));
    pass('H: 首页会员投稿最多 5 条', /feed\.php\?limit=5/.test(contentApp)
      && /\$limit = 5/.test(read('includes/tenonrail_square_share_feed_rows.php')));
    pass('H: 更多页每页 20 超出才页码', /per_page=/.test(contentApp)
      && /\$limit = 20/.test(read('includes/tenonrail_square_share_feed_rows.php'))
      && /total <= per/.test(contentApp)
      && /btn-discover-square-more/.test(index)
      && /discover-square-page/.test(index)
      && /padding-bottom: calc\(12px \+ var\(--tenonrail-sab\)\)/.test(read('content/css/content-app.css')));
    var discPanel = (require('../lib/index-src.cjs').bundle().match(/id="panel-discover"[\s\S]*?<\/section>/) || [''])[0];
    pass('H: 更多是全屏叠层不在发现面板里', discPanel.indexOf('discover-square-page.php') < 0
      && /tenonrail-square-more-open/.test(read('content/js/discoverSquareMore.js'))
      && styles.has('body.tenonrail-square-more-open #discover-square-page',{position:'fixed'},'')
      && styles.has('body.tenonrail-square-more-open .bottom-nav'));
    pass('H: JS fills 会员投稿 from square/feed', /squareApi\('feed\.php/.test(contentApp)
      || /api\/square\/feed\.php/.test(contentApp));
    pass('H: probe square.feed', /'square\.feed'/.test(contentApp));
    pass('H: 会员投稿 title stays', /discover-square-list/.test(index)
      && index.indexOf('会员投稿') !== -1);
    pass('H: 会员投稿 after 精选合集', /id="discover-feed-collections"[\s\S]*id="discover-square"/.test(index)
      && !/id="discover-square"[\s\S]*id="discover-feed-daily"/.test(index));
  }

  if (exists('api/square/apply.php')) {
    const apply = read('api/square/apply.php');
    const shareInc = read('includes/tenonrail_square_share.php');
    const uw = read('content/js/tenonrailUserWorks.js');
    const mini = read('content/player-shell/miniPlayerBar.js');
    pass('F: apply has take_id', /take_id/.test(apply));
    pass('F: apply dup copy', apply.indexOf(empty['square.apply.dup'] || '已经在广场') !== -1
      || shareInc.indexOf(empty['square.apply.dup'] || '已经在广场') !== -1);
    pass('F: apply none copy', apply.indexOf(empty['square.apply.none'] || '缺少录音') !== -1
      || shareInc.indexOf(empty['square.apply.none'] || '缺少录音') !== -1);
    pass('F: apply pending copy', apply.indexOf(empty['square.apply.pending'] || '审核中') !== -1
      || shareInc.indexOf(empty['square.apply.pending'] || '审核中') !== -1);
    pass('F: unique index uq_take', /UNIQUE KEY uq_take/.test(shareInc)
      && /KEY idx_status/.test(shareInc)
      && /KEY idx_user/.test(shareInc));
    pass('F: rejected reapply UPDATE', /rejected-reapply/.test(shareInc)
      && /SET status = 'pending'/.test(shareInc));
    pass('F: approved does not rewrite', /已经在广场/.test(shareInc)
      && /\$st === 'approved'/.test(shareInc));
    pass('F: delete.php unpublish share', /tenonrail_square_share/.test(deleteTake)
      || /square_share/.test(deleteTake));
    pass('F: mine.php exists', exists('api/square/mine.php'));
    pass('F: probe square.apply', /'square\.apply'/.test(uw));
    pass('F: profile 我的录音 has 分享到广场', uw.indexOf('分享到广场') !== -1);
    pass('F: playlist 我的录音 has 分享到广场', mini.indexOf('分享到广场') !== -1);
  }

  if (exists('api/square/review.php')) {
    const review = read('api/square/review.php');
    const shareInc = exists('includes/tenonrail_square_share.php') ? read('includes/tenonrail_square_share.php') : '';
    const profileJs = read('content/js/tenonrailProfilePromoters.js') + '\n' + read('content/js/tenonrailProfileApply.js') + '\n' + read('content/js/tenonrailProfileCore.js');
    const uw = read('content/js/tenonrailUserWorks.js');
    pass('G: review not open to all', /站长/.test(review + shareInc) && /管理员/.test(review + shareInc));
    pass('G: reject empty copy', (shareInc + uw).indexOf(empty['square.review.reject'] || '未通过') !== -1);
    pass('G: approve inserts moment same txn', /beginTransaction/.test(shareInc)
      && /INSERT INTO tenonrail_moments/.test(shareInc)
      && /moment_id/.test(shareInc)
      && /square_share_id/.test(shareInc));
    pass('G: home 申请 button', /id="btn-profile-applies"/.test(index));
    pass('G: overlay profile-overlay-sheet sab', /id="profile-applies-overlay"/.test(index)
      && /profile-overlay-sheet/.test(index));
    pass('G: share empty copy', index.indexOf(empty['square.applies.empty'] || '没有分享申请') !== -1
      || profileJs.indexOf(empty['square.applies.empty'] || '没有分享申请') !== -1);
    pass('G: promoter empty copy', profileJs.indexOf(empty['promoter.applies.empty'] || '没有待批准的申请') !== -1);
    pass('G: admin does not keep promoter tab', /apply-tab-promoter/.test(profileJs)
      && /removeChild\(promoterTab\)/.test(profileJs));
    pass('G: swipe only if two tabs', /kinds\.length < 2/.test(profileJs));
    pass('G: promoter applies only for owner', /btn-promoter-applies/.test(profileJs)
      && /applyBtn\.hidden = level !== '站长'/.test(profileJs));
    pass('G: else does not load promoter for admin', /if \(!isOwnerNow\(\)\) \{\s*return;/.test(profileJs)
      || /if \(!owner\)/.test(profileJs));
    pass('G: probe square.review', /'square\.review'/.test(profileJs));
    pass('G: probe apply.page', /'apply\.page'/.test(profileJs));
    pass('G: reject empty copy planned', plan.indexOf(empty['square.review.reject'] || '未通过') !== -1);
  }

  if (exists('api/work-extras.php')) {
    const extras = read('api/work-extras.php');
    const fp = require('../lib/full-player-src.cjs').bundle();
    const sg = read('content/player-shell/tenonrailPlayerStudyGate.js');
    const ex = read('content/player-shell/fullPlayerStudyExtras.js');
    pass('I: extras has sdkshuo', /sdkshuo/.test(extras));
    pass('I: extras no VIP copy', !/永久会员可见/.test(extras));
    pass('I: extras not get-doc-export', !/get-doc-export\.php/.test(extras));
    pass('I: extras empty copy', extras.indexOf(empty['study.extras.empty'] || '这篇没有相关资料') !== -1
      || contentApp.indexOf(empty['study.extras.empty'] || '这篇没有相关资料') !== -1
      || fp.indexOf(empty['study.extras.empty'] || '这篇没有相关资料') !== -1
      || ex.indexOf(empty['study.extras.empty'] || '这篇没有相关资料') !== -1);
    pass('I: extras login required', /请先登录会员账号/.test(extras) && /(_boot|_session)\.php/.test(extras));
    pass('I: extras no 403 VIP gate', !/http_response_code\(403\)/.test(extras)
      && !/永久VIP/.test(extras));
    pass('I: sentinels stripped server-side', /简介待更新/.test(extras) && /诵读客说待更新/.test(extras));
    pass('I: study menu has 相关资料', /data-act="extras"/.test(index) && index.indexOf('相关资料') !== -1);
    pass('I: extras overlay above player hide', ['html.tenonrail-native-player-ui',
      'html.tenonrail-player-sheet-settled.tenonrail-full-player-open:not(.tenonrail-native-sheet-out)',
      'html.tenonrail-native-sheet-out body.tenonrail-full-player-open'].every(sel=>
        styles.has(sel+' #study-extras-overlay:not([hidden])',{'z-index':'2411'},'')));
    pass('I: extras nativeWebSheetKind', /study-extras-overlay/.test(read('content/js/nativePlayerWebSheet.js'))
      && /return 'extras'/.test(read('content/js/nativePlayerWebSheet.js')));
    pass('I: extras four-col select first', /SELECT jianjie, zhushi, jianxi, shangxi FROM yp/.test(extras));
    pass('profile home apply second row', styles.has('#btn-profile-applies:not([hidden])',{'grid-row':'2'},''));
    pass('personal home titles row', cssRules(read('content/css/personal-home.css'))
      .has('.personal-home-page .user-group-display',{'flex-direction':'row'},''));
    pass('I: extras native web sheet', /openNativeWebSheet/.test(ex) && /showStudyExtrasPanel/.test(ex)
      && /act !== 'doc' && act !== 'extras'/.test(read('content/player-shell/tenonrailPlayerBindExtras.js')));
    pass('I: extras swipe only if two tabs', /kinds\.length < 2/.test(ex) || /pages\.length >= 2/.test(ex));
    pass('I: extras body uses textContent', /study-extras-body/.test(ex) && /textContent = page\.body/.test(ex));
    pass('I: close extras scheduleReleaseNativePlayerSheet', /closeExtrasOverlay/.test(ex)
      && /scheduleReleaseNativePlayerSheet/.test(ex));
    pass('I: probe study.extras', /'study\.extras'/.test(ex));
    pass('study.gate: canStudy is member login', /function canStudy\(ctx\)/.test(sg)
      && /function isMemberLoggedIn\(ctx\)/.test(sg)
      && /return isMemberLoggedIn\(ctx\)/.test(sg)
      && !/canStudy\(ctx\)[\s\S]{0,80}canDownloadAudio/.test(sg));
    pass('study.gate: extras/read/aloud member', /extrasBtn\.hidden = !member/.test(sg)
      && /readBtn\.hidden = !member \|\| !timedOn/.test(sg)
      && /aloudBtn\.hidden = !member \|\| !timedOn/.test(sg));
    pass('study.gate: doc premium', /docBtn\.hidden = !canExportStudyDoc\(ctx\)/.test(sg)
      && /DOC_GROUPS = \['站长', '管理员', '编辑', '永久VIP', '高级会员'\]/.test(read('content/js/playerDocExport.js')));
    pass('study.gate: audio/share permanent', /audioBtn\.hidden = !canExportStudyAudio\(ctx\)/.test(sg)
      && /shareAudioBtn\.hidden = !canExportStudyAudio\(ctx\) \|\| !isNative/.test(sg));
    const openStudy = read('content/player-shell/tenonrailPlayerOpenStudy.js');
    pass('study.gate: guest toast', /请先登录会员账号/.test(openStudy));
    pass('follow-read upload is member login', /function tenonrail_follow_read_can_upload/.test(read('includes/tenonrail_follow_read.php'))
      && /tenonrail_follow_read_user_id\(\) > 0/.test(read('includes/tenonrail_follow_read.php'))
      && !/跟读录音需要永久会员/.test(read('api/follow-read/upload.php')));
    pass('probe study.gate', /'study\.gate'/.test(openStudy));
    pass('I: no 译文 tab in extras order', /EXTRAS_ORDER/.test(ex) && !/yiwen/.test((ex.match(/EXTRAS_ORDER = \[[\s\S]*?\];/) || [''])[0]));
  }

  if (exists('api/follow/toggle.php')) {
    const toggle = read('api/follow/toggle.php');
    const followInc = read('includes/tenonrail_user_follow.php');
    const phJs = read('content/js/personal-home/personal-home-message.js');
    pass('D: cannot follow self', /不能关注自己/.test(toggle + followInc));
    pass('D: blocked pair both ways', /tenonrail_user_follow_blocked_pair/.test(followInc)
      && /block_users/.test(followInc));
    pass('D: unique index uq_follow', /UNIQUE KEY uq_follow/.test(followInc)
      && /KEY idx_followee/.test(followInc)
      && /KEY idx_follower/.test(followInc));
    pass('D: empty following copy', phJs.indexOf(empty['follow.following.empty'] || '还没有关注的人') !== -1);
    pass('D: empty followers copy', phJs.indexOf(empty['follow.followers.empty'] || '还没有粉丝') !== -1);
    try {
      pass('D: 关注和粉丝在无 global 的浏览器分别请求、展示并关闭', await followListInBrowser(phJs));
    } catch (error) {
      pass('D: 关注和粉丝入口报错 ' + error.message, false);
    }
    pass('D: probe follow.toggle', /'follow\.toggle'/.test(phJs));
    pass('D: overlay uses profile-overlay-sheet sab', /id="follow-list-overlay"/.test(index)
      && /profile-overlay-sheet/.test(index));
    pass('D: look others has 关注 button', /id="followToggleBtn"/.test(read('content/personal-home-container.php')));
    pass('D: block breaks follow edge', /tenonrail_user_follow_break/.test(read('api/block-user.php')));
  }

  const fullPlayer = require('../lib/full-player-src.cjs').bundle();
  const shareSheet = read('content/player-shell/tenonrailPlayerShareSheet.js');
  const shareSquare = read('content/player-shell/shareSquarePost.js');
  const adapter = read('content/js/tenonrailSocialPlay.js');
  const momentsPhp = read('api/moments/actions/publish.php');
  pass('E: share-to-square is HTML sheet', /data-act="square"/.test(index) && /分享到广场/.test(index));
  pass('E: openShare keeps square on web', /data-act="square"/.test(shareSheet)
    && /SdyStateWrite\.reveal\(square\)/.test(shareSheet)
    && /wechat\.hidden = !native/.test(shareSheet));
  pass('E: still scheduleReleaseNativePlayerSheet', /scheduleReleaseNativePlayerSheet/.test(fullPlayer)
    || /scheduleReleaseNativePlayerSheet/.test(read('content/player-shell/tenonrailPlayerBindExtras.js')));
  pass('E: empty no-work copy', (fullPlayer + read('content/player-shell/tenonrailPlayerBindExtras.js')).indexOf(empty['share.no-work'] || '暂无作品') !== -1);
  pass('E: probe share.square', /'share\.square'/.test(shareSquare));
  pass('E: publish track_id not take', /moments\.php\?action=publish/.test(shareSquare)
    && /fd\.append\('track_id'/.test(shareSquare)
    && !/fd\.append\('take_id'/.test(shareSquare));
  pass('E: moments publish checks yp.id', /SELECT id FROM yp WHERE is_draft = 0 AND id = :track_id/.test(momentsPhp));
  pass('E: moment card plays 范读', /SdyPlayTrackFromMoment = function \(trackId\)/.test(adapter)
    && /work\.php\?id=/.test(adapter));
  pass('E: this knife does not write square_share', !/tenonrail_square_share/.test(fullPlayer));
  if (/square_share_id/.test(adapter + read('content/js/tenonrailMomentsFeed.js'))) {
    pass('H: moment play not only yp work.php', !/SdyPlayTrackFromMoment = function \(trackId\) \{\s*var app[\s\S]*work\.php\?id=/.test(adapter)
      || /square_share_id/.test(adapter));
  }

  if (exists('api/follow/toggle.php') || exists('includes/tenonrail_user_follow.php')) {
    pass('J: delete-account purges follow', /tenonrail_user_follow/.test(deleteAccount) || /followee/.test(deleteAccount));
  }
  if (exists('api/square/apply.php') || exists('includes/tenonrail_square_share.php')) {
    pass('J: delete-account purges square', /tenonrail_square_share/.test(deleteAccount) || /square_share/.test(deleteAccount));
    pass('J: square purge drops feed moments', /DELETE FROM tenonrail_moments WHERE user_id = \? AND square_share_id > 0/.test(read('includes/tenonrail_square_share.php')));
  }

  const probesJson = read('regression/local/accept-node-probes.json');
  const hookedFiles = [
    contentApp,
    fullPlayer,
    adapter,
    read('content/js/tenonrailSocialChrome.js'),
    read('content/js/tenonrailSocialNav.js'),
    read('content/js/tenonrailSocialMoment.js'),
    read('content/js/personalHomeModule.js'),
    read('content/js/personal-home/personal-home-init.js'),
    read('content/js/personal-home/personal-home-message.js'),
    read('content/js/personal-home/personal-home-moments.js'),
    read('content/js/momentsModule.js'),
    read('content/js/tenonrailMomentsFeed.js'),
    read('content/js/tenonrailUserWorks.js'),
    read('content/js/profileCenterModule.js'),
    read('content/js/tenonrailProfilePromoters.js'),
    read('content/js/tenonrailProfileAccount.js'),
    read('content/js/tenonrailProfilePrivacy.js'),
    read('content/js/tenonrailProfileUpdate.js'),
    read('content/js/tenonrailProfileCore.js'),
    exists('content/js/discoverSquareMore.js') ? read('content/js/discoverSquareMore.js') : '',
  ].join('\n');
  (contracts.probes || []).forEach(function (p) {
    const hooked = hookedFiles.indexOf("'" + p + "'") !== -1
      || hookedFiles.indexOf('"' + p + '"') !== -1;
    if (hooked) {
      pass('probe ' + p + ' in accept-node-probes.json', probesJson.indexOf('"' + p + '"') !== -1);
    }
  });

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/discover-square', run };
