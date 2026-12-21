#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · SLO 告警器（只读现网取数，写本地告警台账）
 * 规则与值班口径见 docs/鲁班锁-SLO告警与值班口径-2026-10-30.md。
 *
 *   node scripts/tenonrail-slo-alert.cjs [--hours=72] [--dry-run] [--json]
 *                                 [--from-json=<file>]  回放夹具，不跑现网取数
 *                                 [--state=<file>] [--out=<file>] [--repeat-hours=24]
 *
 * 退出码：0 = 当前无越阈；1 = 当前有越阈（不论本次是否新发事件）；2 = 取数不可达（判据缺席，不当成健康）。
 * 告警台账：docs/alerts/slo-alerts.jsonl（每行一条事件）；状态：docs/alerts/.slo-alert-state.json。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const core = require(path.join(__dirname, 'lib', 'slo-alert-core.cjs'));

const ROOT = path.resolve(__dirname, '..');
const REPORT = path.join(ROOT, 'scripts', 'tenonrail-slo-report.cjs');
const DEFAULT_OUT = path.join(ROOT, 'docs', 'alerts', 'slo-alerts.jsonl');
const DEFAULT_STATE = path.join(ROOT, 'docs', 'alerts', '.slo-alert-state.json');

function argVal(name, dflt) {
    const p = '--' + name + '=';
    for (const a of process.argv.slice(2)) {
        if (a.indexOf(p) === 0) return a.slice(p.length);
    }
    return dflt;
}

function readJson(file, dflt) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        return dflt;
    }
}

function fetchChecks(hours) {
    const fixture = argVal('from-json', '');
    if (fixture) {
        const o = readJson(fixture, null);
        return o && Array.isArray(o.checks) ? o : null;
    }
    const r = spawnSync(process.execPath, [REPORT, '--hours=' + hours, '--json'], {
        cwd: ROOT,
        encoding: 'utf8'
    });
    if (r.status !== 0 || !r.stdout) return null;
    try {
        return JSON.parse(r.stdout);
    } catch (e) {
        return null;
    }
}

function main() {
    const hours = Number(argVal('hours', 72)) || 72;
    const repeatHours = Number(argVal('repeat-hours', 24)) || 24;
    const dryRun = process.argv.indexOf('--dry-run') >= 0;
    const asJson = process.argv.indexOf('--json') >= 0;
    const outFile = argVal('out', DEFAULT_OUT);
    const stateFile = argVal('state', DEFAULT_STATE);

    const report = fetchChecks(hours);
    if (!report) {
        console.error('[alert] 取数不可达：报告失败或夹具无效（判据缺席，不当成健康）');
        process.exit(2);
    }
    const nowMs = Date.now();
    const prevState = readJson(stateFile, {});
    const out = core.decide(prevState, report.checks, nowMs, { repeatHours: repeatHours });

    if (asJson) {
        process.stdout.write(JSON.stringify({ ts: core.fmtTs(nowMs), events: out.events, state: out.nextState }, null, 2) + '\n');
    } else if (!out.events.length) {
        console.log('[alert] ' + core.fmtTs(nowMs) + ' 无新告警（accept=' + report.total + '，窗口 ' + hours + 'h）');
    } else {
        out.events.forEach(function (ev) {
            console.log(core.formatEvent(ev, nowMs));
        });
    }

    if (!dryRun && out.events.length) {
        fs.mkdirSync(path.dirname(outFile), { recursive: true });
        const lines = out.events.map(function (ev) {
            return JSON.stringify({
                ts: core.fmtTs(nowMs),
                kind: ev.kind,
                key: ev.key,
                title: ev.title,
                value: ev.value,
                prev: ev.prev,
                hours: hours
            });
        });
        fs.appendFileSync(outFile, lines.join('\n') + '\n', 'utf8');
    }
    if (!dryRun) {
        fs.mkdirSync(path.dirname(stateFile), { recursive: true });
        fs.writeFileSync(stateFile, JSON.stringify(out.nextState, null, 2) + '\n', 'utf8');
    }

    const breaching = (report.checks || []).filter(function (c) { return c.pass === false; });
    if (breaching.length) process.exit(1);
}

main();
