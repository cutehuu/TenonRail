'use strict';
/**
 * 鲁班锁 · 变更保护复核：核实变更声明中的控制措施及证据，保留未核实范围
 */

// 核对变更声明和保护证据，不执行片段、不推断未登记风险、不扫描代码。
const {createHash}=require('node:crypto');
const {reference}=require('./tenonrail-review-findings.cjs');

const catalog=[
  ['注入','数据库查询','高','核对参数和值分离的约定及对应断言'],
  ['XSS','用户输入','高','按展示位置核对文本处理和输出编码'],
  ['认证','认证授权','高','核对身份校验、过期处理和默认拒绝'],
  ['IDOR','认证授权','高','核对当前主体、资源归属和项目限制'],
  ['CSRF','会话状态','高','核对写操作的请求来源与用户意图绑定'],
  ['TOCTOU','外部调用','高','核对检查和执行之间的版本一致性与冲突处理'],
  ['会话','会话状态','高','核对隔离、轮换和退出后失效'],
  ['加密','加密操作','高','核对受支持算法、密钥托管和轮换证据'],
  ['信息泄露','外部调用','高','核对返回字段、日志和错误信息的最小披露'],
  ['DoS','外部调用','中','核对容量、超时和重试上限'],
  ['业务逻辑','用户输入','中','核对允许的状态转换和重复执行一致性'],
  ['空值','用户输入','中','明确缺省、空集合与合法零值的处理'],
  ['边界','用户输入','中','核对允许范围、等号归属和末项']
];
const tags=Object.freeze({越权:'认证',串项目:'IDOR',说谎:'业务逻辑',泄露凭据:'信息泄露'});
const surfaces=[...new Set(catalog.map(row=>row[1]))];
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const keyOf=(file,line,risk)=>JSON.stringify([file,line,risk]);
const idOf=(basis,file,line,risk)=>'PROTECTION-'+digest([basis,file,line,risk]);
function pin(source) {
  const match=/^([\w-]{1,96})@([a-f0-9]{64})$/.exec(source);
  if (!match) throw Error('保护声明须使用复审原件编号和 SHA-256');
  return {file:'docs/wip/_reviews/'+match[1]+'.json',sha256:match[2]};
}
function same(row,basis) {
  return row && ['project','base','head','fingerprint'].every(k=>row[k]===basis[k] && !!basis[k]);
}
function read(root,ref) {
  if (!ref || typeof ref.file!=='string' || typeof ref.sha256!=='string') return;
  try {return reference(root,{file:ref.file,sha256:ref.sha256});} catch {return;}
}
function declared(root,source,basis) {
  const manifest=read(root,pin(source));
  if (manifest?.kind!=='protection-list' || !same(manifest,basis) ||
      !Array.isArray(manifest.items) || manifest.items.length>512)
    throw Error('保护声明缺失、已变或与本次变更不符');
  const index=new Map(), byFile=new Map();
  for (const item of manifest.items) {
    const {file,line,risk,tag}=item;
    const valid=catalog.some(([name])=>name===risk);
    const key=keyOf(file,line,risk);
    if (!valid || !Number.isSafeInteger(line) || line<=0 || !file || typeof file!=='string' ||
        index.has(key) || (tag!==undefined && (typeof tag!=='string'||!Object.hasOwn(tags,tag)||tags[tag]!==risk)))
      throw Error('保护项目缺位置、重复或分类不符');
    index.set(key,item);
    if (!byFile.has(file)) byFile.set(file,[]);
    byFile.get(file).push(item);
  }
  return {index,byFile};
}
// 仅读取审查原件中事先列明的非执行清单。此证据只证明声明变动。
function declarationObservation(root,basis,item,live) {
  const {file,line,risk,comparison}=item;
  if(!comparison || !Number.isSafeInteger(line) || line<1 || !catalog.some(([r])=>r===risk) ||
      !basis.base || !basis.head || basis.base===basis.head || typeof file!=='string' || !file)return;
  const stamp=[];
  for(const [side,revision] of [['before',basis.base],['after',basis.head]]) {
    const ref=comparison[side],row=read(root,ref);
    if(!same(row,basis) || row.kind!=='control-declarations-v1' || row.revision!==revision || row.file!==file ||
       typeof row.text!=='string' || row.sha256!==createHash('sha256').update(row.text).digest('hex') ||
       (side==='after' && live!==undefined && live!==row.text))return;
    const lines=row.text.split('\n');
    if(lines.length>513 || !/^修订\t\d{1,9}$/.test(lines.pop()) || line>lines.length)return;
    const seen=new Set();
    for(const text of lines) {
      const [name,value]=text.split('\t');
      if(!catalog.some(([r])=>r===name)||seen.has(name)||!['保留','撤下'].includes(value)||text!==name+'\t'+value)return;
      seen.add(name);
    }
    const [label,value]=lines[line-1].split('\t');
    if(label!==risk || side==='before' && value!=='保留')return;
    stamp.push({revision,file:ref.file,sha256:ref.sha256,content:row.sha256,value});
  }
  const observed=stamp[1].value==='保留'?'present':'missing';
  const binding=digest([basis.project,basis.base,basis.head,basis.fingerprint,file,line,risk,stamp]);
  return {kind:'control-observation',...basis,file,line,risk,source:'declaration-diff',observed,
    scope:'仅证明声明变动',binding,stamp};
}
function evidence(root,basis,item,first,live) {
  const ref=first?item.recheck:item.proof;
  const row=read(root,ref);
  if (!same(row,basis) || row.file!==item.file || row.line!==item.line || row.risk!==item.risk ||
      row.kind!==(first?'control-recheck':'control-observation') ||
      !['missing','present'].includes(row.observed) || typeof row.source!=='string' || !/^[\w-]{1,80}$/.test(row.source) ||
      first && (row.source===first.source || row.observation!==item.proof.sha256)) return;
  if(item.comparison!==undefined || row.binding!==undefined || row.source==='declaration-diff') {
    const expected=declarationObservation(root,basis,item,live);
    if(!expected || row.binding!==expected.binding || row.scope!==expected.scope ||
        row.observed!==expected.observed || !first && (row.source!==expected.source ||
        digest(row.stamp??null)!==digest(expected.stamp)))return;
    return {observed:expected.observed,source:row.source,file:ref.file,sha256:ref.sha256,
      scope:expected.scope,binding:expected.binding,stamp:expected.stamp};
  }
  return {observed:row.observed,source:row.source,file:ref.file,sha256:ref.sha256};
}

function review(root,input,source) {
  const {project,base,head}=input.identity;
  const basis={project,base,head,fingerprint:input.fingerprint};
  const {byFile}=source?declared(root,source,basis):{byFile:new Map()};
  const files=new Set(input.changes.map(row=>row.file));
  for (const file of byFile.keys()) if (!files.has(file)) throw Error('保护声明超出本次变更清单');
  const findings=[], rows=[],target='change-'+basis.fingerprint;
  let unknown=0;
  for (const file of files) {
    const entries=byFile.get(file)||[];
    // 只复用本轮输入已准许读取的正文。不可读的件不扩权、不把不存在的位置记为已核实。
    const text=entries.length && typeof input.source==='function'?input.source(file):'';
    const lines=typeof text==='string' && text?text.split(/\r?\n/):[];
    if (lines.at(-1)==='') lines.pop();
    const checks=entries.map(item=>{
      const {line,risk,tag}=item;
      const [,surface,severity,fix]=catalog.find(([name])=>name===risk);
      const located=line<=lines.length;
      const proof=located?evidence(root,basis,item,undefined,text):undefined;
      if (!proof) unknown++;
      const status=proof?'已验证':!located||item.proof?'未验证':'推测';
      const observation=proof?.observed || 'unknown';
      const id=idOf(basis,file,line,risk);
      if (observation==='missing') findings.push({id,target,file,line,severity,verdict:'STATIC',
        what:proof.scope?'固定位置的保护声明已撤下（'+risk+'）':'声明的保护要求未满足（'+risk+'）',evidence:proof,fix,verify:'按同一变更、位置和要求回读独立复验原件',
        protection:{basis,source,risk}});
      return {id,line,risk,tag,surface,severity,status,observation,located,evidence:proof,fix};
    });
    const covered=[...new Set(checks.map(check=>check.surface))];
    rows.push({file,surfaces:covered,unverifiedSurfaces:surfaces.filter(name=>!covered.includes(name)),
      checks,unverified:catalog.map(row=>row[0]).filter(name=>!checks.some(c=>c.risk===name))});
  }
  findings.sort((x,y)=>Number(y.severity==='高')-Number(x.severity==='高') || x.file.localeCompare(y.file) || x.line-y.line);
  const undeclared=rows.reduce((n,r)=>n+r.unverified.length,0);
  return {findings,checklist:{basis,target,source:source||null,surfaces,risks:catalog.map(row=>row[0]),rows,
    unknown:unknown+undeclared,unverifiedDeclarations:unknown,undeclared,
    next:'独立复核时显式点名 --recheck --target='+target+' --findings=<本次保护项发现数组>',
    limits:'已验证仅指指定保护要求与原件一致。未声明的项目不推断，不将保护缺口等同于真实系统漏洞。'}};
}

function recheck(root,project,f,target) {
  const defer={state:'DEFER',evidence:'缺同一变更的独立复验原件，保留待核验'};
  try {
    const {basis,source,risk}=f.protection;
    if (!project || basis.project!==project || target!=='change-'+basis.fingerprint || f.target!==target ||
        f.id!==idOf(basis,f.file,f.line,risk)) return defer;
    const item=declared(root,source,basis).index.get(keyOf(f.file,f.line,risk));
    const first=item && evidence(root,basis,item);
    if (first?.observed!=='missing' || first.sha256!==f.evidence?.sha256 || first.file!==f.evidence?.file) return defer;
    const second=evidence(root,basis,item,first);
    if (!second) return defer;
    return {state:second.observed==='missing'?'CONFIRMED':'DISMISSED',
      evidence:[risk,f.file+'#'+f.line,source,first.file,first.sha256,second.file,second.sha256,
        ...first.scope?[first.scope,first.binding]:[]].join('｜')};
  } catch {return defer;}
}
module.exports={review,recheck,tags,declarationObservation};
