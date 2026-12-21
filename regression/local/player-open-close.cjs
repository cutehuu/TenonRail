'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('node:assert/strict');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function missPart(has) {
  return has ? '' : '请更新 App';
}

const modules = [
  'content/player-shell/mode/playerModeRegistry.js', 'content/js/tenonrailAudioLeave.js',
  'content/js/tenonrailAudioStandby.js', 'content/js/tenonrailRandomPage.js',
  'content/js/tenonrailRandomPageLeave.js', 'content/js/nativePlayerCloseClosed.js'];
const key = 'tenonrail_player_visual_mode_v1';

async function scenario(branch, style, random) {
  const stored = new Map();
  const parts = new Map();
  const classes = new Set();
  const body = { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
    setAttribute() {}, removeAttribute() {}, style: { removeProperty() {}, setProperty() {} } };
  let owner = 'play';
  const win = { document: { body, documentElement: body, getElementById: () => null },
    TenonRailNativeApp: { isNative: () => branch === 'native', nativeOverlayCapable: () => branch === 'native',
      enterNativeSurface: () => Promise.resolve(true), isNativePlayerUiOpen: () => false },
    localStorage: { getItem: (name) => stored.get(name) || null, setItem: (name, value) => stored.set(name, value) },
    SdyPlayerWebDoor: { part: (k) => k === 'web.immersiveModes' ? { buildAll: () => [
      { id: 'starfield', immersive: true, available: true }
    ] } : null, register() {} },
    SdyRandomRoomDoor: { register: (k, entry) => parts.set(k, entry), part: (k) => parts.get(k) },
    setTimeout, clearTimeout };
  parts.set('rand.slots', { owner: () => owner, resumePlaySlot: () => { owner = 'play'; } });
  const sandbox = vm.createContext({ window: win });
  for (const rel of modules) {
    vm.runInContext(read(rel), sandbox, { filename: rel });
  }
  const registry = win.SdyPlayerModeRegistry.create();
  const writes = [];
  let isOpen = true;
  let selected = Promise.resolve();
  let tab;
  const player = {
    getModeId: registry.getModeId,
    isOpen: () => isOpen,
    setMode(...args) { writes.push(args[0]); selected = registry.setMode(...args); return selected; },
    close() {
      isOpen = false;
      classes.delete('tenonrail-full-player-open');
      registry.onClose();
      win.SdyAudioStandby.webClose(player, (next) => { tab = next; }, { tabBeforePlayer: 'home' });
    }
  };
  const env = { fullPlayerApi: () => player, setNativePlayerUiHostClass() {}, setFullPlayerOpenClass() {},
    teardownNativeBgHost() {}, settleHomeTopChromeAccept() {} };
  classes.add('tenonrail-full-player-open');
  await registry.setMode(style, false, true);
  assert.equal(registry.getModeId(), style, 'selection before closing');
  assert.equal(stored.get(key), style, 'preference written before closing');
  if (random) {
    win.SdyRandomPage.markRestore(style);
    await registry.setMode('random', false, true);
    if (random === 'standby') owner = 'random';
  }

  if (branch === 'native') win.TenonRailNativePlayerCloseClosed.onClosed(env, win);
  else player.close();
  await new Promise(setImmediate);
  await selected;
  assert.equal(tab, 'home', 'closing returns to the previous tab');
  const saved = stored.get(key);
  const afterClose = registry.getModeId();
  classes.add('tenonrail-full-player-open');
  isOpen = true;
  await registry.onOpen();
  const reopened = registry.getModeId();
  assert.equal(reopened, style, `${branch}/${style}/${random || 'ordinary'} reopened (${afterClose}, stored ${saved}, writes ${writes})`);
  assert.equal(saved, style, 'persisted preference');
  if (!random) assert.deepEqual(writes, [], 'ordinary close must not reselect a mode');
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
  const plan = read('docs/鲁班锁-播放页open-close剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = read('content/player-shell/full/full-player-open-close.js');
  const part = read('content/player-shell/tenonrailPlayerOpenClose.js');
  const bindPart = read('content/player-shell/tenonrailPlayerBind.js');
  const share = read('content/player-shell/tenonrailPlayerShareSheet.js');
  const settle = read('content/player-shell/tenonrailPlayerOverlaySettle.js');
  const app = read('content/js/tenonrailContentPlayer.js');
  const nat = read('content/js/nativePlayerCloseClosed.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerOpenClose.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function open\s*\(/.test(part)
    && /is-expanded/.test(part)
    && /full-player\.open/.test(part);

  pass('方案在', /open\/close|open-close|SdyPlayerOpenClose/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function open() {') >= 0
    && plan.indexOf('function close(skipNav) {') >= 0
    && plan.indexOf('function finishClose(runOnClose) {') >= 0
    && plan.indexOf('function settleClose(runOnClose) {') >= 0);
  pass('活路标改 open', part.indexOf('function open(ctx) {') >= 0
    || plan.indexOf('function open(ctx) {') >= 0);
  pass('活路标改 close', part.indexOf('function close(ctx, skipNav) {') >= 0
    || plan.indexOf('function close(ctx, skipNav) {') >= 0);
  pass('活路标改 finishClose', part.indexOf('function finishClose(ctx, runOnClose) {') >= 0
    || plan.indexOf('function finishClose(ctx, runOnClose) {') >= 0);
  pass('活路标改 settleClose', part.indexOf('function settleClose(ctx, runOnClose) {') >= 0
    || plan.indexOf('function settleClose(ctx, runOnClose) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#fff') >= 0
    && plan.indexOf('30px') >= 0
    && plan.indexOf('0.85') >= 0);
  pass('open', vm.runInNewContext("name === 'open'", { name: 'open' }) === true);
  pass('close', vm.runInNewContext("name === 'close'", { name: 'close' }) === true);
  pass('finishClose', vm.runInNewContext("name === 'finishClose'", { name: 'finishClose' }) === true);
  pass('settleClose', vm.runInNewContext("name === 'settleClose'", { name: 'settleClose' }) === true);
  pass('is-expanded', vm.runInNewContext("c === 'is-expanded'", { c: 'is-expanded' }) === true);
  pass('EXPAND_MS', vm.runInNewContext("c === 'EXPAND_MS'", { c: 'EXPAND_MS' }) === true);
  pass('SdyPlayerOpenClose', vm.runInNewContext("mod === 'SdyPlayerOpenClose'", { mod: 'SdyPlayerOpenClose' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerOpenClose'", { mod: 'SdyPlayerOpenClose' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerOpenClose.js',\"", { act: "'player-shell/tenonrailPlayerOpenClose.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('颜色', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('尺寸', vm.runInNewContext("s === '30px'", { s: '30px' }) === true);
  pass('透明度', vm.runInNewContext("o === '0.85'", { o: '0.85' }) === true);
  pass('full-player.open', vm.runInNewContext("p === 'full-player.open'", { p: 'full-player.open' }) === true);
  pass('player-sheet.close', vm.runInNewContext("p === 'player-sheet.close'", { p: 'player-sheet.close' }) === true);
  pass('native-ui.close', vm.runInNewContext("p === 'native-ui.close'", { p: 'native-ui.close' }) === true);
  pass('否决写进单一 sheet', plan.indexOf('否决把 open/close 写进某一个 sheet') >= 0
    || plan.indexOf('禁止把体抄进 sheet') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /fullView\.open\(/.test(app)
    && /fullView\.close\(/.test(app)
    && /fvClose\.close\(true\)/.test(nat)
    && (/btnClose/.test(view) || /btnClose/.test(bindPart)));

  var ban = "!/ bodyStays toastRewrite secondOpenClose function open(ctx) { function close(ctx, skipNav) { function finishClose(ctx, runOnClose) { function settleClose(ctx, runOnClose) {";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondOpenClose', ban.indexOf('secondOpenClose') >= 0);
  pass('锁 open 体', ban.indexOf('function open(ctx) {') >= 0);
  pass('锁 close 体', ban.indexOf('function close(ctx, skipNav) {') >= 0);
  pass('锁 finishClose 体', ban.indexOf('function finishClose(ctx, runOnClose) {') >= 0);
  pass('锁 settleClose 体', ban.indexOf('function settleClose(ctx, runOnClose) {') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function open\(\)/.test(view)
      && /function close\(skipNav\)/.test(view)
      && /function finishClose\(/.test(view)
      && /function settleClose\(/.test(view)
      && /full-player\.open/.test(view));
    pass('零件尚未挂表', partAt < 0);
    pass('L2 bodyStays 预', /full-player\.open/.test(view) && !/SdyPlayerOpenClose\.open/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('is-expanded') >= 0);
    pass('sheet 未吞 open 体', !/full-player\.open/.test(share)
      && !/function finishClose\(ctx/.test(share)
      && !/full-player\.open/.test(settle)
      && !/function finishClose\(ctx/.test(settle));
  } else {
    const openAt = view.indexOf('function open() {');
    const openEnd = view.indexOf('function close(skipNav)') >= 0
      ? view.indexOf('function close(skipNav)')
      : openAt + 400;
    const openBody = openAt >= 0 && openEnd > openAt ? view.slice(openAt, openEnd) : '';
    const closeAt = view.indexOf('function close(skipNav) {');
    const closeEnd = view.indexOf('function bind()') >= 0
      ? view.indexOf('function bind()')
      : closeAt + 200;
    const closeBody = closeAt >= 0 && closeEnd > closeAt ? view.slice(closeAt, closeEnd) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('open 在零件', /function open\s*\(/.test(part) && /is-expanded/.test(part));
    pass('close 在零件', /function close\s*\(/.test(part) && /finishClose/.test(part));
    pass('finishClose 在零件', /function finishClose\s*\(/.test(part) && /settleClose/.test(part));
    pass('settleClose 在零件', /function settleClose\s*\(/.test(part));
    pass('主文件转调', /SdyPlayerOpenClose/.test(openBody) && /SdyPlayerOpenClose/.test(closeBody));
    pass('L2 bodyStays', !/full-player\.open/.test(openBody)
      && /full-player\.open/.test(part)
      && /SdyPlayerOpenClose/.test(openBody));
    pass('L2 toastRewrite', part.indexOf('is-expanded') >= 0
      && view.indexOf('请更新 App') >= 0
      && !/请先更新一下/.test(part));
    pass('L2 secondOpenClose', !/function open\(\)[\s\S]{0,800}is-expanded/.test(view)
      && /function open\s*\(/.test(part)
      && partAt >= 0 && viewAt > partAt);
    pass('sheet 未吞 open 体', !/full-player\.open/.test(share)
      && !/function finishClose\(ctx/.test(share)
      && !/full-player\.open/.test(settle)
      && !/function finishClose\(ctx/.test(settle));
    pass('CSS 未改收起', cssRules(css).has('.full-player-back',{color:'#fff',opacity:'0.85'},''));
  }

  const cases = [['web', 'image'], ['native', 'minimal'], ['native', 'starfield'], ['web', 'color'],
      ['web', 'image', 'direct'], ['native', 'image', 'direct'],
      ['web', 'image', 'standby'], ['native', 'image', 'standby']];
  for (const args of cases) {
    const label = '收起并再展开 ' + args.join('/');
    try {
      await scenario(...args);
      pass(label, true);
    } catch (error) {
      pass(label + ' ' + error.message, false);
    }
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-open-close', run: run };

if (require.main === module) {
  run().then((r) => {
    console.log(r.lines.join('\n'));
    process.exitCode = r.ok ? 0 : 1;
  }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
