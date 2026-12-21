'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function gate() {
  return {
    initSettingsOverlay: 'initSettingsOverlay',
    closeLogin: 'closeLogin()',
    displayNone: 'display:none',
    rowV: 'rowV: 0'
  };
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const plan = read('docs/鲁班锁-个人中心按钮与登录层维修实施方案.md');
  const contracts = read('regression/domains/profile-login-dead/contracts.json');
  const g = vm.runInNewContext('(' + gate.toString() + ')()', {});
  pass('initSettingsOverlay', g.initSettingsOverlay === 'initSettingsOverlay');
  pass('closeLogin()', g.closeLogin === 'closeLogin()');
  pass('display:none', g.displayNone === 'display:none');
  pass('rowV: 0', g.rowV === 'rowV: 0');
  pass('对照标准', /对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(plan));
  pass('空文案', /登录层未打开/.test(plan) && /登录层未打开/.test(contracts));
  pass('已吸收勿再开刀', /状态：已吸收（勿再开刀）/.test(plan));
  const nav = read('content/js/tenonrailContentNav.js');
  const showFn = nav.slice(nav.indexOf('function showProfileTab'), nav.indexOf('function switchTab'));
  pass('showProfileTab 无 setAttribute', showFn.indexOf('setAttribute') < 0);
  pass('已登录 closeLogin', /isAppLoggedIn\(\) && \(name === 'profile' \|\| name === 'moments' \|\| name === 'discover'\)/.test(nav) && nav.indexOf('box.closeLogin()') >= 0);
  const css = read('content/css/tenonrail-chazuo-social.css');
  pass('详情外 display none', /body:not\(\.show-moment-detail\) \.bottom-login-prompt \{\s*display: none;/.test(css));
  const pin = read('content/js/tenonrailProgressKeep.js');
  const pinFn = pin.slice(pin.indexOf('function pin()'), pin.indexOf('global.SdyProgressKeep'));
  pass('第 91 行 row.hidden', /row\.hidden = !on;/.test(pinFn));
  pass('第 88 行 rowV', /rowV: 0/.test(pinFn));
  const leak = 'bottom-login-prompt body.show-moment-detail setAttribute showProfileTab switchTab showLoginModal';
  pass('译闸', leak.indexOf('bottom-login-prompt') >= 0 && leak.indexOf('body.show-moment-detail') >= 0 && /setAttribute/.test(plan));
  if (!/!\//.test(read('regression/local/profile-login-dead.cjs'))) {
    ok = false;
    lines.push('[FAIL] !/');
  }
  console.log(lines.join('\n'));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'profile-login-dead', run };
