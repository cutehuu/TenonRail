'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* A12 个人主页首屏不先写游客/访客；懒包就绪后再 init；换人先清旧身份；入口导出＋懒包顺序＋自有名缓存。
 * 防：!/SdySocialNav/；防：!/personalHomeModule.js/；
 * 防：!/heroName">访客</；防：!/无名字回退/；防：!/initPersonalHomePage/；
 * 防：!/TargetUserInfo/；防：!/tenonrailProfileView/；防：!/pendingName/；
 * 防：!/cachedName/；防：!/known-red/；防：!/基线外新增红当绿/；防：!/未注册/；防：!/initMs/
 * 必改字面：<div class="name" id="heroName"></div>
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const smokeTool = require('../../scripts/tenonrail-ui-smoke.cjs');

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }

function judgeHeroPhp(src) {
  const m = String(src).match(/<div class="name" id="heroName">([^<]*)<\/div>/);
  if (!m) return ['缺 heroName 节点'];
  return /游客|访客/.test(m[1]) ? ['heroName 静态占位仍带身份'] : [];
}
function judgeHeroJs(src) {
  const s = String(src);
  if (s.indexOf('heroName') < 0) return ['缺 heroName 写入点'];
  if (/targetInfo\.username\s*\|\|\s*'访客'/.test(s)) return ['无名字回退写访客'];
  if (s.indexOf('if (uname) nm.textContent = uname;') < 0) return ['缺无名字不写身份的判定'];
  return [];
}
function judgeLazyNav(navSrc, navLib) {
  const a = String(navSrc);
  const b = String(navLib);
  if (a.indexOf("SdyContentApp.ensureLazyList('js-06-profile')") < 0) return ['个人主页开层未先 ensure js-06-profile'];
  if (b.indexOf("SdyLazyLists.ensure(String(name || ''))") < 0) return ['app-shell 未接 SdyLazyLists.ensure'];
  return [];
}
function judgeFacade(src) {
  const m = String(src).match(/window\.SdyContentApp\s*=\s*\{([\s\S]*?)\n\s*\};/);
  if (!m) return ['缺 SdyContentApp 门面块'];
  if (m[1].indexOf('ensureLazyList: box.ensureLazyList') < 0) return ['门面未暴露 ensureLazyList'];
  return [];
}
function judgeClearStale(src) {
  const s = String(src);
  if (s.indexOf("pendingName.textContent = ''") < 0) return ['换 uid 前未清空 heroName'];
  if (s.indexOf("var pendingName = phEl('heroName');") < 0) return ['缺 heroName 读取'];
  if (s.indexOf('cachedName') < 0) return ['缺自有资料缓存名'];
  return [];
}
function judgeEntryExport(src) {
  const s = String(src);
  if (s.indexOf('global.switchToPersonalHomePage = switchToPersonalHomePage;') < 0) return ['未导出 window.switchToPersonalHomePage'];
  return [];
}
function judgeLazyOrder(src) {
  const s = String(src);
  if (s.indexOf('s.async = false;') < 0) return ['懒包动态脚本未排顺序'];
  return [];
}
function judgeT5Red() {
  const ev = {
    profile: { username: '诵读客', firstText: '访客', firstAt: 16, finalText: '访客', contentMs: -1, initMs: -1, guestBeforeContent: false },
    previews: [{ naturalWidth: 1, visible: true, opacity: 1, width: 1, height: 1 }],
  };
  const names = smokeTool.judge(ev, { knownRed: [] }, 0).fresh.map(function (x) { return x.check; });
  return ['profile-init-missing', 'profile-name-mismatch', 'profile-content-timeout'].every(function (n) { return names.indexOf(n) >= 0; }) ? [] : ['T5 红测丢失'];
}
function judgeSmokeTool(src) {
  const s = String(src);
  if (s.indexOf('profile-init-missing') < 0) return ['冒烟缺 profile-init-missing'];
  if (s.indexOf('initMs') < 0) return ['冒烟缺 initMs 读数'];
  return [];
}
function judgeBaseline(src) {
  const data = JSON.parse(String(src));
  const list = (data && data.knownRed) || [];
  if (!Array.isArray(list)) return ['known-red 不是数组'];
  const bad = list.filter(function (x) { return !x || !x.id || !x.check || !x.evidence || !x.expires; });
  if (bad.length) return ['known-red 条目缺编号/证据/到期'];
  const reentry = list.filter(function (x) { return x && (x.id === 'A12' || x.check === 'profile-guest-flash'); });
  return reentry.length ? ['A12 known-red 回潮'] : [];
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const php = read('content/personal-home-container.php');
  const hero = read('content/js/tenonrailPersonalHero.js');
  const nav = read('content/js/tenonrailSocialNav.js');
  const lazy = read('content/js/tenonrailLazyLists.js');
  const navLib = read('content/js/tenonrailContentNav.js');
  const app = read('content/js/content-app.js');
  const init = read('content/js/personal-home/personal-home-init.js');
  const smoke = read('scripts/tenonrail-ui-smoke.cjs');
  pass('A12-1 静态占位不带身份', judgeHeroPhp(php).length === 0);
  pass('A12-2 无名字不写身份', judgeHeroJs(hero).length === 0);
  pass('A12-3 懒包先 ensure 再 init', judgeLazyNav(nav, navLib).length === 0);
  pass('A12-18 门面暴露 ensureLazyList', judgeFacade(app).length === 0);
  pass('A12-19 反锁：门面缺 ensureLazyList 必红', judgeFacade('window.SdyContentApp = { toast: 1 };').length > 0);
  pass('A12-4 换人先清旧身份', judgeClearStale(init).length === 0);
  pass('A12-5 冒烟有 initMs 读数', judgeSmokeTool(smoke).length === 0);
  pass('A12-6 known-red 退场且不回潮', judgeBaseline(read('regression/domains/ui-smoke-baseline.json')).length === 0);
  pass('A12-7 套件已注册', read('regression/run.cjs').indexOf("require('./local/a12-profile-first.cjs'),") >= 0);
  pass('A12-8 反锁：仍写访客必红', judgeHeroPhp('<div class="name" id="heroName">访客</div>').length > 0);
  pass('A12-9 反锁：缺 ensure 必红', judgeLazyNav('function switchToPersonalHomePage(uid){ if (typeof global.initPersonalHomePage === "function") global.initPersonalHomePage(uid); }', '').length > 0);
  pass('A12-10 反锁：缺清空必红', judgeClearStale('function initPersonalHomePage(uid) { fetchTargetUserInfo(uid); }').length > 0);
  pass('A12-11 T5 红测保留：initMs/finalText 不符必红', judgeT5Red().length === 0);
  pass('A12-12 反锁：缺导出必红', judgeEntryExport(nav.replace('global.switchToPersonalHomePage = switchToPersonalHomePage;', '')).length > 0);
  pass('A12-13 反锁：懒包不排顺序必红', judgeLazyOrder(lazy.replace('s.async = false;', '')).length > 0);
  pass('A12-14 反锁：缺缓存名必红', judgeClearStale(init.replace(/cachedName/g, '')).length > 0);
  pass('A12-15 强反锁：入口命名空间后必须显式导出', !/\};\s*\}\)\(typeof window !== 'undefined' \? window : globalThis\);/.test(nav));
  pass('A12-16 强反锁：懒包脚本不得在 src 后直接 defer', !/s\.src = key;\s*s\.defer = true;/.test(lazy));
  pass('A12-17 强反锁：清旧后不得直接 fetch（须先写缓存名）', !/pendingName\.textContent = '';\s*fetchTargetUserInfo/.test(init));
  return { ok: ok, lines: lines };
}

module.exports = {
  name: 'local/a12-profile-first',
  run: run,
  judgeHeroPhp: judgeHeroPhp,
  judgeHeroJs: judgeHeroJs,
  judgeLazyNav: judgeLazyNav,
  judgeFacade: judgeFacade,
  judgeClearStale: judgeClearStale,
  judgeEntryExport: judgeEntryExport,
  judgeLazyOrder: judgeLazyOrder,
  judgeT5Red: judgeT5Red,
  judgeSmokeTool: judgeSmokeTool,
  judgeBaseline: judgeBaseline
};
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
