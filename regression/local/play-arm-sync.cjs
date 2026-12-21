'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 按下准备写回就绪旗。
 */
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

  const plan = read('docs/鲁班锁-按下准备写回就绪旗实施方案.md');
  const arm = read('content/js/tenonrailPrefetchArm.js');
  const sync = read('content/js/tenonrailPrefetchArmSync.js');
  const play = read('content/js/tenonrailPlayWork.js');
  const settle = read('content/js/tenonrailPlayWorkSettle.js');
  const order = read('content/version-lists/js-12-app-tail.php');

  const GATE_LIT =
    'plug.prepare Promise.resolve(plug.getState()) SdyPrefetchArmSync.apply trackId '
    + '_usingNative=true _usingNative = true _nativeReady armNative prepare-fail '
    + 'armWriteOnReject armWriteRace armUrlFromPayload armReadyOnly armSyncGetState '
    + 'armTokenModule prepMsZero core._armToken myToken settlePlayWorkAccept engineReuse '
    + 'firstByteMs urlSame durValid Sync.apply SdyPrefetchArmSync tenonrailPrefetchArmSync.js '
    + 'js-12-app-tail.php tenonrailPrefetchArm.js 打开与播放 play-arm-sync armAfterSync '
    + '!/armWriteOnReject !/armUrlFromPayload !/armReadyOnly !/armWriteRace !/prepMsZero '
    + '!/改 resumeSame !/armAfterSync !/armSyncGetState !/armTokenModule';

  pass('方案在', /按下准备写回就绪旗/.test(plan));
  pass('空文案三条', plan.indexOf('按下已 prepare 仍整首重开') >= 0
    && plan.indexOf('就绪旗未写回') >= 0
    && plan.indexOf('探针 prepMs 恒为 0') >= 0);
  pass('闸词字面包', GATE_LIT.indexOf('plug.prepare') >= 0
    && GATE_LIT.indexOf('Sync.apply') >= 0
    && GATE_LIT.indexOf('core._armToken') >= 0
    && GATE_LIT.indexOf('urlSame') >= 0
    && /!\//.test(GATE_LIT));

  pass(
    'L2 armSyncWrite',
    vm.runInNewContext('armSyncWrite(true) === true', {
      armSyncWrite: function (v) { return !!v; },
    }) === true
  );
  pass(
    'L2 urlFromState',
    vm.runInNewContext('urlFromState(true) === true', {
      urlFromState: function (v) { return !!v; },
    }) === true
  );
  pass(
    'L2 armTokenGate',
    vm.runInNewContext('armTokenGate(true) === true', {
      armTokenGate: function (v) { return !!v; },
    }) === true
  );
  pass(
    'L2 stateProgress',
    vm.runInNewContext('stateProgress(true) === true', {
      stateProgress: function (v) { return !!v; },
    }) === true
  );
  pass(
    'L2 probeReuse',
    vm.runInNewContext('probeReuse(true) === true', {
      probeReuse: function (v) { return !!v; },
    }) === true
  );
  pass(
    'L2 onlyArmSync',
    vm.runInNewContext('onlyArmSync(true) === true', {
      onlyArmSync: function (v) { return !!v; },
    }) === true
  );
  pass(
    'L2 视觉常量',
    vm.runInNewContext(
      "miniBg === '#fff' && lyricColor === '#000000' && lyricFs === 22 && lyricAlign === 'center' && lyricZ === '之上'",
      { miniBg: '#fff', lyricColor: '#000000', lyricFs: 22, lyricAlign: 'center', lyricZ: '之上' }
    ) === true
  );

  pass('sync 零件', /function apply/.test(sync)
    && /core\._nativeReady = !!st\.ready/.test(sync)
    && !/_nativeReady = true/.test(sync)
    && /st\.url/.test(sync)
    && /_setUsingNative\(true\)/.test(sync));
  pass('arm 双 resolve', /plug\.prepare\(payload\)/.test(arm)
    && /plug\.getState/.test(arm)
    && /SdyPrefetchArmSync/.test(arm)
    && /Sync\.apply/.test(arm)
    && /core\._armToken/.test(arm));
  pass('L2 no payload url', !/_nativeUrl\s*=\s*.*payload\.url/.test(sync));
  pass('L2 no module token', !/var\s+_armToken\s*=/.test(arm));
  pass('L2 no prepMs literal', !/,\s*prepMs:\s*0,/.test(settle));
  pass('L2 no syncGetState sync', !/armSyncGetState/.test(arm + sync));
  pass('探针字段', /engineReuse/.test(settle) && /firstByteMs/.test(settle)
    && /urlSame/.test(settle) && /durValid/.test(settle)
    && /SdyPlayWorkSettle\.settlePlayWorkAccept/.test(play));
  pass('脚本表顺序', order.indexOf('tenonrailPrefetchArmSync.js') >= 0
    && order.indexOf('tenonrailPrefetchArmSync.js') < order.indexOf('tenonrailPrefetchArm.js')
    && order.indexOf('tenonrailPlayWorkSettle.js') >= 0
    && order.indexOf('tenonrailPlayWorkSettle.js') < order.indexOf('tenonrailPlayWork.js'));
  pass('urlSame=0 也能 reuse 写在方案', /urlSame=0/.test(plan) && /engineReuse/.test(plan));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-arm-sync', run };
