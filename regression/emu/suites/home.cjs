'use strict';
const D = require('../lib/device.cjs');
const M = require('../lib/measure.cjs');
const O = require('../lib/oracle.cjs');

const SEL = {
    grid: '#home-work-grid .home-work-item[data-work-id]',
    slide: '.home-slide[data-kind="work"][data-work-id]',
    foryou: '.home-foryou-row[data-work-id]',
    rank: '#discover-rank-pager .work-row-btn'
};

function nth(sel, i) { return 'document.querySelectorAll(' + JSON.stringify(sel) + ')[' + i + ']'; }

async function goHome(ctx) {
    await D.resetUi(ctx.ws);
    await D.emu.goTab(ctx.ws, 'home');
    await D.sleep(2600);
}

async function runOne(ctx, sel, i, prevId, opts) {
    opts = opts || {};
    const ws = ctx.ws;
    const pre = await M.subtitle(ws);
    const sound = await M.tapAndSound(ws, nth(sel, i), { prevId: prevId, limit: opts.limit || 30000, domClick: !!opts.domClick, strict: !!opts.strictLyric });
    const out = { sel: sel, i: i, sound: sound, open: null, match: null, cutPending: 0 };
    try {
        for (let k = 0; k < 6; k++) {
            out.cutPending = await D.emu.evalIn(ws, `(function(){
                var c = window.SdyPlayerCore && SdyPlayerCore.getCore && SdyPlayerCore.getCore();
                return c && c._cutPending ? 1 : 0;
            })()`, false, 1500);
            if (!out.cutPending) break;
            await D.sleep(50);
        }
    } catch (eCutPending) { out.cutPending = 0; }
    if (!sound.ok || (opts.strictLyric && sound.ms > (opts.limit || M.STRESS.soundMs))) return out;
    if (opts.expand === false && !opts.strictLyric) {
        out.open = { openMs: 0, lyricMs: 0, text: '', title: sound.title };
        out.match = { checked: false, reason: 'stress-sound-only' };
        if (opts.close !== false) await D.resetUi(ws);
        return out;
    }
    const lyricCap = opts.lyricMs || (opts.strictLyric ? M.STRESS.lyricMs : 0);
    const t0 = sound.at || Date.now();
    let exp = { openMs: -1, lyricMs: -1, text: '', title: sound.title };
    try {
        exp = await M.expandMini(ws, { prevText: pre.text, t0: t0, deadline: lyricCap ? t0 + lyricCap : t0 + 4400 });
        if (exp && exp.ws) ctx.ws = exp.ws;
    } catch (e) { exp = { openMs: -1, lyricMs: -1, text: '', title: sound.title }; }
    out.open = exp;
    try { out.match = await O.match(sound.id, exp.title || sound.title, exp.text || '', { requireText: !!opts.strictLyric }); } catch (e) { out.match = { checked: false, titleOk: false, textOk: false }; }
    if (opts.close !== false) await D.resetUi(ws);
    return out;
}

function summarize(samples, gate) {
    gate = gate || {};
    const snd = samples.map(function (x) { return x.sound && x.sound.ms; }).filter(Boolean);
    const open = samples.map(function (x) { return x.open && x.open.openMs; }).filter(function (n) { return n >= 0; });
    const lyr = samples.map(function (x) { return x.open && x.open.lyricMs; }).filter(function (n) { return n >= 0; });
    const soundCap = gate.soundMs || 0;
    const lyricCap = gate.lyricMs || 0;
    const badSound = samples.filter(function (x) {
        if (!x.sound || !x.sound.ok) return true;
        return !!(soundCap && x.sound.ms > soundCap);
    });
    const badMatch = samples.filter(function (x) {
        if (gate.strictLyric) {
            const m = x.match;
            const lm = x.open && x.open.lyricMs;
            return !m || m.checked !== true || m.titleOk === false || m.textOk !== true || !(lm >= 0 && lm <= lyricCap);
        }
        return x.match && x.match.checked && (x.match.titleOk === false || x.match.textOk === false);
    });
    const badCut = samples.filter(function (x) { return x.cutPending === 1; });
    const unverified = samples.filter(function (x) { return !x.match || !x.match.checked; }).length;
    const med = function (a) { return M.stats(a.map(function (n) { return { v: n }; }), 'v').p50; };
    const soundMs = med(snd);
    const openMs = med(open);
    const lyricMs = med(lyr);
    return {
        ok: badSound.length === 0 && badMatch.length === 0 && badCut.length === 0 && open.length > 0,
        reason: badSound.length ? 'no-sound' : (badCut.length ? 'cut-pending' : (badMatch.length ? 'title-or-subtitle-mismatch' : (open.length ? '' : 'no-open'))),
        soundMs: soundMs, openMs: openMs, lyricMs: lyricMs,
        level: soundMs && soundMs > M.OK.soundMs ? 'slow' : 'ok',
        detail: { n: samples.length, badSound: badSound.length, badMatch: badMatch.length, unverified: unverified,
            samples: samples.map(function (x) {
                return { i: x.i, sel: x.sel, id: x.sound && x.sound.id, title: x.sound && x.sound.title,
                    soundMs: x.sound && x.sound.ms, at: x.sound && x.sound.at, endAt: x.sound && x.sound.endAt,
                    mark: x.sound && x.sound.mark,
                    playing: x.sound && x.sound.playing, t: x.sound && x.sound.t, via: x.sound && x.sound.via,
                    want: x.sound && x.sound.want, sameCurrent: x.sound && x.sound.sameCurrent,
                    openMs: x.open && x.open.openMs, lyricMs: x.open && x.open.lyricMs,
                    match: x.match };
            }) }
    };
}

async function caseRecommended(ctx) {
    await goHome(ctx);
    const s = await runOne(ctx, SEL.grid, 0, '');
    return Object.assign({}, summarize([s]));
}

async function caseSurfaces(ctx) {
    await goHome(ctx);
    const bag = await D.emu.evalIn(ctx.ws, `(function(){
        function first(sel){ var n=document.querySelectorAll(sel); return n.length; }
        return { slide: first(${JSON.stringify(SEL.slide)}), foryou: first(${JSON.stringify(SEL.foryou)}) };
    })()`);
    const samples = [];
    if (bag && bag.slide > 0) samples.push(await runOne(ctx, SEL.slide, 0, ''));
    if (bag && bag.foryou > 0) samples.push(await runOne(ctx, SEL.foryou, 0, samples.length ? samples[samples.length - 1].sound.id : ''));
    await D.emu.goTab(ctx.ws, 'discover');
    /* 切页后榜单是异步填的：先等到按钮真在页上再点，别对着上一帧的 DOM 点空 */
    let rank = 0;
    for (let k = 0; k < 12 && !rank; k++) {
        await D.sleep(500);
        rank = await D.emu.evalIn(ctx.ws, `(document.querySelectorAll(${JSON.stringify(SEL.rank)}).length)`);
    }
    if (rank > 0) samples.push(await runOne(ctx, SEL.rank, 0, samples.length ? samples[samples.length - 1].sound.id : ''));
    if (!samples.length) return { ok: false, reason: 'no-surfaces' };
    return summarize(samples);
}

async function caseSlidesEach(ctx) {
    await goHome(ctx);
    let n = Number(ctx.args.slides) || 3;
    const total = await D.emu.evalIn(ctx.ws, `(document.querySelectorAll(${JSON.stringify(SEL.slide)}).length)`);
    if (!total) return { ok: true, skip: true, reason: 'no-slides' };
    if (n > total) n = total;
    const samples = [];
    let prev = '';
    for (let i = 0; i < n; i++) {
        const s = await runOne(ctx, SEL.slide, i, prev);
        samples.push(s);
        prev = (s.sound && s.sound.id) || prev;
        await D.sleep(ctx.args.rateMs || 120);
    }
    return summarize(samples);
}

async function caseGridEach(ctx) {
    await goHome(ctx);
    let n = Number(ctx.args.grid) || 3;
    let total = await D.emu.evalIn(ctx.ws, `(document.querySelectorAll(${JSON.stringify(SEL.grid)}).length)`);
    // 先把「加载更多」点到够 n 张，避免 100 次都在同一屏 12 张里打转
    for (let k = 0; k < 8 && total < n; k++) {
        const more = await D.emu.evalIn(ctx.ws, `(function(){
            var b = document.getElementById('home-load-more');
            if (!b || b.hidden) return 0;
            b.click(); return 1;
        })()`);
        if (!more) break;
        await D.sleep(900);
        total = await D.emu.evalIn(ctx.ws, `(document.querySelectorAll(${JSON.stringify(SEL.grid)}).length)`);
    }
    if (!total) return { ok: false, reason: 'no-grid' };
    /* 池子不足 100 格时循环补满，保证“100 次连点”真的跑 100 次，而不是被 total 截短。 */
    const samples = [];
    let prev = '';
    for (let i = 0; i < n; i++) {
        const idx = i % total;
        const s = await runOne(ctx, SEL.grid, idx, prev, {
            domClick: !!ctx.args.domClick,
            expand: ctx.args.expand,
            limit: ctx.args.limit,
            lyricMs: ctx.args.lyricMs,
            strictLyric: ctx.args.strictLyric
        });
        samples.push(s);
        prev = (s.sound && s.sound.id) || prev;
        await D.sleep(ctx.args.rateMs || 120);
    }
    return summarize(samples, ctx.args.strictLyric ? { strictLyric: true, soundMs: ctx.args.limit || M.STRESS.soundMs, lyricMs: ctx.args.lyricMs || M.STRESS.lyricMs } : null);
}

async function probeTwice(ctx, sel, sig) {
    const a = await M.probeButton(ctx.ws, sel, sig);
    await D.sleep(150);
    const b = await M.probeButton(ctx.ws, sel, sig);
    a.restored = !!(b && b.ok);
    a.secondMs = b && b.ms;
    return a;
}

async function caseButtons(ctx) {
    await goHome(ctx);
    let s = await runOne(ctx, SEL.grid, 0, '');
    if (!s.sound || !s.sound.ok) return { ok: false, reason: 'no-track-for-buttons', detail: s };
    await D.openFull(ctx.ws);
    await D.sleep(900);
    const ws = ctx.ws;
    const probes = [];
    const plClick = await D.emu.evalIn(ws, `(function(){var b=document.getElementById('full-btn-open-playlist');if(!b)return false;b.click();return true})()`, false, 5000);
    await D.sleep(1200);
    const plOpen = await D.emu.evalIn(ws, `(function(){var o=document.getElementById('mini-queue-sheet');return !!(o&&o.classList.contains('is-open'))})()`, false, 5000);
    probes.push({ name: 'playlist', ok: !!plClick && !!plOpen, ms: 1200, before: false, after: !!plOpen, selector: '#full-btn-open-playlist' });
    await D.emu.evalIn(ws, `(function(){var o=document.getElementById('mini-queue-overlay');if(o)o.click();var q=document.getElementById('mini-queue-sheet');if(q)q.classList.remove('is-open');return 1})()`, false, 3000);
    probes.push(Object.assign({ name: 'like' }, await probeTwice(ctx, '#full-btn-like',
        `(function(){var b=document.getElementById('full-btn-like');return b?String(b.getAttribute('aria-pressed')||b.className||''):'';})()`)));
    probes.push(Object.assign({ name: 'favorite' }, await probeTwice(ctx, '#full-btn-favorite',
        `(function(){var b=document.getElementById('full-btn-favorite');return b?String(b.getAttribute('aria-pressed')||b.className||''):'';})()`)));
    probes.push(Object.assign({ name: 'loop' }, await probeTwice(ctx, '#full-btn-loop',
        `(function(){var b=document.getElementById('full-btn-loop');return b?String(b.getAttribute('aria-label')||b.title||''):'';})()`)));
    probes.push(Object.assign({ name: 'translation' }, await probeTwice(ctx, '#full-btn-translation',
        `(function(){var b=document.getElementById('full-btn-translation');return b?String(b.getAttribute('aria-pressed')||b.className||''):'';})()`)));
    probes.push(Object.assign({ name: 'pinyin' }, await probeTwice(ctx, '#full-btn-pinyin',
        `(function(){var b=document.getElementById('full-btn-pinyin');return b?String(b.getAttribute('aria-pressed')||b.className||''):'';})()`)));
    probes.push(Object.assign({ name: 'comment' }, await M.probeButton(ws, '#full-btn-comment',
        `(function(){var o=document.getElementById('full-comment-overlay');return o?!!o.hidden:null;})()`)));
    probes.push(Object.assign({ name: 'share' }, await M.probeButton(ws, '#full-btn-share',
        `(function(){var o=document.getElementById('full-share-sheet');return o?!!o.hidden:null;})()`)));
    probes.push(Object.assign({ name: 'sleep' }, await M.probeButton(ws, '#full-btn-sleep',
        `(function(){var o=document.getElementById('sleep-timer-menu');return o?!!o.hidden:null;})()`)));
    await D.emu.evalIn(ws, `(function(){
        var b = document.getElementById('sleep-timer-menu-backdrop');
        if (b) b.click();
        var menu = document.getElementById('sleep-timer-menu');
        if (menu) menu.hidden = true;
        return 1;
    })()`);
    await D.resetUi(ctx.ws);
    const bad = probes.filter(function (p) { return !p.ok && p.reason !== 'no-el'; });
    return { ok: bad.length === 0, reason: bad.length ? 'button-no-response' : '', level: 'ok',
        detail: { probes: probes } };
}

async function caseNext(ctx) {
    await goHome(ctx);
    /* 前置预热：默认 0＝冷启首点（官方 strict 口径）。--warm=N 才先点前 N 格，
       模拟已用过的暖态；两格预热（559/604ms 那组读数）用 --warm=2 复现。
       冷启动首点本身属另案，见方案 §未开完。 */
    const warmN = Math.max(0, Number(ctx.args && ctx.args.warm) || 0);
    for (let w = 0; w < warmN; w++) {
        const el = await D.emu.evalIn(ctx.ws, `(function(){
            var x = document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]')[${w}];
            if (!x) return { id: '' };
            x.scrollIntoView({ block: 'center' });
            x.click();
            return { id: x.getAttribute('data-work-id') || '' };
        })()`, false, 30000);
        const warmId = el && el.id ? String(el.id) : '';
        if (warmId) {
            await D.emu.evalIn(ctx.ws, `(async function(){
                var c = window.SdyPlayerCore && SdyPlayerCore.getCore ? SdyPlayerCore.getCore() : null;
                var t0 = Date.now();
                while (Date.now() - t0 < 12000) {
                    if (c && c._nativeTrackId != null && String(c._nativeTrackId) === ${JSON.stringify(warmId)}
                        && !!c._nativePlaying && String(c._nativeStartedId || '') === ${JSON.stringify(warmId)}) break;
                    await new Promise(function (r) { setTimeout(r, 250); });
                }
                return 1;
            })()`, true, 30000);
        }
        await D.sleep(1200);
    }
    let s = await runOne(ctx, SEL.grid, 0, '', {
        domClick: true,
        expand: !!ctx.args.strictLyric,
        limit: ctx.args.limit,
        lyricMs: ctx.args.lyricMs,
        strictLyric: ctx.args.strictLyric
    });
    if (!s.sound || !s.sound.ok) return { ok: false, reason: 'no-track' };
    await D.openFull(ctx.ws);
    const nativeReopened = await M.ensureNativeUi(ctx.ws);
    await D.sleep(1200);
    let n = Number(ctx.args.next) || 3;
    const rows = [];
    const strict = !!(ctx.args.strictLyric || process.env.TENONRAIL_STRICT_NEXT === '1');
    const soundLimit = Number(ctx.args.limit) || (strict ? 1000 : 15000);
    const lyricLimit = Number(ctx.args.lyricMs) || (strict ? 1000 : 3000);
    await D.emu.evalIn(ctx.ws, `(function(){
        window.__tenonrailLyricPushLog = [];
        if (!window.__tenonrailPushWrapped) {
            var app = window.TenonRailNativeApp;
            var orig = app && app.updateNativePlayerUi;
            if (orig) {
                app.updateNativePlayerUi = function(track, opts) {
                    try {
                        window.__tenonrailLyricPushLog.push({
                            at: Date.now(), id: track && track.id != null ? String(track.id) : '',
                            yw: track ? String(track.yuanwen || '').length : -1,
                            cues: track && Array.isArray(track.cues) ? track.cues.length : -1,
                            force: !!(opts && opts.forceRepush)
                        });
                        if (window.__tenonrailLyricPushLog.length > 40) window.__tenonrailLyricPushLog.shift();
                    } catch (eP) { /* ignore */ }
                    return orig.apply(this, arguments);
                };
            }
            window.__tenonrailPushWrapped = 1;
        }
        return 1;
    })()`, false, 5000);
    for (let i = 0; i < n; i++) {
        /* 第一注入只发 next 并立刻返回，第二注入轮询 startedAt/快照/推送日志，避免 CDP 等满 next 的 10 秒。 */
        const fired = await D.emu.evalIn(ctx.ws, `(function(){
            var c=window.SdyPlayerCore&&SdyPlayerCore.getCore?SdyPlayerCore.getCore():null;
            if(!c)return {err:'no-core'};
            var before=c.track&&c.track.id!=null?String(c.track.id):'';
            var q=c.queue||[];var nx=q[c.index+1];if(!nx||nx.id==null)return {err:'no-next',before:before};
            var want=String(nx.id);var t0=Date.now();
            window.__tenonrailNextProbe={t0:t0,want:want,before:before,resolved:0,result:null,err:''};
            window.__tenonrailNextProbe.discCap={resolveNext:null,playAt:null};
            window.__tenonrailNextProbe._origResolve=window.SdyQueueActivate&&window.SdyQueueActivate.resolveNext;
            window.__tenonrailNextProbe._origPlay=c.playAt;
            if(window.__tenonrailNextProbe._origResolve){
              window.SdyQueueActivate.resolveNext=function(core){
                return Promise.resolve(window.__tenonrailNextProbe._origResolve(core)).then(function(i){
                  window.__tenonrailNextProbe.discCap.resolveNext=i;return i;
                });
              };
            }
            if(window.__tenonrailNextProbe._origPlay){
              c.playAt=function(index){
                window.__tenonrailNextProbe.discCap.playAt=index;
                return window.__tenonrailNextProbe._origPlay.call(c,index);
              };
            }
            function restoreCap(){
              var P=window.__tenonrailNextProbe;
              if(P&&P._origResolve&&window.SdyQueueActivate)window.SdyQueueActivate.resolveNext=P._origResolve;
              if(P&&P._origPlay)c.playAt=P._origPlay;
            }
            try { c.next().then(function(r){restoreCap();window.__tenonrailNextProbe.resolved=Date.now();window.__tenonrailNextProbe.result=r;},function(e){restoreCap();window.__tenonrailNextProbe.resolved=Date.now();window.__tenonrailNextProbe.err=String(e&&e.message||e);}); } catch(e0) { restoreCap();window.__tenonrailNextProbe.err=String(e0&&e0.message||e0); }
            return {t0:t0,want:want,before:before};
        })()`, false, 5000);
        if (!fired || fired.err) { rows.push({ i: i, ok: false, reason: fired && fired.err ? fired.err : 'eval-empty' }); break; }
        const run = await D.emu.evalIn(ctx.ws, `(async function(){
            var c=window.SdyPlayerCore&&SdyPlayerCore.getCore?SdyPlayerCore.getCore():null;
            var P=window.__tenonrailNextProbe||{};var t0=P.t0||Date.now();var want=String(P.want||'');
            var predicted=want;
            var sound=null,lyric=null,last=null;
            var ui=window.Capacitor&&Capacitor.Plugins&&Capacitor.Plugins.TenonRailPlayerUi;
            function uiLy(){return ui&&typeof ui.getLyricsState==='function'?Promise.resolve(ui.getLyricsState()).catch(function(){return null;}):Promise.resolve(null);}
            /* 字幕判据看原生界面正在显示的首句（推给原生那刻的数据），不看又一次推送的时间戳 */
            var pre=await uiLy();
            var prevFirst=pre&&pre.firstBodyText?String(pre.firstBodyText):'';
            var tick=0;
            while(Date.now()-t0<12000){
                var st=c.getState();var tr=st&&st.track;
                var curId=tr&&tr.id!=null?String(tr.id):'';
                /* next 实际走 slot/用户队列解析，可能不是 q[index+1]：以切过去的曲为准 */
                if(!sound&&curId&&curId!==String(P.before||'')&&curId!==want)want=curId;
                last={id:curId,title:tr&&tr.title?String(tr.title):'',t:st.currentTime,playing:!!st.playing,startedId:c._nativeStartedId||''};
                if(!sound&&Number(st.startedAt)>=t0&&String(st.startedId||'')===want)sound={ms:Number(st.startedAt)-t0,id:want};
                if(!lyric&&curId===want&&(tick++%3===0)){
                    var l=await uiLy();
                    var first=l&&l.firstBodyText?String(l.firstBodyText):'';
                    if(first&&first!==prevFirst&&Number(l.count)>0)lyric={ms:Date.now()-t0,text:first,count:l.count,drawn:l.drawn,via:'ui'};
                }
                if(!lyric){
                    var g=window.__tenonrailNativeLyric;
                    if(g&&String(g.trackId)===want&&g.firstBody&&Number(g.at)>=t0){
                        lyric={ms:Number(g.at)-t0,text:String(g.firstBody),count:g.count,drawn:g.drawn,via:'push'};
                    }
                }
                if(sound&&lyric)break;
                await new Promise(function(r2){setTimeout(r2,120);});
            }
            var end=c.getState();var et=end&&end.track;
            var plug=window.Capacitor&&Capacitor.Plugins&&Capacitor.Plugins.TenonRailPlayback;
            var nat=plug&&plug.getState?await plug.getState():null;
            var engineTid=nat&&nat.trackId!=null?String(nat.trackId):'';
            var qNow=c.queue||[];var ixNow=c.index;var trNow=c.track;var slotNow=qNow[ixNow];var cap=P.discCap||{};
            var disc={loopMode:c.getLoopMode?c.getLoopMode():'',queueLength:qNow.length,index:ixNow,
              indexIdMatchesTrack:!!(slotNow&&trNow&&String(slotNow.id)===String(trNow.id)),
              nativeTrackId:c._nativeTrackId!=null?String(c._nativeTrackId):'',
              userQueueTab:String(window.__tenonrailUserQueueTab||''),
              userQueueLen:(window.__tenonrailUserQueueItems||[]).length,
              resolveVsPlayAt:{resolveNext:cap.resolveNext==null?null:cap.resolveNext,playAt:cap.playAt==null?null:cap.playAt}};
            return {before:P.before,want:want,predicted:predicted,result:P.result,err:P.err,nextResolveMs:P.resolved?P.resolved-t0:null,
                sound:sound,lyric:lyric,last:last,afterId:et?String(et.id):'',engineTid:engineTid,title:et&&et.title?String(et.title):'',
                pushLog:(window.__tenonrailLyricPushLog||[]).filter(function(x){return String(x.id)===want;}).slice(-8),
                fillLog:(window.__tenonrailLyricFillLog||[]).filter(function(x){return String(x.id)===want;}).slice(-12),
                loadMark:(c._lastLoadMark&&String(c._lastLoadMark.trackId)===want)?c._lastLoadMark.mark:null,
                authBag:(function(){var q=c.queue||[];var i2;for(i2=0;i2<q.length;i2++){if(String(q[i2]&&q[i2].id)===want)return q[i2]._authBag||null;}return null;})(),disc:disc};
        })()`, true, 15000);
        if (!run || run.err) { rows.push({ i: i, ok: false, reason: run && run.err ? run.err : 'eval-empty' }); break; }
        const id = String(run.want);
        const title = String(run.title || (run.last && run.last.title) || '');
        const text = run.lyric && run.lyric.text ? String(run.lyric.text) : '';
        const engineTid = String(run.engineTid || '');
        const sourceMiss = !engineTid || engineTid !== id;
        const ms = run.sound ? Number(run.sound.ms) : Number(run.nextResolveMs || 0);
        const lyricMs = run.lyric ? Number(run.lyric.ms) : -1;
        const match = await O.match(id, title, text, { requireText: strict });
        const lyricLate = strict && !(lyricMs >= 0 && lyricMs <= lyricLimit);
        const soundLate = strict && ms > soundLimit;
        const textBad = strict
            ? !(match.checked && match.textOk === true && match.titleOk !== false)
            : (match.checked && (match.titleOk === false || match.textOk === false
                || (!String(text || '').trim() && match.expectHead)));
        rows.push({ i: i, ok: !sourceMiss && !lyricLate && !soundLate && !textBad, ms: ms, id: id, predicted: run.predicted, title: title, engineTid: engineTid,
            nativeReopened: nativeReopened, nextResolveMs: run.nextResolveMs, nextResult: run.result, sound: run.sound,
            pushLog: run.pushLog || [], fillLog: run.fillLog || [],
            loadMark: run.loadMark || null, authBag: run.authBag || null, disc: run.disc || null,
            lyricLen: text.length, lyricMs: lyricMs, match: match,
            reason: sourceMiss ? 'no-native-start' : (lyricLate || soundLate ? 'over-1s' : (textBad ? 'next-match' : '')) });
        await D.sleep(1500);
    }
    await D.closeNative(ctx.ws);
    const fail = rows.filter(function (r) { return !r.ok; });
    const mismatch = rows.filter(function (r) { return r.match && r.match.checked && (r.match.titleOk === false || r.match.textOk === false); });
    const nextMs = M.stats(rows, 'ms').p50;
    const lyricMs = M.stats(rows, 'lyricMs').p50;
    return { ok: fail.length === 0 && mismatch.length === 0, reason: fail.length ? 'next-stuck' : (mismatch.length ? 'next-match' : ''),
        nextMs: nextMs, lyricMs: lyricMs, detail: { n: rows.length, rows: rows } };
}

async function caseD0PreloadNext(ctx) {
    if (process.env.TENONRAIL_D0 !== '1') return { ok: true, skip: true, reason: 'd0-inactive' };
    await goHome(ctx);
    const start = await runOne(ctx, SEL.grid, 0, '', { limit: 30000 });
    if (!start.sound || !start.sound.ok) return { ok: false, reason: 'no-track' };
    await D.sleep(3000);
    const rows = [];
    for (let i = 0; i < 3; i++) {
        const pre = await D.emu.evalIn(ctx.ws, `(async function(){
            var c=window.SdyPlayerCore&&SdyPlayerCore.getCore?SdyPlayerCore.getCore():null;
            var s=c&&c.getState?c.getState():null;
            var q=c&&c.queue?c.queue:[]; var idx=c&&typeof c.index==='number'?c.index:0;
            var nx=q[idx+1]; if(!nx||!nx.id)return {err:'no-next'};
            var before=s&&s.track?String(s.track.id):'';
            var q0=(c.queue||[]).map(function(x){return String(x&&x.id||'')});
            var idx0=c.index;
            try { if(window.SdyPrefetchArm) await SdyPrefetchArm.start(nx,{armEngine:1,press:1}); } catch(e) {}
            await new Promise(function(r){setTimeout(r,400);});
            /* 首页列表可能在预载后整体换队列：不替产品补预载，等产品自己按新 next 预载。 */
            var selfHeal=true;
            var nx2=(c.queue||[])[c.index+1];
            if(nx2&&nx2.id&&String(nx2.id)!==String(nx.id)){
                nx=nx2;
                selfHeal=false;
                var hp=Date.now();
                while(Date.now()-hp<2500){
                    if(window.SdyPrefetchArm&&SdyPrefetchArm.wasArmed&&SdyPrefetchArm.wasArmed(nx.id)){selfHeal=true;break;}
                    await new Promise(function(r){setTimeout(r,50);});
                }
                await new Promise(function(r){setTimeout(r,250);});
            }
            var after=c.getState();
            var q1=(c.queue||[]).map(function(x){return String(x&&x.id||'')});
            return {id:String(nx.id),title:String(nx.title||''),before:before,after:after.track?String(after.track.id):'',
                selfHeal:selfHeal,
                idx0:idx0,idx1:c.index,q0:q0.slice(idx0,idx0+3),q1:q1.slice(c.index,c.index+3)};
        })()`, true, 20000);
        if (pre.err) { rows.push({ i: i, ok: false, reason: pre.err }); break; }
        if (pre.selfHeal === false) { rows.push({ i: i, ok: false, reason: 'no-selfheal', preloadId: pre.id, selfHeal: false }); break; }
        const nxt = await D.emu.evalIn(ctx.ws, `(async function(){
            var c=window.SdyPlayerCore&&SdyPlayerCore.getCore?SdyPlayerCore.getCore():null;
            var s=c&&c.getState?c.getState():null; var before=s&&s.track?String(s.track.id):'';
            var want=${JSON.stringify(String(pre.id))};
            var t0=Date.now(); var r=await c.next(); var first=null;
            while(Date.now()-t0<15000){
                var st=c.getState(); var tid=st&&st.track?String(st.track.id):'';
                /* startedAt 是原生 onIsPlayingChanged 的时刻；比等轮询 currentTime 更接近真实出声。 */
                if(st&&Number(st.startedAt)>=t0&&String(st.startedId||'')===want){
                    first={ms:Number(st.startedAt)-t0,id:want,t:st.currentTime,playing:true,via:'native-start'};break;
                }
                if(tid&&tid!==before){
                    if(tid!==want){first={ms:Date.now()-t0,id:tid,t:st.currentTime,playing:!!st.playing,wrong:true};break;}
                    if(st.currentTime>0.02){first={ms:Date.now()-t0,id:tid,t:st.currentTime,playing:!!st.playing,via:'poll'};break;}
                }
                await new Promise(function(r){setTimeout(r,25);});
            }
            return {before:before,want:want,result:r,first:first};
        })()`, true, 20000);
        const hit = !!(nxt.first && String(nxt.first.id) === String(pre.id));
        rows.push({ i: i, ok: pre.before === pre.after && hit, preloadId: pre.id, before: pre.before,
            afterPreload: pre.after, nextId: nxt.first && nxt.first.id, nextMs: nxt.first && nxt.first.ms, hit: hit,
            selfHeal: pre.selfHeal !== false,
            idx0: pre.idx0, idx1: pre.idx1, q0: pre.q0, q1: pre.q1, nextResult: nxt.result });
        if (!rows[rows.length - 1].ok) break;
        await D.sleep(300);
    }
    await D.resetUi(ctx.ws);
    const bad = rows.filter(function (r) { return !r.ok; });
    return { ok: bad.length === 0, reason: bad.length ? 'd0-miss' : '', detail: { rows: rows } };
}

module.exports = {
    id: 'home',
    title: '首页：推荐/格子/按钮/下一首',
    summarize: summarize,
    cases: [
        { id: 'recommended-tap', title: '推荐首格：出声/开页/字幕/匹配', run: caseRecommended },
        { id: 'surfaces', title: '幻灯片/为你推荐/榜单各一首', run: caseSurfaces },
        { id: 'slides-each', title: '幻灯片逐个点（默认3）', run: caseSlidesEach },
        { id: 'grid-each', title: '推荐格逐个点（默认3，压测100）', run: caseGridEach },
        { id: 'buttons', title: '全屏各按钮反应', run: caseButtons },
        { id: 'next', title: '下一首连切（默认3，压测50）', run: caseNext },
        { id: 'd0-preload-next', title: 'D0：队列 immediate next 预载后连切', run: caseD0PreloadNext }
    ]
};
