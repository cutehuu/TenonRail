'use strict';
/** 零件直调登记。核实库内直接调用、源码依赖和自检方式，向零件册与手册提供同一份记录。
 * @partWhen 登记或复查声明直调关系的库文件时，读取源文件并核对接线
 * @partCaller scripts/lib/tenonrail-part-registry.cjs#describe
 * @partCaller scripts/lib/tenonrail-part-registry.cjs#declared
 * @partCaller scripts/lib/tenonrail-part-registry.cjs#rows
 * @partCaller scripts/lib/tenonrail-part-registry.cjs#refresh
 * @partCaller scripts/tenonrail-wiring.cjs#audit
 */
const fs=require('node:fs');
const path=require('node:path');
const {isBuiltin}=require('node:module');

function declared(src) {
  return /^\s*\*\s+@part(?:Caller|When)\b/m.test(src.slice(0,2048));
}

function source(root,file) {
  if(!/^(?:scripts\/(?:[\w.-]+\/)*|regression\/lib\/)[\w-]+\.cjs$/.test(file)||file.includes('..'))throw Error('零件路径不符 '+file);
  const abs=path.resolve(root,file);
  if(!fs.existsSync(abs)||!fs.lstatSync(abs).isFile()||
    path.relative(fs.realpathSync.native(root),fs.realpathSync.native(abs))!==path.normalize(file))
    throw Error('文件缺失或路径不符 '+file);
  return fs.readFileSync(abs,'utf8');
}

// 仅支持字面量 require 和直接方法调用。跳过注释和字符串中的样本，不执行被登记的代码。
function imports(file,src,onCall) {
  const tokens=/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|(?:^|[(:,=?;!]\s*)\/(?![*/])(?:\\.|[^/\\\r\n\[]|\[(?:\\.|[^\]\\\r\n])*\])+\/[gimsuy]*|'(?:\\[\s\S]|[^'\\\r\n])*'|"(?:\\[\s\S]|[^"\\\r\n])*"|`(?:\\[\s\S]|[^`\\])*`|(?:\.\.\.|(?<![.\w$]))require\s*\(\s*(['"])([^'"\\\s]+)\1\s*\)(?:\s*\.\s*(\w+)\s*\()?/g;
  const found=[];
  for(const match of src.matchAll(tokens)){
    const [, ,spec,method]=match;
    if(!spec)continue;
    const rel=spec.startsWith('.')?path.posix.join(path.posix.dirname(file),spec):spec;
    found.push({rel,method});
    if(method && onCall)onCall(rel,method,match);
  }
  return found;
}

// 复用零件册回归原有的断线范围。不要求其他零件每个方法只有一处调用。
function connectedParts(all,analysis) {
  if(!analysis)return new Set();
  const declared=new Map(all.filter(p=>p.activation).map(p=>[p.entry,p]));
  const connected=new Set([analysis]);
  for(const part of connected){
    for(const entry of [...part.deps,...part.callers.map(edge=>edge.split('#')[0])]){
      if(declared.has(entry))connected.add(declared.get(entry));
    }
  }
  return connected;
}

function disconnect(owner,target,method,original) {
  let altered=original,call='';
  imports(owner,original,(rel,name,match)=>{
    if(call || rel!==target || name!==method)return;
    call=match[0].replace(/[\r\n]/g,' ');
    const at=match.index+match[0].lastIndexOf(method);
    altered=original.slice(0,at)+'missing'+original.slice(at+method.length);
  });
  return {call,altered};
}

function linkPlan(root,owner) {
  if(!owner.startsWith('scripts/'))return [];
  const book=path.join(root,'regression/manifests/arch-parts.json');
  if(!fs.existsSync(book))return [];
  const {parts}=JSON.parse(fs.readFileSync(book,'utf8'));
  if(!Array.isArray(parts))throw Error('零件册缺 parts');
  const group=connectedParts(parts,parts.find(p=>p.id==='change-analysis' && p.activation));
  return parts.filter(p=>p.activation).flatMap(p=>p.callers.filter(edge=>edge.startsWith(owner+'#'))
    .map(edge=>({target:p.entry,method:edge.split('#')[1],interrupt:group.has(p)})));
}

function linkState(owner,src,{target,method,interrupt}) {
  const present=text=>imports(owner,text).some(item=>item.rel===target && item.method===method);
  if(!present(src))return 'missing';
  if(!interrupt)return 'connected';
  const {altered,call}=disconnect(owner,target,method,src);
  return altered!==src && !present(altered+'\n// '+call)?'checked':'masked';
}

function describe(root,file,src,load=f=>source(root,f)) {
  const header=src.slice(0,2048).match(/\/\*\*([\s\S]*?)\*\//)?.[1]||'';
  const tags=key=>[...header.matchAll(new RegExp('^\\s*\\*\\s+@part'+key+'\\s+([^\\r\\n]+)','gm'))].map(m=>m[1].trim());
  const when=tags('When'),callers=tags('Caller');
  if(when.length!==1||/[|`]/.test(when[0])||!callers.length||new Set(callers).size!==callers.length)
    throw Error('直调登记缺少唯一场景或明确调用方 '+file);
  const exports=src.match(/^\s*module\.exports\s*=\s*\{([^}]+)\}/m)?.[1].split(',').map(s=>s.trim())||[];
  if(!exports.includes('selfCheck')||!/\bprocess\.argv\.includes\(['"]--self-check['"]\)/.test(src))throw Error('缺零件自检 '+file);
  for(const edge of callers){
    const [,owner,method]=edge.match(/^([^#]+)#(\w+)$/)||[];
    if(!owner?.startsWith('scripts/')||owner===file||!exports.includes(method)||
      !imports(owner,load(owner)).some(x=>x.rel===file&&x.method===method))
      throw Error('直接调用断开 '+edge+' → '+file);
  }
  // 旧登记沿用原字段。新声明须同时给出交换物和可直接调用的读写方法。
  const faces={};
  if(['IR','Read','Write'].some(k=>tags(k).length)){
    const [ir]=tags('IR'),[readFace]=tags('Read'),[writeFace]=tags('Write');
    const query=ir?.startsWith('无（查询型：');
    if(tags('IR').length!==1 || tags('Read').length!==1 || tags('Write').length!==(query?0:1))
      throw Error('交换物与读写边界不完整 '+file);
    for(const face of [readFace,writeFace].filter(Boolean)){
      const method=face.split(/\s/)[0];
      if(!exports.includes(method)||method==='selfCheck')throw Error('读写入口未导出 '+file+'#'+method);
    }
    if(!query && readFace.split(/\s/)[0]===writeFace.split(/\s/)[0] && (readFace===writeFace ||
        ![readFace,writeFace].every(x=>x.includes(' '))))throw Error('同一入口须区分读写条件 '+file);
    Object.assign(faces,{ir,readFace},writeFace?{writeFace}:{});
  }
  const deps=[],builtins=[];
  for(const rel of new Set(imports(file,src).map(x=>x.rel))){
    if(isBuiltin(rel))builtins.push(rel);
    else {load(rel);deps.push(rel);}
  }
  // triggers 会派生可执行路由。库内调用只供查询，call 仍归事件调度。
  return {...faces,activation:when[0],callers,deps:deps.sort(),builtins:builtins.sort(),
    selfCheck:'node '+file+' --self-check',triggers:''};
}

function rows(part) {
  const code=s=>'`'+s+'`';
  const brief=part.provides.split('（入口见 ')[0].replace(/\|/g,'／');
  const label=code(part.id)+' | '+part.machine+' | ';
  const deps=[...part.deps,...part.builtins].map(code).join('、')||'无';
  const detail=[brief,part.activation,'调用方 '+part.callers.map(code).join('、'),'依赖 '+deps,'自检 '+code(part.selfCheck)];
  return ['| '+part.name+' '+label+code(part.entry)+' | — | ✅ | '+detail.join('<br>')+' |',
    '| '+label+brief+' |'];
}

function refresh(doc,part) {
  const lines=doc.split('\n'),record=rows(part);
  const slots=[[],[]],id='`'+part.id+'`';
  lines.forEach((line,i)=>{
    const cell=line.split('|',2)[1]?.trim();
    if(line.startsWith('| ')&&cell?.endsWith(id))slots[cell===id?1:0].push(i);
  });
  slots.forEach((hits,k)=>{
    if(hits.length!==1)throw Error('手册登记行缺失或重复 '+part.id);
    lines[hits[0]]=record[k]+(lines[hits[0]].endsWith('\r')?'\r':'');
  });
  return lines.join('\n');
}

function audit(root,parts) {
  const failures=[];
  const lib=path.join(root,'scripts/lib');
  const indexed=new Set(parts.map(p=>p.entry));
  if(fs.existsSync(lib))for(const item of fs.readdirSync(lib,{withFileTypes:true})){
    const file='scripts/lib/'+item.name;
    if(!item.isFile()||!/^([\w-]+)\.cjs$/.test(item.name)||indexed.has(file))continue;
    try{
      if(declared(source(root,file)))failures.push({kind:'part-links',where:'arch-parts.json',target:file,why:'已声明直调但缺登记'});
    }catch(error){failures.push({kind:'part-links',where:'arch-parts.json',target:file,why:error.message});}
  }
  for(const row of parts){
    const file=row.entry;
    if(!row.activation&&!/^scripts\/lib\/[\w-]+\.cjs$/.test(file))continue;
    try {
      const src=source(root,file);
      if(!row.activation&&!declared(src))continue;
      const fields=describe(root,file,src);
      for(const key of Object.keys(fields))if(JSON.stringify(row[key])!==JSON.stringify(fields[key]))
        throw Error('直调登记与实物不符 '+key);
    }catch(e){failures.push({kind:'part-links',where:row.id,target:file,why:e.message});}
  }
  return failures;
}

function selfCheck(){
  const file='scripts/lib/tenonrail-example.cjs',owner='scripts/tenonrail-owner.cjs';
  const call="require('./lib/tenonrail-example.cjs').run()";
  const src=['/** 示例。',' * @partCaller '+owner+'#run',' * @partWhen 示例调用',' */',
    "require('node:path');","module.exports={run,selfCheck};","if(process.argv.includes('--self-check'))selfCheck();"].join('\n');
  const checks=[];
  for(const [text,expected] of [[call,true],["let x;\n/* 套件 \x60a/b\x60 */\n"+call,true],["let y; // \x60example / "+call+"\n",false],['({...'+call+'})',true],['module.'+call,false],['module?.'+call,false],["const q=/^(['\"])$/;\n"+'"'+call+'"',false],['// '+call,false],['"'+call+'"',false],['/* '+call+' */',false],[call.replace('run','wrong'),false]]){
    let ok=false;
    try{ok=describe('.',file,src,()=>text).builtins[0]==='node:path';}catch{}
    checks.push({name:text,ok:ok===expected});
  }
  const trial={target:file,method:'run',interrupt:true};
  checks.push({name:'断线须可见，注释不能补位，未约定断线的多处调用保留',ok:
    linkState(owner,call,trial)==='checked' && linkState(owner,'// '+call,trial)==='missing' &&
    linkState(owner,call+';'+call,trial)==='masked' &&
    linkState(owner,call+';'+call,{...trial,interrupt:false})==='connected'});
  const inspect=extra=>describe('.',file,src.replace(' * @partWhen',extra+'\n * @partWhen'),()=>call);
  const fields=' * @partIR 原话与步骤\n * @partRead run 只读预演\n * @partWrite run 确认后写稿';
  checks.push({name:'生成读写方法与交换物',ok:inspect(fields).readFace==='run 只读预演'});
  for(const sample of [fields.split('\n').slice(0,2).join('\n'),fields.replace('run 确认','missing 确认'),
      fields.replace('原话与步骤','无（查询型：只读）'),fields+'\n * @partIR 第二份']){
    let rejected=false;try{inspect(sample);}catch{rejected=true;}
    checks.push({name:'不接受错配的读写声明',ok:rejected});
  }
  const spread=imports(file,"const data={...require('./tenonrail-child.cjs').items()};obj.require('./wrong.cjs')");
  checks.push({name:'展开运算符后的直接依赖入册，对象同名方法不入册',
    ok:spread.length===1 && spread[0].rel==='scripts/lib/tenonrail-child.cjs' && spread[0].method==='items'});
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={connectedParts,disconnect,linkPlan,linkState,declared,describe,imports,rows,refresh,audit,selfCheck};
if(require.main===module){
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
