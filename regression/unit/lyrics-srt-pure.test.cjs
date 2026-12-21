'use strict';
/* 纯函数单测：content/player-shell/lyrics-panel/lyrics-srt-pure.js
   跑法：node --test --experimental-test-coverage regression/unit/lyrics-srt-pure.test.cjs
   不进 regression/run.cjs（先做覆盖率基线，分层见 docs/鲁班锁-完美七件切片与排期-2026-10-30.md 完美 3） */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const machine = path.resolve(__dirname, '..', '..');
if (!require('../lib/project-cases.cjs').productCases('unit-tests')) {
    test('lyrics-srt-pure 未登记时拒绝取用机器目录内的同名产品文件', () => {
        const paths = require('../../scripts/lib/tenonrail-paths.cjs');
        const readRoot = require('../lib/product-root.cjs');
        if (paths.projectHome()) assert.strictEqual(readRoot(machine),paths.projectHome());
        else assert.throws(() => readRoot(machine),/缺唯一接管项目/);
    });
    return;
}
const ROOT = require('../lib/product-root.cjs')(machine);
const SRC = path.join(ROOT, 'content', 'player-shell', 'lyrics-panel', 'lyrics-srt-pure.js');

function loadPure() {
    const sandbox = {};
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(fs.readFileSync(SRC, 'utf8'), sandbox, { filename: SRC });
    return sandbox.SdyLyricsSrtPure;
}

test('parseSrt 解析标准 SRT', function () {
    const p = loadPure();
    const cues = p.parseSrt('1\n00:00:01,000 --> 00:00:02,500\n床前明月光\n\n2\n00:00:03,000 --> 00:00:04,500\n疑是地上霜\n');
    assert.strictEqual(cues.length, 2);
    assert.strictEqual(cues[0].text, '床前明月光');
    assert.strictEqual(cues[0].start, 1);
    assert.strictEqual(cues[0].end, 2.5);
});

test('parseSrt 空串返回空数组', function () {
    const p = loadPure();
    assert.strictEqual(JSON.stringify(p.parseSrt('')), '[]');
    assert.strictEqual(JSON.stringify(p.parseSrt('   ')), '[]');
});

test('parseSrt 同串 memo 同引用', function () {
    const p = loadPure();
    const s = '1\n00:00:05,000 --> 00:00:06,000\n测试\n';
    assert.strictEqual(p.parseSrt(s), p.parseSrt(s));
});

test('parseSrt 带 cap 截断', function () {
    const p = loadPure();
    const s = '1\n00:00:01,000 --> 00:00:02,000\n一\n\n2\n00:00:03,000 --> 00:00:04,000\n二\n';
    assert.strictEqual(p.parseSrt(s, 1).length, 1);
});

test('parseSrt 无空行时不出兜底（刻画现行为：整块算一条）', function () {
    const p = loadPure();
    const s = '1\n00:00:01,000 --> 00:00:02,000\n甲\n2\n00:00:03,000 --> 00:00:04,000\n乙\n';
    const cues = p.parseSrt(s);
    assert.strictEqual(cues.length, 1);
    assert.ok(cues[0].text.indexOf('甲') >= 0 && cues[0].text.indexOf('乙') >= 0);
});

test('parseSrt 忽略无文字块', function () {
    const p = loadPure();
    const cues = p.parseSrt('1\n00:00:01,000 --> 00:00:02,000\n\n');
    assert.strictEqual(JSON.stringify(cues), '[]');
});

test('parseSrtTime 换算小时分秒毫秒', function () {
    const p = loadPure();
    assert.strictEqual(p.parseSrtTime([null, '01', '02', '03', '004']), 3723.004);
});

test('yuanwenLines 去括号注释、trim、丢空行', function () {
    const p = loadPure();
    assert.strictEqual(JSON.stringify(p.yuanwenLines('床前明月光（注）\n  疑是地上霜 \n\n')), JSON.stringify(['床前明月光', '疑是地上霜']));
});

test('yuanwenLines 空输入返回空数组', function () {
    const p = loadPure();
    assert.strictEqual(JSON.stringify(p.yuanwenLines('')), '[]');
    assert.strictEqual(JSON.stringify(p.yuanwenLines(null)), '[]');
});
