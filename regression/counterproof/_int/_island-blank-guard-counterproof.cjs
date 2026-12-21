#!/usr/bin/env node
'use strict';
/**
 * 「岛白屏兜底 + 急救开关」的反证（2026-11-12 真机白屏之后）
 *   node docs/wip/_int/_island-blank-guard-counterproof.cjs
 *
 * 反的是什么：
 *   1. **mount 成功 ≠ 画出来了**。设置岛曾因共享运行时缺 createVNode 在渲染期抛错，
 *      Vue 只 console.error 不冒泡，宿主照样 hideLegacy —— 老面板全藏 + 岛是空壳 = 整页白。
 *      当时的现场：mount err=null、shadow html 2240 字节（只有 style）、按钮 0 个。
 *   2. 白屏后用户无法自救。手机上改不了 localStorage、进不去设置面板，唯一入口是地址栏。
 *   3. 兜底本身不能误杀：正常渲染的岛在 120ms 后必须还在，老面板必须还藏着。
 *
 * 用 jsdom 起一个最小设置页骨架，用**假岛**（可控地「只挂不画」/「挂且有内容」），
 * 真跑 open() → 真等 120ms → 真读 DOM。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const RUNTIME = path.join(ROOT, 'content', 'js', 'vue-islands', 'vue-runtime.js');

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + String(detail).slice(0, 300) : '')); }
}
function tick(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function loadJsdom() {
  let JSDOM = null;
  try {
    JSDOM = require(path.join(ROOT, 'tools', 'vue-home', 'node_modules', 'jsdom')).JSDOM;
  } catch (e1) {
    try { JSDOM = require('jsdom').JSDOM; } catch (e2) { JSDOM = null; }
  }
  if (!JSDOM) throw new Error('缺 jsdom：cd tools/vue-home && npm i -D jsdom（反证不跳过）');
  return JSDOM;
}

const PANEL = `<!doctype html><html><body>
<div id="settings-panel">
  <div id="settings-main-vue-host" hidden aria-hidden="true"></div>
  <div id="legacy-row-1">老行一</div>
  <div id="legacy-row-2">老行二</div>
</div>
</body></html>`;

function inject(win, file) {
  const el = win.document.createElement('script');
  el.textContent = fs.readFileSync(file, 'utf8');
  win.document.head.appendChild(el);
}

function makeDom(JSDOM, urlOpt, crashes) {
  const dom = new JSDOM(PANEL, { runScripts: 'dangerously', url: urlOpt || 'https://songduke.test/your-project/content/' });
  const win = dom.window;
  /* 2026-11-22 岛只给 App：调度器 run/mount 前置 isApp()。反证在 jsdom 里模拟 App 端，让岛照常挂。 */
  win.SdyNativeConfig = { isNative: function () { return true; } };
  win.TenonRailCrashLog = { accept: function (key, extra) { crashes.push({ key: key, reason: extra && extra.reason }); } };
  return win;
}

async function main() {
  const JSDOM = loadJsdom();

  /* ---------- A. 空渲染 ⇒ 兜底把老面板还回来 ---------- */
  {
    const crashes = [];
    const win = makeDom(JSDOM, null, crashes);
    inject(win, RUNTIME);

    /* 假岛：mount 正常返回，但一个节点都不画 —— 正是 createVNode 缺失时的形状。
       桥也要一起假：island-host 的 loadChain 见 global 已有同名件就跳过，
       否则它会去真加载 content/ 下的 .js，而 jsdom 默认不抓外部资源，mount 永远等不到。 */
    const el = win.document.createElement('script');
    el.textContent = 'window.SdyVueSettingsMain={mount:function(h){h.setAttribute("data-mounted","1");},unmount:function(){}};'
      + 'window.SdyVueSettingsMainBridge={forSettingsMain:function(){return {};}};';
    win.document.head.appendChild(el);

    inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'island-host.js'));
    win.localStorage.setItem('tenonrail-vue-settings-main', 'vue');
    inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'settings-main-host.js'));

    const host = win.document.getElementById('settings-main-vue-host');
    const row1 = win.document.getElementById('legacy-row-1');
    /* run() 现在是 Promise（按需拉脚本），open 跟着也是 Promise，必须 await。 */
    const opened = await win.SdyVueSettingsMainHost.open();
    ok('A1 空渲染的岛：open() 仍返回 true（mount 没抛错，这是它最坑的地方）',
      opened === true && host.getAttribute('data-mounted') === '1');
    ok('A2 此时老面板确实被藏了（所以白屏是必然的，不是错觉）',
      row1.hidden === true && host.hidden === false);

    await tick(220);
    ok('A3 120ms 后兜底生效：老面板还回来了（页面不该停在白屏）',
      row1.hidden === false && win.document.getElementById('legacy-row-2').hidden === false);
    ok('A4 兜底同时卸岛并藏宿主（不留半截影子树在页面上）',
      host.hidden === true && !host.shadowRoot);
    ok('A5 兜底留下痕迹：crashLog 收到 painted-empty（可统计、可追）',
      crashes.some(function (c) { return c.key === 'settings-main.vue-island' && c.reason === 'painted-empty'; }),
      JSON.stringify(crashes));
  }

  /* ---------- B. 正常渲染不许被误杀 ---------- */
  {
    const crashes = [];
    const win = makeDom(JSDOM, null, crashes);
    inject(win, RUNTIME);
    const el = win.document.createElement('script');
    el.textContent = 'window.SdyVueSettingsMain={mount:function(h){var d=document.createElement("div");d.id="painted";d.textContent="设置项";h.appendChild(d);},unmount:function(){}};'
      + 'window.SdyVueSettingsMainBridge={forSettingsMain:function(){return {};}};';
    win.document.head.appendChild(el);
    inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'island-host.js'));
    win.localStorage.setItem('tenonrail-vue-settings-main', 'vue');
    inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'settings-main-host.js'));

    const host = win.document.getElementById('settings-main-vue-host');
    await win.SdyVueSettingsMainHost.open();
    await tick(220);
    ok('B1 有内容的岛：120ms 后仍在、老面板仍藏着（兜底不误杀）',
      host.hidden === false && !!host.querySelector('#painted')
      && win.document.getElementById('legacy-row-1').hidden === true);
    ok('B2 没内容问题就不记 painted-empty 事故',
      !crashes.some(function (c) { return c.reason === 'painted-empty'; }), JSON.stringify(crashes));
  }

  /* ---------- C. 急救开关：?vue=0 一次关掉所有岛 ---------- */
  {
    const crashes = [];
    const win = makeDom(JSDOM, 'https://songduke.test/your-project/content/?vue=0', crashes);
    /* 先把几个岛都开成 vue，再来一次急救 */
    ['tenonrail-vue-about', 'tenonrail-vue-contact', 'tenonrail-vue-settings-main', 'tenonrail-vue-home'].forEach(function (k) {
      win.localStorage.setItem(k, 'vue');
    });
    inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'island-host.js'));
    const left = ['tenonrail-vue-about', 'tenonrail-vue-contact', 'tenonrail-vue-settings-main', 'tenonrail-vue-home']
      .map(function (k) { return win.localStorage.getItem(k); });
    ok('C1 ?vue=0 ⇒ 四个开关一次性写回 legacy（用户清不掉也能自救）',
      left.every(function (v) { return v === 'legacy'; }), JSON.stringify(left));
  }

  /* ---------- D. 反向：?vue=1 一键全开（联调用） ---------- */
  {
    const crashes = [];
    const win = makeDom(JSDOM, 'https://songduke.test/your-project/content/?vue=1', crashes);
    inject(win, path.join(ROOT, 'content', 'js', 'vue-islands', 'island-host.js'));
    const v = win.localStorage.getItem('tenonrail-vue-home');
    ok('D1 ?vue=1 ⇒ 开关置 vue（真机联调不用逐个改）', v === 'vue', v);
  }

  /* ---------- E. 运行时缺口这件事本身要有闸 ---------- */
  {
    /* 2026-11-12：清单改为构建期自动生成（scripts/tenonrail-vue-runtime-exports.cjs），
       所以这里查的是生成物，不是手写源。 */
    const gen = fs.readFileSync(path.join(ROOT, 'tools', 'vue-runtime', 'src', 'exports.generated.js'), 'utf8');
    const needed = ['createVNode', 'createSlots', 'renderSlot', 'withCtx', 'renderList', 'toHandlers'];
    const missing = needed.filter(function (n) { return gen.indexOf(n) < 0; });
    ok('E1 共享运行时的导出清单由构建期扫描生成，且覆盖模板编译常用面',
      missing.length === 0, missing.join(','));
    const dist = fs.readFileSync(path.join(ROOT, 'content', 'js', 'vue-islands', 'vue-runtime.js'), 'utf8');
    ok('E2 产物里真的带上了 createVNode（源码改了没重建＝白改）',
      dist.indexOf('createVNode') >= 0);
  }

  console.log('\n' + (bad ? '[FAIL] ' : '[OK] ') + total + ' 项，红 ' + bad);
  process.exit(bad ? 1 : 0);
}

main().catch(function (e) {
  console.log('[FAIL] 反证执行异常: ' + ((e && e.message) || e));
  process.exit(1);
});
