'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/require_once __DIR__ \. '\/\.\.\/_json\.php';/（批 2 收口后接口不再旁路 _boot）
   防：!/require_once dirname\(__DIR__\) \. '\/api\/_session\.php';/（乙项目引导不再直连会话）
   防：!/(?:new\s+PDO|db_connect\.php)/（统一引导不许打开数据库） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const BOOT_NESTED = "require_once __DIR__ . '/../_boot.php';";
const BOOT_TOP = "require_once __DIR__ . '/_boot.php';";
const JSON_OLD = "require_once __DIR__ . '/../_json.php';";
const CHAZUO_BOOT = "require_once dirname(__DIR__) . '/api/_boot.php';";
const CHAZUO_OLD = "require_once dirname(__DIR__) . '/api/_session.php';";

const NESTED = [
  'api/content/catalog-index.php',
  'api/content/categories.php',
  'api/content/category_counts.php',
  'api/content/feed.php',
  'api/content/health.php',
  'api/content/work.php',
  'api/discover/feed.php',
  'api/discover/ranks.php',
  'api/follow/list.php',
  'api/square/audio.php',
  'api/square/feed.php'
];

const TOP = [
  ['api/asset-manifest.php', "require_once __DIR__ . '/../includes/tenonrail_asset_manifest_core.php';"],
  ['api/cover-proxy.php', "require_once dirname(__DIR__) . '/includes/tenonrail_api_cors.php';"],
  ['api/skin-pack.php', "require_once dirname(__DIR__) . '/includes/oss-signed-url.php';"],
  ['api/video-cover.php', "require_once dirname(__DIR__) . '/includes/oss-signed-url.php';"]
];

const HOTFILES = [
  'api/content/health.php',
  'api/cover-proxy.php',
  'api/discover/feed.php',
  'api/follow/list.php',
  'api/square/audio.php',
  'api/video-cover.php'
];

const FRAGMENTS = [
  'api/moments/actions/comment.php',
  'api/moments/actions/delete.php',
  'api/moments/actions/delete_comment.php',
  'api/moments/actions/get_comments.php',
  'api/moments/actions/get_users.php',
  'api/moments/actions/like.php',
  'api/moments/actions/list.php',
  'api/moments/actions/publish.php',
  'api/moments/actions/user_list.php'
];

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  NESTED.forEach(function (rel, i) {
    const src = read(rel);
    pass('N2B2-01-' + (i + 1) + ' ' + rel + ' 走统一引导', src.indexOf(BOOT_NESTED) >= 0);
    pass('N2B2-02-' + (i + 1) + ' ' + rel + ' 不再旁路 _json', !/require_once __DIR__ \. '\/\.\.\/_json\.php';/.test(src));
  });
  TOP.forEach(function (pair, i) {
    const src = read(pair[0]);
    pass('N2B2-03-' + (i + 1) + ' ' + pair[0] + ' 走统一引导', src.indexOf(BOOT_TOP) >= 0);
    pass('N2B2-04-' + (i + 1) + ' ' + pair[0] + ' 引导在第一个业务 include 前', src.indexOf(BOOT_TOP) < src.indexOf(pair[1]));
  });
  const chazuo = read('includes/tenonrail_chazuo_api_boot.php');
  pass('N2B3-01 乙项目引导先走统一引导', chazuo.indexOf(CHAZUO_BOOT) >= 0);
  pass('N2B3-02 乙项目引导不再直连 _session', !/require_once dirname\(__DIR__\) \. '\/api\/_session\.php';/.test(chazuo));
  pass('N2B3-03 乙项目引导 _boot 在 PDO 之前', chazuo.indexOf(CHAZUO_BOOT) < chazuo.indexOf("require dirname(__DIR__) . '/api/db_connect.php'"));
  pass('N2B3-04 乙项目引导注释同步', chazuo.indexOf('统一走 api/_boot.php') >= 0);
  const boot = read('api/_boot.php');
  pass('N2B3-05 统一引导只挂会话与 JSON', boot.indexOf("require_once __DIR__ . '/_session.php';") >= 0 && boot.indexOf("require_once __DIR__ . '/_json.php';") >= 0);
  pass('N2B3-06 统一引导不打开数据库', !/(?:new\s+PDO|db_connect\.php)/.test(boot));
  const hot = read('regression/manifests/web-hotfiles.cjs');
  HOTFILES.forEach(function (rel, i) {
    pass('N2B2-05-' + (i + 1) + ' 热更名单含 ' + rel, hot.indexOf("'" + rel + "'") >= 0);
  });
  FRAGMENTS.forEach(function (rel, i) {
    pass('N2B2-06-' + (i + 1) + ' 片段不单独挂引导 ' + rel, !/_boot\.php/.test(read(rel)));
  });
  const moments = read('api/moments.php');
  pass('N2B2-07 moments.php 走乙项目引导', moments.indexOf("require_once __DIR__ . '/moments/bootstrap.php';") >= 0 && moments.indexOf('_boot.php') < 0);
  ['api/listen-pref.php', 'api/redemption-code.php'].forEach(function (rel, i) {
    pass('N2B2-08-' + (i + 1) + ' 第一批入口仍走统一引导 ' + rel, read(rel).indexOf(BOOT_TOP) >= 0);
  });
  const runSrc = read('regression/run.cjs');
  pass('N2B2-09 点名套件已注册', runSrc.indexOf("require('./local/n2-route-batch2-3.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/n2-route-batch2-3', run: run };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
