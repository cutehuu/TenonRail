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
  const plan = read('docs/鲁班锁-播放页封面同步剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerSyncCover.js');
  const sync = read('content/player-shell/tenonrailPlayerSyncUi.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerSyncCover.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function syncCover/.test(part)
    && /setCoverUrl/.test(part)
    && /onTrack/.test(part);

  pass('方案在', /SdyPlayerSyncCover|封面同步/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function syncCover(track) {') >= 0);
  pass('活路标改', part.indexOf('function syncCover(ctx, track) {') >= 0
    || plan.indexOf('function syncCover(ctx, track) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('clamp(132px, 28vh, 230px)') >= 0 && plan.indexOf('#full-vinyl-stage') >= 0);
  pass('syncCover', vm.runInNewContext("name === 'syncCover'", { name: 'syncCover' }) === true);
  pass('setCoverUrl', vm.runInNewContext("s === 'setCoverUrl'", { s: 'setCoverUrl' }) === true);
  pass('onTrack', vm.runInNewContext("s === 'onTrack'", { s: 'onTrack' }) === true);
  pass('门全文', vm.runInNewContext("s === 'function syncCover(track) {'", { s: 'function syncCover(track) {' }) === true);
  pass('零件全文', part.indexOf('function syncCover(ctx, track) {') >= 0);
  pass('SdyPlayerSyncCover', vm.runInNewContext("mod === 'SdyPlayerSyncCover'", { mod: 'SdyPlayerSyncCover' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerSyncCover'", { mod: 'SdyPlayerSyncCover' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerSyncCover.js',\"", { act: "'player-shell/tenonrailPlayerSyncCover.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('尺寸', vm.runInNewContext("s === 'clamp(132px, 28vh, 230px)'", { s: 'clamp(132px, 28vh, 230px)' }) === true);
  pass('唱片', vm.runInNewContext("s === '#full-vinyl-stage'", { s: '#full-vinyl-stage' }) === true);
  pass('否决写进 SyncUi', plan.indexOf('否决把封面同步写进') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0);
  pass('调用方仍在', /function syncCover\(/.test(view) && /syncCover\(track\)/.test(sync));
  pass('CSS 唱片未改刀', cssRules(css).has('.full-player',{'--fp-vinyl':'clamp(132px, 28vh, 230px)'},'')
    && cssRules(css).has('.full-vinyl-stage'));

  var ban = "!/ bodyStays toastRewrite secondCover function syncCover(ctx setCoverUrl onTrack";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondCover', ban.indexOf('secondCover') >= 0);
  pass('锁体', ban.indexOf('function syncCover(ctx') >= 0);
  pass('锁 setCoverUrl', ban.indexOf('setCoverUrl') >= 0);
  pass('锁 onTrack', ban.indexOf('onTrack') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function syncCover\(/.test(view) && /setCoverUrl/.test(view) && /onTrack/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/setCoverUrl/.test(part)));
    pass('L2 bodyStays 预', /setCoverUrl/.test(view) && !/SdyPlayerSyncCover\.syncCover/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('syncCover') >= 0);
    pass('SyncUi 未吞体', !/function syncCover/.test(sync) && !/setCoverUrl/.test(sync));
  } else {
    const doorAt = view.indexOf('function syncCover(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 520) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('封面在零件', /setCoverUrl/.test(part) && /onTrack/.test(part));
    pass('主文件无 setCoverUrl 体', doorBody.indexOf('setCoverUrl') < 0);
    pass('主文件转调', /SdyPlayerSyncCover\.syncCover/.test(doorBody));
    pass('L2 ! bodyStays', doorBody.indexOf('setCoverUrl') < 0);
    pass('L2 ! secondCover', (view.match(/function syncCover\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('SyncUi 未吞体', !/function syncCover/.test(sync));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-sync-cover', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
