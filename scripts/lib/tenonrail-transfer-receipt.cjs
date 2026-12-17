'use strict';
/**
 * 鲁班锁 · 传输回执，按原轮和动作占用发送权，复用前核对参数与实物回执。
 */
const fs=require('node:fs'),path=require('node:path');
const same=require('node:util').isDeepStrictEqual;
const WRITES = new Set(['apk_upload','publish_ota','upload_fast','prune_ota']);
function transferKey(st,id,request,opts) {
  const subject=fs.realpathSync.native(opts.file);
  const order={project:st.project || subject,taskId:st.taskId || st.runId,
    dispatch:st.consoleRunId || st.runId,runId:st.runId,
    version:st.shipReadHead || st.startHead || st.head || String(st.revision||'')};
  return require('./tenonrail-action-receipt.cjs').instance(order,id,{preset:st.preset||'',request});
}

// 传输前按动作占一次。即使子进程用另一份有效令牌重来，发送权也不会随令牌刷新。
function reserve(st,id,request,opts) {
  const effect=st.effects[id], key=transferKey(st,id,request,opts);
  if(effect.request || effect.instance)throw Error('原轮已有传输意图，只能先核对实物 '+id);
  const base=path.dirname(fs.realpathSync.native(opts.file));
  const owner=path.resolve(base,'../../..');
  const normal=path.relative(base,path.join(owner,'docs','plan-exec','发布记录'))==='';
  const dir=normal ? path.join(owner,'.tenonrail','artifact-claims') : path.join(base,'.transfer-claims');
  fs.mkdirSync(dir,{recursive:true});
  if(path.relative(dir,fs.realpathSync.native(dir)))throw Error('传输认领目录不可重定向');
  try {
    fs.writeFileSync(path.join(dir,'transfer-'+key.id+'.json'),JSON.stringify(key),{flag:'wx',flush:true,mode:0o600});
  } catch(e) {
    if(e.code==='EEXIST')throw Error('同一传输已认领，保留原单核对 '+id);
    throw e;
  }
  effect.instance=key;
  effect.request=request;
  return st;
}

function matches(id,request,receipt) {
  if(!receipt || !request)return false;
  if(id==='upload_fast')return receipt.revision===request.revision && receipt.packageSha256===request.sha256;
  if(id==='publish_ota')return receipt.oss===true && receipt.revision===request.revision;
  const apk=id==='apk_upload' && request.targets.find(item=>item.key==='oss:official');
  return !!apk && receipt.sha256===apk.sha256 && receipt.bytes===apk.bytes;
}

function priorTransfer(st,id,opts) {
  const prior=st.effects?.[id];
  if(!WRITES.has(id) || !prior)return null;
  const key=prior.instance && prior.request && transferKey(st,id,prior.request,opts);
  if(!opts?.readExisting || !key || !same(prior.instance,key) ||
     (opts.expectedRequest && !same(opts.expectedRequest,prior.request)) ||
     prior.phase!=='confirmed' || !matches(id,prior.request,prior.receipt) || !st.steps.some(s=>s.id===id && s.status==='ok'))
    throw Error('原轮已有动作，不能覆盖或重传，请核对原回执 '+id);
  return {reused:true,instance:key,receipt:prior.receipt};
}

function checkEnd(st,id,result) {
  const prior=st.effects?.[id];
  if(!prior || !WRITES.has(id))return;
  if(prior.phase==='confirmed' && (result.status!=='ok' || !same(prior.receipt,result.receipt)))
    throw Error('不得覆盖已确认的发版回执 '+id);
  if(prior.instance && result.status==='ok' && !matches(id,prior.request,result.receipt))
    throw Error('传输回执与本轮参数不符 '+id);
}
module.exports={reserve,priorTransfer,checkEnd};
