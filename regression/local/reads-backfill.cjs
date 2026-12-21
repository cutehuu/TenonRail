'use strict';
/**
 * 判据：读集回填是机器能力（2026-11-23，主人问「为什么不改成机器补」）
 *
 * 病：`suite-labels.json` 里 59 个套件没有 `reads` ⇒ 差集判据只能"不可证⇒保守重跑"，
 * 每次 clean 白跑；而补读集的链路只在**日常 clean（主树）**里，今天所有 clean 都是发版链（快照），
 * 于是这 59 永远补不上——**靠人记得去跑一次主树 clean**，这正是总纲要消灭的形态。
 *
 * 本件钉三件事：
 *   ① 有工具 `tenonrail-reads-backfill`（--list/--apply），且 `--apply` 在发版在跑时拒跑（exit 7）；
 *   ② 它是 `self-heal` 的动作之一（机器自己判时机、自己跑、全绿才写回）；
 *   ③ 写回只走中控账本馆的 suite-reads 动作（不许裸改 ledger）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-suite-reads-'));
  try {
    const put = (name,data) => {
      const file=path.join(tmp,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data);
      return file;
    };
    const producer='scripts/tenonrail-suite-reads.cjs', desk='scripts/lib/tenonrail-machine-books.cjs', auth='scripts/lib/tenonrail-console-gate.cjs';
    const clear='scripts/tenonrail-reads-clear.cjs';
    const consolePath='scripts/tenonrail-console.cjs';
    require('../lib/fixture-tree.cjs').copyRuntime(ROOT,tmp,[producer,desk,auth,clear,consolePath],{
      stubs:{[consolePath]:"console.log(JSON.stringify(process.argv.slice(2)))"}
    });
    const reads=require(path.join(tmp,producer));
    const book=put('regression/suite-labels.json',JSON.stringify({one:{domains:['stable']},two:{claim:true,reads:['b']}}));
    put('a','content');put('b','probe');
    const one=put('.tmp-reads/one.json',JSON.stringify({suites:{one:['a','b']},read:{one:['a']},productProbes:{one:['b']}}));
    const two=put('.tmp-reads/two.json',JSON.stringify({suites:{two:['a']},read:{two:['a']}}));
    const merged=reads.mergeReadDumps([one,two]);
    const file=put('.tmp-reads/merged.json',JSON.stringify(merged));
    const hash=require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const args=['suite-reads','--from=.tmp-reads/merged.json','--sha256='+hash,'--apply'];
    const initial=fs.readFileSync(book);
    const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^TENONRAIL_|^GIT_/i.test(key)));
    const run=(argv)=>require('node:child_process').spawnSync(process.execPath,argv,{env,cwd:tmp,encoding:'utf8',timeout:30000});
    const denied=run([producer,'--dry-run','--apply']);
    pass('直接写标签在打开录制件前被拒，原账完整',denied.status===7&&denied.stderr.includes('BLOCKED')&&fs.readFileSync(book).equals(initial));
    const invoke = [
      "const a=process.argv.slice(1),root=process.cwd(),g=require('./scripts/lib/tenonrail-console-gate.cjs'),d=require('./scripts/lib/tenonrail-machine-books.cjs');",
      "const id='reads-'+require('node:crypto').randomUUID();",
      "console.log(JSON.stringify(d.maintenance(a,{...g.actionEnv(root,id,'lib/tenonrail-machine-books',a),TENONRAIL_CONSOLE_RUNID:id})));"
    ].join('\n');
    // 把子进程入口接到临时仓，逐字观察回填传给中控的任务号。
    const dispatch = (task,signedTask,valid=true) => {
      const script = [
        "const fs=require('node:fs'),root=process.cwd(),env=process.env,gate=require('./scripts/lib/tenonrail-console-gate.cjs');",
        "const [task,signed,valid]=process.argv.slice(1);",
        "if(task)env.TENONRAIL_TASK_ID=task;",
        "if(signed){Object.assign(env,gate.actionEnv(root,'fixture','tenonrail-ci-clean-smoke',['--write'],signed),{TENONRAIL_CONSOLE_RUNID:'fixture'});}",
        "if(valid==='false')delete env.TENONRAIL_DISPATCH_PROOF;",
        "const result=require('./scripts/tenonrail-suite-reads.cjs').dispatchReadDump('.tmp-reads/merged.json');",
        "process.stdout.write(result.stdout||'');process.stderr.write(result.stderr||'');process.exitCode=result.status;"
      ].join('\n');
      return run(['-e',script,'--',task,signedTask,String(valid)]);
    };
    const inherited=dispatch('limited',''), signedTask=dispatch('','signed'), conflict=dispatch('first','second'), incomplete=dispatch('','signed',false);
    pass('读集派发沿用现有任务，签名和环境冲突时在启动中控前停止',
      inherited.status===0 && JSON.parse(inherited.stdout).includes('--task-id=limited')
      && signedTask.status===0 && JSON.parse(signedTask.stdout).includes('--task-id=signed')
      && conflict.status===7 && !conflict.stdout && incomplete.status===7 && !incomplete.stdout);
    const send = a=>run(['-e',invoke,'--',...a]);
    const mismatch=send(args.map(x=>x.startsWith('--sha256=')?'--sha256='+'0'.repeat(64):x));
    pass('已签动作遇录制摘要不符仍保留原账',mismatch.status!==0 && fs.readFileSync(book).equals(initial));
    const written=send(args), rows=JSON.parse(fs.readFileSync(book));
    const stamp=fs.statSync(book).mtimeMs, again=send(args);
    pass('账本馆按真实内容读更新，保留探查、认领契约与旧字段；相同录制重交不落盘',
      written.status===0 && JSON.stringify(rows.one.reads)==='["a"]' && JSON.stringify(rows.one.productProbes)==='["b"]'
      && rows.one.domains[0]==='stable' && rows.two.reads[0]==='b' && again.status===0 && fs.statSync(book).mtimeMs===stamp);
    const direct=run([clear,'--stale','--apply']);
    pass('读集清账的裸写在读取标签前返回拒绝凭据',direct.status===7 && direct.stderr.includes('[BLOCKED]'));
    const beforeCleanup=JSON.stringify({one:{reads:['gone'],claim:'keep'},two:{reads:['peer-missing']}});
    fs.writeFileSync(book,beforeCleanup);
    const cleanup=['reads-clear','--stale','--only=local/one','--apply'];
    const locked=put('regression/suite-labels.json.reads.lock','peer');
    const busy=send(cleanup);
    pass('另一写者持有同一标签锁时，点名清账保留原件和对方的锁',busy.status!==0 && fs.readFileSync(book,'utf8')===beforeCleanup && fs.readFileSync(locked,'utf8')==='peer');
    fs.unlinkSync(locked);
    const cleared=send(cleanup), after=JSON.parse(fs.readFileSync(book,'utf8')), modified=fs.statSync(book).mtimeMs;
    const repeated=send(cleanup);
    pass('过期路径只动点名套件，旧字段和相邻套件保留，重试零写',
      cleared.status===0 && JSON.parse(cleared.stdout).report.changed.length===1 && !after.one.reads && after.one.claim==='keep' &&
      after.two.reads[0]==='peer-missing' && repeated.status===0 && fs.statSync(book).mtimeMs===modified);
    const git=(...args)=>require('node:child_process').execFileSync('git',args,{cwd:tmp,env,encoding:'utf8'}).trim();
    git('init','-q');
    git('-c','user.name=回归夹具','-c','user.email=fixture@localhost','commit','--allow-empty','-qm','读集验收基点');
    const evidence=JSON.stringify({root:fs.realpathSync(tmp),head:git('rev-parse','HEAD'),suite:'one',suites:{one:['a','b']},read:{one:['a']}});
    const digest=require('node:crypto').createHash('sha256').update(evidence).digest('hex');
    const relative='.tmp-reads/clear-'+digest+'.json';
    put(relative,evidence);
    const current=fs.readFileSync(book,'utf8'), incompleteEvidence=send(['reads-clear','--fills','--only=one','--from='+relative,'--sha256='+digest,'--apply']);
    pass('即使内容摘要正确，缺少本项目同次运行通过凭据的读集仍不改变标签',incompleteEvidence.status!==0 && incompleteEvidence.stderr.includes('真实通过回执') && fs.readFileSync(book,'utf8')===current);
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
  const bf = read('scripts/tenonrail-reads-backfill.cjs');
  const heal = read('scripts/tenonrail-self-heal.cjs');
  pass('① 回填工具在盘且能列账（--list 是默认动作）', fs.existsSync(path.join(ROOT, 'scripts/tenonrail-reads-backfill.cjs'))
    && /suitesWithNoReads/.test(bf));
  pass('② 发版在跑时拒跑（exit 7），不抢 CPU', /releaseRunning/.test(bf) && /EXIT\.CODES\.BLOCKED/.test(bf));
  pass('③ 只在全绿才写回（红的读集不写回）', /全绿才写回/.test(bf) && /tenonrail-suite-reads/.test(bf));
  pass('④ 是 self-heal 的动作（机器自己判时机）', /'reads-backfill':\s*\{/.test(heal));
  /* 2026-11-23 夜实测：59 把里 55 把是**宽扫描按设计恒跑**（reads_broad 几百条），4 把 always；真空缺 0。
     所以「补 reads」对它们无效——工具必须把这个分类打出来，免得后来人再把它当成缺陷去补一遍。 */
  pass('⑥ 能识别「宽扫描按设计恒跑」并报出来（不是漏补）',
    /classifyNoReads/.test(bf) && /宽扫描按设计恒跑/.test(bf));
  /* 2026-11-25 主人令（164 把不可证清账）：
     suites 是「内容读 ∪ 探查 ∪ require」并集，registry-sync 实测 1213 条里 1158 条是
     existsSync 探查，按并集判宽会把 55 条真读整把降级，reads 永远写不回。
     真禁必须钉源码形态，不许拿「注释里写了 read」骗过。 */
  const readsSrc = read('scripts/tenonrail-suite-reads.cjs');
  pass('⑦ 写回只取真实内容读 dump.read，不许退回 suites 并集（探查噪声淹掉真读）',
    /dump\.read\s*&&\s*dump\.read\[name\]/.test(readsSrc)
    && !/const reads = keepOnlyFiles\(suites\[name\]\)/.test(readsSrc));

  pass('⑤ 只写回 suite-labels（逐字点名，不裸改账）',
    /commitPaths:\s*\['regression\/suite-labels\.json'\]/.test(heal) || /tenonrail-suite-reads/.test(bf));
  return { name: 'local/reads-backfill', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/reads-backfill', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
