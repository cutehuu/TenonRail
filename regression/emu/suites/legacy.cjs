'use strict';
/**
 * 旧脚本归口：保留原命令可单跑，同时给系统一个统一入口。
 * 只在 --suite=legacy 时跑，不进 daily/all。
 */
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');

function runLegacy(rel, args, timeout) {
    const r = spawnSync(process.execPath, [path.join(ROOT, rel)].concat(args || []), {
        cwd: ROOT, encoding: 'utf8', timeout: timeout || 600000
    });
    const out = String(r.stdout || '') + String(r.stderr || '');
    const tail = out.split(/\r?\n/).filter(Boolean).slice(-6).join(' | ');
    if (r.status === 2) return { ok: true, skip: true, reason: 'site-preflight-abort', detail: { tail: tail } };
    return { ok: r.status === 0, reason: r.status === 0 ? '' : 'legacy-exit-' + r.status, detail: { status: r.status, tail: tail } };
}

module.exports = {
    id: 'legacy',
    title: '旧脚本归口（单跑，不进 daily）',
    cases: [
        { id: 'paths-23', title: '原 23 条用户路径深套件', run: function () { return runLegacy('scripts/tenonrail-emu-paths.cjs', []); } },
        { id: 'daily-golden', title: '原日常金路径', run: function () { return runLegacy('scripts/tenonrail-emu-daily.cjs', []); } },
        { id: 'instant-play-10', title: '原秒出声连点（10 首）', run: function () { return runLegacy('scripts/tenonrail-emu-instant-play.cjs', ['--n=10'], 300000); } },
        { id: 'last-two', title: '原最近两刀（列表居中）', run: function () { return runLegacy('scripts/tenonrail-emu-last-two.cjs', []); } }
    ]
};
