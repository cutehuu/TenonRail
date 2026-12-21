'use strict';
/* 纯函数单测：scripts/lib/tenonrail-plan-review-diff.cjs（方案审核对照 diff 块的唯一解析面，§4.2-694）
   跑法：node --test regression/unit/plan-review-diff.test.cjs
   锁的是「哪些块要核 / 块头怎么读 / 行数怎么算 / 补丁怎么归一」四类判据；
   replayBlockToHead 的真打（git apply）由 plan-gate / preflight 实测兜住，这里只锁失败分支。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const rd = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-review-diff.cjs'));

// —— 版本门槛：2026-10-21h 起闸面件（scripts/regression）与 docs 件才进取数面 ——
test('needsGatePrefix 2026-10-21 字母 h 为界，旧稿不追溯', function () {
    assert.strictEqual(rd.needsGatePrefix('2026-10-21g'), false);
    assert.strictEqual(rd.needsGatePrefix('2026-10-21h'), true);
    assert.strictEqual(rd.needsGatePrefix('2026-10-21i'), true);
    assert.strictEqual(rd.needsGatePrefix('2026-10-21'), false);
    assert.strictEqual(rd.needsGatePrefix('2026-10-22'), true);
    assert.strictEqual(rd.needsGatePrefix('2026-10-20z'), false);
    assert.strictEqual(rd.needsGatePrefix(''), false);
    assert.strictEqual(rd.needsHunkLine('2026-10-21h'), true);
});

test('diffPrefixes 旧稿只收产品四前缀、新稿放开到闸面与 docs', function () {
    const old = rd.diffPrefixes('2026-10-20a');
    /* 产品面含 content/api/includes/mobile/download/share/legal/pay；不钉死字面量，只锁契约。 */
    assert.ok(/content/.test(old.product) && /api/.test(old.product) && /includes/.test(old.product) && /mobile/.test(old.product));
    assert.strictEqual(old.gate, 'scripts|regression');
    assert.strictEqual(old.doc, 'docs');
    assert.strictEqual(old.all, old.product);            /* 旧稿只收产品前缀 */
    assert.ok(!/scripts|regression|docs/.test(old.all)); /* 不含闸面与 docs */
    assert.strictEqual(old.wide, false);

    const fresh = rd.diffPrefixes('2026-10-22');
    assert.strictEqual(fresh.all, fresh.product + '|scripts|regression|docs');
    assert.strictEqual(fresh.wide, true);
});

test('pathHitRe 只认带行号的代码后缀，.md 不带行号锚', function () {
    const hit = function (ver, s) { return rd.pathHitRe(ver).test(s); };
    assert.strictEqual(hit('2026-10-20a', 'content/js/a.js:12'), true);
    assert.strictEqual(hit('2026-10-20a', 'api/x.php:3'), true);
    assert.strictEqual(hit('2026-10-20a', 'includes/y.cjs:7'), true);
    assert.strictEqual(hit('2026-10-20a', 'docs/z.md:3'), false);
    assert.strictEqual(hit('2026-10-20a', 'content/js/a.js'), false);
    assert.strictEqual(hit('2026-10-20a', 'content/js/a.md:9'), false);
    assert.strictEqual(hit('2026-10-22', 'docs/z.md:3'), false);
    assert.strictEqual(hit('2026-10-22', 'docs/z.cjs:3'), true);
    assert.strictEqual(hit('2026-10-22', 'scripts/lib/tenonrail-plan-l2.cjs:9'), true);
});

test('rowPathRe 抓裸路径不吞行号，docs 只认代码后缀', function () {
    const m = '| `content/js/a.js` | x |'.match(rd.rowPathRe('2026-10-20a'));
    assert.ok(m);
    assert.strictEqual(m[1], 'content/js/a.js');
    assert.strictEqual(rd.rowPathRe('2026-10-20a').test('docs/plan-a.md'), false);
    assert.strictEqual(rd.rowPathRe('2026-10-22').test('docs/plan-a.cjs'), true);
    assert.strictEqual(rd.rowPathRe('2026-10-22').test('docs/plan-a.md'), false);
    assert.strictEqual(rd.rowPathRe('2026-10-22').test('docs/鲁班锁-方案.md'), false);
});

test('anchorCiteRe 任意字母后缀都带行号才算锚（中文名不算，\\w 不覆盖）', function () {
    const re = rd.anchorCiteRe();
    assert.strictEqual(re.test('见 docs/plan-a.md:12'), true);
    assert.strictEqual(re.test('content/js/a.js:1'), true);
    assert.strictEqual(re.test('docs/plan-a.md'), false);
    assert.strictEqual(re.test('docs/鲁班锁-方案.md:12'), false);
    assert.strictEqual(re.test(undefined), false);
});

test('isProductPath / isDocPath / isAllPath 三口径', function () {
    assert.strictEqual(rd.isProductPath('content/js/a.js'), true);
    assert.strictEqual(rd.isProductPath('mobile/x.java'), true);
    assert.strictEqual(rd.isProductPath('scripts/lib/a.cjs'), false);
    assert.strictEqual(rd.isProductPath(''), false);
    assert.strictEqual(rd.isDocPath('docs/a.md'), true);
    assert.strictEqual(rd.isDocPath('content/docs/a.md'), false);
    assert.strictEqual(rd.isAllPath('docs/a.md', '2026-10-22'), true);
    assert.strictEqual(rd.isAllPath('docs/a.md', '2026-10-20a'), false);
    assert.strictEqual(rd.isAllPath('scripts/x.cjs', '2026-10-22'), true);
    assert.strictEqual(rd.isAllPath('other/x.cjs', '2026-10-22'), false);
});

test('toLf 归一行尾，null 当空串', function () {
    assert.strictEqual(rd.toLf('a\r\nb\rc\nd'), 'a\nb\nc\nd');
    assert.strictEqual(rd.toLf(null), '');
    assert.strictEqual(rd.toLf(undefined), '');
});

// —— 块抽取：只认 ```diff，锚取块前 8 行内最近一条 路径:行号 ——
test('parseReviewBlocks 取块行号、正文与块前锚', function () {
    const md = [
        '说明',
        '见 content/js/a.js:12',
        '```diff',
        '--- a/content/js/a.js',
        '+++ b/content/js/a.js',
        '@@ -1,1 +1,1 @@',
        '-x',
        '+y',
        '```',
        '尾部',
    ].join('\n');
    const blocks = rd.parseReviewBlocks(md);
    assert.strictEqual(blocks.length, 1);
    assert.strictEqual(blocks[0].startLine, 3);
    assert.strictEqual(blocks[0].endLine, 9);
    assert.strictEqual(blocks[0].anchorLine, '见 content/js/a.js:12');
    assert.strictEqual(blocks[0].text, [
        '--- a/content/js/a.js',
        '+++ b/content/js/a.js',
        '@@ -1,1 +1,1 @@',
        '-x',
        '+y',
        '',
    ].join('\n'));
});

test('parseReviewBlocks 跳过非 diff 围栏、无锚为空串、未闭合取到文末', function () {
    const md = [
        '```js',
        'var a = 1;',
        '```',
        '```diff',
        '--- a/content/js/b.js',
        '+++ b/content/js/b.js',
        '@@ -1,1 +1,1 @@',
        '-p',
        '+q',
    ].join('\n');
    const blocks = rd.parseReviewBlocks(md);
    assert.strictEqual(blocks.length, 1);
    assert.strictEqual(blocks[0].anchorLine, '');
    assert.ok(blocks[0].text.indexOf('--- a/content/js/b.js') === 0);
    assert.strictEqual(blocks[0].endLine, 9 + 1);
});

test('parseReviewBlocks 块前 8 行外的锚不算', function () {
    const lines = [];
    lines.push('content/js/a.js:1');
    for (let i = 0; i < 9; i += 1) lines.push('填充' + i);
    lines.push('```diff', '--- a/content/js/a.js', '+++ b/content/js/a.js', '@@ -1,1 +1,1 @@', '-a', '+b', '```');
    const blocks = rd.parseReviewBlocks(lines.join('\n'));
    assert.strictEqual(blocks.length, 1);
    assert.strictEqual(blocks[0].anchorLine, '');
});

// —— 拆 hunk / 数行 ——
test('splitHunks 无 @@ 返回空、多块按头切且去尾空行', function () {
    assert.deepStrictEqual(rd.splitHunks('--- a/x\n+++ b/x\n+x\n'), []);
    const body = [
        '--- a/x',
        '+++ b/x',
        '@@ -1,2 +1,2 @@',
        ' a',
        '-b',
        '+c',
        '@@ -10,1 +10,1 @@',
        '-d',
        '+e',
    ].join('\n');
    const hunks = rd.splitHunks(body);
    assert.strictEqual(hunks.length, 2);
    assert.strictEqual(hunks[0].index, 1);
    assert.strictEqual(hunks[0].header, '@@ -1,2 +1,2 @@');
    assert.deepStrictEqual(hunks[0].body, [' a', '-b', '+c']);
    assert.strictEqual(hunks[1].index, 2);
    assert.deepStrictEqual(hunks[1].body, ['-d', '+e']);
});

test('splitHunks 剥掉「No newline」标记行', function () {
    const body = ['@@ -1,1 +1,1 @@', '-a', '\\ No newline at end of file', '+b'].join('\n');
    const hunks = rd.splitHunks(body);
    assert.strictEqual(hunks.length, 1);
    assert.deepStrictEqual(hunks[0].body, ['-a', '+b']);
});

test('countHunk 只数 +/−/空格，@@ 头不进任何一栏', function () {
    assert.deepStrictEqual(rd.countHunk([' a', '-b', '+c', '@@ -1 +1 @@', '']), { adds: 1, dels: 1, ctx: 2 });
    assert.deepStrictEqual(rd.countHunk([]), { adds: 0, dels: 0, ctx: 0 });
});

// —— 块头解析 ——
test('blockHeader unified：文件两写、行数核平、计数汇总', function () {
    const h = rd.blockHeader([
        '--- a/content/js/a.js',
        '+++ b/content/js/a.js',
        '@@ -1,2 +1,2 @@',
        ' a',
        '-x',
        '+y',
    ].join('\n'));
    assert.strictEqual(h.kind, 'unified');
    assert.strictEqual(h.file, 'content/js/a.js');
    assert.strictEqual(h.from, 'content/js/a.js');
    assert.strictEqual(h.isNew, false);
    assert.strictEqual(h.hasAt, true);
    assert.deepStrictEqual([h.adds, h.dels, h.ctx, h.hunkN], [1, 1, 1, 1]);
    assert.deepStrictEqual(h.badHunks, []);
    assert.strictEqual(h.countsOk, true);
});

test('blockHeader 新建文件：/dev/null 起头、0 起数', function () {
    const h = rd.blockHeader([
        '--- /dev/null',
        '+++ b/content/js/new.js',
        '@@ -0,0 +1,2 @@',
        '+a',
        '+b',
    ].join('\n'));
    assert.strictEqual(h.isNew, true);
    assert.strictEqual(h.from, '/dev/null');
    assert.strictEqual(h.file, 'content/js/new.js');
    assert.strictEqual(h.countsOk, true);
});

test('blockHeader 行数对不上逐块报明细', function () {
    const h = rd.blockHeader([
        '--- a/content/js/a.js',
        '+++ b/content/js/a.js',
        '@@ -1,5 +1,5 @@',
        ' a',
        '-x',
        '+y',
    ].join('\n'));
    assert.strictEqual(h.countsOk, false);
    assert.strictEqual(h.badHunks.length, 1);
    assert.strictEqual(h.countDetail, '第1hunk 声明5/5 实拆2/2');
});

test('blockHeader mined 与 bare 两形态都判不可机械打入', function () {
    const mined = rd.blockHeader('--- a/content/js/a.js\n+++ b/content/js/a.js\n-x\n+y\n');
    assert.strictEqual(mined.kind, 'mined');
    assert.strictEqual(mined.hasAt, false);
    assert.strictEqual(mined.countsOk, true);
    assert.strictEqual(mined.file, 'content/js/a.js');

    const bare = rd.blockHeader('随手摘录\n+a\n');
    assert.strictEqual(bare.kind, 'bare');
    assert.strictEqual(bare.file, '');
    assert.strictEqual(bare.hasAt, false);
});

test('stripAb 只剥 a/ b/ 两前缀', function () {
    assert.strictEqual(rd.stripAb('a/content/x.js'), 'content/x.js');
    assert.strictEqual(rd.stripAb('b/content/x.js'), 'content/x.js');
    assert.strictEqual(rd.stripAb('content/x.js'), 'content/x.js');
    assert.strictEqual(rd.stripAb('/dev/null'), '/dev/null');
    assert.strictEqual(rd.stripAb(''), '');
});

// —— 增删行摘要 ——
test('addedLines/removedLines 跳过标题与空行，keptLines 只取空格行', function () {
    const text = ['--- a/x', '+++ b/x', '+a', '+', '+   ', '-b', '-', ' c', ''].join('\n');
    assert.deepStrictEqual(rd.addedLines(text), ['a']);
    assert.deepStrictEqual(rd.removedLines(text), ['b']);
    assert.deepStrictEqual(rd.keptLines(text), ['c']);
});

// —— 补丁归一：裸路径补 a/ b/、空行改空格、末尾单换行 ——
test('normalizePatchText 补前缀、保 /dev/null、末尾只留一个换行', function () {
    const out = rd.normalizePatchText('--- content/x.js\n+++ content/x.js\n@@ -1 +1 @@\n-a\n\n+b\n\n');
    assert.strictEqual(out, '--- a/content/x.js\n+++ b/content/x.js\n@@ -1 +1 @@\n-a\n \n+b\n');
    const keep = rd.normalizePatchText('--- /dev/null\n+++ b/x.js\n+a\n');
    assert.strictEqual(keep, '--- /dev/null\n+++ b/x.js\n+a\n');
    const already = rd.normalizePatchText('--- a/x.js\n+++ b/x.js\n+a\n');
    assert.strictEqual(already, '--- a/x.js\n+++ b/x.js\n+a\n');
});

test('patchForBlock 已有 +++ 头原样归一，裸摘录补最小头', function () {
    const withHeader = rd.patchForBlock({ text: '--- a/content/q.js\n+++ b/content/q.js\n@@ -1,1 +1,1 @@\n-x\n+y\n' }, 'content/q.js');
    assert.strictEqual(withHeader, '--- a/content/q.js\n+++ b/content/q.js\n@@ -1,1 +1,1 @@\n-x\n+y\n');
    const bare = rd.patchForBlock('+x', 'content/q.js');
    assert.strictEqual(bare, '--- a/content/q.js\n+++ b/content/q.js\n@@ -1,1 +1,1 @@\n-\n+x\n');
});

// —— 开刀父取法 ——
test('planRef 认钉死的开刀父，未钉回落 HEAD', function () {
    assert.strictEqual(rd.planRef('开刀父提交 = HEAD：`abc1234`'), 'abc1234');
    assert.strictEqual(rd.planRef('开刀父提交 = HEAD: `deadbeef`'), 'deadbeef');
    assert.strictEqual(rd.planRef('开刀父提交（写作态）`0a1b2c3d`'), '0a1b2c3d');
    assert.strictEqual(rd.planRef('开刀父提交 = HEAD：`ZZZ`'), 'HEAD');
    assert.strictEqual(rd.planRef(''), 'HEAD');
    assert.strictEqual(rd.planRef(null), 'HEAD');
});

// —— 取原文：仓外目录 git show 必失败，靠盘上文件分空串/缺席 ——
test('headBlob 仓外根目录无提交：盘上存在与缺失都不构成历史凭据', function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-rd-'));
    try {
        const rel = 'content/js/a.js';
        const abs = path.join(dir, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, 'x\n');
        assert.strictEqual(rd.headBlob(rel, dir, 'HEAD'), null);
        assert.strictEqual(rd.headBlob(rel, dir, '0'.repeat(40)), null);
        assert.strictEqual(rd.workTree(rel, dir), 'x\n');
        assert.strictEqual(rd.headBlob('content/js/missing.js', dir, 'HEAD'), null);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('workTree 读盘并归一行尾，缺席为空串', function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-rd-'));
    try {
        fs.writeFileSync(path.join(dir, 'a.js'), 'x\r\ny\n');
        assert.strictEqual(rd.workTree('a.js', dir), 'x\ny\n');
        assert.strictEqual(rd.workTree('nope.js', dir), '');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

// —— 重放失败分支（真打由 plan-gate/preflight 实测） ——
test('replayBlockToHead 非 unified 与开刀父缺件两分支', function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-rd-'));
    try {
        const notUnified = rd.replayBlockToHead('--- a/content/js/a.js\n+++ b/content/js/a.js\n-x\n+y\n', dir, 'HEAD');
        assert.strictEqual(notUnified.ok, false);
        assert.strictEqual(notUnified.why, '非 unified 块，不可机械打入');

        const missing = rd.replayBlockToHead([
            '--- a/content/js/gone.js',
            '+++ b/content/js/gone.js',
            '@@ -1,1 +1,1 @@',
            '-x',
            '+y',
        ].join('\n'), dir, 'HEAD');
        assert.strictEqual(missing.ok, false);
        assert.strictEqual(missing.why, '开刀父 HEAD 缺此文件或提交不可读 content/js/gone.js');
        assert.strictEqual(fs.existsSync(path.join(dir, '.tmp-review-replay')), false);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

// —— 整块核验：行锚 / unified / 取数面 / 行数 / docs 豁免 ——
test('checkReviewBlocks 无 @@ 且无锚报「无行锚」', function () {
    const fails = rd.checkReviewBlocks([{ text: '--- a/content/js/a.js\n+++ b/content/js/a.js\n-x\n+y\n', anchorLine: '' }], { needLine: true, ver: '2026-10-22' });
    assert.strictEqual(fails.length, 1);
    assert.ok(fails[0].indexOf('无行锚') >= 0);
    assert.ok(fails[0].indexOf('块内无 @@') >= 0);
});

test('checkReviewBlocks 裸 @@ 不算行锚，不得说成块内无 @@', function () {
    const fails = rd.checkReviewBlocks([{ text: '--- a/content/js/a.js\n+++ b/content/js/a.js\n@@\n-x\n+y\n', anchorLine: '' }], { needLine: true, ver: '2026-10-22' });
    // 防：!/fails.length/ —— 本用例三条 assert 须留在本回调内，不得再挪到文件尾
    assert.strictEqual(fails.length, 1);
    assert.ok(fails[0].indexOf('裸 @@ 不算') >= 0);
    assert.ok(fails[0].indexOf('块内无 @@') < 0);
});

test('checkReviewBlocks 两支都成立且与 exact 侧同一枚判据、核心措辞同形', function () {
    const rdSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-review-diff.cjs'), 'utf8');
    const exSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-exact.cjs'), 'utf8');
    const CORE = '无行锚：裸 @@ 不算，须 @@ -起始,行数 +起始,行数 @@（规范 §4.2-694）';
    assert.ok(rdSrc.indexOf(CORE) >= 0);
    assert.ok(exSrc.indexOf(CORE) >= 0);
    assert.ok(rdSrc.indexOf('块内无 @@ 且块前 8 行无 路径:行号') >= 0);
    assert.strictEqual(typeof rd.hasBareAt, 'function');
});

test('!/ 裸 @@ 判据不许各写一份；无行锚红语不许退成单支（防恒真）', function () {
    const rdSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-review-diff.cjs'), 'utf8');
    const exSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-plan-exact.cjs'), 'utf8');
    assert.strictEqual(rd.hasBareAt('@@\n-x\n+y\n'), true);
    assert.strictEqual(rd.hasBareAt('@@ -1,2 +1,2 @@\n-x\n+y\n'), false);
    assert.strictEqual(rd.hasBareAt('-x\n+y\n'), false);
    assert.strictEqual(rd.hasBareAt(''), false);
    assert.ok(exSrc.indexOf('reviewDiff.hasBareAt(b.text)') >= 0);
    assert.ok(exSrc.indexOf('/^@@(?!') < 0);
    assert.ok(!/fails\.push\('第 ' \+ n \+ ' 个 diff 块无行锚：块内无 @@/.test(rdSrc));
});

test('checkReviewBlocks needLine 下 mined 块报非 unified', function () {
    const fails = rd.checkReviewBlocks([{ text: '--- a/content/js/a.js\n+++ b/content/js/a.js\n-x\n+y\n', anchorLine: 'content/js/a.js:3' }], { needLine: true, ver: '2026-10-22' });
    assert.strictEqual(fails.length, 1);
    assert.ok(fails[0].indexOf('不是 unified') >= 0);
});

test('checkReviewBlocks 取数面外的文件直接跳过', function () {
    const block = { text: '--- a/other/x.js\n+++ b/other/x.js\n@@ -1,1 +1,1 @@\n-x\n+y\n' };
    assert.deepStrictEqual(rd.checkReviewBlocks([block], { needLine: true, ver: '2026-10-22' }), []);
    const docsBlock = { text: '--- a/docs/x.md\n+++ b/docs/x.md\n@@ -1,1 +1,1 @@\n-x\n+y\n' };
    assert.deepStrictEqual(rd.checkReviewBlocks([docsBlock], { ver: '2026-10-20a' }), []);
    assert.deepStrictEqual(rd.checkReviewBlocks([docsBlock], { ver: '2026-10-22', docsCarveOut: true }), []);
});

test('checkReviewBlocks 行数不符报明细、对得上零红', function () {
    const bad = { text: '--- a/content/js/a.js\n+++ b/content/js/a.js\n@@ -1,5 +1,5 @@\n a\n-x\n+y\n' };
    const fails = rd.checkReviewBlocks([bad], { ver: '2026-10-22' });
    assert.strictEqual(fails.length, 1);
    assert.ok(fails[0].indexOf('行数与实际不符') >= 0);
    assert.ok(fails[0].indexOf('第1hunk 声明5/5 实拆2/2') >= 0);

    const good = { text: '--- a/content/js/a.js\n+++ b/content/js/a.js\n@@ -1,2 +1,2 @@\n a\n-x\n+y\n' };
    assert.deepStrictEqual(rd.checkReviewBlocks([good], { ver: '2026-10-22' }), []);
});

test('库可被 require 且导出解析面（不触发 git/写盘）', function () {
    assert.strictEqual(typeof rd.parseReviewBlocks, 'function');
    assert.strictEqual(typeof rd.blockHeader, 'function');
    assert.strictEqual(rd.needsHunkLine, rd.needsGatePrefix);
});
