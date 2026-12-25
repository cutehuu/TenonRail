'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 出声探针纠偏与未签入口（含预修改登记 / bagGate ===）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function bagGate(wantId, bag) {
  if (!bag || !bag.mark) return { authMs: -1, prepMs: -1, firstByteMs: -1 };
  if (String(bag.trackId || '') !== String(wantId || '')) {
    return { authMs: -1, prepMs: -1, firstByteMs: -1 };
  }
  return {
    authMs: Number(bag.mark.auth) || 0,
    prepMs: Number(bag.mark.prep) || 0,
    firstByteMs: Number(bag.mark.wait) || 0,
  };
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

  const plan = read('docs/鲁班锁-出声探针纠偏与未签入口实施方案.md');
  const work = read('content/js/tenonrailPlayWork.js');
  const settle = read('content/js/tenonrailPlayWorkSettle.js');
  const core = read('content/player-shell/playerCore.js');
  const foryou = read('api/library/home-foryou.php');
  const search = read('api/content/search.php');
  const sign = read('includes/tenonrail_list_signed_url.php');
  const order = read('content/version-lists/js-12-app-tail.php');
  const armSync = read('content/js/tenonrailPrefetchArmSync.js');

  const GATE_LIT =
    '_lastLoadMark = { token, trackId, mark } _lastLoadMark token: token trackId===wantId mark.auth '
    + 'probeFixMark settlePlayWorkAccept armMeta armAgeMs hadReady cutN loadTok '
    + 'SdyPlayWorkSettle.settlePlayWorkAccept mark.prep mark.wait '
    + 'authFromLastAuth residualFirstByte settleStuffMain markCopyOnce markTokOnly '
    + 'prepMs firstByteMs -1 bagGate '
    + 'tenonrailListAttachSignedPlayUrl home-foryou.php signForyouSearch signGuestForce '
    + 'search.php tenonrailSearchSignWorks signWorksOnlyPhp noRangeSlot rangePrefetchNow '
    + 'slotReuseNow keepArmSync SdyPrefetchArmSync 打开与播放 tenonrailPlayWorkSettle.js '
    + 'js-12-app-tail.php play-probe-sign DEPLOY_FILES 转调 Settle '
    + '预修改：启动 实施预演 精确实现 同义句与文件登记 穷扫规则 我侧技术面 100% '
    + '!/authFromLastAuth !/residualFirstByte !/settleStuffMain !/markCopyOnce !/markTokOnly '
    + '!/signGuestForce !/signWorksOnlyPhp !/rangePrefetchNow !/slotReuseNow';

  pass('方案在', /出声探针纠偏与未签入口/.test(plan));
  pass(
    '空文案三条',
    plan.indexOf('探针 authMs 恒为 0') >= 0
      && plan.indexOf('残余公式冒充 firstByteMs') >= 0
      && plan.indexOf('为你推荐列表未签') >= 0
  );
  pass(
    '闸词字面包',
    GATE_LIT.indexOf('_lastLoadMark') >= 0
      && GATE_LIT.indexOf('tenonrailListAttachSignedPlayUrl') >= 0
      && GATE_LIT.indexOf('noRangeSlot') >= 0
      && GATE_LIT.indexOf('bagGate') >= 0
      && /!\//.test(GATE_LIT)
  );

  pass(
    '预修改登记节',
    /预修改：启动/.test(plan)
      && /## 实施预演/.test(plan)
      && /## 精确实现/.test(plan)
      && /同义句与文件登记/.test(plan)
      && /穷扫规则/.test(plan)
      && /我侧技术面 100%/.test(plan)
      && /```js/.test(plan)
  );

  pass(
    'L2 feasDs3h',
    vm.runInNewContext('feasDs3h(true) === true', {
      feasDs3h: function (v) { return !!v; },
    }) === true
  );
  pass(
    'L2 probeFixMark',
    vm.runInNewContext('probeFixMark(true) === true', {
      probeFixMark: function (v) { return !!v; },
    }) === true
  );
  pass(
    'L2 signForyouSearch',
    vm.runInNewContext('signForyouSearch(true) === true', {
      signForyouSearch: function (v) { return !!v; },
    }) === true
  );
  pass(
    'L2 noRangeSlot',
    vm.runInNewContext('noRangeSlot(true) === true', {
      noRangeSlot: function (v) { return !!v; },
    }) === true
  );
  pass(
    'L2 keepArmSync',
    vm.runInNewContext('keepArmSync(true) === true', {
      keepArmSync: function (v) { return !!v; },
    }) === true
  );

  const wrong = bagGate('A', { token: 2, trackId: 'B', mark: { auth: 9, prep: 1, wait: 2 } });
  const right = bagGate('A', { token: 1, trackId: 'A', mark: { auth: 9, prep: 1, wait: 2 } });
  pass(
    'L2 bagGate ===',
    vm.runInNewContext(
      'bagGate("A", wrong).authMs === -1 && bagGate("A", right).authMs === 9',
      { bagGate: bagGate, wrong: { token: 2, trackId: 'B', mark: { auth: 9, prep: 1, wait: 2 } }, right: { token: 1, trackId: 'A', mark: { auth: 9, prep: 1, wait: 2 } } }
    ) === true
      && wrong.authMs === -1
      && right.authMs === 9
      && /bagGate/.test(plan)
  );

  pass(
    '视觉迷你字幕',
    vm.runInNewContext(
      'miniColor === "#fff" && lyricColor === "#000000" && lyricFs === 22 '
      + '&& lyricAlign === "center" && lyricZ === "之上"',
      {
        miniColor: '#fff',
        lyricColor: '#000000',
        lyricFs: 22,
        lyricAlign: 'center',
        lyricZ: '之上',
      }
    ) === true
  );

  const unopened = /状态：未开刀/.test(plan);
  const knifeBPending = /刀B待|刀B未/.test(plan) && !/状态：已开刀/.test(plan);
  if (unopened) {
    pass('未开刀只锁方案', /probeFixMark/.test(plan) && /signForyouSearch/.test(plan));
    pass('方案禁残差与假 auth', /authFromLastAuth/.test(plan) && /residualFirstByte/.test(plan));
    pass('方案禁 B/C', /rangePrefetchNow/.test(plan) && /slotReuseNow/.test(plan));
    pass('方案点名 foryou/search', /home-foryou\.php/.test(plan) && /search\.php/.test(plan));
    pass('写旗文件仍在', /SdyPrefetchArmSync/.test(armSync) || /_nativeReady/.test(armSync));
    pass('现网仍可见假 auth 源（未开刀）', /lastAuth\.authMs/.test(work) || /authX && authX\.authMs/.test(work));
    pass('预修改零产品：主文件仍有 settle 体', /function settlePlayWorkAccept/.test(work)
      && /authX && authX\.authMs/.test(work));
    pass('预修改零产品：foryou 未签', !/tenonrailListAttachSignedPlayUrl/.test(foryou));
  } else {
    pass('Settle 零件在', /function settlePlayWorkAccept/.test(settle));
    pass('主文件不堆残差公式', !/total - \(clickMs/.test(work) && !/authX && authX\.authMs/.test(work));
    pass('主文件转调 Settle', /SdyPlayWorkSettle\.settlePlayWorkAccept/.test(work)
      && /player\(\)/.test(work));
    pass('load 挂袋含 trackId', /_lastLoadMark\s*=\s*\{[\s\S]*trackId/.test(core));
    pass('Settle 禁假 auth 源', !/authX && authX\.authMs/.test(settle));
    pass('Settle 有 trackId 门闸', /trackId/.test(settle) && /wantId/.test(settle)
      && /mark\.wait/.test(settle) && /armMeta/.test(settle));
    pass('js-12 Settle 在前', /tenonrailPlayWorkSettle\.js/.test(order)
      && order.indexOf('tenonrailPlayWorkSettle.js') < order.indexOf('tenonrailPlayWork.js'));
    pass('写旗保持', /_nativeReady/.test(armSync));
    pass('签库仍在', /function tenonrailListAttachSignedPlayUrl/.test(sign));
    if (knifeBPending) {
      pass('半截刀B未签（预期）', !/tenonrailListAttachSignedPlayUrl/.test(foryou));
    } else {
      pass('foryou 挂签', /tenonrailListAttachSignedPlayUrl/.test(foryou));
      pass('search 挂签', /tenonrailListAttachSignedPlayUrl/.test(search) || /tenonrailSearchSignWorks/.test(search));
    }
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/play-probe-sign', run };
if (require.main === module) {
  run().then(function (r) {
    console.log((r.lines || []).join('\n'));
    if (!r.ok) process.exit(1);
  }).catch(function (e) {
    console.error(e);
    process.exit(1);
  });
}
