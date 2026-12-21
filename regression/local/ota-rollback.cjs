'use strict';
/* OTA 自动回滚脚本化（方案 docs/鲁班锁-OTA自动回滚脚本化实施方案-2026-10-30.md） */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function tmpdir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-ota-' + tag + '-'));
}

async function proveRollbackCheckpoint(tool, pass) {
  const cp = require('node:child_process'), crypto = require('node:crypto');
  const assert = require('node:assert/strict');
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-rollback-original-'));
  const root = path.join(baseDir, 'root'), storeRoots = path.join(baseDir, 'frozen');
  const history = path.join(root, '.ota-history'), archive = path.join(history, '50');
  const oldEnv = process.env.TENONRAIL_SHIP_WORKTREES;
  const oldConsoleRun = process.env.TENONRAIL_CONSOLE_RUNID;
  process.env.TENONRAIL_SHIP_WORKTREES = storeRoots;
  process.env.TENONRAIL_CONSOLE_RUNID = 'console-rollback-fixture';
  function git(at, args) {
    const result = cp.spawnSync('git', args, {cwd:at, encoding:'utf8', windowsHide:true});
    assert.equal(result.status, 0, result.stderr); return result.stdout.trim();
  }
  function put(file, content) {
    fs.mkdirSync(path.dirname(file),{recursive:true}); fs.writeFileSync(file, content);
  }
  const bytes = 'old rollback bytes';
  const expected = {revision:'50',file_count:1,files:[{path:'index.html',size:Buffer.byteLength(bytes),
    hash:crypto.createHash('sha256').update(bytes).digest('hex')}]};
  const calls = [];
  let remote = null, failCopy = true;
  let serverReceipt;
  const name = 'app/mobile/native';
  try {
    put(path.join(root,'tracked.txt'),'source');
    put(path.join(archive,'index.html'),bytes);
    put(path.join(archive,'manifest.json'),JSON.stringify(expected));
    git(root,['init','-q']);
    git(root,['config','user.name','Rollback Fixture']);git(root,['config','user.email','rollback@example.invalid']);
    git(root,['add','--','tracked.txt']);git(root,['commit','-qm','fixture']);
    const head = git(root,['rev-parse','HEAD']);
    const store = tool.rollbackCheckpoint(root);
    const io = {
      readActive:async () => '1796200000',
      materialize({runId}) {
        const wt = path.join(storeRoots, head.slice(0,12)+'-'+runId);
        fs.mkdirSync(storeRoots,{recursive:true});
        git(root,['worktree','add','--quiet','--detach',wt,head]);
        return {ok:true,wt,sha:head};
      },
      publish:async (_root,manifest) => ({...manifest,bundle_base_oss:'fixture',zip_url_oss:'fixture'}),
      inspectSite:async () => serverReceipt,
      run:async ([entry],wt,env) => {
        calls.push(entry);
        if (entry.endsWith('upload-native-deploy-fast.cjs')) {
          remote = JSON.parse(fs.readFileSync(path.join(wt,name,'manifest.json'),'utf8'));
          const identity = {sha256:'a'.repeat(64),revision:remote.revision};
          require('../../scripts/lib/tenonrail-deploy-state.cjs').recordUploadIdentity(identity,
            {file:env.TENONRAIL_RELEASE_UPLOAD_STATE_FILE, runId:env.TENONRAIL_RELEASE_UPLOAD_RUN_ID, strict:true});
          serverReceipt = {phase:'active',success:true,package_sha256:identity.sha256,revision:identity.revision};
          throw Error('站点已写，响应丢失');
        }
        if (entry.endsWith('verify-native-app-server.cjs')) {
          const local = JSON.parse(fs.readFileSync(path.join(wt,name,'manifest.json'),'utf8'));
          require('../../scripts/verify-native-app-server.cjs').compareLatest(local, remote, env.TENONRAIL_EXPECT_LATEST_REVISION);
        }
      },
      syncBack (_root, wt) {
        if (failCopy) return [name+'!ERR: fixture interruption'];
        put(path.join(root,'readback'),fs.readFileSync(path.join(wt,name,'index.html')));
        return [name];
      },
    };
    await assert.rejects(tool.rollback({historyRoot:history,from:archive,root,checkpoint:store,io}), /响应丢失/);
    const saved = store.pending();
    assert.equal(saved.phase,'site-started');
    assert.equal(saved.revision,remote.revision);
    await assert.rejects(tool.rollback({historyRoot:history,from:archive,root,checkpoint:store,io}), /已有未核对回滚/);
    const receipt = serverReceipt;
    serverReceipt = {...receipt,package_sha256:'b'.repeat(64)};
    await assert.rejects(tool.reconcileRollback({root,checkpoint:store,io}),/未读回本轮包/);
    assert.equal(store.pending().runId,saved.runId);
    serverReceipt = receipt;
    const good = remote;
    remote = {...good,revision:String(Number(good.revision)+1)};
    await assert.rejects(tool.reconcileRollback({root, checkpoint:store,io}),/本轮/);
    assert.equal(store.pending().runId,saved.runId);
    remote = good;
    await assert.rejects(tool.reconcileRollback({root,checkpoint:store,io}),/回写待续/);
    assert.equal(store.pending().phase,'site-started');
    const proof = tool.rollbackMirrorForWriter(saved.runId,root);
    assert.equal(proof.consoleRunId,'console-rollback-fixture');
    assert.equal(proof.shipReadHead,head);
    assert.equal(proof.proof.revision,saved.revision);
    assert.throws(()=>tool.rollbackMirrorForWriter(saved.runId.replace(/.$/,'x'),root),/过期|归属/);
    assert.throws(()=>tool.verifiedRollbackMirror(saved,{...receipt,phase:'pending'}),/核验凭据/);
    assert.throws(()=>tool.verifiedRollbackMirror(saved,{...receipt,package_sha256:'b'.repeat(64)}),/核验凭据/);
    const retained = path.join(saved.cwd,name,'manifest.json');
    const retainedBytes = fs.readFileSync(retained);
    fs.appendFileSync(retained,'\n');
    assert.throws(()=>tool.rollbackMirrorForWriter(saved.runId,root),/摘要发生变化/);
    fs.writeFileSync(retained,retainedBytes);
    assert.ok(fs.existsSync(saved.cwd));
    failCopy = false;
    const done = await tool.reconcileRollback({root,checkpoint:store,io});
    assert.equal(done.revision,good.revision);
    assert.equal(done.runId,saved.runId);
    assert.equal(store.read().phase,'complete');
    assert.equal(fs.existsSync(saved.cwd),false);
    assert.equal(fs.readFileSync(path.join(root,'readback'),'utf8'), bytes);
    const linkFile = path.join(history,'.rollback-links.jsonl');
    const links = fs.readFileSync(linkFile,'utf8');
    assert.equal(JSON.parse(links.trim()).rollbackRunId,saved.runId);
    assert.equal(tool.recordRollbackLink(saved,history).ok,true);
    assert.equal(tool.recordRollbackLink({...saved,revision:'1800000001'},history).ok,false);
    assert.equal(fs.readFileSync(linkFile,'utf8'),links);
    const count = calls.length;
    assert.equal((await tool.reconcileRollback({root,checkpoint:store,io})).status,'already-settled');
    assert.equal(calls.length,count);
    assert.equal(calls.filter(x=>x.includes('upload-native-deploy-fast')).length,1);
    assert.ok(calls.every(x=>!x.includes('prune')));
    pass('原轮已写站点但回执丢失：读真 Git 冻结树验错号、归档失败和幂等恢复，零重传', true);
    const ota = require('../../scripts/ota-oss-pack.cjs');
    const objects = new Map();
    let active = '1796200000';
    let writes = 0;
    let poison = false;
    io.readActive = async () => active;
    io.publish = async (folder,manifest,{beforeUpload}) => {
      const zip = ota.writeOtaZip(folder,manifest,path.join(folder,manifest.revision+'.zip'));
      Object.assign(manifest,{zip_sha256:zip.sha256,zip_bytes:zip.bytes});
      const request = ota.uploadIntent(manifest);
      const key = crypto.createHash('sha256').update(request.filesSha256+':'+request.zip.sha256).digest('hex');
      manifest.oss_object_prefix = 'ota/latest/' + request.revision + '/' + key;
      await beforeUpload(manifest);
      objects.set(manifest.oss_object_prefix+'.zip',zip.sha256);
      throw Error('OSS ZIP 已写，文件还没写');
    };
    io.restoreOta = (folder,request) => ota.restoreOtaManifest(folder,request,{
      cfg:{id:'fixture',secret:'fixture',endpoint:'oss.example.invalid',bucket:'fixture'},
      probe:async (url,row) => {
        if (poison) return {phase:'different'};
        const stored = objects.get(row.key);
        return {phase:stored === undefined ? 'absent' : stored === row.sha256 ? 'match' : 'different'};
      },
      put:async (_cfg,key,_file,_type,row) => {
        assert.equal(objects.has(key),false);
        writes++;
        objects.set(key,row.sha256);
      },
      publicUrl:(_cfg,key) => 'https://oss.example.invalid/' + key,
      anonymousHead:async () => true,
    });
    const original = {historyRoot:history,from:archive,root,checkpoint:store,io};
    await assert.rejects(tool.rollback(original),/文件还没写/);
    const stopped = store.pending();
    assert.equal(stopped.phase,'oss-started');
    assert.equal(stopped.otaIntent.revision,stopped.revision);
    assert.equal(objects.size,1);
    await assert.rejects(tool.reconcileRollback({root,checkpoint:store,io}),/尚无站点发送检查点/);
    assert.equal(writes,0);
    active = String(Number(stopped.revision)+1);
    await assert.rejects(tool.rollback({...original,resume:true}),/离开回滚开始前/);
    assert.equal(writes,0);
    active = stopped.previousRevision;
    poison = true;
    await assert.rejects(tool.rollback({...original,resume:true}),/OSS 对象仍待核对/);
    assert.equal(writes,0);
    poison = false;
    const continued = await tool.rollback({...original,resume:true});
    assert.equal(continued.runId,stopped.runId);
    assert.equal(continued.revision,stopped.revision);
    assert.equal(writes,1);
    assert.equal(objects.size,2);
    assert.equal(store.pending(),null);
    assert.equal(calls.filter(x=>x.includes('upload-native-deploy-fast')).length,2);
    pass('原轮 OSS 只留 ZIP：错线上基准和错对象零写，恢复只补缺文件并按原号核对站点', true);

    io.publish = async (_folder,manifest) => ({...manifest,bundle_base_oss:'fixture',zip_url_oss:'fixture'});
    const run = io.run;
    let sendFailures = 0;
    io.run = async (args,wt,env) => {
      if (args[0].endsWith('upload-native-deploy-fast.cjs')) {
        const manifest = JSON.parse(fs.readFileSync(path.join(wt,name,'manifest.json'),'utf8'));
        const request = {sha256:'c'.repeat(64),revision:manifest.revision};
        require('../../scripts/lib/tenonrail-deploy-state.cjs').recordUploadIdentity(request,
          {file:env.TENONRAIL_RELEASE_UPLOAD_STATE_FILE, runId:env.TENONRAIL_RELEASE_UPLOAD_RUN_ID,strict:true});
        serverReceipt = {phase:'pending',package_sha256:request.sha256,revision:request.revision};
        sendFailures++;
        throw Error('发送只有同轮 pending');
      }
      return run(args,wt,env);
    };
    let resumedSite = 0;
    const granted = {TENONRAIL_ARTIFACT_KIND:'rollback'};
    io.authorizeRetained = (entry,wt,consoleId,rollback,args) => {
      assert.equal(entry,'scripts/upload-native-deploy-fast.cjs');
      assert.equal(wt,staged.cwd);
      assert.equal(consoleId,'console-rollback-fixture');
      assert.equal(rollback,true);
      assert.deepEqual(args,[staged.revision,staged.effects.upload_fast.request.sha256]);
      return granted;
    };
    io.sendRetained = async (wt,request,grant) => {
      assert.equal(wt,staged.cwd);
      assert.equal(grant,granted);
      resumedSite++;
      assert.equal(staged.effects.upload_fast.request.sha256,request.sha256);
      remote = JSON.parse(fs.readFileSync(path.join(staged.cwd,name,'manifest.json'),'utf8'));
      serverReceipt = {...serverReceipt, phase:'active',success:true};
      throw Error('原包重传已写，响应仍丢失');
    };
    await assert.rejects(tool.rollback(original),/只有同轮 pending/);
    const staged = store.pending();
    active = String(Number(staged.revision)+1);
    await assert.rejects(tool.rollback({...original,resume:true}),/superseded/);
    assert.equal(resumedSite,0);
    active = staged.previousRevision;
    const final = await tool.rollback({...original,resume:true});
    assert.equal(final.runId,staged.runId);
    assert.equal(final.revision,staged.revision);
    assert.equal(sendFailures,1);
    assert.equal(resumedSite,1);
    assert.equal(store.pending(),null);
    pass('站点同轮待续：活动版已推进时零写，原包接续的响应丢失可补归档', true);

  } catch (error) { pass('原轮回滚检查点：' + error.message, false); }
  finally {
    if (oldEnv === undefined) delete process.env.TENONRAIL_SHIP_WORKTREES; else process.env.TENONRAIL_SHIP_WORKTREES = oldEnv;
    if (oldConsoleRun === undefined) delete process.env.TENONRAIL_CONSOLE_RUNID; else process.env.TENONRAIL_CONSOLE_RUNID = oldConsoleRun;
    if (path.dirname(baseDir) === os.tmpdir()) fs.rmSync(baseDir,{recursive:true,force:true});
  }
}


async function run() {
  // 回滚故障演练只用临时归档和注入的 IO。公开示例无线上地址，
  // 演练目标与登记表同源，绝不回落到真实项目的站点。
  const entry = require('../../scripts/lib/tenonrail-project-config.cjs').project();
  if (entry.project !== 'sample' || entry.server?.host !== 'sample.invalid' || entry.server.verifyBase) {
    return runChecks();
  }
  const key = 'TENONRAIL_VERIFY_BASE', before = process.env[key];
  try {
    process.env[key] = 'https://' + entry.server.host + '/' + entry.project;
    return await runChecks();
  } finally {
    if (before === undefined) delete process.env[key]; else process.env[key] = before;
  }
}

async function runChecks() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const publish = read('scripts/publish-mobile-native-ota.cjs');
  const orch = read('scripts/deploy-orchestrator.cjs');
  const rollback = read('scripts/rollback-native-ota.cjs');
  const history = read('scripts/ota-history.cjs');
  const runner = read('regression/run.cjs');

  /* 防：!/rmrf\(publishRoot\);[\s\S]{0,400}archiveCurrent\(/ 归档必须在删旧树之前 */
  const iArc = publish.indexOf('archiveCurrent(publishRoot, historyRoot);');
  const iMan = publish.indexOf('const manifest = buildNativeOtaManifest(publishRoot');
  pass('归档在重建 manifest 之前', iArc >= 0 && iMan >= 0 && iArc < iMan);
  pass('!/ 不再删 C 整树', !/rmrf\(publishRoot\)/.test(publish));
  pass('!/ 不再 B→C 整树拷', !/copyTree\(\s*bundleSrc\s*,\s*publishRoot/.test(publish));
  /* 防：!/archiveCurrent 只在发布成功之后调用/ */
  pass('归档调用在发布主函数内', /function main\(\)[\s\S]{0,4000}archiveCurrent\(/.test(publish));

  pass('历史模块在', history.indexOf('function archiveCurrent(') >= 0 && history.indexOf('function pruneHistory(') >= 0);
  pass('轮转保留 2 份', /KEEP\s*=\s*2/.test(history));
  pass('逻辑链必改字面：KEEP', /var KEEP = 2;/.test(history));
  /* 防：!/git clean/ 归档不许靠 git clean 清理 */
  pass('!/ 归档不靠 git clean', !/git clean/.test(history) && !/git clean/.test(rollback));

  /* 行为：轮转保留 2 份（真跑临时目录） */
  let rotateOk = false;
  let rotateWhy = '';
  try {
    const mod = require(path.join(repoRoot(), 'scripts', 'ota-history.cjs'));
    const hist = tmpdir('hist');
    const pub = tmpdir('pub');
    fs.writeFileSync(path.join(pub, 'manifest.json'), JSON.stringify({ revision: '100' }));
    fs.writeFileSync(path.join(pub, 'a.html'), 'a');
    mod.archiveCurrent(pub, hist);
    fs.writeFileSync(path.join(pub, 'manifest.json'), JSON.stringify({ revision: '200' }));
    mod.archiveCurrent(pub, hist);
    fs.writeFileSync(path.join(pub, 'manifest.json'), JSON.stringify({ revision: '300' }));
    mod.archiveCurrent(pub, hist);
    const dirs = fs.readdirSync(hist).sort();
    rotateOk = dirs.length === 2 && dirs[0] === '200' && dirs[1] === '300';
    if (!rotateOk) rotateWhy = ' dirs=' + dirs.join(',');
  } catch (e) {
    rotateWhy = ' err=' + String((e && e.message) || e);
  }
  pass('轮转行为保留最近 2 份' + rotateWhy, rotateOk);

  /* 真实文件夹阻塞归档原子改名时, 验证同一份完整待安装归档，且旧版仍可读。 */
  const root = tmpdir('atomic');
  const pub = path.join(root, 'publish');
  const hist = path.join(root, 'archive');
  const rename = fs.renameSync;
  try {
    const mod = require(path.join(repoRoot(), 'scripts', 'ota-history.cjs'));
    fs.mkdirSync(pub);
    const manifest = path.join(pub, 'manifest.json');
    fs.writeFileSync(manifest, JSON.stringify({ revision: '400' }));
    fs.writeFileSync(path.join(pub, 'body.txt'), 'old');
    mod.archiveCurrent(pub, hist);
    fs.writeFileSync(manifest, JSON.stringify({ revision: '500' }));
    fs.writeFileSync(path.join(pub, 'body.txt'), 'complete');
    let calls = 0;
    let untouched = true;
    fs.renameSync = (tmp, dest) => {
      calls += 1;
      untouched = untouched && fs.readFileSync(path.join(tmp, 'body.txt'), 'utf8') === 'complete'
        && mod.listArchives(hist).join(',') === '400' && !fs.existsSync(dest);
      if (calls <= 2) throw Object.assign(new Error('fixture sharing violation'), { code: 'EPERM' });
      return rename(tmp, dest);
    };
    const created = mod.archiveCurrent(pub, hist);
    pass('临时 EPERM 后只重试同一完整目录，未提交目录始终不可见', calls === 3 && untouched
      && fs.readFileSync(path.join(created, 'body.txt'), 'utf8') === 'complete');
    fs.writeFileSync(manifest, JSON.stringify({ revision: '600' }));
    calls = 0;
    fs.renameSync = () => { calls += 1; throw Object.assign(new Error('fixture permanent'), { code: 'ENOSPC' }); };
    let rejected = false;
    try { mod.archiveCurrent(pub, hist); } catch (error) { rejected = error.code === 'ENOSPC'; }
    pass('非共享错误不重试且保留两份有效归档', rejected && calls === 1 && mod.listArchives(hist).join(',') === '400,500');
    fs.writeFileSync(manifest, JSON.stringify({ revision: '../outside' }));
    let invalidRejected = false;
    try { mod.archiveCurrent(pub, hist); } catch (error) { invalidRejected = /invalid OTA archive revision/.test(error.message); }
    pass('拒绝将非修订号作为归档路径', invalidRejected && !fs.existsSync(path.join(root, 'outside')));
  } finally {
    fs.renameSync = rename;
    fs.rmSync(root, { recursive: true, force: true });
  }

  pass('归档残渣有清理口', history.indexOf('function sweepPartials(') >= 0
    && history.indexOf('sweepPartials: sweepPartials,') >= 0);

  let partialOk = false;
  let partialWhy = '';
  try {
    const mod2 = require(path.join(repoRoot(), 'scripts', 'ota-history.cjs'));
    const hist3 = tmpdir('part');
    const pub3 = tmpdir('partp');
    fs.writeFileSync(path.join(pub3, 'manifest.json'), JSON.stringify({ revision: '333' }));
    fs.writeFileSync(path.join(pub3, 'index.html'), 'OK-333');
    /* 造一个「上次中断留下的半截」：带 manifest.json 的 .partial */
    fs.mkdirSync(path.join(hist3, '333.partial'), { recursive: true });
    fs.writeFileSync(path.join(hist3, '333.partial', 'manifest.json'), '{"revision":"333"}');
    fs.writeFileSync(path.join(hist3, '333.partial', 'index.html'), 'HALF');
    const arc3 = mod2.archiveCurrent(pub3, hist3);
    const left = fs.readdirSync(hist3).filter(function (n) { return n.slice(-8) === '.partial'; });
    const got = path.join(hist3, '333', 'index.html');
    partialOk = mod2.listArchives(hist3).join(',') === '333' && left.length === 0
      && fs.existsSync(got) && fs.readFileSync(got, 'utf8') === 'OK-333' && String(arc3).indexOf('333') > 0;
    if (!partialOk) partialWhy = ' left=' + left.join(',') + ' dirs=' + mod2.listArchives(hist3).join(',');
  } catch (e3) {
    partialWhy = ' err=' + String((e3 && e3.message) || e3);
  }
  pass('半截 .partial 不被当完整归档，下次归档补齐并清残渣' + partialWhy, partialOk);

  const rollbackToolbox = require('../../scripts/rollback-native-ota.cjs');
  await proveRollbackCheckpoint(rollbackToolbox, pass);
  const fdir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-rollback-stage-'));
  try {
    const crypto = require('node:crypto');
    const history = path.join(fdir, 'history');
    const archive = path.join(history, '50');
    const origin = path.join(fdir, 'existing-live.js');
    const asset = 'archived asset';
    fs.mkdirSync(archive, {recursive:true});
    fs.writeFileSync(path.join(archive, 'example.js'), asset);
    const manifest = { revision: '50', file_count: 1, files: [{ path: 'example.js', size: Buffer.byteLength(asset),
      hash: crypto.createHash('sha256').update(asset).digest('hex') }] };
    fs.writeFileSync(path.join(archive, 'manifest.json'), JSON.stringify(manifest));
    fs.writeFileSync(origin, 'running version');
    let produced;
    let after, calls;
    const actualRevision = String(Math.floor(Date.now() / 1000) + 30);
    const runRollback = async fault => {
      after = '';
      calls = [];
      return rollbackToolbox.rollback({ historyRoot: history, from: archive, io: {
        readActive: async () => actualRevision,
        materialize: () => {
          produced = fs.mkdtempSync(path.join(fdir, 'prepare-'));
          return {ok: true, wt: produced};
        },
        publish: async (prepared, local) => {
          if (fs.readFileSync(path.join(prepared, 'example.js'), 'utf8') !== asset) throw new Error('错包');
          if (fault === 'oss') throw new Error('upload interrupted');
          return {...local, bundle_base_oss: 'fixture', zip_url_oss: 'fixture'};
        },
        run: async ([entry], directory, env) => {
          if (directory !== produced || env.TENONRAIL_EXPECT_REVISION !== env.TENONRAIL_EXPECT_LATEST_REVISION)
            throw new Error('准备树及本轮修订未绑定');
          calls.push(entry);
          after = env.TENONRAIL_EXPECT_LATEST_REVISION;
          if (entry === fault) throw new Error('step interrupted');
        },
        syncBack: (_root, tree) => {
          fs.copyFileSync(path.join(tree,'app','mobile','native','example.js'),origin);
          return ['app/mobile/native'];
        },
        teardown: () => {},
      } });
    };
    for (const fault of ['oss', 'scripts/deploy-native-app-server.cjs', 'scripts/upload-native-deploy-fast.cjs',
      'scripts/verify-native-app-server.cjs']) {
      let rejected = false;
      try { await runRollback(fault); } catch (error) { rejected = /保留独立树/.test(error.message); }
      pass('回滚故障保留原在用镜像和原归档 ' + fault, rejected && fs.existsSync(produced)
        && fs.readFileSync(origin,'utf8') === 'running version'
        && fs.readFileSync(path.join(archive,'example.js'),'utf8') === asset
        && !calls.some(entry => entry.includes('prune')));
    }
    const applied = await runRollback('scripts/prune-ota-oss.cjs');
    pass('回滚验过线上后才回写，实际新号高于当前线上修订',
      applied.ok && Number(after) > Number(actualRevision) && Number(after) > Number(manifest.revision)
      && calls.indexOf('scripts/verify-native-app-server.cjs') < calls.indexOf('scripts/prune-ota-oss.cjs')
      && fs.readFileSync(origin,'utf8') === asset);
  } finally { fs.rmSync(fdir, {recursive:true, force:true}); }
  pass('回滚有 --dry-run', /--dry-run/.test(rollback) && /--list/.test(rollback));
  /* 防：!/没有归档[\s\S]{0,120}exit\(0\)/ 无归档不得当成功 */
  pass('无归档拒绝（不改文件）', !rollbackToolbox.dryRun({historyRoot:path.join(os.tmpdir(), 'tenonrail-archive-does-not-exist')}).ok);

  /* 行为：dry-run 不改发布位（真跑临时目录） */
  let dryOk = false;
  let dryWhy = '';
  try {
    const mod = require(path.join(repoRoot(), 'scripts', 'rollback-native-ota.cjs'));
    const hist = tmpdir('dryh');
    const pub = tmpdir('dryp');
    fs.mkdirSync(path.join(hist, '111'), { recursive: true });
    fs.writeFileSync(path.join(hist, '111', 'manifest.json'), JSON.stringify({ revision: '111', files: [] }));
    fs.writeFileSync(path.join(hist, '111', 'x.html'), 'x');
    fs.writeFileSync(path.join(pub, 'keep.txt'), 'keep');
    const before = fs.readFileSync(path.join(pub, 'keep.txt'), 'utf8');
    const plan = mod.dryRun({ historyRoot: hist, publishRoot: pub });
    const stillThere = fs.existsSync(path.join(pub, 'keep.txt')) && fs.readFileSync(path.join(pub, 'keep.txt'), 'utf8') === before;
    const noCopy = !fs.existsSync(path.join(pub, 'manifest.json'));
    const planOk = plan && plan.archiveRevision === '111' && Number(plan.newRevision) > 111;
    dryOk = stillThere && noCopy && planOk;
    if (!dryOk) dryWhy = ' plan=' + JSON.stringify(plan);
  } catch (e) {
    dryWhy = ' err=' + String((e && e.message) || e);
  }
  pass('dry-run 只出计划不改发布位' + dryWhy, dryOk);

  /* 2026-11-15 正锁（13 位毫秒号根因）：历史归档本身可能是 13 位，
     用它回滚也必须先归一成秒戳，产出恒 10 位且大于归档秒戳的新号。
     放行 String(Date.now()) 就会把「本地已最新」的死树重新写回线上。 */
  let msOk = false;
  let msWhy = '';
  try {
    const modMs = require(path.join(repoRoot(), 'scripts', 'rollback-native-ota.cjs'));
    const h13 = tmpdir('h13');
    const p13 = tmpdir('p13');
    const arc13 = path.join(h13, '1794658064182');
    fs.mkdirSync(arc13, { recursive: true });
    fs.writeFileSync(path.join(arc13, 'manifest.json'), JSON.stringify({ revision: '1794658064182', files: [] }));
    const r13 = modMs.dryRun({ historyRoot: h13, publishRoot: p13, from: arc13 });
    msOk = /^\d{10}$/.test(String(r13.newRevision || '')) && Number(r13.newRevision) > 1794658064;
    if (!msOk) msWhy = ' newRevision=' + r13.newRevision;
  } catch (e13) {
    msWhy = ' err=' + String((e13 && e13.message) || e13);
  }
  pass('13 位毫秒归档号回滚仍出 10 位新号且单调' + msWhy, msOk);

  const drillSrc = read('scripts/tenonrail-rollback-drill.cjs');
  pass('演练记录脚本默认写 docs/plan-exec/回滚演练/', drillSrc.indexOf("'docs', 'plan-exec', '回滚演练'") >= 0 && /function drill\(/.test(drillSrc));
  /* 防：!/fs\.writeFileSync\(path\.join\(publishRoot/ 演练不许写发布位 */
  pass('!/ 演练不写发布位', !/writeFileSync\(path\.join\(publishRoot/.test(drillSrc));

  let drillOk = false;
  let drillWhy = '';
  try {
    const drillMod = require(path.join(repoRoot(), 'scripts', 'tenonrail-rollback-drill.cjs'));
    const dh = tmpdir('dh');
    const dp = tmpdir('dp');
    const dout = tmpdir('dr');
    fs.mkdirSync(path.join(dh, '222'), { recursive: true });
    fs.writeFileSync(path.join(dh, '222', 'manifest.json'), JSON.stringify({ revision: '222', files: [] }));
    fs.writeFileSync(path.join(dh, '222', 'y.html'), 'y');
    fs.writeFileSync(path.join(dp, 'keep.txt'), 'keep');
    const r = drillMod.drill({ historyRoot: dh, publishRoot: dp, outDir: dout, now: new Date('2026-10-30T09:30:00+08:00') });
    const text = fs.existsSync(r.recordPath) ? fs.readFileSync(r.recordPath, 'utf8') : '';
    const pubIntact = fs.existsSync(path.join(dp, 'keep.txt')) && !fs.existsSync(path.join(dp, 'manifest.json'));
    drillOk = r.ok && text.indexOf('222') >= 0 && text.indexOf('结论：可回滚') >= 0 && pubIntact && /回滚演练\.md$/.test(r.recordPath);
    if (!drillOk) drillWhy = ' path=' + r.recordPath + ' text=' + text.slice(0, 120);
  } catch (e) {
    drillWhy = ' err=' + String((e && e.message) || e);
  }
  pass('演练记录落盘且不改发布位' + drillWhy, drillOk);

  {
    const sha = require('crypto').createHash('sha256').update('bad').digest('hex');
    const dir = tmpdir('shadow');
    const rel = path.join(dir, '12');
    fs.mkdirSync(rel, { recursive: true });
    fs.writeFileSync(path.join(rel, 'page.js'), 'old');
    fs.writeFileSync(path.join(rel, 'manifest.json'), JSON.stringify({
      revision: '12', files: [{ path: 'page.js', size: 3, hash: sha }],
    }));
    const shadow = require(path.join(repoRoot(), 'scripts', 'tenonrail-rollback-shadow.cjs'));
    const broken = shadow.verify('12', dir);
    fs.writeFileSync(path.join(rel, 'page.js'), 'bad');
    const fixed = shadow.verify('12', dir);
    pass('影子演练验归档实物，等长损坏拒绝，原始字节恢复通过',
      !broken.ok && broken.hashBad.join(',') === 'page.js' && broken.sizeBad.length === 0 && fixed.ok);
  }

  {
    const history = require(path.join(repoRoot(), 'scripts', 'ota-history.cjs'));
    const dirs = ['1796088009', '1794664183059', 'ignored.partial', '1794664183'];
    pass('归档统一按事件时间排序，旧毫秒名不能盖住更新的秒名',
      history.orderArchiveRevisions(dirs).join(',') === '1794664183,1794664183059,1796088009');
  }

  const rollbackTool = path.join(repoRoot(), 'scripts', 'rollback-native-ota.cjs');
  const call = args => require('child_process').spawnSync(process.execPath, [rollbackTool, ...args], { encoding: 'utf8' });
  const noArgs = call([]);
  const auto = call(['--auto']);
  const noTarget = call(['--apply']);
  pass('回滚默认展示用法，旧自动调用和缺点名均拒绝', noArgs.status === 0 && /用法/.test(noArgs.stdout)
    && auto.status === 2 && noTarget.status === 2);
  pass('线上读回失败保留现场供核对',
    /线上验证失败，保留发布现场和本轮凭据以供核对/.test(orch) && !/rollback-native-ota\.cjs.*--auto/.test(orch));
  const exclusion = require('node:child_process').spawnSync('git',
    ['check-ignore','--quiet','--','.ota-history/.rollback-state.json'],{cwd:repoRoot(),encoding:'utf8'});
  pass('本机 OTA 归档与检查点在 Git 实际排除',
    require('../../scripts/tenonrail-ephemeral-roots.cjs').isLocalRoot('.ota-history/.rollback-state.json') && exclusion.status===0);
  pass('新套件已注册', /require\('\.\/local\/ota-rollback\.cjs'\)/.test(runner));
  pass('套件自读在', /function run\(\)/.test(read('regression/local/ota-rollback.cjs')));

  /* ---------- 升级/降级/中断矩阵 格 6：连续两次 publish 中途失败 ⇒ 上一版仍可用（对账 OTA-PUBLISH-SELFENTRY）---------- */
  const pack = require(path.join(repoRoot(), 'scripts', 'ota-oss-pack.cjs'));
  const packSrc = read('scripts/ota-oss-pack.cjs');
  /* 防：!/把 prune 的 unknown 早退枝拆掉（那等于让引用集缺一版也照删）/ */
  pass('!/ 屏障本体在位：prune 不许出现"先算 drop 再看 unknown"的写法',
    /if \(o\.unknown \|\| !keep\.size\) \{/.test(packSrc)
      && /skipped: 'unknown-keepset'/.test(packSrc)
      && !/const drop = keys\.filter[\s\S]{0,160}if \(o\.unknown/.test(packSrc));
  const keepRoot = tmpdir('keep');
  function putManifest(rel, text) {
    const abs = path.join(keepRoot, rel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  putManifest('app/mobile/native/manifest.json', JSON.stringify({ revision: '111' }));
  putManifest('app/mobile/native-stable/manifest.json', JSON.stringify({ revision: '222' }));
  const kBoth = await pack.collectOtaKeepRevisions({ root: keepRoot, offline: true });
  pass('M50 格6 引用集：两清单都在 ⇒ keep 集两条且 unknown=false',
    kBoth.unknown === false && kBoth.revisions.slice().sort().join(',') === '111,222');

  /* publish 中途失败留下的半写清单（JSON 截断）＝今晚 prune 误删的前置形 */
  putManifest('app/mobile/native/manifest.json', '{"revision": "11');
  const kHalf = await pack.collectOtaKeepRevisions({ root: keepRoot, offline: true });
  pass('M51 格6 半写清单 ⇒ unknown=true 且引用集只剩 stable 一条（引用集不全就是 unknown，不许当空集）',
    kHalf.unknown === true && kHalf.revisions.join(',') === '222');

  let delN = 0;
  const prHalf = await pack.pruneOtaChannel({
    channel: 'latest',
    keys: ['ota/latest/111.zip', 'ota/latest/111/manifest.json', 'ota/latest/222.zip'],
    keepRevisions: kHalf.revisions,
    unknown: kHalf.unknown,
    apply: true,
    cfg: {},
    deleteFn: function (cfg2, keys) {
      delN += (keys || []).length;
      return Promise.resolve((keys || []).length);
    },
  });
  pass('M52 格6 unknown 时 prune 一条不删：deleteFn 零调用、dropped=0、skipped=unknown-keepset',
    delN === 0 && prHalf.dropped === 0 && prHalf.skipped === 'unknown-keepset');

  const prBad = await pack.pruneOtaChannel({
    channel: 'latest',
    keys: ['ota/latest/111.zip', 'ota/latest/111/manifest.json', 'ota/latest/222.zip'],
    keepRevisions: ['222'],
    apply: true,
    cfg: {},
    deleteFn: function (cfg2, keys) {
      delN += (keys || []).length;
      return Promise.resolve((keys || []).length);
    },
  });
  pass('M53 格6 反向对照：把 unknown 摘掉、引用集只写 stable ⇒ 在用的 111 两条进 drop（证明上一条不是恒真）',
    prBad.dropped === 2 && delN === 2 && String(prBad.keys[0] || '').indexOf('111') >= 0);

  {
    const keys=['89/unused.js','89.zip','100/a.js','110/b.js','110.zip','120/new.js','120.zip','89.zip.bak']
      .map(p=>'ota/latest/'+p);
    const input={channel:'latest',cfg:{},keys,keepRevisions:['100'],keepPrefixes:['ota/latest/110/']};
    const offline=await pack.pruneOtaChannel({...input,apply:false});
    const calls=[];
    const authorized={...input,confirmReferences:async()=>true,deleteFn:async(_,list)=>{calls.push(...list);return list.length;}};
    const live=await pack.pruneOtaChannel({...authorized,apply:false});
    const dryWasReadOnly=!calls.length;
    const applied=await pack.pruneOtaChannel({...authorized,apply:true});
    const expected=keys.slice(0,2);
    pass('B05 离线未引用集合不等于可退役集合，真实干跑与实删均保留在途新修订、跨通道目录及同级压缩包',
      offline.scope==='unreferenced' && offline.dropped===4 && offline.deletable===2 && offline.held_newer===2
      && offline.keys.join()===expected.concat(keys.slice(5,7)).join() && dryWasReadOnly
      && [live,applied].every(r=>r.scope==='retirement' && r.dropped===2 && r.keys.join()===expected.join()
        && r.protected===6 && r.held_by_prefix===2) && calls.join()===expected.join());
  }

  // stable 的目录、独立压缩包及对象身份可以分别指向 latest，且与清单修订号不同。
  {
    const id = 'b'.repeat(64);
    const base = 'https://example.invalid/ota/latest/';
    const manifest = {revision:'60', bundle_base_oss:base+'31/'+id+'/',
      zip_url_oss:base+'32/'+id+'.zip?token=test', oss_object_prefix:'ota/latest/33'};
    const refs = stable => pack.collectOtaKeepRevisions({requireSite:true,
      readFile:()=>'{}',fetchText:async url=>JSON.stringify(url.includes('native-stable')?stable:{revision:'70'})});
    const both = await refs(manifest);
    const objects = ['31/'+id+'/p.js','31/'+id+'.zip','32/'+id+'.zip','33/page','30/unused','31.zip.bak','80/file']
      .map(name=>'ota/latest/'+name);
    const removed = [];
    const check = async r => pack.pruneOtaChannel({channel:'latest',keys:objects,apply:true,cfg:{},
      keepRevisions:r.revisions,keepPrefixes:r.prefixes,unknown:r.unknown,
      deleteFn:async (_,keys)=>removed.push(...keys)});
    await check(both);
    pass('B05 两份线上清单独立保护目录、签名压缩包和对象前缀，仅旧目录可清理',
      !both.unknown && both.aliases.stable==='latest' && removed.length===1 && removed[0]===objects[4]);
    removed.length=0;
    for(const key of ['bundle_base_oss','oss_object_prefix','zip_url_oss']){
      const bad=await refs({...manifest,[key]:'https://example.invalid/not-an-ota-key'});
      const out=await check(bad);
      pass('B05 已声明但不可识别的 '+key+' 禁止清理',bad.unknown && out.dropped===0 && !removed.length);
    }
    const offline=await pack.collectOtaKeepRevisions({offline:true,requireSite:true,readFile:()=>JSON.stringify(manifest)});
    pass('B05 要求实站的读数拒绝本地替身',offline.unknown);
  }

  {
    let calls=0, erased=0, interrupted=false;
    try {
      await pack.pruneOtaChannel({channel:'latest',apply:true,cfg:{},keepRevisions:['70'],
        keys:Array.from({length:1001},(_,i)=>'ota/latest/30/'+i),
        confirmReferences:async()=>++calls===1,
        deleteFn:async(_,keys)=>{ erased+=keys.length; return keys.length; }});
    } catch(error) { interrupted=/线上引用已变动/.test(error.message); }
    pass('B05 列桶后分批复查，正式引用变化不动第二批',interrupted && calls===2 && erased===1000);
  }

  // B05 离线走生产读清单、双通道核物、分批清理、回读与回执解析，绝不触发实际删除。
  {
    const prune = require('../../scripts/prune-ota-oss.cjs');
    const cfg = {bucket:'fixture',endpoint:'example.invalid'};
    const origin = 'https://fixture.example.invalid/';
    const latest = 'ota/latest/70/' + 'a'.repeat(64);
    const manifest = (revision,bundle,archive,prefix) => ({
      revision,file_count:1,files:[{path:'p.js',size:5,hash:'b'.repeat(64)}],
      zip_sha256:'c'.repeat(64),zip_bytes:25,bundle_base_oss:origin+bundle+'/',
      zip_url_oss:origin+archive+'.zip?Signature=fixture-private',oss_object_prefix:prefix});
    const live = manifest('70',latest,latest,latest);
    const old = manifest('60','ota/latest/31','ota/latest/32','ota/latest/33');
    const row = (key,bytes=5) => ({key,bytes,etag:'fixture-etag'});
    const inventory = [
      row(latest+'/p.js'),row(latest+'.zip',25),row('ota/latest/31/p.js'),row('ota/latest/32.zip',25),
      row('ota/latest/33/p.js'),row('ota/latest/30/retired.js')
    ];
    const readRefs = stable => pack.collectOtaKeepRevisions({requireSite:true,verifyOss:cfg,readFile:()=> '{}',
      fetchText:async url=>JSON.stringify(url.includes('native-stable')?stable:live)});
    const refs = await readRefs(old);
    const wrongBucket=await readRefs({...old,oss_object_prefix:'https://outside.example.invalid/'+old.oss_object_prefix});
    const rawPrefix=await readRefs({...old,oss_object_prefix:origin+old.oss_object_prefix+'/'});
    pass('B05 对象前缀不能借用外桶同名路径，当前桶的前缀和正规地址可核验',
      wrongBucket.unknown && wrongBucket.sources[1].invalidReference && !rawPrefix.unknown
      && rawPrefix.sources[1].inventory.prefix===refs.sources[1].inventory.prefix);
    const request = {revision:'70',count:1,filesSha256:refs.sources[0].inventory.filesSha256,
      zip:{sha256:live.zip_sha256,bytes:live.zip_bytes},prefix:latest};
    const runId = 'b05-test-1';
    const expected = prune.intentHash(request);
    async function trial(opts = {}) {
      let rows = structuredClone(opts.rows || inventory);
      let calls = 0, reads = 0, drops = [];
      const read = async () => readRefs(++reads === opts.changeAt ? {...old,zip_url_oss:origin+'ota/latest/34.zip'} : old);
      const start = Date.now();
      try {
        const out = await prune.protectedPrune({refs,expected,runId,read,apply:true,keep:refs.revisions,
          channels:['latest','stable'],list:async root=>{calls++;return rows.filter(item=>item.key.startsWith(root));},
          remove:async keys=>{
            drops.push(...keys);
            if (!opts.keepRemoved) rows = rows.filter(item=>!keys.includes(item.key));
            if (opts.mutate) opts.mutate(rows);
            return opts.partial ? 0 : keys.length;
          },...opts});
        return {out,start,calls,reads,drops};
      } catch (e) { return {error:e.message,calls,reads,drops}; }
    }
    const ok = await trial();
    const line = prune.protectionLine(ok.out?.protection);
    const receipt = prune.readProtection([line.slice(0,21),line.slice(21)],runId,request,ok.start);
    pass('B05 删前后双通道逐件实测，正式目录独立压缩包和前缀可异址，归档不留签名',
      ok.calls===4 && ok.drops.join(',')==='ota/latest/30/retired.js' && receipt.after[1].checked===3
      && receipt.after[1].archive==='ota/latest/32.zip' && receipt.removed[1].count===0
      && !/fixture-private|Signature|https:|fixture-etag/.test(line));
    const dry = await trial({apply:false});
    const none = await trial({rows:inventory.slice(0,-1)});
    pass('B05 干跑不删且不产真回执，实际零删除仍须删后读回',!dry.drops.length && dry.out?.results[0].dropped===1
      && !dry.out?.protection && !none.drops.length && none.calls===4 && none.out?.protection.after.length===2);
    for (const i of [0,1,2,3,4]) {
      const rows = structuredClone(inventory);
      rows[i].key += '.replacement';
      const bad = await trial({rows});
      pass('B05 同数量替换清单对象 '+i+'，两频道都不删',/缺件/.test(bad.error) && !bad.drops.length);
    }
    const wrongBytes = await trial({rows:inventory.map((r,i)=>i===3?{...r,bytes:24}:r)});
    const wrongIdentity = await trial({expected:prune.intentHash({...request,count:2})});
    const crossed = await readRefs({...old,bundle_base_oss:'https://another.invalid/ota/latest/31/'});
    pass('B05 字节错、同修订换身份或相同键换桶，清理前拒绝',/字节/.test(wrongBytes.error) && !wrongBytes.drops.length
      && /预写身份/.test(wrongIdentity.error) && !wrongIdentity.drops.length && crossed.unknown);
    const changed = await trial({changeAt:2});
    const after = await trial({changeAt:3});
    const afterObject = await trial({mutate:rows=>{rows[3].etag='different';}});
    const stale = await trial({keepRemoved:true});
    const partial = await trial({partial:true});
    pass('B05 同修订改正式引用，删前不动，删后不出通过凭据',!changed.drops.length && /引用已变/.test(changed.error)
      && after.drops.length===1 && /引用已变/.test(after.error));
    pass('B05 字节数相同但 ETag 变化、旧件未清或删除确认缺失均不得绿',
      /对象变化/.test(afterObject.error) && /旧件仍在/.test(stale.error) && /逐项确认/.test(partial.error));
    let refused = 0;
    const short = structuredClone(receipt);
    short.before[1].checked = short.after[1].checked = 1;
    for (const [lines,id,req,at] of [[[],runId],[[line,line],runId],[[line.slice(0,-5)],runId],[[line],'b05-test-2'],
      [[line],runId,{...request,count:2}],[[line],runId,request,receipt.beforeAt+1],
      [[prune.protectionLine({...receipt,secret:'fixture-private'})],runId],[[prune.protectionLine(short)],runId]]) {
      try { prune.readProtection(lines,id,req || request,at || ok.start); } catch { refused++; }
    }
    pass('B05 缺失、重复、截断、串轮、错清单、过期、私带字段、核数不足的回执均拒绝',refused===8);
    const retired = require('../../scripts/prune-retired-bundle-files.cjs');
    const product = require('../../scripts/lib/tenonrail-project-config.cjs').project().project;
    const target = pack.cleanupTarget(product);
    const plan = retired.readPlan(repoRoot());
    const probe = async url => ({status:200,json:async()=>url.includes('native-stable')?old:live});
    const read = () => retired.siteSnapshot(target.base,'70',probe);
    const siteTrial = async (opts = {}) => retired.retire({plan,runId,target,revision:'70',
      filesSha256:request.filesSha256,read,packed:()=>false,exists:async()=>false,
      erase:async()=>{throw new Error('不应删除');},...opts});
    const siteResult = async () => ({lines:[retired.siteLine(await siteTrial())]});
    const state = {runId,project:product,shipReadRoot:repoRoot(),snapshotIso:true,
      effects:{verify:{phase:'confirmed',receipt:{checked:true,revision:'70'}},
      publish_ota:{phase:'confirmed',request}}};
    const invoked = [];
    const cleanup = await prune.runCleanup(state,runId,async (args,rev)=>{
      invoked.push([args,rev]);
      if (args[0].includes('retired')) return siteResult();
      const checked = await trial();
      return {lines:[prune.protectionLine(checked.out.protection)]};
    });
    const noEvidence = await prune.runCleanup(state,runId,async args=>args[0].includes('retired')?siteResult():{lines:['done']});
    const wrongRound = await prune.runCleanup(state,'wrong-round',async ()=>invoked.push('unexpected'));
    const brokenSite = await prune.runCleanup(state,runId,async ()=>{ throw new Error('Signature=fixture-private'); });
    pass('B05 正式清理仅携本轮身份，双通道证据随操作归档，空成功和串轮不放行',
      cleanup.status==='ok' && cleanup.operations[1].protection.runId===runId && invoked.length===2
      && invoked.every(([a,rev])=>a[1]==='--apply' && rev==='70') && invoked[1][0].includes('--round='+runId)
      && invoked[1][0].includes('--intent='+expected) && noEvidence.status==='failed'
      && noEvidence.operations[1].ok===false && !wrongRound.operations.length && wrongRound.status==='failed');
    pass('B05 退役件清理失败不再删 OSS，异常内容不入归档',brokenSite.status==='failed'
      && brokenSite.operations.length===1 && !JSON.stringify(brokenSite).includes('fixture-private'));
    const siteOps = cleanup.operations[0].site;
    pass('B05 两步清理都签入同轮和同站，站点未残留也逐项核验',
      cleanup.schema===2 && siteOps.runId===runId && siteOps.siteSha256===target.siteSha256
      && siteOps.absent===plan.paths.length && siteOps.removed===0 && siteOps.confirmed===plan.paths.length
      && invoked.every(([args])=>args.includes('--site='+target.siteSha256) && args.includes('--round='+runId)
        && args.includes('--project='+product)) && invoked[0][0].includes('--plan='+plan.planSha256)
      && invoked[1][0].includes('--refs='+siteOps.refsSha256) && !/https:|Signature/.test(JSON.stringify(cleanup)));
    const custom = {project:'p',takenOver:true,server:{host:'site.invalid',verifyBase:'https://site.invalid/beta/p'}};
    const customTarget = pack.cleanupTarget('p',custom.server.verifyBase+'/',custom);
    const called = [];
    await retired.siteSnapshot(customTarget.base,'70',async (url,options)=>{
      called.push([url,options.redirect]); return probe(url);
    });
    let rejected=0;
    for (const url of ['https://site.invalid/else','https://other.invalid/beta/p','https://site.invalid/beta/p?x=1']) {
      try { pack.cleanupTarget('p',url,custom); } catch { rejected++; }
    }
    try { pack.cleanupTarget('p',null,{...custom,server:{...custom.server,verifyBase:'https://outside.invalid/beta/p'}}); }
    catch { rejected++; }
    let fetched=0;
    try { await pack.collectOtaKeepRevisions({requireSite:true,siteBase:'https://wrong.invalid/other',
      fetchText:async()=>{fetched++;return '{}';}}); } catch { rejected++; }
    const denied = await prune.runCleanup({...state,project:product+'-other'},runId,async ()=>{fetched++;});
    pass('B05 非默认登记路径同域可用，其他项目、同域错路径、跨站及查询参数在请求前拒绝',
      rejected===5 && fetched===0 && denied.status==='failed' && !denied.operations.length
      && called.length===2 && called.every(([u,r])=>u.startsWith(custom.server.verifyBase+'/app/mobile/') && r==='error'));
    const tiny = retired.readPlan('.',()=>JSON.stringify({schema:1,retired:[
      {path:'app/mobile/native/old.js'},{path:'app/mobile/native/absent.js'}]}));
    let present=true,removedN=0;
    const checkedSite = await siteTrial({plan:tiny,exists:async rel=>present && rel===tiny.paths[0],
      erase:async()=>{present=false;removedN++;}});
    let failedN=0;
    const staleRead = await read();
    let times=0;
    const mustFail = async opts => {
      try { await siteTrial({plan:tiny,erase:async()=>{removedN++;},exists:async()=>true,...opts}); }
      catch { failedN++; }
    };
    await mustFail({packed:()=>true});
    await mustFail({read:async()=>({...staleRead,references:new Set(tiny.paths)})});
    await mustFail({read:async()=>++times===1 ? staleRead : {...staleRead,refsSha256:'changed'}});
    await mustFail({erase:async()=>{}});
    await mustFail({exists:async()=>{throw new Error('读取中断');}});
    pass('B05 已退役件删后复查，缺失单列，包内占用、在用、临时换引用、删除无效和读数中断均拒绝',
      checkedSite.confirmed===2 && checkedSite.removed===1 && checkedSite.absent===1 && removedN===1 && failedN===5);
    let badPlan=0;
    for (const raw of [undefined,{}, {schema:1,retired:[{}]}, {schema:1,retired:[{path:'app/mobile/native/../a'}]},
        {schema:1,retired:[{path:'app/mobile/native/x'},{path:'app/mobile/native/x'}]}]) {
      try { retired.readPlan('.',()=>JSON.stringify(raw)); } catch { badPlan++; }
    }
    const empty = await siteTrial({plan:retired.readPlan('.',()=>JSON.stringify({schema:1,retired:[]}))});
    pass('B05 明确空清单有零条签收，缺清单、坏行、越界和重复均不得空跑',badPlan===5 && empty.confirmed===0);
    let stopped=0,ossCalls=0;
    for (const change of [null,{siteSha256:'e'.repeat(64)},{runId:'wrong'},{removed:999},{planSha256:'wrong'},
      {confirmed:-1},{at:1},{extra:'fixture-private'}]) {
      const broken = await prune.runCleanup(state,runId,async args=>{
        if (!args[0].includes('retired')) ossCalls++;
        return {lines:change ? [retired.siteLine({...await siteTrial(),...change})] : ['done']};
      });
      if (broken.schema===2 && broken.status==='failed' && broken.operations.length===1 && !broken.operations[0].ok) stopped++;
    }
    const drifted = await trial({refsSha256:'f'.repeat(64)});
    pass('B05 拒绝站点无回执、串站、串轮、错账、错数、过期、夹带字段，换清单不能继续删 OSS',
      stopped===8 && !ossCalls && /引用已变/.test(drifted.error) && !drifted.drops.length);
    const page = (key,more) => '<ListBucketResult><Contents><Key>'+key+'</Key><Size>5</Size><ETag>&quot;abc&quot;</ETag>'
      + '</Contents><IsTruncated>'+more+'</IsTruncated></ListBucketResult>';
    const items = await pack.listOtaKeys(cfg,'ota/latest/',true,async (_,method,query)=>
      query.includes('marker=') ? page('ota/latest/31/p.js',false) : page('ota/latest/30/p.js',true));
    let broken = 0;
    for (const xml of ['<Error/>',page('ota/stable/1/p.js',false),page('ota/latest/1/p.js',true),
      page('ota/latest/1/p.js',false).replace('<Size>5</Size>','')]) {
      try { await pack.listOtaKeys(cfg,'ota/latest/',true,async ()=>xml); } catch { broken++; }
    }
    pass('B05 实际分页读取键和字节摘要，缺页、越界、重复、缺长度停止',
      items.length===2 && items[0].etag==='"abc"' && items[1].bytes===5 && broken===4);
  }

  /* 归档腿：第一次发布成功归档，第二次中途失败（半写清单）⇒ 上一版归档原样可用 */
  const histMod = require(path.join(repoRoot(), 'scripts', 'ota-history.cjs'));
  const hist2 = tmpdir('halfh');
  const pub2 = tmpdir('halfp');
  fs.writeFileSync(path.join(pub2, 'manifest.json'), JSON.stringify({ revision: '111' }));
  fs.writeFileSync(path.join(pub2, 'index.html'), 'OLD-111');
  const arc1 = histMod.archiveCurrent(pub2, hist2);
  fs.writeFileSync(path.join(pub2, 'manifest.json'), '{"revision": "22');
  fs.writeFileSync(path.join(pub2, 'index.html'), 'BROKEN-222');
  const arc2 = histMod.archiveCurrent(pub2, hist2);
  const archived = fs.existsSync(path.join(hist2, '111', 'index.html')) ? fs.readFileSync(path.join(hist2, '111', 'index.html'), 'utf8') : '(无)';
  pass('M54 格6 归档腿：半写清单那次 archiveCurrent 返空且不动已归档 ⇒ 上一版 111 仍完整可取回（' + arc1 + '→' + arc2 + '）',
    String(arc1).indexOf('111') > 0 && arc2 === '' && histMod.listArchives(hist2).join(',') === '111' && archived === 'OLD-111');

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/ota-rollback', run: run };
