'use strict';
/** 模块调用影响。写稿时分别链接现状与拟改正文，找出会失去导出的调用方，不执行产品代码。
 * @partWhen 单文件局部删改涉及内容目录的 JavaScript 模块时，核对静态链接、字面动态导入与新增循环依赖
 * @partCaller scripts/lib/tenonrail-draft-analyze.cjs#inspectCallers
 */
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const scope='content 下 js/mjs 的本地静态链接和字面动态导入，不推断计算路径、属性用途或运行时行为';

function sources(root){
  const read=require('./tenonrail-draft-anchor-scope.cjs').projectReader(root);
  const files=new Map();
  function visit(dir){
    if(fs.lstatSync(path.join(root,dir)).isSymbolicLink())throw Error('目录链接 '+dir);
    for(const entry of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){
      const file=dir+'/'+entry.name;
      if(entry.isDirectory())visit(file);
      else if(entry.isSymbolicLink())throw Error('目录或文件链接 '+file);
      else if(entry.isFile() && /\.m?js$/i.test(file)){
        const src=read(file).replace(/\r\n/g,'\n');
        if(/\b(?:import|export)\b/.test(src))files.set(file,src);
      }
    }
  }
  visit('content');
  return {files,read};
}

function resolve(from,spec){
  if(!/^(?:\.\.?\/|\/(?!\/))/.test(spec))return null;
  const url=new URL(spec,'https://local.invalid/'+from);
  return url.origin==='https://local.invalid'?decodeURIComponent(url.pathname.slice(1)):null;
}

// import() 不在 moduleRequests 里。只收本地字面路径，源码中同形的字符串、注释和对象方法都不算。
// 已知原模块能解析。换成非法记号后仍能解析，说明命中处不是代码；普通表达式不能替换时也不认领。
function namespaceReads(files,parsed,file){
  const found=[];
  const literal=/\bimport\s*(?:(\()\s*|(?:[\w$]+\s*,\s*)?\*\s+as\s+[\w$]+\s+from\s*)(['"\x60])([^'"\\\x60\r\n]+)\2/g;
  for(const [name,body] of files){
    if(!parsed.has(name))continue;
    for(const hit of body.matchAll(literal)){
      const [,open,,specifier]=hit;
      if(specifier.includes('\x24{') || open && !/^\s*[),]/.test(body.slice(hit.index+hit[0].length)))continue;
      let target;
      try{target=resolve(name,specifier);}catch{continue;}
      if(target!==file)continue;
      const test=word=>{
        try{new vm.SourceTextModule(body.slice(0,hit.index)+word+body.slice(hit.index+6));return true;}
        catch(e){if(e.name!=='SyntaxError')throw e;return false;}
      };
      if(test('@') || open && !test('(void 0)'))continue;
      if(!open && !parsed.get(name).moduleRequests.some(r=>r.specifier===specifier))continue;
      found.push({from:name,to:file,line:body.slice(0,hit.index).split('\n').length,
        kind:open?'dynamic-literal':'namespace',specifier,
        sha256:require('node:crypto').createHash('sha256').update(body).digest('hex')});
    }
  }
  return found;
}

// 本次只改一个文件。因此新环必须经过它新增的出边，再沿原依赖回到它。
function addedCycle(file,before,after,edges,levels){
  const previous=new Set(before.moduleRequests.map(r=>resolve(file,r.specifier)));
  for(const req of after.moduleRequests){
    const target=resolve(file,req.specifier);
    if(!target || previous.has(target) || !Object.hasOwn(levels,target))continue;
    const route=[file,target];
    let at=target;
    while(at!==file){
      const edge=edges.find(e=>e.to===at && levels[e.from]===levels[at]-1);
      if(!edge)throw Error('缺少可复核的循环依赖路径');
      route.push(at=edge.from);
    }
    return route;
  }
}

// 用模块解析器取得边。两次链接各建模块实例，循环依赖在全部登记后统一实例化。
function compare({files,read},file,next,rename){
  const edges=[],unparsed=[];
  function make(name,body){
    return new vm.SourceTextModule(body,{identifier:name});
  }
  const before=new Map();
  for(const [name,body] of files){
    try {before.set(name,make(name,body));}
    catch {
      if(name===file)throw Error('原模块不可解析 '+name);
      unparsed.push(name);
      continue;
    }
    for(const req of before.get(name).moduleRequests){
      const from=resolve(name,req.specifier);
      if(from)edges.push({from,to:name});
    }
  }
  const {order,levels}=require('./tenonrail-impact-spread.cjs').impactSpread({root:file,edges});
  const reads=namespaceReads(files,before,file);
  const callers=[...new Set([...order.slice(1),...reads.map(r=>r.from)])];
  const facts={file,scope,callers,unparsed,namespaceReads:reads};
  function link(candidate,bodyAfter=next){
    const modules=new Map(),wired=new Set();
    function load(name){
      if(!modules.has(name)){
        if(!/^content\/.+\.m?js$/i.test(name)||name.includes('\\')||path.posix.normalize(name)!==name)
          throw Error('超出本地模块范围 '+name);
        const body=files.get(name)??read(name);
        modules.set(name,candidate?(make(name,name===file?bodyAfter:body)):(before.get(name)??make(name,body)));
      }
      return modules.get(name);
    }
    function wire(name){
      if(wired.has(name))return;
      wired.add(name);
      const mod=load(name);
      const deps=mod.moduleRequests.map(({specifier,attributes,phase})=>{
        const target=resolve(name,specifier);
        if(!target||Object.keys(attributes).length||phase!=='evaluation')throw Error('无法核对导入 '+specifier);
        return target;
      });
      mod.linkRequests(deps.map(load));
      deps.forEach(wire);
    }
    order.forEach(wire);
    for(const name of order){
      // 一个根实例化会连同其依赖一起完成，旧环中的成员不能重复实例化。
      if(load(name).status==='linked')continue;
      try {load(name).instantiate();}
      catch(e){
        if(!candidate || e.name!=='SyntaxError')throw e;
        return {...facts,state:'conflict',at:name,reason:name+' 静态导入将失效（'+e.message+'）。保留原接口，或先迁移调用方再删除旧接口'};
      }
    }
    return {...facts,state:'linked',names:Object.getOwnPropertyNames(load(file).namespace)};
  }
  const original=link(false);
  if(rename)return chooseExport(facts,original.names,rename,files,link);
  const cycle=addedCycle(file,before.get(file),make(file,next),edges,levels);
  if(cycle)return {...facts,state:'conflict',at:cycle[1],cycle,
    reason:'新增循环依赖 '+cycle.join(' → ')+'。避免在被调用模块反向导入调用方，优先沿现有参数传入所需值'};
  const candidate=link(true);
  if(candidate.state==='conflict')return candidate;
  const removed=original.names.filter(name=>!candidate.names.includes(name));
  if(removed.length && reads.length){
    const {from,line,kind}=reads[0];
    return {...facts,state:'unknown',at:from,removed,reason:from+':'+line+
      (kind==='dynamic-literal'?' 动态导入':' 命名空间导入')+'可能使用 '+removed.join('、')+
      '，无法证明可以移除。保留原导出或先核实并迁移调用方'};
  }
  if(removed.length && unparsed.length)return {...facts,state:'unknown',reason:'移除导出前仍有无法解析的文件 '+unparsed[0]};
  const added=candidate.names.filter(name=>!original.names.includes(name));
  return {...facts,state:'linked',removed,added};
}

// 只有单一导出改名且明确要求兼容时，才有权保留旧导出。源码字面和否定句不提供授权。
function exportRequest(ask,{file,oldText,newText}){
  let instruction=String(ask||'').trim().replace(/^(?:请)?写稿[：:]\s*/,'');
  for(const prefix of ['产品文件只改 ','只改 ','修改 ']){
    if(instruction.startsWith(prefix+file))instruction=instruction.slice(prefix.length+file.length).replace(/^[。，,；;\s]+/,'');
  }
  const m=/^(?:请)?(?:把|将)(?:导出名|导出函数|导出接口)?\s*\x60([A-Za-z_$][\w$]*)\x60\s*(?:改为|改成|换成|替换为)\s*\x60([A-Za-z_$][\w$]*)\x60[\s，,。；;]+((?:如(?:果)?|若)?(?:有|存在)(?:旧|已有)?调用方(?:就|则|时)?)?(保留旧导出|保留旧接口|兼容已有调用方?|兼容旧调用方?)(?:[。；，,;]\s*(?:必须|务必)?保留原文\s*\x60([^\x60\r\n]+)\x60)?[。.]?$/.exec(instruction);
  if(!m){
    if(/^(?:请)?(?:把|将)导出/.test(instruction) && /保留旧|兼容(?:旧|已有)/.test(instruction))
      throw Error('兼容要求无法绑定到唯一导出改名，不能忽略保护项');
    return null;
  }
  const [,from,to,conditional,,preserve]=m;
  const name=/^(export\s+(?:(?:async\s+)?function\s*\*?|(?:const|let|var|class)\s+)\s*)([A-Za-z_$][\w$]*)(?![\w$])/.exec(oldText);
  if(!oldText.startsWith('export ') || name?.[2]!==from || name[1]+to+oldText.slice(name[0].length)!==newText || from===to || to==='default')
    throw Error('兼容改名需要唯一、已定位的具名导出声明');
  if(preserve && preserve!==oldText)
    throw Error('尚不能确定该保护项对应的导出声明，保留原要求');
  return {from,to,oldText,newText,conditional:!!conditional,preserve};
}

// 对外名称可以直接绑定到同一份实现，不生成第二个函数，也不改动消费者。
function chooseExport(facts,names,rename,files,link){
  const source=files.get(facts.file);
  const {from,to,oldText,conditional}=rename;
  const unknown=reason=>({...facts,state:'unknown',reason});
  if(!names.includes(from)||names.includes(to))return unknown('原导出无法确认或新导出已存在');
  if(facts.unparsed.length)return unknown('存在未解析的调用方，不能决定是否保留旧导出');
  // 其他具名导入不会占用旧名。命名空间和星号再导出即使失去属性也可能链接成功，保守保留。
  // 改导出名不改局部绑定，避免覆盖已有局部变量或改变函数自身的名称。
  const expose='export { '+from+' as '+to+' };\n';
  const single=expose+oldText.slice('export '.length);
  const direct=conditional?link(true,source.replace(oldText,()=>single)):null;
  const wildcard=facts.callers.find(file=>/(?:\bimport|\bexport|,)(?:\s|\/\*[^]*?\*\/|\/\/[^\n]*)*\*/.test(files.get(file)));
  const consumer=direct?.at||facts.namespaceReads[0]?.from||wildcard;
  const keep=!!rename.preserve||!conditional||!!consumer;
  const replacement=keep?expose+oldText:single;
  const candidate=keep?link(true,source.replace(oldText,()=>replacement)):direct;
  if(candidate.state!=='linked')return candidate;
  const expected=names.filter(name=>keep || name!==from).concat(to).sort();
  if(expected.length!==candidate.names.length || expected.some((x,i)=>x!==candidate.names[i]))
    return unknown('候选导出没有按指定范围变化');
  const why=keep?(rename.preserve?'原话要求保留原导出声明':conditional?'旧接口需兼容 '+consumer:'原话要求兼容旧导出')+
    '，保留 '+from+'，用同一实现导出 '+to+'，不复制函数或改调用方':
    '范围内未发现依赖旧名的调用方，直接改名为 '+to+'，不额外保留旧导出';
  return {...facts,state:'linked',removed:keep?[]:[from],
    choice:{kind:keep?'alias':'rename',from,to,replacement,why}};
}

function worker({root,file,source,next,rename,review}){
  return compareCurrent(sources(root),{file,source,next,rename,review});
}

function compareCurrent(inputs,{file,source,next,rename,review}){
  const current=inputs.files.get(file)??inputs.read(file).replace(/\r\n/g,'\n');
  if(current!==source && !(review && rename && current===next))throw Error('原件已变化');
  inputs.files.set(file,source);
  // 复审在同一份调用图上核实实际替换和原话取舍。产生端仍只接受原件。
  if(review && rename)return {result:compare(inputs,file,next),live:compare(inputs,file,next,rename)};
  return compare(inputs,file,next,rename);
}

function run(payload){
  const result=require('node:child_process').spawnSync(process.execPath,
    ['--no-warnings','--experimental-vm-modules',__filename,'--link'],{
      input:JSON.stringify(payload),encoding:'utf8',timeout:10000,windowsHide:true
    });
  if(result.status!==0)throw Error('模块链接检查不可用');
  return JSON.parse(result.stdout);
}

function inspectCallers(root,action,source,ask){
  const {file,oldText,newText}=action;
  if(!/^content\/.*\.m?js$/i.test(file)||!/\b(?:import|export)\b/.test(source+ '\n'+newText))return null;
  if(!oldText||source.indexOf(oldText)<0||source.indexOf(oldText)!==source.lastIndexOf(oldText))
    return {file,scope,state:'unknown',reason:'原文无法唯一定位'};
  let rename;
  try {rename=exportRequest(ask,action);}
  catch(e){return {file,scope,state:'unknown',reason:e.message};}
  const next=source.replace(oldText,()=>newText);
  if(!/\.mjs$/i.test(file)){
    try {new vm.Script(source);new vm.Script(next);return null;} catch { /* 静态模块 */ }
  }
  try {return run({root,file,source,next,rename});}
  catch(e){return {file,scope,state:'unknown',reason:e.message};}
}

function reviewExport(root,action,source,ask,after){
  const {file,oldText}=action;
  if(!oldText || source.split(oldText).length!==2 || !after)return {};
  const rename=exportRequest(ask,action);
  if(!rename)return {};
  return run({root,file,source,next:source.replace(oldText,()=>after),rename,review:true});
}

function examples(){
  const file='content/a.js',src='throw Error("不可执行");export function f(){}';
  const files=new Map([[file,src],['content/bar.js',"export * from './a.js';"],
    ['content/use.js',"import {f as x} from './bar.js';"],
    ['content/else.js',"// import {f} from './a.js'"]]);
  const check=next=>compare({files},file,next);
  const lost=check(''),kept=check(src+';');
  const decl='export function f(){}',action={file,oldText:decl,newText:decl.replace(' f(',' g(')};
  const ask='把导出名 \x60f\x60 改成 \x60g\x60，有调用方就保留旧导出。';
  const askRename=exportRequest(ask,action),choose=()=>compare({files},file,'',askRename);
  const alias=choose();
  const next=src.replace(decl,alias.choice.replacement);
  const review=(text,enabled)=>compareCurrent({files:new Map(files).set(file,text)},
    {file,source:src,next,rename:askRename,review:enabled});
  const replay=review(next,true);
  const rejected=(text,enabled)=>{try {review(text,enabled);return false;}catch(e){return e.message==='原件已变化';}};
  files.delete('content/use.js');
  const forced=exportRequest(ask+'必须保留原文 \x60'+decl+'\x60。',action);
  const protectedName=compare({files},file,'',forced);
  const gone=check('');
  files.delete('content/bar.js');
  const direct=choose();
  files.set('content/use.js',"import * as api from './a.js';");
  const namespace=choose();
  files.set('content/use.js',"import './a.js';");
  const other=choose();
  files.set('content/use.js',"const m=await import('./a.js?v=1');m.f();");
  const lazy=check(''),keptLazy=choose();
  files.set('content/use.js',"const s=\"import('./a.js')\"; obj.import('./a.js'); // import('./a.js')");
  const fake=check('');
  files.set('content/use.js',"import * as ns from './a.js';");
  const ns=check('');
  files.set('content/use.js',"import './a.js';");
  files.set('content/entry.js',"import './use.js';");
  const cycle=check("import './entry.js';"+src);
  files.set(file,"import './entry.js';"+src);
  const oldCycle=check(files.get(file)+';');
  files.set(file,src);files.delete('content/entry.js');
  files.set('content/bar.js',"export * from './a.js';");
  files.set('content/use.js',"import {absent} from './bar.js';");
  let failed=false;
  try {check('');} catch {failed=true;}
  return [
    ['复审只认原件或精确落刀，产生端仍拒绝过时原文',replay.result.state==='linked' &&
      replay.live.choice?.kind==='alias' && rejected(next+';',true) && rejected(next,false)],
    ['转导出和别名',lost.state==='conflict' && lost.at==='content/use.js'],
    ['保留接口且不执行正文',kept.state==='linked' && kept.callers.length===2],
    ['移除调用后重算',gone.state==='linked' && gone.removed.join()==='f'],
    ['兼容授权走同一绑定',alias.choice?.replacement==='export { f as g };\n'+decl],
    ['无调用方也遵守点名的原声明',protectedName.choice?.kind==='alias' &&
      protectedName.choice.replacement==='export { f as g };\n'+decl],
    ['移走调用方不留多余导出',direct.choice?.replacement==='export { f as g };\nfunction f(){}' && direct.removed[0]==='f'],
    ['普通改名或否定不推断兼容授权',!exportRequest(ask.split('，')[0],action) && !exportRequest('不要'+ask,action)],
    ['命名空间保留旧导出，副作用导入不占用旧名',namespace.choice?.kind==='alias' && other.choice?.kind==='rename'],
    ['字面动态导入保护原接口并保留来源',lazy.state==='unknown' && lazy.namespaceReads[0]?.line===1 && keptLazy.choice?.kind==='alias'],
    ['字符串、注释和方法不产生调用关系',fake.state==='linked' && !fake.callers.length],
    ['命名空间移除需依据',ns.state==='unknown' && ns.removed[0]==='f'],
    ['新增环给出闭合路径，已有环不拦无关修改',cycle.cycle?.join()=== [file,'content/entry.js','content/use.js',file].join() && oldCycle.state==='linked'],
    ['原有断链不归因于本次',failed]
  ].map(([name,ok])=>({name,ok}));
}
function selfCheck(){
  const checks=run({examples:true});
  if(!Array.isArray(checks))throw Error(checks.reason||'缺少模块检查结果');
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={inspectCallers,reviewExport,selfCheck};
if(require.main===module){
  if(process.argv.includes('--link')){
    const input=JSON.parse(fs.readFileSync(0,'utf8'));
    try {console.log(JSON.stringify(input.examples?examples():worker(input)));}
    catch(e){console.log(JSON.stringify({file:input.file,scope,state:'unknown',reason:e.message}));}
  }else if(process.argv.includes('--self-check')){
    const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;
  }else console.log('用法：--self-check');
}
