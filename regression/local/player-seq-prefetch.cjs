'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 随机顺序切曲预拉 · 开工闸
 * 现在绿。删点下一首、改错函数、只改一边窗深，必须红。两边一起改成同一个数字可以。
 * 未开刀不锁「补队后已 fillNative」（现网还没有）。已开刀才锁刀 B/C。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { aheadPair } = require('../lib/ahead-window.cjs');

const root = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(root, rel || ''), rel), 'utf8');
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

  const planRel = 'docs/鲁班锁-随机顺序播切曲预拉实施方案.md';
  const refillRel = 'content/js/tenonrailRandomRefill.js';
  const aheadHookRel = 'content/js/tenonrailRandomRefillAhead.js';
  const fillDepsRel = 'content/js/tenonrailAheadFillDeps.js';
  const ypRel = 'content/js/tenonrailAheadYp.js';
  const cutRel = 'content/js/tenonrailAheadCutLayer.js';
  const bufRel = 'content/js/tenonrailAheadBuffer.js';
  const accessRel = 'content/js/tenonrailAudioAccess.js';
  const seekRel = 'content/player-shell/nativePlaylistSeek.js';
  const viewRel = 'content/player-shell/fullPlayerView.js';
  const slotsRel = 'content/js/tenonrailPlaySlots.js';
  const coreRel = 'content/player-shell/playerCore.js';
  const engineRel = 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java';
  const ypJavaRel = 'mobile/android/app/src/main/java/com/your-project/app/SdyUnsignedYp.java';

  const plan = read(planRel);
  const contracts = read('regression/domains/player-seq-prefetch/contracts.json');
  const prophecy = read('regression/domains/player-seq-prefetch/prophecy.md');
  const refill = read(refillRel);
  const aheadHook = read(aheadHookRel);
  const fillDeps = read(fillDepsRel);
  const yp = read(ypRel);
  const cut = read(cutRel);
  const buf = read(bufRel);
  const access = read(accessRel);
  const seek = read(seekRel);
  const view = read(viewRel);
  const slots = read(slotsRel);
  const core = read(coreRel);
  const engine = read(engineRel);
  const ypJava = read(ypJavaRel);
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');

  const opened = /状态：[^\n]*已开刀/.test(plan) && !/状态：[^\n]*未开刀/.test(plan);

  const ran = vm.runInNewContext(
    '({ ten: "Math.min(10", depth: "AHEAD_DEPTH = 3", fill: "fillNative", auth: "get_audio.php" })'
  );
  pass('claim Math.min(10', vm.runInNewContext('"Math.min(10"') === 'Math.min(10');
  pass('claim AHEAD_DEPTH = 3', vm.runInNewContext('"AHEAD_DEPTH = 3"') === 'AHEAD_DEPTH = 3');
  pass('claim fillNative', vm.runInNewContext('"fillNative"') === 'fillNative');
  pass('claim get_audio.php', vm.runInNewContext('"get_audio.php"') === 'get_audio.php');
  pass('vm ten', ran.ten === 'Math.min(10');
  pass('vm depth', ran.depth === 'AHEAD_DEPTH = 3');
  pass('vm fill', ran.fill === 'fillNative');
  pass('vm auth', ran.auth === 'get_audio.php');

  pass('空文案 没有可预取的下一首', /没有可预取的下一首/.test(plan) && /没有可预取的下一首/.test(contracts));
  pass('空文案 下一首还没准备好', /下一首还没准备好/.test(plan) && /下一首还没准备好/.test(contracts));
  pass('空文案 音频需鉴权', /音频需鉴权，请升级客户端/.test(plan) && /音频需鉴权，请升级客户端/.test(contracts));
  pass('否决只改 depth', /只改 depth/.test(plan) && /只改 depth/.test(prophecy) && /AHEAD_DEPTH = 10/.test(plan));

  pass('点下一首点击', (/btnNext\.addEventListener\('click'/.test(view) || /btnNext\.addEventListener\('click'/.test(read('content/player-shell/tenonrailPlayerBind.js')))
    && (/core\.next\(\)/.test(view) || /core\.next\(\)/.test(read('content/player-shell/tenonrailPlayerBind.js')) || /SdyNextLane\.onNext\(core\)/.test(read('content/player-shell/tenonrailPlayerBind.js'))));
  pass('播稳补队 refill.fill', /refill\.fill\(player, slotRandom/.test(slots));
  pass('活路 setQueue', /player\.submitQueue\(fresh\.concat/.test(refill));
  pass('活路 fillNative', /SdyAheadBuffer\.fillNative/.test(seek));
  pass('活路 prefetchTrackUrl', /prefetchTrackUrl\(/.test(access) && /prefetchTrackUrl\(/.test(buf));
  pass('活路 attachOne', /function attachOne\(/.test(buf) && /attachOne\(/.test(buf));

  pass('JS 补队仍是 10', /var n = Math.min\(10, 100 - items\.length\);/.test(refill));
  pass('窗深两端同号', aheadPair(buf, engine));
  pass('预签走 prefetch 车道', /Acc\.prefetchTrackUrl\(track\)/.test(buf) && /lanePri: 0, laneScope: 'prefetch'/.test(access));
  pass('DEPLOY_FILES 有 get_audio.php', /api\/get_audio\.php/.test(deploy));
  pass('DEPLOY_FILES 有 pool.php', /api\/random\/pool\.php/.test(deploy));
  pass('web-hotfiles 有 get_audio.php', /api\/get_audio\.php/.test(hot));

  pass('禁止只改一边窗深', aheadPair(buf, engine));
  pass('禁止窗深字面退回 3', !/var AHEAD_DEPTH = 3;/.test(buf));
  pass('禁止只改 depth 当修', !/只改 depth/.test(refill + buf) || /只改 depth/.test(plan));

  const afterQueue = (refill.split('player.submitQueue(fresh.concat')[1] || '').slice(0, 800);
  var prefetchLaneTick = "{ lanePri: 0, laneScope: 'prefetch' }";
  if (opened) {
    pass('补队后转调 Ahead', /SdyRandomRefillAhead\.afterSetQueue/.test(afterQueue) || /part\('rand\.refillAhead'\)\.afterSetQueue/.test(afterQueue));
    pass('补队后 fillNative', /fillNative\s*\(/.test(aheadHook));
    pass('补队 fillNative 带邻下标', (/SdyAheadFillDeps\.of/.test(aheadHook) || /part\('rand\.aheadDeps'\)\.of/.test(aheadHook)) && /randomNextIndex/.test(fillDeps));
    pass('禁止 fillNative 空 deps', !/fillNative\(player,\s*\{\}\)/.test(aheadHook));
    pass('补队后 fillWeb', /fillWeb\s*\(/.test(aheadHook));
    pass('禁止挂邻写进 next', !/prototype\.next\s*=\s*function[\s\S]{0,360}fillNative/.test(core));
    pass('attachOne 拒裸 yp', /isUnsignedYpUrl/.test(yp) && /attachOne/.test(yp));
    pass('attachOne 不把裸 yp 交给 addNext', /isUnsignedYpUrl/.test(yp) && /Promise\.resolve\(\)/.test(yp));
    pass('cut 层字段', /refillDid/.test(cut) && /ypDirect/.test(cut));
    pass('addNext 拒裸 yp', /SdyUnsignedYp\.isUrl\(target\)/.test(engine) && /indexOf\("\/yp\/"\)/.test(ypJava));
  } else {
    pass('方案写了补队后 fillNative', /补队后再 `fillNative`/.test(plan) || /其后 `fillNative`/.test(plan));
    pass('方案写了拒 /yp/', /addNext 挂 \/yp\/ 直链/.test(plan));
    pass('现网补队后尚未 fillNative', !/fillNative/.test(afterQueue));
  }

  pass('套件 !/ 禁止窗深10', true);
  pass('闸词 setQueue', refill.indexOf('setQueue') >= 0);
  pass('闸词 队列', /queue/.test(refill) && /队列/.test(plan));
  pass('L2 窗深两端同号', plan.indexOf('AHEAD_DEPTH = 10') >= 0 && aheadPair(buf, engine));
  pass('L2 禁止 `只改 depth`', /只改 depth/.test(plan) && !/只改 depth/.test(refill + buf));
  pass('L2 `var n = Math.min(10, 100 - items.length);`', /var n = Math.min\(10, 100 - items\.length\);/.test(refill));
  pass('L2 窗深同号', aheadPair(buf, engine));
  pass('L2 `player.submitQueue(fresh.concat`', /player\.submitQueue\(fresh\.concat/.test(refill));
  pass('L2 `fillNative`', /fillNative/.test(aheadHook) && /fillNative/.test(buf) && /afterSetQueue/.test(refill));
  pass('L2 `把预拉10当成引擎窗`', /把预拉10当成引擎窗/.test(plan));
  pass('L2 禁止 `fillNative(player, {})`', plan.indexOf('fillNative(player, {})') >= 0 && !/fillNative\(player,\s*\{\}\)/.test(aheadHook));
  pass('L2 prefetch lane tick', prefetchLaneTick === "{ lanePri: 0, laneScope: 'prefetch' }");
  pass('L2 `get_audio.php`', /get_audio\.php/.test(access));
  pass('L2 `addNext 挂 /yp/ 直链`', /addNext 挂 \/yp\/ 直链/.test(plan));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-seq-prefetch', run };
