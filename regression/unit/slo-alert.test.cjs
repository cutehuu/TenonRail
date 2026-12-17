'use strict';
/* 纯函数单测：scripts/lib/slo-alert-core.cjs（SLO 告警状态机）
   跑法：node --test regression/unit/slo-alert.test.cjs
   锁的是「什么样的事件该发、重复期怎么算、恢复怎么记」三类边界；
   取数与落盘由 regression/local/slo-alert.cjs 端到端兜住。 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const core = require(path.join(ROOT, 'scripts', 'lib', 'slo-alert-core.cjs'));

const NOW = new Date(2026, 9, 30, 13, 0, 0).getTime();
const H = 3600 * 1000;

function chk(id, pass, value) {
    return { id: id, value: value || '1/10 = 10.00%', pass: pass };
}

// —— 基础映射 ——
test('metricKey 取 id 第一段；空 id 返回空串', function () {
    assert.strictEqual(core.metricKey(chk('S3 page.last:fail 占比', false)), 'S3');
    assert.strictEqual(core.metricKey(chk('S4', true)), 'S4');
    assert.strictEqual(core.metricKey({ value: 'x' }), '');
    assert.strictEqual(core.metricKey(null), '');
});

test('statusOf 三态：true/false/null，缺 pass 归 unjudged', function () {
    assert.strictEqual(core.statusOf(chk('S1', true)), 'ok');
    assert.strictEqual(core.statusOf(chk('S1', false)), 'breach');
    assert.strictEqual(core.statusOf(chk('S1', null)), 'unjudged');
    assert.strictEqual(core.statusOf({ id: 'S1' }), 'unjudged');
});

test('fmtTs 输出本地时间串（年月日时分秒）', function () {
    assert.strictEqual(core.fmtTs(new Date(2026, 9, 30, 13, 5, 9).getTime()), '2026-10-30 13:05:09');
    assert.strictEqual(core.fmtTs(new Date(2026, 0, 1, 0, 0, 0).getTime()), '2026-01-01 00:00:00');
});

// —— 事件判决 ——
test('首次 breach 发 new-breach 并记 lastAlertAt', function () {
    const r = core.decide({}, [chk('S3 page.last:fail 占比', false, '10/202 = 4.95%')], NOW, {});
    assert.strictEqual(r.events.length, 1);
    assert.strictEqual(r.events[0].kind, 'new-breach');
    assert.strictEqual(r.events[0].key, 'S3');
    assert.strictEqual(r.events[0].prev, null);
    assert.strictEqual(r.nextState.S3.status, 'breach');
    assert.strictEqual(r.nextState.S3.lastAlertAt, NOW);
});

test('首次 ok / unjudged 不发事件，状态照记', function () {
    const ok = core.decide({}, [chk('S4 x', true)], NOW, {});
    assert.deepStrictEqual(ok.events, []);
    assert.strictEqual(ok.nextState.S4.status, 'ok');
    const un = core.decide({}, [chk('S2 x', null)], NOW, {});
    assert.deepStrictEqual(un.events, []);
    assert.strictEqual(un.nextState.S2.status, 'unjudged');
    assert.strictEqual(un.nextState.S2.lastAlertAt, 0);
});

test('ok→breach 发 new-breach，prev 记 ok', function () {
    const r = core.decide({ S3: { status: 'ok', lastAlertAt: 0 } }, [chk('S3 x', false)], NOW, {});
    assert.strictEqual(r.events[0].kind, 'new-breach');
    assert.strictEqual(r.events[0].prev, 'ok');
});

test('breach→breach 未到重复期不发事件、lastAlertAt 不变', function () {
    const prev = { S3: { status: 'breach', lastAlertAt: NOW - 1 * H } };
    const r = core.decide(prev, [chk('S3 x', false)], NOW, { repeatHours: 24 });
    assert.deepStrictEqual(r.events, []);
    assert.strictEqual(r.nextState.S3.lastAlertAt, NOW - 1 * H);
});

test('breach→breach 到重复期发 still-breach 并推进 lastAlertAt', function () {
    const prev = { S3: { status: 'breach', lastAlertAt: NOW - 24 * H } };
    const r = core.decide(prev, [chk('S3 x', false)], NOW, { repeatHours: 24 });
    assert.strictEqual(r.events.length, 1);
    assert.strictEqual(r.events[0].kind, 'still-breach');
    assert.strictEqual(r.nextState.S3.lastAlertAt, NOW);
});

test('repeatHours 边界：刚好等于阈值算到、少 1ms 不算', function () {
    const at = core.decide({ S3: { status: 'breach', lastAlertAt: NOW - 24 * H } }, [chk('S3 x', false)], NOW, {});
    assert.strictEqual(at.events[0].kind, 'still-breach');
    const before = core.decide({ S3: { status: 'breach', lastAlertAt: NOW - 24 * H + 1 } }, [chk('S3 x', false)], NOW, {});
    assert.deepStrictEqual(before.events, []);
});

test('breach→ok 发 recovered，lastAlertAt 保留', function () {
    const prev = { S3: { status: 'breach', lastAlertAt: NOW - 2 * H } };
    const r = core.decide(prev, [chk('S3 x', true)], NOW, {});
    assert.strictEqual(r.events[0].kind, 'recovered');
    assert.strictEqual(r.nextState.S3.status, 'ok');
    assert.strictEqual(r.nextState.S3.lastAlertAt, NOW - 2 * H);
});

test('breach→unjudged：未到重复期静默，到重复期发 stale-breach', function () {
    const quiet = core.decide({ S2: { status: 'breach', lastAlertAt: NOW - 1 * H } }, [chk('S2 x', null)], NOW, {});
    assert.deepStrictEqual(quiet.events, []);
    assert.strictEqual(quiet.nextState.S2.status, 'unjudged');
    const stale = core.decide({ S2: { status: 'breach', lastAlertAt: NOW - 24 * H } }, [chk('S2 x', null)], NOW, {});
    assert.strictEqual(stale.events[0].kind, 'stale-breach');
    assert.strictEqual(stale.nextState.S2.lastAlertAt, NOW);
});

test('ok→unjudged 不发事件（样本少是常态，不是告警）', function () {
    const r = core.decide({ S4: { status: 'ok', lastAlertAt: 0 } }, [chk('S4 x', null)], NOW, {});
    assert.deepStrictEqual(r.events, []);
});

test('多指标各自独立判决，未出现的指标不进 nextState', function () {
    const prev = { S2: { status: 'breach', lastAlertAt: NOW - 30 * H }, S3: { status: 'ok', lastAlertAt: 0 } };
    const r = core.decide(prev, [chk('S2 x', null), chk('S3 y', false), chk('S4 z', true)], NOW, {});
    assert.deepStrictEqual(r.events.map(function (e) { return e.key + ':' + e.kind; }), ['S2:stale-breach', 'S3:new-breach']);
    assert.deepStrictEqual(Object.keys(r.nextState).sort(), ['S2', 'S3', 'S4']);
});

test('空 checks / null 输入返回空事件与空状态', function () {
    assert.deepStrictEqual(core.decide({}, [], NOW, {}).events, []);
    assert.deepStrictEqual(core.decide(null, null, NOW, {}).nextState, {});
});

test('prev 缺 lastAlertAt 时按 0 处理（老状态不炸）', function () {
    const r = core.decide({ S3: { status: 'breach' } }, [chk('S3 x', false)], NOW, { repeatHours: 24 });
    assert.strictEqual(r.events[0].kind, 'still-breach');
});

// —— 文案 ——
test('formatEvent：new-breach 带此前状态、recovered 不带', function () {
    const a = core.formatEvent({ key: 'S3', kind: 'new-breach', title: 'S3 page.last:fail 占比', value: '10/202 = 4.95%', prev: 'ok' }, NOW);
    assert.ok(a.indexOf('[越阈] 2026-10-30 13:00:00') === 0);
    assert.ok(a.indexOf('S3 page.last:fail 占比：10/202 = 4.95%') > 0);
    assert.ok(a.indexOf('此前 ok') > 0);
    const b = core.formatEvent({ key: 'S3', kind: 'recovered', title: 'S3 x', value: '0/202', prev: 'breach' }, NOW);
    assert.ok(b.indexOf('[恢复]') === 0);
    assert.ok(b.indexOf('此前') < 0);
});

test('KIND_LABEL 四类齐全', function () {
    assert.deepStrictEqual(Object.keys(core.KIND_LABEL).sort(),
        ['new-breach', 'recovered', 'stale-breach', 'still-breach']);
});
