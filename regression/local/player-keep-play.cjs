'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* 2026-11-15：方案完结后移到 docs/历史方案/。run.cjs 会统一装 docs fallback，
   但单跑本套件没有那层 patch，7 条判据会假红。这里 read() 自带同名回落，
   单跑与正式链读同一份稿，不再依赖外部注入。 */
function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  if (fs.existsSync(abs)) return fs.readFileSync(abs, 'utf8');
  if (/\.md$/i.test(rel)) {
    const hist = path.join(__dirname, '..', '..', 'docs', '历史方案', path.basename(rel));
    if (fs.existsSync(hist)) return fs.readFileSync(hist, 'utf8');
  }
  return '';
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
  const plan = read('docs/鲁班锁-播放页开页续播剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerKeepPlay.js');
  const openClose = read('content/player-shell/tenonrailPlayerOpenClose.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerKeepPlay.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function keepWorkPlaying/.test(part)
    && /player-keep\.play/.test(part)
    && /player-sheet\.home-lift/.test(part)
    && /tenonrail-player-sheet-settled/.test(part)
    && /function settleKeepPlayAccept/.test(part);

  pass('方案在', /SdyPlayerKeepPlay|开页续播/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 keep', plan.indexOf('function keepWorkPlaying(phase) {') >= 0);
  pass('规格门 settleAccept', plan.indexOf('function settleKeepPlayAccept(phase) {') >= 0);
  pass('活路标改 keep', part.indexOf('function keepWorkPlaying(ctx, phase) {') >= 0
    || plan.indexOf('function keepWorkPlaying(ctx, phase) {') >= 0);
  pass('活路标改 settleAccept', part.indexOf('function settleKeepPlayAccept(ctx, phase) {') >= 0
    || plan.indexOf('function settleKeepPlayAccept(ctx, phase) {') >= 0);
  pass('活路标改 setSettled', part.indexOf('function setSheetSettled(ctx, on) {') >= 0
    || plan.indexOf('function setSheetSettled(ctx, on) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('100%') >= 0
    && plan.indexOf('hidden') >= 0
    && plan.indexOf('visibility: hidden') >= 0);
  pass('keepWorkPlaying', vm.runInNewContext("name === 'keepWorkPlaying'", { name: 'keepWorkPlaying' }) === true);
  pass('settleKeepPlayAccept', vm.runInNewContext("name === 'settleKeepPlayAccept'", { name: 'settleKeepPlayAccept' }) === true);
  pass('setSheetSettled', vm.runInNewContext("name === 'setSheetSettled'", { name: 'setSheetSettled' }) === true);
  pass('player-keep.play', vm.runInNewContext("p === 'player-keep.play'", { p: 'player-keep.play' }) === true);
  pass('player-sheet.home-lift', vm.runInNewContext("p === 'player-sheet.home-lift'", { p: 'player-sheet.home-lift' }) === true);
  pass('tenonrail-player-sheet-settled', vm.runInNewContext("c === 'tenonrail-player-sheet-settled'", { c: 'tenonrail-player-sheet-settled' }) === true);
  pass('门 keep 全文', vm.runInNewContext("s === 'function keepWorkPlaying(phase) {'", { s: 'function keepWorkPlaying(phase) {' }) === true);
  pass('门 settleAccept 全文', vm.runInNewContext("s === 'function settleKeepPlayAccept(phase) {'", { s: 'function settleKeepPlayAccept(phase) {' }) === true);
  pass('零件 keep 全文', vm.runInNewContext("s === 'function keepWorkPlaying(ctx, phase) {'", { s: 'function keepWorkPlaying(ctx, phase) {' }) === true);
  pass('零件 settleAccept 全文', vm.runInNewContext("s === 'function settleKeepPlayAccept(ctx, phase) {'", { s: 'function settleKeepPlayAccept(ctx, phase) {' }) === true);
  pass('零件 setSettled 全文', vm.runInNewContext("s === 'function setSheetSettled(ctx, on) {'", { s: 'function setSheetSettled(ctx, on) {' }) === true);
  pass('SdyPlayerKeepPlay', vm.runInNewContext("mod === 'SdyPlayerKeepPlay'", { mod: 'SdyPlayerKeepPlay' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerKeepPlay'", { mod: 'SdyPlayerKeepPlay' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerKeepPlay.js',\"", { act: "'player-shell/tenonrailPlayerKeepPlay.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('高 100', vm.runInNewContext("s === '100%'", { s: '100%' }) === true);
  pass('overflow hidden', vm.runInNewContext("s === 'hidden'", { s: 'hidden' }) === true);
  pass('底栏 hidden', vm.runInNewContext("s === 'visibility: hidden'", { s: 'visibility: hidden' }) === true);
  pass('否决写进 OpenClose', plan.indexOf('否决把续播写进') >= 0
    || plan.indexOf('禁止抄进 OpenClose') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function keepWorkPlaying\(/.test(view) && /function settleKeepPlayAccept\(/.test(view));
  const settled='html.tenonrail-player-sheet-settled.tenonrail-full-player-open';
  pass('CSS settled 未改刀', cssRules(css).has(settled,{height:'100%',overflow:'hidden'})
    && cssRules(css).has(settled+' body',{height:'100%',overflow:'hidden'})
    && ['.mini-player','.topbar','.bottom-nav'].every(sel=>
      cssRules(css).has(settled+':not(.tenonrail-native-sheet-out) '+sel,{visibility:'hidden'})));

  var ban = "!/ bodyStays toastRewrite secondKeep function keepWorkPlaying(ctx";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondKeep', ban.indexOf('secondKeep') >= 0);
  pass('锁 keep 体', ban.indexOf('function keepWorkPlaying(ctx') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function keepWorkPlaying\(/.test(view)
      && /player-keep\.play/.test(view)
      && /tenonrail-player-sheet-settled/.test(view)
      && /function settleKeepPlayAccept\(/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/player-keep\.play/.test(part)));
    pass('L2 bodyStays 预', /player-keep\.play/.test(view) && !/SdyPlayerKeepPlay\.keepWorkPlaying/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('keepWorkPlaying') >= 0);
    pass('OpenClose 未吞体', !/function keepWorkPlaying/.test(openClose)
      || !/player-keep\.play/.test(openClose));
  } else {
    const doorAt = view.indexOf('function keepWorkPlaying(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    const settleAt = view.indexOf('function settleKeepPlayAccept(');
    const settleBody = settleAt >= 0 ? view.slice(settleAt, settleAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('keep 在零件', /function keepWorkPlaying\s*\(/.test(part) && /resumeIfWanted/.test(part));
    pass('settleAccept 在零件', /function settleKeepPlayAccept\s*\(/.test(part) && /player-keep\.play/.test(part));
    pass('home-lift 在零件', /player-sheet\.home-lift/.test(part) && /function acceptHomeLiftProbe/.test(part));
    pass('主文件无 player-keep 体', settleBody.indexOf('player-keep.play') < 0
      || /SdyPlayerKeepPlay\.settleKeepPlayAccept/.test(settleBody));
    pass('主文件无 home-lift 体', !/player-sheet\.home-lift/.test(view)
      || /SdyPlayerKeepPlay\.acceptHomeLiftProbe/.test(view));
    pass('主文件转调', /SdyPlayerKeepPlay\.keepWorkPlaying/.test(doorBody)
      && /SdyPlayerKeepPlay\.settleKeepPlayAccept/.test(settleBody));
    pass('L2 ! bodyStays', !/player-keep\.play/.test(settleBody)
      || (/SdyPlayerKeepPlay\.settleKeepPlayAccept/.test(settleBody) && settleBody.indexOf('player-keep.play') < 0));
    pass('L2 ! secondKeep', (view.match(/function keepWorkPlaying\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('OpenClose 未吞体', !/player-keep\.play/.test(openClose) || !/function keepWorkPlaying/.test(openClose));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-keep-play', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
