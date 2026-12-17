'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const OPENED = true;
const openedLock = require('../../scripts/lib/tenonrail-opened-lock.cjs').openedLock;
/* L2 译闸：MAX = 4 holdFly SdyPlayDirectFetch.run cardLane waitHit
   release('home') PlayerCore.prototype.next SdyNextLane.onNext
   _loadWantId trySeekHit missPrepareWant focusScope = next
   cardLane: lane && lane.cardLane
   press: 1
   press: lo.press
   Number(opts.press) === 1
   pressPrefetch
   切焦点只改 focus replace: 0 otaRev >= bundledRev
   DEPLOY_FILES works.php get_audio.php
   首页推荐刷不出来 发现页很慢 动态页很慢 个人统计很慢 点作品很慢
   可见请求不互相取消
   活路标改 content/js/tenonrailPlayDirectFetch.js isPrefetch
   活路标改 content/js/tenonrailAudioAccess.js resolveFresh
   活路标改 content/js/tenonrailCutMissHit.js afterMiss
   活路标改 content/js/tenonrailContentNav.js switchTab
   保持 content/js/tenonrailHomeLaneHold.js shouldRelease
   保持 content/js/tenonrailAudioAccess.js bag.aborted resolveFresh
   onceSeek(plug, id)
   活路标改 content/player-shell/tenonrailPlayerCoreNext.js next
   活路标改 content/js/tenonrailNextLane.js onNext
   活路标改 docs/鲁班锁-全站车道说明.md 切焦点只改 focus
   活路标改 docs/鲁班锁-行为表.md 不准掐这次推荐请求
   活路标改 regression/local/site-speed-opt.cjs site-speed-opt
   防：按下格子鉴权仍进 MAX=4 排队
   防：离开首页把还在飞的 works.php 掐掉
   防：为第一下出声杀掉可见页
   防：点播再进 4 坑
   防：播放页下一首与随机页下一首写成两套 next
   !/killVisible
   !/fillTenWhileWait
   !/if (page === 'home')
   !/MAX = 1
   !/armEngine: 1 画完
   !/fromHomePlay
   !/release('play')
   !/activeRev > bundledRev
   !/abortScope(prev)
   !/第二套调度器
   !/第二套 next
*/
const fs = require('fs');
const path = require('path');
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
  const lane = read('content/js/tenonrailFetchLane.js');
  const admit = read('content/js/tenonrailPlayDirectFetch.js');
  const acc = read('content/js/tenonrailAudioAccess.js');
  const miss = read('content/js/tenonrailCutMissHit.js');
  const hold = read('content/js/tenonrailHomeLaneHold.js');
  const nav = read('content/js/tenonrailContentNav.js');
  const nxt = read('content/player-shell/tenonrailPlayerCoreNext.js');
  const nlane = read('content/js/tenonrailNextLane.js');
  const spec = read('docs/鲁班锁-全站车道说明.md');
  /* 2026-12-10 主人令（按现库对齐）：本刀方案已拆成两份——全站速度优化 + 全站真速度优化补充；
     断言按「两份合读」判，不再把补充分册当成不存在。 */
  const plan = read('docs/鲁班锁-全站速度优化实施方案.md') + '\n' + read('docs/鲁班锁-全站真速度优化补充实施方案.md');
  pass('方案在', /全站速度优化/.test(plan));
  pass('空文案', /首页推荐刷不出来/.test(plan) && /点作品很慢/.test(plan));
  pass('MAX = 4', /var MAX = 4/.test(lane));
  pass('holdFly', /holdFly/.test(lane));
  pass('切焦点不再 abortScope(prev)', /focusScope = next/.test(lane) && !/abortScope\(prev\)/.test(lane));
  pass('SdyPlayDirectFetch.run', /function run\(url, start\)/.test(admit));
  pass('isPrefetch 现网仍把 pri0 当预取', /laneScope === 'prefetch'/.test(admit));
  pass('cardLane 传入 resolveTrackUrl', /cardLane: lane && lane.cardLane/.test(acc));
  pass('cardLane 未进 resolveFresh 现网负锁', !/cardLane:\s*lo\.cardLane/.test(acc));
  pass('waitHit 600', /var maxMs = 600/.test(miss));
  pass('afterMiss 走 waitHit', openedLock(
    OPENED,
    miss,
    /return waitHit\(plug, id\)/,
    /pending \? waitHit\(plug, id\) : onceSeek\(plug, id\)/
  ));
  pass('方案无飞保留 onceSeek', /pending \? waitHit\(plug, id\) : onceSeek/.test(plan));
  pass('方案按下直取认 press', /Number\(opts\.press\) === 1/.test(plan) && !/Number\(opts\.cardLane\) === 1/.test(plan));
  pass('死袋仍 resolveFresh', /bag\.aborted\) return resolveFresh/.test(acc));
  pass('shouldRelease 离开首页可真', /return true/.test(hold));
  pass('switchTab 仍 release home', openedLock(
    OPENED,
    nav,
    /release\('home'\)/,
    function (s) { return s.indexOf("release('home')") < 0 && s.indexOf('box.state.tab = name;') >= 0; }
  ));
  pass('下一首同一条 prototype.next', /PlayerCore.prototype.next/.test(nxt));
  pass('SdyNextLane.onNext', /function onNext\(core\)/.test(nlane));
  pass('车道说明切焦点只改 focus', /切焦点只改 focus/.test(spec));
  pass('killVisible 禁止', !/function killVisible/.test(lane));
  pass('MAX = 1 禁止', !/var MAX = 1/.test(lane));
  pass('第二套调度器 禁止', !/第二套调度器/.test(lane));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/site-speed-opt', run };
if (require.main === module) {
  run().then(function (r) { process.exit(r.ok ? 0 : 1); });
}
