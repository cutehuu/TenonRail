#!/usr/bin/env node
'use strict';
/**
 * 发布同步机。以本仓提交生成候选，以目标提交验收。工作区只用于防覆盖。
 * --auto [--dry]   post-commit 增量同步到发布仓本地提交，不推送；失败留待续；首次仅建基线
 * --push [--dry]   把已同步、已复验的发布仓本地提交显式推到 GitHub；等待口令才执行
 * --sync=<路径> [--push] [--dry]   点名经中控直写、自证并提交；显式推送才上网
 * --status / --list / --self-check
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const SOURCE = path.resolve(__dirname, '..');
const TARGET = path.resolve(process.env.TENONRAIL_PUBLISH_ROOT || SOURCE + '-public');
const STATE = path.join(SOURCE, '.tenonrail', 'publish-sync-state.json');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const canonical = data => data.replace(/\r\n/g, '\n');
const self = 'scripts/' + path.basename(__filename);
const hook = path.join(SOURCE, '.git', 'hooks', 'post-commit');
const portable = path.basename(__filename) === 'tenonrail-publish-sync.cjs';

// post-commit 携带本仓的 Git 上下文；目标仓和直写者必须自行确定自己的索引和项目。
function childEnv() {
  const env = {...process.env};
  for (const k of Object.keys(env)) {
    if (/^GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|PREFIX|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|GRAFT_FILE|IMPLICIT_WORK_TREE|SHALLOW_FILE|QUARANTINE_PATH|INTERNAL_SUPER_PREFIX|CONFIG_PARAMETERS|CONFIG_COUNT)$/.test(k)
        || /^(SDY|TENONRAIL)_(?:CONSOLE_.+|DISPATCH_.+|EDIT_REQUEST_TOKEN|TASK_ID|PROJECTS?_FILE|PROJECT|PROJECT_HOME|ARCHON_HOME|CLEAN_AUTH_PRIMARY)$/.test(k)) delete env[k];
  }
  return env;
}
function git(root, args, input) {
  const r = cp.spawnSync('git', args, {cwd:root,env:childEnv(),input,windowsHide:true,timeout:30000,maxBuffer:128*1024*1024});
  if (r.status !== 0) throw Error('git ' + args[0] + ' 失败：' + (r.error?.message || String(r.stderr).trim().slice(-300)));
  return r.stdout;
}
function rev(root, ref='HEAD') {
  const id = git(root,['rev-parse','--verify',ref+'^{commit}']).toString().trim();
  if (!/^[\da-f]{40,64}$/.test(id)) throw Error('提交不可核对');
  return id;
}
function readState() {
  let raw;
  try { raw = fs.readFileSync(STATE,'utf8'); }
  catch(e) { if(e.code==='ENOENT') return null; throw e; }
  const st=JSON.parse(raw);
  if (!/^[a-f0-9]{40,64}$/.test(st?.head) || (st.pending && !Array.isArray(st.pending))) throw Error('同步点损坏，保留原记录');
  if (st.target && st.target !== TARGET) throw Error('发布仓已变更，不能沿用另一仓的同步点');
  return st;
}
function writeState(head, more={}) {
  fs.mkdirSync(path.dirname(STATE),{recursive:true});
  const tmp=STATE+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify({...more,head,target:TARGET,at:new Date().toISOString()},null,2)+'\n','utf8');
  fs.renameSync(tmp,STATE);
}


const LOCAL_ONLY = [];
const PUBLIC_FORK_FROZEN = new Set();
const identityRules = [[2,"af4f472116795e85b832633db24667476084a8072589dba29500b7721ab34210","乙项目"],[10,"96b421d3e66f762737b7721ef5a9101148ef9f4c920fc78e3bc09c84a2986da6","example.invalid"],[9,"771f1feeebba325cf02403f4aa0b8879efb9dcac21f87ed3e08bd49b0a1fda4f","tenonrail"],[22,"87b2c9901c5c020e520107aa063aad6ec96902d33226ae532787ba7454de6f6f","storage.example.invalid"]];
const registrations = require("./lib/tenonrail-project-config.cjs").registry().projects;
const FORBIDDEN = [...new Set(registrations.filter(p=>p.takenOver).flatMap(p=>[p.projectHome,p.server?.host]).filter(Boolean))];
function mapName(s) { return s; }
function mapText(s) { return s; }
function mapIdentity(s) { return s; }
function scanSensitive(s) { return FORBIDDEN.filter(k=>s.includes(k)); }
function publishTool(s) { return s; }
function checkMapping(ck) { ck("公开仓保留通用命名并拦截登记的本机路径",mapText("TenonRail")==="TenonRail" && FORBIDDEN.every(k=>scanSensitive(k).includes(k))); }

// 只允许在空发布仓验证纯标识替换。许可表由产生端按公开词表生成，不带原名。
// 从 HEAD 同步消费两侧字符串。增删代码、改写断言、跳过任一非映射字节均拒绝。
function identityOnly(before, after, table=identityRules) {
  let i=0, j=0, count=0;
  while(i<before.length) {
    const rule=table.find(([size,hash,to])=>after.startsWith(to,j) && sha(before.slice(i,i+size))===hash);
    if(rule){ i+=rule[0]; j+=rule[2].length; count++; continue; }
    if(before[i++]!==after[j++]) return false;
  }
  return count>0 && j===after.length;
}
function verifyIdentity(file) {
  if(!portable || !/^regression\/(?:local|locks)\/[\w-]+\.cjs$/.test(file))
    throw Error('只核对发布副本的项目用例');
  const cfg = require('./lib/tenonrail-project-config.cjs');
  if (cfg.registry().projects.length || ['PROJECT','PROJECT_HOME','PROJECTS_FILE','SHIP_READ_ROOT','CLEAN_VERIFY_ROOT']
    .some(k=>process.env['TENONRAIL_'+k])) throw Error('项目和冻结树仍走正式验收');
  const name=file.slice('regression/'.length,-4);
  const scope=require('./lib/tenonrail-machine-scope.cjs');
  const trial=scope.planExecution([{name,always:true}],[]);
  if (trial.names.length || trial.skipped.length!==1 || trial.skipped[0].name!==name)
    throw Error('通用检查仍须实际运行');
  const src=path.join(SOURCE,file);
  if (!fs.lstatSync(src).isFile() || fs.realpathSync.native(src)!==src) throw Error('非普通文件');
  const before=canonical(git(SOURCE,['show','HEAD:'+file]).toString('utf8'));
  const after=canonical(fs.readFileSync(src,'utf8'));
  if (!identityOnly(before,after)) throw Error('变更超出公开标识替换，需按原项目验收');
  cp.execFileSync(process.execPath,['--check',src],{windowsHide:true});
  console.log('[OK] 已核对提交原文与公开标识变换，未执行项目验收');
}



/** 2026-12-20 主人令：同步 commit message 要写人话「更新了什么能力」，不写文件名——
    文件名没人看得懂。参考项目 changelog 的写法：一句描述行为/能力变化，动词开头。
    能力描述的真实来源是本仓 commit message（"机器件修改口：<文件>——<能力描述>"），
    剥掉前缀取 —— 后面的人话；多条去重后取主要的，超长截断。 */
function commitDescriptions(from, to) {
  const range = from && to ? from + '..' + to : '';
  if (!range) return [];
  const r = cp.spawnSync('git', ['log', '--format=%s', range], { cwd: SOURCE, encoding: 'utf8', timeout: 10000 });
  if (r.status !== 0) return [];
  const out = [];
  String(r.stdout || '').split(/\r?\n/).filter(Boolean).forEach(function (s) {
    /* 剥掉「机器件修改口：<文件>——」前缀，取能力描述；非此格式的整条收下。 */
    const m = /^(?:机器件修改口|机器件批量修改口)[:：][^—]*——\s*(.+)$/.exec(s);
    let desc = m ? m[1] : s;
    desc = String(desc).replace(/^同步[：:].*$/, '').replace(/[;；，,]+$/, '').trim();
    /* 项目 changelog 风格：一句短描述，不堆细节。冒号前是能力名（"造影加代码结构扫描:细节…"），
       取它；没有冒号就取分号前第一句。都超长再截断。 */
    const colon = desc.search(/[:：]/);
    if (colon > 3) desc = desc.slice(0, colon);
    else {
      const cut = desc.search(/[;；]/);
      if (cut > 3) desc = desc.slice(0, cut);
      else {
        const comma = desc.search(/[,，]/);
        if (comma > 8) desc = desc.slice(0, comma);
      }
    }
    desc = desc.trim().replace(/[;；，,]+$/, '');
    if (desc && out.indexOf(desc) < 0) out.push(desc);
  });
  return out;
}

function syncMessage(descs, fallback) {
  const list = (Array.isArray(descs) ? descs : []).filter(Boolean);
  if (!list.length) return '同步：' + (fallback || '机器件能力更新');
  /* 项目 changelog 风格：只说主要的。最多 2 条，每条压到 24 字，多的报数不堆细节。 */
  const shown = list.slice(0, 2).map(function (d) { return d.length > 24 ? d.slice(0, 23) + '…' : d; }).join('；');
  const more = list.length > 2 ? '（另 ' + (list.length - 2) + ' 项能力）' : '';
  return '同步：' + shown + more;
}


function targetPath(rel,{allowMissingLib=false}={}) {
  const norm = rel.replace(/\\/g,'/');
  const script = /^(?:scripts\/(?:lib\/)?[\w.-]+\.cjs|scripts\/lib\/[\w.-]+\.ps1|adapters\/[\w.-]+\.cjs)$/.test(norm);
  // 2026-12-24：已进入公开仓的回归夹具也要随依赖同步，否则脚本自证会读旧夹具。
  // regression/local 不主动新增产品套件；regression/lib 仅允许由已选同步件的真实 require 闭包补入。
  const fixture = /^regression\/(?:local|lib)\/[\w.-]+\.cjs$/.test(norm);
  const missingLibAllowed = allowMissingLib && /^regression\/lib\//.test(norm);
  if (LOCAL_ONLY.includes(norm) || PUBLIC_FORK_FROZEN.has(norm) || (!script && !fixture)) return null;
  const mapped = mapName(norm);
  if (scanSensitive(mapped).length) return null;
  if (fixture && !fs.existsSync(path.join(TARGET,mapped)) && !missingLibAllowed) return null;
  return {rel:mapped,abs:path.join(TARGET,mapped)};
}

// 一次读取一个提交的目录和文本。只接纳已提交的普通脚本，工作区增删不会成为候选。
function tree(root, head) {
  const files = new Map();
  for (const row of git(root,['ls-tree','-rz',head,'--','scripts','adapters','regression']).toString().split('\0')) {
    const m=/^100(?:644|755) blob ([a-f0-9]+)\t(.+)$/.exec(row);
    if (m && targetPath(m[2])) files.set(m[2],m[1]);
  }
  return files;
}
function blobs(root, files) {
  if (!files.size) return new Map();
  const b=git(root,['cat-file','--batch'],[...files.values()].join('\n')+'\n');
  const out=new Map();
  let start=0;
  for (const [file,id] of files) {
    const end=b.indexOf(10,start);
    const [oid,type,len]=b.toString('ascii',start,end).split(' ');
    if (id!==oid || type!=='blob' || !/^\d+$/.test(len) || end+1+Number(len)>=b.length) throw Error('提交读取不完整：'+file);
    start=end+1+Number(len);
    out.set(file,canonical(b.toString('utf8',end+1,start)));
    start++;
  }
  return out;
}
// 历史公开仓按脱敏占位符/旧品牌名保存：仅当两边去掉已登记的映射约定后逐字相同，才判为同一件，不重写公开基线。
function publicMappingCanon(text) {
  if (typeof text !== 'string') return null;
  let s = text.replace(/\r\n/g, '\n');
  s = s.replace(/([\\/])\1+/g, '$1');
  s = s.replace(/(?<![a-z])[a-z]:[\\/](?:songduke|tenonrail|ximu|tenonrail|php|pwsh7|your-project|other-project|sample-project)(?=[\\/]|$)/gi, '@home@');
  s = s.replace(/<[a-z_]+_home>|<local_e>|<local_env_home>|<worktree_home>|<machine_root>|<project_home>|<machine_home>|<php_home>|<pwsh_home>/gi, '@home@');
  s = s.replace(/your-project|other-project|sample-project|tenonrail_machine_pack|tenonrail-machine-pack|tenonrail-package|tenonrail-public|tenonrail_public|tenonrail|tenonrail|ximu|sdy/gi, '@id@');
  s = s.replace(/(?<![a-z])[a-z]:(?=[\\/])/gi, '@home@');
  s = s.replace(/e--@id@/gi, '@home@');
  s = s.replace(/@home@-worktrees/gi, '@home@');
  s = s.replace(/@home@[\\/]+@id@/gi, '@home@');
  s = s.replace(/@home@[\\/]+songduke/gi, '@home@');
  s = s.replace(/@home@\\/g, '@home@/');
  return s;
}
function historicalMappingEquivalent(written, published) {
  if (written === published) return true;
  if (typeof written !== 'string' || typeof published !== 'string') return false;
  return publicMappingCanon(written) === publicMappingCanon(published);
}
function inventory(head=rev(SOURCE)) {
  if (fs.realpathSync(SOURCE)===fs.realpathSync(TARGET) ||
      fs.realpathSync(git(TARGET,['rev-parse','--show-toplevel']).toString().trim())!==fs.realpathSync(TARGET))
    throw Error('须指定独立的发布仓根');
  const dst=rev(TARGET);
  const a=blobs(SOURCE,tree(SOURCE,head));
  const b=blobs(TARGET,tree(TARGET,dst));
  const items=[];
  for(const [from,raw] of a) {
    const {rel:to}=targetPath(from);
    const text=from===self ? publishTool(raw) : mapText(raw);
    const leaks=scanSensitive(text);
    items.push({from,to,text,raw,leaks,missing:!b.has(to),same:historicalMappingEquivalent(b.get(to),text)});
  }
  return {head,dst,items};
}
function status(view=inventory()) {
  return view.items.filter(r=>!r.same&&!r.missing).map(({from,to})=>({from,to}));
}
function pendingUploads(view=inventory()) {
  const eligible=[],blocked=[];
  for (const {from,to,missing,leaks} of view.items) {
    if (!missing) continue;
    if (leaks.length) blocked.push({from,to,leaks});
    else eligible.push({from,to});
  }
  return {ok:true,eligible,blocked,eligibleCount:eligible.length,blockedCount:blocked.length};
}
function describe(from,head) {
  const log=git(SOURCE,['log','-1','--format=%s',head,'--',from]).toString().trim();
  const s=mapText(log.replace(/^.*?——/,'').split(/[：:；;\n]/)[0].trim());
  return syncMessage(s&&!scanSensitive(s).length?[s]:[], '更新已核对的机器件');
}
function cleanTarget(to) {
  if (git(TARGET,['status','--porcelain','--untracked-files=all','--ignored=matching','--',to]).length)
    throw Error('目标有未入库内容，保留原物：'+to);
  const abs=path.join(TARGET,to);
  const parent=path.dirname(abs);
  if (fs.existsSync(parent) && path.relative(fs.realpathSync(TARGET),fs.realpathSync(parent)).startsWith('..'))
    throw Error('目标目录不属于发布仓');
  return fs.existsSync(abs)?sha(fs.readFileSync(abs)):'absent';
}
function verifyAt(to,text,head) {
  const actual=canonical(git(TARGET,['show',head+':'+to]).toString());
  if (actual!==text && !historicalMappingEquivalent(actual,text)) throw Error('提交内容与候选不一致：'+to);
}
function unlockTarget(to) {
  const abs=path.join(TARGET,to);
  let mode=null;
  try {
    const st=fs.statSync(abs);
    if(st.isFile() && !(st.mode & 0o200)){ mode=st.mode; fs.chmodSync(abs, st.mode | 0o200); }
  } catch(e) { if(e.code!=='ENOENT') throw e; }
  return () => {
    if(mode===null) return;
    try { fs.chmodSync(abs, mode); } catch(_) {}
  };
}
function commitPublish(item,head) {
  const {to,from,text}=item;
  const expect=cleanTarget(to);
  const before=rev(TARGET);
  const unlock=unlockTarget(to);
  let r;
  try {
    const args=['scripts/tenonrail-console.cjs','改机器件','--exec','--path='+to,
      '--expect-source='+expect,'--why='+describe(from,head)];
    r=cp.spawnSync(process.execPath,args,{cwd:TARGET,env:childEnv(),input:text,
      encoding:'utf8',timeout:600000,windowsHide:true,maxBuffer:32*1024*1024});
  } finally { unlock(); }
  const rows=String(r.stdout||'').split(/\r?\n/).filter(s=>s.startsWith('[修改口回执] '));
  const receipt=rows.length===1 ? JSON.parse(rows[0].slice('[修改口回执] '.length)) : null;
  const after=rev(TARGET);
  if (r.status!==0 || !receipt?.ok || receipt.path!==to || !receipt.committed ||
      !/^[a-f0-9]{7,64}$/.test(receipt.sha) || !after.startsWith(receipt.sha) ||
      before===after || rev(TARGET,after+'^')!==before || receipt.verification?.status!=='clear') {
    const err=Error('发布仓直写或复验失败 '+to+'：'+ (receipt?.why || r.error?.message ||
      String(r.stderr||r.stdout).trim().slice(-300)));
    if (receipt?.code==='impact-red' && receipt.path===to && receipt.committed && after!==before &&
        /^[a-f0-9]{7,64}$/.test(receipt.sha) && after.startsWith(receipt.sha) && rev(TARGET,after+'^')===before) {
      verifyAt(to,text,after);
      err.ownedHead=after;
      err.recheck=[...new Set((receipt.verification?.attempts||[]).filter(a=>!a.ok).map(a=>a.name))];
    }
    throw err;
  }
  verifyAt(to,text,after);
  cleanTarget(to);
  return after;
}
function pushPublish(opts={}) {
  if (opts.dry) return {ok:true,preview:true};
  const tool=path.join(TARGET,'scripts/tenonrail-github-push.cjs');
  const r=cp.spawnSync(process.execPath,[tool],{cwd:TARGET,env:childEnv(),encoding:'utf8',windowsHide:true,timeout:200000});
  const tail=String(r.stdout||'')+'\n'+String(r.stderr||'');
  return {ok:r.status===0,tail:tail.trim().split('\n').slice(-5).join('\n')};
}
function confirmRemote(head) {
  const ref=git(TARGET,['symbolic-ref','HEAD']).toString().trim();
  const remote=git(TARGET,['ls-remote','--exit-code','origin',ref]).toString().split(/\s+/)[0];
  if (head!==remote || head!==rev(TARGET)) throw Error('远端与已验发布提交不一致，保留待推送记录');
  return remote;
}

// 提交存在而复验失败时，保留原判据，重试只跑这些判据，不重写同一件。
function checkedSuites(tests,r) {
  if (r.status!==0) return false;
  let results;
  try { results=JSON.parse(r.stdout); } catch { return false; }
  return Array.isArray(results) && results.length===tests.length && results.every((row,i)=>{
    const id=tests[i].replace(/\.cjs$/,'');
    return (row?.name==='local/'+id || row?.name==='locks/'+id)
      && row.ok===true && row.kind==='green' && row.exit===0 && row.process?.terminalCount===1;
  });
}
function recheckImpact(st) {
  const tests=st.recheck;
  if (!Array.isArray(tests) || !tests.length || !tests.every(s=>/^[\w][\w.-]+$/.test(s)))
    throw Error('缺少上次复验明细，请核对提交：'+st.verifyFailed);
  const r=cp.spawnSync(process.execPath,['scripts/tenonrail-red-verify.cjs','--json',...tests],{
    cwd:TARGET,env:childEnv(),encoding:'utf8',timeout:480000,windowsHide:true,maxBuffer:16*1024*1024});
  if (!checkedSuites(tests,r)) throw Error('上次提交的复验未通过：'+tests.join('、'));
}

// 一张待办同时覆盖新件、修改、上次未完成及已提交但未推送的件。
// 失败时旧同步点保持原样，已提交者下次只复核并续推。
function select(view,st,changed,manual) {
  const wants = manual ? new Set([manual]) : new Set([...(st.pending||[]),...changed,
    ...pendingUploads(view).eligible.map(r=>r.from)]);
  const rows=view.items.filter(x=>wants.has(x.from));
  for (const f of wants) if (!rows.some(x=>x.from===f) && (manual || st.pending?.includes(f) || targetPath(f)))
    throw Error('源提交缺少点名件或路径不允许发布：'+f);
  const seen=new Set();
  for (const row of rows) {
    if (row.leaks.length) throw Error('脱敏扫描拒绝：'+row.from);
    if (seen.has(row.to)) throw Error('多份输入映射到同一发布路径：'+row.to);
    seen.add(row.to);
  }
  return rows;
}
function relativeRegressionLibRequires(from,text) {
  const base=path.posix.dirname(from.replace(/\\/g,'/'));
  const deps=new Set();
  for (const m of String(text).matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    let rel=path.posix.normalize(path.posix.join(base,m[1]));
    if (!path.posix.extname(rel)) rel+='.cjs';
    if (/^regression\/lib\/[\w.-]+\.cjs$/.test(rel)) deps.add(rel);
  }
  return [...deps];
}
// 只沿本批已选文件的相对 require 闭包补缺失的 regression/lib；不扫描全仓、不补 regression/local。
function expandRegressionLibDeps(head,view,seedRows,readRaw) {
  const readSource=readRaw || (rel => git(SOURCE,['show',`${head}:${rel}`]).toString('utf8'));
  const byFrom=new Map(view.items.map(item=>[item.from,item]));
  const seedRaw=new Map(seedRows.map(row=>[row.from,row.raw]));
  const visited=new Set();
  const added=[];
  const queue=seedRows.map(row=>row.from);
  while(queue.length) {
    const from=queue.shift();
    if (visited.has(from)) continue;
    visited.add(from);
    let raw=byFrom.get(from)?.raw;
    if (raw===undefined) raw=seedRaw.get(from);
    if (raw===undefined) {
      try { raw=readSource(from); } catch { continue; }
    }
    for (const dep of relativeRegressionLibRequires(from,raw)) {
      if (visited.has(dep)) continue;
      const target=targetPath(dep,{allowMissingLib:true});
      if (!target) continue;
      const known=byFrom.get(dep);
      if (known) { queue.push(dep); continue; }
      if (fs.existsSync(target.abs)) { queue.push(dep); continue; }
      let depRaw;
      try { depRaw=readSource(dep); } catch { continue; }
      const text=mapText(depRaw);
      const leaks=scanSensitive(text);
      if (leaks.length) throw Error('依赖脱敏扫描拒绝：'+dep);
      if (view.items.some(item=>item.to===target.rel))
        throw Error('依赖映射到重复发布路径：'+target.rel);
      const row={from:dep,to:target.rel,text,raw:depRaw,leaks,missing:true,same:false,dependencyOnly:true};
      view.items.push(row);
      byFrom.set(dep,row);
      added.push(row);
      queue.push(dep);
    }
  }
  return added;
}
function applyRows(rows,opts,ops) {
  const writes=[], pending=rows.map(r=>r.from);
  if (opts.dry) return {ok:true,preview:true,files:pending,write:rows.filter(r=>!r.same).map(r=>r.to),push:false};
  for (const row of rows) {
    if (!row.same) writes.push({to:row.to,sha:ops.commit(row)});
  }
  const head=ops.verify(rows);
  if (opts.push) {
    const p=ops.push();
    if (!p.ok) throw Error('发布仓推送失败，保留待推送记录：'+p.tail);
    ops.confirm(head);
  }
  return {ok:true,written:writes,head,files:pending,push:!!opts.push};
}
// 点名提交不并入自动推送队列。已入库但复验失败的凭据单独保存，
// 再次核对该件或推送任何提交前，必须重跑原判据。普通重试不重复提交。
function retainManualFailure(failures,file,current,err) {
  const previous=failures[file]?.recheck;
  const fresh=err.ownedHead===current ? err.recheck : null;
  const complete=Array.isArray(fresh) && fresh.length && (!failures[file] || previous?.length);
  failures[file]={failedAt:current,verifyFailed:err.message,
    recheck:complete ? [...new Set([...(previous||[]),...fresh])] : []};
}
function verifyManual(failures,file,push,check=recheckImpact) {
  for (const [name,proof] of Object.entries(failures)) {
    if (!push && name!==file) continue;
    check(proof);
    delete failures[name];
  }
}
// 点名复验所有人工失败项：只按原判据实跑，全绿的由同步机自己销账，仍红的保留，不推送。
function settleManual(opts={}) {
  const st=readState();
  if (!st) return {ok:true,mode:'manual',settled:[],remaining:[],push:false};
  const failures={...(st.manualFailures||{})};
  const settled=[], remaining=[];
  for (const [name,proof] of Object.entries(failures)) {
    try {
      recheckImpact(proof);
      delete failures[name];
      settled.push(name);
    } catch(e) {
      remaining.push({file:name,error:e.message});
    }
  }
  if (!opts.dry) writeState(st.head,{...st,manualFailures:failures});
  return {ok:remaining.length===0,mode:'manual',settled,remaining,push:false};
}
function runSync(opts={}) {
  const manual=opts.rel;
  const auto=!manual;
  const head=rev(SOURCE);
  const st=readState();
  const view=inventory(head);
  const manualFailures={...st?.manualFailures};
  if (auto && !st) {
    if (!opts.dry) writeState(head);
    return {ok:true,mode:'init',head,seeded:!opts.dry};
  }
  if (auto && st.head!==head) git(SOURCE,['merge-base','--is-ancestor',st.head,head]);
  const changed=auto && st.head!==head ?
    git(SOURCE,['diff','--name-only','--no-renames','-z',st.head,head,'--','scripts','adapters','regression'])
      .toString().split('\0').filter(f=>f && targetPath(f)) : [];
  const rows=select(view,st||{},changed,manual);
  rows.push(...expandRegressionLibDeps(head,view,rows));
  // 2026-12-24：本批 require 依赖拓扑排序，先依赖后调用方；同层新件优先。点名补仓同样需要。
  {
    const rank = r => (r.from.startsWith('scripts/lib/') ? 0 : r.from.startsWith('scripts/') ? 2 : 4) + (r.missing ? 0 : 1);
    const byTo = new Map(rows.map(r=>[r.to,r]));
    const deps = new Map(rows.map(r=>[r.to,new Set()]));
    for (const r of rows) {
      const base = path.posix.dirname(r.to);
      for (const m of r.text.matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
        let p = path.posix.normalize(path.posix.join(base,m[1]));
        if (!path.posix.extname(p)) p += '.cjs';
        if (p !== r.to && byTo.has(p)) deps.get(r.to).add(p);
      }
    }
    const indeg = new Map([...deps].map(([k,v])=>[k,v.size]));
    const rdeps = new Map(rows.map(r=>[r.to,[]]));
    for (const [k,set] of deps) for (const d of set) rdeps.get(d).push(k);
    const pick = list => list.sort((a,b)=>rank(a)-rank(b)||a.from.localeCompare(b.from));
    const ready = pick(rows.filter(r=>indeg.get(r.to)===0));
    const ordered = [];
    while (ready.length) {
      const r = ready.shift(); ordered.push(r);
      for (const nxt of rdeps.get(r.to)) {
        indeg.set(nxt, indeg.get(nxt)-1);
        if (indeg.get(nxt)===0) { ready.push(byTo.get(nxt)); pick(ready); }
      }
    }
    const cycle = pick(rows.filter(r=>!ordered.includes(r)));
    rows.splice(0, rows.length, ...ordered, ...cycle);
  }
  const files=rows.map(x=>x.from);
  if (!rows.length) {
    if (!opts.dry && auto && st.head!==head)
      writeState(head,{manualFailures,pushedHead:st?.pushedHead});
    return {ok:true,mode:'noop',head,files};
  }
  // 2026-12-24 主人令：自动同步与推送拆开——--auto 只同步到发布仓本地，不自动上网；
  // 只有点名 --sync --push 或显式 --push 才推 GitHub。
  const push=!auto && !!opts.push;
  const checkpoint={pending:files,fromTarget:st?.fromTarget || view.dst,manualFailures};
  if (st?.ownedHead===view.dst) checkpoint.ownedHead=st.ownedHead;
  if (st?.pushedHead) checkpoint.pushedHead=st.pushedHead;
  if (st?.verifyFailed)
    Object.assign(checkpoint,{failedAt:st.failedAt,verifyFailed:st.verifyFailed,recheck:st.recheck});
  if (auto && !opts.dry) writeState(st.head,checkpoint);
  try {
    if (!opts.dry) {
      if (auto) {
        const branch=git(TARGET,['symbolic-ref','--short','HEAD']).toString().trim();
        const tracking=rev(TARGET,'refs/remotes/origin/'+branch);
        // 发布仓允许领先远端（自己已同步待推的本地提交），但不允许与远端分叉。
        git(TARGET,['merge-base','--is-ancestor',tracking,view.dst]);
      }
    }
    const result=applyRows(rows,{dry:opts.dry,push},{
      commit(item) {
        const id=commitPublish(item,head);
        checkpoint.ownedHead=id;
        if (auto) writeState(st.head,checkpoint);
        return id;
      },
      verify(list) {
        const id=rev(TARGET);
        // 允许先提交修复本身，重跑用的是改后实物。
        // 上次复验红也可能是验红器自身缺口锁住了修复件本件：先让本批待同步件入库，再用改后实物重跑原判据。
        if (st?.verifyFailed && st?.recheck?.length && (auto || push || st.pending?.includes(manual))) {
          recheckImpact(st);
          delete checkpoint.verifyFailed;
          delete checkpoint.failedAt;
          delete checkpoint.recheck;
        }
        verifyManual(manualFailures,manual,push);
        for (const row of list) {
          verifyAt(row.to,row.text,id);
          cleanTarget(row.to);
        }
        if (rev(SOURCE)!==head || rev(TARGET)!==id || id!==(checkpoint.ownedHead||view.dst)) throw Error('同步期间提交发生变化，须重新核验');
        return id;
      },
      push:()=>pushPublish(),confirm:confirmRemote
    });
    if (auto && !opts.dry) writeState(head,{manualFailures,pushedHead:st?.pushedHead});
    if (!auto && !opts.dry && st) {
      const had = Object.keys(st.manualFailures||{}).length;
      const left = Array.isArray(st.pending) ? st.pending.filter(f=>f!==manual) : [];
      if (left.length !== (st.pending||[]).length || had !== Object.keys(manualFailures).length || st.error) {
        const next = {...st, manualFailures, pending:left};
        delete next.error;
        writeState(st.head, next);
      }
    }
    return {...result,mode:auto?'auto':'sync',source:head};
  } catch(e) {
    if (auto && !opts.dry) {
      const current=rev(TARGET);
      if (st.ownedHead===current && !checkpoint.ownedHead) checkpoint.ownedHead=current;
      if (current!==(checkpoint.ownedHead||view.dst)) {
        checkpoint.failedAt=current;
        checkpoint.verifyFailed=e.message;
        if (e.ownedHead===current) {
          checkpoint.ownedHead=current;
          checkpoint.recheck=e.recheck;
        }
      }
      writeState(st.head,{...checkpoint,error:e.message});
    } else if (manual && !opts.dry) {
      const current=rev(TARGET);
      if (current!==(checkpoint.ownedHead||view.dst)) {
        retainManualFailure(manualFailures,manual,current,e);
        writeState(st?.head||head,{...st,manualFailures});
      }
    }
    throw e;
  }
}
function sync(opts) {
  if (opts.dry) return runSync(opts);
  fs.mkdirSync(path.dirname(STATE),{recursive:true});
  const lock=STATE+'.lock';
  const fd=fs.openSync(lock,'wx');
  try { return runSync(opts); }
  finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}
// 2026-12-24 主人令：同步只落本地发布仓，推送必须等待显式口令。
function pushReady(opts={}) {
  const st=readState();
  if (!st) throw Error('没有同步记录，不能推送');
  if (Array.isArray(st.pending) && st.pending.length) throw Error('仍有未同步文件，先完成同步再推送');
  if (st.verifyFailed) throw Error('发布仓复验未通过，先修复再推送');
  const head=rev(TARGET);
  if (opts.dry) return {ok:true,mode:'push',preview:true,head,push:false};
  fs.mkdirSync(path.dirname(STATE),{recursive:true});
  const lock=STATE+'.lock';
  const fd=fs.openSync(lock,'wx');
  try {
    const p=pushPublish();
    if (!p.ok) throw Error('发布仓推送失败，保留本地提交待重试：'+p.tail);
    confirmRemote(head);
    writeState(st.head,{...st,pushedHead:head});
    return {ok:true,mode:'push',head,pushed:true};
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}
function syncOne(rel,opts={}) { return sync({...opts,rel}); }
function autoSync(opts={}) { return sync({...opts,rel:undefined}); }

function selfCheck() {
  const checks=[];
  const ck=(n,ok)=>checks.push([n,!!ok]);
  checkMapping(ck);
  ck('历史公开占位符与品牌映射等价不重写公开，真实代码变化仍识别',
    historicalMappingEquivalent("const p='E:\\\\songduke\\\\ypb.php';", "const p='<PROJECT_HOME>\\\\ypb.php';") &&
    historicalMappingEquivalent('tenonrailBase();', 'tenonrailBase();') &&
    !historicalMappingEquivalent('const x=1;', 'const x=2;') && !historicalMappingEquivalent(undefined, 'x'));
  const proof=[[6,sha('before'),'after']];
  ck('仅允许登记的公开字面替换，追加内容、改变真假和空改动均拒绝',
    identityOnly('before:true','after:true',proof) && !identityOnly('before:true','after:false',proof)
    && !identityOnly('before:true','after:true ',proof) && !identityOnly('before','before',proof)
    && !identityOnly('before','after',[]) && !identityOnly('before:ok','after:',proof));
  ck('目标仅限脚本及适配器，拒绝越界与本仓专用件', !targetPath('../../evil.cjs') &&
    targetPath('adapters/grok-build-hooks.cjs')?.rel==='adapters/grok-build-hooks.cjs' &&
    !targetPath('scripts/lib/../x.cjs') && !targetPath('scripts/.env'));
  ck('同步描述不会恒为同一句话',syncMessage(['按入口扫描'], '')!==syncMessage(['补齐项目配置'], '') &&
    syncMessage(['甲','乙','丙'],'').includes('另 1 项能力'));
  ck('状态文件不在发布脚本目录',path.dirname(STATE)===path.join(SOURCE,'.tenonrail'));
  const a={from:'scripts/a.cjs',to:'scripts/a.cjs',text:'a',leaks:[],same:false};
  const b={...a,from:'adapters/b.cjs',to:'adapters/b.cjs',missing:true};
  const done={...a,same:true};
  const view={items:[a,b]};
  ck('首次增量取交集，未更改的历史差异不追溯，新增件即使无新提交仍入列',
    select(view,{},[],null).map(x=>x.from).join()===b.from && select(view,{},[a.from],null).length===2 &&
    status(view)[0].to===a.to && pendingUploads(view).eligibleCount===1);
  ck('上次失败进入待续，同内容但未入库仍需提交',
    select(view,{pending:[a.from]},[],null).includes(a));
  const trace=[];
  let rejected=false;
  try { recheckImpact({verifyFailed:'缺凭据',recheck:[]}); } catch(e) { rejected=/缺少上次复验明细/.test(e.message); }
  ck('缺复验回执时不能自动放行',rejected);
  const good={name:'local/example',ok:true,kind:'green',exit:0,process:{terminalCount:1}};
  const accepts=rows=>checkedSuites(['example'],{status:0,stdout:JSON.stringify(rows)});
  ck('原检查必须逐项有成功回执，缺件、错名、重复和未验均拒绝',
    accepts([good]) && !accepts([]) && !accepts([good,good]) && !accepts([{...good,name:'local/other'}])
    && !accepts([{...good,kind:'missing',red:false,ok:false}]) && !accepts([{...good,process:{terminalCount:0}}]));
  const failures={};
  retainManualFailure(failures,a.from,'new',{ownedHead:'new',message:'复验红',recheck:['suite-a']});
  let calls=0;
  verifyManual(failures,b.from,false,()=>calls++);
  ck('不相关的本地修改不冲销点名失败记录',!calls && failures[a.from]?.failedAt==='new');
  let held=false;
  try { verifyManual(failures,a.from,false,()=>{throw Error('仍红');}); } catch(e) { held=e.message==='仍红'; }
  ck('点名重试复验红不消账', held && failures[a.from]?.recheck[0]==='suite-a');
  verifyManual(failures,b.from,true,proof=>{if(proof.recheck[0]==='suite-a') calls++;});
  ck('推送前复验原判据，绿后才消账',calls===1 && !Object.keys(failures).length);
  retainManualFailure(failures,b.from,'other',{message:'无回执'});
  let refused=false;
  try { verifyManual(failures,b.from,false); } catch(e) { refused=/缺少上次复验明细/.test(e.message); }
  ck('点名失败缺回执不能跳过', refused && !!failures[b.from]);
  const ops={commit:()=>trace.push('直写'),verify:()=>trace.push('验提交'),
    push:()=>{trace.push('推');return {ok:true};},confirm:()=>trace.push('核远端')};
  function failed(rows,op) {
    try { applyRows(rows,{push:true},{...ops,...op});return false; }
    catch(e) { return e.message.includes('失败'); }
  }
  applyRows([a],{dry:true,push:true},ops);
  ck('点名预演即使含 push 也不调用写入、提交或联网',!trace.length);
  applyRows([b],{push:true},ops);
  ck('新件先直写验提交，推送后复核',trace.splice(0).join()==='直写,验提交,推,核远端');
  applyRows([a],{push:false},ops);
  ck('点名不推也须提交',trace.splice(0).join()==='直写,验提交');
  ck('直写失败不能推',failed([a],{commit:()=>{throw Error('失败');}}) && !trace.length);
  ck('推送失败不能盖完成',failed([a],{push:()=>({ok:false})}) && trace.splice(0).join()==='直写,验提交');
  applyRows([done],{push:true},ops);
  ck('推送失败后重试不重复提交',trace.splice(0).join()==='验提交,推,核远端');
  ck('远端不一致仍失败',failed([done],{confirm:()=>{throw Error('失败');}}));
  ck('禁词与来源冲突不放行',[{...a,leaks:['private']},{...a,from:b.from}].every(row=>{
    try { select({items:[a,row]},{},[a.from,row.from]);return false; } catch {return true;}
  }));
  const committed=rev(SOURCE);
  const all=tree(SOURCE,committed);
  ck('从源提交读取已跟踪脚本和适配器',all.has(self) && all.has('adapters/workbuddy-hooks.cjs') &&
    blobs(SOURCE,new Map([[self,all.get(self)]])).get(self).includes('function syncOne('));
  const ownText=fs.readFileSync(__filename,'utf8');
  ck('自动同步只写发布仓本地提交，不自动推送；推送必须显式 --push',
    ownText.includes('const push=!auto && !!opts.push;') && ownText.includes('function pushReady(') &&
    ownText.includes("if (auto && argv.includes('--push'))"));
  if (!portable) {
    ck('post-commit挂了自动同步',fs.existsSync(hook) && fs.readFileSync(hook,'utf8').includes(path.basename(self)+'" --auto'));
    const snapshot=inventory();
    ck('状态核对读取目标提交而非残留工作区', snapshot.dst===rev(TARGET) && !snapshot.items.some(r=>r.same&&r.missing));
    ck('以两个提交比对，差异不依赖临时文件',snapshot.items.length>0 && status(snapshot).every(r=>r.to&&r.from));
  }
  for(const [name,ok] of checks) console.log((ok?'[OK] ':'[BAD] ')+name);
  if(checks.some(x=>!x[1])) process.exitCode=1;
  console.log('[发布同步机] '+(process.exitCode?'有红':'全绿'));
}
function main() {
  const argv=process.argv.slice(2);
  if (argv.length===1 && argv[0].startsWith('--verify-identity=')) return verifyIdentity(argv[0].slice('--verify-identity='.length));
  if (argv.includes('--self-check')) return selfCheck();
  if (argv.includes('--status')) {
    const st=readState(), rows=status();
    console.log(JSON.stringify({checkpoint:st,changed:rows.length,files:rows},null,2));
    return;
  }
  if (argv.includes('--list')) {console.log(JSON.stringify(pendingUploads(),null,2));return;}
  if (argv.includes('--recheck-manual')) {
    if (argv.includes('--auto') || argv.some(a=>a.startsWith('--sync=')) || argv.includes('--push')) return usage();
    const r=settleManual({dry:argv.includes('--dry')});
    console.log(JSON.stringify(r,null,2));
    if (!r.ok) process.exitCode=1;
    return;
  }
  const file=argv.find(a=>a.startsWith('--sync='))?.slice(7);
  const auto=argv.includes('--auto');
  const pushOnly=argv.includes('--push') && !auto && !file;
  const usage=()=>{console.error('用法：--auto [--dry] | --push [--dry] | --sync=<路径> [--push] [--dry] | --recheck-manual [--dry] | --status | --list | --self-check');process.exitCode=2;};
  if (argv.some(a=>!/^--(?:auto|dry|push|init|recheck-manual|sync=.+)$/.test(a))) return usage();
  if (auto && argv.includes('--push')) {console.error('[发布同步机] --auto 只同步到发布仓本地，不推送；推送请显式 --push');process.exitCode=2;return;}
  if (!auto && !file && !pushOnly) return usage();
  if (auto && file) return usage();
  if (argv.includes('--init') && (!auto || readState())) throw Error('已有同步点，拒绝跳过待办');
  const opts={dry:argv.includes('--dry'),push:argv.includes('--push')};
  const r=pushOnly ? pushReady(opts) : auto ? autoSync(opts) : syncOne(file,opts);
  console.log(JSON.stringify(r,null,2));
}
if (require.main===module) {
  try { main(); }
  catch(e) {
    console.error('[发布同步机] '+e.message);
    process.exitCode=1;
  }
}
module.exports={publishTool,identityOnly,historicalMappingEquivalent,publicMappingCanon,mapName,mapText,mapIdentity,scanSensitive,targetPath,relativeRegressionLibRequires,expandRegressionLibDeps,syncOne,pushReady,status,pendingUploads,pushPublish,autoSync,syncMessage,commitDescriptions,commitPublish,readState,writeState,settleManual,STATE,FORBIDDEN,LOCAL_ONLY,PUBLIC_FORK_FROZEN};
