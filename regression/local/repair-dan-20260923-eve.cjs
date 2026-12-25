'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 维修单 2026-09-23 晚方案：开刀前锁合同。
 * 合同：docs/鲁班锁-维修单20260923晚实施方案.md
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function exists(rel) {
  return fs.existsSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)));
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

  const planRel = 'docs/鲁班锁-维修单20260923晚实施方案.md';
  const plan = read(planRel);
  pass(
    'repair-dan-20260923-eve plan exists with standard mark',
    exists(planRel) && /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan)
  );
  pass('plan says fog formula is not a fault', /雾公式相关不入库、维修单标不是故障/.test(plan));
  pass('plan says no new PHP DEPLOY_FILES', /DEPLOY_FILES/.test(plan) && /无新 PHP/.test(plan));
  pass('plan 只改不发版 and last APK round', /只改不发版/.test(plan) && /deploy:fast/.test(plan));

  const contracts = read('regression/domains/crash-obs/contracts.json');
  pass('contracts fog.formula.quiet', /雾公式相关不入库、维修单标不是故障/.test(contracts));
  pass('contracts seek.cut.zero', /新作品从 0 秒起播/.test(contracts));
  pass('contracts progress.short.one-row', /短字幕进度与时间同一行/.test(contracts));
  pass('contracts audio.oss-403', /这首暂时播不了/.test(contracts));
  pass('contracts nav.zero-geom', /几何全 0 不当定时钮没了/.test(contracts));

  pass('DEPLOY_FILES still lists get_audio.php', /api\/get_audio\.php/.test(read('scripts/deploy-native-app-server.cjs')));
  pass('web-hotfiles still lists get_audio.php', /api\/get_audio\.php/.test(read('regression/manifests/web-hotfiles.cjs')));

  const vis = read('regression/local/visual-same-spec.json');
  pass('visual pair cut-from-zero', /cut-from-zero/.test(vis) && /pendingSeekSec = null/.test(vis));
  pass('visual pair short progress order', /short-progress-time/.test(vis) && /order: 1/.test(vis));

  pass('engine still clears pendingSeekSec on prepare', /pendingSeekSec = null/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java')));
  pass('playerCore still zeros _nativeTime on load', /this\._nativeTime = 0/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  pass('repair-table fog-hollow is not-bug', /fog-hollow[\s\S]{0,200}not-bug|kind: 'not-bug'[\s\S]{0,400}fog-hollow/.test(read('scripts/tenonrail-repair-table.cjs')));
  pass('accept cloud skips fogFormula persist', /fogFormula/.test(read('content/js/nativePlayerAcceptCloud.js')));
  pass('cutCarry after prepare', /SdyNativePlayDiag\.cutCarry/.test(['tenonrailPlayerUtils','tenonrailPlayerSource','tenonrailPlayerNative','tenonrailPlayerHtml','playerCore'].map(function (n) { return read('content/player-shell/' + n + '.js'); }).join('\n')));
  pass('split layout-zero when not laid out', /layout-zero/.test(read('content/js/nativePlayerAcceptSplit.js')));
  pass('sleep nav-zero needs screenH', /nav-zero[\s\S]{0,80}screenH/.test(read('content/js/nativePlayerAcceptFollow.js')));
  pass('engine error has expiresAt', /expiresAt/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java')));
  pass('split still probes progressInline', /progressInline/.test(read('content/js/nativePlayerAcceptSplit.js')));
  pass('ProgressRow.applyShort still short-only', /SdyProgressRow\.applyShort/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyCockpitChromePart.java')));
  const shortStyle=cssRules(read('content/css/content-app.css'));
  pass('web short progress order 1-2-3', ['#full-time-current','#full-seek-bar','#full-time-duration'].every((item,i)=>
    shortStyle.has('.panel-player:not(.is-long-lyrics) '+item,{order:String(i+1)},'')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/repair-dan-20260923-eve', run };
