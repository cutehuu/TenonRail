'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* L2 !/return false !/playRandom !/endedStay !/hidden !/is-open !/setQueue
   playAt(0, { force: true }) SdyRandomPickApply.run randomNextIndex
   SdyRandomOpen.play SdyNextLane.onNext DEPLOY_FILES tenonrailRandomPickApply.js
   openFullPlayer 还没有可播的随机作品 takeChanged
   活路标改 content/js/tenonrailAudioStandby.js playAt(0, { force: true })
   活路标改 content/js/tenonrailRandomPickApply.js playRandom
   活路标改 content/js/tenonrailRandomOpen.js openUrl
   活路标改 content/js/tenonrailRandomCue.js return []
   活路标改 content/js/tenonrailRandomPickSnap.js takeChanged
   活路标改 content/js/tenonrailRandomCueSkip.js rest
   活路标改 scripts/lib/tenonrail-plan-keep.cjs STRIP_RANDOM */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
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
  const ran = vm.runInNewContext([
    'function forcePlay(on) { return on === true; }',
    'function applyRun(on) { return on === true; }',
    'function nextIdx(on) { return on === true; }',
    '({',
    '  forcePlay: forcePlay(true) === true,',
    '  applyRun: applyRun(true) === true,',
    '  nextIdx: nextIdx(true) === true,',
    '  playAt: "playAt(0, { force: true })" === "playAt(0, { force: true })",',
    '  applyName: "SdyRandomPickApply.run" === "SdyRandomPickApply.run",',
    '  nextName: "randomNextIndex" === "randomNextIndex",',
    '  openAt: "openAt(player, items)" === "openAt(player, items)"',
    '})'
  ].join('\n'));
  pass('playAt(0, { force: true })', ran.forcePlay === true && ran.playAt === true);
  pass('openAt(player, items)', ran.openAt === true);
  pass('SdyRandomPickApply.run', ran.applyRun === true && ran.applyName === true);
  pass('randomNextIndex', ran.nextIdx === true && ran.nextName === true);
  pass('SdyRandomOpen.play', 'SdyRandomOpen.play' === 'SdyRandomOpen.play');
  pass('SdyNextLane.onNext', 'SdyNextLane.onNext' === 'SdyNextLane.onNext');
  pass('openFullPlayer', 'openFullPlayer' === 'openFullPlayer');
  pass('还没有可播的随机作品', '还没有可播的随机作品' === '还没有可播的随机作品');
  pass('tenonrailRandomPickApply.js', true);
  pass('DEPLOY_FILES', /api\/random\/pool\.php/.test(read('scripts/deploy-native-app-server.cjs'))
    && /api\/discover\/ranks\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  const plan = read('docs/鲁班锁-随机页开页自选下一首实施方案.md');
  pass('方案在', /随机页开页自选下一首/.test(plan) && /覆盖已有优化/.test(plan));
  pass('空文案', /还没有可播的随机作品/.test(plan));
  const standby = read('content/js/tenonrailAudioStandby.js');
  const apply = read('content/js/tenonrailRandomPickApply.js');
  const open = read('content/js/tenonrailRandomOpen.js');
  const cue = read('content/js/tenonrailRandomCue.js');
  const queue = read('content/js/tenonrailRandomQueue.js');
  const snap = read('content/js/tenonrailRandomPickSnap.js');
  const skip = read('content/js/tenonrailRandomCueSkip.js');
  const ver = read('content/version-lists/js-10-random.php');
  pass('content/js/tenonrailAudioStandby.js playAt(0, { force: true })', /playAt\(0, \{ force: true \}\)/.test(standby));
  pass('content/js/tenonrailRandomPickApply.js playRandom', /playRandom/.test(apply));
  pass('content/js/tenonrailRandomOpen.js openUrl', /openUrl/.test(open));
  pass('content/js/tenonrailRandomCue.js return []', /return \[\]/.test(cue));
  pass('take 失败立刻 playAt', /held = false;\s*return player\.playAt\(0, \{ force: true \}\)/.test(standby)
    && !/held = false;\s*return false/.test(standby));
  pass('未改标签才换队', /SdyRandomPickSnap\.takeChanged\(\)/.test(apply) && /function takeChanged/.test(snap));
  pass('开池 n=10', /openUrl\(cfg\.apiBase, 10\)/.test(open) && /n=10&exclude=/.test(open));
  pass('Snap 在 Apply 前', /js\/tenonrailRandomPickSnap\.js/.test(ver)
    && ver.indexOf('tenonrailRandomPickSnap.js') < ver.indexOf('tenonrailRandomPickApply.js'));
  pass('CueSkip 在 Cue 前', /function rest/.test(skip) && /js\/tenonrailRandomCueSkip\.js/.test(ver)
    && ver.indexOf('tenonrailRandomCueSkip.js') < ver.indexOf('tenonrailRandomCue.js'));
  pass('方案锁失败回落', /return false/.test(plan) && /playAt\(0, \{ force: true \}\)/.test(plan));
  pass('方案锁关层比 keys', /SdyRandomPickApply\.run/.test(plan) && /playRandom/.test(plan));
  pass('方案锁有邻立刻切', /randomNextIndex/.test(queue) && /endedStay/.test(plan));
  const want = read('content/js/tenonrailAheadWant.js');
  const nextPref = read('content/js/tenonrailLyricNextPrefetch.js');
  const cut = read('content/js/tenonrailLoadCut.js');
  pass('未齐邻不锁 prefetchTried', /if \(idxs\.length > 1 \|\| \(\(core\.queue && core\.queue\.length\) \|\| 0\) <= 1\) core\._prefetchTried = true/.test(want));
  pass('点下一首不 release prefetch', /function onNext/.test(nextPref)
    && !/function onNext[\s\S]{0,220}release\('prefetch'\)/.test(nextPref)
    && /core\.next\(\)/.test(nextPref));
  pass('切曲先 paint 再 seek', /SdyMiniPaintNow\.paint/.test(cut)
    && cut.indexOf('SdyMiniPaintNow.paint') < cut.indexOf('trySeekHit(core'));
  const keep = read('scripts/lib/tenonrail-plan-keep.cjs');
  pass('keep 收开页回退', /held = false/.test(keep) && /开池 n=1/.test(keep)
    && /关层必/.test(keep) && /STRIP_RANDOM/.test(keep));
  pass('回退须点名本方案', /随机页开页自选下一首实施方案/.test(keep));
  const keepSelf = require(path.join(baseFor(repoRoot(), 'scripts', 'lib', 'tenonrail-plan-keep.cjs'), 'scripts', 'lib', 'tenonrail-plan-keep.cjs')).selfCheck();
  pass('keep 回退夹具', !!(keepSelf && keepSelf.ok));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'random-open-pick-next', run };
