#!/usr/bin/env node
'use strict';
/**
 * 热更 OSS 剪枝（OTA-PUBLISH-SELFENTRY 交付二）
 *
 * 为什么单独一件：剪枝原先长在 uploadOtaChannel 里——新包一传上去就删同频道旧修订，
 * 而那时站点侧还没部署、还没校验（66 轮就是这么把线上 latest/stable 共用的 697 个对象删掉的）。
 * 现在：上传不删；这里删，而且只删「已下线且不被任何线上清单引用」的修订号。
 *
 * 用法：
 *   node scripts/prune-ota-oss.cjs                    干跑，只列会删谁
 *   node scripts/prune-ota-oss.cjs --apply            真删（发版流水线在校验之后调这一句）
 *   node scripts/prune-ota-oss.cjs --keep=1793564429  额外保住某个修订号
 *   node scripts/prune-ota-oss.cjs --offline          只认本地站点树里的两份清单，不联网
 *
 * 退出码：0＝已处理或无可删；2＝引用集不完整（不知道谁在用）＝一个都不删；1＝真删时出错。
 */
const path = require('path');
const pack = require('./ota-oss-pack.cjs');
const apkOss = require('./upload-tenonrail-apk-oss.cjs');

const ROOT = path.join(__dirname, '..');

function argVal(argv, name) {
  const hit = argv.filter(function (a) { return String(a).indexOf('--' + name + '=') === 0; })[0];
  return hit ? hit.split('=').slice(1).join('=') : '';
}

const crypto = require('node:crypto');
const CHANNELS = ['latest','stable'];
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const positive = value => Number.isSafeInteger(value) && value > 0;
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const prefix = value => typeof value === 'string' && /^ota\/(?:latest|stable)\/\d{1,16}\/(?:[a-f0-9]{64}\/)?$/.test(value);

function intentHash(r) {
  if (!/^\d{1,16}$/.test(r?.revision || '') || !digest(r.filesSha256) || !positive(r.count)
      || !digest(r.zip?.sha256) || !positive(r.zip.bytes) || !prefix(r.prefix + '/')) {
    throw new Error('清理缺同轮热更预写身份');
  }
  return hash([r.revision,r.filesSha256,r.count,r.zip.sha256,r.zip.bytes,r.prefix]);
}

// 目录和独立包可以异址，两个清单也可借用同一物理目录。按清单逐件定位，留键、字节与 ETag 的合并摘要。
function observed(source, objects) {
  const {channel, inventory: m} = source;
  if (!m || !prefix(m.bundle) || !prefix(m.prefix) || !prefix(m.archive.slice(0,-4) + '/')) {
    throw new Error(channel + ' 缺完整 OSS 引用');
  }
  const seen = new Map();
  const check = (key, bytes) => {
    const item = objects.get(key);
    if (!item?.etag || item.bytes !== bytes) throw new Error(channel + ' 线上引用缺件或字节数不符');
    seen.set(key,[key,bytes,item.etag]);
  };
  for (const dir of new Set([m.bundle,m.prefix])) {
    for (const row of m.rows) check(dir + row.rel,row.bytes);
  }
  check(m.archive,m.zip.bytes);
  return {channel,revision:m.revision,bundle:m.bundle,archive:m.archive,prefix:m.prefix,
    count:m.rows.length,checked:seen.size,filesSha256:m.filesSha256,zip:m.zip,
    objectsSha256:hash([...seen.values()])};
}

const snapshotHash = rows => hash(rows.map(({revision,filesSha256}) => ({revision,filesSha256})));

async function protectedPrune(o) {
  const {refs, apply, list, read, remove, channels, keep, runId, expected} = o;
  const fresh = async () => {
    const now = await read();
    return !now.unknown && now.siteSha256 === refs.siteSha256 && hash([now.sources,now.prefixes,now.revisions]) === hash([refs.sources,refs.prefixes,refs.revisions]);
  };
  const inspect = async () => {
    const objects = new Map();
    for (const ch of CHANNELS) {
      const root = 'ota/' + ch + '/';
      for (const item of await list(root)) {
        if (!item.key.startsWith(root) || objects.has(item.key)) throw new Error('OSS 对象重复或越界');
        objects.set(item.key,item);
      }
    }
    const proof = refs.sources.map(source => observed(source,objects));
    if (!await fresh()) throw new Error('线上引用已变动，不能确认清理');
    return {objects,proof,at:Date.now()};
  };
  if (refs.unknown || refs.sources.length !== 2 || CHANNELS.some((ch,i) => {
    const s = refs.sources[i];
    return s.channel !== ch || s.from !== 'site' || !s.inventory || !keep.includes(s.rev)
      || ![s.inventory.bundle,s.inventory.prefix,s.inventory.archive.slice(0,-4) + '/'].every(p => refs.prefixes.includes(p));
  })) throw new Error('双通道引用集不完整');
  if (expected) {
    const m = refs.sources[0].inventory;
    if (intentHash({...m,count:m.rows.length,prefix:m.prefix.slice(0,-1)}) !== expected) {
      throw new Error('清理前线上内测实物与本轮预写身份不同');
    }
  }
  if (!digest(refs.siteSha256) || (o.refsSha256 && snapshotHash(refs.sources.map(s => s.inventory)) !== o.refsSha256)) {
    throw new Error('站点退役清理后引用已变');
  }
  const before = await inspect();
  const results = [];
  const erased = new Set();
  for (const channel of channels) {
    const r = await pack.pruneOtaChannel({channel,keepRevisions:keep,keepPrefixes:refs.prefixes,
      keys:[...before.objects.keys()],apply:apply === true,cfg:{},confirmReferences:fresh,
      deleteFn:async (_,keys) => {
        if (apply !== true || keys.some(key => !before.objects.has(key) || erased.has(key)
            || refs.prefixes.some(p => key.startsWith(p) || key === p.slice(0,-1) + '.zip'))) {
          throw new Error('拒绝未授权或涉及在用引用的删除');
        }
        const n = await remove(keys);
        if (n !== keys.length) throw new Error('未逐项确认清理结果');
        for (const key of keys) erased.add(key);
        return n;
      }});
    results.push(r);
  }
  if (apply !== true) return {results};
  const after = await inspect();
  if (hash(before.proof) !== hash(after.proof) || [...erased].some(key => after.objects.has(key))) {
    throw new Error('清理后保护对象变化或旧件仍在');
  }
  const protection = {schema:1,runId,siteSha256:refs.siteSha256,beforeAt:before.at,afterAt:after.at,before:before.proof,after:after.proof,
    removed:results.map(r => ({channel:r.channel,count:r.dropped}))};
  return {results,protection};
}

function protectionLine(receipt) {
  return '[ota-protection]' + JSON.stringify(receipt) + '[/ota-protection]';
}

// 只取此次子进程的返回值。输出可能分块，错轮、漏项、重复、截断均不得记成成功。
function readProtection(lines, runId, request, startedAt) {
  const bad = () => { throw new Error('清理缺同轮双通道实物回执'); };
  const text = lines.join('');
  if (text.split('[ota-protection]').length !== 2 || text.split('[/ota-protection]').length !== 2) bad();
  let r;
  try { r = JSON.parse(text.split('[ota-protection]')[1].split('[/ota-protection]')[0]); } catch { bad(); }
  const exact = (o,keys) => !!o && Object.keys(o).sort().join(',') === keys.split(' ').sort().join(',');
  if (!exact(r,'schema runId siteSha256 beforeAt afterAt before after removed') || !digest(r.siteSha256) || r.schema !== 1 || !runId || r.runId !== runId
      || !positive(startedAt) || !positive(r.beforeAt) || !positive(r.afterAt) || r.beforeAt < startedAt
      || r.afterAt < r.beforeAt || r.afterAt > Date.now() || !Array.isArray(r.before) || r.before.length !== 2
      || !Array.isArray(r.removed) || r.removed.length !== 2 || hash(r.before) !== hash(r.after)) bad();
  for (const [i,ch] of CHANNELS.entries()) {
    const row = r.before[i], removed = r.removed[i];
    if (!exact(row,'channel revision bundle archive prefix count checked filesSha256 zip objectsSha256')
        || row.channel !== ch || typeof row.revision !== 'string' || !/^\d{1,16}$/.test(row.revision)
        || !prefix(row.bundle) || !prefix(row.prefix) || typeof row.archive !== 'string' || !row.archive.endsWith('.zip')
        || !prefix(row.archive.slice(0,-4) + '/') || !positive(row.count)
        || row.checked !== (row.bundle === row.prefix ? 1 : 2)*row.count + 1
        || !digest(row.filesSha256) || !digest(row.objectsSha256) || !exact(row.zip,'sha256 bytes')
        || !digest(row.zip.sha256) || !positive(row.zip.bytes)
        || !exact(removed,'channel count') || removed.channel !== ch || !Number.isSafeInteger(removed.count) || removed.count < 0) bad();
  }
  if (intentHash({...r.before[0],prefix:r.before[0].prefix.slice(0,-1)}) !== intentHash(request)) bad();
  return r;
}

// 只接受本轮验过的发布身份。外写仍由发版机逐命令签发，读回失败保留已发布结果，单独标记清理待核。
async function runCleanup(state, runId, invoke) {
  const verified = state?.effects?.verify?.receipt;
  const request = state?.effects?.publish_ota?.request;
  const operations = [];
  const failed = why => ({schema:2,status:'failed',operations,why});
  if (!runId || state?.runId !== runId || state.effects?.verify?.phase !== 'confirmed'
      || verified?.checked !== true || !/^\d{1,16}$/.test(verified.revision || '')
      || state.effects?.publish_ota?.phase !== 'confirmed' || request?.revision !== verified.revision) {
    return failed('缺本轮线上验收或热更预写凭据');
  }
  const retired = require('./prune-retired-bundle-files.cjs');
  let expected, target, plan;
  try {
    expected = intentHash(request);
    target = pack.cleanupTarget(state.project,process.env.TENONRAIL_VERIFY_BASE);
    if (state.snapshotIso && !state.shipReadRoot) throw new Error('缺冻结目录');
    plan = retired.readPlan(state.shipReadRoot || ROOT);
  } catch { return failed('缺同轮预写身份、授权站点或冻结退役清单'); }
  for (const file of ['scripts/prune-retired-bundle-files.cjs','scripts/prune-ota-oss.cjs']) {
    const oss = file === 'scripts/prune-ota-oss.cjs';
    const args = [file,'--apply','--round=' + runId,'--project=' + state.project,'--site=' + target.siteSha256];
    if (oss) args.push('--intent=' + expected,'--refs=' + operations[0].site.refsSha256);
    else args.push('--files=' + request.filesSha256,'--plan=' + plan.planSha256);
    const startedAt = Date.now();
    let result;
    try {
      result = await invoke(args,verified.revision);
      if (oss) {
        const protection = readProtection(result.lines,runId,request,startedAt);
        if (protection.siteSha256 !== target.siteSha256
            || snapshotHash(protection.before) !== operations[0].site.refsSha256) throw new Error('清理目标不一致');
        operations.push({file,ok:true,protection});
      } else {
        const site = retired.readReceipt(result.lines,{runId,target,request,plan,startedAt});
        operations.push({file,ok:true,site});
      }
    } catch {
      const why = result ? '清理缺同轮' + (oss ? '双通道实物' : '站点退役件') + '回执' : '清理命令失败，按原轮日志核对';
      operations.push({file,ok:false,error:why});
      return failed(why);
    }
  }
  return {schema:2,status:'ok',operations};
}

/* 核对发版重试入口：清理成功才确认状态账并回收原轮冻结快照；失败保持待清理。 */
async function retryCleanup(state, invoke, opts) {
  const stateLib = require('./lib/tenonrail-deploy-state.cjs');
  const runId = state?.runId || '';
  if (!runId) return {schema:2,status:'failed',operations:[],why:'缺原轮发版记录'};
  if (!stateLib.cleanupDeferred(state)) return {schema:2,status:'failed',operations:[],why:'本轮没有待清理项'};
  const result = await runCleanup(state, runId, invoke);
  if (result.status !== 'ok') return result;
  const accepted = stateLib.acceptCleanupReceipt(result, { ...(opts || {}), runId, strict: true });
  if (!accepted.ok) return {schema:2,status:'failed',operations:result.operations,why:accepted.why};
  const after = stateLib.readState({ ...(opts || {}), strict: true });
  const reclaimed = stateLib.reclaimCleanupSnapshot(after, opts);
  if (!reclaimed.ok) {
    return {schema:2,status:'failed',operations:result.operations,why:reclaimed.why,cleanupConfirmed:true};
  }
  return {schema:2,status:'ok',operations:result.operations,confirmed:true,snapshotReclaimed:reclaimed.reclaimed===true};
}

async function main() {
  const argv = process.argv.slice(2);
  const apply = argv.indexOf('--apply') >= 0;
  const offline = argv.indexOf('--offline') >= 0;
  const channel = argVal(argv, 'channel') || 'both';
  const extraKeep = argVal(argv, 'keep');

  if (apply && (offline || argv.includes('--dry-run'))) throw new Error('实际清理不能混用离线或干跑');
  if (!['latest','stable','both'].includes(channel)) throw new Error('未知清理频道');
  if (apply) require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact('scripts/prune-ota-oss.cjs',ROOT);
  const runId = argVal(argv,'round');
  const intent = argVal(argv,'intent');
  const original = apply && process.env.TENONRAIL_ARTIFACT_KIND !== 'rollback';
  const project = original ? argVal(argv,'project') : require('./lib/tenonrail-project-config.cjs').project().project;
  const target = pack.cleanupTarget(project,process.env.TENONRAIL_VERIFY_BASE);
  const refsSha256 = argVal(argv,'refs');
  if (original && (!/^[a-zA-Z0-9_.-]{1,100}$/.test(runId) || !digest(intent)
      || target.siteSha256 !== argVal(argv,'site') || !digest(refsSha256))) throw new Error('缺原轮清理身份');
  const cfg = offline ? null : apkOss.loadOssCfg();
  if (apply && (!cfg.id || !cfg.secret)) throw new Error('无 OSS 凭据，清理保持待核');
  const read = () => pack.collectOtaKeepRevisions({root:ROOT,offline,requireSite:!offline,verifyOss:cfg,
    project,siteBase:process.env.TENONRAIL_VERIFY_BASE});
  const refs = await read();
  const expected = process.env.TENONRAIL_PRUNE_EXPECT_LATEST || '';
  if (apply && expected && refs.sources.find(row => row.channel === 'latest')?.rev !== expected) {
    throw new Error('线上已变更，保留原轮清理检查点');
  }
  const keep = refs.revisions.slice();
  if (/^\d+$/.test(String(extraKeep))) keep.push(String(extraKeep));
  console.log('[剪枝] 引用集 latest/stable：' + refs.sources.map(function (s) {
    return s.channel + '=' + (s.rev || '(读不到)') + '@' + s.from;
  }).join(' '));
  const keepPrefixes = refs.prefixes || [];
  console.log('[剪枝] keep=' + (keep.join(',') || '(空)') + ' unknown=' + (refs.unknown ? 'yes' : 'no'));
  /* 第二道保护面：清单/引用集里写着的真实 OSS 前缀（不管修订号在不在 keep 里）。
     stable 的包实际放在 ota/latest/ 下（retarget 未生效）⇒ 只看修订号是会漏的。 */
  console.log('[剪枝] 保护前缀 ' + keepPrefixes.length + ' 个' + (keepPrefixes.length ? '：' + keepPrefixes.join(' ') : ''));
  const aliasKeys = Object.keys(refs.aliases || {});
  if (aliasKeys.length) {
    aliasKeys.forEach(function (k) {
      console.log('[剪枝] ! 跨频道别名：' + k + ' 的包实际在 ota/' + refs.aliases[k] + '/ 下 —— 按前缀保护，'
        + '剪 ota/' + refs.aliases[k] + '/ 时该前缀下一个字节都不删');
    });
  }
  if (refs.unknown || !keep.length) {
    console.log('[剪枝] 拒绝删除：线上清单读数不全（不知道谁在用＝一个都不许删）。'
      + '需要 latest/stable 两份清单和有效引用，额外保留号不能代替实测。');
    process.exit(2);
  }
  if (offline) {
    console.log('[剪枝] offline：仅列本地保护范围，不列桶、不删除');
    return;
  }
  const channels = channel === 'both' ? CHANNELS : [channel];
  const {results,protection} = await protectedPrune({refs,refsSha256,apply,read,channels,keep,runId,expected:intent,
    list:root => pack.listOtaKeys(cfg,root,true),remove:keys => pack.deleteOtaKeys(cfg,keys)});
  let total = 0;
  for (const r of results) {
    total += r.dropped;
    console.log('[剪枝] ' + r.channel + '：' + (r.skipped === 'dry-run' ? '干跑，会删 ' + r.dropped + ' 个（样本 ' + r.keys.join(', ') + '）'
      : r.skipped ? '跳过（' + r.skipped + '）' : '已删 ' + r.dropped + ' 个')
      + '；按前缀保住 ' + (r.held_by_prefix || 0) + ' 个' + (r.cross_channel ? '（含跨频道引用）' : ''));
  }
  console.log('[剪枝] ' + (apply ? 'done' : 'dry-run') + ' keep=' + keep.join(',') + ' dropped=' + total);
  if (protection && runId) console.log(protectionLine(protection));
}

module.exports = {protectedPrune,intentHash,protectionLine,readProtection,runCleanup,retryCleanup};

if (require.main === module) main().catch(function (e) {
  console.error('[tenonrail] prune failed — ' + (e && e.message ? e.message : e));
  process.exit(1);
});
