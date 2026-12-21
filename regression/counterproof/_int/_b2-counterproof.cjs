#!/usr/bin/env node
'use strict';
/**
 * B2 补丁注解机制 · 六例反证（施工工具，不参与 clean）
 *
 *   node docs/wip/_int/_b2-counterproof.cjs
 *
 * 每例只改一处、跑一次 dep-graph、期望它按预期红或按预期绿，然后立刻复原。
 * 末尾对四个被改过的件做 md5 比对——复原不彻底就当场红（反证脚本留下坏件比不跑更坏）。
 *
 * 判据来自 _drafts/B2注解格式与edges-full共存设计-2026-11-08.md §8。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CHAZUO = path.join(ROOT, 'content', 'js', 'tenonrailChazuoAssetBase.js');
const SOCIAL = path.join(ROOT, 'content', 'js', 'tenonrailSocialCore.js');
const BUILTIN = path.join(ROOT, 'regression', 'domains', 'builtin-globals.json');

const ANNO_AUDIO = '        // @patch-global: Audio — 包内建构造器，把 / 开头的资源路径改写到本地或 OSS；必须同名覆盖才对全仓生效\n';
const SOCIAL_PATCH_ENTRY = ',\n        "content/js/tenonrailSocialCore.js"';

/** 按行前缀删注解，不依赖抄写的正文（正文里的破折号/标点只要差一个字节就 indexOf 不到）。 */
function dropAnnoLine(src, sym) {
    const re = new RegExp('[ \\t]*// @patch-global: ' + sym + '[^\\r\\n]*\\r?\\n');
    if (!re.test(src)) throw new Error('找不到 ' + sym + ' 的注解行');
    return src.replace(re, '');
}

const TOUCHED = [CHAZUO, SOCIAL, BUILTIN];
const backup = {};
const md5 = function (p) { return crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex'); };

TOUCHED.forEach(function (p) { backup[p] = { text: fs.readFileSync(p, 'utf8'), hash: md5(p) }; });

function restoreAll() {
    TOUCHED.forEach(function (p) { fs.writeFileSync(p, backup[p].text); });
}

function put(abs, text) {
    if (text === backup[abs].text) throw new Error('这一例没改动任何内容：' + path.basename(abs));
    fs.writeFileSync(abs, text);
}

function runGraph() {
    try {
        const out = cp.execFileSync(process.execPath, ['scripts/tenonrail-dep-graph.cjs', '--json'], {
            cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']
        });
        return { code: 0, out: out, err: '' };
    } catch (e) {
        return { code: e.status || 1, out: e.stdout ? String(e.stdout) : '', err: e.stderr ? String(e.stderr) : '' };
    }
}

let bad = 0;
function check(name, cond, detail) {
    if (cond) {
        console.log('  [OK] ' + name);
    } else {
        bad += 1;
        console.log('  [FAIL] ' + name + (detail ? ' — ' + detail : ''));
    }
}

const CASES = [
    {
        name: '例1 删注解保条目 ⇒ 硬红（G2 僵尸条目），exit=2 且点名「僵尸条目」',
        apply: function () {
            put(SOCIAL, dropAnnoLine(backup[SOCIAL].text, 'fetch'));
        },
        assert: function (r) {
            check('  例1 exit=2', r.code === 2, 'exit=' + r.code);
            check('  例1 点名僵尸条目', /僵尸条目/.test(r.err), r.err.split('\n').slice(0, 3).join(' | '));
        }
    },
    {
        name: '例2 删条目保注解 ⇒ 硬红（G2 缺条目）',
        apply: function () {
            const src = backup[BUILTIN].text;
            if (src.indexOf(SOCIAL_PATCH_ENTRY) < 0) throw new Error('找不到白名单里 social 那一项');
            put(BUILTIN, src.replace(SOCIAL_PATCH_ENTRY, ''));
        },
        assert: function (r) {
            check('  例2 exit=2', r.code === 2, 'exit=' + r.code);
            check('  例2 点名缺条目', /缺条目/.test(r.err), r.err.split('\n').slice(0, 3).join(' | '));
        }
    },
    {
        name: '例3 给非内建名加注解 ⇒ 硬红（G1：注解只对内建名生效）',
        apply: function () {
            const src = backup[SOCIAL].text;
            const target = '        global.__tenonrailFetchPatched = true;';
            if (src.indexOf(target) < 0) throw new Error('找不到 __tenonrailFetchPatched 写点');
            put(SOCIAL, src.replace(target,
                '        // @patch-global: __tenonrailFetchPatched — 试试能不能用它洗掉一条跨域边\n' + target));
        },
        assert: function (r) {
            check('  例3 exit=2', r.code === 2, 'exit=' + r.code);
            check('  例3 点名不在白名单', /不在内建名白名单/.test(r.err), r.err.split('\n').slice(0, 3).join(' | '));
        }
    },
    {
        name: '例4 注解符号与写点错位（Audio 行上写 fetch）⇒ 硬红',
        apply: function () {
            const src = backup[CHAZUO].text;
            if (src.indexOf(ANNO_AUDIO) < 0) throw new Error('找不到 Audio 注解原文');
            put(CHAZUO, src.replace(ANNO_AUDIO,
                '        // @patch-global: fetch — 注解写错符号，复现错位豁免\n'));
        },
        assert: function (r) {
            check('  例4 exit=2', r.code === 2, 'exit=' + r.code);
            check('  例4 点名符号不匹配', /实际覆盖的是 Audio/.test(r.err), r.err.split('\n').slice(0, 3).join(' | '));
        }
    },
    {
        name: '例5 两条注解抢同一目标行 ⇒ 硬红（归属说不清就是说不清）',
        apply: function () {
            const src = backup[CHAZUO].text;
            if (src.indexOf(ANNO_AUDIO) < 0) throw new Error('找不到 Audio 注解原文');
            put(CHAZUO, src.replace(ANNO_AUDIO,
                '        // @patch-global: Audio — 上面这条与下面那条抢同一行\n' + ANNO_AUDIO));
        },
        assert: function (r) {
            check('  例5 exit=2', r.code === 2, 'exit=' + r.code);
            check('  例5 点名抢同一目标行', /抢同一目标行/.test(r.err), r.err.split('\n').slice(0, 3).join(' | '));
        }
    },
    {
        name: '例6 注解与条目一起删 ⇒ 绿；patchEdges 33→17（social 独占 16 条）、cross 不动',
        apply: function () {
            const social = backup[SOCIAL].text;
            const builtin = backup[BUILTIN].text;
            put(SOCIAL, dropAnnoLine(social, 'fetch'));
            put(BUILTIN, builtin.replace(SOCIAL_PATCH_ENTRY, ''));
        },
        assert: function (r) {
            check('  例6 exit=0', r.code === 0, 'exit=' + r.code + ' ' + r.err.slice(0, 120));
            if (r.code !== 0) return;
            const s = JSON.parse(r.out);
            check('  例6 patchEdges 33→17（social 独占 16 条）', s.patchEdges === 17, 'patchEdges=' + s.patchEdges);
            check('  例6 cross 不动（1430）', s.crossDomainEdges === 1430, 'cross=' + s.crossDomainEdges);
            check('  例6 edges 不动（2001，patch 边不占 edges）', s.edges === 2001, 'edges=' + s.edges);
            check('  例6 multiWriter 不动（32）', s.multiWriterSymbols === 32, 'multiWriter=' + s.multiWriterSymbols);
        }
    }
];

console.log('[B2 反证] 共 ' + CASES.length + ' 例，每例改一处 → 跑一次 → 立刻复原');
CASES.forEach(function (c, i) {
    console.log('\n' + (i + 1) + ') ' + c.name);
    try {
        c.apply();
        c.assert(runGraph());
    } catch (e) {
        bad += 1;
        console.log('  [FAIL] 用例抛出：' + e.message);
    } finally {
        restoreAll();
    }
});

// 复原兜底：跑完必须与用例前逐字节一致
console.log('\n[复原校验]');
TOUCHED.forEach(function (p) {
    const now = md5(p);
    check('  ' + path.relative(ROOT, p).replace(/\\/g, '/') + ' 已复原（md5 一致）', now === backup[p].hash,
        backup[p].hash + ' → ' + now);
});

// 末例复原后必须回到 33（否则说明 finally 或复原逻辑有洞）
const final = runGraph();
if (final.code === 0) {
    const s = JSON.parse(final.out);
    check('  复原后 patchEdges 回到 33', s.patchEdges === 33, 'patchEdges=' + s.patchEdges);
    check('  复原后六格回原值（577/673/2001/1430/241/32）',
        s.files === 577 && s.symbolsWithWrites === 673 && s.edges === 2001
        && s.crossDomainEdges === 1430 && s.maxScc === 241 && s.multiWriterSymbols === 32,
        JSON.stringify({
            files: s.files, symbols: s.symbolsWithWrites, edges: s.edges,
            cross: s.crossDomainEdges, maxScc: s.maxScc, multi: s.multiWriterSymbols
        }));
} else {
    bad += 1;
    console.log('  [FAIL] 复原后 dep-graph 仍红：' + final.err.split('\n')[0]);
}

console.log('\n[B2 反证] ' + (bad === 0 ? '全部按预期（' + (CASES.length * 2) + '+ 项）' : '失配 ' + bad + ' 项'));
process.exitCode = bad === 0 ? 0 : 1;
