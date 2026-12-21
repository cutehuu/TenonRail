'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  let src = fs.readFileSync(abs, 'utf8');
  if (rel === 'includes/tenonrail_crash_log.php') {
    const dir = path.join(root, 'includes', 'crash-log');
    src += '\n' + fs.readdirSync(dir).filter(function (n) {
      return n.endsWith('.php');
    }).sort().map(function (n) {
      return fs.readFileSync(path.join(dir, n), 'utf8');
    }).join('\n');
  }
  return src;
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
    'includes/tenonrail_crash_log.php',
    'crash log source whitelist includes accept',
    /'console',\s*'accept'/
  );

  check(
    'content/js/tenonrailCrashLog.js',
    'TenonRailCrashLog.accept persists source=accept',
    /function accept\([\s\S]*source:\s*'accept'/
  );

  check(
    'content/js/tenonrailCrashLog.js',
    'native boot probe for script query on Capacitor URLs',
    /function acceptNativeScriptQuery/
  );

  check(
    'content/js/tenonrailCrashLog.js',
    'native boot probe for inlined listen pulse',
    /function acceptNativeListenPulse/
  );

  check(
    'content/js/tenonrailCrashLog.js',
    'native boot probe for page-as-image empty img src',
    /function acceptNativePageAsImg/
  );

  check(
    'content/js/tenonrailCrashLog.js',
    'crash log ignores favicon.ico browser chrome',
    /favicon\\.ico/
  );

  check(
    'api/crash-log.php',
    'staff crash-log POST must not share the 30/hour guest bucket',
    /\$isStaff = in_array\(\$userLevel, \['站长', '管理员'\]/
  );

  check(
    'api/crash-log.php',
    'crash log GET serves probe desk',
    /view === 'probes'[\s\S]*sdy_crash_log_probe_desk/
  );

  check(
    'includes/tenonrail_crash_log.php',
    'probe desk joins catalog with 7-day accept logs',
    /function sdy_crash_log_probe_desk[\s\S]*source = 'accept'[\s\S]*INTERVAL 7 DAY/
  );

  check(
    'includes/tenonrail_crash_log.php',
    'probe desk alerts silent probes and can filter shell by apk',
    /(?=[\s\S]*function sdy_crash_log_probe_desk)(?=[\s\S]*\$alerts\[\])(?=[\s\S]*kind' => 'silent')(?=[\s\S]*apk_options)/
  );

  checkNot(
    'includes/tenonrail_crash_log.php',
    'probe desk must count full 7-day window not a 3000-row cap',
    /source = 'accept'[\s\S]*INTERVAL 7 DAY[\s\S]*LIMIT 3000/
  );

  check(
    'includes/tenonrail_crash_log.php',
    'ops desk is named 鲁班锁排障台 with area cards',
    /(?=[\s\S]*function sdy_crash_log_probe_area)(?=[\s\S]*鲁班锁排障台)(?=[\s\S]*category-section)/
  );

  check(
    'includes/tenonrail_crash_log.php',
    'apk quick links fold after ten with expand toggle',
    /function sdy_crash_log_render_apk_links[\s\S]*apkLinksToggle/
  );

  check(
    'includes/sdy_crash_log_issue_desk.php',
    'ops desk groups faults into issues and excludes chazuo probes',
    /function sdy_crash_log_issue_desk[\s\S]*sdy_accept_events[\s\S]*sdy_crash_log_is_chazuo/
  );

  check(
    'includes/tenonrail_crash_log_noise.php',
    'ops desk does not treat list empty as a watch fault',
    /function sdy_crash_log_noise_reason_blob[\s\S]* empty /
  );

  check(
    'includes/tenonrail_crash_log.php',
    'ops home lists only real faults with extra error keys',
    /function sdy_crash_log_is_home_fault[\s\S]*href[\s\S]*没问题的不上首页/
  );

  check(
    'includes/tenonrail_crash_log.php',
    'ops extra parser reads reason= kv from java sweep',
    /function sdy_crash_log_parse_extra[\s\S]*reason=/
  );

  check(
    'includes/tenonrail_crash_log.php',
    'ops home is left cubes and right work list with copy ticket',
    /function sdy_crash_log_send_home_html[\s\S]*desk-filters[\s\S]*deskCopyAll[\s\S]*sdy_crash_log_home_work_table/
  );

  check(
    'includes/tenonrail_crash_log.php',
    'ops users page lists today login and user cards',
    /function sdy_crash_log_send_users_html[\s\S]*view=user[\s\S]*function sdy_crash_log_send_user_html/
  );

  check(
    'api/crash-log.php',
    'staff crash-log serves home users issues faults and issue views',
    /view === 'home'[\s\S]*view === 'users'[\s\S]*view === 'issues'[\s\S]*view === 'faults'[\s\S]*issue_status/
  );

  check(
    'includes/tenonrail_crash_log.php',
    'accept insert samples same message within 6 hours',
    /function sdy_crash_log_should_skip_sample[\s\S]*INTERVAL 6 HOUR/
  );

  check(
    'api/crash-log.php',
    'crash-log POST reports sampled skips instead of 400',
    /sdy_crash_log_should_skip_sample[\s\S]*sampled/
  );

  check(
    'content/js/tenonrailCrashLog.js',
    'accept samples same probe reason for 6 hours on device',
    /function acceptSampleSkip[\s\S]*SAMPLE_MS/
  );

  check(
    'includes/sdy_accept_probes.json',
    'deployed probe catalog keeps splash.gif',
    /"probe":\s*"splash\.gif"/
  );

  check(
    'includes/tenonrail_owner_dm.php',
    'owner id prefers user_level 站长',
    /function tenonrail_owner_user_id[\s\S]*return 1;/
  );

  check(
    'content/js/tenonrailCrashLog.js',
    'crash log device field stores model code not full UA',
    /function deviceModelCode\([\s\S]*device: deviceModelCode\(row\.device, ua\)/
  );

  check(
    'mobile/android/app/src/main/java/com/your-project/app/SdyCrashLogStore.java',
    'native crash log device is Build.MODEL only',
    /private static String deviceName\(\)[\s\S]*Build\.MODEL[\s\S]*return model;/
  );

  check(
    'includes/tenonrail_crash_log.php',
    'crash log list exposes device_label',
    /device_label'\] = sdy_crash_device_label/
  );

  check(
    'includes/tenonrail_crash_log_app_users.php',
    'app-users 壳号 uses last nonempty app_version',
    /COALESCE\(NULLIF\(NULLIF\(pr\.app_version/
  );

  check(
    'includes/tenonrail_crash_log_app_users.php',
    'app-users query pages 100 no 1000 cap',
    /function sdy_crash_log_app_users[\s\S]*\$pageSize = 100[\s\S]*LIMIT ' \. \$pageSize \. ' OFFSET/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/crash-obs-debt', run };
