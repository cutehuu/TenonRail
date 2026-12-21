/**
 * 模拟器 CDP：adb 转发、登录、等页上 ota 对齐线上解压号。
 * 日常 / 秒出声脚本共用。禁止挂进 deploy 管线。
 */
'use strict';
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();

const http = require('http');
const https = require('https');
const { spawnSync } = require('child_process');
const path = require('path');
const { resolveRegressionAccounts } = require('../regression/lib/login-http.cjs');

const ADB = process.env.ANDROID_HOME
    ? path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb.exe')
    : 'G:\\Android\\Sdk\\platform-tools\\adb.exe';
const SERIAL = process.env.SDY_EMU_SERIAL || 'emulator-5554';
const MANIFEST = 'https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/api/native-ota-manifest.php';

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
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

function httpsJson(url) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { Accept: 'application/json' } }, (res) => {
            let b = '';
            res.on('data', (c) => { b += c; });
            res.on('end', () => {
                try { resolve(JSON.parse(b)); } catch (e) { reject(e); }
            });
        }).on('error', reject);
    });
}

async function liveOtaRev() {
    /* 2026-11-24（实测真缺口）：动态 manifest 会落后（实测 API 1795369272 / static 1795497092），
       只看 API 就会让设备永远停在旧内容上，断言自然全红。取两者最大值。 */
    const base = 'https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase');
    const cands = [MANIFEST, base + '/app/mobile/native/manifest.json'];
    let best = 0;
    for (let i = 0; i < cands.length; i += 1) {
        try {
            const j = await httpsJson(cands[i]);
            const rev = Number((j && j.revision) || 0);
            if (rev > best) best = rev;
        } catch (eOne) { /* 取不到就试下一个 */ }
    }
    if (!best) throw new Error('no-live-ota');
    return best;
}

function evalIn(ws, expr, awaitPromise, timeoutMs) {
    const id = Math.floor(Math.random() * 1e9);
    return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('cdp-timeout')), timeoutMs || 25000);
        const onMsg = (ev) => {
            let msg;
            try { msg = JSON.parse(ev.data); } catch (e0) { return; }
            if (msg.id !== id) return;
            clearTimeout(t);
            ws.removeEventListener('message', onMsg);
            if (msg.error) reject(new Error(JSON.stringify(msg.error)));
            else resolve(msg.result && msg.result.result ? msg.result.result.value : msg.result);
        };
        ws.addEventListener('message', onMsg);
        ws.send(JSON.stringify({
            id: id,
            method: 'Runtime.evaluate',
            params: { expression: expr, returnByValue: true, awaitPromise: !!awaitPromise },
        }));
    });
}

function adb(args) {
    return spawnSync(ADB, args, { encoding: 'utf8' });
}

function adbRestartApp() {
    adb(['-s', SERIAL, 'shell', 'am', 'force-stop', 'com.sample-project.app']);
    adb(['-s', SERIAL, 'shell', 'am', 'start', '-n', 'com.sample-project.app/.MainActivity']);
}

/* 2026-11-24：签名不一致时测试机正路＝先卸再装（见 tenonrail-emu-apk.ensure）。 */
function adbUninstall() {
    return adb(['-s', SERIAL, 'uninstall', 'com.sample-project.app']);
}

function adbForward() {
    const devices = adb(['devices']);
    if (!/emulator-\d+\s+device/.test(devices.stdout || '')) {
        throw new Error('no-emulator');
    }
    const pid = String(adb(['-s', SERIAL, 'shell', 'pidof', 'com.sample-project.app']).stdout || '').trim();
    if (!pid) throw new Error('app-not-running');
    adb(['-s', SERIAL, 'forward', 'tcp:9223', 'localabstract:webview_devtools_remote_' + pid]);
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
    try { if (prev) prev.close(); } catch (e1) { /* ignore */ }
    await sleep(2000);
    var i;
    for (i = 0; i < 10; i++) {
        try { return await connect(); } catch (e2) { await sleep(1200); }
    }
    throw new Error('reconnect-fail');
}

async function snap(ws) {
    return evalIn(ws, `(function(){
        var u = (window.SDY_BOOTSTRAP && SDY_BOOTSTRAP.user) || {};
        return {
            user: u.username || '',
            logged: !!u.logged_in,
            level: String(u.user_level || u.level || ''),
            hasD: !!(window.SdyPlayDirectFetch && SdyPlayDirectFetch.admit),
            href: String(location.href).slice(0, 120),
            ota: String(window.__SDY_OTA_REVISION__ || (window.localStorage && localStorage.getItem('sample-project_ota_revision_v1')) || '')
        };
    })()`);
}

function ownerAccount() {
    const accounts = resolveRegressionAccounts();
    return accounts.find((a) => a.label === 'secondary') || accounts[1] || accounts[0];
}

/* 2026-11-24（实测：站长号 primary 能登、secondary 在 App 内登不上）：
   判据应当是「拿到一个真实登录态」，不是「必须是某个账号」。
   所以：已在任一在册账号上 ⇒ 直接算登录；否则按顺序逐个试，谁先成功用谁。 */
function accountsAll() {
    const list = resolveRegressionAccounts() || [];
    return list.filter(function (a) { return a && a.username && a.password; });
}
function accountOfUser(name) {
    const u = String(name || '');
    return accountsAll().filter(function (a) { return a.username === u; })[0] || null;
}

async function loginOwner(ws, accIn) {
    const acc = accIn || ownerAccount();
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
        var t0 = Date.now();
        var user = (window.SDY_BOOTSTRAP && SDY_BOOTSTRAP.user) || {};
        while (Date.now() - t0 < 10000) {
            user = (window.SDY_BOOTSTRAP && SDY_BOOTSTRAP.user) || {};
            if (user.logged_in) return { ok: true, user: user.username || '', ms: Date.now() - t0 };
            await new Promise(function(r){ setTimeout(r, 200); });
        }
        return { ok: false, reason: 'login-timeout', user: user.username || '' };
    })()`, true, 30000);
}

/* 2026-11-24（实测）：遮罩弹窗那条路在模拟器里会超时，但产品自己的会话落地路径是好的——
   直接 POST api/login.php，再把返回交给 `SdyNativeAuth.handleLoginResult`（App 原生登录后走的同一段代码）。
   弹窗失败时用它兜底，不是绕开产品逻辑。 */
async function loginViaApi(ws, accIn) {
    const acc = accIn || ownerAccount();
    if (!acc) throw new Error('no-owner-account');
    const js = `(async function(){
        /* 刚安装/刚启动时 SdyNativeAuth 还没挂上，等它就绪再登录（实测 api-state-empty 的根因之一） */
        for (var w = 0; w < 60; w += 1) {
            if (window.SdyNativeAuth && typeof SdyNativeAuth.handleLoginResult === 'function') break;
            await new Promise(function (z) { setTimeout(z, 250); });
        }
        var b = window.SDY_BOOTSTRAP || {};
        var base = String(b.api_base || 'https://${SDY_HOST}' + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase'));
        try {
            var fd = new FormData();
            fd.append('username', ${JSON.stringify(String(acc.username))});
            fd.append('password', ${JSON.stringify(String(acc.password))});
            var res = await fetch(base + '/api/login.php', { method: 'POST', body: fd, credentials: 'include' });
            var j = await res.json();
            if (!j || j.success !== true) return { ok: false, reason: 'api-fail:' + String((j && j.message) || res.status) };
            if (window.SdyNativeAuth && typeof SdyNativeAuth.handleLoginResult === 'function') {
                await SdyNativeAuth.handleLoginResult(j);
            }
            await new Promise(function (z) { setTimeout(z, 1200); });
            var u = ((window.SDY_BOOTSTRAP || {}).user || {});
            return { ok: !!u.logged_in, reason: u.logged_in ? 'api-ok' : 'api-state-empty', user: u.username || '' };
        } catch (e) {
            return { ok: false, reason: 'api-exc:' + String((e && e.message) || e).slice(0, 80) };
        }
    })()`;
    return evalIn(ws, js, true, 40000);
}

/* 2026-11-24（实测）：App 冷启停在隐私启动门（`#privacy-gate` 可见、`#privacy-accept` 可点），
   停在门上的页面里没有应用外壳 ⇒ 没有 SdyNativeAuth ⇒ 登录请求成功也落不了会话。
   测试机正路 = 像用户一样点「我同意」，再等 `location.href` 进入 `app/sample-project/`。 */
async function passBootGate(ws) {
    const js = `(async function(){
        var out = { href: String(location.href), clicked: false };
        var gate = document.getElementById('privacy-gate');
        var btn = document.getElementById('privacy-accept');
        if (gate && !gate.hidden && btn) {
            btn.click();
            out.clicked = true;
        }
        var t0 = Date.now();
        while (Date.now() - t0 < 25000) {
            if (String(location.href).indexOf('app/sample-project') >= 0) {
                out.href = String(location.href);
                out.entered = true;
                return out;
            }
            await new Promise(function (r) { setTimeout(r, 300); });
        }
        out.href = String(location.href);
        out.entered = false;
        return out;
    })()`;
    return evalIn(ws, js, true, 40000);
}

async function ensureLogin(ws) {
    /* 先在启动门上把「我同意」点掉，再等进入应用页；没有门时这一步是空转 */
    try {
        const gate = await passBootGate(ws);
        if (gate && gate.clicked) {
            await sleep(800);
            ws = await reconnect(ws);
        }
    } catch (eGate) { /* 门不存在/接口不支持都不算失败，继续走登录 */ }
    var boot = await snap(ws);
    /* 已登录且是任一在册账号 ⇒ 直接用（不再强切到 secondary） */
    if (boot.logged && accountOfUser(boot.user)) return { ws: ws, boot: boot };
    const accs = accountsAll();
    if (!accs.length) throw new Error('no-owner-account');
    let lastErr = null;
    for (let i = 0; i < accs.length; i += 1) {
        const acc = accs[i];
        try {
            const login = await loginOwner(ws, acc);
            if (login && login.ok) {
                ws = await reconnect(ws);
                boot = await snap(ws);
                if (boot.logged && boot.user === acc.username) return { ws: ws, boot: boot };
            }
            /* 弹窗路失败/状态不齐 ⇒ 用产品自己的 handleLoginResult 兜底（实测这条路稳） */
            lastErr = (login && login.reason) || 'not-ok';
            const viaApi = await loginViaApi(ws, acc);
            if (viaApi && viaApi.ok) {
                ws = await reconnect(ws);
                boot = await snap(ws);
                if (boot.logged && boot.user === acc.username) return { ws: ws, boot: boot };
                lastErr = 'api-state-not-synced:' + String(boot.user || '');
            } else {
                lastErr = 'api:' + String((viaApi && viaApi.reason) || 'not-ok');
            }
        } catch (eTry) {
            lastErr = String((eTry && eTry.message) || eTry);
        }
    }
    throw new Error('login-fail(' + accs.length + ' 个账号都试过；最后：' + lastErr + ')');
}

function kickOtaExpr() {
    return `(function(){
        var A = window.TenonRailNativeApp || {};
        if (A.checkOtaHotUpdate) A.checkOtaHotUpdate({ force: true, reloadAfter: true, from: 'settings-tap' });
        if (A.hasPendingOtaReload && A.hasPendingOtaReload() && A.reloadAppliedOta) {
            A.reloadAppliedOta({ from: 'settings-tap' });
        }
        return true;
    })()`;
}

async function openSettings(ws) {
    return evalIn(ws, `(async function(){
        var tab = document.querySelector('.bottom-nav-item[data-tab="profile"]');
        if (tab) tab.click();
        await new Promise(function(r){ setTimeout(r, 500); });
        var set = document.getElementById('btn-profile-settings');
        if (set) set.click();
        await new Promise(function(r){ setTimeout(r, 400); });
        var panel = document.getElementById('profile-settings-overlay');
        return {
            panel: !!(panel && !panel.hidden),
            hasCheck: !!document.getElementById('btn-check-update'),
            hasReload: !!document.querySelector('[data-tenonrail-ota-reload]')
        };
    })()`, true);
}

async function tapOtaRefresh(ws) {
    const opened = await openSettings(ws);
    const hit = await evalIn(ws, `(function(){
        var reload = document.querySelector('[data-tenonrail-ota-reload]');
        if (reload) { reload.click(); return { via: 'reload-btn' }; }
        var check = document.getElementById('btn-check-update');
        if (check) { check.click(); return { via: 'check-update' }; }
        return { via: 'none' };
    })()`);
    console.log('OTA_TAP', JSON.stringify(opened), JSON.stringify(hit));
    return { opened: opened, hit: hit };
}

async function otaStatus(ws) {
    return evalIn(ws, `(function(){
        var A = window.TenonRailNativeApp || {};
        var last = '';
        try { last = sessionStorage.getItem('sample-project_ota_last_run_v1') || ''; } catch (eL) {}
        return {
            checking: !!(A.isOtaHotChecking && A.isOtaHotChecking()),
            pending: !!(A.hasPendingOtaReload && A.hasPendingOtaReload()),
            prog: A.getOtaDownloadProgress ? A.getOtaDownloadProgress() : null,
            last: String(last).slice(0, 280),
            remote: String(window.__SDY_OTA_REMOTE_REV__ || ''),
            bootRev: String(window.__SDY_PAGE_BOOT_REV__ || ''),
            href: String(location.href).slice(0, 120),
            hasReload: !!document.querySelector('[data-tenonrail-ota-reload]'),
            native: !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()),
            apkDlg: (function(){
                var d = document.getElementById('tenonrail-apk-required-dialog');
                return !!(d && !d.hidden);
            })()
        };
    })()`);
}

async function hardRestart() {
    adbRestartApp();
    await sleep(8000);
    adbForward();
    return connect();
}

async function remountOta(ws) {
    return evalIn(ws, `(function(){
        var href = String(location.href || '');
        if (/sample-project-ota\\/current/.test(href)) return { via: 'already' };
        var A = window.TenonRailNativeApp || {};
        if (A.hasPendingOtaReload && A.hasPendingOtaReload() && A.reloadAppliedOta) {
            A.reloadAppliedOta({ from: 'settings-tap' });
            return { via: 'pending' };
        }
        location.replace('https://localhost/_capacitor_file_/data/user/0/com.sample-project.app/files/sample-project-ota/current/index.html');
        return { via: 'replace' };
    })()`);
}

async function waitOta(ws, wantRev) {
    var boot = await snap(ws);
    var i;
    var st;
    for (i = 0; i < 40; i++) {
        if (i === 0 || i === 8 || i === 16) {
            try { wantRev = await liveOtaRev(); } catch (eLive) { /* keep */ }
        }
        if (Number(boot.ota || 0) >= wantRev && /sample-project-ota\/current/.test(String(boot.href || ''))) {
            return { ws: ws, boot: boot, wantRev: wantRev };
        }
        if (Number(boot.ota || 0) >= wantRev && !/sample-project-ota\/current/.test(String(boot.href || '')) && (i === 0 || i === 4 || i === 12)) {
            try {
                const jump = await remountOta(ws);
                console.log('OTA_REMOUNT', JSON.stringify(jump));
                await sleep(3000);
                ws = await reconnect(null);
                boot = await snap(ws);
                continue;
            } catch (eJump) { /* keep waiting */ }
        }
        if (i === 0 || i === 3 || i === 10 || i === 20) {
            try { await tapOtaRefresh(ws); } catch (eTap) { await evalIn(ws, kickOtaExpr()); }
        }
        if (i === 12 || i === 24) {
            console.log('OTA_RESTART', i);
            ws = await hardRestart();
            var login = await ensureLogin(ws);
            ws = login.ws;
            boot = login.boot;
            continue;
        }
        await sleep(4000);
        try { boot = await snap(ws); } catch (e3) {
            ws = await reconnect(null);
            boot = await snap(ws);
        }
        if (i % 5 === 4) {
            try { st = await otaStatus(ws); } catch (eSt) { st = { err: String(eSt && eSt.message || eSt) }; }
            if (st && Number(st.remote || 0) > wantRev) wantRev = Number(st.remote);
            console.log('OTA_WAIT', i + 1, JSON.stringify(boot), 'want', wantRev, JSON.stringify(st));
            if (st && st.hasReload) {
                try { await tapOtaRefresh(ws); } catch (eRl) { /* next loop */ }
            }
            if (st && st.apkDlg) {
                try {
                    const apk = require('./tenonrail-emu-apk.cjs');
                    await apk.tapInstallOk({ evalIn: evalIn }, ws);
                } catch (eApk) { /* ensureReady 已装壳 */ }
            }
        }
    }
    if (Number(boot.ota || 0) < wantRev) throw new Error('ota-stale:' + (boot.ota || '0') + '<' + wantRev);
    if (!/sample-project-ota\/current/.test(String(boot.href || ''))) throw new Error('ota-href:' + (boot.href || ''));
    return { ws: ws, boot: boot, wantRev: wantRev };
}

async function ensureReady(ws) {
    const login = await ensureLogin(ws);
    ws = login.ws;
    const apk = require('./tenonrail-emu-apk.cjs');
    const inst = await apk.ensure(module.exports, ws);
    ws = inst.ws;
    const want = await liveOtaRev();
    console.log('LIVE_OTA', want, 'PAGE', (await snap(ws)).ota, 'APK', inst.have, inst.want);
    const ready = await waitOta(ws, want);
    var d;
    for (d = 0; d < 20 && !(ready.boot && ready.boot.hasD); d++) {
        await sleep(500);
        try { ready.boot = await snap(ready.ws); } catch (eD) {
            ready.ws = await reconnect(null);
            ready.boot = await snap(ready.ws);
        }
    }
    if (!ready.boot.hasD) throw new Error('no-direct-fetch');
    var relog = await ensureLogin(ready.ws);
    ready.ws = relog.ws;
    ready.boot = relog.boot;
    for (d = 0; d < 20; d++) {
        var parts = await evalIn(ready.ws, `(function(){
            return !!(window.SdyPlayDirectFetch && window.SdyCatalogIndex && window.SdyMiniPlaylistWindow);
        })()`);
        if (parts) break;
        await sleep(400);
    }
    ready.boot = await snap(ready.ws);
    if (!ready.boot.logged) throw new Error('login-fail');
    ready.wantOta = ready.wantRev || want;
    ready.apk = inst;
    return ready;
}

async function closePlayer(ws) {
    await evalIn(ws, `(function(){
        var c = document.getElementById('full-player-close');
        if (c) c.click();
        var q = document.getElementById('mini-queue-sheet');
        if (q && q.classList.contains('is-open')) {
            var btn = document.getElementById('mini-playlist');
            if (btn) btn.click();
        }
        return true;
    })()`);
    await sleep(400);
}

async function goTab(ws, tab) {
    const tabLit = JSON.stringify(tab);
    return evalIn(ws, `(async function(){
        var sel = ${tabLit} === 'random'
            ? '.bottom-nav-item[data-action="random"]'
            : '.bottom-nav-item[data-tab="' + ${tabLit} + '"]';
        var btn = document.querySelector(sel);
        if (btn) btn.click();
        else if (${tabLit} !== 'random' && window.SdyContentApp && SdyContentApp.switchTab) {
            SdyContentApp.switchTab(${tabLit});
        }
        if (${tabLit} === 'home' && window.SdyHomeShell && SdyHomeShell.goToPage) {
            SdyHomeShell.goToPage('recommend', false);
        }
        await new Promise(function(r){ setTimeout(r, 900); });
        return { tab: ${tabLit}, cls: document.body.className.slice(0, 80) };
    })()`, true);
}

module.exports = {
    adbUninstall: adbUninstall,
    ADB: ADB,
    SERIAL: SERIAL,
    MANIFEST: MANIFEST,
    sleep: sleep,
    evalIn: evalIn,
    liveOtaRev: liveOtaRev,
    adbRestartApp: adbRestartApp,
    adbForward: adbForward,
    connect: connect,
    reconnect: reconnect,
    snap: snap,
    ensureReady: ensureReady,
    closePlayer: closePlayer,
    goTab: goTab,
    tapOtaRefresh: tapOtaRefresh,
    waitOta: waitOta,
    remountOta: remountOta,
    otaStatus: otaStatus,
    evalIn: evalIn,
    httpsJson: httpsJson,
    ensureLogin: ensureLogin,
    hardRestart: hardRestart,
};
