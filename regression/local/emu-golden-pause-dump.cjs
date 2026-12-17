'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/const xml = D.uiDump();/（cut 步不得回到播放中直取树）；防：!/dump-idle/（取数失败不得静默）；防：!/no-next/（dump 失败不得混成没按钮）；防：!/input tap/（helper 不得用固定坐标） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
    return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8');
}

function judge(src) {
    const f = [];
    if (src.dev.indexOf('async function pauseForDump()') < 0) f.push('缺 pauseForDump');
    if (src.dev.indexOf("'127'") < 0) f.push('缺媒体键 127');
    if (src.dev.indexOf('async function resumePlay(ws)') < 0) f.push('缺 resumePlay');
    if (src.dev.indexOf("'126'") < 0) f.push('缺媒体键 126');
    if (src.dev.indexOf('pauseForDump,') < 0 || src.dev.indexOf('resumePlay,') < 0) f.push('未导出 helper');
    if (src.golden.indexOf('const dump = await D.pauseForDump();') < 0) f.push('golden 未暂停取树');
    if (src.golden.indexOf('const xml = D.uiDump();') >= 0) f.push('golden 仍播放中直取');
    if (src.golden.indexOf("'dump-idle'") < 0) f.push('缺 dump-idle 显性红');
    if (src.golden.indexOf('await D.resumePlay(ctx.ws);') < 0) f.push('golden 未恢复播放');
    if (src.golden.indexOf("reason: 'no-next'") < 0) f.push('no-next 判据被删');
    if (src.run.indexOf("require('./local/emu-golden-pause-dump.cjs'),") < 0) f.push('未注册');
    if (/const DAILY = \[[^\]]*golden/.test(src.run)) f.push('DAILY 混入 golden');
    if (src.golden.indexOf('warm-over-fast') < 0 || src.golden.indexOf('cut-same-id') < 0 || src.golden.indexOf('lyric-empty') < 0) f.push('金路径判据被删');
    if (/async function pauseForDump\(\)\s*\{[^}]*'tap'/.test(src.dev)) f.push('helper 内出现固定坐标点击');
    return f;
}

function load() {
    return {
        dev: read('regression/emu/lib/device.cjs'),
        golden: read('regression/emu/suites/golden.cjs'),
        run: read('regression/run.cjs'),
        prod: read('content/js/native/native-player-bridge.js') + read('content/js/playerDocExport.js')
    };
}

async function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        if (cond) lines.push('[OK] ' + name);
        else { ok = false; lines.push('[FAIL] ' + name); }
    }
    const src = load();
    const fails = judge(src);
    pass('G1 helper/媒体键/导出/注册齐全', fails.length === 0);
    fails.forEach(function (x) { lines.push('[FAIL] ' + x); });
    pass('G2 反锁：golden 去掉暂停必须红', judge(Object.assign({}, src, { golden: src.golden.replace('const dump = await D.pauseForDump();', '') })).length > 0);
    pass('G3 反锁：媒体键 127 换 126 必须红', judge(Object.assign({}, src, { dev: src.dev.replace("'127'", "'126'") })).length > 0);
    pass('G4 老金路径判据仍在', src.golden.indexOf('warm-over-fast') >= 0 && src.golden.indexOf('cut-same-id') >= 0 && src.golden.indexOf('lyric-empty') >= 0);
    pass('G5 防：!/const xml = D.uiDump\(\);/ cut 步不得直取', !/const xml = D\.uiDump\(\);/.test(src.golden));
    pass('G6 防：!/input tap/ helper 不得固定坐标', !/input.?tap/i.test(src.dev.slice(src.dev.indexOf('async function pauseForDump'), src.dev.indexOf('function uiNode'))));
    pass('G7 防：!/(TenonRailNativeApp|SdyContentApp)[\s\S]{0,120}keyevent/ 测试媒体键不得进产品', !/(TenonRailNativeApp|SdyContentApp)[\s\S]{0,120}keyevent/.test(src.prod));
    pass('G8 防：!/reason\s*[:=]\s*.dump-idle./ 测试 reason 不得进产品', !/reason\s*[:=]\s*['\"]dump-idle/.test(src.prod));
    return { ok: ok, lines: lines };
}

module.exports = { name: 'local/emu-golden-pause-dump', run: run, judge: judge };
if (require.main === module) {
    run().then(function (r) {
        r.lines.forEach(function (x) { console.log(x); });
        process.exit(r.ok ? 0 : 1);
    });
}
