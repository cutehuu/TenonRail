'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 下一首字幕预热窗口：切曲目标走优先道歌词请求，下一首在切曲前已进缓存。
 * 契约：SdyLyricNextPrefetch.run 在切曲入口；warm 走 SdyPlayFirstLane.lyricFetch；窗口=当前+下一首。
 */
const fs = require('fs');
const path = require('path');

function read(rel) {
    const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
    return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        if (cond) lines.push('[OK] ' + name);
        else { ok = false; lines.push('[FAIL] ' + name); }
    }

    const plan = read('docs/plan-exec/耗时复盘/鲁班锁-下一首字幕预热窗口与复用inflight实施方案-2026-10-28.md');
    const cut = read('content/js/tenonrailLoadCut.js');
    const warm = read('content/js/tenonrailLyricRetry.js');
    const pair = read('content/js/tenonrailLyricNextPrefetch.js');
    const runCjs = read('regression/run.cjs');
    const map = read('regression/domains/path-map.json');

    pass('方案在', /下一首字幕预热窗口/.test(plan) && /写作成稿：齐/.test(plan));
    pass('质检域在', fs.existsSync(path.join(__dirname, '..', 'domains', 'lyric-next-warm', 'prophecy.md'))
        && fs.existsSync(path.join(__dirname, '..', 'domains', 'lyric-next-warm', 'contracts.json')));
    pass('质检域已入表', /"id":\s*"lyric-next-warm"/.test(map));

    /* 切曲入口：首选 SdyLyricNextPrefetch.run，旧内联 fill 只作回退 */
    const callAt = cut.indexOf('SdyLyricNextPrefetch.run(');
    const inlineAt = cut.indexOf('SdyFillTrackLyrics.run(');
    pass('切曲调预热对', callAt >= 0);
    pass('旧内联填充降为回退', inlineAt < 0 || callAt < inlineAt);
    /* 防：!/fetch(url, { credentials: 'include' })/ —— 优先分支不许再用裸 fetch */
    const prefEnd = cut.indexOf('else if (global.SdyFillTrackLyrics');
    const pref = prefEnd > callAt ? cut.slice(callAt, prefEnd) : '';
    pass('防：!/fetch(url, { credentials: \'include\' })/', pref.length > 0 && !/fetch\(url, \{ credentials: 'include' \}\)/.test(pref));
    pass('防：!/warm 主路裸 fetch/', !/var p = Promise\.resolve\(global\.fetch/.test(warm));

    /* 预热对与取数入口：逻辑链必改的三个字面都要在套件里可核 */
    pass('pullPair 在', /function pullPair\(core\)/.test(pair));
    pass('fetchJson 在', /function fetchJson\(url\)/.test(pair));
    pass('正锁 run(core, null)', /SdyLyricNextPrefetch\.run\(core, null\)/.test(cut));
    pass('正锁 run 原样', cut.indexOf('SdyLyricNextPrefetch.run(core, null)') >= 0);
    pass('正锁 warm 原样', warm.indexOf('global.SdyPlayFirstLane.lyricFetch(url, id, start)') >= 0);
    pass('正锁 First 原样', pair.indexOf('First.lyricFetch(url, fetchCurId, start)') >= 0);

    /* 预热窗口：当前 + 下一首（2），不下探第三首 */
    pass('窗口含当前', /addKeep\(core\.queue\[i\]\)/.test(pair) && /pullOne\(core, core\.queue\[i\], i\)/.test(pair));
    pass('窗口含下一首', /addKeep\(core\.queue\[i \+ 1\]\)/.test(pair) && /pullOne\(core, core\.queue\[i \+ 1\], i \+ 1\)/.test(pair));
    pass('不下探第三首', !/queue\[i \+ 2\]/.test(pair));

    /* 优先道：歌词请求先走 SdyPlayFirstLane.lyricFetch，裸 fetch 只作回退 */
    pass('warm 走优先道', /SdyPlayFirstLane\.lyricFetch\(/.test(warm));
    pass('warm 保留裸 fetch 回退', /fetch\(url, \{ credentials: 'include' \}\)/.test(warm));
    pass('fill 复用缓存', /lyricCache\[idKey\]/.test(warm) && /warmInflight\[idKey\]/.test(warm));

    pass('锁已注册', /require\('\.\/local\/lyric-next-warm\.cjs'\)/.test(runCjs));

    return { ok: ok, lines: lines };
}

module.exports = { name: 'lyric-next-warm', run: run };
