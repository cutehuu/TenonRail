#!/usr/bin/env node
/**
 * 清站点上「已退役但解包器只会覆盖、不会删除」的 bundle 文件（2026-11-10 立）。
 *
 * 为什么需要它：`api/native-ota-manifest.php` 的解包通道是「覆盖写」，删文件不在它的能力面里。
 * 所以从 `$jsFiles` 摘掉的件会永远留在 `/www/wwwroot/<server.host>/your-project/app/mobile/native/...`，
 * 线上目录永远不干净（200 但不加载），既干扰「目录里到底有哪些件」的取证，也让人误以为岛还在。
 *
 * 用法：
 *   node scripts/prune-retired-bundle-files.cjs            # 打印清理计划
 *   发版编排器线上核验通过后，通过 --apply 清理当前部署包中已经退役的文件
 * 清单：regression/manifests/retired-bundle-files.json（每条都要写退役日期与来由）
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const pack = require('./ota-oss-pack.cjs');
const ROOT = path.resolve(__dirname, '..');
const LIST = 'regression/manifests/retired-bundle-files.json';
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validPath = p => typeof p === 'string' && !/[\\%?#\0\r\n]/.test(p)
  && p.split('/').every(part => part && part !== '.' && part !== '..');

// 此清单已由 Git 跟踪，须从和部署包同一份冻结树读取，缺件不能当作空清单。
function readPlan(root, read = fs.readFileSync) {
  const j = JSON.parse(read(path.join(root,LIST),'utf8'));
  if (j?.schema !== 1 || !Array.isArray(j.retired)) throw new Error('退役清单无效');
  const paths = j.retired.map(r => r?.path);
  if (paths.some(p => !validPath(p) || !p.startsWith('app/mobile/native/'))
      || new Set(paths).size !== paths.length) throw new Error('退役路径越界或重复');
  return {paths,planSha256:hash(paths)};
}

async function siteSnapshot(base, expected, fetcher = fetch) {
  const urls = pack.manifestUrls(base);
  const references = new Set();
  const [latest,stable] = await Promise.all([urls.latest,urls.stable].map(async url => {
    const response = await fetcher(url,{headers:{'Cache-Control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(20000)});
    if (response.status !== 200 || response.redirected) throw new Error('无法确认本轮双通道站点清单');
    const m = await response.json();
    const {revision,filesSha256,rows} = pack.otaInventory(m);
    // 两通道可能共用 native。对在用路径取并集，不能只看修订号。
    for (const row of rows) {
      if (!validPath(row.rel)) throw new Error('线上清单路径无法确认');
      references.add('app/mobile/native/' + row.rel);
    }
    return {revision,filesSha256};
  }));
  if (latest.revision !== expected) throw new Error('线上修订已变');
  return {latest,stable,references,refsSha256:hash([latest,stable])};
}

async function onlineReferences(base, expected, fetcher) {
  return (await siteSnapshot(base,expected,fetcher)).references;
}

// 先核整份清单。已不存在的件只记缺失，每个真正要删的件在操作前再核最新引用。
async function retire({plan,runId,target,revision,filesSha256,read,packed,exists,erase}) {
  const first = await read();
  if (first.latest.revision !== revision || first.latest.filesSha256 !== filesSha256
      || plan.paths.some(p => first.references.has(p) || packed(p))) throw new Error('本轮身份不符或退役件仍被使用');
  const confirm = async () => {
    if ((await read()).refsSha256 !== first.refsSha256) throw new Error('清理期间线上引用已变');
  };
  let removed = 0;
  for (const rel of plan.paths) {
    if (!(await exists(rel))) continue;
    await confirm();
    await erase(rel);
    removed++;
  }
  for (const rel of plan.paths) if (await exists(rel)) throw new Error('站点退役件清理后仍存在');
  await confirm();
  return {schema:1,runId,siteSha256:target.siteSha256,revision,stableRevision:first.stable.revision,
    filesSha256,planSha256:plan.planSha256,refsSha256:first.refsSha256,confirmed:plan.paths.length,
    removed,absent:plan.paths.length-removed,at:Date.now()};
}

function siteLine(receipt) {
  return '[retired-site]' + JSON.stringify(receipt) + '[/retired-site]';
}

function readReceipt(lines, {runId,target,request,plan,startedAt}) {
  const text = lines.join('');
  const bad = () => { throw new Error('缺同轮站点退役件读回凭据'); };
  if (text.split('[retired-site]').length !== 2 || text.split('[/retired-site]').length !== 2) bad();
  let row;
  try { row = JSON.parse(text.split('[retired-site]')[1].split('[/retired-site]')[0]); } catch { bad(); }
  if (!row || Object.keys(row).sort().join(',') !== 'absent,at,confirmed,filesSha256,planSha256,refsSha256,removed,revision,runId,schema,siteSha256,stableRevision'
      || row.schema !== 1 || row.runId !== runId || row.siteSha256 !== target.siteSha256 || row.revision !== request.revision
      || row.filesSha256 !== request.filesSha256 || row.planSha256 !== plan.planSha256
      || typeof row.stableRevision !== 'string' || !/^\d{1,16}$/.test(row.stableRevision)
      || typeof row.refsSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.refsSha256)
      || row.confirmed !== plan.paths.length || !Number.isSafeInteger(row.removed) || !Number.isSafeInteger(row.absent)
      || row.removed < 0 || row.absent < 0 || row.removed + row.absent !== row.confirmed
      || !Number.isSafeInteger(row.at) || row.at < startedAt || row.at > Date.now()) bad();
  return row;
}

function remoteOps(sftp, deploy) {
  const call = (op,file) => new Promise((resolve,reject) =>
    sftp[op](file,(error,value) => error ? reject(error) : resolve(value)));
  const remote = rel => deploy + '/' + rel;
  const exists = async rel => {
    const file = remote(rel);
    let stat;
    try { stat = await call('lstat',file); }
    catch (e) {
      if (e.code === 2 || e.code === 'ENOENT') return false;
      throw e;
    }
    if (!stat.isFile() || await call('realpath',file) !== file) throw new Error('退役件不是部署目录内的普通文件');
    return true;
  };
  return {exists,erase:async rel => {
    if (!await exists(rel)) throw new Error('退役件在操作前已变化');
    await call('unlink',remote(rel));
  }};
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = key => argv.find(a => a.startsWith('--'+key+'='))?.slice(key.length+3);
  const apply = argv.includes('--apply');
  if (apply && argv.some(v => ['--offline','--dry-run','--check'].includes(v))) throw new Error('干跑不允许清理');
  const plan = readPlan(ROOT);
  if (!apply) {
    console.log('[retired] --check：登记 ' + plan.paths.length + ' 条');
    return;
  }
  require('./lib/tenonrail-deploy-entry-guard.cjs').requireArtifact('scripts/prune-retired-bundle-files.cjs',ROOT);
  const target = pack.cleanupTarget(arg('project'),process.env.TENONRAIL_VERIFY_BASE);
  const runId = arg('round'), filesSha256 = arg('files'), revision = process.env.TENONRAIL_PRUNE_EXPECT_LATEST;
  if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(runId || '') || !/^\d{1,16}$/.test(revision || '')
      || !/^[a-f0-9]{64}$/.test(filesSha256 || '') || plan.planSha256 !== arg('plan')
      || target.siteSha256 !== arg('site')) throw new Error('缺原轮站点、清单或发布身份');
  const bundle = path.join(ROOT,'dist','tenonrail-native-deploy');
  if (!fs.existsSync(path.join(bundle,'deploy-manifest.json'))) throw new Error('缺本轮部署清单，不能确认退役件');
  const {withSftp,loadSiteDeployEnv,siteRoot} = require('./deploy-sftp.cjs');
  const env = loadSiteDeployEnv();
  const {deploy} = siteRoot(env);
  const receipt = await withSftp(env,async sftp => {
    const remote = remoteOps(sftp,deploy);
    if (!await remote.exists('app/mobile/native/manifest.json')) throw new Error('缺本轮站点部署根');
    return retire({plan,runId,target,revision,filesSha256,
      read:() => siteSnapshot(target.base,revision),packed:rel => fs.existsSync(path.join(bundle,rel)),...remote});
  });
  console.log(siteLine(receipt));
}

module.exports = {onlineReferences,siteSnapshot,readPlan,retire,siteLine,readReceipt};

if (require.main === module) main().catch(function (e) {
  console.error('[retired] 失败：' + (e && e.message ? e.message : e));
  process.exitCode = 1;
});
