'use strict';

/**
 * 实施方案 · 交付／落刀后自动点名入库（2026-11-20）
 * 纪律仍走 scripts/tenonrail-commit.cjs（禁 git add -A、幻影件拒、--allow-doc）。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');

function norm(p) { return String(p || '').replace(/\\/g, '/'); }
function abs(rel) { return path.isAbsolute(rel) ? rel : path.join(ROOT, norm(rel)); }

function reviewRel(planRel) {
  const bn = path.basename(norm(planRel), '.md');
  return 'docs/wip/' + bn + '-review.md';
}

function receiptRel(planRel) {
  const rec = require('./tenonrail-deliver-receipt.cjs');
  return norm(path.relative(ROOT, rec.receiptPath(planRel)));
}

function hygieneReal() {
  const c = require('../tenonrail-git-hygiene.cjs').classify();
  const out = {};
  (c.real || []).forEach(function (r) { out[norm(r.path)] = 1; });
  (c.untracked || []).forEach(function (p) { out[norm(p)] = 1; });
  /* 新建件进暂存后 classify 只进 staged、不进 real/untracked（2026-11-20 hero-heart 实测）；
     交付点名若不收录 staged，commitAfterDeliver 只交稿不交套件 → 主人看见「自动入库没实现」。 */
  (c.staged || []).forEach(function (p) { out[norm(p)] = 1; });
  return Object.keys(out);
}

/** 自测回归表里裸写的套件路径（无反引号），与 pathsInMd 互补。 */
function suitePathsInMd(md) {
  const re = /\b((?:regression\/local\/[A-Za-z0-9_.-]+\.cjs))\b/g;
  const out = [];
  let m;
  while ((m = re.exec(String(md || '')))) {
    const p = norm(m[1]);
    if (out.indexOf(p) < 0) out.push(p);
  }
  return out;
}

function regressionBundleAllow(allow) {
  const hasLocal = Object.keys(allow).some(function (p) { return /^regression\/local\/[A-Za-z0-9_.-]+\.cjs$/.test(p); });
  if (!hasLocal) return;
  ['regression/run.cjs', 'regression/ci-subset.json', 'regression/suite-labels.json',
    'docs/wip/_机器写账.jsonl'].forEach(function (p) {
    if (fs.existsSync(abs(p))) allow[p] = 1;
  });
}

function pathsInMd(md, pred) {
  const re = /`((?:content|api|includes|mobile|scripts|regression|docs)[^`]{2,200})`/g;
  const out = [];
  let m;
  while ((m = re.exec(String(md || '')))) {
    const p = norm(m[1].split(':')[0]);
    if (pred(p) && out.indexOf(p) < 0) out.push(p);
  }
  return out;
}

function buildWriteAllow(planRel) {
  const plan = norm(planRel);
  let md = '';
  try { md = fs.readFileSync(abs(plan), 'utf8'); } catch (e) { return { ok: false, code: 2, why: '读不到稿' }; }
  const allow = {};
  [plan, reviewRel(plan), receiptRel(plan)].forEach(function (p) {
    if (p && fs.existsSync(abs(p))) allow[p] = 1;
  });
  pathsInMd(md, function (p) {
    return /^regression\/local\//.test(p) || /^scripts\//.test(p) || /^docs\/plan-exec\//.test(p);
  }).forEach(function (p) { allow[p] = 1; });
  suitePathsInMd(md).forEach(function (p) { allow[p] = 1; });
  try {
    require('./tenonrail-plan-cut-guard.cjs').parseGateList(md).forEach(function (p) { allow[p] = 1; });
  } catch (eG) { /* */ }
  regressionBundleAllow(allow);
  return { ok: true, allow: allow, phase: 'write' };
}

function collectWriteFiles(planRel) {
  const b = buildWriteAllow(planRel);
  if (!b.ok) return b;
  const cHy = require('../tenonrail-git-hygiene.cjs').classify();
  const phantom = {};
  (cHy.phantom || []).forEach(function (p) { phantom[norm(p)] = 1; });
  const files = hygieneReal().filter(function (f) { return b.allow[f] && !phantom[f]; });
  return { ok: true, files: files, phase: 'write' };
}

function allowMapForPhase(planRel, phase) {
  const b = phase === 'write' ? buildWriteAllow(planRel) : buildCutAllow(planRel);
  if (!b.ok) return b;
  return { ok: true, allow: b.allow, phase: phase };
}

function assertFilesAllowedForPlan(planRel, phase, files) {
  const map = allowMapForPhase(planRel, phase);
  if (!map.ok) return { ok: false, blocked: files.slice(), why: map.why || '读稿失败' };
  const blocked = [];
  (files || []).forEach(function (f) {
    const p = norm(f);
    if (!map.allow[p]) blocked.push(p);
  });
  if (blocked.length) return { ok: false, blocked: blocked };
  return { ok: true, allow: map.allow };
}

function buildCutAllow(planRel) {
  const plan = norm(planRel);
  let md = '';
  try { md = fs.readFileSync(abs(plan), 'utf8'); } catch (e) { return { ok: false, code: 2, why: '读不到稿' }; }
  const cg = require('./tenonrail-plan-cut-guard.cjs');
  const allow = {};
  [plan, reviewRel(plan), receiptRel(plan), 'docs/鲁班锁-行为表.md', 'docs/wip/_机器写账.jsonl'].forEach(function (p) {
    if (p && fs.existsSync(abs(p))) allow[p] = 1;
  });
  cg.parseProductList(md).forEach(function (p) { allow[p] = 1; });
  cg.parseGateList(md).forEach(function (p) { allow[p] = 1; });
  suitePathsInMd(md).forEach(function (p) { allow[p] = 1; });
  regressionBundleAllow(allow);
  [
    'scripts/tenonrail-kickoff-cut.cjs', 'scripts/lib/tenonrail-kickoff-cut.cjs',
    'scripts/lib/tenonrail-plan-commit.cjs',
    'scripts/lib/tenonrail-machine-ledger.cjs',
    'scripts/lib/tenonrail-plan-exec-readback.cjs', 'scripts/lib/tenonrail-plan-post-cut-cites.cjs',
    'regression/suite-labels.json',
    'regression/local/kickoff-cut.cjs', 'regression/local/sdynativeplayerengine-heart.cjs',
  ].forEach(function (p) {
    if (fs.existsSync(abs(p))) allow[p] = 1;
  });
  pathsInMd(md, function (p) { return /^regression\//.test(p); }).forEach(function (p) { allow[p] = 1; });
  try {
    const sv = require('./tenonrail-shell-version.cjs');
    [sv.GRADLE_REL, 'includes/tenonrail_app_version.php',
      'regression/local/iron-rules.cjs', 'regression/local/ship-spec-lock.cjs',
      'regression/ci-subset.json'].forEach(function (p) { allow[p] = 1; });
  } catch (eSv) { /* */ }
  const execRel = require('./tenonrail-plan-exec-log.cjs').execLogRel(plan);
  if (execRel && fs.existsSync(abs(execRel))) allow[norm(execRel)] = 1;
  return { ok: true, allow: allow, phase: 'cut' };
}

function machineCutPath(file, split) {
  if (!split) return true;
  // 拆仓后即使机器索引还跟踪着产品镜像，也只能由产品仓接收本稿声明的产品文件。
  return !require('./tenonrail-paths.cjs').isProductPath(file);
}

function collectCutFiles(planRel) {
  const b = buildCutAllow(planRel);
  if (!b.ok) return b;
  const cHy = require('../tenonrail-git-hygiene.cjs').classify();
  const phantom = {};
  (cHy.phantom || []).forEach(function (p) { phantom[norm(p)] = 1; });
  const home = require('./tenonrail-paths.cjs').projectHome();
  const split = !!home && path.relative(ROOT, home) !== '';
  const files = hygieneReal().filter(function (f) { return b.allow[f] && !phantom[f] && machineCutPath(f,split); });
  return { ok: true, files: files, phase: 'cut' };
}

function productFilesForCut(planRel) {
  const rel=norm(planRel);
  if (!/^docs\/wip\/.+\.md$/.test(rel) || path.posix.normalize(rel)!==rel) throw Error('落刀稿须为机器仓规范路径');
  const md=fs.readFileSync(abs(rel),'utf8');
  const files=require('./tenonrail-plan-cut-guard.cjs').parseProductList(md);
  return { md, files:[...new Set(files)] };
}

function assertProductFilesForCut(planRel,files) {
  try {
    const root=require('./tenonrail-paths.cjs').projectHome();
    const {md,files:allowed}=productFilesForCut(planRel);
    if (!root || path.resolve(root)===path.resolve(ROOT) || !files.length
        || files.some(f=>path.posix.normalize(f)!==f || !allowed.includes(f))) return {ok:false,why:'产品仓入库仅接本稿点名产品件'};
    const fails=[];
    require('./tenonrail-knife-machine.cjs').assertApplied(md,fails,root);
    if (!fails.length) independentCut(root,files);
    return fails.length ? {ok:false,why:fails.slice(0,3).join('；')} : {ok:true};
  } catch (error) { return {ok:false,why:error.message}; }
}

// 重入只认既有的同一笔提交。产品件重新变脏时严禁再次交给 seal。
function canReuseProduct(expected,changed,head) {
  return changed.length===0 && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(expected) && head===expected;
}

// 独立项目不得借用鲁班锁的质量表、切片、契约和正锁。小范围替换按本项目 Git 父树逐项核实。
// 只接依赖、补丁、函数规模和行数均不变的既有 JS 文件。其他变动须先具备本项目的派生账。
function independentCut(root,files,product) {
  const paths=require('./tenonrail-paths.cjs'), selected=paths.currentProject();
  if (!selected || selected.project==='tenonrail' || !files.some(f=>f.startsWith('content/'))) return null;
  const graph=require('../tenonrail-dep-graph.cjs');
  const profile=graph.registeredGraph();
  if (!profile || profile.project!==selected.project || path.relative(root,paths.projectHome()))
    throw Error('独立项目 content 交付缺少本项目依赖图登记');
  const git=(...args)=>{
    const result=require('./tenonrail-project-git.cjs').gitAt(root,['--no-replace-objects','--literal-pathspecs',...args]);
    if (result.status!==0) throw Error('独立项目 Git 取证失败 '+args[0]);
    return result.stdout;
  };
  const names=str=>str.split('\0').filter(Boolean).sort();
  const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  if (!files.length || files.some(f=>!/^content\/.+\.js$/i.test(f) || !contractInput(f) ||
      path.posix.normalize(f)!==f || f.includes('\\') || /[\r\n\0]/.test(f)))
    throw Error('独立项目需要本项目支持的 JS 替换清单');
  const domains=require('../tenonrail-domain-deps.cjs').affectedDomains(files);
  if (domains.length) throw Error('独立项目与在册切片路径重合，需独立切片登记');
  if (path.relative(fs.realpathSync.native(root),fs.realpathSync.native(git('rev-parse','--show-toplevel').trim())))
    throw Error('独立项目 Git 根不符');
  const head=git('rev-parse','HEAD').trim();
  const dirty=names(git('status','--porcelain=v1','--no-renames','--untracked-files=all','--ignored','-z','--','content'));
  const listed=files.slice().sort(),landed=!!product || !dirty.length;
  if (product && (head!==product.sha || dirty.length)) throw Error('独立项目提交指针或输入已变');
  let parent=head;
  if (landed) {
    const parents=git('rev-list','--parents','-n1',head).trim().split(' ');
    if (parents.length!==2 || !equal(names(git('diff-tree','--no-commit-id','--name-only','--no-renames','-r','-z',head)),listed))
      throw Error('独立项目提交与点名范围不一致');
    parent=parents[1];
  } else if (!equal(dirty,listed.map(f=>' M '+f))) throw Error('独立项目 content 含未归属输入');
  const q=require('./tenonrail-quality-metrics.cjs');
  const before=Object.create(null),after=Object.create(null),oldMetrics={},newMetrics={},artifacts=[];
  for(const file of listed){
    const target=path.resolve(root,file), stat=fs.lstatSync(target);
    if (!stat.isFile() || stat.nlink!==1 || path.relative(target,fs.realpathSync.native(target)) ||
        !/^100(?:644|755) blob /.test(git('ls-tree',parent,'--',file))) throw Error('独立项目文件身份不符 '+file);
    const old=git('show',parent+':'+file).replace(/\r\n/g,'\n');
    const text=fs.readFileSync(target,'utf8').replace(/\r\n/g,'\n');
    if (old===text || landed && git('show',head+':'+file).replace(/\r\n/g,'\n')!==text)
      throw Error('独立项目替换内容与提交不符 '+file);
    before[file]={dirty:true,text:old};
    after[file]={dirty:true,text};
    oldMetrics[file]=q.measureSource(old,file);
    newMetrics[file]=q.measureSource(text,file);
    artifacts.push({file,before:hash(old),after:hash(text),quality:newMetrics[file]});
  }
  const fails=q.checkRatchet({head:{files:oldMetrics},work:{files:oldMetrics},measured:newMetrics,rels:listed});
  if (fails.length || !equal(oldMetrics,newMetrics)) throw Error('独立项目质量或行号变化需独立基线 '+fails.join('；'));
  const left=graph.previewCut(root,before), right=graph.previewCut(root,after);
  if (!left?.ok || !right?.ok || !left.summary?.contractSha256 || !equal(left.summary,right.summary) ||
      head!==git('rev-parse','HEAD').trim()) throw Error('独立项目依赖或契约变化需独立登记');
  return {project:selected.project,parent,artifacts,domains,contractSha256:left.summary.contractSha256,
    profileSha256:hash(JSON.stringify(profile))};
}

function commitProductCut(planRel,root,files,expectedProductSha) {
  const git=args=>spawnSync('git',args,{cwd:root,encoding:'utf8'});
  const status=require('../tenonrail-git-hygiene.cjs').classify({root});
  const outstanding=new Set(status.real.map(item=>item.path).concat(status.untracked,status.staged));
  const changed=files.filter(f=>outstanding.has(f));
  const title='落刀产品：'+path.basename(norm(planRel),'.md');
  if (!changed.length || expectedProductSha) {
    const head=git(['rev-parse','HEAD']);
    if (expectedProductSha && (head.status!==0 || !canReuseProduct(expectedProductSha,changed,head.stdout.trim())))
      return {ok:false,code:7,why:'续接产品提交不符或产品件重新变脏，禁止二次提交'};
    const subject=git(['log','-1','--format=%s']);
    const diff=git(['diff-tree','--root','--no-commit-id','--no-renames','--name-only','-r','-z','HEAD']);
    const committed=String(diff.stdout || '').split('\0').filter(Boolean);
    if (head.status===0 && subject.status===0 && subject.stdout.trim()===title && diff.status===0
        && committed.length && committed.every(f=>files.includes(f)) && assertProductFilesForCut(planRel,committed).ok) {
      const sha=head.stdout.trim(),project=require('./tenonrail-paths.cjs').currentProject()?.project;
      let log;
      try {log=require('../tenonrail-worklog.cjs').logProductCommit(root,project,sha,{expectedProductSha});}
      catch (error) {log={ok:false,why:error.message};}
      if (!log.ok) return {ok:false,code:3,productSha:sha,worklogPending:true,
        why:'产品已提交，工作留痕未完成：'+(log.why||'工作账写入失败')};
      return {ok:true,sha,files:committed,reused:true};
    }
    return {ok:false,code:2,why:'产品仓无本稿可确认的修改或提交'};
  }
  const args=['scripts/tenonrail-seal-commit.cjs','--intent=explicit','--apply','--target-product',
    '--seal-authority=plan-cut','--plan='+norm(planRel),'--message='+title];
  changed.forEach(f=>args.push('--file='+f));
  // 从产品目录起步时，收口脚本的 cwd 切回机器根。先固定与实际提交根一致的登记项目。
  const paths=require('./tenonrail-paths.cjs');
  const selected=paths.currentProject()?.project;
  const home=selected && paths.projectHome(selected);
  if (!home || path.relative(root,home)) return {ok:false,code:2,why:'落刀项目与产品提交根不一致'};
  const result=spawnSync(process.execPath,args,{cwd:ROOT,env:{...process.env,TENONRAIL_PROJECT:selected},
    encoding:'utf8',maxBuffer:16*1024*1024});
  const out=String(result.stdout || '')+String(result.stderr || '');
  const short=/\[commit\] 已提交 ([a-f0-9]+)/.exec(out)?.[1];
  const head=git(['rev-parse','HEAD']);
  const sha=head.stdout.trim();
  const pending=/^\[工作留痕\] ([a-f0-9]{40,64}) (产品已提交，工作留痕未完成：.*)$/m.exec(out);
  if (result.status===3 && head.status===0 && short && sha.startsWith(short) && pending?.[1]===sha)
    return {ok:false,code:3,productSha:sha,worklogPending:true,why:pending[2],out};
  return result.status===0 && head.status===0 && short && sha.startsWith(short)
    ? {ok:true,sha,files:changed} : {ok:false,code:result.status || 1,why:'点名产品入库未取得提交回执',out};
}

// 只比较本刀产品提交的两棵树。按机器仓已入库的正锁定位，不能拿工作树中的异稿补账。
function heartUpdate(source, pairs) {
  const { movedHeartAnchors } = require('./tenonrail-draft-fill-heart.cjs');
  const next = pairs.reduce((suite,pair)=>movedHeartAnchors({...pair,suite}),source);
  // 直写授权仅覆盖本刀行号，正文、断言、引文、文件名均须逐字不变。
  const mask = text => text.replace(/:(\d+)(?=\s+原文仍在（正锁）)/g,':#');
  if (typeof next!=='string' || mask(source)!==mask(next)) throw Error('正锁跟行越出行号范围');
  return next;
}

function cutHeartAnchors(root, product) {
  const {gitAt}=require('./tenonrail-project-git.cjs');
  const read=(cwd,args,allowEmpty=false)=>{
    const r=gitAt(cwd,args);
    if (allowEmpty && r.status===1 && !r.stdout && !r.stderr) return '';
    if (r.status!==0) throw Error('正锁跟行取证失败 '+args[0]);
    return r.stdout;
  };
  const {sha,files}=product;
  const verify=()=>{
    if (!/^[0-9a-f]{40,64}$/.test(sha) || read(root,['rev-parse','HEAD']).trim()!==sha)
      throw Error('正锁跟行时产品提交已变');
    read(root,['--literal-pathspecs','diff','--quiet',sha,'--',...files]);
  };
  verify();
  const paths=read(root,['diff-tree','--no-renames','--diff-filter=M','--name-only','--no-commit-id','-r','-z',sha])
    .split('\0').filter(Boolean);
  if (!paths.length) return [];
  if (paths.some(p=>!files.includes(p))) throw Error('正锁跟行超出本刀清单');
  const parent=read(root,['rev-parse',sha+'^']).trim();
  const head=read(ROOT,['rev-parse','HEAD']).trim();
  const hits=read(ROOT,['grep','-zlF',...paths.flatMap(f=>['-e',f+':']),head,'--','regression/local/*-heart.cjs'],true)
    .split('\0').filter(Boolean);
  const pairs=new Map(), edits=[];
  for (const hit of hits) {
    const rel=hit.slice(head.length+1);
    if (!/^regression\/local\/[\w.-]+-heart\.cjs$/.test(rel)) throw Error('正锁套件路径异常 '+rel);
    const source=read(ROOT,['show',hit]);
    if (!source.includes('原文仍在')) continue;
    const relevant=paths.filter(f=>source.includes(f+':'));
    for (const productFile of relevant) {
      if (!pairs.has(productFile)) pairs.set(productFile,{productFile,
        before:read(root,['show',parent+':'+productFile]),after:read(root,['show',sha+':'+productFile])});
    }
    const input=relevant.map(f=>pairs.get(f));
    if (heartUpdate(source,input)===source) continue;
    const file=abs(rel);
    if (!fs.lstatSync(file).isFile() || read(ROOT,['status','--porcelain','--',rel]).trim())
      throw Error('待跟行套件有其他改动，保留现场 '+rel);
    const disk=fs.readFileSync(file,'utf8');
    if (disk.replace(/\r\n/g,'\n')!==source.replace(/\r\n/g,'\n')) throw Error('正锁前像不符 '+rel);
    const content=heartUpdate(disk,input);
    const expectSource=require('node:crypto').createHash('sha256').update(disk).digest('hex');
    edits.push({path:rel,content,expectSource,why:'本刀产品 '+sha+' 仅跟随正锁行号'});
  }
  if (!edits.length) return [];
  const frozen=JSON.parse(fs.readFileSync(abs('regression/local/old-suite-freeze.json'),'utf8')).files;
  if (edits.some(e=>Object.hasOwn(frozen,e.path) ||
      require('./tenonrail-plan-suite-keep.cjs').OLD.includes(path.basename(e.path,'.cjs')))) throw Error('正锁跟行命中冻结套件');
  return edits.map(edit=>{
    verify();
    const result=require('./tenonrail-machine-edit.cjs').machineEdit(edit);
    if (!result.ok || !result.seal?.sha || !result.files?.includes(edit.path)
      || !require('../tenonrail-island-onboard.cjs').atHead(ROOT,abs(edit.path),edit.content))
      throw Error('正锁跟行尚未入库 '+edit.path+' '+(result.why || '未取得同文提交'));
    verify();
    const machineSha=read(ROOT,['rev-parse','HEAD']).trim();
    if (!/^[a-f0-9]{7,64}$/.test(result.seal.sha) || !machineSha.startsWith(result.seal.sha))
      throw Error('正锁入库回执与当前机器提交不符 '+edit.path);
    return {path:edit.path,sha:machineSha};
  });
}

// 与 dep-graph 的 walk / loadClassicScripts 同范围。判断用实际产品提交，不能用稿上宣称的清单。
function contractInput(rel) {
  return require('./tenonrail-machine-scope.cjs').contractInputs([rel]).length>0;
}
const CONTRACT_BOOK=/^regression\/domains\/[\w-]+\/contracts\.json$/;

function contractRequests(rows,product,dirty,disk) {
  const targets=new Set(rows.map(r=>r.file));
  if (targets.size!==rows.length || dirty.some(file=>!targets.has(file)))
    throw Error('契约存在其他来源改动，保留现场');
  return rows.map(({file,before,next,removed,added})=>{
    const evidence=removed.concat(added);
    if (!CONTRACT_BOOK.test(file) || before===next || !evidence.length
        || evidence.some(e=>e.sourceSha!==product.sha || !product.files.includes(e.reader)))
      throw Error('契约不属于本刀 '+file);
    const text=disk(file);
    const expected=dirty.includes(file)?next:before;
    const lf=s=>s.replace(/\r\n/g,'\n');
    if (lf(text)!==lf(expected)) throw Error('本刀契约原件或续交字节不符 '+file);
    return {file,before:text,next:text.includes('\r\n')?lf(next).replace(/\n/g,'\r\n'):lf(next)};
  });
}

// 只有上次生成已落盘、同文入库中断才需要冻住双树重算。
// 不能拿脏表直接对照新图，否则会误认“已对齐”，或把别人的登记连带收走。
function cutContracts(root,product) {
  if (!product.files.some(contractInput)) return [];
  const {gitAt}=require('./tenonrail-project-git.cjs');
  const git=(cwd,...args)=>{
    const r=gitAt(cwd,args);
    if (r.status!==0) throw Error('本刀契约取证失败 '+args[0]);
    return r.stdout;
  };
  const status=(cwd,...files)=>git(cwd,'status','--porcelain=v1','--no-renames','--untracked-files=all','-z','--',...files)
    .split('\0').filter(Boolean);
  const scope=['regression/domains/*/contracts.json','regression/domains/path-map.json','regression/domains/builtin-globals.json',
    'scripts/tenonrail-dep-graph.cjs','regression/lib/product-root.cjs','scripts/lib/tenonrail-domain-book-output.cjs'];
  const checkProduct=()=>{
    if (git(root,'rev-parse','HEAD').trim()!==product.sha || status(root,'content').some(line=>contractInput(line.slice(3))))
      throw Error('产品提交或依赖图输入已变，禁止跟账');
  };
  checkProduct();
  const head=git(ROOT,'rev-parse','HEAD').trim();
  const changes=status(ROOT,...scope);
  const dirty=changes.map(line=>line.slice(3));
  const read=file=>{
    const dest=abs(file), stat=fs.lstatSync(dest);
    if (!stat.isFile() || stat.nlink!==1 || fs.realpathSync(dest)!==dest) throw Error('契约路径异常 '+file);
    return fs.readFileSync(dest,'utf8');
  };
  if (changes.some(line=>!line.startsWith(' M ') || !CONTRACT_BOOK.test(line.slice(3))))
    throw Error('契约输入或暂存面已有改动');
  const producer=require('./tenonrail-domain-book-output.cjs');
  let rows;
  if (dirty.length) {
    const ledger=require('./tenonrail-machine-ledger.cjs');
    const last=new Map(ledger.readLedger(ROOT).map(r=>[r.path,r]));
    if (dirty.some(file=>last.get(file)?.machine!=='contract-autofill' || last.get(file).action!=='apply'
        || last.get(file).hash!==ledger.hashOfText(read(file)))) throw Error('契约缺同源写入回执，保留现场');
    const snapshot=require('./tenonrail-ship-read-snapshot.cjs');
    const mat=snapshot.materialize({root:ROOT,sha:head,productSha:product.sha,purpose:'verification',
      runId:'cut-contract-'+require('node:crypto').randomUUID()});
    try {
      if (!mat.ok || !mat.wt || mat.sha!==head || mat.productSha!==product.sha)
        throw Error('契约续交未取得原双树 '+(mat.why||''));
      rows=producer.contractRemovals(mat.wt,mat.wt,product.sha,{gitRoot:root,cutFiles:product.files});
    } finally { if (mat.wt) snapshot.teardown({root:ROOT,wt:mat.wt}); }
  } else rows=producer.contractRemovals(ROOT,root,product.sha,{cutFiles:product.files});
  const requests=contractRequests(rows,product,dirty,read);
  checkProduct();
  if (git(ROOT,'rev-parse','HEAD').trim()!==head || JSON.stringify(status(ROOT,...scope))!==JSON.stringify(changes))
    throw Error('契约取证期间机器前像已变');
  if (!requests.length) return [];
  const sealed=producer.publish(ROOT,'contract-autofill',requests);
  checkProduct();
  if (sealed.length!==requests.length || requests.some(r=>!sealed.includes(r.file)) || status(ROOT,...scope).length)
    throw Error('本刀契约未全部入库');
  return sealed;
}

// 以产品提交的真实差异分流。只跟进可证明的派生件，架构预算、断言和加载顺序仍由原判据裁定。
function syncCut(root, product, dep, quality, contracts, hearts, independent) {
  const {sha,files}=product;
  const sync=product.sync={version:1,productSha:sha,files:files.slice().sort(),resumed:!!product.reused,
    complete:false,stage:'scope',contractInput:files.some(contractInput),
    versionLists:files.some(f=>/^content\/version-lists\/[^/]+\.php$/.test(f))};
  sync.dependencyDomains=dep.affectedDomains(files);
  if (independent) {
    sync.stage='project';
    const proof=independentCut(root,files,product);
    if (!proof || JSON.stringify(proof)!==JSON.stringify(independent) || sync.versionLists || sync.dependencyDomains.length)
      throw Error('独立项目提交前后核对不一致');
    // 仅允许父子两次实测均确认没有派生差异的独立项目。保留产品级证据，不碰他项的表。
    sync.independent=proof;
    sync.qualityHash=product.qualityHash=null;
    sync.dependencyFiles=[];
    sync.contractFiles=product.contractFiles=[];
    sync.heartCommits=product.heartCommits=[];
  } else {
    sync.stage='quality';
    sync.qualityHash=product.qualityHash=quality(ROOT,root,product);
    sync.stage='dependencies';
    sync.dependencyFiles=dep.cutDependencies(root,product);
    sync.stage='contracts';
    sync.contractFiles=product.contractFiles=contracts(root,product);
    sync.stage='anchors';
    sync.heartCommits=product.heartCommits=hearts(root,product);
  }
  if (!Array.isArray(sync.dependencyFiles) || !Array.isArray(sync.contractFiles) || !Array.isArray(sync.heartCommits)
      || !Array.isArray(sync.dependencyDomains) || (sync.qualityHash!==null && !/^[a-f0-9]{16}$/.test(sync.qualityHash)))
    throw Error('本刀跟账结果不完整');
  sync.complete=true;
  sync.stage='verified';
  return sync;
}

// 直写正锁是一笔提交、多条凭据。只认本刀连续提交中实际随行的三轨表，不能凭追加段自报。
function cutHeartPins(sync,git) {
  const rail='regression/manifests/ship-rail.json', pins=[], seen=new Set();
  for (const {path:file,sha} of sync.heartCommits) {
    if (!/^[a-f0-9]{40}$/.test(sha) || !/^regression\/local\/[\w.-]+-heart\.cjs$/.test(file) || seen.has(file))
      throw Error('正锁提交或路径重复、无效');
    const [parent,subject]=git('show','-s','--format=%P%n%s',sha).trim().split(/\r?\n/);
    const files=git('diff-tree','--no-renames','--no-commit-id','--name-only','-r','-z',sha).split('\0').filter(Boolean);
    if (!/^[a-f0-9]{40}$/.test(parent) || (pins.length && parent!==pins.at(-1).sha)
        || subject!=='机器件修改口：'+file+'——本刀产品 '+sync.productSha+' 仅跟随正锁行号'
        || !files.includes(file) || files.some(f=>f!==file && f!==rail))
      throw Error('正锁提交与本刀、伴随件不符 '+file);
    const digest=require('./tenonrail-machine-ledger.cjs').hashOfText;
    const data=git('show',sha+':'+file), lines=new Map([[file,data.split(/\r?\n/)]]);
    const railHash=files.includes(rail) ? digest(git('show',sha+':'+rail)) : null;
    const guard=({file:rel,line,text})=>{
      if (!/^regression\/local\/[\w.-]+\.cjs$/.test(rel) || !Number.isInteger(line) || line<=0 || !text) return false;
      if (!lines.has(rel)) lines.set(rel,git('show',sha+':'+rel).split(/\r?\n/));
      const actual=lines.get(rel)[line-1];
      return actual?.includes(path.basename(file,'.cjs')) && actual.trim().slice(0,160)===text;
    };
    pins.push({sha,file,hashes:[digest(data),digest(data.replace(/\r?\n/g,'\r\n'))],rail,railHash,guard});
    seen.add(file);
  }
  if (pins.length && pins.at(-1).sha!==git('rev-parse','HEAD').trim()) throw Error('正锁收账时机器提交已变');
  return pins;
}

// verifyAndRecord 只保留输出末三行。点名运行与带回执的点名运行首行不同。
function heartSuiteOutput(out,name,id=process.env.TENONRAIL_CLEAN_CHUNK_RECEIPT) {
  const m=typeof out==='string' && /^(.+) \| \[regression\] pass=[1-9]\d* suites=1 \| \[regression\] all passed$/.exec(out);
  if (!m) return false;
  if (!id) return m[1]==='[regression] suite OK: local/'+name;
  return m[1]==='TENONRAIL_REGRESSION_RESULT='+JSON.stringify({id,suites:[{name:'local/'+name,ok:true}]});
}

function checkHeartRows(rows,pins,hash) {
  let latest;
  for (const {file,hashes,rail,railHash,guard} of pins) {
    const value=hash(file), name=path.basename(file,'.cjs');
    const apply=(who,f,h)=>{
      const r=rows.shift();
      if (r?.action!=='apply' || r.path!==f || r.machine!==who || r.hash!==h
          || (who!=='tenonrail-derived-pen' && r.why!==who)) throw Error('正锁随行写账与提交不符 '+f);
    };
    if (!hashes.includes(value)) throw Error('正锁本地实物与提交不符 '+file);
    apply('tenonrail-machine-edit',file,value);
    if (railHash) {apply('tenonrail-derived-pen',rail,railHash);latest={rail,railHash};}
    const v=rows.shift();
    if (v?.action!=='verify' || v.machine!=='tenonrail-edit-guard' || v.exitCode!==0
        || !Array.isArray(v.paths) || v.paths.length!==1 || v.paths[0]!==file
        || v.cmd!=='node regression/run.cjs local --only='+name
        || !heartSuiteOutput(v.out,name) || Object.keys(v.linkedGuards||{}).length!==1
        || !Array.isArray(v.linkedGuards[file]) || !v.linkedGuards[file].every(guard))
      throw Error('正锁自证未绑定本刀套件 '+file);
    apply('tenonrail-edit-guard',file,value);
  }
  if (rows.length || (latest && hash(latest.rail)!==latest.railHash)) throw Error('正锁写账夹带或三轨表实物不符');
}

// 收单时干净的机器写账可能被同刀的派生提交追加。只补这一个文件，不重新捞取工作树。
function cutLedgerDelta(sync,before,after,hash,pins=[]) {
  const expected=new Map();
  if (sync.qualityHash) expected.set(require('./tenonrail-quality-metrics.cjs').BASELINE_REL,'tenonrail-quality-scan');
  for (const f of sync.dependencyFiles) expected.set(f,'tenonrail-domain-deps');
  for (const f of sync.contractFiles) expected.set(f,'contract-autofill');
  if (!after.startsWith(before) || (before && !before.endsWith('\n')) || !after.endsWith('\n'))
    throw Error('派生写账并非完整追加');
  const rows=after.slice(before.length,-1).split('\n').map(line=>JSON.parse(line));
  if (pins.length!==sync.heartCommits.length || pins.some((pin,i)=>pin.file!==sync.heartCommits[i].path || pin.sha!==sync.heartCommits[i].sha)
      || rows.length!==expected.size+pins.reduce((n,p)=>n+(p.railHash?4:3),0)) throw Error('派生写账数与本刀不符');
  for (const r of rows.splice(0,expected.size)) {
    if (r.action!=='apply' || !expected.has(r.path) || expected.get(r.path)!==r.machine
        || !/^[a-f0-9]{16}$/.test(r.hash) || r.hash!==hash(r.path)
        || (r.machine==='tenonrail-quality-scan' && r.hash!==sync.qualityHash)
        || (r.machine==='tenonrail-domain-deps' && r.productSha!==sync.productSha))
      throw Error('派生写账与本刀来源、产品或实物不符');
    expected.delete(r.path);
  }
  checkHeartRows(rows,pins,hash);
  return true;
}

function collectCutLedger(files,sync) {
  const ledger=require('./tenonrail-machine-ledger.cjs'), rel=ledger.LEDGER_REL;
  if (files.includes(rel) || !(sync.qualityHash || sync.dependencyFiles.length || sync.contractFiles.length || sync.heartCommits.length)) return;
  const git=(...args)=>{
    const r=require('./tenonrail-project-git.cjs').gitAt(ROOT,args);
    if (r.status!==0) throw Error('派生写账取证失败 '+args[0]);
    return r.stdout;
  };
  const state=git('status','--porcelain=v1','-z','--',rel);
  if (!state) return;
  if (state!==' M '+rel+'\0') throw Error('派生写账已有他笔暂存或路径异常');
  const lf=s=>s.replace(/\r\n/g,'\n');
  cutLedgerDelta(sync,lf(git('show','HEAD:'+rel)),lf(fs.readFileSync(abs(rel),'utf8')),p=>ledger.hashOfFile(ROOT,p),cutHeartPins(sync,git));
  files.push(rel);
}

function draftFiles(planRel,files) {
  const own=new Set([norm(planRel),reviewRel(planRel),receiptRel(planRel)]);
  return files.filter(file=>own.has(file));
}

function runCommit(planRel, phase, opts) {
  opts = opts || {};
  const col = phase === 'write' ? collectWriteFiles(planRel) : collectCutFiles(planRel);
  if (!col.ok) return col;
  if (phase==='write' && opts.draftOnly) {
    // 单入口的套件已由登记口独立入库，不能捎带其他窗口改过的脚本和共享账。
    col.files=draftFiles(planRel,col.files);
  }
  if (opts.dryRun) {
    return { ok: true, dryRun: true, files: col.files, phase: phase };
  }
  let product;
  if (phase==='cut') {
    try {
      const root=require('./tenonrail-paths.cjs').projectHome();
      const {md,files}=productFilesForCut(planRel);
      if (opts.expectedProductSha && (!files.length || !root || path.resolve(root)===path.resolve(ROOT)))
        return {ok:false,code:7,why:'续接时已无法定位原拆仓产品或清单',phase};
      if (files.length && !root) return {ok:false,code:2,why:'未定位当前产品仓',phase};
      if (files.length && path.resolve(root)!==path.resolve(ROOT)) {
        const independent=independentCut(root,files);
        product=commitProductCut(planRel,root,files,opts.expectedProductSha);
        if (!product.ok) return {...product,phase};
        // 首次入库与中断后复用同一产品提交都要走。失败保留产品 SHA，重入只补未完成段。
        syncCut(root,product,require('../tenonrail-domain-deps.cjs'),require('../tenonrail-quality-scan.cjs').cutBaseline,
          cutContracts,cutHeartAnchors,independent);
        collectCutLedger(col.files,product.sync);
        const declared=new Set(require('./tenonrail-plan-cut-guard.cjs').parseGateList(md).concat(suitePathsInMd(md)));
        col.files=col.files.filter(file=>!files.includes(file) && !CONTRACT_BOOK.test(file)
          && (!/^(?:regression|scripts)\//.test(file) || declared.has(file)
            || /^(?:regression\/(?:ci-subset\.json|suite-labels\.json|run\.cjs|local\/virus-stamp\.txt))$/.test(file)));
      }
    } catch(error) { return {ok:false,code:2,why:error.message,phase,sync:product?.sync,productSha:product?.sha}; }
  }
  if (!col.files.length) {
    return {ok:true,skipped:!product,note:'无机器稿改动',sync:product?.sync,productSha:product?.sha,contractFiles:product?.contractFiles,heartCommits:product?.heartCommits,qualityHash:product?.qualityHash,phase};
  }
  const bn = path.basename(norm(planRel), '.md');
  const fileSet = col.files.slice();
  const git = args => spawnSync('git', args, {cwd:ROOT, encoding:'utf8'});
  const current = git(['-c','core.quotepath=false','diff','--cached','--name-only','-z']);
  if (current.status !== 0) return {ok:false,code:2,why:'暂存面读不到，保留现场',phase,sync:product?.sync,productSha:product?.sha};
  const staged = current.stdout.split('\0').filter(Boolean).map(norm).sort();
  const ownSet = fileSet.slice().sort();
  const exact = staged.length && JSON.stringify(staged) === JSON.stringify(ownSet);
  // 只复用 Git 中与已点名文件完全一致的暂存。其余暂存由入库机等待原所有者释放。
  if (exact && git(['diff','--quiet','--',...staged]).status !== 0) {
    return {ok:false,code:2,why:'点名路径已有不同暂存版本，保留两份',files:fileSet,phase,sync:product?.sync,productSha:product?.sha};
  }
  const msg = phase === 'write'
    ? '写稿交付：' + bn
  : '落刀开工：' + bn;
  const sealAuth = phase === 'write' ? 'plan-write' : 'plan-cut';
  const args = ['scripts/tenonrail-seal-commit.cjs', '--intent=explicit', '--apply', '--allow-doc', exact ? '--reuse-staged' : '--wait-producer',
    '--seal-authority=' + sealAuth, '--plan=' + norm(planRel), '--message=' + msg];
  fileSet.forEach(function (f) { args.push('--file=' + f); });
  const r = spawnSync(process.execPath, args, {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  if (r.status !== 0) {
    return { ok: false, code: r.status || 1, why: '点名提交未绿', out: out, files: fileSet, phase: phase, sync:product?.sync,productSha:product?.sha };
  }
  const shaM = /\[commit\] 已提交 ([a-f0-9]+)/.exec(out);
  return {
    ok: true,
    sha: shaM ? shaM[1] : '',
    sync: product?.sync,
    productSha: product?.sha,
    contractFiles: product?.contractFiles,
    heartCommits: product?.heartCommits,
    qualityHash: product?.qualityHash,
    files: fileSet,
    phase: phase,
    out: out,
  };
}

function commitAfterDeliver(planRel, opts) {
  return runCommit(planRel, 'write', opts);
}

// 只在本次盖章后调用。遇到已入库的同一份稿可复读，不凭收口的 skipped 判定完成。
function commitStampedDraft(planRel) {
  const plan=norm(planRel);
  if(!/^docs\/wip\/_drafts\/[^/:\r\n\0]+\.md$/.test(plan))
    return {ok:false,why:'自动收口须指向本次在途稿'};
  const rec=require('./tenonrail-deliver-receipt.cjs');
  try {
    const proof=rec.read(plan);
    if(!proof || proof.plan!==plan || proof.deliverable!==true || proof.exitCode!==0 ||
       !proof.draftSha || rec.shaOfText(fs.readFileSync(abs(plan),'utf8'))!==proof.draftSha)
      return {ok:false,why:'交付原稿和本次凭据不符'};
    const result=commitAfterDeliver(plan,{draftOnly:true});
    if(!result.ok)return result;
    const blob=spawnSync('git',['--no-replace-objects','show','HEAD:'+plan],
      {cwd:ROOT,encoding:'utf8',maxBuffer:16*1024*1024,windowsHide:true});
    if(blob.status!==0 || rec.shaOfText(blob.stdout)!==proof.draftSha ||
        rec.shaOfText(fs.readFileSync(abs(plan),'utf8'))!==proof.draftSha)
      return {ok:false,why:'已入库稿件与交付回执不一致'};
    return result;
  } catch(error){return {ok:false,why:error.message};}
}

function commitAfterKnife(planRel, opts) {
  return runCommit(planRel, 'cut', opts);
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  pass('commitAfterDeliver', typeof commitAfterDeliver === 'function');
  const draft='docs/wip/_drafts/example.md',own=[draft,reviewRel(draft),receiptRel(draft)];
  pass('自动交付只点名同一稿及随稿件，不夹带共享账或其他脚本',
    JSON.stringify(draftFiles(draft,[...own,'docs/wip/other-review.md','docs/wip/_机器写账.jsonl',
      'scripts/example.cjs','regression/run.cjs']))===JSON.stringify(own) &&
    !commitStampedDraft('docs/wip/_drafts/../other.md').ok);
  pass('commitAfterKnife', typeof commitAfterKnife === 'function');
  pass('拆仓落刀不把产品路径和隐含的壳号镜像送入机器仓',
    ['includes/tenonrail_app_version.php','mobile/android/app/build.gradle','content/js/config.js']
      .every(p=> !machineCutPath(p,true) && machineCutPath(p,false))
    && ['regression/local/knife.cjs','docs/wip/_机器写账.jsonl'].every(p=>machineCutPath(p,true)));
  pass('reviewRel', /-review\.md$/.test(reviewRel('docs/wip/_drafts/x.md')));
  pass('hygieneReal 含 staged 口径', /\(c\.staged/.test(hygieneReal.toString()));
  pass('suitePathsInMd', suitePathsInMd('| x | regression/local/foo.cjs |').indexOf('regression/local/foo.cjs') === 0);
  pass('交付经收口门面', /tenonrail-seal-commit\.cjs/.test(String(runCommit)));
  pass('assertFilesAllowedForPlan', typeof assertFilesAllowedForPlan === 'function');
  {
    const product={sha:'e'.repeat(40),files:['content/js/test.js','content/version-lists/js-01-boot.php']};
    const history=[], quality=()=>{history.push('quality');return 'f'.repeat(16);},hearts=()=>{history.push('heart');return [];};
    const dep={affectedDomains:()=>['home'],cutDependencies:()=>{history.push('deps');return [];}};
    let prior;
    try {syncCut('shadow',product,dep,quality,()=>{throw Error('interrupted');},hearts);} catch(e) {prior=product.sync;}
    pass('本刀域账与契约在正锁前，失败保留已完成段和原提交', prior?.complete===false && prior.stage==='contracts'
      && prior.productSha===product.sha && prior.dependencyFiles?.length===0 && history.join()==='quality,deps');
    const sync=syncCut('shadow',{...product,reused:true},dep,quality,()=>['regression/domains/home/contracts.json'],hearts);
    pass('同产品续交重算范围并保留派生件和选测依据',sync.complete && sync.resumed && sync.contractInput && sync.versionLists
      && sync.dependencyDomains[0]==='home' && sync.contractFiles.length===1 && history.join()==='quality,deps,quality,deps,heart');
    let missing=false;
    try {syncCut('shadow',product,dep,quality,()=>undefined,hearts);}catch(e){missing=!product.sync.complete;}
    pass('缺生成器结果不签通过',missing);
  }
  const a='content/js/a.js', b='content/js/b.js', c='content/js/c.js';
  const expected='a'.repeat(40);
  pass('续接只复用同一干净产品提交，拒绝变脏、换头及短号',
    canReuseProduct(expected,[],expected) && !canReuseProduct(expected,[a],expected)
    && !canReuseProduct(expected,[],'b'.repeat(40)) && !canReuseProduct('abc',[],'abc'));
  pass('按图输入触发契约，非图产品不进入生成器',
    ['content/js/foo.js','content/version-lists/js-01-boot.php'].every(contractInput)
    && !['content/js/vendor/a.js','content/js/three/a.js','content/js/a.min.js','content/a.css','api/x.php'].some(contractInput)
    && cutContracts('',{files:['content/a.css']}).length===0);
  const book='regression/domains/example/contracts.json', evidence={reader:a,sourceSha:expected};
  const cut={sha:expected,files:[a]}, row={file:book,before:'old\n',next:'new\n',removed:[],added:[evidence]};
  const refused=fn=>{try {fn();return false;} catch (_) {return true;}};
  {
    const name='sample-heart', f='regression/local/'+name+'.cjs', rail='regression/manifests/ship-rail.json';
    const h='a'.repeat(16), g='b'.repeat(16), hash=p=>p===f?h:g, guard=hit=>hit.line===3;
    const seal=' | [regression] pass=3 suites=1 | [regression] all passed';
    const out='[regression] suite OK: local/'+name+seal;
    const tagged=id=>'TENONRAIL_REGRESSION_RESULT='+JSON.stringify({id,suites:[{name:'local/'+name,ok:true}]})+seal;
    const verify={action:'verify',machine:'tenonrail-edit-guard',paths:[f],exitCode:0,linkedGuards:{[f]:[{line:3}]},
      cmd:'node regression/run.cjs local --only='+name,out:process.env.TENONRAIL_CLEAN_CHUNK_RECEIPT?tagged(process.env.TENONRAIL_CLEAN_CHUNK_RECEIPT):out};
    const row=machine=>({machine,why:machine,path:f,hash:h,action:'apply'});
    const three=[row('tenonrail-machine-edit'),verify,row('tenonrail-edit-guard')];
    const four=[three[0],{action:'apply',machine:'tenonrail-derived-pen',path:rail,hash:g},...three.slice(1)];
    const test=(rows,railHash=null)=>{
      const sync={heartCommits:[{path:f,sha:expected}],contractFiles:[],dependencyFiles:[]};
      const pin={sha:expected,file:f,hashes:[h],rail,railHash,guard};
      return cutLedgerDelta(sync,'',rows.map(r=>JSON.stringify(r)+'\n').join(''),hash,[pin]);
    };
    pass('正锁按本刀提交分别收三行、四行；无伴随提交不能带三轨，也不能漏写或错验',
      test(three) && test(four,g) && refused(()=>test(three,g)) && refused(()=>test(four))
      && refused(()=>test(four,h)) && refused(()=>test([three[0],three[2],verify]))
      && [{exitCode:1},{paths:[f,rail]},{cmd:'node --version'},{linkedGuards:{[f]:[{line:4}]}}]
        .every(change=>refused(()=>test([three[0],{...verify,...change},three[2]]))));
    pass('正锁自证须有同一套件实测结果，带批次回执时也核批次和通过数',
      heartSuiteOutput(out,name,'') && heartSuiteOutput(tagged('r1'),name,'r1')
      && !heartSuiteOutput(tagged('r2'),name,'r1') && !heartSuiteOutput(out,'other-heart','')
      && !heartSuiteOutput(out.replace('pass=3','pass=0'),name,''));
  }
  {
    const f='regression/domains/home/deps.json', h='a'.repeat(16);
    const sync={productSha:expected,dependencyFiles:[f],contractFiles:[],heartCommits:[]};
    const row={action:'apply',path:f,hash:h,machine:'tenonrail-domain-deps',productSha:expected};
    const test=(changes={},prefix='old\n')=>cutLedgerDelta(sync,'old\n',prefix+JSON.stringify({...row,...changes})+'\n',()=>h);
    pass('本刀新写账只收完整追加，拒绝旧段改写、错源、错实物、错产品和夹带',
      test() && refused(()=>test({},'bad\n')) && refused(()=>test({machine:'other'}))
      && refused(()=>test({hash:'b'.repeat(16)})) && refused(()=>test({productSha:'b'.repeat(40)}))
      && refused(()=>test({},'old\n{}\n')));
  }
  const first=contractRequests([row],cut,[],()=>'old\r\n')[0];
  const retry=contractRequests([row],cut,[book],()=>first.next)[0];
  pass('契约首次跟账、上次同文未入库及正锁续跑分别识别',
    first.next==='new\r\n' && retry.before===retry.next && contractRequests([],cut,[]).length===0);
  pass('拒绝异稿、换头、异文、范围外和已对齐却有未归属脏件',
    refused(()=>contractRequests([row],{...cut,files:[b]},[],()=>row.before))
    && refused(()=>contractRequests([row],{...cut,sha:'b'.repeat(40)},[],()=>row.before))
    && refused(()=>contractRequests([row],cut,[book],()=>'third'))
    && refused(()=>contractRequests([{...row,file:'docs/x.json'}],cut,[],()=>row.before))
    && refused(()=>contractRequests([],cut,[book])));
  const anchor=(p,i,s,text)=>[
    `  const ${s} = fs.readFileSync(path.join(baseFor(ROOT, '${p}'), '${p}'), 'utf8');`,
    `  pass('${p}:${i} 原文仍在（正锁）', ${s}.indexOf("${text}") >= 0, lines);`
  ].join('\r\n');
  const fixture=(i,j)=>['/** 写稿机 --fill 焊的预修改负锁。 */','// 源稿：docs/wip/_drafts/test.md',
    anchor(a,i,'s0','first();'),anchor(b,j,'s1','second();'),anchor(c,1,'s2','outside();')].join('\r\n');
  const src=fixture(1,2);
  const pairs=[{productFile:a,before:'first();\n',after:'// a\nfirst();\n'},
    {productFile:b,before:'// b\nsecond();\n',after:'second();\n'}];
  const next=heartUpdate(src,pairs);
  pass('本刀双件共同命中旧套件，只随唯一同文移动，重入无变化',
    next===fixture(2,1) && heartUpdate(next,pairs)===next);
  pass('不以重钉改写缺失、改义或歧义断言',
    ['other();','// a\nfirst(); // changed','// a\nfirst();\nfirst();'].every(after=>
      heartUpdate(src,[{...pairs[0],after}])===src));
  return { ok: ok, lines: lines };
}

module.exports = {
  assertProductFilesForCut,
  allowMapForPhase: allowMapForPhase,
  assertFilesAllowedForPlan: assertFilesAllowedForPlan,
  collectWriteFiles: collectWriteFiles,
  collectCutFiles: collectCutFiles,
  commitAfterDeliver: commitAfterDeliver,
  commitStampedDraft,
  commitAfterKnife: commitAfterKnife,
  runCommit: runCommit,
  reviewRel: reviewRel,
  receiptRel: receiptRel,
  selfCheck: selfCheck,
};
