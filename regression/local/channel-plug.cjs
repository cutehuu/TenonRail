'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8');
}

function sliceFn(src, name) {
  var key = 'function ' + name;
  var at = src.indexOf(key);
  if (at < 0) return '';
  var rest = src.slice(at + key.length);
  var next = rest.search(/\n {0,4}function /);
  if (next < 0) return src.slice(at);
  return src.slice(at, at + key.length + next);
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
    'function paySocket(id) {',
    '  return id === "lantu" ? 1 : 0;',
    '}',
    'function installSocket(on) {',
    '  return on ? 1 : 0;',
    '}',
    '({',
    '  paySocket: paySocket("lantu"),',
    '  installSocket: installSocket(1),',
    '  installOff: installSocket(0)',
    '})'
  ].join('\n'));
  pass('paySocket', ran.paySocket === 1);
  pass('installSocket', ran.installSocket === 1 && ran.installOff === 0);

  var appJs = read('content/js/content-app.js');
  var intro = read('content/js/vipIntroModule.js');
  var shelf = read('api/vip-shelf.php');
  var charge = read('pay/_charge.php');
  var core = read('includes/tenonrail_pay_core.php');
  var notify = read('pay/notify_url.php');
  var apk = read('content/js/tenonrailApkGate.js');
  var native = read('content/js/tenonrailNativeApp.js');
  var deploy = read('scripts/deploy-native-app-server.cjs');
  var plugRel = 'includes/tenonrail_pay_lantu.php';
  var plugAbs = path.join(baseFor(root, plugRel), plugRel);
  var plug = fs.existsSync(plugAbs) ? fs.readFileSync(plugAbs, 'utf8') : '';

  pass('vip button click', appJs.indexOf("box.el.btnProfileVip.addEventListener('click', box.openVipPurchase)") >= 0);
  pass('buy click calls postPay', intro.indexOf('addEventListener') >= 0 && intro.indexOf('postPay(data)') >= 0);
  var postPay = sliceFn(intro, 'postPay');
  var submitAt = postPay.indexOf('form.submit(');
  if (intro.indexOf('paySocket') < 0) {
    pass('submit still posts gateway', submitAt >= 0 && postPay.indexOf('data.gateway') >= 0);
  } else {
    pass('submit asks paySocket first', postPay.indexOf('paySocket') >= 0 && submitAt > postPay.indexOf('paySocket'));
  }

  var gateCall = 'tenonrail_pay_gateway_script(';
  if (plug && shelf.indexOf(gateCall) < 0) {
    pass('gateway moved with plug', shelf.indexOf('gateway') >= 0 && plug.indexOf(gateCall) >= 0);
  } else {
    pass('shelf still names gateway script', shelf.indexOf(gateCall) >= 0);
  }
  pass('charge still starts lantu', charge.indexOf('tenonrail_pay_start_lantu(') >= 0);
  pass('notify still grants', notify.indexOf('tenonrail_pay_fulfill_notify(') >= 0);
  pass('grant sql stays', core.indexOf('UPDATE users SET vip_time = ?, user_level = ? WHERE id = ?') >= 0);
  if (plug) {
    pass('lantu left the grant file', core.indexOf('ltzf.cn') < 0 && plug.indexOf('ltzf.cn') >= 0);
    pass('lantu plug is deployed', deploy.indexOf(plugRel) >= 0);
  } else {
    pass('lantu still in grant file', core.indexOf('ltzf.cn') >= 0 && core.indexOf('function tenonrail_pay_start_lantu') >= 0);
  }
  pass('shelf is deployed', deploy.indexOf('api/vip-shelf.php') >= 0);
  pass('grant file is deployed', deploy.indexOf('includes/tenonrail_pay_core.php') >= 0);

  var installFn = sliceFn(apk, 'installLatestApk');
  var offerFn = sliceFn(apk, 'offerOrAutoApk');
  var resolveFn = sliceFn(apk, 'resolveApkRequired');
  var promptFn = sliceFn(apk, 'showApkRequiredPrompt');
  pass('shell compare stays', resolveFn.indexOf('latest > local') >= 0);
  pass('shell compare does not download', resolveFn.indexOf('openExternalUrl(') < 0);
  pass('confirm click still downloads', promptFn.indexOf('addEventListener') >= 0 && promptFn.indexOf('installLatestApk(') >= 0);
  pass('confirm click closes the dialog', promptFn.indexOf('hideApkRequiredPrompt') >= 0 && promptFn.indexOf('rememberInstallAck') >= 0);
  pass('poll does not reopen an accepted install', offerFn.indexOf('readInstallAck') >= 0);
  var ota = read('content/js/native/native-ota.js');
  var dialogFn = sliceFn(ota, 'otaReloadDialogEl');
  pass('refresh dialog uses the install card', dialogFn.indexOf('#10b981') >= 0 && dialogFn.indexOf('data-tenonrail-ota="ok"') >= 0 && dialogFn.indexOf('#2f6fed') < 0 && dialogFn.indexOf('data-tenonrail-ota="cancel"') >= 0);
  pass('refresh and cancel sit on one row', (function () {
    var cancelAt = dialogFn.indexOf('data-tenonrail-ota="cancel"');
    var okAt = dialogFn.indexOf('data-tenonrail-ota="ok"');
    return dialogFn.indexOf('display:flex') >= 0 && cancelAt >= 0 && okAt > cancelAt;
  })());
  pass('refresh holds playback', ota.indexOf("tenonrail_ota_hold_play") >= 0 && ota.indexOf('np.pause') >= 0);
  if (apk.indexOf('installSocket') < 0) {
    pass('download still calls openExternalUrl(', installFn.indexOf('openExternalUrl(') >= 0);
    pass('offer still calls installLatestApk(', offerFn.indexOf('installLatestApk(') >= 0);
  } else {
    var openAt = installFn.indexOf('openExternalUrl(');
    var askInstall = installFn.indexOf('installSocket');
    var askOffer = offerFn.indexOf('installSocket');
    pass('download asks installSocket before openExternalUrl(', askInstall >= 0 && openAt > askInstall);
    pass('offer asks installSocket before installLatestApk(', askOffer >= 0 && offerFn.indexOf('installLatestApk(') > askOffer);
    var openFn = sliceFn(apk, 'openExternalUrl');
    var plugAt = openFn.indexOf('plug.openExternalUrl(');
    pass('apk link download asks installSocket', openFn.indexOf('installSocket') >= 0 && plugAt > openFn.indexOf('installSocket'));
  }
  pass('page does not name startApkOrInstall', native.indexOf('startApkOrInstall') < 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/channel-plug', run };
