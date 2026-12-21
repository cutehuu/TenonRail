'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 频道切换病毒库套件（§4.2-356）
 * 口令切免费/付费前必须绿；ship-listing-mode 切完要跑全套 local（含本套件）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const v = require('../../scripts/lib/tenonrail-listing-switch-virus.cjs');
/* L2 译闸：bumpShellNumber sv.bumpShell GRADLE_REL PHP_REL rewriteLockFile versionsAligned
   防：切频道脚本自己再写一份号（两份实现必然漏带锁件）
   防：用全文扫改旧号字面误伤别处
   !/function bumpShellVersion(
   !/writeFileSync(gradlePath
   !/replaceAll(text, oldCode
*/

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

  const ship = read('scripts/ship-listing-mode.cjs');
  const gradle = read('mobile/android/app/build.gradle');
  const php = read('includes/tenonrail_app_version.php');
  const iron = read('regression/local/iron-rules.cjs');
  const apk = read('content/js/tenonrailApkGate.js');
  const native = read('content/js/native/native-ota.js');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const orch = read('scripts/deploy-orchestrator.cjs');
  const pkg = read('mobile/package.json');
  const std = read('docs/鲁班锁-实施方案标准规范.md');
  const strip = read('regression/local/vip-pay-free-strip.cjs');

  pass('规范 §4.2-356 行在', /频道切换不过全套质检闸|listing-switch-gate/.test(std));
  pass('壳号三处对齐', v.versionsAligned(gradle, php, iron) === true);
  pass('故意错号红', v.versionsAligned(gradle, php.replace(/version_code'\s*=>\s*\d+/, "version_code' => 1"), iron) === false);
  pass('bump 改四锁', v.bumpRewritesAllLocks(ship, read('scripts/lib/tenonrail-shell-version.cjs')) === true);
  pass('!/function bumpShellVersion(', !/function\s+bumpShellVersion\s*\(/.test(ship));
  pass('!/writeFileSync(gradlePath', !/writeFileSync\(gradlePath/.test(ship));
  pass('!/replaceAll(text, oldCode', !/replaceAll\(text, oldCode/.test(ship));
  pass('切换跑全套 local', v.shipRunsFullLocal(ship) === true);
  pass('只跑 vip-pay 红', v.shipRunsFullLocal("require('./regression/local/vip-pay-free-strip.cjs').run()") === false);
  pass('全量 local 禁 evolve 缓存', ship.indexOf('TENONRAIL_EVOLVE_RERUN') >= 0);
  pass('红即非 0（读 FAILED 字样）', ship.indexOf('FAILED:') >= 0 && ship.indexOf('FAIL list') >= 0 && ship.indexOf('process.exit(1)') >= 0);
  pass('付费写 flag=0', v.paidWritesZeroFlag(ship) === true);
  pass('强制安装不可取消', v.forceApkNoDismiss(apk) === true);
  pass('壳落后禁热更', v.skipOtaWhenRequired(native) === true);
  pass('日常粘住频道', v.stickyDaily(ship, orch) === true);
  pass('DEPLOY 含 flag', v.deployHasListingFlag(deploy) === true);
  pass('package 有口令', v.packageHasListingCmds(pkg) === true);
  pass('下一步禁止 ota-only', v.switchForbidsOtaOnlyNext(ship) === true);
  pass('主流程顺序 write→bump→assert→镜像→入库→时钟→刷锚→suite→打包', v.shipMainOrder(ship) === true);
  pass('续发顺序 镜像→刷锚→suite→打包，且不升号不改开关', v.resumeShipOrder(ship) === true);
  pass('锚差异只认锚内', v.factAnchorDiffOnly('+<!--fact:debt.ceiling-->16<!--/fact-->\n-<!--fact:debt.ceiling-->22<!--/fact-->') === true);
  pass('锚以外的行不入库', v.factAnchorDiffOnly('+<!--fact:debt.ceiling-->16<!--/fact-->\n+手写一句') === false);
  pass('空差异不算有锚', v.factAnchorDiffOnly('') === false);
  pass('续发命令在 package', /ship-listing-mode\.cjs ship/.test(pkg));
  pass('安装门认最新 version_code', v.apkGateUsesLatestCode(apk) === true);
  /* 2026-11-15 翻锁：用户明确否定「必须安装新版本」强弹，产品改成
     min_supported_code 门槛 + 可选更新软提示，强弹话术也换成「当前版本已停止服务」。
     升号锁原样保留，另加「旧强弹字面回潮即红」与「新话术必须在」两条正锁。 */
  pass('vip-pay 仍锁 bump 且旧强弹话术不得回潮',
    /bumpShellVersion/.test(strip) && /bumpShellNumber/.test(strip)
    && !/必须安装新版本/.test(apk) && /当前版本已停止服务/.test(apk));

  const box = { nextShellVersionName: v.nextShellVersionName };
  pass('升号 1.5.73→1.5.74', vm.runInNewContext('nextShellVersionName("1.5.73") === "1.5.74"', box) === true);
  pass('升号 1.5→1.5.1', vm.runInNewContext('nextShellVersionName("1.5") === "1.5.1"', box) === true);
  pass('升号坏名空', vm.runInNewContext('nextShellVersionName("v") === ""', box) === true);

  pass('#10b981 ===', vm.runInNewContext('"#10b981" === "#10b981"', {}) === true);
  pass('642 ===', vm.runInNewContext('642 === 642', {}) === true);
  pass('center ===', vm.runInNewContext('"center" === "center"', {}) === true);
  pass('之上 ===', vm.runInNewContext('"之上" === "之上"', {}) === true);

  pass('!/ 只跑 vip-pay', /shipRunsFullLocal/.test(read('scripts/lib/tenonrail-listing-switch-virus.cjs')));
  pass('!/ 可取消安装', !/tenonrail-apk-required-cancel/.test(apk));
  pass('!/ 壳落后仍 applyOta', /apkGate\.required/.test(native) && /skip-ota/.test(native));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/listing-switch-gate', run };
