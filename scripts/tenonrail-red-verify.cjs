#!/usr/bin/env node
'use strict';
/**
 * 验红器（2026-11-29 主人令）：判定套件"真红/真绿/脚本坏"，产出结构化红因。
 *
 * 为什么需要它：2026-11-29 踩坑——用 `grep -c '^\[FAIL\]'` 数红，遇到把换行写成 \n 字面量的
 * 套件（de0992 等）FAIL 不在行首 ⇒ 漏判 ⇒ 把真红误报成"自愈"。验红这件固定动作不该靠手写命令。
 *
 * 唯一可信口径：**退出码**（0=绿，非0=红/坏）+ 完整 stdout 文本（含 \n 转义的 FAIL）。
 *
 * 用法：
 *   node scripts/tenonrail-red-verify.cjs <套件名> [<套件名>...]   逐个验，打印结构化结果
 *   node scripts/tenonrail-red-verify.cjs --all                    验 ci-subset 在册套件
 *   node scripts/tenonrail-red-verify.cjs --json <套件名>           机器消费的 JSON
 *   node scripts/tenonrail-red-verify.cjs --self-check              自检
 * 退出码：0 全绿 / 3 有红（正常，等人修）/ 1 工具自身坏。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');

// 测试继承项目根和冻结读面，不能继承派发者的产品任务与施工授权。
function suiteEnv(parent) {
  const env={...parent,TENONRAIL_EVOLVE_RERUN:'1'};
  for(const key of ['TENONRAIL_CONSOLE_TOKEN','TENONRAIL_CONSOLE_RUNID','TENONRAIL_DISPATCH_ACTION','TENONRAIL_DISPATCH_PROOF','TENONRAIL_EDIT_REQUEST_TOKEN','TENONRAIL_TASK_ID']) delete env[key];
  return env;
}

function verify(name, timeoutMs) {
  /* 路径解析：绝对路径直接用；以 / 或 docs/ 开头相对 ROOT；否则当套件名拼 regression/local/ */
  let file;
  let rel;
  if (path.isAbsolute(name)) {
    file = name;
    rel = path.relative(ROOT, file).replace(/\\/g, '/');
  } else if (/^(docs|scripts|regression)\//.test(name)) {
    file = path.join(ROOT, name);
    rel = name;
  } else {
    const id = String(name).replace(/\.cjs$/, '');
    // 已限定的名字不跨目录。历史裸名只在本地套件缺席时认同名锁。
    const lockOnly = /^[\w.-]+$/.test(id) && !fs.existsSync(path.join(ROOT,'regression/local',id+'.cjs'))
      && fs.existsSync(path.join(ROOT,'regression/locks',id+'.cjs'));
    rel = /^(local|locks)\//.test(id) ? id : (lockOnly ? 'locks/' : 'local/') + id;
    file = path.join(ROOT, 'regression', rel + '.cjs');
  }
  if (!fs.existsSync(file)) {
    return { name: rel, kind: 'missing', red: false, ok: false, fails: [], out: '套件文件不在盘：' + file };
  }
  const suite = /^regression\/(local|locks|remote)\/([\w.-]+)\.cjs$/.exec(
    path.relative(ROOT, file).replace(/\\/g, '/'));
  const args = suite
    ? [path.join(ROOT, 'regression', 'run.cjs'), suite[1] === 'remote' ? 'remote' : 'local',
      '--only=' + suite[1] + '/' + suite[2]]
    : [file];
  // 只给此项沿用离线发版样本的单份预算，不更改运行器内层时限或调用者显式时限。
  const release = suite && suite[1]==='local' && suite[2]==='release-selfheal-verify';
  const budget = timeoutMs || (release && require('./tenonrail-band-coldhot.cjs').releaseTrialBudgetMs) || 120000;
  const started = performance.now();
  let r;
  try {
    r = cp.spawnSync(process.execPath, args, {
      cwd: ROOT, encoding: 'utf8', timeout: budget, maxBuffer: 16 * 1024 * 1024,
      env: suite ? suiteEnv(process.env) : {...process.env,TENONRAIL_EVOLVE_RERUN:'1'},
    });
  } catch (e) {
    r = { error:e, status:null };
  }
  return judgeRun(rel, suite, {...r,timeoutMs:budget,durationMs:Math.round(performance.now()-started)}, release);
}

function judgeRun(rel, suite, r, strictName = false) {
  const out = String(r.stdout || '');
  const err = String(r.stderr || '');
  /* 关键：把 \n 字面量当换行拆，再抓所有 [FAIL]——不依赖行首 */
  const flat = out.replace(/\\n/g, '\n') + '\n' + err.replace(/\\n/g, '\n');
  const fails = flat.split(/\r?\n/).map(function (l) { return l.trim(); })
    .filter(function (l) { return /^\[FAIL\]/.test(l); });
  const code = r.status;
  const terminal = out.split(/\r?\n/).filter(line => /^\[regression\] suite (?:OK|FAIL): /.test(line));
  // 并行任务还要核对套件身份，兼容运行器输出的本地裸名。
  const actual = terminal[0]?.replace(/^\[regression\] suite (?:OK|FAIL): /,'');
  const expected = Array.isArray(suite) ? suite[1]+'/'+suite[2] : rel;
  const matched = actual===expected || 'local/'+actual===expected;
  const witnessed = !suite || (terminal.length===1 && (!strictName ||
    (matched && (code!==0 || terminal[0].startsWith('[regression] suite OK: ')))));
  let kind;
  if (r.error || r.signal || code == null || !witnessed) {
    kind = 'broken';
    if (!witnessed) fails.push('[FAIL] 点名套件没有收到唯一可辨认的真实运行回执');
  } else if (code === 0) kind = fails.length ? 'green-with-fail-text' : 'green';
  else kind = 'red';
  const ok = kind === 'green' && (!suite || terminal[0].startsWith('[regression] suite OK: '));
  // 此函数同时序列化给并行进程。只保留进程分类、数字和输出摘要，异常正文不入账。
  const errorCode = /^[A-Z][A-Z_0-9]{1,63}$/.test(r.error?.code) ? r.error.code : null;
  const signal = /^SIG[A-Z0-9]{1,20}$/.test(r.signal) ? r.signal : null;
  const outcome = errorCode==='ETIMEDOUT' || r.timedOut ? 'timeout'
    : r.error || r.signal || code==null ? 'interrupted'
    : !witnessed ? terminal.length ? 'invalid-receipt' : 'missing-receipt' : 'complete';
  const evidence = {exit:Number.isInteger(code)?code:null,signal,errorCode,outcome,
    timeoutMs:r.timeoutMs,durationMs:r.durationMs,terminalCount:terminal.length,
    outputDigest:require('node:crypto').createHash('sha256').update(JSON.stringify([out,err])).digest('hex')};
  return {
    name: rel, kind: kind, red: !ok, ok, process:evidence,
    exit: code, fails: fails,
    /* 红因摘要：去掉 [FAIL] 前缀，取前 180 字 */
    causes: fails.map(function (l) { return l.replace(/^\[FAIL\]\s*/, '').slice(0, 180); }),
    out: out.slice(0, 2000),
  };
}

// 直写者的首轮只并发已核对的独立本地用例。按预计耗时先起长项，结果仍按原序交接。
// 核对的是用例的隔离条件，摘要变化只退回逐个实跑。任何情况下都不缓存测试结果。
const ISOLATED = new Map([
  ['single-writer','8cd1f37a914ed4a837d5ea4d2b818d70496472d5dffe8072edac23d2731cad70'],
  ['audit-machine','1fb2e019b3f5e0d134364d2478292f6d9f47817cfbcc7af6ba79001c805d0d5f'],
  ['contract-registry','e0079e375364cf721dd5cf80fb901301ce0cdc02cb883358e590d4177cafe306'],
  ['preflight-blockers','0db045337c0fe7ab340cfbb014a9e36b2ebcf032c53cd119dd11995f13549b6a'],
  ['git-commit-gate','49df8e792d973a6cf31e5880e2ee0d7125256d20115a4e01559b44cf2cd8fee1'],
  ['stroke-discipline','9b6175ffdbb8a474533d226949c5d28abf3b1c13a004e8c7cea4d98439d4f14d'],
  ['near-gate-precommit','f62407355cdced343b3c72af120ea929842bb2758e59a80a1fa18720ae776d61'],
  ['quality-scan','fe7cb1fc7fb4aaf388c70c5fb1b72896d4326cde5a918e5c3f61b5b5933bc863'],
  ['prevention-audit','9fe12b35a9e7ccde93c17ad25cbdf5e697407c1d0e26ea848466ddff0372e68a'],
  ['docs-steward','46ab860024ecd36e95802caf64cd6dafd1dc1ac93f955c273252ebbcb931c71a'],
  ['ship-machine','7bd63fe77a3eb3b98df0b5a0ef1be6fbfe46097f923384d4c4186d4ac555ed07'],
  ['doc-consistency','0ee9482658793f5533aa46557df339371ce4e7a3d43d283c3cb6b50d75969e2c'],
  ['seam-tree-declaration','2350034bcd3f41fcb1db51ccee288e6ffcbc58e34ccb240ddf825faae5cfff16'],
  ['release-scope-rule','53153f513de66d7d3f60494ca12ca7f8637f61dfadcff13fafb732347668a996'],
  ['chain-red-record','78ee092f12a279663be6e06e35d1126b9db703062328d251f8d26c815a87389a'],
  ['retired-docs','4ec49685c54ffb356169730e55066722b5ad07cea7de76e642797c55dac92314'],
  ['inventory-hosts','dce80bd2605a8b35e02e5896620204172cd665507c0504eeedf6ea22e1c04954'],
  ['part-registry','cb5e05432b689e77a3dfe1cc54ef98390ffdead6527cc2cc43a09dc4b64296b0'],
  ['arch-parts-sync','c0b40dc5394158961e1c32ec1fbf5d1d0b099a41234c6d70d43d366b734b84fb'],
  ['part-auto-dispatch','668a04c9ab3f8d63a97982a4da01dc21d60fcaf4a00fac22556bf22f0d97c694'],
  ['docs-closure','0058e7061a4d838676c32933f5eea86af877a1bf57f607b32978615ad6bb644f'],
  ['derived-pen-guard','7d36807c996689bc4b5b8552a292e99697cf792ce810f9e00bb0cd300207cf4e'],
  ['tool-registry','74fa35e285cf9a78a22a130c203d2d023ef68a3e94479923ce61b310aa4310ae'],
]);

function isolated(name) {
  if (!ISOLATED.has(name)) return false;
  try {
    const file = path.join(ROOT,'regression/local',name+'.cjs');
    if (!fs.lstatSync(file).isFile()) return false;
    const source = fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
    return require('node:crypto').createHash('sha256').update(source).digest('hex') === ISOLATED.get(name);
  } catch { return false; }
}

function writerWidth() {
  try {
    const os = require('node:os');
    const width = Math.min(4, Math.floor(os.availableParallelism()/2), Math.floor(os.freemem()/2**30)-2);
    if (width < 2) return 1;
    // 运行账按行原子追加。若宿主另启可整本改写的跳过账，须保持串行。
    const retro = require('./tenonrail-plan-retro.cjs');
    const skip = retro.readJsonl(ROOT).find(row=>row?.key==='_跳过|live');
    return skip && !retro.ledgerShapeMiss(skip).length ? 1 : width;
  } catch { return 1; }
}

// 调度进程异步收齐各子进程的输出。每个用例独占进程和超时预算，互不共享模块状态。
async function runIsolated(jobs, width, judge) {
  const {execFile} = require('node:child_process');
  const rows = [];
  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const job = jobs[cursor++];
      rows[job.index] = await new Promise(resolve => {
        const started = performance.now();
        // execFile 自身仍负责超时终止。区分本进程到期终止和外部信号、输出越界。
        let expired=false;
        const mark=setTimeout(()=>{ expired=true; },job.timeout);
        const child = execFile(process.execPath,job.args,{
          cwd:process.cwd(),windowsHide:true,encoding:'utf8',timeout:job.timeout,maxBuffer:16*1024*1024,
          env:{...process.env,TENONRAIL_EVOLVE_RERUN:'1'},
        }, (err,stdout,stderr)=>{
          clearTimeout(mark);
          const status = err ? err.code : 0;
          const error = err && (err.killed || err.signal || !Number.isInteger(status)) ? err : null;
          resolve(judge(job.rel,true,{stdout,stderr,status:error ? null : status,error,signal:err?.signal,
            timedOut:expired && err?.killed && err.signal==='SIGTERM' && status==null,
            timeoutMs:job.timeout,durationMs:Math.round(performance.now()-started)},true));
        });
        child.stdin.end();
      });
    }
  }
  await Promise.all(Array.from({length:Math.min(width,jobs.length)},worker));
  return rows;
}

function checkBatch(names, width) {
  const rank = new Map([...ISOLATED.keys()].map((name,i)=>[name,i]));
  const jobs = names.map((name,index)=>({
    index,rel:'local/'+name,timeout:120000,
    args:[path.join(ROOT,'regression/run.cjs'),'local','--only=local/'+name],
  })).sort((a,b)=>rank.get(names[a.index])-rank.get(names[b.index]));
  return launchBatch(names, jobs, width);
}

function launchBatch(names, jobs, width) {
  const script = '('+runIsolated.toString()+')(JSON.parse(require("fs").readFileSync(0,"utf8")),'+
    width+','+judgeRun.toString()+').then(rows=>process.stdout.write(JSON.stringify(rows))).catch(e=>{console.error(e.message);process.exitCode=1;});';
  const started=performance.now(), timeoutMs=Math.ceil(jobs.length/width)*120000+10000;
  const r = cp.spawnSync(process.execPath,['-e',script],{
    cwd:ROOT,windowsHide:true,encoding:'utf8',input:JSON.stringify(jobs),env:suiteEnv(process.env),
    timeout:timeoutMs,maxBuffer:16*1024*1024,
  });
  return decodeBatch(names,{...r,timeoutMs,durationMs:Math.round(performance.now()-started)});
}

function decodeBatch(names,r) {
  try {
    if (r.error || r.signal || r.status!==0) throw Error(r.error?.message || '调度进程异常退出');
    const rows = JSON.parse(r.stdout);
    if (!Array.isArray(rows) || rows.length!==names.length || rows.some((row,i)=>
      row?.name!=='local/'+names[i] || typeof row.ok!=='boolean' || !Array.isArray(row.fails)
      || row.ok!==(row.kind==='green' && row.exit===0 && !row.fails.length))) {
      throw Error('回执缺失、错序或状态矛盾');
    }
    return rows;
  } catch (e) {
    // 批次回执异常只能定位到调度进程，不能归因给某一套。
    const process={...judgeRun('',true,r,true).process,scope:'batch',terminalCount:null};
    if (r.status===0 && !r.signal && !r.error) process.outcome='invalid-receipt';
    return names.map(name=>({name:'local/'+name,kind:'broken',red:true,ok:false,
      fails:['[FAIL] 并行复验未取齐可信回执'],out:'',process}));
  }
}

// 遇到未知用例先收齐前组，再单独运行。任何修复尝试都令其后的预取结果失效。
function verifyInOrder(names, consume) {
  const width = names.length > 1 && names.some(name=>ISOLATED.has(name)) ? writerWidth() : 1;
  return runOrdered(names,consume,width,isolated,verify,checkBatch);
}

function runOrdered(names,consume,width,eligible,one,batch) {
  let repeated = 0;
  for (let i=0; i<names.length;) {
    let end=i;
    if (width>1) while (end<names.length && eligible(names[end])) end++;
    if (end-i<2) {
      consume(names[i],one(names[i]));
      i++;
      continue;
    }
    const rows=batch(names.slice(i,end),width);
    for (const row of rows) {
      const changed=consume(names[i++],row);
      if (changed==='invalidate') {
        repeated+=end-i;
        break;
      }
    }
  }
  return repeated;
}

function allNames() {
  const sub = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'ci-subset.json'), 'utf8'));
  return (sub.incloud || []).slice();
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    /* 夹具：写一个把 \n 当字面量、FAIL 不在行首的假套件——旧 grep 法会漏判，验红器必须抓到 */
    /* 2026-12-08 册外修绿：docs/wip 是受锁稿面（ACL 拒写），自检夹具改放 .tenonrail 临时目录。 */
    const tmp = path.join(ROOT, '.tenonrail', 'selftest-tmp');
    try { fs.mkdirSync(tmp, { recursive: true }); } catch (e) {}
    const parent={TENONRAIL_PROJECT:'p',TENONRAIL_SHIP_READ_ROOT:'frozen',TENONRAIL_TASK_ID:'original',TENONRAIL_DISPATCH_ACTION:'reserved',TENONRAIL_CONSOLE_TOKEN:'parent'};
    const child=suiteEnv(parent);
    ck('复验保留项目及冻结面，不继承真实任务和令牌，也不改父进程',child.TENONRAIL_PROJECT==='p'&&child.TENONRAIL_SHIP_READ_ROOT==='frozen'
      && !child.TENONRAIL_TASK_ID&&!child.TENONRAIL_DISPATCH_ACTION&&!child.TENONRAIL_CONSOLE_TOKEN&&parent.TENONRAIL_TASK_ID==='original');
    const fake = path.join(tmp, 'redverify-probe.cjs');
    /* 用 String.fromCharCode(92) 构造 \n 字面量，避免多层转义歧义：FAIL 不在行首 */
    const bs = String.fromCharCode(92);
    fs.writeFileSync(fake, "console.log('[OK] a" + bs + "n[FAIL] 真红被抓到');process.exit(1);" + bs + "n");
    const r = verify(fake);
    ck('验红器抓到 \\n 字面量里的 FAIL（旧行首 grep 会漏）', r.red === true && r.fails.some(function (f) { return /真红被抓到/.test(f); }));
    try { fs.unlinkSync(fake); } catch (e) {}
    /* 2026-12-08 册外修绿：原用 writing-machine 真套件判绿，机器仓没有产品面时它必 missing；
       改用自建绿探针，判定对象仍是「退出码 0 且无 FAIL」。 */
    const greenFake = path.join(tmp, 'redverify-green-probe.cjs');
    fs.writeFileSync(greenFake, "console.log('[OK] 绿探针');process.exit(0);\n");
    const green = verify(greenFake);
    fs.writeFileSync(greenFake, "console.log('[FAIL] 退出为零也不得签绿');process.exit(0);" );
    const conflict = verify(greenFake);
    ck('退出零但明确报告失败不算绿', conflict.kind==='green-with-fail-text' && !conflict.ok && conflict.red);
    try { fs.unlinkSync(greenFake); } catch (e) {}
    ck('绿套件判绿', green.ok && green.kind === 'green');
    const missing = verify('__no_such_suite__');
    ck('缺套件报 missing 不算红', missing.kind === 'missing' && missing.red === false);
    const names=['late','quick','other','repeated','timeout','conflict','failed','empty'];
    const probes=[
      "setImmediate(()=>console.log('[regression] suite OK: local/late'))",
      "console.log('[regression] suite OK: quick')",
      "console.log('[regression] suite OK: local/quick')",
      "console.log('[regression] suite OK: repeated');console.log('[regression] suite OK: repeated')",
      "setInterval(()=>{},10000)",
      "console.log('[regression] suite OK: conflict');console.error('[FAIL] hidden')",
      "console.log('[regression] suite FAIL: failed');process.exitCode=3",
      "process.exitCode=0",
    ];
    const jobs=names.map((name,index)=>({rel:'local/'+name,index,args:['-e',probes[index]],timeout:name==='timeout'?250:10000}));
    const rows=launchBatch(names,jobs.reverse(),2);
    ck('异序调度与裸名回执按原点名顺序核对',rows[0].ok && rows[1].ok && rows[0].name==='local/late');
    ck('错名、重复、超时、缺终态均未验', [2,3,4,7].every(i=>rows[i].kind==='broken' && !rows[i].ok));
    ck('超时、终态缺失与重复分别留证',rows[4].process?.outcome==='timeout' && rows[4].process.timeoutMs===250
      && rows[7].process?.outcome==='missing-receipt' && rows[3].process?.outcome==='invalid-receipt');
    ck('零退出含失败文本和真实失败均保留',rows[5].kind==='green-with-fail-text' && !rows[5].ok
      && rows[6].kind==='red' && rows[6].exit===3);
    const invalid=[rows.slice(1),[rows[1],rows[0],...rows.slice(2)], [{...rows[0],exit:1},...rows.slice(1)]];
    ck('整批回执缺项、串序、状态矛盾均拒绝',
      invalid.every(sample=>decodeBatch(names,{status:0,stdout:JSON.stringify(sample)}).every(row=>!row.ok)));
    const ops=[], observed=[];
    let revision=1;
    const repeated=runOrdered(['a','b','c','serial','d','e'],(name,row)=>{
      observed.push(name+row);
      if (name==='a') { revision++; return 'invalidate'; }
    },3,name=>name!=='serial',name=>{ops.push(name);return revision;},
    group=>{ops.push(group.join(''));return group.map(()=>revision);});
    ck('修复后丢弃旧结果并重验剩余项，未知用例前后互不并发',repeated===2
      && ops.join()==='abc,bc,serial,de' && observed.join()==='a1,b2,c2,serial2,d2,e2');
    ck('最终写入凭据及未登记项保持单独运行',!isolated('tenonrail-no-handwrite') && !isolated('unreviewed'));
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  const asJson = argv.indexOf('--json') >= 0;
  let names = argv.filter(function (a) { return a !== '--json'; });
  if (argv.indexOf('--all') >= 0) names = allNames();
  if (!names.length) {
    console.error('用法：node scripts/tenonrail-red-verify.cjs <套件名>... | --all | --self-check');
    process.exit(2);
  }
  const results = names.map(function (n) { return verify(n); });
  if (asJson) { console.log(JSON.stringify(results, null, 2)); }
  else {
    results.forEach(function (r) {
      console.log('[' + (r.ok ? '绿' : r.kind === 'missing' || r.kind === 'broken' ? '未验' : '红') + '] ' + r.name
        + ' exit=' + r.exit + ' fails=' + r.fails.length);
      (r.causes || []).slice(0, 3).forEach(function (c) { console.log('    ' + c); });
    });
  }
  process.exit(results.some(function (r) { return r.ok !== true; }) ? 3 : 0);
}

module.exports = { verify: verify, verifyInOrder, allNames: allNames };
if (require.main === module) main();
