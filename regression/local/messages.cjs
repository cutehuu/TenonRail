'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * messages · 域内独立套件（深链门面，Q2 示范）
 *
 * 被测件：`content/js/messageListModule.js`（1381 行，本域专属最大件）。
 * 本域专属 js 的 DOM 操作合计一百多处。search 那轮的教训是：为了测深层渲染去 mock
 * 这些 DOM，断言会绑在字段类型上，假红一串，测不到契约。
 * 所以这里只做四条，不造消息列表节点、不调 render：
 *   ① 挂载：文件能加载，对外露出 init / loadMessageList；
 *   ② 禁形：用户名、手机、密码、token 不得拼进 innerHTML；
 *   ③ 禁形：列表滚动必须走 SdyStateWrite.scrollTop，不许 .scrollTop = 直写；
 *   ④ 短路：未登录时 loadMessageList 在发请求之前返回。
 *
 * 加载期这个文件只会 document.addEventListener 一次。垫片只为这一下，不是列表 DOM。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const REL = 'content/js/messageListModule.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function slot(key) {
  return { had: Object.prototype.hasOwnProperty.call(globalThis, key), val: globalThis[key] };
}

function restore(saved) {
  Object.keys(saved).forEach(function (key) {
    if (!saved[key].had) delete globalThis[key];
    else globalThis[key] = saved[key].val;
  });
}

async function run() {
  const lines = [];
  const fails = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) { lines.push('[OK] ' + name); return; }
    ok = false;
    lines.push('[FAIL] ' + name);
    fails.push(name);
  }

  const src = read(REL);
  const saved = {
    window: slot('window'),
    document: slot('document'),
    fetch: slot('fetch'),
    UserHeader: slot('UserHeader'),
    alert: slot('alert'),
    MessageListModule: slot('MessageListModule')
  };

  try {
    globalThis.window = globalThis;
    globalThis.document = {
      addEventListener: function () {},
      getElementById: function () { return null; }
    };
    globalThis.alert = function () {};

    let loaded = false;
    try {
      require(path.join(baseFor(repoRoot(), REL), REL));
      const api = globalThis.MessageListModule;
      loaded = !!api && typeof api.init === 'function' && typeof api.loadMessageList === 'function';
    } catch (e) {
      loaded = false;
    }
    pass('MessageListModule 可加载且暴露 init 与 loadMessageList', loaded);

    /* 禁形（纯 ASCII，必须以 !/…/.test() 起手；正则里不许含中文） */
    pass('禁形：innerHTML 不得拼接 username/phone/password/token',
      !/\.innerHTML\s*=[^;\n]{0,160}\+\s*[A-Za-z0-9_.]*(?:username|phone|password|token)/.test(src));
    pass('禁形：不得绕过 SdyStateWrite 直写 scrollTop',
      !/\.scrollTop\s*=/.test(src));

    /* BUG-2026-11-001（2026-11-12）：滚到顶抛 `ReferenceError: global is not defined`。
       病灶不是 `global.SdyStateWrite.scrollTop` 这一行写错，而是**文件是个没有形参的 IIFE**：
       里面每一处 `global.` 都指向一个不存在的变量。所以这条禁的是「裸写」本身 ——
       只要文件里出现 `global.`，就必须同时满足「IIFE 有形参 global」＋「以 window 收尾」。
       两条缺一即红；把形参删掉（回到 bug 形态）立刻红。 */
    const bareGlobal = /\bglobal\./.test(src);
    const hasGlobalParam = /\(function\s*\(\s*global\s*\)\s*\{/.test(src);
    const closedWithWindow = /\}\)\(typeof window !== 'undefined' \? window : globalThis\)/.test(src);
    pass('禁形：裸写 global 必须先由 IIFE 注入（滚顶 ReferenceError 的根因）',
      !bareGlobal || (hasGlobalParam && closedWithWindow),
      bareGlobal && !hasGlobalParam ? '文件里有 global. 却没有 (function(global) 形参' : '');

    /* 2026-11-12 排期第一刀：让本套件**真的读一次** `content/js/messageCacheResolve.js`。
       目的有两个：① 发版收窄不再因为「这个文件没有套件读过」而退回整域；
       ② 锁一条现成契约 —— 没有会话缓存时 `resolveCachedMessages` 返回 null
       （读侧不得凭空虚造成员，否则调用方会拿空会话去画列表）。
       不新造节点、不 mock 模块：只给它一个空 window，看它自己怎么答。 */
    const cacheSrc = read('content/js/messageCacheResolve.js');
    let cacheApi = null;
    if (cacheSrc) {
      const sandbox = {
        localStorage: { getItem: function () { return null; }, setItem: function () {} },
        JSON: JSON,
        parseInt: parseInt,
        console: console,
        setTimeout: setTimeout,
      };
      sandbox.window = sandbox;
      try {
        require('vm').createContext(sandbox);
        require('vm').runInContext(cacheSrc, sandbox, { filename: 'messageCacheResolve.js' });
        cacheApi = sandbox.SdyMessageCacheResolve || null;
      } catch (eCache) {
        cacheApi = null;
      }
    }
    pass('messageCacheResolve.js 可加载且暴露 resolveCachedMessages',
      !!cacheApi && typeof cacheApi.resolveCachedMessages === 'function');
    pass('无会话缓存时 resolveCachedMessages 返回 null（不凭空虚造）',
      !!cacheApi && cacheApi.resolveCachedMessages(1, 2) === null);

    if (loaded) {
      let hits = 0;
      let modalN = 0;
      globalThis.fetch = function () { hits += 1; return Promise.reject(new Error('no-fetch')); };
      globalThis.UserHeader = {
        isLoggedIn: function () { return false; },
        showLoginModal: function () { modalN += 1; }
      };
      let threw = false;
      try {
        await globalThis.MessageListModule.loadMessageList();
      } catch (e) {
        threw = true;
      }
      pass('未登录 loadMessageList 弹登录后返回且不发请求', !threw && modalN === 1 && hits === 0);
    }
  } finally {
    restore(saved);
  }

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/messages', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
