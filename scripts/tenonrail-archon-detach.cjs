#!/usr/bin/env node
/* 拆仓后本命令只核对归属。历史整目录清除已经退役，禁止在当前仓重演。 */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'..');
const TARGETS=['scripts','regression','adapters','.tenonrail'];
const FIXED=new Set(['config/archon-paths.json','config/projects/registry.json','docs/wip/_队列.json']);
const HISTORY = [
  {id:'3dc0ace2',matches:owned},
  {id:'cbef5348',matches:processRecord},
];
function processRecord(name) {
  if (!name || name.includes('\\') || name.split('/').some(part=>!part || part==='.' || part==='..')) return false;
  return /^docs\/wip\/(?:(?:_drafts\/)?[^\/]+\.cjs|[^\/]+\.(?:lock|jsonl)|_派单-[^\/]+\.txt|_ck_[^\/]+\.txt|_(?:代写窗待发|写窗名册|托管控制)\.txt|_运行模式\.json|_发版-正路已跟\.stamp|_派单通道\.retired|_进度同步\.last)$/u.test(name);
}
function owned(name) {
  if (!name || name.includes('\\') || name.split('/').some(part=>!part || part==='.' || part==='..')) return false;
  return FIXED.has(name) || /^(?:scripts|regression|adapters|\.tenonrail|docs\/机器)\//.test(name)
    || /^docs\/wip\/(?:(?:_int|_delivered|_evidence-attempts|_knife-test|_emu|_emu-asserts)\/|[^/]+-(?:gap3|check3)\.lock$)/.test(name);
}
function git(cwd,args) {
  const env={...process.env,GIT_OPTIONAL_LOCKS:'0'};
  for (const k of Object.keys(env)) if (/^GIT_(?:DIR|COMMON_DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|PREFIX)$/.test(k)) delete env[k];
  return cp.execFileSync('git',args,{cwd,env,windowsHide:true,encoding:'utf8',maxBuffer:32*1024*1024});
}
function tracked(root,ref,accept=owned) {
  const raw=git(root,['ls-tree','-r','-z',ref,'--',...TARGETS,'docs/机器','docs/wip','config']);
  const rows=new Map();
  for (const item of raw.split('\0').filter(Boolean)) {
    const [header,name]=item.split('\t');
    if (accept(name)) rows.set(name,header.split(' ')[2]);
  }
  return rows;
}
function matching(rows,entries,accept=owned) {
  const seen=new Set();
  return rows.size>0 && entries.length===rows.size && entries.every(row=>{
    if (!accept(row.path) || seen.has(row.path) || rows.get(row.path)!==row.blob) return false;
    seen.add(row.path); return true;
  });
}
function precheck() {
  const paths=require('./lib/tenonrail-paths.cjs');
  const profile=paths.currentProject();
  if (!profile?.takenOver || !/^[\w-]+$/.test(profile.project)) throw Error('缺唯一接管项目');
  const product=fs.realpathSync(paths.projectHome());
  if (!path.relative(product,fs.realpathSync(ROOT)) || path.relative(product,fs.realpathSync(profile.projectHome))
    || path.relative(product,fs.realpathSync(git(product,['rev-parse','--show-toplevel']).trim()))) throw Error('根重合、非登记路径或不是独立产品仓');
  const records=[];
  const remaining=[...tracked(product,'HEAD',name=>owned(name) || profile.project==='your-project' && processRecord(name)).keys()];
  for (const name of ['config/archon-paths.json','config/projects/registry.json']) {
    if (!fs.existsSync(path.join(ROOT,name))) throw Error('机器配置缺失：'+name);
    if (fs.existsSync(path.join(product,name)) && !remaining.includes(name)) remaining.push(name);
  }
  if (profile.project==='your-project') for (const {id,matches} of HISTORY) {
    const inventory='docs/历史方案/鲁班锁拆仓归档-鲁班锁-'+id+'.json';
    const frozen=JSON.parse(git(ROOT,['show','HEAD:'+inventory]));
    if (frozen.project!==profile.project || !/^[0-9a-f]{40}$/.test(frozen.source) || frozen.count!==frozen.entries.length
        || !frozen.source.startsWith(id) || !matching(tracked(product,frozen.source,matches),frozen.entries,matches)) throw Error('原始提交与归档索引不相符');
    const zip=path.join(ROOT,'.tenonrail','product-history',profile.project,frozen.source+'.git.zip');
    const ok=fs.existsSync(zip) && crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex')===frozen.sha256;
    records.push({source:frozen.source,files:frozen.count,ok});
  }
  return {ok:!remaining.length && records.every(row=>row.ok),project:profile.project,records,remaining};
}
function apply() {return {ok:false,reason:'整目录拆除已经退役。用 --status 核对登记仓和历史归档，禁止按目录数量删除。'};}
function selfCheck() {
  const checks=[];
  const ck=(name,ok)=>checks.push({name,ok:!!ok});
  const file='docs/wip/_int/old.cjs', rows=new Map([[file,'v1'],['docs/机器/note.md','v2']]);
  const entries=[...rows].map(([path,blob])=>({path,blob}));
  ck('按原提交逐件核实',matching(rows,entries));
  ck('同数错件、重复、漂移和漏件都拒绝',!matching(rows,[entries[0],entries[0]]) && !matching(rows,[...entries.slice(1),{path:file,blob:'stale'}])
    && !matching(rows,entries.slice(1)) && !matching(rows,[entries[1],{path:'docs/wip/_int/wrong.cjs',blob:'v1'}]));
  ck('归属边界不接收产品文件或越界名称',!owned('content/app.js') && !owned('docs/wip/_int/../../other') && !owned('docs/wip/_drafts/live.md'));
  ck('另核外层脚本和机器回执，保留产品稿、附件与用户文字', ['_drafts/_scc-probe.cjs','_发版-正路已跟.stamp','_派单-A.txt','_稿归档索引.jsonl','_a-plan-freeze.lock']
    .every(f=>processRecord('docs/wip/'+f) && !owned('docs/wip/'+f))
    && ['_drafts/live.md','_drafts/a.diff','_请示-a.txt','_A3放行.txt','_int/b.cjs','../x.cjs'].every(f=>!processRecord('docs/wip/'+f)));
  ck('历史命令拒绝整仓操作',apply().ok===false);
  return {ok:checks.every(row=>row.ok),checks};
}
if (require.main===module) {
  const args=process.argv.slice(2);
  if (args.includes('--self-check')) {
    const r=selfCheck();
    for (const row of r.checks) console.log((row.ok?'[OK] ':'[FAIL] ')+row.name);
    process.exitCode=r.ok?0:1;
  } else if (args.includes('--apply')) {
    console.error(apply().reason); process.exitCode=7;
  } else if (args.includes('--status') || args.includes('--check')) {
    const r=precheck(); console.log(JSON.stringify(r)); process.exitCode=r.ok?0:1;
  } else console.log('用法：node scripts/tenonrail-archon-detach.cjs --status | --self-check');
}
module.exports={precheck,apply,selfCheck,TARGETS};
