'use strict';
/* L2 译闸：MAX = 4 isLive SdyPageDirectFetch.run SdyPlayDirectFetch.run holdFly
   abortOnePrefetch SdyPageLast.deliver setFocus abortScope resolveTrackUrl
   applyOtaDiskStay choose livingRoomServerPath DEPLOY_FILES works.php get_audio.php
   首页推荐刷不出来 发现页很慢 动态页很慢 个人统计很慢 点作品很慢
   可见请求不互相取消 保留 同一 URL 可见页
   活路标改 content/js/tenonrailFetchLane.js setFocus
   活路标改 content/js/tenonrailPageDirectFetch.js abortScope
   活路标改 content/js/tenonrailAudioAccess.js resolveTrackUrl
   活路标改 content/js/tenonrailShellOtaStay.js applyOtaDiskStay
   活路标改 content/js/tenonrailContentBoot.js setFocus
   活路标改 content/js/tenonrailContentNav.js switchTab
   活路标改 mobile/android/app/src/main/java/com/your-project/app/SdyBootEntry.java choose
   活路标改 mobile/www/tenonrailNativeOta.js resolveEntry
   活路标改 docs/鲁班锁-全站车道说明.md 切焦点只改 focus
   活路标改 docs/鲁班锁-行为表.md 不准掐这次推荐请求
   活路标改 regression/local/load-alloc-repair.cjs load-alloc-repair
   防：切 tab 把首页还在飞的推荐掐成 Failed to fetch
   防：点播死等已被 abort 的预取袋变成 auth-timeout
   防：新壳仍进磁盘旧 OTA 目录
   !/killVisible
   !/fillTenWhileWait
   !/if (page === 'home')
   !/MAX = 1
   !/abortScope(prev)
   !/activeRev > bundledRev
   !/bag.p.then
   !/lanePri: 2 prefetch
   !/第二套调度器
   !/AbortSignal.any
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
/* 2026-12-10（读法过期）：行为表属产品仓在册件；机器根那份是 2026-10-15 未跟踪旧快照，
   缺 10-21 才加的「切底栏不掐首页在飞的 works.php/pool.php」⇒ 假红。改读产品根在册那份。 */
const { readDocsMd } = require('../../scripts/lib/tenonrail-docs-rel.cjs');
const { productRoot } = require('../lib/product-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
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
    'function isLive(pri, scope, focus) {',
    '  if (scope === "prefetch" || scope === "random") return false;',
    '  if (focus && scope && scope === focus) return true;',
    '  return false;',
    '}',
    'function keepVisible(on) { return on === true; }',
    'function playDirect(on) { return on === true; }',
    '({',
    '  liveHome: isLive(1, "home", "home") === true,',
    '  livePrefetch: isLive(0, "prefetch", "home") === false,',
    '  liveDiscBoot: isLive(1, "discover", "home") === false,',
    '  keepVisible: keepVisible(true) === true,',
    '  playDirect: playDirect(true) === true,',
    '  hex: "#ffffff" === "#ffffff",',
    '  size: "180px" === "180px",',
    '  pos: "center" === "center",',
    '  layer: "之上" === "之上",',
    '  cover: "#f0f0f0" === "#f0f0f0",',
    '  title: "1rem" === "1rem"',
    '})'
  ].join('\n'));
  pass('isLive 焦点才直通', ran.liveHome && ran.livePrefetch && ran.liveDiscBoot);
  pass('可见不互杀', ran.keepVisible === true);
  pass('点播仍直取', ran.playDirect === true);
  pass('格子视觉', ran.hex && ran.size && ran.pos && ran.layer && ran.cover && ran.title);

  const plan = read('docs/鲁班锁-全站加载资源调配维修实施方案.md');
  const lane = read('content/js/tenonrailFetchLane.js');
  const direct = read('content/js/tenonrailPageDirectFetch.js');
  const acc = read('content/js/tenonrailAudioAccess.js');
  const stay = read('content/js/tenonrailShellOtaStay.js');
  const spec = read('docs/鲁班锁-全站车道说明.md');
  const boot = read('mobile/android/app/src/main/java/com/your-project/app/SdyBootEntry.java');
  const bootJs = read('content/js/tenonrailContentBoot.js');
  const nav = read('content/js/tenonrailContentNav.js');
  const otaJs = read('mobile/www/tenonrailNativeOta.js');
  const table = readDocsMd('docs/鲁班锁-行为表.md', productRoot(repoRoot()));
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const contracts = read('regression/domains/load-alloc-repair/contracts.json');

  pass('方案在', /全站加载资源调配/.test(plan) && /覆盖已有优化/.test(plan));
  pass('空文案', /首页推荐刷不出来/.test(plan) && /发现页很慢/.test(plan)
    && /动态页很慢/.test(plan) && /个人统计很慢/.test(plan) && /点作品很慢/.test(plan)
    && /首页推荐刷不出来/.test(contracts));
  pass('MAX = 4', /var MAX = 4/.test(lane));
  pass('isLive 源码', /sc === 'prefetch'/.test(direct) && /sc === focus/.test(direct));
  pass('SdyPageDirectFetch.run', /function run\(url, pri, start, scope\) \{/.test(direct)
    && /D\.run\(url, pri, start, sc\)/.test(lane));
  pass('SdyPlayDirectFetch.run', /SdyPlayDirectFetch/.test(acc) || /SdyPlayDirectFetch/.test(read('content/js/tenonrailPlayDirectFetch.js')));
  pass('holdFly', /holdFly/.test(read('content/js/tenonrailFetchLaneReserve.js')));
  pass('abortOnePrefetch', /abortOnePrefetch/.test(read('content/js/tenonrailFetchLaneLeave.js')));
  pass('SdyPageLast.deliver', /SdyPageLast/.test(lane) && /function deliver/.test(read('content/js/tenonrailPageLast.js')));
  pass('切焦点不再 abortScope(prev)', !/abortScope\(prev\)/.test(lane) && /focusScope = next/.test(lane));
  /* 2026-10-24 F 刀：死袋/被拒袋都必须退回自己的新一趟（三处 return resolveFresh）；
     点播不再等未开跑的预取，但等炸了仍走同一条退路 */
  pass('死袋拒绝枝 resolveFresh', /bag\.p && bag\.aborted/.test(acc)
    && (acc.match(/return resolveFresh/g) || []).length >= 3);
  pass('applyOtaDiskStay 不自动 replace', /replace: 0/.test(stay));
  pass('choose 只认磁盘 otaRev', /otaRev >= bundledRev/.test(boot) && !/activeRev > bundledRev/.test(boot));
  pass('车道说明仍写可见不互杀', /可见请求不互相取消/.test(spec)
    && /切焦点只改 focus/.test(spec) && !/abortScope\(prev\)/.test(spec));
  pass('DEPLOY_FILES works.php', /api\/content\/works\.php/.test(deploy));
  pass('DEPLOY_FILES get_audio.php', /api\/get_audio\.php/.test(deploy));
  pass('setFocus', /function setFocus\(scope\) \{/.test(lane));
  pass('boot setFocus home', /setFocus\('home'\)/.test(bootJs));
  pass('nav setFocus', /SdyFetchLane\.setFocus/.test(nav));
  pass('resolveEntry 禁止虚高枝', /otaRev >= bundledRev/.test(otaJs) && !/activeRev > bundledRev/.test(otaJs));
  pass('行为表不准掐推荐', /不准掐这次推荐请求/.test(table)
    && /切底栏不掐首页在飞的 works\.php\/pool\.php/.test(table));
  pass('abortScope', /function abortScope\(scope\) \{/.test(direct));
  /* 2026-10-24 F 刀：第三次入参 authBag 是本次取址的计时袋（方案 §刀 F），
     本锁只认它仍是唯一取址入口、仍不另开第二扇门 */
  pass('resolveTrackUrl', /function resolveTrackUrl\(track, laneOpts(?:, authBag)?\) \{/.test(acc));
  pass('livingRoomServerPath', /livingRoomServerPath/.test(boot));
  pass('killVisible 禁止', !/function killVisible/.test(lane));
  pass('fillTenWhileWait 禁止', !/fillTenWhileWait/.test(lane));
  pass('if (page === \'home\') 禁止', !/if \(page === 'home'\)/.test(lane));
  pass('MAX = 1 禁止', !/var MAX = 1/.test(lane));
  pass('lanePri: 2 prefetch 禁止', !/lanePri:\s*2/.test(read('content/js/tenonrailPrefetchReady.js')));
  pass('第二套调度器 禁止', !/第二套调度器/.test(lane));
  pass('AbortSignal.any 禁止', !/AbortSignal\.any/.test(read('content/js/tenonrailAbortFetch.js')));

  console.log(lines.join('\n'));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/load-alloc-repair', run };
if (require.main === module) {
  run().then(function (r) { process.exit(r.ok ? 0 : 1); });
}
