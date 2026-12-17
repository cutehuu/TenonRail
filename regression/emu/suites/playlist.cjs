'use strict';
const D = require('../lib/device.cjs');
const M = require('../lib/measure.cjs');

async function readyTrack(ctx) {
    await D.resetUi(ctx.ws);
    await D.emu.goTab(ctx.ws, 'home');
    await D.sleep(2400);
    const s = await M.tapAndSound(ctx.ws, `document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]')[0]`, { limit: 30000 });
    await D.sleep(600);
    return s;
}

async function openSheet(ctx) {
    return D.emu.evalIn(ctx.ws, `(async function(){
        var already = document.getElementById('mini-queue-sheet');
        if (!(already && already.classList.contains('is-open'))) {
            var b = document.getElementById('full-btn-open-playlist') || document.getElementById('mini-playlist');
            if (b) b.click();
        }
        var t0 = Date.now();
        var sheet = null;
        while (Date.now() - t0 < 3500) {
            sheet = document.getElementById('mini-queue-sheet');
            if (sheet && sheet.classList.contains('is-open')) break;
            await new Promise(function (r) { setTimeout(r, 70); });
        }
        return { open: !!(sheet && sheet.classList.contains('is-open')) };
    })()`, true, 6000);
}

async function rowsExpr(extraWaitMs) {
    return `(async function(){
        var t0 = Date.now();
        var li = [];
        /* myread 页的行，data-id 是录音 take_id，作品 id 在 work_id 上——两个 id 空间。
           只取作品 id 空间的行：否则"另一首"可能选中一个 take_id，
           而 state.track.id 永远是作品 id，断言就永远不可能成立。 */
        var workRows = function () {
            return [].slice.call(document.querySelectorAll('.mini-queue-page .mini-queue-item[data-id], .mini-queue-list .mini-queue-item[data-id]'))
                .filter(function (n) {
                    var p = n.closest ? n.closest('.mini-queue-page') : null;
                    return !(p && p.getAttribute('data-tab') === 'myread');
                });
        };
        while (Date.now() - t0 < ${extraWaitMs}) {
            li = workRows();
            if (li.length) break;
            await new Promise(function (r) { setTimeout(r, 150); });
        }
        var on = document.querySelector('#mini-queue-tabs .mini-queue-tab.is-active');
        var tabs = [].slice.call(document.querySelectorAll('#mini-queue-tabs .mini-queue-tab')).map(function (n) { return String(n.getAttribute('data-tab') || ''); });
        return { rows: li.length, activeTab: on ? String(on.getAttribute('data-tab') || '') : '', tabs: tabs,
            ids: li.map(function (n) { return String(n.getAttribute('data-id') || ''); }) };
    })()`;
}

async function caseOpenPick(ctx) {
    const tr = await readyTrack(ctx);
    if (!tr.ok) return { ok: false, reason: 'no-track' };
    const opened = await openSheet(ctx);
    if (!opened.open) return { ok: false, reason: 'sheet-not-open' };
    let info = await D.emu.evalIn(ctx.ws, await rowsExpr(3000), true, 7000);
    let other = (info.ids || []).find(function (id) { return id !== String(tr.id); });
    if (!other) {
        await D.emu.evalIn(ctx.ws, `(async function(){
            var tb = document.querySelector('#mini-queue-tabs .mini-queue-tab[data-tab="genre"]');
            if (tb) tb.click();
            await new Promise(function (r) { setTimeout(r, 900); });
            return 1;
        })()`, true, 3000);
        info = await D.emu.evalIn(ctx.ws, await rowsExpr(3000), true, 7000);
        other = (info.ids || []).find(function (id) { return id !== String(tr.id); });
    }
    if (!other) return { ok: false, reason: 'no-other-row', detail: info };
    const picked = await D.emu.evalIn(ctx.ws, `(async function(){
        var all = [].slice.call(document.querySelectorAll('.mini-queue-item[data-id="' + ${JSON.stringify(other)} + '"]'));
        var el = all.filter(function (n) {
            var p = n.closest ? n.closest('.mini-queue-page') : null;
            return !(p && p.getAttribute('data-tab') === 'myread');
        })[0];
        if (!el) return { ok: false, reason: 'row-gone' };
        el.click();
        var t0 = Date.now();
        while (Date.now() - t0 < 4000) {
            var core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
            var st = core && core.getState && core.getState();
            var tr = st && st.track;
            if (tr && String(tr.id) === String(${JSON.stringify(other)}) && (st.playing || st.currentTime > 0.05)) return { ok: true, ms: Date.now() - t0 };
            await new Promise(function (r) { setTimeout(r, 70); });
        }
        return { ok: false, reason: 'pick-no-play' };
    })()`, true, 7000);
    await D.emu.evalIn(ctx.ws, `(function(){var o=document.getElementById('mini-queue-overlay');if(o)o.click();return 1})()`);
    return { ok: !!picked.ok, reason: picked.reason || '', nextMs: picked.ms,
        detail: { from: tr.id, to: other, tabs: info.tabs, activeTab: info.activeTab, queueTab: String((await D.state(ctx.ws)).src || '') } };
}

async function caseTabs(ctx) {
    const tr = await readyTrack(ctx);
    if (!tr.ok) return { ok: false, reason: 'no-track' };
    const opened = await openSheet(ctx);
    if (!opened.open) return { ok: false, reason: 'sheet-not-open' };
    const info = await D.emu.evalIn(ctx.ws, await rowsExpr(2500), true, 6000);
    const tabs = info.tabs || [];
    const need = ['history', 'favorite', 'myread', 'genre', 'author'];
    const missing = need.filter(function (k) { return tabs.indexOf(k) < 0; });
    await D.emu.evalIn(ctx.ws, `(function(){var o=document.getElementById('mini-queue-overlay');if(o)o.click();return 1})()`);
    return { ok: missing.length === 0, reason: missing.length ? 'missing-tabs:' + missing.join(',') : '', detail: info };
}

async function caseGenre(ctx) {
    const tr = await readyTrack(ctx);
    if (!tr.ok) return { ok: false, reason: 'no-track' };
    const q = await D.emu.evalIn(ctx.ws, `String(window.__tenonrailUserQueueTab || '')`);
    const opened = await openSheet(ctx);
    const info = opened.open ? await D.emu.evalIn(ctx.ws, await rowsExpr(2500), true, 6000) : { activeTab: '' };
    await D.emu.evalIn(ctx.ws, `(function(){var o=document.getElementById('mini-queue-overlay');if(o)o.click();return 1})()`);
    return { ok: !!q, reason: q ? '' : 'queue-tab-empty', detail: { queueTab: q, activeTab: info.activeTab, tabs: info.tabs || [] } };
}

module.exports = {
    id: 'playlist',
    title: '播放列表：打开/分类/选行/体裁',
    cases: [
        { id: 'open-pick', title: '打开列表并点另一首', run: caseOpenPick },
        { id: 'tabs', title: '五类页签在位', run: caseTabs },
        { id: 'genre', title: '点播后体裁队列激活', run: caseGenre }
    ]
};
