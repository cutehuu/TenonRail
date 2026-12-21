#!/usr/bin/env node
'use strict';
/* DB 备份/恢复演练：默认只读配置/备份件并验 sha（零库写）。--confirm 需三枚环境变量齐＋两枚库名逐字含 staging 才真跑 dump→建 staging 库→restore→账漂校验；库名不含 staging 一律拒，生产库进不了这一支，连接键只读 TENONRAIL_DB_STAGING_*。 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const CONFIG = 'includes/tenonrail_db_config.php';
const EVIDENCE = 'regression/emu/evidence/db-drill-2026-10-31.json';
const BASE = 'regression/domains/db-drill-baseline.json';
const RUN_EVIDENCE = 'regression/emu/evidence/db-drill-run.json';
const STAGING_TOKEN = 'staging';
const MIN_TABLES = 2;
const DB_NAME_RE = /^[A-Za-z0-9_]+$/;
function readText(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function readJson(rel) { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function checks() {
  const c = [];
  const cfg = readText(CONFIG);
  c.push({ check: 'db-config', ok: /'host'\s*=>/.test(cfg) && /'dbname'\s*=>/.test(cfg), detail: CONFIG });
  c.push({ check: 'password-not-empty', ok: !/'password'\s*=>\s*''/.test(cfg), detail: 'config' });
  const backup = process.env.TENONRAIL_DB_BACKUP || '';
  if (!backup) c.push({ check: 'backup-missing', ok: false, detail: 'TENONRAIL_DB_BACKUP 未设' });
  else {
    const exists = fs.existsSync(backup);
    c.push({ check: 'backup-file', ok: exists, detail: exists ? backup + ' ' + fs.statSync(backup).size + 'B' : backup });
    if (exists) {
      const side = backup + '.sha256';
      const want = fs.existsSync(side) ? String(fs.readFileSync(side, 'utf8')).trim().split(/\s+/)[0] : '';
      const got = sha256(backup);
      c.push({ check: 'backup-sha', ok: !!want && want === got, detail: want ? (want === got ? 'match' : 'mismatch') : 'no-sidecar' });
    }
  }
  c.push({ check: 'confirm-gate', ok: true, detail: 'dry-run；--confirm 仅 staging 打印命令' });
  return c;
}
function baselineOf(cs) { return cs.filter(function (x) { return !x.ok; }).map(function (x) { return { check: x.check, evidence: String(x.detail || ''), expires: '2026-12-31' }; }); }
function firstLine(s) { return String(s || '').split(/\r?\n/)[0].trim(); }
function envOf(state) { return state.env || process.env; }
function spawner(state) { return state.spawn || function (bin, args, opts) { return spawnSync(bin, args, opts); }; }
/* 三档运行时解析（照在册 PHPGATE 那把的口径：TENONRAIL_MYSQL → .tools/mysql → PATH），取不到由调用方判停，不静默绿。 */
function mysqlCandidates(name, env) {
  const tail = process.platform === 'win32' ? name + '.exe' : name;
  const out = [];
  if (env.TENONRAIL_MYSQL) out.push(path.join(env.TENONRAIL_MYSQL, tail));
  out.push(path.join(ROOT, '.tools', 'mysql', 'bin', tail));
  out.push(path.join(ROOT, '.tools', 'mysql', tail));
  out.push(tail);
  return out;
}
function resolveMysql(name, state) {
  const env = envOf(state);
  const run = spawner(state);
  const cand = mysqlCandidates(name, env);
  for (let i = 0; i < cand.length; i += 1) {
    const r = run(cand[i], ['--version']);
    if (r && r.status === 0) return { bin: cand[i], version: firstLine(r.stdout) };
  }
  return { bin: '', version: '' };
}
/* 连接参数只从 TENONRAIL_DB_STAGING_* 读：口令走 MYSQL_PWD，不进命令行、不落凭据件。 */
function connArgs(env) {
  return ['-h', String(env.TENONRAIL_DB_STAGING_HOST), '-P', String(env.TENONRAIL_DB_STAGING_PORT || '3306'), '-u', String(env.TENONRAIL_DB_STAGING_USER)];
}
function childEnv(env) {
  const out = {};
  Object.keys(env).forEach(function (k) { out[k] = env[k]; });
  out.MYSQL_PWD = String(env.TENONRAIL_DB_STAGING_PASSWORD || '');
  return out;
}
function call(state, bin, args, input) {
  const r = spawner(state)(bin, args, { encoding: 'utf8', env: childEnv(envOf(state)), input: input });
  (state.calls || []).push({ bin: bin, args: args, input: input === undefined ? '' : String(input) });
  return r;
}
function selectCount(state, bin, db, table) {
  const r = call(state, bin, connArgs(envOf(state)).concat(['-N', '-B', '-e', 'SELECT COUNT(*) FROM `' + table + '`', db]));
  const m = /^(\d+)\s*$/m.exec(String((r && r.stdout) || ''));
  return { ok: !!(r && r.status === 0 && m), n: m ? Number(m[1]) : -1 };
}
function dumpTables(text) {
  const out = [];
  const re = /CREATE TABLE `([^`]+)`/g;
  let m;
  while ((m = re.exec(String(text || '')))) { if (out.indexOf(m[1]) < 0) out.push(m[1]); }
  return out;
}
function nowIso(state) { return (state.now ? new Date(state.now) : new Date()).toISOString(); }
function readRunEvidence(state) {
  const abs = path.join((state && state.root) || ROOT, RUN_EVIDENCE);
  if (!fs.existsSync(abs)) return null;
  try { return JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) { return null; }
}
function writeRunEvidence(state, record) {
  const abs = path.join((state && state.root) || ROOT, RUN_EVIDENCE);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(record, null, 2) + '\n', 'utf8');
}
/* 停点闸：三枚环境变量只是入场券，两枚库名逐字含 staging 才准动手；这一段不读 CONFIG，所以真实库连接进不来。 */
function stagingGate(state) {
  const env = envOf(state);
  const target = String(env.TENONRAIL_DB_TARGET || '');
  const src = String(env.TENONRAIL_DB_STAGING_DB || '');
  const dst = String(env.TENONRAIL_DB_STAGING_RESTORE_DB || '');
  const problems = [];
  if (env.TENONRAIL_DB_DRILL !== '1') problems.push('TENONRAIL_DB_DRILL 未置 1');
  if (target !== 'staging') problems.push('TENONRAIL_DB_TARGET 不是 staging');
  if (!String(env.TENONRAIL_DB_BACKUP || '')) problems.push('TENONRAIL_DB_BACKUP 未设');
  if (!String(env.TENONRAIL_DB_STAGING_HOST || '')) problems.push('TENONRAIL_DB_STAGING_HOST 未设');
  if (!String(env.TENONRAIL_DB_STAGING_USER || '')) problems.push('TENONRAIL_DB_STAGING_USER 未设');
  if (!String(env.TENONRAIL_DB_STAGING_PASSWORD || '')) problems.push('TENONRAIL_DB_STAGING_PASSWORD 未设（空口令不许真跑恢复）');
  if (!src) problems.push('TENONRAIL_DB_STAGING_DB（dump 源库）未设');
  if (!dst) problems.push('TENONRAIL_DB_STAGING_RESTORE_DB（恢复目标库）未设');
  [[src, 'TENONRAIL_DB_STAGING_DB'], [dst, 'TENONRAIL_DB_STAGING_RESTORE_DB']].forEach(function (p) {
    if (!p[0]) return;
    if (!DB_NAME_RE.test(p[0])) { problems.push(p[1] + ' 库名形状不合法（只许字母/数字/下划线）'); return; }
    if (p[0].indexOf(STAGING_TOKEN) < 0) problems.push(p[1] + ' 库名逐字不含 staging＝拒（防手滑指生产库）');
  });
  if (src && src === dst) problems.push('dump 源库与恢复目标库同名＝账漂校验无从对比');
  return { ok: problems.length === 0, problems: problems, src: src, dst: dst, backup: String(env.TENONRAIL_DB_BACKUP || '') };
}
/* 执行腿：dump→自己产输入件→建/重建 staging 目标库→restore→账漂校验。任一步不成即退非零且不落成功凭据。 */
function runDrill(state) {
  const env = envOf(state);
  const st = state || {};
  st.calls = st.calls || [];
  const lines = [];
  const gate = stagingGate(st);
  if (!gate.ok) {
    gate.problems.forEach(function (p) { lines.push('[STOP] 停点闸拦下：' + p + '；未执行任何库写'); });
    return { ok: false, code: 2, lines: lines, record: null, calls: st.calls };
  }
  const dumpBin = resolveMysql('mysqldump', st);
  const mysqlBin = resolveMysql('mysql', st);
  if (!dumpBin.bin || !mysqlBin.bin) {
    lines.push('[STOP] mysql 运行时三档全空（TENONRAIL_MYSQL → .tools/mysql → PATH）；未执行任何库写');
    return { ok: false, code: 2, lines: lines, record: null, calls: st.calls };
  }
  const backupPath = path.isAbsolute(gate.backup) ? gate.backup : path.join(st.root || ROOT, gate.backup);
  lines.push('[STEP] dump ' + gate.src + ' → ' + gate.backup + '（输入件由本刀自产）');
  const dump = call(st, dumpBin.bin, connArgs(env).concat(['--single-transaction', '--skip-triggers', '--quick', gate.src]));
  if (!dump || dump.status !== 0) {
    lines.push('[STOP] mysqldump 失败 exit=' + String(dump && dump.status) + '；未执行任何库写');
    return { ok: false, code: 3, lines: lines, record: null, calls: st.calls };
  }
  const dumpedAt = nowIso(st);
  fs.mkdirSync(path.dirname(backupPath), { recursive: true });
  fs.writeFileSync(backupPath, String(dump.stdout || ''), 'utf8');
  fs.writeFileSync(backupPath + '.sha256', sha256(backupPath) + '  ' + path.basename(backupPath) + '\n', 'utf8');
  const dumpList = dumpTables(String(dump.stdout || ''));
  const named = String(env.TENONRAIL_DB_STAGING_TABLES || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  const tables = named.length ? named : dumpList;
  if (tables.length < MIN_TABLES) {
    lines.push('[STOP] 账漂校验至少 ' + MIN_TABLES + ' 张表（点名 ' + named.length + '／dump 里 ' + dumpList.length + '）＝不合格，不许只打 WARN');
    return { ok: false, code: 4, lines: lines, record: null, calls: st.calls };
  }
  const dumpCounts = {};
  let countFail = false;
  tables.forEach(function (t) {
    const c = selectCount(st, mysqlBin.bin, gate.src, t);
    if (!c.ok) { countFail = true; lines.push('[STOP] 源库 ' + gate.src + ' 表 ' + t + ' 的 COUNT(*) 取不到'); }
    dumpCounts[t] = c.n;
  });
  if (countFail) return { ok: false, code: 5, lines: lines, record: null, calls: st.calls };
  lines.push('[STEP] 建/重建 staging 目标库 ' + gate.dst);
  const mk = call(st, mysqlBin.bin, connArgs(env).concat(['-e', 'DROP DATABASE IF EXISTS `' + gate.dst + '`; CREATE DATABASE `' + gate.dst + '`;']));
  if (!mk || mk.status !== 0) {
    lines.push('[STOP] 建/重建目标库 ' + gate.dst + ' 失败 exit=' + String(mk && mk.status) + '；未执行恢复');
    return { ok: false, code: 6, lines: lines, record: null, calls: st.calls };
  }
  lines.push('[STEP] restore ' + gate.backup + ' → ' + gate.dst);
  const restore = call(st, mysqlBin.bin, connArgs(env).concat([gate.dst]), fs.readFileSync(backupPath, 'utf8'));
  if (!restore || restore.status !== 0) {
    lines.push('[STOP] 恢复失败 exit=' + String(restore && restore.status) + '；凭据不落');
    return { ok: false, code: 7, lines: lines, record: null, calls: st.calls };
  }
  const restoredAt = nowIso(st);
  const counts = {};
  let drift = false;
  tables.forEach(function (t) {
    const c = selectCount(st, mysqlBin.bin, gate.dst, t);
    counts[t] = { dump: dumpCounts[t], restored: c.ok ? c.n : -1 };
    if (!c.ok || c.n !== dumpCounts[t]) {
      drift = true;
      lines.push('[RED] 账漂：表 ' + t + ' dump 侧 ' + dumpCounts[t] + ' ≠ 恢复侧 ' + (c.ok ? c.n : '取不到'));
    }
  });
  const record = {
    version: 1,
    schema: 'db-drill-run',
    scope: 'staging-only',
    runtime: { mysqldump: dumpBin.version, mysql: mysqlBin.version },
    source: { db: gate.src, tables: tables },
    target: { host: String(env.TENONRAIL_DB_STAGING_HOST), port: String(env.TENONRAIL_DB_STAGING_PORT || '3306'), user: String(env.TENONRAIL_DB_STAGING_USER), db: gate.dst },
    backup: gate.backup,
    backupSha256: sha256(backupPath),
    dumpedAt: dumpedAt,
    restoredAt: restoredAt,
    tablesChecked: tables.length,
    counts: counts,
    driftOk: !drift
  };
  if (drift) return { ok: false, code: 8, lines: lines, record: record, calls: st.calls };
  writeRunEvidence(st, record);
  lines.push('[OK] 演练通过：表 ' + tables.length + ' 张账漂一致，凭据落 ' + RUN_EVIDENCE);
  return { ok: true, code: 0, lines: lines, record: record, calls: st.calls };
}
function drillEvidence(drill) {
  const cs = checks();
  const rec = drill === undefined ? readRunEvidence({}) : drill;
  return { version: 2, at: new Date().toISOString(), checks: cs, drill: rec || null };
}
function writeEvidence(drill) {
  const out = drillEvidence(drill);
  fs.mkdirSync(path.dirname(path.join(ROOT, EVIDENCE)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, EVIDENCE), JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log('[run] checks=' + out.checks.length + ' red=' + baselineOf(out.checks).length +
    ' drill=' + (out.drill ? (out.drill.driftOk ? 'ok' : 'drift') : 'none'));
  return out;
}
function mysqlRuntimeWarn() {
  const st = {};
  if (resolveMysql('mysql', st).bin && resolveMysql('mysqldump', st).bin) return '';
  return '[WARN] 本机 mysql/mysqldump 三档全空（TENONRAIL_MYSQL → .tools/mysql → PATH）＝执行腿跑不了；--confirm 会退 2，不许当通过';
}
function main() {
  const argv = process.argv;
  if (argv.indexOf('--confirm') >= 0) {
    const target = process.env.TENONRAIL_DB_TARGET || '';
    if (process.env.TENONRAIL_DB_DRILL !== '1' || target !== 'staging' || !process.env.TENONRAIL_DB_BACKUP) {
      console.error('[STOP] 停点：需 TENONRAIL_DB_DRILL=1、TENONRAIL_DB_TARGET=staging、TENONRAIL_DB_BACKUP 三者齐全；未执行任何库写');
      process.exit(2);
    }
    const r = runDrill({});
    r.lines.forEach(function (l) { console.log(l); });
    if (argv.indexOf('--run') >= 0) writeEvidence(r.record);
    process.exit(r.ok ? 0 : r.code);
    return;
  }
  if (argv.indexOf('--run') >= 0) {
    writeEvidence(undefined);
    return;
  }
  if (argv.indexOf('--write') >= 0) {
    const cs = checks();
    fs.mkdirSync(path.dirname(path.join(ROOT, BASE)), { recursive: true });
    const out = { version: 1, 'known-red': baselineOf(cs) };
    fs.writeFileSync(path.join(ROOT, BASE), JSON.stringify(out, null, 2) + '\n');
    console.log('[write] known-red=' + out['known-red'].length);
    return;
  }
  const cs = checks();
  const base = readJson(BASE);
  const known = (base && base['known-red']) || [];
  const reds = cs.filter(function (x) { return !x.ok; });
  const fresh = reds.filter(function (r) { return !known.some(function (b) { return b && b.check === r.check; }); });
  cs.forEach(function (x) { console.log('[' + (x.ok ? 'OK' : 'RED') + '] ' + x.check + ' ' + String(x.detail || '')); });
  const warn = mysqlRuntimeWarn();
  if (warn) console.log(warn);
  console.log('[db-drill] checks=' + cs.length + ' reds=' + reds.length + ' known=' + known.length + ' fresh=' + fresh.length);
  if (fresh.length) process.exit(1);
}
if (require.main === module) main();
module.exports = { checks: checks, baselineOf: baselineOf, stagingGate: stagingGate, runDrill: runDrill, connArgs: connArgs, dumpTables: dumpTables, drillEvidence: drillEvidence, resolveMysql: resolveMysql, RUN_EVIDENCE: RUN_EVIDENCE };
