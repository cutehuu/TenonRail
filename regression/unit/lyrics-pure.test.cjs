'use strict';
/* 纯函数单测：content/player-shell/lyrics-panel/lyrics-pure.js
   跑法：node --test --experimental-test-coverage regression/unit/lyrics-pure.test.cjs
   沙箱自带最小 SdyPoetryForm 桩，专测本文件的纯助手与转调。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const machine = path.resolve(__dirname, '..', '..');
if (!require('../lib/project-cases.cjs').productCases('unit-tests')) {
    test('lyrics-pure 未登记时拒绝取用机器目录内的同名产品文件', () => {
        const paths = require('../../scripts/lib/tenonrail-paths.cjs');
        const readRoot = require('../lib/product-root.cjs');
        if (paths.projectHome()) assert.strictEqual(readRoot(machine),paths.projectHome());
        else assert.throws(() => readRoot(machine),/缺唯一接管项目/);
    });
    return;
}
const ROOT = require('../lib/product-root.cjs')(machine);
const SRC = path.join(ROOT, 'content', 'player-shell', 'lyrics-panel', 'lyrics-pure.js');

function load(extra) {
    const sandbox = Object.assign({}, extra || {});
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(fs.readFileSync(SRC, 'utf8'), sandbox, { filename: SRC });
    return sandbox.SdyLyricsPure;
}

test('isPinyinSkipToken 空串/下划线/间隔点算跳过', function () {
    const p = load();
    assert.strictEqual(p.isPinyinSkipToken(''), true);
    assert.strictEqual(p.isPinyinSkipToken('_'), true);
    assert.strictEqual(p.isPinyinSkipToken('·'), true);
    assert.strictEqual(p.isPinyinSkipToken('光'), false);
});

test('filterPinyinSlots 过滤空槽并保留非数组安全', function () {
    const p = load();
    assert.strictEqual(JSON.stringify(p.filterPinyinSlots(['光', '', '·', '_', '月'])), JSON.stringify(['光', '月']));
    assert.strictEqual(JSON.stringify(p.filterPinyinSlots(null)), JSON.stringify([]));
});

test('isPinyinDotChar 识别间隔点', function () {
    const p = load();
    assert.strictEqual(p.isPinyinDotChar('·'), true);
    assert.strictEqual(p.isPinyinDotChar('.'), false);
});

test('escapeHtml 转义四类字符且不重复转义 &', function () {
    const p = load();
    assert.strictEqual(p.escapeHtml('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
});

test('stripTags 去掉标签', function () {
    const p = load();
    assert.strictEqual(p.stripTags('<b>床前</b><br/>明月光'), '床前明月光');
    assert.strictEqual(p.stripTags(''), '');
});

test('decodeHtmlEntities 无 document 时按实体表解码', function () {
    const p = load();
    assert.strictEqual(p.decodeHtmlEntities('&lt;b&gt;&amp;&nbsp;&#65;'), '<b>& A');
});

test('analyzePoetryFormFromTexts 转调 SdyPoetryForm', function () {
    const p = load({ SdyPoetryForm: { analyzePoetryFormFromTexts: function () { return 'five'; } } });
    assert.strictEqual(p.analyzePoetryFormFromTexts(['a']), 'five');
});

test('lyricTextAlign 无排版结果时按索引回落', function () {
    const p = load({ SdyPoetryForm: { layoutCue: function () { return {}; } } });
    assert.strictEqual(p.lyricTextAlign(0, null, ['床前明月光']), 'center');
    assert.strictEqual(p.lyricTextAlign(1, null, ['床前明月光', '疑是地上霜']), 'left');
});
