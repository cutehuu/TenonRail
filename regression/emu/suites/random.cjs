'use strict';
/* 防：!/goTab(ctx.ws, 'random')/ —— 随机开页不再走固定 900ms 的 goTab。 */
const D = require('../lib/device.cjs');
const M = require('../lib/measure.cjs');
const O = require('../lib/oracle.cjs');

async function installRandomDiag(ws) {
    try {
        await D.emu.evalIn(ws, `(function(){
            if (window.__tenonrailRandomDiagInstalled) return 1;
            window.__tenonrailRandomDiagInstalled = 1;
            function snap(tag) {
                var c = window.SdyPlayerCore && SdyPlayerCore.getCore ? SdyPlayerCore.getCore() : null;
                var P = window.SdyPlaySlots;
                var sr = P && P.slotRandom ? P.slotRandom() : { items: [], index: -1 };
                var row = {
                    at: Date.now(), tag: tag,
                    owner: P ? P.owner() : '',
                    coreTid: c && c.track ? String(c.track.id) : '',
                    idx: c && typeof c.index === 'number' ? c.index : -1,
                    queue: (c && c.queue || []).map(function (x) { return String(x && x.id || ''); }).slice(0, 10),
                    startedId: c && c._nativeStartedId ? String(c._nativeStartedId) : '',
                    nativeTid: c && c._nativeTrackId ? String(c._nativeTrackId) : '',
                    cut: c && c._cutPending ? 1 : 0,
                    randN: sr && sr.items ? sr.items.length : 0,
                    randIdx: sr ? sr.index : -1,
                    randFirst: sr && sr.items && sr.items[0] ? String(sr.items[0].id) : '',
                    stack: (new Error()).stack ? String((new Error()).stack).split('\\n').slice(1, 8).join(' | ') : ''
                };
                window.__tenonrailRandomDiag = row;
                window.__tenonrailRandomDiagLog = window.__tenonrailRandomDiagLog || [];
                window.__tenonrailRandomDiagLog.push(row);
                if (window.__tenonrailRandomDiagLog.length > 60) window.__tenonrailRandomDiagLog.shift();
            }
            ['gate', 'commit', 'resumePlaySlot', 'restorePlay', 'seed'].forEach(function (n) {
                var orig = SdyPlaySlots[n];
                if (typeof orig !== 'function') return;
                SdyPlaySlots[n] = function () {
                    snap(n + '-before');
                    var r = orig.apply(this, arguments);
                    snap(n + '-after');
                    return r;
                };
            });
            try {
                var core = window.SdyPlayerCore && SdyPlayerCore.getCore ? SdyPlayerCore.getCore() : null;
                if (core && typeof core.next === 'function' && !core.__tenonrailDiagNext) {
                    var onNext = core.next;
                    core.next = function () {
                        snap('next-before');
                        var r = onNext.apply(this, arguments);
                        if (r && typeof r.then === 'function') {
                            r.then(function (v) { snap('next-resolved:' + v); }, function () { snap('next-error'); });
                        }
                        return r;
                    };
                    core.__tenonrailDiagNext = 1;
                }
            } catch (eNext) { /* probe only */ }
            snap('install');
            return 1;
        })()`, false, 8000);
    } catch (e) { /* probe only */ }
}

async function openRandom(ctx) {
    await D.resetUi(ctx.ws);
    try {
        await D.emu.evalIn(ctx.ws, `(function(){return (window.SdyHomeWarm && window.SdyHomeWarm.pending) ? window.SdyHomeWarm.pending() : null})()`, true, 3000);
    } catch (eWait) { /* 预热失败不挡这一格；产品走空列表提示 */ }
    const t0 = Date.now();
    await D.emu.evalIn(ctx.ws, `(function(){var b=document.querySelector('.bottom-nav-item[data-action="random"]');if(b)b.click();return 1})()`);
    const cap = Number(ctx.args && ctx.args.limit) || 30000;
    const s = await D.waitState(ctx.ws, 'last.id && (last.playing || last.t > 0.05)', cap);
    const ms = Date.now() - t0;
    if (!ctx.args || !ctx.args.strictLyric) return { ok: s.ok, ms: ms, st: s.st };
    if (!s.ok || ms > cap) return { ok: false, ms: ms, st: s.st, reason: 'over-1s' };
    const lyr = await M.waitLyric(ctx.ws, t0, Number(ctx.args.lyricMs) || cap, '');
    const match = await O.match(s.st && s.st.id, (lyr && lyr.title) || (s.st && s.st.title), (lyr && lyr.text) || '', { requireText: true });
    const lyricCap = Number(ctx.args.lyricMs) || cap;
    const lyricOk = !!(lyr && lyr.ms >= 0 && lyr.ms <= lyricCap && match.checked && match.textOk === true && match.titleOk !== false);
    return { ok: lyricOk, ms: ms, lyricMs: lyr && lyr.ms, match: match, st: s.st, reason: lyricOk ? '' : 'subtitle' };
}

async function caseOpen(ctx) {
    const r = await openRandom(ctx);
    if (!r.ok) return { ok: false, reason: 'random-no-sound', detail: r.st };
    const exp = await M.expandMini(ctx.ws);
    if (exp && exp.ws) ctx.ws = exp.ws;
    const match = await O.match(r.st.id, exp.title || r.st.title, exp.text || '');
    await D.resetUi(ctx.ws);
    return { ok: !(match.checked && (match.titleOk === false || match.textOk === false)), reason: 'random-match',
        soundMs: r.ms, openMs: exp.openMs, lyricMs: exp.lyricMs, lyricLen: exp.textLen,
        detail: { id: r.st.id, title: r.st.title, match: match } };
}

async function nextOne(ctx, prev, nextNode) {
    const pre = await M.subtitle(ctx.ws);
    /* 速度口径直接打 next 主路径；随机页浮层按钮坐标在缩放下会点空。 */
    await D.emu.evalIn(ctx.ws, `(function(){var c=window.SdyPlayerCore&&SdyPlayerCore.getCore?SdyPlayerCore.getCore():null;if(!c)return false;c.next();return true})()`);
    const tNext = Date.now();
    const soundLimit = Number(ctx.args && ctx.args.limit) || 15000;
    const lyricLimit = Number(ctx.args && ctx.args.lyricMs) || 2600;
    const strict = !!(ctx.args && ctx.args.strictLyric);
    const ch = await D.waitState(ctx.ws, 'last.id && String(last.id) !== String(' + JSON.stringify(prev) + ')'
        + ' && Number(last.startedAt) >= ' + tNext + ' && String(last.startedId) === String(last.id)', soundLimit);
    if (!ch.ok) {
        let diag = null;
        try {
            diag = await D.emu.evalIn(ctx.ws, `(function(){return { last: window.__tenonrailRandomDiag || null, log: window.__tenonrailRandomDiagLog || [] };})()`, false, 5000);
        } catch (eDiag) { /* keep */ }
        return { ok: false, reason: 'next-stuck', from: prev, diag: diag };
    }
    const ms = Math.max(0, Number(ch.st.startedAt) - tNext);
    const now = await D.emu.evalIn(ctx.ws, `(function(){
        var c = SdyPlayerCore.getCore(); var P = SdyPlaySlots;
        return { owner: P ? P.owner() : '', coreTid: c && c.track ? String(c.track.id) : '',
            nativeTid: c && c._nativeTrackId ? String(c._nativeTrackId) : '',
            startedId: c && c._nativeStartedId ? String(c._nativeStartedId) : '',
            randN: P ? P.slotRandom().items.length : 0 };
    })()`, false, 5000);
    const idNow = String(ch.st.id);
    if (!now || now.owner !== 'random' || String(now.coreTid) !== idNow
        || String(now.nativeTid) !== idNow || String(now.startedId) !== idNow || Number(now.randN) <= 0) {
        return { ok: false, reason: 'owner-or-id-mismatch', from: prev, id: idNow, ms: ms, state: now,
            diag: await D.emu.evalIn(ctx.ws, `(function(){return window.__tenonrailRandomDiag || null;})()`, false, 5000).catch(function () { return null; }) };
    }
    const lyr = await M.waitLyric(ctx.ws, tNext, lyricLimit, pre.text);
    if (lyr.ws) ctx.ws = lyr.ws;
    const match = await O.match(ch.st.id, lyr.title || ch.st.title, lyr.text || '', { requireText: strict });
    const bad = strict && (ms > soundLimit || !(lyr.ms >= 0 && lyr.ms <= lyricLimit) || !match.checked || match.textOk !== true || match.titleOk === false);
    return { ok: !bad, ms: ms, id: ch.st.id, title: ch.st.title, state: now, lyricLen: lyr.text.length, lyricMs: lyr.ms, match: match, reason: bad ? 'over-1s-or-subtitle' : '' };
}

async function caseNext(ctx) {
    await installRandomDiag(ctx.ws);
    const r = await openRandom(ctx);
    if (!r.ok) return { ok: false, reason: 'random-no-sound' };
    /* 随机开页后还会异步 gate/补队一次；等稳定再取 prev，否则 next 会点在换队中间。 */
    await D.sleep(1500);
    let n = Number(ctx.args.next) || 3;
    const rows = [];
    const settled = await D.waitState(ctx.ws, 'last.id && String(last.id) === String(last.nativeId)', 4000);
    let prev = settled.ok && settled.st.id ? settled.st.id : r.st.id;
    const xml0 = D.uiDump();
    const nextNode = D.uiNode(xml0, 'sdy_native_random_next') || D.uiNode(xml0, 'sdy_native_player_next');
    for (let i = 0; i < n; i++) {
        const x = await nextOne(ctx, prev, nextNode);
        rows.push(Object.assign({ i: i }, x));
        if (!x.ok) break;
        prev = x.id;
        await D.sleep(180);
    }
    await D.resetUi(ctx.ws);
    const fail = rows.filter(function (x) { return !x.ok; });
    const good = rows.filter(function (x) { return x.ok; });
    const mismatch = rows.filter(function (x) { return x.match && x.match.checked && (x.match.titleOk === false || x.match.textOk === false); });
    return { ok: fail.length === 0 && mismatch.length === 0, reason: fail.length ? 'next-stuck' : (mismatch.length ? 'next-match' : ''),
        nextMs: M.stats(good, 'ms').p50, detail: { n: rows.length, rows: rows } };
}

async function casePick(ctx) {
    const r = await openRandom(ctx);
    if (!r.ok) return { ok: false, reason: 'random-no-sound' };
    const before = r.st;
    const opened = await D.emu.evalIn(ctx.ws, `(async function(){
        var b = document.getElementById('full-btn-random-pick');
        if (!b || b.hidden) return { ok: false, reason: 'no-pick' };
        b.click();
        await new Promise(function (r) { setTimeout(r, 700); });
        var ov = document.getElementById('random-pick-overlay');
        var chips = [].slice.call(document.querySelectorAll('.random-pick-chip'));
        var first = chips[0];
        if (first) first.click();
        await new Promise(function (r) { setTimeout(r, 300); });
        var on = first ? first.classList.contains('is-on') : null;
        return { ok: !!(ov && !ov.hidden), chips: chips.length, firstOn: on };
    })()`, true, 6000);
    const close = await D.emu.evalIn(ctx.ws, `(async function(){
        var b = document.getElementById('random-pick-close');
        if (b) b.click();
        await new Promise(function (r) { setTimeout(r, 700); });
        var ov = document.getElementById('random-pick-overlay');
        return { hidden: !(ov && !ov.hidden) };
    })()`, true, 5000);
    if (!opened.ok) { await D.resetUi(ctx.ws); return { ok: false, reason: 'pick-not-open' }; }
    if (!opened.chips) { await D.resetUi(ctx.ws); return { ok: true, skip: true, reason: 'no-chips' }; }
    const reopened = await D.emu.evalIn(ctx.ws, `(async function(){
        var b = document.getElementById('full-btn-random-pick');
        if (!b || b.hidden) return { ok: false, reason: 'no-pick' };
        b.click();
        await new Promise(function (r) { setTimeout(r, 600); });
        var chips = [].slice.call(document.querySelectorAll('.random-pick-chip'));
        var first = chips[0];
        var on = first ? first.classList.contains('is-on') : false;
        var close = document.getElementById('random-pick-close');
        if (close) close.click();
        await new Promise(function (r) { setTimeout(r, 500); });
        var ov = document.getElementById('random-pick-overlay');
        return { on: on, hidden: !(ov && !ov.hidden) };
    })()`, true, 6000);
    const after = await D.state(ctx.ws);
    await D.resetUi(ctx.ws);
    const ok = !!(opened.firstOn === true && reopened.on === true && close.hidden && reopened.hidden &&
        String(after.id) === String(before.id));
    return { ok: ok,
        reason: !close.hidden ? 'pick-not-close' : (!reopened.hidden ? 'pick-not-close-2' :
            (opened.firstOn !== true ? 'chip-not-on' : (reopened.on !== true ? 'chip-not-persist' :
                (String(after.id) !== String(before.id) ? 'pick-changed-track' : '')))),
        detail: { opened: opened, close: close, reopened: reopened, before: before.id, after: after.id } };
}

async function caseToggle(ctx) {
    let n = Number(ctx.args.stress) || Number(ctx.args.toggle) || 10;
    const rows = [];
    const ids = {};
    for (let i = 0; i < n; i++) {
        const r = await openRandom(ctx);
        rows.push({ i: i, ok: r.ok, ms: r.ms, id: r.st && r.st.id });
        if (r.st && r.st.id) ids[r.st.id] = 1;
        await D.closeNative(ctx.ws);
        await D.emu.goTab(ctx.ws, 'home');
        await D.sleep(ctx.args.rateMs || 150);
    }
    await D.resetUi(ctx.ws);
    const fail = rows.filter(function (x) { return !x.ok; });
    const unique = Object.keys(ids).length;
    const sound = M.stats(rows, 'ms');
    return { ok: fail.length === 0 && unique > 1, reason: fail.length ? 'toggle-no-sound' : (unique <= 1 ? 'not-random' : ''),
        soundMs: sound.p50, detail: { n: n, unique: unique, sound: sound, fail: fail.slice(0, 8) } };
}

module.exports = {
    id: 'random',
    title: '随机页：出声/下一首/自选/反复开关',
    cases: [
        { id: 'open', title: '开随机页：出声/开页/字幕/匹配', run: caseOpen },
        { id: 'next', title: '连点下一首（默认3，压测50）', run: caseNext },
        { id: 'pick', title: '自选开/勾标签/关不改曲', run: casePick },
        { id: 'toggle', title: '反复开关随机页（默认10，压测100）', run: caseToggle }
    ]
};
