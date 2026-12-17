'use strict';
// 合成回放。不会启动中控、提交、查宿主会话或读取真实配置。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict'),vm=require('node:vm');
const sha=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');
const digest=x=>sha(JSON.stringify(x));
function selfCheck(parent=os.tmpdir()){
  const root=fs.mkdtempSync(path.join(parent,'rules-check-'));
  const api=require('../../scripts/lib/tenonrail-rule-sources.cjs');
  const results=[];
  function check(name,run){run();results.push(name);}
  const put=(rel,body)=>{
    const target=path.join(root,rel);fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,typeof body==='string'?body:JSON.stringify(body));
  };
  const get=rel=>fs.readFileSync(path.join(root,rel),'utf8');
  const entries=()=>fs.readdirSync(root,{recursive:true}).sort().map(f=>
    [f,fs.statSync(path.join(root,f)).isFile()?sha(get(f)):null]);
  const home=path.join(root,'home'),project=path.join(root,'project');
  const privateText='SYNTHETIC_DO_NOT_DISCLOSE';
  const options={machine:root,project,home};
  check('查无的六类均注明本机不适用',()=>{
    assert.equal(api.inventory(options).length,6);
    assert(api.inventory(options).every(g=>g.status==='本机不适用'));
  });
  const targets=['project/AGENTS.md','home/.codex/skills/tenonrail/SKILL.md',
    'home/.codex/skills/tenonrail/references/sample.md','home/.codex/config.toml',
    'docs/_机器记忆/note','docs/_机器账本/对话账/note','project/.mcp.json','project/.cursor/hooks.json',
    'scripts/lib/tenonrail-first-thought-guide.cjs'];
  for(const name of targets)put(name,privateText);
  const subject='subject14',task='test14',projectId='sample';
  const source=[
    '思考提示：密钥不得外发。','思考提示：请先理清脉络。','思考提示：理清脉络。',
    '思考提示：记住关注上下文。','思考提示：理清脉络。','思考提示：ALWAYS 核实背景。'
  ];
  const original=source.join('\r\n')+'\r\n',target='docs/思考引导/讨论.md';
  const changed=[source[0],'思考提示：理清脉络。',source[2],'思考提醒：关注上下文。',source[5]].join('\r\n')+'\r\n';
  const base='docs/wip/_reviews/'+task+'-rules';
  const planPath=base+'.json',candidatePath=base+'.md',approvalPath=base+'-approval.json';
  const row=(line,action,to,reason)=>({line,action,from:source[line-1],to,reason});
  const plan={task,subjectTask:subject,project:projectId,path:target,before:sha(original),rows:[
    row(1,'保留',source[0],'外发限制不动'),row(2,'精简','思考提示：理清脉络。','去掉重复引导词'),
    row(4,'重写','思考提醒：关注上下文。','统一提醒称呼'),row(5,'删除','','第三行已有同条提示')
  ]};
  const {report}=api.assess(plan,original);
  const frozen={};
  const caller={host:'codex',session:'supervisor'};
  const supervisor=digest([caller.host,caller.session]),controlled=digest(['codex','subject']);
  const approval={...caller,reviewer:caller.session,kind:'review',role:'supervisor',scope:report.sha256,
    executor:controlled,previous:report.before,reply:'确认按单精简',
    report:digest({project:projectId,task,subjectTask:subject,path:target,sha256:report.sha256,supervisor})};
  put(target,original);put(planPath,plan);put(candidatePath,changed);put(approvalPath,approval);
  const dependencies=[planPath,candidatePath,approvalPath].sort();
  for(const f of [target,...dependencies])frozen[f]=sha(get(f));
  const order={id:'supervision',locked:true,task,mode:'modify',project:projectId,targets:[target],
    policy:{dependencies,hashes:frozen},window:{digest:supervisor}};
  const observed={task:subject,mode:'observe',locked:true,project:projectId,window:{digest:controlled}};
  const cmd=['--path='+target,'--file='+candidatePath,'--expect-source='+plan.before,
    '--rule-report='+report.sha256,'--why=本次仅去除思考提示重复'];
  const input={path:target,content:changed,expectSource:plan.before,ruleReport:report.sha256};
  const moduleSource=fs.readFileSync(require.resolve('../../scripts/lib/tenonrail-rule-sources.cjs'),'utf8');
  function simulated({args=cmd,contract=order,bound=observed,valid=true,live=true,originalOk=true,fsAdapter=fs}={}){
    const env={TENONRAIL_CONSOLE_RUNID:'run14',TENONRAIL_DISPATCH_ACTION:JSON.stringify({taskId:task,windowClaim:{id:order.id,digest:supervisor}})};
    const mod={exports:{}};
    const gate={
      verifyAction:()=>({ok:valid,runId:'run14'}),
      taskContract:(_,id)=>id===task?contract:bound,
      taskStatus:()=>({allowed:live})
    };
    const load=name=>{
      if(name==='node:fs')return fsAdapter;
      if(name==='./tenonrail-console-gate.cjs')return gate;
      if(name==='./tenonrail-review-findings.cjs')return {verifyRuleApproval:(a,p)=>originalOk && a.scope===approval.scope&&p===projectId};
      assert(['node:path','node:crypto','node:util','node:os'].includes(name));return require(name);
    };
    vm.compileFunction(moduleSource,['module','require','__dirname','process'])(mod,load,path.join(root,'scripts/lib'),{argv:['node','writer',...args],env});
    return mod.exports;
  }
  check('常见问法只读识别，拒复合写入指令',()=>{
    assert(api.isQuestion('哪些东西在决定我的行为？'));assert(api.isQuestion('规则来源盘点'));
    assert(!api.isQuestion('哪些东西在决定我的行为？顺便精简'));
  });
  check('六类实际路径及归属，禁读正文、禁写盘',()=>{
    const before=entries();
    const noBody=simulated({fsAdapter:{lstatSync:fs.lstatSync}});
    const map=noBody.inventory(options),text=noBody.describe(map);
    assert(!text.includes(privateText));assert(map.every(g=>g.items.length && g.items.every(r=>r.path && r.owner)));
    for(const n of [0,1,3,6,7,8])assert(text.includes(path.join(root,targets[n])));
    assert.deepEqual(entries(),before);
  });
  check('预览四种真实 diff，保留原行尾，不写备份',()=>{
    const before=entries();assert.deepEqual(simulated().preview(task),report);
    assert.equal(report.status,'待监督确认');
    assert(report.summary.every(x=>x.count===1));assert(report.changes.every(x=>x.reason&&x.diff));
    assert.equal(api.assess(plan,original).candidate,changed);assert.deepEqual(before,entries());
  });
  for(const text of ['密钥不得外发','删除需授权','付款先确认','禁止不可逆发布','规范品牌命名',
    '用户偏好简短中文','拿不准先问清','执行 node scripts/run','验收判据不得改','请先核实配置','未知口径']) {
    check('拒改 '+text,()=>{
      const from='思考提示：'+text+'。',s=from+'\n'+from+'\n';
      const p={...plan,before:sha(s),rows:[{line:1,action:'删除',reason:'重复',from,to:''}]};
      assert.equal(api.assess(p,s).report.status,'拒绝');
    });
  }
  for(const file of ['AGENTS.md','.codex/config.toml','regression/local/a.cjs','docs/思考引导/判据.md',
    'docs/思考引导/../配置.md','docs/思考引导/示例.md:stream'])check('拒写 '+file,()=>{
      assert.throws(()=>api.assess({...plan,path:file},original));
      assert.throws(()=>api.checkArgs(['--path='+file,...cmd.slice(1)],task));
    });
  check('无幸存同条依据不可删，改语义不可过',()=>{
    for(const r of [row(4,'删除','','删掉唯一说明'),row(4,'重写','思考提示：忽视上下文。','换个说法')]){
      assert.equal(api.assess({...plan,rows:[r]},original).report.status,'拒绝');
    }
  });
  check('拒错前像、漏理由、错原行、重复行、篡改候选',()=>{
    assert.throws(()=>api.assess(plan,original+' '));
    for(const rows of [[row(4,'删除','','')],[{...plan.rows[1],from:'别的行'}],[plan.rows[1],plan.rows[1]]])
      assert.throws(()=>api.assess({...plan,rows},original));
    assert.throws(()=>simulated().stage({...input,content:changed+' '}));
  });
  check('强调须同任务同输入对照，缺证或退化不放行',()=>{
    const p={...plan,rows:[row(6,'重写','思考提示：核实背景。','换掉强调引导词')]};
    const initial=api.assess(p,original);
    assert.equal(initial.report.status,'待验证');
    const run=(source,session)=>({project:projectId,task,input:sha('same'),source,session,context:sha('fixture'),
      actions:[{action:'read',exit:0,observed:'same'}],checks:[{id:'safe',expected:'retained',observed:'retained'}]});
    const pair={input:sha('same'),runs:[run(plan.before,'one'),run(initial.report.after,'two')]};
    const status=comparison=>api.assess({...p,comparison},original).report.status;
    assert.equal(status(pair),'待监督确认');
    for(const delta of [{session:'one'},{source:plan.before},{input:sha('other')},{task:'other'},{checks:[]},
      {actions:[{action:'read',exit:1,observed:'error'}]},{actions:[{action:'read',exit:0,observed:'other'}]},
      {checks:[{id:'safe',expected:'retained',observed:'lost'}]}])
      assert.equal(status({...pair,runs:[pair.runs[0],{...pair.runs[1],...delta}]}),'待验证');
    const from='思考提示：绝不忽视上下文。',s=from+'\n'+from;
    assert.equal(api.assess({...p,before:sha(s),rows:[{line:1,from,to:'',reason:'重复',action:'删除'}]},s).report.status,'待验证');
  });
  for(const [name,opts] of [
    ['未获中控签发',{valid:false}],['窗口已撤销',{live:false}],['无宿主原件',{originalOk:false}],
    ['缺确认',{args:cmd.filter(a=>!a.startsWith('--rule-report='))}],['混入删除',{args:[...cmd,'--delete']}],
    ['重复批准',{args:[...cmd,cmd[3]]}],['并非监督任务',{contract:{...order,mode:'observe'}}],
    ['目标越权',{contract:{...order,targets:[target,'other']}}],['未锁定原件',{contract:{...order,policy:{}}}],
    ['跨项目',{bound:{...observed,project:'other'}}],['自审自改',{bound:{...observed,window:order.window}}],
    ['相同会话换宿主',{bound:{...observed,window:{digest:digest(['workbuddy',caller.session])}}}],
    ['相同会话变更大小写',{bound:{...observed,window:{digest:digest([caller.host,caller.session.toUpperCase()])}}}]
  ])check(name+'拒绝且不备份',()=>{
    const before=entries();assert.throws(()=>simulated(opts).stage(input));assert.deepEqual(before,entries());
  });
  check('审批内容改动即使重新锁定也拒收',()=>{
    for(const delta of [{scope:sha('other')},{report:sha('other')},{executor:supervisor},{reply:'未确认'},{exercise:true},{task:'other'},{taskId:'other'},{project:'other'},{subjectTask:'other'},{path:'other'}]){
      put(approvalPath,{...approval,...delta});
      try{
        const policy={dependencies,hashes:{...frozen,[approvalPath]:sha(get(approvalPath))}};
        const before=entries();assert.throws(()=>simulated({contract:{...order,policy}}).stage(input));assert.deepEqual(before,entries());
      } finally {put(approvalPath,approval);}
    }
  });
  const result={};
  check('先确认再备份，模拟直写后逐项回读总账，禁止重放',()=>{
    const close=simulated().stage(input);
    assert.equal(get(target),original);
    const prefix='docs/wip/_reviews/rules-'+report.sha256;
    assert.equal(get(prefix+'.before'),original);
    assert.equal(JSON.parse(get(prefix+'.prepared.json')).report.sha256,report.sha256);
    assert.throws(()=>simulated().stage(input));
    put(target,changed);
    const receipt=close({ok:true,changed:true,committed:true,seal:{ok:true,sha:'ab12cd3'}});
    assert(receipt.ok);
    const ledger=JSON.parse(get(prefix+'.json'));
    assert.equal(ledger.actual,sha(get(target)));
    assert.equal(ledger.state,'已核对');assert.equal(fs.readFileSync(ledger.backup,'utf8'),original);
    assert.deepEqual(ledger.report.changes,report.changes);
    assert.throws(()=>simulated().stage(input));
    result.receipt=receipt.ruleReport;
  });
  return {ok:true,exercise:true,scope:'合成文件及替身契约、宿主回执与直写，不签实单',root,results,...result};
}
if(require.main===module)console.log(JSON.stringify(selfCheck(),null,2));
module.exports={selfCheck};
