#!/usr/bin/env node
/**
 * 模拟器目标闸：首页连点 50 首秒出声；首页/为你推荐/排行榜任意一首秒出声；
 * 点完再点迷你条标题，瞬间开页、瞬间出字幕。不过就查日志并退出 1。
 *
 *   node scripts/tenonrail-emu-instant-play.cjs
 *   node scripts/tenonrail-emu-instant-play.cjs --n=50
 */
'use strict';

const http = require('http');
const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const { resolveRegressionAccounts } = require('../regression/lib/login-http.cjs');

const ADB = process.env.ANDROID_HOME
    ? path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb.exe')
    : 'G:\\Android\\Sdk\\platform-tools\\adb.exe';
const SOUND_MS = 500;
const OPEN_MS = 400;
const LYRIC_MS = 500;
const DUMP = path.join(__dirname, '..', '.tmp-emu-instant-play.json');

function argN() {
    const a = process.argv.find((x) => x.indexOf('--n=') === 0);
    const n = a ? parseInt(a.slice(4), 10) : 50;
    return n > 0 ? n : 50;
}

function jsonGet(p) {
    return new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: 9223, path: p }, (res) => {
            let b = '';
            res.on('data', (c) => { b += c; });
            res.on('end', () => {
                try { resolve(JSON.parse(b)); } catch (e) { reject(e); }
            });
        }).on('error', reject);
    });
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

function evalIn(ws, expr, awaitPromise, timeoutMs) {
    const id = Math.floor(Math.random() * 1e9);
    return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('cdp-timeout')), timeoutMs || 25000);
        const onMsg = (ev) => {
            let msg;
            try { msg = JSON.parse(ev.data); } catch (e) { return; }
            if (msg.id !== id) return;
            clearTimeout(t);
            ws.removeEventListener('message', onMsg);
            if (msg.error) reject(new Error(JSON.stringify(msg.error)));
            else resolve(msg.result && msg.result.result ? msg.result.result.value : msg.result);
        };
        ws.addEventListener('message', onMsg);
        ws.send(JSON.stringify({
            id,
            method: 'Runtime.evaluate',
            params: { expression: expr, returnByValue: true, awaitPromise: !!awaitPromise },
        }));
    });
}

function adbRestartApp() {
    spawnSync(ADB, ['-s', 'emulator-5554', 'shell', 'am', 'force-stop', 'com.tenonrail.app'], {
        encoding: 'utf8',
    });
    spawnSync(ADB, ['-s', 'emulator-5554', 'shell', 'am', 'start', '-n', 'com.tenonrail.app/.MainActivity'], {
        encoding: 'utf8',
    });
}

function adbForward() {
    const devices = spawnSync(ADB, ['devices'], { encoding: 'utf8' });
    if (!/emulator-\d+\s+device/.test(devices.stdout || '')) {
        throw new Error('no-emulator');
    }
    const pid = spawnSync(ADB, ['-s', 'emulator-5554', 'shell', 'pidof', 'com.tenonrail.app'], {
        encoding: 'utf8',
    }).stdout.trim();
    if (!pid) throw new Error('app-not-running');
    spawnSync(ADB, ['-s', 'emulator-5554', 'forward', 'tcp:9223', 'localabstract:webview_devtools_remote_' + pid], {
        encoding: 'utf8',
    });
    return pid;
}

async function connect() {
    const list = await jsonGet('/json/list');
    const page = (list || []).find((x) => x.type === 'page') || list[0];
    if (!page) throw new Error('no-page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
        ws.addEventListener('open', res);
        ws.addEventListener('error', rej);
    });
    return ws;
}

async function reconnect(prev) {
    try { if (prev) prev.close(); } catch (e) { /* ignore */ }
    await sleep(2000);
    let i;
    for (i = 0; i < 10; i++) {
        try { return await connect(); } catch (e2) { await sleep(1200); }
    }
    throw new Error('reconnect-fail');
}

async function snap(ws) {
    return evalIn(ws, `(function(){
        var u = (window.TENONRAIL_BOOTSTRAP && TENONRAIL_BOOTSTRAP.user) || {};
        return {
            user: u.username || '',
            logged: !!u.logged_in,
            level: String(u.user_level || u.level || ''),
            hasD: !!(window.SdyPlayDirectFetch && SdyPlayDirectFetch.admit),
            href: String(location.href).slice(0, 100),
            ota: String(window.__TENONRAIL_OTA_REVISION__ || (window.localStorage && localStorage.getItem('tenonrail_ota_revision_v1')) || '')
        };
    })()`);
}

async function loginOwner(ws) {
    const accounts = resolveRegressionAccounts();
    const acc = accounts.find((a) => a.label === 'secondary') || accounts[1] || accounts[0];
    if (!acc) throw new Error('no-owner-account');
    const userLit = JSON.stringify(acc.username);
    const passLit = JSON.stringify(acc.password);
    return evalIn(ws, `(async function(){
        if (window.TenonRailLoginModal && TenonRailLoginModal.show) TenonRailLoginModal.show();
        var u = document.getElementById('loginUsername');
        var p = document.getElementById('loginPassword');
        if (!u || !p) return { ok: false, reason: 'no-fields' };
        u.value = ${userLit};
        p.value = ${passLit};
        var agree = document.getElementById('loginAgreeCheck');
        if (agree) { agree.checked = true; agree.dispatchEvent(new Event('change', { bubbles: true })); }
        if (window.TenonRailLoginModal && TenonRailLoginModal.handleLogin) {
            await TenonRailLoginModal.handleLogin();
        }
        await new Promise(function(r){ setTimeout(r, 1400); });
        var user = (window.TENONRAIL_BOOTSTRAP && TENONRAIL_BOOTSTRAP.user) || {};
        var err = document.getElementById('loginError');
        return { ok: !!user.logged_in, user: user.username || '', level: String(user.user_level || ''), err: err ? String(err.textContent || '') : '' };
    })()`, true, 40000);
}

async function ensureReady(ws) {
    let boot = await snap(ws);
    const accounts = resolveRegressionAccounts();
    const acc = accounts.find((a) => a.label === 'secondary') || accounts[1] || accounts[0];
    if (boot.logged && acc && boot.user !== acc.username) {
        await evalIn(ws, `(async function(){
            if (window.TenonRailNativeApp && TenonRailNativeApp.logout) await TenonRailNativeApp.logout();
            return true;
        })()`, true);
        await sleep(800);
        boot = await snap(ws);
    }
    if (!boot.logged || (acc && boot.user !== acc.username)) {
        const login = await loginOwner(ws);
        if (!login || !login.ok) throw new Error('login-fail');
        ws = await reconnect(ws);
        boot = await snap(ws);
    }
    var pendingHot = await evalIn(ws, `(function(){
        var A = window.TenonRailNativeApp || {};
        return !!(A.hasPendingOtaReload && A.hasPendingOtaReload());
    })()`);
    var needOta = !boot.hasD || Number(boot.ota || 0) < 1791086776 || !!pendingHot;
    console.log('BOOT', JSON.stringify(boot), 'needOta', needOta);
    if (needOta) {
        const otaSt = await evalIn(ws, `(function(){
            var A = window.TenonRailNativeApp || {};
            return {
                checking: !!(A.isOtaHotChecking && A.isOtaHotChecking()),
                pending: !!(A.hasPendingOtaReload && A.hasPendingOtaReload()),
                prog: A.getOtaDownloadProgress ? A.getOtaDownloadProgress() : null
            };
        })()`);
        console.log('OTA_ST', JSON.stringify(otaSt));
        await evalIn(ws, `(function(){
            if (window.TenonRailNativeApp && TenonRailNativeApp.checkOtaHotUpdate) {
                TenonRailNativeApp.checkOtaHotUpdate({ force: true, reloadAfter: true, from: 'settings-tap' });
            }
            return true;
        })()`);
        let i;
        for (i = 0; i < 40; i++) {
            await sleep(4000);
            try { boot = await snap(ws); } catch (e) {
                ws = await reconnect(null);
                boot = await snap(ws);
            }
            if (i % 5 === 4) console.log('OTA_WAIT', i + 1, JSON.stringify(boot));
            if (boot.hasD && Number(boot.ota || 0) >= 1791086776 && /tenonrail-ota\/current/.test(String(boot.href || ''))) break;
            if (i === 0 || i === 3 || i === 10) {
                await evalIn(ws, `(function(){
                    var A = window.TenonRailNativeApp || {};
                    if (A.checkOtaHotUpdate) A.checkOtaHotUpdate({ force: true, reloadAfter: true, from: 'settings-tap' });
                    if (A.hasPendingOtaReload && A.hasPendingOtaReload() && A.reloadAppliedOta) A.reloadAppliedOta({ from: 'settings-tap' });
                    return true;
                })()`);
            }
        }
        if (Number(boot.ota || 0) < 1791086776) {
            const pending = await evalIn(ws, `(function(){
                var last = '';
                try { last = sessionStorage.getItem('tenonrail_ota_last_run_v1') || ''; } catch (e) {}
                var pending = !!(window.TenonRailNativeApp && TenonRailNativeApp.reloadAppliedOta);
                try { if (window.TenonRailNativeApp && TenonRailNativeApp.reloadAppliedOta) TenonRailNativeApp.reloadAppliedOta({ from: 'settings-tap' }); } catch (e2) {}
                return { last: String(last).slice(0, 240), pending: pending };
            })()`);
            console.log('OTA_PENDING', JSON.stringify(pending));
            await sleep(4000);
            try { ws = await reconnect(ws); boot = await snap(ws); } catch (e3) {
                ws = await reconnect(null);
                boot = await snap(ws);
            }
        }
    }
    if (!boot.hasD) throw new Error('no-direct-fetch');
    if (Number(boot.ota || 0) < 1791086776) throw new Error('ota-stale:' + (boot.ota || '0'));
    return { ws: ws, boot: boot };
}

function measureExpr() {
    return `(async function(sel, wantId, prevId, limit){
        function jsState(){
            var core = null;
            try { core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore(); } catch (eC) { core = null; }
            var st = core && core.getState && core.getState();
            var tr = st && st.track;
            return {
                trackId: tr && tr.id != null ? String(tr.id) : '',
                playing: !!(st && st.playing),
                t: st && st.currentTime || 0
            };
        }
        var el = typeof sel === 'string' ? document.querySelector(sel) : sel;
        if (!el) return { ok: false, reason: 'no-el' };
        var t0 = Date.now();
        var before = jsState();
        el.scrollIntoView({ block: 'center' });
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        var last = jsState();
        while (Date.now() - t0 < limit) {
            last = jsState();
            var cur = String(last.trackId || '');
            var idOk = wantId ? cur === String(wantId) : (cur && cur !== String(prevId || ''));
            var started = !!last.playing || (last.t > 0.05 && last.t < 80);
            if (idOk && started) return { ok: true, ms: Date.now() - t0, id: cur, t: last.t, playing: !!last.playing, via: 'js-track' };
            await new Promise(function(r){ setTimeout(r, 40); });
        }
        return { ok: false, reason: last.trackId === String(wantId || last.trackId) && Math.abs(last.t - (before.t || 0)) < 0.05 ? 'stuck-clock' : 'slow', ms: Date.now() - t0, id: String(last.trackId || wantId || ''), playing: !!last.playing, t: last.t };
    })`;
}

async function closePlayer(ws) {
    await evalIn(ws, `(function(){
        var c = document.getElementById('full-player-close');
        if (c) c.click();
        return document.body.className.slice(0, 80);
    })()`);
    await sleep(400);
}

async function collectTargets(ws) {
    return evalIn(ws, `(function(){
        function pack(sel, src){
            return [].slice.call(document.querySelectorAll(sel)).map(function(el){
                return { sel: sel, id: el.getAttribute('data-work-id') || '', src: src, i: -1 };
            }).filter(function(x){ return x.id; });
        }
        var home = pack('.home-slide[data-kind="work"][data-work-id]', 'slide')
            .concat(pack('.home-foryou-row[data-work-id]', 'foryou'))
            .concat(pack('.home-work-item[data-work-id]', 'grid'));
        var rank = [].slice.call(document.querySelectorAll('#discover-rank-pager .work-row-btn .work-play-icon')).map(function(icon){
            var btn = icon.closest('.work-row-btn');
            var title = btn && btn.querySelector('.work-title');
            return { sel: '', id: '', src: 'rank', title: title ? String(title.textContent || '').slice(0, 24) : '' };
        });
        return { home: home, rankN: rank.length };
    })()`);
}

async function tapByIndex(ws, src, index, wantId, prevId) {
    const limit = SOUND_MS * 2;
    return evalIn(ws, `(async function(){
        var map = {
            slide: '.home-slide[data-kind="work"][data-work-id]',
            foryou: '.home-foryou-row[data-work-id]',
            grid: '.home-work-item[data-work-id]',
            rank: '#discover-rank-pager .work-row-btn'
        };
        var nodes = [].slice.call(document.querySelectorAll(map[${JSON.stringify(src)}] || ''));
        if (${JSON.stringify(src)} === 'rank') {
            nodes = nodes.filter(function(el){ return el.querySelector('.work-play-icon'); });
        }
        var id = ${JSON.stringify(wantId || '')};
        var el = id ? document.querySelector(map[${JSON.stringify(src)}] + '[data-work-id="' + id + '"]') : nodes[${index}];
        if (!el) el = nodes[${index}];
        if (!el) return { ok: false, reason: 'no-el', src: ${JSON.stringify(src)}, index: ${index} };
        id = el.getAttribute('data-work-id') || id;
        var fn = ${measureExpr()};
        var row = await fn(el, id, ${JSON.stringify(prevId || '')}, ${limit});
        row.src = ${JSON.stringify(src)};
        row.want = id;
        return row;
    })()`, true, 4000);
}

async function goTab(ws, tab) {
    await evalIn(ws, `(async function(){
        var btn = document.querySelector('.bottom-nav-item[data-tab="${tab}"]');
        if (btn) btn.click();
        else if (window.SdyContentApp && SdyContentApp.switchTab) SdyContentApp.switchTab(${JSON.stringify(tab)});
        if (${JSON.stringify(tab)} === 'home' && window.SdyHomeShell && SdyHomeShell.goToPage) {
            SdyHomeShell.goToPage('recommend', false);
        }
        await new Promise(function(r){ setTimeout(r, 900); });
        return {
            cls: document.body.className.slice(0, 80),
            grid: document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]').length,
            rank: document.querySelectorAll('#discover-rank-pager .work-row-btn .work-play-icon').length
        };
    })()`, true);
}

function nthOfSrc(list, item) {
    let n = 0;
    let i;
    for (i = 0; i < list.length; i++) {
        if (list[i].src !== item.src) continue;
        if (list[i] === item) return n;
        n += 1;
    }
    return 0;
}

async function burstHomeFixed(ctx, n) {
    await goTab(ctx.ws, 'home');
    await closePlayer(ctx.ws);
    const bag = await collectTargets(ctx.ws);
    const home = (bag && bag.home) || [];
    const rows = [];
    let prev = '';
    let i;
    for (i = 0; i < n; i++) {
        if (!home.length) {
            rows.push({ ok: false, reason: 'no-home-works', i: i });
            break;
        }
        const item = home[i % home.length];
        let hit;
        try {
            hit = await tapByIndex(ctx.ws, item.src, nthOfSrc(home, item), item.id, prev);
        } catch (eTap) {
            try { ctx.ws = await reconnect(ctx.ws); } catch (eRe) { /* keep */ }
            hit = { ok: false, reason: String(eTap && eTap.message || eTap), i: i };
        }
        rows.push(Object.assign({ i: i, pool: home.length }, hit));
        prev = (hit && hit.id) || item.id || prev;
        if (i < 3 || i % 10 === 9) console.log('BURST', i + 1, '/', n, JSON.stringify(hit));
    }
    return { rows: rows, pool: home.length };
}

async function sampleSurfaces(ws) {
    const out = [];
    await goTab(ws, 'home');
    await closePlayer(ws);
    const bag = await collectTargets(ws);
    const home = (bag && bag.home) || [];
    const kinds = ['slide', 'foryou', 'grid'];
    let prev = '';
    let k;
    for (k = 0; k < kinds.length; k++) {
        const src = kinds[k];
        const item = home.find((x) => x.src === src);
        if (!item) {
            out.push({ src: src, ok: false, reason: 'missing-surface' });
            continue;
        }
        const hit = await tapByIndex(ws, src, 0, item.id, prev);
        out.push(Object.assign({ src: src }, hit));
        prev = (hit && hit.id) || item.id || prev;
    }
    await goTab(ws, 'discover');
    await evalIn(ws, `(async function(){
        var t0 = Date.now();
        while (Date.now() - t0 < 4000) {
            if (document.querySelector('#discover-rank-pager .work-row-btn .work-play-icon')) return true;
            await new Promise(function(r){ setTimeout(r, 200); });
        }
        return false;
    })()`, true, 10000);
    const rank = await tapByIndex(ws, 'rank', 0, '', prev);
    out.push(Object.assign({ src: 'rank' }, rank));
    return out;
}

async function expandMini(ws) {
    return evalIn(ws, `(async function(){
        var info = document.getElementById('mini-track-info');
        if (!info) return { ok: false, reason: 'no-mini' };
        var t0 = Date.now();
        info.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        var openMs = -1;
        var lyricMs = -1;
        var lyr = null;
        while (Date.now() - t0 < ${OPEN_MS + 400}) {
            var opened = document.body.classList.contains('tenonrail-full-player-open')
                || document.body.classList.contains('tenonrail-native-player-ui');
            if (opened && openMs < 0) openMs = Date.now() - t0;
            if (openMs >= 0) break;
            await new Promise(function(r){ setTimeout(r, 40); });
        }
        var jsOpen = !!(window.TenonRailNativeApp && TenonRailNativeApp.isNativePlayerUiOpen && TenonRailNativeApp.isNativePlayerUiOpen());
        if (jsOpen && openMs < 0) openMs = Date.now() - t0;
        var cueN = 0;
        var tr = null;
        while (Date.now() - t0 < ${OPEN_MS + LYRIC_MS}) {
            try {
                var core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
                tr = core && core.getState && core.getState().track;
                cueN = 0;
                if (tr && Array.isArray(tr.cues)) cueN = tr.cues.length;
                else if (tr && tr.srt) cueN = String(tr.srt).split(/\\n/).length;
                else if (tr && (tr.yuanwen || tr.lyrics_text)) cueN = 1;
            } catch (eC) { cueN = 0; }
            var domN = document.querySelectorAll('.lyric-line, .tenonrail-lyric-line, .full-lyric-line, .full-lyric-text').length;
            if (domN > cueN) cueN = domN;
            jsOpen = !!(window.TenonRailNativeApp && TenonRailNativeApp.isNativePlayerUiOpen && TenonRailNativeApp.isNativePlayerUiOpen());
            if (jsOpen && openMs < 0) openMs = Date.now() - t0;
            if ((jsOpen || openMs >= 0) && cueN > 0) { lyricMs = Date.now() - t0; break; }
            await new Promise(function(r){ setTimeout(r, 40); });
        }
        return {
            openMs: openMs,
            lyricMs: lyricMs,
            openOk: openMs >= 0 && openMs <= ${OPEN_MS},
            lyricOk: lyricMs >= 0 && lyricMs <= ${LYRIC_MS},
            count: cueN,
            jsOpen: jsOpen,
            title: tr && tr.title ? String(tr.title).slice(0, 24) : ''
        };
    })()`, true, 4000);
}

function judgeBurst(rows) {
    const bad = (rows || []).filter((r) => !r.ok || Number(r.ms) > SOUND_MS);
    return {
        n: (rows || []).length,
        pass: (rows || []).length > 0 && bad.length === 0,
        failN: bad.length,
        maxMs: (rows || []).reduce((m, r) => Math.max(m, Number(r.ms) || 0), 0),
        bad: bad.slice(0, 8),
    };
}

function queryLogs() {
    const r = spawnSync(process.execPath, [
        path.join(__dirname, 'query-crash-logs.cjs'),
        '--hours=1',
        '--probe=player-start.work',
        '--dump',
    ], { encoding: 'utf8', cwd: path.join(__dirname, '..') });
    return {
        status: r.status,
        out: String(r.stdout || '').slice(0, 4000),
        err: String(r.stderr || '').slice(0, 800),
    };
}

(async () => {
    const n = argN();
    adbRestartApp();
    await sleep(8000);
    adbForward();
    let ws = await connect();
    if (process.argv.indexOf('--diag') >= 0) {
        const boot = await snap(ws);
        const otaSt = await evalIn(ws, `(function(){
            var A = window.TenonRailNativeApp || {};
            var keys = [];
            try { keys = Object.keys(sessionStorage).filter(function(k){ return /ota/i.test(k); }); } catch (e) {}
            var bag = {};
            keys.forEach(function(k){ try { bag[k] = String(sessionStorage.getItem(k) || '').slice(0, 180); } catch (e2) {} });
            return {
                checking: !!(A.isOtaHotChecking && A.isOtaHotChecking()),
                pending: !!(A.hasPendingOtaReload && A.hasPendingOtaReload()),
                prog: A.getOtaDownloadProgress ? A.getOtaDownloadProgress() : null,
                native: !!(A.checkOtaHotUpdate),
                bag: bag
            };
        })()`);
        console.log('DIAG', JSON.stringify({ boot: boot, ota: otaSt }));
        try { ws.close(); } catch (eD) { /* ignore */ }
        process.exit(0);
    }
    const ready = await ensureReady(ws);
    ws = ready.ws;
    console.log('READY', JSON.stringify(ready.boot));

    const ctx = { ws: ws };
    const samples = await sampleSurfaces(ctx.ws);
    const sampleBad = samples.filter((r) => !r.ok || Number(r.ms) > SOUND_MS);
    console.log('SAMPLES', JSON.stringify(samples));
    if (samples.some((r) => r.src === 'rank' && r.reason === 'no-el')) {
        const why = await evalIn(ctx.ws, `(function(){
            var p = document.getElementById('panel-discover');
            var b = document.getElementById('discover-browse');
            return {
                tab: document.body.className.slice(0, 80),
                panelHid: p ? !!p.hidden : null,
                browseHid: b ? !!b.hidden : null,
                btnN: document.querySelectorAll('.work-row-btn').length,
                iconN: document.querySelectorAll('#discover-rank-pager .work-play-icon').length,
                rankHtml: (document.getElementById('discover-rank-pager') && document.getElementById('discover-rank-pager').innerHTML || '').slice(0, 160)
            };
        })()`);
        console.log('RANK_WHY', JSON.stringify(why));
    }

    const burst = await burstHomeFixed(ctx, n);
    ws = ctx.ws;
    const burstJ = judgeBurst(burst.rows);
    console.log('BURST', JSON.stringify({ pool: burst.pool, n: burstJ.n, pass: burstJ.pass, failN: burstJ.failN, maxMs: burstJ.maxMs }));

    const expand = await expandMini(ws);
    console.log('EXPAND', JSON.stringify(expand));

    const report = {
        goal: { soundMs: SOUND_MS, openMs: OPEN_MS, lyricMs: LYRIC_MS, n: n },
        boot: ready.boot,
        burst: burstJ,
        samples: samples,
        samplePass: sampleBad.length === 0,
        expand: expand,
        pass: !!(burstJ.pass && sampleBad.length === 0 && expand && expand.openOk && expand.lyricOk),
    };
    report.logs = queryLogs();
    fs.writeFileSync(DUMP, JSON.stringify(report, null, 2));
    console.log('VERDICT', JSON.stringify({
        pass: report.pass,
        burst: burstJ.pass,
        samples: report.samplePass,
        open: !!(expand && expand.openOk),
        lyrics: !!(expand && expand.lyricOk),
        maxSound: burstJ.maxMs,
        openMs: expand && expand.openMs,
        lyricMs: expand && expand.lyricMs,
    }));
    try { ws.close(); } catch (e2) { /* ignore */ }
    process.exit(report.pass ? 0 : 1);
})().catch((e) => {
    console.error('FAIL', e && e.message ? e.message : e);
    process.exit(1);
});
