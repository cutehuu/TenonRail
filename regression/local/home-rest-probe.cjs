'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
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
  const plan = read('docs/鲁班锁-首页预热与其余报错探针实施方案.md');
  const contracts = read('regression/domains/home-rest-probe/contracts.json');
  pass('方案和空文案都写了暂无带字幕的作品', /暂无带字幕的作品/.test(plan) && /暂无带字幕的作品/.test(contracts));
  pass('方案点名预热 which 与 status', /which/.test(plan) && /status/.test(plan));
  const warm = read('content/js/tenonrailHomeWarm.js') + read('content/js/tenonrailHomeWarmPull.js');
  pass('预热失败仍会记 http', /fail\('http'/.test(warm));
  pass('apiBase 是函数时先调用', /typeof base === 'function'/.test(warm));
  const home = read('content/js/tenonrailHomeRecommendApply.js');
  const splash = read('content/js/tenonrailHomeChromeReady.js');
  pass('空文案仍在开屏格子', /暂无带字幕的作品/.test(splash) && /暂无带字幕的作品/.test(home));
  pass('格子空和开屏空都记下 writer', /paintEmpty\(gridEl, 'grid'\)/.test(home) && /home\.empty-copy/.test(splash));
  pass('首屏格子出来就摘顶栏绿圈', /replace && items\.length\) clearShellLoading\(\)/.test(home)
    && /function clearShellLoading/.test(home));
  pass('首屏别的块出来也摘绿圈', /function firstScreenShown/.test(splash)
    && /firstScreenShown\(\)/.test(splash)
    && /armShellWatch/.test(splash)
    && /一片白/.test(splash));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/home-rest-probe', run };
