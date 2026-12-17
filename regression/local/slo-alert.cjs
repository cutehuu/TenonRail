'use strict';
/* SLO 告警器（方案 docs/鲁班锁-SLO告警与值班口径-2026-10-30.md）
   端到端：夹具 → CLI → 告警台账/状态文件/退出码；全程只写临时目录。 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
    const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
    return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function tmpdir(tag) {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-slo-alert-' + tag + '-'));
}

function fixture(dir, name, checks, total) {
    const f = path.join(dir, name);
    fs.writeFileSync(f, JSON.stringify({ hours: 72, total: total || 202, checks: checks }));
    return f;
}

function cli(args) {
    return spawnSync(process.execPath, [path.join(repoRoot(), 'scripts', 'tenonrail-slo-alert.cjs')].concat(args), {
        cwd: repoRoot(),
        encoding: 'utf8'
    });
}

function jsonlLines(file) {
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
}

function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        if (cond) lines.push('[OK] ' + name);
        else {
            ok = false;
            lines.push('[FAIL] ' + name);
        }
    }

    const cliSrc = read('scripts/tenonrail-slo-alert.cjs');
    const coreSrc = read('scripts/lib/slo-alert-core.cjs');
    const runner = read('regression/run.cjs');
    const gitignore = read('.gitignore');

    pass('CLI 在', /function main\(\)/.test(cliSrc) && /module\.exports/.test(coreSrc));
    pass('只转调现网报告、不另接库', /tenonrail-slo-report\.cjs/.test(cliSrc) && cliSrc.indexOf('ssh2') < 0 && cliSrc.indexOf("'query-crash-logs.cjs'") < 0);
    /* 防：!/require\([^)]*(?:ssh2|query-crash-logs)/ 告警器不另接库（取数只走报告） */
    pass('!/ 不另接库（ssh2/直查库脚本）', !/require\([^)]*(?:ssh2|query-crash-logs)/.test(cliSrc));
    /* 防：!/deploy-orchestrator|publish-mobile|rollback-native|ota_fast/ 告警器不碰发布位 */
    pass('!/ 不碰发布位', !/deploy-orchestrator|publish-mobile|rollback-native|ota_fast/.test(cliSrc));
    /* 防：!/process\.exit\(0\)[\s\S]{0,400}breach/ 有越阈不得被静默吞成退出 0 */
    pass('!/ 越阈不得静默退出 0', !/process\.exit\(0\)[\s\S]{0,400}breach/.test(cliSrc));
    pass('取数不可达退出 2（判据缺席不当健康）', cliSrc.indexOf('取数不可达') >= 0 && cliSrc.indexOf('process.exit(2)') >= 0);
    pass('默认台账路径 docs/alerts/slo-alerts.jsonl', cliSrc.indexOf("'docs', 'alerts', 'slo-alerts.jsonl'") >= 0);
    pass('有 --from-json 回放与 --dry-run', cliSrc.indexOf('from-json') >= 0 && cliSrc.indexOf('--dry-run') >= 0);
    pass('状态文件已忽略入库', /docs\/alerts\/\.slo-alert-state\.json/.test(gitignore));
    pass('新套件已注册', /require\('\.\/local\/slo-alert\.cjs'\)/.test(runner));
    pass('套件自读在', /function run\(\)/.test(read('regression/local/slo-alert.cjs')));

    const d = tmpdir('e2e');
    const out = path.join(d, 'alerts.jsonl');
    const state = path.join(d, 'state.json');

    /* 行为：首次越阈真报一条 new-breach */
    let firstOk = false;
    let firstWhy = '';
    try {
        const f = fixture(d, 'breach.json', [{ id: 'S3 page.last:fail 占比', value: '10/202 = 4.95%', pass: false }]);
        const r = cli(['--from-json=' + f, '--out=' + out, '--state=' + state]);
        const ls = jsonlLines(out);
        const row = ls.length ? JSON.parse(ls[0]) : {};
        const st = JSON.parse(fs.readFileSync(state, 'utf8'));
        firstOk = r.status === 1 && ls.length === 1 && row.kind === 'new-breach' && row.key === 'S3' &&
            row.value.indexOf('10/202') >= 0 && st.S3 && st.S3.status === 'breach' && st.S3.lastAlertAt > 0;
        if (!firstOk) firstWhy = ' status=' + r.status + ' lines=' + ls.length + ' row=' + JSON.stringify(row);
    } catch (e) {
        firstWhy = ' err=' + String((e && e.message) || e);
    }
    pass('首次越阈：退出 1＋台账 1 条 new-breach＋状态落盘' + firstWhy, firstOk);

    /* 行为：重复期内再跑不刷屏（退出码仍按当下越阈=1） */
    let quietOk = false;
    let quietWhy = '';
    try {
        const f = path.join(d, 'breach.json');
        const r = cli(['--from-json=' + f, '--out=' + out, '--state=' + state]);
        quietOk = r.status === 1 && jsonlLines(out).length === 1;
        if (!quietOk) quietWhy = ' status=' + r.status + ' lines=' + jsonlLines(out).length;
    } catch (e) {
        quietWhy = ' err=' + String((e && e.message) || e);
    }
    pass('重复期内不重复写台账（退出码仍 1）' + quietWhy, quietOk);

    /* 行为：恢复写 recovered、退出 0 */
    let recOk = false;
    let recWhy = '';
    try {
        const f = fixture(d, 'ok.json', [{ id: 'S3 page.last:fail 占比', value: '0/202 = 0.00%', pass: true }]);
        const r = cli(['--from-json=' + f, '--out=' + out, '--state=' + state]);
        const ls = jsonlLines(out);
        const last = ls.length ? JSON.parse(ls[ls.length - 1]) : {};
        recOk = r.status === 0 && ls.length === 2 && last.kind === 'recovered';
        if (!recOk) recWhy = ' status=' + r.status + ' lines=' + ls.length + ' last=' + JSON.stringify(last);
    } catch (e) {
        recWhy = ' err=' + String((e && e.message) || e);
    }
    pass('恢复：退出 0＋台账追加 recovered' + recWhy, recOk);

    /* 行为：样本不足（pass=null）不告警 */
    let unOk = false;
    let unWhy = '';
    try {
        const d2 = tmpdir('un');
        const f = fixture(d2, 'un.json', [{ id: 'S2 云拆句取数', value: 'n=9', pass: null }]);
        const r = cli(['--from-json=' + f, '--out=' + path.join(d2, 'a.jsonl'), '--state=' + path.join(d2, 's.json')]);
        unOk = r.status === 0 && jsonlLines(path.join(d2, 'a.jsonl')).length === 0;
        if (!unOk) unWhy = ' status=' + r.status;
    } catch (e) {
        unWhy = ' err=' + String((e && e.message) || e);
    }
    pass('样本不足只报不判（无台账、退出 0）' + unWhy, unOk);

    /* 行为：坏夹具退出 2（判据缺席不当健康） */
    let badOk = false;
    let badWhy = '';
    try {
        const d3 = tmpdir('bad');
        const f = path.join(d3, 'bad.json');
        fs.writeFileSync(f, '{not json');
        const r = cli(['--from-json=' + f, '--out=' + path.join(d3, 'a.jsonl'), '--state=' + path.join(d3, 's.json')]);
        badOk = r.status === 2;
        if (!badOk) badWhy = ' status=' + r.status;
    } catch (e) {
        badWhy = ' err=' + String((e && e.message) || e);
    }
    pass('坏夹具退出 2' + badWhy, badOk);

    /* 行为：--dry-run 不落任何文件，退出码照旧 */
    let dryOk = false;
    let dryWhy = '';
    try {
        const d4 = tmpdir('dry');
        const f = fixture(d4, 'breach.json', [{ id: 'S3 x', value: '1/9 = 11%', pass: false }]);
        const o = path.join(d4, 'a.jsonl');
        const s = path.join(d4, 's.json');
        const r = cli(['--from-json=' + f, '--out=' + o, '--state=' + s, '--dry-run']);
        dryOk = r.status === 1 && !fs.existsSync(o) && !fs.existsSync(s);
        if (!dryOk) dryWhy = ' status=' + r.status + ' out=' + fs.existsSync(o) + ' state=' + fs.existsSync(s);
    } catch (e) {
        dryWhy = ' err=' + String((e && e.message) || e);
    }
    pass('--dry-run 不落盘' + dryWhy, dryOk);

    return { ok: ok, lines: lines };
}

module.exports = { name: 'local/slo-alert', run: run };
