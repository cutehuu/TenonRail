#!/usr/bin/env node
'use strict';
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
/**
 * 鲁班锁 · OTA 回滚：把上一版发布树写回发布位，用更大的新 revision 重发（旧内容配新号）。
 *
 *   node scripts/rollback-native-ota.cjs --list
 *   node scripts/rollback-native-ota.cjs --dry-run
 *   node scripts/tenonrail-console.cjs "回滚发版" --exec --from=<已核验归档版本>
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { attachOssToManifest } = require('./ota-oss-pack.cjs');
const hist = require('./ota-history.cjs');

const repoRoot = path.resolve(__dirname, '..');
const defaultPublishRoot = path.join(repoRoot, 'app', 'mobile', 'native');
/* 2026-12-08：账本根允许覆盖，供 --self-check 指向临时目录（不污染真账）。 */
const defaultHistory = process.env.TENONRAIL_OTA_HISTORY || path.join(repoRoot, '.ota-history');

/**
 * 2026-12-08（P0-5）：回滚成功后写「哪一轮被回滚」的联动账，
 * 补上清单里「回滚后更新原轮状态」这一项。
 * 独立账本 .ota-history/.rollback-links.jsonl —— 不改发版机的 deploy-runs.jsonl。
 */
function recordRollbackLink(pending, historyRoot) {
  if (typeof historyRoot !== 'string' || !historyRoot.trim()) return {ok:false,why:'回滚关联账须由本轮显式传入历史目录'};
  if (!pending || ![pending.previousRevision,pending.archiveRevision,pending.revision].every(v => /^\d+$/.test(String(v)))
      || !pending.runId || !pending.consoleRunId || !/^[a-f0-9]{64}$/.test(pending.manifestSha256 || '')) {
    return {ok:false,why:'回滚关联账缺原修订、归档修订、新修订、派发身份或清单摘要'};
  }
  const linkFile = path.join(historyRoot, '.rollback-links.jsonl');
  const rec = {
    at: new Date().toISOString(),
    originalRevision: String(pending.previousRevision),  // 被换掉的线上修订（原轮）
    archiveRevision: String(pending.archiveRevision || ''), // 回滚取的内容来源
    newRevision: String(pending.revision),              // 承载旧内容的新号
    rollbackRunId: String(pending.runId || ''),
    consoleRunId: String(pending.consoleRunId || ''),
    manifestSha256: String(pending.manifestSha256 || ''),
  };
  try {
    fs.mkdirSync(path.dirname(linkFile), { recursive: true });
    let previous = '';
    try { previous = fs.readFileSync(linkFile, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const existing = previous.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
      .filter(row => row.rollbackRunId === rec.rollbackRunId);
    if (existing.length) {
      if (!existing.every(row => Object.keys(rec).every(k => k === 'at' || row[k] === rec[k]))) {
        throw Error('同一回滚轮次已有不同归档身份');
      }
      return { ok:true, file:linkFile, record:existing[0] };
    }
    // 修改方已持原项目发版锁。先写完整新册，断电后重入时按原轮键去重。
    const next = linkFile + '.' + require('node:crypto').randomUUID() + '.tmp';
    try {
      const prefix = previous && !previous.endsWith('\n') ? previous + '\n' : previous;
      fs.writeFileSync(next, prefix + JSON.stringify(rec) + '\n', {flag:'wx',flush:true});
      fs.renameSync(next,linkFile);
    } finally { fs.rmSync(next,{force:true}); }
    return { ok: true, file: linkFile, record: rec };
  } catch (e) { return { ok: false, why: String((e && e.message) || e) }; }
}

function argVal(argv, name) {
    const p = '--' + name + '=';
    for (let i = 0; i < argv.length; i++) {
        if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
    }
    return '';
}

function resolveArchive(opts) {
    const historyRoot = (opts && opts.historyRoot) || defaultHistory;
    const want = (opts && opts.from) || hist.latestArchive(historyRoot);
    if (!want) return '';
    if (!fs.existsSync(path.join(want, 'manifest.json'))) return '';
    return want;
}

function dryRun(opts) {
    const archiveDir = resolveArchive(opts);
    if (!archiveDir) return { ok: false, reason: '没有归档可回滚' };
    let manifest = {};
    try {
        manifest = JSON.parse(fs.readFileSync(path.join(archiveDir, 'manifest.json'), 'utf8'));
    } catch (eManifest) {
        return { ok: false, reason: '归档 manifest 读不出' };
    }
    const archiveRevision = String(manifest.revision || '');
    /* 2026-11-15：回滚号必须与正常发布同单位（10 位秒戳）。
       原写法 String(Date.now()) 吐 13 位毫秒戳：数值上比 10 位大一千倍，
       客户端 revNum 原样比大小就认定「本地已最新」，永不下载新树，
       还会把页面导回旧磁盘树（关于页三个号位数分叉、装新壳仍见旧登录框皆由此起）。
       历史归档可能是 13 位，先归一再取 max，保证新号单调且恒为 10 位。 */
    const ar = archiveRevision.replace(/\D/g, '');
    const arSec = ar.length >= 13 ? Math.floor(parseInt(ar, 10) / 1000) : (parseInt(ar, 10) || 0);
    const now = Math.floor(Date.now() / 1000);
    const live = String(opts?.activeRevision || '');
    const liveSec = /^\d{13}$/.test(live) ? Math.floor(Number(live) / 1000)
        : /^\d{1,10}$/.test(live) ? Number(live) : 0;
    const newRevision = String(Math.max(now, arSec + 1, liveSec + 1));
    return {
        ok: true,
        archiveDir: archiveDir,
        archiveRevision: archiveRevision,
        newRevision: newRevision,
        publishRoot: (opts && opts.publishRoot) || defaultPublishRoot,
        steps: [
            '在独立发版树准备归档，线上验收后回写发布位',
            'manifest.revision = ' + newRevision,
            "attachOssToManifest(publishRoot, manifest, 'latest')",
            'node scripts/deploy-native-app-server.cjs',
            'uploadDeployFast',
            'node scripts/verify-native-app-server.cjs'
        ]
    };
}

function runNode(args, cwd, env) {
    const grant = require('./lib/tenonrail-deploy-entry-guard.cjs').artifactEnv(args[0], cwd, env.TENONRAIL_CONSOLE_RUNID, true,args.slice(1),env);
    const r = spawnSync(process.execPath, args, { cwd, env: { ...env, ...grant }, stdio: 'inherit' });
    if (r.status !== 0) throw new Error('回滚步骤失败：' + args[0] + ' (exit ' + r.status + ')');
}

function hashManifest(file) {
    return require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function rollbackCheckpoint(root = repoRoot) {
    const state = require('./lib/tenonrail-deploy-state.cjs');
    const file = path.join(root, '.ota-history', '.rollback-state.json');
    const read = () => state.readState({file, strict:true});
    const pending = () => {
      const current = read();
      return current && current.phase !== 'complete' ? current : null;
    };
    return {
      file,
      read,
      pending,
      ensureAvailable() {
        if (pending()) throw new Error('已有未核对回滚，请从中控核对本轮');
        if (root === repoRoot) {
          const current = state.readState({strict:true});
          if (current?.state === 'running' || (current && state.reconciliationNeed(current).length)) {
            throw new Error('前一发版仍待核对，先保留其原轮实物');
          }
        }
      },
      save(record) {
        const current = read();
        if (current && current.phase !== 'complete' && current.runId !== record.runId) {
          throw new Error('回滚检查点已经由另一轮占用');
        }
        state.writeState({ ...record, steps: [] }, {file});
      },
    };
}

function retainedRollback(root, pending) {
    if (!/^rollback-\d+-[a-f0-9]{12}$/.test(pending.runId || '') || !/^[a-f0-9]{40}$/.test(pending.head || '') ||
        !/^\d{10}$/.test(pending.revision || '')) throw new Error('原轮回滚身份缺证');
    const snapshots = require('./lib/tenonrail-ship-read-snapshot.cjs');
    if (typeof pending.cwd !== 'string' || path.basename(pending.cwd) !== pending.head.slice(0,12) + '-' + pending.runId ||
        !snapshots.isManagedWorktree(root, pending.cwd, pending.head)) throw new Error('回滚冻结工作树不属于原轮');
    const live = path.join(pending.cwd,'app','mobile','native');
    const file = path.join(live,'manifest.json');
    function readManifest() {
      const manifest = JSON.parse(fs.readFileSync(file,'utf8'));
      if (String(manifest.revision) !== pending.revision ||
          !require('./mobile-native-ota-index.cjs').verifyManifestAgainstDisk(live, manifest).ok) {
        throw new Error('回滚保留实物与原轮清单不符');
      }
      return manifest;
    }
    const manifest = readManifest();
    if (pending.phase !== 'oss-started' &&
        (!/^[a-f0-9]{64}$/.test(pending.manifestSha256 || '') || hashManifest(file) !== pending.manifestSha256)) {
      throw new Error('回滚冻结清单摘要发生变化');
    }
    return {snapshots, live, file, manifest, readManifest};
}

function verifiedRollbackMirror(record, observed) {
    const request = record.effects?.upload_fast?.request;
    if (record.phase !== 'site-started' || request?.revision !== record.revision
        || !/^[a-f0-9]{64}$/.test(request.sha256 || '') || !/^[a-f0-9]{64}$/.test(record.manifestSha256 || '')
        || observed?.phase !== 'active' || observed.success !== true
        || String(observed.revision || '') !== request.revision || observed.package_sha256 !== request.sha256) {
      throw Error('回滚缺同轮站点和清单核验凭据');
    }
    return { revision: request.revision, packageSha256: request.sha256, manifestSha256: record.manifestSha256 };
}

function rollbackMirrorForWriter(runId, root = repoRoot) {
    const pending = rollbackCheckpoint(root).pending();
    if (!pending || pending.runId !== runId || pending.phase !== 'site-started') throw Error('回滚归档已过期或归属不符');
    const proof = pending.mirrorVerified;
    const request = pending.effects?.upload_fast?.request;
    if (!proof || proof.revision !== pending.revision || proof.revision !== request?.revision
        || proof.packageSha256 !== request.sha256 || proof.manifestSha256 !== pending.manifestSha256
        || !/^[a-f0-9]{64}$/.test(proof.packageSha256 || '')) throw Error('回滚归档缺同次线上核验');
    retainedRollback(root, pending);
    return {
      shipReadRoot: pending.cwd, shipReadHead: pending.head, consoleRunId: pending.consoleRunId,
      proof: { checked: true, revision: pending.revision, snapshotHead: pending.head },
    };
}


function rollbackTarget() {
    const settings = require('./deploy-local-env.cjs').loadDeployLocalEnv();
    return (settings.TENONRAIL_VERIFY_BASE || process.env.TENONRAIL_VERIFY_BASE || require('./lib/tenonrail-project-config.cjs').get(undefined,'server.verifyBase')).replace(/\/+$/, '');
}

async function readRollbackActive(base) {
    const response = await fetch(base + '/app/mobile/native/manifest.json',
      { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(20000) });
    return response.status === 200 ? String((await response.json()).revision || '') : '';
}

function rollbackEnv(root, pending) {
    if (pending.base !== rollbackTarget()) throw new Error('回滚目的地配置已变化，保留原轮');
    return { ...process.env, TENONRAIL_LIVE_ROOT:root, TENONRAIL_MAIN_ROOT:root, TENONRAIL_SHIP_READ_ROOT:pending.cwd,
      TENONRAIL_VERIFY_BASE:pending.base, TENONRAIL_EXPECT_REVISION:pending.revision, TENONRAIL_EXPECT_LATEST_REVISION:pending.revision };
}

async function resumeRollback(root, store, pending, io) {
    let retained = retainedRollback(root,pending);
    const env = rollbackEnv(root,pending);
    const run = io.run || runNode;
    const current = () => (io.readActive || readRollbackActive)(pending.base);
    const checkBaseline = async () => {
      if (!/^(?:\d{1,10}|\d{13})$/.test(pending.previousRevision || '') || await current() !== pending.previousRevision) {
        throw new Error('线上已离开回滚开始前的修订，保留原轮');
      }
    };
    if (pending.phase === 'oss-started') {
      await checkBaseline();
      const ota = require('./ota-oss-pack.cjs');
      if (!pending.otaIntent?.prefix || JSON.stringify(ota.uploadIntent(retained.manifest)) !== JSON.stringify(pending.otaIntent)) {
        throw new Error('缺同轮 OSS 对象及 ZIP 身份，保留原轮');
      }
      if (!io.restoreOta) require('./lib/tenonrail-oss-env.cjs').fillEnv(process.env);
      const restored = await (io.restoreOta || ota.restoreOtaManifest)(retained.live, pending.otaIntent);
      if (!restored.ok) throw new Error('本轮 OSS 对象仍待核对或补齐');
      const restoredManifest = retained.readManifest();
      if (!restoredManifest.bundle_base_oss || !restoredManifest.zip_url_oss ||
          JSON.stringify(ota.uploadIntent(restoredManifest)) !== JSON.stringify(pending.otaIntent)) {
        throw new Error('补齐后的 OSS 清单未回读同轮身份');
      }
      pending = {...pending, phase:'oss-confirmed', manifestSha256:hashManifest(retained.file)};
      store.save(pending);
      retained = retainedRollback(root,pending);
    }
    const request = pending.effects?.upload_fast?.request;
    if (pending.phase === 'site-started' && request) {
      if (request.revision !== pending.revision || !/^[a-f0-9]{64}$/.test(request.sha256 || '')) {
        throw new Error('原轮站点包身份无效');
      }
      const site = require('./upload-native-deploy-fast.cjs');
      const inspect = io.inspectSite || site.inspectDeployedPackage;
      const outcome = await require('./tenonrail-release-auto.cjs').recoverSiteTransport(request, pending.previousRevision, {
        inspect:async payload => {
          const seen = await inspect(payload);
          if (seen?.phase === 'pending') {
            const active = await current();
            if (![pending.previousRevision, pending.revision].includes(active)) return {phase:'superseded'};
          }
          return seen;
        },
        // 与正向发版共用站点原包去重。回滚另须核对基准修订和保留的站点包。
        retryByIdentity:true,
        current,
        send:payload => {
          const script = 'scripts/upload-native-deploy-fast.cjs';
          const scope = [payload.revision,payload.sha256];
          const authorize = io.authorizeRetained || require('./lib/tenonrail-deploy-entry-guard.cjs').artifactEnv;
          const grant = authorize(script, pending.cwd, env.TENONRAIL_CONSOLE_RUNID, true, scope);
          return (io.sendRetained || site.sendRetainedPackage)(pending.cwd,payload,grant);
        },
      });
      if (!outcome.ok) throw new Error(outcome.why);
    } else if (['oss-confirmed','site-started'].includes(pending.phase)) {
      // 上传器写入包摘要在第一次站点写之前。没有摘要的同轮可以重新完成本地打包。
      await checkBaseline();
      await run(['scripts/deploy-native-app-server.cjs'], pending.cwd, env);
      await checkBaseline();
      retainedRollback(root,pending);
      pending = {...pending, phase:'site-started', state:'running', effects:{upload_fast:{phase:'started'}}};
      store.save(pending);
      try {
        await run(['scripts/upload-native-deploy-fast.cjs'], pending.cwd,
          { ...env, TENONRAIL_RELEASE_UPLOAD_STATE_FILE:store.file, TENONRAIL_RELEASE_UPLOAD_RUN_ID:pending.runId });
      } catch (error) {
        try { return await reconcileRollback({root,checkpoint:store,io}); }
        catch (readError) { throw new Error(error.message + '；核对：' + readError.message,{cause:error}); }
      }
    } else throw new Error('回滚状态无法安全续作，保留原轮');
    return reconcileRollback({root,checkpoint:store,io});
}


async function reconcileRollback(opts = {}) {
    const root = opts.root || repoRoot;
    const store = opts.checkpoint || rollbackCheckpoint(root);
    const pending = store.pending();
    if (!pending) return {ok:true, status:'already-settled', runId:store.read()?.runId || ''};
    if (pending.phase !== 'site-started') {
      throw new Error('本轮尚无站点发送检查点，保留原轮 OSS 与本地实物');
    }
    const {snapshots,file,readManifest} = retainedRollback(root,pending);
    const request = pending.effects?.upload_fast?.request;
    if (request?.revision !== pending.revision || !/^[a-f0-9]{64}$/.test(request.sha256 || '')) {
      throw new Error('缺本轮站点包预写身份，保留原轮');
    }
    const io = opts.io || {};
    const inspect = io.inspectSite || require('./upload-native-deploy-fast.cjs').inspectDeployedPackage;
    const observed = await inspect(request);
    if (observed?.phase !== 'active' || observed.success !== true ||
        observed.package_sha256 !== request.sha256 || String(observed.revision) !== request.revision) {
      throw new Error('站点未读回本轮包，保留原轮');
    }
    const env = rollbackEnv(root,pending);
    // 核对只读线上与逐件哈希。线上仍是旧号或后续已换版时，不能把原轮作为成功归档。
    await (io.run || runNode)(['scripts/verify-native-app-server.cjs'], pending.cwd, env);
    if (hashManifest(file) !== pending.manifestSha256) throw new Error('线上核对期间回滚清单发生变化');
    readManifest();
    store.save({...pending, mirrorVerified: verifiedRollbackMirror(pending, observed)});
    const copied = (io.syncBack || snapshots.syncBack)(root,pending.cwd,['app/mobile/native'],
      { runId: pending.runId, head: pending.head });
    if (!copied.includes('app/mobile/native') || copied.some(item => item.includes('!ERR:'))) {
      throw new Error('线上已核，回滚镜像回写待续');
    }
    const link = recordRollbackLink(pending, root === repoRoot ? defaultHistory : path.join(root,'.ota-history'));
    if (!link.ok) throw Error('回滚联动账待续：' + link.why);
    store.save({...pending, phase:'complete', state:'done', siteReceipt:observed, checkedAt:new Date().toISOString()});
    (io.teardown || snapshots.teardown)({root,wt:pending.cwd});
    return {ok:true, status:'rollback-archived', runId:pending.runId, revision:pending.revision,
      linkRecorded: !!link.ok, linkFile: link.ok ? link.file : '', linkWhy: link.ok ? '' : link.why};
}


async function rollback(opts = {}) {
    const inspect = require('./mobile-native-ota-index.cjs').verifyManifestAgainstDisk;
    const snapshots = require('./lib/tenonrail-ship-read-snapshot.cjs');
    const root = opts.io && opts.root ? opts.root : repoRoot;
    const store = opts.checkpoint || (opts.io ? null : rollbackCheckpoint());
    const io = opts.io || {};
    const retained = store?.pending();
    if (retained && opts.resume && path.basename(opts.from || '') === retained.archiveRevision) {
      return resumeRollback(root, store, retained, io);
    }
    store?.ensureAvailable();
    const initial = dryRun(opts);
    if (!initial.ok) throw new Error('没有归档可回滚：' + initial.reason);
    const source = JSON.parse(fs.readFileSync(path.join(initial.archiveDir, 'manifest.json'), 'utf8'));
    if (!inspect(initial.archiveDir, source).ok) throw new Error('回滚归档的实际字节未通过清单');
    const host = { ...process.env, TENONRAIL_LIVE_ROOT:root, TENONRAIL_MAIN_ROOT:root };
    require('./lib/tenonrail-oss-env.cjs').fillEnv(host);
    const base = rollbackTarget();
    const activeRevision = await (io.readActive || readRollbackActive)(base);
    if (!/^(?:\d{1,10}|\d{13})$/.test(activeRevision || '')) throw new Error('读不到线上当前修订，保留回滚现场');
    const plan = dryRun({ ...opts, activeRevision });
    const nonce = require('node:crypto').randomBytes(6).toString('hex');
    const runId = 'rollback-' + process.pid + '-' + nonce;
    const prepared = (io.materialize || snapshots.materialize)({ root, runId });
    if (!prepared.ok) throw new Error('回滚独立发版树未建成：' + prepared.why);
    const cwd = path.resolve(prepared.wt);
    if (cwd === fs.realpathSync(root)) throw new Error('回滚准备目录不能指向主树');
    const publishRoot = path.join(cwd, 'app', 'mobile', 'native');
    const rel = path.relative(cwd, publishRoot);
    if (rel !== path.join('app', 'mobile', 'native')) throw new Error('回滚发布目录不在独立树');
    const run = io.run || runNode;
    let record = { runId, consoleRunId: host.TENONRAIL_CONSOLE_RUNID || '', head: prepared.sha, cwd,
      previousRevision: activeRevision, archiveRevision: plan.archiveRevision, revision: plan.newRevision, base };
    function mark(phase, fields = {}) {
      record = { ...record, ...fields, phase };
      if (store) store.save(record);
    }
    try {
      if (fs.existsSync(publishRoot)) fs.rmSync(publishRoot, { recursive: true, force: true });
      hist.copyTree(plan.archiveDir, publishRoot);
      const manifest = { ...source, revision: plan.newRevision };
      if (!inspect(publishRoot, manifest).ok) throw new Error('回滚暂存镜像与核定归档不一致');
      const file = path.join(publishRoot, 'manifest.json');
      const writeManifest = value => require('./lib/tenonrail-deploy-state.cjs').writeState(value,{file});
      writeManifest(manifest);
      const publish = io.publish || ((folder,value,options) => attachOssToManifest(folder,value,'latest',options));
      const beforeUpload = async value => {
        const otaIntent = require('./ota-oss-pack.cjs').uploadIntent(value);
        if (!otaIntent.prefix || otaIntent.revision !== plan.newRevision) throw new Error('回滚 OSS 实物缺内容身份');
        writeManifest(value);
        mark('oss-started', {otaIntent});
      };
      const withOss = await publish(publishRoot, manifest, {beforeUpload});
      if (String(withOss.revision) !== plan.newRevision || !withOss.bundle_base_oss || !withOss.zip_url_oss) throw new Error('回滚 OTA OSS 腿未确认');
      writeManifest(withOss);
      mark('oss-confirmed', { manifestSha256: hashManifest(file) });
      const env = { ...host, TENONRAIL_SHIP_READ_ROOT: cwd, TENONRAIL_EXPECT_REVISION: withOss.revision,
        TENONRAIL_EXPECT_LATEST_REVISION: withOss.revision, TENONRAIL_VERIFY_BASE: base };
      await run(['scripts/deploy-native-app-server.cjs'], cwd, env);
      mark('site-started', { state:'running', effects:{ upload_fast:{ phase:'started' } } });
      const sendEnv = store ? { ...env, TENONRAIL_RELEASE_UPLOAD_STATE_FILE:store.file, TENONRAIL_RELEASE_UPLOAD_RUN_ID:runId } : env;
      await run(['scripts/upload-native-deploy-fast.cjs'], cwd, sendEnv);
      if (store) record = { ...record, effects:store.read().effects };
      await run(['scripts/verify-native-app-server.cjs'], cwd, env);
      if (store) {
        const request = record.effects?.upload_fast?.request;
        if (!request || request.revision !== record.revision || !/^[a-f0-9]{64}$/.test(request.sha256 || '')) {
          throw Error('缺本轮站点包预写身份，保留原轮');
        }
        const inspectSite = io.inspectSite || require('./upload-native-deploy-fast.cjs').inspectDeployedPackage;
        const observed = await inspectSite(request);
        if (hashManifest(file) !== record.manifestSha256) throw Error('线上核对期间回滚清单发生变化');
        mark('site-started', { siteReceipt: observed, mirrorVerified: verifiedRollbackMirror(record, observed) });
      }
      const backup = (io.syncBack || snapshots.syncBack)(root, cwd, ['app/mobile/native'],
        store ? { runId, head: record.head } : undefined);
      if (!backup.includes('app/mobile/native') || backup.some(item => item.includes('!ERR:'))) throw new Error('线上已验，原轮回滚镜像回写待核');
      if (store) {
        const link = recordRollbackLink(record, root === repoRoot ? defaultHistory : path.join(root,'.ota-history'));
        if (!link.ok) throw Error('回滚联动账待续：' + link.why);
      }
      mark('complete', { state:'done', checkedAt: new Date().toISOString() });
      try {
        await run(['scripts/prune-ota-oss.cjs', '--apply'], cwd, { ...env, TENONRAIL_PRUNE_EXPECT_LATEST: withOss.revision });
      } catch (error) { console.warn('[tenonrail] 回滚已验，旧包清理待核：' + error.message); }
      (io.teardown || snapshots.teardown)({ root, wt: cwd });
      console.log('[tenonrail] rollback done: revision ' + withOss.revision);
      return { ok: true, revision: withOss.revision };
    } catch (error) {
      throw new Error('回滚未完成，保留独立树 ' + cwd + '：' + error.message, { cause: error });
    }
}

async function main() {
    const argv = process.argv.slice(2);
    const historyRoot = argVal(argv, 'history') || defaultHistory;
    if (argv.indexOf('--list') >= 0) {
        const dirs = hist.listArchives(historyRoot);
        console.log('[tenonrail] archives: ' + (dirs.length ? dirs.join(', ') : '(none)'));
        return;
    }
    const fromRevision = argVal(argv, 'from');
    /* 2026-12-07：listArchives() 返回的是**名字**，latestArchive() 返回**绝对路径**——
       两者形状不一致，而 resolveArchive 要的是能拼 manifest.json 的目录。
       这里把挑出的名字拼回 historyRoot，否则 --from 永远落到相对路径上、恒判「没有归档可回滚」。 */
    const picked = fromRevision && /^\d{1,16}$/.test(fromRevision)
      ? hist.listArchives(historyRoot).find(dir => path.basename(dir) === fromRevision)
      : undefined;
    const from = picked ? path.join(historyRoot, picked) : undefined;
    if (fromRevision && !from) {
        console.error('[tenonrail] 找不到点名归档：' + fromRevision);
        process.exitCode = 2;
        return;
    }
    if (argv.includes('--dry-run') && !argv.includes('--apply')) {
        const plan = dryRun({ historyRoot, from, publishRoot: argVal(argv, 'publish') || defaultPublishRoot });
        console.log(JSON.stringify(plan, null, 2));
        if (!plan.ok) process.exitCode = 1;
        return;
    }
    if (!argv.includes('--apply') || !from || argv.includes('--auto') || argv.includes('--dry-run')) {
        console.log('用法：node scripts/rollback-native-ota.cjs --list | --dry-run [--from=<归档号>]；实跑经中控「回滚发版」');
        if (argv.length) process.exitCode = 2;
        return;
    }
    const permit = require('./lib/tenonrail-console-gate.cjs').verify(process.env, 'release-rollback');
    if (!permit.ok || argv.some(arg => !/^--(?:apply$|from=\d{1,16}$)/.test(arg))) {
        console.error('[tenonrail] 回滚执行须经中控并点名已核验的归档版本');
        process.exitCode = 7;
        return;
    }
    const state = require('./lib/tenonrail-deploy-state.cjs');
    const release = await state.claimRelease(repoRoot, 'admission');
    try {
        const worker = await state.claimRelease(repoRoot, 'pipeline');
        try { const result = await rollback({ historyRoot, from, resume:true });
          if (result.status) console.log(JSON.stringify(result)); }
        finally { await worker(); }
    } finally { await release(); }

}

module.exports = { rollbackMirrorForWriter, verifiedRollbackMirror, dryRun, rollback, resolveArchive, rollbackCheckpoint, reconcileRollback, recordRollbackLink };

/** --self-check 验证联动账：正例写出且字段齐、反例缺修订不写。用临时目录，不碰真账。 */
function selfCheck() {
  const t = [];
  const ck = (n, ok) => t.push({ name: n, ok: !!ok });
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-rollback-link-'));
  const saved = process.env.TENONRAIL_OTA_HISTORY;
  process.env.TENONRAIL_OTA_HISTORY = tmp;
  let file = '';
  try {
    const r1 = recordRollbackLink({ previousRevision: '1796602313', archiveRevision: '1796599536',
      revision: '1796637780', runId: 'rollback-x', consoleRunId: 'console-x', manifestSha256: 'a'.repeat(64) }, tmp);
    const row = { previousRevision:'1',archiveRevision:'2',revision:'3',
      runId:'isolated',consoleRunId:'isolated-grant',manifestSha256:'a'.repeat(64) };
    ck('省略受理目录不能落进默认真账',recordRollbackLink(row).ok === false);
    ck('缺本轮身份或清单摘要不写账',[
      {consoleRunId:''},{archiveRevision:''},{manifestSha256:'short'},{runId:''}
    ].every(patch => !recordRollbackLink({...row,...patch},tmp).ok));
    ck('正例写出成功', r1.ok === true);
    file = r1.file || '';
    const lines = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean) : [];
    const rec = lines.length ? JSON.parse(lines[lines.length - 1]) : {};
    ck('字段齐（原轮/归档/新号/回滚轮次）', String(rec.originalRevision) === '1796602313'
      && String(rec.archiveRevision) === '1796599536' && String(rec.newRevision) === '1796637780'
      && String(rec.rollbackRunId) === 'rollback-x');
    ck('带时间戳', !!rec.at);
    const before = lines.length;
    ck('反例缺修订不写', recordRollbackLink({ revision: '1' }, tmp).ok === false
      && fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).length === before);
  } finally {
    if (saved === undefined) delete process.env.TENONRAIL_OTA_HISTORY; else process.env.TENONRAIL_OTA_HISTORY = saved;
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 尽力 */ }
  }
  return { ok: t.every((x) => x.ok), checks: t };
}

if (require.main === module && process.argv.includes('--self-check')) {
  const r = selfCheck();
  r.checks.forEach((c) => process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'));
  process.exit(r.ok ? 0 : 1);
}
if (require.main === module) main().catch(error => {
  console.error('[tenonrail] rollback: ' + error.message);
  process.exitCode = 1;
});
