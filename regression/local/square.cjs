'use strict';
/**
 * square · 域内独立套件（深链门面）
 *
 * 被测件：`content/js/discoverRank.js`。本域 DOM 合计几十处。
 * 不造榜单节点，不调 showDiscoverBrowse / fillDiscoverDailyForYou。
 * 四条：
 *   ① 挂载：attach 返回 playSquareShare；
 *   ② 禁形：用户名、手机、密码、token 不得拼进 innerHTML（标题现走 escapeHtml）；
 *   ③ 禁形：把节点露出来必须走 SdyStateWrite.reveal，不许 .hidden = false；
 *   ④ 短路：没有投稿 id 时 toast 后返回，不 setTingdanCtx、不 playWork。
 * 这个文件没有登录闸。短路是缺 share_id，不是未登录。
 * 加载期不碰 document。垫片只给 playSquareShare 要用的 toast / playWork。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL = 'content/js/discoverRank.js';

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
    SdyDiscoverRank: slot('SdyDiscoverRank')
  };

  try {
    globalThis.window = globalThis;

    let api = null;
    try {
      require(path.join(repoRoot(), REL));
      api = globalThis.SdyDiscoverRank && globalThis.SdyDiscoverRank.attach({
        el: {},
        state: {},
        toast: function () {},
        setTingdanCtx: function () {},
        playWork: function () { return Promise.resolve(true); }
      });
    } catch (e) {
      api = null;
    }
    pass('SdyDiscoverRank.attach 可加载且返回 playSquareShare',
      !!api && typeof api.playSquareShare === 'function');

    /* 禁形（纯 ASCII，必须以 !/…/.test() 起手；正则里不许含中文） */
    pass('禁形：innerHTML 不得拼接 username/phone/password/token',
      !/\.innerHTML\s*=[^;\n]{0,160}\+\s*[A-Za-z0-9_.]*(?:username|phone|password|token)/.test(src));
    pass('禁形：不得绕过 SdyStateWrite.reveal 写 .hidden = false',
      !/\.hidden\s*=\s*false/.test(src));

    if (api) {
      const toasts = [];
      let tingdan = 0;
      let played = 0;
      const live = globalThis.SdyDiscoverRank.attach({
        el: {},
        state: {},
        toast: function (m) { toasts.push(m); },
        setTingdanCtx: function () { tingdan += 1; },
        playWork: function () { played += 1; return Promise.resolve(true); }
      });
      let threw = false;
      let result = null;
      try {
        result = await live.playSquareShare({});
      } catch (e) {
        threw = true;
      }
      pass('没有投稿 id 时只提示并返回，不切听单、不播放',
        !threw && result === false && toasts.indexOf('还没有这首投稿') >= 0 && tingdan === 0 && played === 0);
    }
  } finally {
    restore(saved);
  }

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/square', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
