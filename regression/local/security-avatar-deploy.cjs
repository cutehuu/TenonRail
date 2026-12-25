'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 安全批 B · 头像文件名脱用户名 + 部署解包白名单/失败恢复（B6/B7）
 * 改：api/upload_avatar.php `if (isset($_POST['username']) && trim((string) $_POST['username']) !== '') {`
 * 改：api/upload_avatar.php `$username = preg_replace('/[^a-zA-Z0-9_一-龥]/u', '_', $username) ?? '';`
 * 改：api/upload_avatar.php `$fileName = $username . '.jpg';`
 * 改：api/upload_avatar.php `$response['message'] = $e->getMessage();`
 * 改：includes/tenonrail_native_deploy_unpack_core.php `if (!is_array($allowed) || $allowed === []) {`
 * 改：includes/tenonrail_native_deploy_unpack_core.php `$name = tenonrail_native_deploy_unpack_normalize_entry_name($rawName);`
 * 新：includes/tenonrail_native_deploy_unpack_core.php `function tenonrail_native_deploy_unpack_entry_allowed(string $name): bool`
 * 改：includes/tenonrail_native_deploy_unpack_core.php `@unlink($zipPath);` 确认成功后才清理
 * 改：scripts/deploy-native-app-server.cjs:20 `DEPLOY_FILES` 加两份私密零件
 * 新：scripts/deploy-pack-zip.cjs 打包排除 `includes/tenonrail_deploy_unpack_config.php`
 * 防：!/_POST\['username'\]/ 头像文件名不得再吃请求体用户名。
 * 防：!/return true;\s*\}\s*\$client/ 空白名单不得再全放行。
 * 防：!/tenonrail_deploy_unpack_config\.php/ 解包白名单须显式拒绝配置件、打包须排除。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const phase = 'after';

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const av = read('api/upload_avatar.php');
  const unpack = read('includes/tenonrail_native_deploy_unpack_core.php');
  const pack = read('scripts/deploy-pack-zip.cjs');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const unlinkAct = '@unlink($zipPath);';
  const filesAt = deploy.indexOf('const DEPLOY_FILES = [');

  if (phase === 'before') {
    pass('旧：头像文件名吃请求体用户名', av.indexOf("isset($_POST['username'])") >= 0
      && av.indexOf('$fileName = $username . \'.jpg\';') >= 0
      && av.indexOf('bin2hex(random_bytes(8))') < 0);
    pass('旧：异常回显原文', av.indexOf('$response[\'message\'] = $e->getMessage();') >= 0);
    pass('旧：空白名单全放行', /if \(!is_array\(\$allowed\) \|\| \$allowed === \[\]\) \{\r?\n\s*return true;/.test(unpack));
    pass('旧：解包无条目白名单', unpack.indexOf('tenonrail_native_deploy_unpack_entry_allowed') < 0);
    pass('旧：失败不删 zip（仅成功一处 unlink）', (unpack.match(/@unlink\(\$zipPath\);/g) || []).length === 1);
    pass('旧：DEPLOY_FILES 未列私密零件', filesAt >= 0 && deploy.indexOf("'includes/tenonrail_private_storage.php'") < 0);
    pass('旧：zip 仅成功分支删', unpack.split(unlinkAct).length - 1 === 1);
    pass('旧：打包未排除解包配置', pack.indexOf('tenonrail_deploy_unpack_config') < 0);
  } else {
    pass('新：头像文件名脱用户名', av.indexOf("_POST['username']") < 0
      && av.indexOf("$fileName = 'u' . $userId . '-' . bin2hex(random_bytes(8)) . '.jpg';") >= 0);
    pass('新：异常不回显原文', av.indexOf('$response[\'message\'] = $e->getMessage();') < 0
      && av.indexOf('头像上传失败，请稍后重试') >= 0);
    pass('新：空白名单拒绝', /if \(!is_array\(\$allowed\) \|\| \$allowed === \[\]\) \{\r?\n\s*return false;/.test(unpack));
    pass('新：解包条目白名单在', unpack.indexOf('function tenonrail_native_deploy_unpack_entry_allowed(') >= 0
      && unpack.indexOf("includes/tenonrail_deploy_unpack_config.php") >= 0
      && unpack.indexOf("'app'") >= 0
      && unpack.indexOf("'vendor'") >= 0);
    pass('新：准备 ZIP 时拒绝未授权条目', unpack.indexOf('!tenonrail_native_deploy_unpack_entry_allowed($rel)') >= 0
      && unpack.indexOf('ZIP 条目不合法、重复或超出发布范围') >= 0
      && unpack.indexOf('$entries = tenonrail_native_deploy_prepare(') < unpack.indexOf("$pending['pending'] = $entries"));
    const appliedAt = unpack.indexOf("tenonrail_native_deploy_persist($stateFile, $committed)");
    pass('新：成功回执后才清理 ZIP，失败保留恢复日志', appliedAt >= 0
      && unpack.indexOf(unlinkAct) > appliedAt
      && unpack.indexOf(unlinkAct) === unpack.lastIndexOf(unlinkAct)
      && unpack.indexOf('tenonrail_native_deploy_rollback($webroot, $work, $entries)') > appliedAt);
    pass('新：DEPLOY_FILES 列私密零件', filesAt >= 0 && deploy.indexOf("'includes/tenonrail_private_storage.php'") > filesAt
      && deploy.indexOf("'includes/tenonrail_private_secret.php'") > filesAt);
    /* 2026-11-12：打包改成纯 Node 后，清单变量从 const 变 let（要再过一道历史 OTA 剔重）。
       判据认变量名与来源表达式，不钉 const 字面量 —— 钉字面量的写法每次重构都要跟着改一次。 */
    pass('新：增量与整包均排除解包配置', pack.indexOf("'includes/tenonrail_deploy_unpack_config.php'") >= 0
      && pack.indexOf('if (EXCLUDE_RELS.has(relN)) return;') >= 0
      && /(?:let|const) relFiles = delta \? plan\.changed : walkFiles\(root\)\.map\(/.test(pack)
      && pack.indexOf('const relFiles = delta ? plan.changed : null;') < 0);
    pass('新：解包目录对齐打包树、根只许三个入口', ['download', 'legal', 'share', 'uploads'].every(function (name) {
      return unpack.indexOf("'" + name + "'") >= 0;
    }) && unpack.indexOf("['index.php', 'version_tenonrail.php', 'deploy-manifest.json']") >= 0);
  }

  pass('L2 禁头像吃 POST username', !/_POST\['username'\]/.test(av));
  pass('L2 禁空白名单全放行', !/return true;\s*\}\s*\$client/.test(unpack));
  pass('契约：10MB 与压缩链在（profile-debt 锁）', av.indexOf('最大支持10MB') >= 0
    && av.indexOf('tenonrail_compress_avatar(') >= 0);
  pass('契约：严格归一先拒异常路径与目录链接', unpack.indexOf('tenonrail_native_deploy_unpack_normalize_entry_name($rawName)') >= 0
    && unpack.indexOf("$segment === '..'") >= 0 && unpack.indexOf('is_link($p)') >= 0);
  pass('契约：IP 未授权文案在（补录依赖）', unpack.indexOf('IP 未授权') >= 0
    && unpack.indexOf('/^\\d{1,3}(\\.\\d{1,3}){3}$/') < 0);
  const promote = read('api/release-promote.php');
  pass('契约：内测令牌独立于站长正式权限', unpack.indexOf('hash_equals($expected, $provided)') >= 0
    && unpack.indexOf('tenonrail_release_promote_stable(') < 0
    && promote.indexOf('!tenonrail_site_owner_can_manage()') >= 0
    && promote.indexOf('tenonrail_release_promote_stable(') > promote.indexOf('!tenonrail_site_owner_can_manage()'));
  pass('契约：OTA 清单入口仍挂 handler', read('api/native-ota-manifest.php').indexOf('tenonrail_native_deploy_unpack_handle_request();') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'security-avatar-deploy', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
