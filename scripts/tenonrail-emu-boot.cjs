#!/usr/bin/env node
/**
 * 模拟器基础准备：登录、点设置检查更新/刷新、点立即安装并装新壳、热更到线上解压号。
 *
 *   node scripts/tenonrail-emu-boot.cjs
 *
 * 禁止挂进 ota-only / deploy:fast。日常金路径见 tenonrail-emu-daily.cjs。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const emu = require('./tenonrail-emu-cdp.cjs');

const DUMP = path.join(__dirname, '..', '.tmp-emu-boot.json');

(async () => {
    emu.adbRestartApp();
    await emu.sleep(8000);
    emu.adbForward();
    var ws = await emu.connect();
    const ready = await emu.ensureReady(ws);
    const report = {
        pass: !!(ready && ready.boot && Number(ready.boot.ota || 0) >= Number(ready.wantOta || 0)
            && /tenonrail-ota\/current/.test(String(ready.boot.href || ''))),
        wantOta: ready.wantOta,
        boot: ready.boot,
        apk: ready.apk || null,
    };
    fs.writeFileSync(DUMP, JSON.stringify(report, null, 2));
    console.log('BOOT_OK', JSON.stringify({
        pass: report.pass,
        ota: ready.boot.ota,
        want: ready.wantOta,
        href: ready.boot.href,
        apk: ready.apk && { have: ready.apk.have, want: ready.apk.want, did: ready.apk.did },
    }));
    try { ready.ws && ready.ws.close(); } catch (e1) { /* ignore */ }
    process.exit(report.pass ? 0 : 1);
})().catch((e) => {
    console.error('FAIL', e && e.message ? e.message : e);
    process.exit(1);
});
