#!/usr/bin/env node
'use strict';
/**
 * 掘金浏览器自动化 · 只建草稿（2026-12-18 主人选：浏览器自动化 + 只建草稿）
 *
 * 零依赖：Node 22 内置 WebSocket 直连 Chrome CDP，不装 playwright/puppeteer。
 * 边界（产生端就对，不靠闸）：
 *   ① 只建草稿——本工具绝不点"发布"，只找"存草稿"按钮；找不到明确报错（不静默假绿）。
 *   ② 内容白名单——只接受 docs/wip/_promo/juejin.md（本仓引流工具生成），不读自由文本、不现编。
 *   ③ 独立 profile——登录态存在 .tmp/juejin-profile，不碰主人日常浏览器；gitignore 不进仓。
 *   ④ DOM 选择器可配置——掘金是 React 应用，DOM 会变；选择器放 manifest，找不到就报"需更新选择器"，不猜。
 *
 * 用法：
 *   node scripts/tenonrail-juejin-cdp.cjs --login              启动浏览器，主人自己登录掘金，登录后回车退出
 *   node scripts/tenonrail-juejin-cdp.cjs --status             只读：检测 CDP 与登录态
 *   node scripts/tenonrail-juejin-cdp.cjs --draft              从白名单文案建草稿（不发布）
 *   node scripts/tenonrail-juejin-cdp.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
// profile 放已登记忽略的 docs/wip/_int/ 下——登录 cookie 不进 git，且不用改忽略范围判据（双写）
const PROFILE = path.join(ROOT, 'docs/wip/_int/juejin-profile');
const DRAFT_FILE = path.join(ROOT, 'docs/wip/_promo/juejin.md');
const PORT = 9229;
const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
// 掘金编辑器 DOM 选择器（可配置，找不到逐个尝试，全失败则报错不猜）
const SELECTORS = {
  editor: ['[contenteditable="true"]', '.CodeMirror', '.monaco-editor', 'textarea'],
  title: ['input[placeholder*="标题"]', 'input[name="title"]', '.title-input input'],
  saveDraft: ['button:has-text("存草稿")', 'button:contains("存草稿")', '[class*="draft"]'],
};

function findChrome() {
  return CHROME_CANDIDATES.find(p => fs.existsSync(p)) || null;
}
function cdpGet(endpoint) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: endpoint }, res => {
      let b = ''; res.on('data', c => b += c); res.on('end', () => {
        try { resolve(JSON.parse(b)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}
async function cdpReady() {
  try { const v = await cdpGet('/json/version'); return v && v.Browser ? v : null; }
  catch (e) { return null; }
}
function launchChrome(headless) {
  const chrome = findChrome();
  if (!chrome) return { ok: false, why: '找不到 Chrome/Edge 可执行文件' };
  if (!fs.existsSync(PROFILE)) fs.mkdirSync(PROFILE, { recursive: true });
  const args = ['--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE,
    '--no-first-run', '--no-default-browser-check',
    headless ? '--headless=new' : '--new-window', 'https://juejin.cn/'];
  // detached + unref：Chrome 必须脱离本命令持续运行，否则 --login 一退出浏览器就没了、
  // 主人来不及登录、profile 也留不下 cookie（2026-12-18 实测踩坑）。
  const child = spawn(chrome, args, { detached: true, stdio: 'ignore' });
  child.unref();
  return { ok: true, child, chrome, args };
}
/** 最小 CDP WebSocket 客户端：连第一个页面 target，发命令、等响应。 */
async function connectPage() {
  let targets;
  try { targets = await cdpGet('/json/list'); }
  catch (e) { return { ok: false, why: 'CDP 未就绪（先跑 --login 启动浏览器）：' + e.message }; }

  const page = (targets || []).find(t => t.type === 'page');
  if (!page || !page.webSocketDebuggerUrl) return { ok: false, why: '无可用页面 target' };
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve; ws.onerror = reject;
    setTimeout(() => reject(new Error('WebSocket 连接超时')), 5000);
  });
  let seq = 0;
  const waiters = new Map();
  ws.onmessage = ev => {
    let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (msg.id && waiters.has(msg.id)) { waiters.get(msg.id)(msg); waiters.delete(msg.id); }
  };
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++seq;
    waiters.set(id, msg => msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result));
    ws.send(JSON.stringify({ id, method, params: params || {} }));
    setTimeout(() => { if (waiters.has(id)) { waiters.delete(id); reject(new Error(method + ' 超时')); } }, 15000);
  });
  return { ok: true, ws, send };
}
async function waitForCdp(tries = 20) {
  for (let i = 0; i < tries; i++) {
    const v = await cdpReady(); if (v) return v;
    await new Promise(r => setTimeout(r, 500));
  }
  return null;
}
/** 只读：检测登录态（掘金用户 API 在页面上下文里 fetch）。 */
async function checkLogin() {
  const c = await connectPage();
  if (!c.ok) return { ok: false, why: c.why };
  try {
    await c.send('Page.enable', {});
    await c.send('Page.navigate', { url: 'https://juejin.cn/' });
    await new Promise(r => setTimeout(r, 2000));
    const r = await c.send('Runtime.evaluate', {
      expression: `fetch('https://api.juejin.cn/user_api/v1/user/get',{credentials:'include'}).then(r=>r.json()).then(j=>JSON.stringify({loggedIn:!!(j.data&&j.data.user_id),name:j.data&&j.data.user_name}))`,
      awaitPromise: true, returnByValue: true,
    });
    let parsed = {}; try { parsed = JSON.parse(r.result.value); } catch (e) {}
    return { ok: true, ...parsed };
  } finally { c.ws.close(); }
}
/** 从白名单文案解析标题和正文（不现编）。 */
function parseDraft() {
  if (!fs.existsSync(DRAFT_FILE)) return { ok: false, why: '白名单文案不存在：' + DRAFT_FILE + '（先跑 tenonrail-community-promo.cjs --generate）' };
  const doc = fs.readFileSync(DRAFT_FILE, 'utf8');
  const m = /^# (.+)$/m.exec(doc);
  if (!m) return { ok: false, why: '文案缺一级标题（# 标题）' };
  // 正文 = 标题行之后、去掉尾部"仓库/发布入口/说明"元信息
  const body = doc.replace(/^# .+$/m, '').replace(/仓库：https?:.*$/m, '').replace(/发布入口：https?:.*$/m, '').replace(/^> 文案由.*$/m, '').trim();
  return { ok: true, title: m[1].trim(), body };
}
/** 建草稿：导航到编辑器 → 尝试选择器填标题/正文 → 找"存草稿"按钮 → 点它。绝不点"发布"。 */
async function createDraft() {
  const d = parseDraft();
  if (!d.ok) return d;
  const c = await connectPage();
  if (!c.ok) return c;
  try {
    await c.send('Page.enable', {});
    await c.send('Page.navigate', { url: 'https://juejin.cn/editor/drafts/new' });
    await new Promise(r => setTimeout(r, 3000));
    // 找标题输入框：逐个尝试选择器，找到第一个存在的就聚焦插入
    async function tryInsert(selectors, text, label) {
      for (const sel of selectors) {
        const expr = `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.focus();return true;})()`;
        const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true });
        if (r.result && r.result.value === true) {
          await c.send('Input.insertText', { text });
          return { ok: true, selector: sel };
        }
      }
      return { ok: false, why: label + ' 选择器全未命中，需更新 SELECTORS（掘金 DOM 可能变了）' };
    }
    const titleR = await tryInsert(SELECTORS.title, d.title, '标题');
    if (!titleR.ok) return { ok: false, why: titleR.why, noFakeGreen: true };
    const bodyR = await tryInsert(SELECTORS.editor, d.body, '正文');
    if (!bodyR.ok) return { ok: false, why: bodyR.why, noFakeGreen: true };
    // 找"存草稿"按钮：用文本匹配（不依赖 class），绝不点"发布"
    const saveExpr = `(()=>{const bs=[...document.querySelectorAll('button')];const b=bs.find(x=>/存草稿|保存草稿/.test(x.textContent||''));if(!b)return false;b.click();return true;})()`;
    const sr = await c.send('Runtime.evaluate', { expression: saveExpr, returnByValue: true });
    if (!(sr.result && sr.result.value === true)) return { ok: false, why: '未找到"存草稿"按钮（不点发布，避免误发）', noFakeGreen: true };
    await new Promise(r => setTimeout(r, 2000));
    return { ok: true, title: d.title, titleSelector: titleR.selector, bodySelector: bodyR.selector,
      note: '已点存草稿；请到掘金后台核对草稿标题/正文/分类/标签后手动发布。本工具不点发布。' };
  } finally { c.ws.close(); }
}
function selfCheck() {
  const checks = [];
  const ck = (n, ok) => checks.push([n, !!ok]);
  ck('Chrome可探测', !!findChrome());
  ck('profile在已登记忽略区(_int)', /[\\/]_int[\\/]/.test(PROFILE));
  ck('白名单文案路径钉死', /_promo[\\/]juejin\.md$/.test(DRAFT_FILE));
  ck('选择器可配置且含存草稿', Object.keys(SELECTORS).length >= 3 && SELECTORS.saveDraft.length > 0);
  ck('工具不点发布(源码级)', (function () {
    const s = fs.readFileSync(__filename, 'utf8');
    return !/发布.*\.click\(\)/.test(s) && /存草稿|保存草稿/.test(s);
  })());
  const d = parseDraft();
  ck('文案解析(有则可读,无则明确报错)', d.ok ? !!(d.title && d.body) : /先跑/.test(d.why));
  let bad = 0;
  checks.forEach(([n, ok]) => { console.log((ok ? '[OK] ' : '[BAD] ') + n); if (!ok) bad++; });
  console.log('[掘金CDP工具] ' + (bad ? bad + ' 项红' : '全绿'));
  if (bad) process.exitCode = 1;
}
async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) return selfCheck();
  if (argv.includes('--login')) {
    const r = await waitForCdp();
    if (!r) {
      const l = launchChrome(false);
      if (!l.ok) { console.log(JSON.stringify(l)); process.exitCode = 1; return; }
      console.log('浏览器已启动（独立 profile），请在窗口里登录掘金。');
      await waitForCdp();
    }
    const s = await checkLogin();
    console.log(JSON.stringify({ step: 'login', ...s }, null, 2));
    if (!s.loggedIn) {
      console.log('\n未检测到登录。请在刚打开的浏览器窗口里完成掘金登录，然后重跑：');
      console.log('  node scripts/tenonrail-juejin-cdp.cjs --status');
      process.exitCode = 1;
    } else {
      console.log('\n登录态已确认并保存在独立 profile。接下来跑 --draft 建草稿。');
    }
    return;
  }
  if (argv.includes('--status')) { console.log(JSON.stringify(await checkLogin(), null, 2)); return; }
  if (argv.includes('--draft')) {
    const r = await createDraft();
    console.log(JSON.stringify(r, null, 2));
    if (!r.ok) process.exitCode = 1;
    return;
  }
  console.log('用法：--login | --status | --draft | --self-check');
}
if (require.main === module) main().catch(e => { console.error('出错：' + e.message); process.exitCode = 1; });
module.exports = { findChrome, cdpReady, parseDraft, createDraft, SELECTORS, selfCheck };
