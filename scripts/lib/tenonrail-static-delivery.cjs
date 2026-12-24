'use strict';
/**
 * 鲁班锁 · 静态正文直传
 * 发版机 web_fast 内部按完整差异选择，调用站点传输并核对线上原文。
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {promisify} = require('node:util');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const normalize = bytes => bytes.toString('utf8').replace(/\r\n/g,'\n');

function select(root, opts, ids, standard, log) {
  if (opts.preset !== 'web_fast' || opts.resumeOf ||
      ![ids,opts.order || ids].every(list=>JSON.stringify(list) === JSON.stringify(standard))) return null;
  try {
    const paths = require('./tenonrail-paths.cjs');
    const project = paths.currentProject();
    if (project?.project !== 'tenonrail' || path.relative(project.projectHome, paths.projectHome())) return null;
    const history = name=>{
      const file = path.join(root,'docs','plan-exec','发布记录','deploy-'+name+'.jsonl');
      if (name==='recovered' && !fs.existsSync(file)) return [];
      return fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line))
        .filter(row=>!row.project || row.project===project.project);
    };
    const decide = require('./tenonrail-release-decide.cjs');
    const runs = history('runs');
    const recovered = history('recovered');
    const base = decide.releaseBaselines(runs,recovered);
    const home = project.projectHome;
    const head = require('./tenonrail-project-git.cjs').gitAt(home,['rev-parse','HEAD']).stdout.trim();
    if (process.env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD && process.env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD!==head) return null;
    const batch = decide.staticPages(home,base.lastOkProductHead,head);
    if (!batch) return null;
    const current = runs.findLast(r=>r.ok && r.shipIdentity?.productHead===batch.base &&
      r.shipIdentity.snapshotHead===base.lastOkHead);
    const archived = recovered.findLast(r=>r.status==='archived' && r.productHead===batch.base &&
      r.originalSnapshot===base.lastOkHead);
    const revision = archived?.revision || current?.shipIdentity.onlineRevision;
    if (!/^\d{1,16}$/.test(revision || '')) return null;
    const origin = require('./tenonrail-project-config.cjs').get(undefined,'server.verifyBase').replace(/\/+$/,'');
    if (origin!=='https://example.com/tenonrail') return null;
    const files = batch.files.map(f=>({path:f.file,bytes:f.after.length,sha256:sha(f.after),previous:sha(f.before)}));
    const receipt = {kind:'static-direct',productHead:head,base:batch.base,files,revision:String(revision),
      packageSha256:sha(JSON.stringify(files))};
    log('[静态直传] 仅正文与联系方式，免整仓质检和打包：'+files.map(f=>f.path).join('、'));
    return {order:['preflight','upload_fast','verify'],run:(id,ctx)=>run(id,ctx,batch,origin,receipt)};
  } catch (error) {
    log('[网页发布] 不能确定完整静态差异，保留原流程：'+error.message);
    return null;
  }
}

async function readPublic(url) {
  const res = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),cache:'no-store'});
  if (res.status!==200) throw Error('公开地址未返回 200：'+url);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!Buffer.from(bytes.toString('utf8')).equals(bytes)) throw Error('公开地址编码不符：'+url);
  return bytes;
}

async function checkPublic(origin,batch,revision,side,get=readPublic) {
  const manifest = await get(origin+'/app/mobile/native/manifest.json');
  if (String(JSON.parse(manifest).revision)!==revision) throw Error('线上版本已变化，不能沿用原发布基线');
  for (const f of batch.files) {
    const bytes = await get(origin+'/'+f.file);
    if (side==='after' ? !bytes.equals(f.after) : normalize(bytes)!==normalize(f.before))
      throw Error('静态页公开地址与'+(side==='before'?'上轮发布':'本轮上传')+'不一致：'+f.file);
  }
}

function transport(sftp,env,site) {
  const op = name=>promisify(sftp[name].bind(sftp));
  const remote = file=>site.remoteForFtpRel(env,file);
  async function read(file) {
    for (const dir of new Set(['legal',path.posix.dirname(file)])) {
      if (!(await op('lstat')(remote(dir))).isDirectory()) throw Error('站点目录不是普通目录：'+dir);
    }
    const stat = await op('lstat')(remote(file));
    if (!stat.isFile() || stat.size>262144) throw Error('目标不是普通小文件：'+file);
    return op('readFile')(remote(file));
  }
  async function replace(file,expected,next) {
    const tmp = remote(file)+'.'+crypto.randomUUID()+'.tmp';
    const rename = op('ext_openssh_rename');
    let staged = false;
    try {
      await op('writeFile')(tmp,next,{flag:'wx',mode:0o644});
      staged = true;
      if (!(await op('readFile')(tmp)).equals(next)) throw Error('临时文件读回不符：'+file);
      if (!(await read(file)).equals(expected)) throw Error('替换前目标已变化：'+file);
      await rename(tmp,remote(file));
      staged = false;
    } finally {
      if (staged) await op('unlink')(tmp);
    }
  }
  return {read,replace};
}

async function deliver(files,io,claim,verify,checkActive) {
  const todo = [], sent = [];
  for (const f of files) {
    const original = await io.read(f.file);
    if (normalize(original)!==normalize(f.before)) throw Error('远端前像已变化：'+f.file);
    todo.push({...f,original});
  }
  checkActive();
  claim();
  try {
    for (const f of todo) {
      checkActive();
      await io.replace(f.file,f.original,f.after);
      sent.push(f);
      if (!(await io.read(f.file)).equals(f.after)) throw Error('上传后原件读回不符：'+f.file);
    }
    await verify();
  } catch (error) {
    const pending = [];
    for (const f of sent.reverse()) {
      try {
        await io.replace(f.file,f.after,f.original);
        if (!(await io.read(f.file)).equals(f.original)) throw Error('未恢复');
      } catch { pending.push(f.file); }
    }
    throw Error(error.message+(pending.length?'；需核对远端：'+pending.join('、'):'；已确认替换的文件均已恢复'));
  }
}

async function run(id,ctx,batch,origin,receipt) {
  if (!ctx.shipReadHead || ctx.shipProductHead!==batch.head || ctx.project!=='tenonrail')
    throw Error('本轮产品快照与静态页判定不符');
  const check = side=>checkPublic(origin,batch,receipt.revision,side);
  if (id==='preflight') return check('before');
  if (id==='verify') {
    await check('after');
    return {...receipt,checked:true,snapshotHead:ctx.shipReadHead};
  }
  if (id!=='upload_fast') throw Error('静态直传不支持该步骤');
  const gate = require('./tenonrail-console-gate.cjs').verify(process.env,'release-pipeline');
  const state = require('./tenonrail-deploy-state.cjs');
  const current = state.readState(ctx.stateOpts);
  if (!gate.ok || gate.runId!==ctx.consoleRunId || current?.consoleRunId!==gate.runId ||
      current.runId!==ctx.runId || current.shipProductHead!==batch.head || current.preset!=='web_fast' ||
      !current.steps.some(s=>s.id==='preflight' && s.status==='ok')) throw Error('静态直传缺本轮派发或前像');
  const active = ()=>{
    if (require('./tenonrail-console-bus.cjs').releaseCancelled(gate.runId)) throw Error('原派发已取消');
  };
  const reserve = ()=>state.recordUploadIdentity({sha256:receipt.packageSha256,revision:receipt.revision},ctx.stateOpts);
  const site = require('../deploy-sftp.cjs');
  const env = site.loadSiteDeployEnv();
  await site.withSftp(env,sftp=>deliver(batch.files,transport(sftp,env,site),reserve,()=>check('after'),active));
  ctx.log('[静态直传] 已按原件和公开地址核对 '+receipt.files.length+' 页，清单 '+receipt.packageSha256);
  return receipt;
}

async function selfCheck() {
  const assert = require('node:assert/strict');
  const files = ['legal/privacy.html','legal/paid/privacy.html'].map(file=>
    ({file,before:Buffer.from('旧'),after:Buffer.from('新')}));
  const init = ()=>new Map(files.map(f=>[f.file,f.before]));
  let remote = init(), writes = 0, claims = 0;
  const io = {read:async key=>remote.get(key), replace:async (key,expected,value)=>{
    assert.deepEqual(remote.get(key),expected);
    remote.set(key,value);
    writes++;
  }};
  const get = async url=>url.endsWith('manifest.json') ? Buffer.from('{"revision":7}') : io.read(url.slice(1));
  const verify = ()=>checkPublic('',{files},'7','after',get);
  const send = (check=verify,active=()=>{})=>deliver(files,io,()=>{claims++;},check,active);
  const second = files[1].file;
  remote.set(second,Buffer.from('漂移'));
  await assert.rejects(send(),/前像/);
  assert.equal(writes+claims,0);
  remote=init();
  await assert.rejects(send(()=>{throw Error('公开页面不符');}),/公开页面不符/);
  assert.deepEqual(remote,init());
  let n=0;
  await assert.rejects(send(verify,()=>{if (++n===3) throw Error('取消');}),/取消/);
  assert.deepEqual(remote,init());
  await send();
  assert.equal(claims,3);
  assert.equal(writes,8);
  await assert.rejects(send(),/前像/);
  assert.equal(writes,8);
  await assert.rejects(checkPublic('',{files},'8','after',get),/版本/);
  const other = Buffer.from('其他发布');
  remote=init();
  await assert.rejects(send(()=>{remote.set(second,other); throw Error('不符');}),/需核对远端/);
  assert.deepEqual(remote.get(second),other);
  assert.deepEqual(remote.get(files[0].file),files[0].before);
  console.log('[静态直传] 双页写入、前像、取消、公开读回、回滚、并发变化与重复上传检查通过');
  return {ok:true};
}
module.exports = {select,selfCheck};
if (require.main===module && process.argv.includes('--self-check')) {
  selfCheck().catch(err=>{console.error(err.message);process.exitCode=1;});
}
