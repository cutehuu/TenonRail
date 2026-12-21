/**
 * 模拟器装新壳：点「立即安装」，再 adb install 官方 sample-project.apk。
 * 基础 boot / 日常脚本共用。禁止挂进 deploy。
 */
'use strict';

const fs = require('fs');
const https = require('https');
const path = require('path');
const { spawnSync } = require('child_process');

const SDY_HOST = require('./lib/tenonrail-project-config.cjs').get(undefined, 'server.host');
const APK_URL = 'https://' + SDY_HOST + '/' + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.apkName');
const DEST = path.join(__dirname, '..', '.tmp-emu-sample-project.apk');
const VER_URLS = [
    'https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/version_sample-project.php',
    'https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/api/version_sample-project.php',
];

function adb(emu, args) {
    return spawnSync(emu.ADB, ['-s', emu.SERIAL].concat(args), {
        encoding: 'utf8',
        timeout: 180000,
    });
}

function installedCode(emu) {
    const out = String(adb(emu, ['shell', 'dumpsys', 'package', 'com.sample-project.app']).stdout || '');
    const m = out.match(/versionCode=(\d+)/);
    return m ? Number(m[1]) : 0;
}

async function liveApkCode(httpsJson) {
    /* 2026-11-24（主人问「有新包为什么不点安装」的答案）：
       站点把两个通道分开报——`version_code` 是**正式版**（由站长手动切，故意停在旧号），
       `beta_version_code` 才是**内测/热更**那条腿。模拟器装的是内测包，所以 want 必须看 beta；
       只看 `version_code` 就会得出「已是最新」，永远不装新包（实测 703 装不装 704 就是这个原因）。 */
    var i;
    for (i = 0; i < VER_URLS.length; i++) {
        try {
            const j = await httpsJson(VER_URLS[i]);
            const beta = Number((j && (j.beta_version_code || j.betaVersionCode)) || 0);
            const stable = Number((j && (j.version_code || j.versionCode)) || 0);
            const n = beta || stable;
            if (n) return n;
        } catch (e1) { /* next */ }
    }
    return 0;
}

function followGet(url, hops) {
    return new Promise((resolve, reject) => {
        if (hops > 5) return reject(new Error('apk-redirect'));
        https.get(url, { headers: { Accept: '*/*' } }, (res) => {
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

async function downloadOfficial() {
    const res = await followGet(APK_URL, 0);
    if (res.statusCode !== 200) {
        res.resume();
        throw new Error('apk-http-' + res.statusCode);
    }
    await new Promise((resolve, reject) => {
        const f = fs.createWriteStream(DEST);
        res.pipe(f);
        f.on('finish', () => f.close(resolve));
        f.on('error', reject);
    });
    const st = fs.statSync(DEST);
    if (!st.size || st.size < 1000000) throw new Error('apk-tiny:' + st.size);
    return { path: DEST, bytes: st.size };
}

function installFile(emu, file) {
    adb(emu, ['shell', 'settings', 'put', 'global', 'verifier_verify_adb_installs', '0']);
    const r = adb(emu, ['install', '-r', '-g', file]);
    return {
        status: r.status,
        out: String(r.stdout || '').slice(0, 240),
        err: String(r.stderr || '').slice(0, 240),
    };
}

async function tapInstallOk(emu, ws) {
    return emu.evalIn(ws, `(function(){
        var ok = document.getElementById('tenonrail-apk-required-ok');
        if (ok) { ok.click(); return { via: 'install-ok' }; }
        var A = window.TenonRailNativeApp || {};
        if (A.installLatestApk) { A.installLatestApk(); return { via: 'api' }; }
        return { via: 'none' };
    })()`);
}

async function ensure(emu, ws) {
    const want = await liveApkCode(emu.httpsJson);
    const have = installedCode(emu);
    console.log('APK_HAVE', have, 'APK_WANT', want);
    if (want && have >= want) return { ws: ws, have: have, want: want, did: false };
    if (!want) {
        var dlg = false;
        try { dlg = !!(ws && (await emu.otaStatus(ws)).apkDlg); } catch (eDlg) { dlg = false; }
        if (!dlg) return { ws: ws, have: have, want: 0, did: false };
    }
    if (ws) {
        try {
            const st = await emu.otaStatus(ws);
            if (st && st.apkDlg) {
                const tap = await tapInstallOk(emu, ws);
                console.log('APK_TAP', JSON.stringify(tap));
            }
        } catch (eTap) { console.log('APK_TAP_FAIL', String(eTap && eTap.message || eTap)); }
    }
    console.log('APK_DL', APK_URL);
    const pack = await downloadOfficial();
    console.log('APK_BYTES', pack.bytes);
    const inst = installFile(emu, pack.path);
    console.log('APK_INSTALL', JSON.stringify(inst));
    /* 2026-11-24（实测）：模拟器里装的是另一把签名的包时会报
       `INSTALL_FAILED_UPDATE_INCOMPATIBLE: signatures do not match`。
       测试机正路 = 先卸再装（不是放弃测试），卸完重下一次再装。 */
    const sigMismatch = inst.status !== 0
        && /INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/i.test(String(inst.out || '') + String(inst.err || ''));
    if (sigMismatch) {
        console.log('APK_UNINSTALL 签名不一致，先卸旧包再装');
        const un = emu.adbUninstall ? emu.adbUninstall() : null;
        console.log('APK_UNINSTALL_RESULT', JSON.stringify(un));
        const retry = installFile(emu, pack.path);
        console.log('APK_INSTALL_RETRY', JSON.stringify(retry));
        if (retry.status !== 0 && !/Success/i.test(retry.out + retry.err)) {
            throw new Error('apk-install-fail(签名不一致且卸载重装仍失败)');
        }
    } else if (inst.status !== 0 && !/Success/i.test(inst.out + inst.err)) {
        throw new Error('apk-install-fail');
    }
    ws = await emu.hardRestart();
    const login = await emu.ensureLogin(ws);
    return { ws: login.ws, have: installedCode(emu), want: want, did: true };
}

module.exports = {
    APK_URL: APK_URL,
    installedCode: installedCode,
    liveApkCode: liveApkCode,
    tapInstallOk: tapInstallOk,
    ensure: ensure,
};
