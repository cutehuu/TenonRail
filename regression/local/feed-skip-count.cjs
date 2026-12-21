'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;

/**
 * 发现页免总数。已开刀：两次列表带 skipCount，目录仍计数。
 * 防：!/tenonrailFetchWorksRecorded(true, ['page' => 1, 'perPage' => 8, 'sortField' => 'time', 'sortDir' => 'desc', 'requireSrt' => true]);/ 防发现页最新列表先 COUNT。
 * 防：!/tenonrailFetchWorksRecorded(true, ['page' => 1, 'perPage' => 12, 'sortField' => 'duration', 'sortDir' => 'desc', 'requireSrt' => true]);/ 防发现页热门列表先 COUNT。
 * 第二入口：content/js/discoverRank.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(ROOT, rel || ''), rel), 'utf8');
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
  const feed = read('api/content/feed.php');
  const q = read('includes/media/works_query.php');
  const catalog = read('includes/media/catalog_query.php');
  const hot = read('regression/manifests/web-hotfiles.cjs');
  pass('发现页最新带 skipCount',
    feed.indexOf("tenonrailFetchWorksRecorded(true, ['page' => 1, 'perPage' => 8, 'sortField' => 'time', 'sortDir' => 'desc', 'requireSrt' => true, 'skipCount' => true]);") >= 0);
  pass('发现页热门带 skipCount',
    feed.indexOf("tenonrailFetchWorksRecorded(true, ['page' => 1, 'perPage' => 12, 'sortField' => 'duration', 'sortDir' => 'desc', 'requireSrt' => true, 'skipCount' => true]);") >= 0);
  pass('发现页最新旧调用不再出现',
    feed.indexOf("tenonrailFetchWorksRecorded(true, ['page' => 1, 'perPage' => 8, 'sortField' => 'time', 'sortDir' => 'desc', 'requireSrt' => true]);") < 0);
  pass('发现页热门旧调用不再出现',
    feed.indexOf("tenonrailFetchWorksRecorded(true, ['page' => 1, 'perPage' => 12, 'sortField' => 'duration', 'sortDir' => 'desc', 'requireSrt' => true]);") < 0);
  pass('作品列表函数仍有整表 COUNT',
    q.indexOf('SELECT COUNT(*) FROM yp y LEFT JOIN ypf ON y.id = ypf.id') >= 0);
  pass('skipCount 只在显式键上跳过',
    q.indexOf("if (!empty($options['skipCount']))") >= 0 && q.indexOf('$total = 0;') >= 0);
  pass('目录没有 skipCount', catalog.indexOf('skipCount') < 0);
  pass('热更名单有发现页接口', hot.indexOf("'api/content/feed.php'") >= 0);
  pass('L2 禁旧：!/catalog skipCount/', !/'skipCount'\s*=>\s*true/.test(catalog));
  pass('L2 禁旧：!/isset options page/', !/if\s*\(\s*!\s*isset\(\$options\['page'\]\)\)/.test(q));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/feed-skip-count', run: run };

// 逻辑链必改：'skipCount' => true
// 逻辑链必改：!empty($options['skipCount'])
// 热更名单：'api/content/feed.php'
// 逻辑链必改：$countSql
// 防：!/array_slice/ 防发现页把切成 6 条改掉
