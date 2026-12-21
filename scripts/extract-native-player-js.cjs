'use strict';

const fs = require('fs');
const path = require('path');

const appPath = path.join(__dirname, '..', 'content', 'js', 'tenonrailNativeApp.js');
const outPath = path.join(__dirname, '..', 'content', 'js', 'tenonrailNativePlayer.js');
const lines = fs.readFileSync(appPath, 'utf8').split(/\r?\n/);

if (lines.some((l) => /function bindNativePlayer\s*\(/.test(l))) {
    console.error('already extracted (bindNativePlayer present); abort');
    process.exit(1);
}

// 1-based inclusive: prepareNativePlayerOpen .. isNativePlayerUiOpen
const start = 1907;
const end = 5605;
const body = lines.slice(start - 1, end).join('\n');

const hostNames = [
    'isNative',
    'fetchJson',
    'nativePlayerUiPlugin',
    'isNativePlayerUiFlagOn',
    'canOpenNativePlayerUi',
    'currentFullModeId',
    'currentModeWantsNativeUi',
    'getInstalledVersionCode',
    'isNativePlayerUiAvailable',
    'nativePlaybackPlugin',
];

const hostBinds = hostNames
    .map((n) => `        var ${n} = host.${n};`)
    .join('\n');

const exported = [
    'prepareNativePlayerOpen',
    'setNativeGlBg',
    'punchNativeGlPaint',
    'canUseNativeGlBg',
    'settleWebFullPlayerAccept',
    'openNativePlayerUi',
    'updateNativePlayerUi',
    'closeNativePlayerUi',
    'endNativePlayerSheetChrome',
    'syncNativePlayerUiForMode',
    'syncNativeCloudChrome',
    'isNativePlayerUiOpen',
    'setNativePlayerUiSuspended',
    'setNativeActionChrome',
    'releaseNativePlayerSheet',
    'scheduleReleaseNativePlayerSheet',
    'revealWebPlayerAfterNative',
    'bindNativePlayerUiClosed',
];

const returnObj = exported.map((n) => `            ${n}: ${n}`).join(',\n');

const header = `/**
 * 鲁班锁 · 原生播放页（从 tenonrailNativeApp 剔出）
 * 登录 / OTA / session 仍在 NativeApp。由此文件 attach(host)。
 */
(function (global) {
    'use strict';

    function attach(host) {
        host = host || {};
${hostBinds}
        var nativePlayerUiBound = false;
        var nativePlayerUiOpen = false;
        var nativeModeHandoff = false;
        var nativeCloseKeepWeb = false;
        var NATIVE_PLAYER_MODE_IDS = { cloud: true, minimal: true };
        var nativeSleepBound = false;
        var nativeSuspendKeys = {};
        var nativeActionChrome = { favorited: false, downloaded: false, commentCount: 0 };
        var nativeFakeLandscape = false;
        var nativeFxPushTimer = 0;

`;

const footer = `

        return {
${returnObj},
            isNativeModeHandoff: function () { return nativeModeHandoff; }
        };
    }

    global.TenonRailNativePlayer = { attach: attach };
})(typeof window !== 'undefined' ? window : globalThis);
`;

fs.writeFileSync(outPath, header + body + footer, 'utf8');
console.log('wrote', outPath, 'body lines', body.split('\n').length);

const trampolines = exported.concat(['isNativeModeHandoff']).map((n) => {
    const fallback = n.indexOf('isNative') === 0 || n.indexOf('can') === 0 || n.indexOf('prepare') === 0
        ? 'false'
        : 'undefined';
    return [
        `    function ${n}() {`,
        `        return nativePlayerApi && typeof nativePlayerApi.${n} === 'function'`,
        `            ? nativePlayerApi.${n}.apply(null, arguments)`,
        `            : ${fallback};`,
        `    }`,
    ].join('\n');
}).join('\n\n');

const bindBlock = `
    var nativePlayerApi = null;

    function bindNativePlayer() {
        var np = global.TenonRailNativePlayer;
        if (!np || typeof np.attach !== 'function') {
            return;
        }
        nativePlayerApi = np.attach({
            isNative: isNative,
            fetchJson: fetchJson,
            nativePlayerUiPlugin: nativePlayerUiPlugin,
            isNativePlayerUiFlagOn: isNativePlayerUiFlagOn,
            canOpenNativePlayerUi: canOpenNativePlayerUi,
            currentFullModeId: currentFullModeId,
            currentModeWantsNativeUi: currentModeWantsNativeUi,
            getInstalledVersionCode: getInstalledVersionCode,
            isNativePlayerUiAvailable: isNativePlayerUiAvailable,
            nativePlaybackPlugin: nativePlaybackPlugin,
        });
    }

${trampolines}

    bindNativePlayer();
`;

const part1 = lines.slice(0, 1648);
const modeIdsLine = lines[1652];
const part2 = lines.slice(1659, 1906).map((line) => {
    if (line === '        var fv = fullPlayerApi();') {
        return '        var fv = global.SdyFullPlayerView && global.SdyFullPlayerView.active;';
    }
    return line;
});
const part3 = lines.slice(5606);

const next = []
    .concat(part1)
    .concat(['', modeIdsLine, ''])
    .concat(part2)
    .concat(bindBlock.split(/\r?\n/))
    .concat(part3)
    .join('\n');

if (!next.endsWith('\n')) {
    fs.writeFileSync(appPath, next + '\n', 'utf8');
} else {
    fs.writeFileSync(appPath, next, 'utf8');
}
console.log('spliced', appPath);
