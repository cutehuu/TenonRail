'use strict';
// 主机盘点只认当前机器提交的登记、工具册和实物挂载点。产品仓档案与手册副本不能代替登记。
const fs = require('node:fs');
const path = require('node:path');
const sweep = require('../../scripts/tenonrail-sweep-hosts.cjs');
const {gitAt} = require('../../scripts/lib/tenonrail-project-git.cjs');
const ROOT = require('../lib/repo-root.cjs').repoRoot();
const MANIFEST = 'regression/manifests/sweep-hosts.json';

function records(file) {
  return JSON.parse(fs.readFileSync(path.join(ROOT,file),'utf8'));
}

function committed(ref) {
  if (!(ref==='HEAD' || /^[0-9a-f]{40}$/.test(ref))) return null;
  const r=gitAt(ROOT,['show',ref+':'+MANIFEST]);
  return r.status===0 ? JSON.parse(r.stdout).hosts : null;
}

function hosts() {
  try { return Object.keys(records(MANIFEST).hosts).sort(); } catch { return []; }
}

function run() {
  const lines=[];
  let ok=true;
  function pass(name,cond) {
    if (!cond) ok=false;
    lines.push((cond?'[OK] ':'[FAIL] ')+name);
  }
  const names=hosts();
  const listed=records(MANIFEST).hosts;
  const tools=records('regression/manifests/tenonrail-tools.json').tools;
  const parts=records('regression/manifests/arch-parts.json').parts;
  const pinned=committed('HEAD');
  const actual=sweep.diff();
  const registered=file=>typeof file==='string' && Object.hasOwn(tools,file)
    && fs.statSync(path.join(ROOT,file),{throwIfNoEntry:false})?.isFile();
  pass('两本册均有实物，清扫机的两处入库宿主均在册',Array.isArray(parts) && parts.length>0 &&
    Object.keys(tools).length>0 && ['seal-commit','seal-machine'].every(n=>names.includes(n)));
  pass('机器提交、宿主册和实际挂载点逐个同名同路径',!!pinned && names.length>=2 &&
    Object.keys(pinned).length===names.length && names.every(n=>pinned[n]===listed[n] &&
    actual.scan.hosts[n]===listed[n] && registered(listed[n])) &&
    !actual.missing.length && !actual.extra.length && !actual.moved.length);
  pass('非法提交与缺对象拒绝，工作区残件不能代替已提交的宿主册',
    !committed('not-an-object') && !committed('0'.repeat(40)));
  const family=fs.readdirSync(path.join(ROOT,'scripts'))
    .filter(f=>/\.cjs$/.test(f) && /commit|seal|edit-tail/.test(f)).map(f=>'scripts/'+f);
  const missing=family.filter(f=>!registered(f));
  pass('提交与收口一族逐件在册 '+missing.join(', '),family.length>=6 && !missing.length);
  pass('工具册反查提交与收口一族无失踪实物',Object.keys(tools)
    .filter(p=>/^scripts\/[^/]+\.cjs$/.test(p) && /commit|seal|edit-tail/.test(p) && tools[p]?.status!=='removed')
    .every(p=>family.includes(p)));
  return {name:'local/inventory-hosts',ok,lines};
}

module.exports={name:'local/inventory-hosts',run,hosts};
if (require.main===module) {
  const r=run();
  console.log(r.lines.join('\n'));
  process.exitCode=r.ok ? 0 : 1;
}
