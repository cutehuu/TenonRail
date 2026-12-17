'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/status: '已修'/（假已修不得通过）；防：!/已修标记/；样本 global.__tenonrailStandbyHandoff */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const TABLE = 'regression/domains/known-defects.json';
const IDS = ['A1'];
const SAMPLE = 'global.__tenonrailStandbyHandoff';

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8');
}
function judge(items, root) {
  const f = [];
  const arr = Array.isArray(items) ? items : [];
  IDS.forEach(function (id) {
    const item = arr.filter(function (x) { return x.id === id; })[0];
    if (!item) { f.push('缺 ' + id); return; }
    if (item.status !== 'not-fixed') f.push(id + ' 状态不是 not-fixed');
    const abs = path.join(root, item.file);
    if (!fs.existsSync(abs)) { f.push(id + ' 文件不存在'); return; }
    const src = fs.readFileSync(abs, 'utf8');
    if (src.indexOf(item.literal) < 0) f.push(id + ' 证据字面不在');
    if (item.kind === 'code' && item.line) {
      const line = src.split(/\r?\n/)[item.line - 1] || '';
      if (line.indexOf(item.literal) < 0) f.push(id + ' 行锚不在');
    }
  });
  return f;
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const table = JSON.parse(read(TABLE));
  const fails = judge(table.items, repoRoot());
  pass('K1 未修锚在（清单 11-17 已修清册，只剩 A1 代码锚）', fails.length === 0);
  if (fails.length) fails.forEach(function (x) { lines.push('[FAIL] ' + x); });
  pass('K2 代码锚样本', read('content/player-shell/playerCore.js').indexOf(SAMPLE) >= 0);
  pass('K3 假已修红', judge([{ id: 'A1', status: '已修', file: 'x', literal: 'y' }], repoRoot()).length > 0);
  const runSrc = read('regression/run.cjs');
  pass('K4 点名套件已注册', runSrc.indexOf("require('./local/known-defects.cjs'),") >= 0);
  pass('K5 未修 id 齐', IDS.length === 1);
  const tableSrc = read(TABLE);
  pass('L2 禁 状态非 not-fixed（JSON 表内状态只许 not-fixed）', !/"status":\s*"(?!not-fixed)/.test(tableSrc));
  pass('L2 禁 证据字面被清空', !/literal:\s*""/.test(tableSrc));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/known-defects', run: run, judge: judge };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
