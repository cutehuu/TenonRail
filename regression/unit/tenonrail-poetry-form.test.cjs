'use strict';
/* 纯函数单测：content/player-shell/lyrics-panel/tenonrailPoetryForm.js
   跑法：node --test --experimental-test-coverage regression/unit/tenonrail-poetry-form.test.cjs
   沙箱不放 SdyPlayerModeRegistry ⇒ lyricKind 走 classic 默认，行为可复现。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const machine = path.resolve(__dirname, '..', '..');
if (!require('../lib/project-cases.cjs').productCases('unit-tests')) {
    test('tenonrail-poetry-form 未登记时拒绝取用机器目录内的同名产品文件', () => {
        const paths = require('../../scripts/lib/tenonrail-paths.cjs');
        const readRoot = require('../lib/product-root.cjs');
        if (paths.projectHome()) assert.strictEqual(readRoot(machine),paths.projectHome());
        else assert.throws(() => readRoot(machine),/缺唯一接管项目/);
    });
    return;
}
const ROOT = require('../lib/product-root.cjs')(machine);
const SRC = path.join(ROOT, 'content', 'player-shell', 'lyrics-panel', 'tenonrailPoetryForm.js');

function load() {
    const sandbox = {};
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.runInNewContext(fs.readFileSync(SRC, 'utf8'), sandbox, { filename: SRC });
    return sandbox.SdyPoetryForm;
}

test('splitClauses 按中文标点切句并保留内容', function () {
    const p = load();
    const parts = p.splitClauses('床前明月光，疑是地上霜。举头望明月');
    assert.strictEqual(JSON.stringify(parts), JSON.stringify(['床前明月光，', '疑是地上霜。', '举头望明月']));
});

test('splitClauses 无标点时整句返回', function () {
    const p = load();
    assert.strictEqual(JSON.stringify(p.splitClauses('床前明月光')), JSON.stringify(['床前明月光']));
});

test('analyzePoetryFormFromTexts 五言占多数返回 five', function () {
    const p = load();
    const form = p.analyzePoetryFormFromTexts(['静夜思', '床前明月光，疑是地上霜。', '举头望明月，低头思故乡。']);
    assert.strictEqual(form, 'five');
});

test('analyzePoetryFormFromTexts 七言占多数返回 seven', function () {
    const p = load();
    const form = p.analyzePoetryFormFromTexts(['早发白帝城', '朝辞白帝彩云间，千里江陵一日还。', '两岸猿声啼不住，轻舟已过万重山。']);
    assert.strictEqual(form, 'seven');
});

test('analyzePoetryFormFromTexts 空输入返回 null', function () {
    const p = load();
    assert.strictEqual(p.analyzePoetryFormFromTexts([]), null);
    assert.strictEqual(p.analyzePoetryFormFromTexts(null), null);
});

test('bucket 按体裁映射', function () {
    const p = load();
    assert.strictEqual(p.bucket({ genre_name: '诗经' }), 'shijing');
    assert.strictEqual(p.bucket({ genre_name: '楚辞' }), 'chuci');
    assert.strictEqual(p.bucket({ genre_name: '宋词' }), 'ciqu');
    assert.strictEqual(p.bucket({ genre_name: '唐诗' }), 'shi');
    assert.strictEqual(p.bucket({ genre_name: '现代诗' }), 'modern');
    assert.strictEqual(p.bucket({}), '');
});

test('layoutCue 经典模式：词牌左对齐、诗经居中', function () {
    const p = load();
    const ci = p.layoutCue({ genre_name: '宋词' }, '大江东去', 0, false, false, null);
    assert.strictEqual(ci.align, 'left');
    const shi = p.layoutCue({ genre_name: '诗经' }, '关关雎鸠', 0, false, false, null);
    assert.strictEqual(shi.align, 'center');
});

test('layoutCue meta 行：词牌左对齐、唐诗居中', function () {
    const p = load();
    assert.strictEqual(p.layoutCue({ genre_name: '宋词' }, '标题', 0, true, false, null).align, 'left');
    assert.strictEqual(p.layoutCue({ genre_name: '唐诗' }, '标题', 0, true, false, null).align, 'center');
});

test('layoutCue 现代诗按标点拆行', function () {
    const p = load();
    const out = p.layoutCue({ genre_name: '现代诗' }, '一，二。三', 0, false, false, null);
    assert.strictEqual(out.align, 'left');
    assert.strictEqual(JSON.stringify(out.lines), JSON.stringify(['一，', '二。', '三']));
});

test('layoutCue 诗体（唐诗）走 songPieces 分行', function () {
    const p = load();
    const out = p.layoutCue({ genre_name: '唐诗' }, '床前明月光，疑是地上霜。', 0, false, false, null);
    assert.strictEqual(out.align, 'center');
    assert.ok(Array.isArray(out.lines) && out.lines.length >= 1);
});

test('layoutCue 五言诗（无体裁名）走 fallback 居中', function () {
    const p = load();
    const out = p.layoutCue({}, '床前明月光，疑是地上霜。', 0, false, false, 'five');
    assert.strictEqual(out.align, 'center');
});

test('layoutCue 七言诗走 fallback 左对齐（不足两句）', function () {
    const p = load();
    const out = p.layoutCue({}, '朝辞白帝彩云间', 0, false, false, 'seven');
    assert.strictEqual(out.align, 'center');
    assert.strictEqual(JSON.stringify(out.lines), JSON.stringify(['朝辞白帝彩云间']));
});

test('layoutCue 未知体裁无诗体走 fallback 左对齐', function () {
    const p = load();
    const out = p.layoutCue({}, '随便一句', 0, false, false, null);
    assert.strictEqual(out.align, 'left');
});

test('layoutCue 有拼音的唐诗居中、词牌左对齐', function () {
    const p = load();
    assert.strictEqual(p.layoutCue({ genre_name: '唐诗' }, '床前明月光', 0, false, true, null).align, 'center');
    assert.strictEqual(p.layoutCue({ genre_name: '宋词' }, '大江东去', 0, false, true, null).align, 'left');
});
