'use strict';
const fs = require('fs');
const path = require('path');

function create(opts) {
    opts = opts || {};
    const rows = [];
    const started = Date.now();
    function add(suite, c, r) {
        r = r || {};
        const row = {
            suite: suite,
            case: c,
            ok: !!r.ok,
            skip: !!r.skip,
            level: r.level || (r.ok ? 'ok' : 'fail'),
            reason: r.reason || '',
            ms: r.ms,
            soundMs: r.soundMs,
            openMs: r.openMs,
            lyricMs: r.lyricMs,
            nextMs: r.nextMs,
            detail: r.detail || null
        };
        rows.push(row);
        let tag = '[FAIL]';
        if (row.skip) tag = '[SKIP]';
        else if (row.ok) tag = row.level === 'slow' ? '[SLOW]' : '[OK]';
        console.log(tag, suite + '/' + c + (row.reason ? ' — ' + row.reason : '') +
            (row.soundMs ? '  sound=' + row.soundMs + 'ms' : '') +
            (row.openMs ? ' open=' + row.openMs + 'ms' : '') +
            (row.lyricMs ? ' lyric=' + row.lyricMs + 'ms' : ''));
        return row;
    }
    function finalize(outPath) {
        const bySuite = {};
        rows.forEach(function (r) {
            bySuite[r.suite] = bySuite[r.suite] || { ok: 0, fail: 0, skip: 0, slow: 0 };
            if (r.skip) bySuite[r.suite].skip += 1;
            else if (!r.ok) bySuite[r.suite].fail += 1;
            else {
                bySuite[r.suite].ok += 1;
                if (r.level === 'slow') bySuite[r.suite].slow += 1;
            }
        });
        const M = require('./measure.cjs');
        const summary = {
            startedAt: new Date(started).toISOString(),
            durationMs: Date.now() - started,
            total: rows.length,
            ok: rows.filter(function (r) { return r.ok && !r.skip; }).length,
            fail: rows.filter(function (r) { return !r.ok && !r.skip; }).length,
            skip: rows.filter(function (r) { return r.skip; }).length,
            slow: rows.filter(function (r) { return r.ok && !r.skip && r.level === 'slow'; }).length,
            bySuite: bySuite,
            sound: M.stats(rows, 'soundMs'),
            open: M.stats(rows, 'openMs'),
            lyric: M.stats(rows, 'lyricMs'),
            next: M.stats(rows, 'nextMs'),
            rows: rows
        };
        const p = outPath || path.join(__dirname, '..', '..', '..', '.tmp-emu-report.json');
        fs.writeFileSync(p, JSON.stringify(summary, null, 2));
        const stamp = new Date();
        function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
        const archiveName = 'run-' + stamp.getFullYear() + pad(stamp.getMonth() + 1, 2) + pad(stamp.getDate(), 2) + '-' + pad(stamp.getHours(), 2) + pad(stamp.getMinutes(), 2) + pad(stamp.getSeconds(), 2) + '-' + pad(stamp.getMilliseconds(), 3) + '.json';
        const archiveDir = path.join(__dirname, '..', 'evidence');
        try { fs.mkdirSync(archiveDir, { recursive: true }); } catch (eDir) { /* 目录已在 */ }
        const archivePath = path.join(archiveDir, archiveName);
        fs.writeFileSync(archivePath, JSON.stringify(summary, null, 2));
        console.log('ARCHIVE', archivePath);
        console.log('VERDICT', JSON.stringify({
            total: summary.total, ok: summary.ok, fail: summary.fail, skip: summary.skip, slow: summary.slow,
            sound: summary.sound, open: summary.open, lyric: summary.lyric, next: summary.next,
            failCases: rows.filter(function (r) { return !r.ok && !r.skip; }).map(function (r) { return r.suite + '/' + r.case; })
        }));
        console.log('REPORT', p);
        return summary.fail === 0 ? 0 : 1;
    }
    return { rows: rows, add: add, finalize: finalize };
}

module.exports = { create };
