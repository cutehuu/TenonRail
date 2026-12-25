'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function missPart(has) {
  return has ? '' : '请更新 App';
}

/* 契约执行夹具：把桥件真跑一遍（五条壳号/清单形状），字面锁只能证「写过」，这一节证「拒得对」。 */
function runContractShell(src, sc) {
  const seen = { attach: 0, offer: 0, crash: [], pending: 'unset', boundAfter: 'unset' };
  const box = {
    SdyNativeConfig: { isNative: function () { return true; } },
    SdyNativeApk: {
      getInstalledVersionCode: function () { return Promise.resolve(sc.local); },
      offerOrAutoApk: function () { seen.offer += 1; },
      apkGate: { required: true },
    },
    SdyNativeBootstrap: {
      fetchJson: function () {
        return sc.fetchFail ? Promise.reject(new Error('manifest-down')) : Promise.resolve(sc.manifest);
      },
    },
    SdyNativePlayerMode: {
      isNativePlayerUiFlagOn: function () { return false; },
      canOpenNativePlayerUi: function () { return false; },
      nativeOverlayCapable: function () { return false; },
      currentFullModeId: function () { return ''; },
      currentModeWantsNativeUi: function () { return false; },
      isNativePlayerUiAvailable: function () { return false; },
    },
    SdyNativeEngine: { nativePlaybackPlugin: function () { return null; } },
    TenonRailCrashLog: {
      accept: function (probe, extra) { seen.crash.push(String(probe) + '/' + String(extra && extra.reason)); },
    },
    TenonRailNativePlayer: {
      attach: function () { seen.attach += 1; return { attached: true }; },
    },
  };
  box.SdyNativeConfig.nativePart = function (name) {
    if (name === 'native.playerMode') return box.SdyNativePlayerMode;
    if (name === 'native.engine') return box.SdyNativeEngine;
    return null;
  };
  vm.createContext(box);
  vm.runInContext(src, box);
  return new Promise(function (resolve) {
    box.SdyNativePlayerBridge.bindAfterShell();
    seen.pending = box.SdyNativePlayerBridge.bindNativePlayer();
    setTimeout(function () {
      seen.boundAfter = box.SdyNativePlayerBridge.bindNativePlayer();
      resolve(seen);
    }, 0);
  });
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const plan = read('docs/鲁班锁-壳开屏热更剪出实施方案.md');
  const order = read('content/version-lists/js-03-app-shell.php');
  const shell = read('content/js/native/native-splash.js') + read('content/js/native/native-ota.js');
  const splash = read('content/js/tenonrailShellSplash.js');
  const ota = read('content/js/tenonrailShellOtaStay.js');
  const nativeAt = order.indexOf("'js/tenonrailNativeApp.js',");
  const splashAt = order.indexOf("'js/tenonrailShellSplash.js',");
  const otaAt = order.indexOf("'js/tenonrailShellOtaStay.js',");
  pass('方案在', /壳并一轮/.test(plan));
  pass('脚本顺序', splashAt >= 0 && otaAt > splashAt && nativeAt > otaAt);
  pass('活路标改', splash.indexOf('function scheduleHideSplashWhenHomeReady(ctx) {') >= 0
    && ota.indexOf('function applyOtaDiskStay(ctx, result, from) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0 && plan.indexOf('字段空时你看见') >= 0);
  pass('揭开', vm.runInNewContext("n === 'scheduleHideSplashWhenHomeReady'", { n: 'scheduleHideSplashWhenHomeReady' }) === true);
  pass('落盘', vm.runInNewContext("n === 'persistEntryMetaHot'", { n: 'persistEntryMetaHot' }) === true);
  pass('壳并一轮', vm.runInNewContext("n === '壳并一轮'", { n: '壳并一轮' }) === true);
  pass('applyOtaDiskStay', vm.runInNewContext("n === 'applyOtaDiskStay'", { n: 'applyOtaDiskStay' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('不并首页', plan.indexOf('不并进首页') >= 0);
  pass('热更通道', plan.indexOf('deploy:ota-only') >= 0);
  pass('体仍在主文件', /function scheduleHideSplashWhenHomeReady\(\) \{/.test(shell)
    && (/SdyShellSplash\.scheduleHideSplashWhenHomeReady/.test(shell) || /get\('splash\.hide'\)/.test(shell))
    && !/splashHideFrom = 'timeout'/.test(shell)
    && /function applyOtaDiskStay\(result, from\) \{/.test(shell)
    && /SdyShellOtaStay\.applyOtaDiskStay/.test(shell)
    && !/persistEntryMetaHot\(\{/.test(shell));
  pass('桩未吞体', /splashHideScheduled/.test(splash) && /persistEntryMetaHot/.test(ota) && !/location\.replace/.test(ota));
  pass('L2 禁 bodyStays', !/bodyStays/.test(splash) && !/secondSplash/.test(splash) && !/location\.replace/.test(ota));
  pass('L2 禁 secondOta', !/secondOta/.test(ota) && !/toastRewrite/.test(shell));
  const app = read('content/js/tenonrailNativeApp.js');
  const bridge = read('content/js/native/native-player-bridge.js');
  const HELD = 'if (shellContractRefused) {';
  pass('入口改走契约（同一桥件的新出口，不引第二个全局名）',
    app.indexOf('global.SdyNativePlayerBridge.bindAfterShell();') >= 0
    && app.indexOf('global.SdyNativePlayerBridge.bindNativePlayer();') < 0);
  pass('拒绝枝在取 API 之前', bridge.indexOf(HELD) >= 0
    && bridge.indexOf(HELD) < bridge.indexOf('if (nativePlayerApi) {'));
  pass('拒绝枝返回 null 而不是 API', /if \(shellContractRefused\) \{\s*return null;/.test(bridge));
  pass('契约只在壳号不够时拒绝', bridge.indexOf('local < min') >= 0 && bridge.indexOf('below-min') >= 0);
  pass('首包清单不含第二契约件（件数不升）', order.indexOf('tenonrailShellContract.js') < 0);
  pass('L2 禁 契约拒绝枝直接返回 API（挂上旧播放器＝契约失效）',
    !/if \(shellContractRefused\) \{\s*return nativePlayerApi;/.test(bridge));
  pass('L2 禁 入口件里两种挂法并存（＝另开第二套进入）', !/global\.SdyNativePlayerBridge\.bindNativePlayer\(\);/.test(app));
  pass('L2 禁 全局拒绝标记回来（写全局名＝加新边，见 §边成因逐条）', !/if \(global\.__tenonrailShellRefuse\)/.test(bridge));
  pass('取数通道逐字核：走件内 fetchJson 取清单，不在调用方判 res.ok',
    bridge.indexOf("global.SdyNativeBootstrap.fetchJson('api/native-ota-manifest.php')") >= 0
    && bridge.indexOf('function bindAfterShell() {') >= 0
    && !/res && res\.ok/.test(bridge));
  const cRefuse = await runContractShell(bridge, { local: 685, manifest: { min_shell_code: 686 } });
  const cEqual = await runContractShell(bridge, { local: 686, manifest: { min_shell_code: 686 } });
  const cNoMin = await runContractShell(bridge, { local: 685, manifest: {} });
  const cDown = await runContractShell(bridge, { local: 685, manifest: null, fetchFail: true });
  const cUnknown = await runContractShell(bridge, { local: 0, manifest: { min_shell_code: 686 } });
  pass('契约只在壳号不够时拒绝（执行：低于 min_shell 不挂播放器，事后 bind 仍拿不到 API）',
    cRefuse.attach === 0 && cRefuse.boundAfter === null);
  pass('取清单没回来之前不许抢挂（pending 期两种形状都拿不到 API）',
    cRefuse.pending === null && cEqual.pending === null);
  pass('拒绝必须给出升壳路（offerOrAutoApk 恰好一次；照挂时一次都不许）',
    cRefuse.offer === 1 && cEqual.offer === 0 && cNoMin.offer === 0 && cDown.offer === 0);
  pass('拒绝必须留痕（探针 shell-contract.refuse／reason below-min 一条，照挂零条）',
    cRefuse.crash.length === 1 && cRefuse.crash[0] === 'shell-contract.refuse/below-min'
    && cEqual.crash.length === 0 && cNoMin.crash.length === 0);
  pass('壳号等于 min_shell 照挂（等于不算落后，边界不许漂成 <=）',
    cEqual.attach === 1 && cEqual.boundAfter !== null);
  pass('清单没有壳号照挂（min 缺失读成恒拒＝断供，当场红）',
    cNoMin.attach === 1 && cNoMin.boundAfter !== null);
  pass('取清单失败照挂（catch 里改成拒绝＝整批用户挂不上播放器）',
    cDown.attach === 1 && cDown.boundAfter !== null);
  pass('本机壳号取不到（0）照挂（没有读数就不许拒）',
    cUnknown.attach === 1 && cUnknown.boundAfter !== null);
  pass('L2 禁 契约条件被恒真/恒假短路（字面还在、行为已死＝四形退化共同形状）',
    !/if \((?:true|false)[\s)&|]/.test(bridge));
  pass('L2 禁 拒绝枝退化成空壳（摘掉升壳路与探针就只剩一个旗标）',
    !/function refuseOldShell\(local, min\) \{\s*(?:shellContractRefused = true;\s*)?(?:return;?\s*)?\}/.test(bridge));
  const selfSrcShell = read('regression/local/shell-splash-ota.cjs');
  pass('自核源：本件仍逐字读桥件与入口件（读面不被摘走）',
    selfSrcShell.indexOf('content/js/native/native-player-bridge.js') >= 0
    && selfSrcShell.indexOf('content/js/tenonrailNativeApp.js') >= 0);
  pass('自核夹具：五条壳号/清单形状真在跑（夹具被摘回纯 grep＝契约重新没牙）',
    selfSrcShell.indexOf('const cRefuse = await runContractShell(bridge') >= 0
    && selfSrcShell.indexOf('const cUnknown = await runContractShell(bridge') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'shell-splash-ota', run: run };

if (require.main === module) {
  run().then(function (r) { console.log(r.lines.join('\n')); process.exit(r.ok ? 0 : 1); });
}
