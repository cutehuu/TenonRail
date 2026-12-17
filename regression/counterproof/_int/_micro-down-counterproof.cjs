#!/usr/bin/env node
'use strict';
/**
 * 微信微下载接入的独立反证（2026-11-11）
 *   node docs/wip/_int/_micro-down-counterproof.cjs
 *
 * 反的是什么：`download/index.html` 接微下载时最容易犯的四类错，每一类都会让用户
 * 「点了没反应」或「跳到被微信拦掉的 apk 直链」——比不接更差。
 *   1. SDK 挂掉 ⇒ 按钮变死（没有 href 兜底）；
 *   2. 版本接口回来把 href 覆盖成 apk 直链（微信内点了「已停止访问」）；
 *   3. 用 `onclick =` 覆盖既有版本校验/进度条逻辑；
 *   4. 企业微信 / 小程序也跳微下载（那边根本打不开）。
 *
 * 做法：把页面里的内联脚本原样抽出来，在 vm 里配一套最小 DOM 桩跑，
 *   换不同 UA / 接口响应 / SDK 可用性，逐个断言。**不改页面文件**。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const PAGE = path.join(ROOT, 'download', 'index.html');

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' ⇒ ' + String(detail).slice(0, 300) : '')); }
}

const html = fs.readFileSync(PAGE, 'utf8');
const blocks = html.match(/<script>[\s\S]*?<\/script>/g) || [];
const body = blocks.length ? blocks[blocks.length - 1].replace(/^<script>/, '').replace(/<\/script>$/, '') : '';

/* ---------- 最小 DOM / 宿主桩 ---------- */
function makeEl(tag) {
  return {
    tagName: String(tag || 'div').toUpperCase(),
    children: [],
    attrs: {},
    style: {},
    className: '',
    textContent: '',
    href: '',
    src: '',
    hidden: false,
    _h: {},
    appendChild(c) { this.children.push(c); if (this.tagName === 'HEAD' || this.tagName === 'BODY') addedScripts.push(c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'href') this.href = this.attrs[k]; },
    getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; if (k === 'href') this.href = ''; },
    addEventListener(t, fn, cap) { (this._h[t] = this._h[t] || []).push({ fn: fn, cap: !!cap }); },
    dispatch(t, ev) { (this._h[t] || []).slice().forEach(function (h) { h.fn(ev); }); },
    hasListener(t) { return !!(this._h[t] && this._h[t].length); },
  };
}

let addedScripts = [];

function run(opts) {
  const o = opts || {};
  addedScripts = [];
  const nodes = {};
  ['btn-apk', 'browser-tip', 'ver-meta', 'progress-wrap', 'progress-track', 'progress-fill',
    'progress-label', 'btn-cancel', 'btn-share', 'btn-web'].forEach(function (id) {
    nodes[id] = makeEl(id === 'btn-apk' || id === 'btn-web' ? 'a' : 'div');
  });
  const apkLinks = [...html.matchAll(/<a[^>]*\bdata-tenonrail-apk="([^"]+)"[^>]*>/g)].map(([,channel]) => {
    const link = channel === 'official' ? nodes['btn-apk'] : makeEl('a');
    link.setAttribute('data-tenonrail-apk',channel);
    link.setAttribute('aria-disabled','true');
    return link;
  });

  const head = makeEl('head');
  const bodyEl = makeEl('body');
  const timers = [];
  const store = {};

  const sandbox = {
    console: { info() {}, warn() {}, log() {} },
    navigator: { userAgent: o.ua || '' },
    location: { search: o.search || '', href: 'https://example.com/your-project/download/' },
    localStorage: {
      getItem(k) { return store[k] == null ? null : store[k]; },
      setItem(k, v) { store[k] = String(v); },
    },
    document: {
      head: head,
      body: bodyEl,
      getElementById(id) { return nodes[id] || null; },
      querySelectorAll(selector) { return selector === '[data-tenonrail-apk]' ? apkLinks : []; },
      createElement(tag) { return makeEl(tag); },
    },
    setTimeout(fn, ms) { timers.push({ fn: fn, ms: ms || 0 }); return timers.length; },
    clearTimeout() {},
    AbortController: function () { this.signal = {}; this.abort = function () {}; },
    URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} },
    fetch(url) {
      if (String(url).indexOf('version_tenonrail') >= 0) {
        const payload = o.version || { success: true, version_name: '1.3.13', version_code: 17 };
        return Promise.resolve({ json() { return Promise.resolve(payload); }, ok: true, status: 200, headers: { get() { return ''; } } });
      }
      return Promise.resolve({ ok: true, status: 200, headers: { get() { return ''; } }, blob() { return Promise.resolve({ size: 0 }); } });
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(body, sandbox, { filename: 'download-inline.js' });

  return {
    nodes: nodes,
    timers: timers,
    sandbox: sandbox,
    addedScripts: function () { return addedScripts; },
    flush() {
      const list = timers.splice(0, timers.length);
      list.sort(function (a, b) { return a.ms - b.ms; }).forEach(function (t) { try { t.fn(); } catch (e) { void e; } });
    },
    sdkScript() {
      return addedScripts.filter(function (s) { return String(s.src || '').indexOf('micro-down-sdk') >= 0; })[0]
        || head.children.filter(function (s) { return String(s.src || '').indexOf('micro-down-sdk') >= 0; })[0]
        || null;
    },
    bannerScript() {
      return addedScripts.filter(function (s) { return String(s.src || '').indexOf('banner.js') >= 0; })[0] || null;
    },
  };
}

const UA = {
  wxAndroid: 'Mozilla/5.0 (Linux; Android 13; PGT-AN10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.44.2502(0x28002C35) WeChat/arm64',
  wxIOS: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.44(0x18002c2c) NetType/WIFI Language/zh_CN',
  wxwork: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36 wxwork/4.1.16 MicroMessenger/7.0.1 Language/zh ColorScheme/Light',
  mini: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36 MicroMessenger/8.0.44 miniProgram/wx12345',
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  qq: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/109.0 Mobile Safari/537.36 QQ/9.0.0',
};

const sleep = function () { return new Promise(function (r) { setImmediate(r); }); };

(async function main() {
  /* W1 微信 Android：href 是微下载链接 + channel 参数 */
  const a = run({ ua: UA.wxAndroid });
  ok('W1 微信(Android)：按钮 href＝应用宝微下载且带 channel=download_page',
    String(a.nodes['btn-apk'].href).indexOf('a.app.qq.com/o/simple.jsp') >= 0
    && String(a.nodes['btn-apk'].href).indexOf('pkgname=com.tenonrail.app') >= 0
    && String(a.nodes['btn-apk'].href).indexOf('channel=download_page') >= 0,
    a.nodes['btn-apk'].href);
  ok('W1b 微信内按钮文案改成「在应用宝中打开」且不再是禁用态（接口挂了也能点）',
    a.nodes['btn-apk'].textContent === '在应用宝中打开'
    && !a.nodes['btn-apk'].getAttribute('aria-disabled')
    && a.nodes['btn-apk'].style.pointerEvents === '');
  ok('W1c 微信内提示文案换成应用宝口径（不再让人「在浏览器中打开」当唯一出路）',
    String(a.nodes['browser-tip'].textContent).indexOf('应用宝') >= 0);

  /* W2 微信 iOS */
  const b = run({ ua: UA.wxIOS });
  ok('W2 微信(iOS)：href 同走微下载，提示改成「iOS 版暂未上架」（不给人白点）',
    String(b.nodes['btn-apk'].href).indexOf('a.app.qq.com') >= 0
    && String(b.nodes['browser-tip'].textContent).indexOf('iOS 版暂未上架') >= 0,
    b.nodes['browser-tip'].textContent);

  /* W3 版本接口回来不许把 href 覆盖成 apk 直链 */
  const c = run({ ua: UA.wxAndroid, version: { success: true, version_name: '1.3.13', version_code: 17, apk_url_oss: 'https://songdu2.oss-cn-shanghai.aliyuncs.com/tenonrail.apk' } });
  await sleep(); await sleep();
  ok('W3 微信内：版本接口返回 apk_url_oss 后 href 仍是微下载（覆盖回直链＝点了「已停止访问」）',
    String(c.nodes['btn-apk'].href).indexOf('a.app.qq.com') >= 0
    && String(c.nodes['btn-apk'].href).indexOf('aliyuncs.com') < 0,
    c.nodes['btn-apk'].href);

  /* W4 微信外原行为不许破 */
  const d = run({ ua: UA.chrome, version: { success: true, version_name: '1.3.13', version_code: 17, apk_url_oss: 'https://songdu2.oss-cn-shanghai.aliyuncs.com/tenonrail.apk' } });
  await sleep(); await sleep();
  ok('W4 微信外：接口回来照旧把 href 换成 OSS 直链（原有下载路径一个字没改）',
    String(d.nodes['btn-apk'].href).indexOf('aliyuncs.com') >= 0
    && String(d.nodes['btn-apk'].href).indexOf('a.app.qq.com') < 0,
    d.nodes['btn-apk'].href);
  const unnamed = run({ ua: UA.chrome });
  await sleep(); await sleep();
  ok('W4c 微信外：接口没有本频道地址时保持禁用',
    unnamed.nodes['btn-apk'].getAttribute('aria-disabled') === 'true' && !unnamed.nodes['btn-apk'].getAttribute('href'));
  ok('W4b 微信外：不加载微下载 SDK（不拖首屏、不引第三方脚本）', !d.sdkScript());

  /* W5 SDK 被拦：点击不拦默认跳转 */
  const e = run({ ua: UA.wxAndroid });
  e.flush();                    /* 触发 1.5s 后的预热 */
  ok('W5 微信内 1.5s 后才注入 SDK（先让页面能看能点）', !!e.sdkScript(), JSON.stringify(e.addedScripts().map(function (s) { return s.src; })));
  const sc = e.sdkScript();
  if (sc) sc.onerror();
  await sleep(); await sleep();
  const ev5 = { prevented: false, preventDefault() { this.prevented = true; } };
  e.nodes['btn-apk'].dispatch('click', ev5);
  ok('W6 SDK 加载失败：点击**不** preventDefault（交给 <a> 跳兜底链接，绝不「点了没反应」）', ev5.prevented === false);

  /* W7 SDK 可用：点击接管并调用 jumpMicroDownURL */
  const f = run({ ua: UA.wxAndroid });
  f.flush();
  const sc2 = f.sdkScript();
  let jumped = 0;
  f.sandbox.MicroDownSDK = {
    MicroDown: function () {
      this.init = function () { return Promise.resolve(true); };
      this.jumpMicroDownURL = function () { jumped += 1; return Promise.resolve(true); };
    },
  };
  if (sc2) sc2.onload();
  await sleep(); await sleep(); await sleep();
  const ev7 = { prevented: false, preventDefault() { this.prevented = true; } };
  f.nodes['btn-apk'].dispatch('click', ev7);
  ok('W7 SDK 就绪：点击被接管（preventDefault）且真调 jumpMicroDownURL 一次', ev7.prevented === true && jumped === 1,
    'prevented=' + ev7.prevented + ' jumped=' + jumped);

  /* W8 企业微信 / 小程序：不跳微下载 */
  const g = run({ ua: UA.wxwork });
  ok('W8 企业微信：href 不被改成微下载（那边打不开），提示「企业微信不支持」',
    String(g.nodes['btn-apk'].href).indexOf('a.app.qq.com') < 0
    && String(g.nodes['browser-tip'].textContent).indexOf('企业微信') >= 0,
    g.nodes['btn-apk'].href + ' / ' + g.nodes['browser-tip'].textContent);
  const h = run({ ua: UA.mini });
  ok('W8b 小程序 webview：href 不被改成微下载，提示「小程序内不能下载安装包」',
    String(h.nodes['btn-apk'].href).indexOf('a.app.qq.com') < 0
    && String(h.nodes['browser-tip'].textContent).indexOf('小程序') >= 0);

  /* W9 浮窗默认不加载（会与页面按钮叠层），?float=1 才加载 */
  const i = run({ ua: UA.wxAndroid });
  ok('W9 浮窗 banner 默认不注入（避免和页面按钮叠在一起）', !i.bannerScript());
  const j = run({ ua: UA.wxAndroid, search: '?float=1' });
  ok('W9b ?float=1 时才注入官方浮窗（留给 A/B）', !!j.bannerScript());

  /* W10 静态面：不许用 onclick 覆盖、不许空 catch、包名写对 */
  ok('W10 静态面：没有 `onclick =` 覆盖既有逻辑（覆盖会把版本校验/进度条全干掉）',
    !/\.onclick\s*=/.test(body) && /addEventListener\(\s*'click'/.test(body));
  /* 只看「这次新增的那段」（微下载分支），不与临时备份比——备份不进库，反证不能依赖它 */
  const segStart = body.indexOf('=== 微信内');
  const segEnd = body.indexOf("if (btn && !inWeChatOrQq)");
  const seg = (segStart >= 0 && segEnd > segStart) ? body.slice(segStart, segEnd) : '';
  ok('W11 新增的微下载分支里 0 个空 catch（债务基线不许被抬高）',
    seg.length > 0 && !/catch\s*\([^)]*\)\s*\{\s*\/\*\s*ignore\s*\*\/\s*\}/.test(seg)
    && !/\.catch\s*\(\s*function\s*\(\s*\)\s*\{\s*\}\s*\)/.test(seg)
    && !/catch\s*\([^)]*\)\s*\{\s*\}/.test(seg),
    'seg=' + seg.length);
  ok('W12 微下载链接带对包名与渠道参数（渠道缺了所有入口在后台都是一坨）',
    /a\.app\.qq\.com\/o\/simple\.jsp\?pkgname=com\.tenonrail\.app/.test(body)
    && /channel=/.test(body));

  console.log('[反证] ' + (bad === 0 ? '全部通过' : bad + ' 条失败') + '／共 ' + total + ' 条');
  process.exit(bad === 0 ? 0 : 1);
})().catch(function (err) {
  console.log('[反证] fatal: ' + ((err && err.stack) || err));
  process.exit(1);
});
