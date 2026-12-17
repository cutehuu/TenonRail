'use strict';
/**
 * 债封域套件（第 6 件第一批）：正锁=三形计数与热点数字延时只减不增；禁形=抬基线/放开裸空/改装载面。
 * 防：!/catch (e) {}/
 * 防：!/catch {}/
 * 防：!/regression/run.cjs:422/
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
    const abs = path.join(root, rel);
    return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
    const root = repoRoot();
    const lines = [];
    let ok = true;
    function pass(name, cond, detail) {
        if (cond) lines.push('[OK] ' + name + (detail ? '（' + detail + '）' : ''));
        else { ok = false; lines.push('[FAIL] ' + name + (detail ? '（' + detail + '）' : '')); }
    }
    const board = require('../../scripts/tenonrail-debt-board.cjs');
    const lock = require('../locks/debt-freeze.cjs');
    const lockSrc = readRel(root, 'regression/locks/debt-freeze.cjs');
    const boardSrc = readRel(root, 'scripts/tenonrail-debt-board.cjs');

    pass('L2 计数面导出齐（catches/hotNumericTimeouts/isHotNonPlay/numericDelays）',
        typeof board.catches === 'function' && typeof board.hotNumericTimeouts === 'function'
        && typeof board.isHotNonPlay === 'function' && typeof board.numericDelays === 'function');
    pass('L2 三形计数现算非空（ignore/emptyFn/emptyBare 702/7/17 口径）',
        (function () {
            const c = board.catches(board.jsFiles(root)).all;
            return c.ignore > 0 && c.emptyFn > 0 && c.emptyBare > 0;
        })());
    const r = await lock.run();
    pass('L2 债封锁现跑为绿', !!r.ok, (r.lines || []).filter(function (l) { return /\[FAIL\]/.test(l); }).join(' ').slice(0, 120));
    pass('L2 基线不许抬（锁里三个 catch 基线写死）',
        !/catchIgnore:\s*(?:7[1-9]\d|[89]\d\d|\d{4,})/.test(lockSrc)
        && !/catchEmptyFn:\s*(?:9|\d{2,})/.test(lockSrc)
        && !/catchEmptyBare:\s*(?:1[89]|[2-9]\d|\d{3,})/.test(lockSrc));
    pass('L2 空 catch 三形只为计数、不写产品（锁不写 content 文件）',
        !/writeFileSync/.test(lockSrc));
    pass('L2 装载面只走自动装载（loadLockSuites 读 locks/ 目录），不改 run.cjs:422',
        !/MODES\.local/.test(lockSrc) && !/loadLockSuites/.test(lockSrc)
        && /loadLockSuites/.test(readRel(root, 'regression/run.cjs')));
    pass('L2 数字延时解析走 splitTopLevel（嵌套逗号安全）',
        typeof board.numericDelays === 'function' && /splitTopLevel/.test(boardSrc));
    pass('L2 债封只存在于 regression/locks/debt-freeze.cjs 一把',
        fs.existsSync(path.join(root, 'regression/locks/debt-freeze.cjs')));
    pass('L2 债榜渲染面不动（榜仍只印两形）',
        /合计 ignore /.test(boardSrc) && /空 function /.test(boardSrc));
    return { ok: ok, lines: lines };
}

module.exports = { name: 'local/debt-freeze', run: run };
