'use strict';
/**
 * 鲁班锁 · OTA 发布树归档：发版前把上一版整棵拷到 .ota-history/<revision>/，只留最近 KEEP 份。
 * 回滚由 scripts/rollback-native-ota.cjs 从这里取。
 */
const fs = require('fs');
const path = require('path');

var KEEP = 2;

function copyTree(src, dest) {
    fs.mkdirSync(dest, { recursive: true });
    fs.readdirSync(src).forEach(function (name) {
        const from = path.join(src, name);
        const to = path.join(dest, name);
        const st = fs.statSync(from);
        if (st.isDirectory()) copyTree(from, to);
        else fs.copyFileSync(from, to);
    });
}

function archiveRoot(repoRoot) {
    return path.join(process.env.TENONRAIL_LIVE_ROOT || repoRoot, '.ota-history');
}

function orderArchiveRevisions(names) {
    return names.filter(name => /^\d{1,16}$/.test(name)).map(name => ({
        name, time: name.length >= 13 ? BigInt(name) : BigInt(name) * 1000n,
    })).sort((a, b) => {
        if (a.time === b.time) return b.name.length - a.name.length;
        return a.time < b.time ? -1 : 1;
    }).map(entry => entry.name);
}

function listArchives(historyRoot) {
    if (!fs.existsSync(historyRoot)) return [];
    return orderArchiveRevisions(fs.readdirSync(historyRoot)).filter(name =>
        fs.existsSync(path.join(historyRoot, name, 'manifest.json')));
}

function pruneHistory(historyRoot) {
    const dirs = listArchives(historyRoot);
    const drop = dirs.slice(0, Math.max(0, dirs.length - KEEP));
    drop.forEach(function (n) {
        fs.rmSync(path.join(historyRoot, n), { recursive: true, force: true });
    });
    return drop;
}

/* 清历史根里中断留下的 .partial 残渣（它们不是纯数字目录，listArchives 本来就不认，
   但会白占磁盘）。 */
function sweepPartials(historyRoot) {
    if (!fs.existsSync(historyRoot)) return [];
    const out = [];
    fs.readdirSync(historyRoot).forEach(function (n) {
        if (n.slice(-8) !== '.partial') return;
        try {
            fs.rmSync(path.join(historyRoot, n), { recursive: true, force: true });
            out.push(n);
        } catch (eSweep) { /* 删不掉就留着，下次再来 */ }
    });
    return out;
}

/* Windows 上索引器或病毒扫描短暂占用新目录时，保持同一已完成副本，重试原子改名。 */
function finalizeArchive(tmp, dest) {
    const pause = new Int32Array(new SharedArrayBuffer(4));
    for (let attempt = 0; ; attempt += 1) {
        try {
            fs.renameSync(tmp, dest);
            return;
        } catch (error) {
            if (attempt === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)
                || !fs.existsSync(tmp) || fs.existsSync(dest)) throw error;
            Atomics.wait(pause, 0, 0, 25 * (2 ** attempt));
        }
    }
}

function archiveCurrent(publishRoot, historyRoot) {
    const mf = path.join(publishRoot, 'manifest.json');
    if (!fs.existsSync(mf)) return '';
    let rev = '';
    try {
        rev = String(JSON.parse(fs.readFileSync(mf, 'utf8')).revision || '');
    } catch (eRev) {
        return '';
    }
    if (!rev) return '';
    if (!/^\d{1,16}$/.test(rev)) throw new Error('invalid OTA archive revision: ' + rev);
    sweepPartials(historyRoot);
    const dest = path.join(historyRoot, rev);
    if (!fs.existsSync(dest)) {
        /* 2026-11-20 事故修复：原先直接往 <rev>/ 里拷，中断（沙箱逐文件写 20s、
           进程被杀）会留下**带 manifest.json 的半截归档**，被 listArchives 当成
           完整回滚资产，让 tenonrail-rollback-shadow 每次发版都红（第四次发版红因）。
           改成先拷到 <rev>.partial，整个拷完再原子改名；.partial 不是纯数字目录，
           listArchives 天然不认，半截永远进不了回滚资产。 */
        const tmp = dest + '.partial';
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (eTmp) { /* 删不掉就让下面重建 */ }
        try {
            copyTree(publishRoot, tmp);
            finalizeArchive(tmp, dest);
        } catch (eCopy) {
            try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (eClean) { /* 留给 sweepPartials */ }
            throw eCopy;
        }
    }
    pruneHistory(historyRoot);
    return dest;
}

function latestArchive(historyRoot) {
    const dirs = listArchives(historyRoot);
    return dirs.length ? path.join(historyRoot, dirs[dirs.length - 1]) : '';
}

module.exports = {
    KEEP: KEEP,
    archiveRoot,
    orderArchiveRevisions,
    copyTree: copyTree,
    sweepPartials: sweepPartials,
    listArchives: listArchives,
    pruneHistory: pruneHistory,
    archiveCurrent: archiveCurrent,
    latestArchive: latestArchive
};
