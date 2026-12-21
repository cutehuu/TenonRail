'use strict';
/* 纯函数单测：scripts/lib/tenonrail-version-lists.cjs（Node 模块，直接 require）
   跑法：node --test --experimental-test-coverage regression/unit/version-lists.test.cjs
   夹具用临时目录造「manifest + 清单 + 盘面文件」，不依赖仓库当前清单状态。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const lib = require(path.join(__dirname, '..', '..', 'scripts', 'lib', 'tenonrail-version-lists.cjs'));

function write(root, rel, body) {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
}

function fixture(files) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-vl-'));
    Object.keys(files).forEach(function (rel) { write(root, rel, files[rel]); });
    return root;
}

const BASE = {
    'content/version-lists/manifest.php': "<?php return ['js-01-alpha', 'js-02-beta.php'];",
    'content/version-lists/js-01-alpha.php': "<?php return ['js/a.js', 'vendor/v.js'];",
    'content/version-lists/js-02-beta.php': "<?php return ['player-shell/p.js'];",
    'content/js/a.js': '// a',
    'content/vendor/v.js': '// v',
    'content/player-shell/p.js': '// p',
};

test('listNames 去重保序、容忍 .php 后缀', function () {
    const root = fixture({
        'content/version-lists/manifest.php': "['js-01-a', 'js-02-b', 'js-01-a', 'js-03-c.php']",
    });
    assert.deepStrictEqual(lib.listNames(root), ['js-01-a', 'js-02-b', 'js-03-c']);
});

test('listNames 缺 manifest 返回空数组', function () {
    const root = fixture({});
    assert.deepStrictEqual(lib.listNames(root), []);
});

test('membersOf 只收四类前缀且保序', function () {
    const root = fixture({
        'content/version-lists/js-09-x.php': "['sync/s.js', 'js/b.js', 'other/o.js', 'vendor/z.css']",
    });
    assert.deepStrictEqual(lib.membersOf(root, 'js-09-x'), ['sync/s.js', 'js/b.js']);
});

test('membersOf 缺清单文件返回空数组', function () {
    const root = fixture({});
    assert.deepStrictEqual(lib.membersOf(root, 'js-none'), []);
});

test('onDiskJs 只扫 content/js 与 content/player-shell，含子目录，去 content/ 前缀', function () {
    const root = fixture({
        'content/js/a.js': '',
        'content/js/deep/b.js': '',
        'content/player-shell/sub/c.js': '',
        'content/vendor/v.js': '',
        'content/js/note.txt': '',
    });
    const out = lib.onDiskJs(root);
    assert.deepStrictEqual(out.sort(), ['js/a.js', 'js/deep/b.js', 'player-shell/sub/c.js']);
});

test('onDiskJs 子目录同样去前缀', function () {
    const root = fixture({
        'content/js/a.js': '',
        'content/js/deep/b.js': '',
        'content/vendor/v.js': '',
        'content/js/note.txt': '',
    });
    assert.deepStrictEqual(lib.onDiskJs(root).sort(), ['js/a.js', 'js/deep/b.js']);
});

test('audit 子目录未登记件进 unregistered', function () {
    const files = Object.assign({}, BASE, { 'content/js/deep/new.js': '' });
    const a = lib.audit(fixture(files));
    assert.deepStrictEqual(a.unregistered, ['js/deep/new.js']);
});

test('audit 干净夹具四类全空', function () {
    const a = lib.audit(fixture(BASE));
    assert.deepStrictEqual(a.names, ['js-01-alpha', 'js-02-beta']);
    assert.deepStrictEqual(a.missingList, []);
    assert.deepStrictEqual(a.memberMissing, []);
    assert.deepStrictEqual(a.doubleOwner, []);
    assert.deepStrictEqual(a.unregistered, []);
});

test('audit 报缺清单、成员不在盘、双归属、未登记', function () {
    const files = Object.assign({}, BASE, {
        'content/version-lists/manifest.php': "['js-01-alpha', 'js-02-beta', 'js-03-ghost']",
        'content/version-lists/js-01-alpha.php': "['js/a.js', 'js/ghost.js']",
        'content/version-lists/js-02-beta.php': "['player-shell/p.js', 'js/a.js']",
        'content/player-shell/orphan.js': '',
    });
    const a = lib.audit(fixture(files));
    assert.deepStrictEqual(a.missingList, ['js-03-ghost']);
    assert.deepStrictEqual(a.memberMissing, ['js-01-alpha → js/ghost.js']);
    assert.deepStrictEqual(a.doubleOwner, ['js/a.js → js-01-alpha , js-02-beta']);
    assert.deepStrictEqual(a.unregistered, ['player-shell/orphan.js']);
});

test('verdict 缺件与成员不在盘恒为硬红，且带类别前缀', function () {
    const files = Object.assign({}, BASE, {
        'content/version-lists/manifest.php': "['js-01-alpha', 'js-09-miss']",
        'content/version-lists/js-01-alpha.php': "['js/ghost.js']",
    });
    const v = lib.verdict(fixture(files), { doubleOwner: [], unregistered: [] });
    assert.strictEqual(v.ok, false);
    assert.ok(v.hard.some(function (x) { return x.indexOf('missingList ') === 0 && x.indexOf('js-09-miss') > 0; }));
    assert.ok(v.hard.some(function (x) { return x.indexOf('memberMissing ') === 0 && x.indexOf('js/ghost.js') > 0; }));
});

test('verdict 基线内的双归属/未登记被消音，只报新增', function () {
    const files = Object.assign({}, BASE, {
        'content/version-lists/js-02-beta.php': "['player-shell/p.js', 'js/a.js']",
        'content/player-shell/orphan.js': '',
    });
    const root = fixture(files);
    const base = { doubleOwner: ['js/a.js → js-01-alpha , js-02-beta'], unregistered: ['player-shell/orphan.js'] };
    const v = lib.verdict(root, base);
    assert.deepStrictEqual(v.newDoubleOwner, []);
    assert.deepStrictEqual(v.newUnregistered, []);
    assert.strictEqual(v.ok, true);
    assert.deepStrictEqual(v.hard, []);
});

test('verdict 无基线时双归属与未登记都算新增硬红', function () {
    const files = Object.assign({}, BASE, {
        'content/version-lists/js-02-beta.php': "['js/a.js']",
        'content/js/newfile.js': '',
    });
    const v = lib.verdict(fixture(files));
    assert.strictEqual(v.ok, false);
    assert.ok(v.hard.some(function (x) { return x.indexOf('doubleOwner ') === 0; }));
    assert.ok(v.hard.some(function (x) { return x.indexOf('unregisteredUsed ') === 0 && x.indexOf('content/js/newfile.js') > 0; }));
});

test('readBaseline 缺文件与坏 JSON 均回落空基线', function () {
    assert.deepStrictEqual(lib.readBaseline(fixture({})), { doubleOwner: [], unregistered: [] });
    const bad = fixture({ 'scripts/data/version-lists-baseline.json': '{not json' });
    assert.deepStrictEqual(lib.readBaseline(bad), { doubleOwner: [], unregistered: [] });
});

test('readBaseline 读回两个数组，缺字段补空', function () {
    const root = fixture({
        'scripts/data/version-lists-baseline.json': JSON.stringify({ doubleOwner: ['x → a , b'] }),
    });
    assert.deepStrictEqual(lib.readBaseline(root), { doubleOwner: ['x → a , b'], unregistered: [] });
});

if (require('../lib/project-cases.cjs').productCases('unit-tests'))
test('真实仓库冒烟：manifest 能解析出 js-NN 名单', function () {
    const root = require('../lib/product-root.cjs')(path.resolve(__dirname, '..', '..'));
    const names = lib.listNames(root);
    assert.ok(names.length > 0);
    names.forEach(function (n) { assert.match(n, /^js-\d\d-[\w-]+$/); });
});
