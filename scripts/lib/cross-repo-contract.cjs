'use strict';
/**
 * 跨仓契约（乙项目 <PROJECT_HOME> × 鲁班锁）× 源码静态扫描纯函数。
 * 只读：本模块不写任何仓（套件里有反锁）。
 *
 * 契约口径：两侧同库（dbname=x）同表；共享表 = 两侧源码 SQL 都引用的表。
 * 双向回归 = 两侧源码各扫一遍，比对契约声明的共享表集合、写入口径、核心列。
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_TEA_ROOT = '<PROJECT_HOME>';
const DEFAULT_CONTRACT = 'contracts/cross-repo/songduke-tenonrail.contract.json';

const VERB_RE = /\b(FROM|JOIN|INTO|UPDATE)\s+`?([A-Za-z0-9_]+)`?/gi;
const KEYWORDS = new Set([
    'select', 'where', 'set', 'values', 'dual', 'information_schema', 'on', 'using',
    'as', 'and', 'or', 'not', 'null', 'true', 'false', 'left', 'right', 'inner',
    'outer', 'join', 'from', 'update', 'into', 'table', 'index', 'key', 'primary',
    'unique', 'foreign', 'references', 'check', 'default', 'constraint', 'create',
    'alter', 'drop', 'if', 'exists', 'current_timestamp', 'now', 'concat', 'count',
    'sum', 'avg', 'min', 'max', 'coalesce', 'group', 'order', 'by', 'limit',
    'offset', 'having', 'union', 'all', 'distinct', 'case', 'when', 'then', 'else', 'end'
]);

const EXCLUDE_DIRS = new Set([
    'node_modules', '.git', 'vendor', 'dist', 'logs', 'uploads', 'cache', '.cache',
    'test-results', 'playwright-report', '__tests__', 'tmp', '.tmp'
]);

/* 生产面扫描范围（两侧各一份；备份额/构建树不进契约） */
const TENONRAIL_SCOPE = {
    dirs: ['api', 'includes', 'sync', 'pay', 'content'],
    rootFiles: /^(index|version_tenonrail)\.php$/i
};
const TEA_SCOPE = {
    dirs: ['api', 'includes', 'admin', 'chazuo', 'cron', 'cz-pay', 'cz-pay-new', 'kezhan-admin', 'pay', 'vip', 'vip-new', 'config', 'sync', 'content'],
    rootFiles: /\.php$/i
};

function extractTables(text) {
    const src = String(text || '');
    const out = new Map();
    const bump = (table, isWrite) => {
        const cur = out.get(table) || { reads: 0, writes: 0 };
        if (isWrite) cur.writes += 1;
        else cur.reads += 1;
        out.set(table, cur);
    };
    VERB_RE.lastIndex = 0;
    let m;
    while ((m = VERB_RE.exec(src))) {
        const verb = m[1].toUpperCase();
        const table = m[2];
        if (KEYWORDS.has(table.toLowerCase())) continue;
        const before = src.slice(Math.max(0, m.index - 24), m.index);
        /* ON DUPLICATE KEY UPDATE <列> 是列赋值，不是表更新 */
        if (verb === 'UPDATE' && /DUPLICATE\s+KEY\s+$/i.test(before)) continue;
        /* DELETE FROM <表> 记为写 */
        if (verb === 'FROM' && /\bDELETE\s+$/i.test(before)) {
            bump(table, true);
            continue;
        }
        bump(table, verb === 'INTO' || verb === 'UPDATE');
    }
    return out;
}

function listFiles(root, scope) {
    const out = [];
    const dirs = (scope && scope.dirs) || [];
    for (const rel of dirs) {
        const abs = path.join(root, rel);
        if (!isScannableDir(path.basename(abs))) continue;
        walk(abs, out);
    }
    let rootEnts = [];
    try {
        rootEnts = fs.readdirSync(root, { withFileTypes: true });
    } catch (e) {
        return out;
    }
    const rootRe = (scope && scope.rootFiles) || /\.php$/i;
    for (const ent of rootEnts) {
        if (ent.isFile() && rootRe.test(ent.name)) out.push(path.join(root, ent.name));
    }
    return out;
}

function isScannableDir(name) {
    if (EXCLUDE_DIRS.has(name)) return false;
    return !/备份|副本|clean|【| - /i.test(name);
}

function walk(dir, out) {
    let ents;
    try {
        ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
        return;
    }
    for (const ent of ents) {
        const p = path.join(dir, ent.name);
        if (ent.isDirectory()) {
            if (!isScannableDir(ent.name)) continue;
            walk(p, out);
            continue;
        }
        if (ent.isFile() && /\.php$/i.test(ent.name)) out.push(p);
    }
}

function scanRepo(root, scope) {
    const files = listFiles(root, scope);
    const tables = new Map();
    const texts = [];
    for (const f of files) {
        let buf;
        try {
            buf = fs.readFileSync(f, 'utf8');
        } catch (e) {
            continue;
        }
        texts.push(buf);
        for (const [name, stat] of extractTables(buf)) {
            const cur = tables.get(name) || { reads: 0, writes: 0 };
            cur.reads += stat.reads;
            cur.writes += stat.writes;
            tables.set(name, cur);
        }
    }
    return { root: root, files: files.length, tables: tables, texts: texts };
}

function sharedTables(tenonrailScan, czScan) {
    const shared = [];
    for (const name of tenonrailScan.tables.keys()) {
        if (czScan.tables.has(name)) shared.push(name);
    }
    return shared.sort();
}

function writersOf(scan, table) {
    const stat = scan.tables.get(table);
    return !!(stat && stat.writes > 0);
}

function diffContract(contract, tenonrailScan, czScan) {
    const violations = [];
    const declared = new Map();
    for (const entry of (contract && contract.sharedTables) || []) {
        if (entry && entry.name) declared.set(entry.name, entry);
    }
    const shared = sharedTables(tenonrailScan, czScan);
    const sharedSet = new Set(shared);
    for (const name of shared) {
        if (!declared.has(name)) violations.push({ code: 'undeclared-shared', table: name });
    }
    for (const name of declared.keys()) {
        if (!sharedSet.has(name)) violations.push({ code: 'stale-declared', table: name });
    }
    for (const [name, entry] of declared) {
        if (!sharedSet.has(name)) continue;
        const got = [];
        if (writersOf(tenonrailScan, name)) got.push('your-project');
        if (writersOf(czScan, name)) got.push('songduke');
        const want = (entry.writers || []).slice().sort();
        got.sort();
        if (want.join(',') !== got.join(',')) {
            violations.push({ code: 'writer-drift', table: name, want: want, got: got });
        }
    }
    return violations;
}

function checkKeyColumns(contract, sides) {
    const misses = [];
    const hit = (blob, col) => {
        const re = new RegExp('(^|[^A-Za-z0-9_])' + col.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9_]|$)');
        return re.test(blob);
    };
    for (const entry of (contract && contract.sharedTables) || []) {
        for (const col of entry.keyColumns || []) {
            for (const side of Object.keys(sides)) {
                if (!hit(sides[side], col)) misses.push({ table: entry.name, column: col, side: side });
            }
        }
        /* 单侧核心列：只要求声明的那一侧出现（另一侧可以为扩展列/缺省列） */
        for (const side of Object.keys(entry.keyColumnsOn || {})) {
            if (!sides[side]) continue;
            for (const col of entry.keyColumnsOn[side] || []) {
                if (!hit(sides[side], col)) misses.push({ table: entry.name, column: col, side: side });
            }
        }
    }
    return misses;
}

function validateContract(contract) {
    const errors = [];
    if (!contract || typeof contract !== 'object') return ['契约不是对象'];
    if (!contract.contract) errors.push('缺 contract 名');
    if (!/^\d+\.\d+\.\d+$/.test(String(contract.version || ''))) errors.push('version 不是 x.y.z');
    if (!contract.db || contract.db.name !== 'x') errors.push('db.name 必须为 x（两侧同库）');
    if (!Array.isArray(contract.sharedTables) || !contract.sharedTables.length) errors.push('sharedTables 为空');
    const seen = new Set();
    for (const entry of contract.sharedTables || []) {
        if (!entry || !entry.name) {
            errors.push('sharedTables 条目缺 name');
            continue;
        }
        if (seen.has(entry.name)) errors.push('sharedTables 重复：' + entry.name);
        seen.add(entry.name);
        if (!Array.isArray(entry.writers)) errors.push(entry.name + ' 缺 writers');
    }
    return errors;
}

module.exports = {
    DEFAULT_ROOT,
    DEFAULT_TEA_ROOT,
    DEFAULT_CONTRACT,
    TENONRAIL_SCOPE,
    TEA_SCOPE,
    extractTables,
    listFiles,
    scanRepo,
    sharedTables,
    diffContract,
    checkKeyColumns,
    validateContract
};
