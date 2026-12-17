#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = process.env.TENONRAIL_ROOT || path.resolve(__dirname, '..');
const CONFIG_DIR = 'regression/domains';
function configOf(domain) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, CONFIG_DIR, domain, 'deps-slice.json'), 'utf8'));
}
const CONFIGS = { messages: configOf('messages'), home: configOf('home'), player: configOf('player') };
const READ_RE = /\b(?:global|window)\.([A-Za-z_$][\w$]*)/g;
const WRITE_RE = /\b(?:global|window)\.([A-Za-z_$][\w$]*)\s*=/g;
function read(rel) {
  const base=process.env.TENONRAIL_SHIP_READ_ROOT && !path.relative(ROOT,process.env.TENONRAIL_SHIP_READ_ROOT)
    ? ROOT : require('../regression/lib/product-root.cjs').baseFor(ROOT,rel);
  return fs.readFileSync(path.join(base,rel),'utf8');
}
function names(src, re) { const out = []; let m; while ((m = re.exec(src))) { if (out.indexOf(m[1]) < 0) out.push(m[1]); } return out; }
function extract(src) { return { reads: names(src, READ_RE), writes: names(src, WRITE_RE) }; }
function versionOrder(cfg, load) { const src = load(cfg.versionList); const out = []; const re = /'([^']+\.js)'/g; let m; while ((m = re.exec(src))) out.push('content/' + m[1]); return out; }
function scan(domain, load=read) {
  domain = domain || 'messages';
  const cfg = CONFIGS[domain];
  const order = versionOrder(cfg, load);
  const files = [];
  const providerOf = {};
  const writerMap = {};
  cfg.files.forEach(function (rel) {
    const got = extract(load(rel));
    files.push({ file: rel, provides: got.writes.slice().sort(), requires: [], loadAfter: [] });
    got.writes.forEach(function (n) {
      if (!providerOf[n]) providerOf[n] = rel;
      if (!writerMap[n]) writerMap[n] = [];
      if (writerMap[n].indexOf(rel) < 0) writerMap[n].push(rel);
    });
  });
  files.forEach(function (f) {
    const got = extract(load(f.file));
    f.requires = got.reads.filter(function (n) { return f.provides.indexOf(n) < 0 && cfg.platform.indexOf(n) < 0; }).sort();
    got.reads.forEach(function (n) {
      const p = providerOf[n];
      if (p && p !== f.file && f.loadAfter.indexOf(p) < 0) f.loadAfter.push(p);
    });
    f.loadAfter.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
  });
  const sharedWriters = {};
  Object.keys(writerMap).sort().forEach(function (n) { if (writerMap[n].length > 1) sharedWriters[n] = writerMap[n].sort(); });
  const orderDebt = [];
  files.forEach(function (f) {
    f.loadAfter.forEach(function (dep) {
      if (order.indexOf(dep) >= order.indexOf(f.file)) orderDebt.push({ file: f.file, after: dep, reason: 'call-time' });
    });
  });
  orderDebt.sort(function (a, b) { return (a.file + a.after) < (b.file + b.after) ? -1 : 1; });
  return { version: 1, domain: cfg.domain, slice: cfg.slice, versionList: cfg.versionList, platform: cfg.platform.slice().sort(), sharedWriters: sharedWriters, orderDebt: orderDebt, files: files };
}
// 派生账只由本件重建。直写者只接收轮号和前像，不能替调用方写入任意 JSON。
function releaseOutput(root, rel, runId, expected) {
  const {gitAt}=require('./lib/tenonrail-project-git.cjs');
  const {readState,reconciliationNeed}=require('./lib/tenonrail-deploy-state.cjs');
  const paths=require('./lib/tenonrail-paths.cjs');
  const here=fs.realpathSync(root);
  const product=paths.projectHome();
  const name=/^regression\/domains\/([a-z][a-z0-9-]*)\/deps\.json$/.exec(rel)?.[1];
  const sha=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
  if (!/^[-\w]+$/.test(runId) || !/^[a-f0-9]{64}$/.test(expected)
    || fs.realpathSync(ROOT)!==here || fs.realpathSync(path.resolve(__dirname,'..'))!==here
    || !Object.hasOwn(CONFIGS,name) || require('../regression/local/domain-deps-'+name+'.cjs').generatedDomain!==name)
    throw Error('依赖生成器未登记或轮次路径不合规');
  const state=readState({strict:true});
  const gate='suite:domain-deps-'+name;
  if (state?.state!=='failed' || state.runId!==runId || !state.consoleRunId || !state.taskId
    || !state.reds?.some(r=>r.step==='qa_local' && r.gate===gate) || state.reds.some(r=>r.ownerStop)
    || reconciliationNeed(state).length || !/^[a-f0-9]{40}$/.test(state.shipProductHead))
    throw Error('依赖生成缺原失败轮或尚待核对');
  const book=require('./lib/tenonrail-console-bus.cjs').inspect();
  const request=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}');
  const project=paths.currentProject().project;
  if (book.readError || book.damagedLines.length || (state.project && project!==state.project)
    || request.taskId!==state.taskId || !book.rows.some(r=>r.kind==='running' && r.intentId==='release'
      && r.runId===state.consoleRunId && r.project===project && r.taskId===state.taskId))
    throw Error('依赖生成原项目或任务不符');
  const dir=path.join(here,'.tenonrail','release-repairs',runId);
  const record=key=>{
    const file=path.join(dir,key+'.json'), stat=fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink!==1 || fs.realpathSync(file)!==file || stat.size>65536)
      throw Error('依赖生成凭据路径异常');
    return JSON.parse(fs.readFileSync(file,'utf8'));
  };
  const anchor=sha(JSON.stringify([state.consoleRunId,state.shipReadHead,state.shipProductHead,state.reds]));
  const group=state.reds.length===1 ? 'generated' : 'group-'+sha(rel);
  const intent=record(group+'-intent');
  const git=(cwd,...args)=>{
    const r=gitAt(cwd,args);
    if (r.status!==0) throw Error('依赖生成读取冻结树失败');
    return r.stdout;
  };
  if (record('origin')!==anchor || intent.anchor!==anchor || intent.path!==rel || intent.source!==expected
      || intent.product!==state.shipProductHead || intent.before!==git(here,'rev-parse','HEAD').trim()
      || intent.product!==git(product,'rev-parse','HEAD').trim()
      || git(here,'status','--porcelain','--',rel,'scripts/tenonrail-domain-deps.cjs',CONFIG_DIR+'/'+name+'/deps-slice.json').trim())
    throw Error('依赖生成原轮、双树或前像已变化');
  const data=scan(name,file=>{
    if (!/^content\/[\w./-]+$/.test(file) || path.posix.normalize(file)!==file) throw Error('依赖声明越界');
    return git(product,'show',intent.product+':'+file);
  });
  const bytes=JSON.stringify(data,null,2)+'\n';
  if (sha(bytes)!==intent.sha || data.domain!==name) throw Error('依赖重建与原轮隔离复验内容不符');
  return bytes;
}

// 切片与选测共读同一份配置。变更版本列表也必须核对加载次序。
function affectedDomains(files) {
  const paths=new Set(files.map(file=>file.replace(/\\/g,'/')));
  return Object.keys(CONFIGS).filter(name=>{
    const cfg=CONFIGS[name];
    return paths.has(cfg.versionList) || cfg.files.some(file=>paths.has(file));
  });
}

function gitRead(root,...args) {
  const r=require('./lib/tenonrail-project-git.cjs').gitAt(root,args);
  if (r.status!==0) throw Error('切片依赖取证失败 '+args[0]);
  return r.stdout;
}

function committedFiles(root,sha) {
  return gitRead(root,'diff-tree','--no-commit-id','--no-renames','--name-only','-r','-z',sha)
    .split('\0').filter(Boolean).sort();
}

function cutIdentity(root,sha,files) {
  const paths=require('./lib/tenonrail-paths.cjs'), selected=paths.currentProject();
  const real=fs.realpathSync, here=real(ROOT), product=real(root);
  if (here!==real(path.resolve(__dirname,'..')) || here!==real(paths.archonHome())
      || product===here || !selected || product!==real(selected.projectHome) || product!==real(paths.projectHome())
      || [here,product].some(dir=>real(gitRead(dir,'rev-parse','--show-toplevel').trim())!==dir)
      || !/^[a-f0-9]{40}$/.test(sha)) throw Error('切片依赖项目或仓根不符');
  const [parent,subject]=gitRead(root,'show','-s','--format=%P%n%s',sha).split(/\r?\n/);
  if (!/^[a-f0-9]{40}$/.test(parent) || !/^落刀产品：.+/.test(subject)
      || !same(committedFiles(root,sha),files.slice().sort())) throw Error('切片依赖未绑定单父落刀提交与本刀范围');
  return {project:selected.project,parent,productSha:sha,machine:'tenonrail-domain-deps'};
}

// 只跟本刀文件读名的集合差。提供者、共享写、加载关系和顺序债不由登记程序批准。
function onlyCutReads(before,after,files) {
  const stable=graph=>({...graph,files:graph.files.map(row=>files.includes(row.file)?{...row,requires:[]}:row)});
  if (!same(stable(before),stable(after))) throw Error('超出本刀依赖读名范围，需独立核验 '+before.domain);
}

function cutGraph(root,domain,sha) {
  const cache=new Map();
  return scan(domain,file=>{
    if (!/^content\/[\w./-]+$/.test(file) || path.posix.normalize(file)!==file) throw Error('切片输入越界');
    if (!cache.has(file)) cache.set(file,gitRead(root,'show',sha+':'+file));
    return cache.get(file);
  });
}

function readDeclared(file) {
  const abs=path.join(ROOT,file), stat=fs.lstatSync(abs);
  if (!stat.isFile() || stat.nlink!==1 || fs.realpathSync(abs)!==abs) throw Error('切片声明路径不安全 '+file);
  return fs.readFileSync(abs,'utf8');
}

function cutPlan(root,domain,identity,files,head,dirty) {
  const dir=CONFIG_DIR+'/'+domain+'/', file=dir+'deps.json';
  const cfg=JSON.parse(gitRead(ROOT,'show',head+':'+dir+'deps-slice.json'));
  if (!same(CONFIGS[domain],cfg) || cfg.domain!==domain) throw Error('切片登记已变 '+domain);
  const old=cutGraph(root,domain,identity.parent), fresh=cutGraph(root,domain,identity.productSha);
  onlyCutReads(old,fresh,files);
  const render=data=>JSON.stringify(data,null,2)+'\n';
  const parent=render(old), child=render(fresh), base=gitRead(ROOT,'show',head+':'+file);
  const before=readDeclared(file), eol=before.includes('\r\n')?'\r\n':'\n';
  const next=child.replace(/\n/g,eol);
  if (!dirty && base===child && before===next) return null;
  if (base!==parent || parent===child || before!==(dirty?next:parent.replace(/\n/g,eol)))
    throw Error('切片声明与父图不符，保留原漂移 '+file);
  return {file,before,next};
}

function cutProof(row,identity,head) {
  const ledger=require('./lib/tenonrail-machine-ledger.cjs');
  const receipt=ledger.lastFor(ledger.readLedger(ROOT),row.file);
  return receipt?.action==='apply' && receipt.machineHead===head && receipt.hash===ledger.hashOfText(row.next)
    && Object.keys(identity).every(k=>receipt[k]===identity[k]);
}
function publishCut(row,identity,head) {
  const ledger=require('./lib/tenonrail-machine-ledger.cjs');
  const abs=path.join(ROOT,row.file);
  if (row.before!==row.next) {
    if (readDeclared(row.file)!==row.before) throw Error('切片声明写前变化');
    ledger.replaceTrackedText(abs,row.before,row.next);
    try {
      const receipt=ledger.record(ROOT,'apply',row.file,{...identity,machineHead:head,why:identity.machine});
      if (receipt?.hash!==ledger.hashOfText(row.next)) throw Error('切片写账未核实');
    } catch (error) {
      if (readDeclared(row.file)===row.next) ledger.replaceTrackedText(abs,row.next,row.before);
      throw error;
    }
  }
  if (readDeclared(row.file)!==row.next || !cutProof(row,identity,head)) throw Error('切片声明缺同源凭据 '+row.file);
}

function cutDependencies(root,product) {
  const {sha,files}=product;
  const domains=affectedDomains(files);
  if (!domains.length) return [];
  const identity=cutIdentity(root,sha,files), head=gitRead(ROOT,'rev-parse','HEAD').trim();
  const inputs=domains.flatMap(name=>CONFIGS[name].files.concat(CONFIGS[name].versionList));
  const targets=domains.map(name=>CONFIG_DIR+'/'+name+'/deps.json');
  const scope=['scripts/tenonrail-domain-deps.cjs',...domains.map(name=>CONFIG_DIR+'/'+name+'/deps-slice.json'),...targets];
  const status=(cwd,paths)=>gitRead(cwd,'status','--porcelain=v1','--no-renames','--untracked-files=all','-z','--',...paths)
    .split('\0').filter(Boolean);
  const verify=revision=>{
    if (gitRead(root,'rev-parse','HEAD').trim()!==sha || status(root,inputs).length
        || gitRead(ROOT,'rev-parse','HEAD').trim()!==revision) throw Error('切片依赖取证期间双仓已变');
    const changes=status(ROOT,scope);
    if (changes.some(line=>!line.startsWith(' M ') || !targets.includes(line.slice(3))))
      throw Error('切片登记、生成器或暂存面已有改动');
    return changes.map(line=>line.slice(3)).sort();
  };
  const dirty=verify(head);
  const rows=domains.map((name,i)=>cutPlan(root,name,identity,files,head,dirty.includes(targets[i]))).filter(Boolean);
  if (!same(verify(head),dirty) || rows.some(row=>dirty.includes(row.file) && !cutProof(row,identity,head)))
    throw Error('切片依赖前像已变或缺原刀凭据');
  if (!rows.length) return [];
  for (const row of rows) publishCut(row,identity,head);
  const named=rows.map(row=>row.file).sort();
  if (!same(verify(head),named) || rows.some(row=>readDeclared(row.file)!==row.next || !cutProof(row,identity,head)))
    throw Error('切片依赖入库前已变');
  const {runProducerIntake,atHead}=require('./tenonrail-island-onboard.cjs');
  const result=runProducerIntake(ROOT,named);
  const end=gitRead(ROOT,'rev-parse','HEAD').trim();
  if (!result.ok || gitRead(ROOT,'show','-s','--format=%P',end).trim()!==head
      || !same(committedFiles(ROOT,end),named) || verify(end).length
      || rows.some(row=>readDeclared(row.file)!==row.next || !atHead(ROOT,path.join(ROOT,row.file),row.next)))
    throw Error('切片依赖尚未核实独立入库 '+named.join(','));
  return named;
}

function selfCheckCut() {
  const assert=require('node:assert/strict');
  const {files,versionList}=CONFIGS.home;
  assert.deepEqual(affectedDomains(['content/css/demo.css']),[]);
  assert.deepEqual(affectedDomains([files[0].replace(/\//g,'\\'),versionList]),['home']);
  assert.ok(affectedDomains([versionList]).includes('home'));
  const load=(file)=>file===versionList?files.map(p=>"'"+p.slice(8)+"'").join(','):'';
  const base=scan('home',load);
  const change=text=>scan('home',file=>file===files[0]?text:load(file));
  const reads=change('global.SdyHomeLaneHold;');
  onlyCutReads(base,reads,[files[0]]);
  onlyCutReads(reads,base,[files[0]]);
  assert.throws(()=>onlyCutReads(base,reads,[files[1]]),/读名/);
  assert.throws(()=>onlyCutReads(base,change('global.NewProvider = 1;'),files),/读名/);
  assert.throws(()=>onlyCutReads(base,{...reads,sharedWriters:{X:files}},files),/读名/);
  assert.throws(()=>onlyCutReads(base,{...reads,orderDebt:[{file:files[0]}]},files),/读名/);
  console.log('[OK] 本刀切片、版本清单、读名增删及越界反例');
}

function outOf(domain) { return path.join(ROOT, 'regression', 'domains', domain, 'deps.json'); }
function readDeps(domain) { try { return JSON.parse(fs.readFileSync(outOf(domain), 'utf8')); } catch (e) { return null; } }
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function check(domain) {
  domain = domain || 'messages';
  const decl = readDeps(domain);
  const fresh = scan(domain);
  const fails = [];
  if (!decl) fails.push('声明读不到：regression/domains/' + domain + '/deps.json（开刀轮跑 --write）');
  else {
    if (decl.version !== 1) fails.push('version 不是 1');
    if (decl.domain !== fresh.domain) fails.push('domain 不符');
    if (!same(decl.files, fresh.files)) fails.push('files 与现扫不一致');
    if (!same(decl.sharedWriters, fresh.sharedWriters)) fails.push('sharedWriters 与现扫不一致');
    if (!same(decl.orderDebt, fresh.orderDebt)) fails.push('orderDebt 与现扫不一致');
    if (!same(decl.platform, fresh.platform)) fails.push('platform 与现扫不一致');
  }
  if (fails.length) { fails.forEach(function (x) { console.log('[FAIL] ' + x); }); process.exit(1); }
  console.log('[OK] ' + fresh.domain + ' 切片依赖声明一致：' + fresh.files.length + ' 件，共享写 ' + Object.keys(fresh.sharedWriters).length + ' 名，顺序债 ' + fresh.orderDebt.length + ' 条');
}
function write(domain) {
  domain = domain || 'messages';
  const data = scan(domain);
  const out = outOf(domain);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(data, null, 2) + '\n');
  console.log('[OK] 已写 regression/domains/' + domain + '/deps.json：' + data.files.length + ' 件，共享写 ' + Object.keys(data.sharedWriters).length + ' 名，顺序债 ' + data.orderDebt.length + ' 条');
}
function main() {
  const args = process.argv.slice(2);
  if (args.includes('--self-check')) return selfCheckCut();
  const domainArg = args.filter(function (a) { return a.indexOf('--domain=') === 0; })[0];
  const domain = domainArg ? domainArg.slice('--domain='.length) : 'messages';
  if (!CONFIGS[domain]) { console.error('[FAIL] 未知域：' + domain); process.exit(2); }
  if (args.indexOf('--write') >= 0) return write(domain);
  if (args.indexOf('--json') >= 0) return process.stdout.write(JSON.stringify(scan(domain), null, 2) + '\n');
  return check(domain);
}
if (require.main === module) main();
module.exports = { affectedDomains, cutDependencies, releaseOutput, scan: scan, extract: extract, configOf: configOf, CONFIGS: CONFIGS, SLICE: CONFIGS.messages.files, PLATFORM: CONFIGS.messages.platform, VERSION_LIST: CONFIGS.messages.versionList };
