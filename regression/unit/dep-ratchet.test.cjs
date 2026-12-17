'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { KEYS, readBaseline, judge } = require('../../scripts/lib/dep-ratchet.cjs');

const BASE = { unmappedFiles: 0, crossDomainEdges: 1479, sccNodes: 379, maxScc: 377, multiWriterSymbols: 33 };
function sum(o) { return Object.assign({}, BASE, o); }

test('KEYS 固定五格（环用 SCC 口径）', function () {
  assert.deepStrictEqual(KEYS, ['unmappedFiles', 'crossDomainEdges', 'sccNodes', 'maxScc', 'multiWriterSymbols']);
});

test('readBaseline 正常 JSON', function () {
  const b = readBaseline(JSON.stringify(BASE));
  assert.strictEqual(b.sccNodes, 379);
});

test('readBaseline 坏 JSON 回落 null', function () {
  assert.strictEqual(readBaseline('{oops'), null);
});

test('readBaseline 数组与标量回落 null', function () {
  assert.strictEqual(readBaseline('[]'), null);
  assert.strictEqual(readBaseline('42'), null);
  assert.strictEqual(readBaseline('null'), null);
});

test('readBaseline 缺省字段照常返回，由 judge 判缺键', function () {
  const b = readBaseline('{"sccNodes":379}');
  assert.ok(b);
  const v = judge(sum(BASE), b);
  assert.strictEqual(v.ok, false);
});

test('judge 全等基线为绿', function () {
  assert.strictEqual(judge(sum({}), BASE).ok, true);
});

test('judge 任一项下降仍为绿', function () {
  assert.strictEqual(judge(sum({ sccNodes: 377, maxScc: 300, crossDomainEdges: 0 }), BASE).ok, true);
});

/* 带宽生效后（2026-11-20h）「涨 1 就红」改成「超带宽才红」：BASE.sccNodes=379，带宽 1，
   +1 落在带宽内不红（记 drift），+2 才红。这条单测以前写死 380，属于跟实现一起过时的判据。 */
test('judge 任一项上升超带宽为红且点名', function () {
  const v = judge(sum({ sccNodes: 381 }), BASE);
  assert.strictEqual(v.ok, false);
  assert.deepStrictEqual(v.violations.map(function (x) { return x.key; }), ['sccNodes']);
  assert.strictEqual(v.violations[0].now, 381);
});

test('judge 带宽内的上升不红，但记 drift（趋势仍可见）', function () {
  const v = judge(sum({ sccNodes: 380 }), BASE);
  assert.strictEqual(v.ok, true);
  assert.deepStrictEqual(v.drifts.map(function (x) { return x.key; }), ['sccNodes']);
});

test('judge 五项同时上升逐项列出', function () {
  const v = judge({ unmappedFiles: 1, crossDomainEdges: 2000, sccNodes: 500, maxScc: 400, multiWriterSymbols: 40 }, BASE);
  assert.strictEqual(v.violations.length, 5);
});

test('judge 不把 sccCount 计入判据（拆分进步不红）', function () {
  assert.strictEqual(judge(sum({ sccCount: 9 }), BASE).ok, true);
});

test('judge 基线缺键按红（不默认放行）', function () {
  const noScc = { unmappedFiles: 0, crossDomainEdges: 1479, multiWriterSymbols: 33 };
  const v = judge(sum({}), noScc);
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.violations[0].key, 'sccNodes');
  assert.strictEqual(v.violations[0].reason, '基线缺键');
});

test('judge 基线缺失按红', function () {
  const v = judge(sum({}), null);
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.violations[0].key, '(baseline)');
});

test('judge 读数缺键或 NaN 按红', function () {
  assert.strictEqual(judge({ unmappedFiles: 0 }, BASE).ok, false);
  assert.strictEqual(judge(sum({ sccNodes: NaN }), BASE).ok, false);
  assert.strictEqual(judge(sum({ sccNodes: '379' }), BASE).ok, false);
});

const { plannedRecords, plannedFieldFails } = require('../../scripts/lib/dep-ratchet.cjs');
const REC = { key: 'crossDomainEdges', value: 1486, owner: '主窗', knife: 'SIGN-FRESH-RESUME', reviewBy: '2099-01-01', revokeWhen: '回到 1484 即撤本条' };
function baseWith(rec) { return Object.assign({}, BASE, { planned: rec ? [rec] : [] }); }

test('形① 申报值＝实物值 ⇒ 这一格放行（预授权的唯一用途）', function () {
  assert.strictEqual(judge(sum({ crossDomainEdges: 1486 }), baseWith(REC)).ok, true);
});

test('形② 未申报的涨 ⇒ 红（今日形状不许被预授权面稀释）', function () {
  const v = judge(sum({ crossDomainEdges: 1486 }), BASE);
  assert.strictEqual(v.ok, false);
  assert.match(v.violations[0].reason, /未申报的涨/);
});

test('形③ 申报与实物不符 ⇒ 红并点名差值（少报与多涨同一枝）', function () {
  const less = judge(sum({ crossDomainEdges: 1485 }), baseWith(REC));
  assert.strictEqual(less.ok, false);
  assert.match(less.violations[0].reason, /申报 1486，实物 1485，差 -1/);
  const more = judge(sum({ crossDomainEdges: 1487 }), baseWith(REC));
  assert.match(more.violations[0].reason, /申报 1486，实物 1487，差 \+1/);
});

test('预授权过期 ⇒ 退回未申报形状（回收条件不许只当散文）', function () {
  const v = judge(sum({ crossDomainEdges: 1486 }), baseWith(Object.assign({}, REC, { reviewBy: '2020-01-01' })));
  assert.strictEqual(v.ok, false);
  assert.match(v.violations[0].reason, /已过期/);
});

test('预授权缺牙齿字段各自即红；空 planned 与不写该键同判', function () {
  ['owner', 'knife', 'reviewBy', 'revokeWhen'].forEach(function (field) {
    const rec = Object.assign({}, REC);
    delete rec[field];
    assert.ok(plannedFieldFails(rec).length > 0, field);
  });
  assert.deepStrictEqual(plannedRecords(BASE), []);
  assert.strictEqual(judge(sum({}), baseWith(null)).ok, judge(sum({}), BASE).ok);
});
