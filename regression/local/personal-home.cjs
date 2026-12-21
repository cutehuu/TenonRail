'use strict';
/**
 * personal-home · 域内独立套件（深链门面）
 *
 * 被测件：`content/js/personal-home/personal-home-menu.js`。
 * 共享壳 personalHomeModule.js 不是实现。本目录 DOM 合计约 40 处。
 * 不造主页节点，不调 initUserGroupMenu / renderUserGroupMenuItems。
 * 四条：
 *   ① 挂载：PersonalHomeMenu.create 返回 toggleBlockUser；
 *   ② 禁形：用户名、手机、密码、token 不得拼进 innerHTML（用户名现写到 input.value）；
 *   ③ 禁形：不得 .scrollTop =。这个文件的显隐是 style.display，不拿它当禁形；
 *   ④ 短路：ViewerInfo 没有 id 时 toggleBlockUser toast 后返回，fetch 0 次。
 * 加载期不碰 document。require 前把 window 设成 globalThis。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL = 'content/js/personal-home/personal-home-menu.js';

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
    ViewerInfo: slot('ViewerInfo'),
    PersonalHomeMenu: slot('PersonalHomeMenu')
  };

  try {
    globalThis.window = globalThis;
    globalThis.ViewerInfo = null;
    let fetches = 0;
    globalThis.fetch = function () {
      fetches += 1;
      return Promise.resolve({ json: function () { return Promise.resolve({}); } });
    };

    let menu = null;
    const toasts = [];
    try {
      require(path.join(repoRoot(), REL));
      menu = globalThis.PersonalHomeMenu.create(
        {},
        {
          phEl: function () { return null; },
          showToast: function (m) { toasts.push(m); }
        },
        { showConfirmDialog: function () {} },
        { getTargetUserId: function () { return 0; } }
      );
    } catch (e) {
      menu = null;
    }
    pass('PersonalHomeMenu.create 可加载且返回 toggleBlockUser',
      !!menu && typeof menu.toggleBlockUser === 'function');

    /* 禁形（纯 ASCII，必须以 !/…/.test() 起手；正则里不许含中文） */
    pass('禁形：innerHTML 不得拼接 username/phone/password/token',
      !/\.innerHTML\s*=[^;\n]{0,160}\+\s*[A-Za-z0-9_.]*(?:username|phone|password|token)/.test(src));
    pass('禁形：不得绕过 SdyStateWrite 直写 scrollTop',
      !/\.scrollTop\s*=/.test(src));

    if (menu) {
      let threw = false;
      try {
        await menu.toggleBlockUser();
      } catch (e) {
        threw = true;
      }
      pass('未登录拉黑只提示并返回，不发请求',
        !threw && toasts.indexOf('请先登录') >= 0 && fetches === 0);
    }
  } finally {
    restore(saved);
  }

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/personal-home', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
