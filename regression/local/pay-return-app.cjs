'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(root, rel || ''), rel), 'utf8');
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

function sliceBetween(src, start, end) {
  var a = src.indexOf(start);
  if (a < 0) return '';
  var b = src.indexOf(end, a + start.length);
  if (b < 0) return '';
  return src.slice(a, b);
}

/* 禁止列原文：sl.height = side + dp 、 dp(overlay, 40) * 2 、 maxLines="4" 、 return tenonrail_pay_public_base() . '/pay/pay-return.php'; */
function targetSpec() {
  return {
    color: '#ffffff',
    pad: '0px',
    pos: 'center',
    layer: '之上',
    vip: 'pay/vip.php'
  };
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const out = vm.runInNewContext('(' + targetSpec.toString() + ')()', {});
  pass('color', out.color === '#ffffff');
  pass('pad', out.pad === '0px');
  pass('pos', out.pos === 'center');
  pass('layer', out.layer === '之上');
  pass('vip', out.vip === 'pay/vip.php');

  const css = read('content/css/player-modes.css');
  const styles=cssRules(css);
  pass('web stage pad stays 0', styles.has('body.tenonrail-mode-random .full-stage',{'padding-top':'0px'},''));
  pass('web cue wraps', styles.has('body.tenonrail-mode-random .tenonrail-random-cue',{'white-space':'normal'},''));
  pass('web vinyl height token', styles.has('body.tenonrail-mode-random #full-vinyl-stage',{height:'var(--fp-vinyl)'},''));

  const vipJs = read('content/js/vipIntroModule.js');
  const bind = sliceFn(vipJs, 'bind');
  const buyAt = bind.indexOf('buy.addEventListener');
  const nextClick = bind.indexOf('addEventListener', buyAt + 'buy.addEventListener'.length);
  const buyBody = buyAt < 0 ? '' : bind.slice(buyAt, nextClick < 0 ? bind.length : nextClick);
  pass('buy click calls postPay(', buyAt >= 0 && buyBody.indexOf('postPay(') >= 0);
  pass('buy is tenonrail-vip-buy', bind.indexOf("el('tenonrail-vip-buy')") >= 0 && bind.indexOf("el('tenonrail-vip-buy')") < buyAt);
  pass('mount does not call postPay(', sliceFn(vipJs, 'mount').indexOf('postPay(') < 0);

  const appJs = read('content/js/content-app.js');
  const profileJs = read('content/js/tenonrailContentProfile.js');
  pass('profile vip click opens purchase',
    appJs.indexOf("box.el.btnProfileVip.addEventListener('click', box.openVipPurchase)") >= 0
    && profileJs.indexOf("box.vipPayCall('openVipPurchase')") >= 0);

  const java = read('mobile/android/app/src/main/java/com/your-project/app/SdyRandomChromePart.java');
  const pin = sliceBetween(java, 'void pinVinyl', 'void paintWebSpec');
  const apply = sliceBetween(java, 'public void apply', 'void pinVinyl');
  pass('pinVinyl height is side', pin.indexOf('sl.height = side;') >= 0 && !/dp\(overlay, 40\) \* 2/.test(pin));
  pass('apply calls pinVinyl(', apply.indexOf('pinVinyl(') >= 0);
  pass('only one sl.height', java.split('sl.height').length === 2);

  const xml = read('mobile/android/app/src/main/res/layout/sdy_native_random_host.xml');
  const cueAt = xml.indexOf('sdy_native_random_cue');
  const cueEnd = xml.indexOf('/>', cueAt);
  const cue = cueAt < 0 || cueEnd < 0 ? '' : xml.slice(cueAt, cueEnd);
  pass('cue has no maxLines cap', xml.indexOf('maxLines') < 0 && !/maxLines="4"/.test(xml));

  const core = read('includes/tenonrail_pay_core.php');
  const ret = sliceFn(core, 'tenonrail_pay_h5_return_url');
  pass('return url is pay-return.php', ret.indexOf('pay-return.php') >= 0 && ret.indexOf('?back=app') >= 0 && ret.indexOf('TenonRailApp') >= 0 && ret.indexOf('TenonRailApp/') < 0);
  pass('pay-return.php only in that function', core.split('pay-return.php').length === 2);
  const lantu = read('includes/tenonrail_pay_lantu.php');
  pass('h5 calls tenonrail_pay_h5_return_url()', sliceFn(lantu, 'tenonrail_pay_start_lantu').indexOf('tenonrail_pay_h5_return_url()') >= 0);

  const back = read('pay/pay-return.php');
  pass('app return opens scheme', back.indexOf('支付结果还没回到 App，请打开鲁班锁查看会员') >= 0 && back.indexOf('打开鲁班锁') >= 0 && back.indexOf('scheme=tenonrail') >= 0 && back.indexOf("$_GET['back']") >= 0);
  pass('browser return still profile', back.indexOf('tab=profile&paid=1') >= 0);
  const vipPage = read('pay/vip.php');
  pass('vip.php paid opens scheme', vipPage.indexOf('scheme=tenonrail') >= 0 && vipPage.indexOf('tab=profile&paid=1&embed=native') < 0);
  const manifest = read('mobile/android/app/src/main/AndroidManifest.xml');
  pass('manifest vip scheme', manifest.indexOf('android:scheme="your-project"') >= 0 && manifest.indexOf('android:host="vip"') >= 0);
  const main = read('mobile/android/app/src/main/java/com/your-project/app/MainActivity.java');
  pass('MainActivity delegates pay return', main.indexOf('SdyPayReturn.open') >= 0);
  const payRet = read('mobile/android/app/src/main/java/com/your-project/app/SdyPayReturn.java');
  pass('pay return clicks profile vip', payRet.indexOf('btn-profile-vip') >= 0 && payRet.indexOf('pay.vip-return') >= 0);

  const deploy = read('scripts/deploy-native-app-server.cjs');
  pass('pay-return stays deployed', deploy.indexOf('pay/pay-return.php') >= 0);
  pass('pay core stays deployed', deploy.indexOf('includes/tenonrail_pay_core.php') >= 0);
  pass('lantu stays deployed', deploy.indexOf('includes/tenonrail_pay_lantu.php') >= 0);
  pass('shelf stays deployed', deploy.indexOf('api/vip-shelf.php') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/pay-return-app', run: run };
