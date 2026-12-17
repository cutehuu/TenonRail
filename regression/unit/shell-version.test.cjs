'use strict';
/* 纯函数单测：scripts/lib/tenonrail-shell-version.cjs（Node 模块，直接 require）
   跑法：node --test --experimental-test-coverage regression/unit/shell-version.test.cjs */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const lib = require(path.join(__dirname, '..', '..', 'scripts', 'lib', 'tenonrail-shell-version.cjs'));

test('三位号 +1', function () {
    assert.strictEqual(lib.nextShellVersionName('2.0.4'), '2.0.5');
    assert.strictEqual(lib.nextShellVersionName('2.0.998'), '2.0.999');
});

test('三位号满 999 塌到 minor+1', function () {
    assert.strictEqual(lib.nextShellVersionName('2.0.999'), '2.1');
});

test('两位号补 .1', function () {
    assert.strictEqual(lib.nextShellVersionName('2.0'), '2.0.1');
});

test('四位号 +1 且保留四段', function () {
    assert.strictEqual(lib.nextShellVersionName('2.0.4.1'), '2.0.4.2');
    assert.strictEqual(lib.nextShellVersionName('2.0.4.998'), '2.0.4.999');
});

test('四位号满 999 塌一段', function () {
    assert.strictEqual(lib.nextShellVersionName('2.0.4.999'), '2.0.5');
});

test('非法输入返回空串', function () {
    assert.strictEqual(lib.nextShellVersionName(''), '');
    assert.strictEqual(lib.nextShellVersionName('abc'), '');
    assert.strictEqual(lib.nextShellVersionName('2..1'), '');
});

test('plausibleLag 容忍合理落后、拒绝离谱', function () {
    assert.strictEqual(lib.plausibleLag('code', 682, { code: 683 }), true);
    assert.strictEqual(lib.plausibleLag('code', 1, { code: 683 }), false);
    assert.strictEqual(lib.plausibleLag('name', '2.0.3', { name: '2.0.4' }), true);
    assert.strictEqual(lib.plausibleLag('name', '1.9.9', { name: '2.0.4' }), false);
    assert.strictEqual(lib.plausibleLag('code', 'x', { code: 683 }), false);
});
