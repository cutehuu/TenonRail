'use strict';
/* 纯函数单测：scripts/lib/cross-repo-contract.cjs（跨仓契约扫描/比对）
   跑法：node --test regression/unit/cross-repo-contract.test.cjs
   锁的是「表名怎么从 SQL 里取 / ON DUPLICATE KEY UPDATE 列名不算表 / 契约漂移怎么判」。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const lib = require(path.join(ROOT, 'scripts', 'lib', 'cross-repo-contract.cjs'));

function stat(map, name) {
    return map.get(name) || { reads: 0, writes: 0 };
}

test('extractTables：FROM/JOIN 记读，INTO/UPDATE 记写', function () {
    const m = lib.extractTables([
        'SELECT id FROM users WHERE id = 1',
        'SELECT * FROM yp INNER JOIN ypf ON ypf.btid = yp.id',
        'INSERT INTO messages (content) VALUES (?)',
        'UPDATE conversations SET updated_at = NOW()'
    ].join('\n'));
    assert.deepStrictEqual(stat(m, 'users'), { reads: 1, writes: 0 });
    assert.deepStrictEqual(stat(m, 'yp'), { reads: 1, writes: 0 });
    assert.deepStrictEqual(stat(m, 'ypf'), { reads: 1, writes: 0 });
    assert.deepStrictEqual(stat(m, 'messages'), { reads: 0, writes: 1 });
    assert.deepStrictEqual(stat(m, 'conversations'), { reads: 0, writes: 1 });
});

test('extractTables：ON DUPLICATE KEY UPDATE 后面的列名不算表', function () {
    const m = lib.extractTables("INSERT INTO sdy_lyric_split (work_id, cue_n) VALUES (?, ?) ON DUPLICATE KEY UPDATE cue_n = VALUES(cue_n), cues_json = VALUES(cues_json)");
    assert.deepStrictEqual(stat(m, 'sdy_lyric_split'), { reads: 0, writes: 1 });
    assert.strictEqual(m.has('cue_n'), false, 'cue_n 是列不是表');
    assert.strictEqual(m.has('cues_json'), false);
});

test('extractTables：DELETE FROM 记写不记读', function () {
    const m = lib.extractTables('DELETE FROM block_users WHERE uid = ?');
    assert.deepStrictEqual(stat(m, 'block_users'), { reads: 0, writes: 1 });
});

test('extractTables：反引号表名与换行', function () {
    const m = lib.extractTables('SELECT * FROM\n  `tingdan`\nWHERE id = ?');
    assert.deepStrictEqual(stat(m, 'tingdan'), { reads: 1, writes: 0 });
});

test('extractTables：SQL 关键字不入表名（information_schema/select 等）', function () {
    const m = lib.extractTables('SELECT table_name FROM information_schema.tables');
    assert.strictEqual(m.has('information_schema'), false);
    assert.strictEqual(m.size, 0);
});

test('extractTables：前缀别名 yp 不误伤 ypf（按完整标识符）', function () {
    const m = lib.extractTables('SELECT a FROM ypf WHERE ypf.id = (SELECT id FROM yp)');
    assert.deepStrictEqual(stat(m, 'ypf'), { reads: 1, writes: 0 });
    assert.deepStrictEqual(stat(m, 'yp'), { reads: 1, writes: 0 });
});

test('sharedTables：只收两侧都出现的表，排序稳定', function () {
    const a = { tables: new Map([['users', { reads: 1, writes: 0 }], ['sdy_only', { reads: 1, writes: 0 }], ['yp', { reads: 1, writes: 0 }]]) };
    const b = { tables: new Map([['yp', { reads: 1, writes: 0 }], ['users', { reads: 1, writes: 0 }], ['tea_only', { reads: 1, writes: 0 }]]) };
    assert.deepStrictEqual(lib.sharedTables(a, b), ['users', 'yp']);
});

test('diffContract：一致时零违规', function () {
    const contract = { sharedTables: [{ name: 'users', writers: ['your-project', 'songduke'] }] };
    const a = { tables: new Map([['users', { reads: 1, writes: 2 }]]) };
    const b = { tables: new Map([['users', { reads: 1, writes: 1 }]]) };
    assert.deepStrictEqual(lib.diffContract(contract, a, b), []);
});

test('diffContract：未声明共享 / 声明已失效 / 写入口径漂移三类都抓', function () {
    const contract = {
        sharedTables: [
            { name: 'gone', writers: [] },
            { name: 'users', writers: ['songduke'] }
        ]
    };
    const a = { tables: new Map([['users', { reads: 1, writes: 1 }], ['new_shared', { reads: 1, writes: 0 }]]) };
    const b = { tables: new Map([['users', { reads: 1, writes: 1 }], ['new_shared', { reads: 1, writes: 0 }]]) };
    const v = lib.diffContract(contract, a, b);
    const codes = v.map((x) => x.code + ':' + x.table).sort();
    assert.deepStrictEqual(codes, ['stale-declared:gone', 'undeclared-shared:new_shared', 'writer-drift:users']);
    const drift = v.find((x) => x.code === 'writer-drift');
    assert.deepStrictEqual(drift.got, ['songduke', 'your-project']);
    assert.deepStrictEqual(drift.want, ['songduke']);
});

test('checkKeyColumns：双侧核心列与单侧扩展列分开要求', function () {
    const contract = {
        sharedTables: [
            { name: 't1', keyColumns: ['col_a'] },
            { name: 't2', keyColumns: ['id'], keyColumnsOn: { 'your-project': ['reusable'] } }
        ]
    };
    const sides = { 'your-project': 'col_a id reusable', songduke: 'col_a id' };
    assert.deepStrictEqual(lib.checkKeyColumns(contract, sides), []);
    const misses = lib.checkKeyColumns(contract, { 'your-project': 'id', songduke: 'col_a id' });
    assert.deepStrictEqual(misses, [
        { table: 't1', column: 'col_a', side: 'your-project' },
        { table: 't2', column: 'reusable', side: 'your-project' }
    ]);
});

test('checkKeyColumns：列名按标识符边界匹配（id 不命中 uid）', function () {
    const contract = { sharedTables: [{ name: 't', keyColumns: ['id'] }] };
    const misses = lib.checkKeyColumns(contract, { 'your-project': 'uid', songduke: 'user_id' });
    assert.strictEqual(misses.length, 2);
});

test('validateContract：版本/库名/重复/缺 writers 都报', function () {
    const bad = {
        contract: '',
        version: '1.0',
        db: { name: 'y' },
        sharedTables: [{ name: 'users' }, { name: 'users', writers: [] }]
    };
    const errors = lib.validateContract(bad);
    assert.ok(errors.some((e) => e.indexOf('contract') >= 0));
    assert.ok(errors.some((e) => e.indexOf('version') >= 0));
    assert.ok(errors.some((e) => e.indexOf('db.name') >= 0));
    assert.ok(errors.some((e) => e.indexOf('重复') >= 0));
    assert.ok(errors.some((e) => e.indexOf('writers') >= 0));
});

test('validateContract：正例契约合法且版本为 x.y.z', function () {
    const contract = require('../lib/project-cases.cjs').productCases('unit-tests')
        ? JSON.parse(fs.readFileSync(path.join(require('../lib/product-root.cjs')(ROOT), lib.DEFAULT_CONTRACT), 'utf8'))
        : {contract:'example',version:'1.0.0',db:{name:'x'},sharedTables:[{name:'users',writers:['left']}]};
    assert.deepStrictEqual(lib.validateContract(contract), []);
    assert.match(contract.version, /^\d+\.\d+\.\d+$/);
});

test('scanRepo：只扫 PHP、跳过 dist/node_modules/备份 目录', function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-xr-'));
    try {
        fs.mkdirSync(path.join(dir, 'api'));
        fs.writeFileSync(path.join(dir, 'api', 'a.php'), '<?php $s = "SELECT id FROM users";');
        fs.writeFileSync(path.join(dir, 'api', 'b.js'), 'SELECT id FROM yp');
        fs.mkdirSync(path.join(dir, 'dist'));
        fs.writeFileSync(path.join(dir, 'dist', 'c.php'), 'SELECT id FROM ypf');
        fs.mkdirSync(path.join(dir, 'api - 251231'));
        fs.writeFileSync(path.join(dir, 'api - 251231', 'd.php'), 'SELECT id FROM guji');
        fs.mkdirSync(path.join(dir, '备份系统'));
        fs.writeFileSync(path.join(dir, '备份系统', 'e.php'), 'SELECT id FROM tuijian');
        fs.writeFileSync(path.join(dir, 'root.php'), 'SELECT id FROM zuozhe');
        const scan = lib.scanRepo(dir, { dirs: ['api', 'dist', 'api - 251231', '备份系统'], rootFiles: /\.php$/i });
        assert.strictEqual(scan.files, 2);
        assert.deepStrictEqual([...scan.tables.keys()].sort(), ['users', 'zuozhe']);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
