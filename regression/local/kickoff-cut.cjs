'use strict';

/**
 * 开工落刀链：主人写开工 → tenonrail-kickoff-cut.cjs 编排，不许 Agent 手改稿/产品。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel.replace(/\//g, path.sep)), 'utf8');
}

// 构造排障日志和交接，不注入签发结果。检查交稿之后再换取证时，实际签发是否仍受约束。
function checkDebugOrigin(pass,{key,home,head,file,plan,md,source,git}) {
  const sha=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');
  const scope=require('../../scripts/lib/tenonrail-cut-scope.cjs');
  const handoff=require('../../scripts/lib/tenonrail-debug-handoff.cjs');
  const bus=require('../../scripts/lib/tenonrail-console-bus.cjs');
  const event={...key,file:process.env.TENONRAIL_CONTINUE_SHADOW,from:'中控',eventId:'first',text:source.original};
  const task=require('../../scripts/tenonrail-continue.cjs');
  task.taskEvent({...event,kind:'request'});
  task.taskEvent({...event,kind:'result',text:'隔离测试的排障回执'});
  const book=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK,old=fs.readFileSync(book);
  const report={project:key.project,phase:'evidence-collected',logs:{matched:1,digest:sha('original')},head};
  const sourceRunId='first',handoffRunId='transfer',draft={...key,plan,runId:'draft'};
  const reportDigest=sha(JSON.stringify(report)),claimDigest=sha('claim');
  const digest=sha(JSON.stringify([reportDigest,file,claimDigest]));
  const debug=(runId,kind)=>({...key,runId,kind,intentId:'debug',exitCode:kind==='completed'?0:null});
  const proof={...key,kind:'debug-evidence',source:'live',sourceRunId,report,requestDigest:sha(event.text)};
  const link={...draft,kind:'debug-handoff',handoffRunId,sourceRunId,target:file,digest,claimDigest,reportDigest};
  const rows=[source,debug(sourceRunId,'dry'),proof,debug(sourceRunId,'completed'),debug(handoffRunId,'dry'),
    {...key,kind:'debug-transfer',handoffRunId},{...draft,kind:'draft-accepted'},link,debug(handoffRunId,'completed')];
  const issue=reviewHead=>{
    fs.writeFileSync(book,'');
    rows.forEach(row=>bus.record(row));
    return scope.cutBinding({...key,plan,home,md,head,book:bus.inspect(),
      st:{...key,pos:'draft',debugBinding:{sourceRunId,digest}}},reviewHead);
  };
  const verify=handoff.verifyDebugDraft;
  try {
    const initial=issue();
    report.logs.digest=sha('changed');
    let rejected=false;
    try{issue();}catch(e){rejected=/排障|取证|交接/.test(e.message);}
    pass('合法排障交稿可签，交稿后换日志摘要拒签',!!initial && rejected);
    handoff.verifyDebugDraft=()=>undefined;
    pass('断开交接核验时换日志确会被放过',!!issue());
    handoff.verifyDebugDraft=verify;
    report.logs.digest=sha('original');
    pass('恢复原证据仍签同一份差异',issue()===initial);
    fs.writeFileSync(path.join(home,file),'const pageSize = 12;\n');
    git('commit','--only','-qm','apply paging change','--',file);
    const child=git('rev-parse','HEAD').toString().trim();
    const denied=value=>{try{issue(value);return false;}catch(e){return /取证|交接|提交/.test(e.message);}};
    const review=issue(child);
    pass('已提交的排障交接只准按本刀子提交续验，不能按父提交重签写入',
      !!review && review!==initial && denied() && denied(head));
    report.logs.digest=sha('changed');
    pass('续验仍拒绝交稿后被替换的取证报告',denied(child));
  } finally {handoff.verifyDebugDraft=verify;fs.writeFileSync(book,old);}
}

// 用独立产品仓和原话账重新签发。检查原始项目身份，不能只比较两次签名是否相同。
function checkReissue(pass) {
  const map = require('../../scripts/tenonrail-intent-map.cjs');
  const bus = require('../../scripts/lib/tenonrail-console-bus.cjs');
  const boundary = require('../../scripts/lib/tenonrail-intent-boundary.cjs');
  const chain = require('../../scripts/tenonrail-chain-run.cjs');
  const env = require('../../scripts/lib/tenonrail-project-git.cjs').gitTargetEnv();
  const scratch = fs.realpathSync.native(require('node:os').tmpdir());
  const tmp = fs.mkdtempSync(path.join(scratch,'tr-reissue-'));
  const product=path.join(tmp,'product'), twin=path.join(tmp,'twin');
  const config={TENONRAIL_PROJECT:'sample',TENONRAIL_PROJECT_HOME:undefined,TENONRAIL_PROJECTS_FILE:path.join(tmp,'registry.json'),
    TENONRAIL_CONTINUE_SHADOW:path.join(tmp,'tasks.jsonl'),TENONRAIL_CONSOLE_SHADOW_BOOK:path.join(tmp,'source.jsonl')};
  const restore=Object.fromEntries(Object.keys(config).map(k=>[k,process.env[k]]));
  const apply=obj=>{for(const [k,v] of Object.entries(obj)) {if(v===undefined)delete process.env[k];else process.env[k]=v;}};
  const key={project:config.TENONRAIL_PROJECT, taskId:path.basename(tmp)};
  const file='content/js/tenonrailHomePageLoad.js',plan='docs/wip/_drafts/'+key.taskId+'.md';
  const register=(dir,extra=[])=>fs.writeFileSync(config.TENONRAIL_PROJECTS_FILE,JSON.stringify({projects:[
    {project:key.project,projectHome:dir,productDirs:['content'],takenOver:true},...extra]}));
  const git=(...args)=>require('node:child_process').execFileSync('git',[
    '-c','user.name=fixture','-c','user.email=fixture@example.invalid','-c','core.autocrlf=false',...args
  ],{cwd:product,env,stdio:'pipe',windowsHide:true,timeout:10000});
  const issue=()=>chain.signedCutScope(tmp,[plan],key.taskId);
  const refused=pattern=>{try { issue();return false; } catch (e) {return pattern.test(e.message);}};
  try {
    apply(config);
    fs.mkdirSync(path.dirname(path.join(product,file)),{recursive:true});
    fs.mkdirSync(path.dirname(path.join(tmp,plan)),{recursive:true});
    fs.writeFileSync(path.join(product,file),'const pageSize = 10;\n');
    git('init','-q');
    git('add','--',file);
    git('commit','--only','-qm','initial','--',file);
    fs.cpSync(product,twin,{recursive:true});
    register(product);
    const source=map.capture(key,'每页显示12条','first');
    bus.record({...key,kind:'draft-accepted',runId:'draft',plan});
    const body=map.bind(['# 隔离分页入口测试','文档版本：2026-12-16','快稿：小改','状态：已开刀',
      '本刀产品文件清单：'+file,'## 已拍板','| # | 决定 |','|---|---|','','## 现网缺口清单',
      '当前页只取十条，需要十二条。','## 精确实现','只改下方字面中的数值。','## 自测回归',
      'regression/local/kickoff-cut.cjs','## 回归先扫','检查相邻模块和换稿后留下的文件。','## 验收表',
      '每页显示十二条。同名相邻模块字节不变。','## 执行记录','仅在合成项目走开工子进程。','## 落刀正文',
      '块 1：`'+file+'`。原文：','```','const pageSize = 10;','```','换成：','```','const pageSize = 12;','```',''
    ].join('\n'),source,'行业最优解采用单值替换，保留其余代码，复查分页值与邻件。');
    fs.writeFileSync(path.join(tmp,plan),body);
    const initial=issue();
    const valid=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
    pass('原话采集和合法签发都核到同一产品基准',!!source.order?.base && valid(initial));
    register(twin);
    pass('同名同提交的副本不能重新签发',refused(/项目基准/));
    const verify=boundary.checkAt;
    try {
      boundary.checkAt=()=>true;
      pass('断开原单基准核对后同名副本确实获得签发',valid(issue()));
    } finally { boundary.checkAt=verify; }
    register(product,[{project:'other',projectHome:product,takenOver:true}]);
    pass('重复归属不得签发',refused(/接管项目/));
    register(product+'/content/..');
    pass('根目录折返不得签发',refused(/折返/));
    register(product);
    process.env.TENONRAIL_PROJECT_HOME=twin;
    pass('覆盖工作区不得借原单签发',refused(/接管项目/));
    delete process.env.TENONRAIL_PROJECT_HOME;
    pass('原登记恢复后仍可签发',initial===issue());
    checkDebugOrigin(pass,{key,home:product,head:source.order.base,file,plan,md:body,source,git});
    git('commit','--allow-empty','-qm','changed revision');
    pass('仓未换但原始提交变化后不重新签发',refused(/原单基准/));
  } finally {
    apply(restore);
    const cleanup=fs.realpathSync.native(tmp);
    if (path.dirname(cleanup)!==scratch || cleanup!==tmp || !path.basename(tmp).startsWith('tr-reissue-'))
      throw Error('隔离测试目录变化，保留现场');
    fs.rmSync(cleanup,{recursive:true,force:true});
  }
}

function run() {
  require('../lib/product-root.cjs').productRoot(ROOT); // 独立公开仓未接管产品时由套件运行器按不适用跳过
  const lines = [];
  let ok = true;
  function pass(name, cond, why) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (why ? ' — ' + why : ''));
    if (!cond) ok = false;
  }
  const lib = require('../../scripts/lib/tenonrail-kickoff-cut.cjs');
  const cli = read('scripts/tenonrail-kickoff-cut.cjs');
  const cut = read('scripts/tenonrail-plan-cut.cjs');
  const road = read('scripts/lib/tenonrail-machine-road.cjs');
  pass('开工链 lib 存在', typeof lib.runKickoffCut === 'function');
  pass('开工链 CLI 自引', /tenonrail-kickoff-cut\.cjs/.test(cli) && /--self-check/.test(cli));
  pass('plan-cut 认 --开工', /--开工/.test(cut) && /tenonrail-kickoff-cut/.test(cut));
  pass('正路指开工命令', /tenonrail-kickoff-cut/.test(road));
  pass('凭据续签只在 kickoff', /refreshReceiptAfterKickoff/.test(String(lib.refreshReceiptAfterKickoff)));
  const pcm = require('../../scripts/lib/tenonrail-plan-commit.cjs');
  pass('落刀后自动入库', typeof pcm.commitAfterKnife === 'function');
  pass('开工链含 cut-guard', /runCutGuard/.test(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-kickoff-cut.cjs'), 'utf8')));
  pass('开工链末步=测试器', /runKnifeTest/.test(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-kickoff-cut.cjs'), 'utf8')));
  pass('写稿 deliver 入库', /commitAfterDeliver/.test(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-draft-machine.cjs'), 'utf8')));
  /* ── 收工上报（2026-11-20）：落刀的每个收工点都要留过程账 ──────────
   * 以前"稿有问题/未知异常/缺环"只活在现场人脑子里，进化机看不见。
   * 另外两处实测缺口：稿不存在时 ensureWriteDeliver 直接抛 ENOENT 崩栈；
   * 崩了以后连上报都走不到——所以要壳里 catch。 */
  const shellSrc = read('scripts/tenonrail-kickoff-cut.cjs');
  const koLib = read('scripts/lib/tenonrail-kickoff-cut.cjs');
  /* 2026-11-26：从钉字面改钉语义（四级判据规则）——实现是
     `const rep = wr.fromKickoff(...); wr.end(rep, {})`，旧字面 `wr.end(wr.fromKickoff(` 已不存在。
     验的是"壳在 runKickoffCut 之后用 fromKickoff 造报告并 wr.end 上报"，不钉调用的具体写法。 */
  pass('上报：壳在 runKickoffCut 之后调 wr.end(fromKickoff(...))（不写报告＝没盘点）',
    /wr\.fromKickoff\s*\(/.test(shellSrc) && /wr\.end\s*\(/.test(shellSrc)
    && shellSrc.indexOf('tenonrail-work-report.cjs') > 0
    && shellSrc.indexOf('runKickoffCut') < shellSrc.indexOf('wr.fromKickoff'));
  pass('上报：开工链抛异常也上报（catch 后造 crash → tool-anomaly，不是静默死掉）',
    /catch \(eKick\)[\s\S]{0,400}crash:/.test(shellSrc));
  pass('稿不存在不崩栈：干净返回「读不到稿」（原先 fs.readFileSync 抛 ENOENT）',
    koLib.indexOf("if (!fs.existsSync(abs(rel)))") > 0
    && /读不到稿/.test(koLib));
  const wrLib = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-work-report.cjs'));
  const crashRep = wrLib.fromKickoff({ ok: false, plan: 'docs/wip/a.md', steps: [], crash: 'ENOENT: open x' });
  pass('fromKickoff：崩溃无 steps 时也产出一条 tool-anomaly（不许消失）',
    crashRep.signals.length === 1 && crashRep.signals[0].kind === 'tool-anomaly'
    && /ENOENT/.test(crashRep.signals[0].text));

  /* 2026-11-28 根修补锁：第三处块头消费端漏同步。
     行为级真调：productKnifePlan 认机器产出 `块 N（拍板 M）：` + 老式 `块 N：`，
     无块头不认。此前 19 处判据无一覆盖此函数，11-28 根修只同步了另两处消费端。
     三条真调覆盖两形态+一负向；旧正则对机器块头认不出的反面对照写在下面。 */
  const mkPlan = function (head) {
    return '## 落刀正文\n' + head + '`a.js`。原文：\n\n```\nx\n```\n\n换成：\n\n```\ny\n```\n\n本刀产品文件清单：a.js\n';
  };
  pass('productKnifePlan 认机器块头（拍板形态）', lib.productKnifePlan(mkPlan('块 1（拍板 1）：')));
  pass('productKnifePlan 认老式块头（向后兼容）', lib.productKnifePlan(mkPlan('块 1：')));
  pass('productKnifePlan 负向：无块头不认', !lib.productKnifePlan('## 落刀正文\n（空）\n本刀产品文件清单：a.js\n'));
  const oldRe = /块\s*\d+[：:]/;
  pass('反面对照：旧正则只认老式、认不出机器块头（解释缺口为何此前抓不到）',
    oldRe.test('块 1：') === true && oldRe.test('块 1（拍板 1）：') === false);

  // 在隔离模块里穿过正式入口，只替换磁盘、Git、套件进程与发布边界。禁止写主仓。
  // 断开一次调用后，同一测试必须看见顺序、结果或回执发生变化。
  let traceWhy;
  function traceCut(disconnect) {
    const trace=[], plan='docs/wip/_drafts/fixed.md', productSha='1'.repeat(40);
    const files=['content/js/tenonrailHomeWarmPull.js'];
    const record=name=>{trace.push(name);return [];};
    const scope=require('../../scripts/lib/tenonrail-machine-scope.cjs');
    const dep=require('../../scripts/tenonrail-domain-deps.cjs');
    const dependencies={
      'fs':{},'path':path,'child_process':{},'./tenonrail-machine-ledger.cjs':{LEDGER_REL:'docs/wip/_机器写账.jsonl'},'./tenonrail-machine-scope.cjs':scope,
      './tenonrail-paths.cjs':{projectHome:()=>path.join(ROOT,'isolated-product'),
        currentProject:()=>({project:disconnect==='foreign'?'listdemo':'tenonrail'})},
      '../tenonrail-dep-graph.cjs':{registeredGraph:()=>null},
      './tenonrail-plan-cut-guard.cjs':{parseGateList:()=>[],runCutGuard:()=>{record('guard');return {ok:true};}},
      '../tenonrail-domain-deps.cjs':{affectedDomains:dep.affectedDomains,cutDependencies:()=>record('deps')},
      '../tenonrail-quality-scan.cjs':{cutBaseline:()=>{record('quality');return null;}},
      '../tenonrail-virus-clock.cjs':{virusFresh:()=>({ok:true})},
      './tenonrail-knife-tester.cjs':{runKnifeTest:()=>{record('knife');return {closed:true,ok:true};}},
    };
    const load=(name,body,stubs)=>{
      const file=path.join(ROOT,'scripts/lib',name+'.cjs'), mod={exports:{}};
      const use=key=>{if (!Object.hasOwn(dependencies,key)) throw Error('未隔离的调用 '+key);return dependencies[key];};
      require('node:vm').compileFunction(body+'\n'+stubs,['require','module','__dirname','io'])(use,mod,path.dirname(file),{record,files,productSha});
      return mod.exports;
    };
    let code=read('scripts/lib/tenonrail-plan-commit.cjs');
    if (disconnect==='deps') code=code.replace('dep.cutDependencies(root,product)','[]');
    if (disconnect==='contracts') code=code.replace('contracts(root,product);','[];');
    dependencies['./tenonrail-plan-commit.cjs']=load('tenonrail-plan-commit',code,[
      'collectCutFiles=()=>({ok:true,files:[]});productFilesForCut=()=>({md:"",files:io.files});',
      'commitProductCut=()=>{io.record("product");return {ok:true,files:io.files,sha:io.productSha}};',
      'cutContracts=()=>io.record("contracts");cutHeartAnchors=()=>io.record("anchors");'
    ].join('\n'));
    const body=disconnect==='proof'?koLib.replace('const checked=settleCutEvidence(plan,committed,knifeTestVerified);','const checked={ok:true};'):koLib;
    const kick=load('tenonrail-kickoff-cut',body,[
      'verifyCutEvidence=(plan,cm)=>{io.record("proof");const suites=cutSuites(cm.sync,[],[]);',
      'return {id:"cut-evidence",ok:true,evidence:{version:1,productSha:cm.productSha,machineSha:"2".repeat(40),',
      'sync:cm.sync,verified:true,declared:[],hearts:[],suites,receiptId:"3".repeat(32),assertions:Object.fromEntries(suites.map(n=>[n,1]))}}};',
      'module.exports.run=finishApplied;'
    ].join('\n'));
    const r=kick.run(plan,{},[],{},'');
    if (!disconnect && !r.ok) traceWhy=r.why || r.steps?.at(-1)?.note;
    if (disconnect==='foreign') return !r.ok && !trace.length && /独立项目.*依赖图登记/.test(r.why);
    const work=wrLib.fromKickoff({plan,ok:r.ok,verified:r.knifeTestVerified,steps:r.steps,commitSha:r.commitSha?.slice(4)});
    return r.ok && work.recovery.state==='cut-verified'
      && lib.validateCutEvidence(work.recovery.cutEvidence,productSha)
      && trace.join()==='product,quality,deps,contracts,anchors,guard,knife,proof';
  }
  pass('实调开工收尾和入库，先产生依赖、契约、正锁再选测并随原单上报',traceCut(),traceWhy);
  pass('同路径异项目缺独立依赖图时，入库与基线跟账前即返回原因',traceCut('foreign'));
  for(const name of ['deps','contracts','proof']) pass('断接对照：停用 '+name+' 必能检出',!traceCut(name));
  // 走真实 plan-cut 开工分支。只替换隔离磁盘、凭据来源、自检和落盘动作。
  // 在回读期间换稿与在钉锚之后换稿必须分开测试。全过程不触碰项目和正式派发。
  function captureCut(source,mode) {
    const sign=require('../../scripts/lib/tenonrail-deliver-receipt.cjs').shaOfText;
    const rel='docs/wip/_drafts/local-cut.md';
    const original='状态：已开刀\n## 落刀正文\n改动甲\n',other=original.replace('改动甲','改动乙');
    let disk=original,applied='',err='',verified=0;
    const done={},mock={
      path,fs:{existsSync:()=>true,readFileSync:()=>disk},child_process:{},
      './lib/tenonrail-machine-road.cjs':{hintFor:()=>''},'./lib/tenonrail-exit-codes.cjs':{},
      './lib/tenonrail-redact.cjs':{redact:v=>v},
      './lib/tenonrail-knife-machine.cjs':{
        productFiles:()=>[],selfCheck:()=>({ok:true}),
        inspect:()=>({judged:[{state:'pending'}]}),
        applyPlan:md=>{applied=md;throw done;}
      },
      './lib/tenonrail-kickoff-cut.cjs':{productKnifePlan:()=>true},
      './lib/tenonrail-deliver-receipt.cjs':{shaOfText:sign,verify:()=>{
        verified++;
        if(mode==='replaced')disk=other;
        return {ok:true,receipt:{plan:rel,draftSha:sign(disk)}};
      }},
      './lib/knife-parts/line-drift.cjs':{selfCheck:()=>({ok:true}),
        seat:(_r,_p,_write,guard)=>{
          // 单独检验凭据和内存是否一致。磁盘恢复原内容后，末次回读也看不出中间的换稿。
          if(mode==='replaced')disk=original;
          if(mode==='reanchored') {
            disk=original.replace('状态','锚点第 2 行\n状态');
            if(guard)guard.after=disk;
          }
          if(mode==='late')disk=other;
          if(mode==='crlf')disk=original.replace(/\n/g,'\r\n');
          return {ok:true,changed:mode==='reanchored',lines:[]};
        }}
    };
    const env={argv:['node','plan-cut','--apply',rel],env:{TENONRAIL_VIA_KICKOFF:'1'},
      stdout:{write(){}},stderr:{write(x){err+=x;}},on(){},exit(code){throw {code};}};
    let exit;
    try {
      require('node:vm').compileFunction(source,['module','require','__dirname','process'],
        {filename:'plan-cut-test.cjs'})({},id=>{
        if(!Object.hasOwn(mock,id))throw Error('意外依赖 '+id);return mock[id];
      },path.join(ROOT,'scripts'),env);
    }catch(e){if(e!==done){if(!Number.isInteger(e.code))throw e;exit=e.code;}}
    return {applied:applied===original,verified,exit,err};
  }
  const validCut=captureCut(cut,'valid');
  pass('入刀使用最初核实的交付正文',validCut.applied && validCut.verified===1);
  for (const mode of ['crlf','reanchored']) pass('同稿换行或本次合法重钉允许原稿落刀 '+mode,captureCut(cut,mode).applied);
  for (const mode of ['replaced','late']) {
    const failed=captureCut(cut,mode);
    pass('不得用旧稿继续写入 '+mode,!failed.applied && failed.exit===3 && failed.err.includes('未写产品'));
    const mutant=mode==='replaced'?cut.replace('v.ok && v.receipt?.draftSha !== rec.shaOfText(md)','false'):
      cut.replace(/if \(readPlan\(rel\).*? !== guard\.after\)/,'if (false)');
    pass('断开交付快照核对后同例确实触及写入 '+mode,mutant!==cut && captureCut(mutant,mode).applied);
  }
  checkReissue(pass);
  const sc = lib.selfCheck();
  pass('开工链 selfCheck', sc.ok, sc.lines.join('; '));
  return { ok: ok, lines: lines };
}

// 调用方只提供输入。复核交付、清理本次上下文和核对刀测结论都由待测实现执行。
function observeKickoff(load) {
  const project='demo',taskId='task',plan='docs/wip/_drafts/review.md',version='v1';
  const text='<!-- tenonrail-intent demo -->',order={base:'a'.repeat(40)};
  const implementation={project,taskId,runId:'draft'};
  const receipt={implementation,plan,intentVersion:version,draftSha:text,command:'--deliver',
    ok:true,exitCode:0,writeDraftOk:true,deliverable:true};
  const accepted={...implementation,kind:'draft-accepted',plan,delivered:true,order};
  const done={...implementation,kind:'completed',intentId:'draft',machine:'tenonrail-draft-machine',exitCode:0};
  // 仅演练交付身份和同组刀测，不读取项目页面。
  const block={file:'legal/fixture-kickoff.html',before:'old',after:'new'};
  const identity=JSON.stringify([project,taskId,version,[block]]);
  const basis={project,taskId,version,order};
  let rows,inside;
  const cut=load({
    fs:{readFileSync:()=>text},child_process:{},'node:crypto':require('node:crypto'),
    './tenonrail-paths.cjs':{currentProject:()=>({project})},
    './tenonrail-writer.cjs':{LAUNCHER:'C:\\ProgramData\\TenonRail-Writer\\test.cjs',
      checkSender(){},isWriter:()=>false,originFor:()=>'original'},
    './tenonrail-console-bus.cjs':{inspect:()=>({rows})},
    './tenonrail-deliver-receipt.cjs':{read:()=>receipt,shaOfText:x=>x},
    '../tenonrail-intent-map.cjs':{
      digest:JSON.stringify,revisions:()=>[basis],reviewBlocks:()=>[{...block,pending:[]}],
      assess:()=>{
        inside=cut.hostDeliveryMatches?.(basis,identity)===true;
        return {checked:true,ok:inside};
      }
    },
    './tenonrail-machine-scope.cjs':{contractInputs:()=>[]},
    '../tenonrail-domain-deps.cjs':{affectedDomains:()=>[]}
  },'win32');
  function run(events,origin='original') {
    rows=events;
    inside=undefined;
    let passed=false;
    try{cut.prepareCutWitness(['落刀','--exec',plan,'--task-id='+taskId],origin);passed=true;}
    catch(e){if(!String(e.message).includes('原件复验未过'))throw e;}
    return [inside,passed,cut.hostDeliveryMatches?.(basis,identity)===true];
  }
  const productSha=order.base,name='local/registry-sync';
  const sync={productSha,version:1,complete:true,files:[block.file],qualityHash:null,
    contractInput:false,versionLists:false,dependencyDomains:[],contractFiles:[],dependencyFiles:[],heartCommits:[]};
  const evidence={productSha,machineSha:'b'.repeat(40),sync,version:1,verified:true,declared:[name],
    hearts:[],suites:[name],assertions:{[name]:1},receiptId:'c'.repeat(32)};
  const verify=(diff,head=productSha)=>cut.validateCutEvidence({...evidence,...diff},head);
  return {delivered:run([accepted,done]),failed:run([accepted,{...done,kind:'failed'}]),
    cancelled:run([accepted,done,{...implementation,kind:'skill-cancelled'}]),
    wrongOrigin:run([accepted,done],'different'),pending:run([{...accepted,delivered:false},done]),
    tested:verify({}),noAssertions:verify({assertions:{[name]:0}}),wrongHead:verify({},'d'.repeat(40))};
}
const preservation={
  file:'scripts/lib/tenonrail-kickoff-cut.cjs',
  callers:['scripts/lib/tenonrail-writer.cjs → prepareCutWitness','scripts/lib/tenonrail-knife-route.cjs → validateCutEvidence'],
  observe:observeKickoff,expected:{
    delivered:[true,true,false],failed:[false,false,false],cancelled:[false,false,false],
    wrongOrigin:[false,false,false],pending:[false,false,false],tested:true,noAssertions:false,wrongHead:false
  }
};

// 走链机的实际回读入口。首件回放与双审提交用不同证据，原来两者共用后一种校验。
function landingObservations(load) {
  const base='b'.repeat(40),head='c'.repeat(40),file='content/example.js',plan='docs/wip/_drafts/example.md';
  const version='v',identity='i',digest='a'.repeat(64),artifact={plan,productHead:head,runId:'cut',cutDigest:digest};
  const replay={identity,method:'first-replay',runId:'draft',version,archive:digest,replay:digest,decisionDigest:digest};
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  const exported={identity,method:'module-export',version,from:'f',to:'g',kept:true,callers:['content/use.js'],
    original:hash('old!'),candidate:hash('new!')};
  const android={identity,method:'behavior',behavior:'android-dialog-status',version,input:digest,
    trace:['before 0','before 31','after 0','after 31']};
  const group=['mobile/res/values/styles.xml','mobile/res/values-v31/styles.xml','mobile/java/Dialog.java'];
  function read({dual=false,missing=false,wrong=false,extra=false,drift=false,stale=false,proof,parent=base,files=[file]}={}) {
    const fact=dual?{identity,base,head:'d'.repeat(40),receipt:'review'}:proof||replay;
    const intent={project:'p',taskId:'t',version,identity,facts:[wrong?{...fact,runId:'other'}:fact]};
    const runner=load({
      fs:{existsSync:()=>true,readFileSync:()=>''},crypto:require('node:crypto'),child_process:{},'node:util':require('node:util'),
      './lib/tenonrail-chain-ir.cjs':{},'./lib/tenonrail-cut-scope.cjs':{},'./lib/tenonrail-debug-handoff.cjs':{},
      './lib/tenonrail-paths.cjs':{projectHome:()=>'.'},'./lib/tenonrail-cut-receipts.cjs':{cutArtifact:()=>missing?null:artifact},
      './tenonrail-intent-map.cjs':{revisions:()=>[{version:stale?'old':version,order:{base}}],
        assess:()=>({ok:true,version,review:{identity,facts:[fact]}})},
      './lib/tenonrail-intent-boundary.cjs':{sameProject(){}},'../regression/lib/probe-behavior.cjs':{subjects:()=>[]},
      './lib/tenonrail-draft-route.cjs':{draftLiteralBlocks:()=>files.map(file=>({file,before:'old',after:'new'}))},
      './lib/tenonrail-project-git.cjs':{gitAt(_root,[,cmd,ref]){
        if(cmd==='diff')return {status:0,stdout:files.slice().sort().join('\0')+'\0'+(extra?'extra.js\0':'')};
        if(cmd==='ls-tree')return {status:0,stdout:ref===base||ref===head+'^'?'before':'after'};
        if(cmd==='show'){
          const changed=drift && ref===head+':'+files.at(-1);
          return {status:0,stdout:ref==='-s'?parent:ref.startsWith(base+':')?'old!':changed?'new?':'new!'};
        }
        throw Error('未声明读取 '+cmd);
      }}
    });
    return runner.currentIntent({pos:'cut',project:'p',taskId:'t',artifact,intent});
  }
  // 交给排障复核的父子提交必须成对。普通写入不能借用续验口径。
  function binding({write=false,receipt=true,expected=head}={}) {
    const st={project:'p',taskId:'t',dispatching:{hop:'draft->cut',plan}};
    const runner=load({
      fs:{existsSync:()=>true,readFileSync:name=>name.endsWith('.md')?'draft':JSON.stringify(st)},crypto:require('node:crypto'),child_process:{},
      './lib/tenonrail-chain-ir.cjs':{},'./lib/tenonrail-debug-handoff.cjs':{},
      './lib/tenonrail-cut-receipts.cjs':{interruptedCut:()=>({consoleRunId:'failed'})},
      './lib/tenonrail-cut-scope.cjs':{cutBinding:(input,reviewHead)=>[input.head,reviewHead||'']},
      './lib/tenonrail-draft-anchor-scope.cjs':{localTarget:()=>plan},
      './lib/tenonrail-knife-machine.cjs':{productFiles:()=>[file]},
      './lib/tenonrail-paths.cjs':{currentProject:()=>({project:'p',projectHome:'.'})},
      './lib/tenonrail-intent-boundary.cjs':{registered:()=>'.'},
      './lib/tenonrail-project-git.cjs':{gitAt:()=>({status:0,stdout:head})},
      './lib/tenonrail-console-bus.cjs':{inspect:()=>({})},
      './lib/tenonrail-kickoff-cut.cjs':{sameAppliedReceipt:(p,h,t,r,c)=>receipt && p===plan && t==='t' &&
        r.consoleRunId==='failed' && c===head},
      './tenonrail-intent-map.cjs':{draftBasis:()=>({order:{base}}),digest:v=>v}
    });
    try {
      return write ? runner.signedCutScope('.',[plan],'t') : runner.signedCutReview('.',[plan],'t',expected);
    } catch {return null;}
  }
  // 观察原入口派出的动作，不让待复审跳过填槽，也不让退回的稿件冒领交付。
  function finish({ordinary=false,approved=false,filled=false,changed=false,mixed=false,denied=false,blocked=false}={}) {
    const scope={taskId:'t',project:'p'},wait={identity:digest,version:base.padEnd(64,'b'),sha256:head.padEnd(64,'c')};
    const accepted={...scope,plan,delivered:false,...(ordinary?{}:{reviewPending:wait})};
    const sent=[];
    const runner=load({
      fs:{existsSync:()=>true,readFileSync:()=>''},crypto:require('node:crypto'),child_process:{},
      './lib/tenonrail-chain-ir.cjs':{},'./lib/tenonrail-debug-handoff.cjs':{},'./lib/tenonrail-cut-scope.cjs':{},
      './lib/tenonrail-cut-receipts.cjs':{},
      './lib/tenonrail-knife-route.cjs':{checkMove:()=>({ok:sent.length===1 && !blocked,state:'seeded',allowed:[]})},
      './lib/tenonrail-draft-route.cjs':{draftLiteralBlocks:()=>[],checkMove:(_,op)=>({state:filled?'filled':'seeded',
        ok:op===(filled?'deliver':'fill')})},
      './tenonrail-intent-map.cjs':{assess:()=>({checked:true,ok:approved,version:wait.version,sha256:changed?digest:wait.sha256,
        missing:approved?[]:mixed?['review','other']:['review'],review:{ok:approved,version:wait.version,identity:digest,
          needsReview:!approved,findings:approved?[]:['review']}})},
      './tenonrail-evolution-machine.cjs':{workflowEvent:()=>({})}
    });
    if(!runner.finishDraft)return null;
    try {
      const ok=runner.finishDraft(plan,[],(_,args)=>{sent.push(args[0]);return {ok:!denied,confirmed:true};},scope,accepted);
      return [ok,...sent];
    } catch {return ['refused',...sent];}
  }
  return {waitReview:finish(),reviewDrift:finish({approved:true,changed:true}),reviewMixed:finish({mixed:true}),
    reviewedSeed:finish({approved:true}),reviewedFilled:finish({approved:true,filled:true}),
    reviewDenied:finish({approved:true,denied:true}),reviewBlocked:finish({approved:true,blocked:true}),
    ordinaryDelivery:finish({ordinary:true}),reviewPair:binding(),reviewMissing:binding({receipt:false}),reviewChanged:binding({expected:base}),
    writeCurrent:binding({write:true}),first:read(),dual:read({dual:true}),missing:read({missing:true}),foreign:read({wrong:true}),
    extra:read({extra:true}),drift:read({drift:true}),stale:read({stale:true}),dualExtra:read({dual:true,extra:true}),
    exported:read({proof:exported}),exportParent:read({proof:{...exported,original:digest}}),
    exportBody:read({proof:{...exported,candidate:digest}}),exportExtra:read({proof:exported,extra:true}),
    exportMissing:read({proof:exported,missing:true}),
    status:read({proof:android,files:group}),statusLast:read({proof:android,files:group,drift:true}),
    statusMissing:read({proof:android,files:group,missing:true}),statusExtra:read({proof:android,files:group,extra:true}),
    statusPartial:read({proof:android,files:group.slice(1)}),statusWrong:read({proof:android,files:group,wrong:true}),
    statusParent:read({proof:android,files:group,parent:head}),
    other:read({proof:{...android,behavior:'another'},files:group})};
}
const landingPreservation={
  file:'scripts/tenonrail-chain-run.cjs',callers:['走链机 --finish → currentIntent','走链机 verifyIntentTask → currentIntent',
    '中控台令牌门 → signedCutScope / signedCutReview'],
  observe:landingObservations,expected:{
    waitReview:[false],reviewDrift:['refused'],reviewMixed:['refused'],reviewedSeed:[true,'--fill'],
    reviewedFilled:[true,'--deliver'],reviewDenied:[false,'--fill'],reviewBlocked:['refused','--fill'],
    ordinaryDelivery:[true,'--deliver'],
    reviewPair:['cut-review','c'.repeat(40),'failed','draft',['b'.repeat(40),'c'.repeat(40)]],
    reviewMissing:null,reviewChanged:null,writeCurrent:['c'.repeat(40),''],
    first:true,dual:true,missing:false,foreign:false,extra:false,drift:false,stale:false,dualExtra:false,
    exported:true,exportParent:false,exportBody:false,exportExtra:false,exportMissing:false,
    status:true,statusLast:false,statusMissing:false,statusExtra:false,statusPartial:false,statusWrong:false,statusParent:false,other:false}
};

module.exports = { name: 'local/kickoff-cut', run, preservation, landingPreservation };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (ln) { console.log(ln); });
  process.exit(r.ok ? 0 : 1);
}
