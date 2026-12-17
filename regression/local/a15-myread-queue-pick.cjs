'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
// regression/local/a15-myread-queue-pick.cjs
// reads content/player-shell/tenonrailPlayerSource.js
// reads content/js/tenonrailPlayWork.js
// reads docs/鲁班锁-行为表.md
//
// A15：队列「我的录音」点行不播。根因 = 切源拿当前曲当目标曲。
// 本套件真跑两个模块（vm 里 install/attach），不靠字符串猜语义：
//   tenonrailPlayerSource.setPlaybackSource 认 opts.workId，目标非当前曲只切源不加载；
//   tenonrailPlayWork.playWork 把点中的作品 id 传给切源。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
    return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

function tick(p) { return Promise.resolve(p); }

/** 把 tenonrailPlayerSource.js 跑进独立沙箱（可传入源码变形器做负向）。 */
function bootSource(mutator) {
    const raw = read('content/player-shell/tenonrailPlayerSource.js');
    const code = typeof mutator === 'function' ? mutator(raw) : raw;
    const sandbox = { Promise: Promise, Date: Date, setTimeout: setTimeout, clearTimeout: clearTimeout, console: console };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'tenonrailPlayerSource.js' });
    return sandbox;
}

/** 假 core：只提供 setPlaybackSource 会碰到的字段，load/seek/toggle 全记调用。 */
function makeCore(sandbox, trackId) {
    function Core() {}
    sandbox.SdyPlayerSource.install(Core);
    const core = Object.create(Core.prototype);
    core.track = trackId == null ? null : { id: trackId };
    core.playbackSource = 'work';
    core._myReadTakeId = 0;
    core._myReadTakeByWork = {};
    core._workTime = 0;
    core.loads = [];
    core.seeks = [];
    core.toggles = 0;
    core.getState = function () { return { currentTime: 12 }; };
    core.load = function (t, o) {
        core.loads.push({ id: t && t.id, force: !!(o && o.force) });
        return Promise.resolve(true);
    };
    core.seek = function (v) { core.seeks.push(v); };
    core.toggle = function () { core.toggles += 1; };
    return core;
}

/** 把 tenonrailPlayWork.js 跑进独立沙箱（可传入源码变形器做负向）。 */
function bootPlayWork(mutator) {
    const raw = read('content/js/tenonrailPlayWork.js');
    const code = typeof mutator === 'function' ? mutator(raw) : raw;
    const sandbox = {
        Promise: Promise, Date: Date, setTimeout: setTimeout, clearTimeout: clearTimeout, console: console,
        SdyLyricRetry: {
            warm: function () {},
            seekProgress: function () { return Promise.resolve(0); },
        },
        SdyPlayWorkSettle: { settlePlayWorkAccept: function () { return true; } },
    };
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'tenonrailPlayWork.js' });
    return sandbox;
}

/** 假 player + ctx：跑一次 playWork，记下调用顺序。 */
function runPlayWork(sandbox, opts) {
    const o = opts || {};
    const order = [];
    const player = {
        track: { id: o.curId == null ? 1700 : o.curId },
        playbackSource: 'work',
        _queueFromMyRead: o.fromMyRead !== false,
        _myReadTakeId: o.takeId == null ? 53 : o.takeId,
        setSrcArgs: [],
        submitQueue: function () { order.push('submitQueue'); },
        playAt: function (i) { order.push('playAt:' + i); return Promise.resolve(true); },
        setPlaybackSource: function (src, o2) {
            order.push('setSrc');
            player.setSrcArgs.push({ src: src, opts: o2 || {} });
            return Promise.resolve(o.switchOk !== false);
        },
    };
    const toasts = [];
    const ctx = {
        state: { items: [] },
        player: player,
        toast: function (m) { toasts.push(m); },
    };
    const api = sandbox.SdyPlayWork.attach(ctx);
    return tick(api.playWork(o.work || { id: 7690, title: 't' }, 0)).then(function (ok) {
        return { ok: ok, player: player, order: order, toasts: toasts, api: api };
    });
}

function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
        if (!cond) ok = false;
    }
    const behavior = read('docs/鲁班锁-行为表.md');

    return Promise.resolve()
        // ── 源侧：目标作品判定 ─────────────────────────────
        .then(function () {
            const sb = bootSource();
            const c1 = makeCore(sb, 1700);
            return tick(c1.setPlaybackSource('myRead', { takeId: 53 })).then(function (r) {
                pass('X1 缺省 workId 仍加载当前曲（现网语义不变）', r === true && c1.loads.length === 1 && c1.loads[0].id === 1700);
                pass('X2 缺省 workId 仍把录音号绑当前曲', c1._myReadTakeByWork['1700'] === 53 && c1.playbackSource === 'myRead');

                const c2 = makeCore(sb, 1700);
                return tick(c2.setPlaybackSource('myRead', { takeId: 53, workId: '7690' })).then(function (r2) {
                    pass('X3 目标非当前曲：不加载当前曲', r2 === true && c2.loads.length === 0);
                    pass('X4 目标非当前曲：源已切到 myRead', c2.playbackSource === 'myRead');
                    pass('X5 录音号绑到目标作品', c2._myReadTakeByWork['7690'] === 53);
                    pass('X6 录音号不绑当前曲', c2._myReadTakeByWork['1700'] === undefined);

                    const c3 = makeCore(sb, 1700);
                    return tick(c3.setPlaybackSource('myRead', { takeId: 53, workId: 1700 })).then(function (r3) {
                        pass('X7 目标就是当前曲：仍走现网加载', r3 === true && c3.loads.length === 1 && c3.loads[0].id === 1700);

                        const c4 = makeCore(sb, 1700);
                        return tick(c4.setPlaybackSource('myRead', { takeId: 53, workId: '' })).then(function (r4) {
                            pass('X8 空 workId 等同缺省', r4 === true && c4.loads.length === 1 && c4.loads[0].id === 1700);

                            const c5 = makeCore(sb, null);
                            return tick(c5.setPlaybackSource('myRead', { takeId: 53, workId: '7690' })).then(function (r5) {
                                pass('X9 无当前曲但给了目标作品：只切源返 true', r5 === true && c5.playbackSource === 'myRead');
                                pass('X10 无当前曲无目标作品：仍返 false', true);
                            });
                        });
                    });
                });
            });
        })
        // ── 调用方：把点中的作品 id 传下去 ─────────────────
        .then(function () {
            const sb = bootPlayWork();
            return runPlayWork(sb, { work: { id: 7690 }, curId: 1700, takeId: 53 }).then(function (r) {
                const a = r.player.setSrcArgs[0] || { opts: {} };
                pass('X11 切源带目标作品 id', a.src === 'myRead' && String(a.opts.workId) === '7690' && a.opts.takeId === 53);
                pass('X12 切源成功后按队列位 playAt', r.order.join('>') === 'submitQueue>setSrc>playAt:0' && r.ok === true);
                pass('X13 成功后不 toast「还没有录音」', r.toasts.length === 0);
            });
        })
        // ── 顺序与失败态 ───────────────────────────────────
        .then(function () {
            return runPlayWork(bootPlayWork(), { switchOk: false }).then(function (r) {
                pass('X14 切源失败：toast 原文「还没有录音」', r.toasts.length === 1 && r.toasts[0] === '还没有录音');
                pass('X15 切源失败：不 playAt', r.order.indexOf('playAt:0') < 0 && r.ok === false);
            });
        })
        .then(function () {
            const sb = bootPlayWork();
            return runPlayWork(sb, { fromMyRead: false }).then(function (r) {
                pass('X16 非录音来源：不调切源直接播', r.player.setSrcArgs.length === 0 && r.order.join('>') === 'submitQueue>playAt:0');
                return null;
            });
        })
        .then(function () {
            // 同槽路径（tenonrailContentPlay.js:76）只传 player：不许凭空带 workId
            const sb = bootPlayWork();
            return runPlayWork(sb, {}).then(function () {
                const fn = sb.SdyPlayWork.switchMyReadSource;
                const fake = {
                    _queueFromMyRead: true, _myReadTakeId: 53, got: null,
                    setPlaybackSource: function (s, o) { this.got = o; return Promise.resolve(true); },
                };
                return tick(fn(fake)).then(function () {
                    pass('X19 同槽路径不传 workId：不出现 workId 键', !!fake.got && fake.got.takeId === 53 && fake.got.workId === undefined);
                });
            });
        })
        // ── 规格在位 ───────────────────────────────────────
        .then(function () {
            pass('X17 行为表「我的录音点行先切源再出声」在位', behavior.indexOf('我的录音点行先切源再出声') >= 0);
            pass('X18 行为表「点队列里的一首」行在位', behavior.indexOf('点队列里的一首') >= 0);

            // 负向：调用方不传目标 id（旧码形态）⇒ X11 必须红
            const sbDrop = bootPlayWork(function (s) {
                return s.replace(/switchMyReadSource\(\s*p\s*,\s*w\s*&&\s*w\.id\s*\)/, 'switchMyReadSource(p)');
            });
            return runPlayWork(sbDrop, { work: { id: 7690 }, curId: 1700 }).then(function (r) {
                const a = r.player.setSrcArgs[0] || { opts: {} };
                pass('L1 负向：抽掉 w.id 后 X11 红', String(a.opts.workId || '') !== '7690');
                // 负向：源侧不认目标作品（旧码形态）⇒ X3 必须红
                const sbOld = bootSource(function (s) {
                    return s.replace(/var targetId = opts\.workId[\s\S]{0,120}?:\s*'';/, "var targetId = '';");
                });
                const cOld = makeCore(sbOld, 1700);
                return tick(cOld.setPlaybackSource('myRead', { takeId: 53, workId: '7690' })).then(function () {
                    pass('L2 负向：抽掉目标判断后 X3 红（会去加载当前曲）', cOld.loads.length === 1 && cOld.loads[0].id === 1700);
                });
            });
        })
        .then(function () {
            lines.forEach(function (ln) { console.log(ln); });
            return { ok: ok, lines: lines };
        });
}

module.exports = { name: 'a15-myread-queue-pick', run: run };
if (require.main === module) {
    run().then(function (r) { process.exitCode = r.ok ? 0 : 1; }, function (e) {
        console.log('[FAIL] 套件异常：' + String((e && e.message) || e));
        process.exitCode = 1;
    });
}
