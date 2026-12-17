#!/usr/bin/env node
'use strict';
/**
 * 读集清账机（2026-11-25 主人令：164 把不可证补实 → 按线分开）
 *
 * 病：`suite-labels.json` 里有一批套件 reads 为空／只声明自身 ⇒ clean 分线判
 *     unknown，全算进 product 侧保守重跑。根因两层（实录取证，见手册）：
 *     ① 写回口径曾用 dump.suites（含 existsSync 探查），把真读淹成「宽读者」；
 *     ② 账上的 selfOnly 跟不上现网真实读（admin-heart 实录 4 个产品文件）。
 *
 * 三模式（可分次跑，互不依赖；每把单独起进程，避免 require.cache 串味漏读）：
 *   --fills   逐把 --record-reads，只取 dump.read 真内容读写回（1..400 条），
 *             宽读者／空读／红件／无货架如实登记，绝不伪造 reads；
 *   --lines   给真读 >400 的宽读者按实录判 product/machine/hygiene 并写显式 line，
 *             只认三枚举，空读/红件不写标签（不许洗白不可证）；
 *   --stale   修 reads 里指向已消失文件的路径：能在 docs/历史方案/ 找到同名归档的改指，
 *             找不到的一律剔除；只动失效路径。
 *
 * 默认全局不可证由账上现算（无 reads 或 reads 只认自身），不写死任何套件数。
 *   --only=<套件>   只处理指定套件（三模式通用）
 *   预览在标准输出返回报告。点名写入经中控账本馆，回执内含逐套件变更。
 *   node scripts/tenonrail-reads-clear.cjs --capture=<套件> 实跑套件并输出同一提交的完成回执、文件和 SHA-256。
 *   录制用普通套件进程。账本馆核验文件并更新标签。
 *
 *   node scripts/tenonrail-console.cjs 账本馆 reads-clear --fills --from=<录制返回的相对路径> --sha256=<实录摘要> --apply --exec
 *   node scripts/tenonrail-console.cjs 账本馆 reads-clear --lines --from=<录制返回的相对路径> --sha256=<实录摘要> --apply --exec
 *   node scripts/tenonrail-console.cjs 账本馆 reads-clear --stale --apply --exec
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const LABELS = path.join(ROOT, 'regression', 'suite-labels.json');
const RUNNER = path.join(ROOT, 'regression', 'run.cjs');
const DUMP_ROOT = path.join(ROOT, '.tmp-reads', 'clear');
const SS = require(path.join(ROOT, 'scripts', 'tenonrail-suite-reads.cjs'));

const P = /^(content|api|includes|mobile|pay|download|share|legal)\//;
const M = /^(scripts|regression)\//;
const H = /^(docs\/|AGENTS\.md|\.cursor\/)/;
const CAP = 400;

function argvAll(argv, name) {
  const p = '--' + name + '=';
  return argv.filter(function (a) { return a.indexOf(p) === 0; }).map(function (a) { return a.slice(p.length).trim(); });
}
function selectedSuite(only, name) {
  const bare = name.replace(/^local\//, '');
  return !only.length || only.some(value => value.replace(/^local\//,'') === bare);
}

function actualReads(dump, name) {
  const source = Object.hasOwn(dump,'read') ? dump.read : dump.suites;
  return Array.isArray(source?.[name]) ? source[name] : [];
}

function emitReport(report) { process.stdout.write(JSON.stringify(report,null,2)+'\n'); }

function writeLabels(labels, original) {
  const target=path.join(fs.realpathSync(ROOT),'regression','suite-labels.json');
  if (path.relative(target,fs.realpathSync(target)) || !fs.lstatSync(target).isFile()) throw Error('标签表必须是本项目普通文件');
  const lock=target+'.reads.lock';
  const fd=fs.openSync(lock,'wx');
  const tmp=target+'.'+require('node:crypto').randomUUID()+'.tmp';
  try {
    if (fs.readFileSync(target,'utf8')!==original) throw Error('标签表已经变化，需要按当前读数重算');
    if (JSON.stringify(labels)===JSON.stringify(JSON.parse(original))) return;
    const sorted=Object.fromEntries(Object.keys(labels).sort().map(k=>[k,labels[k]]));
    const eol=original.includes('\r\n')?'\r\n':'\n';
    fs.writeFileSync(tmp,JSON.stringify(sorted,null,2).replaceAll('\n',eol)+eol,{flag:'wx',flush:true});
    fs.renameSync(tmp,target);
  } finally {
    try { try { fs.unlinkSync(tmp); } catch(e) { if(e.code!=='ENOENT') throw e; } }
    finally { fs.closeSync(fd); fs.unlinkSync(lock); }
  }
}

function headNow() {
  try { return cp.execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim(); }
  catch (e) { return ''; }
}

/* ---- 模式一：补实 reads ---- */
function targets(labels) {
  return Object.keys(labels).filter(function (n) {
    const r = Array.isArray(labels[n].reads) ? labels[n].reads : [];
    return !stripSelf(r,n).length;
  }).sort();
}
function shelfNames(name) {
  const args=[RUNNER,'local','--list'];
  if (name) args.push('--only='+name);
  const r = cp.spawnSync(process.execPath,args, {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000
  });
  const m = /TENONRAIL_LIST=(\[[\s\S]*?\])/.exec(String(r.stdout || ''));
  if (r.status !== 0 || !m) throw new Error('取不到货架：run.cjs local --list 失败');
  return JSON.parse(m[1]);
}
function shelfOf(n, shelf) {
  if (shelf.indexOf(n) >= 0) return n;
  if (shelf.indexOf('local/' + n) >= 0) return 'local/' + n;
  return '';
}
function stripSelf(reads, n) {
  const base = String(n).replace(/^local\//, '');
  const self = ['regression/local/' + base + '.cjs', 'regression/locks/' + base + '.cjs'];
  return reads.filter(function (x) { return self.indexOf(x) < 0; });
}
function ensureDumpDir() {
  const expected=path.join(fs.realpathSync(ROOT),'.tmp-reads','clear');
  for (const dir of [path.dirname(expected),expected]) {
    try { fs.mkdirSync(dir); } catch(e) { if(e.code!=='EEXIST') throw e; }
    if (path.relative(dir,fs.realpathSync(dir)) || !fs.lstatSync(dir).isDirectory()) throw Error('读集缓存必须属于本项目');
  }
}
function recordOne(name, capture = false) {
  const receiptId=require('node:crypto').randomUUID();
  const head=headNow();
  const cache=path.join(DUMP_ROOT,name.replace(/[^\w.-]/g,'_')+'.json');
  const dir=fs.mkdtempSync(path.join(DUMP_ROOT,'capture-'));
  const dump=path.join(dir,'record.json');
  try {
    const r = cp.spawnSync(process.execPath, [RUNNER, 'local', '--only=' + name, '--timeout=120000', '--record-reads=' + dump], {
      cwd: ROOT, env:{...process.env,TENONRAIL_CLEAN_CHUNK_RECEIPT:receiptId}, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024
    });
    const out = String(r.stdout || '') + String(r.stderr || '');
    const ok = r.status === 0 && !/\[regression\] FAILED/.test(out);
    let reads = [], probeN = 0, recorded = false;
    if (ok && fs.existsSync(dump)) {
      try {
        const d = JSON.parse(fs.readFileSync(dump, 'utf8'));
        /* 只取真实内容读；suites 并集含探查噪声，会淹掉真读 */
        const raw = actualReads(d,name);
        reads = stripSelf(SS.keepOnlyFiles(raw), name);
        probeN = ((d.probe || {})[name] || []).length;
        if (!Object.hasOwn(d.read || {},name)) throw Error('本次未取得真实内容读数');
        if (capture) {
          const receiptLine=String(r.stdout || '').split(/\r?\n/).find(line=>line.startsWith('TENONRAIL_REGRESSION_RESULT='));
          const receipt=JSON.parse(receiptLine?.slice('TENONRAIL_REGRESSION_RESULT='.length) || 'null');
          if (!head || head!==headNow() || receipt?.id!==receiptId || receipt.suites?.length!==1 || receipt.suites[0].name!==name || receipt.suites[0].ok!==true) throw Error('本次录制未取得同一提交的点名通过回执');
          const bytes=JSON.stringify({root:fs.realpathSync(ROOT),head,suite:name,receipt,suites:{[name]:d.suites[name]},read:{[name]:d.read[name]}})+'\n';
          const digest=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
          const rel='.tmp-reads/clear-'+digest+'.json';
          fs.writeFileSync(path.join(ROOT,rel),bytes,{flag:'wx',flush:true});
          console.log(JSON.stringify({suite:name,from:rel,sha256:digest}));
        }
        fs.renameSync(dump,cache);
        recorded=true;
      } catch (e) { /* dump 坏当空读登记 */ }
    }
    return { name: name, ok: ok && recorded, reads: reads, probe: probeN,
      tail: out.split(/\r?\n/).filter(function (l) { return /\[FAIL\]|FAILED|uncaught/.test(l); }).slice(0, 3) };
  } finally {
    try { fs.unlinkSync(dump); } catch(e) { if(e.code!=='ENOENT') throw e; }
    fs.rmdirSync(dir);
  }
}
function lineOfReads(reads, shelf) {
  const base = String(shelf).replace(/^local\//, '');
  const q = (reads || []).filter(function (x) {
    return x !== 'regression/local/' + base + '.cjs' && x !== 'regression/locks/' + base + '.cjs';
  });
  if (!q.length) return '';
  if (q.some(function (x) { return P.test(x); })) return 'product';
  if (q.every(function (x) { return H.test(x); })) return 'hygiene';
  if (q.every(function (x) { return M.test(x) || H.test(x); })) return 'machine';
  return 'product';
}
function dumpOf(shelf) {
  const f = path.join(DUMP_ROOT, shelf.replace(/[^\w.-]/g, '_') + '.json');
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; }
}

function doFills(argv, labels) {
  const only = argvAll(argv, 'only');
  const shelf = shelfNames();
  let list = targets(labels);
  if (only.length) {
    const want = {};
    only.forEach(function (x) { want[x] = 1; want[x.replace(/^local\//, '')] = 1; want['local/' + x.replace(/^local\//, '')] = 1; });
    list = list.filter(function (n) { return want[n] || want['local/' + n]; });
    if (!list.length) { console.error('[clear] --only 没命中不可证套件：' + only.join(',')); process.exitCode = 2; return; }
  }
  ensureDumpDir();
  const fixed = [], broad = [], empty = [], red = [], noShelf = [];
  console.log('[clear] fills 目标 ' + list.length + ' 把／预览');
  for (let i = 0; i < list.length; i++) {
    const n = list[i], sn = shelfOf(n, shelf);
    if (!sn) { noShelf.push(n); continue; }
    const r = recordOne(sn);
    if (!r.ok) { red.push(r); console.log('[' + (i + 1) + '/' + list.length + '] ' + sn + ' → 红'); }
    else if (r.reads.length > CAP) { broad.push(r); console.log('[' + (i + 1) + '/' + list.length + '] ' + sn + ' → 宽（' + r.reads.length + '）'); }
    else if (!r.reads.length) { empty.push(r); console.log('[' + (i + 1) + '/' + list.length + '] ' + sn + ' → 空读'); }
    else {
      fixed.push({ key: n, shelf: sn, reads: r.reads });
      console.log('[' + (i + 1) + '/' + list.length + '] ' + sn + ' → 补（' + r.reads.length + '）');

    }
  }
  const report = {
    at: new Date().toISOString(), mode: 'dry', head: headNow(), op: 'fills',
    target: list.length,
    fixed: fixed.map(function (x) { return { key: x.key, shelf: x.shelf, reads: x.reads.length }; }),
    broad: broad.map(function (x) { return { shelf: x.name, reads: x.reads.length }; }),
    empty: empty.map(function (x) { return { shelf: x.name, probe: x.probe }; }),
    red: red.map(function (x) { return { shelf: x.name, tail: x.tail }; }),
    noShelf: noShelf,
  };
  emitReport(report);
  console.log('[clear] fills：补 ' + fixed.length + '／宽 ' + broad.length + '／空 ' + empty.length
    + '／红 ' + red.length + '／无货架 ' + noShelf.length + '；报告见标准输出');
}

/* ---- 模式二：宽读者标线 ---- */
function doLines(argv, labels) {
  const only = argvAll(argv, 'only');
  const done = [], refused = [];
  Object.keys(labels).forEach(function (n) {
    if (!selectedSuite(only,n)) return;
    const e = labels[n];
    const reads = Array.isArray(e.reads) ? e.reads : [];
    if (!reads.length || reads.length <= CAP) return;   /* 只处理账上宽读者 */
    const d = dumpOf(n);
    if (!d) { refused.push({ shelf: n, why: '无实录 dump' }); return; }
    const real = actualReads(d,n);
    if (!(real.length > CAP)) { refused.push({ shelf: n, why: '真读未超宽读者线' }); return; }
    const line = lineOfReads(real, n);
    if (!line) { refused.push({ shelf: n, why: '判不出线' }); return; }
    done.push({ shelf: n, line: line, reads: real.length });
  });
  emitReport({ at: new Date().toISOString(), mode: 'dry', head: headNow(), op: 'lines', done: done, refused: refused });
  const cnt = { product: 0, machine: 0, hygiene: 0 };
  done.forEach(function (x) { cnt[x.line]++; });
  console.log('[clear] lines：标线 ' + done.length + '（product ' + cnt.product + '／machine ' + cnt.machine
    + '／hygiene ' + cnt.hygiene + '）／拒写 ' + refused.length + '；报告见标准输出');
}

/* ---- 模式三：失效路径 ---- */
function fixPath(rel) {
  const s = String(rel || '').replace(/\\/g, '/');
  if (fs.existsSync(path.join(ROOT, s))) return { path: s, how: '原样有效' };
  const base = path.basename(s);
  const cand = ['docs/历史方案/' + base, 'docs/历史方案/' + path.basename(path.dirname(s)) + '/' + base];
  for (let i = 0; i < cand.length; i++) {
    if (fs.existsSync(path.join(ROOT, cand[i]))) return { path: cand[i], how: '改指归档件' };
  }
  return { path: '', how: '剔除（无落点）' };
}
function doStale(argv,labels) {
  const report=applyEvidence(labels,'--stale',argvAll(argv,'only'),null);
  emitReport({at:new Date().toISOString(),mode:'dry',head:headNow(),op:'stale',changed:report.changed});
}

function evidenceFor(args) {
  const fileFlag=args.find(a=>a.startsWith('--from='));
  const digest=args.find(a=>a.startsWith('--sha256='))?.slice(9);
  const match=/^--from=(\.tmp-reads\/clear-([a-f0-9]{64})\.json)$/.exec(fileFlag || '');
  if (!match || match[2]!==digest) throw Error('须提供本项目读集清账实录及同一 SHA-256');
  const file=path.join(fs.realpathSync(ROOT),match[1]);
  if (path.relative(file,fs.realpathSync(file)) || !fs.lstatSync(file).isFile()) throw Error('录制文件必须是本项目普通文件');
  const bytes=fs.readFileSync(file);
  if (require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==digest) throw Error('读集凭据已变化');
  const dump=JSON.parse(bytes);
  const root=fs.realpathSync(ROOT);
  if (typeof dump.root!=='string' || path.relative(root,dump.root) || !dump.head || dump.head!==headNow()) throw Error('录制件与本项目或当前提交不一致');
  if (typeof dump.suite!=='string' || !dump.receipt || dump.receipt.suites?.length!==1 ||
      dump.receipt.suites[0].name!==dump.suite || dump.receipt.suites[0].ok!==true || !dump.receipt.id) throw Error('读集缺少点名套件的真实通过回执');
  for (const key of ['suites','read']) {
    if (!dump[key] || typeof dump[key]!=='object' || Array.isArray(dump[key])) throw Error('写入须使用含真实内容读数的新格式录制件');
  }
  for (const [name,reads] of Object.entries(dump.read)) {
    if (name!==dump.suite || !Object.hasOwn(dump.suites,name) || !Array.isArray(reads) || reads.some(file=>
      typeof file!=='string' || !file || file.startsWith('/') || /[\\:\x00-\x1f]/.test(file) || file.split('/').includes('..'))) {
      throw Error('真实读数或套件名无效');
    }
    for (const rel of reads) {
      const file=path.join(root,rel);
      if (fs.existsSync(file) && path.relative(file,fs.realpathSync(file))) throw Error('录制项必须属于本项目');
    }
  }
  return dump;
}

function applyEvidence(labels, mode, only, dump) {
  const changed=[], skipped=[];
  const keys=Object.keys(labels).filter(name=>selectedSuite(only,name));
  for (const value of only) {
    if (!keys.some(name=>selectedSuite([value],name))) throw Error('标签表没有点名套件 '+value);
  }
  for (const name of keys) {
    const entry=labels[name];
    if (!entry || typeof entry!=='object' || Array.isArray(entry) || entry.reads!==undefined &&
      (!Array.isArray(entry.reads) || entry.reads.some(r=>typeof r!=='string'))) throw Error('标签行损坏 '+name);
    const existing=entry.reads || [];
    if (mode==='--stale') {
      const paths=[];
      for (const rel of existing) {
        if (!rel || rel.startsWith('/') || /[\\:\x00-\x1f]/.test(rel) || rel.split('/').includes('..')) throw Error('标签读路径无效 '+name);
        const fixed=fixPath(rel);
        if (fixed.path) paths.push(fixed.path);
        if (fixed.path!==rel) changed.push({suite:name,from:rel,to:fixed.path});
      }
      if (paths.length) entry.reads=paths;
      else if (existing.length) delete entry.reads;
      continue;
    }
    if (mode==='--fills' && stripSelf(existing,name).length || mode==='--lines' && existing.length<=CAP) continue;
    const key=[name,name.startsWith('local/')?name.slice(6):'local/'+name].find(k=>Object.hasOwn(dump.read,k));
    if (!key) { skipped.push({suite:name,why:'本次无实际读数'}); continue; }
    const real=stripSelf(SS.keepOnlyFiles(dump.read[key]),name);
    if (mode==='--fills' && real.length && real.length<=CAP) {
      entry.reads=real;
      delete entry.reads_broad;
      changed.push({suite:name,reads:real.length});
    } else if (mode==='--lines' && real.length>CAP) {
      const line=lineOfReads(real,name);
      if (line && entry.line!==line) { entry.line=line; changed.push({suite:name,line}); }
    } else skipped.push({suite:name,why:'真实读数未达到本模式的条件'});
  }
  return {changed,skipped};
}

function publish(action,env) {
  const grant=require('./lib/tenonrail-console-gate.cjs').enterAction(ROOT,'lib/tenonrail-machine-books',action,env || {});
  if (!grant.ok) throw Error('[BLOCKED] 读集清账须由中控账本馆派发');
  const release=require('./lib/tenonrail-release-write-guard.cjs').check();
  if (release.blocked) throw Error(release.why);
  const [name,mode,...flags]=action;
  if (name!=='reads-clear' || !['--stale','--fills','--lines'].includes(mode) || !flags.includes('--apply') ||
      new Set(flags).size!==flags.length || flags.some(a=>a!=='--apply' && !/^--only=(?:local\/)?[a-zA-Z0-9_.-]+$/.test(a) &&
      !(mode!=='--stale' && /^--(?:from|sha256)=/.test(a)))) throw Error('读集清账动作或参数无效');
  for (const key of ['from','sha256']) {
    if (argvAll(flags,key).length!==(mode==='--stale'?0:1)) throw Error('录制文件与摘要须成对且唯一');
  }
  const root=fs.realpathSync(ROOT),target=path.join(root,'regression','suite-labels.json');
  if (path.relative(target,fs.realpathSync(target)) || !fs.lstatSync(target).isFile()) throw Error('标签表不属于本项目');
  const original=fs.readFileSync(target,'utf8'),labels=JSON.parse(original);
  if (!labels || typeof labels!=='object' || Array.isArray(labels)) throw Error('标签表无效');
  const dump=mode==='--stale'?null:evidenceFor(flags);
  const report=applyEvidence(labels,mode,argvAll(flags,'only'),dump);
  if (dump && headNow()!==dump.head) throw Error('核对读数时提交发生变化，保留原标签');
  writeLabels(labels,original);
  return {runId:grant.runId,mode,report};
}

function preview(argv = process.argv.slice(2)) {
  if (argv.includes('--apply') || argv.some(a=>a==='--report' || a.startsWith('--report='))) {
    console.error('[BLOCKED] 写回由中控 账本馆 reads-clear <模式> --apply --exec 派发；报告随回执返回');
    return 7;
  }
  if (argv[0]==='--capture' || argv[0]?.startsWith('--capture=')) {
    const separate=argv[0]==='--capture';
    const name=separate ? argv[1] : argv[0].slice('--capture='.length);
    if (!name || argv.length!==(separate?2:1) || !/^(?:local\/)?[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(name)) return 2;
    const shelf=shelfOf(name,shelfNames(name));
    if (!shelf) { console.error('未找到点名套件 '+name); return 2; }
    ensureDumpDir();
    const result=recordOne(shelf,true);
    if (!result.ok) console.error('录制失败，未取得可写回的点名凭据');
    return result.ok ? 0 : 1;
  }
  const modes=['fills','lines','stale'].filter(mode=>argv.includes('--'+mode));
  if (!modes.length) {
    console.error('[clear] 用法：--fills|--lines|--stale [--only=<套件>] （预览）');
    return 2;
  }
  modes.forEach(function (mode) {
    const labels=JSON.parse(fs.readFileSync(LABELS,'utf8'));
    if (mode === 'fills') doFills(argv, labels);
    else if (mode === 'lines') doLines(argv, labels);
    else doStale(argv,labels);
  });
  return process.exitCode || 0;
}
if (require.main === module) process.exitCode=preview();
module.exports = { publish, preview, shelfNames, targets: targets, lineOfReads: lineOfReads, fixPath: fixPath, stripSelf: stripSelf };

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   断言用本件真实语义，含反例与反向自证；边界诚实：只覆盖下面的纯函数，不覆盖 IO 与 git 真实行为。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  ck('fixPath：存在的件原样有效', (function () { const r = fixPath('scripts/tenonrail-commit.cjs'); return r.path === 'scripts/tenonrail-commit.cjs' && r.how === '原样有效'; })());
  ck('fixPath：无落点如实剔除', (function () { const r = fixPath('__no_such_file_xyz__.cjs'); return r.path === '' && /剔除/.test(r.how); })());
  ck('反向自证：两种输入的结果不同（不恒返回同一形状）', fixPath('scripts/tenonrail-commit.cjs').how !== fixPath('__no_such_file_xyz__.cjs').how);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
