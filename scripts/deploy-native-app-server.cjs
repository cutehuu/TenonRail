#!/usr/bin/env node
/**
 * 鲁班锁 · 打包站点 /sample-project/ 部署目录（站名读 server.host）
 *
 * 输出：dist/sample-project-native-deploy/
 * 上传：将 dist 内全部文件放到站点 /sample-project/ 对应物理目录
 */
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const path = require('path');
const { loadDeployLocalEnv } = require('./deploy-local-env.cjs');
const { getDeployRoot, setDeployRoot, DEFAULT_ROOT } = require('./deploy-paths.cjs');
const { assertManifestMatchesDisk } = require('./mobile-native-ota-index.cjs');
const { writeUnpackConfigPhp } = require('./deploy-unpack-ip.cjs');
const { buildStamp } = require('./lib/tenonrail-build-stamp.cjs');

/* 维护动作放行 safe-delete（2026-11-11）：重建 dist 部署树时，回收站 hook 的 5s 超时会把重建拖死；
   只关本进程的删除 hook，SDY_KEEP_SAFE_DELETE=1 可保留保护。 */
try { require('./lib/tenonrail-release-env.cjs').applyMaintenanceEnv(); } catch (eEnv) { /* 环境引导失败不挡主流程 */ }

const repoRoot = path.resolve(__dirname, '..');
const otaSrc = path.join(repoRoot, 'app', 'mobile', 'native');
const PUBLIC_BASE = 'https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase');

/** 鲁班锁 v2 部署文件 */
const DEPLOY_FILES = [
  ...require('./lib/tenonrail-product-surface.cjs').SITE_ENTRY_FILES,
  'api/_json.php',
  'api/_boot.php',
  'api/_session.php',
  'api/db_connect.php',
  /* 2026-11-19：站长「付费开关」的写入口。这份清单是白名单，漏登记＝线上 404，
     前端 fetch 拿到 HTML 报 `Unexpected token '<'`（当天实测）。新增 api 文件必须同笔登记。 */
  'api/admin/listing-free.php',
  'api/login.php',
  'api/register.php',
  'api/send-sms.php',
  'api/reset-password.php',
  'api/check-username.php',
  'api/logout.php',
  'api/get_audio.php',
  'api/skin-pack.php',
  'api/report_listen.php',
  'api/audio_proxy.php',
  'api/app_bootstrap.php',
  'api/app-state.php',
  'api/sample-project_site_auth.php',
  'api/release-promote.php',
  'api/release-promote-progress.php',
  'includes/sample-project_release_promote_run.php',
  'includes/sample-project_release_channel.php',
  'api/native-ota-manifest.php',
  'api/asset-manifest.php',
  'api/content/works.php',
  'api/content/work.php',
  'api/content/search.php',
  'api/content/health.php',
  'api/content/categories.php',
  'api/content/category_counts.php',
  'api/content/feed.php',
  'api/content/catalog.php',
  'api/content/catalog-index.php',
  'api/moments.php',
  'api/moments/bootstrap.php',
  'api/moments/helpers.php',
  'api/moments/actions/publish.php',
  'api/moments/actions/list.php',
  'api/moments/actions/user_list.php',
  'api/moments/actions/like.php',
  'api/moments/actions/comment.php',
  'api/moments/actions/get_comments.php',
  'api/moments/actions/delete.php',
  'api/moments/actions/delete_comment.php',
  'api/moments/actions/get_users.php',
  'api/moment-replies.php',
  'includes/tenonrail_moments_sensitive.php',
  'api/get-moment-detail.php',
  'api/get-moment-likes.php',
  'api/get-unread-messages.php',
  'api/get-conversations.php',
  'api/get-messages.php',
  'api/send-message.php',
  'api/mark-messages-read.php',
  'api/query-conversation.php',
  'api/get-notification-counts.php',
  'api/get-comment-notifications.php',
  'api/get-like-notifications.php',
  'api/mark-all-comment-notifications-read.php',
  'api/mark-all-like-notifications-read.php',
  'api/get-user-info.php',
  'api/get-target-user-info.php',
  'api/user-stats.php',
  'api/user-ranking.php',
  'api/work-statistics.php',
  'api/vip-shelf.php',
  'api/get-profile.php',
  'api/update-profile.php',
  'api/update-privacy.php',
  'api/change-phone.php',
  'api/send-email-code.php',
  'api/change-email.php',
  'api/delete-account.php',
  'includes/sample-project_mail.php',
  'includes/sample-project_mail_config.php',
  'api/change_password.php',
  'api/upload_avatar.php',
  'api/block-user.php',
  'api/hot-keywords.php',
  'api/upload_moment_image.php',
  'api/get-title-suggestions.php',
  'api/log-user-event.php',
  'includes/tenonrail_discover_snap.php',
  'includes/tenonrail_discover_rank_dims.php',
  'includes/tenonrail_discover_rank_hydrate_guji.php',
  'includes/tenonrail_discover_rank_heji.php',
  'includes/tenonrail_discover_rank_hydrate_type.php',
  'includes/tenonrail_discover_rank_guji_cover.php',
  'includes/tenonrail_discover_rank_dim_backfill.php',
  'includes/tenonrail_discover_ranks_http.php',
  'includes/tenonrail_square_share.php',
  'includes/tenonrail_square_share_feed.php',
  'includes/tenonrail_square_share_feed_rows.php',
  'includes/tenonrail_user_follow.php',
  'api/discover/ranks.php',
  'api/discover/feed.php',
  'api/square/feed.php',
  'api/square/mine.php',
  'api/square/apply.php',
  'api/square/applies.php',
  'api/square/review.php',
  'api/square/audio.php',
  'api/follow/toggle.php',
  'api/follow/counts.php',
  'api/follow/list.php',
  'api/work-extras.php',
  'api/get-doc-export.php',
  'api/crash-log.php',
  'api/redemption-code.php',
  'api/list-my-redemption-codes.php',
  'api/list-invitees.php',
  'api/update-user-group.php',
  'includes/sample-project_referral.php',
  'includes/sample-project_referral_schema.php',
  'includes/sample-project_referral_bind.php',
  'api/app-users.php',
  'api/cover-proxy.php',
  'api/get-videos.php',
  'api/video-cover.php',
  'api/get-video.php',
  'api/video_proxy.php',
  'api/work-like.php',
  'api/work-like-get.php',
  'api/library/comments.php',
  'includes/tenonrail-work-likes.php', 'includes/tenonrail_work_fav_count.php', 'includes/tenonrail_work_count_bump.php', 'includes/tenonrail_work_like_set.php',
  'includes/tenonrail_follow_read.php',
  'api/follow-read/list.php',
  'api/follow-read/has.php',
  'api/follow-read/audio.php',
  'api/follow-read/upload.php',
  'api/follow-read/probe.php',
  'api/follow-read/delete.php',
  'includes/tenonrail_chazuo_api_boot.php',
  'includes/tenonrail_chazuo_behavior.php',
  'includes/tenonrail_user_rank_pack.php',
  'includes/sample-project_crash_log.php',
  'includes/crash-log/crash-log-gate.php',
  'includes/crash-log/crash-log-schema.php',
  'includes/crash-log/crash-log-version.php',
  'includes/crash-log/crash-log-extra.php',
  'includes/crash-log/crash-log-ingest.php',
  'includes/crash-log/crash-log-sample.php',
  'includes/crash-log/crash-log-query.php',
  'includes/crash-log/crash-log-probes.php',
  'includes/crash-log/crash-log-desk.php',
  'includes/crash-log/crash-log-issues.php',
  'includes/crash-log/crash-log-users.php',
  'includes/crash-log/crash-log-html.php',
  'includes/crash-log/crash-log-pages.php',
  'includes/sample-project_crash_log_noise.php',
  'includes/sample-project_crash_log_app_users.php',
  'includes/tenonrail_accept_probes.json',
  'includes/sample-project_redemption.php',
  'includes/sample-project_device_names.php',
  'includes/tenonrail_device_marketing_map.php',
  'includes/tenonrail_device_marketing_map_a.php',
  'includes/tenonrail_device_marketing_map_b.php',
  'includes/tenonrail_crash_log_issue_desk.php',
  'includes/tenonrail_user_behavior_log.php',
  'api/user-behavior-log.php',
  'api/user-behavior-dates.php',
  'api/library/playlists.php',
  'api/library/playlist.php',
  'api/library/home-tingdan.php',
  'api/library/home-guji.php',
  'api/library/home-author.php',
  'api/library/home-heji.php',
  'api/library/home-type.php',
  'api/library/home-ticai.php',
  'api/library/home-foryou.php',
  'api/library/progress.php',
  'api/library/favorites.php',
  'api/library/history.php',
  'includes/sample-project_db_config.php',
  'includes/sample-project_db_connect.php',
  'includes/sample-project_session.php',
  'includes/sample-project_chazuo_bridge.php',
  'includes/audio-access.php',
  'includes/tenonrail_list_signed_url.php',
  'includes/sample-project_listing_free.php',
  'includes/sample-project_listing_refuse.php',
  'includes/sample-project_listing_free.flag',
  'includes/oss-signed-url.php',
  'includes/sample-project_native_app_request.php',
  'includes/sample-project_api_cors.php',
  'includes/tenonrail_api_errors.php',
  'includes/tenonrail_api_auth.php',
  'includes/tenonrail_app_state.php',
  'includes/sample-project_rate_limit.php',
  'includes/sample-project_sms.php',
  'includes/sample-project_sms_config.php',
  'includes/sample-project_sms_config.example.php',
  'includes/sample-project_login_finish.php',
  'includes/sample-project_login_presence.php',
  'includes/sample-project_wx_login_config.php',
  'includes/sample-project_wx_login_config.example.php',
  'includes/sample-project_wx_login.php',
  'api/wx-login.php',
  'api/wx-bind.php',
  'api/wx-bind-candidates.php',
  'api/wx-bind-state.php',
  'includes/sample-project_app_presence.php',
  'includes/sample-project_site_base.php',
  'includes/sample-project_share_meta.php',
  'includes/sample-project_profile_helpers.php',
  'includes/sample-project_vip_privileges.php',
  'includes/sample-project_vip_packages.php',
  'includes/sample-project_pay_config.php',
  'includes/sample-project_pay_core.php',
  'includes/sample-project_pay_lantu.php',
  'includes/sample-project_pay_channel.php',
  'includes/sample-project_pay_wxofficial.php',
  'includes/sample-project_pay_wxofficial_config.php',
  'includes/sample-project_owner_dm.php',
  'includes/sample-project_promoter.php',
  'includes/sample-project_user_privacy.php',
  'api/promoter-apply.php',
  'api/promoter-apply-approve.php',
  'api/promoter-applies.php',
  'api/promoter-set.php',
  'api/promoter-list.php',
  'api/promoter-mine.php',
  'api/promoter-payout.php',
  'includes/sample-project_profile_stats.php',
  'includes/sample-project_native_ota_core.php',
  'includes/sample-project_release_version.php',
  'includes/sample-project_app_version.php',
  'includes/sample-project_app_vendor_oss.php',
  'includes/sample-project_asset_manifest_core.php',
  'includes/sample-project_service_worker_bootstrap.php',
  'includes/sample-project_native_deploy_unpack_core.php',
  'includes/media/work_audio.php',
  'includes/media/audio_duration_sync.php',
  'includes/media/works_query.php',
  'includes/media/works_around.php',
  'includes/media/category_query.php',
  'includes/media/tingdan_query.php',
  'includes/media/catalog_query.php',
  'includes/media/catalog_directory_group.php',
  'includes/media/guji_home_query.php',
  'includes/media/author_home_query.php',
  'includes/media/catalog_home_rec.php',
  'includes/media/heji_home_query.php',
  'includes/media/type_home_query.php',
  'includes/media/ticai_home_query.php',
  'includes/media/user_works_library.php',
  'includes/media/user_works_index_get.php',
  'includes/media/play_progress.php',
  'includes/media/home_recommend_ssr.php',
  'includes/tenonrail_user_listen_pref.php',
  'includes/tenonrail_listen_pref_list.php',
  'includes/tenonrail_listen_pref_names.php',
  'includes/tenonrail_listen_pref_tree.php',
  'includes/tenonrail_listen_pref_fold.php',
  'includes/tenonrail_listen_pref_ids.php',
  'includes/tenonrail_listen_pref_dup.php',
  'includes/tenonrail_listen_pref_type.php',
  'includes/tenonrail_message_ws_notify.php',
  'sync/sample-project_sync_auth.php',
  'sync/sample-project_sync_pull_core.php',
  'sync/sample-project_sync_push_core.php',
  'sync/api/pull.php',
  'sync/api/push.php',
  'api/random/pool.php',
  'api/random/pick.php',
  'includes/tenonrail_random_pick_store.php',
  'api/listen-pref.php',
  'includes/tenonrail_random_pool.php',
  'includes/tenonrail_random_mix.php',
  'includes/tenonrail_random_pick.php',
  'includes/tenonrail_random_pick_one.php',
  'includes/tenonrail_random_skip.php',
  'includes/tenonrail_random_like_share.php',
  'includes/tenonrail_random_like_share_map.php',
  'includes/tenonrail_random_like_share_items.php',
  'includes/tenonrail_random_like_share_quota.php',
  'includes/tenonrail_random_like_share_key_ids.php',
  'includes/tenonrail_random_like_share_opts.php',
  'includes/tenonrail_home_rec_like_left.php',
  'includes/tenonrail_like_pool_none.php',
  'includes/tenonrail_home_rec_like_half.php',
  'includes/tenonrail_like_accept.php',
  'includes/tenonrail_home_foryou_fill.php',
  'includes/tenonrail_random_seed_srt.php',
  'includes/tenonrail_cover_hex.php',
  'api/lyric-split.php',
  'includes/tenonrail_lyric_split.php',
  'includes/tenonrail_lyric_split_put.php',
  'includes/tenonrail_private_storage.php',
  'includes/tenonrail_private_secret.php',
  'pay/check.php',
  'pay/pay-return.php',
  'pay/vip.php',
  'pay/app-order.php',
  'pay/notify_wxofficial.php',
];

const DEPLOY_TREES = ['content', 'download', 'legal', 'pay', 'share', 'vendor', 'uploads'];

function rmrf(dir) {
  if (!fs.existsSync(dir)) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (e) {
    const fallback = dir + '.old-' + Date.now();
    fs.renameSync(dir, fallback);
  }
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

let _outRoot = '';

function copyFile(rel) {
  const src = path.join(repoRoot, rel.replace(/\//g, path.sep));
  const dest = path.join(_outRoot, rel.replace(/\//g, path.sep));
  if (!fs.existsSync(src)) {
    return { rel, ok: false, reason: 'missing source' };
  }
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
  const stat = fs.statSync(dest);
  return { rel, ok: true, bytes: stat.size, mtime: stat.mtime.toISOString() };
}

function copyTree(src, destRel) {
  const dest = path.join(_outRoot, destRel.replace(/\//g, path.sep));
  if (!fs.existsSync(src)) {
    return { ok: false, reason: 'missing tree: ' + destRel };
  }
  function walk(from, to) {
    ensureDir(to);
    fs.readdirSync(from).forEach((name) => {
      const f = path.join(from, name);
      const t = path.join(to, name);
      if (fs.statSync(f).isDirectory()) walk(f, t);
      else fs.copyFileSync(f, t);
    });
  }
  walk(src, dest);
  return { ok: true, dest: destRel };
}

function resolveOutRoot() {
  if (!fs.existsSync(DEFAULT_ROOT)) {
    setDeployRoot(DEFAULT_ROOT);
    return DEFAULT_ROOT;
  }
  try {
    fs.rmSync(DEFAULT_ROOT, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
    setDeployRoot(DEFAULT_ROOT);
    return DEFAULT_ROOT;
  } catch (e) {
    const alt = path.join(repoRoot, 'dist', 'sample-project-native-deploy-' + Date.now());
    setDeployRoot(alt);
    return alt;
  }
}

function main() {
  console.log('[sample-project] deploy-native-app-server');
  _outRoot = resolveOutRoot();
  ensureDir(_outRoot);

  const files = DEPLOY_FILES.map(copyFile);
  const trees = DEPLOY_TREES.map(function (rel) {
    const src = path.join(repoRoot, rel);
    const r = copyTree(src, rel);
    return { rel, ok: r.ok, reason: r.reason };
  });

  const ota = copyTree(otaSrc, 'app/mobile/native');
  let otaRevision = '0';
  if (ota.ok) {
    const otaBundleDir = path.join(_outRoot, 'app', 'mobile', 'native');
    const otaManifestPath = path.join(otaBundleDir, 'manifest.json');
    if (fs.existsSync(otaManifestPath)) {
      const otaManifest = JSON.parse(fs.readFileSync(otaManifestPath, 'utf8'));
      otaRevision = String(otaManifest.revision || '0');
      assertManifestMatchesDisk(otaBundleDir, otaManifest, 'deploy package');
      /* 2026-11-12：app/mobile/native/ 里会越攒越多历史 OTA zip（每版一个 16MB），
         copyTree 把它们整批搬进部署包，于是「整包」越来越大、「增量包」还会平白带上
         一个 16MB 的旧包（实测就是这样把打包进程压死的）。
         部署包里只留当前修订号那一个——zip_url 只指向它；旧的留在仓库里当回滚资产。 */
      const dropped = [];
      fs.readdirSync(otaBundleDir).forEach(function (name) {
        if (!/^\d+\.zip$/i.test(name)) return;
        if (name === otaRevision + '.zip') return;
        try { fs.unlinkSync(path.join(otaBundleDir, name)); dropped.push(name); } catch (eDel) { void eDel; }
      });
      if (dropped.length) {
        console.log('[sample-project] 部署包剔除历史 OTA zip ' + dropped.length + ' 件：' + dropped.join(', '));
      }
    }
  }

  const env = loadDeployLocalEnv();
  ensureDir(path.join(_outRoot, 'includes'));
  writeUnpackConfigPhp(env, path.join(_outRoot, 'includes', 'sample-project_deploy_unpack_config.php'));

  const manifest = {
    built_at: buildStamp(),
    target: PUBLIC_BASE,
    webroot_hint: 'Upload dist/sample-project-native-deploy/* to nginx physical dir for ' + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/',
    ota_revision: otaRevision,
    ota_bundle: 'app/mobile/native/',
    files: files.filter((f) => f.ok),
    trees: trees.filter((t) => t.ok),
    missing: files.filter((f) => !f.ok).concat(trees.filter((t) => !t.ok)),
    verify_urls: [
      PUBLIC_BASE + '/api/content/health.php',
      PUBLIC_BASE + '/api/content/categories.php',
      PUBLIC_BASE + '/api/content/works.php?page=1&per_page=5',
      PUBLIC_BASE + '/api/content/feed.php',
      PUBLIC_BASE + '/api/app_bootstrap.php',
      PUBLIC_BASE + '/api/native-ota-manifest.php',
      PUBLIC_BASE + '/app/mobile/native/manifest.json',
      PUBLIC_BASE + '/content/index.html',
    ],
  };

  fs.writeFileSync(path.join(_outRoot, 'deploy-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  console.log('[sample-project] ota revision: ' + otaRevision);
  console.log('[sample-project] files copied: ' + manifest.files.length);
  console.log('[sample-project] trees copied: ' + manifest.trees.length);
  if (manifest.missing.length) {
    console.log('[sample-project] missing:');
    manifest.missing.forEach((m) => console.log('  - ' + m.rel + ' (' + m.reason + ')'));
  }
  if (!ota.ok) {
    console.error('[sample-project] ' + ota.reason);
    process.exit(1);
  }
  console.log('[sample-project] output: ' + _outRoot);
  console.log('[sample-project] next: upload folder to server ' + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/, then verify');
}

main();
