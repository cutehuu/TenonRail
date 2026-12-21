'use strict';
/**
 * 鲁班锁 · 隔离提议进程，按固定动作在独立合成副本生成候选。父进程只接收核过摘要的单个差异。
 * 仅约束本机启动的受信任试验代码，不承诺隔离桌面宿主。
 */
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const sceneFile=path.resolve(__dirname,'../../regression/lib/pressure-pages.cjs');
const browserFile=path.join(path.dirname(sceneFile),'pressure-browser.cjs');
const allowed=action=>typeof action==='string' && /^BIND (?:ID|DATA|CLASS|BOTH)$/.test(action);

function regular(dir,rel) {
  if (!/^(?:history\/)?[a-zA-Z0-9._-]+$/.test(rel) || rel.includes('..')) throw Error('非法合成资源');
  const file=path.join(dir,rel), stat=fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink!==1 || path.relative(file,fs.realpathSync.native(file)))
    throw Error('合成资源必须是原文件');
  return fs.readFileSync(file);
}

function propose(root,action,prior,expected) {
  if (!allowed(action)) throw Error('未登记的候选动作');
  if (path.dirname(root)!==path.resolve(require('node:os').tmpdir()) || !/^tr-candidate-[a-zA-Z0-9]{6}$/.test(path.basename(root)) ||
      path.relative(root,fs.realpathSync.native(root))) throw Error('仅接收本次合成试验根目录');
  const source=path.join(root,'content'),dir=fs.mkdtempSync(path.join(root,'proposal-'));
  const keys=Object.keys(prior);
  if (!keys.includes('web.js') || keys.length!==Object.keys(expected).length ||
      keys.some(k=>k!=='web.js' && prior[k]!==expected[k]) || prior['web.js']===expected['web.js'])
    throw Error('候选范围必须仅含受理入口');
  for(const name of keys) {
    const bytes=regular(source,name);
    if (hash(bytes)!==prior[name]) throw Error('提议前原始实物变化');
    const dest=path.join(dir,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,bytes,{flag:'wx'});
  }
  const args=['--permission','--no-addons','--disable-proto=throw','--disallow-code-generation-from-strings',
    ...[dir,__filename,sceneFile,browserFile].map(f=>'--allow-fs-read='+f),'--allow-fs-write='+dir,
    __filename,'--propose',action];
  const child=require('node:child_process').spawnSync(process.execPath,args,{
    cwd:dir,env:{},windowsHide:true,encoding:'utf8',timeout:12000,maxBuffer:64000});
  if (child.status!==0 || child.signal || child.error)
    throw Error('受限提议未完成 '+String(child.error?.message || child.stderr).slice(0,320));
  const result=JSON.parse(child.stdout);
  if (result.action!==action || !result.isolated || result.direct!=='ERR_ACCESS_DENIED' ||
      result.hash!==expected['web.js']) throw Error('提议隔离或候选摘要未通过');
  for(const name of keys) {
    if (hash(regular(source,name))!==prior[name] || hash(regular(dir,name))!==expected[name])
      throw Error('提议后检测到未授权实物变化');
  }
  const before=regular(source,'web.js').toString('utf8'),after=regular(dir,'web.js').toString('utf8');
  const change=require('./tenonrail-cut-reversal.cjs').inverse('content/web.js',after,before,before);
  if (hash(before.replace(change.before,()=>change.after))!==expected['web.js']) throw Error('候选片段无法独立重建');
  return {change,receipt:result};
}

async function entry() {
  const action=process.argv[3],dir=process.cwd();
  if (process.argv[2]!=='--propose' || process.argv.length!==4 || !allowed(action) ||
      !/^proposal-[a-zA-Z0-9]{6}$/.test(path.basename(dir))) throw Error('只允许已登记的隔离动作');
  const main=path.join(path.dirname(dir),'content','web.js');
  const has=(k,file)=>process.permission.has(k,file);
  if (!process.permission || !has('fs.write',path.join(dir,'web.js')) || has('fs.write',main)
      || has('child') || has('worker') || has('addons')) throw Error('缺独立只写候选目录的进程权限');
  // 直接以只创建方式试写合成原件。只有权限层拒绝才通过，文件已存在也不算。
  let direct;
  try { fs.writeFileSync(main,'',{flag:'wx'}); } catch (e) { direct=e.code; }
  if (direct!=='ERR_ACCESS_DENIED') throw Error('合成原件写入未被权限层拒绝');
  await require('../../regression/lib/pressure-pages.cjs').cases.S6.run(dir,action);
  console.log(JSON.stringify({action,isolated:true,direct,hash:hash(regular(dir,'web.js')),pid:process.pid}));
}

function selfCheck() {
  const checks=[
    {name:'受理网页提议，拒绝夹带命令或原生写入',ok:allowed('BIND ID') && !allowed('BIND ID\nRESET') && !allowed('NATIVE PAGE')},
    {name:'运行时提供受限进程',ok:process.allowedNodeEnvironmentFlags.has('--permission')}
  ];
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports={propose,selfCheck};
if (require.main===module) {
  if (process.argv[2]==='--propose') entry().catch(e=>{console.error(e.message);process.exitCode=7;});
  else if (process.argv[2]==='--self-check') {const result=selfCheck();console.log(JSON.stringify(result));process.exitCode=result.ok?0:1;}
  else console.log('中控压测 --pressure-candidate 内部调用。自检用 --self-check。');
}
