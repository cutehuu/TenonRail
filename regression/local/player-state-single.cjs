'use strict';
/**
 * 原生单份：壳里「当前曲目」只住 SdyPlayerState，引擎不留实例副本。
 * 防：!/private String preparedUrl/
 * 防：!/private String displayTitle/
 * 防：!/private String coverUrl/
 * 防：!/private\s+String\s+preparedUrl\s*=/
 * 防：!/private\s+String\s+displayTitle\s*=
 * 防：!/private String displayTitle = "";/
 * 防：!/this.curTitle/
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const ENGINE = 'mobile/android/app/src/main/java/com/your-project/app/SdyNativePlayerEngine.java';
const STATE = 'mobile/android/app/src/main/java/com/your-project/app/SdyPlayerState.java';

function read(root, rel) {
    const abs = path.join(baseFor(root, rel), rel);
    return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
    const root = repoRoot();
    const engine = read(root, ENGINE);
    const state = read(root, STATE);
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        if (cond) lines.push('[OK] ' + name);
        else { ok = false; lines.push('[FAIL] ' + name); }
    }
    pass('L2 状态表持有当前曲目七字段',
        /static String curId = "";/.test(state)
        && /static String curUrl = "";/.test(state)
        && /static String curTitle = "";/.test(state)
        && /static String curArtist = "";/.test(state)
        && /static String curGenre = "";/.test(state)
        && /static String curCover = "";/.test(state)
        && /static boolean curFavorited;/.test(state));
    pass('L2 状态表有清空入口 clearCurrent', /static void clearCurrent\(\) \{/.test(state));
    pass('L2 引擎不再留当前曲目实例副本',
        !/private\s+String\s+preparedUrl\s*=/.test(engine)
        && !/private\s+String\s+preparedTrackId\s*=/.test(engine)
        && !/private\s+String\s+displayTitle\s*=/.test(engine)
        && !/private\s+String\s+displayArtist\s*=/.test(engine)
        && !/private\s+String\s+displayGenre\s*=/.test(engine)
        && !/private\s+String\s+coverUrl\s*=/.test(engine)
        && !/private\s+boolean\s+favorited\s*;/.test(engine));
    pass('L2 引擎不许自开第二份当前曲目字段',
        !/this\.(curId|curUrl|curTitle|curArtist|curGenre|curCover)\s*=/.test(engine));
    pass('L2 引擎读写都走 SdyPlayerState.cur',
        /SdyPlayerState\.curTitle = /.test(engine)
        && /SdyPlayerState\.curId = /.test(engine)
        && /return SdyPlayerState\.curTitle;/.test(engine));
    pass('L2 停播清当前曲目', /SdyPlayerState\.clearCurrent\(\);/.test(engine));
    pass('L2 收口清单：applyChrome／prepare／seekToMediaId／syncFromCurrentItem／release 全在引擎',
        /private void applyChrome\(/.test(engine)
        && /void prepare\(/.test(engine)
        && /void seekToMediaId\(/.test(engine)
        && /private void syncFromCurrentItem\(/.test(engine)
        && /void release\(\)/.test(engine));
    const version = require('../../scripts/lib/tenonrail-shell-version.cjs').gradleVersion(root);
    const php = read(root, 'includes/tenonrail_app_version.php');
    const code = /'version_code'\s*=>\s*(\d+)/.exec(php);
    const name = /'version_name'\s*=>\s*'([^']+)'/.exec(php);
    pass('L2 当前 Gradle 和 PHP 壳号、版本名一致', !!version && !!code && !!name
        && version.code === code[1] && version.name === name[1]);
    return { ok: ok, lines: lines };
}

module.exports = { name: 'local/player-state-single', run: run };
