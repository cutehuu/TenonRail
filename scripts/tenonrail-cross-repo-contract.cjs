'use strict';
/**
 * 跨仓契约检查（只读）：鲁班锁 × 乙项目两个仓（具体位置从项目登记读，不写死在代码里）。
 * 退出码：0=契约一致 / 1=有违规（漂移） / 2=契约或仓库不可读。
 * 用法：--check（默认）| --emit（出当前共享表扫描，供改契约）| --json
 */
const fs = require('fs');
const path = require('path');
const lib = require('./lib/cross-repo-contract.cjs');

function arg(name, def) {
    const hit = process.argv.find((a) => a === '--' + name || a.startsWith('--' + name + '='));
    if (!hit) return def;
    if (hit.indexOf('=') >= 0) return hit.slice(hit.indexOf('=') + 1);
    const i = process.argv.indexOf(hit);
    const next = process.argv[i + 1];
    return next && !next.startsWith('--') ? next : true;
}

function readContract(abs) {
    const raw = fs.readFileSync(abs, 'utf8');
    return JSON.parse(raw);
}

function main() {
    const root = String(arg('root', lib.DEFAULT_ROOT));
    const teaRoot = String(arg('tea-root', lib.DEFAULT_TEA_ROOT));
    const contractAbs = path.resolve(root, String(arg('contract', lib.DEFAULT_CONTRACT)));
    const asJson = !!arg('json', false);
    const emit = !!arg('emit', false);

    if (!fs.existsSync(teaRoot)) {
        console.error('[跨仓契约] 乙项目仓不存在：' + teaRoot);
        process.exit(2);
    }
    if (!fs.existsSync(contractAbs) && !emit) {
        console.error('[跨仓契约] 契约文件不存在：' + contractAbs);
        process.exit(2);
    }

    const tenonrail = lib.scanRepo(root, lib.TENONRAIL_SCOPE);
    const cz = lib.scanRepo(teaRoot, lib.TEA_SCOPE);
    const shared = lib.sharedTables(tenonrail, cz);

    if (emit) {
        const rows = shared.map((name) => {
            const a = tenonrail.tables.get(name);
            const b = cz.tables.get(name);
            return {
                name: name,
                writers: [a.writes > 0 ? 'your-project' : null, b.writes > 0 ? 'songduke' : null].filter(Boolean),
                tenonrail: a,
                songduke: b
            };
        });
        const out = {
            tenonrail: { root: root, files: tenonrail.files },
            songduke: { root: teaRoot, files: cz.files },
            shared: rows
        };
        console.log(JSON.stringify(out, null, 2));
        process.exit(0);
    }

    let contract;
    try {
        contract = readContract(contractAbs);
    } catch (e) {
        console.error('[跨仓契约] 契约不可读：' + String((e && e.message) || e));
        process.exit(2);
    }

    const errors = lib.validateContract(contract);
    const violations = lib.diffContract(contract, tenonrail, cz);
    const sides = {
        tenonrail: tenonrail.texts.join('\n'),
        songduke: cz.texts.join('\n')
    };
    const colMisses = lib.checkKeyColumns(contract, sides);
    const ok = errors.length === 0 && violations.length === 0 && colMisses.length === 0;

    if (asJson) {
        console.log(JSON.stringify({
            ok: ok,
            version: contract.version,
            files: { tenonrail: tenonrail.files, songduke: cz.files },
            shared: shared.length,
            declared: (contract.sharedTables || []).length,
            errors: errors,
            violations: violations,
            columnMisses: colMisses
        }, null, 2));
    } else {
        console.log('[跨仓契约] 版本 ' + contract.version + '；两侧扫描文件 tenonrail=' + tenonrail.files + ' cz=' + cz.files);
        console.log('[跨仓契约] 共享表 ' + shared.length + ' 张；契约声明 ' + (contract.sharedTables || []).length + ' 张');
        for (const e of errors) console.log('[契约错] ' + e);
        for (const v of violations) {
            if (v.code === 'writer-drift') console.log('[漂移] ' + v.table + ' 写入方 期望=' + v.want.join('+') + ' 实际=' + v.got.join('+'));
            else if (v.code === 'undeclared-shared') console.log('[漂移] ' + v.table + ' 两侧都在用但契约未声明');
            else console.log('[漂移] ' + v.table + ' 契约声明但已不再共享');
        }
        for (const m of colMisses) console.log('[缺列] ' + m.table + '.' + m.column + ' 在 ' + m.side + ' 侧代码中找不到');
        if (ok) console.log('[跨仓契约] OK：两侧用法与契约一致');
    }
    process.exit(ok ? 0 : 1);
}

main();
