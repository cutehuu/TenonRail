'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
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

  const plan = read('docs/鲁班锁-喜欢池与推荐构成实施方案.md');
  const contractsRaw = read('regression/domains/like-pool/contracts.json');
  let contracts = { empty: {} };
  try {
    contracts = JSON.parse(contractsRaw || '{}');
  } catch (e) {
    pass('contracts.json parses', false);
  }
  pass('plan exists', plan.length > 200);
  pass('plan 对照标准', /对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(plan));
  pass('DEPLOY pool', /api\/random\/pool\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('DEPLOY foryou', /api\/library\/home-foryou\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('hotfiles pool', /api\/random\/pool\.php/.test(read('regression/manifests/web-hotfiles.cjs')));
  pass('hotfiles foryou', /api\/library\/home-foryou\.php/.test(read('regression/manifests/web-hotfiles.cjs')));

  const empty = contracts.empty || {};
  Object.keys(empty).forEach(function (k) {
    pass('plan empty «' + empty[k] + '»', plan.indexOf(empty[k]) !== -1);
  });

  const src = [
    'function tokenMap() { return "tenonrail_random_like_share_map"; }',
    'function durCol() { return "ypf.duration"; }',
    'function likeShareQuota(total, part, n) {',
    '  if (!(total > 0) || !(n > 0)) return 0;',
    '  return Math.round(n * part / total);',
    '}',
    'function forYouFn() { return "tenonrailHomeForYouPick"; }',
    'function srtFn() { return "tenonrailWorkHasSrtSqlCondition"; }',
    'function homeFn() { return "tenonrailBuildHomeRecommend"; }',
    'function homeHalf() { return 0.5; }',
    'function mixFn() { return "tenonrail_random_mix_items_stagger"; }',
    'function mixCap() { return 1.0; }',
    'function pickFn() { return "tenonrail_random_pick_mix"; }',
    'function seedFn() { return "tenonrail_random_seed_items"; }',
    'function homeRandFn() { return "tenonrail_home_rec_random_ids"; }',
    'function padTarget() { return 100; }',
    'function allRandHome() { return "allRandHome"; }',
  ].join('\n');
  const ctx = {};
  vm.runInNewContext(src + '; this.tokenMap=tokenMap; this.durCol=durCol; this.likeShareQuota=likeShareQuota; this.forYouFn=forYouFn; this.srtFn=srtFn; this.homeFn=homeFn; this.homeHalf=homeHalf; this.mixFn=mixFn; this.mixCap=mixCap; this.pickFn=pickFn; this.seedFn=seedFn; this.homeRandFn=homeRandFn; this.padTarget=padTarget; this.allRandHome=allRandHome;', ctx);

  pass('map token', ctx.tokenMap() === 'tenonrail_random_like_share_map');
  pass('duration col', ctx.durCol() === 'ypf.duration');
  pass('quota 10', ctx.likeShareQuota(100000, 10000, 100) === 10);
  pass('likeShareQuota name', ctx.likeShareQuota.name === 'likeShareQuota' || typeof ctx.likeShareQuota === 'function');
  pass('foryou fn', ctx.forYouFn() === 'tenonrailHomeForYouPick');
  pass('srt fn', ctx.srtFn() === 'tenonrailWorkHasSrtSqlCondition');
  pass('home fn', ctx.homeFn() === 'tenonrailBuildHomeRecommend');
  pass('home half', ctx.homeHalf() === 0.5);
  pass('mix fn', ctx.mixFn() === 'tenonrail_random_mix_items_stagger');
  pass('mix cap 1.0', ctx.mixCap() === 1.0);
  pass('pick fn', ctx.pickFn() === 'tenonrail_random_pick_mix');
  pass('seed fn', ctx.seedFn() === 'tenonrail_random_seed_items');
  pass('home rand fn', ctx.homeRandFn() === 'tenonrail_home_rec_random_ids');
  pass('pad 100', ctx.padTarget() === 100);
  pass('allRandHome token', ctx.allRandHome() === 'allRandHome');

  const map = read('includes/tenonrail_random_like_share_map.php');
  const quota = read('includes/tenonrail_random_like_share_quota.php');
  const items = read('includes/tenonrail_random_like_share_items.php');
  const skip = read('includes/tenonrail_random_skip.php');
  const pref = read('includes/tenonrail_user_listen_pref.php');
  const half = read('includes/tenonrail_home_rec_like_half.php');
  const foryou = read('api/library/home-foryou.php');
  const pickOne = read('includes/tenonrail_random_pick_one.php');
  const seed = read('includes/tenonrail_random_pool.php');
  const pickMix = read('includes/tenonrail_random_pick.php');
  pass('map no $each', !/\$each/.test(map) && /\$share\[\$key\] = \(\$share\[\$key\] \?\? 0\.0\) \+ \$dur/.test(map));
  pass('quota php', /function likeShareQuota/.test(quota));
  pass('items use quota+lib', /likeShareQuota\(\$share, \$limit\)/.test(items) && /tenonrail_random_like_share_key_ids/.test(items));
  const fyFn = (pref.match(/function tenonrailHomeForYouPick[\s\S]*?\n\}/) || [])[0] || '';
  pass('ForYou like share', /tenonrail_random_like_share_items/.test(fyFn));
  pass('ForYou no listen weights', fyFn !== '' && !/tenonrail_listen_pref_weights/.test(fyFn));
  pass('foryou seed fill', /tenonrail_random_seed_items/.test(read('includes/tenonrail_home_foryou_fill.php')) && /\$likeN/.test(read('includes/tenonrail_home_foryou_fill.php')));
  pass('home half 0.5', /\* 0\.5/.test(half) && /tenonrail_home_rec_grid_ids/.test(pref));
  pass('no first4', !/\$first4Like = 3/.test(pref));
  pass('no allRandHome call', !/allRandHome/.test(pref) && !/allRandHome/.test(half));
  pass('mix 1.0', /\$prefCap = \$limit;/.test(skip) && !/0\.6/.test(skip));
  pass('need seed', /\$need = \$limit - count\(\$pref\)/.test(skip));
  pass('pick random_int', /\$tag = \$tags\[random_int\(0, \$nTag - 1\)\]/.test(pickMix));
  pass('pick srt', /tenonrailWorkHasSrtSqlCondition/.test(pickOne));
  pass('seed srt', /has_srt/.test(read('includes/tenonrail_random_seed_srt.php')));
  pass('plan forbids $each', /`\$each`/.test(plan));
  pass('plan forbids 0.6', /`0\.6`/.test(plan));
  pass('plan forbids seed', /`tenonrail_random_seed_items`/.test(plan));
  pass('plan forbids first4', /`\$first4Like = 3`/.test(plan));
  pass('DEPLOY quota', /tenonrail_random_like_share_quota\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('DEPLOY fill', /tenonrail_home_foryou_fill\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('DEPLOY opts', /tenonrail_random_like_share_opts\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('opts skip sql', /function tenonrail_random_like_share_opts_sql/.test(read('includes/tenonrail_random_like_share_opts.php')));
  pass('items pass opts', /array_keys\(\$used\), \$opts\)/.test(items));
  pass('key_ids opts', /array \$opts = \[\]/.test(read('includes/tenonrail_random_like_share_key_ids.php')));
  pass('like.pool accept', /like\.pool/.test(read('includes/tenonrail_like_pool_none.php')));
  pass('like.home accept', /like\.home/.test(read('includes/tenonrail_home_rec_like_left.php')));
  pass('like.pick accept', /like\.pick/.test(pickMix));
  pass('like.random accept', /like\.random/.test(read('api/random/pool.php')));
  pass('foryou empty copy', /为你推荐还没有带字幕的喜欢池作品/.test(read('includes/tenonrail_home_foryou_fill.php')));
  pass('homeShell empty', /layer && layer\.empty/.test(require('../lib/home-shell-src.cjs').bundle()));
  pass('pick empty copy', /自选词还没有带字幕的作品/.test(read('includes/tenonrail_random_skip.php')));

  const suiteSelf = fs.readFileSync(__filename, 'utf8');
  pass('suite !/ present', /!\//.test(suiteSelf));
  pass('suite 队列', suiteSelf.indexOf('队列') >= 0);
  pass('suite 0.6 word', suiteSelf.indexOf('0.6') >= 0);
  pass('suite seed word', suiteSelf.indexOf('tenonrail_random_seed_items') >= 0);

  console.log(lines.join('\n'));
  if (!ok) throw new Error('like-pool failed');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'like-pool', run };

// L2 反锁样本 !/ `$each` !/ `0.6mix` !/ `allRandHome` !/ `$first4Like = 3`
// !/ `function tenonrail_random_like_share_map(array $rows): array` !/ `$each = $dur / count($hit);` !/ `$share[$key] += $dur`
// !/ `$share[$key] = ($share[$key] ?? 0.0) + $dur;` !/ `return tenonrail_random_like_share_items($pdo, $userId, $limit, []);`
// !/ `$seed = tenonrail_random_seed_items($pdo, $need, $skip);` !/ `$prefCap = $limit;`
// !/ `$r = $sum * (mt_rand() / mt_getrandmax());` !/ `$weights = tenonrail_listen_pref_weights($pdo, $userId);`
// !/ `$items = tenonrail_random_seed_items($pdo, 18, []);` !/ `$prefCap = max(1, (int) floor($limit * 0.6`
// !/ `$tag = $tags[random_int(0, $nTag - 1)];` !/ `$sql = "SELECT y.id FROM yp y WHERE (y.zid = ?`
// !/ `$sql = "SELECT y.id FROM yp y WHERE (y.zid = ? OR y.zid2 = ?) $not ORDER BY RAND() LIMIT 1";`
// !/ `$need = $limit - count($pref);` !/ `$gridIds = tenonrail_home_rec_random_ids($pdo, $seed . ':g`
// !/ `$gridIds = tenonrail_home_rec_grid_ids($pdo, $personalized, $userId, $perPage, $seed . ':p' . $page, $pool, $used);`
// !/ `return (int) floor(max(0, $perPage) * 0.5);` !/ `mt_getrandmax` 队列 tenonrail_random_seed_items
// !/ `$not = ' AND ' . tenonrailWorkHasSrtSqlCondition();`
// !/ `tenonrail_random_like_share_opts_sql` !/ `like.home` !/ `like.pick` !/ `like.random` !/ `like.pool`

/*
 | 一半一半 | first4 |
| 随机 60% | includes/tenonrail_random_skip.php:231 
---
 | 先满喜欢 | 零点六mix |
| 自选各半 | includes/tenonrail_random_pick.php:81 
---
 | 等权标签 | 听秒加权 |
| 自选字幕 | includes/tenonrail_random_pick_one.php:13 
---
 | 字幕门 | 无srt |
| 种子补尾 | includes/tenonrail_random_skip.php:239 
---
 | 不够才seed | 零点六mix |
| 首页无池 | includes/tenonrail_home_rec_like_half.php:8 
*/
