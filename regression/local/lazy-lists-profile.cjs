'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 按需加载第一刀：js-06-profile 延后到「我的」tab。
 *
 * 防：!/eval\(/（loader 不许 eval 注入）
 * 防：!/fetch\([^)]*\.js/（loader 不许 fetch+eval 绕过缓存/CSP）
 * 防：!/content/index.php/（本刀不改页面源）
 * 防：!/version.php/（web 分包渲染器不动；content/version.php 不在本刀面）
 * 防：!/serve-bundle\.php\?list=.*js-06-profile/（web 分包不动）
 * 防：!/content\/version-lists\/js-06-profile\.php.*<script/（不许把该清单改回服务端直出）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

/* 逻辑链必改字面（与方案逐字）：content/version-lists/js-06-profile.php / <script> / window.__TENONRAIL_LAZY_LISTS__
   / ensure(list) / s.async = false / switchTab(name) / name === 'profile' / tenonrailContentNav.js */
const EXPORT = 'scripts/content-export-html.cjs';
const NAV = 'content/js/tenonrailContentNav.js';
const TAIL = 'content/version-lists/js-12-app-tail.php';
const LOADER = 'content/js/tenonrailLazyLists.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function sliceDecl(src, marker) {
  const at = String(src || '').indexOf(marker);
  if (at < 0) return '';
  const open = src.indexOf('{', at);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  return '';
}

/* 逻辑链必改字面（与方案逐字）：__TENONRAIL_LAZY_LISTS__ / function ensure( / injected /
   switchTabNow( / LAZY_BY_TAB[name]（断言写作正则 /LAZY_BY_TAB\[name\]/）/ 'js/tenonrailLazyLists.js', / return global.SdyLazyLists.ensure( */

function makeLoaderEnv(loaderSrc, failIdx) {
  const scripts = [];
  const head = {
    appendChild: function (el) {
      const i = scripts.length;
      scripts.push(el);
      setTimeout(function () {
        if (i === failIdx) { if (el.onerror) el.onerror(); return; }
        if (el.onload) el.onload();
      }, 0);
    },
  };
  const sandbox = {
    Promise: Promise, setTimeout: setTimeout, console: console,
    document: { head: head, createElement: function () { return { src: '', defer: false, onload: null, onerror: null }; } },
    __TENONRAIL_LAZY_LISTS__: {},
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(loaderSrc, sandbox, { filename: 'tenonrailLazyLists.vm.js' });
  return { api: sandbox.SdyLazyLists, scripts: scripts, sandbox: sandbox };
}

async function run() {
  const exp = read(EXPORT);
  const nav = read(NAV);
  const tail = read(TAIL);
  const loader = read(LOADER);
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* L1 四处接线 */
  /* 2026-11-29 主人令彻底放弃懒加载：LAZY_LISTS=[] 全部同步化。
     旧锁钉"必须内嵌 js-06 懒包"是旧策略，翻向为正：懒表必须为空（不许偷偷恢复懒加载）。 */
  pass('L1 放弃懒加载：导出侧 LAZY_LISTS 为空（全同步）',
    /LAZY_LISTS\s*=\s*\[\s*\]/.test(exp));
  pass('L1 loader 文件在且有 ensure/injected', /function ensure\(/.test(loader) && /injected/.test(loader));
  /* 2026-11-12：这条原先钉的是 `return global.SdyLazyLists.ensure(` —— 把「必须写成 return 前缀」
     当成了契约。个人中心改成「先揭面板、再等脚本」后，形态变成
     `var ensured = ensure(...)` + 分支里先 switchTabNow 再 ensured.then。
     判据改成盯**语义**：钩子里确实走按需加载器，且 profile 分支「先揭面板、后等包」。
     2026-11-19 订正：注释 11-12 就改对了，**断言代码没跟上**（还要求 switchTabNow 在
     ensured.then 之后）。现按注释语义改实：switchTabNow 在 profile 分支里、且先于 ensured.then，
     并带 warming 标记。依据同 lazy-lists-moments L5（产品件 tenonrailContentNav.js:240 拍板原文）。 */
  pass('L1 tab 钩子拆出 switchTabNow（profile 先揭面板再等包）',
    /function switchTabNow\(/.test(nav) && /SdyLazyLists\.ensure\(/.test(nav)
      && (function () {
        const sw = sliceDecl(nav, 'function switchTab(name) {');
        if (!sw) return false;
        const iProf = sw.indexOf("name === 'profile'");
        const iNow = sw.indexOf('switchTabNow(name');
        const iThen = sw.indexOf('ensured.then');
        return iProf >= 0 && iNow > iProf && iThen > iNow && /warming:\s*true/.test(sw);
      })());
  pass('L1 清单注册行在', /'js\/tenonrailLazyLists\.js',/.test(tail));
  pass('L1 loader 不用 eval/fetch 注入', !/eval\(/.test(loader) && !/fetch\([^)]*\.js/.test(loader));

  if (!loader) {
    ['L2 注入并等齐、二次不重复', 'L3 缺清单立即 resolve', 'L4 switchTab 只在 profile 前等'].forEach(function (n) { pass(n, false); });
  } else {
    const env = makeLoaderEnv(loader);
    env.sandbox.__TENONRAIL_LAZY_LISTS__['js-06-profile'] = ['js/a.js', 'js/b.js', 'js/c.js'];
    await env.api.ensure('js-06-profile');
    const first = env.scripts.length;
    await env.api.ensure('js-06-profile');
    pass('L2 注入并等齐、二次不重复', first === 3 && env.scripts.length === 3 && env.scripts[0].src === 'js/a.js');

    /* 方案 §实现审计 漏洞：单文件 onerror 也 resolve ⇒ 某文件失败不卡死整条 tab */
    const envErr = makeLoaderEnv(loader, 1);
    let rErr = 'pending';
    envErr.sandbox.__TENONRAIL_LAZY_LISTS__['js-06-profile'] = ['js/a.js', 'js/bad.js', 'js/c.js'];
    envErr.api.ensure('js-06-profile').then(function () { rErr = 'resolved'; });
    await new Promise(function (r) { setTimeout(r, 10); });
    pass('L2 单文件 onerror 也 resolve（fail-open）', rErr === 'resolved' && envErr.scripts.length === 3);

    const env2 = makeLoaderEnv(loader);
    let r2 = 'pending';
    env2.api.ensure('不存在').then(function () { r2 = 'resolved'; });
    await new Promise(function (r) { setTimeout(r, 5); });
    pass('L3 缺清单立即 resolve', r2 === 'resolved' && env2.scripts.length === 0);

    /* switchTab 的两半：源文件形态已由 L1 核；这里核 switchTab 不含无条件 ensure */
    const sw = sliceDecl(nav, 'function switchTab(name) {');
    /* 刀 19 起 nav 改查表（LAZY_BY_TAB），profile 的清单由表里 profile 键决定 */
    pass('L4 switchTab 只在 profile 前等',
      !!sw && /LAZY_BY_TAB\[name\]/.test(sw) && /var LAZY_BY_TAB = \{[^}]*profile: 'js-06-profile'/.test(nav)
      && !/ensure\('js-06-profile'\)/.test(sw));
  }

  const JS06 = read('content/version-lists/js-06-profile.php');
  const JS07 = read('content/version-lists/js-07-sync-library.php');
  const CORE = [
    'js/tenonrailOfflineStore.js', 'js/tenonrailAbortFetch.js', 'js/tenonrailPlayAuthFetch.js',
    'js/tenonrailAudioAccessFresh.js', 'js/tenonrailAudioAccess.js',
    'js/tenonrailPlayBindTrack.js', 'js/tenonrailPlayBindWrap.js', 'js/tenonrailAudioCache.js',
    'js/tenonrailMediaSession.js',
  ];
  pass('L5 播放核心不进 profile 懒包', CORE.every(function (p) { return JS06.indexOf("'" + p + "'") < 0; }));
  /* 2026-11-27 方案C：鉴权链已从 js-07 移回 js-08 首包（解决发现页鉴权/切曲超时）。
     判据钉「核心在首包、不进懒包」语义（L5 已守不进 js-06），不再钉死 js-07 一个文件。 */
  const JS08 = read('content/version-lists/js-08-player-shell.php');
  const JS01 = read('content/version-lists/js-01-boot.php');
  /* 2026-11-29：鉴权链 tenonrailAbortFetch/tenonrailPlayAuthFetch 提到 js-01 真首包（懒加载根治），
     断言从"js-07 或 js-08"扩到"js-01/07/08 任一同步清单"——语义不变：核心不进懒包。 */
  pass('L6 播放核心在同步清单（js-01/07/08，懒包为空）',
    CORE.every(function (p) {
      return JS01.indexOf("'" + p + "'") >= 0 || JS07.indexOf("'" + p + "'") >= 0 || JS08.indexOf("'" + p + "'") >= 0;
    }));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lazy-lists-profile', run: run };
