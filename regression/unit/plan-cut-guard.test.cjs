'use strict';
/* 纯函数单测：scripts/lib/tenonrail-plan-cut-guard.cjs 的解析与判据
   跑法：node --test regression/unit/plan-cut-guard.test.cjs
   只覆盖不落盘、不读 git 的函数；checkCutGuard/runCutGuard 等依赖工作区与 git 的路径继续由
   regression/local/cut-guard.cjs 与开刀流程实测兜住。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const cg = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-cut-guard.cjs'));
const { planDocVer } = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-impl-audit.cjs'));

// —— 版本闸：哪天的方案必须过 --cut-guard ——
test('needsCutGuard 2026-10-12 字母 j 起为界', function () {
    assert.strictEqual(cg.needsCutGuard('2026-10-12i'), false);
    assert.strictEqual(cg.needsCutGuard('2026-10-12j'), true);
    assert.strictEqual(cg.needsCutGuard('2026-10-12'), false);
    assert.strictEqual(cg.needsCutGuard('2026-10-13'), true);
    assert.strictEqual(cg.needsCutGuard(''), false);
});

test('planDocVer 只认「文档版本：日期+可选字母」', function () {
    assert.strictEqual(planDocVer('文档版本：2026-10-30a'), '2026-10-30a');
    assert.strictEqual(planDocVer('文档版本：2026-10-30'), '2026-10-30');
    assert.strictEqual(planDocVer('没有版本行'), '');
});

// —— 状态判据 ——
test('isOpened 全角/半角冒号都认，未开刀为 false', function () {
    assert.strictEqual(cg.isOpened('状态：已开刀'), true);
    assert.strictEqual(cg.isOpened('状态: 已开刀'), true);
    assert.strictEqual(cg.isOpened('状态：写作成稿：未齐'), false);
    assert.strictEqual(cg.isOpened(''), false);
});

// —— 产品清单解析 ——
test('parseProductList 单行标签式：顿号分隔、剥尾句号、只收产品前缀与代码扩展名', function () {
    const md = '本刀产品文件清单：content/a.js、api/b.php、content/x.md、includes/y.json。';
    assert.deepStrictEqual(cg.parseProductList(md), ['content/a.js', 'api/b.php']);
});

test('parseProductList 反引号包路径读不到（§4.2-629 已知行为）', function () {
    const md = '本刀产品文件清单：`content/a.js`';
    assert.deepStrictEqual(cg.parseProductList(md), []);
});

test('parseProductList 项目符号体例：标题下每行一条', function () {
    const md = '## 本刀产品文件清单\n\n- `content/a.js`\n- `mobile/b.java`\n- `说明文字`\n';
    assert.deepStrictEqual(cg.parseProductList(md), ['content/a.js', 'mobile/b.java']);
});

test('parseProductList 接受 .cjs，不接受 .inc/.ts', function () {
    const md = '本刀产品文件清单：content/a.cjs、content/b.inc、content/c.ts';
    assert.deepStrictEqual(cg.parseProductList(md), ['content/a.cjs']);
});

test('parseProductList 无清单标题返回空数组', function () {
    assert.deepStrictEqual(cg.parseProductList('随便写点'), []);
    assert.deepStrictEqual(cg.parseProductList(''), []);
});

// —— 闸清单解析 ——
test('parseGateList 只收 scripts/regression/docs 前缀', function () {
    const md = '本刀闸/规范文件清单：scripts/a.cjs、regression/local/b.cjs、docs/c.md、content/d.js';
    assert.deepStrictEqual(cg.parseGateList(md), ['scripts/a.cjs', 'regression/local/b.cjs', 'docs/c.md']);
});

test('parseGateList 无标签返回空数组', function () {
    assert.deepStrictEqual(cg.parseGateList('本刀产品文件清单：content/a.js'), []);
});

// —— 文件面判决 ——
test('judgeFileList 六种判决', function () {
    assert.strictEqual(cg.judgeFileList({ productList: ['a'], productChanged: ['a'] }), 'product-ok');
    assert.strictEqual(cg.judgeFileList({ productList: ['a'], productChanged: ['b'] }), 'product-extra');
    assert.strictEqual(cg.judgeFileList({ productList: [], productChanged: ['a'] }), 'need-product-list');
    assert.strictEqual(cg.judgeFileList({ productList: [], productChanged: [], gateList: [] }), 'gate-list-missing');
    assert.strictEqual(cg.judgeFileList({ productList: [], productChanged: [], gateList: ['s'], gateChanged: ['s'] }), 'gate-only-ok');
    assert.strictEqual(cg.judgeFileList({ productList: [], productChanged: [], gateList: ['s'], gateChanged: ['x'] }), 'gate-extra');
});

test('judgeFileList 声明了清单但本轮未改产品：product-ok（清单是上限不是配额）', function () {
    assert.strictEqual(cg.judgeFileList({ productList: ['a'], productChanged: [] }), 'product-ok');
    assert.strictEqual(cg.judgeFileList({}), 'gate-list-missing');
});

// —— 回读条数 ——
test('countPathLineCites 只数「带回读动词 + 路径:行号」的行', function () {
    const md = [
        '## 执行记录',
        '',
        '回读 content/a.js:12 与 api/b.php:34',
        '落地清单里的 categories.php:60 是 TTL 参数',
        'diff 逐字核过 content/c.js:7、content/d.js:8',
        '## 下一节',
        '',
        '回读 content/不该数.js:1',
    ].join('\n');
    assert.strictEqual(cg.countPathLineCites(md), 4);
});

test('countPathLineCites 无执行记录节返回 0', function () {
    assert.strictEqual(cg.countPathLineCites('回读 content/a.js:12'), 0);
    assert.strictEqual(cg.countPathLineCites(''), 0);
});

test('checkReadbackPresent 旧文档或未开刀不要求回读', function () {
    const oldDoc = '文档版本：2026-10-15\n状态：已开刀\n\n本刀产品文件清单：content/a.js、content/b.js\n\n## 执行记录\n\n无漂移\n';
    const f1 = [];
    cg.checkReadbackPresent(oldDoc, f1);
    assert.deepStrictEqual(f1, []);

    const notOpened = '文档版本：2026-10-30a\n状态：写作成稿\n\n本刀产品文件清单：content/a.js、content/b.js\n\n## 执行记录\n\n无漂移\n';
    const f2 = [];
    cg.checkReadbackPresent(notOpened, f2);
    assert.deepStrictEqual(f2, []);
});

// —— 精确实现行与回读闸 ——
test('exactRows 两列表格：现网列里的路径成为文件，目标列取第三格', function () {
    const md = [
        '## 精确实现',
        '',
        '| 现网 | 目标 |',
        '| --- | --- |',
        '| `content/a.js:10` 旧写法 | `content/a.js:10` 新写法 |',
        '| 纯文字无路径 | 不该收 |',
        '## 别的节',
    ].join('\n');
    const rows = cg.exactRows(md, '2026-10-30');
    assert.strictEqual(rows.length, 1);
    assert.strictEqual(rows[0].kind, 'table');
    assert.strictEqual(rows[0].file, 'content/a.js');
    assert.ok(rows[0].goal.indexOf('新写法') >= 0);
});

test('exactRows 无精确实现节返回空数组', function () {
    assert.deepStrictEqual(cg.exactRows('随便写', '2026-10-30'), []);
});

test('checkReadbackPresent 回读不足报红、够则不报', function () {
    const head = '文档版本：2026-10-30a\n状态：已开刀\n\n本刀产品文件清单：content/a.js、content/b.js\n\n';
    const short = head + '## 执行记录\n\n回读 content/a.js:12\n';
    const fails = [];
    cg.checkReadbackPresent(short, fails);
    assert.strictEqual(fails.length, 1);
    assert.ok(fails[0].indexOf('引用 1 处 < 标改文件数 2') >= 0);

    const enough = head + '## 执行记录\n\n回读 content/a.js:12 与 content/b.js:34\n';
    const ok = [];
    cg.checkReadbackPresent(enough, ok);
    assert.deepStrictEqual(ok, []);
});

// —— 模块自身一致性 ——
test('库可被 require 且导出纯函数（不触发 git/写盘）', function () {
    assert.strictEqual(typeof cg.parseProductList, 'function');
    assert.strictEqual(typeof cg.judgeFileList, 'function');
    assert.ok(fs.existsSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-cut-guard.cjs')));
});
