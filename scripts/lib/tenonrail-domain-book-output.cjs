'use strict';

const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const ledger = require('./tenonrail-machine-ledger.cjs');
const { runProducerIntake } = require('../tenonrail-island-onboard.cjs');

// 只收两个域台账生成器的输出。失败后可用同一生成器重算并续交有同源凭据的字节。
function publish(root, producer, rows) {
  const allowed = producer === 'tenonrail-api-dynamic-keys' ? /^regression\/domains\/api-dynamic-keys\.json$/
    : producer === 'contract-autofill' ? /^regression\/domains\/[\w-]+\/contracts\.json$/ : null;
  if (!allowed || rows.some(row => !allowed.test(row.file))) throw new Error('生成器未拥有目标台账');
  if (!rows.length) return [];
  const git = args => cp.execFileSync('git', args, {cwd:root, encoding:'utf8', windowsHide:true});
  const paths = rows.map(row => row.file);
  if (new Set(paths).size !== paths.length) throw new Error('重复的生成目标');
  const status = git(['status','--porcelain=v1','--no-renames','--untracked-files=all','-z','--',...paths]);
  const dirty = new Map(status.split('\0').filter(Boolean).map(line => [line.slice(3), line.slice(0,2)]));
  const latest = dirty.size ? new Map(ledger.readLedger(root).map(entry => [entry.path,entry])) : new Map();
  const pending = [];
  const read = file => { try { return fs.readFileSync(path.join(root,file),'utf8'); }
    catch (err) { if (err.code === 'ENOENT') return null; throw err; } };
  for (const row of rows) {
    JSON.parse(row.next);
    if (read(row.file) !== row.before) throw new Error('计算后文件已变化：' + row.file);
    if (dirty.has(row.file)) {
      const prior = latest.get(row.file);
      if (row.before !== row.next || prior?.machine !== producer || prior.hash !== ledger.hashOfText(row.next)) {
        throw new Error('保留其它改动，未写入：' + row.file);
      }
    }
    if (row.before !== row.next || dirty.has(row.file)) pending.push(row);
  }
  if (!pending.length) return [];
  require('./tenonrail-ro-guard.cjs').install(module, __filename);
  for (const row of pending) {
    if (read(row.file) !== row.before) throw new Error('写入前文件已变化：' + row.file);
    const changed = row.before !== row.next;
    const target = path.join(root,row.file);
    try {
      if (changed) fs.writeFileSync(target, row.next, 'utf8');
      const receipt = ledger.record(root, 'apply', row.file, {machine:producer, why:producer});
      if (receipt?.hash !== ledger.hashOfText(row.next)) throw new Error('出身凭据与实物不符：' + row.file);
    } catch (error) {
      if (changed && read(row.file) === row.next) {
        if (row.before === null) fs.unlinkSync(target);
        else fs.writeFileSync(target, row.before, 'utf8');
      }
      throw error;
    }
  }
  const named = pending.map(row => row.file);
  const seal = runProducerIntake(root, named);
  // 比较 Git 规范化后的对象身份，同时核对工作树，避免把另一笔提交误认作自己的成功。
  for (const row of pending) {
    const file = row.file;
    const head = cp.spawnSync('git', ['rev-parse','--verify','HEAD:' + file], {cwd:root,encoding:'utf8'});
    const blob = git(['hash-object','--path='+file,'--',file]).trim();
    if (read(file) !== row.next || head.status !== 0 || head.stdout.trim() !== blob) {
      throw new Error('域台账尚未入库：' + file + '；' + (seal.stderr || seal.stdout).trim().slice(-700));
    }
  }
  return named;
}

// 与 contract-registry、contract-autofill 共用正式图。合并快照直接读本树，分仓时显式绑定产品根。
function contractEdges(root,productRoot) {
  const env={...process.env,TENONRAIL_PROJECT_HOME:path.resolve(productRoot)};
  delete env.TENONRAIL_CLEAN_VERIFY_ROOT;
  delete env.TENONRAIL_SHIP_READ_ROOT;
  if (!path.relative(root,productRoot)) env.TENONRAIL_SHIP_READ_ROOT=path.resolve(root);
  const bytes=cp.execFileSync(process.execPath,['scripts/tenonrail-dep-graph.cjs','--edges-full','--json'],
    {cwd:root,env,encoding:'utf8',windowsHide:true,maxBuffer:64*1024*1024,timeout:60000});
  return JSON.parse(bytes);
}

// 只计算差异，不写盘。历史修复由调用者另用同一机器版核准每个父子产品图，再交原发布口。
function contractRemovals(root,productRoot,productSha,{gitRoot=productRoot,cutFiles}={}) {
  const {gitAt}=require('./tenonrail-project-git.cjs');
  const git=(...args)=>{
    const r=gitAt(gitRoot,args);
    if (r.status!==0) throw Error('契约产品提交取证失败 '+args[0]);
    return r.stdout;
  };
  if (!/^[a-f0-9]{40}$/.test(productSha) || path.relative(gitRoot,git('rev-parse','--show-toplevel').trim())
      || (cutFiles!==undefined && (!Array.isArray(cutFiles) || !cutFiles.length)))
    throw Error('契约缺少完整的产品提交或本刀范围');
  git('merge-base','--is-ancestor',productSha,'HEAD');
  const read=(base,rel)=>{
    const file=path.resolve(base,rel);
    const st=fs.lstatSync(file);
    if (!st.isFile() || st.nlink!==1 || fs.realpathSync(file)!==file) throw Error('契约原件不安全 '+rel);
    return fs.readFileSync(file,'utf8');
  };
  // 正常落刀按产品的实际单父提交验范围。历史修复使用相邻两刀，不能借此扩大授权。
  const checkCut=()=>{
    if (!cutFiles) return;
    if (git('rev-parse','HEAD').trim()!==productSha) throw Error('本刀产品提交已变');
    const changed=git('status','--porcelain=v1','--no-renames','--untracked-files=all','-z','--','content')
      .split('\0').filter(Boolean).map(s=>s.slice(3));
    if (require('./tenonrail-machine-scope.cjs').contractInputs(changed).length) throw Error('本刀依赖图输入有未提交修改');
  };
  checkCut();
  const ids=JSON.parse(read(root,'regression/domains/path-map.json')).domains.map(d=>d.id);
  if (!ids.length || new Set(ids).size!==ids.length || ids.some(id=>!/^[\w-]+$/.test(id)))
    throw Error('在册域不唯一或路径不合规');
  const key=e=>[e.writer,e.reader,e.symbol].join('\0');
  const live=new Map(), seen=new Set(), books=new Map(), minus=[],plus=[];
  for (const e of contractEdges(root,productRoot)) {
    if (!e.counted || !e.crossDomain) continue;
    if (e.kind!=='def' || !ids.includes(e.readerDomain) || !ids.includes(e.writerDomain)
        || e.readerDomain===e.writerDomain || live.has(key(e))) throw Error('契约图重复或归属不全');
    live.set(key(e),e);
  }
  for (const id of ids) {
    const file='regression/domains/'+id+'/contracts.json', before=read(root,file);
    const obj=JSON.parse(before), eol=before.includes('\r\n')?'\r\n':'\n';
    const render=()=>JSON.stringify(obj,null,2).replace(/\n/g,eol)+eol;
    if (obj.domain!==id || obj.schema!=='tenonrail-contract-v1' || !Array.isArray(obj.inbound) || render()!==before)
      throw Error('契约原件不完整或有格式漂移 '+file);
    books.set(id,{file,before,obj,render});
    for (const row of obj.inbound) {
      if (!row || Object.keys(row).sort().join()!=='reader,symbol,writer'
          || ![row.writer,row.reader,row.symbol].every(s=>typeof s==='string' && s && !s.includes('\0'))
          || seen.has(key(row))) throw Error('契约登记无效或重复 '+file);
      const e=live.get(key(row));
      if (e && e.readerDomain!==id) throw Error('契约登记读域不符 '+file);
      if (!e) minus.push({...row,readerDomain:id});
      seen.add(key(row));
    }
  }
  for (const [k,e] of live) if (!seen.has(k)) plus.push(e);
  if (!minus.length && !plus.length) {checkCut();return [];}
  const drop=minus[0], add=plus[0];
  if (!live.size || (!cutFiles && (minus.length!==1 || plus.length!==1
      || drop.writer!==add.reader || drop.readerDomain!==add.writerDomain)))
    throw Error('契约存在其他漂移，禁止部分修复');
  const graph=require(path.join(path.resolve(root),'scripts/tenonrail-dep-graph.cjs'));
  let domainOf, builtin, parent;
  if (cutFiles) {
    parent=git('show','-s','--format=%P',productSha).trim();
    const actual=git('diff-tree','--no-renames','--no-commit-id','--name-only','-r','-z',productSha).split('\0').filter(Boolean);
    if (!/^[a-f0-9]{40}$/.test(parent) || actual.length!==cutFiles.length
        || new Set(cutFiles).size!==cutFiles.length || actual.some(f=>!cutFiles.includes(f)))
      throw Error('本刀契约与产品提交路径不符');
    domainOf=require('./tenonrail-plan-impact.cjs').loadDomains(root);
    builtin=new Set(JSON.parse(read(root,'regression/domains/builtin-globals.json')).globals.map(g=>g.symbol));
  }
  const sources=new Map();
  const src=(rev,file)=>{
    const id=rev+':'+file;
    if (!sources.has(id)) sources.set(id,git('show',id));
    return sources.get(id);
  };
  // 同一刀第一次挂载并跨域读取的新名字。历史修复、删边、已有名字仍走原取证。
  const introduced=new Set();
  const newlyBound=(symbol,writer)=>{
    if (!cutFiles?.includes(writer)) return false;
    if (introduced.has(symbol)) return true;
    const refs=rev=>{
      const r=gitAt(gitRoot,['grep','-wzlF','-e',symbol,rev,'--','content/*.js']);
      if (r.status===1 && !r.stdout && !r.stderr) return [];
      const files=r.stdout?.split('\0').filter(Boolean);
      if (r.status!==0 || r.stderr || !files?.length || files.some(f=>!f.startsWith(rev+':')))
        throw Error('契约新名取证失败 '+symbol);
      return files.map(f=>f.slice(rev.length+1));
    };
    if (refs(parent).length) return false;
    const edges=plus.filter(e=>e.symbol===symbol), files=refs(productSha);
    const expected=new Set([writer,...edges.map(e=>e.reader)]);
    if (minus.some(e=>e.symbol===symbol) || edges.some(e=>e.writer!==writer)
        || expected.size!==edges.length+1 || files.length!==expected.size
        || files.some(f=>!expected.has(f) || !cutFiles.includes(f)))
      throw Error('契约新名读写集合不唯一或超出本刀 '+symbol);
    // 正式图按文本认名。仅接受每件一次的直接引用，编译反证排除字符串、注释和正则，不运行产品代码。
    const {Script}=require('node:vm');
    for (const file of files) {
      const text=src(productSha,file), i=text.indexOf(symbol), prefix=text.slice(0,i);
      if (i<0 || text.lastIndexOf(symbol)!==i || !/(?:^|[^\w$.])(?:global|window)\.$/.test(prefix)
          || !(file===writer ? graph.fileWroteSymbol(text,symbol) : graph.fileReadsSymbol(text,symbol)))
        throw Error('契约新名必须有唯一直接读写 '+symbol);
      new Script(text);
      try {new Script(prefix+'@'+text.slice(i+symbol.length));}
      catch (e) {if (e instanceof SyntaxError) continue; throw e;}
      throw Error('契约新名只有文本命中 '+symbol);
    }
    introduced.add(symbol);
    return true;
  };
  const prove=({symbol,writer,reader,readerDomain,writerDomain},adding)=>{
    if (!/^[A-Za-z_]\w*$/.test(symbol)
        || ![writer,reader].every(p=>/^content\/[\w./-]+\.js$/.test(p) && path.posix.normalize(p)===p))
      throw Error('契约凭据不在产品脚本范围');
    if (cutFiles && (!cutFiles.includes(reader) || builtin.has(symbol) || domainOf(reader)!==readerDomain
        || !ids.includes(domainOf(writer)) || domainOf(writer)===readerDomain || (adding && domainOf(writer)!==writerDomain)
        || require('./tenonrail-machine-scope.cjs').contractInputs([reader,writer]).length!==2))
      throw Error('契约读写归属不属本刀 '+reader);
    const [sourceSha,parentSha,title]=git('log','-1','--format=%H%n%P%n%s','-S'+symbol,productSha,'--',reader).trim().split(/\r?\n/);
    if (![sourceSha,parentSha].every(s=>/^[a-f0-9]{40}$/.test(s)) || !/^落刀产品：.+/.test(title)
        || (cutFiles && (sourceSha!==productSha || parentSha!==parent)))
      throw Error('契约变更未绑定产品落刀或不属本刀 '+reader);
    if (!cutFiles) git('merge-base','--is-ancestor',sourceSha,productSha);
    for (const file of [reader,writer]) {
      if (src(productSha,file).replace(/\r\n/g,'\n')!==read(productRoot,file).replace(/\r\n/g,'\n'))
        throw Error('产品脚本与指定提交不符 '+file);
    }
    const reads=rev=>{
      const text=src(rev,reader);
      // 正式图的 inCommentLine 不把整行注释当读者，不能凭注释消掉历史漏登。
      return graph.fileReadsSymbol(text,symbol)
        && (!cutFiles || graph.fileReadsSymbol(text.replace(/^[ \t]*(?:\/\/|\*|\/\*).*$/gm,''),symbol));
    };
    const born=adding && newlyBound(symbol,writer);
    if (!born && (reads(parentSha)===adding || reads(sourceSha)!==adding || reads(productSha)!==adding
        || ![parentSha,sourceSha,productSha].every(rev=>graph.fileWroteSymbol(src(rev,writer),symbol))))
      throw Error('契约前后未证实同一全局引用变化 '+symbol);
    return {symbol,writer,reader,sourceSha,parentSha};
  };
  // 每个域只发一份完整表。先核对全部凭据，任一条未证实都不能产出部分结果。
  const removed=minus.map(e=>prove(e,false)), added=plus.map(e=>prove(e,true));
  if (!cutFiles && removed[0].parentSha!==added[0].sourceSha) throw Error('两次产品落刀不相邻');
  const output=[], remaining=new Set(live.keys());
  for (const [id,{file,before,obj,render}] of books) {
    const gone=removed.filter((_,i)=>minus[i].readerDomain===id);
    const fresh=added.filter((_,i)=>plus[i].readerDomain===id);
    const omit=new Set(gone.map(key));
    if (gone.length) obj.inbound=obj.inbound.filter(r=>!omit.has(key(r)));
    for (const {symbol,writer,reader} of fresh) {
      const row={symbol,writer,reader};
      const index=obj.inbound.findIndex(r=>key(r)>key(row));
      obj.inbound.splice(index<0?obj.inbound.length:index,0,row);
    }
    if (obj.inbound.some(r=>live.get(key(r))?.readerDomain!==id || !remaining.delete(key(r))))
      throw Error('契约重算后仍有漂移');
    if (gone.length || fresh.length) output.push({file,before,next:render(),removed:gone,added:fresh});
  }
  if (remaining.size) throw Error('契约重算后漏登');
  if (cutFiles) {
    checkCut();
    for (const {file,before} of books.values()) if (read(root,file)!==before) throw Error('契约取证期间前像已变 '+file);
  }
  return output;
}

module.exports = { publish, contractEdges, contractRemovals };
