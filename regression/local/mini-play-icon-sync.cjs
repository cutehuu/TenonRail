'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 迷你条播放图标同步 · 预写锁
 * （docs/鲁班锁-迷你条播放图标同步实施方案-2026-10-29.md）
 *
 * 守：在播/暂停时揭起迷你条，图标按 core 真值画；事件监听保留；关闭分支不变。
 *
 * 必改字面（与方案逐字）：syncPlayIcon(core.getState().playing)
 *
 * 防：!/写死同步值/
 * 防：!/揭条不补同步/
 * 防：!/删事件监听/
 * 防：!/空图标抛错/
 * 防：!/关闭分支被改坏/
 * 防：!/新锁没挂表/
 * 防：!/syncPlayIcon(true)/
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const BAR = 'content/player-shell/miniPlayerBar.js';
const CALLER = 'content/player-shell/tenonrailPlayerOpenClose.js';
const RUN = 'regression/run.cjs';

function read(rel) {
  const abs = path.join(baseFor(ROOT, rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function sliceFn(src) {
  const at = src.indexOf('function syncPlayIcon(playing) {');
  if (at < 0) return '';
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  return '';
}

function sliceSetVisible(src) {
  const at = src.indexOf('setVisible: function (visible) {');
  if (at < 0) return '';
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  return '';
}

function makeIcon() {
  return {
    src: '',
    alt: '',
    _attrs: {},
    getAttribute: function (k) { return this._attrs[k] != null ? this._attrs[k] : null; },
    setAttribute: function (k, v) { this._attrs[k] = String(v); },
  };
}
function makeStyle() {
  const bag = {};
  return { getPropertyValue: function (k) { return bag[k] || ''; }, setProperty: function (k, v) { bag[k] = String(v); } };
}

function runIcon(fnSrc, playing, icon) {
  const mini = { _attrs: {}, setAttribute: function (k, v) { this._attrs[k] = String(v); } };
  const art = { style: makeStyle() };
  const box = {
    miniPlayIcon: icon,
    albumArt: art,
    miniPlay: mini,
    images: { play: 'PLAY.png', pause: 'PAUSE.png' },
    global: {},
  };
  vm.runInNewContext(fnSrc + '\n;syncPlayIcon(' + (playing ? 'true' : 'false') + ');', box);
  return { icon: icon, alt: icon && icon.alt, aria: mini._attrs['aria-label'] || '', anim: art.style.getPropertyValue('--animation-state') };
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const src = read(BAR);
  const fn = sliceFn(src);
  const sv = sliceSetVisible(src);

  const on = runIcon(fn, true, makeIcon());
  const off = runIcon(fn, false, makeIcon());
  pass('L1 画法两极：true→pause、false→play，alt/aria/动画态同步',
    on.icon.src === 'PAUSE.png' && on.alt === '暂停' && on.aria === '暂停' && on.anim === 'running'
      && off.icon.src === 'PLAY.png' && off.alt === '播放' && off.aria === '播放' && off.anim === 'paused');

  const caller = read(CALLER);
  pass('L2 揭条接线：调用方揭条后补 syncNow',
    caller.indexOf('if (showMini && miniBar.syncNow) miniBar.syncNow();') >= 0
      && caller.indexOf('miniBar.setVisible(showMini);') >= 0);

  pass('L3 图标不吃 playstate 实参，改读 getState().playing',
    src.indexOf("core.on('playstate', syncPlayIcon);") < 0
      && /core\.on\('playstate', function \(\) \{\s*syncPlayIcon\(!!\(core && core\.getState && core\.getState\(\)\.playing\)\);/.test(src));

  let threw = false;
  try { runIcon(fn, true, null); } catch (e) { threw = true; }
  pass('L4 空图标不抛', !threw);

  pass('L5 关闭分支不变：迷你条 closeQueue 分支原样、调用方关闭路径未动',
    sv.indexOf('if (!visible) closeQueue(true);') >= 0
      && read('content/js/tenonrailContentProfile.js').indexOf('box.shell.miniBar.setVisible(false);') >= 0);

  pass('L6 新锁已注册', read(RUN).indexOf("require('./local/mini-play-icon-sync.cjs'),") >= 0);

  pass('L7 禁写死同步值', !/syncPlayIcon(true)/.test(caller) && !/syncPlayIcon(false)/.test(caller));

  pass('L8 禁把上帝类 setVisible 改成同步图标', !/setVisible: function (visible) {[sS]{0,240}syncPlayIcon/.test(src));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/mini-play-icon-sync', run: run };
