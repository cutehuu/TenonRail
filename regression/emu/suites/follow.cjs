'use strict';
const D = require('../lib/device.cjs');
const M = require('../lib/measure.cjs');
const O = require('../lib/oracle.cjs');

async function caseMyRead(ctx) {
    await D.resetUi(ctx.ws);
    await D.emu.goTab(ctx.ws, 'profile');
    await D.sleep(600);
    const r = await D.emu.evalIn(ctx.ws, `(async function(){
        var b = document.getElementById('btn-profile-my-read');
        if (!b) return { ok: false, reason: 'no-btn' };
        b.click();
        var t0 = Date.now();
        var list = null, n = 0, hint = '';
        while (Date.now() - t0 < 10000) {
            var ov = document.getElementById('profile-my-read-overlay');
            list = document.getElementById('profile-my-read-list');
            var h = document.getElementById('profile-my-read-hint');
            hint = h ? String(h.textContent || '').trim() : '';
            if (ov && !ov.hidden && list) {
                n = list.querySelectorAll('.work-row-btn, [data-id]').length;
                if (n > 0 || /失败/.test(hint)) break;
            }
            await new Promise(function (r) { setTimeout(r, 200); });
        }
        if (n <= 0) return { ok: false, skip: /失败/.test(hint) ? false : true, reason: /失败/.test(hint) ? 'list-fail' : 'no-recordings', hint: hint };
        var row = list.querySelector('.work-row-btn') || list.querySelector('.work-row');
        var t1 = Date.now();
        row.click();
        var last = null;
        while (Date.now() - t1 < 25000) {
            var core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
            var st = core && core.getState && core.getState();
            var tr = st && st.track;
            last = { id: tr && tr.id != null ? String(tr.id) : '', title: tr && tr.title ? String(tr.title).slice(0, 40) : '',
                playing: !!(st && st.playing), t: (st && st.currentTime) || 0,
                src: String((core && (core.playbackSource || (core.getPlaybackSource && core.getPlaybackSource()))) || '') };
            if (last.id && (last.playing || last.t > 0.05) && /myRead/i.test(last.src)) {
                return { ok: true, ms: Date.now() - t1, n: n, hint: hint, st: last };
            }
            await new Promise(function (r) { setTimeout(r, 100); });
        }
        return { ok: false, reason: 'myread-no-sound', n: n, hint: hint, st: last };
    })()`, true, 30000);
    if (!r.ok && r.skip) { await D.resetUi(ctx.ws); return { ok: true, skip: true, reason: r.reason, detail: r }; }
    let match = null;
    if (r.ok && r.st) {
        try { match = await O.match(r.st.id, r.st.title, ''); } catch (e) { match = null; }
    }
    await D.resetUi(ctx.ws);
    return { ok: !!r.ok, reason: r.reason || '', soundMs: r.ms, level: r.ok && r.ms > M.OK.soundMs ? 'slow' : 'ok',
        detail: { n: r.n, hint: r.hint, st: r.st, match: match } };
}

async function playTimedWork(ctx) {
    await D.resetUi(ctx.ws);
    await D.emu.goTab(ctx.ws, 'home');
    await D.sleep(2400);
    const s = await M.tapAndSound(ctx.ws, `document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]')[0]`, { limit: 30000 });
    if (!s.ok) return s;
    await D.openFull(ctx.ws);
    await D.sleep(800);
    return s;
}

async function caseGate(ctx) {
    const s = await playTimedWork(ctx);
    if (!s.ok) return { ok: false, reason: 'no-track' };
    const gate = await D.emu.evalIn(ctx.ws, `(async function(){
        var study = document.getElementById('full-btn-study');
        if (!study) return { ok: false, reason: 'no-study' };
        study.click();
        await new Promise(function (r) { setTimeout(r, 350); });
        var read = document.querySelector('#full-study-sheet [data-act="read"]');
        if (!read || read.hidden) return { ok: false, skip: true, reason: 'no-read-option' };
        read.click();
        var t0 = Date.now();
        var fm = null;
        while (Date.now() - t0 < 6000) {
            try { fm = SdyFullPlayerFollow.followModeCtx(); } catch (e) { fm = null; }
            if (fm && fm.followRead && fm.followRead.isOn && fm.followRead.isOn()) {
                var pv = document.getElementById('full-btn-prev');
                var nx = document.getElementById('full-btn-next');
                return { ok: true, entered: true, prevDisabled: !!(pv && pv.disabled), nextDisabled: !!(nx && nx.disabled) };
            }
            await new Promise(function (r) { setTimeout(r, 100); });
        }
        var toast = document.querySelector('.tenonrail-toast, .toast, #tenonrail-toast');
        return { ok: true, entered: false, reason: 'gate-refused', toast: toast ? String(toast.textContent || '').slice(0, 60) : '' };
    })()`, true, 12000);
    if (gate.skip) { await D.resetUi(ctx.ws); return { ok: true, skip: true, reason: gate.reason }; }
    let exit = null;
    if (gate.entered) {
        exit = await D.emu.evalIn(ctx.ws, `(async function(){
            var b = document.getElementById('full-btn-follow-exit');
            if (b && !b.hidden) b.click();
            await new Promise(function (r) { setTimeout(r, 1200); });
            var fm = null; try { fm = SdyFullPlayerFollow.followModeCtx(); } catch (e) {}
            var pv = document.getElementById('full-btn-prev'), nx = document.getElementById('full-btn-next');
            return { on: !!(fm && fm.followRead && fm.followRead.isOn && fm.followRead.isOn()),
                prevDisabled: !!(pv && pv.disabled), nextDisabled: !!(nx && nx.disabled) };
        })()`, true, 6000);
    }
    await D.resetUi(ctx.ws);
    return { ok: !!(gate.ok && (!gate.entered || (exit && !exit.on && !exit.prevDisabled && !exit.nextDisabled))),
        reason: gate.reason || (exit && exit.on ? 'follow-not-off' : ''), detail: { gate: gate, exit: exit } };
}

async function caseNativeGray(ctx) {
    const s = await playTimedWork(ctx);
    if (!s.ok) return { ok: false, reason: 'no-track' };
    const entered = await D.emu.evalIn(ctx.ws, `(async function(){
        var study = document.getElementById('full-btn-study');
        if (study) study.click();
        await new Promise(function (r) { setTimeout(r, 350); });
        var read = document.querySelector('#full-study-sheet [data-act="read"]');
        if (!read || read.hidden) return { ok: false, reason: 'no-read-option' };
        read.click();
        var t0 = Date.now();
        while (Date.now() - t0 < 6000) {
            var fm = null; try { fm = SdyFullPlayerFollow.followModeCtx(); } catch (e) {}
            if (fm && fm.followRead && fm.followRead.isOn && fm.followRead.isOn()) return { ok: true };
            await new Promise(function (r) { setTimeout(r, 100); });
        }
        return { ok: false, reason: 'gate-refused' };
    })()`, true, 10000);
    if (!entered.ok) { await D.resetUi(ctx.ws); return { ok: true, skip: true, reason: 'follow-not-on', detail: entered }; }
    await D.emu.evalIn(ctx.ws, `(function(){var b=document.querySelector('.bottom-nav-item[data-action="random"]');if(b)b.click();return 1})()`);
    await D.sleep(2000);
    const xml = D.uiDump();
    const p = D.uiNode(xml, 'sdy_native_random_prev');
    const n = D.uiNode(xml, 'sdy_native_random_next');
    const locked = !!(p && n && !p.enabled && !p.clickable && !n.enabled && !n.clickable);
    const ex = D.uiNode(xml, 'sdy_native_follow_exit') || D.uiNode(xml, 'sdy_native_follow_exit_long');
    if (ex) D.uiTap(ex);
    else await D.emu.evalIn(ctx.ws, `(function(){var b=document.getElementById('full-btn-follow-exit');if(b&&!b.hidden)b.click();return 1})()`);
    await D.sleep(1600);
    const xml2 = D.uiDump();
    const p2 = D.uiNode(xml2, 'sdy_native_random_prev') || p;
    const n2 = D.uiNode(xml2, 'sdy_native_random_next') || n;
    const restored = !!(p2 && n2 && p2.enabled && n2.enabled);
    await D.resetUi(ctx.ws);
    return { ok: locked && restored, reason: !locked ? 'native-not-locked' : (!restored ? 'native-not-restored' : ''),
        detail: { prev: p, next: n, afterPrev: p2, afterNext: n2 } };
}

module.exports = {
    id: 'follow',
    title: '跟读：我的录音/门/原生灰化',
    cases: [
        { id: 'my-read', title: '我的录音点行：第一声与源', run: caseMyRead },
        { id: 'gate', title: '开跟读门与关跟读恢复', run: caseGate },
        { id: 'native-gray', title: '原生随机页灰化（需进跟读）', run: caseNativeGray }
    ]
};
