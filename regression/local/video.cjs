'use strict';
/**
 * video · 域内独立套件（深链门面）
 *
 * 被测件：本域专属最大件（首页目录，22 个 js、DOM 合计约 210）。
 * 不造目录节点，不调 renderCatalogView / showCatalogPanel。
 * 四条：
 *   ① 挂载：SdyHomeCatalog.init 与 fetchCatalog 是函数；
 *   ② 禁形：用户名、手机、密码、token 不得拼进 innerHTML（封面地址现走 escapeHtml）；
 *   ③ 禁形：滚动必须走 SdyStateWrite.scrollTop，不许 .scrollTop =；
 *   ④ 短路：正在加载时再翻页，在加请求号和画面板之前返回，fetch 0 次。
 * 加载期不碰 document。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL = 'content/js/home/home-catalog.js';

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
    fetch: slot('fetch'),
    SdyHomeCatalog: slot('SdyHomeCatalog')
  };

  try {
    globalThis.window = globalThis;
    let fetches = 0;
    globalThis.fetch = function () {
      fetches += 1;
      return Promise.resolve({ json: function () { return Promise.resolve({}); } });
    };

    let api = null;
    try {
      require(path.join(repoRoot(), REL));
      api = globalThis.SdyHomeCatalog;
    } catch (e) {
      api = null;
    }
    pass('SdyHomeCatalog 可加载且暴露 init 与 fetchCatalog',
      !!api && typeof api.init === 'function' && typeof api.fetchCatalog === 'function');

    /* 禁形（纯 ASCII，必须以 !/…/.test() 起手；正则里不许含中文） */
    pass('禁形：innerHTML 不得拼接 username/phone/password/token',
      !/\.innerHTML\s*=[^;\n]{0,160}\+\s*[A-Za-z0-9_.]*(?:username|phone|password|token)/.test(src));
    pass('禁形：不得绕过 SdyStateWrite 直写 scrollTop',
      !/\.scrollTop\s*=/.test(src));

    if (api) {
      const state = { catalogReq: 0, catalogState: { loading: true, items: [] } };
      api.init(state);
      let threw = false;
      let result = 'unset';
      try {
        result = await api.fetchCatalog('author', 1, true);
      } catch (e) {
        threw = true;
      }
      pass('加载中再翻页直接返回，不加请求、不发 fetch',
        !threw && result === undefined && state.catalogReq === 0 && fetches === 0);
    }
  } finally {
    restore(saved);
  }

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/video', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
