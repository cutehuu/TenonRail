'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const { versionJsText } = require('../lib/version-js.cjs');

function readRel(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const lines = [];
  let ok = true;
  const api = readRel('api/app-users.php');
    const inc = readRel('includes/tenonrail_crash_log.php');
    const usersSql = readRel('includes/tenonrail_crash_log_app_users.php');
  const names = readRel('includes/tenonrail_device_marketing_map.php')
    + readRel('includes/tenonrail_device_marketing_map_a.php')
    + readRel('includes/tenonrail_device_marketing_map_b.php');
  const js = readRel('content/js/tenonrailProfileCore.js') + readRel('content/js/tenonrailProfileAdminUsers.js');
  const index = require('../lib/index-src.cjs').bundle();
  const deploy = readRel('scripts/deploy-native-app-server.cjs');
  const exportHtml = readRel('scripts/content-export-html.cjs');
  const appJs = readRel('content/js/content-app.js') + readRel('content/js/tenonrailProfileView.js');
  const checks = [
    { name: 'API 仅站长', src: api, re: /\$userLevel !== '站长'/ },
    { name: 'API 不读 stack', src: api, re: /tenonrail_crash_log_app_users/ },
    { name: '索引 idx_user_id', src: readRel('includes/crash-log/crash-log-schema.php'), re: /idx_user_id/ },
    { name: '聚合不选 message/stack', src: usersSql, re: /function tenonrail_crash_log_app_users[\s\S]*COALESCE\(NULLIF\(pr\.device[\s\S]*GROUP BY user_id/ },
    { name: '型号只跟本 user_id', src: usersSql, re: /p ON p\.user_id = u\.id/ },
    { name: '型号可读验收本 user_id', src: usersSql, re: /ap ON ap\.user_id = u\.id/ },
    { name: '名单只认崩溃或验收或在场', src: usersSql, re: /UNION SELECT user_id FROM tenonrail_app_presence/ },
    { name: '登录写入使用情况表', src: readRel('includes/tenonrail_login_presence.php'), re: /tenonrail_app_presence_insert/ },
    { name: '心跳进使用情况表', src: readRel('api/crash-log.php') + readRel('includes/tenonrail_crash_log.php') + readRel('includes/tenonrail_crash_log_noise.php'), re: /tenonrail_crash_log_is_presence_message[\s\S]*tenonrail_app_presence_insert|tenonrail_crash_log_insert_routed/ },
    { name: '使用情况表独立', src: readRel('includes/tenonrail_app_presence.php'), re: /CREATE TABLE IF NOT EXISTS tenonrail_app_presence/ },
    { name: '空壳号不盖住上一壳', src: usersSql, re: /NULLIF\(NULLIF\(pr\.app_version/ },
    { name: '名单优先使用情况壳号', src: usersSql, re: /NULLIF\(pr\.app_version/ },
    { name: '最近活跃读 last_log_at', src: usersSql, re: /'last_active' => trim\(\(string\) \(\$row\['last_log_at'\]/ },
    { name: '名单函数挂回 crash_log', src: inc, re: /tenonrail_crash_log_app_users\.php/ },
    { name: '登录写入请求机型', src: readRel('includes/tenonrail_login_presence.php'), re: /tenonrail_login_device_from_request\(\)/ },
    { name: '登录写入 OTA 头', src: readRel('includes/tenonrail_login_presence.php'), re: /HTTP_X_tenonrail_OTA/ },
    { name: 'App 在场写 active', src: readRel('content/js/tenonrailAppPresence.js'), re: /message: '\[active\]'/ },
    { name: '在场脚本进 jsFiles', src: versionJsText(), re: /tenonrailAppPresence\.js/ },
    { name: 'persist 可供在场调用', src: readRel('content/js/tenonrailCrashLog.js'), re: /persist: persist/ },
    { name: '壳号可读验收本 user_id', src: usersSql, re: /av ON av\.user_id = u\.id/ },
    { name: '版号可读验收本 user_id', src: usersSql, re: /ao ON ao\.user_id = u\.id/ },
    { name: 'UA 抠机型给登录', src: readRel('includes/tenonrail_login_presence.php'), re: /Build/ },
    { name: '只清补名单假行', src: readRel('includes/tenonrail_login_presence.php'), re: /app-backfill/ },
    { name: '查看用户触发清假日志', src: api, re: /tenonrail_login_note_backfill/ },
    { name: '登录请求带壳号头', src: readRel('content/js/tenonrailLoginModal.js'), re: /nativeRequestHeaders\(headers\)/ },
    { name: '入口仅站长', src: js, re: /btn-app-users[\s\S]*hidden = level !== '站长'/ },
    { name: '表列上报条数', src: index, re: /上报条数/ },
    { name: '最近活跃在版号后型号前', src: index, re: /版号[\s\S]*最近活跃[\s\S]*手机型号/ },
    { name: 'id与等级在安卓后', src: index, re: /<th>安卓<\/th>\s*<th>id<\/th>\s*<th>等级<\/th>/ },
    { name: '前端拉 app-users', src: js, re: /api\/app-users\.php\?page=/ },
    { name: '不足一页不画页码', src: js, re: /total > pageSize/ },
    { name: '每页 100', src: usersSql, re: /\$pageSize = 100/ },
    { name: '部署包含 app-users', src: deploy, re: /api\/app-users\.php/ },
    { name: '部署包含机型对照表', src: deploy, re: /includes\/tenonrail_device_marketing_map\.php/ },
    { name: '部署包含 redemption-code', src: deploy, re: /api\/redemption-code\.php/ },
    { name: '部署包含 redemption include', src: deploy, re: /tenonrail_redemption\.php/ },
    { name: '网页0不当壳号', src: usersSql, re: /NULLIF\(v\.app_version, \\'0\\'\)/ },
    { name: '壳号完整 versionName', src: readRel('includes/crash-log/crash-log-version.php'), re: /function tenonrail_crash_log_shell_display/ },
    { name: '机型走映射名', src: usersSql, re: /tenonrail_crash_device_model/ },
    { name: '部署包含名单零件', src: deploy, re: /includes\/tenonrail_crash_log_app_users\.php/ },
    { name: '映射含荣耀30', src: names, re: /BMH-AN20' => '荣耀 30/ },
    { name: '查看用户标题旁刷新', src: index, re: /id="profile-app-users-refresh"/ },
    { name: '刷新重拉当前页', src: js, re: /profile-app-users-refresh[\s\S]*loadUsers\(listPage\)/ },
    { name: '不足一页仍写共几人', src: js, re: /共 ' \+ total \+ ' 人/ },
    { name: 'OTA 邀请码默认 hidden', src: exportHtml, re: /id="invite-code-link" hidden/ },
    { name: '登录后按等级藏邀请码', src: appJs, re: /syncInviteVisibility\(level\)/ },
  ];
  checks.forEach(function (c) {
    if (c.src && c.re.test(c.src)) lines.push('[OK] ' + c.name);
    else {
      ok = false;
      lines.push('[FAIL] ' + c.name);
    }
  });
  return { ok, lines };
}

module.exports = { name: 'local/app-users', run };
