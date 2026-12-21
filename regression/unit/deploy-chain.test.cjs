'use strict';
/* 集成单测：OTA 发货链三模块真协作（scripts/mobile-native-ota-index.cjs 的
   buildNativeOtaManifest → writeAssetIndex → verifyManifestAgainstDisk/assertManifestMatchesDisk，
   外加跨模块规则 isOtaHeavyAsset ← splash-pack.otaNames）。
   跑法：node --test regression/unit/deploy-chain.test.cjs
   锁的是「哪些文件进 manifest / 哈希与大小怎么记 / revision 怎么来 /
   磁盘与 manifest 不一致怎么判 / 重名 gif 的 OTA 豁免怎么跨模块取」。
   已知缺口（本文件固化，勿当绿灯）：v 取 mtime 秒 —— 跨 checkout（mtime 不随 git 走）构建的
   manifest 不逐字节相同；同树两次构建已由 5-2（`7f9d7bbf`）显式时间输入收口，逐字节相同。
   「构建无随机依赖」的跨机复现仍待方案。 */
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const {openProject} = require('../lib/regression-project.cjs');
const realProject = require('../lib/project-cases.cjs').productCases('unit-tests');
if (!realProject) test.after(openProject().close);
const lib = require(path.join(ROOT, 'scripts', 'mobile-native-ota-index.cjs'));
const splash = require(path.join(ROOT, 'scripts', 'splash-pack.cjs'));
const stampLib = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-build-stamp.cjs'));

function mkTmp() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-deploy-chain-'));
}

function writeFile(root, rel, body, mtimeSec) {
    const full = path.join(root, rel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body, 'utf8');
    if (mtimeSec) fs.utimesSync(full, mtimeSec, mtimeSec);
    return full;
}

function sha256Of(body) {
    return crypto.createHash('sha256').update(Buffer.from(body, 'utf8')).digest('hex');
}

// 一棵最小 bundle：可发文件 + 四类必排文件（php/zip/md/.gitkeep）+ 大图/字体
function buildFixture() {
    const root = mkTmp();
    writeFile(root, 'index.html', '<html>a</html>', 1700000100);
    writeFile(root, 'js/app.js', 'console.log(1)', 1700000200);
    writeFile(root, 'js/deep/nested.js', 'var x=1;', 1700000300);
    writeFile(root, 'server/handler.php', '<?php echo 1;', 1700000400);
    writeFile(root, 'pack/old.zip', 'PK', 1700000500);
    writeFile(root, 'docs/readme.md', '# md', 1700000600);
    writeFile(root, 'keep/.gitkeep', '', 1700000700);
    writeFile(root, 'fonts/song.ttf', 'TTF', 1700000800);
    writeFile(root, 'chazuo-assets/images/bg.png', 'PNG', 1700000900);
    writeFile(root, 'big/blob.bin', Buffer.alloc(2 * 1024 * 1024 + 1, 65), 1700001000);
    return root;
}

function cleanup(root) {
    try {
        fs.rmSync(root, { recursive: true, force: true });
    } catch (e) {
        /* Windows 偶发占用，忽略 */
    }
}

test('buildNativeOtaManifest：排除 php/zip/md/.gitkeep，保留图片与嵌套文件', function () {
    const root = buildFixture();
    try {
        const m = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        const paths = m.files.map(function (r) { return r.path; });
        assert.ok(paths.indexOf('server/handler.php') < 0, 'php 不得进 OTA manifest');
        assert.ok(paths.indexOf('pack/old.zip') < 0, 'zip 不得进 OTA manifest');
        assert.ok(paths.indexOf('docs/readme.md') < 0, 'md 不得进 OTA manifest');
        assert.ok(paths.indexOf('keep/.gitkeep') < 0, '.gitkeep 不得进 OTA manifest');
        assert.ok(paths.indexOf('index.html') >= 0);
        assert.ok(paths.indexOf('js/deep/nested.js') >= 0, '子目录文件必须在册');
        assert.ok(paths.indexOf('chazuo-assets/images/bg.png') >= 0, '沉浸背景图要进 OTA');
    } finally {
        cleanup(root);
    }
});

test('buildNativeOtaManifest：过重文件按体积剔除，字体恒重（规则跨模块真跑）', function () {
    const root = buildFixture();
    try {
        const m = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        const paths = m.files.map(function (r) { return r.path; });
        assert.ok(paths.indexOf('big/blob.bin') < 0, '>2MB 非图片不得进 OTA');
        assert.ok(paths.indexOf('fonts/song.ttf') < 0, '字体按 isOtaHeavyAsset 恒重');
        assert.strictEqual(lib.isOtaHeavyAsset({ path: 'fonts/x.woff2', size: 1 }), true);
        assert.strictEqual(lib.isOtaHeavyAsset({ path: 'chazuo-assets/images/x.png', size: 9 * 1024 * 1024 }), false);
        assert.strictEqual(lib.isOtaHeavyAsset({ path: 'whatever.bin', size: 2 * 1024 * 1024 }), false);
        assert.strictEqual(lib.isOtaHeavyAsset({ path: 'whatever.bin', size: 2 * 1024 * 1024 + 1 }), true);
    } finally {
        cleanup(root);
    }
});

test('buildNativeOtaManifest：splash gif 是否进 OTA 取决于 splash-pack.otaNames 保留名单', function (t) {
    // 对同一个路径替换名单做双向验证，空名单不能虚构一个「应保留」的文件。
    const catalog = realProject
      ? JSON.parse(fs.readFileSync(path.join(require('../lib/product-root.cjs')(ROOT),
        'content','chazuo-assets','images','splash','catalog.json'),'utf8')).ota
      : ['intro.gif'];
    assert.ok(Array.isArray(catalog) && catalog.length>0);
    t.mock.method(splash,'otaNames',()=>catalog);
    const keep = splash.otaNames().map(function (n) { return String(n || '').toLowerCase(); });
    const kept = keep[0];
    assert.strictEqual(lib.isOtaHeavyAsset({ path: 'chazuo-assets/images/splash/' + kept, size: 1 }), false,
        '保留名单内的开屏 gif 必须进 OTA');
    assert.strictEqual(lib.isOtaHeavyAsset({ path: 'chazuo-assets/images/splash/__not_in_list__.gif', size: 1 }), true,
        '名单外的开屏 gif 视为重件剔除');
    splash.otaNames.mock.mockImplementation(()=>[]);
    assert.strictEqual(lib.isOtaHeavyAsset({path:'chazuo-assets/images/splash/'+kept,size:1}),true);
});

test('buildNativeOtaManifest：行内 hash/size/v 与磁盘一致且按路径排序', function () {
    const root = buildFixture();
    try {
        const m = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        const paths = m.files.map(function (r) { return r.path; });
        const sorted = paths.slice().sort(function (a, b) { return a.localeCompare(b); });
        assert.deepStrictEqual(paths, sorted, 'manifest 行必须按路径排序（稳定输出）');
        const app = m.files.filter(function (r) { return r.path === 'js/app.js'; })[0];
        assert.strictEqual(app.hash, sha256Of('console.log(1)'));
        assert.strictEqual(app.size, Buffer.byteLength('console.log(1)'));
        assert.strictEqual(app.v, '1700000200', 'v 取 mtime 秒（当前口径）');
        assert.strictEqual(m.file_count, m.files.length);
    } finally {
        cleanup(root);
    }
});

test('buildNativeOtaManifest：revision=最晚 mtime 秒；meta 覆盖 min_shell_code/bundle_base/builder', function () {
    const root = buildFixture();
    try {
        const m = lib.buildNativeOtaManifest(root, {
            min_shell_code: 683,
            bundle_base: 'https://example.test/base/',
            builder: 'unit-test',
        });
        // 2MB 大件 mtime=1700001000 已被剔重件，故在册最晚是背景图 1700000900
        assert.strictEqual(m.revision, '1700000900', 'revision 取在册文件中最晚 mtime（被剔除件不参与）');
        assert.strictEqual(m.min_shell_code, 683);
        assert.strictEqual(m.bundle_base, 'https://example.test/base/');
        assert.strictEqual(m.builder, 'unit-test');
        assert.strictEqual(m.success, true);
        assert.strictEqual(m.built_at, stampLib.buildStamp(), 'built_at 由 buildStamp() 显式输入决定，不是墙钟');
    } finally {
        cleanup(root);
    }
});

test('拆仓：指定项目独立取壳号，缺件和错误版本拒绝借旧副本', function () {
    const project = buildFixture();
    const bundle = buildFixture();
    const selected = openProject(project);
    try {
        const file = path.join(project,'mobile/android/app/build.gradle');
        const readCode = () => lib.buildNativeOtaManifest(bundle,{}).min_shell_code;
        assert.throws(readCode,/build\.gradle/);
        fs.mkdirSync(path.dirname(file),{recursive:true});
        fs.writeFileSync(file,'versionCode 0\n');
        assert.throws(readCode,/versionCode/);
        fs.writeFileSync(file,'versionCode 57932\n');
        assert.strictEqual(readCode(),57932);
        assert.strictEqual(lib.buildNativeOtaManifest(bundle,{min_shell_code:57933}).min_shell_code,57933);
    } finally {
        selected.close();
        cleanup(bundle); cleanup(project);
    }
});

test('buildNativeOtaManifest：不传 meta 时 min_shell_code 现读 build.gradle', function () {
    const root = buildFixture();
    try {
        const gradle = fs.readFileSync(path.join(require('../lib/product-root.cjs').baseFor(ROOT, 'mobile/android/app/build.gradle'), 'mobile', 'android', 'app', 'build.gradle'), 'utf8');
        const code = Number((gradle.match(/versionCode\s+(\d+)/) || [])[1]);
        const m = lib.buildNativeOtaManifest(root, {});
        assert.ok(code > 0, '壳号必须能从 build.gradle 读到');
        assert.strictEqual(m.min_shell_code, code, '默认 min_shell_code 必须等于当前壳 versionCode');
        const cfg = require('../../scripts/lib/tenonrail-project-config.cjs');
        const expected = realProject ? 'https://' + cfg.host() + cfg.get(undefined,'server.webBase')
          : 'https://fixture.invalid/fixture';
        assert.strictEqual(m.bundle_base, expected + '/app/mobile/native/');
        assert.strictEqual(m.builder, 'mobile-native-ota-index');
    } finally {
        cleanup(root);
    }
});

test('revisionFromFiles：空表回落 "0"，缺 v 时退 mtime', function () {
    assert.strictEqual(lib.revisionFromFiles([]), '0');
    assert.strictEqual(lib.revisionFromFiles([{ v: '100' }, { mtime: '300' }, { v: '200' }]), '300');
    assert.strictEqual(lib.revisionFromFiles([{ v: 'bad' }, { v: '7' }]), '7');
});

test('writeAssetIndex：字段齐全、files 原样、html_exports 可选透传', function () {
    const root = buildFixture();
    try {
        const m = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        const index = lib.writeAssetIndex(root, m, { html_exports: ['a.html', 'b.html'] });
        const onDisk = JSON.parse(fs.readFileSync(path.join(root, 'asset-index.json'), 'utf8'));
        assert.deepStrictEqual(onDisk, index, '返回值必须与落盘 JSON 同构');
        assert.strictEqual(index.asset_count, m.file_count);
        assert.strictEqual(index.revision, m.revision);
        assert.strictEqual(index.built_at, m.built_at);
        assert.deepStrictEqual(index.file_paths, m.files.map(function (r) { return r.path; }));
        assert.deepStrictEqual(index.html_exports, ['a.html', 'b.html']);
    } finally {
        cleanup(root);
    }
});

test('writeAssetIndex：无 extra 时不得凭空长出 html_exports', function () {
    const root = buildFixture();
    try {
        const m = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        const index = lib.writeAssetIndex(root, m, null);
        assert.strictEqual(Object.prototype.hasOwnProperty.call(index, 'html_exports'), false);
    } finally {
        cleanup(root);
    }
});

test('verifyManifestAgainstDisk：干净树 ok、缺失/改内容分别给出 reason', function () {
    const root = buildFixture();
    try {
        const m = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        const clean = lib.verifyManifestAgainstDisk(root, m);
        assert.strictEqual(clean.ok, true);
        assert.deepStrictEqual(clean.mismatches, []);

        fs.unlinkSync(path.join(root, 'js', 'deep', 'nested.js'));
        const missing = lib.verifyManifestAgainstDisk(root, m);
        assert.strictEqual(missing.ok, false);
        const missRow = missing.mismatches.filter(function (r) { return r.path === 'js/deep/nested.js'; })[0];
        assert.strictEqual(missRow.reason, 'missing');
        assert.strictEqual(missRow.actualSize, 0);

        fs.writeFileSync(path.join(root, 'js', 'app.js'), 'console.log(2)', 'utf8');
        const changed = lib.verifyManifestAgainstDisk(root, m);
        const chRow = changed.mismatches.filter(function (r) { return r.path === 'js/app.js'; })[0];
        assert.strictEqual(chRow.reason, 'hash_or_size');
        assert.strictEqual(chRow.expectedHash, sha256Of('console.log(1)'));
        assert.strictEqual(chRow.actualHash, sha256Of('console.log(2)'));
    } finally {
        cleanup(root);
    }
});

test('verifyManifestAgainstDisk：坏行（无 path）跳过不算不一致', function () {
    const root = buildFixture();
    try {
        const m = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        const dirty = { files: m.files.concat([null, {}, { hash: 'x' }]) };
        const v = lib.verifyManifestAgainstDisk(root, dirty);
        assert.strictEqual(v.ok, true, '缺 path 的行不得造成假红');
        assert.strictEqual(lib.verifyManifestAgainstDisk(root, {}).ok, true, '无 files 视为空表');
    } finally {
        cleanup(root);
    }
});

test('assertManifestMatchesDisk：一致静默返回，不一致抛错并带条数与样例', function () {
    const root = buildFixture();
    try {
        const m = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        assert.strictEqual(lib.assertManifestMatchesDisk(root, m, 'ok-case'), undefined);

        fs.writeFileSync(path.join(root, 'index.html'), '<html>b</html>', 'utf8');
        assert.throws(
            function () { lib.assertManifestMatchesDisk(root, m, 'bad-case'); },
            function (err) {
                assert.match(err.message, /OTA manifest 与磁盘不一致/);
                assert.match(err.message, /bad-case/);
                assert.match(err.message, /^\[sample-project\] OTA manifest 与磁盘不一致/);
                assert.match(err.message, /index\.html/);
                return true;
            }
        );
    } finally {
        cleanup(root);
    }
});

test('整链复现 5-3：同一棵树两次构建逐字节相同；改时间输入只动 built_at', function () {
    const root = buildFixture();
    const oldEpoch = process.env.SOURCE_DATE_EPOCH;
    try {
        const a = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        const b = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        assert.strictEqual(JSON.stringify(a), JSON.stringify(b), '同一棵树两次构建必须逐字节相同（含 built_at）');
        assert.deepStrictEqual(a, b);

        process.env.SOURCE_DATE_EPOCH = '1700000000';
        const c = lib.buildNativeOtaManifest(root, { min_shell_code: 683 });
        assert.strictEqual(c.built_at, '2023-11-14T22:13:20.000Z', 'SOURCE_DATE_EPOCH 是 built_at 的唯一时间输入');
        const strip = function (m) {
            const x = Object.assign({}, m);
            delete x.built_at;
            return x;
        };
        assert.deepStrictEqual(strip(c), strip(a), '改时间输入不得动其它字段');
    } finally {
        if (oldEpoch === undefined) delete process.env.SOURCE_DATE_EPOCH;
        else process.env.SOURCE_DATE_EPOCH = oldEpoch;
        cleanup(root);
    }
});
