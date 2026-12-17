#!/usr/bin/env node
/** 从喜木复制 auth 相关 PHP 并改为鲁班锁 */
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
const HOST_RE = require('./lib/tenonrail-project-config.cjs').hostRe();
const fs = require('fs');
const path = require('path');

const other-project = path.resolve(__dirname, '..', '_ximu-seed');
const SDY = path.resolve(__dirname, '..');

const FILES = [
  ['includes/ximu_session.php', 'includes/tenonrail_session.php'],
  ['includes/ximu_native_app_request.php', 'includes/tenonrail_native_app_request.php'],
  ['includes/ximu_api_cors.php', 'includes/tenonrail_api_cors.php'],
  ['includes/ximu_rate_limit.php', 'includes/tenonrail_rate_limit.php'],
  ['includes/ximu_site_base.php', 'includes/tenonrail_site_base.php'],
  ['includes/ximu_profile_helpers.php', 'includes/tenonrail_profile_helpers.php'],
  ['includes/ximu_vip_privileges.php', 'includes/tenonrail_vip_privileges.php'],
  ['includes/ximu_profile_stats.php', 'includes/tenonrail_profile_stats.php'],
  ['api/_session.php', 'api/_session.php'],
  ['api/login.php', 'api/login.php'],
  ['api/logout.php', 'api/logout.php'],
  ['api/app_bootstrap.php', 'api/app_bootstrap.php'],
  ['api/ximu_site_auth.php', 'api/tenonrail_site_auth.php'],
];

const RE = [
  [/ximu_site_auth\.php/g, 'tenonrail_site_auth.php'],
  [/ximu_/g, 'tenonrail_'],
  [/XimuApp\//g, 'TenonRailApp/'],
  [/X-other-project-/g, 'X-TenonRail-'],
  [/ximua\.com/g, TENONRAIL_HOST],
  [/\/other-project\//g, '/your-project/'],
  [/喜木/g, '鲁班锁'],
  [new RegExp("'https://" + HOST_RE + "'", 'g'), "'https://" + TENONRAIL_HOST + "/tenonrail'"],
  [new RegExp('https://' + HOST_RE + '/sync/api', 'g'), 'https://' + TENONRAIL_HOST + '/your-project/sync/api'],
  [/offline_modules' => \['liuyao'[^\]]*\]/g, "offline_modules' => []"],
];

function transform(text) {
  let t = text;
  for (const [a, b] of RE) t = t.replace(a, b);
  return t;
}

let n = 0;
for (const [srcRel, destRel] of FILES) {
  const src = path.join(other-project, srcRel);
  const dest = path.join(SDY, destRel);
  if (!fs.existsSync(src)) {
    console.error('[tenonrail] missing', src);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, transform(fs.readFileSync(src, 'utf8')), 'utf8');
  n++;
}
console.log('[tenonrail] copy-auth-from-other-project:', n, 'files');
