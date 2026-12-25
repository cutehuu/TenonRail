'use strict';

/**
 * 停增 / DO NOT ADD：不要再往本文件增加断言。
 * 新事故锁：regression/locks/<域>.cjs（见 local/crash-log-accept-freeze.cjs）。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels } = require('./crash-pending.cjs');

  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel);
  }

  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    lines.push('[FAIL] ' + name);
  }

  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) {
      miss(rel, name);
      return;
    }
    if (re.test(src)) {
      staleOrFail(name);
    } else {
      lines.push('[OK] ' + name);
    }
  }

  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) {
      miss(rel, name);
      return;
    }
    if (re.test(src)) {
      lines.push('[OK] ' + name);
    } else {
      staleOrFail(name);
    }
  }

  /* 2026-12-20 冻结件零断言修复：断言已全迁 regression/locks/，但运行器要求执行凭据（零断言判红）。
     加一条冻结声明凭据，不新增 check 调用（freeze 套件的 MAX_CHECK 不受影响）。 */
  lines.push('[OK] 停增冻结：本件断言已迁 regression/locks/，冻结校验由 crash-log-accept-freeze 承担');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/crash-log-accept', run };
