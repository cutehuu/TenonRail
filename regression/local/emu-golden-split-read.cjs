'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/engineMs/（出声必须拆引擎段）；防：!/markFresh/（同曲续播的旧 mark 不得当本轮读数）
   防：!/deadline/（字幕截止必须硬生效）；防：!/nativeLyricState\(current\)/（字幕插件优先于 dump）
   防：!/lyric-empty/（字幕判据不得删）；防：!/resumeSame/（产品同曲续播路径保持只读，不强制重建 mark）
   防：!/mkTok > \$\{prevMarkToken\}/（出声凭证不得退回 _lastLoadMark.token 单源：原生 seek-hit 腿不写它）
   防：!FAST.lyricMs/（切歌后字幕线不得回退到 FAST.lyricMs 800ms）；engineMs = auth+prep+wait+play（引擎段定义只此一处） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
    return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8');
}

function judge(src) {
    const f = [];
    if (src.measure.indexOf('r.engineMs = mkR ?') < 0) f.push('缺 engineMs（出声未拆引擎段）');
    if (src.measure.indexOf('r.freezeMs = Number(r.maxGap || 0);') < 0) f.push('缺 freezeMs（主线程卡顿未记）');
    if (src.measure.indexOf('r.markFresh = !!(r.markTrackId') < 0) f.push('缺 markFresh（mark 归属未校验）');
    if (src.measure.indexOf('r.markToken > prevMarkToken') < 0) f.push('缺 mark token 前进校验（续播会复用旧 mark）');
    if (src.measure.indexOf('Number(core._loadToken)') < 0) f.push('本轮凭证未读 core._loadToken（循环腿）');
    if (src.measure.indexOf('Number(cEnd._loadToken)') < 0) f.push('本轮凭证未读 core._loadToken（解冻终读腿）');
    if (!/ldTok > \$\{prevLoadToken\}/.test(src.measure)) f.push('出声判据未拿 _loadToken 前进当本轮凭证');
    if (/mkTok > \$\{prevMarkToken\}/.test(src.measure)) f.push('出声凭证退回 _lastLoadMark.token 单源（原生腿恒假）');
    const iLdDecl = src.measure.indexOf('var ldTokEnd = cEnd');
    const iLdUse = src.measure.indexOf('ldTokEnd > ');
    if (iLdDecl < 0 || iLdUse < 0) f.push('解冻终读凭证缺件');
    if (iLdDecl >= 0 && iLdUse >= 0 && iLdUse < iLdDecl) f.push('解冻终读凭证用了才声明（补读分支是死码）');
    if (src.measure.indexOf('maxGap = Math.max(maxGap, Date.now() - lastTick)') < 0) f.push('缺 maxGap 采样');
    if (src.measure.indexOf('const deadline = t0 + (timeoutMs || 3000);') < 0) f.push('缺字幕硬截止 deadline');
    if (src.measure.indexOf('elapsedMs: Date.now() - t0') < 0) f.push('缺 elapsedMs（超时耗时被吞）');
    if (src.measure.indexOf('if (dumps < 1 && deadline - Date.now() > 2500)') < 0) f.push('dump 兜底未限次/未查剩余');
    const iNative = src.measure.indexOf('const ls = await nativeLyricState(current);');
    const iDump = src.measure.indexOf('const xml = D.uiDump();', src.measure.indexOf('async function waitLyric'));
    if (iNative < 0) f.push('字幕未先读插件');
    if (iDump >= 0 && iNative > iDump) f.push('字幕读序倒退（dump 先于插件）');
    if (src.golden.indexOf('Number(sound.engineMs) > M.FAST.soundMs') < 0) f.push('暖档出声线未判引擎段');
    if (src.golden.indexOf("reason: 'mark-stale'") < 0) f.push('缺 mark-stale 显性红');
    if (src.golden.indexOf('const lyricLimit = M.OK.lyricMs;') < 0) f.push('切歌后字幕线未分层');
    if (src.golden.indexOf('sound: soundCard') < 0) f.push('红/绿行未带 sound 分段');
    if (src.measure.indexOf('const FAST = { soundMs: 800, openMs: 800, lyricMs: 800 };') < 0) f.push('FAST 数字被改');
    if (src.measure.indexOf('const OK = { soundMs: 3000, openMs: 1800, lyricMs: 2200, nextMs: 3000, srtMs: { cold: 3500, warm: 1500 } };') < 0) f.push('OK 数字被改');
    if (src.run.indexOf("require('./local/emu-golden-split-read.cjs'),") < 0) f.push('未注册');
    return f;
}

function load() {
    return {
        measure: read('regression/emu/lib/measure.cjs'),
        golden: read('regression/emu/suites/golden.cjs'),
        run: read('regression/run.cjs'),
        prod: read('content/player-shell/playerCore.js') + read('content/player-shell/tenonrailPlayerSource.js')
    };
}

/* 把解冻终读的凭证声明整行挪到使用之后——复现「用了才声明」的旧形状（okEnd 恒假＝补读是死码） */
function lateDeclare(src) {
    const d = src.indexOf('var ldTokEnd = cEnd');
    const u = src.indexOf('ldTokEnd > ');
    if (d < 0 || u < 0 || u < d) return src.replace('var ldTokEnd = cEnd', 'var ldTokEndX = cEnd');
    const declEnd = src.indexOf('\n', d);
    const useEnd = src.indexOf('\n', u);
    const decl = src.slice(d, declEnd);
    return src.slice(0, d) + src.slice(declEnd + 1, useEnd + 1) + decl + src.slice(useEnd + 1);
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
    pass('S1 出声三列/字幕读序/字幕线/注册齐全', fails.length === 0);
    fails.forEach(function (x) { lines.push('[FAIL] ' + x); });
    pass('S2 反锁：删 engineMs 必须红', judge(Object.assign({}, src, { measure: src.measure.replace('r.engineMs = mkR ?', 'r.engineMsX = mkR ?') })).length > 0);
    pass('S3 反锁：字幕读序倒退（dump 放回最前）必须红', judge(Object.assign({}, src, {
        measure: src.measure
            .replace('const ls = await nativeLyricState(current);', 'const ls = null;')
            .replace('if (dumps < 1 && deadline - Date.now() > 2500) {', 'if (dumps < 2) { const pre = D.uiDump(); const ls2 = await nativeLyricState(current); if (ls2) { /* probe */ }')
    })).length > 0);
    pass('S4 反锁：暖档出声线改回页面 ms 必须红', judge(Object.assign({}, src, { golden: src.golden.replace('Number(sound.engineMs) > M.FAST.soundMs', 'Number(sound.ms) > M.FAST.soundMs') })).length > 0);
    pass('S5 旧套件锁字面仍在', src.golden.indexOf('warm-over-fast') >= 0
        && src.golden.indexOf("'lyric-empty'") >= 0
        && src.golden.indexOf('const dump = await D.pauseForDump();') >= 0
        && src.golden.indexOf('dump.node') >= 0);
    pass('S6 防：阈值数字未动', /const FAST = \{ soundMs: 800, openMs: 800, lyricMs: 800 \};/.test(src.measure)
        && /const OK = \{ soundMs: 3000, openMs: 1800, lyricMs: 2200, nextMs: 3000, srtMs: \{ cold: 3500, warm: 1500 \} \};/.test(src.measure));
    pass('S7 防：字幕仍保留 dump 兜底', src.measure.indexOf('const xml = D.uiDump();') >= 0);
    pass('S8 防：mark 只读不写', !/_lastLoadMark\s*=\s*/.test(src.measure) && !/_lastLoadMark\s*=\s*/.test(src.golden));
    pass('S9 防：测试 reason 不得进产品', !/reason\s*[:=]\s*['"]mark-stale/.test(src.prod));
    pass('S10 防：产品零改动信号（不写 parse 分支）', !/markFresh|freezeMs|engineMs/.test(src.prod));
    pass('S11 防：字幕判据 lyric-empty 仍在', src.golden.indexOf("'lyric-empty'") >= 0);
    pass('S12 防：产品 resumeSame 路径仍在（本刀只读不改）', src.prod.indexOf('listSame.resumeSame') >= 0);
    pass('S13 正锁：本轮凭证取 core._loadToken（HTML 腿与原生 seek-hit 腿同增）',
        src.measure.indexOf('Number(core._loadToken)') >= 0
        && src.measure.indexOf('Number(cEnd._loadToken)') >= 0
        && /ldTok > \$\{prevLoadToken\}/.test(src.measure));
    pass('S14 反锁：凭证退回 _lastLoadMark.token 必须红', judge(Object.assign({}, src, {
        measure: src.measure.replace('&& ldTok > ${prevLoadToken}', '&& mkTok > ${prevMarkToken}')
    })).length > 0);
    pass('S15 反锁：删掉本轮凭证（只剩 id＋时间就算出声）必须红', judge(Object.assign({}, src, {
        measure: src.measure.replace(' && ldTok > ${prevLoadToken}', '')
    })).length > 0);
    pass('S16 反锁：解冻终读凭证用了才声明必须红', judge(Object.assign({}, src, {
        measure: lateDeclare(src.measure)
    })).length > 0);
    pass('S17 防：mark-stale 显性红这条对未动（golden 判红＋markFresh 校验都在）',
        src.golden.indexOf("reason: 'mark-stale'") >= 0
        && src.measure.indexOf('r.markFresh = !!(r.markTrackId') >= 0
        && src.measure.indexOf('r.markToken > prevMarkToken') >= 0);
    pass('S18 防：本刀零产品面（mark 写点仍只 playerCore 一处、slow 判据未删空）',
        (src.prod.match(/_lastLoadMark\s*=\s*\{/g) || []).length === 1
        && src.measure.indexOf("reason: 'slow'") >= 0);
    return { ok: ok, lines: lines };
}

module.exports = { name: 'local/emu-golden-split-read', run: run, judge: judge };
if (require.main === module) {
    run().then(function (r) {
        r.lines.forEach(function (l) { console.log(l); });
        process.exit(r.ok ? 0 : 1);
    });
}
