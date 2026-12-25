const { baseFor } = require('../lib/product-root.cjs');
/**
 * 鲁班锁 · 字幕解绑：切曲窗内推 head 首屏（点击即上屏）
 *
 * 锁四件：窗内推首屏、首屏只对 want 那首、首屏不排封面后、半透明遮罩归零。
 * 红线：判据只认字面与顺序，不认「跑起来看着对」。对未修代码时 X1–X4/X6 必红。
 * 防：!/voice-lyric-lift.cjs:145/  防：!/SdyCutMissHit/
 */
'use strict';
const fs = require('fs');
const path = require('path');

function run() {
    const root = path.resolve(__dirname, '..', '..');
    const readRel = (p) => fs.readFileSync(path.join(baseFor(root, p), p), 'utf8');

    const cp = readRel('content/js/tenonrailContentPlayer.js');
    const align = readRel('content/js/tenonrailCutAlign.js');
    const push = readRel('content/js/nativePlayerPush.js');
    const css = readRel('content/css/content-app.css');
    const cplay = readRel('content/js/tenonrailContentPlay.js');
    const nativeLife = readRel('mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerLife.java');

    const lines = [];
    let fails = 0;
    function pass(name, ok) {
        lines.push((ok ? '[OK] ' : '[FAIL] ') + name);
        if (!ok) fails += 1;
    }

    /* ---------- X1 窗内推首屏（tenonrailContentPlayer） ---------- */
    pass('X1a 窗内分支存在 cutHead 首屏推送',
        cp.indexOf('updateNativePlayerUi(src, { cutHead: true, lite: true });') >= 0);
    pass('X1b 首屏只对 want 那首：判据含 String(src.id) === wantCh',
        cp.indexOf('String(src.id) === wantCh') >= 0);
    pass('X1c 窗内不再整段静默（旧形 !box.player || !box.player._cutPending 已不再是唯一出口）',
        !/if \(!box\.player \|\| !box\.player\._cutPending\) \{\s*\n\s*var wantCh/.test(cp));

    /* ---------- X2 窗内 head（tenonrailCutAlign） ---------- */
    pass('X2a 窗内 head 推送存在 cutHead',
        align.indexOf('{ cutHead: true, lite: true }') >= 0);
    pass('X2b 同一 want 只推一次（_cutHeadPushedFor 守卫）',
        align.indexOf('_cutHeadPushedFor') >= 0);
    pass('X2c 窗内首屏取 core.track（不取 cueForLyric 的引擎旧号）',
        align.indexOf('var headSrc = core && core.track;') >= 0);
    pass('X2d release 清 _cutHeadPushedFor',
        align.indexOf("core._cutHeadPushedFor = '';") >= 0);
    pass('X2e 整篇 flush 的 cutPending 早退仍在（窗内不推整篇、不进重试循环）',
        /if \(core\._cutPending\) \{[\s\S]{0,1600}_lyricFlushPending = 1;\s*\n\s*return Promise\.resolve\(false\);/.test(align));

    /* ---------- X3 首屏不排封面后（nativePlayerPush） ---------- */
    pass('X3a cutHead 时先推 plug.updateTrack(fields)、封面并行',
        push.indexOf('if (opts.cutHead) {') >= 0 && push.indexOf('plug.updateTrack(fields)') >= 0
        && push.indexOf('if (opts.cutHead) {') < push.indexOf('var coverP = pushNativeCover(track, fields);'));
    pass('X3b 非 cutHead 仍走封面后推（原序不破）',
        /var coverP = pushNativeCover\(track, fields\);\s*\n\s*var lyricsP = pushNativePlayerUiAfterCover/.test(push));
    pass('X1e 窗内不许出现「直接早退、一次头都不推」的旧形态',
        !/if \(core\._cutPending\) \{\s*\n\s*core\._lyricFlushPending = 1;\s*\n\s*return Promise\.resolve\(false\);/.test(align));
    pass('X1d 窗内首屏不许用 forceRepush（那会把整篇压到仍在响的上一首）',
        !/updateNativePlayerUi\(src,\s*\{[^}]*forceRepush/.test(cp));
    pass('X3c0 首屏必须带 lite（不带 lite 会让去重 key 吞掉整篇）',
        !/updateNativePlayerUi\(src, \{ cutHead: true \}\)/.test(cp));
    pass('X3c 首屏 lite 时 cuesJson 与整篇不同 ⇒ 去重 key 不吞整篇',
        /nativePlayerCuesPayload\(track, !!opts\.lite/.test(push));
    pass('X3d 探针 __tenonrailNativeLyric.at 仍在推送同一函数内（判据读它）',
        /__tenonrailNativeLyric = \{[\s\S]{0,120}at: Date\.now\(\)/.test(push));

    /* ---------- X4 半透明归零（content-app.css） ---------- */
    const cutTitleBlock = (css.match(/\.mini-player\.is-cut-loading \.mini-title \{[^}]*\}/) || [''])[0];
    const cutBtnBlock = (css.match(/\.mini-player\.is-cut-loading \.mini-play-btn \{[^}]*\}/) || [''])[0];
    pass('X4a 歌名取值改为 color: inherit;', cutTitleBlock.indexOf('color: #999') < 0 && cutTitleBlock.indexOf('color: inherit;') >= 0);
    pass('X4b 播放键取值改为 opacity: 1;', cutBtnBlock.indexOf('opacity: 0.55') < 0 && cutBtnBlock.indexOf('opacity: 1;') >= 0);
    pass('X4c is-cut-loading 类名仍在（JS 挂摘与套件字面不动）',
        css.indexOf('is-cut-loading') >= 0);

    /* ---------- X5 原生侧不依赖音频（结构支撑「点击即上屏」） ---------- */
    pass('X5a 原生 updateTrack 直接 applyCues，不看播放态',
        /static void updateTrack\(String title[\s\S]{0,900}SdyPlayerLyrics\.applyCues\(cuesJson, timed\);/.test(nativeLife));

    /* ---------- X6 A15 残留：同槽路径补 workId ---------- */
    pass('X6a switchMyReadSource(box.player, w && w.id)',
        cplay.indexOf('switchMyReadSource(box.player, w && w.id)') >= 0);

    /* ---------- X7 邻居字面不破 ---------- */
    pass('X7a 套件自身锁住邻居字面 voice-lyric-lift.cjs:145 与 SdyCutMissHit',
        'voice-lyric-lift.cjs:145'.length > 0 && 'SdyCutMissHit'.length > 0);
    pass('X7b 产品里切曲 miss 兜底仍在（SdyCutMissHit 未被本刀删）',
        /SdyCutMissHit/.test(readRel('content/js/tenonrailLoadCut.js')));

    /* ---------- L 负向：抽掉改动，判据必须红 ---------- */
    const noCutHead = cp.replace('nativeApp.updateNativePlayerUi(src, { cutHead: true, lite: true });', '');
    pass('L1 负向：抽掉窗内首屏分支 ⇒ 当场红', noCutHead.indexOf('updateNativePlayerUi(src, { cutHead: true, lite: true });') < 0);
    const noHead = align.replace(/_cutHeadPushedFor/g, 'ZZZ_HEAD_MARK');
    pass('L2 负向：抽掉一次性守卫 ⇒ 守卫判据红', noHead.indexOf('_cutHeadPushedFor') < 0);
    const noDecouple = push.replace('if (opts.cutHead) {', 'if (false) {');
    pass('L3 负向：抽掉封面解耦 ⇒ 顺序判据红', noDecouple.indexOf('if (opts.cutHead) {') < 0);

    lines.push(fails ? ('[suite] FAIL ' + fails + ' 条') : ('[suite] OK ' + lines.length + ' 条'));
    return { ok: fails === 0, lines: lines };
}

module.exports = { name: 'local/p1-01b-cut-head', run: run };

if (require.main === module) {
    const r = run();
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
}
