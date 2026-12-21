'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 商店包 / 完整包分家：
 * - 完整版主清单保留 REQUEST_INSTALL_PACKAGES；store 源集把它 remove。
 * - store 构建注入 UA 标记 TenonRailAppStore；完整版不注入。
 * - JS 见到标记后隐藏下载/自更新入口并跳过 APK 门闸。
 */
const fs = require('fs');
const path = require('path');

function read(rel) {
    const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
    return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        if (cond) lines.push('[OK] ' + name);
        else { ok = false; lines.push('[FAIL] ' + name); }
    }

    const mainMan = read('mobile/android/app/src/main/AndroidManifest.xml');
    const storeMan = read('mobile/android/app/src/store/AndroidManifest.xml');
    const mainCfg = read('mobile/android/app/src/main/assets/capacitor.config.json');
    const storeCfg = read('mobile/android/app/src/store/assets/capacitor.config.json');
    const gradle = read('mobile/android/app/build.gradle');
    const js = read('content/js/tenonrailStoreBuild.js');
    const apk = read('content/js/native/native-apk.js');
    const upd = read('content/js/tenonrailProfileUpdate.js');
    const list = read('content/version-lists/js-03-app-shell.php');
    const runCjs = read('regression/run.cjs');

    pass('完整版主清单保留安装权限', mainMan.indexOf('REQUEST_INSTALL_PACKAGES') >= 0);
    pass('商店清单 remove 安装权限', /REQUEST_INSTALL_PACKAGES/.test(storeMan) && /tools:node="remove"/.test(storeMan));
    pass('完整版 UA 无商店标记', /"appendUserAgent": "TenonRailApp"/.test(mainCfg) && mainCfg.indexOf('TenonRailAppStore') < 0);
    pass('商店 UA 带商店标记', /"appendUserAgent": "TenonRailApp TenonRailAppStore"/.test(storeCfg));
    pass('gradle 有 store 构建类型', /store\s*\{/.test(gradle) && /initWith release/.test(gradle));
    pass('JS 识别商店标记', /TenonRailAppStore/.test(js) && /TENONRAIL_STORE_BUILD/.test(js));
    pass('隐藏下载入口', /#btn-profile-download/.test(js) && /#profile-download-overlay/.test(js) && /#btn-auto-apk/.test(js));
    pass('APK 门闸商店跳过', /global\.TENONRAIL_STORE_BUILD\) return apkGate/.test(apk));
    pass('检查更新跳过 APK', /global\.TENONRAIL_STORE_BUILD \? Promise\.resolve\(false\)/.test(upd));
    pass('清单先加载 store 模块', list.indexOf('js/tenonrailStoreBuild.js') >= 0 && list.indexOf('js/tenonrailStoreBuild.js') < list.indexOf('js/tenonrailApkGate.js'));
    pass('锁已注册', /require\('\.\/local\/store-build-split\.cjs'\)/.test(runCjs));

    return { ok: ok, lines: lines };
}

module.exports = { name: 'store-build-split', run: run };
