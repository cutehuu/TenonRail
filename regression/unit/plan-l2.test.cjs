'use strict';
/* 纯函数单测：scripts/lib/tenonrail-plan-l2.cjs（方案 L2 强度与已开刀前提判据，§4.2-496/630）
   跑法：node --test regression/unit/plan-l2.test.cjs
   锁的是「pass 块怎么切 / 反锁怎么认真假 / 半截与已开刀怎么判」三类取数边界；
   整份方案走查仍由 plan-gate / preflight 实测兜住。 */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const l2 = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-l2.cjs'));

const OPENED_MD = '状态：已开刀\n开刀提交：abc1234\n';

// —— pass 块抽取：括号配对要跳过字符串与正则字面量 ——
test('extractPassBlocks 取名字与第二参，括号内 ) 不提前截断', function () {
    const src = "pass('L2 反锁', !/forceRepush/.test(body));\npass(`普通`, src.indexOf(')') > 0);\n";
    const blocks = l2.extractPassBlocks(src);
    assert.strictEqual(blocks.length, 2);
    assert.strictEqual(blocks[0].name, 'L2 反锁');
    assert.strictEqual(blocks[0].cond.trim(), '!/forceRepush/.test(body)');
    assert.strictEqual(blocks[1].name, '普通');
    assert.ok(blocks[1].cond.indexOf("indexOf(')')") >= 0);
});

test('extractPassBlocks 正则里的 ) 不进配对、空源返回空数组', function () {
    const blocks = l2.extractPassBlocks("pass('x', !/[)];return/.test(s));");
    assert.strictEqual(blocks.length, 1);
    assert.strictEqual(blocks[0].cond.trim(), '!/[)];return/.test(s)');
    assert.deepStrictEqual(l2.extractPassBlocks(''), []);
    assert.deepStrictEqual(l2.extractPassBlocks(null), []);
});

// —— 反锁串：归一形态 vs 原串 ——
test('forbidPatterns 洗 \\s 与 \\-，短于 6 字的丢弃', function () {
    assert.deepStrictEqual(l2.forbidPatterns("!/foo bar/.test(x)"), ['foo bar']);
    assert.deepStrictEqual(l2.forbidPatterns("!/a\\-b\\-cd/.test(x)"), ['a-b-cd']);
    assert.deepStrictEqual(l2.forbidPatterns("!/ab/.test(x)"), []);
    assert.deepStrictEqual(l2.forbidPatterns('x === y'), []);
});

test('forbidTokens 保留原串只还原 /，不设长度门槛', function () {
    assert.deepStrictEqual(l2.forbidTokens("!/a\\/b/.test(x)"), ['a/b']);
    assert.deepStrictEqual(l2.forbidTokens("!/a\\-b/.test(x)"), ['a\\-b']);
    assert.deepStrictEqual(l2.forbidTokens('no forbid'), []);
});

test('isRealProductForbid 只认真产品体，中文与纯标识符算恒绿', function () {
    assert.strictEqual(l2.isRealProductForbid(''), false);
    assert.strictEqual(l2.isRealProductForbid('abc'), false);
    assert.strictEqual(l2.isRealProductForbid('中文标记字符串'), false);
    assert.strictEqual(l2.isRealProductForbid('forceRepush'), false);
    assert.strictEqual(l2.isRealProductForbid('localStorage\\.setItem'), true);
    assert.strictEqual(l2.isRealProductForbid('a === b'), true);
    assert.strictEqual(l2.isRealProductForbid('fooBar;'), true);
    assert.strictEqual(l2.isRealProductForbid('foo;'), false);
    assert.strictEqual(l2.isRealProductForbid('track('), false);
    assert.strictEqual(l2.isRealProductForbid('.track('), true);
    assert.strictEqual(l2.isRealProductForbid('abc=de'), false);
    assert.strictEqual(l2.isRealProductForbid('aVeryLongCondition=1'), true);
});

test('isWeakPresence 只 .test 有字样且无反锁才算弱', function () {
    assert.strictEqual(l2.isWeakPresence("/cutWantOnlyPush/.test(src)"), true);
    assert.strictEqual(l2.isWeakPresence('foo.test(bar)'), true);
    assert.strictEqual(l2.isWeakPresence("!/x/.test(src)"), false);
    assert.strictEqual(l2.isWeakPresence('src.includes(x)'), false);
});

// —— 强度汇总 ——
test('analyzeSuiteL2 数 L2 命名、强反锁、真反锁与弱断言', function () {
    const body = [
        "pass('L2 真反锁甲', !/localStorage\\.setItem/.test(src));",
        "pass('L2 真反锁乙', !/global\\.Foo\\s*=/.test(src));",
        "pass('L2 弱断言', /cutWantOnlyPush/.test(src));",
        "pass('接线', window.SdyThing === undefined);",
    ].join('\n');
    const r = l2.analyzeSuiteL2(body);
    assert.strictEqual(r.passN, 4);
    assert.strictEqual(r.l2Named, 3);
    assert.strictEqual(r.strongForbid, 2);
    assert.strictEqual(r.realStrongForbid, 2);
    assert.strictEqual(r.weakPresence, 1);
    assert.strictEqual(r.realForbids.length, 3); // 归一形态与原串各记一条（s→空格）
    assert.ok(r.forbids.indexOf('localStorage\\.setItem') >= 0); // 只洗 \- 与 \s，\. 原样保留
});

test('analyzeSuiteL2 空套件四项全零', function () {
    assert.deepStrictEqual(l2.analyzeSuiteL2(''), {
        passN: 0, l2Named: 0, strongForbid: 0, realStrongForbid: 0, weakPresence: 0, forbids: [], realForbids: [],
    });
});

// —— 版本与状态门槛 ——
test('needsRealForbid 关键词命中，否则按 2026-10-07m 起算', function () {
    assert.strictEqual(l2.needsRealForbid('本刀防回退'), true);
    assert.strictEqual(l2.needsRealForbid('零产品 diff'), true);
    assert.strictEqual(l2.needsRealForbid('真 L2 套件'), true);
    assert.strictEqual(l2.needsRealForbid('文档版本：2026-10-07l'), false);
    assert.strictEqual(l2.needsRealForbid('文档版本：2026-10-07m'), true);
    assert.strictEqual(l2.needsRealForbid('文档版本：2026-10-07'), false);
    assert.strictEqual(l2.needsRealForbid('文档版本：2026-10-08'), true);
    assert.strictEqual(l2.needsRealForbid('没有版本行'), false);
    assert.strictEqual(l2.needsRealForbid(''), false);
});

test('needsPreAudit 2026-10-16f 起算，空版本不要求', function () {
    assert.strictEqual(l2.needsPreAudit('2026-10-16e'), false);
    assert.strictEqual(l2.needsPreAudit('2026-10-16f'), true);
    assert.strictEqual(l2.needsPreAudit('2026-10-17'), true);
    assert.strictEqual(l2.needsPreAudit(''), false);
    assert.strictEqual(l2.needsPreAudit(null), false);
});

test('statusIsHalf / statusIsOpened 都只看文首 12 行', function () {
    assert.strictEqual(l2.statusIsHalf('状态：半截\n尾巴待补'), true);
    assert.strictEqual(l2.statusIsHalf('状态：已开刀'), false);
    const deep = new Array(13).fill('填充').join('\n') + '\n状态：半截';
    assert.strictEqual(l2.statusIsHalf(deep), false);

    assert.strictEqual(l2.statusIsOpened('状态：已开刀（12:00）'), true);
    assert.strictEqual(l2.statusIsOpened('状态：未开刀'), false);
    const deepOpen = new Array(13).fill('填充').join('\n') + '\n状态：已开刀';
    assert.strictEqual(l2.statusIsOpened(deepOpen), false);
});

test('successorPlanNamed 先认「后续见」，再退回首份方案路径', function () {
    assert.strictEqual(
        l2.successorPlanNamed('半截\n后续见 `docs/鲁班锁-下一刀-实施方案.md`'),
        'docs/鲁班锁-下一刀-实施方案.md'
    );
    assert.strictEqual(
        l2.successorPlanNamed('参考 docs/鲁班锁-实施方案标准规范.md 与 docs/鲁班锁-真刀-实施方案.md'),
        'docs/鲁班锁-真刀-实施方案.md'
    );
    assert.strictEqual(l2.successorPlanNamed('没有任何方案路径'), '');
    assert.strictEqual(l2.successorPlanNamed(''), '');
});

test('suitePathsFromSelfTest 认裸路径与反引号名，只收盘上真实存在件', function () {
    const md = [
        '## 自测回归',
        '- 跑 regression/local/plan-gate.cjs',
        '- 另跑 `dep-graph.cjs` 与 `plan-gate.cjs`',
        '- 虚构 `not-exist-xyz.cjs` 不收',
    ].join('\n');
    const paths = l2.suitePathsFromSelfTest(md);
    assert.ok(paths.indexOf('regression/local/plan-gate.cjs') >= 0);
    assert.ok(paths.indexOf('regression/local/dep-graph.cjs') >= 0);
    assert.strictEqual(paths.filter(function (p) { return p === 'regression/local/plan-gate.cjs'; }).length, 1);
    assert.strictEqual(paths.some(function (p) { return p.indexOf('not-exist-xyz') >= 0; }), false);
    assert.deepStrictEqual(l2.suitePathsFromSelfTest(''), []);
});

// —— 已开刀套件判决 ——
test('verdictOpenedSuite 半截无后续报红、有后续放行', function () {
    const noSucc = l2.verdictOpenedSuite('状态：半截\n尾巴待补', '');
    assert.strictEqual(noSucc.ok, false);
    assert.strictEqual(noSucc.reason, '半截方案须点名后续实施方案路径');
    const withSucc = l2.verdictOpenedSuite('状态：半截\n后续见 `docs/鲁班锁-下一刀-实施方案.md`', '');
    assert.strictEqual(withSucc.ok, true);
    assert.strictEqual(withSucc.half, true);
});

test('verdictOpenedSuite 未开刀直接放行不下强度判', function () {
    const r = l2.verdictOpenedSuite('状态：未开刀', '');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.opened, false);
    assert.strictEqual(r.reason, '未开刀');
});

test('verdictOpenedSuite 已开刀按 strongForbid 门槛判红', function () {
    const weakBody = "pass('L2 弱断言', /cutWantOnlyPush/.test(src));";
    const r = l2.verdictOpenedSuite(OPENED_MD, weakBody);
    assert.strictEqual(r.ok, false);
    assert.ok(r.reason.indexOf('strongForbid<2') >= 0);
});

test('verdictOpenedSuite 需真反锁时纯标识符反锁不算数', function () {
    const idBody = [
        "pass('L2 甲', !/forceRepush/.test(src));",
        "pass('L2 乙', !/cutWantOnly/.test(src));",
    ].join('\n');
    const r = l2.verdictOpenedSuite(OPENED_MD, idBody, { requireRealForbid: true });
    assert.strictEqual(r.ok, false);
    assert.ok(r.reason.indexOf('realStrongForbid<2') >= 0);
    const ok = l2.verdictOpenedSuite(OPENED_MD, idBody, { requireRealForbid: false });
    assert.strictEqual(ok.ok, true);
});

test('verdictOpenedSuite 真反锁够数放行、弱断言过多判不平衡', function () {
    const strong = [
        "pass('L2 真甲', !/localStorage\\.setItem/.test(src));",
        "pass('L2 真乙', !/global\\.Foo\\s*=/.test(src));",
    ].join('\n');
    const r = l2.verdictOpenedSuite(OPENED_MD, strong);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.reason, 'L2 够强');

    const weakFive = new Array(5).fill("pass('L2 弱', /cutWantOnlyPush/.test(src));").join('\n');
    const unbalanced = l2.verdictOpenedSuite(OPENED_MD, strong + '\n' + weakFive, { requireRealForbid: false, minStrong: 2 });
    assert.strictEqual(unbalanced.ok, false);
    assert.ok(unbalanced.reason.indexOf('弱 L2') >= 0);
});
