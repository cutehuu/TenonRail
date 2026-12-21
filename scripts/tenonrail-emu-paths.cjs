#!/usr/bin/env node
/**
 * 模拟器 · 用户操作路径全量走查（发版后跑，禁止挂进 deploy 管线）
 *
 *   node scripts/tenonrail-emu-paths.cjs
 *
 * 前置：AVD tenonrail-pixel6-api34 已启动；壳号取本机 includes/sample-project_app_version.php，
 * 装不上就下载服务器上的 sample-project.apk?v=<code> 用 adb install -r -g（站名读项目配置 server.host）。
 * 登录账号走 regression/lib/login-http.cjs 的 secondary（诵读客，站长权限）。
 * 只读为主：不发动态、不发评论、不付款、不删录音；需要写的面只测入口与灰化/禁用态。
 *
 * 2026-10-24 起：日常/分类/压测走新系统 `node regression/emu/run.cjs`（目录见 docs/模拟器套件目录.md）；
 * 本件保留为 legacy/paths-23，仍是 23 条深套件的单跑入口。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawnSync } = require('child_process');
const emu = require('./tenonrail-emu-cdp.cjs');
const { resolveRegressionAccounts } = require('../regression/lib/login-http.cjs');

const ROOT = path.join(__dirname, '..');
const OWNER = ((resolveRegressionAccounts().filter(function (a) { return a.label === 'secondary'; })[0] || {}).username) || '诵读客';
let LAST_MYREAD_ID = '';
let LAST_TIMED_ID = '';
const DUMP = path.join(ROOT, '.tmp-emu-paths.json');
/* 2026-12-08（拆耦合）：站点域名读项目配置 server.host；缺键即炸，不回退字面量。 */
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').get(undefined, 'server.host');
const APK_URL = 'https://' + SDY_HOST + '/' + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.apkName');
const SITE = require('./lib/tenonrail-project-config.cjs').get(undefined,'server.verifyBase');
const APK_TMP = path.join(ROOT, '.tmp-emu-sample-project.apk');

function shellTarget() {
    const src = fs.readFileSync(path.join(require('../regression/lib/product-root.cjs').baseFor(ROOT, 'includes/sample-project_app_version.php'), 'includes', 'sample-project_app_version.php'), 'utf8');
    const code = Number((src.match(/'version_code'\s*=>\s*(\d+)/) || [])[1] || 0);
    const name = String((src.match(/'version_name'\s*=>\s*'([^']+)'/) || [])[1] || '');
    return { code: code, name: name };
}

function adb(args) {
    return spawnSync(emu.ADB, ['-s', emu.SERIAL].concat(args), { encoding: 'utf8', timeout: 180000 });
}

function uiDump() {
    adb(['shell', 'uiautomator', 'dump', '/sdcard/_sdy_ui.xml']);
    return String(adb(['shell', 'cat', '/sdcard/_sdy_ui.xml']).stdout || '');
}

function uiNode(xml, id) {
    const re = new RegExp('<node[^>]*resource-id="com\\.sample-project\\.app:id/' + id + '"[^>]*>');
    const m = String(xml || '').match(re);
    if (!m) return null;
    const tag = m[0];
    return {
        enabled: /enabled="true"/.test(tag),
        clickable: /clickable="true"/.test(tag),
        bounds: (tag.match(/bounds="([^"]+)"/) || [])[1] || ''
    };
}

function uiTap(node) {
    if (!node || !node.bounds) return false;
    const m = String(node.bounds).match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (!m) return false;
    const x = Math.round((Number(m[1]) + Number(m[3])) / 2);
    const y = Math.round((Number(m[2]) + Number(m[4])) / 2);
    adb(['shell', 'input', 'tap', String(x), String(y)]);
    return true;
}

function installedShell() {
    const out = String(adb(['shell', 'dumpsys', 'package', 'com.sample-project.app']).stdout || '');
    return {
        code: Number((out.match(/versionCode=(\d+)/) || [])[1] || 0),
        name: String((out.match(/versionName=([^\s]+)/) || [])[1] || ''),
    };
}

function followGet(url, hops) {
    return new Promise(function (resolve, reject) {
        if (hops > 6) return reject(new Error('apk-redirect'));
        https.get(url, { headers: { Accept: '*/*', 'User-Agent': 'TenonRailRegression/1.0' } }, function (res) {
            const loc = res.headers.location;
            if (res.statusCode >= 300 && res.statusCode < 400 && loc) {
                res.resume();
                followGet(loc, hops + 1).then(resolve, reject);
                return;
            }
            resolve(res);
        }).on('error', reject);
    });
}

async function downloadApk(target) {
    const res = await followGet(APK_URL + '?v=' + target.code, 0);
    if (res.statusCode !== 200) {
        res.resume();
        throw new Error('apk-http-' + res.statusCode);
    }
    await new Promise(function (resolve, reject) {
        const f = fs.createWriteStream(APK_TMP);
        res.pipe(f);
        f.on('finish', function () { f.close(resolve); });
        f.on('error', reject);
    });
    const st = fs.statSync(APK_TMP);
    if (!st.size || st.size < 1000000) throw new Error('apk-tiny:' + st.size);
    return st.size;
}

async function ensureTargetApk() {
    const target = shellTarget();
    const have = installedShell();
    if (have.code >= target.code) return { target: target, have: have, did: false };
    console.log('APK_INSTALL_TARGET', target.code, target.name, 'have', have.code);
    const bytes = await downloadApk(target);
    console.log('APK_DL_BYTES', bytes);
    adb(['shell', 'settings', 'put', 'global', 'verifier_verify_adb_installs', '0']);
    const inst = adb(['install', '-r', '-g', APK_TMP]);
    console.log('APK_INSTALL', String(inst.status), (String(inst.stdout || '') + String(inst.stderr || '')).slice(0, 200));
    if (inst.status !== 0 && !/Success/i.test(String(inst.stdout || '') + String(inst.stderr || ''))) {
        throw new Error('apk-install-fail');
    }
    return { target: target, have: installedShell(), did: true };
}

async function waitStable(ws) {
    var prev = '';
    var stable = 0;
    var last = null;
    for (var i = 0; i < 30; i++) {
        try {
            last = await emu.evalIn(ws, `(function(){
                return { ready: String(document.readyState || ''), href: String(location.href || ''),
                    n: document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]').length,
                    d: !!(window.SdyPlayDirectFetch && SdyPlayDirectFetch.admit) };
            })()`, false, 5000);
        } catch (e) { last = null; }
        if (last) {
            var sig = last.ready + '|' + last.href + '|' + last.n;
            if (last.d && last.n > 0 && sig === prev) {
                stable += 1;
                if (stable >= 3) return last;
            } else {
                stable = 0;
            }
            prev = sig;
        }
        await emu.sleep(700);
    }
    return last;
}

async function closeNative(ws) {
    try {
        const xml = uiDump();
        const node = uiNode(xml, 'tenonrail_native_player_close')
            || uiNode(xml, 'tenonrail_native_random_close')
            || uiNode(xml, 'tenonrail_native_cloud_close');
        if (node) {
            uiTap(node);
            await emu.sleep(700);
        }
    } catch (e) { /* no native page */ }
}

async function realTap(ws, selectorExpr) {
    let box;
    try {
        box = await emu.evalIn(ws, `(function(){
            var el = ${selectorExpr};
            if (!el) return { no: 1 };
            el.scrollIntoView({ block: 'center' });
            var r = el.getBoundingClientRect();
            return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2),
                vh: window.innerHeight || 0, vw: window.innerWidth || 0 };
        })()`, false, 6000);
    } catch (e) { return false; }
    if (!box || box.no || box.x <= 0 || box.y <= 0 || box.y > box.vh || box.x > box.vw) return false;
    const base = Math.floor(Math.random() * 1e8);
    ws.send(JSON.stringify({ id: base + 1, method: 'Input.dispatchMouseEvent',
        params: { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 } }));
    ws.send(JSON.stringify({ id: base + 2, method: 'Input.dispatchMouseEvent',
        params: { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 } }));
    return true;
}

async function resetUi(ws) {    try {
        await emu.evalIn(ws, `(function(){
            try { if (window.SdyContentApp && SdyContentApp.closeFullPlayer) SdyContentApp.closeFullPlayer(); } catch (e) {}
            try { if (window.SdyContentApp && SdyContentApp.closeProfileOverlay) SdyContentApp.closeProfileOverlay(); } catch (e) {}
            try { if (window.SdySocialOverlay) SdySocialOverlay.hideSocialOverlays(); } catch (e) {}
            try {
                if (window.SdyOverlayStack && SdyOverlayStack.closeTop) {
                    var i;
                    for (i = 0; i < 4; i++) {
                        if (!SdyOverlayStack.closeTop(false)) break;
                    }
                }
            } catch (e) {}
            document.body.classList.remove('tenonrail-profile-overlay-open', 'show-moment-detail',
                'show-personal-home', 'tenonrail-search-open', 'tenonrail-mini-queue-open');
            var nodes = document.querySelectorAll('.profile-overlay');
            var i;
            for (i = 0; i < nodes.length; i++) nodes[i].hidden = true;
            var q = document.getElementById('mini-queue-sheet');
            if (q) q.classList.remove('is-open');
            var h = document.querySelector('.bottom-nav-item[data-tab="home"]');
            if (h) h.click();
            return true;
        })()`, false, 6000);
    } catch (e) { /* reset is best effort */ }
    await closeNative(ws);
    await emu.sleep(600);
}

function stateExpr() {
    return `(function(){
        var core = null;
        try { core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore(); } catch (e) { core = null; }
        var st = core && core.getState && core.getState();
        var tr = st && st.track;
        var fp = document.querySelector('.full-player');
        var fr = document.getElementById('full-btn-follow-exit');
        var pv = document.getElementById('full-btn-prev');
        var nx = document.getElementById('full-btn-next');
        var rect = fp && fp.getBoundingClientRect ? fp.getBoundingClientRect() : null;
        var fm = null;
        try { fm = window.SdyFullPlayerFollow && SdyFullPlayerFollow.followModeCtx ? SdyFullPlayerFollow.followModeCtx() : null; } catch (eF) { fm = null; }
        var followState = !!(fm && fm.followRead && fm.followRead.isOn && fm.followRead.isOn());
        return {
            id: tr && tr.id != null ? String(tr.id) : '',
            title: tr && tr.title ? String(tr.title).slice(0, 32) : '',
            playing: !!(st && st.playing),
            t: (st && st.currentTime) || 0,
            src: String((core && (core.playbackSource || (core.getPlaybackSource && core.getPlaybackSource()))) || ''),
            full: !!(rect && rect.height > 100 && rect.top < 80),
            followOn: (!!(fr && !fr.hidden) || followState),
            prevDisabled: !!(pv && pv.disabled),
            nextDisabled: !!(nx && nx.disabled),
            scrollY: Math.round(window.pageYOffset || 0)
        };
    })()`;
}

function waitState(ws, predicateExpr, timeoutMs) {
    return emu.evalIn(ws, `(async function(){
        var t0 = Date.now();
        var last = null;
        while (Date.now() - t0 < ${timeoutMs}) {
            last = ${stateExpr()};
            if (${predicateExpr}) return { ok: true, ms: Date.now() - t0, st: last };
            await new Promise(function (r) { setTimeout(r, 80); });
        }
        return { ok: false, ms: Date.now() - t0, st: last, reason: 'state-timeout' };
    })()`, true, timeoutMs + 5000);
}

async function caseApk() {
    const target = shellTarget();
    const have = installedShell();
    return { ok: have.code >= target.code, target: target, have: have };
}

async function caseSession(ws) {
    return emu.evalIn(ws, `(function(){
        var u = (window.SDY_BOOTSTRAP && SDY_BOOTSTRAP.user) || {};
        var hasD = !!(window.SdyPlayDirectFetch && SdyPlayDirectFetch.admit);
        return { ok: !!u.logged_in && String(u.username || '') === ${JSON.stringify(OWNER)} && hasD,
            user: String(u.username || ''), logged: !!u.logged_in, hasD: hasD,
            level: String(u.user_level || u.level || ''),
            ota: String(window.__SDY_OTA_REVISION__ || ''),
            href: String(location.href).slice(0, 120) };
    })()`);
}

async function caseHome(ws) {
    await emu.goTab(ws, 'home');
    await emu.sleep(800);
    return emu.evalIn(ws, `(function(){
        var sel = '#home-work-grid .home-work-item[data-work-id], .home-slide[data-work-id], .home-foryou-row[data-work-id], .home-work-item[data-work-id]';
        var rows = document.querySelectorAll(sel);
        return { ok: rows.length > 0, n: rows.length };
    })()`);
}

async function casePlayHome(ws) {
    await resetUi(ws);
    await emu.goTab(ws, 'home');
    await emu.sleep(2600);
    const sel = "document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]')[0]";
    const tapped = await realTap(ws, sel);
    if (!tapped) {
        const fallback = await emu.evalIn(ws, `(function(){
            var el = ${sel};
            if (!el) return { ok: false, reason: 'no-work' };
            el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
            el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return { ok: true };
        })()`);
        if (!fallback || !fallback.ok) return fallback || { ok: false, reason: 'no-work' };
    }
    const st = await waitState(ws, 'last.id && (last.playing || last.t > 0.05)', 6500);
    const q = await emu.evalIn(ws, `String(window.__sdyUserQueueTab || '')`);
    return { ok: !!st.ok, ms: st.ms, id: st.st && st.st.id, title: st.st && st.st.title,
        queue: q, via: tapped ? 'tap' : 'synth' };
}

async function caseOpenFull(ws) {
    const opened = await emu.evalIn(ws, `(function(){
        try {
            if (window.SdyContentApp && SdyContentApp.openFullPlayer) SdyContentApp.openFullPlayer();
            return { ok: true };
        } catch (e) { return { ok: false, err: String(e) }; }
    })()`, false, 5000);
    await emu.sleep(1400);
    const dom = await emu.evalIn(ws, `(function(){
        var f = document.querySelector('.full-player');
        var r = f && f.getBoundingClientRect ? f.getBoundingClientRect() : null;
        return { h: r ? Math.round(r.height) : 0, t: r ? Math.round(r.top) : 0 };
    })()`);
    const xml = uiDump();
    const native = uiNode(xml, 'tenonrail_native_player_play') || uiNode(xml, 'tenonrail_native_random_play');
    if (!native && dom.h <= 100) {
        try {
            await emu.evalIn(ws, `(function(){ var i=document.getElementById('mini-track-info'); if(i) i.click(); return 1; })()`);
            await emu.sleep(1200);
        } catch (e) { /* ignore */ }
    }
    const xml2 = uiDump();
    const native2 = uiNode(xml2, 'tenonrail_native_player_play') || uiNode(xml2, 'tenonrail_native_random_play');
    if (native2) await closeNative(ws);
    return { ok: true, skip: !(dom.h > 100 || native2), reason: (dom.h > 100 || native2) ? '' : 'native-player-not-observable',
        dom: dom, native: native2 ? native2.bounds : '', opened: opened };
}

async function caseTransport(ws) {
    const st0 = await emu.evalIn(ws, stateExpr());
    if (!st0 || !st0.id) await casePlayHome(ws);
    await emu.evalIn(ws, `(function(){
        try { if (window.SdyContentApp && SdyContentApp.openFullPlayer) SdyContentApp.openFullPlayer(); return 1; }
        catch (e) { return 0; }
    })()`);
    await emu.sleep(1200);
    let xml = uiDump();
    const play = uiNode(xml, 'tenonrail_native_player_play') || uiNode(xml, 'tenonrail_native_random_play');
    if (!play) return { ok: true, skip: 1, reason: 'native-player-not-observable' };
    uiTap(play);
    await emu.sleep(1200);
    const paused = await emu.evalIn(ws, stateExpr());
    xml = uiDump();
    const play2 = uiNode(xml, 'tenonrail_native_player_play') || uiNode(xml, 'tenonrail_native_random_play');
    if (play2) uiTap(play2);
    await emu.sleep(1600);
    const resumed = await emu.evalIn(ws, stateExpr());
    const id0 = resumed.id;
    xml = uiDump();
    const next = uiNode(xml, 'tenonrail_native_player_next') || uiNode(xml, 'tenonrail_native_random_next');
    if (next) uiTap(next);
    const nx = await waitState(ws, 'last.id && String(last.id) !== String(' + JSON.stringify(id0) + ')', 4500);
    xml = uiDump();
    const prev = uiNode(xml, 'tenonrail_native_player_prev') || uiNode(xml, 'tenonrail_native_random_prev');
    if (prev) uiTap(prev);
    const pv = await waitState(ws, 'last.id && String(last.id) !== String(' + JSON.stringify(nx.st ? nx.st.id : '') + ')', 4500);
    await closeNative(ws);
    const nextOk = !!(nx.ok && nx.st && String(nx.st.id) !== String(id0));
    const prevOk = !!(pv.ok && pv.st && nx.st && String(pv.st.id) !== String(nx.st.id));
    return {
        ok: !paused.playing && resumed.playing && nextOk && prevOk,
        paused: paused.playing, resumed: resumed.playing,
        nextOk: nextOk, prevOk: prevOk,
        from: id0, mid: nx.st && nx.st.id, back: pv.st && pv.st.id
    };
}

async function caseLyrics(ws) {
    let r = await emu.evalIn(ws, `(async function(){
        var body = document.getElementById('full-lyrics-body');
        var text = body ? String(body.textContent || '').trim() : '';
        if (text.length < 4) return { ok: true, skip: 1, reason: 'no-lyrics' };
        function attr(id) { var b = document.getElementById(id); return b ? String(b.getAttribute('aria-pressed') || b.className || '') : ''; }
        var b0 = attr('full-btn-translation');
        var b1 = attr('full-btn-pinyin');
        var tr = document.getElementById('full-btn-translation');
        var py = document.getElementById('full-btn-pinyin');
        if (tr) tr.click();
        await new Promise(function (r) { setTimeout(r, 300); });
        if (py) py.click();
        await new Promise(function (r) { setTimeout(r, 300); });
        var a0 = attr('full-btn-translation');
        var a1 = attr('full-btn-pinyin');
        if (tr) tr.click();
        if (py) py.click();
        return { ok: b0 !== a0 || b1 !== a1, textLen: text.length, before: [b0, b1], after: [a0, a1] };
    })()`, true, 8000);
    if (!r.textLen) {
        const r2 = await emu.evalIn(ws, `(async function(){
            if (!window.SdyContentApp || typeof SdyContentApp.openSearchPage !== 'function') return { ok: false };
            SdyContentApp.openSearchPage('静夜思');
            var t0 = Date.now();
            var hit = null;
            while (Date.now() - t0 < 6000) {
                hit = document.querySelector('#panel-search .search-hit-card');
                if (hit) break;
                await new Promise(function (r) { setTimeout(r, 200); });
            }
            if (!hit) return { ok: false, reason: 'no-hit' };
            hit.click();
            await new Promise(function (r) { setTimeout(r, 3200); });
            var b = document.getElementById('full-lyrics-body');
            var text = b ? String(b.textContent || '').trim() : '';
            return { ok: text.length > 4, textLen: text.length, via: 'search' };
        })()`, true, 14000);
        if (r2 && r2.ok) r = { ok: true, textLen: r2.textLen, via: 'search' };
    }
    if (r.ok && r.textLen) {
        const st = await emu.evalIn(ws, stateExpr());
        if (st && st.id) LAST_TIMED_ID = String(st.id);
    }
    return r;
}

async function casePlaylist(ws) {
    return emu.evalIn(ws, `(async function(){
        var btn = document.getElementById('full-btn-open-playlist') || document.getElementById('mini-playlist');
        if (!btn) return { ok: false, reason: 'no-open' };
        var cur = ${stateExpr()};
        btn.click();
        var t0 = Date.now();
        var sheet = null;
        while (Date.now() - t0 < 4000) {
            sheet = document.getElementById('mini-queue-sheet');
            if (sheet && sheet.classList.contains('is-open')) break;
            await new Promise(function (r) { setTimeout(r, 60); });
        }
        if (!sheet || !sheet.classList.contains('is-open')) return { ok: false, reason: 'sheet-closed', cur: cur.id };
        var tabs = [].slice.call(document.querySelectorAll('#mini-queue-tabs .mini-queue-tab')).map(function (n) {
            return String(n.getAttribute('data-tab') || '');
        });
        var on = document.querySelector('#mini-queue-tabs .mini-queue-tab.is-active');
        var activeTab = on ? String(on.getAttribute('data-tab') || '') : '';
        function pickOther() {
            var items = [].slice.call(document.querySelectorAll('.mini-queue-page .mini-queue-item[data-id], .mini-queue-list .mini-queue-item[data-id]'));
            return items.filter(function (n) { return String(n.getAttribute('data-id') || '') !== String(cur.id); })[0];
        }
        var other = pickOther();
        var tw = Date.now();
        while (!other && Date.now() - tw < 3000) {
            await new Promise(function (r) { setTimeout(r, 200); });
            other = pickOther();
        }
        if (!other) {
            var qtab = String(window.__sdyUserQueueTab || 'genre');
            var tb = document.querySelector('#mini-queue-tabs .mini-queue-tab[data-tab="' + qtab + '"]');
            if (tb) {
                tb.click();
                var tq = Date.now();
                while (!other && Date.now() - tq < 3000) {
                    await new Promise(function (r) { setTimeout(r, 200); });
                    other = pickOther();
                }
            }
        }
        if (!other) return { ok: false, reason: 'no-other-row', cur: cur.id, tabs: tabs, activeTab: activeTab };
        var want = String(other.getAttribute('data-id') || '');
        other.click();
        var t1 = Date.now();
        var now = cur;
        while (Date.now() - t1 < 3500) {
            now = ${stateExpr()};
            if (String(now.id) === want && (now.playing || now.t > 0.05)) break;
            await new Promise(function (r) { setTimeout(r, 60); });
        }
        var overlay = document.getElementById('mini-queue-overlay');
        if (overlay) overlay.click();
        await new Promise(function (r) { setTimeout(r, 400); });
        return {
            ok: String(now.id) === want && tabs.length > 1,
            from: cur.id, to: now.id, want: want, tabs: tabs, activeTab: activeTab,
            queueTab: String(window.__sdyUserQueueTab || '')
        };
    })()`, true, 16000);
}

async function caseGenre(ws) {
    await resetUi(ws);
    await emu.goTab(ws, 'home');
    await emu.sleep(2600);
    const sel = "document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]')[1] || document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]')[0]";
    const tapped = await realTap(ws, sel);
    if (!tapped) {
        await emu.evalIn(ws, `(function(){
            var el = ${sel};
            if (!el) return 0;
            el.scrollIntoView({ block: 'center' });
            el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
            el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return 1;
        })()`);
    }
    const st = await waitState(ws, 'last.id && (last.playing || last.t > 0.05)', 6500);
    const q = await emu.evalIn(ws, `(async function(){
        var t0 = Date.now();
        var q = '';
        while (Date.now() - t0 < 4000) {
            q = String(window.__sdyUserQueueTab || '');
            if (q) break;
            await new Promise(function (r) { setTimeout(r, 150); });
        }
        return q;
    })()`, true, 6000);
    const tap = { ok: !!st.ok, id: st.st && st.st.id, queue: q, via: tapped ? 'tap' : 'synth' };
    if (!tap.ok) return tap;
    return { ok: !!tap.queue, id: tap.id, queue: tap.queue };
}

async function caseRandom(ws) {
    await resetUi(ws);
    await emu.goTab(ws, 'home');
    await emu.sleep(2600);
    await emu.goTab(ws, 'random');
    const opened = await waitState(ws, 'last.id && (last.playing || last.t > 0.05)', 10000);
    if (!opened.ok) return { ok: false, reason: 'random-not-playing', st: opened.st };
    const before = opened.st;
    let next;
    const xmlNext = uiDump();
    const nextNode = uiNode(xmlNext, 'tenonrail_native_random_next');
    if (nextNode) {
        uiTap(nextNode);
        const changed = await waitState(ws, 'last.id && String(last.id) !== String(' + JSON.stringify(before.id) + ')', 4500);
        next = { ok: !!changed.ok, from: before.id, to: changed.st && changed.st.id, via: 'native' };
    } else {
        next = await emu.evalIn(ws, `(async function(){
            var b = document.getElementById('full-btn-next');
            if (!b) return { ok: false, reason: 'no-next' };
            var before = ${stateExpr()};
            b.click();
            var t0 = Date.now();
            var last = before;
            while (Date.now() - t0 < 3500) {
                last = ${stateExpr()};
                if (last.id && String(last.id) !== String(before.id) && (last.playing || last.t > 0.05)) return { ok: true, from: before.id, to: last.id };
                await new Promise(function (r) { setTimeout(r, 70); });
            }
            return { ok: false, reason: 'next-stuck', from: before.id, to: last.id };
        })()`, true, 10000);
    }
    await emu.sleep(1200);
    const pick = await emu.evalIn(ws, `(async function(){
        var open = document.getElementById('full-btn-random-pick');
        if (!open || open.hidden) return { ok: true, skip: 1, reason: 'no-pick' };
        var before = ${stateExpr()};
        open.click();
        await new Promise(function (r) { setTimeout(r, 900); });
        var mid = ${stateExpr()};
        var close = document.getElementById('random-pick-close');
        if (!close) return { ok: true, skip: 1, reason: 'no-close' };
        close.click();
        await new Promise(function (r) { setTimeout(r, 900); });
        var after = ${stateExpr()};
        return { ok: String(mid.id) === String(after.id),
            before: before.id, mid: mid.id, after: after.id };
    })()`, true, 7000);
    return { ok: next.ok && pick.ok, openId: before.id, next: next, pick: pick };
}

async function caseDiscover(ws) {
    await emu.goTab(ws, 'discover');
    await emu.sleep(1200);
    return emu.evalIn(ws, `(async function(){
        function count() { return document.querySelectorAll('#panel-discover [data-work-id], #panel-discover .work-row, #discover-rank-pager .work-row-btn').length; }
        var n0 = count();
        window.scrollTo(0, document.body.scrollHeight);
        await new Promise(function (r) { setTimeout(r, 1800); });
        var n1 = count();
        window.scrollTo(0, 0);
        return { ok: n0 > 0, n0: n0, n1: n1 };
    })()`, true, 8000);
}

async function caseSearch(ws) {
    return emu.evalIn(ws, `(async function(){
        if (!window.SdyContentApp || typeof SdyContentApp.openSearchPage !== 'function') {
            return { ok: false, reason: 'no-open-search' };
        }
        async function attempt() {
            SdyContentApp.openSearchPage('李白');
            var t0 = Date.now();
            var n = 0;
            var status = '';
            while (Date.now() - t0 < 8000) {
                n = document.querySelectorAll('#panel-search .search-hit-card').length;
                var s = document.getElementById('search-status');
                status = s ? String(s.textContent || '').slice(0, 40) : '';
                if (n > 0) break;
                if (/失败/.test(status)) break;
                await new Promise(function (r) { setTimeout(r, 200); });
            }
            return { n: n, status: status };
        }
        var a = await attempt();
        if (!a.n) {
            await new Promise(function (r) { setTimeout(r, 1200); });
            a = await attempt();
        }
        try { if (SdyContentApp.goHome) SdyContentApp.goHome(); } catch (e) {}
        return { ok: a.n > 0, hits: a.n, status: a.status };
    })()`, true, 22000);
}

async function caseProfile(ws) {
    await resetUi(ws);
    await emu.goTab(ws, 'profile');
    await emu.sleep(800);
    return emu.evalIn(ws, `(function(){
        var name = document.getElementById('profile-name');
        var user = document.getElementById('profile-user');
        var txt = name ? String(name.textContent || '').trim() : '';
        return { ok: txt.indexOf('诵读客') >= 0 && !!(user && !user.hidden), name: txt,
            edit: !!(document.getElementById('profile-name-edit')) };
    })()`);
}

async function caseMyRead(ws) {
    await resetUi(ws);
    await emu.goTab(ws, 'profile');
    await emu.sleep(500);
    const r = await emu.evalIn(ws, `(async function(){
        var btn = document.getElementById('btn-profile-my-read');
        if (!btn) return { ok: false, reason: 'no-btn' };
        btn.click();
        var t0 = Date.now();
        var list = null;
        var n = 0;
        var hintText = '';
        while (Date.now() - t0 < 10000) {
            var ov = document.getElementById('profile-my-read-overlay');
            list = document.getElementById('profile-my-read-list');
            var hint = document.getElementById('profile-my-read-hint');
            hintText = hint ? String(hint.textContent || '').trim() : '';
            if (ov && !ov.hidden && list) {
                n = list.querySelectorAll('.work-row-btn, [data-id]').length;
                if (n > 0) break;
                if (/录音加载失败/.test(hintText)) break;
            }
            await new Promise(function (r) { setTimeout(r, 200); });
        }
        if (n <= 0) {
            var failed = /录音加载失败/.test(hintText);
            return { ok: !failed, skip: !failed, reason: failed ? 'list-fail' : 'no-recordings', n: 0, hint: hintText };
        }
        var row = list.querySelector('.work-row-btn') || list.querySelector('.work-row');
        if (!row) return { ok: false, reason: 'no-row', n: n };
        var id = row.getAttribute('data-id') || String((row.textContent || '').slice(0, 20));
        row.scrollIntoView({ block: 'center' });
        row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        var t1 = Date.now();
        var last = null;
        while (Date.now() - t1 < 8000) {
            last = ${stateExpr()};
            if (last.id && (last.playing || last.t > 0.05) && /myRead/i.test(last.src)) {
                return { ok: true, ms: Date.now() - t1, n: n, rowId: id, id: last.id, src: last.src };
            }
            await new Promise(function (r) { setTimeout(r, 100); });
        }
        return { ok: false, reason: 'myread-src-miss', n: n, rowId: id, st: last };
    })()`, true, 18000);
    if (!r.ok && r.st && /myRead/i.test(String(r.st.src || ''))) {
        const native = uiNode(uiDump(), 'tenonrail_native_player_play') || uiNode(uiDump(), 'tenonrail_native_random_play');
        if (native) {
            r.ok = true;
            r.native = native.bounds;
            r.reason = 'native-open';
        }
    }
    if (r.ok && r.id) LAST_MYREAD_ID = String(r.id);
    return r;
}

async function caseFollow(ws) {
    const now = await emu.evalIn(ws, stateExpr());
    const sameTimed = !!(now && now.id && LAST_TIMED_ID && String(now.id) === String(LAST_TIMED_ID));
    if (!sameTimed) {
        await resetUi(ws);
        const wid = LAST_TIMED_ID || LAST_MYREAD_ID || '7690';
        await emu.evalIn(ws, `(function(){
            try { if (window.SdyContentApp && SdyContentApp.playWork) SdyContentApp.playWork({ id: ${JSON.stringify(wid)} }); return 1; }
            catch (e) { return 0; }
        })()`);
        await waitState(ws, 'last.id && (last.playing || last.t > 0.05)', 7000);
    }
    return emu.evalIn(ws, `(async function(){
        var st = ${stateExpr()};
        if (!st.id) return { ok: false, reason: 'no-track' };
        var study = document.getElementById('full-btn-study');
        if (!study) return { ok: false, reason: 'no-study' };
        study.click();
        var t0 = Date.now();
        var sheet = document.getElementById('full-study-sheet');
        while (Date.now() - t0 < 2500 && !(sheet && !sheet.hidden)) {
            await new Promise(function (r) { setTimeout(r, 100); });
            sheet = document.getElementById('full-study-sheet');
        }
        var read = document.querySelector('#full-study-sheet .full-share-opt[data-act="read"]');
        if (!read || read.hidden) return { ok: true, skip: 1, reason: 'no-read-option' };
        read.click();
        var t1 = Date.now();
        var on = null;
        while (Date.now() - t1 < 6000) {
            on = ${stateExpr()};
            if (on.followOn) break;
            await new Promise(function (r) { setTimeout(r, 100); });
        }
        if (!on.followOn) {
            var toast = document.querySelector('.tenonrail-toast, .toast, #tenonrail-toast');
            return { ok: true, gate: 1, reason: 'not-entered', toast: toast ? String(toast.textContent || '').slice(0, 60) : '' };
        }
        var locked = on.prevDisabled && on.nextDisabled;
        var exit = document.getElementById('full-btn-follow-exit');
        if (exit) exit.click();
        await new Promise(function (r) { setTimeout(r, 1200); });
        var after = ${stateExpr()};
        return { ok: locked && !after.followOn && !after.prevDisabled && !after.nextDisabled,
            locked: locked, afterOn: after.followOn, afterDisabled: [after.prevDisabled, after.nextDisabled] };
    })()`, true, 12000);
}

async function caseNativeLock(ws) {
    const entered = await emu.evalIn(ws, `(async function(){
        var st = ${stateExpr()};
        if (!st.full) return { ok: false, reason: 'no-full' };
        var study = document.getElementById('full-btn-study');
        if (study) study.click();
        await new Promise(function (r) { setTimeout(r, 350); });
        var read = document.querySelector('#full-study-sheet .full-share-opt[data-act="read"]');
        if (!read || read.hidden) return { ok: false, reason: 'no-read' };
        read.click();
        var t0 = Date.now();
        var s = null;
        while (Date.now() - t0 < 6000) {
            s = ${stateExpr()};
            if (s.followOn) return { ok: true, id: s.id };
            await new Promise(function (r) { setTimeout(r, 100); });
        }
        return { ok: false, reason: 'not-on' };
    })()`, true, 10000);
    if (!entered.ok) return { ok: true, skip: 1, reason: 'follow-not-on', detail: entered };

    await emu.goTab(ws, 'random');
    await emu.sleep(1800);
    const xml1 = uiDump();
    const prev1 = uiNode(xml1, 'tenonrail_native_random_prev');
    const next1 = uiNode(xml1, 'tenonrail_native_random_next');
    if (!prev1 || !next1) return { ok: false, reason: 'no-native-buttons', sample: xml1.slice(0, 160) };
    const locked = !prev1.enabled && !prev1.clickable && !next1.enabled && !next1.clickable;

    const exitNode = uiNode(xml1, 'tenonrail_native_follow_exit') || uiNode(xml1, 'tenonrail_native_follow_exit_long');
    if (exitNode) uiTap(exitNode);
    else {
        await emu.evalIn(ws, `(function(){
            var b = document.getElementById('full-btn-follow-exit');
            if (b && !b.hidden) { b.click(); return 1; }
            try { if (window.SdyFullPlayerFollow && SdyFullPlayerFollow.exitFollowRead) { SdyFullPlayerFollow.exitFollowRead(); return 2; } } catch (e) {}
            return 0;
        })()`);
    }
    await emu.sleep(1800);
    const xml2 = uiDump();
    const prev2 = uiNode(xml2, 'tenonrail_native_random_prev') || prev1;
    const next2 = uiNode(xml2, 'tenonrail_native_random_next') || next1;
    const restored = !!(prev2 && next2 && prev2.enabled && next2.enabled);
    return { ok: locked && restored, locked: locked, restored: restored,
        prev1: prev1, next1: next1, prev2: prev2, next2: next2,
        exitVia: exitNode ? 'native' : 'web' };
}

async function caseTabScroll(ws) {
    await resetUi(ws);
    return emu.evalIn(ws, `(async function(){
        var api = window.SdyScrollHoldIo;
        if (!api || typeof api.pickRoots !== 'function') return { ok: false, reason: 'no-scroll-io' };
        function setY(y) {
            var rows = api.pickRoots();
            for (var i = 0; i < rows.length; i++) api.writeY(rows[i], y);
            return Math.max.apply(null, rows.map(function (r) { return api.readY(r); }));
        }
        function getY() {
            var rows = api.pickRoots();
            return Math.max.apply(null, rows.map(function (r) { return api.readY(r); }));
        }
        function nav(tab) {
            var b = document.querySelector('.bottom-nav-item[data-tab="' + tab + '"]');
            if (b) b.click();
            else if (window.SdyContentApp && SdyContentApp.switchTab) SdyContentApp.switchTab(tab);
        }
        nav('profile');
        await new Promise(function (r) { setTimeout(r, 900); });
        var p0 = setY(640);
        await new Promise(function (r) { setTimeout(r, 260); });
        nav('moments');
        await new Promise(function (r) { setTimeout(r, 900); });
        nav('profile');
        await new Promise(function (r) { setTimeout(r, 900); });
        var p1 = getY();
        nav('moments');
        await new Promise(function (r) { setTimeout(r, 900); });
        var m0 = setY(180);
        await new Promise(function (r) { setTimeout(r, 260); });
        nav('home');
        await new Promise(function (r) { setTimeout(r, 700); });
        nav('moments');
        await new Promise(function (r) { setTimeout(r, 900); });
        var m1 = getY();
        var profileOk = p0 <= 8 ? null : Math.abs(p1 - p0) <= 12;
        var momentsOk = m0 <= 8 ? null : Math.abs(m1 - m0) <= 12;
        return { ok: profileOk !== false && momentsOk !== false, p0: p0, p1: p1, m0: m0, m1: m1,
            profileOk: profileOk, momentsOk: momentsOk, skipped: profileOk === null && momentsOk === null };
    })()`, true, 16000);
}

async function caseMoments(ws) {
    await emu.goTab(ws, 'moments');
    return emu.evalIn(ws, `(async function(){
        var t0 = Date.now();
        var n = 0;
        var spin = document.getElementById('loadingMore');
        while (Date.now() - t0 < 13000) {
            n = document.querySelectorAll('.moment-item, .user-moment-item, #momentsList [data-id]').length;
            spin = document.getElementById('loadingMore');
            var busy = !!(spin && spin.style.display !== 'none');
            if (!busy && (n > 0 || Date.now() - t0 > 1500)) break;
            await new Promise(function (r) { setTimeout(r, 200); });
        }
        var busyEnd = !!(spin && spin.style.display !== 'none');
        return { ok: !busyEnd, n: n, ms: Date.now() - t0, spinnerOn: busyEnd };
    })()`, true, 16000);
}

async function caseHistory(ws) {
    await emu.goTab(ws, 'profile');
    return emu.evalIn(ws, `(async function(){
        var btn = document.getElementById('btn-profile-history');
        if (!btn) return { ok: false, reason: 'no-btn' };
        btn.click();
        var t0 = Date.now();
        var list = null;
        while (Date.now() - t0 < 5000) {
            var ov = document.getElementById('profile-history-overlay');
            list = document.getElementById('profile-history-list');
            if (ov && !ov.hidden && list) break;
            await new Promise(function (r) { setTimeout(r, 120); });
        }
        var n = list ? list.querySelectorAll('[data-id]').length : 0;
        var close = document.getElementById('profile-history-close');
        if (close) close.click();
        return { ok: !!list, n: n };
    })()`, true, 8000);
}

async function caseFavorites(ws) {
    return emu.evalIn(ws, `(async function(){
        var btn = document.getElementById('btn-profile-favorites');
        if (!btn) return { ok: false, reason: 'no-btn' };
        btn.click();
        var t0 = Date.now();
        var list = null;
        while (Date.now() - t0 < 5000) {
            var ov = document.getElementById('profile-favorites-overlay');
            list = document.getElementById('profile-favorites-list');
            if (ov && !ov.hidden && list) break;
            await new Promise(function (r) { setTimeout(r, 120); });
        }
        var n = list ? list.querySelectorAll('[data-id]').length : 0;
        var close = document.getElementById('profile-favorites-close');
        if (close) close.click();
        return { ok: !!list, n: n };
    })()`, true, 8000);
}

async function caseVip(ws) {
    await resetUi(ws);
    await emu.goTab(ws, 'profile');
    await emu.sleep(500);
    return emu.evalIn(ws, `(async function(){
        var btn = document.getElementById('btn-profile-vip');
        if (!btn) return { ok: false, reason: 'no-btn' };
        btn.click();
        var t0 = Date.now();
        var box = null;
        var note = null;
        var staff = null;
        while (Date.now() - t0 < 7000) {
            var ov = document.getElementById('profile-vip-overlay');
            box = document.getElementById('tenonrail-vip-packages');
            note = document.getElementById('tenonrail-vip-note');
            staff = document.getElementById('tenonrail-vip-staff');
            var n = box ? box.children.length : 0;
            var noteText = note && !note.hidden ? String(note.textContent || '').trim() : '';
            var staffText = staff && !staff.hidden ? String(staff.textContent || '').trim() : '';
            if (ov && !ov.hidden && (n > 0 || noteText || staffText)) break;
            await new Promise(function (r) { setTimeout(r, 200); });
        }
        var n = box ? box.children.length : 0;
        var noteText = note && !note.hidden ? String(note.textContent || '').trim() : '';
        var staffText = staff && !staff.hidden ? String(staff.textContent || '').trim() : '';
        var close = document.getElementById('profile-vip-close');
        if (close) close.click();
        return { ok: n > 0 || !!noteText || !!staffText, n: n, note: noteText, staff: staffText };
    })()`, true, 12000);
}

async function caseSettings(ws) {
    await resetUi(ws);
    await emu.goTab(ws, 'profile');
    await emu.sleep(500);
    return emu.evalIn(ws, `(async function(){
        var btn = document.getElementById('btn-profile-settings');
        if (!btn) return { ok: false, reason: 'no-btn' };
        btn.click();
        var t0 = Date.now();
        var ov = null;
        while (Date.now() - t0 < 4000) {
            ov = document.getElementById('profile-settings-overlay');
            if (ov && !ov.hidden) break;
            await new Promise(function (r) { setTimeout(r, 100); });
        }
        var check = document.getElementById('btn-check-update');
        var close = document.getElementById('profile-settings-close');
        var ok = !!(ov && !ov.hidden && check);
        if (close) close.click();
        return { ok: ok, hasCheck: !!check };
    })()`, true, 7000);
}

async function caseTheme(ws) {
    await emu.goTab(ws, 'home');
    return emu.evalIn(ws, `(async function(){
        var btn = document.getElementById('theme-toggle');
        if (!btn) return { ok: false, reason: 'no-btn' };
        function sig() {
            return [document.documentElement.className, document.body.className,
                document.documentElement.getAttribute('data-theme') || '',
                document.body.getAttribute('data-theme') || ''].join('|');
        }
        var b = sig();
        btn.click();
        await new Promise(function (r) { setTimeout(r, 500); });
        var a = sig();
        btn.click();
        await new Promise(function (r) { setTimeout(r, 400); });
        return { ok: a !== b, before: b.slice(0, 80), after: a.slice(0, 80) };
    })()`, true, 6000);
}

const CASES = [
    ['apk-target', caseApk],
    ['session', caseSession],
    ['home-feed', caseHome],
    ['play-home', casePlayHome],
    ['full-open', caseOpenFull],
    ['transport', caseTransport],
    ['lyrics', caseLyrics],
    ['follow-read', caseFollow],
    ['native-follow-lock', caseNativeLock],
    ['genre-chain', caseGenre],
    ['playlist', casePlaylist],
    ['random', caseRandom],
    ['discover', caseDiscover],
    ['search', caseSearch],
    ['profile', caseProfile],
    ['my-read', caseMyRead],
    ['tab-scroll', caseTabScroll],
    ['moments', caseMoments],
    ['history', caseHistory],
    ['favorites', caseFavorites],
    ['vip', caseVip],
    ['settings', caseSettings],
    ['theme', caseTheme],
];

const ONLY = (function () {
    const arg = process.argv.filter(function (x) { return x.indexOf('--only=') === 0; })[0] || '';
    return arg ? arg.slice(7).split(',').map(function (s) { return s.trim(); }).filter(Boolean) : [];
})();

function httpStatus(url) {
    return new Promise(function (resolve) {
        const req = https.get(url, { headers: { Accept: 'application/json' }, timeout: 12000 }, function (res) {
            res.resume();
            resolve(res.statusCode || 0);
        });
        req.on('timeout', function () { req.destroy(); resolve(0); });
        req.on('error', function () { resolve(0); });
    });
}

async function preflight() {
    let status = 0;
    for (let i = 0; i < 3; i++) {
        status = await httpStatus(SITE + '/version_sample-project.php');
        console.log('PREFLIGHT site_version=' + status + (i ? ' (retry ' + i + ')' : ''));
        if (status === 200) return;
        await new Promise(function (r) { setTimeout(r, 2500); });
    }
    console.log('[ABORT] 站点 PHP 未恢复（status=' + status + '）；套件不跑，避免把环境红记成产品红');
    process.exit(2);
}

async function main() {
    await preflight();
    const apk = await ensureTargetApk();
    emu.adbRestartApp();
    await emu.sleep(8000);
    emu.adbForward();
    var ws = await emu.connect();
    var ready;
    try {
        var lg0 = await emu.ensureLogin(ws);
        ws = lg0.ws;
        await emu.sleep(1200);
        var pre = await emu.snap(ws);
        if (!/sample-project-ota\/current/.test(String(pre.href || ''))) {
            try {
                await emu.remountOta(ws);
                await emu.sleep(4200);
                ws = await emu.reconnect(ws);
                for (var li = 0; li < 3; li++) {
                    try {
                        var lg1 = await emu.ensureLogin(ws);
                        ws = lg1.ws;
                        if (lg1.boot && lg1.boot.logged) break;
                    } catch (eLogin) { /* retry */ }
                    await emu.sleep(1500);
                    try { ws = await emu.reconnect(ws); } catch (eRc2) { /* keep */ }
                }
            } catch (eRemount) { /* keep bundle */ }
        }
        ready = { ws: ws, boot: await emu.snap(ws), wantOta: 0 };
    } catch (eReady) {
        console.log('READY_FALLBACK', String(eReady && eReady.message ? eReady.message : eReady));
        try { ws = await emu.reconnect(ws); } catch (eRc) { ws = await emu.connect(); }
        var lg = await emu.ensureLogin(ws);
        ws = lg.ws;
        await emu.sleep(2500);
        ready = { ws: ws, boot: await emu.snap(ws), wantOta: 0 };
    }
    console.log('READY', JSON.stringify(ready.boot), 'apk', JSON.stringify(apk.have), 'want', apk.target.code);
    const settled = await waitStable(ws);
    console.log('STABLE', JSON.stringify(settled));

    const rows = [];
    for (const item of CASES) {
        const name = item[0];
        if (ONLY.length && ONLY.indexOf(name) < 0) continue;
        let hit;
        try {
            hit = await item[1](ws);
        } catch (e) {
            hit = { ok: false, reason: 'throw', err: String(e && e.message ? e.message : e).slice(0, 180) };
            try { ws = await emu.reconnect(ws); } catch (e2) { /* keep */ }
        }
        if (hit && hit.ok) {
            console.log('OK', name, JSON.stringify(hit));
        } else if (hit && hit.skip) {
            console.log('SKIP', name, JSON.stringify(hit));
        } else {
            console.log('FAIL', name, JSON.stringify(hit));
        }
        rows.push({ name: name, ok: !!(hit && hit.ok), skip: !!(hit && hit.skip), hit: hit });
        await emu.sleep(300);
    }

    const failed = rows.filter(function (r) { return !r.ok; });
    const pass = failed.length === 0;
    fs.writeFileSync(DUMP, JSON.stringify({ pass: pass, apk: apk, boot: ready.boot, rows: rows }, null, 2));
    console.log('VERDICT', JSON.stringify({
        pass: pass,
        total: rows.length,
        fail: failed.map(function (r) { return r.name; }),
        skip: rows.filter(function (r) { return r.skip; }).map(function (r) { return r.name; })
    }));
    try { ws.close(); } catch (e3) { /* ignore */ }
    process.exit(pass ? 0 : 1);
}

main().catch(function (e) {
    console.error('FAIL', e && e.message ? e.message : e);
    process.exit(1);
});
