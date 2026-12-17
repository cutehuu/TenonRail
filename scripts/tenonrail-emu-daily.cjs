#!/usr/bin/env node
/**
 * 今日自测：对上解压号后走 2026-10-04 全部人看见改动。
 * 禁止挂进 ota-only / deploy:fast。
 *
 *   node scripts/tenonrail-emu-daily.cjs
 *
 * 点播直取 / 为你推荐按下预取 / 第一下约 1 秒出声 / 发现榜、
 * `#mini-playlist` 打开不预拉邻页、本页没有则切体裁邻窗高亮居中、
 * 页签 `scrollLeft`、视口内点行不跳、开着列表换曲不白屏、
 * `data-action="random"` 出声、`#random-pick-close` 关自选不换队、
 * `#full-btn-next` 下一首秒切。零件：DirectFetch / BindTrack / CatalogIndex /
 * OpenPin / RowInView / SheetKeep / MiniTabScroll / MissWait / ForYouPress。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const emu = require('./tenonrail-emu-cdp.cjs');

const DUMP = path.join(__dirname, '..', '.tmp-emu-daily.json');
const FIRST_MS = 3000;
const CUT_MS = 1500;
const OPEN_MS = 3000;

function jsStateExpr() {
    return `(function(){
        var core = null;
        try { core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore(); } catch (eC) { core = null; }
        var st = core && core.getState && core.getState();
        var tr = st && st.track;
        return {
            trackId: tr && tr.id != null ? String(tr.id) : '',
            title: tr && tr.title ? String(tr.title).slice(0, 32) : '',
            playing: !!(st && st.playing),
            t: st && st.currentTime || 0
        };
    })()`;
}

function tapWorkExpr(sel, limit, waitMs) {
    var wait = waitMs || 0;
    return `(async function(){
        var sel = ${JSON.stringify(sel)};
        var tWait = Date.now();
        var el = document.querySelector(sel);
        while (!el && ${wait} > 0 && Date.now() - tWait < ${wait}) {
            await new Promise(function(r){ setTimeout(r, 200); });
            el = document.querySelector(sel);
        }
        if (!el) return { ok: false, reason: 'no-el', sel: sel };
        var want = el.getAttribute('data-work-id') || '';
        var t0 = Date.now();
        el.scrollIntoView({ block: 'center' });
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        var last = ${jsStateExpr()};
        while (Date.now() - t0 < ${limit}) {
            last = ${jsStateExpr()};
            var idOk = want ? String(last.trackId) === String(want) : !!last.trackId;
            var started = !!last.playing || (last.t > 0.05 && last.t < 80);
            if (idOk && started) return { ok: true, ms: Date.now() - t0, id: last.trackId, title: last.title };
            await new Promise(function(r){ setTimeout(r, 40); });
        }
        return { ok: false, reason: 'slow', ms: Date.now() - t0, id: last.trackId, want: want };
    })()`;
}

async function caseParts(ws) {
    return emu.evalIn(ws, `(function(){
        var ok = !!(window.SdyPlayDirectFetch && SdyPlayDirectFetch.admit
            && window.SdyPlayBindTrack && SdyPlayBindTrack.apply
            && window.SdyCatalogIndex && SdyCatalogIndex.primeCache
            && window.SdyMiniPlaylistWindow && SdyMiniPlaylistWindow._openPin
            && window.SdyPlaylistRowInView && SdyPlaylistRowInView.inView
            && window.SdyPlaylistSheetKeep && SdyPlaylistSheetKeep.shouldWipeSheet
            && window.SdyMiniTabScroll && SdyMiniTabScroll.intoView
            && window.SdyMissWait && SdyMissWait.has
            && window.SdyHomeForYouPress && SdyHomeForYouPress.press
            && window.SdyRandomPickApply && SdyRandomPickApply.run);
        return {
            ok: ok,
            direct: !!(window.SdyPlayDirectFetch && SdyPlayDirectFetch.admit),
            bind: !!(window.SdyPlayBindTrack && SdyPlayBindTrack.apply),
            catalog: !!(window.SdyCatalogIndex && SdyCatalogIndex.primeCache),
            openPin: !!(window.SdyMiniPlaylistWindow && SdyMiniPlaylistWindow._openPin),
            inView: !!(window.SdyPlaylistRowInView && SdyPlaylistRowInView.inView),
            sheetKeep: !!(window.SdyPlaylistSheetKeep && SdyPlaylistSheetKeep.shouldWipeSheet),
            tabScroll: !!(window.SdyMiniTabScroll && SdyMiniTabScroll.intoView),
            missWait: !!(window.SdyMissWait && SdyMissWait.has),
            foryou: !!(window.SdyHomeForYouPress && SdyHomeForYouPress.press),
            pickApply: !!(window.SdyRandomPickApply && SdyRandomPickApply.run)
        };
    })()`);
}

async function caseHomeTap(ws) {
    await emu.evalIn(ws, `(async function(){
        var t0 = Date.now();
        while (Date.now() - t0 < 8000) {
            if (document.querySelector('.bottom-nav-item[data-tab="home"]')) return true;
            await new Promise(function(r){ setTimeout(r, 200); });
        }
        return false;
    })()`, true, 10000);
    await emu.goTab(ws, 'home');
    await emu.closePlayer(ws);
    return emu.evalIn(ws, tapWorkExpr('#home-work-grid .home-work-item[data-work-id], .home-slide[data-kind="work"][data-work-id], .home-foryou-row[data-work-id], .home-work-item[data-work-id]', FIRST_MS, 8000), true, 16000);
}

async function caseForyouTap(ws) {
    await emu.goTab(ws, 'home');
    await emu.closePlayer(ws);
    return emu.evalIn(ws, tapWorkExpr('.home-foryou-row[data-work-id]', CUT_MS, 8000), true, 16000);
}

async function caseRankTap(ws) {
    await emu.goTab(ws, 'discover');
    return emu.evalIn(ws, `(async function(){
        var t0 = Date.now();
        var icon = null;
        while (Date.now() - t0 < 5000) {
            icon = document.querySelector('#discover-rank-pager .work-row-btn .work-play-icon');
            if (icon) break;
            await new Promise(function(r){ setTimeout(r, 200); });
        }
        if (!icon) return { ok: false, reason: 'no-rank' };
        var btn = icon.closest('.work-row-btn');
        var t1 = Date.now();
        btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        var last = ${jsStateExpr()};
        while (Date.now() - t1 < ${CUT_MS}) {
            last = ${jsStateExpr()};
            var started = !!last.playing || (last.t > 0.05 && last.t < 80);
            if (last.trackId && started) return { ok: true, ms: Date.now() - t1, id: last.trackId, title: last.title };
            await new Promise(function(r){ setTimeout(r, 40); });
        }
        return { ok: false, reason: 'slow', ms: Date.now() - t1, id: last.trackId };
    })()`, true, 10000);
}

async function casePlaylistOpen(ws) {
    return emu.evalIn(ws, `(async function(){
        await new Promise(function(r){ setTimeout(r, 800); });
        var btn = document.getElementById('mini-playlist');
        if (!btn) return { ok: false, reason: 'no-mini-playlist' };
        var t0 = Date.now();
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        var openMs = -1;
        while (Date.now() - t0 < ${OPEN_MS}) {
            var sheet = document.getElementById('mini-queue-sheet');
            if (sheet && sheet.classList.contains('is-open')) { openMs = Date.now() - t0; break; }
            await new Promise(function(r){ setTimeout(r, 40); });
        }
        if (openMs < 0) return { ok: false, reason: 'open-slow', ms: Date.now() - t0 };
        var last = ${jsStateExpr()};
        var cur = String(last.trackId || '');
        var active = null;
        var tab = '';
        var tabs = [];
        var wait = Date.now();
        var off = 9999;
        var centered = false;
        while (Date.now() - wait < 8000) {
            tabs = [].slice.call(document.querySelectorAll('#mini-queue-tabs .mini-queue-tab')).map(function(n){
                return String(n.getAttribute('data-tab') || '');
            });
            var on = document.querySelector('#mini-queue-tabs .mini-queue-tab.is-active');
            tab = on ? String(on.getAttribute('data-tab') || '') : '';
            var host = document.querySelector('.mini-queue-page[data-tab="' + tab + '"]')
                || document.querySelector('.mini-queue-page');
            active = host && cur ? host.querySelector('.mini-queue-item.is-active[data-id="' + cur.replace(/"/g, '') + '"]') : null;
            if (active && host) {
                var hostBox = host.getBoundingClientRect();
                var liBox = active.getBoundingClientRect();
                off = Math.abs((liBox.top + liBox.height / 2) - (hostBox.top + hostBox.height / 2));
                centered = off <= Math.max(48, hostBox.height * 0.35);
                if (centered) break;
            }
            await new Promise(function(r){ setTimeout(r, 80); });
        }
        if (!active) {
            var hasCat = tabs.indexOf('genre') >= 0 || tabs.indexOf('author') >= 0
                || tabs.indexOf('collection') >= 0 || tabs.indexOf('book') >= 0;
            return { ok: false, reason: hasCat ? 'open-pin' : 'win-miss', openMs: openMs, tab: tab, tabs: tabs, id: cur };
        }
        var fast = openMs < ${OPEN_MS};
        return {
            ok: !!(centered && fast),
            reason: !fast ? 'open-slow' : (centered ? 'ok' : 'not-centered'),
            openMs: openMs,
            tab: tab,
            tabs: tabs,
            id: cur,
            off: Math.round(off)
        };
    })()`, true, 20000);
}

async function casePlaylistTabScroll(ws) {
    return emu.evalIn(ws, `(async function(){
        var tabsEl = document.getElementById('mini-queue-tabs');
        var nodes = tabsEl ? [].slice.call(tabsEl.querySelectorAll('.mini-queue-tab')) : [];
        if (nodes.length < 2) return { ok: true, reason: 'skip-one-tab' };
        var last = nodes[nodes.length - 1];
        last.click();
        await new Promise(function(r){ setTimeout(r, 400); });
        var box = tabsEl.getBoundingClientRect();
        var onScreen = box.top >= 0 && box.bottom <= (window.innerHeight || 0) + 8;
        var src = String(window.SdyMiniTabScroll && SdyMiniTabScroll.intoView);
        var usesLeft = src.indexOf('scrollLeft') >= 0;
        return { ok: !!(onScreen && usesLeft), reason: !usesLeft ? 'no-scrollLeft' : (onScreen ? 'ok' : 'tabs-off'), top: Math.round(box.top) };
    })()`, true, 6000);
}

async function casePlaylistInView(ws) {
    return emu.evalIn(ws, `(async function(){
        var last = ${jsStateExpr()};
        var cur = String(last.trackId || '');
        var li = cur ? document.querySelector('.mini-queue-item.is-active[data-id="' + cur.replace(/"/g, '') + '"]') : null;
        var host = li && li.closest ? li.closest('.mini-queue-page') : null;
        if (!li || !host) return { ok: false, reason: 'no-active' };
        if (!(window.SdyPlaylistRowInView && SdyPlaylistRowInView.inView(host, cur))) {
            return { ok: false, reason: 'not-in-view' };
        }
        var before = host.scrollTop;
        li.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        await new Promise(function(r){ setTimeout(r, 360); });
        var after = host.scrollTop;
        var jump = Math.abs(after - before) > 4;
        return { ok: !jump, reason: jump ? 'jumped' : 'ok', before: before, after: after };
    })()`, true, 6000);
}

async function casePlaylistPick(ws) {
    return emu.evalIn(ws, `(async function(){
        var last = ${jsStateExpr()};
        var cur = String(last.trackId || '');
        var items = [].slice.call(document.querySelectorAll('.mini-queue-page .mini-queue-item[data-id]'));
        var other = items.find(function(n){ return String(n.getAttribute('data-id') || '') !== cur; });
        if (!other) return { ok: false, reason: 'no-other-row' };
        var want = String(other.getAttribute('data-id') || '');
        var t0 = Date.now();
        other.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        var next = last;
        while (Date.now() - t0 < ${CUT_MS}) {
            next = ${jsStateExpr()};
            var sheet = document.getElementById('mini-queue-sheet');
            var open = !!(sheet && sheet.classList.contains('is-open'));
            var empty = !!(sheet && sheet.querySelector('.mini-queue-empty') && !sheet.querySelector('.mini-queue-item'));
            if (String(next.trackId) === want && open && !empty && (!!next.playing || next.t > 0.05)) {
                return { ok: true, ms: Date.now() - t0, id: next.trackId, keep: 1 };
            }
            await new Promise(function(r){ setTimeout(r, 40); });
        }
        var sheet = document.getElementById('mini-queue-sheet');
        return {
            ok: false,
            reason: 'pick-miss',
            ms: Date.now() - t0,
            id: next.trackId,
            want: want,
            open: !!(sheet && sheet.classList.contains('is-open'))
        };
    })()`, true, 8000);
}

async function caseRandomOpen(ws) {
    await emu.closePlayer(ws);
    return emu.evalIn(ws, `(async function(){
        var btn = document.querySelector('.bottom-nav-item[data-action="random"]');
        if (!btn) return { ok: false, reason: 'no-random-tab' };
        var t0 = Date.now();
        btn.click();
        var last = ${jsStateExpr()};
        while (Date.now() - t0 < 4000) {
            last = ${jsStateExpr()};
            var started = !!last.playing || (last.t > 0.05 && last.t < 80);
            if (last.trackId && last.title && started) {
                return { ok: true, ms: Date.now() - t0, id: last.trackId, title: last.title };
            }
            await new Promise(function(r){ setTimeout(r, 40); });
        }
        return { ok: false, reason: 'random-slow', ms: Date.now() - t0, id: last.trackId };
    })()`, true, 10000);
}

async function caseRandomPickSame(ws) {
    return emu.evalIn(ws, `(async function(){
        var before = ${jsStateExpr()};
        var openBtn = document.getElementById('full-btn-random-pick');
        if (!openBtn || openBtn.hidden) return { ok: true, reason: 'skip-no-pick' };
        openBtn.click();
        await new Promise(function(r){ setTimeout(r, 500); });
        var closeBtn = document.getElementById('random-pick-close');
        if (!closeBtn) return { ok: true, reason: 'skip-no-close' };
        closeBtn.click();
        await new Promise(function(r){ setTimeout(r, 700); });
        var after = ${jsStateExpr()};
        var same = String(after.trackId) === String(before.trackId);
        return { ok: same, reason: same ? 'ok' : 'changed', before: before.trackId, after: after.trackId };
    })()`, true, 8000);
}

async function caseRandomNext(ws) {
    return emu.evalIn(ws, `(async function(){
        var before = ${jsStateExpr()};
        var btn = document.getElementById('full-btn-next');
        if (!btn) return { ok: false, reason: 'no-next' };
        var t0 = Date.now();
        btn.click();
        var last = before;
        while (Date.now() - t0 < ${CUT_MS}) {
            last = ${jsStateExpr()};
            var changed = last.trackId && String(last.trackId) !== String(before.trackId);
            var started = !!last.playing || (last.t > 0.05 && last.t < 80);
            if (changed && started && last.title) {
                return { ok: true, ms: Date.now() - t0, from: before.trackId, to: last.trackId, title: last.title };
            }
            await new Promise(function(r){ setTimeout(r, 40); });
        }
        return { ok: false, reason: 'next-stuck', ms: Date.now() - t0, from: before.trackId, to: last.trackId };
    })()`, true, 8000);
}

function row(name, hit) {
    const ok = !!(hit && hit.ok);
    console.log(ok ? 'OK' : 'FAIL', name, JSON.stringify(hit));
    return { name: name, ok: ok, hit: hit };
}

function persistFailExpr(name, hit) {
    const extra = Object.assign(
        { via: 'emu', case: String(name || '') },
        hit && typeof hit === 'object' ? hit : { reason: 'no-hit' }
    );
    extra.reason = extra.reason ? String(extra.reason) : 'fail';
    extra.ok = 0;
    const prefix = 'emu.daily';
    return `(function(){
        var extra = ${JSON.stringify(extra)};
        extra.via = 'emu';
        extra.case = ${JSON.stringify(String(name || ''))};
        if (!window.TenonRailCrashLog || typeof TenonRailCrashLog.accept !== 'function') {
            return { posted: 0, reason: 'no-api' };
        }
        TenonRailCrashLog.accept(${JSON.stringify('emu.daily.' + name)}, extra);
        if (typeof TenonRailCrashLog.flush === 'function') TenonRailCrashLog.flush();
        return { posted: 1, reason: extra.reason };
    })()`;
}

async function persistFail(ws, name, hit) {
    if (hit && hit.ok) return;
    try {
        const posted = await emu.evalIn(ws, persistFailExpr(name, hit));
        console.log('LOG', name, JSON.stringify(posted));
    } catch (eLog) {
        console.log('LOG-FAIL', name, eLog && eLog.message ? eLog.message : eLog);
    }
}

async function runCase(ws, name, fn) {
    let hit;
    try {
        hit = await fn(ws);
    } catch (eRun) {
        hit = { ok: false, reason: 'throw', err: String(eRun && eRun.message ? eRun.message : eRun).slice(0, 160) };
    }
    const r = row(name, hit);
    if (!r.ok) await persistFail(ws, name, hit);
    return r;
}

(async () => {
    emu.adbRestartApp();
    await emu.sleep(8000);
    emu.adbForward();
    var ws = await emu.connect();
    const ready = await emu.ensureReady(ws);
    ws = ready.ws;
    console.log('READY', JSON.stringify(ready.boot), 'want', ready.wantOta);

    const rows = [];
    rows.push(await runCase(ws, 'parts', caseParts));
    rows.push(await runCase(ws, 'home-tap', caseHomeTap));
    rows.push(await runCase(ws, 'foryou-tap', caseForyouTap));
    rows.push(await runCase(ws, 'rank-tap', caseRankTap));
    rows.push(await runCase(ws, 'playlist-open', casePlaylistOpen));
    rows.push(await runCase(ws, 'playlist-inview', casePlaylistInView));
    rows.push(await runCase(ws, 'playlist-tab-scroll', casePlaylistTabScroll));
    rows.push(await runCase(ws, 'playlist-pick', casePlaylistPick));
    rows.push(await runCase(ws, 'random-open', caseRandomOpen));
    rows.push(await runCase(ws, 'random-pick-same', caseRandomPickSame));
    rows.push(await runCase(ws, 'random-next', caseRandomNext));
    await emu.sleep(2200);

    const pass = rows.every((r) => r.ok);
    const report = {
        pass: pass,
        wantOta: ready.wantOta,
        boot: ready.boot,
        rows: rows,
    };
    fs.writeFileSync(DUMP, JSON.stringify(report, null, 2));
    console.log('VERDICT', JSON.stringify({
        pass: pass,
        ota: ready.boot.ota,
        want: ready.wantOta,
        fail: rows.filter((r) => !r.ok).map((r) => r.name),
    }));
    try { ws.close(); } catch (e2) { /* ignore */ }
    process.exit(pass ? 0 : 1);
})().catch((e) => {
    console.error('FAIL', e && e.message ? e.message : e);
    process.exit(1);
});
