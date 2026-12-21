'use strict';
/* 纯函数单测：scripts/lib/tenonrail-shell-version.cjs 的扫描/升号/发版门链路
   跑法：node --test regression/unit/shell-version-chain.test.cjs
   夹具：临时目录模拟 gradle + PHP + 非产品锁 + 产品树；
   夹具号由仓库当前壳号派生（落后一号/超前十余号），避免真实仓升号后
   本文件里的死号被 tenonrail-shell-version 的 lagErrors 当成「锁件落后」。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const lib = require(path.join(__dirname, '..', '..', 'scripts', 'lib', 'tenonrail-shell-version.cjs'));

const CUR = (function () {
  const g = require('../lib/regression-project.cjs').withProject('unit-tests', () =>
    lib.gradleVersion(path.join(__dirname, '..', '..')));
  if (!g) throw new Error('读不到仓库当前壳号，壳号链路单测无法派生夹具');
  return g;
})();
const CUR_CODE = parseInt(CUR.code, 10);
const LAG_CODE = String(CUR_CODE - 1);
const NEXT_CODE = String(CUR_CODE + 1);
const FAR_CODE = String(CUR_CODE + 16);
const VERSION_LOCK = 'regression/local/iron-rules.cjs';
function stepPatch(name, delta) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(name));
  if (!m) throw new Error('壳号 name 不是三段式：' + name);
  return m[1] + '.' + m[2] + '.' + (parseInt(m[3], 10) + delta);
}
const NEXT_NAME = stepPatch(CUR.name, 1);
const EXPLICIT = { code: String(CUR_CODE + 17), name: '9.0.0' };
function re(s) { return new RegExp(s); }

function mkRoot(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-shell-'));
  Object.keys(files).forEach(function (rel) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, files[rel], 'utf8');
  });
  return root;
}

function baseFiles(extra) {
  const files = {
    'mobile/android/app/build.gradle': 'android {\n  versionCode ' + CUR.code + '\n  versionName "' + CUR.name + '"\n}\n',
    'includes/tenonrail_app_version.php': "<?php\nreturn array(\n  'version_code' => " + CUR.code + ",\n  'version_name' => '" + CUR.name + "',\n);\n",
    [VERSION_LOCK]: [
      "  'APK versionName is " + CUR.name + ' and versionCode is ' + LAG_CODE + "',",
      '/versionCode\\s+' + CUR.code + '[\\s\\S]{0,40}versionName "' + CUR.name.replaceAll('.', '\\.') + '"/',
      "/'version_name'\\s*=>\\s*'" + CUR.name.replaceAll('.', '\\.') + "'[\\s\\S]{0,160}'version_code'\\s*=>\\s*" + CUR.code + '/',
      '',
    ].join('\n'),
    'regression/local/fake-lock.cjs': [
      '// 旧号注释形 versionCode ' + LAG_CODE,
      'const reCode = /versionCode\\s+' + CUR.code + '/;',
      "const reName = /'version_name'\\s*=>\\s*'" + CUR.name + "'/;",
      'const fixture = /versionCode\\s+' + FAR_CODE + '/;',
      '',
    ].join('\n'),
    'content/js/fake-report.js': '// versionName ' + CUR.name + ' 产品树只报不改\n',
    'regression/node_modules/dep.js': '// versionCode 100 依赖树必须跳过\n',
    'regression/待核文件/tmp.js': '// versionCode 1 待核目录必须跳过\n',
  };
  return Object.assign(files, extra || {});
}

test('gradleVersion 读出当前壳号；缺失或残缺返回 null', function () {
    const root = mkRoot(baseFiles());
    assert.deepStrictEqual(lib.gradleVersion(root), { code: CUR.code, name: CUR.name });
    const empty = mkRoot({});
    assert.strictEqual(lib.gradleVersion(empty), null);
    const broken = mkRoot({ 'mobile/android/app/build.gradle': 'versionName "' + CUR.name + '"\n' });
    assert.strictEqual(lib.gradleVersion(broken), null);
});

test('scanShell 无 gradle 时 ok:false 并给错因', function () {
    const root = mkRoot({ 'regression/x.cjs': '// versionCode ' + LAG_CODE + '\n' });
    const out = lib.scanShell(root);
    assert.strictEqual(out.ok, false);
    assert.match(out.error, /cannot parse gradle versionCode\/versionName/);
    assert.deepStrictEqual(out.lags, []);
});

test('scanShell 只把正式壳号锁的落后号记进 lags，产品树进 reportLags', function () {
    const root = mkRoot(baseFiles());
    const out = lib.scanShell(root);
    assert.strictEqual(out.ok, true);
    assert.deepStrictEqual(out.current, { code: CUR.code, name: CUR.name });
    const lockLags = out.lags.filter(function (h) { return h.rel === VERSION_LOCK; });
    assert.strictEqual(lockLags.length, 1);
    assert.strictEqual(out.hits.filter(h => h.rel === VERSION_LOCK).length, 6);
    assert.ok(lockLags.every(function (h) { return h.mode === 'enforce'; }));
    assert.ok(out.lags.some(function (h) { return h.kind === 'code' && h.found === LAG_CODE && h.line === 1; }));
    assert.deepStrictEqual(out.reportLags, []);
});

test('scanShell 跳过 node_modules、待核文件目录与未登记夹具', function () {
    const root = mkRoot(baseFiles());
    const out = lib.scanShell(root);
    assert.ok(!out.hits.some(function (h) { return /node_modules|待核文件/.test(h.rel); }));
    assert.ok(!out.hits.some(h => h.rel === 'regression/local/fake-lock.cjs'));
});

test('scanShell 产品树落后号进 reportLags 而非 lags（只报不改）', function () {
    const root = mkRoot(baseFiles({ 'content/js/old.js': '// versionCode ' + LAG_CODE + ' 产品源码旧号\n' }));
    const out = lib.scanShell(root);
    assert.ok(out.reportLags.some(function (h) { return h.rel === 'content/js/old.js' && h.found === LAG_CODE; }));
    assert.ok(!out.lags.some(function (h) { return h.rel === 'content/js/old.js'; }));
});

test('bumpShell dryRun 只报清单、不写盘', function () {
    const root = mkRoot(baseFiles());
    const before = fs.readFileSync(path.join(root, 'mobile/android/app/build.gradle'), 'utf8');
    const out = lib.bumpShell(root, { dryRun: true });
    assert.strictEqual(out.ok, true);
    assert.deepStrictEqual(out.from, { code: CUR.code, name: CUR.name });
    assert.deepStrictEqual(out.to, { code: NEXT_CODE, name: NEXT_NAME });
    assert.ok(out.changed.some(function (c) { return c.rel === lib.GRADLE_REL && c.count === 2; }));
    assert.ok(out.changed.some(function (c) { return c.rel === lib.PHP_REL && c.count === 2; }));
    assert.ok(out.changed.some(c => c.rel === VERSION_LOCK && c.count === 6));
    assert.ok(!out.changed.some(c => c.rel === 'regression/local/fake-lock.cjs'));
    assert.strictEqual(fs.readFileSync(path.join(root, 'mobile/android/app/build.gradle'), 'utf8'), before);
});

test('bumpShell 真跑：gradle/PHP/非产品锁一次带齐，转义形态保持转义', function () {
    const root = mkRoot(baseFiles());
    const out = lib.bumpShell(root, {});
    assert.strictEqual(out.ok, true);
    assert.strictEqual(out.dryRun, false);
    const gradle = fs.readFileSync(path.join(root, 'mobile/android/app/build.gradle'), 'utf8');
    assert.match(gradle, re('versionCode ' + NEXT_CODE));
    assert.match(gradle, re('versionName "' + NEXT_NAME + '"'));
    const php = fs.readFileSync(path.join(root, 'includes/tenonrail_app_version.php'), 'utf8');
    assert.match(php, re("'version_code' => " + NEXT_CODE));
    assert.match(php, re("'version_name' => '" + NEXT_NAME + "'"));
    const lock = fs.readFileSync(path.join(root, VERSION_LOCK), 'utf8');
    assert.ok(lock.includes('versionCode is ' + NEXT_CODE));
    assert.ok(lock.includes('versionCode\\s+' + NEXT_CODE));
    assert.ok(lock.includes("'version_name'\\s*=>\\s*'" + NEXT_NAME.replaceAll('.', '\\.')));
    assert.deepStrictEqual(lib.scanShell(root).lags, []);
});

test('bumpShell 不碰夹具假号（号差过大）与产品树', function () {
    const root = mkRoot(baseFiles({ 'content/js/old.js': '// versionCode ' + LAG_CODE + ' 产品源码旧号\n' }));
    lib.bumpShell(root, {});
    const lock = fs.readFileSync(path.join(root, 'regression/local/fake-lock.cjs'), 'utf8');
    assert.match(lock, re('versionCode\\\\s\\+' + FAR_CODE));
    const product = fs.readFileSync(path.join(root, 'content/js/old.js'), 'utf8');
    assert.match(product, re('versionCode ' + LAG_CODE));
});

test('bumpShell 支持显式指定号；gradle 不可读时 ok:false', function () {
    const root = mkRoot(baseFiles());
    const out = lib.bumpShell(root, { code: EXPLICIT.code, name: EXPLICIT.name });
    assert.deepStrictEqual(out.to, { code: EXPLICIT.code, name: EXPLICIT.name });
    assert.match(fs.readFileSync(path.join(root, 'mobile/android/app/build.gradle'), 'utf8'), re('versionCode ' + EXPLICIT.code));
    const empty = mkRoot({});
    const bad = lib.bumpShell(empty, {});
    assert.strictEqual(bad.ok, false);
    assert.match(bad.error, /cannot parse gradle version/);
    assert.deepStrictEqual(bad.changed, []);
});

test('bumpShell 有债册时把债上限写成下一档；没有债册的夹具照样升号', function () {
    const bare = mkRoot(baseFiles());
    const bareOut = lib.bumpShell(bare, {});
    assert.strictEqual(bareOut.ok, true);
    const audit = {
      version: 2,
      ignoreCeiling: 22,
      ceilingSchedule: [
        { tier: 1, anchor: 'now', appliesFromShellCode: CUR_CODE, ceiling: 22 },
        { tier: 2, anchor: 'next', appliesFromShellCode: Number(NEXT_CODE), ceiling: 8 }
      ],
      rows: [],
      counts: { fail: 0, ignore: 0 },
      kindCounts: { debt: 0, design: 0 }
    };
    const root = mkRoot(baseFiles({
      'regression/domains/api-catch-log-audit.json': JSON.stringify(audit) + '\n',
      'regression/manifests/debt-register.json': '{"ceilingNow": 22, "appliesFromShellCode": ' + CUR_CODE + '}\n',
      'docs/参考/鲁班锁-架构成熟度评估与后续排期-2026-10-27.md': '阶梯 22→16→8→0 不动。当前档 <!--fact:debt.ceiling-->22<!--/fact--> 只换锚内。\n'
    }));
    const out = lib.bumpShell(root, {});
    assert.strictEqual(out.ok, true);
    const reg = JSON.parse(fs.readFileSync(path.join(root, 'regression/manifests/debt-register.json'), 'utf8'));
    assert.strictEqual(reg.ceilingNow, 8);
    assert.strictEqual(reg.appliesFromShellCode, Number(NEXT_CODE));
    const doc = fs.readFileSync(path.join(root, 'docs/参考/鲁班锁-架构成熟度评估与后续排期-2026-10-27.md'), 'utf8');
    assert.match(doc, /阶梯 22→16→8→0 不动/);
    assert.match(doc, /<!--fact:debt\.ceiling-->22<!--\/fact-->/);
    assert.ok(!out.changed.some(function (c) { return c.rel.indexOf('架构成熟度') >= 0; }));
});

test('lagErrors 同源时为空；有落后锁时按文件聚合并给修法', function () {
    const clean = mkRoot({ 'mobile/android/app/build.gradle': 'versionCode ' + CUR.code + '\nversionName "' + CUR.name + '"\n' });
    assert.deepStrictEqual(lib.lagErrors(clean), []);
    const root = mkRoot(baseFiles());
    const errs = lib.lagErrors(root);
    assert.strictEqual(errs.length, 1);
    assert.match(errs[0], /壳号四处不同源/);
    assert.ok(errs[0].includes(VERSION_LOCK + '（'));
    assert.match(errs[0], re('code@1=' + LAG_CODE));
    assert.match(errs[0], /--apply/);
});
