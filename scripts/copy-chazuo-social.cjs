'use strict';
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();

const fs = require('fs');
const path = require('path');

const repo = path.resolve(__dirname, '..');
const tea = path.resolve(repo, '..', 'songduke');

function readTea(rel) {
  return fs.readFileSync(path.join(tea, rel), 'utf8');
}

function writeSdy(rel, text) {
  const dest = path.join(repo, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, text);
  console.log('wrote', rel, Buffer.byteLength(text), 'bytes');
}

function renameMomentTables(src) {
  return src
    .replace(/\bcomment_notifications\b/g, 'sdy_comment_notifications')
    .replace(/\blike_notifications\b/g, 'sdy_like_notifications')
    .replace(/\bmoment_comments\b/g, 'sdy_moment_comments')
    .replace(/\bmoment_likes\b/g, 'sdy_moment_likes')
    .replace(/\bFROM moments\b/g, 'FROM sdy_moments')
    .replace(/\bINTO moments\b/g, 'INTO sdy_moments')
    .replace(/\bUPDATE moments\b/g, 'UPDATE sdy_moments')
    .replace(/\bJOIN moments\b/g, 'JOIN sdy_moments')
    .replace(/\bTABLE moments\b/g, 'TABLE sdy_moments');
}

function phpBoot(kind) {
  const extra = kind === 'moments'
    ? "sdy_ensure_moments_tables($link);\n"
    : '';
  return `<?php
require_once dirname(__DIR__) . '/includes/sdy_chazuo_api_boot.php';
${extra}`;
}

function stripPhpOpenAndDb(src) {
  let s = src.replace(/^\uFEFF/, '');
  s = s.replace(/^<\?php\s*/m, '');
  s = s.replace(/require_once\s+__DIR__\s*\.\s*'\/\.\.\/db_connect\.php'\s*;\s*/g, '');
  s = s.replace(/require_once\s+'db_connect\.php'\s*;\s*/g, '');
  s = s.replace(/require_once\s+__DIR__\s*\.\s*'\/db_connect\.php'\s*;\s*/g, '');
  s = s.replace(/require_once\s+__DIR__\s*\.\s*'\/db_connect-message\.php'\s*;\s*/g, '');
  s = s.replace(/include_once\s+'db_connect-message\.php'\s*;\s*/g, '');
  s = s.replace(/include_once\s+'db_connect\.php'\s*;\s*/g, '');
  s = s.replace(/include_once\s+'\.\.\/db_config\.php'\s*;\s*/g, '');
  s = s.replace(/require_once\s+__DIR__\s*\.\s*'\/\.\.\/db_config\.php'\s*;\s*/g, '');
  s = s.replace(/session_start\(\)\s*;\s*/g, '');
  s = s.replace(/if\s*\(\s*session_status\(\)\s*===\s*PHP_SESSION_NONE\s*\)\s*\{[\s\S]*?session_start\(\);\s*\}\s*/g, '');
  s = s.replace(/if\s*\(\s*!isset\(\$_SESSION\)\s*\)\s*\{\s*(?:\/\/[^\n]*\n)?\s*(?:\/\/[^\n]*\n)?\s*@?session_start\(\);\s*(?:\/\/[^\n]*\n)?\s*\}\s*/g, '');
  return s;
}

function patchSpa(src) {
  return src
    .replace(/\/\\\/chazuo\(-pc\)\?\\\.php\/\.test\(window\.location\.pathname\)/g, 'window.SdySocialSpa')
    .replace(/window\.location\.pathname\.includes\(['"]chazuo\.php['"]\)/g, 'window.SdySocialSpa')
    .replace(/window\.location\.pathname === '\/'/g, 'window.SdySocialSpa');
}

function wrapPhp(teaRel, destRel, kind) {
  const raw = readTea(teaRel);
  let body = stripPhpOpenAndDb(raw);
  if (kind === 'moments' || kind === 'momentNotify') {
    body = renameMomentTables(body);
  }
  if (kind === 'mysqli' || kind === 'mysqliNotify') {
    body = body.replace(
      /\$conn\s*=\s*mysqli_connect\s*\([\s\S]*?\)\s*;/,
      '$conn = sdy_chazuo_mysqli();'
    );
  }
  if (kind === 'mysqliNotify') {
    body = renameMomentTables(body);
  }
  writeSdy(destRel, phpBoot(kind === 'moments' || kind === 'momentNotify' ? 'moments' : '') + body);
}

function patchJs(src) {
  let s = patchSpa(src);
  s = s.replace(/export function initMomentsPage/, 'function initMomentsPage');
  s = s.replace(/export function initMomentDetailPage/, 'function initMomentDetailPage');
  if (s.indexOf('function initMomentsPage') !== -1 && s.indexOf('window.initMomentsPage') === -1) {
    s += '\nwindow.initMomentsPage = initMomentsPage;\n';
  }
  if (s.indexOf('function initMomentDetailPage') !== -1 && s.indexOf('window.initMomentDetailPage') === -1) {
    s += '\nwindow.initMomentDetailPage = initMomentDetailPage;\n';
  }
  s = s.replace(
    /function playTrack\(trackId\) \{[\s\S]*?window\.location\.href = `\/player\.php\?id=\$\{trackId\}`;\s*\}\s*\}/,
    `function playTrack(trackId) {
    if (window.SdyPlayTrackFromMoment) {
        window.SdyPlayTrackFromMoment(trackId);
        return;
    }
    if (window.miniPlayerInstance) {
        window.miniPlayerInstance.shouldAutoPlay = true;
        window.miniPlayerInstance.loadTrack(trackId)
            .then(() => {
                if (window.miniPlayerInstance.currentTrackInfo) {
                    window.miniPlayerInstance.updateTrackInfo(window.miniPlayerInstance.currentTrackInfo);
                }
            })
            .catch(error => {
                console.error('播放失败:', error);
                showToast('播放失败，请重试');
            });
    } else {
        window.location.href = '/player.php?id=' + trackId;
    }
}`
  );
  s = s.replace(
    /if \(document\.readyState === 'loading'\) \{\s*document\.addEventListener\('DOMContentLoaded', function\(\) \{\s*\/\/[^\n]*\n\s*setTimeout\(initMessageListPage, 100\);\s*\}\);\s*\} else \{\s*setTimeout\(initMessageListPage, 100\);\s*\}/,
    '// 鲁班锁 SPA：不在首页自动初始化消息列表'
  );
  s = '/* 鲁班锁 · 茶座模块原样接入；/api/ 由 tenonrailChazuoSocialAdapter 改写到本站 */\n' + s;
  if (!/\(function\s*\(/.test(s)) {
    s = s.replace('\n', '\n(function() {\n\'use strict\';\n') + '\n})();\n';
  }
  return s;
}

const jsHead = '';

writeSdy('content/js/themeManager.js', readTea('js/themeManager.js'));
writeSdy('content/js/avatar-helper.js', readTea('js/avatar-helper.js').replace(
  "const DEFAULT_AVATAR = '/avatar/default_ava.png';",
  "const DEFAULT_AVATAR = 'https://" + TENONRAIL_HOST + "/avatar/default_ava.png';"
));
writeSdy('content/js/momentsModule.js', patchJs(readTea('js/momentsModule.js')));
writeSdy('content/js/momentDetailModule.js', patchJs(readTea('js/momentDetailModule.js')));
writeSdy('content/js/messageListModule.js', patchJs(readTea('js/messageListModule.js')));
writeSdy('content/js/notificationModule.js', patchJs(readTea('js/notificationModule.js')));
writeSdy('content/js/messageCacheManager.js', readTea('js/messageCacheManager.js'));
writeSdy('content/js/messageDetailModule.js', patchJs(readTea('js/messageDetailModule.js')));

function stripTrailingScript(src) {
  return src.replace(/<script[\s\S]*?<\/script>\s*$/i, '');
}

writeSdy('content/moments-container.php', stripTrailingScript(readTea('moments-container.php')));
writeSdy('content/moment-detail-container.php', stripTrailingScript(readTea('moment-detail-container.php')));
writeSdy('content/message-list-container.php', stripTrailingScript(readTea('message-list-container.php')));
writeSdy('content/like-notifications-container.php', stripTrailingScript(readTea('like-notifications-container.php')));
writeSdy('content/comment-notifications-container.php', stripTrailingScript(readTea('comment-notifications-container.php')));
writeSdy('content/message-detail-container.php', stripTrailingScript(readTea('message-detail-container.php')));
writeSdy('content/css/moment-detail.css', readTea('css/moment-detail.css'));

wrapPhp('api/moments.php', 'api/moments.php', 'moments');
wrapPhp('api/get-moment-detail.php', 'api/get-moment-detail.php', 'moments');
wrapPhp('api/get-moment-likes.php', 'api/get-moment-likes.php', 'moments');
wrapPhp('api/get-unread-messages.php', 'api/get-unread-messages.php', 'mysqliNotify');
wrapPhp('api/get-conversations.php', 'api/get-conversations.php', 'pdo');
wrapPhp('api/get-messages.php', 'api/get-messages.php', 'pdo');
wrapPhp('api/send-message.php', 'api/send-message.php', 'pdo');
wrapPhp('api/mark-messages-read.php', 'api/mark-messages-read.php', 'pdo');
wrapPhp('api/query-conversation.php', 'api/query-conversation.php', 'pdo');
wrapPhp('api/get-notification-counts.php', 'api/get-notification-counts.php', 'momentNotify');
wrapPhp('api/get-comment-notifications.php', 'api/get-comment-notifications.php', 'momentNotify');
wrapPhp('api/get-like-notifications.php', 'api/get-like-notifications.php', 'momentNotify');
wrapPhp('api/mark-all-comment-notifications-read.php', 'api/mark-all-comment-notifications-read.php', 'momentNotify');
wrapPhp('api/mark-all-like-notifications-read.php', 'api/mark-all-like-notifications-read.php', 'momentNotify');
wrapPhp('api/get-user-info.php', 'api/get-user-info.php', 'pdo');
wrapPhp('api/block-user.php', 'api/block-user.php', 'pdo');
wrapPhp('api/hot-keywords.php', 'api/hot-keywords.php', 'pdo');
wrapPhp('api/upload_moment_image.php', 'api/upload_moment_image.php', 'pdo');

let upload = fs.readFileSync(path.join(repo, 'api', 'upload_moment_image.php'), 'utf8');
upload = upload.replace(
  "$uploadDir = $_SERVER['DOCUMENT_ROOT'] . '/moments_images/';",
  "$uploadDir = dirname(__DIR__) . '/uploads/sdy_moments/';"
);
upload = upload.replace(
  "'imageUrl' => '/moments_images/' . $fileName,",
  "'imageUrl' => '/your-project/uploads/sdy_moments/' . $fileName,"
);
fs.writeFileSync(path.join(repo, 'api', 'upload_moment_image.php'), upload);
console.log('patched upload_moment_image.php dest dir');

console.log('copy-chazuo-social done');
