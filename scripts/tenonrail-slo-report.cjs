#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · SLO 报告（只读，转调现网取数件）
 * 指标口径见 docs/鲁班锁-SLO与可观测-读数与方案-2026-10-30.md。
 *
 *   node scripts/tenonrail-slo-report.cjs [--hours=72] [--fail] [--json]
 *
 * 取数失败退出 2。成功时只观测，带 --fail 时达到样本量且越阈值才退出 1。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const THRESHOLDS = path.join(ROOT, 'scripts', 'slo-thresholds.json');

function argVal(name, dflt) {
    const p = '--' + name + '=';
    for (const a of process.argv.slice(2)) {
        if (a.indexOf(p) === 0) return a.slice(p.length);
    }
    return dflt;
}

function loadThresholds() {
    if (!fs.existsSync(THRESHOLDS)) {
        return {
            S2: { p90Ms: 2500, failRate: 0.01, minSamples: 20 },
            S3: { failShare: 0.02, minSamples: 20 },
            S4: { failShare: 0.02, minSamples: 20 }
        };
    }
    return JSON.parse(fs.readFileSync(THRESHOLDS, 'utf8'));
}

function fetchRows(hours, read = require('./tenonrail-probe-baseline.cjs').readProbeRows) {
    const result = read(hours);
    return result && !result.absent && Array.isArray(result.rows) ? result.rows : null;
}

function selfCheck() {
    const assert = require('node:assert/strict');
    const sample = [{message:'[accept] player-start.work slow'}];
    assert.equal(fetchRows(72, hours=>{assert.equal(hours,72);return {rows:sample};}),sample);
    assert.deepEqual(fetchRows(72,()=>({rows:[]})),[]);
    assert.equal(fetchRows(72,()=>({absent:'端点不可用',rows:[]})),null);
    assert.equal(fetchRows(72,()=>({windowCount:100})),null);
    console.log('[OK] 同源读取，保留真空窗，缺明细不报健康');
}
function pct(n, d) {
    return d > 0 ? n / d : 0;
}

function median(arr) {
    if (!arr.length) return -1;
    const a = arr.slice().sort(function (x, y) { return x - y; });
    return a[Math.floor(a.length / 2)];
}

function p90(arr) {
    if (!arr.length) return -1;
    const a = arr.slice().sort(function (x, y) { return x - y; });
    return a[Math.min(a.length - 1, Math.floor(a.length * 0.9))];
}

function extraOf(row) {
    try {
        return JSON.parse(row.extra || '{}');
    } catch (e) {
        return {};
    }
}

function main() {
    if (process.argv.includes('--self-check')) return selfCheck();
    const hours = Number(argVal('hours', 72)) || 72;
    const asJson = process.argv.indexOf('--json') >= 0;
    const wantFail = process.argv.indexOf('--fail') >= 0;
    const th = loadThresholds();
    const allRows = fetchRows(hours);
    if (!allRows) {
        console.error('[slo] 取数不可达：query-crash-logs 失败或无 dump（判据缺席，不当成 0）');
        process.exit(2);
    }
    const exclude = (th.excludeUsers || []).map(String);
    const rows = allRows.filter(function (r) { return exclude.indexOf(String(r.user_id)) < 0; });
    const excluded = allRows.length - rows.length;
    const total = rows.length;

    // S2 云拆句取数
    const s2fetch = [];
    let s2events = 0;
    let s2fail = 0;
    rows.forEach(function (r) {
        const x = extraOf(r);
        const reason = String(x.reason || '');
        if (String(r.message || '').indexOf('lyric.split') < 0 && !x.probe) return;
        if (reason === 'get-fail') s2fail += 1;
        if (reason === 'miss' || reason === 'prefetch' || reason === 'get-fail') s2events += 1;
        if (reason === 'probe-push') {
            const v = Number(x.fetchMs);
            if (v >= 0) s2fetch.push(v);
        }
    });

    // S3 / S4 失败面
    let s3 = 0;
    let s4 = 0;
    let pageLastTotal = 0;
    rows.forEach(function (r) {
        const msg = String(r.message || '') + ' ' + String(r.extra || '');
        if (msg.indexOf('page.last') >= 0) {
            pageLastTotal += 1;
            if (msg.indexOf('fail') >= 0) s3 += 1;
        }
        if (msg.indexOf('ota.oss.dir') >= 0 && msg.indexOf('fail') >= 0) s4 += 1;
    });

    // S1 首声（只报不判：分组口径未定）
    const s1slow = [];
    rows.forEach(function (r) {
        if (String(r.message || '').indexOf('player-start.work') < 0) return;
        const x = extraOf(r);
        if (String(x.reason || '') !== 'slow') return;
        const v = Number(x.fetchMs);
        if (v >= 0) s1slow.push(v);
    });

    const s2p90 = p90(s2fetch);
    const s2med = median(s2fetch);
    const s2FailRate = s2events > 0 ? s2fail / s2events : -1;
    const s3Share = pct(s3, total);
    const s4Share = pct(s4, total);

    const checks = [
        {
            id: 'S1 首声（只报）',
            value: 'slow fetchMs 中位 ' + median(s1slow) + 'ms / p90 ' + p90(s1slow) + 'ms（n=' + s1slow.length + '）',
            pass: null
        },
        {
            id: 'S2 云拆句取数',
            value: 'fetchMs 中位 ' + s2med + 'ms / p90 ' + s2p90 + 'ms（n=' + s2fetch.length + '）; get-fail ' + (s2FailRate < 0 ? 'n/a' : (s2FailRate * 100).toFixed(1) + '%'),
            pass: s2fetch.length >= th.S2.minSamples
                ? (s2p90 <= th.S2.p90Ms && s2FailRate <= th.S2.failRate)
                : null
        },
        {
            id: 'S3 page.last:fail 占比',
            value: s3 + '/' + total + ' = ' + (s3Share * 100).toFixed(2) + '%（page.last 行 ' + pageLastTotal + '）',
            pass: total >= th.S3.minSamples ? s3Share <= th.S3.failShare : null
        },
        {
            id: 'S4 ota.oss.dir:fail 占比',
            value: s4 + '/' + total + ' = ' + (s4Share * 100).toFixed(2) + '%',
            pass: total >= th.S4.minSamples ? s4Share <= th.S4.failShare : null
        }
    ];

    if (asJson) {
        process.stdout.write(JSON.stringify({ hours: hours, total: total, checks: checks }, null, 2) + '\n');
    } else {
        console.log('[slo] window=' + hours + 'h accept=' + total + '（剔除测试账号 ' + excluded + ' 行：' + exclude.join(',') + '）');
        checks.forEach(function (c) {
            const mark = c.pass === null ? '·' : (c.pass ? '[OK]' : '[BREACH]');
            console.log(mark + ' ' + c.id + '：' + c.value);
        });
    }

    const breached = checks.filter(function (c) { return c.pass === false; });
    if (wantFail && breached.length) process.exit(1);
}

if (require.main===module) main();
