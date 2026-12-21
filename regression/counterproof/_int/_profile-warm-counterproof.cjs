#!/usr/bin/env node
'use strict';
/**
 * 「个人中心先揭面板、再等脚本」的反证（2026-11-12 主人定，本轮只做前两件）
 *   node docs/wip/_int/_profile-warm-counterproof.cjs
 *
 * 反的是什么：
 *   A. 切到「我的」还要等 34 个脚本全跑完才揭面板 —— 头像昵称本来就在首屏 HTML 里，
 *      用户等的是脚本，不是页面。这条要求「点下去那一刻面板就已经揭开」。
 *   B. 揭开了却没补刷数字 —— 揭面板那次 refreshStats 因为 SdyProfileCenter 还没到而空跑，
 *      脚本到齐后不再刷，数字就永远停在 '--'。必须补一次，且只能用 kickNumbers：
 *      refreshStats 会 consumeOpenRange，把「首次进＝累计」消费成「今日」。
 *   C. 等待时间没有读数 —— 计时 t0 原本取 switchTabNow 里的 Date.now，
 *      恰好把等待那段漏在外面。要求 t0 从点「我的」算起，并单独留一条 lazy-done。
 *   D. 预热标记挂上之后没人摘 —— 真挂住时状态永远不收敛，必须 10s 兜底。
 *   E. 「动态」tab 也走同一条包（js-05-moments），不能跟着改成先揭面板。
 *
 * 口径进化（2026-11-14，规范 §4.2-745）：主人 11-13 拍板「先亮页面、再补脚本」，
 *   66ff04d74d 把预热层 CSS 从 opacity:.55 / pointer-events:none 改成 1 / auto。
 *   标记名 tenonrail-panel-warming 与 A/B/D 段的挂摘行为**全部不变**（脚本没到齐照样挂、
 *   到齐照样摘），变的只是「挂上时页面长什么样」：不再铺灰、不再禁点。
 *   故 F3 由「必须有禁点」翻转为「必须显式不铺灰不禁点」，并补 F4–F6 反向验证，
 *   保证「改回旧浅灰 / 改回禁点 / 删掉规则」三种回退仍被判红，闸不当橡皮图章。
 *
 * 全程 jsdom 真跑：真调 SdyContentNav.install(box) → box.switchTab('profile')。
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

let JSDOM = null;
try {
  JSDOM = require(path.join(ROOT, 'tools', 'vue-home', 'node_modules', 'jsdom')).JSDOM;
} catch (e0) {
  console.log('[SKIP] jsdom 不可用：' + e0.message);
}

const HTML = `<!doctype html><html><body>
<div id="app"><main>
  <section id="panel-home" class="panel">首页</section>
  <section id="panel-moments" class="panel" hidden>动态</section>
  <section id="panel-profile" class="panel profile-page" hidden>
    <div class="profile-name">我</div>
    <div class="profile-home-admin-row">
      <button type="button" id="btn-profile-home">主页</button>
      <button type="button" id="btn-profile-settings">设置</button>
    </div>
  </section>
</main></div>
</body></html>`;

function makeBox(w, opts) {
  const counters = { refreshProfile: 0, refreshStats: 0, kickNumbers: 0, accepts: [] };
  const box = {
    state: { tab: 'home', mode: 'browse' },
    el: { topSubtitle: { textContent: '' } },
    ALL_PANELS: ['home', 'moments', 'profile'],
    TAB_LABELS: { home: '首页', moments: '动态', profile: '我的' },
    shell: null,
    library: null,
    isAppLoggedIn: function () { return true; },
    isNativeApp: function () { return true; },
    closeFullPlayer: function () {},
    setSearchChrome: function () {},
    persistWebTab: function () {},
    closeLogin: function () {},
    showDiscoverList: function () {},
    showDiscoverBrowse: function () {},
    refreshProfile: function () { counters.refreshProfile += 1; return Promise.resolve(); },
    reportAccessDeny: function () {},
    settleMomentComposeDeny: function () {},
  };
  w.TenonRailCrashLog = { accept: function (name, extra) { counters.accepts.push({ name: name, extra: extra || {} }); } };
  /* 关键：ensure 由测试控制何时完成 */
  let resolveEnsure = null;
  const ensureCalls = [];
  w.SdyLazyLists = {
    ensure: function (list) {
      ensureCalls.push(list);
      return new Promise(function (r) { resolveEnsure = r; });
    },
  };
  w.SdyProfileCenter = {
    refreshStats: function () { counters.refreshStats += 1; return Promise.resolve(); },
    kickNumbers: function () { counters.kickNumbers += 1; return Promise.resolve(); },
    paintUpdateDots: function () {},
  };
  return { box: box, counters: counters, ensureCalls: ensureCalls, done: function () { if (resolveEnsure) resolveEnsure(); } };
}

async function partA() {
  if (!JSDOM) return;
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://x.test/' });
  const w = dom.window;
  await tick(20);
  w.eval(read('content/js/tenonrailContentNav.js'));
  const t = makeBox(w);
  w.SdyContentNav.install(t.box);

  const panel = w.document.getElementById('panel-profile');

  /* 点「我的」：同步就要看到面板揭开，不等 34 个脚本 */
  t.box.switchTab('profile');
  ok('A1 点「我的」立刻揭开面板（不等脚本）', panel.hidden === false, 'hidden=' + panel.hidden);
  ok('A2 揭开时挂上预热标记（tenonrail-panel-warming；标记在、页面不灰）', panel.classList.contains('tenonrail-panel-warming'),
    panel.className);
  ok('A3 脚本没到时 refreshStats 已尝试过一次（这次会空跑，所以必须补刷）', t.counters.refreshStats === 1,
    'refreshStats=' + t.counters.refreshStats);
  ok('A4 脚本没到时不调 kickNumbers（那时它是 undefined，调了也没用）', t.counters.kickNumbers === 0,
    'kickNumbers=' + t.counters.kickNumbers);

  /* 脚本到齐 */
  const t0 = Date.now();
  t.done();
  await tick(30);
  ok('B1 脚本到齐后摘掉浅灰', !panel.classList.contains('tenonrail-panel-warming'), panel.className);
  ok('B2 脚本到齐后补刷一次数字（kickNumbers）', t.counters.kickNumbers === 1,
    'kickNumbers=' + t.counters.kickNumbers);
  ok('B3 补刷不再走 refreshStats（避免 consumeOpenRange 把「首次累计」消费成「今日」）',
    t.counters.refreshStats === 1, 'refreshStats=' + t.counters.refreshStats);

  const lazy = t.counters.accepts.filter(function (a) { return a.name === 'tab.data-first' && a.extra.reason === 'lazy-done'; });
  ok('C1 单独留了一条 lazy-done 读数', lazy.length === 1, 'lazy-done=' + lazy.length);
  ok('C2 lazy-done 带 waitMs（从点「我的」算起）', lazy.length === 1 && typeof lazy[0].extra.waitMs === 'number' && lazy[0].extra.waitMs >= 0,
    lazy.length ? 'waitMs=' + lazy[0].extra.waitMs : 'none');
  ok('C3 lazy-done 的 key 与普通切页分开（tab-profile-lazy）',
    lazy.length === 1 && lazy[0].extra.key === 'tab-profile-lazy', lazy.length ? lazy[0].extra.key : 'none');

  /* 切走：浅灰不能残留 */
  await tick(5);
  t.box.switchTab('home');
  ok('D1 切走时摘掉浅灰（不残留到下一次）', !panel.classList.contains('tenonrail-panel-warming'), panel.className);

  dom.window.close();
}

async function partB() {
  if (!JSDOM) return;
  /* D2. 脚本还没到就切走：浅灰不能留在个人中心面板上（回来时才被覆盖） */
  const dom0 = new JSDOM(HTML, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://x.test/' });
  const w0 = dom0.window;
  await tick(20);
  w0.eval(read('content/js/tenonrailContentNav.js'));
  const t0box = makeBox(w0);
  w0.SdyContentNav.install(t0box.box);
  const p0 = w0.document.getElementById('panel-profile');
  t0box.box.switchTab('profile');
  ok('D2a 进来时挂着浅灰', p0.classList.contains('tenonrail-panel-warming'), p0.className);
  t0box.box.switchTab('home'); /* 脚本还没到就切走 */
  ok('D2b 中途切走后浅灰不残留（endWarm 清全部）', !p0.classList.contains('tenonrail-panel-warming'), p0.className);
  dom0.window.close();

  /* E. 动态 tab 仍走「先等包、再切」——不能跟着改成先揭面板 */
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://x.test/' });
  const w = dom.window;
  await tick(20);
  w.eval(read('content/js/tenonrailContentNav.js'));
  const t = makeBox(w);
  w.SdyContentNav.install(t.box);
  const panel = w.document.getElementById('panel-moments');

  t.box.switchTab('moments');
  ok('E1 「动态」仍然先等包（面板还没揭开）', panel.hidden === true, 'hidden=' + panel.hidden);
  ok('E2 「动态」不挂浅灰', !panel.classList.contains('tenonrail-panel-warming'), panel.className);
  t.done();
  await tick(30);
  ok('E3 包到齐后「动态」才揭开', panel.hidden === false, 'hidden=' + panel.hidden);
  ok('E4 「动态」不触发 kickNumbers（那是个人中心的补刷）', t.counters.kickNumbers === 0,
    'kickNumbers=' + t.counters.kickNumbers);
  dom.window.close();
}

/* 预热层样式判据（规范 §4.2-745）：正反两侧共用同一个函数，才叫「反向验证」——
   真 CSS 必须过；旧浅灰 / 旧禁点 / 删掉规则 / 半回退都必须不过。
   判的是「挂上预热标记时页面不许变灰、不许点不动」，不是「这条规则不许存在」：
   规则必须显式写 opacity:1 + pointer-events:auto，脚本没到齐也按正常页面给看。 */
function warmStyleOk(css) {
  const m = String(css).match(/#app > main > #panel-profile\.tenonrail-panel-warming\s*\{([^}]*)\}/);
  if (!m) return false;                                        // 规则被删 → 红
  const body = m[1];
  if (!/opacity\s*:\s*1\b/.test(body)) return false;            // 没写 1（含回退 .55）→ 红
  if (!/pointer-events\s*:\s*auto\b/.test(body)) return false;  // 没写 auto（含回退 none）→ 红
  if (/opacity\s*:\s*0?\.\d+/.test(body)) return false;         // 残留半透明 → 红
  if (/pointer-events\s*:\s*none/.test(body)) return false;     // 残留禁点 → 红
  return true;
}

/* 反向验证夹具：上一版「拦得合理」的旧口径写法，新闸必须仍红（§4.2-363）。
   退役条件（不写时间）：只有主人重新拍板要恢复「预热期间铺灰/禁点」，并同一笔改
   content-app.css + 本反证 + §4.2-745 之后，这些样本才不再是错；在那之前，
   任何一处回退都属「把先亮页面改回等脚本」，判据必须红。 */
const OLD_WARM = '#app > main > #panel-profile.tenonrail-panel-warming { opacity: .55; pointer-events: none; }';
const HALF_DIM = '#app > main > #panel-profile.tenonrail-panel-warming { opacity: .55; pointer-events: auto; }';
const HALF_LOCK = '#app > main > #panel-profile.tenonrail-panel-warming { opacity: 1; pointer-events: none; }';
const NO_RULE = '/* 预热规则整段删掉了 */';

function partC() {
  /* F. 10s 兜底：预热标记不能永久挂着。真跑太久，这里只验「beginWarm 里确实挂了 10000ms 的兜底」 */
  const src = read('content/js/tenonrailContentNav.js');
  ok('F1 预热标记有 10s 兜底（真挂住也不能永远不收敛）',
    /warmTimer\s*=\s*global\.setTimeout\([\s\S]{0,160}\},\s*10000\)/.test(src),
    '未找到 10000ms 兜底');
  ok('F2 预热标记挂摘只走 beginWarm/endWarm（不散落 add/remove）',
    (src.match(/tenonrail-panel-warming/g) || []).length === 1);
  ok('F3 预热层按新口径：显式不铺灰、不禁点（脚本没到齐也先按正常页面给看）',
    warmStyleOk(read('content/css/content-app.css')));
  ok('F4 反向验证：旧浅灰 + 禁点（.55 / none）仍必红', warmStyleOk(OLD_WARM) === false);
  ok('F5 反向验证：半回退只改回浅灰仍必红', warmStyleOk(HALF_DIM) === false);
  ok('F6 反向验证：半回退只改回禁点仍必红', warmStyleOk(HALF_LOCK) === false);
  ok('F7 反向验证：删掉预热规则整段仍必红（不许靠删规则混过）', warmStyleOk(NO_RULE) === false);
}

(function main() {
  console.log('== A/B/C/D. 先揭面板 + 补刷 + 读数 + 摘浅灰 ==');
  partA().then(partB).then(function () {
    console.log('== F. 兜底与样式 ==');
    partC();
    console.log('\n' + (bad ? '红 ' + bad + ' / ' + total : '全绿 ' + total + ' 项'));
    process.exit(bad ? 1 : 0);
  }).catch(function (e) { console.error(e); process.exit(1); });
})();
