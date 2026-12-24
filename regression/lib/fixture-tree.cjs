'use strict';
/* 以本次输入树装配。相对静态边递归解析；不能静态求值的路径由产生端在实际路径常量前
   标明 @fixture-module、@fixture-child 或 @fixture-data。静态边、声明、替身走同一张图。
   可执行入口用 strict + 返回值的 run()，隔离宿主环境、模块查找和文件权限。 */
const fs=require('node:fs');
const path=require('node:path');
const sha=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
const allowed=/^(?:(?:scripts|regression\/(?:lib|local)|adapters)\/[\w./-]+\.(?:cjs|js|mjs)|regression\/manifests\/[\w.-]+\.json)$/;
const privatePath=rel=>/(?:^|\/)\.|\/node_modules\/|(?:^|\/)(?:private|secrets?|credentials?|tokens?)(?:[./_-]|$)|\.(?:local|env|private)\./i.test(rel)
  || /\.json$/i.test(rel)&&/(?:^|[./_-])(?:config|password|private|secret|credentials?|tokens?)(?:[./_-]|$)/i.test(rel);
function location(base,rel,origin) {
  if (typeof rel!=='string' || !allowed.test(rel) || path.posix.normalize(rel)!==rel || privatePath(rel))
    throw Error('隔离模块越界或私有配置 '+origin+' → '+rel);
  let at=base;
  for (const part of rel.split('/')) {
    at=path.join(at,part);
    const stat=fs.lstatSync(at,{throwIfNoEntry:false});
    if (stat?.isSymbolicLink() || stat?.isFile() && stat.nlink!==1)
      throw Error('隔离模块不跟随链接 '+origin+' → '+rel);
  }
  return at;
}

function declared(text,from,strict) {
  const edges=[];
  for (const m of text.matchAll(/\/\*\s*@fixture-(module|child|data)\s*\*\/\s*/g)) {
    const prefix=text.slice(text.lastIndexOf('\n',m.index)+1,m.index);
    if (/['"`]/.test(prefix)) continue; // 被测脚本模板里的字符串不是这一层的声明。
    const value=/^(['"])([\w./-]+)\1\s*(?=[,;)\]}\r\n]|$)/.exec(text.slice(m.index+m[0].length));
    if (!value) throw Error('隔离声明须紧邻完整路径 '+from+' '+m[1]);
    const rel=m[1]==='data'||value[2].startsWith('scripts/')?value[2]:path.posix.join(path.posix.dirname(from),value[2]);
    if (value[2].startsWith('/') || (m[1]==='data')!==rel.endsWith('.json'))
      throw Error('隔离声明越界或类型错误 '+from+' → '+value[2]);
    edges.push({kind:m[1],rel});
  }
  if (strict) {
    // 每一层独立核其直接使用的路径常量。不能用另一条子进程或模块的声明替它担保。
    for (const decl of text.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*['"]([\w./-]+\.(?:cjs|js|mjs|json))['"]/g)) {
      const [,name,ref]=decl;
      const span=text.slice(decl.index+decl[0].length).split(/\n\s*(?:async\s+)?function\s+\w+\s*\(/,1)[0];
      const arg='\\b'+name+'\\b';
      const calls=[
        ['module','\\b(?:require(?:\\.resolve)?|import)\\s*\\(\\s*'+arg],
        ['child','\\b(?:(?:spawn(?:Sync)?|execFile(?:Sync)?)\\s*\\(\\s*process\\.execPath\\s*,|fork\\s*\\()[^;\\n]{0,180}?'+arg],
        ['data','\\b(?:readFileSync|readFile|createReadStream)\\s*\\(\\s*'+arg]
      ];
      for (const [kind,re] of calls) if ((kind==='data')===ref.endsWith('.json') && new RegExp(re).test(span)) {
        if(kind==='child' && ref.startsWith('scripts/')) edges.push({kind,rel:ref});
        else throw Error('隔离缺声明 '+from+' @fixture-'+kind+' '+name+' → '+ref);
      }
    }
    // 脚本中未执行的分支也可能包含动态调用。无法从单个常量判定的，运行时逐次核对直接发起者。
    if (/\b(?:require(?:\.resolve)?|import)\s*\(\s*['"](?:\/|[a-z]:|file:|\\\\)/i.test(text))
      throw Error('隔离模块引用越界 '+from);
  }
  return edges;
}

// 在目标进程和其派生 Node 里按实际来源核对边。只授予本用例用到的文件和子入口。
// 这是可信测试程序的防误接保护，不是给任意不可信脚本运行的安全沙箱。
function enforce(root,edges) {
  const cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
  const mod=require('node:module'),{fileURLToPath}=require('node:url'),{getCallSites}=require('node:util');
  const local=file=>path.relative(root,String(file).startsWith('file:')?fileURLToPath(file):path.resolve(file)).replace(/\\/g,'/');
  const caller=()=>local(getCallSites(18).map(s=>s.scriptName).find(f=>f && f!==__filename && !f.startsWith('node:')) || process.argv[1]);
  const check=(from,kind,target)=>{
    if (!edges.some(e=>e.from===from && e.path===target && (e.kind===kind || e.kind==='static' && kind!=='child')))
      throw Error('隔离缺声明或越界 '+from+' @fixture-'+kind+' → '+target);
  };
  mod.registerHooks({resolve(request,context,next) {
    if (mod.isBuiltin(request) || !context.parentURL) return next(request,context);
    const from=local(context.parentURL);
    if (!request.startsWith('.') && !request.startsWith('file:') && !path.isAbsolute(request))
      throw Error('隔离不可加载宿主包 '+from+' → '+request);
    const candidate=local(request.startsWith('file:')?request:path.resolve(path.dirname(fileURLToPath(context.parentURL)),request));
    if (candidate.startsWith('../')||path.isAbsolute(candidate)) throw Error('隔离越界 '+from+' → '+candidate);
    let resolved;
    try {resolved=next(request,context);}
    catch(e) {throw Error('隔离缺声明或缺件 '+from+' → '+candidate+' '+e.code);}
    check(from,'module',local(resolved.url));
    return resolved;
  }});
  const options=process.env.NODE_OPTIONS;
  for (const name of ['spawn','spawnSync','execFile','execFileSync','fork','exec','execSync']) {
    const run=cp[name];
    cp[name]=function(...args) {
      const fork=name==='fork', from=caller();
      if (!fork && args[0]!==process.execPath) throw Error('隔离禁止外部命令 '+from+' → '+name);
      const optsIndex=fork&& !Array.isArray(args[1])?1:2;
      const opts=args[optsIndex] || {};
      const target=fork?args[0]:args[1]?.[0];
      if (!target || target.startsWith('-') || opts.shell || opts.execPath || opts.execArgv?.length)
        throw Error('隔离子进程参数越界 '+from);
      check(from,'child',local(path.resolve(opts.cwd||process.cwd(),target)));
      const hardened={...opts,env:{...(opts.env||process.env),NODE_OPTIONS:options,NODE_PATH:''}};
      if (typeof opts==='function') args.splice(optsIndex,0,hardened);else args[optsIndex]=hardened;
      return run.apply(this,args);
    };
  }
  for(const [api,method] of [[fs,'readFileSync'],[fs,'readFile'],[fs,'createReadStream'],[fs.promises,'readFile']]) {
    const read=api[method];
    api[method]=function(file,...args) {
      if (typeof file==='string' || file instanceof URL) {
        const rel=local(file);
        if (rel.startsWith('regression/manifests/')) check(caller(),'data',rel);
      }
      return read.call(this,file,...args);
    };
  }
  mod.syncBuiltinESMExports();
}

function launch(dst,files,origins,parents,args) {
  if (!Array.isArray(args)||!parents.has(args[0])||args.some(a=>typeof a!=='string')) throw Error('未声明隔离入口 '+args?.[0]);
  const reachable=new Set([args[0]]);
  for(const from of reachable) for(const edge of origins) if (edge.from===from && edge.kind!=='child') reachable.add(edge.path);
  const child=origins.some(edge=>edge.kind==='child' && reachable.has(edge.from));
  const guard=path.join(dst,'.runtime-'+require('node:crypto').randomUUID()+'.cjs');
  const flags=['--permission','--allow-fs-read='+dst,'--allow-fs-write='+dst,'--no-global-search-paths','--require='+guard];
  if (child) flags.push('--allow-child-process');
  const env={TEMP:dst,TMP:dst,TMPDIR:dst,HOME:dst,USERPROFILE:dst,
    GIT_CEILING_DIRECTORIES:path.dirname(dst),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:require('node:os').devNull,
    NODE_OPTIONS:flags.map(f=>'"'+f.replace(/\\/g,'/')+'"').join(' ')};
  for (const key of ['SystemRoot','PATH','PATHEXT']) if (process.env[key]) env[key]=process.env[key];
  // 对照本次装配读数。公开数据可以由本测试按需变异，执行件不得中途换树。
  for (const f of files) if (!f.path.endsWith('.json') &&
      sha(fs.readFileSync(location(dst,f.path,f.from)))!==f.sha256) throw Error('隔离实物变更 '+f.from+' → '+f.path);
  fs.writeFileSync(guard,'('+enforce.toString()+')('+JSON.stringify(dst)+','+JSON.stringify(origins)+');',{flag:'wx'});
  try {return require('node:child_process').spawnSync(process.execPath,args,{cwd:dst,env,encoding:'utf8',windowsHide:true,timeout:30000});}
  finally {fs.unlinkSync(guard);}
}

function copyRuntime(root,fixture,entries,{stubs={},suiteData=false,strict=false}={}) {
  if (fs.lstatSync(fixture).isSymbolicLink()) throw Error('隔离目录不跟随链接');
  const src=fs.realpathSync(root),dst=fs.realpathSync(fixture);
  if (src===dst || src.startsWith(dst+path.sep) || strict&&dst.startsWith(src+path.sep))
    throw Error('必须使用独立隔离目录');
  const plan=new Map(),origins=[],keys=new Map(),parents=new Set(),seen=new Set();
  for (const rel of Object.keys(stubs)) location(dst,rel,'替身');
  function visit(rel,from,kind) {
    const to=location(dst,rel,from);
    if (keys.has(to.toLowerCase()) && keys.get(to.toLowerCase())!==rel) throw Error('隔离模块冲突 '+from+' → '+rel);
    keys.set(to.toLowerCase(),rel);
    origins.push({from,kind,path:rel});
    if (kind==='entry'||kind==='child') parents.add(rel);
    if (plan.has(rel)) return;
    const stub=Object.hasOwn(stubs,rel);
    let bytes;
    try {bytes=stub?Buffer.from(stubs[rel]):fs.readFileSync(location(src,rel,from));}
    catch(e) {throw Error('隔离输入不可用 '+from+' → '+rel+' '+e.message);}
    const exists=fs.existsSync(to);
    if (exists&&!fs.readFileSync(to).equals(bytes)) throw Error('隔离模块冲突 '+from+' → '+rel);
    plan.set(rel,{to,bytes,exists,from,stub});
    seen.add(rel);
    if (rel.endsWith('.json')) return;
    const text=bytes.toString('utf8');
    // 替身只在临时树内执行，绝不借用宿主模块。运行数据只能从公开清单按路径带入。
    if (stub && /\b(?:require(?:\.resolve)?|import)\s*\(\s*(?!['"](?:node:|[a-z][\w/-]*['"]|\.\.?\/))/.test(text))
      throw Error('隔离替身越界 '+from+' → '+rel);
    const declaredEdges=declared(text,rel,strict);
    for (const e of declaredEdges) visit(e.rel,rel,e.kind);
    const links=/\b(?:require(?:\.resolve)?\s*\(\s*|import\s*\(\s*|(?:from|import)\s*)['"](\.{1,2}\/[\w./-]+)['"]/g;
    for (const [,request] of text.matchAll(links)) {
      const base=path.posix.join(path.posix.dirname(rel),request);
      // 在册演练自己建立缺件清单，禁止把宿主的真清单装入或替换它。
      if (suiteData && base === 'regression/ci-subset.json') continue;
      if (base.startsWith('../') || privatePath(base) || strict&&base.endsWith('.json')&&!allowed.test(base)) throw Error('隔离引用越界 '+rel+' → '+request);
      // 清单生成器枚举 local 里的套件，测试输入由该夹具创建，不能混入主仓用例。
      if (suiteData&&base.startsWith('regression/local/')) continue;
      const stem=base.replace(/\/$/,'');
      for (const dep of [base,stem+'.js',stem+'.json',path.posix.join(base,'index.js')]) {
        if (!allowed.test(dep)) continue;
        if (Object.hasOwn(stubs,dep)||fs.statSync(location(src,dep,rel),{throwIfNoEntry:false})?.isFile()) {
          visit(dep,rel,'static');
          break;
        }
      }
    }
  }
  for (const rel of entries) visit(rel,'entry','entry');
  // 先核全图，后写缺件。任何申报、链接、私有件、覆盖冲突都发生在首次写入之前。
  const files=[];
  for (const [rel,item] of plan) {
    if (!item.exists) {
      fs.mkdirSync(path.dirname(item.to),{recursive:true});
      fs.writeFileSync(item.to,item.bytes,{flag:'wx'});
    }
    files.push({path:rel,from:item.from,stub:item.stub,sha256:sha(item.bytes)});
  }
  for (const list of [files,origins]) {list.forEach(Object.freeze);Object.freeze(list);}
  const receipt=Object.freeze({files,origins});
  Object.defineProperty(seen,'receipt',{value:receipt});
  if (strict) Object.defineProperty(seen,'run',{value:(...args)=>launch(dst,files,origins,parents,args)});
  return seen;
}
module.exports={copyRuntime};
