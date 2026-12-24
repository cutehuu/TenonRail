'use strict';
/** 配置读取归属。静态核对同目录调用方如何给配置函数传入项目数据，不加载项目代码。
 * @partWhen 比较读取接口时核对同目录调用方的配置来源与默认值
 * @partCaller scripts/lib/tenonrail-change-analysis.cjs#readers
 * @partCaller scripts/lib/tenonrail-first-evidence.cjs#firstRead
 */
const path=require('node:path').posix;
const {spawnSync}=require('node:child_process');

function need(ok,code,file) {
  if(!ok) throw Object.assign(Error(code),{code,file});
}

// 限定支持具名导出、静态导入和无副作用的逐键读取。完整匹配，不从注释或部分语句猜测。
function syntax(text,file,cjs) {
  const result=spawnSync(process.execPath,['--check','--input-type='+(cjs?'commonjs':'module')],
    {input:text,windowsHide:true,timeout:5000,stdio:['pipe','ignore','pipe']});
  need(!result.error && result.status===0,'syntax-unverified',file);
}
function declaration(text,file,cjs) {
  const source=text.trim().replace(/^(['"])use strict\1\s*;\s*/,'');
  const match=/^(export\s+)?function\s+([a-zA-Z_$][\w$]*)\s*\(\s*([a-zA-Z_$][\w$]*)\s*\)\s*\{\s*return[ \t]+(['"])([^'"\\\r\n]*)\4\s*;?\s*\}\s*(?:module\.exports\s*=\s*\{\s*(\2)\s*\}\s*;?)?$/.exec(source);
  need(match && !!match[1]===!cjs && !!match[6]===cjs,'unsupported-declaration',file);
  syntax(text,file,cjs);
  return {symbol:match[2],parameter:match[3],fallback:match[5]};
}
function imports(source,file,cjs) {
  const named=cjs
    ? /^const\s*\{\s*([\w$]+)\s*\}\s*=\s*require\(\s*(['"])\.\/([\w.-]+)\2\s*\)\s*;/
    : /^import\s*\{\s*([\w$]+)\s*\}\s*from\s*(['"])\.\/([\w.-]+)\2\s*;/;
  const config=cjs
    ? /^const\s+([\w$]+)\s*=\s*require\(\s*(['"])\.\/([\w.-]+\.json)\2\s*\)\s*;/
    : /^import\s+([\w$]+)\s+from\s*(['"])\.\/([\w.-]+\.json)\2\s+with\s*\{\s*type\s*:\s*['"]json['"]\s*\}\s*;/;
  const take=pattern=>{
    const m=pattern.exec(source);
    need(m,'unsupported-consumer',file);
    source=source.slice(m[0].length).trimStart();
    return m;
  };
  const fn=take(named),data=take(config);
  const entry=take(cjs?/^exports\.([\w$]+)\s*=/:/^export\s+const\s+([\w$]+)\s*=/);
  return {symbol:fn[1],target:fn[3],table:data[1],json:data[3],entry:entry[1],source};
}
function bindings(text,file,cjs,target,symbol) {
  const source=text.trim().replace(/^(['"])use strict\1\s*;\s*/,'');
  const head=imports(source,file,cjs);
  need(head.symbol===symbol && head.target===path.basename(target),'unsupported-consumer',file);
  const call=/^\s*\(\s*\)\s*=>\s*([\w$]+)\s*\(\s*\{([\s\S]*)\}\s*\)\s*;?$/.exec(head.source);
  need(call && call[1]===symbol,'unsupported-consumer',file);
  const ports=new Map();
  for(const field of call[2].split(',')) {
    const m=/^\s*([\w$]+)\s*:\s*\{\s*read\s*:\s*([\w$]+)\s*=>\s*([\w$]+)\s*\[\s*(['"])([\w.-]+)\4\s*\]\s*\[\s*\2\s*\]\s*\}\s*$/.exec(field);
    need(m && m[3]===head.table && m[2]!==m[3] && m[1]!=='__proto__' && !ports.has(m[1]),'unsupported-binding',file);
    ports.set(m[1],m[5]);
  }
  syntax(text,file,cjs);
  return {file,entry:head.entry,data:path.join(path.dirname(file),head.json),ports};
}

function readers({target,files,read,prior,unchanged,verifyOnly}) {
  const cjs=target.endsWith('.cjs');
  const keep=prior && unchanged(target);
  need(!verifyOnly || keep,'changed-inputs',target);
  const decl=keep?prior.observed.declaration:declaration(read(target),target,cjs);
  const previous=new Map(keep?prior.consumers.map(c=>[c.file,c]):[]);
  const calls=[];
  const base=path.basename(target);
  const stem=base.slice(0,base.lastIndexOf('.'));
  for(const file of files) {
    if(file===target)continue;
    const source=read(file);
    if(!['"',"'"].some(q=>[base,stem].some(name=>source.includes(q+'./'+name+q))))continue;
    need(calls.length<16,'scope-too-large',file);
    const saved=previous.get(file);
    const stable=saved && unchanged(file);
    need(!verifyOnly || stable,'changed-inputs',file);
    const call=stable?{file,entry:saved.entry,data:saved.data,ports:new Map(Object.entries(saved.bindings))}:
      bindings(source,file,cjs,target,decl.symbol);
    if(stable && unchanged(call.data)){
      calls.push({...call,shapes:new Map(Object.entries(saved.valueTypes))});
      continue;
    }
    need(!verifyOnly,'changed-inputs',file);
    let table;
    try{table=JSON.parse(read(call.data));}
    catch(e){if(e.file)throw e;need(false,'invalid-config',call.data);}
    const shapes=new Map();
    for(const owner of call.ports.values()) {
      need(table && !Array.isArray(table) && Object.hasOwn(table,owner) && table[owner] &&
        typeof table[owner]==='object' && !Array.isArray(table[owner]),'missing-project-data',call.data);
      const row=table[owner],key=decl.symbol;
      shapes.set(owner,!Object.hasOwn(row,key)?'absent':row[key]===null?'null':
        Array.isArray(row[key])?'array':typeof row[key]);
    }
    calls.push({...call,shapes});
  }
  need(!verifyOnly || calls.length===previous.size,'changed-inputs',target);
  need(calls.length,'missing-consumer',target);
  return {decl,calls};
}

function selfCheck() {
  const target='lib/theme.cjs',consumer='lib/view.cjs';
  const prefs='lib/prefs.json';
  const local=file=>'./'+path.relative(path.dirname(consumer),file);
  const src={[target]:"function theme(api){return 'system'} module.exports={theme};",
    [consumer]:`const {theme}=require('${local(target)}');const data=require('${local(prefs)}');exports.view=()=>theme({local:{read:k=>data['id'][k]}});`,
    [prefs]:'{"id":{}}'};
  const probe=()=>readers({target,files:[target,consumer],read:file=>src[file]});
  const result=probe();
  const checks=[{name:'真实调用参数与默认值',ok:result.calls[0].ports.get('local')==='id' && result.decl.fallback==='system'}];
  src[prefs]='{"id":{"theme":false}}';
  checks.push({name:'缺值与错误类型分列',ok:result.calls[0].shapes.get('id')==='absent' &&
    probe().calls[0].shapes.get('id')==='boolean'});
  src[consumer]=src[consumer].replace('k=>data','data=>data').replace('[k]','[data]');
  let rejected=false;
  try {probe();}catch(e){rejected=e.code==='unsupported-binding';}
  checks.push({name:'拒绝参数遮蔽配置来源',ok:rejected});
  return {ok:checks.every(x=>x.ok),checks};
}
// 从封存正文反解读取表达式。去掉唯一插入段后，原声明的所有字节须能还原到决定绑定的原件。
function firstRead(body,op) {
  const pos=/\breturn[ \t]+/.exec(body);
  need(pos,'missing-return',op.file);
  const start=pos.index+pos[0].length;
  const text=body.slice(start);
  const simple=/^([A-Za-z_$][\w$]*)\["([\w$]+)"\]\.read\("([\w$]+)"\) \?\? /;
  const split=/^\(\(\{\}\)\.hasOwnProperty\.call\(([A-Za-z_$][\w$]*), "([\w$]+)"\) \? \1\["\2"\] : \1\["([\w$]+)"\]\)\.read\("([\w$]+)"\) \?\? /;
  const dual=op.kind==='read-config-by-presence';
  const m=(dual?split:simple).exec(text);
  need(m && m[1]===op.parameter && m.at(-1)===op.key && op.method==='read' &&
    op.key===op.symbol && op.defaultWhen==='absent' && (dual || op.kind==='read-config'),'different-operation',op.file);
  const source=body.slice(0,start)+text.slice(m[0].length);
  need(require('node:crypto').createHash('sha256').update(source).digest('hex')===op.restore,
    'different-original',op.file);
  return dual?[['ifPresent',m[2]],['otherwise',m[3]]]:[['port',m[2]]];
}
module.exports={readers,firstRead,selfCheck};
if(require.main===module) {
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
