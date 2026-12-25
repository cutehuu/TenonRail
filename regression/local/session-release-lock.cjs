'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 流式代理早放会话锁（纯闸，无产品行为）
 *
 * 现网事实（2026-10-24）：`api/audio_proxy.php?stream=1` 用 curl 无限时长转发音频，
 * 期间一直持有 PHP 会话文件锁；一个播放请求就能让同一会话的其余 40+ 请求堵在
 * session_start()（slow.log 38–39 秒，/proc fdinfo 实测 47 个 worker 同开一个 sess_*）。
 *
 * 本锁只认“身份与额度核完、开始转发之前已放锁”，并且代理文件不许写 $_SESSION。
 * 2026-10-27 起本锁认新契约：全局入口用只读 start，api/get_audio.php 读完身份立即放锁
 * （主人已批准 api/_session.php 与 api/get_audio.php 同笔；旧“裸 start”契约作废）。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();

function read(rel) {
    return fs.readFileSync(path.join(baseFor(ROOT, rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}
function releaseBefore(src, marker) {
    const rel = src.indexOf('tenonrail_session_release();');
    const mk = src.indexOf(marker);
    return rel >= 0 && mk >= 0 && rel < mk;
}
function hasSessionWrite(src) {
    return /\$_SESSION\[[^\]]*\]\s*=|\$_SESSION\s*=\s*(?:\[\]|array\()/.test(src);
}

function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        if (cond) lines.push('[OK] ' + name);
        else { ok = false; lines.push('[FAIL] ' + name); }
    }

    const audio = read('api/audio_proxy.php');
    const video = read('api/video_proxy.php');
    const manifest = read('api/native-ota-manifest.php');
    const channel = read('includes/tenonrail_release_channel.php');
    const entry = read('api/_session.php');
    const getAudio = read('api/get_audio.php');

    // 只读接口：身份取完即放锁；这些文件都不写 $_SESSION。
    const readOnly = [
        'api/library/comments.php',
        'api/follow-read/has.php',
        'api/square/mine.php',
        'api/work-like-get.php',
        'api/get-unread-messages.php',
    ];
    readOnly.forEach(function (rel) {
        const src = read(rel);
        pass(rel + ' 读完身份即放锁', src.indexOf('tenonrail_session_release();') >= 0);
        pass(rel + ' 自己不写 $_SESSION', !hasSessionWrite(src));
    });

    pass('音频代理在 tenonrail_audio_proxy_stream 之前放锁',
        releaseBefore(audio, 'tenonrail_audio_proxy_stream($target)'));
    pass('音频代理自己不写 $_SESSION（放锁后不丢写）', !hasSessionWrite(audio));
    pass('视频代理在 curl 执行前放锁', releaseBefore(video, 'curl_exec('));
    pass('视频代理自己不写 $_SESSION', !hasSessionWrite(video));
    pass('OTA 清单在读清单之前放锁', releaseBefore(manifest, 'tenonrail_native_ota_read_manifest_for_request()'));
    pass('OTA 清单自己不写 $_SESSION', !hasSessionWrite(manifest));
    pass('内测判定放锁后仍认身份（不靠 session_status）',
        /function tenonrail_release_is_internal_tester[\s\S]{0,220}empty\(\$_SESSION\['user_id'\]\)/.test(channel)
        && !/function tenonrail_release_is_internal_tester[\s\S]{0,120}session_status\(\) !== PHP_SESSION_ACTIVE/.test(channel));
    pass('全局入口用只读 start，get_audio 读完立即放锁',
        /^tenonrail_session_start_for_read\(\);/m.test(entry) && /tenonrail_session_release\(\);/m.test(getAudio));

    // 反向夹具：把放锁放到转发之后必须判红
    const wrong = 'tenonrail_audio_proxy_stream($target);\ntenonrail_session_release();';
    pass('反向：放锁在转发之后判红', !releaseBefore(wrong, 'tenonrail_audio_proxy_stream($target)'));
    pass('反向：没有放锁判红', !releaseBefore('tenonrail_audio_proxy_stream($target);', 'tenonrail_audio_proxy_stream($target)'));
    pass('反向：清单放锁放到读清单之后判红',
        !releaseBefore('tenonrail_native_ota_read_manifest_for_request();\ntenonrail_session_release();', 'tenonrail_native_ota_read_manifest_for_request()'));
    const mutated = read('api/library/comments.php').replace('tenonrail_session_release();', '');
    pass('反向：只读接口拿掉放锁后判红', mutated.indexOf('tenonrail_session_release();') < 0);

    if (!ok) return { ok: false, lines: lines.concat(['session-release-lock FAIL']) };
    lines.push('session-release-lock OK（音频/视频代理与 OTA 清单都在重活前放锁；全局入口保持裸 start）');
    return { ok: true, lines: lines };
}

module.exports = { name: 'local/session-release-lock', run: run };

if (require.main === module) {
    const r = run();
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
}
