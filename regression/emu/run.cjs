#!/usr/bin/env node
'use strict';
/**
 * 模拟器套件统一入口。
 *
 *   node regression/emu/run.cjs --list
 *   node regression/emu/run.cjs --suite=daily
 *   node regression/emu/run.cjs --suite=home --grid=5
 *   node regression/emu/run.cjs --suite=stress --stress=100 --next=50
 *   node regression/emu/run.cjs --case=home/next
 *
 * 分类：ready / home / player / playlist / random / follow / social / stress
 * daily = ready+home+player+playlist+random+follow+social
 * all   = 全部分类（不含 stress；stress 单跑）
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawnSync } = require('child_process');
const D = require('./lib/device.cjs');
const R = require('./lib/report.cjs');
const { resolveRegressionAccounts } = require('../lib/login-http.cjs');

const ROOT = path.join(__dirname, '..', '..');
const SITE = 'https://example.com/your-project';
const APK_TMP = path.join(ROOT, '.tmp-emu-tenonrail.apk');

const SUITES = [
    require('./suites/ready.cjs'),
    require('./suites/home.cjs'),
    require('./suites/player.cjs'),
    require('./suites/playlist.cjs'),
    require('./suites/random.cjs'),
    require('./suites/follow.cjs'),
    require('./suites/social.cjs'),
    require('./suites/stress.cjs'),
    require('./suites/golden.cjs'),
    require('./suites/legacy.cjs')
];
const BY_ID = {};
SUITES.forEach(function (s) { BY_ID[s.id] = s; });

function arg(name, dflt) {
    const hit = process.argv.filter(function (x) { return x.indexOf('--' + name + '=') === 0; })[0];
    return hit ? hit.slice(name.length + 3) : dflt;
}
function has(name) {
    return process.argv.some(function (x) { return x === '--' + name || x.indexOf('--' + name + '=') === 0; });
}

const DAILY = ['ready', 'home', 'player', 'playlist', 'random', 'follow', 'social'];
const DOMAINS = {
    home: { suites: ['ready', 'home'] },
    player: { suites: ['ready', 'home', 'player'], cases: { home: ['recommended-tap', 'buttons'] } },
    playlist: { suites: ['ready', 'playlist', 'player'], cases: { player: ['open'] } },
    random: { suites: ['ready', 'random', 'player'], cases: { player: ['open'] } },
    follow: { suites: ['ready', 'follow', 'player'], cases: { player: ['open'] } },
    social: { suites: ['ready', 'social'] },
    search: { suites: ['ready', 'social'], cases: { social: ['search'] } },
    moments: { suites: ['ready', 'social'], cases: { social: ['moments'] } },
    profile: { suites: ['ready', 'social'], cases: { social: ['profile', 'history', 'favorites', 'vip', 'settings', 'theme'] } },
    discover: { suites: ['ready', 'social'], cases: { social: ['discover'] } },
    ready: { suites: ['ready'] }
};

function buildPlan() {
    const level = String(arg('level', ''));
    if (level === 'none') return { none: true, level: level };
    if (level === 'domain') {
        const d = String(arg('domain', ''));
        const p = DOMAINS[d];
        if (!p) {
            console.error('unknown --domain=' + d + '；可选：' + Object.keys(DOMAINS).join('/'));
            process.exit(2);
        }
        return { suites: p.suites, cases: p.cases || {}, level: level, domain: d };
    }
    if (level === 'complete') return { suites: DAILY.slice(), cases: {}, level: level };
    if (level === 'full') return { suites: DAILY.concat(['stress']), cases: {}, level: level, full: true };
    const suite = String(arg('suite', 'daily'));
    if (suite === 'all') return { suites: DAILY.slice(), cases: {}, level: 'all' };
    if (suite === 'daily') return { suites: DAILY.slice(), cases: {}, level: 'daily' };
    if (BY_ID[suite]) return { suites: [suite], cases: {}, level: 'suite' };
    console.error('unknown --suite=' + suite);
    process.exit(2);
}

function targetShell() {
    const src = fs.readFileSync(path.join(require('../lib/product-root.cjs').baseFor(ROOT, 'includes/tenonrail_app_version.php'), 'includes', 'tenonrail_app_version.php'), 'utf8');
    return {
        code: Number((src.match(/'version_code'\s*=>\s*(\d+)/) || [])[1] || 0),
        name: String((src.match(/'version_name'\s*=>\s*'([^']+)'/) || [])[1] || '')
    };
}

function installedShell() {
    const out = String(D.adb(['shell', 'dumpsys', 'package', 'com.tenonrail.app']).stdout || '');
    return {
        code: Number((out.match(/versionCode=(\d+)/) || [])[1] || 0),
        name: String((out.match(/versionName=([^\s]+)/) || [])[1] || '')
    };
}

function followGet(url, hops) {
    return new Promise(function (resolve, reject) {
        if (hops > 6) return reject(new Error('apk-redirect'));
        https.get(url, { headers: { Accept: '*/*', 'User-Agent': 'TenonRailEmu/1.0' } }, function (res) {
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

async function installTarget(target) {
    const have = installedShell();
    if (have.code >= target.code || String(arg('install', 'auto')) === 'skip') return { have: have, did: false };
    console.log('APK_INSTALL', target.code, target.name, 'have', have.code);
    const res = await followGet(SITE + '/tenonrail.apk?v=' + target.code, 0);
    if (res.statusCode !== 200) { res.resume(); throw new Error('apk-http-' + res.statusCode); }
    await new Promise(function (resolve, reject) {
        const f = fs.createWriteStream(APK_TMP);
        res.pipe(f);
        f.on('finish', function () { f.close(resolve); });
        f.on('error', reject);
    });
    D.adb(['shell', 'settings', 'put', 'global', 'verifier_verify_adb_installs', '0']);
    const inst = D.adb(['install', '-r', '-g', APK_TMP]);
    const text = String(inst.stdout || '') + String(inst.stderr || '');
    if (inst.status !== 0 && !/Success/i.test(text)) throw new Error('apk-install-fail');
    return { have: installedShell(), did: true };
}

function httpStatus(url, timeoutMs) {
    /* 宿主 HTTPS 出口被封、guest 仍可用的环境：用 HTTP 301 判站点存活，仅测试准入。 */
    if (process.env.TENONRAIL_EMU_HTTP_ALIVE === '1' && /^https:/i.test(url)) {
        const http = require('http');
        const plain = url.replace(/^https:/i, 'http:');
        return new Promise(function (resolve) {
            const req = http.get(plain, { headers: { Accept: 'application/json' }, timeout: timeoutMs || 12000 }, function (res) {
                res.resume();
                const code = res.statusCode || 0;
                resolve(code === 301 || code === 302 ? 200 : code);
            });
            req.on('timeout', function () { req.destroy(); resolve(0); });
            req.on('error', function () { resolve(0); });
        });
    }
    const proxy = process.env.TENONRAIL_EMU_PROXY || process.env.TENONRAIL_HTTP_PROXY || '';
    if (proxy) {
        const sec = Math.max(1, Math.round((timeoutMs || 12000) / 1000));
        const r = spawnSync('curl', ['-x', proxy, '-sS', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', String(sec), url], {
            encoding: 'utf8',
            timeout: (timeoutMs || 12000) + 3000
        });
        return Promise.resolve(Number(String(r.stdout || '').trim()) || 0);
    }
    return new Promise(function (resolve) {
        const req = https.get(url, { headers: { Accept: 'application/json' }, timeout: timeoutMs || 12000 }, function (res) {
            res.resume();
            resolve(res.statusCode || 0);
        });
        req.on('timeout', function () { req.destroy(); resolve(0); });
        req.on('error', function () { resolve(0); });
    });
}

/** 用例之间再探一次站点：PHP 进程池会在跑的过程中挂起，不能拿它记产品红。 */
async function siteAlive() {
    if (await httpStatus(SITE + '/version_tenonrail.php', 6000) === 200) return true;
    await new Promise(function (r) { setTimeout(r, 1500); });
    return await httpStatus(SITE + '/version_tenonrail.php', 6000) === 200;
}

/** 模拟器自己的网络：宿主 200 不代表 guest 能出去（曾掉默认路由）。 */
function guestHttp(host, path) {
    const cmd = "printf 'GET " + path + " HTTP/1.0\\r\\nHost: " + host + "\\r\\n\\r\\n' | nc -w 6 " + host + " 80 | head -1";
    const r = spawnSync(D.emu.ADB, ['-s', D.emu.SERIAL, 'shell', cmd], { encoding: 'utf8', timeout: 20000 });
    return String(r.stdout || '').trim();
}

async function preflight() {
    if (has('no-preflight')) return;
    const avd = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-emu-preflight.cjs')], { encoding: 'utf8' });
    if (avd.stdout) console.log(String(avd.stdout).trim());
    if (avd.status !== 0) {
        console.log('[ABORT] AVD 预检未过（设备/boot/eth0/网络）；先修环境再跑');
        process.exit(2);
    }
    let status = 0;
    for (let i = 0; i < 3; i++) {
        status = await httpStatus(SITE + '/version_tenonrail.php');
        console.log('PREFLIGHT site_version=' + status + (i ? ' (retry ' + i + ')' : ''));
        if (status === 200) break;
        await new Promise(function (r) { setTimeout(r, 2500); });
    }
    if (status !== 200) {
        console.log('[ABORT] 站点 PHP 未恢复（status=' + status + '）；套件不跑，避免把环境红记成产品红');
        process.exit(2);
    }
    const guest = guestHttp('example.com', '/your-project/version_tenonrail.php');
    console.log('PREFLIGHT guest=' + (guest.slice(0, 48) || 'empty'));
    if (!/HTTP\/1\.[01] (200|301|302)/.test(guest)) {
        console.log('[ABORT] 模拟器网络不通（宿主 200 但 guest 出不去）；重启 AVD 后重跑');
        process.exit(2);
    }
    const works = await httpStatus(SITE + '/api/content/works.php?page=1&per_page=1');
    console.log('PREFLIGHT works=' + works);
    if (works !== 200) {
        console.log('[ABORT] 站点内容接口未恢复（works=' + works + '）；套件不跑，避免把环境红记成产品红');
        process.exit(2);
    }
}

async function boot(owner) {
    D.emu.adbRestartApp();
    await D.sleep(8000);
    D.emu.adbForward();
    let ws = await D.emu.connect();
    let lg = await D.emu.ensureLogin(ws);
    ws = lg.ws;
    await D.sleep(1200);
    const pre = await D.emu.snap(ws);
    if (!/tenonrail-ota\/current/.test(String(pre.href || ''))) {
        try {
            await D.emu.remountOta(ws);
            await D.sleep(4200);
            ws = await D.emu.reconnect(ws);
            for (let i = 0; i < 3; i++) {
                try {
                    const lg2 = await D.emu.ensureLogin(ws);
                    ws = lg2.ws;
                    if (lg2.boot && lg2.boot.logged) break;
                } catch (e) { /* retry */ }
                await D.sleep(1500);
                try { ws = await D.emu.reconnect(ws); } catch (e2) { /* keep */ }
            }
        } catch (eRemount) { /* keep bundle */ }
    }
    const settled = await D.waitStable(ws);
    console.log('STABLE', JSON.stringify(settled));
    return ws;
}

function stressEnv() {
    const size = String(D.adb(['shell', 'wm', 'size']).stdout || '').trim();
    const density = String(D.adb(['shell', 'wm', 'density']).stdout || '').trim();
    const anim = String(D.adb(['shell', 'settings', 'get', 'global', 'animator_duration_scale']).stdout || '').trim();
    const ok = /540x1200/.test(size) && /\b240\b/.test(density) && anim === '0';
    if (!ok) console.error('[stress-env] size=' + size + ' density=' + density + ' anim=' + anim);
    return ok;
}

async function main() {
    if (has('list')) {
        SUITES.forEach(function (s) {
            console.log('[' + s.id + '] ' + s.title);
            s.cases.forEach(function (c) { console.log('  - ' + s.id + '/' + c.id + '  ' + c.title); });
        });
        console.log('[levels] none / domain（配 --domain=）/ complete / full（含 stress）');
        console.log('[domains] ' + Object.keys(DOMAINS).join(' / '));
        return 0;
    }
    const owner = String(arg('owner', ((resolveRegressionAccounts().filter(function (a) { return a.label === 'secondary'; })[0] || {}).username) || '诵读客'));
    const plan = buildPlan();
    if (plan.none) {
        console.log('模拟器：不上（--level=none）——未跑，不算绿');
        return 2;
    }
    console.log('PLAN level=' + (plan.level || '') + ' domain=' + (plan.domain || '') + ' suites=' + plan.suites.join(','));
    if (plan.suites.indexOf('stress') >= 0 && !stressEnv()) {
        console.error('压力套件要求 540x1200 / 240 / 动画 0；环境不符，停跑。');
        return 2;
    }
    const target = targetShell();
    await preflight();
    const inst = await installTarget(target);
    console.log('APK', JSON.stringify(inst.have), 'target', target.code, target.name);
    let ws = await boot(owner);
    const fast = has('fast');
    const args = {
        owner: owner,
        stress: has('stress') ? Number(arg('stress')) : undefined,
        next: has('next') ? Number(arg('next')) : undefined,
        grid: has('grid') ? Number(arg('grid')) : (fast ? 2 : 3),
        toggle: has('toggle') ? Number(arg('toggle')) : (fast ? 5 : 10),
        warm: has('warm') ? Number(arg('warm', '2')) : 0,
        rateMs: Number(arg('rate', 120))
    };
    if (plan.full) {
        if (args.stress === undefined) args.stress = 100;
        if (args.next === undefined) args.next = 50;
        if (!has('grid')) args.grid = 100;
        if (!has('toggle')) args.toggle = 100;
    }
    const only = String(arg('case', ''));
    const suites = plan.suites.map(function (id) { return BY_ID[id]; }).filter(Boolean);
    const allow = plan.cases || {};
    const planned = [];
    suites.forEach(function (suite) {
        suite.cases.forEach(function (c) {
            if (only && only !== suite.id + '/' + c.id && only !== c.id) return;
            if (!only && allow[suite.id] && allow[suite.id].indexOf(c.id) < 0) return;
            planned.push({ suite: suite, c: c });
        });
    });
    if (!planned.length) {
        console.error('计划 0 例（--case/--domain 选择为空）：未跑，不算绿');
        return 2;
    }
    const rep = R.create();
    let envDownAt = -1;
    let lastReset = null;
    for (let i = 0; i < planned.length; i++) {
        const suite = planned[i].suite;
        const c = planned[i].c;
        if (suite !== lastReset) {
            await D.resetUi(ws);
            lastReset = suite;
        }
        if (!(await siteAlive())) {
            envDownAt = i;
            console.log('[ENV] 站点 PHP 在 ' + suite.id + '/' + c.id + ' 前挂起；停跑，余下记环境跳过，不记产品红');
            break;
        }
        let hit;
        try {
            hit = await c.run({ ws: ws, args: args, targetApk: target, report: rep });
        } catch (e) {
            const msg = String(e && e.message ? e.message : e).slice(0, 180);
            hit = { ok: false, reason: 'throw: ' + msg };
            if (/cdp-timeout|no-page|reconnect|websocket|closed/i.test(msg)) {
                try {
                    ws = await D.emu.reconnect(ws);
                    const lg = await D.emu.ensureLogin(ws);
                    ws = lg.ws;
                } catch (e2) { /* keep */ }
            }
        }
        rep.add(suite.id, c.id, hit || { ok: false, reason: 'no-result' });
        await D.sleep(250);
    }
    if (envDownAt >= 0) {
        planned.slice(envDownAt).forEach(function (p) {
            rep.add(p.suite.id, p.c.id, { ok: true, skip: true, reason: 'env-php-down' });
        });
    }
    const out = String(arg('json', ''));
    const code = rep.finalize(out || undefined);
    try { ws.close(); } catch (e) { /* ignore */ }
    process.exit(envDownAt >= 0 ? 2 : code);
}

main().then(function (code) {
    process.exit(typeof code === 'number' ? code : 0);
}).catch(function (e) {
    console.error('FAIL', e && e.message ? e.message : e);
    process.exit(1);
});
