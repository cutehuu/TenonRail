'use strict';
/* 纯函数单测：scripts/lib/tenonrail-impl-audit.cjs 的版本判据、节抽取与实现审计闸
   跑法：node --test regression/unit/impl-audit.test.cjs
   extractSection/planDocVer 被二十余个方案闸 lib 共用，这里锁的是它们的取数边界；
   checkImplAudit 的整份方案走查仍由 plan-gate / preflight 实测兜住。 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const ia = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-impl-audit.cjs'));

// —— 文档版本：只认「文档版本：日期+可选小写字母」 ——
test('planDocVer 取日期与可选字母，缺日期为无版本', function () {
    assert.strictEqual(ia.planDocVer('文档版本：2026-10-20a'), '2026-10-20a');
    assert.strictEqual(ia.planDocVer('文档版本：2026-10-20'), '2026-10-20');
    assert.strictEqual(ia.planDocVer('文档版本：2026-10-20ab'), '2026-10-20ab');
    assert.strictEqual(ia.planDocVer('文档版本：2026-10'), '');
    assert.strictEqual(ia.planDocVer('没有版本行'), '');
    assert.strictEqual(ia.planDocVer(''), '');
});

test('planDocVer 行内加粗与序号前缀仍能取到', function () {
    assert.strictEqual(ia.planDocVer('- **文档版本：2026-10-30b**（第 3 稿）'), '2026-10-30b');
});

// —— 哪一天的稿必须带实现审计 ——
test('needsImplAudit 2026-09-25 字母 e 起为界', function () {
    assert.strictEqual(ia.needsImplAudit('2026-09-25d'), false);
    assert.strictEqual(ia.needsImplAudit('2026-09-25e'), true);
    assert.strictEqual(ia.needsImplAudit('2026-09-25'), false);
    assert.strictEqual(ia.needsImplAudit('2026-09-26'), true);
    assert.strictEqual(ia.needsImplAudit('2026-10-20a'), true);
    assert.strictEqual(ia.needsImplAudit(''), false);
});

test('needsAuditValueGate 2026-10-19 字母 c 起为界（值核不追溯旧稿）', function () {
    assert.strictEqual(ia.needsAuditValueGate('2026-10-19b'), false);
    assert.strictEqual(ia.needsAuditValueGate('2026-10-19c'), true);
    assert.strictEqual(ia.needsAuditValueGate('2026-10-19'), false);
    assert.strictEqual(ia.needsAuditValueGate('2026-10-20'), true);
    assert.strictEqual(ia.needsAuditValueGate(''), false);
});

// —— 状态取文首 12 行、只认全角冒号 ——
test('statusIsOpened 只认文首 12 行内的全角「状态：」', function () {
    assert.strictEqual(ia.statusIsOpened('状态：已开刀'), true);
    assert.strictEqual(ia.statusIsOpened('状态：已开刀（5 件，+167/−9）'), true);
    assert.strictEqual(ia.statusIsOpened('状态: 已开刀'), false);
    assert.strictEqual(ia.statusIsOpened('状态：写作成稿：未齐'), false);
    assert.strictEqual(ia.statusIsOpened(''), false);
});

test('statusIsOpened 第 13 行起的状态不算（防正文引用他人状态）', function () {
    const far = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\n状态：已开刀\n';
    assert.strictEqual(ia.statusIsOpened(far), false);
    const near = 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\n状态：已开刀\n';
    assert.strictEqual(ia.statusIsOpened(near), true);
});

// —— 节抽取：本节到下一个一至三级标题为止 ——
test('extractSection 无匹配返回空串', function () {
    assert.strictEqual(ia.extractSection('## 别的节\n\n正文\n', /实现审计/), '');
    assert.strictEqual(ia.extractSection('', /实现审计/), '');
});

test('extractSection 终止于同级或更高级标题', function () {
    const md = [
        '# 总标题',
        '## 实现审计',
        '正文 A',
        '## 下一节',
        '正文 B',
    ].join('\n');
    assert.strictEqual(ia.extractSection(md, /实现审计/), '## 实现审计\n正文 A\n');
});

test('extractSection 三级标题也终止本节、四级标题不终止', function () {
    const md = [
        '## 实现审计',
        '网页枝 A',
        '#### 四级细节',
        '仍在节内',
        '### 三级子节',
        '不在本节',
    ].join('\n');
    const sec = ia.extractSection(md, /实现审计/);
    assert.ok(sec.indexOf('仍在节内') >= 0);
    assert.ok(sec.indexOf('三级子节') < 0);
    assert.ok(sec.indexOf('不在本节') < 0);
});

test('extractSection 本节是末节时取到文件尾', function () {
    const md = '## 实现审计\n正文到此为止\n没有下一节';
    assert.strictEqual(ia.extractSection(md, /实现审计/), md);
});

test('extractSection 标题须行首、前面带井号层级', function () {
    const md = '正文里提到实现审计不算标题\n## 实现审计\n实质内容\n';
    assert.ok(ia.extractSection(md, /实现审计/).indexOf('实质内容') >= 0);
    assert.strictEqual(ia.extractSection('没有井号 实现审计\n内容\n', /实现审计/), '');
});

// —— 路径抽取：前缀与扩展名双白名单、去行号、去重 ——
test('citeFiles 去行号去重、保留中文文件名', function () {
    const sec = '回读 content/a.js:12 与 content/a.js:99；另见 api/鲁班锁.php:3、scripts/lib/x.cjs、docs/某方案.md';
    assert.deepStrictEqual(ia.citeFiles(sec), [
        'content/a.js',
        'api/鲁班锁.php',
        'scripts/lib/x.cjs',
        'docs/某方案.md',
    ]);
});

test('citeFiles 不收白名单外前缀与扩展名', function () {
    const sec = 'assets/a.js、vendor/b.js、content/c.ts、content/d.inc、content/e.java';
    assert.deepStrictEqual(ia.citeFiles(sec), ['content/e.java']);
});

test('citeFiles 的 .json/.jsonl 被截成 .js（交替首位 js 无右锚，已知行为）', function () {
    // 只用作 §实现审计 与 §执行记录 的集合交集，两侧同截断，不影响判决；不在此处改 lib。
    assert.deepStrictEqual(ia.citeFiles('regression/domains/path-map.json:3 与 docs/a.jsonl'),
        ['regression/domains/path-map.js', 'docs/a.js']);
});

test('citeFiles 空输入返回空数组', function () {
    assert.deepStrictEqual(ia.citeFiles(''), []);
    assert.deepStrictEqual(ia.citeFiles(undefined), []);
});

// —— 执行记录取数：子标题不截断（§4.2-116 修复前的老坑） ——
test('execLogFiles 子标题不截断本节，止于下一个一二级标题', function () {
    const md = [
        '## 执行记录',
        '',
        '### 三角色 SHA',
        '开刀 content/a.js:10 与 scripts/b.cjs:2',
        '### 逐文件回读',
        '回读 content/c.js:7',
        '## 下一节',
        'content/不该收.js',
    ].join('\n');
    assert.deepStrictEqual(ia.execLogFiles(md), ['content/a.js', 'scripts/b.cjs', 'content/c.js']);
});

test('execLogFiles 标题行自身不参与取数、无本节返回空数组', function () {
    const md = '# 执行记录\n内容 content/a.js:1\n';
    assert.deepStrictEqual(ia.execLogFiles(md), ['content/a.js']);
    assert.deepStrictEqual(ia.execLogFiles('随便写 content/a.js'), []);
    assert.deepStrictEqual(ia.execLogFiles(''), []);
});

// —— 实现审计闸 ——
const OPENED_HEAD = [
    '文档版本：2026-10-20a',
    '状态：已开刀',
    '',
    '## 执行记录',
    '',
    '开刀 content/player-shell/foo.js:12 与 scripts/lib/bar.cjs:30',
    '',
].join('\n');

const GOOD_SEC = [
    '## 实现审计',
    '',
    '网页枝：content/player-shell/foo.js:12 转调纯函数，逐字段回读与旧实现全等，行为零变化。',
    'App 枝：scripts/lib/bar.cjs:30 只在构建期插入清单，运行时无分支、不新增请求。',
    '完成度：本刀五块真 hunk 全部落盘，点名套件二十三绿；漏洞：空引擎分支仍走旧路径，登记为已知漏类不在本刀修；是否改坏：未改坏，九套邻居全绿。',
    '',
].join('\n');

test('checkImplAudit 旧稿与未到预演线的稿一律不要求', function () {
    const oldDoc = '文档版本：2026-09-01\n状态：已开刀\n\n无审计节\n';
    assert.deepStrictEqual(ia.checkImplAudit(oldDoc), []);
    const before = '文档版本：2026-10-01\n状态：写作成稿\n\n无审计节\n';
    assert.deepStrictEqual(ia.checkImplAudit(before), []);
});

test('checkImplAudit 写作期预演（§4.2-630）：够新但未开刀也须写节', function () {
    const fails = ia.checkImplAudit('文档版本：2026-10-16f\n状态：写作成稿\n\n## 现网零件\n');
    assert.strictEqual(fails.length, 1);
    assert.ok(fails[0].indexOf('写作期预演（§4.2-630）') >= 0);
});

test('checkImplAudit 已开刀但缺节报「已开刀」，节过短同判', function () {
    const missing = ia.checkImplAudit(OPENED_HEAD);
    assert.strictEqual(missing.length, 1);
    assert.ok(missing[0].indexOf('已开刀必须有独立节「实现审计」') >= 0);
    const short = ia.checkImplAudit(OPENED_HEAD + '## 实现审计\n网页枝 有\n');
    assert.strictEqual(short.length, 1);
    assert.ok(short[0].indexOf('实现审计') >= 0);
});

test('checkImplAudit 五要素逐项点名，全齐则零红', function () {
    assert.deepStrictEqual(ia.checkImplAudit(OPENED_HEAD + GOOD_SEC), []);
    const missWeb = ia.checkImplAudit(OPENED_HEAD + GOOD_SEC.replace('网页枝：', '前端：'));
    assert.deepStrictEqual(missWeb, ['实现审计必须写网页枝函数']);
    const missApp = ia.checkImplAudit(OPENED_HEAD + GOOD_SEC.replace('App 枝：', '客户端：'));
    assert.deepStrictEqual(missApp, ['实现审计必须写 App 枝函数']);
    const missDone = ia.checkImplAudit(OPENED_HEAD + GOOD_SEC.replace('完成度：', '进度：'));
    assert.deepStrictEqual(missDone, ['实现审计必须写完成度']);
    const missHole = ia.checkImplAudit(OPENED_HEAD + GOOD_SEC.replace('漏洞：', '风险：'));
    assert.deepStrictEqual(missHole, ['实现审计必须写漏洞']);
    const missBreak = ia.checkImplAudit(OPENED_HEAD + GOOD_SEC.replace('是否改坏：未改坏，', '影响：无，'));
    assert.deepStrictEqual(missBreak, ['实现审计必须写是否改坏']);
});

test('checkImplAudit「App枝」不带空格也认', function () {
    const sec = GOOD_SEC.replace('App 枝：', 'App枝：');
    assert.deepStrictEqual(ia.checkImplAudit(OPENED_HEAD + sec), []);
});

test('checkImplAudit 值核（§4.2-663）：已开刀稿不得停在「未落刀」', function () {
    const sec = GOOD_SEC.replace('完成度：本刀五块真 hunk 全部落盘', '完成度：未落刀');
    const fails = ia.checkImplAudit(OPENED_HEAD + sec);
    assert.strictEqual(fails.length, 1);
    assert.ok(fails[0].indexOf('不得停在「未落刀」') >= 0);
});

test('checkImplAudit 值核：审计引用的件须与 §执行记录 有交集', function () {
    const sec = GOOD_SEC.split('content/player-shell/foo.js').join('content/player-shell/other.js')
        .split('scripts/lib/bar.cjs').join('scripts/lib/baz.cjs');
    const fails = ia.checkImplAudit(OPENED_HEAD + sec);
    assert.strictEqual(fails.length, 1);
    assert.ok(fails[0].indexOf('与 §执行记录 的落刀件有交集') >= 0);
});

test('checkImplAudit 值核只对 2026-10-19c 起生效：旧稿写「未落刀」也放过', function () {
    const oldHead = OPENED_HEAD.replace('2026-10-20a', '2026-09-26');
    const sec = GOOD_SEC.replace('完成度：本刀五块真 hunk 全部落盘', '完成度：未落刀');
    assert.deepStrictEqual(ia.checkImplAudit(oldHead + sec), []);
});

test('checkImplAudit 写作期预演只看五要素、不跑值核', function () {
    const draftHead = '文档版本：2026-10-20a\n状态：写作成稿\n\n';
    const sec = GOOD_SEC.replace('完成度：本刀五块真 hunk 全部落盘', '完成度：未落刀')
        .split('content/player-shell/foo.js').join('content/player-shell/other.js');
    assert.deepStrictEqual(ia.checkImplAudit(draftHead + sec), []);
});

// —— 模块自身一致性 ——
test('库导出八个纯函数', function () {
    ['planDocVer', 'needsImplAudit', 'needsAuditValueGate', 'statusIsOpened',
        'extractSection', 'citeFiles', 'execLogFiles', 'checkImplAudit'].forEach(function (k) {
        assert.strictEqual(typeof ia[k], 'function', k);
    });
});
