#!/usr/bin/env node
'use strict';
/**
 * 「开发者调试入口」反证（2026-11-13：与推荐官申请同形）
 *   node docs/wip/_int/_dev-debug-entry-counterproof.cjs
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' => ' + String(detail).slice(0, 320) : '')); }
}
function tick(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

const HTML = `<!doctype html><html><body>
<div id="profile-admin-overlay">
  <div class="profile-overlay-body tenonrail-settings-body">
    <button type="button" class="tenonrail-settings-row" id="btn-dev-debug" hidden>开发者调试</button>
  </div>
</div>
<div id="profile-dev-debug-overlay" hidden>
  <div id="dev-debug-list"></div>
  <div id="dev-debug-status"></div>
  <div id="dev-debug-tip"></div>
  <button type="button" id="profile-dev-debug-close">back</button>
  <button type="button" id="btn-dev-debug-reload">reload</button>
</div>
</body></html>`;

function loadDom() {
  let JSDOM = null;
  try {
    JSDOM = require(path.join(ROOT, 'tools', 'vue-home', 'node_modules', 'jsdom')).JSDOM;
  } catch (e1) {
    try { JSDOM = require('jsdom').JSDOM; } catch (e2) { JSDOM = null; }
  }
  if (!JSDOM) throw new Error('缺 jsdom');
  return JSDOM;
}

function boot(JSDOM, src) {
  const dom = new JSDOM(HTML, { runScripts: 'dangerously', url: 'https://songduke.test/your-project/content/' });
  const win = dom.window;
  win.SdyStateWrite = { reveal: function (el) { if (el) el.hidden = false; } };
  win.SdyOverlayStack = { push: function () {}, contains: function () { return false; }, closeTop: function () {} };
  win.TENONRAIL_VUE_ISLANDS = [{ key: 'tenonrail-vue-about', label: '关于页', defaultOn: false }];
  const el = win.document.createElement('script');
  el.textContent = src;
  win.document.head.appendChild(el);
  return win;
}

async function main() {
  const adminPhp = read('content/partials/profile-overlays/admin.php');
  const coreJs = read('content/js/tenonrailProfileCore.js');
  const src = read('content/js/tenonrailProfileAdminUsers.js');
  const JSDOM = loadDom();

  ok('A1 admin.php 含 #btn-dev-debug 与 #profile-dev-debug-overlay',
    adminPhp.indexOf('id="btn-dev-debug"') > adminPhp.indexOf('profile-admin-overlay')
      && adminPhp.indexOf('id="profile-dev-debug-overlay"') >= 0);
  ok('A2 不再异步注入（无 ensureOwnerThenInject / injectDevDebugDom）',
    !/ensureOwnerThenInject/.test(src) && !/injectDevDebugDom/.test(src));
  ok('A3 syncAdminVisibility 管站长显隐',
    /getElementById\('btn-dev-debug'\)/.test(coreJs) && /level !== '站长'/.test(coreJs));

  const win = boot(JSDOM, src);
  const box = {
    apiGet: function () { return Promise.resolve({ success: true }); },
    isPromoterNow: function () { return false; },
    escapeCell: function (s) { return String(s == null ? '' : s); },
    closeAdminOverlay: function () {},
    releaseProfileOverlayBody: function () {},
  };
  win.SdyProfileAdminUsers.install(box);
  ok('B1 静态节点存在时 initDevDebug 可绑', typeof box.initDevDebug === 'function');
  box.initDevDebug();
  const entry = win.document.getElementById('btn-dev-debug');
  ok('B2 绑完后入口仍在 DOM（不被摘掉）', !!entry);
  ok('B3 绑完后 data-dev-debug-bound=1',
    entry && entry.getAttribute('data-dev-debug-bound') === '1');

  console.log('\n' + (bad ? '[FAIL] ' : '[OK] ') + total + ' 项，红 ' + bad);
  process.exit(bad ? 1 : 0);
}

main().catch(function (e) {
  console.log('[FAIL] 反证执行异常: ' + ((e && e.message) || e));
  process.exit(1);
});
