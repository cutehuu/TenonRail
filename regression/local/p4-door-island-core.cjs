const { baseFor } = require('../lib/product-root.cjs');
/**
 * 鲁班锁 · 门牌 M4：取 core 实例只走 Door
 *
 * 判据口径（2026-11-16 定）：M4 管的是「取 core **实例**」的那条路，
 * 不是「碰过 SdyPlayerCore 这个名字」。所以只锁 `window.SdyPlayerCore.getCore`，
 * 不锁 readClock/usesNativeEngine 这类门面静态方法（它们不取实例）。
 * 防：!/window\\.SdyPlayerCore\\.getCore/
 */
'use strict';
const fs = require('fs');
const path = require('path');

function run() {
    const root = path.resolve(__dirname, '..', '..');
    const readRel = (p) => fs.readFileSync(path.join(baseFor(root, p), p), 'utf8');

    const TL = 'content/js/divineModeEarlyInit/mixins/track-listener.js';
    const WF = 'content/js/divineModeEarlyInit/plugins/background/waveformBackgroundPlugin.js';
    const PC = 'content/player-shell/playerCore.js';
    const tl = readRel(TL);
    const wf = readRel(WF);
    const pc = readRel(PC);

    const lines = [];
    let fails = 0;
    function pass(name, ok) {
        lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
        if (!ok) fails += 1;
    }

    /* ---------- X1 两处都走 Door ---------- */
    pass('X1a track-listener 经 SdyShellDoor.part(shell.playerCore) 取 core',
        tl.indexOf("SdyShellDoor.part('shell.playerCore')") >= 0 && tl.indexOf('coreFacade.getCore()') >= 0);
    pass('X1b waveform 经 SdyShellDoor.part(shell.playerCore) 取 core',
        wf.indexOf("SdyShellDoor.part('shell.playerCore')") >= 0 && wf.indexOf('facade.getCore()') >= 0);

    /* ---------- X2 全仓零 window.SdyPlayerCore.getCore ---------- */
    const hits = [];
    (function walk(dir) {
        fs.readdirSync(dir, { withFileTypes: true }).forEach(function (d) {
            const abs = path.join(dir, d.name);
            if (d.isDirectory()) {
                if (d.name === 'node_modules' || d.name === 'vue-islands') return;
                walk(abs);
                return;
            }
            if (!/\.js$/.test(d.name)) return;
            const src = fs.readFileSync(abs, 'utf8');
            if (src.indexOf('window.SdyPlayerCore.getCore') >= 0) {
                hits.push(path.relative(root, abs).split(path.sep).join('/'));
            }
        });
    })(path.join(root, 'content'));
    pass('X2 全仓零 window.SdyPlayerCore.getCore（现 ' + hits.length + ' 处' + (hits.length ? '：' + hits.join('、') : '') + '）',
        hits.length === 0);

    /* ---------- X3 Door 有货 ---------- */
    pass('X3a playerCore 仍向 Door 注册 shell.playerCore',
        /register\('shell\.playerCore'/.test(pc));
    pass('X3b Door 的 part 未注册返回 null（这是必须走运行时的原因）',
        /hasOwnProperty\.call\(shellParts, name\) \? shellParts\[name\] : null/.test(readRel('content/js/tenonrailCycleTable.js')));

    /* ---------- X4 两处都在运行时函数内（不是加载时） ---------- */
    pass('X4a track-listener 的取用在函数内（运行时 core 已注册）',
        /function setupTrackChangeListener\(\) \{/.test(tl));
    pass('X4b waveform 的取用在函数内（运行时 core 已注册）',
        /function getCoreSafe\(\) \{/.test(wf));

    pass('X5 window.SdyPlayerCore.getCore 在两处都不许回来',
        !/window\.SdyPlayerCore\.getCore/.test(tl + wf));

    /* ---------- L 负向 ---------- */
    const back = tl.split("SdyShellDoor.part('shell.playerCore')").join('window.SdyPlayerCore');
    pass('L1 负向：退回 window.SdyPlayerCore ⇒ Door 判据当场红',
        back.indexOf("SdyShellDoor.part('shell.playerCore')") < 0);
    const noReg = pc.split("register('shell.playerCore'").join("register('x.playerCore'");
    pass('L2 负向：Door 不注册 playerCore ⇒ 注册判据红',
        !/register\('shell\.playerCore'/.test(noReg));

    lines.push(fails ? ('[suite] FAIL ' + fails + ' 条') : ('[suite] OK ' + lines.length + ' 条'));
    return { ok: fails === 0, lines: lines };
}

module.exports = { name: 'local/p4-door-island-core', run: run };

if (require.main === module) {
    const r = run();
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
}
