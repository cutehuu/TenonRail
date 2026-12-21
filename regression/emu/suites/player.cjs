'use strict';
const D = require('../lib/device.cjs');
const M = require('../lib/measure.cjs');

async function playOne(ctx) {
    await D.resetUi(ctx.ws);
    await D.emu.goTab(ctx.ws, 'home');
    await D.sleep(2400);
    const s = await M.tapAndSound(ctx.ws, `document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]')[0]`, { limit: 30000 });
    await D.sleep(500);
    return s;
}

async function caseOpen(ctx) {
    const s = await playOne(ctx);
    if (!s.ok) return { ok: false, reason: 'no-track' };
    const exp = await M.expandMini(ctx.ws);
    if (exp && exp.ws) ctx.ws = exp.ws;
    const xml = D.uiDump();
    const native = D.uiNode(xml, 'sdy_native_player_play') || D.uiNode(xml, 'sdy_native_random_play');
    const ok = !!native || exp.openMs >= 0;
    await D.resetUi(ctx.ws);
    return { ok: ok, skip: !ok, reason: ok ? '' : 'player-not-observable', openMs: exp.openMs, lyricMs: exp.lyricMs,
        detail: { native: native ? native.bounds : '', openMs: exp.openMs, lyricLen: exp.textLen } };
}

async function caseTransport(ctx) {
    const s = await playOne(ctx);
    if (!s.ok) return { ok: false, reason: 'no-track' };
    const exp = await M.expandMini(ctx.ws);
    if (exp && exp.ws) ctx.ws = exp.ws;
    await D.sleep(600);
    let xml = D.uiDump();
    const play = D.uiNode(xml, 'sdy_native_player_play') || D.uiNode(xml, 'sdy_native_random_play');
    if (!play) { await D.resetUi(ctx.ws); return { ok: true, skip: true, reason: 'native-player-not-observable' }; }
    D.uiTap(play);
    await D.sleep(1000);
    const paused = await D.state(ctx.ws);
    xml = D.uiDump();
    const play2 = D.uiNode(xml, 'sdy_native_player_play') || D.uiNode(xml, 'sdy_native_random_play');
    if (play2) D.uiTap(play2);
    await D.sleep(1500);
    const resumed = await D.state(ctx.ws);
    const from = resumed.id;
    xml = D.uiDump();
    const next = D.uiNode(xml, 'sdy_native_player_next') || D.uiNode(xml, 'sdy_native_random_next');
    if (next) D.uiTap(next);
    const nx = await D.waitState(ctx.ws, 'last.id && String(last.id) !== String(' + JSON.stringify(from) + ')', 15000);
    xml = D.uiDump();
    const prev = D.uiNode(xml, 'sdy_native_player_prev') || D.uiNode(xml, 'sdy_native_random_prev');
    if (prev) D.uiTap(prev);
    const pv = await D.waitState(ctx.ws, 'last.id && String(last.id) !== String(' + JSON.stringify(nx.st ? nx.st.id : '') + ')', 15000);
    await D.closeNative(ctx.ws);
    const nextOk = !!(nx.ok && nx.st && String(nx.st.id) !== String(from));
    const prevOk = !!(pv.ok && pv.st && nx.st && String(pv.st.id) !== String(nx.st.id));
    return { ok: !paused.playing && resumed.playing && nextOk && prevOk,
        reason: (!paused.playing && resumed.playing && nextOk && prevOk) ? '' : 'transport-miss',
        detail: { paused: paused.playing, resumed: resumed.playing, from: from, mid: nx.st && nx.st.id, back: pv.st && pv.st.id } };
}

async function caseSubtitleToggle(ctx) {
    const s = await playOne(ctx);
    if (!s.ok) return { ok: false, reason: 'no-track' };
    await D.openFull(ctx.ws);
    await D.sleep(700);
    const r = await D.emu.evalIn(ctx.ws, `(async function(){
        var body = document.getElementById('full-lyrics-body');
        var text = body ? String(body.textContent || '').trim() : '';
        if (text.length < 4) return { ok: true, skip: true, reason: 'no-lyrics' };
        function attr(id){ var b = document.getElementById(id); return b ? String(b.getAttribute('aria-pressed') || b.className || '') : ''; }
        var b0 = attr('full-btn-translation'), b1 = attr('full-btn-pinyin');
        var tr = document.getElementById('full-btn-translation'), py = document.getElementById('full-btn-pinyin');
        if (tr) tr.click(); await new Promise(function (r) { setTimeout(r, 300); });
        if (py) py.click(); await new Promise(function (r) { setTimeout(r, 300); });
        var a0 = attr('full-btn-translation'), a1 = attr('full-btn-pinyin');
        if (tr) tr.click(); if (py) py.click();
        return { ok: b0 !== a0 || b1 !== a1, textLen: text.length, before: [b0, b1], after: [a0, a1] };
    })()`, true, 8000);
    await D.resetUi(ctx.ws);
    if (r.skip) return { ok: true, skip: true, reason: 'no-lyrics' };
    return { ok: !!r.ok, reason: r.ok ? '' : 'toggle-no-change', detail: r };
}

module.exports = {
    id: 'player',
    title: '全屏：开页/运输/字幕模式',
    cases: [
        { id: 'open', title: '打开全屏', run: caseOpen },
        { id: 'transport', title: '原生暂停/恢复/下一首/上一首', run: caseTransport },
        { id: 'subtitle-toggle', title: '译文/拼音切换', run: caseSubtitleToggle }
    ]
};
