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

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const plan = read('docs/鲁班锁-进页与原生关页实施方案.md');
  const close = read('content/js/nativePlayerClose.js');
  const color = read('content/js/nativePlayerEnterColor.js');
  const bind = read('content/js/tenonrailNativeCloseBind.js');
  const enter = read('content/js/tenonrailNativeEnterColor.js');
  const list = read('content/version-lists/js-02-native-player.php');
  const spec = read('regression/local/ship-spec-lock.cjs');
  const restore = read('scripts/restore-www-twins.cjs');
  pass('方案在', plan.indexOf('进页与关页并一轮') >= 0);
  pass('活路标改', bind.indexOf('关页监听零件桩（方案未开刀）。') >= 0
    && bind.indexOf('function bindNativePlayerUiClosed(env, pageGlobal) {') >= 0
    && enter.indexOf('进页纯色零件桩（方案未开刀）。') >= 0
    && enter.indexOf('function afterBgImage(env, global, id, spec, extras, track, coverUrl) {') >= 0
    && restore.indexOf('已退役') >= 0 && restore.indexOf('copyTwins') < 0);
  pass('体在零件', /function bindNativePlayerUiClosed\(\) \{/.test(close)
    && /SdyNativeCloseBind\.bindNativePlayerUiClosed/.test(close)
    && close.indexOf('已关闭定时') < 0
    && bind.indexOf('已关闭定时') >= 0
    && /function afterBg\(env, global, id, spec, extras, track, coverUrl\) \{/.test(color)
    && /SdyNativeEnterColor\.afterBg/.test(color)
    && color.indexOf('chrome-not-shell') < 0
    && enter.indexOf('chrome-not-shell') >= 0);
  pass('顺序', list.indexOf("'js/tenonrailNativeCloseBind.js',") >= 0
    && list.indexOf("'js/tenonrailNativeCloseBind.js',") < list.indexOf("'js/nativePlayerClose.js',")
    && list.indexOf("'js/tenonrailNativeEnterColor.js',") < list.indexOf("'js/nativePlayerEnterColor.js',")
    && list.indexOf("'js/nativePlayerClose.js',") < list.indexOf("'js/nativePlayerCloseClosed.js',"));
  pass('www 现闸', spec.indexOf('禁止只改 www 拷贝（content 未动且内容不同）') >= 0);
  pass('www 孪生已退役', restore.indexOf('已退役') >= 0 && restore.indexOf('copyTwins') < 0);
  const orch = read('scripts/deploy-orchestrator.cjs');
  const ship = read('scripts/ship-native-app.cjs');
  pass('发版不再 copyTwins', orch.indexOf('copyTwins(repoRoot)') < 0 && ship.indexOf('copyTwins(repoRoot)') < 0);
  pass('纯色签名', enter.indexOf('function afterBg(env, global, id, spec, extras, track, coverUrl) {') >= 0);
  pass('L2 colorIntoClose', !/colorIntoClose/.test(enter));
  pass('L2 bodyStaysSecond', !/bodyStaysSecond/.test(bind));
  pass('L2 wwwHandEdit', !/wwwHandEdit/.test(restore));
  pass('空句', vm.runInNewContext("t === '请更新 App'", { t: missPart(false) }) === true);
  pass('关页门', vm.runInNewContext("n === 'bindNativePlayerUiClosed'", { n: 'bindNativePlayerUiClosed' }) === true);
  pass('进页纯色', vm.runInNewContext("n === 'afterBg'", { n: 'afterBg' }) === true);
  pass('并一轮', vm.runInNewContext("s === '进页与关页并一轮'", { s: '进页与关页并一轮' }) === true);
  pass('www闸句', vm.runInNewContext("s === '禁止只改 www 拷贝'", { s: '禁止只改 www 拷贝' }) === true);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/enter-close-www', run };
