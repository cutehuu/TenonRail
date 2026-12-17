'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { assertNativeApkVersion } = require('../../scripts/assert-native-apk-version.cjs');

function read(root, rel) {
  const owner=require('../lib/product-root.cjs').baseFor(root,rel);
  return fs.readFileSync(path.join(owner, rel), 'utf8');
}

function gradleVer(src) {
  const code = /versionCode\s+(\d+)/.exec(src || '');
  const name = /versionName\s+"([^"]+)"/.exec(src || '');
  return {
    code: code ? parseInt(code[1], 10) || 0 : 0,
    name: name ? name[1] : '',
  };
}

function literalUaVersions(src) {
  const out = [];
  const re = /TenonRailApp\/(\d+(?:\.\d+)*)/g;
  let m;
  while ((m = re.exec(String(src || ''))) !== null) {
    out.push(m[1]);
  }
  return out;
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const asserted = assertNativeApkVersion(root);
  pass('gradle php versionCode/Name is the version gate', !!(asserted && asserted.ok));
  if (asserted && asserted.errors) {
    asserted.errors.forEach(function (e) {
      lines.push('[FAIL] ' + e);
    });
  }

  const g = gradleVer(read(root, 'mobile/android/app/build.gradle'));
  pass('gradle versionName and versionCode parse', !!(g.name && g.code));

  const cap = read(root, 'mobile/capacitor.config.ts');
  pass(
    'capacitor UA identifies app without a version suffix',
    /appendUserAgent:\s*'TenonRailApp'/.test(cap) && literalUaVersions(cap).length === 0
  );

  const loginUa = read(root, 'regression/lib/login-http.cjs');
  pass(
    'regression native UA has no hardcoded TenonRailApp/x.y',
    literalUaVersions(loginUa).length === 0 && /TenonRailApp/.test(loginUa)
  );

  const crash = read(root, 'content/js/tenonrailCrashLog.js');
  pass(
    'crash log appVersion never returns UA token',
    /function appVersion\(\)/.test(crash) && !/function appVersion\(\)[\s\S]{0,900}TenonRailApp/.test(crash)
  );
  pass(
    'crash log 壳号 uses apkGate code not UA stub',
    /function isStubApkLabel/.test(crash) && /apkGate\.localCode/.test(crash)
      && /name \+ '\.' \+ code/.test(crash) && !/return String\(code\)/.test(crash)
  );

  const native = read(root, 'content/js/tenonrailNativeApp.js')
    + read(root, 'content/js/tenonrailApkGate.js');
  pass(
    'installed version name kept without versionCode',
    /apkGate\.localName = name/.test(native) && !/indexOf\(String\(code\)\)/.test(native)
  );

  const php = read(root, 'includes/crash-log/crash-log-version.php');
  pass('insert drops stub app_version 1.0', /sdy_crash_log_ver_blank/.test(php) && /'1\.0'/.test(php));

  const writers = [
    'mobile/capacitor.config.ts',
    'regression/lib/login-http.cjs',
    'content/js/tenonrailCrashLog.js',
    'content/js/tenonrailNativeApp.js',
  ];
  writers.forEach(function (rel) {
    const vers = literalUaVersions(read(root, rel));
    const bad = vers.filter(function (v) {
      return v !== g.name;
    });
    pass(rel + ' has no foreign TenonRailApp version', bad.length === 0);
  });

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/apk-version-source', run };
