/**
 * 测最近两刀：列表顶/底不强制居中；点列表还活着。
 * 封面缓存是 Java，壳不是 1.5.77 则记 skip。
 * 禁止挂进 deploy。
 */
'use strict';

const emu = require('./tenonrail-emu-cdp.cjs');

const WANT_STATIC = 1791136281;

async function measurePlaylist(ws) {
    return emu.evalIn(ws, `(async function(){
        var core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
        var st = core && core.getState && core.getState();
        var cur = st && st.track && st.track.id != null ? String(st.track.id) : '';
        if (!cur) {
            var card = document.querySelector('.home-work-card, .work-item[data-id], [data-work-id]');
            if (card) card.click();
            await new Promise(function(r){ setTimeout(r, 1600); });
            core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
            st = core && core.getState && core.getState();
            cur = st && st.track && st.track.id != null ? String(st.track.id) : '';
        }
        var btn = document.getElementById('mini-playlist') || document.getElementById('full-btn-open-playlist');
        if (!btn) return { ok: 0, reason: 'no-playlist-btn', cur: cur };
        btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        var t0 = Date.now();
        var sheet = null;
        while (Date.now() - t0 < 4000) {
            sheet = document.getElementById('mini-queue-sheet');
            if (sheet && sheet.classList.contains('is-open')) break;
            await new Promise(function(r){ setTimeout(r, 50); });
        }
        if (!sheet || !sheet.classList.contains('is-open')) {
            return { ok: 0, reason: 'sheet-closed', cur: cur, alive: 1, hasEdge: !!(window.SdyPlaylistEdgeScroll && SdyPlaylistEdgeScroll.center) };
        }
        await new Promise(function(r){ setTimeout(r, 700); });
        var tabEl = document.querySelector('#mini-queue-tabs .mini-queue-tab.is-active');
        var tab = tabEl ? String(tabEl.getAttribute('data-tab') || '') : '';
        var host = document.querySelector('.mini-queue-page[data-tab="' + tab + '"]')
            || document.querySelector('.mini-queue-list, .mini-queue-page');
        var li = cur && host ? host.querySelector('.mini-queue-item[data-id="' + cur.replace(/"/g, '') + '"]') : null;
        if (!li) {
            var names = ['genre', 'author', 'collection', 'book'];
            var ti;
            for (ti = 0; ti < names.length && !li; ti++) {
                var tbtn = document.querySelector('#mini-queue-tabs .mini-queue-tab[data-tab="' + names[ti] + '"]');
                if (!tbtn) continue;
                tbtn.click();
                await new Promise(function(r){ setTimeout(r, 900); });
                tabEl = document.querySelector('#mini-queue-tabs .mini-queue-tab.is-active');
                tab = tabEl ? String(tabEl.getAttribute('data-tab') || '') : names[ti];
                host = document.querySelector('.mini-queue-page[data-tab="' + tab + '"]')
                    || document.querySelector('.mini-queue-list, .mini-queue-page');
                li = cur && host ? host.querySelector('.mini-queue-item[data-id="' + cur.replace(/"/g, '') + '"]') : null;
            }
        }
        if (!li) return { ok: 0, reason: 'win-miss', cur: cur, tab: tab, alive: 1, hasEdge: !!(window.SdyPlaylistEdgeScroll && SdyPlaylistEdgeScroll.center) };
        var hostBox = host.getBoundingClientRect();
        var liBox = li.getBoundingClientRect();
        var midY = hostBox.top + hostBox.height / 2;
        var rowMid = liBox.top + liBox.height / 2;
        var off = Math.abs(rowMid - midY);
        var curV = (liBox.bottom > hostBox.top && liBox.top < hostBox.bottom) ? 1 : 0;
        var center = window.SdyPlaylistEdgeScroll && SdyPlaylistEdgeScroll.center;
        var hit = typeof center === 'function' ? center(host, cur) : null;
        var edge = hit && hit.edge ? 1 : 0;
        var centered = off <= Math.max(48, hostBox.height * 0.35);
        var pass = curV && (edge || centered);
        return {
            ok: pass ? 1 : 0,
            reason: pass ? (edge ? 'edge-inview' : 'mid-center') : (curV ? 'off-mid' : 'out-view'),
            cur: cur,
            tab: tab,
            curV: curV,
            edge: edge,
            off: Math.round(off),
            idx: [].indexOf.call(host.querySelectorAll('.mini-queue-item[data-id]'), li),
            n: host.querySelectorAll('.mini-queue-item[data-id]').length,
            alive: 1,
            hasEdge: typeof center === 'function' ? 1 : 0
        };
    })()`, true, 25000);
}

(async () => {
    const pid = emu.adbForward();
    console.log('PID', pid);
    var ws = await emu.connect();
    var boot = await emu.snap(ws);
    var st0 = await emu.otaStatus(ws).catch(function () { return {}; });
    var want = Math.max(WANT_STATIC, Number(st0 && st0.remote || 0));
    console.log('BOOT', JSON.stringify(boot), 'want', want, 'apkDlg', JSON.stringify(st0));
    if (Number(boot.ota || 0) < want || (st0 && st0.pending) || (st0 && st0.hasReload)) {
        try { await emu.ensureLogin(ws); } catch (eLog) { console.log('LOGIN', eLog && eLog.message); }
        try { await emu.tapOtaRefresh(ws); } catch (eTap) { console.log('OTA_TAP_ERR', eTap && eTap.message); }
        try {
            const waited = await emu.waitOta(ws, want);
            ws = waited.ws;
            boot = waited.boot;
            console.log('OTA_OK', JSON.stringify(boot), 'want', waited.wantRev);
        } catch (eWait) {
            console.log('OTA_WAIT_ERR', eWait && eWait.message);
            try { ws = await emu.reconnect(ws); } catch (eRc) { /* keep */ }
            boot = await emu.snap(ws);
        }
    }
    const apk = await emu.evalIn(ws, `(function(){
        var ua = String(navigator.userAgent || '');
        var m = /TenonRailApp\\/([0-9.]+)/.exec(ua);
        return { apk: m ? m[1] : '', ota: String(window.__TENONRAIL_OTA_REVISION__ || ''), href: String(location.href).slice(0, 160) };
    })()`);
    const dumpsys = String(require('child_process').spawnSync(
        emu.ADB, ['-s', emu.SERIAL, 'shell', 'dumpsys', 'package', 'com.tenonrail.app'], { encoding: 'utf8', timeout: 20000 }
    ).stdout || '');
    const vc = (dumpsys.match(/versionCode=(\d+)/) || [])[1] || '';
    const vn = (dumpsys.match(/versionName=([^\s]+)/) || [])[1] || '';
    console.log('VER', JSON.stringify(apk), 'shell', vc, vn);
    try { await emu.goTab(ws, 'home'); } catch (eTab) { /* ignore */ }
    await emu.sleep(600);
    const pl = await measurePlaylist(ws);
    console.log('PLAYLIST', JSON.stringify(pl));
    const pid2 = String(require('child_process').spawnSync(
        emu.ADB, ['-s', emu.SERIAL, 'shell', 'pidof', 'com.tenonrail.app'], { encoding: 'utf8' }
    ).stdout || '').trim();
    console.log('PID2', pid2, 'same', pid2 === String(pid));
    const coverSkip = !apk || apk.apk !== '1.5.77';
    console.log('COVER', JSON.stringify({ skip: coverSkip ? 1 : 0, reason: coverSkip ? 'apk-not-1.5.77-java-cache-not-on-shell' : 'need-native-page', apk: apk && apk.apk }));
    const otaOk = Number(boot.ota || 0) >= want;
    const edgeOn = !!(pl && pl.hasEdge);
    const ok = !!(pl && pl.ok && pid2 && String(pid2) === String(pid) && otaOk && edgeOn);
    console.log('VERDICT', JSON.stringify({
        ok: ok,
        ota: boot.ota,
        want: want,
        otaOk: otaOk ? 1 : 0,
        hasEdge: pl && pl.hasEdge,
        playlist: pl && pl.reason,
        cover: coverSkip ? 'skip' : 'untested-java'
    }));
    try { ws.close(); } catch (eC) { /* ignore */ }
    process.exit(ok ? 0 : 1);
})().catch((e) => {
    console.error('FAIL', e && e.message ? e.message : e);
    process.exit(1);
});
