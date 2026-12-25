#!/usr/bin/env node
'use strict';
/* sdy:suite-machine seed=2026-11-28T20:40:06.638Z */
/**
 * console-defense —— 锁中控台三道防线 + 派发纪律：验红用退出码、判据刷接产出点、
 * 判官笔接写稿口、bus 幂等入账、长活只 planned 不假称已起。
 *
 * 来历：中控台三期硬化:验三道防线(验红器退出码口径/判据刷产出点/判官笔写稿口)+bus幂等入账+长活不假称已起
 * 血泪：行首 grep 漏判真红 / 判据红留到发版集中爆 / 判据刷只接落刀不接写稿 / 假称已后台起。
 *
 * 填法（机器只给形状，判据内容必须对着现网读）：
 *   · 每条 pass 都要能在现网找到它锁的字面：路径:行号 + 反引号原文
 *   · 至少两条反锁：!/…/.test(源码)，防「把判据改松」这类回潮
 *   · 读不到盘就判红，不许读到空就静默放过（本件反锁禁止该形态）
 * 收尾：node scripts/tenonrail-suite-machine.cjs --check console-defense
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();

function read(rel) {
  const p = path.join(ROOT, String(rel).replace(/\\/g, path.sep));
  /* 读不到返回空串（不是 null）——下游断言必然 false 判红，绝不静默跳过。
     不用条件早退形态：本件反锁禁止它（它常被用来"读不到就放过"）。 */
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

// 用当前门与宿主钩的依赖闭包装配临时机器。先走真实判定，许可后才在隔离目录落字节。
function taskSwitchProof(dir,pass){
  const tree=path.join(dir,'window-proof'),a=path.join(tree,'project-a'),b=path.join(tree,'project-b');
  for(const p of [a,b]){fs.mkdirSync(p,{recursive:true});fs.writeFileSync(path.join(p,'item.txt'),'initial',{flag:'wx'});}
  require('../lib/fixture-tree.cjs').copyRuntime(ROOT,tree,['scripts/lib/tenonrail-console-gate.cjs','scripts/tenonrail-hand-knife-hook.cjs']);
  const gateFile=path.join(tree,'scripts/lib/tenonrail-console-gate.cjs');
  const gate=require(gateFile),hook=require(path.join(tree,'scripts/tenonrail-hand-knife-hook.cjs'));
  const session='isolated-session',digest=require('node:crypto').createHash('sha256').update(JSON.stringify(['codex',session])).digest('hex');
  const policy={budget:2,checks:{delivery:'单件',reuse:'中控',gap:'权限交接',defense:'不得借旧授权',finish:'核对实物'}};
  const bind=(root,id,mode)=>gate.taskContract(root,id,mode,['item.txt'],mode==='modify'?policy:undefined,{digest,concurrency:1});
  const old=bind(a,'old','modify'),review=bind(a,'inspect','review'),next=bind(b,'new','modify');
  const bytes=root=>fs.readFileSync(path.join(root,'item.txt'),'utf8');
  const event=(root,c,call,done=false,value='accepted',who=session)=>{
    const e={hook_event_name:done?'PostToolUse':'PreToolUse',cwd:root,session_id:who,tool_name:'Write',tool_use_id:call,
      tool_input:{file_path:'item.txt',contents:value}};
    const r=hook.contractTool(root,c.task,'codex',e).decision;
    if(r.allowed&&!done)fs.writeFileSync(path.join(root,'item.txt'),value);
    return r;
  };
  const change=(root,c,prev)=>gate.switchTask(root,c,prev,digest);
  const reserve=(root,c,child)=>gate.decideTask(root,c,'machine',['--path=item.txt'],{child,windowDigest:digest,reserve:true});
  pass('交接前未激活、其他窗口的同号请求均无权写入',
    !event(a,old,'early').allowed&&change(a,old,'new').allowed&&!event(a,old,'alien',false,'stale','other').allowed&&bytes(a)==='initial');
  const ok=event(a,old,'host'), held=change(a,review,old.id);
  pass('授权写入仅一次，未收到匹配的完成事件不能切走或新占并发',
    ok.allowed&&bytes(a)==='accepted'&&!held.allowed&&held.current.id===old.id&&held.activeChildren.length===1
    &&!event(a,old,'host',true,'other').allowed&&!reserve(a,old,'busy').allowed&&gate.taskView(a,old).used===1);
  pass('完成只还并发，重放不能再占；累计用量不可重置',
    event(a,old,'host',true).allowed&&!event(a,old,'host').allowed&&reserve(a,old,'second').allowed);
  gate.finishTask(a,old,'second',digest);
  pass('并发释放后仍拒累计超额和过时的交接版本',
    !reserve(a,old,'over').allowed&&!change(a,review,'new').allowed&&gate.taskView(a,old).used===2);
  pass('修改转只读，原任务迟到和当前只读都不能写入',
    change(a,review,old.id).allowed&&!event(a,old,'late',false,'stale').allowed&&!event(a,review,'readonly',false,'stale').allowed
    &&bytes(a)==='accepted'&&gate.taskView(a,old).lastDenial&&gate.taskView(a,old).history.some(r=>r.previous===old.id&&r.kind==='activate'));
  pass('同窗跨项目后旧授权、重发原任务和错项目都拒绝',
    change(b,next,review.id).allowed&&!change(a,old,next.id).allowed&&!event(a,old,'late2',false,'stale').allowed
    &&!event(a,review,'late3',false,'stale').allowed&&!event(b,next,'alien',false,'stale','other').allowed
    &&!gate.decideTask(a,next,'machine',['--path=item.txt'],{child:'cross',windowDigest:digest,reserve:true}).allowed
    &&bytes(a)==='accepted'&&bytes(b)==='initial');
  // 真实独立进程领用并签出动作后异常退出，凭据只经管道回送，私钥仅在临时树内。
  const crash=require('node:child_process').spawnSync(process.execPath,['-e',
    "const g=require(process.argv[1]),p=process.argv[2],d=process.argv[3],c=g.taskContract(p,'new'),args=['--path=item.txt'];"+
    "if(!g.decideTask(p,c,'machine',args,{windowDigest:d,child:'dead',reserve:true}).allowed)process.exit(2);"+
    "const signed=g.actionEnv(p,'isolated','lib/tenonrail-machine-edit',args,c.task,{id:c.id,digest:d,child:'dead'});"+
    "require('node:fs').writeSync(1,JSON.stringify({...signed,TENONRAIL_CONSOLE_RUNID:'isolated'}));process.exit(23);",
    gateFile,b,digest],{cwd:tree,windowsHide:true,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot,TENONRAIL_CONSOLE_KEY_FILE:path.join(tree,'proof-key')}});
  const after=bind(b,'after','observe'),recovered=change(b,after,next.id);
  pass('异常退出重开时只回收已退出进程，保留累计账和原权限变化',
    crash.status===23&&recovered.allowed&&!recovered.activeChildren.length&&gate.taskView(b,next).used===1
    &&gate.taskView(b,next).history.some(r=>r.kind==='recover'&&r.child==='dead'));
  const delayed=require('node:child_process').spawnSync(process.execPath,['-e',
    "const fs=require('node:fs'),g=require(process.argv[1]),p=process.argv[2],e=JSON.parse(fs.readFileSync(0,'utf8'));"+
    "const r=g.enterAction(p,'lib/tenonrail-machine-edit',['--path=item.txt'],e);if(r.ok)fs.writeFileSync(require('node:path').join(p,'item.txt'),'late');"+
    "console.log(JSON.stringify(r));process.exit(r.ok?0:7);",gateFile,b],{cwd:tree,windowsHide:true,encoding:'utf8',input:crash.stdout,
      env:{SystemRoot:process.env.SystemRoot,TENONRAIL_CONSOLE_KEY_FILE:path.join(tree,'proof-key')}});
  pass('已签旧回调在真实入口被拒，两个项目的实物均未改变',
    delayed.status===7&&/授权版本已变化/.test(delayed.stdout)&&bytes(a)==='accepted'&&bytes(b)==='initial'
    &&gate.switchTask(b,after,after.id,digest,true).current===null);
  // 两个退出作业等待回收。在第一条回收凭据落盘后，另一交接方先切走且复用第二个子号。
  const pending=gate.taskContract(a,'pending','modify',['item.txt'],policy,{digest,concurrency:2});
  const first=bind(a,'first','review'),second=bind(b,'second','modify');
  const fromNew=change(a,pending,'new');
  const crashed=require('node:child_process').spawnSync(process.execPath,['-e',
    "const g=require(process.argv[1]),p=process.argv[2],d=process.argv[3],c=g.taskContract(p,'pending');"+
    "for(const child of ['one','two']) if(!g.decideTask(p,c,'machine',['--path=item.txt'],{windowDigest:d,child,reserve:true}).allowed)process.exit(2);"+
    "process.exit(23);",gateFile,a,digest],{cwd:tree,windowsHide:true,env:{SystemRoot:process.env.SystemRoot}});
  const link=fs.linkSync;
  let winner,admitted,stale;
  try{
    fs.linkSync=(src,file)=>{
      link(src,file);
      if(path.basename(path.dirname(file))!==digest||JSON.parse(fs.readFileSync(file,'utf8')).kind!=='recover')return;
      fs.linkSync=link;
      winner=change(b,second,pending.id);
      admitted=reserve(b,second,'two');
    };
    stale=change(a,first,pending.id);
  }finally{fs.linkSync=link;}
  pass('并发交接复用子号时，旧任务回收不能释放新任务的在用名额',
    fromNew.allowed&&crashed.status===23&&winner?.allowed&&admitted?.allowed&&!stale.allowed
    &&stale.current?.id===second.id&&stale.activeChildren.join()==='two'&&!change(a,first,second.id).allowed);
  if(gate.taskView(b,second).activeChildren.length)gate.finishTask(b,second,'two',digest);
  pass('任务回读将存在与授权分开，撤销、未激活和错窗口均无授权',
    !!gate.taskStatus&&gate.taskStatus(a,old,digest).found&&!gate.taskStatus(a,old,digest).allowed
    &&!gate.taskStatus(a,first,digest).allowed&&!gate.taskStatus(b,second,'a'.repeat(64)).allowed
    &&gate.taskStatus(b,second,digest).allowed&&gate.switchTask(b,second,second.id,digest,true).allowed
    &&!gate.taskStatus(b,second,digest).allowed&&!gate.taskStatus(a,null,digest).found);
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  // Run the production PowerShell tail with a local child of known status, without account switching.
  if (process.platform==='win32') {
    const writer=require('../../scripts/lib/tenonrail-writer.cjs');
    const shell=writer.findPwsh();
    // 仅验证启动器的退出码。为重投来源核验提供独立目录，不借本机接管信息。
    const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-writer-exit-'));
    const file=path.join(temp,'registry.json');
    const env={TENONRAIL_PROJECT:'exit-test',TENONRAIL_PROJECTS_FILE:file,TENONRAIL_PROJECT_HOME:temp};
    const saved=Object.keys(env).map(key=>[key,process.env[key]]);
    let exits;
    try {
      fs.writeFileSync(file,JSON.stringify({projects:[{project:env.TENONRAIL_PROJECT,projectHome:temp,takenOver:true}]}));
      Object.assign(process.env,env);
      exits=[0,2,7].map(code=>{
        const launch=writer.relaunchCommand([String(code)]);
        const stub='{param([string[]]$ConsoleArguments) & '+writer.psQuote(process.execPath)+' -e "process.exit($($ConsoleArguments[0]))"}';
        if (!launch.includes(writer.psQuote(writer.LAUNCHER))) return null;
        const result=require('node:child_process').spawnSync(shell,['-NoProfile','-NonInteractive','-Command',
          launch.replace(writer.psQuote(writer.LAUNCHER),()=>stub)],{windowsHide:true,encoding:'utf8',timeout:12000});
        return result.status;
      });
    } finally {
      for(const [key,value] of saved){
        if(value===undefined)delete process.env[key];
        else process.env[key]=value;
      }
      fs.rmSync(temp,{recursive:true,force:true});
    }
    pass('写者重投经真实 PowerShell 和子进程仍区分成功、入库失败及拒绝',exits.join(',')==='0,2,7');
  }

  /* ① 验红器唯一口径=退出码 + 拆 \n 字面量抓 FAIL；反锁不许退回行首 grep */
  const verify = read('scripts/tenonrail-red-verify.cjs') || '';
  const registry=require('../../scripts/lib/tenonrail-router-registry.cjs'), gap=require('../../scripts/lib/tenonrail-evolution-gap.cjs');
  const stock=registry.capabilityInventory(ROOT), count=(dir,re)=>fs.readdirSync(path.join(ROOT,dir),{withFileTypes:true}).filter(f=>f.isFile() && re.test(f.name)).length;
  pass('盘点逐项对齐本次检出目录及两本登记册',stock.counts.entries===count('scripts',/^tenonrail-.*\.cjs$/) && stock.counts.suites===count('regression/local',/\.cjs$/)
    && stock.counts.tools===Object.keys(JSON.parse(read('regression/manifests/tenonrail-tools.json')).tools).length && stock.counts.parts===JSON.parse(read('regression/manifests/arch-parts.json')).parts.length);
  const stats=['统计最近3次发版成功的次数','问记忆 查一下近3次内测中成功的次数','数一数最近三次发版成功有几次'];
  pass('三种自然问法使用同一只读账源、过滤条件与数量，陌生统计不派发发版',stats.every(q=>{
    const spec=gap.querySpec(q);return spec?.source==='release' && spec.filter==='成功' && spec.count===3;
  }) && gap.isStatQuestion('统计升级发版时各项耗时'));
  const verifier = require('../../scripts/tenonrail-red-verify.cjs');
  const realGreen = verifier.verify('release-progress-gate');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-console-proof-'));
  try {
    const gate=require('../../scripts/lib/tenonrail-console-gate.cjs');
    const hook=require('../../scripts/tenonrail-hand-knife-hook.cjs');
    const candidate=path.join(dir,'candidate.txt');
    fs.writeFileSync(candidate,'v1');
    const digest=require('node:crypto').createHash('sha256').update('v1').digest('hex');
    const policy={budget:1,hashes:{'candidate.txt':digest},dependencies:['candidate.txt'],
      checks:{delivery:'单件',reuse:'已有中控',gap:'验范围',defense:'不越权',finish:'回执'}};
    taskSwitchProof(dir,pass);
    const brief=require('../lib/task-result-check.cjs').writerChecks(dir);
    pass('已提交未通过和错序回执，通知与账本同一摘要',brief.history===brief.work&&brief.code===3);
    const id='contract-probe',c=gate.taskContract(dir,id,'modify',['allowed.txt'],policy);
    const attempt=(p,file,child)=>gate.decideTask(dir,c,'machine',['--path='+p,'--file='+file],{reserve:true,child});
    pass('错目标、错依赖不能抢占限额',!attempt('other.txt','candidate.txt','a').allowed &&
      !attempt('allowed.txt','other.txt','a').allowed && gate.taskView(dir,c).used===0);
    fs.writeFileSync(candidate,'v2');
    pass('候选漂移拒绝且不占用',!attempt('allowed.txt','candidate.txt','a').allowed&&gate.taskView(dir,c).used===0);
    fs.writeFileSync(candidate,'v1');
    pass('同契约一次可用，同号重放和新号超限均拒',attempt('allowed.txt','candidate.txt','a').allowed&&
      !attempt('allowed.txt','candidate.txt','a').allowed&&!attempt('allowed.txt','candidate.txt','b').allowed);
    let locked=false;
    try{gate.taskContract(dir,id,'review');}catch{locked=true;}
    pass('原号不能换模式',locked && gate.taskContract(dir,id).id===c.id);
    for(const mode of ['review','observe','answer','monitor']){
      const r=gate.taskContract(dir,mode,mode,['allowed.txt']);
      const evt={hook_event_name:'PreToolUse',cwd:dir,tool_name:'Write',tool_input:{file_path:'allowed.txt'}};
      const d=hook.contractTool(dir,mode,'workbuddy',evt);
      pass(mode+' 可读而不能写',gate.decideTask(dir,r,'status',[]).allowed && d.decision.allowed===false
        && hook.contractOutput(d.decision,'workbuddy').hookSpecificOutput.permissionDecision==='deny'&&!fs.existsSync(path.join(dir,'allowed.txt')));
    }
    const writerId='scoped-host';
    gate.taskContract(dir,'unscoped-host','modify');
    const scoped=gate.taskContract(dir,writerId,'modify',['allowed.txt'],{...policy,dependencies:[],hashes:{}});
    const invoke=(task,tool,body,call)=>hook.contractTool(dir,task,'codex',{hook_event_name:'PreToolUse',cwd:dir,
      session_id:'scope-session',turn_id:'scope-turn',tool_name:tool,tool_use_id:call,tool_input:body});
    const empty=invoke('unscoped-host','Write',{file_path:'other.txt'},'empty');
    const conflict=invoke(writerId,'Edit',{file_path:'allowed.txt',path:'other.txt'},'conflict');
    pass('无目标不得写，路径别名冲突时不可任选其一',!empty.decision.allowed && !conflict.decision.allowed
      && /点名/.test(empty.decision.reason) && /不一致/.test(conflict.decision.reason));
    const compound=invoke(writerId,'apply_patch',{command:'*** Begin Patch\n*** Update File: allowed.txt\n*** Delete File: other.txt\n*** End Patch'},'compound');
    pass('复合修改在有余额时也须拒绝，不消耗限额',!compound.decision.allowed
      && /单文件/.test(compound.decision.reason)&&gate.taskView(dir,scoped).used===0);
    const valid=invoke(writerId,'Write',{path:path.resolve(dir,'allowed.txt'),file_path:'allowed.txt'},'good');
    const exhausted=invoke(writerId,'Write',{path:'allowed.txt'},'another');
    pass('同一实际路径经核对后放行一次，之后按限额拒绝',valid.decision.allowed && valid.turn && valid.inputDigest
      && !exhausted.decision.allowed && /限额/.test(exhausted.decision.reason) && gate.taskView(dir,scoped).used===1);
    const file = path.join(dir, 'red.cjs');
    const separated = String.fromCharCode(92) + 'n';
    fs.writeFileSync(file, "console.log('[OK] fixture" + separated + "[FAIL] real-red');process.exit(2);");
    const outcome = verifier.verify(file);
    pass('实际跑器明确回证，非零退出和换行转义的真红可读',
      realGreen.ok && realGreen.exit === 0 && /suite OK/.test(realGreen.out)
      && outcome.red && outcome.exit === 2 && outcome.fails.some(line => line.includes('real-red')));
  } finally { fs.rmSync(dir, { recursive:true, force:true }); }
  /* 注释里解释"为什么不用 grep"是允许的；锁的是真调用行（spawnSync/execSync 跑 grep） */
  pass('反锁：验红器不许真的调用 grep 数 FAIL',
    !/spawnSync\([^)]*grep|execSync\([^)]*grep/.test(verify));

  /* ② 判据刷接两个产出点：落刀机 apply 后 + 直写者收口后 */
  const knife = read('scripts/tenonrail-knife-line.cjs') || '';
  const edit = read('scripts/lib/tenonrail-machine-edit.cjs') || '';
  pass('判据刷接落刀后（require brushAfter）', /tenonrail-suite-brush\.cjs'\)\.brushAfter/.test(knife));
  const direct = require('../../scripts/lib/tenonrail-machine-edit.cjs').selfCheck();
  /* BRUSH_ASSERT_20261208：接受 brush 的两种形态（内联 / 先算后带回执），并**加强**——
     要求回执真的带「未验」栏（notVerified），否则「改完了」会被读成「验过了」。 */
  pass('直写自证保留真实复验红与未验，改件和退役均回传影响面', direct.ok
    && /brushAfter\(\{ after: '直写者'/.test(edit)
    && /(?:brush:\s*verifyImpact\(o,\s*changeSet\)|const\s+brush\s*=\s*verifyImpact\(o,\s*changeSet\))/.test(edit)
    && /notVerified/.test(edit)
    && /brush:\s*verifyImpact\(o,\s*\[rel, retired\.registerPath\]\)/.test(edit));

  /* ③ 判官笔接分析器产出口（draftLandBlock） */
  const analyze = read('scripts/lib/tenonrail-draft-analyze.cjs') || '';
  pass('判官笔接落刀正文产出口',
    /require\('\.\.\/\.\.\/scripts\/tenonrail-judgment-pen\.cjs'\)/.test(analyze) && /pen\.inspect/.test(analyze));

  /* ④ console-bus 幂等 + 原话入账 */
  const bus = read('scripts/lib/tenonrail-console-bus.cjs') || '';
  // 文本中的冒号与空格不构成幂等。写本次影子账，再独立检查落下几条。
  const shadow=path.join(require('node:os').tmpdir(),'tr-order-'+require('node:crypto').randomUUID()+'.jsonl');
  const previous=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
  try {
    process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=shadow;
    const api=require('../../scripts/lib/tenonrail-console-bus.cjs');
    if(api.BOOK()!==shadow)throw Error('派发测试须独占影子账');
    const order={runId:'test-order',taskId:'trial',project:'sample',intentId:'draft',input:'测试  原话',args:['--check','test']};
    const first=api.dispatch(order),again=api.dispatch({...order});
    const rejected=[{project:'other'},{taskId:'other'},{args:['--check','changed']},{input:'变更'},{intentId:'pressure'}].every(diff=>{
      try {api.dispatch({...order,...diff});return false;}catch(e){return /同号派发/.test(e.message);}
    });
    const readback=api.inspect();
    pass('bus 同 runId 幂等不重复入账',!first.reused && again.reused && first.kind===again.kind &&
      !readback.readError && !readback.damagedLines.length && readback.rows.length===1 && readback.rows[0].input===order.input);
    pass('同号异参不得沿用，单独查号只读原账',rejected && api.dispatch({runId:order.runId}).reused && api.inspect().rows.length===1);
  } finally {
    if(previous===undefined)delete process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
    else process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=previous;
    if(fs.existsSync(shadow))fs.unlinkSync(shadow);
  }
  /* 2026-11-29：bus 账册路径改动态函数（影子账隔离），判据不再钉 `appendFileSync(BOOK` 字面——
     按"判据只兜底"改语义匹配：input 原文入账 + appendFileSync 写到账册变量。 */
  pass('bus 原话原样入账（input 全文）', /input:\s*input/.test(bus) && /appendFileSync\(\s*book\s*,/.test(bus));

  /* ④c 输入端节流：判据绿折叠红展开（TENONRAIL_QUIET=1）——只省绿套件输出，红必须全展开 */
  const runner = read('regression/lib/suite-runner.cjs') || '';
  pass('判据runner有quiet绿折叠红展开',
    /TENONRAIL_QUIET/.test(runner) && /!quiet \|\| !result\.ok/.test(runner));
  pass('反锁：quiet不许折叠红套件', /if \(!quiet \|\| !result\.ok\)/.test(runner));

  /* ④b 防红追溯：同类红再来必须能查上次修法深度（主人 2026-11-29 令） */
  const trace = read('scripts/tenonrail-red-trace.cjs') || '';
  const repair = read('scripts/tenonrail-red-repair-machine.cjs') || '';
  pass('防红追溯器能从repair-log按class查历次修法',
    /raw\.class|raw \|\| \{\}/.test(trace) && /DEPTH_RANK/.test(trace));
  pass('修红器ack后接追溯指路（非阻断，同深度提示换更根修法）',
    /tenonrail-red-trace\.cjs'\)/.test(repair) && /防红追溯·指路/.test(repair)
    && /不影响本次收单/.test(repair));

  /* ⑤ 长活回执只 planned，不假称已后台起 */
  const consoleSrc = read('scripts/tenonrail-console.cjs') || '';
  pass('长活只回 planned 不假称已起', /kind:\s*'planned'/.test(consoleSrc));
  /* 自检文案里引用"不假称已后台起"是允许的；锁的是真回执字符串（human: '已后台起…'） */
  pass('反锁：不许把"已后台起"写进真实回执', !/human:\s*['"`][^'"`]*已后台起/.test(consoleSrc));

  /* ── 反锁 1：不许把判据改松（本件不许静默跳过／写死绿） ── */
  const self = fs.readFileSync(__filename, 'utf8');
  /* 自指陷阱：禁形字面不写在源码里，拼接构造（否则判据读自己必命中） */
  const ban = 'if (' + '!' + String.fromCharCode(92) + 'w+) return';
  pass('反锁：本件不许条件早退静默跳过', self.indexOf(ban) < 0);

  /* 2026-12-01 P0-1：临窗把 draft-analyze 改成按完整路径绑定——验真实行为：
     多件稿逐件生成落刀正文，a.php 得 a 的原文/换成、b.php 得 b 的，互不串件。
     旧判据只验"接了产出口"，覆盖清单缺件照样绿（P0-1 病根），这里补行为断言。 */
  pass('P0-1 多件稿逐件生成落刀正文（不串件、不缺件）', (function () {
    try {
      const an = require('../../scripts/lib/tenonrail-draft-analyze.cjs');
      const ask = '产品文件 api/a.php\n原文：\n```\nold-A\n```\n换成：\n```\nnew-A\n```\n'
        + '产品文件 api/b.php\n原文：\n```\nold-B\n```\n换成：\n```\nnew-B\n```';
      const a = String(an.draftLandBlock(ask, 'api/a.php', 0) || '');
      const b = String(an.draftLandBlock(ask, 'api/b.php', 1) || '');
      return a.indexOf('old-A') >= 0 && a.indexOf('new-A') >= 0 && a.indexOf('old-B') < 0
        && b.indexOf('old-B') >= 0 && b.indexOf('new-B') >= 0 && b.indexOf('old-A') < 0;
    } catch (e) { return false; }
  })());

  /* ── 反锁 2：另一形回潮 ────────────────────────────────────── */
  pass('反锁：本件不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));

  /* ── §6.3 槽位 ⊇ 机器自己解析的旗标（2026-12-08 并入）
     判据：对每个中控意图，slots ∪ manualFlags ∪ internalFlags 覆盖该机器「自己解析的旗标」。
     旗标来源只认解析调用（argVal/argv.indexOf/_flags.has/includes），不取源码任意字面——
     那样会把 git 的 --name-only/--cached 也算进来。 */
  const INTERNAL_NAME = /^--(help|self-check|flags|dry-run|guide|verbose|json|version)$/;
  function ownFlags(abs) {
    const src = fs.readFileSync(abs, 'utf8');
    const set = new Set();
    let m;
    const r1 = /(?:argVal|argval|argIndexOf|flagVal|has|indexOf|(?:process\.argv|argv|args)\.includes|startsWith|filter)\s*\(\s*'(--[a-z0-9-]+)'/g;
    while ((m = r1.exec(src)) !== null) set.add(m[1]);
    const r2 = /['"](--[a-z0-9-]{2,})['"]\s*(?:===|!==)/g;
    while ((m = r2.exec(src)) !== null) set.add(m[1]);
    return Array.from(set).filter(function (f) { return !INTERNAL_NAME.test(f); });
  }
  const INTENTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/console-intents.json'), 'utf8')).intents || [];
  let measurable = 0;
  const uncoveredFlags = [];
  INTENTS.forEach(function (it) {
    const mm = String(it.machine || '');
    const abs = [path.join(ROOT, 'scripts', mm + '.cjs'), path.join(ROOT, 'scripts', 'lib', mm + '.cjs')]
      .find(function (p) { return fs.existsSync(p); });
    if (!abs) return;
    measurable += 1;
    const slots = Object.keys(it.slots || {});
    const manual = (it.manualFlags || []).map(String);
    const internal = (it.internalFlags || []).map(String);
    ownFlags(abs).forEach(function (f) {
      if (slots.indexOf(f.replace(/^--/, '')) >= 0) return;
      if (manual.indexOf(f) >= 0) return;
      if (internal.indexOf(f) >= 0) return;
      uncoveredFlags.push(it.id + ' ' + f);
    });
  });
  pass('可对账的意图 ≥ 14 台', measurable >= 14);
  pass('槽位 ⊇ 机器旗标（正门到不了 = 0）', uncoveredFlags.length === 0);
  if (uncoveredFlags.length) lines.push('    到不了：' + uncoveredFlags.slice(0, 20).join(', '));
  /* 反全量兜底：去掉 manual/internal 后 draft 必须仍有漏，否则说明提取器空转（假绿防线）。 */
  const probeIntent = INTENTS.filter(function (x) { return x.id === 'draft'; })[0];
  const probeCount = (function () {
    if (!probeIntent) return 0;
    const abs = [path.join(ROOT, 'scripts', String(probeIntent.machine) + '.cjs'), path.join(ROOT, 'scripts', 'lib', String(probeIntent.machine) + '.cjs')]
      .find(function (p) { return fs.existsSync(p); });
    if (!abs) return 0;
    const slots = Object.keys(probeIntent.slots || {});
    return ownFlags(abs).filter(function (f) { return slots.indexOf(f.replace(/^--/, '')) < 0; }).length;
  })();
  pass('提取器非空转（draft 去掉 manual/internal 后仍有漏）', probeCount > 0);
  /* ── §6.5 双源一致性：阶段指南在 .cjs 与 manifests/draft-stages.json 各有一份 */
  const stageDrift = (function () {
    try {
      const cjs = require('../../scripts/lib/tenonrail-draft-stage-guide.cjs').STAGES || [];
      const js = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/draft-stages.json'), 'utf8')).stages || [];
      if (cjs.length !== js.length) return '件数不同 ' + cjs.length + ' vs ' + js.length;
      const bad = [];
      js.forEach(function (x) {
        const m = cjs.filter(function (y) { return y.id === x.id; })[0];
        if (!m) { bad.push(x.id + ' 只在 JSON'); return; }
        ['first', 'next', 'trap'].forEach(function (k) {
          if (String(m[k] || '') !== String(x[k] || '')) bad.push(x.id + '.' + k);
        });
      });
      return bad.join(', ');
    } catch (e) { return '读不到：' + (e && e.message); }
  })();
  pass('阶段指南双源一致（.cjs 与 manifests/draft-stages.json）', stageDrift === '');
  if (stageDrift) lines.push('    漂移：' + String(stageDrift).slice(0, 200));
  return { ok: ok, lines: lines, name: 'local/console-defense' };
}

module.exports = { taskSwitchProof, name: 'local/console-defense', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
