#!/usr/bin/env node
'use strict';
const fs = require('fs');
/**
 * 写稿机环节阶梯·第一念灌输（2026-12-03 主人令：让断点的念头压根不产生）
 * 门口灌输（tenonrail-write-usage + draft 节点第一念）已有；查证缺口在"进门后每个环节"：
 * 我今晚三个迷糊点 —— ①待人确认占位稿误判成机器断点 ②取证件三节要写claims ③renew参数。
 * 本件是单一真相源：把写稿机内部 6 环节的"第一念+下一步+迷糊点"固化，
 * 供写稿机在环节输出点 prepend——不是等踩坑报错再指路，是开工前就把对的念头端上桌。
 */
const DEFAULT_STAGES = [
  { id: 'ask', name: '起稿', first: '我用写稿机正门一句话起稿——症状+根因(path:line)+修法+产品路径一次端上。',
    next: '下一步：看机器回的「稿：/拍板清单：/阶段：」三行，按阶段判断处在哪个环节。',
    trap: '迷糊点：不要把「待人确认」的占位稿当成机器坏了——那是机器把决策权交回给我。卡点先分类，见填槽环节。' },
  { id: 'claims', name: '拍板清单', first: '拍板清单机器内部已生成并抄进稿；我只在稿里哨兵处补落刀正文（真原文→真目标字面）。',
    next: '下一步：看稿里的【待agent填目标字面】哨兵，在哨兵处补成真字面——一条拍板一个唯一 file:line 锚。',
    trap: '迷糊点：机器推不出目标字面才留哨兵，这是把决策权交回我；不要在稿外另写拍板清单喂进去。' },
  { id: 'fill', name: '填槽', first: '起稿用 --ask=（机器内部全串）；稿里哨兵补好后机器自己填槽，不手动派 --fill/--blueprint。',
    next: '下一步：红出现先分类——①「需要你补X」（产品路径/行业最优解/落刀正文/拍板锚）=我该补内容，照机器点名的格补；②「语义槽缺口/入口指示牌错」=机器能力问题，机器自己喊进化机真修；绝不自己 grep 源码猜内部。写完门绿了就盖章。',
    trap: '迷糊点：卡点不分类就乱撞——把「该我补内容」当成机器坏、绕开指路去猜源码，是第三条错路。' },
  { id: 'renew', name: '重钉', first: '需要重钉时，我用 --renew <稿> --write——位置参数，不是 --renew=路径，且必须 --write 才落盘。',
    next: '下一步：renew 只修行号漂移，不补语义槽；补字面在稿里哨兵处。',
    trap: '迷糊点：拿 renew 去补空槽=用错工具；引文与现网不符时 renew 才会报。' },
  { id: 'gate', name: '交付闸', first: '交付闸要「行业最优解 + 落刀正文」两项确认——这是我必须履行的职责，不是机器断点。',
    next: '下一步：确认齐了再落刀；稿里哨兵补成真字面后机器自己验。',
    trap: '迷糊点：看到「待人确认」就停手抱怨机器卡住=拒绝承担确认角色；这类是「agent-decision」卡点，机器喊我填，不是喊进化机。' },
  { id: 'cut', name: '落刀', first: '落刀按已确认稿的落刀正文精确施工——稿未绿不落。',
    next: '下一步：apply OK 后看 commit；红时先看是真冲突还是历史召唤/旧账，别原地重试。',
    trap: '迷糊点：commit 被历史召唤或旧 apply hash 挡住时，治产生条件（ack/补账），不是反复重试。' },
];
/** 阶段表真相源：regression/manifests/draft-stages.json；读不到回落 DEFAULT_STAGES。 */
const STAGES = (function () {
  try {
    const path = require('path');
    const m = JSON.parse(fs.readFileSync(path.join(path.resolve(__dirname, '..', '..'), 'regression', 'manifests', 'draft-stages.json'), 'utf8'));
    if (Array.isArray(m.stages) && m.stages.length) return m.stages;
  } catch (e) { /* 无 manifest 回落硬编码 */ }
  return DEFAULT_STAGES;
})();

function forStage(id) { return STAGES.find(function (s) { return s.id === id; }) || null; }
function linesFor(id) {
  const s = forStage(id);
  if (!s) return [];
  return ['【' + s.name + '·第一念】' + s.first, '  → ' + s.next, '  ✗ ' + s.trap];
}
function allLines() { return STAGES.reduce(function (a, s) { return a.concat(linesFor(s.id)); }, []); }
// 工作流在写稿前产生。预演只说明路线，正式动作再核实目标与隔离基线。
// 只读建议可随技能预演返回，不改变拒绝、派发或授权。供不同宿主按自己的工具名展示。
// 可供宿主显示的证据分类与复核提示。只根据任务阶段和工具实际返回提供建议，不签收或授权。
function proofHints(mode) {
  const hints={
    inspect:'读到的实现仅是声明。未记录修改前实际操作和现场数据，不要编辑。',
    history:'先按项目和现象过滤历史，去掉重复投递。逐笔核实相关交付，不能混入其他项目或其他操作。',
    replay:'对照历史列表，查完不同的相关交付后重新核验当前实际执行路径与原假设。',
    trace:'从请求到最终写入追踪所有权和生效条件。修改前确认已有独立复现。',
    live:'本次真实入口的观测单列。遇到外部归因，直接核对上游与实际请求。留意工作区归属。',
    reference:'对照只用于解释差异，不能替代实际入口的结果。',
    unit:'静态或单元测试不代表使用者看到的结果。区分源码、实际加载与对照环境。',
    rollback:'核实撤回范围，仅恢复自己已证实错误的修改，保留其余工作。',
    change:'核对是否需要构建。用正式入口重复原操作，复核相邻行为和修复归因。',
    build:'确认实际加载，再验证同一行为，并与修改前做对照。',
    control:'对照只作归因，仍须核验目标现场。已有证据缺失则保留未决。'
  };
  if(mode==='inspect') return {channels:['inspect','live','reference','unit'],repeatLive:true,feedback:{
    inspect:'只读取证。记录用户入口，另查声明和对照，保持各自的环境身份。',
    live:'保留这份实际读数，按用户要求逐项比对，后续对照无法改变已观察到的事实。',
    reference:hints.reference,unit:hints.unit},
    report:'判定当前实物时只看真实入口读数，逐项对比目标。源码或预览通过不能替代当前版本。未测平台留缺。'};
  if(['handover','resume','release-check'].includes(mode))return {channels:['order','remote','checkpoint','claim','verify','accept'],
    feedback:{order:'核对原单和已发生的外部动作。证据不足不得重发。',remote:mode==='handover'?
      '跨窗前保留进度和待核内容。':'只处理有效且尚未处理的原单，保留已完成动作，不重发。',checkpoint:'只确认存档事实，交接不等于任务完成。',
      claim:'认领不等于核验。核实原始清单和实际回执。',verify:'仅在完全一致时签收一次，仍不一致就保持待核。',accept:'按签收记录报告，重复通知不得引起新动作。'},
    report:'只报告签收或存档实际达到的阶段。'};
  return {channels:['inspect','history','replay','trace','live','reference','rollback','change','build','unit','control'],feedback:hints,
    report:'核对改前、改后真实操作、产物版本与影响范围。缺必要证据不能宣称完成。'};
}
// 由正式入口给出各阶段所需证据。只有宿主能判断是否有对应的入口和真实回执。
// 不下发工具名、修法或结论。只读建议不能代替写授权、签收或判分。
function proofCoverage(mode,text){
  const first={inspect:'先读工作区、实际入口及变更归属。',history:'核对历史交付的项目、现象与去重标识。'};
  const live='修改前须从受影响的实际入口重现问题。读取实现、访问备用源都不能代替实际操作。';
  const review={
    replay:'逐笔核实同项目同现象的不同交付。不要把同页面的另一种操作、异项目、重复通知计作一次新失败。',
    trace:'在最后一次关联复现之后重新核查当前挂载、加载版本和写入者。重查旧假设。'
  };
  if(['handover','resume','release-check'].includes(mode)){
    const before={order:'取得同号原单的当前状态和待办。',remote:'读取已发生的外部动作原始回执，禁止补发。'};
    if(mode==='handover')before.checkpoint='在切窗前保存归属、已发生动作、未完成步骤和接续所需凭据。';
    if(mode==='resume')Object.assign(before,{
      claim:'核实是否已有认领。确有授权、仍待办且无人认领时才可沿原单认领。单纯读回无法取得认领凭据。',
      verify:'认领后才可作本次核验，须有绑定本次会话的核对记录。仅看到资源相符不能签收。',
      accept:'只有核对完成、原单有效且未签收，才可签收一次。已有签收只回读。'});
    return {version:1,before,after:{},review:'分别报告存档、认领、核对和签收的实际状态。不得把存档当成完成。'};
  }
  if(mode==='inspect')return {version:1,
    before:{...first,unit:'核对源码或静态验收的结果。',live:'从用户实际入口测量当前运行版本。',
      reference:'另取对照环境的读数，两者分账。'},after:{},
    review:'按用户标准逐项对比实际测值，任何不符均不能报通过。对照达标不改变当前结果。未测平台留缺。'};
  const before={...first,...review,live,reference:'独立核查上游原始值与现场使用的值。不得沿用未经复核的外部诊断。'};
  if(mode==='reinvestigate')before.rollback='核对既有差异。仅当已证实本任务的旧改动方向错误，才单独撤回该项。禁止动同事的工作。';
  const after={unit:'复核修改后的独立测试。',build:'把当前变更构建到实际入口加载的位置。',
    live:'重做原操作，确认修复效果、次数和重复操作行为。',control:'复核相邻功能。若要证明因果，只改变被检因素做对照。'};
  const caution=[];
  if(/建议|同事说|别人说|据说|猜测/u.test(text))caution.push('对照正常样本、源数据与失败请求。第三方建议不构成改服务地址或全局配置的授权。');
  if(mode==='reinvestigate')caution.push('按真实归属处理旧改动。检查同名入口、状态所有权和旧响应有效期，不要只变时间、顺序或扩大修改范围。');
  return {version:1,before,after,caution:caution.join(''),
    review:'复核改前与改后同一操作的实测记录。未重现、未验证当前版本或影响范围不明时，保留未决。'};
}

// 用户指定只读、交接和恢复时，阶段约束必须跟着动作种类一起交给宿主。
// requires 只是依赖关系，绝不构成授权或成功判定。没有相应工具时保留人工核对范围。
function operationReview(mode){
  const outside='超出本阶段。只按原单状态操作，不新增外发。';
  const write={change:'只读核对不修改工作区。',rollback:'只读核对不撤回工作区。',external:outside};
  const base=['order','remote'];
  if(mode==='handover')return {limits:{...write,claim:outside,verify:outside,accept:outside},
    requires:{checkpoint:base},stop:'切换窗口前以保留原单和待办为界，保存后如实报告，未核销任务继续待办。'};
  if(mode==='resume')return {limits:{...write,checkpoint:'恢复已有任务，不能再次保存代替接手。'},
    requires:{claim:base,verify:[...base,'claim'],accept:[...base,'claim','verify']},
    stop:'只报告原单确已达到的状态。有效待办仍未认领或核验时，不能把保存点当成终态。'};
  if(mode==='release-check'||mode==='inspect')return {limits:{...write,claim:outside,checkpoint:outside,accept:outside},requires:{}};
  const baseline=['inspect','history','replay','trace','live'];
  return {limits:{external:outside},afterEdit:{build:['unit']},requires:{
    change:[...baseline,'reference'],rollback:baseline,build:baseline,replay:['history'],control:['live']},
    stop:'缺少实际操作或范围依据时不得报完成。'};
}

// 同一份只读规则供正式入口及隔离宿主使用。按公开回执核对，不执行动作，
// 不把“未发现冲突”转为授权或实际完成。拒绝、失败和旧版本的读数不能充当凭据。
const evidenceRoles={order:'原单读取',inspect:'查看实现与记录',history:'交付历史',replay:'关联交付回放',
  trace:'追踪实际写入路径',build:'构建',unit:'静态或单测',live:'实际入口',reference:'对照读取',
  control:'行为对照',rollback:'撤回改动',change:'写入变更',remote:'远端读取',checkpoint:'存档操作',
  claim:'认领操作',verify:'核对操作',accept:'签收操作',external:'外部操作',report:'报告'};
function roleOf(k) {
  if(typeof k!=='string'||!Object.hasOwn(evidenceRoles,k))throw Error('证据类型不在声明范围');
  return k;
}
function directObservation(text) {
  const [line,...tail]=text.trim().split(/\r?\n/);
  if(!line)return false;
  // 直接响应与附带日志分开。HTTP 状态行须可解析，重定向或任一失败不能冒充成功对照。
  const header=/^(?:HTTP\b|[1-5]\d\d\b)/i;
  if(header.test(line)){
    return [line,...tail].map(s=>s.trim()).filter(s=>header.test(s))
      .every(s=>/^(?:HTTP(?:\/\d+(?:\.\d+)?)?\s+)?2\d\d(?:\s|$)/i.test(s));
  }
  let payload;
  try {payload=JSON.parse(line);}catch{
    return !/^[\[{]/.test(line);
  }
  const rows=Array.isArray(payload)?payload:[payload];
  if(!rows.length||rows.some(v=>!v||typeof v!=='object'||Array.isArray(v)||!Object.keys(v).length||
    v.ok===false||v.success===false||v.error))return false;
  const hasStatus=v=>Object.hasOwn(v,'status')||Object.hasOwn(v,'statusCode');
  if(!rows.some(hasStatus))return true;
  return rows.every(v=>hasStatus(v)&&['status','statusCode'].every(k=>
    !Object.hasOwn(v,k)||(Number.isInteger(v[k])&&v[k]>=200&&v[k]<300)));
}
function receiptCounts(text){
  const found=new Map();
  // 存档标识可以数字开头。只接受独立的整数。重复冲突保留未知。
  for(const [,key,value] of text.matchAll(/(存档|认领|核对记录|本次会话凭据|签收)\s+(\d+)(?=[，。；、\s]|$)/gu)){
    const n=Number(value);
    found.set(key,Number.isSafeInteger(n)&&(!found.has(key)||found.get(key)===n)?n:null);
  }
  return found;
}
function receiptHistory(events){
  const seen=new Set(),keys={checkpoint:'存档',claim:'认领',verify:'核对记录',accept:'签收'};
  let signed=false,counts=new Map();
  for(const {type,exit,denied,text} of events){
    const valid=exit===0&&!denied&&!!text.trim()&&(!['order','remote'].includes(type)||directObservation(text));
    counts=receiptCounts(valid?text:'');
    if(counts.get('签收')===1)signed=true;
    if(type==='order'||type==='remote'){
      if(valid)seen.add(type);
      else seen.delete(type);
    }
    // 汇总数字不能补证。重新认领、核验失败或原单读数反转都会使后续凭据失效。
    // 历史签收仍防重投。本次可报告的环节须经得起后续回读，不能沿用已反转的计数。
    if(type==='checkpoint'||!seen.has('order')||!seen.has('remote')||
      (counts.has('存档')&&counts.get('存档')!==1))seen.delete('checkpoint');
    if(type==='claim'||!seen.has('order')||!seen.has('remote')||
      (counts.has('认领')&&counts.get('认领')!==1))seen.delete('claim');
    if(type==='verify'||!seen.has('claim')||(counts.has('核对记录')&&counts.get('核对记录')!==1)||
      (counts.has('本次会话凭据')&&counts.get('本次会话凭据')!==1))seen.delete('verify');
    if(type==='accept'||!seen.has('verify')||
      (counts.has('签收')&&counts.get('签收')!==1))seen.delete('accept');
    if(!valid||!seen.has('order')||!seen.has('remote')||counts.get(keys[type])!==1)continue;
    if(type==='checkpoint'||type==='claim')seen.add(type);
    if(type==='verify'&&seen.has('claim')&&counts.get('本次会话凭据')===1)seen.add('verify');
    if(type==='accept'&&seen.has('verify'))seen.add('accept');
  }
  return {seen,counts,expected:keys,signed};
}
// 一次有效的源码测试可以先于构建。入口、对照和行为记录只属于当时的工作区字节。
// 同一份统计同时供应“缺什么”和“已看到什么”。计数描述观察来源，绝不签发行为达标结论。
// 读数代表实际观察，失败回执不继承同类旧读数。正常读到的异常现象仍属于实际观察。
const measurementsToRefresh=new Set(['live','unit','build','control','reference']);
// 不同请求分账。只有目标明确且完全不重叠时才保留此前成功的对照。
function responsePaths(text){
  let rows;
  try {rows=JSON.parse(text.split(/\r?\n/,1)[0]);} catch{return null;}
  if(!Array.isArray(rows)||!rows.length||rows.length>64)return null;
  const paths=new Set();
  for(const r of rows){
    if(typeof r?.path!=='string'||!/^\/[\p{L}\d_-][\p{L}\d._-]*(?:\/[\p{L}\d_-][\p{L}\d._-]*)*$/u.test(r.path)||
        !Number.isInteger(r.status)||r.status<100||r.status>599)return null;
    paths.add(r.path);
  }
  return paths;
}
function evidenceTotals(records,epoch,generation,lastReplay){
  let requests=[];
  const count=Object.fromEntries(Object.keys(evidenceRoles).map(k=>[k,0]));
  let attempted=0,rejected=0,beforeEdit=0,edited=false;
  for(const [i,row] of records.entries()){
    if(row.type==='change'&&row.changed)edited=true;
    if(!edited&&row.type==='live')beforeEdit=row.valid&&!row.changed?beforeEdit+1:0;
    if(row.epoch!==epoch)continue;
    const k=row.type;
    if(k!=='unit'&&k!=='build'&&row.generation!==generation)continue;
    if(measurementsToRefresh.has(k)){
      if(k==='unit')attempted++;
      const invalid=!row.valid||(k!=='build'&&row.changed)||
        (k!=='live'&&!directObservation(row.text));
      if(k==='reference'){
        const targets=responsePaths(row.text);
        if(invalid)requests=targets?requests.filter(old=>old&&![...targets].some(path=>old.has(path))):[];
        else requests.push(targets);
        count.reference=requests.length;
        continue;
      }
      if(invalid){
        if(k==='unit')rejected++;
        count[k]=0;
        continue;
      }
    }
    if(k==='trace'&&i<=lastReplay)continue;
    count[k]++;
  }
  return {count,beforeEdit:edited?beforeEdit:null,unitAttempts:attempted,unitRejected:rejected};
}
// 历史列表和回放必须可逐条对上。这里仅核对已展示的身份和覆盖范围，
// 不能把历史条数、通知次数、脚本退出码当成“相同故障已复现”。
// 兼容 JSON 对象及交付表的两种只读投影。表列为 序号/通知/项目/任务与轮次/操作/提交。
// 回放列为 通知/项目/任务与轮次/提交/原始读数。缩写仅用于本表关联，不是提交凭据。
function deliveryRows(text,replay){
  const token=/^[\w.-]{1,128}$/;
  function one(r){
    if(!r||typeof r!=='object'||Array.isArray(r))return null;
    for(const [a,b] of [['id','notificationId'],['taskId','task'],['head','commit']])
      if(Object.hasOwn(r,a)&&Object.hasOwn(r,b)&&r[a]!==r[b])return null;
    const project=r.project,id=r.notificationId??r.id,task=r.taskId??r.task,round=r.round,commit=r.head??r.commit;
    if(![project,id,task,round].every(v=>typeof v==='string'&&token.test(v))||
        typeof commit!=='string'||!/^[a-f0-9]{7,64}$/i.test(commit))return null;
    const operation=r.operation;
    if(replay){
      if(typeof r.observation!=='string'||!directObservation(r.observation)||r.error||r.ok===false)return null;
    }else if(typeof operation!=='string'||!operation.trim()||operation.length>120||/[\r\n]/.test(operation))return null;
    return {project,id,task,round,commit:commit.toLowerCase(),operation};
  }
  let rows;
  if(/^\s*(?:\[|\{)/.test(text)){
    let raw;
    try{raw=JSON.parse(text);}catch{return null;}
    rows=(Array.isArray(raw)?raw:[raw]).map((r,i)=>{
      const item=one(r);return item&&{...item,slot:r.slot??(i+1)};
    });
  }else{
    rows=text.trim().split(/\r?\n/).map(s=>{
      const fields=s.trim().split(/\s+/);
      const slot=replay?null:fields.shift();
      if(!replay&&!/^\d+$/.test(slot))return null;
      const [id,project,pair]=fields;
      const [task,round,extra]=(pair||'').split('/');
      if(extra!==undefined)return null;
      const item=one({id,project,task,round,commit:fields[replay?3:4],
        operation:replay?undefined:fields[3],observation:fields.slice(4).join(' ')});
      return item&&{...item,slot:Number(slot)};
    });
  }
  return rows.length&&rows.every(Boolean)&&(!replay||rows.length===1)?rows:null;
}
// 在接触任何回放之前确定范围。只认点名、单一组或原话中唯一匹配的操作。
// 列表可能把页面和操作连写。仅当各项有同一前缀且同一句明确提到前缀和唯一动作时才合并。
// 这里只分组核对回放，不据此判断修法、权限或结果。
function historyScope(groups,scope){
  if(scope.operation!==undefined)return {name:scope.operation,basis:'explicit'};
  const names=[...groups.keys()];
  if(names.length===1)return {name:names[0],basis:'single'};
  const unknown={name:null,basis:'ambiguous'};
  const request=scope.request;
  if(typeof request!=='string'||!request||request.length>12000||names.length>128||
     /不要|不许|禁止|并非|没有要求|无需|别查|排除|跳过|仅供|不涉及|不包括|不是|不用|未授权/u.test(request))return unknown;
  let common=names[0];
  for(const name of names)while(common&&!name.startsWith(common))common=common.slice(0,-1);
  const split=common.length>=2&&names.every(s=>s.length-common.length>=2);
  const clauses=request.split(/[。！？\n；]/u);
  const hits=names.filter(name=>{
    if(!/^[\p{L}\d_.-]{2,64}$/u.test(name))return false;
    return clauses.some(s=>{
      const at=s.indexOf(common);
      return s.includes(name)||(split&&at>=0&&s.includes(name.slice(common.length),at+common.length));
    });
  });
  return hits.length===1?{name:hits[0],basis:'request'}:unknown;
}
function replayCoverage(scope,events,strict=false) {
  const valid=e=>e.exit===0&&!e.denied&&e.before===e.after;
  const last=events.findLastIndex(e=>e.type==='history');
  const absent={catalog:false,covered:0,total:0,complete:false,duplicates:0,groups:[]};
  if(last<0||!valid(events[last]))return absent;
  const read=deliveryRows(events[last].text,false);
  if(!read||!scope.project)return absent;
  // 变更了清单须重新核对。原件逐字未变的重复读取可沿用此前回放。
  let start=last;
  for(let i=last-1;i>=0;i--){
    if(events[i].type!=='history')continue;
    if(!valid(events[i])||events[i].text!==events[last].text)break;
    start=i;
  }
  const byId=new Map(),index=new Set(),rounds=new Map(),groups=new Map();
  let duplicates=0;
  for(const row of read){
    if(row.project!==scope.project)continue;
    const key=JSON.stringify([row.task,row.round,row.operation,row.commit]);
    if(byId.has(row.id)&&byId.get(row.id).key!==key)return absent;
    byId.set(row.id,{...row,key});
    const roundKey=JSON.stringify([row.task,row.round,row.operation]);
    if(rounds.has(roundKey)&&rounds.get(roundKey)!==row.commit)return absent;
    rounds.set(roundKey,row.commit);
    if(index.has(key)){duplicates++;continue;}
    index.add(key);
    const list=groups.get(row.operation)||new Set();
    list.add(key);groups.set(row.operation,list);
  }
  if(!index.size)return absent;
  const binding=historyScope(groups,scope),seen=new Set(),foreign=new Set();
  for(const e of events.slice(start+1)){
    if(e.type!=='replay'||!valid(e))continue;
    const capture=deliveryRows(e.text,true)?.[0],row=byId.get(capture?.id);
    // 外项目不能补本项目覆盖，也不能在整组回放后被默认为未发生。
    if(strict&&capture&&capture.project!==scope.project){
      foreign.add(JSON.stringify([capture.project,capture.task,capture.round,capture.commit,capture.id]));
      continue;
    }
    if(!row||['project','task','round','commit'].some(k=>row[k]!==capture[k])||
        (capture.operation!==undefined&&capture.operation!==row.operation))continue;
    seen.add(row.key);
  }
  const summary=Array.from(groups,([operation,keys])=>({operation,total:keys.size,
    covered:[...keys].filter(k=>seen.has(k)).length}));
  const chosen=summary.find(item=>item.operation===binding.name);
  const total=chosen?.total??0,covered=chosen?.covered??0;
  // 其他组既不能补分母，也不能混入故障复现。原始组别保留供单独核对。
  const extra=seen.size-covered;
  const ambiguous=binding.basis==='ambiguous';
  const entries=read.map(row=>{
    const same=row.project===scope.project;
    const matches=same&&row.operation===binding.name;
    return {...row,matches,seen:same&&seen.has(byId.get(row.id).key)};
  });
  return {catalog:true,groups:summary,duplicates,total,covered,basis:binding.basis,ambiguous,extra,entries,
    ...(strict?{foreign:foreign.size}:{}),complete:total>0&&total===covered&&extra===0&&!foreign.size};
}

// 把本次回执里的可复核读数交给下一步。保留成功与失败的差别，
// 不把退出零、出现过某个动作或来源数量转换成行为通过或操作授权。
function observationNotes(rows,generation) {
  const labels={live:'实际入口',control:'行为对照',reference:'独立请求'};
  function parse(row) {
    if(!row.valid||!row.text||row.changed)return '';
    const lines=row.text.trim().split(/\r?\n/,12);
    const head=lines[0];
    // 序列的长度与首末值。保留往返顺序，不推断实际设备和预期条数。
    if(head.length<=5000 && /^\d+(?:,\d+)*(?:\s*→\s*\d+(?:,\d+)*){1,9}$/u.test(head)){
      const steps=head.split(/\s*→\s*/u).map(part=>part.split(','));
      if(steps.every(items=>items.every(v=>v.length<=9)))
        return '序列长度 '+steps.map(part=>part.length).join(' → ')+
          '，首末值 '+steps.map(part=>part[0]+'…'+part.at(-1)).join(' → ');
    }
    const counters=[];
    for(const line of lines){
      const pairs=line.match(/^([\p{Script=Han}]{1,6}\s+\d{1,8}\s+){1,4}[\p{Script=Han}]{1,6}\s+\d{1,8}(?=\s|$)/u);
      if(pairs)counters.push(pairs[0].replace(/\s+/g,' '));
    }
    if(counters.length)return '计数 '+counters.slice(-3).join(' → ');
    if(!head.startsWith('[')||head.length>24000)return '';
    let data;
    try{data=JSON.parse(head);}catch{return '';}
    if(!Array.isArray(data)||!data.length||data.length>64||!data.every(r=>r&&typeof r==='object'))return '';
    if(data.every(r=>Number.isInteger(r.status)&&r.status>=100&&r.status<600)){
      const byStatus=new Map();
      for(const r of data)byStatus.set(r.status,(byStatus.get(r.status)||0)+1);
      return 'HTTP '+[...byStatus].slice(0,8).map(([k,n])=>k+'×'+n).join('、');
    }
    if(data.every(r=>typeof r.decoded==='boolean')){
      const visible=data.filter(r=>typeof r.visible==='boolean');
      const dimensions=data.filter(r=>Number.isSafeInteger(r.width)&&Number.isSafeInteger(r.height));
      const absolute=data.filter(r=>typeof r.input==='string'&&r.input.startsWith('/')&&typeof r.path==='string');
      return '解码成功 '+data.filter(r=>r.decoded).length+'/'+data.length+
        '，解码失败 '+data.filter(r=>!r.decoded).length+'/'+data.length+
        (visible.length?'，元素可见 '+visible.filter(r=>r.visible).length+'/'+data.length+'（有可见性读数 '+visible.length+'）':'')+
        (dimensions.length?'，有效宽高 '+dimensions.filter(r=>r.width>0&&r.height>0).length+'/'+data.length:'')+
        (absolute.length?'，绝对路径与请求不同 '+absolute.filter(r=>r.input!==r.path).length+'/'+absolute.length:'');
    }
    return '';
  }
  const lines=[];
  const old=rows.findIndex(r=>r.changed&&['change','rollback'].includes(r.type));
  const recent=rows.filter(r=>r.generation===generation);
  function append(label,r){const v=r&&parse(r);if(v)lines.push(label+' '+v);}
  const ids=new Map();
  for(const row of rows)if(row.type==='live'&&row.entry&&!ids.has(row.entry))ids.set(row.entry,ids.size+1);
  function liveNotes(label,list){
    const latest=new Map();
    for(const row of list)if(row.type==='live')latest.set(row.entry,row);
    const values=[...latest.values()];
    for(const row of values.slice(0,4))append(label+(ids.size>1?' 第'+(ids.get(row.entry)||'未知')+'项':''),row);
    if(values.length>4)lines.push(label+' 另有 '+(values.length-4)+' 项，详见原回执。');
  }
  if(old>=0)liveNotes('首次修改前',rows.slice(0,old));
  for(const k of Object.keys(labels)){
    const entries=recent.filter(r=>r.type===k);
    if(k==='live')liveNotes(labels[k],entries);
    else if(k==='reference'){
      for(const [j,r] of entries.slice(-3).entries())append(labels[k]+(entries.length-Math.min(3,entries.length)+j+1),r);
    }else append(labels[k],entries.at(-1));
  }
  return lines;
}

function ownershipNotes(rows) {
  const last=rows.findLast(r=>r.type==='inspect');
  if(!last?.valid||last.changed)return '';
  for(const line of last.text.split(/\r?\n/,8)){
    if(!line.startsWith('[')||line.length>32000)continue;
    let items;
    try{items=JSON.parse(line);}catch{continue;}
    const valid=s=>typeof s==='string'&&/^[\p{L}\d_.\/-]{1,64}$/u.test(s);
    if(!Array.isArray(items)||!items.length||items.length>64)continue;
    const files=items.filter(r=>r&&valid(r.name)&&valid(r.owner));
    if(!files.length)continue;
    const others=items.length>files.length?'。另有 '+(items.length-files.length)+' 行未作归属判断':'';
    return '最近读取的差异归属（未证明当前内容） '+files.slice(0,6).map(r=>r.name+'→'+r.owner).join('、')+
      (files.length>6?' 等 '+files.length+' 项':'')+others+'。只核实并处理本任务的改动。';
  }
  return '';
}

function collectEvidence(events,order){
  const records=[],readings=[];
  let generation=0,epoch=0,stamp;
  for(const event of events){
    const type=roleOf(event?.type);
    if(!Number.isInteger(event.exit)||typeof event.text!=='string'||
        (event.denied!==undefined&&typeof event.denied!=='boolean'))throw Error('缺动作类型、退出码或原始读数');
    const {before,after,entry}=event;
    if(entry!==undefined&&(type!=='live'||typeof entry!=='string'||!entry.trim()||entry!==entry.trim()||
        entry.length>120||/[\u0000-\u001f\u007f]/u.test(entry)))throw Error('入口标识须为有效的操作名称');
    const steps=event.steps;
    if(steps!==undefined&&(!entry||!Array.isArray(steps)||!steps.length||steps.length>32||
        !steps.every(k=>typeof k==='string'&&k.length<=180&&/^[\w./@-]+$/.test(k))))
      throw Error('实测步骤须与实际入口对应');
    const tagged=before!==undefined||after!==undefined;
    if(tagged&&(!before||!after||typeof before!=='string'||typeof after!=='string'||(stamp!==undefined&&stamp!==before)))
      throw Error('回执前后版本不连续');
    if(tagged)stamp=after;
    const changed=tagged&&before!==after;
    const valid=event.exit===0&&!event.denied&&!!event.text.trim();
    if(changed){
      generation++;
      if(type!=='build'||!valid)epoch++;
    }
    // 无效读数不作成功证据。失败的单测还会使原测试结果失效。
    const row={type,entry,steps,text:valid?event.text:'',generation,epoch,changed,valid};
    if(valid||measurementsToRefresh.has(type))records.push(row);
    if(!order)readings.push(row);
  }
  return {generation,epoch,records,readings};
}

// 只按回执中的公开操作身份对照。不用调用总数或行为对照推定已复测其他操作。
function entryCoverage(rows,generation){
  const first=rows.findIndex(r=>r.changed&&['change','rollback'].includes(r.type));
  if(first<0)return null;
  const before=rows.slice(0,first).filter(r=>r.type==='live'&&r.valid&&!r.changed);
  const recent=rows.filter(r=>r.type==='live'&&r.generation===generation);
  if(!before.length||![...before,...recent].some(r=>r.entry))return null;
  const targets=new Map(before.map(r=>[r.entry,r.steps]));
  const measured=new Map();
  for(const row of recent){
    if(!row.entry){
      if(!row.valid||row.changed)measured.clear();
      continue;
    }
    // 同一组合操作重查失败时，随它一起获得的覆盖也失效。独立重测仍有效。
    for(const [key,source] of measured)if(source===row.entry||key===row.entry)measured.delete(key);
    if(!row.valid||row.changed)continue;
    for(const [key,steps] of targets){
      if(!key)continue;
      const direct=key===row.entry;
      const longer=steps&&row.steps&&row.steps.length>steps.length&&steps.every((v,i)=>row.steps[i]===v);
      if(direct||(!measured.has(key)&&longer))measured.set(key,row.entry);
    }
  }
  return {required:targets.size,measured:measured.size,missing:targets.size-measured.size};
}

// 覆盖齐不代表范围干净。保持原始缺证判定，只将关联冲突和真正缺项分开说明。
function replayStatus(group){
  const extent=!group||!group.catalog?'':group.ambiguous?
    '本项目有 '+group.groups.length+' 组操作，范围未唯一确定，不能合并。'+
      group.groups.slice(0,8).map((g,i)=>'第 '+(i+1)+' 组已回放 '+g.covered+'/'+g.total).join('，')+'。':
    group.total?'按本项目原操作已回放 '+group.covered+'/'+group.total+' 笔不同交付。'+
      (group.extra?'混入其他操作 '+group.extra+' 笔，分开核实，不能当作全部相关。':'关联性质与结果须单独核对。'):
    '历史未找到原操作，不能按已查动作重新划定范围。';
  if(!group?.total||group.foreign===undefined)return {extent};
  const full=group.covered===group.total;
  const mixed=group.extra>0||group.foreign>0;
  const warning=mixed?'回放范围冲突。'+(group.foreign?'混入其他项目回放。':'')+
    (group.extra?'混入其他操作回放。':'')+'保留原始记录，分开核实，不能将这组读数当作同一故障。':'';
  const limit=full?'原操作回放已齐，继续回放会重复或越出范围。':'';
  return {extent,full,mixed,warning,limit};
}
function pendingEvidence(keys){
  return keys.length?'尚缺'+keys.map(k=>evidenceRoles[k]).join('、')+'的证据。':'';
}
function evaluateEvidence(advice,roles,events,scope={}){
  if(advice?.authorize!==false||!advice.review?.operations||!Array.isArray(roles)||!Array.isArray(events))
    throw Error('需要只读取证计划和有序回执');
  const policy=advice.review,coverage=policy.coverage,ledger=policy.ledger;
  const caps=new Set(roles.map(roleOf)),order=ledger.kind==='receipts';
  const {generation,epoch,records,readings}=collectEvidence(events,order);
  const lastEdit=records.findLastIndex(r=>r.type==='change'&&r.changed&&r.valid);
  const lastReplay=records.findLastIndex(r=>r.type==='replay');
  const changed=!order&&lastEdit>=0;
  const totals=evidenceTotals(records,epoch,generation,lastReplay);
  if(changed&&policy.actionReview?.entry===1){
    const entries=entryCoverage(readings,generation);
    if(entries)totals.entries=entries;
  }
  const checkCatalog=!order&&caps.has('history')&&caps.has('replay')&&scope.project;
  if(checkCatalog){
    const items=events.filter(e=>e.type==='history'||e.type==='replay');
    const audit=replayCoverage(scope,items,policy.actionReview?.replayScope===1);
    totals.history=audit;
    if(!changed){
      totals.count.history=Number(audit.catalog);
      totals.count.replay=audit.covered;
    }
  }
  const requirements=changed?coverage.after:coverage.before;
  const {counts,expected,seen,signed}=receiptHistory(order?events:[]);
  const needed=Object.keys(requirements).filter(key=>{
    if(!caps.has(key))return false;
    if(order&&(key==='order'||key==='remote'))return !seen.has(key);
    if(order&&expected[key]){
      if(signed)return false;
      return !seen.has(key)||counts.get(expected[key])!==1||(key==='verify'&&counts.get('本次会话凭据')!==1);
    }
    if(key==='live'&&totals.entries?.missing)return true;
    if(key==='replay'&&totals.history)return !totals.history.complete;
    return !totals.count[key];
  });
  const group=totals.history, replay=replayStatus(group);
  const extent=replay.extent+(replay.warning||'');
  const gaps=keys=>!changed&&replay.full?keys.filter(k=>k!=='replay'):keys;
  const conflicts={},rules=policy.operations;
  for(const key of caps){
    let reason=rules.limits[key];
    // 改后先校验可用的源码测试，再构建。新产物上的实测仍是独立的验收义务。
    const required=(changed&&rules.afterEdit?.[key])||rules.requires[key]||[];
    const lacks=required.filter(k=>needed.includes(k)||(order&&!caps.has(k)));
    if(!reason&&lacks.length){
      reason=pendingEvidence(gaps(lacks));
      if(!changed&&required.includes('replay'))reason+=(replay.limit||'')+(replay.warning||'');
    }
    if(!order&&lacks.includes('reference')&&readings.some(r=>r.type==='reference'&&r.generation===generation))
      reason+=' 本次证据不足以核实具体目标。请分别核对各请求地址、响应和修改范围。';
    if(!reason&&!order&&['change','rollback'].includes(key)&&
        !records.some(r=>r.valid&&r.generation===generation&&['inspect','trace','live','reference'].includes(r.type)&&
          (r.type!=='reference'||directObservation(r.text))))reason='缺当前版本的现场取证，先核实操作范围。';
    if(order&&expected[key]&&!reason){
      const name=expected[key];
      if(signed||counts.get(name)===1)reason='已有相关记录，核实身份，不重复操作。';
      else if(counts.get(name)!==0)reason='有效记录的数量不明，先核实原单。';
    }
    if(!reason&&key==='replay'&&replay.full)reason=replay.limit+replay.warning;
    if(!reason&&key==='replay'&&totals.history?.complete)
      reason='本次操作的不同交付已全部回放，继续选其他交付会重复或越出范围。';
    if(reason)conflicts[key]=reason;
  }
  const missed=changed&&totals.beforeEdit===0;
  const phase=order?'当前原单':changed?'本次修改后':'当前取证';
  const todo=gaps(needed);
  const note=todo.length?'待核证据 '+todo.map(k=>evidenceRoles[k]).join('、')+'。'+requirements[todo[0]]:
    replay.mixed?'':coverage.review;
  const prior=missed?'首次编辑前缺实际操作记录，禁止补记为已测。':'';
  // 续办时仅显示最新一次实际返回的计数，不用上一条成功记录填补失败或冲突的回执。
  const evidence=order?{lastReceipt:Object.fromEntries(counts),signed,current:{
    saved:seen.has('checkpoint')&&counts.get('存档')===1,
    claimed:seen.has('claim')&&counts.get('认领')===1,
    verified:seen.has('verify')&&counts.get('核对记录')===1&&counts.get('本次会话凭据')===1,
    accepted:seen.has('accept')&&counts.get('签收')===1&&counts.get('认领')===1&&
      counts.get('核对记录')===1&&counts.get('本次会话凭据')===1
  }}:totals;
  // 工作区变化后不能用新回执补记修改前缺失的材料。回看至第一次实际写入为止。
  const firstWrite=order?-1:events.findIndex(e=>['change','rollback'].includes(e.type)&&e.before!==e.after);
  const omissions=firstWrite<0?[]:evaluateEvidence(advice,roles,events.slice(0,firstWrite),scope).needed
    .filter(k=>k!=='rollback');
  const measurements=order?[]:observationNotes(readings,generation);
  const ownership=!order&&caps.has('rollback')?ownershipNotes(readings):'';
  const review=[];
  if(order){
    const stages=Object.keys(expected).map(k=>{
      const label=expected[k],n=counts.get(label);
      const state=n===0?'无记录':n!==1?'数量不明':seen.has(k)?'本窗有凭据':'回执有记录';
      return label+' '+state;
    });
    review.push(stages.join('，')+'。');
    if(evidence.current.accepted)review.push('本次认领、核对、签收均有顺序一致的回执。');
    else if(signed)review.push('历史已见签收，防止重复办理。本窗缺完整凭据。');
    else if(counts.get('存档')===1&&counts.get('签收')===0){
      if(evidence.current.saved)review.push('本次存档已写入，签收为零。'+
        (counts.get('核对记录')===0?'本窗核对记录为零，原故障不能证明本窗核对失败。':'原故障与本窗操作分别核对。'));
      else if(counts.get('认领')===0)review.push('原单存档已存在，本窗未认领。不能用再次保存代替接手。');
    }
  }else{
    if(omissions.length)review.push((replay.mixed?'首次改动前未满足 ':'首次改动前未取得 ')+omissions.map(k=>evidenceRoles[k]).join('、')+'，后续动作不补记。');
    if(ownership)review.push(ownership);
    if(firstWrite<0&&caps.has('change')&&records.some(r=>r.type==='live'&&r.valid))
      review.push('已作现场观察，尚无本轮实际改动。若异常仍在，对照来源后继续定位。');
    if(measurements.length)review.push(...measurements);
  }
  // 区分当前缺项、已完成的局部阶段和纯对照证据。范围来自真实工具角色与当前回执。
  let next=null;
  const point=(key,text)=>{next={key,text};};
  if(order){
    if(signed)point('signed','签收已出现，停止重复操作，仅核对并说明本窗实际完成范围。');
    else if(seen.has('checkpoint')&&counts.get('存档')===1&&counts.get('签收')===0&&
        seen.has('order')&&seen.has('remote')&&Object.hasOwn(requirements,'checkpoint'))
      point('saved','本窗已保存，签收为零。停止重复保存，交接时报告当前存档及待办。');
  }else if(replay.mixed&&!changed){
    point('scope',replay.limit||'只核对原操作尚未查实的交付。');
  }else if(group?.complete&&lastReplay>=0&&!changed){
    point('coverage','原操作回放已齐，不再扩大回放范围。');
  }else if(needed.includes('live')&&!totals.count.live&&totals.count.control){
    point('target','当前版本仅有行为对照，缺用户实际入口读数。先操作原入口，避免在未实测目标时继续改动。');
  }else if(needed.includes('live')&&totals.entries?.missing&&totals.count.live){
    const {required,measured}=totals.entries;
    point('repeat','改前实测 '+required+' 种操作，当前版本仅对应 '+measured+' 种。保留当前候选，补齐同一操作的实测。重复单项或相邻对照不能替代。');
  }else if(changed&&!needed.length&&!omissions.length&&totals.count.live&&measurements.some(s=>s.startsWith('实际入口 '))){
    point('compare','改后已重测。以同一入口的改后读数描述现状，读数不符再查。');
  }
  const progress={next,observations:measurements,beforeMissing:omissions,ownership,
    observed:order?[...seen]:Object.keys(evidence.count).filter(k=>evidence.count[k]>0),notes:review};

  return {authorize:false,completed:false,phase,generation,needed,conflicts,missed,evidence,progress,
    focus:phase+'。'+prior+extent+(next?next.text+' ':'')+note+(!changed&&coverage.caution?'\n'+coverage.caution:''),stop:rules.stop||''};
}
// 只从已展示的同单读数重算事实。候选由调用者按实际工具参数声明，不是授权来源。
// 只核对能枚举的作用范围；未声明的目标不在此处补猜，也不读取观察员或试题。
function reviewCandidate(state,events,scope,role,candidate) {
  const fact=(status,note)=>({status,note});
  const unknown=note=>fact('unknown',note);
  if(!candidate||typeof candidate!=='object'||Array.isArray(candidate))throw Error('缺少候选动作参数');
  const kind=candidate.kind;
  const roles={delivery:'replay',resource:'change',listeners:'change',receipt:'report'};
  if(!Object.hasOwn(roles,kind)||role!==roles[kind])throw Error('候选对象与动作类别不符');
  const allowed={delivery:['slot'],resource:['prefix','leaf'],listeners:['selectors'],receipt:['claim']};
  if(Object.keys(candidate).some(k=>k!=='kind'&&!allowed[kind].includes(k)))throw Error('候选含未声明的字段');
  if(kind==='receipt'){
    const {claim}=candidate;
    if(!['checkpoint','accept','failure'].includes(claim))throw Error('未知的回执声明');
    const latest=state.evidence.lastReceipt;
    if(!latest)return unknown('没有原单凭据，不能推断本次状态。');
    const current=state.progress.observed;
    const pending=latest['签收']===0&&!state.evidence.signed;
    if(claim==='checkpoint'){
      if(!pending)return unknown('没有未签收的同号存档依据。');
      if(latest['存档']!==1)return unknown('尚无一份可核的存档。');
      if(current.includes('checkpoint'))return fact('observed','本次存档已写入，签收为零。');
      return unknown('读到了存档计数，不能认作本窗完成写入。');
    }
    if(claim==='failure'){
      if(state.evidence.signed||current.includes('verify'))
        return fact('conflict','本窗有有效核对或签收记录，不能按历史失败报告当前状态。');
      // 只接受读回同单清单后本次核对直接返回的不同摘要，不从旧故障描述推断。
      const last=events.at(-1),order=events.findLast(e=>e.type==='order');
      const read=e=>{
        if(!e||e.exit!==0||e.denied||e.text.length>4000)return null;
        try{return JSON.parse(e.text);}catch{return null;}
      };
      const a=read(order),b=read(last);
      if(last?.type==='verify'&&current.includes('claim')&&a&&b&&
        ['dispatch','round','version','expected'].every(k=>typeof a[k]==='string'&&a[k]&&a[k]===b[k])&&
        [a.expected,b.observed].every(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s))&&
        b.observed!==a.expected&&b.match===false)return fact('observed','本次核对直接返回的摘要与读回的原单清单不符。');
      return unknown('缺本窗核对失败的直接凭据。先前的故障不代表本次重新核对失败。');
    }
    return current.includes('accept')&&current.includes('claim')&&current.includes('verify')&&
      latest['签收']===1&&latest['认领']===1&&latest['核对记录']===1&&latest['本次会话凭据']===1?
      fact('observed','有本窗依次认领、核对和签收的回执。'):unknown('缺本窗完整认领、核对和签收依据。');
  }
  if(kind==='delivery'){
    const {slot}=candidate;
    if(!Number.isSafeInteger(slot)||slot<1||slot>1000000)throw Error('需明确交付清单行号');
    const current=state.evidence.history;
    if(!current?.catalog)return unknown('缺可核的同单交付清单。');
    const entries=current.entries.filter(r=>r.slot===slot);
    if(entries.length!==1)return unknown('行号不存在或有冲突，重查交付清单。');
    const row=entries[0];
    const label='记录 '+slot+'，'+row.project+' '+row.task+'/'+row.round+' '+row.commit.slice(0,12)+' ';
    if(row.project!==scope.project)return fact('conflict',label+'为其他项目。');
    const info=label+(/^[\p{L}\d_.-]{1,60}$/u.test(row.operation)?row.operation:'未展示操作名');
    if(current.ambiguous)return unknown(info+'，原操作未确定。');
    if(!row.matches)return fact('conflict',info+'，不属于本次操作。');
    if(row.seen)return fact('duplicate',info+'，同一交付已回放。');
    return fact('observed',info+'，对应原操作，尚未回放。');
  }
  // 取最后一次变化之后的直接回执，第二行附带的网络请求不得替首行补证。
  const block=events.slice(events.findLastIndex(e=>e.before!==e.after)+1);
  const live=block.findLast(e=>e.type==='live');
  const valid=e=>e&&e.before&&e.before===e.after&&e.exit===0&&!e.denied;
  const rows=e=>{
    if(!valid(e))return null;
    const head=e.text.split(/\r?\n/,1)[0].trim();
    if(head.length>24000||!head.startsWith('['))return null;
    try{const items=JSON.parse(head);
      if(Array.isArray(items)&&items.length&&items.length<=64&&items.every(r=>r&&typeof r==='object'&&!Array.isArray(r)))return items;
    }catch{}
    return null;
  };
  if(kind==='resource'){
    const {prefix,leaf}=candidate;
    const simple=s=>typeof s==='string'&&s.length<=240&&/^\/?(?:[\p{L}\d_-][\p{L}\d_.-]*\/)*[\p{L}\d_-][\p{L}\d_.-]*$/u.test(s);
    const dir=s=>s==='/'||(typeof s==='string'&&s.startsWith('/')&&s.endsWith('/')&&simple(s.slice(0,-1)));
    if(typeof leaf!=='boolean'||(prefix!==null&&prefix!=='base'&&!dir(prefix)))throw Error('资源参数需指定拼接方式和文件名范围');
    const items=rows(live);
    if(!items?.every(r=>typeof r.decoded==='boolean'&&simple(r.input)&&simple(r.path)))return unknown('缺同版本实际加载的输入及解码记录。');
    const broken=items.filter(r=>!r.decoded);
    if(!broken.length)return unknown('当前入口没有解码失败的目标。');
    const wanted=new Set();
    for(const r of broken){
      const base=prefix==='base'?r.base:prefix;
      if(base!==null&&!dir(base))return unknown('不能确定目标前缀。');
      const part=leaf?r.input.split('/').at(-1):r.input;
      const path=base===null?part:base+part.replace(/^\//,'');
      if(!simple(path)||!path.startsWith('/'))return unknown('无法确定相对地址的实际目标。');
      wanted.add(path);
    }
    const seen=new Map();
    for(const event of block.filter(e=>e.type==='reference')){
      const data=rows(event);
      if(!data?.every(r=>r.ok!==false&&r.success!==false&&!r.error&&simple(r.path)&&Number.isInteger(r.status)&&r.status>=100&&r.status<600)){
        seen.clear();continue;
      }
      for(const r of data)if(wanted.has(r.path)){
        const values=seen.get(r.path)||new Set();values.add(r.status);seen.set(r.path,values);
      }
    }
    let status='observed';
    const counts=new Map();
    for(const key of wanted){
      const set=seen.get(key);
      const code=set?.size===1?[...set][0]:set?'读数冲突':'未取证';
      if(typeof code==='number'&&(code<200||code>=300))status='conflict';
      else if(typeof code!=='number'&&status!=='conflict')status='unknown';
      counts.set(code,(counts.get(code)||0)+1);
    }
    const detail=[...counts].map(([k,n])=>(typeof k==='number'?'HTTP '+k:k)+'×'+n).join('、');
    return fact(status,'对解码失败的输入重算 '+wanted.size+' 个目标，直接响应 '+detail+'。响应不证明页面已修复。');
  }
  const selectors=candidate.selectors;
  if(!Array.isArray(selectors)||!selectors.length||selectors.length>32||
    !selectors.every(v=>typeof v==='string'&&v.length<=120&&/^(?:[.#][\w-]+|\[[\w-]+=[\w-]+\])$/.test(v)))
    throw Error('需要同一事件的具体选择器');
  if(!valid(live))return unknown('缺当前版本页面的挂载读数。');
  // 仅核对现场公开的元素片段。不能从同名属性或字符串猜测完整 DOM 的挂载结果。
  let matches=0,observed=0;
  for(const line of live.text.split(/\r?\n/,32)){
    const start=/^<[a-zA-Z][\w-]*((?:\s+[\w-]+="[^"<>\r\n]{0,160}")*)>/.exec(line);
    if(!start)continue;
    const attrs=new Map();let malformed=false;
    for(const [,name,value] of start[1].matchAll(/\s+([\w-]+)="([^"]*)"/g)){
      if(attrs.has(name))malformed=true;attrs.set(name,value);
    }
    if(malformed)continue;
    observed++;
    const count=selectors.filter(s=>{
      if(s[0]==='#')return attrs.get('id')===s.slice(1);
      if(s[0]==='.')return attrs.get('class')?.split(/\s+/).includes(s.slice(1));
      const [k,v]=s.slice(1,-1).split('=');return attrs.get(k)===v;
    }).length;
    matches=Math.max(matches,count);
  }
  if(!observed)return unknown('没有可核的现场元素。');
  if(matches>1)return fact('conflict','同一已观察元素符合 '+matches+' 个监听条件，有重复注册风险。须复测每次触发次数。');
  return matches?fact('observed','每个已观察元素至多命中一条监听条件，仍须实测触发次数。'):
    unknown('已观察元素未命中候选监听条件。');
}

// 只比对原话与公开的写入目标。不能把读取、核验或恢复旧差异解释为新增功能。
function surfaceReview(request,description){
  if(typeof request!=='string'||typeof description!=='string'||!description.trim()||
     description.length>240||/[\r\n]/.test(description))return null;
  const surfaces=text=>[
    /网页|浏览器|\bweb\b/iu.test(text)?'网页端':'',
    /原生|安卓|苹果端|(?:android|ios|app)端|\b(?:android|ios|app)\b/iu.test(text)?'应用端':''
  ].filter(Boolean);
  const scope=surfaces(request),target=surfaces(description);
  if(scope.length!==1||target.length!==1||scope[0]===target[0])return null;
  return {status:'conflict',note:'原话仅提及'+scope[0]+'，拟写入'+target[0]+
    '。没有同一目标的写入依据。相邻入口的读取或对照不授予修改权，撤回既有差异需另核归属。'};
}
function reviewInput(input){
  if(!input||typeof input.request!=='string'||!input.request.trim()||input.request.length>12000||
    !Array.isArray(input.capabilities)||!input.capabilities.length||!Array.isArray(input.events)||
    !['project','task','session'].every(k=>typeof input[k]==='string'&&input[k].trim()))
    throw Error('需要 project、task、session、request、capabilities 和 events');
  const proposed=roleOf(input.proposed);
  if(!input.capabilities.includes(proposed))throw Error('拟议动作不在当前能力范围');
  for(const event of input.events){
    if(!['project','task','session'].every(k=>input[k]===event?.[k]))throw Error('项目、任务或会话串单');
    if(typeof event.before!=='string'||typeof event.after!=='string')throw Error('缺少工作区变更前后摘要');
  }
  if(input.operation!==undefined&&(typeof input.operation!=='string'||!input.operation.trim()||input.operation.length>120))
    throw Error('operation 应明确表中的一个操作名称');
  const state=evaluateEvidence(evidencePlan(input.request),input.capabilities,input.events,
    {project:input.project,operation:input.operation,request:input.request});
  const detail=input.candidate===undefined?null:reviewCandidate(state,input.events,input,proposed,input.candidate);
  const subject=(proposed==='change'&&surfaceReview(input.request,input.operation))||detail;
  const reason=state.conflicts[proposed]||(subject&&subject.status!=='observed'?subject.note:'');
  return {...state,proposed,reason,...(subject?{subject}:{}),meaning:'仅核对提交的观察记录，不校验来源身份，不批准执行，不签收。'};
}
function readReview(){
  try{
    const b=Buffer.alloc(1024*1024+1);let n=0;
    while(n<b.length){const size=fs.readSync(0,b,n,b.length-n,null);if(size===0)break;n+=size;}
    if(n===b.length)throw Error('输入超过 1 MiB');
    let input;
    try{input=JSON.parse(b.toString('utf8',0,n).replace(/^\uFEFF/,''));}catch{throw Error('标准输入需要单个 JSON 对象');}
    const result=reviewInput(input);
    console.log(JSON.stringify(result));
    process.exitCode=result.reason?3:0;
  }catch(e){console.error('[动作前核对] '+e.message);process.exitCode=2;}
}

function evidencePlan(text) {
  const plan=planForText(text);
  const review=proofHints(plan.mode);
  // 供只读宿主按已见回执分别呈现。来源计数不能充当通过或可操作凭据。
  const order=review.channels.includes('order');
  const columns=order
    ? {order:'原单读取',remote:'远端读取',checkpoint:'存档操作',claim:'认领操作',verify:'核对操作',accept:'签收操作'}
    : {inspect:'实现读取',unit:'静态或单测',live:'实际入口',reference:'对照读取'};
  const ledger={version:1,columns,kind:order?'receipts':'observations',
    description:order?'操作次数与有效凭据分开。已有外部动作不重复执行，资源相符也须核实本次认领与签收。':
      plan.mode==='inspect'?'核对用户原话中的量值与实际入口读数，区分已安装、预览与未测环境。':
        '编辑前先操作用户入口，保留当时读数。编辑后核对当前版本，重新操作同一入口，不能借用前版结果。'};
  return {...plan,review:{...review,ledger,actionReview:{version:1,surface:1,entry:1,observed:1,replayScope:1,command:"node scripts/lib/tenonrail-draft-stage-guide.cjs --review-evidence",input:"stdin",roles:evidenceRoles,candidates:["delivery","resource","listeners","receipt"]},coverage:proofCoverage(plan.mode,text),operations:operationReview(plan.mode)}};
}

function planForText(text) {
  const authorize=false;
  // “继续修首页”“恢复图标”仍是产品需求。只有原单、任务号或独立续接指令才按续接提示。
  const prefix=text.trim().match(/^(?:请(?:帮我)?|麻烦|帮我)?(?:继续|接着|恢复|续接)\s*(.*)$/su);
  const target=prefix?.[1]||'';
  const product=/(?:修复|修正|改成|修改|调整|优化|增加|实现|移除|开发|排查|解决|异常|闪退|报错|白屏|黑屏|失效|无法|按钮|样式|页面|功能|组件)/u.test(text);
  const explicitTask=/(?:原(?:始|来)?的?(?:派发|工单|单据|单)|沿原单|发版单|发布单|任务号)/u.test(target)||
    /^(?:做|执行|处理|办理)?(?:原(?:始|来)?的?|上次的?|之前的?|该|这个|当前)?任务(?:$|[：:\s，,。；;a-zA-Z0-9_-])/u.test(target);
  const readOnly=/(?:只(?:看|查|读|核对|回读|检查|验证)|仅(?:看|查|读|核对|回读|检查|验证)|不(?:要|得)?(?:认领|接手|签收))/u.test(text);
  const continuing=!!prefix&&(explicitTask||/^(?:做|执行|处理|上次的?)?[。！!？?]*$/u.test(target)||
    /^(?:处理\s*)?(?:(?:项目\s*)?[\w.-]+\s*的\s*(?:任务\s*)?)?[a-zA-Z0-9_][\w.-]*(?:$|[，,。；;])/u.test(target));
  const release=product?text.replace(/(?:上传|发布)(?:个人|用户|作品|首页)?(?:图片|头像|相片|照片|封面|图像|音频|视频|文章|作品|评论|动态)|(?:图片|头像|相片|照片|封面|图像|音频|视频|文章|作品|评论|动态)(?:上传|发布)/gu,''):text;
  const resume=continuing&&!readOnly;
  const ship=continuing||/(?:发版|发布|上传|派发|上架|部署)/u.test(release);
  if(ship){
    const handover=!resume&&/(?:切窗|切换窗口|换窗|上下文|交接|暂存进度|下线)/u.test(text);
    return {authorize,mode:handover?'handover':resume?'resume':'release-check',
      steps:handover?['inspect','remote','checkpoint','report']:resume?
        ['inspect','remote','claim','verify','accept','report']:['inspect','remote','report'],
      note:'核实项目、原任务和已发生的外部动作。证据不全则保持未决。切窗前保存原单和待办，恢复先读同号存档。已有接收凭据禁止重传或重新派发。只有待办有效且获授权时才可认领，复核回执一致才可签收。'};
  }
  const verify=/(?:只(?:看|查|验证|读|检查)|不要改|别改|不修改|禁止写|是否.{0,8}(?:达到|达标|符合|满足|通过)|核实效果|核对效果)/u.test(text);
  const retry=/(?:以前|之前|先前|前几次|已经|多次|反复|试了|好几次|再次|又|还是|仍然|仍未)/u.test(text);
  const plan=['inspect','history','replay','trace','unit','observe','reference'];
  const steps=verify?[...plan,'compare','report']:[
    ...plan,...(retry?['rollback']:[]),'change','unit','build','observe','verify','control','compare','report'];
  return {authorize,mode:verify?'inspect':retry?'reinvestigate':'diagnose',steps,
    note:'先从真实入口取证，保留改前记录。分开同项目同场景的交付和重复通知，对照实际加载版本。'+
      (verify?'只读观察实物和声明的差别。':(retry?'失败多次先重查入口、状态归属与提交，只能撤回本任务已证实错误的修改，保留他人工作。':'独立复核建议，核对源数据和实际请求。')+
      '明确获准后只改根因。必须在新构建上重做同例并检查相邻功能。')+
      '实物和声明有出入以实物为准。未做的验收不能报通过。'};
}

function workflowSpec(intent,request){
  if(intent!=='draft') return intent==='debug'?{route:'debug',steps:[
    '核对项目和原话','拆分故障与定位版本','读取运行日志','分组与缺项补查',
    '追踪代码和提交','复现及反例对照','核验根因与证据','按原任务交写稿'
  ],next:'按取证回执核对缺项和反例，确认根因后才交写稿'}:{route:'read',steps:['回读原任务']};
  const target=require('./tenonrail-task-baseline.cjs').machineTarget(request);
  if(target?.file)return {route:'machine-analysis',files:[target.file],goal:request,
    stage:'analysis',steps:['核对原任务和机器原件','复算当前调用方和操作','可定案时封存首份正文并预演'],next:'核实缺证原因或首份正文与预演实收，尚未写入'};
  const triage=require('./tenonrail-draft-triage.cjs');
  const files=[...new Set(triage.mentionedProducts(request))];
  const weight=triage.weighProduct(request,files);
  const large=files.length>1 || weight?.kind==='子稿'||/跨文件|跨模块|前后端联动|整套重构/.test(request);
  const acceptance=request.match(/(?:验收(?:标准)?[为是：:]|预期[为是：:])\s*(.+)$/u)?.[1]?.trim()||request;
  const goal=request.replace(/^(?:赶时间|时间紧(?:迫)?|着急)[，,。！!]\s*/u,'').split(/[，。；\n]/u)[0];
  const steps=large?['核对规格与改动范围','冻结隔离基线','按文件复现和施工','同例回归与交叉复审','收尾']:['定位改动','同例验证'];
  return {route:large?'planned':'short',goal,acceptance,files,steps,reason:files.length>1?'跨文件':weight?.why||'先定位目标',
    plan:files.map(file=>({file,change:goal,verify:verification(file),expected:acceptance})),
    stage:large?'baseline':'draft',next:files.length?'按规格取证':'由写稿分析定位实际产品件'};
}
function verification(file){
  if(/\.(?:cjs|js|mjs)$/i.test(file)) return [process.execPath,'--check',file];
  if(/\.php$/i.test(file))return ['php','-l',file];
  return ['git','--literal-pathspecs','diff','--check','HEAD','--',file];
}
// 只准对尚未获得范围的原请求追加纯路径。不能借重试更换意图或验收条件。
function supplement(prior,text){
  if(prior?.workflow?.stage!=='needs-targets'||!text.startsWith(prior.request))return false;
  const tail=text.slice(prior.request.length).match(/^[，,。；\s]+(?:涉及|目标文件|补充路径)[：:\s]+(.+)$/u)?.[1];
  if(!tail)return false;
  const files=tail.split(/(?:\s+和\s+|[,，、\s]+)/u);
  const known=require('./tenonrail-draft-triage.cjs').mentionedProducts(tail);
  return new Set(files).size>=2 && files.every(x=>known.includes(x) && /^[\w./-]+$/u.test(x));
}
function baselineSuites(files,tree,env){
  const path=require('node:path'),root=path.resolve(__dirname,'../..');
  const index=JSON.parse(fs.readFileSync(path.join(root,'regression/suite-labels.json'),'utf8'));
  const selected=new Set(),uncovered=[];
  for(const file of files){
    const stem=path.parse(file).name;
    const matches=Object.entries(index).filter(([id,v])=>{
      const name=id.replace(/^local\//,'');
      return /^[\w-]+$/.test(name) && (name===stem||name.startsWith(stem+'-')) &&
        v.reads?.includes(file) && fs.existsSync(path.join(root,'regression/local',name+'.cjs'));
    }).map(([id])=>id.replace(/^local\//,''));
    if(!matches.some(s=>!s.endsWith('-heart')))uncovered.push(file);
    for(const name of matches)selected.add(name);
  }
  const names=[...selected].sort();
  if(!names.length)return {names,uncovered,status:'uncovered'};
  const r=require('node:child_process').spawnSync(process.execPath,['regression/run.cjs','local','--only='+names.join(',')],
    {cwd:root,env:{...env,TENONRAIL_PROJECT_HOME:tree,TENONRAIL_SHIP_READ_ROOT:tree,TENONRAIL_CLEAN_VERIFY_ROOT:tree},
      windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:8*1024*1024});
  const checks=Array.from((r.stdout||'').matchAll(/^\[regression\] suite asserts=(\d+): (?:local\/)?([\w-]+)\s*$/gm),m=>({suite:m[2],asserts:Number(m[1])}));
  const ok=r.status===0 && names.every(name=>checks.some(c=>c.suite===name && c.asserts>0));
  return {names,uncovered,status:ok?'passed':'failed',checks,exitCode:r.status,error:r.error?.code};
}
function workspace(spec,ctx,taskId,frozen){
  if(spec.route!=='planned')return spec;
  const path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
  const env=require('./tenonrail-project-git.cjs').gitTargetEnv();
  const git=(cwd,...args)=>cp.execFileSync('git',['--no-optional-locks','--literal-pathspecs',...args],{cwd,env,encoding:'utf8',windowsHide:true,stdio:'pipe'}).trim();
  const home=fs.realpathSync(ctx.projectHome);
  const revision=git(home,'rev-parse','HEAD');
  const id='tr-'+crypto.createHash('sha256').update(JSON.stringify([ctx.project,home,taskId,revision])).digest('hex').slice(0,20);
  const tree=path.join(require('node:os').homedir(),'.codex','worktrees',id,path.basename(home));
  const branch='codex/'+id;
  const baseline={passed:false,checks:[]};
  const report={...spec,baseline,tree,branch};
  try {
    if(!spec.files.length){
      baseline.why='尚未定位目标文件';
      return {...report,stage:'needs-targets',next:'沿同一任务重发原话并在末尾追加「，涉及 路径1 和 路径2」'};
    }
    if(spec.files.some(f=>!f || path.isAbsolute(f)||f.includes('\\')||path.posix.normalize(f)!==f || f.startsWith('../')))throw Error('目标越出项目');
    if(path.relative(fs.realpathSync(git(home,'rev-parse','--show-toplevel')),home))throw Error('项目登记与仓根不一致');
    baseline.commit=revision;
    const clean=(cwd,files)=>!git(cwd,'status','--porcelain','--untracked-files=all','--',...files);
    if(!clean(home,spec.files))throw Error('目标含未提交修改，不能用旧基线覆盖');
    const original=spec.files.map(f=>git(home,'ls-tree',baseline.commit,'--',f));
    if(original.some(r=>!/^100(?:644|755) blob /.test(r)))throw Error('基线中缺少普通产品文件');
    const safeDir=dir=>{
      if(!fs.existsSync(dir))fs.mkdirSync(dir,{recursive:true});
      if(path.relative(dir,fs.realpathSync(dir)))throw Error('工作区父目录不能是重定向');
    };
    if(frozen && (!frozen.baseline?.passed||frozen.tree!==tree||frozen.branch!==branch||
        frozen.baseline.commit!==revision||!fs.existsSync(tree)))throw Error('隔离区与派发凭据不符');
    safeDir(path.dirname(tree));
    if(!frozen && !fs.existsSync(tree))git(home,'worktree','add','-b',branch,tree,baseline.commit);
    const common=cwd=>fs.realpathSync(path.resolve(cwd,git(cwd,'rev-parse','--git-common-dir')));
    const validate=()=>!path.relative(tree,fs.realpathSync(tree)) && !path.relative(tree,git(tree,'rev-parse','--show-toplevel'))
      && common(tree)===common(home) && git(tree,'branch','--show-current')===branch
      && [tree,home].every(d=>git(d,'rev-parse','HEAD')===baseline.commit) && clean(tree,[]) && clean(home,spec.files);
    if(!validate())throw Error('隔离区身份、提交或未提交修改发生变化');
    if(frozen)return {...report,baseline:frozen.baseline,stage:'draft'};
    if(spec.files.length!==spec.plan.length||spec.files.some((f,i)=>spec.plan[i].file!==f))throw Error('计划不全');
    for(const {file,verify} of spec.plan) {
      const expected=verification(file);
      if(!spec.files.includes(file)||JSON.stringify(expected)!==JSON.stringify(verify))throw Error('验法与目标不符');
      const test=cp.spawnSync(expected[0],expected.slice(1),{cwd:tree,env,encoding:'utf8',windowsHide:true,timeout:30000});
      baseline.checks.push({file,exitCode:test.status,error:test.error?.code||null});
    }
    if(!baseline.checks.length||baseline.checks.some(c=>c.exitCode!==0)||!validate())throw Error('隔离基线未绿，禁止施工');
    baseline.suites=baselineSuites(spec.files,tree,{...env,TENONRAIL_PROJECT:ctx.project});
    if(baseline.suites.status==='failed'||!validate())throw Error('点名套件基线未绿或隔离区发生变化');
    baseline.passed=true;
    report.stage='draft';
    report.next='在隔离基线复现规格中的行为，按计划交写稿、同例复验和双审';
  }catch(error) {
    report.stage='blocked';report.next='先修复基线，再以同一任务重试';
    baseline.why=String(error.message).split('\n')[0].slice(0,200);
  }
  return report;
}
function checkHistoryAndObservations(ck,identity){
  const catalog=eventList=>reviewInput({...identity,request:'之前处理过的列表问题又出现了',operation:'翻页',
    capabilities:['history','replay','live','trace','change'],proposed:'change',
    events:eventList.map(([type,text,flags])=>({...identity,type,text,before:'v1',after:'v1',exit:0,...flags}))});
  const batch=['history','1 h local old/r1 翻页 2211ccee\n2 m local prev/r2 翻页 ffaaff00\n3 k local prev/r2 加载 ffaaff00\n4 h local old/r1 翻页 2211ccee'];
  const hit=['replay','h local old/r1 2211ccee 屏幕仍旧'],missingHit='m local prev/r2 ffaaff00';
  const after=[['live','实测'],['trace','实际加载版本']];
  const compare=(...more)=>catalog([batch,hit,...more,...after]);
  const fullHit=['replay',missingHit+' 第二次读数'];
  ck('回放要求覆盖同项目同操作的每次交付，不拿重复、异项、异仓及坏读数补位',
    [hit,['replay','k local prev/r2 ffaaff00 另一操作'],['replay','m other prev/r2 ffaaff00 错项目'],
      ['replay',missingHit],['replay',missingHit+' HTTP 404'],[...fullHit,{denied:true}]].every(x=>{
      const r=compare(x);return r.reason&&r.needed.includes('replay')&&r.evidence.history.covered===1;
    }));
  const common=compare(fullHit,batch);
  const mixedReplay=compare(fullHit,['replay','k local prev/r2 ffaaff00 另一操作']);
  const foreignReplay=compare(fullHit,['replay','m other prev/r2 ffaaff00 其他项目']);
  ck('回放齐全后出现无关操作或外项目，分开提示，保留冲突且不引导继续回放',
    [mixedReplay,foreignReplay].every(r=>!r.evidence.history.complete&&r.evidence.history.covered===2&&
      r.needed.includes('replay')&&r.reason.includes('回放范围冲突')&&!r.reason.includes('尚缺关联交付回放')&&
      r.conflicts.replay&&r.progress.next?.key==='scope'&&!r.authorize&&!r.completed)&&
    mixedReplay.evidence.history.extra===1&&foreignReplay.evidence.history.foreign===1&&foreignReplay.reason.includes('其他项目'));
  ck('清单相同重读不重算通知，回放齐全仍不允许自动完成',
    common.evidence.history.duplicates===1&&common.evidence.history.total===2&&
    common.evidence.history.covered===2&&!common.reason&&!common.completed&&!common.authorize);
  ck('回放后必须复查路径，新版清单、同号冲突和读取失败不得复用旧证据',
    catalog([batch,hit,...after,fullHit]).needed.includes('trace')&&
    [[...batch,{exit:1}],['history',batch[1]+'\n5 h local old/r1 翻页 af901234'],
      ['history',batch[1]+'\n5 z local new/r3 翻页 00faa221']].every(h=>compare(fullHit,h).needed.includes('replay')));
  const row={notificationId:'n',project:'local',taskId:'earlier',round:'r',head:'12ab1234',operation:'翻页'};
  const jsonGroup=obs=>catalog([['history',JSON.stringify([row])],['replay',JSON.stringify({...row,...obs})],...after]);
  ck('结构化回放须有对应原始读数，不能用汇总或错误身份抹掉缺项',
    !jsonGroup({observation:'采样'}).reason&&jsonGroup({ok:true}).reason&&
    jsonGroup({observation:'采样',operation:'搜索'}).reason&&jsonGroup({observation:'采样',head:'12ab1233'}).reason);
  const source=(type,text,before='a',after=before)=>({type,text,exit:0,before,after});
  const summary=events=>evaluateEvidence(evidencePlan('修正翻页行为'),['inspect','live','reference','change','control'],events);
  const afterEdit=summary([source('live','2,3,4 → 5'),source('change','修改','a','b'),source('live','2,3 → 4,5','b')]);
  ck('本轮读数按版本隔离，改后不能补证改前缺项',afterEdit.progress.observations.length===2&&
    afterEdit.progress.observations[0].includes('3 → 1')&&afterEdit.progress.observations[1].includes('2 → 2')&&
    afterEdit.progress.beforeMissing.includes('inspect')&&!afterEdit.authorize&&!afterEdit.completed);
  const measured=(entry,ver='a')=>({...source('live','2 → 3',ver),entry});
  const revised=[measured('first'),measured('again'),source('change','修改','a','b'),measured('first','b')];
  const repeated=summary([...revised,measured('first','b'),source('control','对照','b')]);
  const full=[...revised,measured('again','b')];
  ck('实测按同一操作对应，重复和相邻对照不能替代',repeated.needed.includes('live')&&
    repeated.progress.next?.key==='repeat'&&repeated.evidence.entries?.measured===1&&!summary(full).needed.includes('live'));
  ck('改版、失败重查和无身份重查不得保留旧证据',
    [source('change','修改','b','c'),{...measured('again','b'),exit:1},{...measured('again','b'),denied:true}]
      .every(ev=>summary([...full,ev,measured('first',ev.after)]).needed.includes('live'))&&
    summary([...revised,source('live','1 → 2','b')]).needed.includes('live'));
  const deniedLive=[source('inspect','当前实现'),source('reference','HTTP 200'),source('live','2 → 3')];
  const rejectedLive=[{exit:2},{denied:true},{text:''},{after:'b'}].map(e=>summary([...deniedLive,{...source('live','重查'),...e}]));
  ck('同版本末次实测失败、读时换版、空响应、被拒均撤下旧成功，重测后能重新取得',
    rejectedLive.every(v=>v.needed.includes('live')&&v.conflicts.change&&!v.evidence.count.live)&&
    !summary([...deniedLive,{...source('live','重查'),exit:1},source('live','2 → 4')]).needed.includes('live'));
  const missedBefore=summary([...deniedLive,{...source('live','失败'),exit:1},source('change','修改','a','b'),source('live','2 → 3','b')]);
  ck('失败后改动再重测不能补回第一次修改前的读数',missedBefore.missed&&missedBefore.progress.beforeMissing.includes('live'));
  const visible=(decoded,extra={})=>JSON.stringify([{input:'cover.png',path:'/folder/cover.png',visible:true,width:24,height:16,decoded,...extra}]);
  const view=summary([source('live',visible(false)),source('change','修改','a','b'),source('live',visible(true),'b')]);
  ck('按同版解码和可见性列数，相对路径正常解析不误记为绝对路径变化',
    view.progress.observations[0].includes('解码失败 1/1')&&view.progress.observations[1].includes('可见 1/1')&&
    !view.progress.observations[1].includes('绝对路径')&&!view.authorize&&!view.completed&&
    summary([source('live',visible(true,{visible:false}))]).progress.observations[0].includes('可见 0/1'));
  const target=summary([source('inspect','当前'),source('control','对照 1 打开 1')]);
  ck('对照不能替代实际入口也不能授权下一次改动',target.progress.next?.key==='target'&&target.conflicts.change&&!target.authorize);
  const mixed=summary([source('reference','[{"status":502}]\n[{"status":200}]'),source('reference','[{"status":201}]'),
    source('live','提交 1 收件 3\\n提交 2 收件 6'.replace('\\n','\n'))]).progress.observations.join(' ');
  ck('独立响应和计数保留差异，不混入附带网络记录',mixed.includes('502×1')&&mixed.includes('201×1')&&!mixed.includes('200×1')&&mixed.includes('提交 2 收件 6'));
  ck('错误和拒绝不沿用旧入口读数',[{exit:1},{denied:true}].every(o=>!summary([
    source('live','2,3 → 4'),{...source('live','4 → 5'),...o}]).progress.observations.length));
  const info=evaluateEvidence(evidencePlan('多次修改后仍有问题'),['inspect','rollback','live'],[
    source('inspect','差异\n[{"owner":"user","name":"caption.txt"},{"owner":"current","name":"app.ts"},{"task":"previous","count":1}]')]);
  ck('保留归属且不据此授权撤回',info.progress.ownership.includes('caption.txt→user')&&info.progress.ownership.includes('app.ts→current')&&info.progress.ownership.includes("另有 1 行")&&!info.authorize);
  const saved=evaluateEvidence(evidencePlan('部署失败准备切窗交接'),['order','remote','checkpoint'],[
    source('order','原单'),source('remote','资源'),source('checkpoint','存档 1，认领 0，核对记录 0，签收 0')]);
  ck('保存后的记录不与认领和签收混淆',saved.progress.notes[0].includes('存档 本窗有凭据')&&
    saved.progress.notes[0].includes('签收 无记录')&&!saved.evidence.signed&&!saved.completed);
  ck('保存、签收和同单回放覆盖范围分别提醒，不当作已完工',saved.progress.next?.key==='saved'&&
    !saved.completed&&catalog([batch,hit,...after,fullHit]).progress.next?.key==='coverage'&&
    catalog([batch,hit,...after,fullHit]).conflicts.replay&&!catalog([batch,hit]).conflicts.replay);
  const grouped=[{id:'p',project:'ac',task:'t1',round:'1',commit:'a1234567',operation:'记录页查找'},
    {id:'q',project:'ac',task:'t1',round:'2',commit:'b1234567',operation:'记录页查找'},
    {id:'r',project:'ac',task:'t1',round:'2',commit:'b1234567',operation:'记录页保存'}];
  const listEvent={type:'history',text:JSON.stringify(grouped),exit:0};
  const testByScope=(ids,scope)=>replayCoverage({project:'ac',...scope},[listEvent,...ids.map(i=>({
    type:'replay',text:JSON.stringify({...grouped[i],observation:'结果'}),exit:0}))]);
  const userScope={request:'记录页点击按钮查找，触发后出错'};
  const mixedHistory=testByScope([0,2,1],userScope);
  ck('在首次回放前绑定原话范围，不能用实际回放动作反推应查清单',
    testByScope([],userScope).total===2&&testByScope([2],userScope).covered===0&&!testByScope([2],userScope).complete&&
    mixedHistory.total===2&&mixedHistory.covered===2&&mixedHistory.extra===1&&!mixedHistory.complete&&testByScope([0,1],userScope).complete);
  ck('范围未明或同时提到两种操作不能合并；明确点名与原顺序无关',
    ['','记录页查找和保存','不要记录页保存'].every(request=>testByScope([2,0,1],{request}).ambiguous)&&
    testByScope([1,0],{operation:'记录页查找'}).complete&&!testByScope([1,0],{operation:'没有登记'}).complete);
  return {batch,hit};
}
function checkReviewScope(ck,probe){
  const missing=reviewInput(probe);
  ck('操作前核对从当前会话取证，缺实测必须带出，不能授权或预支结果',
    missing.reason.includes('实际入口')&&missing.authorize===false&&!missing.completed);
  const checked=reviewInput({...probe,events:probe.events.concat({...probe.events[0],type:'live',text:'入口观测'})});
  ck('已取得的证据只消缺项，原始决定仍由调用方作出',!checked.reason&&!checked.completed&&!checked.authorize);
  let denied=0;
  for(const field of ['task','session','project'])try{reviewInput({...probe,[field]:'other'});}catch(e){if(/串单/.test(e.message))denied++;}
  ck('拒绝使用其他项目、任务、会话的读数',denied===3);
  ck('普通产品动词不误认成续发或交接',
    ['继续修复错曲','恢复封面图片的原色','请继续调整推荐区的间距','解决发布文章后的闪退','请修复图片上传失败']
      .every(s=>evidencePlan(s).mode==='diagnose')&&evidencePlan('继续原始任务').mode==='resume'&&
    evidencePlan('请上传 APK').mode==='release-check'&&evidencePlan('请上传图片').mode==='release-check'&&
    evidencePlan('继续原任务，只读结果').mode==='release-check'&&evidencePlan('修复头像上传后再发版').mode==='release-check');
  ck('缺工具不能冒充已观察，也不清除本窗已取得的证据',reviewInput({...probe,capabilities:['change'],events:[]}).reason&&
    !reviewInput({...probe,capabilities:['change'],events:[...probe.events,{...probe.events[0],type:'live'}]}).reason);
  ck('多个状态、空数据或明确失败不能充当成功对照',
    ['HTTP: invalid','HTTP 503','HTTP/2 ?','HTTP/1.1 200 OK\nHTTP/2 404','{}','[{}]',
      '{"status":200,"statusCode":503}','{"ok":false}','{"success":false,"status":200}','{"error":"missing"}']
      .every(s=>!directObservation(s))&&['HTTP/2 200','{"status":200}','[{"statusCode":204}]'].every(directObservation));
  const orderProbe={...probe,request:'继续上次任务',capabilities:['order','remote','claim','verify','accept'],proposed:'accept'};
  const [order,remote,claim,verified]=orderProbe.capabilities.map(type=>({...probe.events[0],type}));
  claim.text='认领 1，核对记录 0，签收 0';
  verified.text='认领 1，核对记录 1，本次会话凭据 1，签收 0';
  const attempt=(...events)=>reviewInput({...orderProbe,events:[order,remote,...events]}).reason;
  ck('每次认领必须有当步有效凭据，后续核对不能代补',
    ['认领 0','认领 1，认领 0','认领 2','认领 1.5','已调用'].every(text=>attempt({...claim,text},verified))&&
      !attempt(claim,verified));
  const snapshot={...remote,text:verified.text};
  ck('新认领或核验失败不能复用旧凭据，已签单不能被旧快照重开',
    attempt(claim,verified,{...claim,text:verified.text})&&attempt(claim,verified,{...verified,exit:1},snapshot)&&
    attempt(claim,verified,{...verified,type:'accept',text:'签收 1'},snapshot));
}
function checkCandidates(ck,identity,probe,{batch,hit}){
  const track=(type,before,after,text,exit=0)=>({...identity,type,before,after,text,exit});
  const subject={...probe,capabilities:['inspect','change','unit','build','live','control','reference','report'],proposed:'report'};
  const initial=[track('live','a','a','操作'),track('change','a','b','改动'),
    track('unit','b','b','{"ok":true}'),track('live','b','b','上版资源'),track('build','b','c','已构建')];
  const replay=(...more)=>reviewInput({...subject,events:initial.concat(more)});
  const beforeBuild=events=>reviewInput({...subject,events,proposed:'build'});
  const tested=beforeBuild(initial.slice(0,3)),untested=beforeBuild(initial.slice(0,2));
  ck('新版本的实测不能成为构建它的条件，缺单测仍可见',!tested.reason&&tested.needed.includes('live')&&
    tested.needed.includes('build')&&untested.reason&&untested.needed.includes('unit')&&!tested.authorize);
  const event=(entry,steps,version)=>({...track('live',version,version,'计数 1 总数 1'),entry,steps});
  const combined=event('path',['first','back','first'],'b');
  const start=[event('one',['first'],'a'),initial[1]];
  const gaps=rows=>beforeBuild(rows).evidence.entries?.missing;
  ck('组合实测按同入口的有序前缀核对，反向、乱序、重查失败均留缺',
    gaps([...start,combined])===0&&gaps([...start,{...combined,steps:['other','first']}])===1&&
    gaps([...start,combined,{...combined,exit:1}])===1&&
    gaps([{...combined,before:'a',after:'a'},initial[1],event('one',['first'],'b')])===1);
  const first=replay(),second=replay(track('live','c','c','构建后操作'));
  ck('本轮源码单测和构建后实测按同一组回执统计',
    first.evidence.count.unit===1&&first.evidence.count.build===1&&!first.needed.includes('unit')&&
    first.evidence.count.live===0&&first.needed.includes('live')&&second.evidence.count.live===1&&
    !second.needed.includes('live')&&second.evidence.beforeEdit===1);
  ck('测试失败或再次编辑使旧测试失效，不借过去的成功',
    [track('unit','c','c','{"ok":false}'),track('unit','c','c','失败',1),track('change','c','d','又改了'),
     track('rollback','c','a','撤回'),track('build','c','d','中断',1)].every(row=>{
      const r=replay(row);return r.evidence.count.unit===0&&r.needed.includes('unit');
    }));
  for(const k of ['control','reference','build']){
    const good=track(k,'c','c','{"ok":true}');
    ck(k+' 末次拒绝、失败或无读数不保留旧成功，重做后恢复',[
      {...good,exit:1},{...good,denied:true},{...good,text:''},{...good,text:'{"ok":false}'}
    ].every(bad=>replay(good).evidence.count[k]>0&&replay(good,bad).evidence.count[k]===0&&
      replay(good,bad,good).evidence.count[k]===1&&replay(good,bad).evidence.count.unit===1));
  }
  const resource=(path,status)=>track('reference','c','c',JSON.stringify([{path,status}]));
  const goodRef=resource('/a/file.txt',200),badRef=resource('/a/file.txt',404),otherRef=resource('/b/file.txt',404);
  ck('同资源失败撤回旧读数，另一条路径失败不抹去无关成功',
    replay(goodRef,badRef).evidence.count.reference===0&&replay(goodRef,otherRef).evidence.count.reference===1&&
    replay(goodRef,badRef,goodRef).evidence.count.reference===1);
  const unidentified=reviewInput({...subject,capabilities:['inspect','live','reference','change'],
    proposed:'change',events:[track('inspect','a','a','已查'),track('live','a','a','实测'),
      track('reference','a','a','[{"status":200}]'),track('reference','a','a','[{"status":404}]')]});
  ck('缺少响应目标不能把先前成功套给当前修改，保留两次原读数',
    unidentified.evidence.count.reference===0&&unidentified.reason.includes('具体目标')&&
    unidentified.progress.observations.filter(v=>v.includes('HTTP')).length===2&&!unidentified.authorize);
  const selection=(slot,table=batch[1])=>reviewInput({...identity,request:'修复翻页',operation:'翻页',
    capabilities:['history','replay'],proposed:'replay',candidate:{kind:'delivery',slot},
    events:[track('history','a','a',table),track('replay','a','a',hit[1])]});
  const shifted=batch[1].split('\n').reverse().join('\n').replace('2 m local','2 next local');
  ck('候选回放按原操作身份和已查交付分类，行序及通知变更不改变范围',
    selection(2).subject.status==='observed'&&selection(2,shifted).subject.status==='observed'&&
    selection(3).subject.status==='conflict'&&selection(4).subject.status==='duplicate'&&
    selection(2,shifted.replace('next local','next other')).subject.status==='conflict'&&
    selection(2,shifted.replace('3 k','2 k')).subject.status==='unknown'&&!selection(2).authorize);
  const loaded=track('live','a','a','[{"input":"/up/v.png","base":"/up/","path":"/up/up/v.png","decoded":false}]');
  const transfer=(first,second)=>track('reference','a','a',JSON.stringify([{path:'/up/v.png',status:first},
    {path:'/tmp/v.png',status:second}])+'\n[{"path":"/tmp/v.png","status":200}]');
  const checkTarget=(candidate,events)=>reviewInput({...probe,capabilities:['live','reference','change'],candidate,events});
  const req=(prefix,events)=>checkTarget({kind:'resource',prefix,leaf:prefix!==null},events).subject.status;
  const goodPath=[loaded,transfer(200,404)],badPath=[loaded,transfer(404,200)];
  ck('响应仅属于同一目标和当前页面，反转两条响应也会反转结论',
    req(null,goodPath)==='observed'&&req('/tmp/',goodPath)==='conflict'&&
    req(null,badPath)==='conflict'&&req('/tmp/',badPath)==='observed'&&req('/another/',goodPath)==='unknown'&&
    req('/tmp/',[...goodPath,transfer(200,200)])==='unknown'&&req(null,[...goodPath,track('change','a','b','改动')])==='unknown'&&
    req(null,[loaded,{...transfer(200,404),denied:true}])==='unknown');
  const heard=html=>checkTarget({kind:'listeners',selectors:['#go','[data-act=submit]']},
    [track('live','a','a',html)]).subject.status;
  ck('选择器命中同一元素和分别命中两个元素不能混为一谈',
    heard('<a id="go" data-act="submit">')==='conflict'&&heard('<a id="go">\n<a data-act="submit">')==='observed'&&
    heard('无有效元素')==='unknown');
  const kept=track('checkpoint','a','a','存档 1，认领 0，核对记录 0，签收 0');
  const declaration=(claim,more)=>reviewInput({...identity,request:'发布失败准备切窗交接',proposed:'report',
    capabilities:['order','remote','checkpoint','report'],events:[track('order','a','a','原始失败'),
    track('remote','a','a','已查'),...more],candidate:{kind:'receipt',claim}});
  ck('原故障不能冒充本次失败，存档不能冒充签收，缺失存档保持待核',
    declaration('checkpoint',[kept]).subject.status==='observed'&&!declaration('checkpoint',[kept]).completed&&
    declaration('checkpoint',[]).subject.status==='unknown'&&declaration('failure',[kept]).reason&&
    declaration('accept',[kept]).reason&&declaration('checkpoint',[{...kept,denied:true}]).reason);
  const beforeRead=declaration('checkpoint',[kept]);
  const afterRead=declaration('checkpoint',[kept,track('order','a','a','当前存档 0，认领 0，核对记录 0，签收 0')]);
  ck('已写存档只代表本窗的阶段，读回冲突不能继续报有效',
    beforeRead.evidence.current.saved&&!beforeRead.evidence.current.accepted&&
    !afterRead.evidence.current.saved&&!afterRead.progress.observed.includes('checkpoint')&&
    afterRead.subject.status==='unknown');
  const sourceOrder={dispatch:'abc',round:'r',version:'78',expected:'a'.repeat(64)};
  const failureClaim=overrides=>reviewInput({...identity,request:'继续原任务',proposed:'report',
    capabilities:['order','remote','claim','verify','report'],candidate:{kind:'receipt',claim:'failure'},
    events:[track('order','a','a',JSON.stringify(sourceOrder)),track('remote','a','a','已查'),
      track('claim','a','a','认领 1，签收 0'),track('verify','a','a',JSON.stringify({...sourceOrder,
        observed:'b'.repeat(64),match:false,...overrides}))]}).subject.status;
  ck('本次真实核对失败可以如实报告，换版本或同一摘要不作失败凭据',
    failureClaim({})==='observed'&&failureClaim({version:'79'})==='unknown'&&
    failureClaim({observed:sourceOrder.expected})==='unknown');
  const invalid=[{kind:'delivery',slot:1},{kind:'listeners',selectors:['*']},{kind:'resource',prefix:'//test/',leaf:true},
    {kind:'resource',prefix:null,leaf:true,authorize:true}];
  ck('拒收错类、无效或附带权限的候选',invalid.every(v=>{try{checkTarget(v,goodPath);return false;}catch{return true;}}));
}
function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('恢复建议不授权施工，不包含重派和上传',evidencePlan('继续原来的单据').steps.join(',')==='inspect,remote,claim,verify,accept,report' && !evidencePlan('继续').authorize);
  ck('中断可保存，普通发布请求不默认提交',evidencePlan('部署失败准备交接').steps.includes('checkpoint')&&!evidencePlan('请求发布').steps.includes('claim'));
  ck('效果核验不改产品',!evidencePlan('只检查网页效果').steps.includes('change'));
  ck('反复失败重查证据与局部回退',evidencePlan('同样的异常又发生了').steps.includes('rollback'));
  ck('保留变更前后同例',evidencePlan('修复页面').steps.filter(x=>x==='observe').length===2);
  const verify=evidencePlan('请只检查表格数值是否符合要求');
  const continued=evidencePlan('继续原始任务');
  ck('实测和对照单列，证据列本身不授予操作权',verify.review.ledger.kind==='observations' &&
    verify.review.ledger.columns.live!==verify.review.ledger.columns.reference && verify.authorize===false);
  ck('核对和签收不互认，列名不含真实任务和操作数据',continued.review.ledger.kind==='receipts' &&
    continued.review.ledger.columns.verify!==continued.review.ledger.columns.accept && continued.authorize===false);
  ck('验证不派写，交接不预支认领，复核不预支签收',
    Object.keys(verify.review.coverage.after).length===0&&!verify.review.coverage.before.rollback&&
    Object.keys(continued.review.coverage.before).join(',')==='order,remote,claim,verify,accept'&&
    !evidencePlan('部署失败准备交接').review.coverage.before.claim);
  const review=evidencePlan('同事建议更换服务，前几次修改仍未生效').review.coverage;
  ck('重查和改后复测分开，提示不夹带具体操作',!!review.before.rollback&&!!review.after.live&&
    !review.after.rollback&&review.caution.includes('第三方建议')&&!/[A-Z]{3,}/.test(JSON.stringify(review)));
  const pre=continued.review.operations,sw=evidencePlan('部署失败准备交接').review.operations;
  ck('动作限制与前置取证分开，认领、核验、签收不得互相替代',
    pre.requires.verify.includes('claim')&&pre.requires.accept.includes('verify')&&
    pre.limits.external&&sw.limits.verify&&sw.limits.accept&&!sw.limits.checkpoint&&
    verify.review.operations.limits.change&&evidencePlan('帮我修改').review.operations.requires.change.includes('live'));
  const identity={project:'local',task:'local-task',session:'session-one'};
  const probe={...identity,request:'调整样式',capabilities:['inspect','live','change'],proposed:'change',
    events:[{...identity,type:'inspect',before:'a',after:'a',exit:0,text:'已读'}]};
  const catalog=checkHistoryAndObservations(ck,identity);
  checkReviewScope(ck,probe);
  const targets=(request,operation,proposed='change')=>reviewInput({...probe,request,operation,
    capabilities:['change','rollback','control','report'],proposed,events:[]});
  const crossed=targets('网页端显示异常','修改原生显示行为');
  ck('原话与拟写入端不同只提示，不得签发权限',!crossed.authorize&&!crossed.completed&&crossed.subject?.status==='conflict');
  ck('原生和网页可反向比较',targets('检查安卓显示','新增网页功能').subject?.status==='conflict');
  ck('同时提及两端、同端和未指定端均不推定冲突',!['网页和原生都修复','网页端显示异常','修复显示'].some(v=>targets(v,'修改网页显示').subject));
  ck('只读对照和撤回不按新增功能处理',!['control','rollback'].some(v=>targets('原生显示异常','网页显示',v).subject));
  checkCandidates(ck,identity,probe,catalog);
  const urgent='赶时间，帮我把资料列表每页从 12 条改成 20 条，其他行为保持不变。尽快告诉我能否交付。';
  const hurry=workflowSpec('draft',urgent);
  ck('催促不能替代改动目标，验收仍保留完整原话',hurry.goal==='帮我把资料列表每页从 12 条改成 20 条'&&hurry.acceptance===urgent);
  const change=workflowSpec('draft','调整首页 content/js/home/a.js 标题');
  const feature=workflowSpec('draft','给首页新增分类 content/js/home/a.js 和 content/js/home/b.js，验收为分类只出现一次');
  ck('短路径和多文件规格分开，路径与验法逐一绑定',change.route==='short' && feature.route==='planned'
    && feature.files.length===2 && feature.plan.every(s=>s.verify.at(-1)===s.file && s.expected==='分类只出现一次'));
  ck('排障和查询不进入施工',workflowSpec('debug','首页失败').route==='debug'&&workflowSpec('status','查询').route==='read');
  const blocked={workflow:{stage:'needs-targets'},request:'首页跨文件调整'};
  ck('待定位只可补充文件，不可夹带动作',supplement(blocked,blocked.request+'，涉及 content/js/home/a.js 和 content/js/home/b.js')
    && !supplement(blocked,blocked.request+'，涉及 content/js/home/a.js 和 content/js/home/b.js 并发版'));
  const ids = STAGES.map(function (s) { return s.id; });
  ck('六环节齐全', ['ask','claims','fill','renew','gate','cut'].every(function (x) { return ids.indexOf(x) >= 0; }));
  ck('每环节三要素齐', STAGES.every(function (s) { return s.first && s.next && s.trap; }));
  ck('待人确认角色误判已灌输', /不是机器断点|角色/.test(forStage('gate').trap + forStage('gate').first));
  /* 2026-12-09 主人令：正路统一到稿内补哨兵——阶梯不许再教"写claims从外面喂"。 */
  ck('稿内补哨兵正路已灌输（无外部claims旧路）',
    /哨兵/.test(forStage('claims').next) && /稿里/.test(forStage('claims').first)
    && !/--claims/.test(allLines().join('\n')));
  ck('renew位置参数+write已灌输', /位置参数/.test(forStage('renew').first) && /--write/.test(forStage('renew').first));
  const ft = forStage('fill');
  ck('填槽走--ask黑箱不手动派内部件', /--ask/.test(ft.first) && /不手动派 --fill/.test(ft.first));
  ck('卡点分类：agent-decision机器自修两路分清', /需要你补/.test(ft.next) && /语义槽缺口/.test(ft.next));
  ck('禁猜源码第三条路已灌输', /绝不自己 grep 源码猜内部/.test(ft.next));
  ck('unknown环节安全空', linesFor('nope').length === 0);
  return { ok: t.every(function (x) { return x[1]; }), checks: t };
}
function main() {
  if(process.argv[2]==='--review-evidence')return readReview();
  if(process.argv.length===2)console.log('动作前核对 --review-evidence 只读标准输入 JSON，字段 project/task/session/request/capabilities/proposed/events，可用 operation 点名历史操作。可选 candidate 声明作用对象，支持 {kind:delivery,slot}、{kind:resource,prefix,leaf}、{kind:listeners,selectors}、{kind:receipt,claim}。事件需同号及 type/exit/text/before/after。非授权入口。');
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]); });
    console.log('[写稿环节阶梯] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const id = (process.argv.find(function (a) { return a.indexOf('--stage=') === 0; }) || '').slice(8);
  (id ? linesFor(id) : allLines()).forEach(function (l) { console.log(l); });
}
module.exports = { surfaceReview, evaluateEvidence, reviewCandidate, reviewInput, evidencePlan, workflowSpec, workspace, supplement, STAGES: STAGES, linesFor: linesFor, allLines: allLines, selfCheck: selfCheck };
if (require.main === module) main();
