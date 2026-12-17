#!/usr/bin/env node
'use strict';
/**
 * Guard 覆盖扫描（tenonrail-guard-scan）—— 找出「能写文件但没有令牌门」的口
 *
 * 由来（2026-12-09）：
 *   《严格自查》引「前次 P2-9③：32 口里 28 无闸」，但那份清单在产品仓找不到，
 *   是二手数字。与其转述，不如自己扫一遍：谁有写能力、谁有令牌门、谁两者都没有。
 *
 * 判据（静态，可复跑）：
 *   writes   ：源码出现 writeFileSync / appendFileSync / unlinkSync / rmSync
 *   gated    ：出现 TENONRAIL_CONSOLE_TOKEN / enterAction / checkTask / console-gate
 *   hasApply ：出现 '--apply'（写操作可能在 --apply 分支后才走）
 *
 * 三档归属：
 *   A 有闸    writes && gated
 *   B 半闸    writes && !gated && hasApply      （靠 --apply 显式批准）
 *   C 裸写口  writes && !gated && !hasApply     （必须逐件定性）
 *
 * 用法：node scripts/tenonrail-guard-scan.cjs [--root=<仓>] [--json] [--self-check] [--probe [--only=scripts/入口.cjs,...]]
 * 退出码：0 无裸写口；1 有裸写口；2 用法错。
 */

const fs = require('node:fs');
const path = require('node:path');

const WRITE_RE = /writeFileSync|appendFileSync|unlinkSync|\brmSync\b/;
const GATE_RE = /TENONRAIL_CONSOLE_TOKEN|enterAction|checkTask|console-gate/;
const APPLY_RE = /--apply/;

function scanFile(abs) {
  let text = '';
  try { text = fs.readFileSync(abs, 'utf8'); } catch (e) { return null; }
  const writes = WRITE_RE.test(text);
  const gated = GATE_RE.test(text);
  const hasApply = APPLY_RE.test(text);
  if (!writes) return null;
  const grade = gated ? 'A' : (hasApply ? 'B' : 'C');
  return { writes: writes, gated: gated, hasApply: hasApply, grade: grade };
}

function scan(root) {
  const scripts = path.join(root, 'scripts');
  const rows = [];
  (function walk(d) {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); continue; }
      if (!e.name.endsWith('.cjs')) continue;
      const r = scanFile(p);
      if (r) rows.push({ rel: p.slice(root.length + 1).replace(/\\/g, '/'), grade: r.grade, gated: r.gated, hasApply: r.hasApply });
    }
  })(scripts);
  const counts = { A: 0, B: 0, C: 0 };
  rows.forEach(function (r) { counts[r.grade] = (counts[r.grade] || 0) + 1; });
  return { ok: counts.C === 0, counts: counts, rows: rows };
}

/* ── 逐件探针（2026-12-09，补 Guard 定性文档"124 顶层入口未逐个核"）────────
   对 C 档顶层入口逐件做两件事：
     ① 归属分类：按文件名前缀判"产品/运维工具"还是"机器件"（机器件才该有闸）
     ② 无参不落盘：把 scripts/ 整树复制到一次性目录，在副本里跑 node <副本件>
        （stdin 空、超时 3s），前后比对整个副本的文件清单；副本用完即删。
   必须用副本（2026-12-09 血证）：本仓存在"无参即整目录删 scripts/ 再重灌"的遗留件
   （scripts/bootstrap-from-other-project.cjs 的 main() 无参直跑，先 rmSync 掉 scripts/ 全部
   再复制）。在真树上无参跑它，3s 超时被杀时树已删光。探针的职责是发现这种口，
   不是拿真树去试——所以真树一个字节都不许被探针碰到。 */
const OPS_PREFIX = /^(deploy-|fix-|copy-|upload-|bootstrap-|extract-|inject-|add-player-|assert-|build-|check-|compare-|content-export-|export-|install-|publish-|release-|repair-|ship-|sync-|verify-)/;

function classify(rel) {
  const base = path.posix.basename(rel);
  if (rel.indexOf('scripts/lib/') === 0) return 'lib';
  if (OPS_PREFIX.test(base)) return 'ops';
  if (/^tenonrail-/.test(base)) return 'machine';
  return 'other';
}

/** 整目录快照：相对路径 + 类型 + 文件摘要（删/建/改都会变）。 */
function snapshot(dir) {
  const out = [];
  (function walk(d) {
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      const rel = path.relative(dir, p).replace(/\\/g, '/');
      if (e.isDirectory()) { out.push(rel + '/'); walk(p); }
      else {
        let sz = -1;
        try { sz = require('node:crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex'); } catch (e) { /* 已删 */ }
        out.push(rel + ':' + sz);
      }
    }
  })(dir);
  return out.sort().join('|');
}

function probeOne(root, rel) {
  const cp = require('node:child_process');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-probe-'));
  let exit = null, timedOut = false, err = '';
  try {
    if(!/^scripts\/(?:lib\/)?[\w.-]+\.cjs$/.test(rel))throw Error('入口路径有误');
    if(!process.allowedNodeEnvironmentFlags.has('--permission'))throw Error('需要支持文件权限的 Node，未执行探针');
    fs.cpSync(path.join(root, 'scripts'),path.join(dir, 'scripts'),{recursive:true,filter:p=>!fs.lstatSync(p).isSymbolicLink()});
    const target = path.join(dir, rel.split('/').join(path.sep));
    const before = snapshot(dir);
    try {
      const r = cp.spawnSync(process.execPath, ['--permission','--allow-fs-read='+dir,'--allow-fs-write='+dir,target], {
        cwd: dir, input: '', encoding: 'utf8', timeout: 3000, windowsHide: true,
        env: {SystemRoot:process.env.SystemRoot||'',TEMP:dir,TMP:dir,HOME:dir,USERPROFILE:dir,
          TENONRAIL_ARCHON_HOME:dir,TENONRAIL_PROJECT_HOME:dir,TENONRAIL_PROJECTS_FILE:path.join(dir,'registry.json')},
      });
      exit = r.status;
      if(r.stderr?.includes('ERR_ACCESS_DENIED'))err='权限拦截，未证明无副作用';
      else if(exit!==0)err=String(r.stderr||'').trim().split('\n').find(s=>/Error|失败|未通过/.test(s))?.slice(0,100)||'';
      if (r.error && r.error.code === 'ETIMEDOUT') timedOut = true;
      if (r.error && r.error.code !== 'ETIMEDOUT') err = String(r.error.message || '').slice(0, 60);
    } catch (e) { err = String((e && e.message) || e).slice(0, 60); }
    const after = snapshot(dir);
    const was=new Set(before.split('|')),now=new Set(after.split('|'));
    const changes=[...new Set([...now].filter(x=>!was.has(x)).concat([...was].filter(x=>!now.has(x))).map(x=>x.split(':')[0]))];
    return { rel, exit, timedOut, err, dirty:after!==before, changes:changes.slice(0,30), cls:classify(rel) };
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 一次性副本，删不掉不影响判据 */ }
  }
}

function probe(root,only) {
  const r = scan(root);
  const targets = r.rows.filter(function (x) {
    return x.grade === 'C' && x.rel.indexOf('scripts/') === 0 && x.rel.indexOf('scripts/lib/') !== 0;
  });
  const jobs=only||targets.map(x=>x.rel);
  if(!jobs.length||jobs.some(rel=>!/^scripts\/[\w.-]+\.cjs$/.test(rel)||!fs.existsSync(path.join(root,rel))))throw Error('没有可执行的指定入口');
  const rows=jobs.map(rel=>probeOne(root,rel));
  const summary = { total: rows.length, dirty: 0, timedOut: 0, byClass: {} };
  rows.forEach(function (x) {
    if (x.dirty) summary.dirty++;
    if (x.timedOut) summary.timedOut++;
    summary.byClass[x.cls] = (summary.byClass[x.cls] || 0) + 1;
  });
  summary.machineGradeC = rows.filter(function (x) { return x.cls === 'machine'; }).map(function (x) { return x.rel; });
  summary.dirtyRows = rows.filter(function (x) { return x.dirty; }).map(function (x) { return x.rel; });
  return { counts: r.counts, summary, rows };
}

function selfCheck() {
  const checks = [];
  const ck = function (n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading == null ? '' : reading).slice(0, 70) }); };
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-guardscan-'));
  try {
    const s = path.join(tmp, 'scripts', 'lib');
    fs.mkdirSync(s, { recursive: true });
    fs.writeFileSync(path.join(s, 'a.cjs'), 'require("fs").writeFileSync("x","y"); if (process.env.TENONRAIL_CONSOLE_TOKEN) {}', 'utf8');
    fs.writeFileSync(path.join(s, 'b.cjs'), 'require("fs").appendFileSync("x","y"); // 只有 --apply 时走', 'utf8');
    fs.writeFileSync(path.join(s, 'c.cjs'), 'require("fs").unlinkSync("x");', 'utf8');
    fs.writeFileSync(path.join(s, 'd.cjs'), 'console.log(1); /* 只读 */', 'utf8');
    /* 无参即删树的破坏件：必须被判 dirty，且只毁副本、不碰被探的仓 */
    fs.writeFileSync(path.join(s, 'boom.cjs'),
      'const fs=require("fs"),p=require("path");fs.rmSync(p.join(__dirname,".."),{recursive:true,force:true});', 'utf8');
    const r = scan(tmp);
    ck('有令牌门判 A', r.rows.some(function (x) { return x.rel.endsWith('a.cjs') && x.grade === 'A'; }));
    ck('有 --apply 判 B', r.rows.some(function (x) { return x.rel.endsWith('b.cjs') && x.grade === 'B'; }));
    ck('裸写口判 C', r.rows.some(function (x) { return x.rel.endsWith('c.cjs') && x.grade === 'C'; }));
    ck('只读件不入表', !r.rows.some(function (x) { return x.rel.endsWith('d.cjs'); }));
    ck('有 C 时 ok=false', r.ok === false);
    ck('计数正确', r.counts.A === 1 && r.counts.B === 1 && r.counts.C === 2, JSON.stringify(r.counts));
    ck('归属分类有区分力', classify('scripts/deploy-local-env.cjs') === 'ops'
      && classify('scripts/tenonrail-machine-edit.cjs') === 'machine'
      && classify('scripts/lib/x.cjs') === 'lib');
    const boom = probeOne(tmp, 'scripts/lib/boom.cjs');
    ck('无参删树判 dirty（副本隔离）', boom.dirty === true);
    ck('探针不碰被探仓（真件仍在）', fs.existsSync(path.join(tmp, 'scripts', 'lib', 'a.cjs')) === true);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 夹具不构成判据 */ }
  }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main(argv) {
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
    console.log('[Guard 扫描] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    return r.ok ? 0 : 1;
  }
  const rootArg = (argv.find(function (a) { return a.indexOf('--root=') === 0; }) || '').slice(7);
  const root = rootArg ? path.resolve(rootArg) : path.resolve(__dirname, '..');
  if (argv.indexOf('--probe') >= 0) {
    const filter=argv.find(a=>a.startsWith('--only='));
    const p=probe(root,filter?filter.slice(7).split(','):null);
    if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify(p, null, 2)); return 0; }
    console.log('[Guard 逐件探针] 仓=' + root);
    console.log('  顶层 C 入口 ' + p.summary.total + ' 个；归属 ' + JSON.stringify(p.summary.byClass));
    console.log('  无参落盘 ' + p.summary.dirty + ' 个；超时 ' + p.summary.timedOut + ' 个');
    console.log('  无参落盘明细：' + (p.summary.dirtyRows.length ? p.summary.dirtyRows.join('；') : '无'));
    console.log('  机器件 C 档（该拦却漏拦的候选）：' + (p.summary.machineGradeC.length ? p.summary.machineGradeC.join('；') : '无'));
    p.rows.forEach(function (x) {
      console.log('  ' + (x.dirty ? 'DIRTY' : 'clean') + '  ' + x.cls + '  exit=' + x.exit + '  ' + x.rel);
    });
    return 0;
  }
  const r = scan(root);
  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({ counts: r.counts, rows: r.rows }, null, 2));
    return r.ok ? 0 : 1;
  }
  console.log('[Guard 扫描] 仓=' + root);
  console.log('  A 有闸（写+令牌门）      ' + r.counts.A);
  console.log('  B 半闸（写+--apply）     ' + r.counts.B);
  console.log('  C 裸写口（写，无门无批准）' + r.counts.C);
  if (r.counts.C) {
    console.log('  C 档明细：');
    r.rows.filter(function (x) { return x.grade === 'C'; }).slice(0, 40).forEach(function (x) { console.log('    ' + x.rel); });
    if (r.counts.C > 40) console.log('    …共 ' + r.counts.C + ' 个');
  }
  return r.ok ? 0 : 1;
}

module.exports = { scan: scan, probe: probe, classify: classify, selfCheck: selfCheck };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
