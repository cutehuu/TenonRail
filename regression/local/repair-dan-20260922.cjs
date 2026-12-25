'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 维修单 2026-09-22 方案：开刀前锁现网挂钩与 PHP 白名单仍在。
 * 合同：docs/鲁班锁-维修单20260922实施方案.md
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

  const planRel = 'docs/鲁班锁-维修单20260922实施方案.md';
  const plan = read(planRel);
  pass(
    'repair-dan plan exists with standard mark',
    exists(planRel) && /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan)
  );
  pass(
    'plan names DEPLOY_FILES php',
    /api\/redemption-code\.php/.test(plan)
      && /api\/work-statistics\.php/.test(plan)
      && /includes\/tenonrail_referral\.php/.test(plan)
      && /DEPLOY_FILES/.test(plan)
  );

  const closeJs = read('content/js/nativePlayerAcceptClose.js');
  pass('close flash calls env.settleHomeTopChromeAccept', /env\.settleHomeTopChromeAccept\s*\(\s*'close'\s*\)/.test(closeJs));
  pass('AcceptUi still exports settleHomeTopChromeAccept', /settleHomeTopChromeAccept:\s*settleHomeTopChromeAccept/.test(read('content/js/nativePlayerAcceptUi.js')));

  const ref = read('includes/tenonrail_referral.php');
  const bind = read('includes/tenonrail_referral_bind.php');
  pass('referral_ensure still ALTERs users.referrer_name', /ALTER TABLE users ADD COLUMN referrer_name/.test(ref));
  pass('bind checks users.referrer_name before UPDATE', /function tenonrail_users_has_referrer_name/.test(bind)
    && /UPDATE users SET referrer_id = \?, referrer_name = \?/.test(bind));
  pass('DEPLOY_FILES has referral_bind.php', /includes\/tenonrail_referral_bind\.php/.test(read('scripts/deploy-native-app-server.cjs')));

  const stats = read('content/js/tenonrailRepairDanAccept.js');
  pass('work-stat fail writes http', /profile\.work-stat/.test(stats) && /reason:\s*'fail'/.test(stats) && /http:/.test(stats));

  const misJs = read('content/js/tenonrailRepairDanAccept.js');
  pass('mismatch still native-play.buffer', /id-mismatch/.test(misJs) && /native-play\.buffer/.test(misJs));
  pass('mismatch waits showing and clock', /st\.showing/.test(misJs) && /currentTime/.test(misJs));
  pass('mismatchExtra still in cue pack', /function mismatchExtra/.test(read('content/js/nativePlayCuePack.js')));

  pass('short progress still probes progressInline', /progressInline/.test(read('content/js/nativePlayerAcceptSplit.js')));
  pass('Java still reports chromeProgressInline', /chromeProgressInline/.test(read('mobile/android/app/src/main/java/com/your-project/app/SdyOverlayMetrics.java')));

  pass('random settle still keys rPlayW', /rPlayW/.test(read('content/js/nativePlayIronRandom.js')));
  pass('web random still reportUi', /function reportUi/.test(read('content/js/tenonrailRandomWebProbeUi.js')));

  pass('fog-hollow still in AcceptCloud', /fog-hollow/.test(read('content/js/nativePlayerAcceptCloud.js')));
  pass('web fog still activate', /async activate\(manager, context\)/.test(read('content/js/divineModeEarlyInit/plugins/background/volumetricCloudWebGLPlugin.js')));

  pass('readHomeTopChrome still measures catH', /catH/.test(read('content/js/nativePlayerHost.js')));

  const { collectJsFiles } = require('../../scripts/lib/tenonrail-version-js-files.cjs');
  const jsOrder = collectJsFiles(path.join(__dirname, '..', '..'));
  const uiAt = jsOrder.indexOf('js/nativePlayerAcceptUi.js');
  const closeAt = jsOrder.indexOf('js/nativePlayerAcceptClose.js');
  pass('AcceptUi loads before AcceptClose in $jsFiles', uiAt >= 0 && closeAt > uiAt);

  const deploy = read('scripts/deploy-native-app-server.cjs');
  pass('DEPLOY_FILES has redemption-code.php', /api\/redemption-code\.php/.test(deploy));
  pass('DEPLOY_FILES has work-statistics.php', /api\/work-statistics\.php/.test(deploy));
  pass('DEPLOY_FILES has tenonrail_referral.php', /includes\/tenonrail_referral\.php/.test(deploy));

  pass('do not hand-edit www as product', /不要手改|禁止手改|www 是拷贝|导出拷贝/.test(plan));

  return { name: 'repair-dan-20260922', ok: ok, lines: lines };
}

module.exports = { run };
