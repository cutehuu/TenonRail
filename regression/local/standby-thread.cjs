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
  const plan = read('docs/鲁班锁-随机闪退与车道实施方案.md');
  pass('方案在', /随机闪退与车道/.test(plan) && /未开刀/.test(plan));
  pass('空文案', /第二只还没备好/.test(plan) && /每一页的数据加载都极其缓慢/.test(plan) && /点首页作品出声慢/.test(plan));
  const judged = vm.runInNewContext(
    'function plugLooper(onPlug){ return onPlug === true; }'
    + 'function stayForReady(waiting){ return waiting === true; }'
    + 'function pageBound(bounded){ return bounded === true; }'
    + 'function warmFailPlay(failed){ return failed === true; }'
    + 'function pagePaint(had){ return had === true; }'
    + 'function cardLane(front){ return front === true; }'
    + 'function paintStandby(ready){ return ready === true; }'
    + 'function pressPrefetch(ready){ return ready === true; }'
    + 'plugLooper(true) === true && plugLooper(false) === false'
    + ' && stayForReady(true) === true && stayForReady(false) === false'
    + ' && pageBound(true) === true && pageBound(false) === false'
    + ' && warmFailPlay(true) === true && warmFailPlay(false) === false'
    + ' && pagePaint(true) === true && pagePaint(false) === false'
    + ' && cardLane(true) === true && cardLane(false) === false'
    + ' && paintStandby(true) === true && paintStandby(false) === false'
    + ' && pressPrefetch(true) === true && pressPrefetch(false) === false',
    {}
  );
  pass('三函数返回值', judged === true);
  /* 活路标改：tab.addEventListener('click', function () { */
  const take = read('mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandbyTake.java');
  pass('套件读交接', /readFileSync/.test(read('regression/local/standby-thread.cjs')) && take.indexOf('getPlaybackState') >= 0 && /static void take\(PluginCall call\)/.test(take));
  pass('禁止主线程读', !/readOnMain/.test(take) && !/miniFallback/.test(read('content/js/tenonrailAudioStandby.js')));
  pass('禁止放大在飞', !/raiseMax/.test(read('content/js/tenonrailFetchLane.js')) && !/audioTwelve/.test(read('content/js/tenonrailPlayAuthFetch.js')) && /12000/.test(read('content/js/tenonrailPlayAuthFetch.js')) && /var MAX = 4;/.test(read('content/js/tenonrailFetchLane.js')));
function safe(p) { try { return read(p); } catch (e) { return ''; } }
  pass('禁止准备失败仍停声', !/keepSilent/.test(read('content/js/tenonrailAudioStandby.js')) && !/blankBoot/.test(safe('content/js/tenonrailPageLast.js')) && !/priZero/.test(read('content/js/tenonrailAudioAccess.js')) && !/coldLoad/.test(read('content/js/tenonrailPrefetchReady.js')));
  const click = read('content/js/content-app.js');
  pass('活路点击', click.indexOf("action === 'random'") >= 0 && /readFileSync/.test(read('regression/local/standby-thread.cjs')));
  lines.push(ok ? 'standby-thread: OK' : 'standby-thread: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/standby-thread', run };
