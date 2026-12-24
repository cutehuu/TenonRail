#!/usr/bin/env node
/* 鲁班锁 · 批量改写器（2026-12-09 主人令：批量焊在直写口上）
 *
 * 病：直写口 tenonrail-machine-edit 一次一件，批量同类改动跑 N 次慢。
 * 治：批量工具只是**编排器**——每件实际写盘都调 machineEdit()（自带出身账/自证/收口）。
 *     2026-12-09 主人纠正：不许绕过直写口自己写盘再补出身账（翻墙再补门票，本末倒置）。
 *     新件也由直写者产生并复验，逐笔返回提交号和影响复验结果。
 *
 * 用法（先无参 usage）：
 *   node scripts/lib/tenonrail-batch-rewrite.cjs --map=<映射文件.json> --why=<理由> [--force] [--dry-run | --expect-batch=<预演摘要>]
 *   映射格式：{ "相对路径": "改后内容文件绝对路径", ... }
 *   --dry-run 只读预演。跨窗提交用 --expect-batch 绑定原件、目标、候选和工作树。
 *   --force：内容相同也交 machineEdit 重写（给绕过直写口写过的件补合规出身）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
/* 工具在 scripts/lib/，仓根是上两级 */
const ROOT = path.resolve(__dirname, '..', '..');

function validate(rel, content) {
  if (/\.json$/i.test(rel)) {
    try { JSON.parse(content); return { ok: true }; }
    catch (e) { return { ok: false, why: 'JSON 非法：' + e.message }; }
  }
  if (/\.(cjs|js)$/i.test(rel)) {
    /* node --check：CJS 有 shebang，new Function 会误判合法文件为错 */
    const tmp = path.join(require('os').tmpdir(), 'tenonrail-batch-check-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.cjs');
    try {
      fs.writeFileSync(tmp, content, 'utf8');
      const r = cp.spawnSync(process.execPath, ['--check', tmp], { encoding: 'utf8', windowsHide: true });
      if (r.status !== 0) return { ok: false, why: 'JS 语法非法：' + String(r.stderr || '').slice(0, 200) };
      return { ok: true };
    } catch (e) { return { ok: false, why: '语法检查异常：' + e.message }; }
    finally { try { fs.unlinkSync(tmp); } catch (e) { /* 忽略清理失败 */ } }
  }
  return { ok: true };
}

function run(argv) {
  const val = function (k) {
    const eq = argv.find(function (a) { return a.indexOf('--' + k + '=') === 0; });
    if (eq !== undefined) return eq.slice(k.length + 3);
    const i = argv.indexOf('--' + k);
    return i >= 0 && i + 1 < argv.length ? argv[i + 1] : '';
  };
  const mapFile = val('map');
  const why = val('why');
  if (!mapFile || !why) return { ok: false, code: 'usage', why: '用法 --map=<映射.json> --why=<理由> [--force] [--dry-run | --expect-batch=<预演摘要>]' };
  let map;
  try { map = JSON.parse(fs.readFileSync(mapFile, 'utf8')); }
  catch (e) { return { ok: false, code: 'bad-map', why: '映射文件非法：' + e.message }; }
  if (!map || Array.isArray(map) || typeof map!=='object' || Object.values(map).some(src=>typeof src!=='string' || !src))
    return {ok:false,code:'bad-map',why:'映射必须给出目标和内容文件路径'};
  const rels = Object.keys(map);
  if (!rels.length) return { ok: false, code: 'empty-map', why: '映射为空' };
  const force = argv.indexOf('--force') >= 0;
  const dryRun=argv.includes('--dry-run');
  const bound=argv.filter(x=>x==='--expect-batch' || x.startsWith('--expect-batch='));
  if (argv.some(x=>x.startsWith('--dry-run=')) || bound.length>1 ||
      (bound.length && !/^[a-f0-9]{64}$/.test(val('expect-batch'))))
    return {ok:false,code:'batch-usage',why:'只读用 --dry-run，绑定预演用 --expect-batch=<完整摘要>'};
  const digest=require('node:crypto').createHash('sha256').update(JSON.stringify([ROOT,force]));
  let pending;
  try {pending=require('./tenonrail-batch-journal.cjs').pending(ROOT,rels.map(rel=>rel.replace(/\\/g,'/')));}
  catch(error) {return {ok:false,code:'batch-pending',why:error.message};}

  /* 阶段1：读内容 + 合法性校验；内容相同的已有件跳过（--force 除外） */
  const staged = [],seen=new Set();
  const skipped = [];
  for (const rel of rels) {
    const src = map[rel];
    const abs = path.isAbsolute(src) ? src : path.join(path.dirname(mapFile), src);
    let content;
    try { content = fs.readFileSync(abs, 'utf8'); }
    catch (e) { return { ok: false, code: 'read-fail', why: rel + '：' + e.message }; }
    const v = validate(rel, content);
    if (!v.ok) return { ok: false, code: 'validate-fail', why: rel + '：' + v.why };
    const normRel = rel.replace(/\\/g, '/');
    if (!normRel || path.isAbsolute(normRel) || path.posix.normalize(normRel)!==normRel || normRel.startsWith('../'))
      return {ok:false,code:'bad-target',why:'目标必须为规范仓内路径'};
    const key=normRel.toLowerCase();
    if(seen.has(key))return {ok:false,code:'batch-duplicate',why:'同一目标不得重复提交'};
    seen.add(key);
    let target;
    try {target=require('./tenonrail-draft-anchor-scope.cjs').localTarget(ROOT,normRel);}
    catch(error) {return {ok:false,code:'batch-scope',why:error.message};}
    const before = fs.existsSync(target) ? fs.readFileSync(target) : null;
    const original=pending?.originals.get(normRel);
    const expectSource=original?.expectSource ?? (before===null ? 'absent' :
      require('node:crypto').createHash('sha256').update(before).digest('hex'));
    digest.update(JSON.stringify([normRel,expectSource,content]));
    if (!original && !force && before && before.toString('utf8')===content) {
      skipped.push(normRel);
      continue;
    }
    staged.push({path:normRel,content,expectSource});
  }
  const batchDigest=digest.digest('hex');
  if (bound.length && val('expect-batch')!==batchDigest)
    return {ok:false,code:'batch-changed',why:'工作树、目标原件或候选与预演不符，保留现场并重新预演'};
  if (dryRun) return preview(staged,skipped,why,batchDigest,require('./tenonrail-machine-edit.cjs'));
  if (!staged.length) return { ok: true, skipped: skipped, written: [], count: 0, why: '全部件内容已相同，无需改写' };

  if(staged.some(x=>!/^(?:regression|docs)\//.test(x.path)) && (process.env.TENONRAIL_DISPATCH_ACTION || process.env.TENONRAIL_CONSOLE_RUNID))
    return {ok:false,code:'batch-nested',why:'在途动作不得另起脚本派发，请按原单点名改件'};
  return submit(staged, skipped, why, {machineEditBatch:require('./tenonrail-machine-edit.cjs').machineEditBatch,machineEdit:editScript},batchDigest);
}

function runGroup(edit,{items,batch},why,dryRun,batchDigest) {
  const options={root:ROOT,why,dryRun};
  return batch ? edit.machineEditBatch({...options,items,batchDigest})
    : edit.machineEdit({...items[0],...options,reportSelfCheck:!dryRun});
}

function preview(staged,skipped,why,batchDigest,edit) {
  for (const group of groupEdits(staged)) {
    const r=runGroup(edit,group,why,true,batchDigest);
    if (!r?.ok || (r.changed && !r.dryRun))
      return {ok:false,dryRun:true,code:r?.code || 'preview-unverified',why:r?.why || '缺只读预演结果'};
  }
  return {ok:true,dryRun:true,batchDigest,planned:staged.map(x=>x.path),skipped,written:[],count:0};
}

function groupEdits(staged) {
  const many=staged.filter(x=>/^(?:regression|docs)\//.test(x.path));
  const jobs=many.length ? [{batch:true,items:many}] : [];
  for (const item of staged) if (!many.includes(item)) jobs.push({batch:false,items:[item]});
  return jobs;
}

// 脚本的提交后自证需要这一次改件的派发。把已验证的内容直接交给中控，不二次读取映射源。
function editScript(item) {
  const taskId=process.env.TENONRAIL_TASK_ID || 'batch-edit-'+require('node:crypto').randomUUID();
  const project=require('./tenonrail-paths.cjs').currentProject()?.project;
  if(!project)return {ok:false,code:'batch-project',why:'脚本改件缺当前登记项目'};
  const res=cp.spawnSync(process.execPath,[path.join(ROOT,'scripts/tenonrail-console.cjs'),'改机器件','--exec',
    '--task-id='+taskId,'--path='+item.path,'--expect-source='+item.expectSource,'--why='+item.why],
    {cwd:ROOT,input:item.content,encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
  return readEdit(res,{project,taskId,path:item.path},require('./tenonrail-console-bus.cjs').inspect());
}
function readEdit(res,scope,book) {
  const bad={ok:false,code:'batch-dispatch',why:'无法对上本次中控派发与直写者回执，先核原单'};
  const lines=String(res.stdout||'').split(/\r?\n/).filter(s=>s.startsWith('[修改口回执] '));
  if(lines.length!==1)return bad;
  let note;
  try { note=JSON.parse(lines[0].slice('[修改口回执] '.length)); } catch { return bad; }
  if(!note?.runId || note.path!==scope.path || note.project!==scope.project || note.taskId!==scope.taskId)return bad;
  const rows=book.rows.filter(x=>x.runId===note.runId && x.taskId===scope.taskId && x.project===scope.project
    && x.intentId==='machine' && x.machine==='lib/tenonrail-machine-edit');
  const end=rows.filter(x=>x.kind==='completed'||x.kind==='failed');
  const confirmed=!book.readError && !book.damagedLines.length && rows.filter(x=>x.kind==='dry').length===1
    && end.length===1 && end[0].kind==='completed' && end[0].exitCode===0 && res.status===0 && !res.error;
  const v=note.verification;
  const ok=confirmed && note.ok===true && (note.changed===false && !note.committed ||
    note.changed===true && note.committed===true && note.files?.includes(scope.path)
    && v?.status==='clear' && v.remaining===0 && v.scanned>0 && v.ran>=v.scanned);
  return {ok,changed:note.changed,sha:note.sha,committed:note.committed,runId:note.runId,taskId:note.taskId,
    brush:v,code:ok ? '' : note.code || bad.code,why:ok || note.code ? note.why : bad.why};
}

// 新建与修改一律走同一完工判定。保留已有提交身份，不能把影响复验失败记成未写。
function submit(staged, skipped, why, edit, batchDigest) {
  const written=[],newFiles=[],receipts=[];
  const summary=()=>({written,newFiles,skipped,receipts,count:written.length+newFiles.length});
  for (const group of groupEdits(staged)) {
    const {items,batch}=group;
    const r=runGroup(edit,group,why,false,batchDigest);
    const files=items.map(x=>x.path);
    if (r?.ok && r.changed===false) { skipped.push(...files);continue; }
    const sha=r?.seal?.sha || r?.sha;
    const committed=!!(r?.committed && /^[0-9a-f]{7,40}$/.test(sha || ''));
    const ok=r?.ok===true && committed && !r.impactDelegated && (batch ? r.seal?.ok===true && !r.seal.skipped : !!r.runId);
    // 自证失败后直写者会恢复原件。保留本次失败项，复跑当前文件无法还原当时的诊断。
    const failures=!ok && batch && r?.code==='verify-fail' && Array.isArray(r.seal?.fails)
      ? r.seal.fails.map(detail=>require('./tenonrail-redact.cjs').redact(String(detail))) : undefined;
    receipts.push({files,ok,committed,sha,recovered:r?.recovered,runId:r?.runId,taskId:r?.taskId,code:r?.code,failures,
      remaining:r?.brush?.remaining,recheckSuites:r?.brush?.recheckSuites});
    if (committed) for (const item of items) (item.expectSource==='absent' ? newFiles : written).push(item.path);
    if (!ok) return {...summary(),ok:false,code:r?.code || 'seal-unverified',why:r?.why || '缺直写者完工凭据'};
  }
  return {...summary(),ok:true,why:'直写者完成 '+receipts.length+' 笔，未变化 '+skipped.length+' 件'};
}

function exitOf(r) { return r.ok===true ? 0 : r.code==='impact-red' ? 3 : 1; }

function selfCheck() {
  const t = [];
  const ck = (n, ok) => t.push({ name: n, ok: !!ok });
  ck('JSON 合法通过', validate('a.json', '{"x":1}').ok);
  ck('JSON 非法被拒', !validate('a.json', '{x:').ok);
  ck('JS 合法通过', validate('a.cjs', '#!/usr/bin/env node\nmodule.exports=1;').ok);
  ck('JS 语法错被拒', !validate('a.cjs', 'function(').ok);
  ck('md 不校验语法', validate('a.md', '任意文本').ok);
  ck('缺参数拒绝', run([]).code === 'usage');
  const fresh={path:'docs/new.md',content:'doc',expectSource:'absent'};
  const script={path:'scripts/test.cjs',content:'x',expectSource:'absent'};
  const calls=[];
  const observe=o=>{calls.push(o);return {ok:true,changed:true,dryRun:o.dryRun};};
  const plan=preview([fresh,script],[],'test','digest',{machineEditBatch:observe,machineEdit:observe});
  ck('批量及脚本预演只走只读分支，计划不计实写',plan.ok && plan.dryRun && !plan.count &&
    plan.written.length===0 && calls.length===2 && calls.every(c=>c.dryRun) &&
    calls[0].items[0]===fresh && calls[1].path===script.path);
  const landed={ok:true,changed:true,committed:true,seal:{ok:true,sha:'a12b345'},brush:{remaining:0}};
  const red={...landed,ok:false,code:'impact-red',seal:{ok:true,sha:'abcd123'},brush:{remaining:1}};
  const proof=submit([fresh,script],[],'test',{
    machineEditBatch:o=>o.dryRun===false && o.items[0]===fresh ? landed : null,
    machineEdit:o=>o.dryRun===false && o.reportSelfCheck && o.expectSource==='absent' ? red : null
  });
  ck('新件按归属走同一写者，已提交但连带红保留两笔及原失败码',exitOf(proof)===3 &&
    proof.newFiles.length===2 && proof.receipts[1].sha==='abcd123' && proof.receipts[1].remaining===1);
  ck('没有凭据或只委托复验不算完成',[null,{ok:true},{...landed,impactDelegated:true}].every(r=>
    exitOf(submit([fresh],[],'test',{machineEditBatch:()=>r}))===1));
  const restored=submit([fresh],[],'test',{machineEditBatch:()=>({ok:false,code:'verify-fail',
    seal:{fails:['first [FAIL] 示例 token=example-only','second [FAIL] 缺件']}})});
  const diagnostics=restored.receipts[0].failures;
  ck('批量自证失败逐项回传脱敏明细，恢复后不虚报写入或入库',exitOf(restored)===1 &&
    !restored.count && !restored.receipts[0].committed && diagnostics?.length===2 &&
    diagnostics[0].includes('first [FAIL]') && diagnostics[1].includes('second [FAIL]') &&
    !JSON.stringify(restored).includes('example-only') && !proof.receipts[0].failures);
  ck('已一致件不虚报提交',submit([fresh],[],'test',{machineEditBatch:()=>({ok:true,changed:false})}).count===0);
  const identity={project:'p',taskId:'t',runId:'r'},scope={...identity,path:script.path};
  const notes={...scope,ok:true,changed:true,committed:true,files:[script.path],sha:'abcd123',
    verification:{status:'clear',scanned:1,ran:1,remaining:0}};
  const book={rows:['dry','completed'].map(kind=>({...identity,kind,intentId:'machine',machine:'lib/tenonrail-machine-edit',exitCode:0})),damagedLines:[]};
  const res=(o,status=0,b=book)=>readEdit({stdout:'[修改口回执] '+JSON.stringify({...notes,...o}),status},scope,b);
  ck('批量脚本须有同单派发、提交结果和影响复验，不能只信成功文字',
    res({}).ok && !res({path:'scripts/other.cjs'}).ok && !res({taskId:'other'}).ok &&
    !res({verification:null}).ok && !res({},1).ok && !res({},0,{...book,rows:[]}).ok);
  const original=res({ok:false,code:'impact-red',verification:{status:'red',remaining:1}},3);
  const failed=submit([script],[],'test',{machineEdit:()=>original});
  ck('已入库后复验失败保留原派发、提交、失败码',exitOf(failed)===3 &&
    failed.receipts[0].runId==='r' && failed.receipts[0].sha==='abcd123' && failed.receipts[0].remaining===1);
  ck('ROOT 指向仓根', path.resolve(ROOT) === path.resolve(__dirname, '..', '..') &&
    fs.existsSync(path.join(ROOT, 'scripts')) && fs.existsSync(path.join(ROOT, 'adapters')));
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[批量改写器] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const r = run(argv);
  console.log(JSON.stringify(r, null, 2));
  process.exitCode = exitOf(r);
}

// 验证批量调用者实际拿到的预演和拒绝。只供给内存原件，触及写入流程即算失败。
function batchObservations(load) {
  const runner='regression/run.cjs',manifest='regression/ci-subset.json',suite='regression/local/registered.cjs';
  const original="require('./local/registered.cjs');",book=JSON.stringify({incloud:[suite]});
  const files=new Map([[runner,original],[manifest,book],['docs/example.md','old']]);
  let writes=0;
  const file='scripts/example.cjs',before='module.exports = 1;',keep=before+'\n';
  files.set(file,before);
  const scope={file};
  const writer=load({
    './tenonrail-edit-guard.cjs':{whoOwns:()=>({owner:'machine'})},
    './tenonrail-edit-tail.cjs':{filterTailPaths:paths=>paths},
    './tenonrail-seal-bucket.cjs':{productJunctions:()=>[],classifyPath:()=>({}),bucketMeta:()=>({autoApply:true})},
    './tenonrail-release-write-guard.cjs':{check:()=>({blocked:false})},
    './tenonrail-task-sheet.cjs':{activeForProject:()=>null},
    './tenonrail-change-mold.cjs':{
      preservationPlan:p=>p===file?scope:null,implementationPlan:()=>({}),implementationReceipt:p=>p,
      compareBehavior:(contract,old,next)=>{
        if(contract!==scope || old!==before)throw Error('原件或回放范围不符');
        const after=next===keep;
        return {status:after?'passed':'failed',cases:[{name:'keep',before:true,after}]};
      }
    },
    './tenonrail-ro-guard.cjs':{install(){}},'node:crypto':require('node:crypto'),
    './tenonrail-draft-anchor-scope.cjs':{localTarget:(_,rel)=>rel},
    fs:{readFileSync:p=>Buffer.from(files.get(p))},
    './tenonrail-batch-journal.cjs':{pending:()=>null,source:(_tx,_rel,before)=>({before,placed:false})},
    './tenonrail-machine-ledger.cjs':{stagedEntries(){writes++;return ['blocked'];}},
    './tenonrail-edit-candidate.cjs':{syntaxProblem:()=>null,inspectSelfCheck(){},describeChange:()=>'',droppedRegisteredSuites:(before,next,registry)=>
      before===original && !next.includes(original) && registry.incloud.includes(suite)?[suite]:[]}
  });
  const doc={path:'docs/example.md',content:'new'},loss={path:runner,content:"'use strict';"};
  const drop={path:manifest,content:'{"incloud":[]}'};
  const call=(items,dryRun=true)=>writer.machineEditBatch({items,dryRun});
  const plan=call([doc,{path:runner,content:original+'\n'}]);
  const same=call([{path:runner,content:original}]);
  // 走同一个单件入口。实写反例在原件核对后就应退出，不能等写入阶段兜底。
  const single=(content,dryRun=true,expectSource='')=>writer.machineEdit({path:file,content,dryRun,expectSource});
  const good=single(keep),bad='module.exports = 2;';
  return {single:good.ok && good.dryRun && good.changed && good.implementation?.preservation?.status,
    stale:single(keep,true,'0'.repeat(64)).code,previewLoss:single(bad).code,writeLoss:single(bad,false).code,
    preview:plan.ok && plan.dryRun && plan.changed && plan.sources?.map(s=>s.path),
    same:same.ok && same.dryRun && !same.changed,missing:call([doc,loss]).code,
    combined:call([doc,drop,loss],false).code,reverse:call([loss,drop]).code,writes};
}
const preservation={
  file:'scripts/lib/tenonrail-machine-edit.cjs',
  callers:['tenonrail-first-body.cjs → machineEdit','tenonrail-batch-rewrite.cjs → machineEditBatch','tenonrail-evolution-machine.cjs → machineEditBatch'],
  observe:batchObservations,expected:{single:'passed',stale:'source-changed',
    previewLoss:'behavior-regression',writeLoss:'behavior-regression',preview:['docs/example.md','regression/run.cjs'],same:true,
    missing:'suite-registry-lost',combined:'suite-registry-lost',reverse:'suite-registry-lost',writes:0}
};

module.exports = { run, validate, selfCheck, ROOT, preservation };
