'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function rulesOf(css) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    out.push({ sel: m[1].replace(/\s+/g, ' ').trim(), body: m[2] });
  }
  return out;
}

function isTopBar(sel) {
  return /(overlay-header|login-header|page-header|title-bar|full-comment-header|(^|[\s,])\.topbar([\s,.:#[]|$))/.test(sel);
}

function setsBarBox(body) {
  return /padding-top\s*:|padding\s*:|top\s*:|min-height\s*:|height\s*:/.test(body);
}

function hasSatPad(body) {
  return /--tenonrail-sat/.test(body);
}

function scopeKey(sel) {
  var m = sel.match(/\.login-modal\.is-register|\.profile-overlay|\.topbar|\.tenonrail-[\w-]+-open|#[\w-]+-overlay/);
  return m ? m[0] : '';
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
  const cssDir = path.join(baseFor(repoRoot(), 'content', 'css'), 'content', 'css');
  const bad = [];
  fs.readdirSync(cssDir).forEach(function (name) {
    if (!name.endsWith('.css')) return;
    const rules = rulesOf(fs.readFileSync(path.join(cssDir, name), 'utf8'));
    rules.forEach(function (rule) {
      if (!isTopBar(rule.sel) || !setsBarBox(rule.body)) return;
      if (hasSatPad(rule.body)) return;
      var key = scopeKey(rule.sel);
      var covered = key && rules.some(function (other) {
        return other !== rule && hasSatPad(other.body) && other.sel.indexOf(key) !== -1;
      });
      if (!covered) bad.push(name + ' ' + rule.sel.slice(0, 90));
    });
  });
  pass('所有顶栏自身或同一全屏层带 --tenonrail-sat', bad.length === 0);
  if (bad.length) lines.push('[FAIL] 顶栏未让出状态栏: ' + bad.slice(0, 8).join(' | '));
  const login = read('content/css/login-modal.css');
  const box = (login.split('.login-modal.is-register .login-box')[1] || '').slice(0, 240);
  pass('完整注册盒子顶用 --tenonrail-sat', /--tenonrail-sat/.test(box));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/status-bar-inset', run };
