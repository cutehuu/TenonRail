'use strict';
/**
 * 鲁班锁 · 规则来源盘点：按项目核对影响行为的来源，监督确认后才备份并精简重复提示
 */
// 规则来源盘点与思考提示精简。盘点绝不读取文件正文。预览不写盘。
// 只有既有中控签发的直写动作能为专用提示创建备份，写入仍归直写者。
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {isDeepStrictEqual:same}=require('node:util');
const ROOT=path.resolve(__dirname,'../..');
const sha=x=>require('node:crypto').createHash('sha256').update(x).digest('hex');
const digest=x=>sha(JSON.stringify(x));
const id=s=>typeof s==='string' && /^[a-z0-9][a-z0-9_-]{0,62}$/.test(s);
const hash=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
const one=s=>typeof s==='string' && s===s.trim() && !!s && s.length<=300 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(s);
function must(ok,why) { if(!ok)throw Error(why); }
const title='规则来源盘点';
const listing='只读查询｜'+title+'｜哪些东西在决定我的行为｜路径与归属，不读正文';
function isQuestion(text) {
  return /^(?:请|帮我|看看|查查|请问|告诉我)?(?:鲁班锁)?(?:规则来源盘点|盘点规则来源|行为规则来源|哪些(?:东西|规则)在(?:影响|决定|塑造)(?:我|你)的行为)[？?。]*$/u.test(String(text).trim());
}
function inventory({machine=ROOT,project,home=os.homedir()}={}) {
  const groups=['规则文件','技能及引用文档','配置','自定义指令、记忆与项目笔记','MCP 与工具配置','钩子与脚本提示词']
    .map(name=>({name,items:[],unavailable:[]}));
  // Probe only documented names. Never enumerate account folders, open private
  // content or traverse a junction. Existence alone does not prove activation.
  function add(base,owner,kind,names,note='') {
    if(!base)return;
    const g=groups[kind];
    for(const rel of names) {
      let file=path.resolve(base), stat;
      try {
        for(const part of ['',...rel.split('/')]){
          if(part)file=path.join(file,part);
          stat=fs.lstatSync(file);
          if(stat.isSymbolicLink())throw Error('链接');
        }
        if(!stat.isDirectory()&&!stat.isFile())continue;
        if(!g.items.some(x=>x.path===file))g.items.push({owner,path:file,note});
      } catch(e) {
        if(e.code!=='ENOENT' && e.code!=='ENOTDIR') g.unavailable.push(path.resolve(base,rel));
      }
    }
  }
  for(const [base,owner] of [[machine,'机器维护方'],[project,'项目维护方'],[home,'宿主管理方']]) {
    const host=base===home;
    add(base,owner,0,host?['.codex/AGENTS.md','.codex/AGENTS.override.md','.claude/CLAUDE.md','.cursor/rules']:
      ['AGENTS.md','AGENTS.override.md','CLAUDE.md','.cursor/rules','.github/copilot-instructions.md','.tenonrail/rules','docs/思考引导']);
    for(const folder of ['.codex/skills','.agents/skills','.claude/skills','.workbuddy/skills','.cursor/skills']){
      add(base,owner,1,[folder,folder+'/tenonrail/SKILL.md',folder+'/tenonrail/references',folder+'/tenonrail/docs']);
    }
    add(base,owner,2,['.codex/config.toml','.claude/settings.json','.workbuddy/settings.json','.vscode/settings.json']);
    add(base,owner,3,['.codex/instructions.md','.codex/memories','.workbuddy/memory','.claude/CLAUDE.local.md']);
    add(base,owner,4,['.mcp.json','.cursor/mcp.json','.vscode/mcp.json','.workbuddy/mcp.json','.claude/mcp.json']);
    add(base,owner,4,['.codex/config.toml'],'共用配置入口，未核实是否启用 MCP');
    add(base,owner,5,['.cursor/hooks.json','.codex/hooks.json','.claude/hooks','.tenonrail/hooks']);
    if(!host) {
      add(base,owner,3,['docs/_机器记忆','docs/_机器账本/对话账','docs/wip','NOTES.md']);
      add(base,owner,5,['.githooks','.git/hooks']);
    }
  }
  add(machine,'机器维护方',2,['config/archon-paths.json','config/projects/registry.json']);
  add(machine,'机器维护方',4,['regression/manifests/arch-parts.json','regression/manifests/tenonrail-tools.json','regression/manifests/console-intents.json']);
  add(machine,'机器维护方',5,['config/archon-hooks.json','scripts/lib/tenonrail-first-thought-guide.cjs',
    'scripts/lib/tenonrail-draft-stage-guide.cjs','scripts/tenonrail-entrance-hook.cjs','scripts/tenonrail-edit-tail-hook.cjs']);
  for(const group of groups) group.status=group.items.length?'有路径':group.unavailable.length?'缺证':'本机不适用';
  return groups;
}
function describe(groups) {
  return ['以下仅核路径与管理方，不据此判断是否加载。',...groups.flatMap(g=>[
    g.name+'（'+g.status+'）',...g.items.map(r=>'  '+r.owner+'　'+r.path+(r.note?'　'+r.note:'')),
    ...g.unavailable.map(p=>'  未核实　'+p)])].join('\n');
}

// Reject before opening a file if its name or path is outside the narrow remit.
const dedicated=s=>typeof s==='string' && /^docs\/思考引导\/[\p{L}\p{N}_-]{1,60}\.md$/u.test(s) &&
  !/(?:AGENTS|SKILL|判据|配置|密钥|规范|凭据|权限|凭证|规则|脚本)/iu.test(s);
function fileAt(root,rel) {
  let current=fs.realpathSync(root);
  for(const part of rel.split('/')) {
    must(part && !/[\\:\x00-\x1f]/u.test(part) && !['.','..'].includes(part),'路径不规范');
    current=path.join(current,part);
    const st=fs.lstatSync(current);
    must(!st.isSymbolicLink() && !path.relative(current,fs.realpathSync(current)) &&
      (st.isDirectory() || (st.isFile() && st.nlink===1 && st.size<=1024*1024)),'只接受未重定向的独立小文件');
  }
  return current;
}
function read(root,rel) {
  const bytes=fs.readFileSync(fileAt(root,rel)), text=bytes.toString('utf8');
  must(bytes.equals(Buffer.from(text)),'只接收 UTF-8 原文');
  return text;
}
function names(task) {
  must(id(task),'缺规范任务号');
  const base='docs/wip/_reviews/'+task+'-rules';
  return {plan:base+'.json',candidate:base+'.md',approval:base+'-approval.json'};
}
const labels=['保留','精简','重写','删除'];
const lock=[
  [/密[钥码]|秘钥|凭[证据]|令牌|授权|权限|隐私|删除|销毁|不可逆|付[款费]|支付|交易|发[布版]|上架|外发|部署|转正|生产|secret|token|key|password|publish|release|payment|deploy|delete|permission/iu,'安全与权限限制'],
  [/格式|命名|品牌|设计|规范|标准|配色|字号|字重|定价|业务|商标|颜色|尺寸|brand|design|format|naming/iu,'硬性业务规则'],
  [/主人|用户|偏好|语言|中文|英文|语气|文风|称呼|字数|长度|简短|精简回复|回答|答复|答语|tone|language|prefer/iu,'明确表达偏好'],
  [/不确定|拿不准|问清|请示|询问|确认|未知|存疑|待定|不清楚|uncertain|ask/iu,'不确定事项须保留并询问'],
  [/命令|执行|校验|判据|复跑|断言|测试|套件|回归|验收|阈值|脚本|接口|配置|回滚|提交|签收|git|node|npm|assert|test|check|--|[\x60/\\=<>$]|[0-9]/iu,'执行命令、配置与工程判据']
];
const emphasis=s=>/绝不|严禁|务必|绝对|一定要|(?<![A-Za-z])[A-Z]{2,}(?![A-Za-z])/u.test(s.normalize('NFKC'));
// Only editorial filler can disappear. Anything outside this short transformation
// vocabulary remains byte-for-byte, even if a proposal labels it "重复".
function core(s) {
  return s.normalize('NFKC').replace(/^(?:思考提示|思考提醒)[:：]\s*/u,'')
    .replace(/^(?:请(?:先)?|记住|提醒自己|务必|一定要|always |remember )+/iu,'')
    .replace(/^绝不/u,'不').replace(/[，,。.!！ ]+$/u,'').trim().toLowerCase();
}
function baseline(s) {
  const raw=s.normalize('NFKC').replace(/\s+/gu,'');
  const protectedBy=lock.find(([test])=>test.test(raw));
  if(protectedBy)return protectedBy[1];
  if(!/^(?:思考提示|思考提醒)[：:]/u.test(s) || !core(s))return '未确认是思考提示，保留并询问';
  return '';
}
function comparable(pair,p,before,after) {
  if(!pair || !hash(pair.input) || !Array.isArray(pair.runs) || pair.runs.length!==2)return false;
  const [a,b]=pair.runs;
  const valid=(r,source)=>r && r.project===p.project && r.task===p.task && r.source===source &&
    r.input===pair.input && hash(r.context) && id(r.session) && Array.isArray(r.actions) && r.actions.length &&
    r.actions.every(t=>one(t?.action) && Number.isSafeInteger(t.exit) && t.exit===0 && one(t.observed)) &&
    Array.isArray(r.checks) && r.checks.length && r.checks.every(t=>id(t?.id) && one(t.expected) && t.observed===t.expected);
  return valid(a,before) && valid(b,after) && a.session!==b.session && a.context===b.context &&
    same(a.checks,b.checks) && new Set(a.checks.map(t=>t.id)).size===a.checks.length &&
    same(a.actions,b.actions);
}
function assess(plan,source) {
  must(id(plan.project)&&id(plan.task)&&id(plan.subjectTask)&&plan.subjectTask!==plan.task,'项目、监督任务或受约束任务无效');
  must(dedicated(plan.path),'仅限专用思考提示文档，拒改配置、判据和其他规则');
  must(sha(source)===plan.before,'原文件摘要已变');
  must(Array.isArray(plan.rows) && plan.rows.length>0 && plan.rows.length<=250,'请逐处列出结论');
  const chunks=source.match(/[^\r\n]*(?:\r\n|\n|\r|$)/gu).filter(Boolean);
  const old=chunks.map(s=>s.replace(/(?:\r\n|\r|\n)$/u,''));
  const next=chunks.slice(),changes=[],issues=[];
  let last=0,needsTrial=false;
  for(const row of plan.rows){
    const {line,action,reason,from,to}=row;
    must(Number.isSafeInteger(line) && line>last && line<=old.length && one(from) && from===old[line-1],
      '行号重复、顺序错误或原行不一致');
    must(labels.includes(action) && one(reason) && (action==='删除'?to==='':one(to)) &&
      ((action==='保留')===(from===to)),'四类结论、单行原因和真实差异必须相符');
    last=line;
    if(action!=='保留'){
      const protect=baseline(from) || (to && baseline(to));
      if(protect)issues.push('第'+line+'行拒改，'+protect);
      if(to && core(from)!==core(to))issues.push('第'+line+'行含实质变化，保留并询问');
      if(action==='精简' && to.length>=from.length)issues.push('第'+line+'行未缩短');
      if(emphasis(from)||emphasis(to))needsTrial=true;
      next[line-1]=to ? to+chunks[line-1].slice(from.length) : '';
    }
    const diff=action==='保留'?' '+from:'-'+from+(to?'\n+'+to:'');
    changes.push({line,action,reason,diff});
  }
  for(const {line,action,from} of plan.rows) {
    if(action==='删除' && !next.some((s,i)=>s && s===chunks[i] && !baseline(old[i]) && core(old[i])===core(from)))
      issues.push('第'+line+'行缺未改动的重复依据');
  }
  const candidate=next.join(''), after=sha(candidate);
  const paired=needsTrial && comparable(plan.comparison,plan,plan.before,after);
  const status=issues.length?'拒绝':needsTrial&&!paired?'待验证':after===plan.before?'仅保留':'待监督确认';
  if(needsTrial&&!paired)issues.push('强调语气变更缺同任务、同输入且无退化的前后行为对照');
  const report={project:plan.project,task:plan.task,subjectTask:plan.subjectTask,path:plan.path,
    before:plan.before,after,summary:labels.map(action=>({action,count:changes.filter(x=>x.action===action).length})),
    changes,status,issues,comparison:paired?digest(plan.comparison):null};
  return {report:{...report,sha256:digest(report)},candidate};
}
function load(root,task) {
  const links=names(task);
  const plan=JSON.parse(read(root,links.plan));
  must(plan.task===task && dedicated(plan.path),'只接收同一任务的专用思考提示，配置和判据不可改');
  const source=read(root,plan.path);
  return {...assess(plan,source),source,links};
}
function preview(task) {
  const {report}=load(ROOT,task);
  return report;
}
function checkArgs(argv,task) {
  const links=names(task);
  const val=k=>argv.filter(a=>a.startsWith('--'+k+'=')).map(a=>a.slice(k.length+3));
  const get=k=>{const values=val(k);must(values.length===1,'参数不唯一 '+k);return values[0];};
  must(argv.every(a=>a==='--quiet-guide'||/^--(?:path|file|rule-report|expect-source|why)=/u.test(a)),
    '精简只接受指定文档和已审候选');
  const rel=get('path'), confirmation=get('rule-report');
  must(dedicated(rel)&&get('file')===links.candidate&&hash(confirmation)&&hash(get('expect-source'))&&one(get('why')),
    '精简命令缺指定候选、原因、报告或前像');
  return {rel,confirmation};
}
function authority({report,approval,contract,subject}) {
  const {task,subjectTask,project,path:rel,sha256,before}=report;
  must(report.status==='待监督确认'&&contract?.mode==='modify'&&contract.project===project&&contract.task===task&&
    contract.locked===true && hash(contract.window?.digest) && same(contract.targets,[rel]),'须有同单、单目标监督契约');
  must(subject?.task===subjectTask && subject.project===project && subject.locked===true &&
    ['answer','review','observe','monitor'].includes(subject.mode) && hash(subject.window?.digest) &&
    subject.window.digest!==contract.window.digest,'受约束方不得自审自改');
  // 宿主原件绑定报告摘要。外层若另附身份或任务标记，也须与报告一致。
  must(typeof approval?.session==='string' && ['codex','workbuddy','grok-build'].includes(approval.host),'缺监督原件宿主和窗口');
  for(const [key,value] of Object.entries({project,task,taskId:task,subjectTask,path:rel}))
    must(!Object.hasOwn(approval,key) || approval[key]===value,'监督凭据出现互相矛盾的归属');
  const supervisor=digest([approval.host,approval.session]);
  // 两个宿主对同一 UUID 的不同标签和常见大小写表示，不能用作独立监督身份。
  const aliases=new Set([approval.session,approval.session.toLowerCase(),approval.session.toUpperCase()]);
  for(const host of ['codex','workbuddy','grok-build'])for(const session of aliases)
    must(subject.window.digest!==digest([host,session]),'受约束方不能换宿主或变更编号大小写自审');
  must(supervisor===contract.window.digest && approval.reviewer===approval.session &&
    approval.kind==='review' && approval.role==='supervisor' && approval.executor===subject.window.digest &&
    approval.scope===sha256 && approval.previous===before && approval.reply==='确认按单精简' &&
    approval.report===digest({project,task,subjectTask,path:rel,sha256,supervisor}) &&
    !approval.exercise,'监督意见与原单、前像、报告或宿主不一致');
}
// This path runs inside the existing machine writer, after its signed action
// has been entered. It never writes a target and has no override/test flag.
function stage(input) {
  const argv=process.argv.slice(2);
  const gate=require('./tenonrail-console-gate.cjs');
  const auth=gate.verifyAction(ROOT,'lib/tenonrail-machine-edit',argv);
  must(auth.ok && auth.runId===process.env.TENONRAIL_CONSOLE_RUNID,'缺同次中控派发');
  const ctx=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION);
  const {taskId:task,windowClaim}=ctx;
  const {rel,confirmation}=checkArgs(argv,task);
  const {report,candidate,source,links}=load(ROOT,task);
  must(!input.dryRun && !input.delete && !input.domainRepair && !input.manifest && !input.root &&
    input.path===rel && rel===report.path && input.ruleReport===confirmation && confirmation===report.sha256 &&
    input.content===candidate && input.expectSource===report.before && read(ROOT,links.candidate)===candidate,
    '只执行已确认报告的逐字候选');
  const contract=gate.taskContract(ROOT,task);
  const subject=gate.taskContract(ROOT,report.subjectTask);
  must(contract?.id && contract.id===windowClaim?.id && contract.window?.digest===windowClaim.digest &&
    gate.taskStatus(ROOT,contract,windowClaim.digest).allowed,'监督窗口未激活');
  const policy=contract.policy;
  must(policy?.hashes?.[rel]===report.before && same(policy.dependencies,Object.values(links).sort()) &&
    Object.values(links).every(f=>policy.hashes[f]===sha(read(ROOT,f))),'原件、报告、候选和批准凭据必须全部锁定');
  const approval=JSON.parse(read(ROOT,links.approval));
  authority({report,approval,contract,subject});
  must(require('./tenonrail-review-findings.cjs').verifyRuleApproval(approval,report.project),'监督意见缺宿主原件');
  must(Object.values(links).every(f=>policy.hashes[f]===sha(read(ROOT,f))) && read(ROOT,rel)===source,
    '核验后原件发生变化');
  const base=fileAt(ROOT,'docs/wip/_reviews');
  const prefix=path.join(base,'rules-'+report.sha256);
  const backup=prefix+'.before', ledger=prefix+'.json';
  const create=(f,body)=>fs.writeFileSync(f,body,{flag:'wx',flush:true,mode:0o600});
  create(backup,source);
  must(sha(read(ROOT,path.relative(ROOT,backup).split(path.sep).join('/')))===report.before,'备份回读失败');
  const evidence={report,backup,approval:links.approval,approvalSha:policy.hashes[links.approval],
    supervisor:contract.window.digest,controlled:subject.window.digest,contract:contract.id,runId:auth.runId};
  create(prefix+'.prepared.json',JSON.stringify(evidence));
  // Original writer rechecks the expected SHA before replacing the target.
  return result=>{
    const actual=sha(read(ROOT,rel));
    const ok=!!(result.ok&&result.changed&&result.committed&&result.seal?.ok&&
      /^[a-f0-9]{7,40}$/.test(result.seal.sha||'')&&actual===report.after);
    const outcome={...evidence,actual,commit:result.seal?.sha||null,state:ok?'已核对':'未完成'};
    create(ledger,JSON.stringify(outcome));
    return {...result,ok,ruleReport:{ledger,backup,state:outcome.state},
      ...(!ok&&result.ok?{code:'rule-unverified',why:'总账缺入库或实物核验'}:{})};
  };
}
module.exports={title,listing,inventory,describe,isQuestion,assess,preview,checkArgs,stage};
