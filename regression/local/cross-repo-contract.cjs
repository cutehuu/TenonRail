'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 跨仓契约双向回归（契约 contracts/cross-repo/songduke-tenonrail.contract.json）
   双向：侧 A 鲁班锁 <PROJECT_HOME>、侧 B 乙项目（见 config/archon-paths.json），两侧源码各扫一遍对契约。
   只读：不写乙项目仓、不连库。 */
const fs = require('fs');
const path = require('path');
const lib = require('../../scripts/lib/cross-repo-contract.cjs');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
    const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
    return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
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

    const cliSrc = read('scripts/tenonrail-cross-repo-contract.cjs');
    const libSrc = read('scripts/lib/cross-repo-contract.cjs');
    const phpVer = read('includes/tenonrail_contract_version.php');
    const runner = read('regression/run.cjs');

    let contract = null;
    let contractErr = '';
    try {
        contract = JSON.parse(read(lib.DEFAULT_CONTRACT));
    } catch (e) {
        contractErr = String((e && e.message) || e);
    }
    pass('契约文件在且可解析' + (contractErr ? ' ' + contractErr : ''), !!contract);
    if (!contract) return { ok: false, lines: lines };

    const errors = lib.validateContract(contract);
    pass('契约结构合法' + (errors.length ? ' ' + errors.join('；') : ''), errors.length === 0);

    const constHit = /TENONRAIL_CROSS_REPO_CONTRACT_VERSION'\s*,\s*'([^']+)'/.exec(phpVer);
    pass('版本号常量在（includes/tenonrail_contract_version.php）', !!constHit);
    pass('版本号两侧一致：契约=' + contract.version + ' 常量=' + (constHit ? constHit[1] : '缺失'),
        !!constHit && constHit[1] === contract.version);

    pass('套件已注册（regression/run.cjs）', /require\('\.\/local\/cross-repo-contract\.cjs'\)/.test(runner));

    /* 双向扫描：两侧仓都必须在，各自扫各自 */
    const tenonrail = lib.scanRepo(lib.DEFAULT_ROOT, lib.TENONRAIL_SCOPE);
    const cz = fs.existsSync(lib.DEFAULT_TEA_ROOT) ? lib.scanRepo(lib.DEFAULT_TEA_ROOT, lib.TEA_SCOPE) : null;
    pass('乙项目仓在（' + lib.DEFAULT_TEA_ROOT + '），可扫 ' + (cz ? cz.files : 0) + ' 件', !!cz && cz.files > 0);
    pass('鲁班锁侧可扫 ' + tenonrail.files + ' 件', tenonrail.files > 0);
    if (!cz) return { ok: false, lines: lines };

    const violations = lib.diffContract(contract, tenonrail, cz);
    pass('双向一致：共享表集合与写入口径都等于契约' + (violations.length ? ' 违规=' + JSON.stringify(violations.slice(0, 5)) : ''),
        violations.length === 0);

    const shared = lib.sharedTables(tenonrail, cz);
    const core = ['users', 'yp', 'ypf', 'zuozhe', 'orders', 'redemption_codes', 'conversations', 'messages', 'tingdan'];
    const missingCore = core.filter((t) => shared.indexOf(t) < 0);
    pass('核心共享表都在两侧扫描面' + (missingCore.length ? ' 缺=' + missingCore.join(',') : ''), missingCore.length === 0);

    const sides = { tenonrail: tenonrail.texts.join('\n'), songduke: cz.texts.join('\n') };
    const colMisses = lib.checkKeyColumns(contract, sides);
    pass('核心列两侧在' + (colMisses.length ? ' 缺=' + JSON.stringify(colMisses.slice(0, 5)) : ''), colMisses.length === 0);

    /* 同库事实：两侧连接配置都指向 dbname=x */
    const tenonrailDb = read('includes/tenonrail_db_config.php');
    const czDb = fs.existsSync(path.join(lib.DEFAULT_TEA_ROOT, 'api', 'db_connect.php'))
        ? fs.readFileSync(path.join(lib.DEFAULT_TEA_ROOT, 'api', 'db_connect.php'), 'utf8') : '';
    pass('两侧同库：dbname 均为 x', /'dbname'\s*=>\s*(?:getenv\('TENONRAIL_DB_NAME'\)\s*\?:\s*)?'x'/.test(tenonrailDb) && /'dbname'\s*=>\s*'x'/.test(czDb));

    /* 密码口径：两侧登录都用 password_verify（同一批 users 行） */
    const tenonrailLogin = read('api/login.php');
    const czLogin = fs.existsSync(path.join(lib.DEFAULT_TEA_ROOT, 'login.php'))
        ? fs.readFileSync(path.join(lib.DEFAULT_TEA_ROOT, 'login.php'), 'utf8') : '';
    pass('两侧登录都 password_verify', /password_verify\s*\(/.test(tenonrailLogin) && /password_verify\s*\(/.test(czLogin));

    /* 防：!/writeFile(Sync)?|appendFile|unlinkSync|rmSync|rmdirSync|mkdirSync/ 检查器只读，不得写任何仓 */
    pass('!/writeFile(Sync)?|appendFile|unlinkSync|rmSync/ 检查器只读：CLI 无写盘 API',
        !/writeFile(Sync)?|appendFile|unlinkSync|rmSync|rmdirSync|mkdirSync|renameSync|copyFileSync/.test(cliSrc));
    pass('!/writeFile(Sync)?|appendFile|unlinkSync|rmSync/ 检查器只读：lib 无写盘 API',
        !/writeFile(Sync)?|appendFile|unlinkSync|rmSync|rmdirSync|mkdirSync|renameSync|copyFileSync/.test(libSrc));

    /* 负向夹具：证明判据不空转 */
    const fakeContract = {
        sharedTables: [
            { name: 'only_tea', writers: [] },
            { name: 'both_write', writers: ['songduke'] }
        ]
    };
    const fakeSdy = { tables: new Map([['both_write', { reads: 1, writes: 3 }]]) };
    const fakeCz = { tables: new Map([['only_tea', { reads: 1, writes: 0 }], ['both_write', { reads: 1, writes: 0 }]]) };
    const fakeV = lib.diffContract(fakeContract, fakeSdy, fakeCz);
    const codes = fakeV.map((v) => v.code + ':' + v.table).sort();
    pass('负向：未声明共享表被抓（stale-declared）', codes.indexOf('stale-declared:only_tea') >= 0);
    pass('负向：写入口径漂移被抓（writer-drift）', codes.indexOf('writer-drift:both_write') >= 0);
    const missFake = lib.checkKeyColumns(
        { sharedTables: [{ name: 't1', keyColumns: ['col_x'] }, { name: 't2', keyColumnsOn: { tenonrail: ['col_y'] } }] },
        { tenonrail: 'col_x', songduke: 'nope' }
    );
    pass('负向：缺列被抓（两侧/单侧两种）',
        missFake.some((m) => m.table === 't1' && m.side === 'songduke') &&
        missFake.some((m) => m.table === 't2' && m.column === 'col_y' && m.side === 'your-project'));

    return { ok: ok, lines: lines };
}

module.exports = { name: 'local/cross-repo-contract', run: run };
