'use strict';

/**
 * 判据口径：白名单外 session 接口数必须为 0，才算「统一 bootstrap」达成。
 * session 引导例外白名单（N2 收口①②，2026-11-01）。
 * 键＝相对路径，值＝{ verdict, reason, anchor, note, readers }。
 * verdict=keep 必须保留 session 引导（会话数据/写会话/锁序/二进制流/站长鉴权）；
 * verdict=merge-candidate 本件未使用会话数据，机械上可并入 api/_boot.php（产品改动另开刀）。
 * 闸：regression/local/api-dialect-ratchet.cjs。
 */
const REASONS = {
  'session-write': '写会话（$_SESSION 赋值或销毁），unified 不能替代',
  'session-read': '读会话身份做授权或按身份取数',
  'session-lock': '读身份后须显式放会话锁（tenonrail_session_release），放锁时机是并发约定',
  'binary-proxy': '非 JSON 出口（302 重定向或字节流转发），JSON helper 不适用',
  'owner-admin': '站长鉴权（tenonrail_site_owner_can_manage），身份来自会话',
  'no-session-use': '本件未使用会话数据，session 引导属历史惯性'
};

/* 条目数上限：只降不升（并入 api/_boot.php 才许往下走）。raiseLog 记每一次抬高的刀与理由。 */
const ENTRY_CEILING = 11; /* N2-BOOT-UNIFY 第一批并档 3 件后往下钉：14→11（只降不升） */
const RAISE_LOG = [
  {
    at: '2026-11-02',
    knife: 'DEBT-TEETH 收口笔（登记现读 14 条为上界）',
    keys: { entryCeiling: 14 },
    why: 'N2-BOOT-EXC 4b970a8d 把方言棘轮 7→13 并落 14 件白名单；本刀把件数钉成只降不升的上界，新增 session 例外须同笔降一条或走 release_waiver。'
  }
];

const ENTRIES = {
  'api/audio_proxy.php': {
    verdict: 'keep',
    reason: 'binary-proxy',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "本件改走统一 JSON 出口、不再输出 302 或字节流时撤销",
    anchor: 'api/audio_proxy.php:6',
    note: '默认 302 到 OSS，?stream=1 时转发字节（波形）；错误体是 text/plain（api/audio_proxy.php:13、:32、:39、:56），JSON helper 不适用。session 引导同时提供 CORS 与支付拒付引导（api/_session.php:8-9）。',
    readers: ['content/js/tenonrailAudioAccessFresh.js:11', 'content/js/tenonrailAheadCutLayer.js:16']
  },
  'api/crash-log.php': {
    verdict: 'keep',
    reason: 'session-read',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "身份读取改走统一引导的会话出口（本件不再 require _session.php）时撤销",
    anchor: 'api/crash-log.php:16',
    note: "用 $_SESSION['user_id'] 关联崩溃记录（未登录按 0 记）。",
    readers: ['content/js/tenonrailCrashLog.js:556']
  },
  'api/get-videos.php': {
    verdict: 'keep',
    reason: 'session-read',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "身份读取改走统一引导的会话出口（本件不再 require _session.php）时撤销",
    anchor: 'api/get-videos.php:15',
    note: '未登录直接 401（api/get-videos.php:16），列表按登录身份出。',
    readers: ['content/js/tenonrailHomeVideo.js:24']
  },
  'api/get_audio.php': {
    verdict: 'keep',
    reason: 'session-lock',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "放锁时机并入统一引导（本件不再显式调放锁函数）时撤销",
    anchor: 'api/get_audio.php:17',
    note: '读完身份立刻 tenonrail_session_release() 放锁，再走慢速 OSS 签发（api/get_audio.php:24 起），放锁时机是并发约定。',
    readers: ['content/js/tenonrailAudioAccess.js:114']
  },
  'api/logout.php': {
    verdict: 'keep',
    reason: 'session-write',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "会话写入改由 api/_boot.php 统一持有、本件不再自己开会话时撤销",
    anchor: 'api/logout.php:12',
    note: 'api/logout.php:12 清空 $_SESSION、:18 session_destroy()、:20-21 清 cookie；unified 无法替代写会话。',
    readers: ['content/js/native/native-auth.js:70']
  },
  'api/native-ota-manifest.php': {
    verdict: 'keep',
    reason: 'session-lock',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "放锁时机并入统一引导（本件不再显式调放锁函数）时撤销",
    anchor: 'api/native-ota-manifest.php:27',
    note: '直引 includes/tenonrail_session.php（api/native-ota-manifest.php:22）而非 api/_session.php；:24 启动、:27 放锁，清单按登录身份读 latest/stable；POST 分支走解包器（:15-17）。',
    readers: ['content/js/native/native-ota.js:142']
  },
  'api/release-promote-progress.php': {
    verdict: 'keep',
    reason: 'owner-admin',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "站长鉴权并入统一引导的权限段时撤销",
    anchor: 'api/release-promote-progress.php:12',
    note: 'tenonrail_site_owner_can_manage() 站长鉴权，身份来自会话；非站长 403。',
    readers: ['content/js/tenonrailReleasePromoteBar.js:75']
  },
  'api/release-promote.php': {
    verdict: 'keep',
    reason: 'owner-admin',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "站长鉴权并入统一引导的权限段时撤销",
    anchor: 'api/release-promote.php:16',
    note: '站长鉴权后转正式版（stable 通道），非站长 403；写发布态，不能放开。',
    readers: ['content/js/tenonrailReleasePromote.js:69']
  },
  'api/report_listen.php': {
    verdict: 'keep',
    reason: 'session-lock',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "放锁时机并入统一引导（本件不再显式调放锁函数）时撤销",
    anchor: 'api/report_listen.php:46',
    note: 'api/report_listen.php:44 取身份、:46 放锁；:47-49 登录且时长>0 才记收听偏好。',
    readers: ['content/js/tenonrailAudioAccess.js:418']
  },
  'api/video_proxy.php': {
    verdict: 'keep',
    reason: 'binary-proxy',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "本件改走统一 JSON 出口、不再输出 302 或字节流时撤销",
    anchor: 'api/video_proxy.php:5',
    note: '同 audio_proxy：302 或字节流，错误体 text/plain（api/video_proxy.php:12、:25、:32、:39），key 必须 sp/…；URL 由服务端签发（api/get-video.php:112），原生播放器按路径放行（SdyNativeVideoEngine.java:65）。',
    readers: ['api/get-video.php:112', 'mobile/android/app/src/main/java/com/your-project/app/SdyNativeVideoEngine.java:65']
  },
  'api/vip-shelf.php': {
    verdict: 'keep',
    reason: 'session-read',
    owner: '站长',
    due: '2026-12-30',
    undo_when: "身份读取改走统一引导的会话出口（本件不再 require _session.php）时撤销",
    anchor: 'api/vip-shelf.php:15',
    note: "按 $_SESSION['user_id'] 出会员货架；未登录 401（api/vip-shelf.php:17）。",
    readers: ['content/js/vipIntroModule.js:60']
  }
};

module.exports = {
  version: 1,
  generatedAt: '2026-11-01',
  policy: 'bootstrap=session 的接口逐件定性；verdict=keep 必须保留 session 引导，verdict=merge-candidate 可并入 api/_boot.php（另开产品刀）',
  reasons: REASONS,
  entries: ENTRIES, entryCeiling: ENTRY_CEILING, raiseLog: RAISE_LOG
};
