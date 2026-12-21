'use strict';

/**
 * 按需加载第二刀：js-05-moments 延后到「瞬间」tab（复用刀 18 机关）。
 *
 * 逻辑链必改字面（与方案逐字）：'js-05-moments' / LAZY_LISTS = ['js-06-profile', 'js-05-moments']
 * / var LAZY_BY_TAB = { profile: 'js-06-profile', moments: 'js-05-moments' }; / LAZY_BY_TAB / LAZY_BY_TAB[name]
 * / SdyLazyLists.ensure(list) / switchTabNow(name) / name === 'moments'
 * / reportAccessDeny('moments-tab' / tenonrailLazyLists.js
 *
 * 防：!/js-04-messages/（消息清单不许搬进来：无 messages tab 且含实时/未读模块）
 * 防：!/tenonrailLazyLists.js/ 之外的改动（loader 契约不动）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const EXPORT = 'scripts/content-export-html.cjs';
const NAV = 'content/js/tenonrailContentNav.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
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

async function run() {
  const exp = read(EXPORT);
  const nav = read(NAV);
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* 2026-11-29 主人令彻底放弃懒加载：LAZY_LISTS=[]。
     旧锁钉"必须含 js-05 懒包"是旧策略，翻向为正：懒表必须空，js-05 已合并为同步大包。 */
  pass('L1 放弃懒加载：LAZY_LISTS 为空，js-05 走同步合并',
    /LAZY_LISTS\s*=\s*\[\s*\]/.test(exp));
  pass('L1 清单表没有 js-04', !/LAZY_LISTS[\s\S]{0,80}js-04-messages/.test(exp));
  /* 2026-11-24 主人：首屏减负——延后清单可以增加，但**每加一条必须在 nav 的 LAZY_BY_TAB 里有 tab 映射**
     （否则切到那页脚本还没到＝白屏）。判据从「只许两个」改成「两表同一集合」。 */
  /* 2026-11-29 策略翻向：放弃懒加载后 L=[] 是正解（旧的 L.length>0 恒红）。
     保留原反自作主张内核——**若有任何清单被偷偷塞回懒表，必须在 nav 有 tab 映射**
     （空集合 vacuous true；非空则逐项校验）。 */
  pass('L1 延后清单与 tab 映射一一对应（空表=全同步，非空必须配 tab）', (function () {
    const lists = (exp.match(/LAZY_LISTS\s*=\s*\[([^\]]*)\]/) || ['', ''])[1];
    const navTbl = (nav.match(/var LAZY_BY_TAB = \{([^}]*)\}/) || ['', ''])[1];
    const L = (lists.match(/'([^']+)'/g) || []).map(function (x) { return x.replace(/'/g, ''); });
    const N = (navTbl.match(/'([^']+)'/g) || []).map(function (x) { return x.replace(/'/g, ''); });
    return L.every(function (n) { return N.indexOf(n) >= 0; });
  })());
  pass('L1 tab 表至少含 profile/moments 两键', /profile: 'js-06-profile'/.test(nav) && /moments: 'js-05-moments'/.test(nav));
  pass('L2 清单表不许出现 js-04（反锁）', exp.length > 500 && !/LAZY_LISTS = \[[^\]]*js-04-messages/.test(exp));
  pass('L2 tab 表不许出现 js-04（反锁）', nav.length > 500 && !/LAZY_BY_TAB = \{[^}]*js-04-messages/.test(nav));
  pass('L1 nav 有 tab 表并查表', /var LAZY_BY_TAB = \{/.test(nav) && /LAZY_BY_TAB\[name\]/.test(nav));
  /* 2026-11-12：原先钉 `return switchTabNow(name);` 的字面；switchTabNow 现在多收一个 opts
     （记 t0/warming），判据放宽到「调用了 switchTabNow」这一层语义。 */
  pass('L1 switchTab 仍走 switchTabNow', /function switchTabNow\(/.test(nav) && /return switchTabNow\(name/.test(nav));
  const sw = sliceDecl(nav, 'function switchTab(name) {');
  pass('L1 访客拦截在 ensure 之前', !!sw
    && sw.indexOf("reportAccessDeny('moments-tab'") >= 0
    && sw.indexOf("reportAccessDeny('moments-tab'") < sw.indexOf('SdyLazyLists.ensure'));

  /* 行为：用桩跑 switchTab 的两条路径 */
  const src = sliceDecl(nav, 'function switchTab(name) {');
  if (!src) {
    ['L2 moments 先 ensure', 'L3 访客不 ensure', 'L4 profile 仍走 js-06'].forEach(function (n) { pass(n, false); });
  } else {
    function makeEnv(loggedIn) {
      const calls = { ensure: [], now: [], deny: [] };
      const table = { profile: 'js-06-profile', moments: 'js-05-moments' };
      const sandbox = {
        Promise: Promise,
        box: {
          isAppLoggedIn: function () { return loggedIn; },
          reportAccessDeny: function (tag) { calls.deny.push(tag); },
        },
        global: {
          SdyLazyLists: { ensure: function (l) { calls.ensure.push(l); return Promise.resolve(); } },
        },
        LAZY_BY_TAB_DECL: table,
      };
      sandbox.globalThis = sandbox;
      const body = src
        .replace('function switchTab(name) {', 'function switchTab(name) {')
        .replace(/var lazyList = LAZY_BY_TAB\[name\];/, 'var lazyList = LAZY_BY_TAB_DECL[name];');
      const wrapper = '(function (box, global, LAZY_BY_TAB) {' + body
        /* 2026-11-12：profile 分支改成「先揭面板、再等脚本」后，switchTab 里多了
           beginWarm / endWarm / noteLazyDone 三个闭包内函数，switchTabNow 也多收一个 opts。
           沙箱要把它们按字面契约补上，否则跑 profile 分支会 ReferenceError（不是产品坏了，
           是套件只桩了旧形态）。 */
        + '\n var __now = []; var __warm = [];'
        + '\n function switchTabNow(n, opts) { __now.push({ n: n, warming: !!(opts && opts.warming) }); }'
        + '\n function beginWarm(n) { __warm.push("begin:" + n); }'
        + '\n function endWarm(n) { __warm.push("end:" + (n || "all")); }'
        + '\n function noteLazyDone(n, ms) { __warm.push("done:" + n + ":" + (ms >= 0)); }'
        + '\n return { sw: function (n) { return switchTab(n); }, now: __now, warm: __warm }; })';
      const fn = vm.runInNewContext(wrapper, sandbox, { filename: 'nav.switchTab.vm.js' });
      const api = fn(sandbox.box, sandbox.global, table);
      return { swFn: api.sw, calls: calls, now: api.now, warm: api.warm };
    }
    const e1 = makeEnv(true);
    await e1.swFn('moments');
    pass('L2 moments 先 ensure', e1.calls.ensure[0] === 'js-05-moments' && e1.calls.deny.length === 0);
    const e2 = makeEnv(false);
    await e2.swFn('moments');
    pass('L3 访客不 ensure', e2.calls.deny[0] === 'moments-tab' && e2.calls.ensure.length === 0);
    const e3 = makeEnv(true);
    const p3 = e3.swFn('profile');
    pass('L4 profile 仍走 js-06', e3.calls.ensure[0] === 'js-06-profile');
    /* 2026-11-19 订正：L5/L6 原按「等包再揭」写，是 3129f6148「闸面跟现网默认开对齐」那天
       照 eb6eff429 的回退态对齐的——而那个回退违反了 11-12 主人拍板（出处：产品件
       content/js/tenonrailContentNav.js:240「个人中心『先揭面板、再等脚本』（2026-11-12 主人定）」，
       _profile-warm-counterproof.cjs 头注同口径，11-13 又拍板「先亮页面、再补脚本」）。
       对齐写错的现网＝把违反拍板的状态固化成断言，故按拍板订正：profile 同步就揭（带 warming），
       包到齐只是 settle（摘预热＋记 lazy-done），不再多切一次页。moments 的 L7/L8 不动。 */
    pass('L5 profile 同步先揭面板（不等包，带预热标记）',
      e3.now.length === 1 && e3.now[0].n === 'profile' && e3.now[0].warming === true);
    await p3;
    pass('L6 profile 包到齐后 settle：不再重复切页、摘预热、记 lazy-done',
      e3.now.length === 1 && e3.now[0].n === 'profile'
        && e3.warm.some(function (x) { return x.indexOf('end:profile') === 0; })
        && e3.warm.some(function (x) { return x.indexOf('done:profile:true') === 0; }));
    /* moments 不能跟着先揭面板（否则动态页会在脚本没到时先亮一个空壳） */
    const e4 = makeEnv(true);
    const p4 = e4.swFn('moments');
    pass('L7 moments 仍先等包（切页发生在 ensure 之后）', e4.now.length === 0);
    await p4;
    pass('L8 moments 的 switchTabNow 不带 warming', e4.now.length === 1 && e4.now[0].warming === false);
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/lazy-lists-moments', run: run };
