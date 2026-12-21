'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function miss(rel, name) {
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'content/js/tenonrailProfileUpdate.js',
    'settings update-dot accept',
    /accept\('settings\.update-dot'/
  );

  check(
    'content/js/tenonrailProfileUpdate.js',
    'settings update-dot 未知时退到已应用号（不再因取不到在跑号而永不亮，§4.2-676）',
    /var ref = boot > 0 \? boot : appliedOtaRevSafe\(\);[\s\S]{0,160}showOta = showReload \|\| \(remote > 0 && ref > 0 && remote > ref\)/
  );
  check(
    'content/js/tenonrailProfileUpdate.js',
    'settings update-dot 红点只看唯一判据的返回值',
    /var showReload = !!\(native[\s\S]{0,160}hasPendingOtaReload/
  );
  checkNot(
    'content/js/tenonrailProfileUpdate.js',
    '反向：bootNow 不许再当红点必要条件（那正是"该亮的不亮"这一型）',
    /var showReload = !!\(bootNow/
  );

  check(
    'content/js/tenonrailProfileUpdate.js',
    'settings check-update reloads page after OTA check',
    /checkOtaHotUpdate\(\{ force: true, from: 'settings-tap', reloadAfter: true \}\)/
  );

  check(
    'content/js/tenonrailProfileUpdate.js',
    'settings check-update continues OTA after apk branch',
    /function continueOtaOrLatest\([\s\S]*checkOtaHotUpdate\(\{ force: true, from: 'settings-tap', reloadAfter: true \}\)/
  );

  check(
    'content/js/native/native-ota.js',
    'settings-tap allows OTA when shell behind',
    /reason: settingsTap \? 'apk-and-ota' : 'skip-ota'/
  );

  check(
    'content/js/native/native-ota.js',
    'boot unknown must not invent pending from disk',
    /本页开机号未知时，不准用磁盘号凭空写成待刷新/
  );

  check(
    'content/js/tenonrailProfileUpdate.js',
    'caught-up check-update shows 已是最新 without reload',
    /activeNow >= remoteNow && !pendingNow/
  );

  check(
    'content/js/tenonrailProfileUpdate.js',
    'no-update check-update shows 已是最新',
    /showLatestBubble\(\)/
  );

  checkNot(
    'content/js/profileCenterModule.js',
    'check-update must not reload when already latest',
    /reloadAppliedOta\(\{ from: 'settings-tap', allowCurrent: true \}\)/
  );

  check(
    'content/js/tenonrailProfileUpdate.js',
    'about versions use shell / ota line',
    /function paintAboutVersions[\s\S]*formatShellOtaLine/
  );

  check(
    'content/js/tenonrailProfilePromoters.js',
    'promoter mine accept probe',
    /TenonRailCrashLog\.accept\(\s*['"]promoter\.mine['"]/
  );

  check(
    'content/js/tenonrailProfilePromoters.js',
    'promoter payout accept probe',
    /TenonRailCrashLog\.accept\(\s*['"]promoter\.payout['"]/
  );

  check(
    'content/js/tenonrailProfileRedeem.js',
    'redeem copy feedback is in generate modal message',
    /copyCodeBtn[\s\S]*generate-code-message[\s\S]*兑换码已复制/
  );

  check(
    'content/js/tenonrailProfileRedeem.js',
    'redeem records mask code and copy unused',
    /full\.slice\(0, 3\)[\s\S]*tenonrail-redeem-code-cell[\s\S]*created_at/
  );

  check(
    'api/update-privacy.php',
    'privacy save uses session boot and json body',
    /_boot\.php[\s\S]*dm_allow/
  );

  check(
    'includes/tenonrail_user_privacy.php',
    'staff can bypass system-only dm',
    /function tenonrail_user_is_staff/
  );

  check(
    'content/js/tenonrailProfileUpdate.js',
    'check update latest uses shared toast',
    /function showLatestBubble\(\) \{[\s\S]*box\.toast\('已是最新'\)[\s\S]*nativeToast\('已是最新'\)/
  );

  check(
    'includes/tenonrail_user_privacy.php',
    'dm allow uses sdy_user_privacy table',
    /CREATE TABLE IF NOT EXISTS sdy_user_privacy/
  );

  check(
    'content/js/tenonrailProfilePrivacy.js',
    'contact owner accept probe',
    /TenonRailCrashLog\.accept\(\s*['"]contact\.owner['"]/
  );

  check(
    'api/delete-account.php',
    'delete account verifies sms then anonymizes',
    /delete_account[\s\S]*UPDATE users SET username/
  );

  check(
    'content/js/tenonrailProfilePrivacy.js',
    'delete account accept probes',
    /delete-account\.send[\s\S]*delete-account\.save/
  );

  check(
    'api/change-phone.php',
    'change phone verifies old then new sms',
    /change_phone_old[\s\S]*tenonrail_sms_verify_code[\s\S]*change_phone[\s\S]*UPDATE users SET phone/
  );

  check(
    'includes/tenonrail_profile_stats.php',
    'work statistics snap incr full branches',
    /sdy_work_stat_snap[\s\S]*'snap'[\s\S]*id > \?[\s\S]*'incr'[\s\S]*'full'/
  );

  check(
    'content/js/profileUserStats.js',
    'work statistics accept probe uses stat_from',
    /__tenonrailWorkStatBoot[\s\S]*profile\.work-stat[\s\S]*hadCache[\s\S]*ms/
  );

  check(
    'content/js/tenonrailProfileAccount.js',
    'change email accept probes old-mail old-sms send save',
    /change-email\.old-mail[\s\S]*change-email\.old-sms[\s\S]*change-email\.send[\s\S]*change-email\.save/
  );

  check(
    'api/change-email.php',
    'change email verifies old mailbox then updates',
    /change_email_old[\s\S]*tenonrail_sms_verify_code[\s\S]*change_email[\s\S]*tenonrail_mail_verify_code[\s\S]*change_email[\s\S]*UPDATE users SET email/
  );

  check(
    'content/js/profileCenterModule.js',
    'profile numbers kick on init and after bootstrap',
    /function kickProfileNumbers[\s\S]*loadWorkStatistics[\s\S]*kickNumbers: kickProfileNumbers/
  );

  check(
    'content/js/profileUserStats.js',
    'user stats paint cache before loading text',
    /STATS_CACHE_KEY[\s\S]*readUserStatsCache[\s\S]*hasCache/
  );

  check(
    'content/js/tenonrailProfilePassword.js',
    'change password uses stack overlay not dialog',
    /bindStackOverlay\('change-password-link'[\s\S]*profile-change-password-overlay[\s\S]*closeChangePasswordOverlay[\s\S]*短信验证码  将发送到 /
  );

  check(
    'api/change_password.php',
    'change password verifies sms then updates',
    /via === 'sms'[\s\S]*tenonrail_sms_verify_code[\s\S]*change_password/
  );

  check(
    'content/js/tenonrailProfileCore.js',
    'view users only for owner not promoter',
    /btn-app-users[\s\S]*hidden = level !== '站长'/
  );

  check(
    'api/user-stats.php',
    'user-stats accepts other profile user_id',
    /\$req > 0\) \{\s*\$userId = \$req;/
  );

  check(
    'content/js/tenonrailProfileRedeem.js',
    'generate redeem says code ready not save-ok',
    /兑换码已生成/
  );

  check(
    'content/js/tenonrailProfileRedeem.js',
    'copy redeem uses native copyText',
    /redeem\.copy[\s\S]*native\.copyText\(text\)/
  );

  check(
    'content/js/profileUserStats.js',
    'listening rank badge opens overlay for 站长/管理员',
    /function bindRankBadgeClick[\s\S]*listeningRankBadge[\s\S]*openUserRankOverlay\('listening'/
  );

  check(
    'content/js/profileUserStats.js',
    'online rank badge opens overlay for 站长/管理员',
    /function bindRankBadgeClick[\s\S]*onlineRankBadge[\s\S]*openUserRankOverlay\('online'/
  );

  check(
    'content/js/tenonrailProfileCore.js',
    'app-users last_active omits year in current year',
    /function formatActiveAt[\s\S]*slice\(-2\) \+ '-' \+ md/
  );

  check(
    'content/js/tenonrailProfileAdminUsers.js',
    'app-users list accept on page',
    /accept\('app-users\.list'[\s\S]*page: listPage/
  );

  check(
    'content/js/profileUserStats.js',
    'user-rank.open accept on table fail',
    /accept\('user-rank\.open'/
  );

  check(
    'content/js/tenonrailProfileAccount.js',
    'switch-account open accept probe',
    /accept\('account\.switch'[\s\S]*reason: 'open'/
  );

  check(
    'content/js/tenonrailProfileAccount.js',
    'switch list repaints after login and add parks session',
    /beginAddDeviceAccount[\s\S]*tenonrail-login-success[\s\S]*paintSwitchAccountList/
  );

  check(
    'api/user-stats.php',
    'user-stats can skip rank for profile cards',
    /\$skipRank = isset\(\$_GET\['skip_rank'\]\)/
  );

  check(
    'content/js/tenonrailProfileAccount.js',
    'avatar picker allows 10MB',
    /file\.size > 10 \* 1024 \* 1024[\s\S]*图片不能超过 10MB/
  );
  checkNot(
    'content/js/tenonrailProfileAccount.js',
    'avatar picker no longer caps at 2MB',
    /file\.size > 2 \* 1024 \* 1024|图片不能超过 2MB/
  );
  check(
    'content/js/tenonrailProfileAccount.js',
    'avatar upload fail accept',
    /accept\('profile\.avatar', \{ via: 'js'/
  );
  check(
    'api/upload_avatar.php',
    'avatar api allows 10MB then compresses',
    /\$fileSize > 10 \* 1024 \* 1024[\s\S]*最大支持10MB[\s\S]*sdy_compress_avatar\(/
  );
  checkNot(
    'api/upload_avatar.php',
    'avatar api no longer caps at 2MB',
    /2 \* 1024 \* 1024|最大支持2MB/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/profile-debt', run };
