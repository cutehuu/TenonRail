'use strict';
/**
 * 模拟器套件 · 设备层。只做「找到 App、点、读状态、读原生树」，不做业务断言。
 * 业务断言放 suites/；它们拿这里的读数判，不自己再写一套 adb/CDP。
 */
const path = require('path');
const { spawnSync } = require('child_process');
const emu = require(path.join(__dirname, '..', '..', '..', 'scripts', 'tenonrail-emu-cdp.cjs'));

function adb(args) {
    return spawnSync(emu.ADB, ['-s', emu.SERIAL].concat(args), { encoding: 'utf8', timeout: 180000 });
}

function sleep(ms) { return emu.sleep(ms); }

function uiDump() {
    adb(['shell', 'rm', '-f', '/sdcard/_sdy_emu.xml']);
    const r = adb(['shell', 'uiautomator', 'dump', '/sdcard/_sdy_emu.xml']);
    if (!/dumped to/i.test(String(r.stdout || ''))) return '';
    const xml = String(adb(['shell', 'cat', '/sdcard/_sdy_emu.xml']).stdout || '');
    return /<hierarchy/.test(xml) && xml.length > 200 ? xml : '';
}

async function pauseForDump() {
    let tries = 0;
    let firstXml = '';
    for (let i = 0; i < 3; i++) {
        adb(['shell', 'input', 'keyevent', '127']);
        await sleep(900 + i * 400);
        firstXml = uiDump();
        if (firstXml) break;
        adb(['shell', 'input', 'keyevent', '126']);
        await sleep(400);
    }
    if (!firstXml) return { ok: false, xml: '', node: null, tries: tries, reason: 'dump-idle' };
    /* 暂停后 1–8s 内底栏还会重排；签名（树长＋next 坐标）连续两次相同才交坐标 */
    let prev = '';
    let xml = firstXml;
    const deadline = Date.now() + 14000;
    while (Date.now() < deadline) {
        tries += 1;
        const node = uiNode(xml, 'sdy_native_player_next') || uiNode(xml, 'sdy_native_random_next');
        if (!node) return { ok: false, xml: '', node: null, tries: tries, reason: 'no-next' };
        const sig = xml.length + '|' + node.bounds;
        if (sig === prev) return { ok: true, xml: xml, node: node, tries: tries, reason: '' };
        prev = sig;
        await sleep(250);
        xml = uiDump();
        if (!xml) return { ok: false, xml: '', node: null, tries: tries, reason: 'dump-idle' };
    }
    return { ok: false, xml: '', node: null, tries: tries, reason: 'cut-unstable' };
}

async function resumePlay(ws) {
    adb(['shell', 'input', 'keyevent', '126']);
    await sleep(300);
    if (!ws) return;
    try {
        const st = await state(ws);
        if (st && st.playing) return;
        /* 媒体键偶发不生效（与 127 同源）；暂停态下字幕不推进，必须真恢复 */
        await emu.evalIn(ws, `(function(){
            var core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
            if (core && core.play) core.play();
            return 1;
        })()`, false, 5000);
        await sleep(250);
    } catch (e) { /* 媒体键已发，读不到状态就保持原样 */ }
}

function uiNode(xml, id) {
    const m = String(xml || '').match(new RegExp('<node[^>]*resource-id="com\\.tenonrail\\.app:id/' + id + '"[^>]*>'));
    if (!m) return null;
    const t = m[0];
    return {
        enabled: /enabled="true"/.test(t),
        clickable: /clickable="true"/.test(t),
        bounds: (t.match(/bounds="([^"]+)"/) || [])[1] || '',
        text: (t.match(/text="([^"]*)"/) || [])[1] || ''
    };
}

function uiTap(node) {
    const m = node && String(node.bounds).match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (!m) return false;
    adb(['shell', 'input', 'tap',
        String(Math.round((Number(m[1]) + Number(m[3])) / 2)),
        String(Math.round((Number(m[2]) + Number(m[4])) / 2))]);
    return true;
}

/** 从原生歌词容器里抽可见文本；容器没有 resource-id 文本时，收其中的 TextView。 */
function nativeLyricText(xml) {
    const box = uiNode(xml, 'sdy_native_player_lyrics');
    const m = box && String(box.bounds).match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (!m) return '';
    const texts = [];
    const re = /<node[^>]*text="([^"]+)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"[^>]*>/g;
    let x;
    while ((x = re.exec(String(xml || '')))) {
        const t = x[1].trim();
        if (!t) continue;
        const cx = (Number(x[2]) + Number(x[4])) / 2;
        const cy = (Number(x[3]) + Number(x[5])) / 2;
        if (cx < Number(m[1]) || cx > Number(m[3]) || cy < Number(m[2]) || cy > Number(m[5])) continue;
        if (/^[\d:：.\/]+$/.test(t)) continue;
        texts.push(t);
    }
    return texts.join(' ').trim();
}

function stateExpr() {
    return `(function(){
        var core = null;
        try { core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore(); } catch (e) { core = null; }
        var st = core && core.getState && core.getState();
        var tr = st && st.track;
        var fp = document.querySelector('.full-player');
        var rect = fp && fp.getBoundingClientRect ? fp.getBoundingClientRect() : null;
        var fr = document.getElementById('full-btn-follow-exit');
        var pv = document.getElementById('full-btn-prev');
        var nx = document.getElementById('full-btn-next');
        var fm = null;
        try { fm = window.SdyFullPlayerFollow && SdyFullPlayerFollow.followModeCtx ? SdyFullPlayerFollow.followModeCtx() : null; } catch (e) { fm = null; }
        return {
            id: tr && tr.id != null ? String(tr.id) : '',
            title: tr && tr.title ? String(tr.title).slice(0, 40) : '',
            playing: !!(st && st.playing),
            t: (st && st.currentTime) || 0,
            startedAt: Number(st && st.startedAt) || 0,
            startedId: String((st && st.startedId) || ''),
            nativeId: String((core && core._nativeTrackId) || ''),
            src: String((core && (core.playbackSource || (core.getPlaybackSource && core.getPlaybackSource()))) || ''),
            full: !!(rect && rect.height > 100 && rect.top < 80),
            followOn: (!!(fr && !fr.hidden) || !!(fm && fm.followRead && fm.followRead.isOn && fm.followRead.isOn())),
            prevDisabled: !!(pv && pv.disabled),
            nextDisabled: !!(nx && nx.disabled)
        };
    })()`;
}

function state(ws) { return emu.evalIn(ws, stateExpr(), false, 8000); }

async function waitState(ws, pred, timeoutMs) {
    return emu.evalIn(ws, `(async function(){
        var t0 = Date.now();
        var last = null;
        while (Date.now() - t0 < ${timeoutMs}) {
            last = ${stateExpr()};
            if (${pred}) return { ok: true, ms: Date.now() - t0, st: last };
            await new Promise(function (r) { setTimeout(r, 70); });
        }
        return { ok: false, ms: Date.now() - t0, st: last, reason: 'state-timeout' };
    })()`, true, timeoutMs + 5000);
}

/** 真 CDP 鼠标点击：先滚进视口，避免点屏外元素。 */
async function realTap(ws, selectorExpr) {
    let box;
    try {
        box = await emu.evalIn(ws, `(function(){
            var el = ${selectorExpr};
            if (!el) return { no: 1 };
            el.scrollIntoView({ block: 'center' });
            var r = el.getBoundingClientRect();
            return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2),
                vw: window.innerWidth || 0, vh: window.innerHeight || 0 };
        })()`, false, 6000);
    } catch (e) { return false; }
    if (!box || box.no || box.x <= 0 || box.y <= 0 || box.x > box.vw || box.y > box.vh) return false;
    const base = Math.floor(Math.random() * 1e8);
    ws.send(JSON.stringify({ id: base + 1, method: 'Input.dispatchMouseEvent',
        params: { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 } }));
    ws.send(JSON.stringify({ id: base + 2, method: 'Input.dispatchMouseEvent',
        params: { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 } }));
    return true;
}

async function resetUi(ws) {
    try {
        await emu.evalIn(ws, `(function(){
            try { if (window.SdyContentApp && SdyContentApp.closeFullPlayer) SdyContentApp.closeFullPlayer(); } catch (e) {}
            try { if (window.SdyContentApp && SdyContentApp.closeProfileOverlay) SdyContentApp.closeProfileOverlay(); } catch (e) {}
            try { if (window.SdySocialOverlay) SdySocialOverlay.hideSocialOverlays(); } catch (e) {}
            try {
                if (window.SdyOverlayStack && SdyOverlayStack.closeTop) {
                    var i;
                    for (i = 0; i < 4; i++) { if (!SdyOverlayStack.closeTop(false)) break; }
                }
            } catch (e) {}
            document.body.classList.remove('tenonrail-profile-overlay-open', 'show-moment-detail',
                'show-personal-home', 'tenonrail-search-open', 'tenonrail-mini-queue-open');
            var nodes = document.querySelectorAll('.profile-overlay');
            var i;
            for (i = 0; i < nodes.length; i++) nodes[i].hidden = true;
            var q = document.getElementById('mini-queue-sheet');
            if (q && q.classList.contains('is-open')) {
                var qo = document.getElementById('mini-queue-overlay');
                if (qo) qo.click();
                q.classList.remove('is-open');
            }
            var h = document.querySelector('.bottom-nav-item[data-tab="home"]');
            if (h) h.click();
            return true;
        })()`, false, 6000);
    } catch (e) { /* best effort */ }
    await closeNative(ws);
    await sleep(500);
}

async function closeNative(ws) {
    try {
        const xml = uiDump();
        const node = uiNode(xml, 'sdy_native_player_close')
            || uiNode(xml, 'sdy_native_random_close')
            || uiNode(xml, 'sdy_native_cloud_close');
        if (node) { uiTap(node); await sleep(600); }
    } catch (e) { /* no native page */ }
}

async function openFull(ws) {
    const r = await emu.evalIn(ws, `(function(){
        try { if (window.SdyContentApp && SdyContentApp.openFullPlayer) SdyContentApp.openFullPlayer(); return 1; }
        catch (e) { return 0; }
    })()`);
    await sleep(900);
    return r;
}

async function waitStable(ws) {
    let prev = '';
    let stable = 0;
    let last = null;
    for (let i = 0; i < 30; i++) {
        try {
            last = await emu.evalIn(ws, `(function(){
                return { ready: String(document.readyState || ''), href: String(location.href || ''),
                    n: document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]').length,
                    d: !!(window.SdyPlayDirectFetch && SdyPlayDirectFetch.admit) };
            })()`, false, 5000);
        } catch (e) { last = null; }
        if (last) {
            const sig = last.ready + '|' + last.href + '|' + last.n;
            if (last.d && last.n > 0 && last.ready === 'complete' && sig === prev) {
                stable += 1;
                if (stable >= 3) return last;
            } else stable = 0;
            prev = sig;
        }
        await sleep(700);
    }
    return last;
}

module.exports = {
    emu,
    adb,
    sleep,
    uiDump,
    pauseForDump,
    resumePlay,
    uiNode,
    uiTap,
    nativeLyricText,
    stateExpr,
    state,
    waitState,
    realTap,
    resetUi,
    closeNative,
    openFull,
    waitStable
};
