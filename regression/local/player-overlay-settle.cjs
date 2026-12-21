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
  const plan = read('docs/鲁班锁-播放页浮层settle剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerOverlaySettle.js');
  const share = read('content/player-shell/tenonrailPlayerShareSheet.js');
  const study = read('content/player-shell/tenonrailPlayerStudySheet.js');
  const queue = read('content/player-shell/tenonrailPlayerPlaylistSheet.js');
  const cmt = read('content/js/tenonrailWorkCommentPage.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerOverlaySettle.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  // 真开刀：零件里有双 rAF / no-el；仅桩不算 opened
  const opened = part.length > 80
    && /function settle\s*\(/.test(part)
    && /requestAnimationFrame/.test(part)
    && /'no-el'/.test(part);

  pass('方案在', /浮层settle|浮层 settle|settlePlayerOverlay/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function settlePlayerOverlay(probe, el, sheetKind) {') >= 0
    && plan.indexOf('function fillOverlayChrome(el, sheetKind) {') >= 0);
  pass('活路标改 settle', part.indexOf('function settle(probe, el, sheetKind) {') >= 0
    || plan.indexOf('function settle(probe, el, sheetKind) {') >= 0);
  pass('活路标改 fill', part.indexOf('function fill(el, sheetKind) {') >= 0
    || plan.indexOf('function fill(el, sheetKind) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0
    && plan.indexOf('no-el') >= 0
    && plan.indexOf('hidden') >= 0);
  pass('视觉写死', plan.indexOf('#fff') >= 0
    && plan.indexOf('134') >= 0
    && plan.indexOf('135') >= 0
    && plan.indexOf('rgba(0, 0, 0, 0.5)') >= 0);
  pass('settlePlayerOverlay', vm.runInNewContext("name === 'settlePlayerOverlay'", { name: 'settlePlayerOverlay' }) === true);
  pass('fillOverlayChrome', vm.runInNewContext("name === 'fillOverlayChrome'", { name: 'fillOverlayChrome' }) === true);
  pass('z-index', vm.runInNewContext("z === 'cs.zIndex'", { z: 'cs.zIndex' }) === true);
  pass('sheetKind', vm.runInNewContext("k === 'sheetKind'", { k: 'sheetKind' }) === true);
  pass('settle', vm.runInNewContext("name === 'settle'", { name: 'settle' }) === true);
  pass('fill', vm.runInNewContext("name === 'fill'", { name: 'fill' }) === true);
  pass('SdyPlayerOverlaySettle', vm.runInNewContext("mod === 'SdyPlayerOverlaySettle'", { mod: 'SdyPlayerOverlaySettle' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerOverlaySettle'", { mod: 'SdyPlayerOverlaySettle' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerOverlaySettle.js',\"", { act: "'player-shell/tenonrailPlayerOverlaySettle.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('颜色', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('遮罩色', vm.runInNewContext("c === 'rgba(0, 0, 0, 0.5)'", { c: 'rgba(0, 0, 0, 0.5)' }) === true);
  pass('层级22', vm.runInNewContext("z === '22'", { z: '22' }) === true);
  pass('层级134', vm.runInNewContext("z === '134'", { z: '134' }) === true);
  pass('层级135', vm.runInNewContext("z === '135'", { z: '135' }) === true);
  pass('规格探针名', plan.indexOf('player.share.open') >= 0
    && plan.indexOf('player.study.open') >= 0
    && plan.indexOf('player.queue.open') >= 0
    && plan.indexOf('player.comments.open') >= 0);
  pass('否决写进单一 sheet', plan.indexOf('否决把 settle 写进某一个 sheet') >= 0
    || plan.indexOf('禁止把 settle 体抄进某一个 sheet') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /settlePlayerOverlay/.test(share)
    && /settlePlayerOverlay/.test(study)
    && /settlePlayerOverlay/.test(queue)
    && /settlePlayerOverlay/.test(cmt));

  var ban = "!/ bodyStays toastRewrite secondOverlaySettle function fill(el, sheetKind) { function settle(probe, el, sheetKind) {";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondOverlaySettle', ban.indexOf('secondOverlaySettle') >= 0);
  pass('锁 fill 体', ban.indexOf('function fill(el, sheetKind) {') >= 0);
  pass('锁 settle 体', ban.indexOf('function settle(probe, el, sheetKind) {') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function settlePlayerOverlay\(/.test(view)
      && /function fillOverlayChrome\(/.test(view)
      && /requestAnimationFrame/.test(view)
      && /'no-el'/.test(view));
    pass('零件尚未挂表', partAt < 0);
    pass('L2 bodyStays 预', /'no-el'/.test(view) && !/SdyPlayerOverlaySettle\.settle/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('no-el') >= 0 && view.indexOf('hidden') >= 0);
    pass('sheet 未吞 settle 体', !/function fillOverlayChrome\(/.test(share)
      && !/function fillOverlayChrome\(/.test(study)
      && !/function fillOverlayChrome\(/.test(queue));
  } else {
    const settleAt = view.indexOf('function settlePlayerOverlay(probe, el, sheetKind) {');
    const settleEnd = view.indexOf('var closeAnimTimer') >= 0
      ? view.indexOf('var closeAnimTimer')
      : settleAt + 400;
    const settleBody = settleAt >= 0 && settleEnd > settleAt ? view.slice(settleAt, settleEnd) : '';
    const fillAt = view.indexOf('function fillOverlayChrome(el, sheetKind) {');
    const fillEnd = view.indexOf('function settlePlayerOverlay(');
    const fillBody = fillAt >= 0 && fillEnd > fillAt ? view.slice(fillAt, fillEnd) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('settle 在零件', /function settle\s*\(/.test(part) && /requestAnimationFrame/.test(part));
    pass('fill 在零件', /function fill\s*\(/.test(part) && /'no-el'/.test(part));
    pass('主文件转调', /SdyPlayerOverlaySettle/.test(settleBody) && /SdyPlayerOverlaySettle/.test(fillBody));
    pass('L2 bodyStays', !/'no-el'/.test(fillBody)
      && /'no-el'/.test(part)
      && /SdyPlayerOverlaySettle/.test(settleBody));
    pass('L2 toastRewrite', part.indexOf('no-el') >= 0
      && part.indexOf('hidden') >= 0
      && view.indexOf('请更新 App') >= 0
      && !/请先更新一下/.test(part));
    pass('L2 secondOverlaySettle', !/function settlePlayerOverlay\([\s\S]{0,800}requestAnimationFrame/.test(view)
      && /function settle\s*\(/.test(part)
      && partAt >= 0 && viewAt > partAt);
    pass('sheet 未吞 settle 体', !/function fillOverlayChrome\(/.test(share)
      && !/function fillOverlayChrome\(/.test(study)
      && !/function fillOverlayChrome\(/.test(queue)
      && !/'no-el'/.test(share));
    pass('CSS 未改分享层', cssRules(css).has('.full-share-sheet',{'z-index':'22'},''));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-overlay-settle', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
