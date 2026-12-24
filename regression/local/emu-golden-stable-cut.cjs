'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/sig === prev/（取到第一棵树就交坐标＝过渡帧）；防：!/cut-unstable/（树不稳必须显性，不得混成 cut-tap-miss）
   防：!/dump\.node/（golden 必须点稳定树的节点）；防：!/const dump = await D\.pauseForDump\(\);/（旧调用点不得改签名）；防：!/ok: !lyricLate && !soundLate && !textBad/（把引擎曲这一项摘掉＝靠放宽判据让 next-stuck 消失）；防：!/nextResolveMs *[<>]/（给 nextResolveMs 加比较口径＝派单硬边界「不许改 nextResolveMs 的判定口径」）。AVD-NEXT-STUCK（11-02）：next-stuck 的归因前提＝「阈值未放宽＋两形可分＋快回枝字面在」，这三条一旦漂，归因表（读数留底＝regression/emu/evidence/avd-next-stuck-2026-11-02.json）就整体失效，故钉进本件——本行是就地扩写，不加行号，防 §4.2-537 的现网锚随块漂。 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
    return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8');
}

function judge(src) {
    const f = [];
    if (src.dev.indexOf('async function pauseForDump()') < 0) f.push('pauseForDump 签名被改');
    if (src.dev.indexOf("const sig = xml.length + '|' + node.bounds;") < 0) f.push('缺稳定判定（签名连续两次相同）');
    if (src.dev.indexOf("'cut-unstable'") < 0) f.push('缺树不稳显性红 cut-unstable');
    if (src.dev.indexOf('node: node') < 0) f.push('稳定树未回传 node');
    if (src.dev.indexOf('for (let i = 0; i < 3; i++)') < 0) f.push('三试暂停被删');
    if (src.dev.indexOf("reason: 'dump-idle'") < 0) f.push('dump-idle 被删');
    if (src.golden.indexOf('const dump = await D.pauseForDump();') < 0) f.push('golden 暂停取树调用点被改');
    if (src.golden.indexOf('dump.node') < 0) f.push('golden 未用稳定树 node');
    if (src.golden.indexOf('dump.xml') < 0) f.push('golden 兜底 dump.xml 被删');
    if (src.golden.indexOf('await D.resumePlay(') < 0) f.push('golden 未恢复播放');
    if (src.golden.indexOf("reason: 'no-next'") < 0) f.push('no-next 兜底被删');
    if (src.golden.indexOf("'cut-tap-miss'") < 0 || src.golden.indexOf("'cut-same-id'") < 0) f.push('切歌判据被删');
    if (src.golden.indexOf('warm-over-fast') < 0 || src.golden.indexOf('lyric-empty') < 0) f.push('金路径判据被删');
    if (src.run.indexOf("require('./local/emu-golden-stable-cut.cjs'),") < 0) f.push('未注册');
    return f;
}

function load() {
    return {
        dev: read('regression/emu/lib/device.cjs'),
        golden: read('regression/emu/suites/golden.cjs'),
        run: read('regression/run.cjs'),
        prod: read('content/js/native/native-player-bridge.js') + read('content/player-shell/tenonrailPlayerCoreNext.js'),
        self: read('regression/local/emu-golden-stable-cut.cjs'),
        home: read('regression/emu/suites/home.cjs'),
        measure: read('regression/emu/lib/measure.cjs'),
        nextLeg: read('content/player-shell/tenonrailPlayerCoreNext.js'),
        act: read('content/js/tenonrailQueueActivate.js'),
        native: read('content/player-shell/tenonrailPlayerNative.js'),
        core: read('content/player-shell/playerCore.js'),
        evidence: read('regression/emu/evidence/avd-next-stuck-2026-11-02.json')
        , report: read('regression/emu/lib/report.cjs')
    };
}

/* next-stuck 归因表的三条前提：①阈值与轮询窗逐字未放宽 ②两种形状在报告行里可分
   3 快回枝（0–20ms 出结果、不取址、不换曲）的字面仍在。漂了任何一条，
   「19/3ms ⇒ 没发取址」这条推理就不成立了。 */
function judgeNext(src) {
    const f = [];
    if (!/while\(Date\.now\(\)-t0<12000\)/.test(src.home)) f.push('next 轮询窗 12000 被改');
    if (!/const soundLimit = Number\(ctx\.args\.limit\) \|\| \(strict \? 1000 : 15000\);/.test(src.home)) f.push('soundLimit 的 strict 1000 被放宽');
    if (!/const lyricLimit = Number\(ctx\.args\.lyricMs\) \|\| \(strict \? 1000 : 3000\);/.test(src.home)) f.push('lyricLimit 的 strict 1000 被放宽');
    if (src.home.indexOf("const engineTid = String(run.engineTid || '');") < 0) f.push('engineTid 没从返回对象读');
    if (src.home.indexOf('const sourceMiss = !engineTid || engineTid !== id;') < 0) f.push('sourceMiss 没拿引擎曲对请求曲');
    if (src.home.indexOf("var engineTid=nat&&nat.trackId!=null?String(nat.trackId):'';") < 0) f.push('没读插件 getState 的 trackId');
    if (src.home.indexOf('const noStart = !run.sound;') >= 0) f.push('noStart 只看有没有声又回来了');
    if (src.home.indexOf('const fail = rows.filter(function (r) { return !r.ok; });') < 0) f.push('next-stuck 的 fail 集不再只看 ok');
    if (!/rows\.push\(\{[\s\S]{0,600}nextResolveMs: run\.nextResolveMs, nextResult: run\.result[\s\S]{0,700}reason: sourceMiss \? 'no-native-start'/.test(src.home)) {
        f.push('报告行丢了 nextResult（false 与 true 两形重新混成一条 reason）');
    }
    ['no-native-start', 'over-1s', 'next-match'].forEach(function (w) {
        if (src.home.indexOf("'" + w + "'") < 0) f.push('reason 词表少了 ' + w);
    });
    ["if (!this.queue.length) return Promise.resolve(false);",
        "if (i === -2) return self._replayCurrent();",
        "if (i < 0) return false;"].forEach(function (t) {
        if (src.nextLeg.indexOf(t) < 0) f.push('next() 快回枝字面少了：' + t);
    });
    ["if (mode === 'once') return Promise.resolve(-1);",
        "if (mode === 'single') return Promise.resolve(-2);",
        "if (items.length <= 1) return Promise.resolve(-2);",
        "if ((core.queue || []).length <= 1) return -2;"].forEach(function (t) {
        if (src.act.indexOf(t) < 0) f.push('resolveNext 的 -1/-2 出处字面少了：' + t);
    });
    if (!/var nx=q\[c\.index\+1\];/.test(src.home) || !/var predicted=want;/.test(src.home)) f.push('predicted 的取源（q[c.index+1]）被换＝归因表第 3 行前提失效');
    if (src.native.split('self._nativeStartedId =').length - 1 !== 3) f.push('原生起播凭证写入点不是三处');
    if (/self\._nativeStartedId\s*=/.test(src.core)) f.push('页面侧开始自写 _nativeStartedId（sound 可被伪造）');
    if (!/else if \(\$\{prevPlaying \? 'true' : 'false'\}\) started = last\.t > 0\.02 && last\.t < 1\.0;/.test(src.measure)) f.push('出声判据的 prevPlaying 分支上界 1.0 被改（no-sound 另案的前提）');
    return f;
}

async function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        if (cond) lines.push('[OK] ' + name);
        else { ok = false; lines.push('[FAIL] ' + name); }
    }
    const src = load();
    const fails = judge(src);
    pass('S1 稳定判定/显性红/node 回传/注册齐全', fails.length === 0);
    fails.forEach(function (x) { lines.push('[FAIL] ' + x); });
    pass('S2 反锁：删掉签名字面必须红', judge(Object.assign({}, src, { dev: src.dev.replace("const sig = xml.length + '|' + node.bounds;", '') })).length > 0);
    pass('S3 反锁：cut-unstable 换成 cut-tap-miss 必须红', judge(Object.assign({}, src, { dev: src.dev.replace("'cut-unstable'", "'cut-tap-miss'") })).length > 0);
    pass('S4 反锁：golden 去掉 dump.node 必须红', judge(Object.assign({}, src, { golden: src.golden.replace('dump.node || ', '') })).length > 0);
    pass('S5 旧套件锁字面仍在', src.dev.indexOf('async function pauseForDump()') >= 0
        && src.golden.indexOf('const dump = await D.pauseForDump();') >= 0
        && src.golden.indexOf('await D.resumePlay(ctx.ws);') >= 0
        && src.golden.indexOf("reason: 'no-next'") >= 0);
    pass('S6 防：golden 不得直取树', !/const xml = D\.uiDump\(\);/.test(src.golden));
    pass('S7 防：helper 内不得固定坐标点击', !/input.?tap/i.test(src.dev.slice(src.dev.indexOf('async function pauseForDump'), src.dev.indexOf('function uiNode'))));
    pass('S8 防：阈值不动', /const FAST = \{ soundMs: 800, openMs: 800, lyricMs: 800 \};/.test(read('regression/emu/lib/measure.cjs')));
    pass('S9 防：测试媒体键不得进产品', !/(TenonRailNativeApp|SdyContentApp)[\s\S]{0,120}keyevent/.test(src.prod));
    pass('S10 防：测试 reason 不得进产品', !/reason\s*[:=]\s*['"]cut-unstable/.test(src.prod));
    /* ── AVD-NEXT-STUCK（11-02）：next-stuck 归因表的前提锁（本刀零产品 hunk，只钉判据面） ── */
    const nf = judgeNext(src);
    pass('S11 归因表前提齐全（阈值/两形可分/快回枝/取源/写入点）', nf.length === 0);
    nf.forEach(function (x) { lines.push('[FAIL] ' + x); });
    pass('锚：本件自持判据面（regression/local/emu-golden-stable-cut.cjs 的 load 读得到 home/act/native/core/measure 五件）',
        /read\('regression\/emu\/suites\/home\.cjs'\)/.test(src.self) && /read\('content\/js\/tenonrailQueueActivate\.js'\)/.test(src.self)
            && /read\('content\/player-shell\/tenonrailPlayerNative\.js'\)/.test(src.self)
            && /read\('content\/player-shell\/playerCore\.js'\)/.test(src.self)
            && /read\('regression\/emu\/lib\/measure\.cjs'\)/.test(src.self));
    pass('S12 反锁：报告行去掉 nextResult 必须红（两形重新混成一条 reason）',
        judgeNext(Object.assign({}, src, { home: src.home.replace('nextResolveMs: run.nextResolveMs, nextResult: run.result, sound: run.sound,', 'nextResolveMs: run.nextResolveMs, sound: run.sound,') })).length > 0);
    pass('S13 反锁：轮询窗 12000 放宽必须红',
        judgeNext(Object.assign({}, src, { home: src.home.replace('while(Date.now()-t0<12000){', 'while(Date.now()-t0<30000){') })).length > 0);
    pass('S14 反锁：把 sourceMiss 改回只看有没有声必须红',
        judgeNext(Object.assign({}, src, { home: src.home.replace('const sourceMiss = !engineTid || engineTid !== id;', 'const sourceMiss = !run.sound;') })).length > 0);
    pass('S15 反锁：fail 集加 nextResolveMs 阈值（靠毫秒线让 next-stuck 消失）必须红',
        judgeNext(Object.assign({}, src, { home: src.home.replace('const fail = rows.filter(function (r) { return !r.ok; });', 'const fail = rows.filter(function (r) { return !r.ok && r.nextResolveMs > 100; });') })).length > 0);
    pass('S16 防：next 行不得摘掉引擎曲这一项', src.home.indexOf('ok: !sourceMiss && !lyricLate && !soundLate && !textBad') >= 0
        && !/ok: !lyricLate && !soundLate && !textBad[,}]/.test(src.home));
    pass('S17 防：nextResolveMs 不得被加比较口径', !/nextResolveMs\s*[<>]/.test(src.home));
    pass('S18 防：predicted 不得改成读 resolveNext 的返回值（那是替产品补预载）',
        src.home.indexOf('var predicted=want;') >= 0 && !/var predicted=(idx|nextIdx|resolvedIdx)/.test(src.home));
    pass('S19 防：起播凭证只由原生腿写（页面侧不得自写 self._nativeStartedId =）',
        src.native.split('self._nativeStartedId =').length - 1 === 3 && !/self\._nativeStartedId\s*=/.test(src.core));
    pass('S20 防：loop 探针的副作用有登记（caseButtons 连点两次 #full-btn-loop，四态轮转不复原）',
        src.home.indexOf("await probeTwice(ctx, '#full-btn-loop'") >= 0
            && /var next = cur === 'keep' \? 'list' : \(cur === 'list' \? 'single' : \(cur === 'single' \? 'once' : 'keep'\)\);/.test(src.core));
    pass('S21 防：reason 仍挂在引擎曲没对上，next() 快回枝仍在',
        src.home.indexOf("reason: sourceMiss ? 'no-native-start' : (lyricLate || soundLate ? 'over-1s' : (textBad ? 'next-match' : '')) });") >= 0
            && src.nextLeg.indexOf("if (i === -2) return self._replayCurrent();") >= 0);
    /* 归因读数留底：载体 .tmp-emu-report.json 是固定路径整份覆盖（regression/emu/lib/report.cjs:63），
       03:34 那轮已在 05:40／05:43 被两次跑冲掉 ⇒ 留底是这份归因唯一可复查的来源，过期未刷新即红。 */
    let EV = null;
    try { EV = JSON.parse(src.evidence); } catch (eEv) { EV = null; }
    // 686 是不可重建的历史反例。时效由关联原件的新实测独立证明，旧日期不得续写。
    let probe = null;
    try { probe = JSON.parse(read('regression/manifests/emu-next-probe.json')); } catch (_) {}
    const original = require('node:crypto').createHash('sha256').update(src.evidence.replace(/\r\n/g, '\n')).digest('hex');
    pass('S22 归因读数留底在盘且未过期', !!EV && !!probe && !!probe.archive
        && probe.archive.sha256 === original && EV.expiresAt === probe.archive.expiresAt
        && Date.parse(probe.expiresAt + 'T23:59:59+08:00') >= Date.now()
        && !!EV.next && EV.next.rows.length === 3 && !!EV.carrierLoss && EV.carrierLoss.clobberedAt.length === 2);
    const current = probe && probe.recheck;
    const pair = current && [current.singleTap, current.explicit];
    const valid = pair && /^[a-f0-9]{64}$/.test(current.apkSha256) && current.ota && current.apk
        && pair.every(r => r && Array.isArray(r.rows) && ['home/next','home/next-queue'].includes(r.case) && r.skip === false
        && /^run-\d{8}-\d{6}-\d{3}\.json$/.test(r.file) && /^[a-f0-9]{64}$/.test(r.sha256)
        && Number.isFinite(r.durationMs) && r.durationMs > 0 && Date.parse(r.startedAt) + r.durationMs <= Date.now()
        && Date.parse(r.startedAt) > Date.parse(probe.archive && probe.archive.expiresAt));
    pass('S22a 首点与显式队列分开留证，新证有期限，历史留底不续期',
        valid && probe.archive?.expiresAt === '2026-12-18' && pair[0].sha256 !== pair[1].sha256
        && Date.parse(pair[1].startedAt) > Date.parse(pair[0].startedAt)
        && Date.parse(probe.expiresAt + 'T23:59:59+08:00') - Date.parse(pair[1].startedAt) < 31 * 86400000
        && pair[0].case === 'home/next' && Array.isArray(pair[0].rows) && pair[0].rows.length > 0
        && pair[0].ok === pair[0].rows.every(r => r.ok === true)
        && pair[0].rows.every(r => r.ok || r.reason));
    pass('S22b 四首队列三次真实推进，预测、引擎、声音与实际曲目一致',
        valid && pair[1].ok === true && pair[1].rows.length === 3
        && new Set(pair[1].rows.map(r => r.id)).size === 3
        && pair[1].rows.every((r,i) => r.ok && r.nextResult && r.i === i && r.id && r.id === r.predicted
            && r.id === r.engineTid && r.sound && r.sound.id === r.id && r.sound.ms > 0
            && r.titleOk && r.textOk && r.disc && r.disc.queueLength === 4
            && r.disc.index === i + 1 && r.disc.nativeTrackId === r.id && r.disc.indexIdMatchesTrack));
    pass('S23 混形实证读数齐全（两行一 false 一 true、sound 全 null、pushLog 全 0、predicted===id）',
        !!EV && EV.next.rows[1].nextResult === false && EV.next.rows[2].nextResult === true
            && EV.next.rows[1].nextResolveMs === 19 && EV.next.rows[2].nextResolveMs === 3
            && EV.next.rows[1].sound === null && EV.next.rows[2].sound === null
            && EV.next.rows[1].pushLogCount === 0 && EV.next.rows[2].pushLogCount === 0
            && EV.next.rows[1].predicted === EV.next.rows[1].id
            && EV.gridEach.badRow.soundMs === 30001 && EV.gridEach.badRow.t === 41.242);
    pass('S24 防：判别量八项不得从留底里被删空（缺任一项＝下次还是判不成）',
        !!EV && Array.isArray(EV.discriminators.items) && EV.discriminators.items.length === 8
            && !/"discriminators":\{\}/.test(src.evidence));
    pass('S25 八项进 next 报告行（disc: run.disc 与八键都在这一行上）', /loopMode:/.test(src.home) && /queueLength:/.test(src.home) && /indexIdMatchesTrack:/.test(src.home) && /nativeTrackId:/.test(src.home) && /userQueueTab:/.test(src.home) && /userQueueLen:/.test(src.home) && /resolveVsPlayAt:/.test(src.home) && /disc: run\.disc/.test(src.home));
    pass('防：算了却没进报告行（禁止旧的 authBag 收尾那一形）', !/authBag:\(function\(\)\{var q=c\.queue\|\|\[\];var i2;for\(i2=0;i2<q\.length;i2\+\+\)\{if\(String\(q\[i2\]&&q\[i2\]\.id\)===want\)return q\[i2\]\._authBag\|\|null;\}return null;\}\)\(\)\};/.test(src.home));
    pass("S26 归档文件名带时间戳（run-' + stamp.getFullYear() 与 console.log('ARCHIVE') 同拍落地）", src.report && /run-' \+ stamp\.getFullYear\(/.test(src.report) && /console\.log\('ARCHIVE'/.test(src.report));
    pass('防：写完固定路径就打 VERDICT', !/fs\.writeFileSync\(p, JSON\.stringify\(summary, null, 2\)\);\n        console\.log\('VERDICT'/.test(src.report || ''));
    pass('防：留底不得叫 evidence/latest.json（固定新名下一轮照样盖掉）', !/evidence\/latest\.json/.test(src.report || ''));
    pass('防：第八项现取（resolveVsPlayAt 那一枝只许读 discCap，禁 resolveNext(c)／resolveNext(core) 自己再调）', !/resolveVsPlayAt:\{resolveNext:\s*(?:resolveNext|P\._origResolve)/.test(src.home));
    return { ok: ok, lines: lines };
}

module.exports = { name: 'local/emu-golden-stable-cut', run: run, judge: judge, judgeNext: judgeNext };
if (require.main === module) {
    run().then(function (r) {
        r.lines.forEach(function (l) { console.log(l); });
        process.exit(r.ok ? 0 : 1);
    });
}
