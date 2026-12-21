'use strict';
/* 防：!/OK.lyricMs = 6000/（不得把 cold 字幕线直接抬到 6000）
   防：!/waitSrtReady(ctx.ws, Date.now(), lyricLimit)/（srt 不得跟字幕共用一条截止）
   防：!/srt-timeout/（srt 未就绪必须显性红，不吞成 lyric-empty） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
    return fs.readFileSync(path.join(repoRoot(), rel), 'utf8');
}
function judge(src) {
    const f = [];
    if (src.measure.indexOf('async function waitSrtReady(ws, t0, timeoutMs)') < 0) f.push('缺 waitSrtReady');
    if (src.measure.indexOf('    waitSrtReady,') < 0) f.push('waitSrtReady 未导出');
    if (src.measure.indexOf('srtMs: { cold: 3500, warm: 1500 }') < 0) f.push('srt 预算未分档');
    if (src.golden.indexOf('M.waitSrtReady(ctx.ws, Date.now(), srtBudget)') < 0) f.push('golden 未先等 srt');
    if (src.golden.indexOf("reason: 'srt-timeout'") < 0) f.push('缺 srt-timeout 显性红');
    if (src.golden.indexOf('srtMs: srt.ms') < 0) f.push('红行缺 srtMs');
    if (/OK\.lyricMs = 6000/.test(src.measure)) f.push('cold 线被直接抬到 6000');
    if (/waitSrtReady\(ctx\.ws, Date\.now\(\), lyricLimit\)/.test(src.golden)) f.push('srt 与字幕共用截止');
    return f;
}
async function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        if (cond) lines.push('[OK] ' + name);
        else { ok = false; lines.push('[FAIL] ' + name); }
    }
    const src = { measure: read('regression/emu/lib/measure.cjs'), golden: read('regression/emu/suites/golden.cjs'), runner: read('regression/run.cjs') };
    const f = judge(src);
    pass('S1 有 waitSrtReady', f.indexOf('缺 waitSrtReady') < 0);
    pass('S2 waitSrtReady 已导出', f.indexOf('waitSrtReady 未导出') < 0);
    pass('S3 srt 预算分档', f.indexOf('srt 预算未分档') < 0);
    pass('S4 golden 先等 srt', f.indexOf('golden 未先等 srt') < 0);
    pass('S5 srt 超时显性红', f.indexOf('缺 srt-timeout 显性红') < 0);
    pass('S6 红行带 srtMs', f.indexOf('红行缺 srtMs') < 0);
    pass('L2 禁 直接抬 cold 线到 6000', !/OK\.lyricMs = 6000/.test(src.measure));
    pass('L2 禁 srt 与字幕共用截止', !/waitSrtReady\(ctx\.ws, Date\.now\(\), lyricLimit\)/.test(src.golden));
    pass('S9 run.cjs 已注册本套件', src.runner.indexOf("require('./local/emu-golden-srt-window.cjs'),") >= 0);
    return { ok: ok, lines: lines };
}
module.exports = { name: 'local/emu-golden-srt-window', run: run, judge: judge };
if (require.main === module) {
    run().then(function (r) {
        r.lines.forEach(function (x) { console.log(x); });
        process.exit(r.ok ? 0 : 1);
    });
}
