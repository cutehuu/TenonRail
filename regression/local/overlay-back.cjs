'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
}

function walkJs(dir, out) {
  fs.readdirSync(dir).forEach(function (name) {
    var abs = path.join(dir, name);
    if (fs.statSync(abs).isDirectory()) {
      if (name === 'vendor' || name === 'three') return;
      walkJs(abs, out);
      return;
    }
    if (name.endsWith('.js')) out.push(abs);
  });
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
  const login = read('content/js/tenonrailLoginModal.js');
  const profile = read('content/js/tenonrailProfilePrivacy.js');
  pass(
    '登录里的协议浮层挂后退栈',
    /SdyOverlayStack\.push\('profile-legal'/.test(login) && /location\.replace\(url\)/.test(login)
  );
  pass('个人中心里的协议页不给 iframe 再压一条历史', /location\.replace\(/.test(profile));
  const html = require('../lib/index-src.cjs').bundle();
  const ids = [];
  const re = /id="([^"]+)" class="profile-overlay"/g;
  let m;
  while ((m = re.exec(html))) ids.push(m[1]);
  ids.push('loginModal', 'loginAgreeDialog', 'logoutConfirmDialog');
  const files = [];
  walkJs(path.join(baseFor(repoRoot(), 'content', 'js'), 'content', 'js'), files);
  walkJs(path.join(baseFor(repoRoot(), 'content', 'player-shell'), 'content', 'player-shell'), files);
  const texts = files.map(function (abs) { return fs.readFileSync(abs, 'utf8'); });
  const missing = [];
  ids.forEach(function (id) {
    var hit = texts.some(function (src) {
      return src.indexOf(id) !== -1 && /SdyOverlayStack\.push|showModal\(|openProfileOverlay\(|\.push\(/.test(src);
    });
    if (!hit) missing.push(id);
  });
  pass('每个浮层都有后退关闭', missing.length === 0);
  if (missing.length) lines.push('[FAIL] 浮层未挂后退栈: ' + missing.join(','));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/overlay-back', run };
