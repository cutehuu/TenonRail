#!/usr/bin/env node
'use strict';
/**
 * 本地回归执行·分片并行（2026-11-11 EVOLVE-2，第六步「clean 并行化」）
 *
 * 病灶：`runSuites` 是串行 for 循环，573 套件一个进程跑完，9–10 分钟；
 * 而其中真正会**写文件**的只有几十把——大多数是纯读判据，天然可并行。
 *
 * 做法：
 *   1. 调正式执行器的 --print-selection，由套件机按本轮范围选出名单；
 *   2. 根据在册串行套件和本轮入选套件的源码，决定哪些需要**串行跑一个子进程**；
 *   3. 其余按 N 片切给 N 个子进程并行跑；
 *   4. 父进程只做合并与汇总：任一片有 FAIL 即整体 FAIL，退出码 1；汇总行数对不上也判红。
 *
 * 为什么用子进程而不是进程内并发：套件大量用 execSync/spawnSync（阻塞），
 * 单线程里并发只是排队，必须多进程才真的省墙钟。
 *
 * 用法：
 *   node scripts/tenonrail-local-parallel.cjs                 按影响面选择，默认 4 片
 *   node scripts/tenonrail-local-parallel.cjs --plan         只看执行名单
 *   node scripts/tenonrail-local-parallel.cjs --full --shards=6
 *   node scripts/tenonrail-local-parallel.cjs --regen-serial --dry-run  查看当前串行候选
 *   node scripts/tenonrail-local-parallel.cjs --only=local/a,local/b   只跑指定套件（调试）
 *
 * 退出码：0 全绿；1 有红；2 前置不满足（名单拿不到／片数与名单不符）。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SERIAL_FILE = path.join(ROOT, 'regression', 'manifests', 'serial-suites.json');
const OUT_DIR = path.join(ROOT, '.tmp-reads');
const WRITE_RE = /\.(?:writeFileSync|appendFileSync|rmSync|rmdirSync|mkdirSync|copyFileSync|renameSync)\s*\(/;

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  return '';
}

function listSuites(argv = []) {
  const selection = argv.filter(function (a) {
    return a === '--full' || /^(?:--only|--rail|--changed-file)=/.test(a);
  });
  const r = spawnSync(process.execPath,
    [path.join('regression', 'run.cjs'), 'local', '--print-selection'].concat(selection), {
      cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
  const m = /^TENONRAIL_SELECTION=(\[.*\])$/m.exec(String(r.stdout || ''));
  if (r.status !== 0 || !m) {
    throw new Error('套件机未给出有效执行名单：' + String(r.stderr || r.error || r.stdout || '').trim().slice(0, 800));
  }
  const ids = JSON.parse(m[1]).map(function (name) {
    return /^(local|locks|domains)\//.test(name) ? name : 'local/' + name;
  });
  if (new Set(ids).size !== ids.length) throw new Error('套件机名单里有重复身份');
  return ids;
}

function scanSerial(root, selection) {
  const dir = path.join(root,'regression','local');
  const names = selection || fs.readdirSync(dir,{withFileTypes:true}).filter(entry=>entry.isFile())
    .map(entry=>entry.name).filter(name=>name.endsWith('.cjs'))
    .sort().map(name=>'local/'+name.slice(0,-4));
  return names.filter(id=>{
    if (!/^local\/[^/\\:]+$/.test(id)) return false;
    const file = path.join(dir,id.slice(6)+'.cjs');
    const entry = fs.lstatSync(file,{throwIfNoEntry:false});
    return !!entry?.isFile() && WRITE_RE.test(fs.readFileSync(file,'utf8'));
  });
}

function serialSelection(list) {
  const configured = JSON.parse(fs.readFileSync(SERIAL_FILE,'utf8')).serial;
  if (!Array.isArray(configured) || configured.some(id=>typeof id!=='string')) {
    throw Error('串行套件清单不完整');
  }
  return new Set([...configured,...scanSerial(ROOT,list)]);
}

function splitEven(list, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push([]);
  list.forEach(function (x, i) { out[i % n].push(x); });
  return out.filter(function (g) { return g.length; });
}

function runShard(name, names, logFile) {
  return new Promise(function (resolve) {
    const fd = fs.openSync(logFile, 'w');
    const child = spawn(process.execPath, [path.join('regression', 'run.cjs'), 'local', '--only=' + names.join(',')], {
      cwd: ROOT,
      env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }),
      stdio: ['ignore', fd, fd],
    });
    const t0 = Date.now();
    child.on('error', function (error) {
      fs.closeSync(fd);
      resolve({ name: name, code: 2, ms: Date.now() - t0, suites: 0, asserts: 0,
        failLines: [error.message], log: logFile });
    });
    child.on('exit', function (code) {
      try { fs.closeSync(fd); } catch (e) { void e; }
      const text = (function () { try { return fs.readFileSync(logFile, 'utf8'); } catch (e) { return ''; } })();
      const pass = (/\[regression\] pass=(\d+) suites=(\d+)/.exec(text) || [0, 0, 0]);
      const fails = text.split(/\r?\n/).filter(function (l) { return /^\[regression\] FAIL list/.test(l); });
      resolve({
        name: name,
        code: code,
        ms: Date.now() - t0,
        suites: Number(pass[2] || 0),
        asserts: Number(pass[1] || 0),
        failLines: fails,
        log: logFile,
      });
    });
  });
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help')) {
    console.log('tenonrail-local-parallel.cjs [--plan] [--full] [--only=a,b] [--rail=ship] [--changed-file=path] [--shards=4] | --regen-serial --dry-run');
    return;
  }
  if (argv.includes('--regen-serial')) {
    if (argv.length!==2 || !argv.includes('--dry-run')) {
      console.error('[BLOCKED] 串行候选按本轮套件当场计算。用 --regen-serial --dry-run 查看。');
      process.exitCode = 7;
      return;
    }
    console.log(JSON.stringify({serial:scanSerial(ROOT)},null,2));
    return;
  }
  const shards = Number(argVal(argv, 'shards') || 4);
  if (!Number.isSafeInteger(shards) || shards < 1) {
    console.error('[parallel] --shards 需要正整数');
    process.exit(2);
  }
  const list = listSuites(argv);
  if (argv.includes('--plan')) {
    console.log('TENONRAIL_PARALLEL_SELECTION=' + JSON.stringify(list));
    return;
  }
  if (!list.length) {
    console.error('[parallel] 名单为空——不许当绿');
    process.exit(2);
  }
  const serialSet = serialSelection(list);
  const serial = list.filter(function (n) { return serialSet.has(n); });
  const parallel = list.filter(function (n) { return !serialSet.has(n); });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const runOutput = fs.mkdtempSync(path.join(OUT_DIR, 'parallel-'));
  console.log('[parallel] 名单 ' + list.length + ' 把：串行 ' + serial.length + ' 把／并行 ' + parallel.length
    + ' 把 × ' + shards + ' 片');

  const groups = splitEven(parallel, shards);
  const t0 = Date.now();
  const jobs = groups.map(function (g, i) {
    return runShard('p' + (i + 1), g, path.join(runOutput, 'shard-p' + (i + 1) + '.log'));
  });
  /* 串行那一组与并行同时起跑没意义（它可能改别人正在读的文件）——等并行全完再跑 */
  const parResults = await Promise.all(jobs);
  const serResult = serial.length
    ? await runShard('serial', serial, path.join(runOutput, 'shard-serial.log'))
    : null;
  const all = parResults.concat(serResult ? [serResult] : []);
  const totalMs = Date.now() - t0;

  all.forEach(function (r) {
    console.log('[parallel] ' + r.name.padEnd(7) + ' ' + (r.code === 0 ? 'ok  ' : 'FAIL')
      + ' ' + (r.ms / 1000).toFixed(1) + 's  suites=' + r.suites + ' pass=' + r.asserts);
    if (r.code !== 0) r.failLines.forEach(function (l) { console.log('           ' + l); });
  });
  const suites = all.reduce(function (n, r) { return n + r.suites; }, 0);
  const asserts = all.reduce(function (n, r) { return n + r.asserts; }, 0);
  const bad = all.filter(function (r) { return r.code !== 0; });
  console.log('[parallel] 合计 ' + (totalMs / 1000).toFixed(1) + 's  套件 ' + suites + '/' + list.length
    + '  断言 ' + asserts + '  ' + (bad.length ? '红 ' + bad.length + ' 片' : '全绿'));
  if (suites !== list.length) {
    console.log('[parallel] 计数不符：' + suites + ' != ' + list.length + '（有片少跑/多跑，判红）');
    process.exit(1);
  }
  process.exit(bad.length ? 1 : 0);
}

module.exports = { listSuites: listSuites };

if (require.main === module) {
  main().catch(function (e) {
    console.error('[parallel] fatal: ' + ((e && e.message) || e));
    process.exit(1);
  });
}
