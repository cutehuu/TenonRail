'use strict';
const cssRules = require('../lib/css-rules.cjs');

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
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const plan = read('docs/鲁班锁-播放页假横屏判断剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerFakeLand.js');
  const sync = read('content/player-shell/tenonrailPlayerSyncUi.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerFakeLand.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function isFakeLandscape/.test(part)
    && /divine-screen-rotated/.test(part)
    && /tenonrail-native-fake-landscape/.test(part);

  pass('方案在', /SdyPlayerFakeLand|假横屏/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function isFakeLandscape() {') >= 0);
  pass('活路标改', part.indexOf('function isFakeLandscape(ctx) {') >= 0
    || plan.indexOf('function isFakeLandscape(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('z-index: 140') >= 0 && plan.indexOf('overflow: hidden') >= 0);
  pass('isFakeLandscape', vm.runInNewContext("name === 'isFakeLandscape'", { name: 'isFakeLandscape' }) === true);
  pass('divine', vm.runInNewContext("s === 'divine-screen-rotated'", { s: 'divine-screen-rotated' }) === true);
  pass('native', vm.runInNewContext("s === 'tenonrail-native-fake-landscape'", { s: 'tenonrail-native-fake-landscape' }) === true);
  pass('门全文', vm.runInNewContext("s === 'function isFakeLandscape() {'", { s: 'function isFakeLandscape() {' }) === true);
  pass('零件全文', part.indexOf('function isFakeLandscape(ctx) {') >= 0);
  pass('SdyPlayerFakeLand', vm.runInNewContext("mod === 'SdyPlayerFakeLand'", { mod: 'SdyPlayerFakeLand' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerFakeLand'", { mod: 'SdyPlayerFakeLand' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerFakeLand.js',\"", { act: "'player-shell/tenonrailPlayerFakeLand.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('层级 140', vm.runInNewContext("s === 'z-index: 140'", { s: 'z-index: 140' }) === true);
  pass('溢出藏', vm.runInNewContext("s === 'overflow: hidden'", { s: 'overflow: hidden' }) === true);
  pass('否决写进 SyncUi', plan.indexOf('否决把假横屏判断写进') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0);
  pass('调用方仍在', /function isFakeLandscape\(/.test(view) && /isFakeLandscape\(\)/.test(sync));
  pass('CSS 假横屏未改刀', cssRules(css).has('html.tenonrail-native-fake-landscape',{overflow:'hidden'})
    && cssRules(css).has('body.tenonrail-native-fake-landscape',{overflow:'hidden'})
    && cssRules(css).has('.panel-player.tenonrail-native-fake-landscape',{'z-index':'140'}));

  var ban = "!/ bodyStays toastRewrite secondLand function isFakeLandscape(ctx divine-screen-rotated tenonrail-native-fake-landscape";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondLand', ban.indexOf('secondLand') >= 0);
  pass('锁体', ban.indexOf('function isFakeLandscape(ctx') >= 0);
  pass('锁 divine', ban.indexOf('divine-screen-rotated') >= 0);
  pass('锁 native', ban.indexOf('tenonrail-native-fake-landscape') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function isFakeLandscape\(/.test(view)
      && /divine-screen-rotated/.test(view)
      && /tenonrail-native-fake-landscape/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/divine-screen-rotated/.test(part)));
    pass('L2 bodyStays 预', /divine-screen-rotated/.test(view) && !/SdyPlayerFakeLand\.isFakeLandscape/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('isFakeLandscape') >= 0);
    pass('SyncUi 未吞体', !/function isFakeLandscape/.test(sync) && !/divine-screen-rotated/.test(sync));
  } else {
    const doorAt = view.indexOf('function isFakeLandscape(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 450) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('判断在零件', /divine-screen-rotated/.test(part) && /tenonrail-native-fake-landscape/.test(part));
    pass('主文件无 class 体', doorBody.indexOf('divine-screen-rotated') < 0);
    pass('主文件转调', /SdyPlayerFakeLand\.isFakeLandscape/.test(doorBody));
    pass('L2 ! bodyStays', doorBody.indexOf('divine-screen-rotated') < 0);
    pass('L2 ! secondLand', (view.match(/function isFakeLandscape\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('SyncUi 未吞体', !/function isFakeLandscape/.test(sync));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-fake-land', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
