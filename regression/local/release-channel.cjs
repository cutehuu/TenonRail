'use strict';

/**
 * 内测 / 正式双通道：无会话走 stable；站长管理员编辑走 latest；正式晋升经站长入口。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function readRel(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8');
}

function must(cond, msg) {
  if (!cond) {
    throw new Error(msg);
  }
}

function verifyStableStaging() {
  const fixture = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-stable-promotion-'));
  try {
    const includes = path.join(fixture, 'includes');
    const mobile = path.join(fixture, 'app', 'mobile');
    const native = path.join(mobile, 'native');
    const stable = path.join(mobile, 'native-stable');
    [includes, native, stable].forEach(dir => fs.mkdirSync(dir, { recursive: true }));
    for (const name of ['tenonrail_release_channel.php', 'tenonrail_native_ota_core.php', 'tenonrail_private_storage.php']) {
      fs.copyFileSync(path.join(repoRoot(), 'includes', name), path.join(includes, name));
    }
    const original = readRel('includes/tenonrail_release_promote_run.php');
    const fault = [
      'declare(strict_types=1);',
      'namespace StablePromotionFixture;',
      'function rename($from, $to) {',
      '  if (getenv("TENONRAIL_FIXTURE_SWITCH_FAIL") === "1" && basename($from) === "native-stable-next") return false;',
      '  return \\rename($from, $to);',
      '}',
    ].join('\n');
    fs.writeFileSync(path.join(includes, 'tenonrail_release_promote_run.php'),
      original.replace('declare(strict_types=1);', fault));
    fs.writeFileSync(path.join(includes, 'tenonrail_profile_helpers.php'), '<?php');
    fs.writeFileSync(path.join(includes, 'tenonrail_app_version.php'),
      '<?php function tenonrail_app_version(){return ["version_name"=>"2.0.0","version_code"=>700];}');
    const latest = { revision: '301', zip_url: 'https://fixture.invalid/app/mobile/native/301.zip', files: [] };
    const prior = { revision: '300', zip_url: 'https://fixture.invalid/app/mobile/native-stable/300.zip', files: [] };
    fs.writeFileSync(path.join(native, 'manifest.json'), JSON.stringify(latest));
    fs.writeFileSync(path.join(stable, 'manifest.json'), JSON.stringify(prior));
    fs.writeFileSync(path.join(stable, 'channel.json'), '{"ota_revision":"300"}');
    for (const name of ['301.zip', '300.zip', '299.zip']) fs.writeFileSync(path.join(native, name), name);
    fs.writeFileSync(path.join(stable, '300.zip'), 'old active');
    const request = path.join(fixture, 'invoke.php');
    fs.writeFileSync(request, [
      '<?php',
      'putenv("TENONRAIL_PRIVATE_DIR=" . __DIR__ . "/private");',
      'require __DIR__ . "/includes/tenonrail_release_channel.php";',
      'require_once __DIR__ . "/includes/tenonrail_release_promote_run.php";',
      'echo json_encode(StablePromotionFixture\\tenonrail_release_promote_run(__DIR__, "fixture"));',
    ].join('\n'));
    const shared = 'G:/php/php.exe';
    const php = process.env.TENONRAIL_PHP || (process.platform === 'win32' && fs.existsSync(shared) ? shared : 'php');
    function invoke(fail) {
      const result = spawnSync(php, [request], { cwd: fixture, encoding: 'utf8', timeout: 15000,
        env: { ...process.env, TENONRAIL_FIXTURE_SWITCH_FAIL: fail ? '1' : '' } });
      return result.status === 0 ? JSON.parse(result.stdout) : { error: result.error || result.stderr };
    }
    const failed = invoke(true);
    must(failed.success === false && fs.readFileSync(path.join(stable, '300.zip'), 'utf8') === 'old active',
      '正式切换失败必须恢复原路径和原包：' + JSON.stringify(failed));
    const passed = invoke(false);
    must(passed.success === true && passed.revision === '301', '正式切换结果未核对：' + JSON.stringify(passed));
    must(fs.existsSync(path.join(native, '299.zip')) && !fs.existsSync(path.join(stable, '299.zip')),
      '只清待发布目录中的无引用包');
    must(['300.zip', '301.zip'].every(name => fs.existsSync(path.join(stable, name))),
      '待发布频道须保留两边清单引用的修订包');
    const published = JSON.parse(fs.readFileSync(path.join(stable, 'manifest.json'), 'utf8'));
    const channel = JSON.parse(fs.readFileSync(path.join(stable, 'channel.json'), 'utf8'));
    must(published.zip_url.endsWith('/native-stable/301.zip') && String(channel.ota_revision) === '301'
      && JSON.parse(fs.readFileSync(path.join(native, 'manifest.json'), 'utf8')).zip_url === latest.zip_url,
      '待发布清单先改到正式下载地址，切换时与频道一致，内测清单原样');
    return '[OK] 正式发布只清暂存无引用包，保留双频道引用，切换失败恢复正式原路径';
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}

function verifyUnpackAuthority() {
  const fixture = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-release-role-'));
  try {
    const includes = path.join(fixture, 'includes');
    const webroot = path.join(fixture, 'webroot');
    const stable = path.join(webroot, 'app', 'mobile', 'native-stable');
    fs.mkdirSync(includes, { recursive: true });
    fs.mkdirSync(stable, { recursive: true });
    const stableMarker = path.join(stable, 'channel.json');
    fs.writeFileSync(stableMarker, '{"revision":"stable-fixture"}\n');
    fs.copyFileSync(path.join(repoRoot(), 'includes/tenonrail_native_deploy_unpack_core.php'),
      path.join(includes, 'tenonrail_native_deploy_unpack_core.php'));
    fs.writeFileSync(path.join(includes, 'tenonrail_deploy_unpack_config.php'), [
      '<?php return [',
      '  "token" => "beta-fixture",',
      '  "allowed_ips" => ["127.0.0.1"],',
      '  "webroot" => dirname(__DIR__) . "/webroot",',
      '  "staging_zip" => dirname(__DIR__) . "/fixture.zip",',
      '];',
    ].join('\n'));
    fs.writeFileSync(path.join(includes, 'tenonrail_release_channel.php'), [
      '<?php',
      'function tenonrail_release_promote_stable($root, $name, $code) {',
      '  file_put_contents($root . "/app/mobile/native-stable/channel.json", "changed");',
      '  return ["ok" => true];',
      '}',
    ].join('\n'));
    fs.copyFileSync(path.join(repoRoot(), 'includes/tenonrail_private_storage.php'),
      path.join(includes, 'tenonrail_private_storage.php'));
    const script = path.join(fixture, 'request.php');
    fs.writeFileSync(script, [
      '<?php',
      '$_SERVER["REMOTE_ADDR"] = "127.0.0.1";',
      'putenv("TENONRAIL_PRIVATE_DIR=" . __DIR__ . "/private");',
      '$_POST = ["action" => $argv[1], "token" => $argv[2], "package_sha256" => str_repeat("1", 64), "revision" => "100"];',
      'require __DIR__ . "/includes/tenonrail_native_deploy_unpack_core.php";',
      'ob_start();',
      'tenonrail_native_deploy_unpack_handle_request();',
      '$body = json_decode(ob_get_clean(), true, 512, JSON_THROW_ON_ERROR);',
      'echo json_encode(["status" => http_response_code(), "body" => $body]);',
    ].join('\n'));
    const sharedPhp = 'G:/php/php.exe';
    const php = process.env.TENONRAIL_PHP || (process.platform === 'win32' && fs.existsSync(sharedPhp) ? sharedPhp : 'php');
    const options = { cwd: fixture, encoding: 'utf8', timeout: 15000 };
    const probe = ['-r', 'exit(class_exists("ZipArchive") ? 0 : 1);'];
    let phpFlags = [];
    if (spawnSync(php, probe, options).status !== 0 && process.platform === 'win32') {
      phpFlags = ['-d', 'extension_dir=' + path.join(path.dirname(php), 'ext'), '-d', 'extension=zip'];
    }
    if (spawnSync(php, phpFlags.concat(probe), options).status !== 0) {
      throw new Error('发布隔离验收需要 PHP ZipArchive');
    }
    function req(action, token) {
      const result = spawnSync(php, phpFlags.concat([script, action, token]), options);
      if (result.status !== 0) throw new Error('PHP 权限夹具执行失败：' + (result.error || result.stderr || result.status));
      return JSON.parse(result.stdout);
    }
    const proof = path.join(fixture, 'zip-behavior.php');
    const zipBehavior = [
      "<?php",
      "declare(strict_types=1);",
      "",
      "require __DIR__ . '/includes/tenonrail_native_deploy_unpack_core.php';",
      "",
      "function expect(bool $ok, string $message): void",
      "{",
      "    if (!$ok) {",
      "        throw new RuntimeException($message);",
      "    }",
      "    echo \"PASS $message\\n\";",
      "}",
      "",
      "function makePackage(string $base, array $entries): array",
      "{",
      "    $temp = $base . '/building.zip';",
      "    $zip = new ZipArchive();",
      "    if ($zip->open($temp, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {",
      "        throw new RuntimeException('Cannot create temporary zip');",
      "    }",
      "    foreach ($entries as $name => $value) {",
      "        $zip->addFromString($name, $value);",
      "    }",
      "    $zip->close();",
      "    $hash = hash_file('sha256', $temp);",
      "    $path = $base . '/fixture.zip.' . $hash . '.zip';",
      "    rename($temp, $path);",
      "    return [$path, $hash];",
      "}",
      "",
      "function rejected(callable $f): bool",
      "{",
      "    try {",
      "        $f();",
      "    } catch (DomainException $error) {",
      "        return true;",
      "    }",
      "    return false;",
      "}",
      "",
      "$base = $argv[1];",
      "$site = $base . '/site';",
      "$work = $base . '/journal';",
      "mkdir($work, 0700, true);",
      "mkdir($site . '/content', 0755, true);",
      "mkdir($site . '/app/mobile/native', 0755, true);",
      "mkdir($site . '/app/mobile/native-stable', 0755, true);",
      "$visible = $site . '/content/a.js';",
      "$latest = $site . '/app/mobile/native/manifest.json';",
      "$stable = $site . '/app/mobile/native-stable/channel.json';",
      "file_put_contents($visible, \"old\\n\");",
      "file_put_contents($latest, '{\"revision\":\"100\"}');",
      "file_put_contents($stable, '{\"revision\":\"99\"}');",
      "",
      "[$bad, $badHash] = makePackage($base, ['content/a.js' => \"early\\n\", 'app/mobile/native-stable/channel.json' => '{\"revision\":\"101\"}']);",
      "expect(rejected(static function () use ($site, $bad, $work, $badHash): void {",
      "    tenonrail_native_deploy_apply($site, $bad, $work, $badHash, '101');",
      "}) && file_get_contents($visible) === \"old\\n\" && file_get_contents($stable) === '{\"revision\":\"99\"}' && is_file($bad),",
      "    'invalid later entry leaves all live files and checked staging untouched');",
      "",
      "[$next, $sha] = makePackage($base, [",
      "    'app/mobile/native/manifest.json' => '{\"revision\":\"101\"}',",
      "    'content/a.js' => \"new\\n\",",
      "]);",
      "expect(rejected(static function () use ($site, $next, $work): void {",
      "    tenonrail_native_deploy_apply($site, $next, $work, str_repeat('0', 64), '101');",
      "}) && file_get_contents($visible) === \"old\\n\", 'different package digest cannot become visible');",
      "",
      "expect(rejected(static function () use ($site, $next, $work, $sha): void {",
      "    tenonrail_native_deploy_apply($site, $next, $work, $sha, '102');",
      "}) && file_get_contents($visible) === \"old\\n\", 'wrong requested revision fails before touching the served tree');",
      "",
      "$receipt = tenonrail_native_deploy_apply($site, $next, $work, $sha, '101');",
      "expect($receipt['revision'] === '101' && $receipt['package_sha256'] === $sha",
      "    && file_get_contents($visible) === \"new\\n\" && !is_file($next)",
      "    && file_get_contents($stable) === '{\"revision\":\"99\"}', 'normal package writes the same identity and leaves stable alone');",
      "expect(tenonrail_native_deploy_apply($site, $next, $work, $sha, '101') === $receipt,",
      "    'retry after lost HTTP reply returns the durable receipt without a staging zip');",
      "",
      "$state = tenonrail_native_deploy_read_state($work . '/state.json');",
      "mkdir($work . '/pending', 0700);",
      "copy($visible, $work . '/pending/0.before');",
      "file_put_contents($visible, \"half-written by interrupted run\\n\");",
      "tenonrail_native_deploy_persist($work . '/state.json', $state + [",
      "    'pending' => [['id' => 0, 'rel' => 'content/a.js', 'had' => true]],",
      "]);",
      "expect(rejected(static function () use ($site, $next, $work, $sha): void {",
      "    tenonrail_native_deploy_apply($site, $next, $work, $sha, '101');",
      "}) && is_file($work . '/pending/0.before'), 'unidentified journal stays untouched');",
      "$journal = tenonrail_native_deploy_read_state($work . '/state.json');",
      "$journal['pending_identity'] = ['package_sha256' => $sha, 'revision' => '101'];",
      "tenonrail_native_deploy_persist($work . '/state.json', $journal);",
      "expect(tenonrail_native_deploy_apply($site, $next, $work, $sha, '101') === $receipt",
      "    && file_get_contents($visible) === \"new\\n\", 'interrupted write is recovered from the on-disk journal');",
      "",
      "[$different, $differentHash] = makePackage($base, [",
      "    'app/mobile/native/manifest.json' => '{\"revision\":\"101\",\"fixture\":\"changed\"}',",
      "    'content/a.js' => \"different\\n\",",
      " ]);",
      "expect(rejected(static function () use ($site, $different, $differentHash, $work): void {",
      "    tenonrail_native_deploy_apply($site, $different, $work, $differentHash, '101');",
      "}) && file_get_contents($visible) === \"new\\n\" && json_decode(file_get_contents($latest), true) === ['revision' => '101'],",
      "    'same revision cannot change native bytes or its adjacent web entries');",
      "",
      "[$webOnly, $webHash] = makePackage($base, ['content/b.js' => \"web-only\\n\"]);",
      "$webReceipt = tenonrail_native_deploy_apply($site, $webOnly, $work, $webHash, '101');",
      "expect($webReceipt['revision'] === '101' && file_get_contents($site . '/content/b.js') === \"web-only\\n\"",
      "    && json_decode(file_get_contents($latest), true) === ['revision' => '101'], 'web-only update still uses active native revision');",
      "",
      "[$older, $oldHash] = makePackage($base, [",
      "    'app/mobile/native/manifest.json' => '{\"revision\":\"100\"}',",
      "    'content/a.js' => \"older\\n\",",
      "]);",
      "expect(rejected(static function () use ($site, $older, $oldHash, $work): void {",
      "    tenonrail_native_deploy_apply($site, $older, $work, $oldHash, '100');",
      "}) && file_get_contents($visible) === \"new\\n\", 'superseded revision cannot overwrite a newer active release');",
    ].join('\n');
    fs.writeFileSync(proof, zipBehavior, 'utf8');
    const isolated = path.join(fixture, 'transaction');
    fs.mkdirSync(isolated);
    const outcome = spawnSync(php, phpFlags.concat([proof, isolated]), options);
    if (outcome.status !== 0) throw new Error('发布事务夹具未通过：' + (outcome.error || outcome.stderr || outcome.status));
    return {
      transaction: (outcome.stdout || '').split(/\r?\n/).filter(line => line.startsWith('PASS ')).length === 10,
      rejectsFormal: req('promote_stable', 'beta-fixture').status === 400
        && fs.readFileSync(stableMarker, 'utf8') === '{"revision":"stable-fixture"}\n',
      acceptsBeta: req('unpack_deploy', 'beta-fixture').status === 404,
      rejectsBadCredential: req('unpack_deploy', 'wrong-fixture').status === 403,
    };
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}

async function run() {
  const ch = readRel('includes/tenonrail_release_channel.php');
  const man = readRel('api/native-ota-manifest.php');
  const ver = readRel('version_tenonrail.php');
  const unpack = readRel('includes/tenonrail_native_deploy_unpack_core.php');
  const otaJs = readRel('mobile/www/tenonrailNativeOta.js');
  const appJs = readRel('content/js/tenonrailNativeApp.js') + readRel('content/js/tenonrailApkGate.js');
  const about = readRel('content/js/tenonrailProfileCore.js') + readRel('content/js/tenonrailProfileUpdate.js');
  must(/function tenonrail_release_is_internal_tester/.test(ch), 'missing tester gate');
  must(/tenonrail_profile_can_view_site_stats/.test(ch), 'tester roles must match 站长/管理员/编辑');
  must(/function tenonrail_native_ota_read_manifest_for_request/.test(ch), 'missing request manifest');
  must(!/snapshot_stable_if_missing/.test(unpack), 'beta package cannot create the stable channel');
  const authorization = verifyUnpackAuthority();
  must(!/tenonrail_native_ota_prune_old_zips/.test(unpack), 'unpack cannot prune a release before external validation');
  must(/function tenonrail_native_ota_prune_old_zips/.test(readRel('includes/tenonrail_native_ota_core.php')), 'prune keeps every referenced revision zip, not only the manifest one');
  const stableStaging = verifyStableStaging();
  must(/tenonrail_native_ota_read_manifest_for_request/.test(man), 'manifest API must split channel');
  must(/private, no-store/.test(man) && /private, no-store/.test(ver), 'channel APIs must not public-cache');
  must(/tenonrail_app_version_for_request/.test(ver), 'version API must split channel');
  must(/beta_version_name/.test(ver) && /stable_ota_revision/.test(ver), 'version API must expose beta and stable labels');
  must(/about-row-beta/.test(require('../lib/index-src.cjs').bundle()) && /about-row-stable/.test(require('../lib/index-src.cjs').bundle()), 'about page must have 内测/正式 rows');
  must(/function isInternalAboutUser/.test(about) && /about-ver-beta/.test(about), 'about paint must switch tester rows');
  must(/otaAuthHeaders/.test(otaJs) && /X-TenonRail-Session/.test(otaJs), 'OTA fetch must send session');
  must(/apk_code/.test(otaJs) && /X-TenonRail-Apk-Code/.test(otaJs), 'OTA fetch must send installed apk_code');
  must(/function tenonrail_release_request_apk_code/.test(ch) && /apk > \$stable/.test(ch.replace(/\s+/g, ' ')), 'shell newer than stable uses latest OTA');
  must(/nativeRequestHeaders\(\)/.test(appJs) && /version_tenonrail\.php/.test(appJs), 'shell version fetch must send session');
  must(/release\.about\.latest/.test(about), 'about latest must probe channel paint');
  const promoteJs = readRel('content/js/tenonrailReleasePromote.js');
  const promoteDialog = readRel('content/js/tenonrailReleasePromoteDialog.js');
  const promoteModal = readRel('content/promote-stable-modal.php');
  const promotePhp = readRel('api/release-promote.php');
  must(/<button type="button" class="tenonrail-settings-row tenonrail-settings-row--static" id="about-row-stable"/.test(require('../lib/index-src.cjs').bundle()), 'stable row must be a button');
  must(/ownerLevel\(\) === '站长'/.test(promoteJs) && /是否转为正式版/.test(promoteDialog), 'promote click is owner confirm');
  must(/promote-stable-modal\.php/.test(require('../lib/index-src.cjs').bundle()) && /id="promote-stable-modal"/.test(promoteModal), 'promote confirm uses page modal');
  must(/location\.reload\(/.test(promoteDialog) && !/global\.confirm\(/.test(promoteJs) && !/global\.confirm\(/.test(promoteDialog), 'confirm reloads page, not window.confirm');
  const promoteBar = readRel('content/js/tenonrailReleasePromoteBar.js');
  must(/reason: ms >= 8000 \? 'slow' : 'ok'/.test(promoteBar), 'slow promote must persist ms');
  must(/fill\.style\.width = pct \+ '%'/.test(promoteBar) && /release-promote-progress\.php/.test(promoteBar), 'promote bar width is copied bytes');
  must(/paint\(\{ done: 0, total: 0 \}\);\r?\n\s*ui\.setBusy\(1\)/.test(promoteBar), 'promote buttons hide after the bar starts');
  must(/okBtn\.hidden = !!on/.test(promoteDialog) && /noBtn\.hidden = !!on/.test(promoteDialog), 'confirm and cancel hide while promote is copying');
  must(/session_write_close/.test(readRel('includes/tenonrail_release_promote_run.php')), 'promote copy releases the session so progress can be read');
  must(/id="promote-stable-bar"/.test(promoteModal) && /tenonrail-promote-bar__fill/.test(readRel('content/css/content-app.css')) && !/\.tenonrail-promote-bar__fill\s*\{[^}]*animation/.test(readRel('content/css/content-app.css')), 'promote bar is not a self-running animation');
  must(/tenonrail_site_owner_can_manage/.test(promotePhp) && /tenonrail_release_promote_stable/.test(promotePhp), 'promote API copies latest to stable for 站长');
  must(/api\/release-promote\.php/.test(readRel('scripts/deploy-native-app-server.cjs')) && /api\/release-promote\.php/.test(readRel('regression/manifests/web-hotfiles.cjs')), 'promote API must ship');
  must(!/ota_fast: \[[^\]]*promote/.test(readRel('scripts/deploy-orchestrator.cjs')), 'default ota-only must not auto-promote');
  // 发版后回读那件（remote 侧）必须问两条频道腿，并且真的去 Range 取包——不问就不算「上一版还在」。
  const STABLE_MANIFEST_URL = "'/app/mobile/native-stable/manifest.json'";
  const LATEST_MANIFEST_URL = "'/app/mobile/native/manifest.json'";
  const remoteRead = readRel('regression/remote/shipped-revisions.cjs');
  must(remoteRead.indexOf(STABLE_MANIFEST_URL) >= 0 && remoteRead.indexOf(LATEST_MANIFEST_URL) >= 0 &&
    remoteRead.indexOf("leg: 'native'") >= 0 && remoteRead.indexOf("leg: 'native-stable'") >= 0 &&
    /probeRange/.test(remoteRead) && /legOf/.test(remoteRead),
    'post-release readback must Range-probe BOTH channel legs (each quoted, each tagged with its own leg): ' + LATEST_MANIFEST_URL + ' + ' + STABLE_MANIFEST_URL);
  // 带引号逐字面比＝地址被改成 .bak／换目录／拼错都当场红（不带引号的 indexOf 只认前缀，抓不到尾巴被动过）；
  // 再比 leg 标签＝两条频道腿真进了 CHANNEL_FILES（那份 SOURCES 里也有 latest 地址，只比地址会以为 latest 腿也被 Range 探过）。
  must(!/if \(p\.status === 404\) note/.test(remoteRead), '404 on a revision zip must stay red, never a note');
  // ROLLBACK-ZIP-MISSING（11-02）：保留名单不再只有当前修订号；落盘那份 stable 清单自己也要说真话。
  // 本件自身＝regression/local/release-channel.cjs：下面那把 zip_url_oss 的反锁就落在这份正文里（§活路 第 4 行）。
  const otaCore = readRel('includes/tenonrail_native_ota_core.php');
  must(/function tenonrail_native_ota_keep_zip_names/.test(otaCore), 'keep set must be a list of referenced revisions, not one name');
  // 下面三处一律用 indexOf 取逐字面（不是正则）：判据字面要与方案 §活路 的动作栏完全同形，
  // 写成正则就得转义 $ ( ) ，转义后的串就不再是那个字面了。
  must(otaCore.indexOf('tenonrail_native_ota_keep_zip_names($dir)') >= 0 &&
    otaCore.indexOf('in_array($name, $keeps, true)') >= 0, 'prune must honour the whole keep list');
  must(/if \(!count\(\$keeps\)\) \{/.test(otaCore), 'prune must bail out when the keep list is empty');
  must(!/=== \$keep\)/.test(otaCore), 'forbid the keep-only-current-revision shape (deleted the stable revision on every unpack)');

  const legFix = readRel('scripts/fix-stable-manifest-leg.cjs');
  const SEG_FROM = "'/app/mobile/native/'";
  const SEG_TO = "'/app/mobile/native-stable/'";
  must(otaCore.indexOf(SEG_FROM) >= 0 && otaCore.indexOf(SEG_TO) >= 0 &&
    legFix.indexOf(SEG_FROM) >= 0 && legFix.indexOf(SEG_TO) >= 0,
  'PHP and JS stable-leg rules must stay literal-identical');
  must(!/zip_url_oss/.test(legFix), 'stable-leg repair must not rewrite the pre-signed OSS url fields');
  must(legFix.indexOf('patchStableManifest') >= 0 && legFix.indexOf('putFiles') >= 0 && legFix.indexOf('remoteForFtpRel') >= 0,
    'one-shot repair must reuse patchStableManifest and the single official putFiles/remoteForFtpRel channel');
  must(!/require\('ssh2'\)|ssh2|scp |curl .*-T/.test(legFix), 'repair tool must not open a second transport');
  must(!/channel\.json/.test(otaCore), 'stable manifest retarget must not write the channel pointer');
  must(!/action=promote_stable/.test(readRel('scripts/deploy-release.cjs')) && !/action=promote_stable/.test(readRel('scripts/deploy-orchestrator.cjs')), 'release chain must not auto-promote stable');
  /* 上面那批 must() 抛错即红，但 runner 数不到断言（该件历史上 asserts=0、单点名退 2）。
     这四把 L2 反锁改成 pass() 报行：既能被 §4.2-119D 的 strongForbid 计数吃到，也让本件能被单独点名跑。 */
  const l2 = [];
  function pass(title, cond) { l2.push((cond ? '[OK] ' : '[FAIL] ') + title); return !!cond; }
  pass('内测令牌调用旧转版动作应被拒绝，临时站点的正式频道保持原值', authorization.rejectsFormal);
  pass('合法内测请求到达 ZIP 检查，无效令牌仍被拒绝', authorization.acceptsBeta && authorization.rejectsBadCredential);
  pass('真实 PHP 解包事务覆盖校验、已发回执、中断恢复及拒绝过期包', authorization.transaction);
  pass('L2 禁单名保留：剪枝不得再退回只认本目录那一个名字（11-02 回滚腿就是这么断的）', !/=== \$keep\)/.test(otaCore));
  pass('L2 禁动签名腿：一次性回补只许改站点腿两个字段', !/zip_url_oss/.test(legFix));
  pass('L2 禁频道指针进写盘规范化：stable 清单那颗函数不得出现 channel.json', !/channel\.json/.test(otaCore));
  pass('L2 禁晋升混进发版自动链：deploy-release 与 orchestrator 里不得出现 action=promote_stable',
    !/action=promote_stable/.test(readRel('scripts/deploy-release.cjs')) && !/action=promote_stable/.test(readRel('scripts/deploy-orchestrator.cjs')));
  /* SHIPPED-REV-PREV-LEG（11-03）：回滚那一态也要可取——上一修订号只许从引用集现读，两条频道腿同号不豁免。
     下面五把锁都吃 remoteRead（regression/remote/shipped-revisions.cjs 正文），动作字面与 §活路 的动作栏逐字同形。 */
  const KEEPSET = 'regression/manifests/ota-oss-keepset.json';
  {
    const producer = require('../../scripts/tenonrail-ota-keepset-refresh.cjs');
    const reader = require('../remote/shipped-revisions.cjs');
    const hit = {native: 206, 'native-stable': 404}, gone = {native: 404, 'native-stable': 404};
    const measured = {'300': hit};
    const called = [];
    const probe = async rev => { called.push(rev); return rev === '240' ? hit : gone; };
    const rev = await producer.previousProbe('300', {'299': hit, '240': hit, '200': hit}, measured, probe);
    const when = '2026-01-02T00:00:00Z';
    const book = {generated_by:'scripts/tenonrail-ota-keepset-refresh.cjs', measuredAt:when, expiresAt:'2026-01-09T00:00:00Z',
      channels:{latest:{revision:'300'},stable:{revision:'300'}},
      rollback_probe:{measured_at:when,previous_revision:rev,legs:measured}};
    const read = value => reader.previousFromBook(value,'300',Date.parse(when)).rev;
    pass('同号时从实测历史包选最近可取修订；已知 404 与更老的无关探测不冒充命中',
      rev === '240' && called.join(',') === '299,240' && read(book) === '240');
    const again = {'300':hit};
    pass('下一轮只有两个同号清单，仍重新探测原登记的上一包',
      await producer.previousProbe('300',measured,again,probe) === '240' && again['240'] === hit);
    pass('过期账、不同批次、缺包及未测得的上一修订均不能用于验收',
      !read({...book,expiresAt:'2025-01-01'}) && !read({...book,rollback_probe:{...book.rollback_probe,measured_at:'other'}})
      && !read({...book,rollback_probe:{...book.rollback_probe,legs:{'240':gone}}})
      && !read({...book,rollback_probe:{...book.rollback_probe,previous_revision:'270'}}));
    pass('秒与毫秒修订按实际时间顺序选旧号',
      producer.olderRevisions('1800000100',['1800000010000','1800000099','1800000101000']).join(',') === '1800000099,1800000010000');
  }
  pass('L2 禁 把上一修订号手填成 PREV_REV 常量：取数面必须是 prevRevFromKeepset 现读引用集 ' + KEEPSET,
    /function prevRevFromKeepset\(/.test(remoteRead) && remoteRead.indexOf(KEEPSET) >= 0
      && !/const\s+PREV_REV\s*=\s*['"]\d{5,}['"]/.test(remoteRead));
  pass('L2 禁 两频道同号就豁免：shelfVerdict 必须认 legsEqual 仍判红，正文里不得出现 if (legsEqual) return 那一形',
    /function shelfVerdict\(/.test(remoteRead) && /legsEqual/.test(remoteRead)
      && remoteRead.indexOf('if (legsEqual) return') < 0);
  pass('L2 禁 只验当前号：上一号两条腿各问一遍（probeRange＋probePlain），取不到号必须点名 上一号读不到',
    /function probePlain\(/.test(remoteRead) && /上一号读不到/.test(remoteRead)
      && /probeRange\(BASE \+ '\/app\/mobile\/native\/'/.test(remoteRead));
  pass('L2 判据 3 三态读数：note 必须带 腿 native 与 腿 native-stable 两枚标签（号＋腿＋HTTP 缺一不算验到）',
    remoteRead.indexOf("腿 ' + c.leg + '") >= 0 && /legOf/.test(remoteRead));
  pass('L2 禁 反夹具退成恒真：三形（404 包名／同号＋两腿 404／206 须绿）都要在正文里真判',
    (remoteRead.match(/shelfVerdict\(\{/g) || []).length >= 3 && !/return \{ ok: true, msg: 'exempt/.test(remoteRead));
  const l2Fail = l2.filter(function (x) { return x.indexOf('[FAIL]') === 0; });
  if (l2Fail.length) {
    throw new Error(l2Fail.join(' ; '));
  }
  console.log('release-channel ok');
  return { ok: true, lines: ['release-channel ok', stableStaging].concat(l2) };
}

module.exports = { name: 'release-channel', run };
