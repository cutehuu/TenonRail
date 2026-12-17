#!/usr/bin/env node
'use strict';
/**
 * 「个人中心整卡点不动 / 数字卡在 -- / 申请晚一拍」的反证（2026-11-12 真机）
 *   node docs/wip/_int/_profile-boot-counterproof.cjs
 *
 * 反的是什么（四条，各自独立）：
 *   A. **主因**：profileCenterModule.js 末尾用 `readyState === 'complete'` 判「现在能不能 init」。
 *      这个包是**按需懒加载**（js-06-profile，35 个文件，tenonrailLazyLists 动态插 script）。
 *      动态插入的 script 在 DOMContentLoaded 之后、load 事件之前执行时，readyState 正是
 *      `'interactive'` —— 既不是 'complete'，DOMContentLoaded 也**已经触发过**了。
 *      于是走 addEventListener('DOMContentLoaded', init) 那条路，监听永远等不到事件，
 *      init() 一次都不跑。而「主页 / 设置 / 申请 / 四个区间 / 清登录框残留」全在 init 里，
 *      结果就是整张卡点不动。冷启动第二次能好，是那一次 35 个文件落在 load 之后（complete）。
 *   B. 「申请」按钮在 panel-profile.php 里写死 hidden，等 bootstrap 回来才 reveal。
 *      首屏 HTML 里 $isAdminOrOwner 已经算好了（index.php:27），没用上 → 永远晚一拍。
 *   C. 统计卡：时长和**全员名次**挤在同一个请求里（api/user-stats.php:73-75，all 时跑两份
 *      全表 GROUP BY），前端 12s 超时一到就 catch 写回 '--'（profileUserStats.js:262-265）。
 *      时长本来几百毫秒就有，被名次拖死。
 *   D. loginModalFocusTrap 的 isModalOpen 只看 class `show`，不看 hidden / display。
 *      一个「show 但看不见」的登录框会把 #app 永久 inert，卡里怎么点都没反应。
 *
 * A / C / D 三段是**真跑 jsdom**：真加载脚本、真点、真读文本。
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

/* 个人中心最小骨架：统计卡 + 四个区间 + 申请/主页/设置三颗按钮 */
const PROFILE_HTML = `<!doctype html><html><body>
<div id="panel-profile">
  <div class="profile-home-admin-row">
    <button type="button" id="btn-profile-home">主页</button>
    <button type="button" id="btn-profile-applies" hidden>申请</button>
    <button type="button" id="btn-profile-settings">设置</button>
  </div>
  <div class="user-stats-card" id="userStatsCard">
    <div class="user-stats-grid">
      <div class="user-stat" id="onlineDurationBox">
        <div class="label" id="onlineDurationLabel">今日在线</div>
        <div class="value" id="onlineDurationText">--</div>
      </div>
      <div class="user-stat" id="listeningDurationBox">
        <div class="label" id="listeningDurationLabel">今日收听</div>
        <div class="value" id="listeningDurationText">--</div>
      </div>
    </div>
    <div class="user-stats-range">
      <span class="range-btn" data-range="today">今日</span>
      <span class="range-btn" data-range="7d">7天</span>
      <span class="range-btn" data-range="30d">30天</span>
      <span class="range-btn active" data-range="all">累计</span>
    </div>
    <div class="rank-badge" id="onlineRankBadge" style="display:none;"><div class="rank-title" id="onlineRankTitle">今日在线第--名</div></div>
    <div class="rank-badge" id="listeningRankBadge"><div class="rank-title" id="listeningRankTitle">今日收听第--名</div></div>
  </div>
</div>
</body></html>`;

function newDom(html, opts) {
  const dom = new JSDOM(html, Object.assign({ runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://x.test/' }, opts || {}));
  /* jsdom 没有 inert 反射属性，而 loginModalFocusTrap 有 `'inert' in box` 的前置判断。
     不补这一层，D 段会因为「根本不进那个分支」而假绿，测不出真东西。 */
  if (!('inert' in dom.window.document.createElement('div'))) {
    Object.defineProperty(dom.window.Element.prototype, 'inert', {
      configurable: true,
      get: function () { return this.hasAttribute('inert'); },
      set: function (v) { if (v) this.setAttribute('inert', ''); else this.removeAttribute('inert'); }
    });
  }
  return dom;
}
/* jsdom 的 readyState 是只读 getter；这里正是要复现「DOMContentLoaded 已过、load 未到」那一瞬 */
function forceReadyState(dom, value) {
  Object.defineProperty(dom.window.document, 'readyState', { configurable: true, get: function () { return value; } });
}

/* 装个人中心的两个件：先 SdyProfileUserStats（attach 源），再 stub 一个 SdyProfileAccount
   （只为了拿到「init 有没有跑到 initHomeLink」这个信号），最后 profileCenterModule。 */
function mountProfileCenter(dom, readyState) {
  const w = dom.window;
  w.__homeLinkCalls = 0;
  w.eval(read('content/js/profileUserStats.js'));
  /* 真机上 box.toast 由 SdyProfileCore 注入；这里只补这一个，别把 init 后面的分支全拦掉 */
  w.SdyProfileCore = { install: function (box) { box.toast = function () {}; } };
  w.SdyProfileAccount = {
    install: function (box) {
      box.initHomeLink = function () { w.__homeLinkCalls++; };
    }
  };
  forceReadyState(dom, readyState);
  w.eval(read('content/js/profileCenterModule.js'));
}

/* ============================== A. init 时序 ============================== */
async function partA() {
  if (!JSDOM) return;

  /* A1/A2：DOMContentLoaded 已过、load 未到（'interactive'）—— 真机冷启动/换壳后最常见的窗口 */
  {
    const dom = newProfileDom();
    await tick(30);
    mountProfileCenter(dom, 'interactive');
    await tick(20);
    const card = dom.window.document.getElementById('userStatsCard');
    ok('A1 readyState=interactive 时 init 立即执行（统计卡已绑）',
      !!(card && card._tenonrailBound === true), 'card._tenonrailBound=' + (card && card._tenonrailBound));
    ok('A2 readyState=interactive 时 initHomeLink 被调用（主页按钮有人管）',
      dom.window.__homeLinkCalls === 1, 'calls=' + dom.window.__homeLinkCalls);
    /* 关键点：不要再挂一个等不到的事件监听 */
    const ev = new dom.window.Event('DOMContentLoaded');
    const before = dom.window.__homeLinkCalls;
    dom.window.document.dispatchEvent(ev);
    await tick(10);
    ok('A3 延迟补发的 DOMContentLoaded 不会二次 init（幂等）',
      dom.window.__homeLinkCalls === before, 'before=' + before + ' after=' + dom.window.__homeLinkCalls);
    dom.window.close();
  }

  /* A4：首屏还在 loading —— 必须等 DOMContentLoaded，不能抢跑（面板节点可能还没解析到） */
  {
    const dom = newProfileDom();
    await tick(30);
    mountProfileCenter(dom, 'loading');
    const card = dom.window.document.getElementById('userStatsCard');
    ok('A4 readyState=loading 时不抢跑（card 未绑）', !(card && card._tenonrailBound === true));
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await tick(10);
    ok('A5 readyState=loading 收到 DOMContentLoaded 后 init 执行',
      dom.window.__homeLinkCalls === 1, 'calls=' + dom.window.__homeLinkCalls);
    dom.window.close();
  }

  /* A6：老路径（complete）不能坏 */
  {
    const dom = newProfileDom();
    await tick(30);
    mountProfileCenter(dom, 'complete');
    await tick(20);
    ok('A6 readyState=complete 时 init 立即执行（老行为保留）',
      dom.window.__homeLinkCalls === 1, 'calls=' + dom.window.__homeLinkCalls);
    dom.window.close();
  }
}
function newProfileDom() { return newDom(PROFILE_HTML); }

/* ============================ B. 申请按钮首屏 ============================ */
function partB() {
  const php = read('content/partials/panel-profile.php');
  const line = php.split(/\r?\n/).filter(function (l) { return l.indexOf('id="btn-profile-applies"') >= 0; })[0] || '';
  ok('B1 申请按钮的首屏 hidden 由 PHP 等级判定（$isAdminOrOwner）决定，不是写死',
    /\$isAdminOrOwner/.test(line), line.trim());
  ok('B2 申请按钮不再无条件 hidden', !/id="btn-profile-applies"\s+hidden/.test(line), line.trim());
  const idx = read('content/index.php');
  ok('B3 index.php 确实在 partial 之前算好了 $isAdminOrOwner', /\$isAdminOrOwner\s*=/.test(idx));
}

/* ========================== C. 统计两段式（真跑） ========================== */
async function partC() {
  if (!JSDOM) return;
  const dom = newProfileDom();
  const w = dom.window;
  await tick(10);
  w.eval(read('content/js/profileUserStats.js'));

  const calls = [];
  const api = w.SdyProfileUserStats.attach({
    currentUserId: function () { return 7; },
    apiGet: function (url) {
      calls.push(url);
      if (url.indexOf('skip_rank=1') >= 0) {
        /* 时长：快 */
        return new Promise(function (r) {
          setTimeout(function () { r({ ok: true, online_seconds: 3600, listening_seconds: 7200 }); }, 80);
        });
      }
      if (url.indexOf('rank_only=1') >= 0) {
        /* 名次：慢（全员名次要全表聚合，真机 12s 都不够） */
        return new Promise(function (r) {
          setTimeout(function () { r({ ok: true, rank: 5, online_rank: 9 }); }, 900);
        });
      }
      /* 旧形态：时长+名次一个请求，慢 */
      return new Promise(function (r) {
        setTimeout(function () { r({ ok: true, online_seconds: 3600, listening_seconds: 7200, rank: 5, online_rank: 9 }); }, 900);
      });
    },
    apiUrl: function (p) { return String(p); },
    showModal: function () {}, hideModal: function () {},
    viewerLevel: function () { return '会员'; },
    escapeCell: function (t) { return String(t); }
  });

  const p = api.renderUserStats('all');
  await tick(250);
  const onlineText = w.document.getElementById('onlineDurationText').textContent;
  const listenText = w.document.getElementById('listeningDurationText').textContent;

  ok('C1 时长请求独立先发（带 skip_rank=1），不等名次',
    calls.some(function (u) { return u.indexOf('skip_rank=1') >= 0; }), calls.join(' | '));
  ok('C2 名次单独发（rank_only=1），不重复算时长',
    calls.some(function (u) { return u.indexOf('rank_only=1') >= 0; }), calls.join(' | '));
  ok('C3 250ms 时数字已经画出来（不再等名次）',
    onlineText === '1小时' && listenText === '2小时', 'online=' + onlineText + ' listen=' + listenText);

  await tick(1000);
  await p;
  await tick(20);
  ok('C4 名次后到后单独写上标题，数字不被覆盖',
    String(w.document.getElementById('listeningRankTitle').textContent).indexOf('第5名') >= 0,
    w.document.getElementById('listeningRankTitle').textContent);
  const listenAfter = w.document.getElementById('listeningDurationText').textContent;
  ok('C5 名次到达后时长仍然是真值（没被写回 --）', listenAfter === '2小时', listenAfter);

  /* C6：名次请求彻底失败，不许把已经画好的数字写回 '--' */
  const dom2 = newProfileDom();
  const w2 = dom2.window;
  await tick(10);
  w2.eval(read('content/js/profileUserStats.js'));
  const api2 = w2.SdyProfileUserStats.attach({
    currentUserId: function () { return 7; },
    apiGet: function (url) {
      if (url.indexOf('skip_rank=1') >= 0) return Promise.resolve({ ok: true, online_seconds: 60, listening_seconds: 120 });
      return Promise.reject(new Error('rank_fail'));
    },
    apiUrl: function (p) { return String(p); },
    showModal: function () {}, hideModal: function () {},
    viewerLevel: function () { return '会员'; },
    escapeCell: function (t) { return String(t); }
  });
  await api2.renderUserStats('today');
  await tick(120);
  ok('C6 名次失败不污染时长',
    w2.document.getElementById('listeningDurationText').textContent === '2分',
    w2.document.getElementById('listeningDurationText').textContent);

  /* C7：用户 id 还是 0（bootstrap 未回）→ 不许把已有数字擦成 '--'，且要自己补一次 */
  const dom3 = newProfileDom();
  const w3 = dom3.window;
  await tick(10);
  w3.eval(read('content/js/profileUserStats.js'));
  let uid = 0;
  let hit = 0;
  const api3 = w3.SdyProfileUserStats.attach({
    currentUserId: function () { return uid; },
    apiGet: function (url) {
      hit++;
      return Promise.resolve({ ok: true, online_seconds: 60, listening_seconds: 120 });
    },
    apiUrl: function (p) { return String(p); },
    showModal: function () {}, hideModal: function () {},
    viewerLevel: function () { return '会员'; },
    escapeCell: function (t) { return String(t); }
  });
  const node = w3.document.getElementById('listeningDurationText');
  node.textContent = '3分'; /* 缓存已经画进来的样子 */
  await api3.renderUserStats('today');
  ok('C7a 用户 id 未就绪时不擦掉已画的内容', node.textContent === '3分', node.textContent);
  uid = 7;
  await tick(900);
  ok('C7b 用户 id 就绪后自己补画（不用等用户再点一次）', hit > 0 && node.textContent === '2分', 'hit=' + hit + ' text=' + node.textContent);

  dom.window.close(); dom2.window.close(); dom3.window.close();

  /* C8：名次那发挂死也不许拖住调用方——showProfileTab 是 Promise.all([refreshProfile, refreshStats])
     之后才 syncQuiet 用户作品，名次算进返回值会把整页后续动作一起拖到 20s。 */
  const dom4 = newProfileDom();
  const w4 = dom4.window;
  await tick(10);
  w4.eval(read('content/js/profileUserStats.js'));
  const api4 = w4.SdyProfileUserStats.attach({
    currentUserId: function () { return 7; },
    apiGet: function (url) {
      if (url.indexOf('skip_rank=1') >= 0) return Promise.resolve({ ok: true, online_seconds: 60, listening_seconds: 120 });
      return new Promise(function () { /* 永远不回 */ });
    },
    apiUrl: function (p) { return String(p); },
    showModal: function () {}, hideModal: function () {},
    viewerLevel: function () { return '会员'; },
    escapeCell: function (t) { return String(t); }
  });
  let settled = false;
  api4.renderUserStats('all').then(function () { settled = true; });
  await tick(200);
  ok('C8 名次挂死也不阻塞 renderUserStats 返回', settled === true, 'settled=' + settled);
  ok('C8b 名次挂死时数字照样画出来', w4.document.getElementById('onlineDurationText').textContent === '1分',
    w4.document.getElementById('onlineDurationText').textContent);
  dom4.window.close();
}

/* ============================= D. inert 判定 ============================= */
async function partD() {
  if (!JSDOM) return;
  /* D1：登录框 show 但 hidden —— 屏上看不见，绝不能把整页锁死 */
  {
    const dom = newDom(`<!doctype html><html><body>
<div id="app"><button type="button" id="b">x</button></div>
<div id="loginModal" class="show" hidden aria-hidden="true"></div>
</body></html>`);
    await tick(20);
    if (!('inert' in dom.window.document.createElement('div'))) {
      console.log('[SKIP] jsdom 不支持 inert，D 段跳过');
      dom.window.close();
      return;
    }
    dom.window.eval(read('content/js/loginModalFocusTrap.js'));
    /* 观察器是在 DOMContentLoaded 里建的；eval 时该事件已过，这里补一发 */
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await tick(20);
    const app = dom.window.document.getElementById('app');
    ok('D1 show 但 hidden 的登录框不锁 #app', !app.hasAttribute('inert') && app.inert !== true,
      'inert=' + app.getAttribute('inert'));
    dom.window.close();
  }
  /* D2：登录框真的开着 —— 必须锁（这条不能坏） */
  {
    const dom = newDom(`<!doctype html><html><body>
<div id="app"><button type="button" id="b">x</button></div>
<div id="loginModal" class="show"><input id="u"></div>
</body></html>`);
    await tick(20);
    dom.window.eval(read('content/js/loginModalFocusTrap.js'));
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await tick(20);
    const app = dom.window.document.getElementById('app');
    ok('D2 真开着的登录框仍然锁 #app', app.hasAttribute('inert') || app.inert === true,
      'inert=' + app.getAttribute('inert'));
    dom.window.close();
  }
}

(async function main() {
  console.log('== A. 个人中心 init 时序 ==');
  await partA();
  console.log('== B. 申请按钮首屏同步 ==');
  partB();
  console.log('== C. 统计两段式 ==');
  await partC();
  console.log('== D. inert 判定 ==');
  await partD();
  console.log('\n' + (bad ? '红 ' + bad + ' / ' + total : '全绿 ' + total + ' 项'));
  process.exit(bad ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
