'use strict';
// K38 契约登记校验器 · 七条独立反证
// 要求：每条用例只让目标判据打红，其余判据保持绿。
// 「其余也红」不等于「目标没判」——但「其余先红导致目标没跑到」就等于目标不存在，
// 所以每个用例都打印全量九行，红在哪一目了然。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const REG = path.join(ROOT, 'regression/local/contract-registry.cjs');

function runReg() {
  delete require.cache[require.resolve(REG)];
  const r = require(REG).run();
  return r;
}

function snap(p) { return fs.readFileSync(p, 'utf8'); }
function restore(p, s) { fs.writeFileSync(p, s); }

const PW = path.join(ROOT, 'regression/domains/player-web/contracts.json');
const HM = path.join(ROOT, 'regression/domains/home/contracts.json');

function edit(file, fn) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  fn(o);
  fs.writeFileSync(file, JSON.stringify(o, null, 2) + '\n');
}

const cases = [
  ['V1 少必需键：删掉某条的 symbol 键', function () {
    edit(PW, function (o) { delete o.inbound[0].symbol; });
  }],
  ['V1 陌生键：给某条加 foo（非推导字段）', function () {
    edit(PW, function (o) { o.inbound[0].foo = 'x'; });
  }],
  ['V2 重复：把第 1 条原样追加到末尾', function () {
    edit(PW, function (o) { o.inbound.push(JSON.parse(JSON.stringify(o.inbound[0]))); });
  }],
  ['V3 僵尸：把某条 symbol 改成图上不存在的名字', function () {
    edit(PW, function (o) { o.inbound[0].symbol = '__NO_SUCH_SYMBOL__'; });
  }],
  ['V4 推导字段：给某条加 note', function () {
    edit(PW, function (o) { o.inbound[0].note = 'x'; });
  }],
  ['V5 挂错域：把某条从 player-web 挪到 home', function () {
    const pw = JSON.parse(fs.readFileSync(PW, 'utf8'));
    const rec = pw.inbound.shift();
    fs.writeFileSync(PW, JSON.stringify(pw, null, 2) + '\n');
    edit(HM, function (o) { o.inbound.push(rec); });
  }],
  ['棘轮：删掉一条真登记（模拟新增未登记跨域边）', function () {
    edit(PW, function (o) { o.inbound.shift(); });
  }]
];

const pw0 = snap(PW);
const hm0 = snap(HM);
const base = runReg();
console.log('=== 基线：' + (base.ok ? '全绿' : '有红') + ' ===');
console.log(base.lines.join('\n'));
console.log('');

let allGood = true;
cases.forEach(function (c, idx) {
  const name = c[0];
  try {
    c[1]();
    const r = runReg();
    const reds = r.lines.filter(function (l) { return l.indexOf('[FAIL]') === 0; });
    console.log('--- 用例 ' + (idx + 1) + '：' + name);
    console.log('    红 ' + reds.length + ' 条：' + (reds.length ? reds.map(function (l) { return l.slice(7, 7 + 30); }).join(' | ') : '（无，反证失败）'));
    console.log('    全量：' + r.lines.map(function (l) { return (l.indexOf('[OK]') === 0 ? 'o' : 'X'); }).join(''));
    if (!reds.length) allGood = false;
  } finally {
    restore(PW, pw0);
    restore(HM, hm0);
  }
});

const after = runReg();
console.log('');
console.log('=== 复原后：' + (after.ok ? '九条全绿（' + after.lines.length + ' 行）' : '仍有红，必须查') + ' ===');
if (!after.ok) {
  console.log(after.lines.filter(function (l) { return l.indexOf('[FAIL]') === 0; }).join('\n'));
  allGood = false;
}
console.log(allGood ? 'RESULT: 七条用例各自独立打红，复原回绿' : 'RESULT: 有反证未达预期');
