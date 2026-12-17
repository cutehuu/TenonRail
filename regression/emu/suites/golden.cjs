'use strict';
const D = require('../lib/device.cjs');
const M = require('../lib/measure.cjs');

async function sessionOk(ctx) {
    const r = await D.emu.evalIn(ctx.ws, `(function(){
        var u = (window.TENONRAIL_BOOTSTRAP && TENONRAIL_BOOTSTRAP.user) || {};
        return { user: String(u.username || ''), logged: !!u.logged_in };
    })()`);
    const logged = !!(r && r.logged);
    const same = !!(r && r.user === ctx.args.owner);
    return {
        ok: logged && same,
        reason: !logged ? 'not-logged' : (same ? '' : 'wrong-user'),
        detail: r || {}
    };
}

async function preheat(ctx, n) {
    let w = 0;
    while (w < n) {
        await D.emu.evalIn(ctx.ws, `(function(){
            var x = document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]')[${w}];
            if (!x) return { id: '' };
            x.scrollIntoView({ block: 'center' });
            x.click();
            return { id: x.getAttribute('data-work-id') || '' };
        })()`, false, 30000);
        await D.sleep(1200);
        w += 1;
    }
}

async function runChain(ctx, tier) {
    const sess = await sessionOk(ctx);
    if (!sess.ok) return { ok: false, reason: sess.reason, tier: tier, step: 'login', detail: sess.detail };
    await D.emu.goTab(ctx.ws, 'home');
    await D.sleep(800);
    if (tier === 'warm') await preheat(ctx, 2);
    /* 点「非当前曲」（以 core 当前曲为准）：冷/暖都必须产生新一次加载，否则 mark 与出声读数会复用上一次 */
    const pickExpr = `(function(){
        var c = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
        var st = c && c.getState && c.getState();
        var curId = st && st.track && st.track.id != null ? String(st.track.id) : '';
        var all = [].slice.call(document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]'));
        var pick = null;
        for (var i = 0; i < all.length; i++) {
            if (String(all[i].getAttribute('data-work-id') || '') !== curId) { pick = all[i]; break; }
        }
        if (!pick) pick = all[1] || all[0] || null;
        return pick;
    })()`;
    const sound = await M.tapAndSound(ctx.ws, pickExpr, { limit: 30000, domClick: true });
    const soundCard = { ms: sound.ms, engineMs: sound.engineMs, freezeMs: sound.freezeMs, markFresh: sound.markFresh, markToken: sound.markToken, markTrackId: sound.markTrackId, native: sound.mark ? sound.mark.native : -1, mark: sound.mark };
    if (!sound.ok) return { ok: false, reason: sound.reason || 'no-sound', tier: tier, step: 'sound', detail: sound };
    if (tier === 'warm' && Number(sound.engineMs) > M.FAST.soundMs) {
        return { ok: false, reason: 'warm-over-fast', tier: tier, step: 'sound', detail: sound };
    }
    if (!sound.markFresh) {
        return { ok: false, reason: 'mark-stale', tier: tier, step: 'sound', detail: sound };
    }
    const exp = await M.expandMini(ctx.ws);
    if (exp && exp.ws) ctx.ws = exp.ws;
    const from = String(sound.id || '');
    const q = await D.emu.evalIn(ctx.ws, `(function(){
        var core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
        return { n: core && core.queue && core.queue.length != null ? Number(core.queue.length) : -1 };
    })()`, false, 5000);
    if (!q || Number(q.n) <= 0) {
        return { ok: false, reason: 'no-queue', tier: tier, step: 'cut', detail: { from: from, qlen: q && q.n } };
    }
    const limit = tier === 'warm' ? M.FAST.soundMs : M.OK.nextMs;
    let nx = null;
    let cutOk = false;
    for (let attempt = 0; attempt < 2 && !cutOk; attempt++) {
        const dump = await D.pauseForDump();
        if (!dump.ok) return { ok: false, reason: dump.reason || 'dump-idle', tier: tier, step: 'cut', detail: { from: from } };
        const next = dump.node || D.uiNode(dump.xml, 'sdy_native_player_next') || D.uiNode(dump.xml, 'sdy_native_random_next');
        if (!next) return { ok: false, reason: 'no-next', tier: tier, step: 'cut', detail: { from: from } };
        D.uiTap(next);
        await D.resumePlay(ctx.ws);
        nx = await D.waitState(ctx.ws, 'last.id && String(last.id) !== String(' + JSON.stringify(from) + ')', limit);
        if (nx.ok && nx.st && String(nx.st.id) !== from) { cutOk = true; break; }
        await D.sleep(600);
    }
    if (!cutOk) {
        return { ok: false, reason: nx && nx.ok ? 'cut-same-id' : 'cut-tap-miss', tier: tier, step: 'cut', detail: { from: from, nx: nx } };
    }
    const srtBudget = tier === 'warm' ? M.OK.srtMs.warm : M.OK.srtMs.cold;
    const srt = await M.waitSrtReady(ctx.ws, Date.now(), srtBudget);
    if (!srt.ok) return { ok: false, reason: 'srt-timeout', tier: tier, step: 'srt', detail: { from: from, to: String(nx.st.id), srtMs: srt.ms, cueN: srt.cueN } };
    const lyricLimit = M.OK.lyricMs;
    const lyric = await M.waitLyric(ctx.ws, Date.now(), lyricLimit, '');
    if (!lyric.ok || !lyric.text) return { ok: false, reason: 'lyric-empty', tier: tier, step: 'lyric', detail: lyric };
    return {
        ok: true,
        reason: '',
        tier: tier,
        step: 'lyric',
        detail: { from: from, to: String(nx.st.id), soundMs: sound.ms, lyricMs: lyric.ms, srtMs: srt.ms, cueN: srt.cueN, sound: soundCard }
    };
}

module.exports = {
    id: 'golden',
    title: '金路径：登录、点格、出声、下一首、字幕',
    cases: [
        { id: 'cold', title: '冷档五步', run: function (ctx) { return runChain(ctx, 'cold'); } },
        { id: 'warm', title: '暖档五步', run: function (ctx) { return runChain(ctx, 'warm'); } }
    ]
};
