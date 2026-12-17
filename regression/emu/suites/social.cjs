'use strict';
const D = require('../lib/device.cjs');
const M = require('../lib/measure.cjs');
const O = require('../lib/oracle.cjs');

async function caseSearch(ctx) {
    const r = await D.emu.evalIn(ctx.ws, `(async function(){
        if (!window.SdyContentApp || typeof SdyContentApp.openSearchPage !== 'function') return { ok: false, reason: 'no-open-search' };
        SdyContentApp.openSearchPage('李白');
        var t0 = Date.now();
        var n = 0;
        while (Date.now() - t0 < 8000) {
            n = document.querySelectorAll('#panel-search .search-hit-card').length;
            if (n) break;
            await new Promise(function (r) { setTimeout(r, 200); });
        }
        if (!n) return { ok: false, reason: 'no-hits' };
        var hit = document.querySelector('#panel-search .search-hit-card');
        hit.click();
        var t1 = Date.now();
        while (Date.now() - t1 < 5000) {
            var core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
            var st = core && core.getState && core.getState();
            var tr = st && st.track;
            if (tr && (st.playing || st.currentTime > 0.05)) return { ok: true, hits: n, ms: Date.now() - t1, id: String(tr.id || ''), title: String(tr.title || '').slice(0, 40) };
            await new Promise(function (r) { setTimeout(r, 100); });
        }
        return { ok: false, reason: 'hit-no-play', hits: n };
    })()`, true, 18000);
    if (r.ok) {
        const sub = await M.subtitle(ctx.ws);
        r.match = await O.match(r.id, sub.title || r.title, sub.text || '');
        if (r.match && r.match.checked && (r.match.titleOk === false || r.match.textOk === false)) r.ok = false;
    }
    await D.emu.evalIn(ctx.ws, `(function(){try{SdyContentApp.goHome()}catch(e){};return 1})()`);
    return { ok: !!r.ok, reason: r.reason || (r.match && r.match.checked && (r.match.titleOk === false || r.match.textOk === false) ? 'search-match' : ''),
        soundMs: r.ms, detail: r };
}

async function caseMoments(ctx) {
    await D.emu.goTab(ctx.ws, 'moments');
    const r = await D.emu.evalIn(ctx.ws, `(async function(){
        var t0 = Date.now();
        var n = 0, busy = false;
        while (Date.now() - t0 < 13000) {
            n = document.querySelectorAll('.moment-item, .user-moment-item, #momentsList [data-id]').length;
            var spin = document.getElementById('loadingMore');
            busy = !!(spin && spin.style.display !== 'none');
            if (!busy && (n > 0 || Date.now() - t0 > 1500)) break;
            await new Promise(function (r) { setTimeout(r, 200); });
        }
        return { n: n, ms: Date.now() - t0, spinnerOn: busy };
    })()`, true, 16000);
    await D.emu.goTab(ctx.ws, 'home');
    return { ok: !r.spinnerOn, reason: r.spinnerOn ? 'spinner-stuck' : '', detail: r };
}

async function caseDiscover(ctx) {
    await D.emu.goTab(ctx.ws, 'discover');
    await D.sleep(1200);
    const n = await D.emu.evalIn(ctx.ws, `document.querySelectorAll('#panel-discover [data-work-id], #panel-discover .work-row, #discover-rank-pager .work-row-btn').length`);
    await D.emu.goTab(ctx.ws, 'home');
    return { ok: n > 0, reason: n > 0 ? '' : 'no-rows', detail: { n: n } };
}

async function caseProfile(ctx) {
    await D.emu.goTab(ctx.ws, 'profile');
    await D.sleep(600);
    const r = await D.emu.evalIn(ctx.ws, `(function(){
        var n = document.getElementById('profile-name');
        var u = document.getElementById('profile-user');
        return { name: n ? String(n.textContent || '').trim() : '', user: !!(u && !u.hidden),
            edit: !!document.getElementById('profile-name-edit') };
    })()`);
    return { ok: r.name.indexOf('诵读客') >= 0 && r.user, reason: r.name.indexOf('诵读客') >= 0 ? '' : 'wrong-name', detail: r };
}

async function caseOverlay(ctx, btn, overlay, list) {
    const r = await D.emu.evalIn(ctx.ws, `(async function(){
        var b = document.getElementById(${JSON.stringify(btn)});
        if (!b) return { ok: false, reason: 'no-btn' };
        b.click();
        var t0 = Date.now();
        var l = null;
        while (Date.now() - t0 < 5000) {
            var ov = document.getElementById(${JSON.stringify(overlay)});
            l = document.getElementById(${JSON.stringify(list)});
            if (ov && !ov.hidden && l) break;
            await new Promise(function (r) { setTimeout(r, 120); });
        }
        var n = l ? l.querySelectorAll('[data-id], .work-row-btn').length : 0;
        var close = document.getElementById(${JSON.stringify(list.replace('-list', '-close'))});
        if (close) close.click();
        return { ok: !!l, n: n };
    })()`, true, 9000);
    return { ok: !!r.ok, reason: r.ok ? '' : 'no-overlay', detail: r };
}

async function caseHistory(ctx) { await D.emu.goTab(ctx.ws, 'profile'); return caseOverlay(ctx, 'btn-profile-history', 'profile-history-overlay', 'profile-history-list'); }
async function caseFavorites(ctx) { await D.emu.goTab(ctx.ws, 'profile'); return caseOverlay(ctx, 'btn-profile-favorites', 'profile-favorites-overlay', 'profile-favorites-list'); }

async function caseVip(ctx) {
    await D.emu.goTab(ctx.ws, 'profile');
    await D.sleep(500);
    const r = await D.emu.evalIn(ctx.ws, `(async function(){
        var b = document.getElementById('btn-profile-vip');
        if (!b) return { ok: false, reason: 'no-btn' };
        b.click();
        var t0 = Date.now();
        var pack = null, note = null, staff = null;
        while (Date.now() - t0 < 7000) {
            pack = document.getElementById('tenonrail-vip-packages');
            note = document.getElementById('tenonrail-vip-note');
            staff = document.getElementById('tenonrail-vip-staff');
            var n = pack ? pack.children.length : 0;
            var nt = note && !note.hidden ? String(note.textContent || '').trim() : '';
            var st = staff && !staff.hidden ? String(staff.textContent || '').trim() : '';
            if (n || nt || st) break;
            await new Promise(function (r) { setTimeout(r, 200); });
        }
        var close = document.getElementById('profile-vip-close');
        if (close) close.click();
        return { packs: pack ? pack.children.length : 0,
            note: note && !note.hidden ? String(note.textContent || '').trim() : '',
            staff: staff && !staff.hidden ? String(staff.textContent || '').trim() : '' };
    })()`, true, 10000);
    return { ok: r.packs > 0 || !!r.note || !!r.staff, reason: (r.packs || r.note || r.staff) ? '' : 'vip-empty', detail: r };
}

async function caseSettings(ctx) {
    await D.emu.goTab(ctx.ws, 'profile');
    await D.sleep(500);
    const r = await D.emu.evalIn(ctx.ws, `(async function(){
        var b = document.getElementById('btn-profile-settings');
        if (!b) return { ok: false, reason: 'no-btn' };
        b.click();
        var t0 = Date.now();
        var ov = null;
        while (Date.now() - t0 < 4000) {
            ov = document.getElementById('profile-settings-overlay');
            if (ov && !ov.hidden) break;
            await new Promise(function (r) { setTimeout(r, 100); });
        }
        var has = !!document.getElementById('btn-check-update');
        var close = document.getElementById('profile-settings-close');
        if (close) close.click();
        return { ok: !!(ov && !ov.hidden && has), hasCheck: has };
    })()`, true, 7000);
    return { ok: !!r.ok, reason: r.ok ? '' : 'settings-miss', detail: r };
}

async function caseTheme(ctx) {
    await D.emu.goTab(ctx.ws, 'home');
    const r = await D.emu.evalIn(ctx.ws, `(async function(){
        var b = document.getElementById('theme-toggle');
        if (!b) return { ok: false, reason: 'no-btn' };
        function sig(){ return [document.documentElement.className, document.body.className,
            document.documentElement.getAttribute('data-theme') || '', document.body.getAttribute('data-theme') || ''].join('|'); }
        var a = sig(); b.click(); await new Promise(function (r) { setTimeout(r, 500); }); var c = sig();
        b.click(); await new Promise(function (r) { setTimeout(r, 400); });
        return { ok: a !== c };
    })()`, true, 6000);
    return { ok: !!r.ok, reason: r.ok ? '' : 'theme-no-change' };
}

async function caseTabScroll(ctx) {
    await D.resetUi(ctx.ws);
    const r = await D.emu.evalIn(ctx.ws, `(async function(){
        var api = window.SdyScrollHoldIo;
        if (!api) return { ok: false, reason: 'no-scroll-io' };
        function setY(y){ var rows = api.pickRoots(); rows.forEach(function (r) { api.writeY(r, y); }); return Math.max.apply(null, rows.map(function (r) { return api.readY(r); })); }
        function getY(){ var rows = api.pickRoots(); return Math.max.apply(null, rows.map(function (r) { return api.readY(r); })); }
        function nav(t){ var b = document.querySelector('.bottom-nav-item[data-tab="' + t + '"]'); if (b) b.click(); }
        nav('profile'); await new Promise(function (r) { setTimeout(r, 900); }); var p0 = setY(640);
        await new Promise(function (r) { setTimeout(r, 200); });
        nav('moments'); await new Promise(function (r) { setTimeout(r, 900); });
        nav('profile'); await new Promise(function (r) { setTimeout(r, 900); }); var p1 = getY();
        nav('moments'); await new Promise(function (r) { setTimeout(r, 900); }); var m0 = setY(180);
        await new Promise(function (r) { setTimeout(r, 200); });
        nav('home'); await new Promise(function (r) { setTimeout(r, 700); });
        nav('moments'); await new Promise(function (r) { setTimeout(r, 900); }); var m1 = getY();
        var pOk = p0 <= 8 ? null : Math.abs(p1 - p0) <= 12;
        var mOk = m0 <= 8 ? null : Math.abs(m1 - m0) <= 12;
        return { ok: pOk !== false && mOk !== false, p0: p0, p1: p1, m0: m0, m1: m1 };
    })()`, true, 16000);
    await D.emu.goTab(ctx.ws, 'home');
    return { ok: !!r.ok, reason: r.ok ? '' : 'scroll-not-restored', detail: r };
}

module.exports = {
    id: 'social',
    title: '日常：搜索/动态/发现/我的/会员/设置',
    cases: [
        { id: 'search', title: '搜索李白并点第一条', run: caseSearch },
        { id: 'moments', title: '动态列表收转圈', run: caseMoments },
        { id: 'discover', title: '发现列表有行', run: caseDiscover },
        { id: 'profile', title: '我的页是诵读客', run: caseProfile },
        { id: 'history', title: '历史浮层', run: caseHistory },
        { id: 'favorites', title: '收藏浮层', run: caseFavorites },
        { id: 'vip', title: '会员页套餐/站长提示', run: caseVip },
        { id: 'settings', title: '设置与检查更新', run: caseSettings },
        { id: 'theme', title: '夜间切换', run: caseTheme },
        { id: 'tab-scroll', title: '切页回位/动态回位', run: caseTabScroll }
    ]
};
