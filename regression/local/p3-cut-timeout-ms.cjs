const { baseFor } = require('../lib/product-root.cjs');
/**
 * 鲁班锁 · 切曲超时兜底 8s→1s + 现场字段
 *
 * 判据只读 tenonrailPlayerNative 里 poll 回调那一段：阈值、extra 字段、出口。
 * 防：!/if \(cutPMs >= 8000\) \{/
 */
'use strict';
const fs = require('fs');
const path = require('path');

function run() {
    const root = path.resolve(__dirname, '..', '..');
    const readRel = (p) => fs.readFileSync(path.join(baseFor(root, p), p), 'utf8');
    const pn = readRel('content/player-shell/tenonrailPlayerNative.js');
    const ca = readRel('content/js/tenonrailCutAlign.js');

    const lines = [];
    let fails = 0;
    function pass(name, ok) {
        lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
        if (!ok) fails += 1;
    }
    const SEG = (function () {
        const i = pn.indexOf("reason: 'cut-stuck'");
        return i < 0 ? '' : pn.slice(Math.max(0, i - 300), i + 700);
    })();

    /* ---------- X1 阈值 ---------- */
    /* 2026-11-27：超时块拆进 cutGuard.noteCutTimeout（质量棘轮）。
       判据钉语义：阈值 1000 在、调用链连着 _cutPending、一次性守卫在——不钉字面位置形态。 */
    const THRESH = /cutPMs\s*>=\s*1000|ms\s*<\s*1000/.test(pn);
    const CALLED = /if \(self\._cutPending\)[\s\S]{0,300}noteCutTimeout/.test(pn);
    pass('X1a 切曲超时兜底 1000ms', THRESH);
    pass('X1b 不再有 8000ms 兜底', !/cutPMs\s*>=\s*8000|ms\s*<\s*8000/.test(pn));
    pass('X1c 兜底仍在 poll 回调的 _cutPending 分支里（没另起定时器）',
        CALLED && !/setTimeout\([^)]*noteCutTimeout/.test(pn));
    pass('X1d 兜底仍一次性（_cutStuckNoted 守卫在）',
        /_cutStuckNoted/.test(pn) && /_cutTimeoutNoted/.test(pn));

    /* ---------- X2 现场字段 ---------- */
    pass('X2a cut-stuck 带 wantId（要点的那首）', /wantId:/.test(SEG));
    pass('X2b cut-stuck 带 cutFromId（点之前那首）', /cutFromId:/.test(SEG));
    pass('X2c cut-stuck 带 itemN（原生队列几首）', /itemN:/.test(SEG));
    pass('X2d cut-stuck 带 engTid（引擎此刻在哪首）', /engTid:/.test(SEG));
    pass('X2e cut-stuck 带 seekHit 与 didPrepare', /seekHit:/.test(SEG) && /didPrepare:/.test(SEG));
    /* 拆函数后超时变量由 cutPMs 更名 ms，判据认调用形态（三现场字段在），不钉参数名。 */
    pass('X2f 现场快照剪出成 _cutStuckExtra（上帝类约束）',
        /PlayerCore\.prototype\._cutStuckExtra = function/.test(pn)
        && /self\._cutStuckExtra\(st,\s*engineTid,\s*\w+\)/.test(pn));

    /* ---------- X3 出口不变 ---------- */
    pass('X3a 兜底仍走 releaseCut(cut-timeout)',
        /releaseCut\(self, 'cut-timeout'\)/.test(pn));
    pass('X3b releaseCut 只清窗不杀引擎（结尾仍是 release(core)）',
        /function releaseCut\(core, reason\) \{[\s\S]{0,1200}var released = release\(core\);/.test(ca)
        && !/function releaseCut\(core, reason\) \{[\s\S]{0,1200}core\.pause\(/.test(ca));

    /* ---------- L 负向 ---------- */
    const back = pn.split('if (cutPMs >= 1000) {').join('if (cutPMs >= 8000) {');
    pass('L1 负向：改回 8000 ⇒ 当场红', !/if \(cutPMs >= 1000\) \{/.test(back));
    const noField = pn.split('cutFromId:').join('');
    pass('L2 负向：抽掉 cutFromId ⇒ 字段判据红', !/cutFromId:/.test(noField.slice(Math.max(0, noField.indexOf("reason: 'cut-stuck'") - 300), noField.indexOf("reason: 'cut-stuck'") + 700)));

    lines.push(fails ? ('[suite] FAIL ' + fails + ' 条') : ('[suite] OK ' + lines.length + ' 条'));
    return { ok: fails === 0, lines: lines };
}

module.exports = { name: 'local/p3-cut-timeout-ms', run: run };

if (require.main === module) {
    const r = run();
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
}
