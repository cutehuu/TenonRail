'use strict';
/* 防：!/rm', '-f'/（dump 前必须作废旧树）；防：!/dumped to/i/（只认本次 dump 成功）；防：!/no-queue/（队列空不得归因产品）；防：!/cut-tap-miss/（点空不得混成 cut-same-id）
   防：!/adb(['shell', 'cat', '/sdcard/_sdy_emu.xml'])/（cat 旧档必须在新树判定之后）；防：!/reason: 'cut-same-id'/（一把抓必须拆出 cut-tap-miss） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
    return fs.readFileSync(path.join(repoRoot(), rel), 'utf8');
}

function judge(src) {
    const f = [];
    if (src.dev.indexOf("'rm', '-f'") < 0) f.push('uiDump 未作废旧树');
    if (src.dev.indexOf('dumped to') < 0) f.push('uiDump 未核 dumped to');
    if (!/if \(!\/dumped to\/i\.test[\s\S]{0,200}cat/.test(src.dev)) f.push('uiDump 失败分支仍 cat 旧档');
    if (src.dev.indexOf('reason: \'dump-idle\'') < 0) f.push('pauseForDump 缺 dump-idle');
    if (!/for \(let i = 0; i < 3; i\+\+\)/.test(src.dev)) f.push('pauseForDump 未三试');
    if (src.golden.indexOf("'no-queue'") < 0) f.push('golden 缺队列前置');
    if (src.golden.indexOf('core.queue.length') < 0) f.push('golden 未读 core.queue.length');
    if (src.golden.indexOf("'cut-tap-miss'") < 0) f.push('golden 缺 cut-tap-miss');
    if (src.golden.indexOf('attempt < 2') < 0) f.push('golden 缺二次点击');
    if (src.golden.indexOf("'cut-same-id'") < 0) f.push('旧 cut-same-id 判据被删');
    if (src.golden.indexOf("'warm-over-fast'") < 0 || src.golden.indexOf("'lyric-empty'") < 0) f.push('金路径判据被删');
    if (src.golden.indexOf('no-queue') > src.golden.indexOf('D.uiTap(next)')) f.push('队列前置在 tap 之后');
    if (src.run.indexOf("require('./local/emu-golden-fresh-dump.cjs'),") < 0) f.push('未注册');
    return f;
}

function load() {
    return {
        dev: read('regression/emu/lib/device.cjs'),
        golden: read('regression/emu/suites/golden.cjs'),
        run: read('regression/run.cjs')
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
    pass('G1 新鲜度/三试/前置/二次点击/注册齐全', fails.length === 0);
    fails.forEach(function (x) { lines.push('[FAIL] ' + x); });
    pass('G2 反锁：删掉 rm 必须红', judge(Object.assign({}, src, { dev: src.dev.replace("'rm', '-f'", "'cat'") })).length > 0);
    pass('G3 反锁：删掉 no-queue 必须红', judge(Object.assign({}, src, { golden: src.golden.replace("'no-queue'", "'no-next'") })).length > 0);
    pass('G4 反锁：删掉 cut-tap-miss 必须红', judge(Object.assign({}, src, { golden: src.golden.replace("'cut-tap-miss'", "'cut-same-id'") })).length > 0);
    pass('G5 反锁：三试改一次必须红', judge(Object.assign({}, src, { dev: src.dev.replace('i < 3', 'i < 1') })).length > 0);
    pass('G6 旧字面仍在', src.golden.indexOf('cut-same-id') >= 0 && src.golden.indexOf('warm-over-fast') >= 0 && src.golden.indexOf('lyric-empty') >= 0);
    pass('G7 防：uiDump 失败分支不 cat 旧档', !/adb\(\['shell', 'cat'[\s\S]{0,80}\][\s\S]{0,80}dump/.test(src.dev) || src.dev.indexOf('if (!/dumped to/i.test') < src.dev.indexOf("adb(['shell', 'cat'"));
    pass('G8 防：tap 不得先于队列前置', !/D\.uiTap\(next\)[^]*'no-queue'/.test(src.golden));
    return { ok: ok, lines: lines };
}

module.exports = { name: 'local/emu-golden-fresh-dump', run: run, judge: judge };
if (require.main === module) {
    run().then(function (r) {
        r.lines.forEach(function (x) { console.log(x); });
        process.exit(r.ok ? 0 : 1);
    });
}
