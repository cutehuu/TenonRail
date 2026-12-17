'use strict';
/**
 * 模拟器套件 · 读数层。只回答「多快 / 有没有 / 是不是这一首」，不判业务该不该。
 * 阈值分两档：fast＝体验线，ok＝可接受线；超过 ok 记 slow（仍保留读数），超时/没出声才 fail。
 */
const D = require('./device.cjs');

const FAST = { soundMs: 800, openMs: 800, lyricMs: 800 };
const OK = { soundMs: 3000, openMs: 1800, lyricMs: 2200, nextMs: 3000, srtMs: { cold: 3500, warm: 1500 } };
const STRESS = { soundMs: 1000, lyricMs: 1000 };

function median(a) {
    if (!a.length) return 0;
    const s = a.slice().sort(function (x, y) { return x - y; });
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}
function stats(rows, key) {
    const a = (rows || []).map(function (r) { return Number(r && r[key]) || 0; }).filter(function (n) { return n > 0; });
    if (!a.length) return { n: 0, min: 0, p50: 0, p90: 0, max: 0 };
    const s = a.slice().sort(function (x, y) { return x - y; });
    return { n: s.length, min: s[0], p50: median(s), p90: s[Math.min(s.length - 1, Math.floor(s.length * 0.9))], max: s[s.length - 1] };
}

function subtitleExpr() {
    return `(function(){
        var b = document.getElementById('full-lyrics-body');
        var text = b ? String(b.textContent || '').trim() : '';
        if (!text) {
            var lines = [].slice.call(document.querySelectorAll('.lyric-line, .tenonrail-lyric-line, .full-lyric-line, .full-lyric-text'))
                .map(function (n) { return String(n.textContent || '').trim(); }).filter(Boolean);
            text = lines.join('\n');
        }
        var core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
        var st = core && core.getState && core.getState();
        var tr = st && st.track;
        var cueN = 0;
        if (tr && Array.isArray(tr.cues)) cueN = tr.cues.length;
        else if (tr && tr.srt) cueN = String(tr.srt).split(/\\n/).length;
        var nl = window.__tenonrailNativeLyric || null;
        return { text: text, len: text.length, cueN: cueN, id: tr && tr.id != null ? String(tr.id) : '',
            title: tr && tr.title ? String(tr.title).slice(0, 40) : '',
            nativeText: nl ? String(nl.firstBody || '') : '',
            nativeDrawn: nl && nl.drawn != null ? Number(nl.drawn) : -1,
            nativeId: nl && nl.trackId != null ? String(nl.trackId) : '' };
    })()`;
}

async function subtitle(ws) {
    try {
        const r = await D.emu.evalIn(ws, subtitleExpr(), false, 6000);
        return r || { text: '', len: 0, cueN: 0, id: '', title: '' };
    } catch (e) {
        return { text: '', len: 0, cueN: 0, id: '', title: '', reason: 'subtitle-eval' };
    }
}

/**
 * 真点一个作品，读到第一声。selectorExpr 是一段返回 DOM 元素的 JS，例如
 * document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]')[0]
 */
async function tapAndSound(ws, selectorExpr, opts) {
    opts = opts || {};
    const wantId = opts.wantId ? String(opts.wantId) : '';
    const limit = opts.limit || 30000;
    let before = { id: '', playing: false };
    try { before = await D.state(ws); } catch (e) { /* 读不到就按没在播处理 */ }
    let prevMarkToken = -1;
    let prevLoadToken = -1;
    try {
        const mkPrev = await D.emu.evalIn(ws, `(function(){
            var c = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
            var m = c && c._lastLoadMark;
            return { token: m ? Number(m.token) || 0 : 0, load: c ? Number(c._loadToken) || 0 : 0 };
        })()`, false, 4000);
        prevMarkToken = mkPrev ? Number(mkPrev.token) || 0 : 0;
        prevLoadToken = mkPrev ? Number(mkPrev.load) || 0 : 0;
    } catch (eMk) { prevMarkToken = -1; prevLoadToken = -1; }
    const prevId = opts.prevId ? String(opts.prevId) : String(before.id || '');
    const prevPlaying = opts.prevId ? opts.prevPlaying !== false : !!before.playing;
    // 点到的正好是当前在播曲时换下一格：否则“新 id”永远不成立，会等到超时并拖坏后续用例。
    const adjExpr = `(function(){
        var el = ${selectorExpr};
        if (!el) return null;
        var cur = ${JSON.stringify(String(before.id || ''))};
        if (cur && String(el.getAttribute('data-work-id') || '') === cur) {
            var box = el.parentNode;
            var all = box ? [].slice.call(box.querySelectorAll('[data-work-id]')) : [];
            var at = all.indexOf(el);
            if (all.length > 1) el = all[(at + 1) % all.length];
        }
        return el;
    })()`;
    /* 压测走 domClick：元素点击不靠坐标命中，避免列表滚动/重排把点按打到邻格。
       同时记下真正点中的 id：首页列表有重复卡片，不能拿“id 变了”当唯一判据。 */
    let clickedId = '';
    let scrolled = false;
    if (opts.domClick) {
        const hit = await D.emu.evalIn(ws, `(function(){
            var el = ${adjExpr};
            if (!el) return { id: '', ok: false };
            el.scrollIntoView({ block: 'center' });
            el.click();
            return { id: el.getAttribute('data-work-id') || '', ok: true };
        })()`);
        clickedId = hit && hit.id ? String(hit.id) : '';
        scrolled = !!(hit && hit.ok);
    } else {
        scrolled = await D.realTap(ws, adjExpr);
    }
    if (!scrolled) {
        const fallback = await D.emu.evalIn(ws, `(function(){
            var el = ${adjExpr};
            if (!el) return null;
            el.scrollIntoView({ block: 'center' });
            el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
            el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
            return el.getAttribute('data-work-id') || '';
        })()`);
        if (fallback === null) return { ok: false, reason: 'no-el' };
        if (fallback) clickedId = String(fallback);
    }
    const want = wantId || clickedId;
    const sameCurrent = !!(want && String(before.id || '') === want && before.playing);
    /* realTap 是坐标点击：落在遮罩/滚动中会「点空但返回 true」。1 秒后还没换曲、也没在切曲里，
       补一次元素 click（不是判产品红，是把没落地的点击变成真点击） */
    if (scrolled && !opts.strict) {
        await D.sleep(1000);
        let mid = null;
        try { mid = await D.emu.evalIn(ws, `(function(){
            var c = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
            var s = c && c.getState && c.getState();
            return { id: s && s.track && s.track.id != null ? String(s.track.id) : '', cut: c && c._cutPending ? 1 : 0 };
        })()`); } catch (eMid) { mid = null; }
        if (mid && !mid.cut && String(mid.id || '') === String(prevId)) {
            await D.emu.evalIn(ws, `(function(){
                var el = ${adjExpr};
                if (!el) return null;
                el.scrollIntoView({ block: 'center' });
                el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
                el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
                return el.getAttribute('data-work-id') || '';
            })()`);
        }
    }
    const t0 = Date.now();
    const startedAt = t0;
    const r = await D.emu.evalIn(ws, `(async function(){
        var t0 = Date.now();
        var last = null;
        var lastTick = t0;
        var maxGap = 0;
        while (Date.now() - t0 < ${limit}) {
            maxGap = Math.max(maxGap, Date.now() - lastTick); lastTick = Date.now();
            var core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
            var st = core && core.getState && core.getState();
            var tr = st && st.track;
            last = { id: tr && tr.id != null ? String(tr.id) : '', title: tr && tr.title ? String(tr.title).slice(0, 40) : '',
                playing: !!(st && st.playing), t: (st && st.currentTime) || 0 };
            var idOk = ${JSON.stringify(want)} ? last.id === ${JSON.stringify(want)}
                : (last.id && (!${JSON.stringify(prevId)} || last.id !== ${JSON.stringify(prevId)}));
            // id 必须等于点中曲；时间是断点续播的进度，不能拿“从点击到现在”的时长当上界，
            // 否则从上次进度起播会被误记成无声（id 对即可认声音对）。
            var started;
            if (${sameCurrent ? 'true' : 'false'}) started = !!last.playing && last.t > 0;
            else if (${want ? 'true' : 'false'}) started = !!last.playing && last.t > 0.02;
            else if (${prevPlaying ? 'true' : 'false'}) started = last.t > 0.02 && last.t < 1.0;
            else started = !!last.playing || (last.t > 0.02 && last.t < 1.0);
            var mk = core && core._lastLoadMark ? core._lastLoadMark.mark : null;
            // 本轮凭证读 core._loadToken：HTML load() 腿（playerCore.js:321）与原生 seek-hit 腿
            // （nativePlaylistSeek.js:21）同增它；_lastLoadMark.token 只有 HTML 腿写，拿它当唯一
            // 同源凭证在原生腿上恒假——那是判据取错源，不是产品没出声。
            var ldTok = core ? (Number(core._loadToken) || 0) : 0;
            if (idOk && started && ldTok > ${prevLoadToken}) return { ok: true, ms: Date.now() - t0, id: last.id, title: last.title, playing: !!last.playing, t: last.t, mark: mk, ldTok: ldTok, maxGap: maxGap };
            last = { id: last.id, title: last.title, playing: last.playing, t: last.t };
            await new Promise(function (r) { setTimeout(r, 45); });
        }
        /* 主线程刚解冻时可能已过 limit：再读一次终态，别把解冻后的真读数丢掉 */
        maxGap = Math.max(maxGap, Date.now() - lastTick);
        var cEnd = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
        var sEnd = cEnd && cEnd.getState && cEnd.getState();
        var trEnd = sEnd && sEnd.track;
        var end = { id: trEnd && trEnd.id != null ? String(trEnd.id) : '', title: trEnd && trEnd.title ? String(trEnd.title).slice(0, 40) : '',
            playing: !!(sEnd && sEnd.playing), t: (sEnd && sEnd.currentTime) || 0 };
        var idEnd = ${JSON.stringify(want)} ? end.id === ${JSON.stringify(want)}
            : (end.id && (!${JSON.stringify(prevId)} || end.id !== ${JSON.stringify(prevId)}));
        var mkEnd = cEnd && cEnd._lastLoadMark ? cEnd._lastLoadMark.mark : null;
        var ldTokEnd = cEnd ? (Number(cEnd._loadToken) || 0) : 0;
        var okEnd = idEnd && (( ${sameCurrent ? 'true' : 'false'} && !!end.playing && end.t > 0)
            || (!!end.playing && end.t > 0.02)) && ldTokEnd > ${prevLoadToken};
        if (okEnd) {
            var endMs = Date.now() - t0;
            if (endMs <= ${limit}) return { ok: true, ms: endMs, id: end.id, title: end.title, playing: true, t: end.t, mark: mkEnd, ldTok: ldTokEnd, maxGap: maxGap };
            return { ok: false, reason: 'over-limit', ms: endMs, id: end.id, title: end.title, playing: true, t: end.t, mark: mkEnd, ldTok: ldTokEnd, maxGap: maxGap };
        }
        return { ok: false, reason: 'slow', ms: Date.now() - t0, id: last && last.id, title: last && last.title, playing: !!(last && last.playing), t: last && last.t, mark: mkEnd, ldTok: ldTokEnd, prevLdTok: ${prevLoadToken}, maxGap: maxGap };
    })()`, true, limit + 4000);
    r.via = scrolled ? 'tap' : 'synth';
    r.want = want;
    r.sameCurrent = sameCurrent;
    r.elapsedMs = Date.now() - t0;
    r.at = startedAt;
    r.endAt = Date.now();
    /* 出声拆三列：页面侧 ms（含卡顿）、引擎段 engineMs、页内最大 tick 间隔 freezeMs */
    const mkR = r.mark || null;
    r.engineMs = mkR ? (Number(mkR.auth || 0) + Number(mkR.prep || 0) + Number(mkR.wait || 0) + Number(mkR.play || 0)) : -1;
    r.freezeMs = Number(r.maxGap || 0);
    let markMeta = { token: -1, trackId: '' };
    try {
        markMeta = await D.emu.evalIn(ws, `(function(){
            var c = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
            var m = c && c._lastLoadMark;
            return { token: m ? Number(m.token) || 0 : -1, trackId: m ? String(m.trackId || '') : '' };
        })()`, false, 4000) || markMeta;
    } catch (eToken) { /* keep */ }
    r.markToken = Number(markMeta.token);
    r.markTrackId = String(markMeta.trackId || '');
    r.markFresh = !!(r.markTrackId && String(r.markTrackId) === String(r.id || want) && (prevMarkToken < 0 || r.markToken > prevMarkToken));
    r.level = !r.ok ? 'fail' : (r.ms <= FAST.soundMs ? 'fast' : (r.ms <= OK.soundMs ? 'ok' : 'slow'));
    return r;
}

/**
 * 点迷你条/开全屏，再在 Node 侧轮询开页与字幕。
 * 点开全屏会切到原生页，原 JS 执行上下文会被换掉；必须在点完之后重连再读。
 */
async function expandMini(ws, opts) {
    const stale = String((opts && opts.prevText) || '');
    const t0 = (opts && opts.t0) || Date.now();
    const deadline = (opts && opts.deadline) || (t0 + 4400);
    let current = ws;
    let tapped = false;
    try {
        await D.emu.evalIn(current, `(function(){
            var q = document.getElementById('mini-queue-sheet');
            if (q && q.classList.contains('is-open')) {
                var o = document.getElementById('mini-queue-overlay');
                if (o) o.click();
                q.classList.remove('is-open');
            }
            return 1;
        })()`, false, 3000);
    } catch (e0) { /* best effort */ }
    try {
        tapped = await D.realTap(current, "document.getElementById('mini-track-info') || document.getElementById('mini-player')");
    } catch (e) { tapped = false; }
    if (!tapped) {
        try {
            await D.emu.evalIn(current, `(function(){ try { if (window.SdyContentApp && SdyContentApp.openFullPlayer) SdyContentApp.openFullPlayer(); return 1; } catch (e) { return 0; } })()`, false, 3000);
        } catch (e2) { /* page may switch */ }
    }
    var openWait = 0;
    while (openWait < 700) {
        var opened = 0;
        try {
            opened = await D.emu.evalIn(current, `(function(){
                var nativeOpen = !!(window.TenonRailNativeApp && TenonRailNativeApp.isNativePlayerUiOpen && TenonRailNativeApp.isNativePlayerUiOpen());
                var f = document.querySelector('.full-player');
                var r = f && f.getBoundingClientRect ? f.getBoundingClientRect() : null;
                return (nativeOpen || document.body.classList.contains('tenonrail-full-player-open') || !!(r && r.height > 100)) ? 1 : 0;
            })()`, false, 1000);
        } catch (eOpen) { opened = 0; }
        if (opened) break;
        await D.sleep(50);
        openWait += 50;
    }
    let openMs = -1;
    let lyricMs = -1;
    let text = '';
    let title = '';
    let dumps = 0;
    for (let i = 0; i < 40; i++) {
        let st = null;
        try {
            st = await D.emu.evalIn(current, `(function(){
                var nativeOpen = !!(window.TenonRailNativeApp && TenonRailNativeApp.isNativePlayerUiOpen && TenonRailNativeApp.isNativePlayerUiOpen());
                var f = document.querySelector('.full-player');
                var r = f && f.getBoundingClientRect ? f.getBoundingClientRect() : null;
                var domOpen = document.body.classList.contains('tenonrail-full-player-open') || !!(r && r.height > 100);
                var b = document.getElementById('full-lyrics-body');
                var t = b ? String(b.textContent || '').trim() : '';
                if (!t) {
                    t = [].slice.call(document.querySelectorAll('.lyric-line, .tenonrail-lyric-line, .full-lyric-line, .full-lyric-text'))
                        .map(function (n) { return String(n.textContent || '').trim(); }).filter(Boolean).join('\\n');
                }
                var core = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
                var s = core && core.getState && core.getState();
                var tr = s && s.track;
                return { nativeOpen: nativeOpen, domOpen: domOpen, text: t, title: tr && tr.title ? String(tr.title).slice(0, 40) : '' };
            })()`, false, 5000);
        } catch (e) {
            try { current = await D.emu.reconnect(current); } catch (e2) { /* keep */ }
        }
        if (st) {
            if ((st.nativeOpen || st.domOpen) && openMs < 0) openMs = Date.now() - t0;
            if (st.text && st.text !== stale) text = st.text;
            if (st.title) title = st.title;
        }
        if (!text && dumps < 8) {
            dumps += 1;
            try {
                const xml = D.uiDump();
                const nt = D.nativeLyricText(xml);
                if (nt && nt !== stale) text = nt;
                const play = D.uiNode(xml, 'sdy_native_player_play') || D.uiNode(xml, 'sdy_native_random_play');
                if (play && openMs < 0) openMs = Date.now() - t0;
            } catch (e3) { /* best effort */ }
        }
        if (openMs >= 0 && text) { lyricMs = Date.now() - t0; break; }
        if (Date.now() >= deadline) break;
        await D.sleep(110);
    }
    return { ok: true, ws: current, openMs: openMs, lyricMs: lyricMs,
        text: text.slice(0, 120), textLen: text.length, title: title, nativeText: !!text };
}

/** 通用按钮探测：点一次，读一个签名；调用方给签名表达式。 */
async function probeButton(ws, selector, sigExpr) {
    return D.emu.evalIn(ws, `(async function(){
        var b = document.querySelector(${JSON.stringify(selector)});
        if (!b) return { ok: false, reason: 'no-el', selector: ${JSON.stringify(selector)} };
        var before = (function(){ return ${sigExpr}; })();
        var t0 = Date.now();
        b.click();
        var last = before;
        var changed = false;
        while (Date.now() - t0 < 2500) {
            last = (function(){ return ${sigExpr}; })();
            if (JSON.stringify(last) !== JSON.stringify(before)) { changed = true; break; }
            await new Promise(function (r) { setTimeout(r, 60); });
        }
        return { ok: changed, ms: Date.now() - t0, before: before, after: last, selector: ${JSON.stringify(selector)} };
    })()`, true, 5000);
}

/** 切曲后等字幕：DOM 优先，原生页用 uiautomator；返回从上一次点击起算的 lyricMs。
 *  prevText 是切曲前的面板文本；只有换了内容才算新曲字幕，避免把上一首的字幕记到这一首。 */
async function ensureNativeUi(ws) {
    let open = false;
    try {
        open = await D.emu.evalIn(ws, `(function(){
            var A = window.TenonRailNativeApp;
            return !!(A && typeof A.isNativePlayerUiOpen === 'function' && A.isNativePlayerUiOpen());
        })()`, false, 5000);
    } catch (eOpen) { open = false; }
    if (!open) {
        try {
            await D.emu.evalIn(ws, `(function(){
                var i = document.getElementById('mini-track-info') || document.getElementById('mini-player');
                if (i) { i.click(); return 1; }
                return 0;
            })()`, false, 5000);
            await D.sleep(700);
        } catch (eClick) { /* keep */ }
    }
    return !open;
}

async function nativeLyricState(ws) {
    try {
        const ls = await D.emu.evalIn(ws, `(async function(){
            var p = window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.TenonRailPlayerUi;
            if (!p || typeof p.getLyricsState !== 'function') return null;
            return await p.getLyricsState();
        })()`, true, 1500);
        return ls && typeof ls === 'object' ? ls : null;
    } catch (e) {
        return null;
    }
}

async function waitLyric(ws, t0, timeoutMs, prevText) {
    let current = ws;
    let text = '';
    let title = '';
    let dumps = 0;
    let lastNative = null;
    const stale = String(prevText || '');
    const deadline = t0 + (timeoutMs || 3000);
    while (Date.now() < deadline) {
        /* 插件歌词是主源：播放中也读得到（实测 drawn=21/activeText）；读不到再降级 DOM/dump */
        if (deadline - Date.now() < 300) break;
        const ls = await nativeLyricState(current);
        if (ls) lastNative = ls;
        if (ls && ls.showing && Number(ls.drawn) > 0) {
            const nt = String(ls.activeText || ls.firstText || '').trim();
            if (nt && nt !== stale) {
                return { ok: true, ms: Date.now() - t0, elapsedMs: Date.now() - t0, text: nt.slice(0, 120), title: title, native: lastNative, ws: current };
            }
        }
        if (Date.now() >= deadline) break;
        let st = null;
        try {
            st = await D.emu.evalIn(current, subtitleExpr(), false, 1200);
        } catch (e) {
            try { current = await D.emu.reconnect(current); } catch (e2) { /* keep */ }
        }
        if (st) {
            if (st.text && st.text !== stale) text = st.text;
            if (!text && st.nativeText && st.nativeText !== stale
                && Number(st.nativeDrawn) !== 0
                && (!st.nativeId || String(st.nativeId) === String(st.id))) text = st.nativeText;
            if (st.title) title = st.title;
        }
        if (text) return { ok: true, ms: Date.now() - t0, elapsedMs: Date.now() - t0, text: text.slice(0, 120), title: title, native: lastNative, ws: current };
        /* dump 最后兜底：只剩余时间 >2500ms 才跑，最多 1 次，避免把截止拖爆 */
        if (dumps < 1 && deadline - Date.now() > 2500) {
            dumps += 1;
            try {
                const xml = D.uiDump();
                const nt = D.nativeLyricText(xml);
                if (nt && nt !== stale) text = nt;
            } catch (e3) { /* best effort */ }
        }
        if (text) return { ok: true, ms: Date.now() - t0, elapsedMs: Date.now() - t0, text: text.slice(0, 120), title: title, native: lastNative, ws: current };
        await D.sleep(110);
    }
    return { ok: false, ms: -1, elapsedMs: Date.now() - t0, text: '', title: title, native: lastNative, ws: current };
}

/* 字幕素材就绪：cueN>0 才交表；超时显性返回，不吞成 lyric-empty */
async function waitSrtReady(ws, t0, timeoutMs) {
    let current = ws;
    let last = null;
    const deadline = t0 + (timeoutMs || 3000);
    while (Date.now() < deadline) {
        try {
            last = await subtitle(current);
        } catch (e) {
            last = null;
        }
        if (last && Number(last.cueN) > 0) {
            return { ok: true, ms: Date.now() - t0, elapsedMs: Date.now() - t0, cueN: Number(last.cueN), ws: current };
        }
        await D.sleep(250);
    }
    return { ok: false, ms: -1, elapsedMs: Date.now() - t0, cueN: last ? Number(last.cueN) : -1, ws: current };
}

module.exports = {
    FAST,
    OK,
    STRESS,
    stats,
    subtitleExpr,
    subtitle,
    waitLyric,
    waitSrtReady,
    nativeLyricState,
    ensureNativeUi,
    tapAndSound,
    expandMini,
    probeButton
};
