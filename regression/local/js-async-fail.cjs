'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * JS 异步统一失败（F）：请求失败走同一拒绝出口；空 catch 只减不增。
 * 防：!/catch\(function \(\) \{\}\)/（请求链不许留空 catch）
 * 防：!/list = \[\]/（不许把失败画成空列表）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function countIgnore(src) {
  return (src.match(/\/\* ignore \*\//g) || []).length;
}
function countEmptyCatch(src) {
  return (src.match(/\.catch\(function \(\) \{\}\)/g) || []).length;
}

const OPENED = true;
/* 接入形状：SdyAsyncFail.reject(stage, err) */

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

  const helper = read('content/js/tenonrailAsyncFail.js');
  const works = read('content/js/tenonrailUserWorks.js');
  const status = read('content/js/tenonrailStatusBar.js');
  const all = works + status;

  if (!OPENED) {
    pass('F 错走法仍在：helper 未出现', helper.indexOf('SdyAsyncFail') < 0);
    pass('F 错走法仍在：请求链空 catch 还在', countEmptyCatch(all) >= 4);
  } else {
    pass('F helper 有 reject', /function reject\(stage, err, extra\)/.test(helper));
    pass('F 收藏/同步四处接入', (works.split('SdyAsyncFail.reject(').length - 1) >= 4);
    pass('F 状态栏一处接入', status.indexOf('SdyAsyncFail.reject(') >= 0);
    pass('F 请求链无空 catch 残留', countEmptyCatch(all) === 0);
    pass('防：请求链不许回归空 catch', !/\.catch\(function \(\) \{\}\)/.test(works));
    pass('防：失败不许画成空列表', !/list = \[\]/.test(works));
  }

  const ignoreN = countIgnore(works + status);
  const emptyN = countEmptyCatch(works + status);
  pass('F 棘轮：/* ignore */ ≤ 基线', ignoreN <= 40);
  pass('F 棘轮：空 .catch ≤ 基线', emptyN <= 12);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/js-async-fail', run };
