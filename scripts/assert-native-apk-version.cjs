#!/usr/bin/env node
/**
 * 原生 Java / Manifest / 通知 layout 变了就必须升 APK 版号。
 * 不升号：重装对话框不弹。强制更新只认 version_code。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const GRADLE_REL = 'mobile/android/app/build.gradle';
const PHP_REL = 'includes/tenonrail_app_version.php';
/* 2026-12-10（拆家后修）：gradle 与 version.php 是产品件，机器根那份 gradle 是旧副本；
   本门按机器根读会把「已同源」判成 780/781 不一致。这两处固定读产品仓。 */
function rootForRel(root, rel) {
  if (rel === GRADLE_REL || rel === PHP_REL) {
    try { const h = require('./lib/tenonrail-paths.cjs').projectHome(); if (h) return h; } catch (e) {}
  }
  return root;
}
const NATIVE_PATHS = [
  'mobile/android/app/src/main/java',
  'mobile/android/app/src/main/AndroidManifest.xml',
  'mobile/android/app/src/main/res/layout',
  'mobile/android/app/src/main/res/xml',
];

// 判据单一来源：壳号下一号与「四处同源」都由 tenonrail-shell-version.cjs 定（旧实现在此重复一份，且只认三段号）
const shellVersion = require('./lib/tenonrail-shell-version.cjs');

function nextShellVersionName(name) {
  return shellVersion.nextShellVersionName(name);
}

function parseGradle(src) {
  const code = /versionCode\s+(\d+)/.exec(src || '');
  const name = /versionName\s+"([^"]+)"/.exec(src || '');
  return {
    versionCode: code ? parseInt(code[1], 10) || 0 : 0,
    versionName: name ? name[1] : '',
  };
}

function parsePhp(src) {
  const name = /'version_name'\s*=>\s*'([^']+)'/.exec(src || '');
  const code = /'version_code'\s*=>\s*(\d+)/.exec(src || '');
  return {
    versionCode: code ? parseInt(code[1], 10) || 0 : 0,
    versionName: name ? name[1] : '',
  };
}

function isPlayerUiFile(line) {
  const n = String(line || '').replace(/\\/g, '/');
  return /\/(PlayerUiPlugin\.java|PlayerUiExport\.java|SdyPlayerProbe\.java|SdyPlayerProbeCore\.java|SdyPlayerProbeLayout\.java|SdyPlayerProbeFog\.java|SdyPlayerProbeLyrics\.java|SdyAmbientAudio\.java|SdyNativePlayerPage\.java|SdyNativePlayerSession\.java|SdyNativePlayerSeek\.java|SdyNativePlayerLife\.java|SdyNativePlayerClock\.java|SdyLyricClockAccept\.java|SdyPlayerChrome\.java|SdyLoopSleepChrome\.java|SdyActionChrome\.java|SdyFxChrome\.java|SdyLockChrome\.java|SdyPlayerFabs\.java|SdyOverlayMetrics\.java|SdyPageLayout\.java|SdyPageSafe\.java|SdyPageVisual\.java|SdyGlBgHost\.java|SdyGlCoverHex\.java|SdyCockpitChromePart\.java|SdyProgressRow\.java|SdyFireBg\.java)$/.test(n)
    || /\/layout\/tenonrail_native_player_page\.xml$/.test(n);
}

function isPlayerUiOnlyChange(changed) {
  if (!changed.length) {
    return true;
  }
  return changed.every(isPlayerUiFile);
}

/* 2026-11-23（接缝普查）：git 一律打**主仓**——快照是目录拷贝、不是 git 仓库，在里面跑会静默返回空串。 */
const liveRootLib = require('./lib/tenonrail-live-root.cjs');

function git(root, args) {
  const r = spawnSync('git', args, {
    cwd: liveRootLib.liveRootFor(root),
    encoding: 'utf8',
    windowsHide: true,
  });
  return {
    status: r.status == null ? 1 : r.status,
    stdout: String(r.stdout || '').trim(),
    stderr: String(r.stderr || '').trim(),
  };
}

function assertNativeApkVersion(root) {
  const errors = [];
  const info = [];
  const gradleSrc = fs.readFileSync(path.join(rootForRel(root, GRADLE_REL), GRADLE_REL), 'utf8');
  const phpSrc = fs.readFileSync(path.join(rootForRel(root, PHP_REL), PHP_REL), 'utf8');
  const gradle = parseGradle(gradleSrc);
  const php = parsePhp(phpSrc);

  if (!gradle.versionCode || !php.versionCode) {
    errors.push('cannot parse versionCode from build.gradle / tenonrail_app_version.php');
    return { ok: false, errors, info };
  }
  if (gradle.versionCode !== php.versionCode) {
    errors.push(
      'versionCode mismatch: gradle=' +
        gradle.versionCode +
        ' php=' +
        php.versionCode +
        ' (both must bump together or the reinstall dialog will not show)'
    );
  }
  if (gradle.versionName && php.versionName && gradle.versionName !== php.versionName) {
    errors.push(
      'versionName mismatch: gradle=' + gradle.versionName + ' php=' + php.versionName
    );
  }
  shellVersion.lagErrors(root).forEach(function (e) { errors.push(e); });
  if (errors.length) {
    return { ok: false, errors, info };
  }

  const last = git(rootForRel(root, GRADLE_REL), ['log', '-1', '--format=%H', '-GversionCode', '--', GRADLE_REL]);
  if (last.status !== 0 || !last.stdout) {
    info.push('skip git native-apk bump check (no versionCode history)');
    return { ok: true, errors, info };
  }
  const lastCommit = last.stdout.split(/\s+/)[0];
  const shown = git(rootForRel(root, GRADLE_REL), ['show', lastCommit + ':' + GRADLE_REL.replace(/\\/g, '/')]);
  const lastVer = parseGradle(shown.stdout);
  const diff = git(rootForRel(root, GRADLE_REL), ['diff', '--name-only', lastCommit, '--'].concat(NATIVE_PATHS));
  const untracked = git(rootForRel(root, GRADLE_REL), ['ls-files', '--others', '--exclude-standard', '--'].concat(NATIVE_PATHS));
  const changed = String(diff.stdout || '')
    .split(/\r?\n/)
    .concat(String(untracked.stdout || '').split(/\r?\n/))
    .map(function (line) {
      return line.trim();
    })
    .filter(Boolean);
  if (changed.length && gradle.versionCode > lastVer.versionCode && gradle.versionName === lastVer.versionName) {
    errors.push(
      'versionCode rose to ' +
        gradle.versionCode +
        ' but versionName stayed ' +
        gradle.versionName +
        '. Next name is ' +
        nextShellVersionName(lastVer.versionName) +
        ' (third number max 999, then minor+1).'
    );
    return { ok: false, errors, info };
  }
  if (changed.length && gradle.versionCode <= lastVer.versionCode) {
    errors.push(
      'native Java/Manifest/layout changed since last versionCode bump (' +
        lastVer.versionCode +
        ') but gradle is still ' +
        gradle.versionCode +
        '. Bump versionCode + versionName in ' +
        GRADLE_REL +
        ' and version_code / version_name in ' +
        PHP_REL +
        ' or the reinstall dialog will not show. Changed: ' +
        changed.slice(0, 8).join(', ')
    );
    return { ok: false, errors, info };
  }
  info.push(
    'APK v' +
      gradle.versionName +
      ' (' +
      gradle.versionCode +
      ') ' +
      (changed.length ? 'native files changed and versionCode was bumped' : 'native files in lockstep with versionCode')
  );
  return { ok: errors.length === 0, errors, info };
}

function assertOrThrow(root) {
  const r = assertNativeApkVersion(root);
  if (!r.ok) {
    throw new Error(r.errors.join('\n'));
  }
  return r;
}

if (require.main === module) {
  const repoRoot = path.resolve(__dirname, '..');
  const r = assertNativeApkVersion(repoRoot);
  r.info.forEach(function (line) {
    console.log('[OK] ' + line);
  });
  r.errors.forEach(function (line) {
    console.error('[FAIL] ' + line);
  });
  process.exit(r.ok ? 0 : 1);
}

module.exports = {
  NATIVE_PATHS,
  nextShellVersionName,
  assertNativeApkVersion,
  assertOrThrow,
};
