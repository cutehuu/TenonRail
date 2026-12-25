'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
// regression/local/a13-immersive-thumb.cjs
// reads content/player-shell/mode/playerModeSheet.js
// reads content/player-shell/mode/immersiveModeBase.js
// reads content/player-shell/mode/playerModeRegistry.js
// reads content/js/tenonrailChazuoAssetBase.js
//
// A13：播放页 → 播放器样式 → 沉浸样式「封面图片不可见」。
// 2026-11-16 设备实测定性（见 docs/03-参考-鲁班锁-A13沉浸封面定性-2026-11-16.md）：
//   ① 样式面板里 6 张内置缩略图全部有像素（45 张 img，naturalWidth 全 > 0，坏图 0）；
//   ② 切到 cloud 后是真沉浸画面（云雾底 + 逐字歌词），封面按设计收起（行为表「短字幕且不是沉浸才看见」）；
//   ③ 资产在 content/chazuo-assets/images/skin-thumbs/，线上 /your-project/content/chazuo-assets/... 全 200。
// 于是本套件锁三件事：缩略图资产必须在位、路径必须走基址解析、藏了封面就必须有替代画面。
// 任一条塌掉，主人看到的才是「封面不可见」那一形。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();

function read(rel) {
    return fs.readFileSync(path.join(baseFor(ROOT, rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}
function exists(rel) {
    return fs.existsSync(path.join(baseFor(ROOT, rel || ''), rel.replace(/\//g, path.sep)));
}
function sizeOf(rel) {
    try {
        return fs.statSync(path.join(baseFor(ROOT, rel || ''), rel.replace(/\//g, path.sep))).size;
    } catch (e) {
        return 0;
    }
}

const BUILTIN = ['color', 'image', 'minimal', 'cloud', 'starfield', 'wave'];
const THUMB_DIR = 'content/chazuo-assets/images/skin-thumbs/';

/** 把资产基址模块真跑进 vm，读它把 /images/... 解析到哪。 */
function bootAssetBase(href) {
    const sandbox = {
        console: console,
        URL: URL,
        location: { href: href, origin: new URL(href).origin },
        TENONRAIL_CONTENT_CONFIG: { contentJsBase: 'js/' },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    const ctx = vm.createContext(sandbox);
    vm.runInContext(read('content/js/tenonrailChazuoAssetBase.js'), ctx, { filename: 'tenonrailChazuoAssetBase.js' });
    return ctx;
}

function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
        if (!cond) ok = false;
        return !!cond;
    }

    const sheet = read('content/player-shell/mode/playerModeSheet.js');
    const imm = read('content/player-shell/mode/immersiveModeBase.js');
    const reg = read('content/player-shell/mode/playerModeRegistry.js');

    // ── A. 缩略图资产在位 ────────────────────────────────
    // 文件名不一定等于样式 id（wave 指向 shuimo.png），所以按 THUMBS 表里的真名核。
    const thumbMap = {};
    (sheet.match(/^\s{8}([a-z]+):\s*'\/images\/skin-thumbs\/([^']+)'/gm) || []).forEach(function (line) {
        const m = line.trim().match(/^([a-z]+):\s*'\/images\/skin-thumbs\/([^']+)'/);
        if (m) thumbMap[m[1]] = m[2];
    });
    const missing = BUILTIN.filter(function (id) { return !thumbMap[id] || !exists(THUMB_DIR + thumbMap[id]); });
    pass('A1 六张内置缩略图资产都在盘上（缺：' + (missing.join(',') || '无') + '）', missing.length === 0);

    const tooSmall = BUILTIN.filter(function (id) { return !thumbMap[id] || sizeOf(THUMB_DIR + thumbMap[id]) < 2048; });
    pass('A2 每张都不是空壳（>2KB，空壳：' + (tooSmall.join(',') || '无') + '）', tooSmall.length === 0);

    pass('A3 水墨样式的缩略图指向 shuimo.png（真名与 id 不同这一步不许丢）',
        thumbMap.wave === 'shuimo.png');

    // 沉浸两张背景图（藏了封面之后必须有着落的那层画）
    const bgMissing = ['content/chazuo-assets/images/shuimo.png', 'content/chazuo-assets/images/996.jpg']
        .filter(function (p) { return sizeOf(p) < 2048; });
    pass('A4 沉浸背景图可选（水墨/星空）不空', bgMissing.length === 0);

    // ── B. 映射齐全 ─────────────────────────────────────
    const thumbKeys = (sheet.match(/^\s{8}([a-z]+):\s*'\/images\/skin-thumbs\//gm) || [])
        .map(function (s) { return s.trim().split(':')[0]; });
    const noThumb = BUILTIN.filter(function (id) { return thumbKeys.indexOf(id) < 0; });
    pass('B1 THUMBS 覆盖六种内置样式（缺：' + (noThumb.join(',') || '无') + '）', noThumb.length === 0 && thumbKeys.length >= 6);

    pass('B2 沉浸组含 cloud 与 wave', /id:\s*'immersive',\s*label:\s*'[^']*',\s*ids:\s*\[[^\]]*'cloud'[^\]]*'wave'/.test(sheet));

    // ── C. 路径必须走基址解析 ───────────────────────────
    pass('C1 缩略图地址经 SdyChazuoAssetBase.resolve 解析',
        /function assetUrl\(path\)[\s\S]{0,400}?SdyChazuoAssetBase[\s\S]{0,160}?resolve\(path\)/.test(sheet));

    const web = bootAssetBase('https://example.com/your-project/content/');
    const webUrl = web.SdyChazuoAssetBase.resolve('/images/skin-thumbs/cloud.png');
    pass('C2 网页根解析到 /your-project/content/chazuo-assets/images/skin-thumbs/',
        webUrl === 'https://example.com/your-project/content/chazuo-assets/images/skin-thumbs/cloud.png');

    const nat = bootAssetBase('https://localhost/app/your-project/');
    const natUrl = nat.SdyChazuoAssetBase.resolve('/images/skin-thumbs/cloud.png');
    pass('C3 原生根解析到 /app/your-project/chazuo-assets/images/skin-thumbs/',
        natUrl === 'https://localhost/app/your-project/chazuo-assets/images/skin-thumbs/cloud.png');

    // ── D. 封面收起必须有替代画面 ───────────────────────
    pass('D1 沉浸 applyView 收起封面台', /applyView:\s*function[\s\S]{0,400}?coverArtStage\.hidden\s*=\s*true/.test(imm));
    pass('D2 沉浸 applyView 收起唱片台', /applyView:\s*function[\s\S]{0,400}?vinylStage\.hidden\s*=\s*true/.test(imm));
    pass('D3 字幕台显隐跟 hasLyrics（不是一概藏）',
        /lyricsPanel\.hidden\s*=\s*!showLyrics/.test(imm) || /lyricsPanel\.hidden\s*=\s*!ctx\.hasLyrics/.test(imm));
    pass('D4 沉浸宿主在激活时被显出来（不是只藏不显）',
        /reveal\(els\.immersiveHost\)/.test(reg) && /is-parked/.test(reg));

    // ── E. 负向反锁：坏形状必须能被本套件抓住 ───────────
    // E1：把 assetUrl 里的基址解析抽掉 ⇒ C1/C2 口径立刻不成立
    const noResolve = sheet.replace(
        /if \(global\.SdyChazuoAssetBase && typeof global\.SdyChazuoAssetBase\.resolve === 'function'\) \{\s*return global\.SdyChazuoAssetBase\.resolve\(path\);\s*\}/,
        ''
    );
    pass('L1 负向：抽掉基址解析后 assetUrl 直回裸路径（C1 会红）',
        noResolve !== sheet && !/SdyChazuoAssetBase[\s\S]{0,160}?resolve\(path\)/.test(noResolve));

    // E2：把 applyView 里收起封面那行删掉 ⇒ D1 立刻不成立
    const noHide = imm.replace(/if \(ctx\.els\.coverArtStage\) ctx\.els\.coverArtStage\.hidden = true;/, '');
    pass('L2 负向：删掉收起封面后 D1 口径不成立',
        noHide !== imm && !/applyView:\s*function[\s\S]{0,400}?coverArtStage\.hidden\s*=\s*true/.test(noHide));

    // E3：资产被删/改名时 A1 必须红（用不存在的 id 走同一条判定）
    pass('L3 负向：资产名对不上时 A1 口径会红', !exists(THUMB_DIR + 'cloud-nonexistent.png'));

    lines.push('');
    lines.push(ok ? '[PASS] a13-immersive-thumb 全部通过' : '[FAIL] a13-immersive-thumb 有红项');
    console.log(lines.join('\n'));
    return Promise.resolve({ ok: ok, lines: lines });
}

module.exports = { name: 'local/a13-immersive-thumb', run: run };
if (require.main === module) {
    run().then(function (r) { process.exitCode = r.ok ? 0 : 1; }, function (e) {
        console.log('[FAIL] 套件异常：' + (e && e.message));
        process.exitCode = 1;
    });
}
