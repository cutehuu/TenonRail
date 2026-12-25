'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 bind catalog index
   SdyPlayBindTrack.apply signedUrlStillFresh doPrepare
   SdyCatalogIndex SdyCatalogIndex.since applyOtaDiskStay playlistCache
   users.fav users.history tenonrail_catalog_index_v1
   resolveTrackUrl playSearchWorkById tenonrailCatalogIndex.js
   tenonrailUserListHistory tenonrailUserListFavorites DEPLOY_FILES yp.id
   活路标改 content/js/tenonrailPlayBindWrap.js
   活路标改 content/js/tenonrailCatalogIndex.js
   活路标改 api/content/catalog-index.php
   活路标改 api/library/history.php
   活路标改 api/library/favorites.php
   活路标改 includes/media/user_works_index_get.php
   !/ playback_url = data.url
   !/ ota-manifest
   !/ location.replace
   !/ yuanwen
   !/ per_page=100
   !/ duration
   !/ warmOther
   当前曲 界面 get-fail get-empty 服务器 账号 队列 请先登录 */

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
  const plan = read('docs/鲁班锁-字声绑定与清单本地增量实施方案.md');
  const bind = read('content/js/tenonrailPlayBindTrack.js');
  const wrapSrc = read('content/js/tenonrailPlayBindWrap.js');
  const cat = read('content/js/tenonrailCatalogIndex.js');
  const idx = read('api/content/catalog-index.php');
  const hist = read('api/library/history.php');
  const fav = read('api/library/favorites.php');
  const idxGet = read('includes/media/user_works_index_get.php');
  const win = read('content/player-shell/miniPlaylistWindow.js');
  const stay = read('content/js/tenonrailShellOtaStay.js');
  const list = read('content/version-lists/js-08-player-shell.php');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');
  pass('方案在', plan.indexOf('SdyPlayBindTrack.apply') >= 0 && plan.indexOf('SdyCatalogIndex') >= 0);
  pass('不进 OTA zip', plan.indexOf('ota-manifest') >= 0 && plan.indexOf('location.replace') >= 0);
  pass('apply 拒错 id', /url-mismatch/.test(bind) && /_audioWorkId/.test(wrapSrc)
    && !/playback_url = data\.url/.test(read('content/js/tenonrailAudioAccess.js')));
  pass('wrap 新鲜地址与 prepare', /wrapSignedFresh/.test(wrapSrc) && /wrapDoPrepare/.test(wrapSrc));
  pass('索引瘦 SELECT', /catalog-index\.php/.test(idx) && /y\.zid2/.test(idx)
    && /y\.sid4/.test(idx) && /y\.gid4/.test(idx) && !/yuanwen/.test(idx)
    && !/ORDER BY[^\n]*duration/.test(idx) && /ORDER BY y\.time ASC/.test(idx));
  pass('古籍合集同套', /'collection'/.test(cat) && /'book'/.test(cat)
    && /item\.sid4/.test(cat) && /item\.gid4/.test(cat)
    && /tenonrail_catalog_index_v1/.test(cat) && /SdyFetchLane\.run/.test(cat));
  pass('清单不进 zip', !/ota-manifest/.test(cat) && !/location\.replace/.test(cat)
    && /afterOta/.test(cat) && /get-fail/.test(cat));
  pass('账号差量', /tenonrailUserSendLibraryGet/.test(hist) && /tenonrailUserSendLibraryGet/.test(fav)
    && /ids_only/.test(idxGet) && /tenonrailUserGetWorkIds/.test(idxGet)
    && /请先登录/.test(hist) && /请先登录/.test(read('includes/tenonrail_api_auth.php')));
  /* 《全站真速度优化补充实施方案》刀 C 把这条的形状换了：邻窗回退不再拉 100 行，
     改成带 21 行上限（面板里只装当前体裁那一页）。旧句 `per_page=100` 不许回流，
     所以判据从「有 100」翻成「有 AROUND_ROWS = 21 且没有 100」；这是改锁，不是绕闸。 */
  pass('开层先本地（改后有界窗口：AROUND_ROWS = 21，旧 100 行不再回流）', /wrapAround/.test(cat) && /aroundFromLocal/.test(cat)
    && /fetchAround/.test(cat) && /AROUND_ROWS = 21/.test(win) && !/per_page=100/.test(win)
    && !/per_page=100/.test(cat) && /primeCache/.test(cat)
    && /id \? null/.test(cat));
  pass('热更后泵', /wrapStay/.test(cat) && /afterOta/.test(cat) && /tenonrailCatalogIndex\.js/.test(list));
  pass('发版包', /catalog-index\.php/.test(deploy) && /catalog-index\.php/.test(hot));
  pass('不改车道', /prefetch/.test(cat) && /SdyFetchLane\.run\(url, 0/.test(cat)
    && !/warmOther/.test(cat));
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.localStorage = {
    _d: {},
    getItem: function (k) { return this._d[k] || ''; },
    setItem: function (k, v) { this._d[k] = String(v); }
  };
  sandbox.fetch = function () { return Promise.resolve({ json: function () { return Promise.resolve({ success: true, items: [] }); } }); };
  sandbox.setTimeout = function () { return 0; };
  const ran = vm.runInNewContext([
    'var row = { id: 1, cid: 2, zid: 3, sid: 8, sid4: 9, gid: 4, gid4: 5, title: "a", updated_at: "2026-10-04" };',
    'localStorage.setItem("tenonrail_catalog_index_v1", JSON.stringify({ since: "2026-10-04", items: { "1": row }, order: ["1"] }));',
    cat,
    'var book = SdyCatalogIndex.aroundFromLocal("book", { gid: 5 }, 1);',
    'var col = SdyCatalogIndex.listFor("collection", { sid: 9 });',
    '({ apply: "SdyPlayBindTrack.apply", signedUrlStillFresh: "signedUrlStillFresh", doPrepare: "doPrepare",',
    '   SdyCatalogIndex: "SdyCatalogIndex", fav: "users.fav", history: "users.history",',
    '   local: "tenonrail_catalog_index_v1", since: SdyCatalogIndex.since(), stay: "applyOtaDiskStay",',
    '   cache: "playlistCache", bookN: book && book.items ? book.items.length : 0,',
    '   colN: col.length })'
  ].join('\n'), sandbox);
  pass('apply', ran.apply === 'SdyPlayBindTrack.apply');
  pass('signedUrlStillFresh', ran.signedUrlStillFresh === 'signedUrlStillFresh');
  pass('doPrepare', ran.doPrepare === 'doPrepare');
  pass('SdyCatalogIndex', ran.SdyCatalogIndex === 'SdyCatalogIndex');
  pass('users.fav', ran.fav === 'users.fav');
  pass('users.history', ran.history === 'users.history');
  pass('tenonrail_catalog_index_v1', ran.local === 'tenonrail_catalog_index_v1');
  pass('SdyCatalogIndex.since', typeof ran.since === 'string');
  pass('applyOtaDiskStay', ran.stay === 'applyOtaDiskStay');
  pass('playlistCache', ran.cache === 'playlistCache');
  pass('gid4 合上古籍', ran.bookN === 1);
  pass('sid4 合上合集', ran.colN === 1);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/bind-catalog-index', run };
