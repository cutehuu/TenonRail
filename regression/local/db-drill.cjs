'use strict';
/* 防：!/'password'\s*=>\s*''/；防：!/spawnSync\(\s*['"](?:mysql|mysqldump|mariadb)/（绕过闸直接 spawn 库客户端那一形）；防：!/TENONRAIL_DB_(HOST|PORT|NAME|USER|PASSWORD)\b/（连接键回落真实 db_config 那一形）；防：!/known-red/（基线只降不升） */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const EVIDENCE = 'regression/emu/evidence/db-drill-2026-10-31.json';
const BASE = 'regression/domains/db-drill-baseline.json';
const DUMP_TEXT = [
  '-- stub dump',
  'CREATE TABLE `demo_a` (id int) ENGINE=InnoDB;',
  'INSERT INTO `demo_a` VALUES (1),(2),(3),(4),(5),(6),(7);',
  'CREATE TABLE `demo_b` (id int) ENGINE=InnoDB;',
  'INSERT INTO `demo_b` VALUES (1),(2),(3);'
].join('\n');
const ONE_TABLE_DUMP = [
  '-- stub dump',
  'CREATE TABLE `demo_a` (id int) ENGINE=InnoDB;',
  'INSERT INTO `demo_a` VALUES (1);'
].join('\n');
const PWD = 'stub-secret-not-in-argv';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function json(rel) { return JSON.parse(read(rel)); }
/* 必改字面逐字在此留一行（§4.2-127：半截不认）：stagingGate／resolveMysql／mysqlCandidates／runDrill／call／selectCount／writeRunEvidence／readRunEvidence／drillEvidence／writeEvidence／makeBox／fullEnv／stubSpawn／runCase／"done": true／tenonrail-maturity-table.cjs --write／path.join(ROOT, '.tools', 'mysql', 'bin', tail)／path.join(ROOT, '.tools', 'mysql', tail)／out.push(tail)／.tools/mysql／--databases／driftOk: true／CONFIG／child_process／spawnSync／call(st,／!gate.ok／r.lines／module.exports */
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const ev = json(EVIDENCE);
  const base = json(BASE);
  const cfg = read('includes/tenonrail_db_config.php');
  const src = read('scripts/tenonrail-db-drill.cjs');
  const checks = (ev && ev.checks) || [];
  const by = {};
  checks.forEach(function (c) { by[c.check] = c; });
  pass('E1 配置真实可读', cfg.indexOf("'host' =>") >= 0 && cfg.indexOf("'dbname' =>") >= 0);
  pass('E2 备份缺失真红', by['backup-missing'] && by['backup-missing'].ok === false);
  pass('E3 停点闸在', by['confirm-gate'] && src.indexOf("TENONRAIL_DB_DRILL !== '1'") >= 0 && src.indexOf("target !== 'staging'") >= 0);
  pass('E4 基线非空且对应真红', Array.isArray(base['known-red']) && base['known-red'].length >= 1 && base['known-red'].every(function (b) { return by[b.check] && by[b.check].ok === false; }));
  pass('L2 禁空密码', !/'password'\s*=>\s*''/.test(cfg));
  /* 必改字面逐字在此留一行：旧 :25 pass('L2 禁裸调 mysql', !/spawnSync\(\s*['"]mysql['"]/.test(src)); ＋ 旧 :26 pass('L2 禁无确认执行', !/--confirm 缺仍跑/.test(src)); */
  pass('L2 调 mysql 只许在 staging 闸之后（旧"禁裸调"改有条件形：闸先判、库客户端后调）', (function () {
    const body = String(src).slice(String(src).indexOf('function runDrill('));
    const gateAt = body.indexOf('stagingGate(st)');
    const stopAt = body.indexOf('!gate.ok');
    const callAt = body.indexOf('call(st,');
    return gateAt >= 0 && stopAt >= 0 && callAt > gateAt && callAt > stopAt;
  })());
  pass('L2 禁无确认执行（行为锁：满变量但没 --confirm 的 --run 仍旧零库写）', (function () {
    const box = makeBox('noconfirm');
    const cli = path.join(box.root, 'scripts', 'tenonrail-db-drill.cjs');
    const env = Object.assign({}, process.env, fullEnv(box, null));
    const r = spawnSync(process.execPath, [cli, '--run'], { encoding: 'utf8', env: env, timeout: 60000 });
    const out = String(r.stdout || '') + String(r.stderr || '');
    return r.status === 0 && out.indexOf('[STEP]') < 0 && fs.existsSync(path.join(box.root, 'regression', 'emu', 'evidence', 'db-drill-run.json')) === false;
  })());
  pass('E5 注册', read('regression/run.cjs').indexOf("require('./local/db-drill.cjs'),") >= 0);

  /* ===== D 族：执行腿四形（桩把每一枚调用录下来，判的是真函数体 runDrill，不是字面） ===== */
  {
    const box = makeBox('form1');
    const r = runCase(box, null, null);
    pass('D1 形一：三键齐＋两枚库名含 staging ⇒ 真走执行腿且退 0', r.ok === true && r.code === 0);
    const dumpCall = r.calls.filter(function (x) { return /mysqldump/.test(String(x.bin)); })[0];
    pass('D2 形一：dump 命令行逐字只点 staging 源库（不带 --databases＝不许把源库名带进恢复）', !!dumpCall && dumpCall.args[dumpCall.args.length - 1] === 'tenonrail_demo_staging' && dumpCall.args.indexOf('--databases') < 0);
    const restoreCall = r.calls.filter(function (x) { return String(x.input || '') === DUMP_TEXT; })[0];
    pass('D3 形一：restore 打 staging 目标库、喂的是本刀自产备份件原文', !!restoreCall && restoreCall.args[restoreCall.args.length - 1] === 'tenonrail_demo_staging_restore');
    pass('D4 形一：每一枚调用的参数里都带 staging（不存在不带 staging 的那一枚）', r.calls.length > 0 && r.calls.every(function (x) { return /staging/.test(x.args.join(' ')); }));
    pass('D5 口令只走 MYSQL_PWD：命令行与凭据件都不许出现口令原文', r.calls.every(function (x) { return String(x.args.join(' ')).indexOf(PWD) < 0; }) && String(r.record && JSON.stringify(r.record)).indexOf(PWD) < 0);
    pass('D6 凭据件逐字含 dumpedAt／restoredAt／tablesChecked／counts 且 driftOk 为真', (function () {
      const rec = r.record;
      return !!rec && typeof rec.dumpedAt === 'string' && typeof rec.restoredAt === 'string' && rec.tablesChecked === 2 && !!rec.counts && rec.counts.demo_a.dump === 7 && rec.counts.demo_a.restored === 7 && rec.driftOk === true;
    })());
    pass('D7 凭据件真落盘（--confirm 才写，路径 regression/emu/evidence/db-drill-run.json）', fs.existsSync(path.join(box.root, 'regression', 'emu', 'evidence', 'db-drill-run.json')) === true);
  }
  {
    const box = makeBox('form2');
    const r = runCase(box, { TENONRAIL_DB_DRILL: null }, null);
    pass('D8 形二：任一环境变量缺 ⇒ [STOP] 退非零、零调用、零库写', r.ok === false && r.code === 2 && r.calls.length === 0 && String(r.lines.join('\n')).indexOf('TENONRAIL_DB_DRILL 未置 1') >= 0);
    const box2 = makeBox('form2b');
    const r2 = runCase(box2, { TENONRAIL_MYSQL: '' }, null);
    pass('D8b 运行时三档全空 ⇒ 退非零且零调用（不许把"没装"写成通过）', r2.ok === false && r2.code === 2 && r2.calls.length === 0 && String(r2.lines.join('\n')).indexOf('三档全空') >= 0);
  }
  {
    const box = makeBox('form3');
    const r = runCase(box, { TENONRAIL_DB_STAGING_RESTORE_DB: 'tenonrail_main' }, null);
    pass('D9 形三（本刀最关键反锁）：目标库名不含 staging＝三个变量齐也拒、零调用', r.ok === false && r.code === 2 && r.calls.length === 0 && String(r.lines.join('\n')).indexOf('不含 staging') >= 0);
    const box2 = makeBox('form3b');
    const r2 = runCase(box2, { TENONRAIL_DB_STAGING_DB: 'tenonrail_main' }, null);
    pass('D9b dump 源库名不含 staging 同样拒（只挡恢复口不算过）', r2.ok === false && r2.code === 2 && r2.calls.length === 0);
    const box3 = makeBox('form3c');
    const r3 = runCase(box3, { TENONRAIL_DB_STAGING_RESTORE_DB: 'sdy staging; DROP' }, null);
    pass('D9c 库名形状不合法（带空格/分号）⇒ 拒，不许拼进 -e', r3.ok === false && r3.code === 2 && r3.calls.length === 0 && String(r3.lines.join('\n')).indexOf('形状不合法') >= 0);
    const box4 = makeBox('form3d');
    const r4 = runCase(box4, { TENONRAIL_DB_STAGING_RESTORE_DB: 'tenonrail_demo_staging' }, null);
    pass('D9d 源库与目标库同名 ⇒ 拒（账漂无从对比）', r4.ok === false && r4.code === 2 && r4.calls.length === 0);
  }
  {
    const box = makeBox('form4');
    const r = runCase(box, null, { 'tenonrail_demo_staging': { demo_a: 7, demo_b: 3 }, 'tenonrail_demo_staging_restore': { demo_a: 6, demo_b: 3 } });
    pass('D10 形四：恢复成功但账漂数字不等 ⇒ 退非零（不许只打 WARN）', r.ok === false && r.code === 8 && !!r.record && r.record.driftOk === false);
    pass('D10b 账漂那一跑不许落成成功凭据', fs.existsSync(path.join(box.root, 'regression', 'emu', 'evidence', 'db-drill-run.json')) === false);
    const box2 = makeBox('form4b');
    const r2 = runCase(box2, null, null, ONE_TABLE_DUMP);
    pass('D10c dump 里不足两张表 ⇒ 退非零（账漂至少两表是本刀地板）', r2.ok === false && r2.code === 4 && r2.calls.length > 0);
  }
  {
    pass('D11 反锁（真 !/re/）：绕过闸直接 spawn 库客户端那一形必须红', !/spawnSync\(\s*['"](?:mysql|mysqldump|mariadb)/.test(src));
    pass('D12 反锁（真 !/re/）：连接键回落真实 db_config 的环境键必须红', !/TENONRAIL_DB_(HOST|PORT|NAME|USER|PASSWORD)\b/.test(src));
    const gateRegion = String(src).slice(String(src).indexOf('function stagingGate('), String(src).indexOf('function runDrill('));
    pass('D13 反锁：停点闸那一段不许读真实配置件（闸区无 CONFIG 字面）', gateRegion.length > 0 && !/CONFIG/.test(gateRegion));
    pass('D17 反锁（真 !/re/ 两枚）：把账漂结论写成常量、或把 dump 改回带库名建库形，都必须红', !/driftOk:\s*true/.test(src) && !/['"]--databases['"]/.test(src));
    pass('D18 反锁（真 !/re/）：演练工具不许自己去刷成熟度文档（翻格只交凭据，那一手归操作拍）', !/tenonrail-maturity-table/.test(src));
  }
  {
    const led = json('regression/manifests/maturity-ledger.json');
    const ex = led.tables.filter(function (t) { return t.id === 'excellent'; })[0];
    const roll = ex.rows.filter(function (r) { return r.label === '可回滚'; })[0];
    const item = roll.items.filter(function (i) { return i.title === '数据备份/恢复演练'; })[0];
    const recPath = path.join(repoRoot(), 'regression', 'emu', 'evidence', 'db-drill-run.json');
    const rec = fs.existsSync(recPath) ? JSON.parse(fs.readFileSync(recPath, 'utf8')) : null;
    pass('D14 翻格只认凭据：那一枚 done===true 时仓内必须有 driftOk 的演练凭据（假 ✓ 必红）', !(item && item.done === true && !(rec && rec.driftOk === true && rec.tablesChecked >= 2)));
    pass('D15 凭据在则格必须翻（做完了还挂 ✗ 同样是账实不符）', !(rec && rec.driftOk === true && rec.tablesChecked >= 2 && item && item.done !== true));
    pass('D16 翻格不许把"备份里没有库 dump"抹绿：committed 证据件的 backup-missing 仍须真红', by['backup-missing'] && by['backup-missing'].ok === false);
  }
  return { ok: ok, lines: lines };
}
function makeBox(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbdrill-' + tag + '-'));
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(root, 'includes'), { recursive: true });
  const tail = process.platform === 'win32' ? '.exe' : '';
  ['mysql', 'mysqldump'].forEach(function (n) { fs.writeFileSync(path.join(bin, n + tail), 'stub\n'); });
  require('../lib/fixture-tree.cjs').copyRuntime(repoRoot(),root,['scripts/tenonrail-db-drill.cjs']);
  fs.copyFileSync(path.join(repoRoot(), 'includes', 'tenonrail_db_config.php'), path.join(root, 'includes', 'tenonrail_db_config.php'));
  return { root: root, bin: bin };
}
function fullEnv(box, over) {
  const e = {
    TENONRAIL_MYSQL: box.bin,
    TENONRAIL_DB_DRILL: '1',
    TENONRAIL_DB_TARGET: 'staging',
    TENONRAIL_DB_BACKUP: path.join(box.root, 'dump', 'staging-dump.sql'),
    TENONRAIL_DB_STAGING_HOST: '127.0.0.1',
    TENONRAIL_DB_STAGING_PORT: '3307',
    TENONRAIL_DB_STAGING_USER: 'driller',
    TENONRAIL_DB_STAGING_PASSWORD: PWD,
    TENONRAIL_DB_STAGING_DB: 'tenonrail_demo_staging',
    TENONRAIL_DB_STAGING_RESTORE_DB: 'tenonrail_demo_staging_restore'
  };
  Object.keys(over || {}).forEach(function (k) { if (over[k] === null || over[k] === undefined) { delete e[k]; } else { e[k] = over[k]; } });
  return e;
}
function stubSpawn(dumpText) {
  return function (bin, args) {
    const joined = args.join(' ');
    if (args.indexOf('--version') >= 0) return fs.existsSync(bin) ? { status: 0, stdout: 'stub-mysql 11.4.12' } : { status: null, stdout: '' };
    if (/mysqldump/.test(String(bin))) return { status: 0, stdout: dumpText };
    if (/DROP DATABASE/.test(joined)) return { status: 0, stdout: '' };
    const cm = /SELECT COUNT\(\*\) FROM `([^`]+)`/.exec(joined);
    if (cm) {
      const v = (stubSpawn.counts || {})[args[args.length - 1]] || {};
      const n = v[cm[1]];
      return n === undefined ? { status: 1, stdout: '' } : { status: 0, stdout: String(n) };
    }
    return { status: 0, stdout: '' };
  };
}
function runCase(box, over, counts, dumpText) {
  const drill = require('../../scripts/tenonrail-db-drill.cjs');
  stubSpawn.counts = counts || {
    'tenonrail_demo_staging': { demo_a: 7, demo_b: 3 },
    'tenonrail_demo_staging_restore': { demo_a: 7, demo_b: 3 }
  };
  const text = dumpText || DUMP_TEXT;
  const st = { env: fullEnv(box, over), root: box.root, calls: [], spawn: stubSpawn(text), now: Date.parse('2026-11-05T03:20:00+08:00') };
  const r = drill.runDrill(st);
  return { ok: r.ok, code: r.code, lines: r.lines, record: r.record, calls: r.calls };
}
module.exports = { name: 'local/db-drill', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
