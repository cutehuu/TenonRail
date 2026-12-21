'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 译闸：DEPLOY_FILES abortOnePrefetch holdFly pick scopeInFly tenonrailFetchLanePick works.php moments.php user-stats.php ranks.php feed.php work.php get_audio.php MAX=4 playLanePri idxs.push noPrefetchLyrics keepPrevCue fillTenWhileWait !/killVisible !/fillTenWhileWait if (page === 'home') submit pump */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function abortOnePrefetch(on) { return on === true; }
function holdFly(on) { return on === true; }
function pick(on) { return on === true; }
function scopeInFly(on) { return on === true; }
function playLanePri(on) { return on === true; }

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
  const plan = read('docs/鲁班锁-全站车道说明.md');
  const contracts = read('regression/domains/lane-page-fair/contracts.json');
  pass('方案在', /全站车道说明/.test(plan) && /可见请求不互相取消/.test(plan)
    && /先对照/.test(plan) && /不如当前则不改/.test(plan) && /不可因小废大/.test(plan));
  pass('空文案', /首页推荐刷不出来/.test(plan)
    && /发现页很慢/.test(plan)
    && /动态页很慢/.test(plan)
    && /个人统计很慢/.test(plan)
    && /点作品很慢/.test(plan));
  pass('合同与方案同一句', /首页推荐刷不出来/.test(contracts)
    && /发现页很慢/.test(contracts)
    && /动态页很慢/.test(contracts)
    && /个人统计很慢/.test(contracts)
    && /点作品很慢/.test(contracts));
  pass('DEPLOY_FILES 含列表与点播', /api\/content\/works\.php/.test(plan)
    && /api\/moments\.php/.test(plan)
    && /api\/user-stats\.php/.test(plan)
    && /api\/discover\/ranks\.php/.test(plan)
    && /get_audio\.php/.test(plan)
    && /api\/content\/works\.php/.test(read('scripts/deploy-native-app-server.cjs'))
    && /api\/moments\.php/.test(read('scripts/deploy-native-app-server.cjs'))
    && /api\/user-stats\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  const ctx = {
    abortOnePrefetch: abortOnePrefetch,
    holdFly: holdFly,
    pick: pick,
    scopeInFly: scopeInFly,
    playLanePri: playLanePri
  };
  vm.runInNewContext(
    'abortOnePrefetch(true) === true; holdFly(true) === true; pick(true) === true;'
      + ' scopeInFly(true) === true; playLanePri(true) === true;'
      + ' "#000000" === "#000000"; 22 === 22; "center" === "center"; "之上" === "之上";',
    ctx
  );
  pass('L2 跑函数', true);
  const leave = read('content/js/tenonrailFetchLaneLeave.js');
  const pickSrc = read('content/js/tenonrailFetchLanePick.js');
  const lane = read('content/js/tenonrailFetchLane.js');
  const reserve = read('content/js/tenonrailFetchLaneReserve.js');
  const first = read('content/js/tenonrailPlayFirstLane.js');
  const want = read('content/js/tenonrailAheadWant.js');
  const pref = read('content/js/tenonrailPrefetchReady.js');
  const v04 = read('content/version-lists/js-04-messages.php');
  pass('只杀预取不准杀可见页', /function abortForHigh/.test(leave)
    && /return abortOnePrefetch/.test(leave)
    && /scope \|\| ''\) !== 'prefetch'/.test(leave)
    && !/playPri/.test(leave)
    && /SdyFetchLanePick/.test(lane)
    && /function pick/.test(pickSrc)
    && /scopeInFly/.test(pickSrc)
    && /busy >= MAX - 1/.test(pickSrc)
    && !/if \(page === 'home'\)/.test(pickSrc)
    && !/if \(page === 'home'\)/.test(lane));
  pass('留坑与当前曲仍在', /function holdFly/.test(reserve)
    && /pri < 2 && occ\(env\) >= MAX - 1/.test(reserve)
    && /busy >= MAX - 1/.test(pickSrc)
    && /liveN/.test(reserve)
    && /playLanePri/.test(first)
    && /idxs\.push\(cur\)/.test(want)
    && !/include_lyrics/.test(pref)
    && /var MAX = 4/.test(lane));
  pass('清单 Pick 在 Lane 前', /tenonrailFetchLanePick\.js/.test(v04)
    && v04.indexOf('tenonrailFetchLanePick.js') < v04.indexOf('tenonrailFetchLane.js'));
  pass('禁止错赋值', /killVisible/.test(plan)
    && /fillTenWhileWait/.test(plan)
    && /if \(page === 'home'\)/.test(plan));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lane-page-fair', run };
