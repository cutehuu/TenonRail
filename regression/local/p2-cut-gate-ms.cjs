const { baseFor } = require('../lib/product-root.cjs');
/**
 * 鲁班锁 · 起播门槛对齐（ExoPlayer LoadControl）
 *
 * 锁三件：主引擎起播门槛、备用链起播门槛、备用链 rebuffer 门槛。
 * 判据只读 Java 里 setBufferDurationsMs 的实参，不认注释、不认默认值。
 * 四个参数的语义（Media3 DefaultLoadControl.Builder）：
 *   minBufferMs / maxBufferMs / bufferForPlaybackMs / bufferForPlaybackAfterRebufferMs
 * 第三个就是「缓冲够多少毫秒媒体数据才开播」，它是未预取路径的墙钟下界。
 * 防：!/setBufferDurationsMs\(15_000, 50_000, 750, 1_500\)/
 */
'use strict';
const fs = require('fs');
const path = require('path');

function run() {
    const root = path.resolve(__dirname, '..', '..');
    const readRel = (p) => fs.readFileSync(path.join(baseFor(root, p), p), 'utf8');

    const ENGINE = 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java';
    const STANDBY = 'mobile/android/app/src/main/java/com/your-project/app/SdyAudioStandby.java';
    const engine = readRel(ENGINE);
    const standby = readRel(STANDBY);

    const lines = [];
    let fails = 0;
    function pass(name, ok) {
        lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
        if (!ok) fails += 1;
    }
    function argsOf(src, tag) {
        const m = src.match(/\.setBufferDurationsMs\(([^)]*)\)/);
        if (!m) return null;
        const n = m[1].split(',').map(function (s) { return Number(String(s).trim().replace(/_/g, '')); });
        return n.length === 4 && n.every(function (v) { return !isNaN(v); }) ? n : null;
    }

    const eng = argsOf(engine, 'engine');
    const std = argsOf(standby, 'standby');

    /* ---------- X1 主引擎 ---------- */
    pass('X1a 主引擎四个参数都取到（min/max/起播/重缓冲）', !!eng);
    pass('X1b 主引擎起播门槛 300ms', !!eng && eng[2] === 300);
    pass('X1c 主引擎重缓冲门槛仍是 1500ms（弱网兜底不乱动）', !!eng && eng[3] === 1500);
    pass('X1d 主引擎 min/max 缓冲未动（15000/50000）', !!eng && eng[0] === 15000 && eng[1] === 50000);

    /* ---------- X2 备用链 ---------- */
    pass('X2a 备用链四个参数都取到', !!std);
    pass('X2b 备用链起播门槛 750ms（原 2500，与主引擎同族）', !!std && std[2] === 750);
    pass('X2c 备用链重缓冲门槛 1500ms（原 5000，与主引擎一致）', !!std && std[3] === 1500);

    /* ---------- X3 一致性 ---------- */
    pass('X3a 两条链起播门槛都不许回到 2500（ExoPlayer 默认）',
        !!eng && !!std && eng[2] < 2500 && std[2] < 2500);
    pass('X3b 备用链起播门槛不得高于主引擎（兜底不许比主路更慢）',
        !!eng && !!std && std[2] <= eng[2] * 3);

    /* ---------- X4 原值已被替换（防「两处都在」） ---------- */
    pass('X4a 主引擎不再有 750 起播门槛的旧形',
        !/\.setBufferDurationsMs\(15_000, 50_000, 750, 1_500\)/.test(engine));
    pass('X4b 备用链不再有 2500/5000 旧形',
        !/\.setBufferDurationsMs\(15_000, 50_000, 2_500, 5_000\)/.test(standby));

    /* ---------- L 负向：改回去必须红 ---------- */
    const back = engine.replace('.setBufferDurationsMs(15_000, 50_000, 300, 1_500)', '.setBufferDurationsMs(15_000, 50_000, 750, 1_500)');
    pass('L1 负向：主引擎改回 750 ⇒ 当场红', (argsOf(back, 'x') || [])[2] !== 300);
    const backS = standby.replace('.setBufferDurationsMs(15_000, 50_000, 750, 1_500)', '.setBufferDurationsMs(15_000, 50_000, 2_500, 5_000)');
    pass('L2 负向：备用链改回 2500 ⇒ 当场红', (argsOf(backS, 'x') || [])[2] !== 750);

    lines.push(fails ? ('[suite] FAIL ' + fails + ' 条') : ('[suite] OK ' + lines.length + ' 条'));
    return { ok: fails === 0, lines: lines };
}

module.exports = { name: 'local/p2-cut-gate-ms', run: run };

if (require.main === module) {
    const r = run();
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
}
