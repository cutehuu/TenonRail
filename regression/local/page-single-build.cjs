'use strict';
/* 防：!/build-id-mismatch/；防：!/b-to-c-copy/；防：!/rollback-missing/；防：!/mirrorOk:\s*true/；防：!/copyTree\(contentRoot, bundleRoot\)/；防：!/builder: 'sync-content-bundle'/；防：!/asset_count:\s*manifestFiles\.length/；防：!/built_at: buildStamp\(\),/；防：!/copyTree(contentRoot, bundleRoot)/；防：!/asset_count: manifestFiles.length/ */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const tool = require('../../scripts/tenonrail-page-build.cjs');
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function good() {
  const id = '0123456789abcdef';
  return { buildId: id, bBuildId: id, cBuildId: id, lockBuildId: id, manifestOk: true, mirrorOk: true, cSource: 'canonical', dualProductTouched: false, rollbackReady: true };
}
async function run() {
  const cfg = read('content/js/native/native-config.js');
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  pass('U1 产物 id 非法红', tool.judge(Object.assign(good(), { buildId: '' })).indexOf('build-id-invalid') >= 0);
  pass('U2 B/C/锁不同号红', tool.judge(Object.assign(good(), { cBuildId: 'fedcba9876543210' })).indexOf('build-id-mismatch') >= 0);
  pass('U3 manifest 不符红', tool.judge(Object.assign(good(), { manifestOk: false })).indexOf('manifest-diff') >= 0);
  pass('U4 6-3 差异红', tool.judge(Object.assign(good(), { mirrorOk: false })).indexOf('mirror-diff') >= 0);
  pass('U5 C 由 B 拷红', tool.judge(Object.assign(good(), { cSource: 'b' })).indexOf('b-to-c-copy') >= 0);
  pass('U6 碰 #9 红', tool.judge(Object.assign(good(), { dualProductTouched: true })).indexOf('dual-product-touched') >= 0);
  pass('U7 无回退快照红', tool.judge(Object.assign(good(), { rollbackReady: false })).indexOf('rollback-missing') >= 0);
  pass('U8 好夹具全绿', tool.judge(good()).length === 0);
  const ephemeral = { ...good(), rollbackReady: false };
  pass('临时发版树不借本地归档，当前镜像校验仍拒绝坏清单', tool.judge(ephemeral, false).length === 0
    && tool.judge({ ...ephemeral, manifestOk: false }, false).includes('manifest-diff')
    && tool.judge(ephemeral).includes('rollback-missing'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-page-id-'));
  fs.writeFileSync(path.join(tmp, 'a.js'), '1');
  const idA = tool.buildIdOf(tmp);
  const idB = tool.buildIdOf(tmp);
  fs.writeFileSync(path.join(tmp, 'a.js'), '2');
  const idC = tool.buildIdOf(tmp);
  const product = path.join(tmp, 'product');
  const common = path.join(tmp, 'common');
  const inputs = require('../../scripts/inject-ota-runtime-into-bundle.cjs').PAIRS;
  for (const [rel] of inputs) {
    fs.mkdirSync(path.dirname(path.join(product,rel)), {recursive:true});
    fs.writeFileSync(path.join(product,rel), rel);
  }
  fs.mkdirSync(common);
  const identity = () => tool.completeCanonical(product,common);
  const noLog = identity(), sameInputs = identity();
  fs.writeFileSync(path.join(product,'changelog.json'), '[]');
  const withLog = identity();
  fs.writeFileSync(path.join(product,'changelog.json'), '[1]');
  const updatedLog = identity();
  fs.writeFileSync(path.join(product,inputs[0][0]), 'changed');
  const runtime = identity();
  fs.mkdirSync(path.join(product,'vendor/fontawesome'), {recursive:true});
  fs.writeFileSync(path.join(product,'vendor/fontawesome/font.css'), 'a{}');
  const fonts = identity();
  pass('同页两个出口共同输入同号，单改更新日志、运行时或图标资源各自换号',
    sameInputs===noLog && new Set([noLog,withLog,updatedLog,runtime,fonts]).size===5);
  fs.rmSync(tmp, { recursive: true, force: true });
  pass('U9 同字节同号/改字节改号', idA === idB && idA !== idC && /^[0-9a-f]{16,64}$/.test(idA));
  const driver = read('scripts/tenonrail-page-build.cjs');
  pass('U10 不碰 #9 gradle/APK', !/assembleStore|app-store\.apk/.test(driver));
  pass('U11 C 不由 B 拷', !/bundleSrc|publishRoot/.test(driver));
  pass('U12 注册', read('regression/run.cjs').indexOf("require('./local/page-single-build.cjs'),") >= 0);
  const bad = tool.judge(Object.assign(good(), { cSource: 'b' })).join(';');
  pass('U13 反锁：B→C 必须留失败行', !/^\s*$/.test(bad));
  const noId = tool.judge(Object.assign(good(), { buildId: '' })).join(';');
  pass('U14 反锁：非法 id 必须留失败行', !/^\s*$/.test(noId));
  pass('U15 产品锚仍在', cfg.indexOf('if (!r.ok)') >= 0);
  pass('U16 反锁：C 不得由 B 整树拷（buildC 必须自 canonical）', !/copyTree\(\s*bOut\s*,\s*path\.join\(ROOT,\s*C\)\s*\)/.test(driver));
  const liveCheck = driver.slice(driver.indexOf('function check('), driver.indexOf('function validateMirrors()'));
  pass('U17 实物检查直接用镜像核对结果', /mirrorOk:\s*mir\.ok/.test(liveCheck));
  const sync = read('scripts/sync-content-bundle.cjs');
  pass('U18 管道：sync 转统一驱动且不再自拷 B', sync.indexOf('tenonrail-page-build.cjs') >= 0 && sync.indexOf('--write') >= 0 && sync.indexOf('copyTree(contentRoot, bundleRoot)') < 0 && !/copyTree\(contentRoot, bundleRoot\)/.test(sync));
  pass('U19 管道：sync 不再自写索引', !/builder:\s*'sync-content-bundle'/.test(sync) && sync.indexOf("builder: 'sync-content-bundle'") < 0 && sync.indexOf('asset_count: manifestFiles.length') < 0 && !/asset_count:\s*manifestFiles\.length/.test(sync));
  pass('U20 管道：APK 构建仍只调 sync 一次', read('scripts/build-mobile-app.cjs').split('scripts/sync-content-bundle.cjs').length - 1 === 1 && read('scripts/build-mobile-app.cjs').indexOf('tenonrail-page-build') < 0);
  pass('U21 构建戳源随移：sync 不再自写 built_at', driver.indexOf('built_at: buildStamp(),') >= 0 && !/built_at:\s*buildStamp\(\),/.test(sync));
  pass('U22 管道：sync 透传驱动退出码', /process\.exit\(r\.status == null \? 1 : r\.status\)/.test(sync));
  const fold = read('regression/local/domain-fold.cjs');
  const ota = read('regression/locks/ota-hotupdate-debt.cjs');
  pass('U23 锁面随移到统一驱动', fold.indexOf("'scripts/tenonrail-page-build.cjs',") >= 0 && ota.indexOf("'scripts/tenonrail-page-build.cjs',") >= 0 && fold.indexOf("'scripts/sync-content-bundle.cjs',") < 0 && ota.indexOf("'scripts/sync-content-bundle.cjs',") < 0);
  pass('U24 驱动索引锚仍在', driver.indexOf("builder: 'tenonrail-page-build',") >= 0);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-page-install-'));
  const targets = ['b', 'c', 'lock'].map(name => path.join(root, 'live', name));
  const originalRename = fs.renameSync;
  try {
    fs.mkdirSync(path.dirname(targets[0]));
    targets.forEach((target, i) => fs.writeFileSync(target, 'old-' + i));
    const current = () => targets.map(target => fs.readFileSync(target, 'utf8')).join(',');
    const update = (failSecond, verify) => tool.withStage(root, txn => {
      const staged = targets.map((target, i) => {
        const file = path.join(txn.stage, 'new-' + i);
        fs.writeFileSync(file, 'new-' + i);
        return [file, target];
      });
      if (failSecond) fs.renameSync = (from, to) => {
        if (from === staged[1][0] && to === targets[1]) throw new Error('second mirror rejected');
        return originalRename(from, to);
      };
      try {
        return tool.install(txn, staged.slice(0, 2), () => tool.install(txn, staged.slice(2), verify));
      } finally { fs.renameSync = originalRename; }
    });
    const capture = run => {
      try { run(); return ''; } catch (e) { return e.message; }
    };
    pass('U25 第二个镜像拒绝安装后，两个镜像和锁都回到原件',
      capture(() => update(true, () => {})) === 'second mirror rejected' && current() === 'old-0,old-1,old-2');
    pass('U26 产出凭据拒收后，两个镜像和锁都回到原件',
      capture(() => update(false, () => { throw new Error('receipt rejected'); })) === 'receipt rejected'
      && current() === 'old-0,old-1,old-2');
    pass('U27 成功时保留新镜像和锁并移除临时区', update(false, current) === 'new-0,new-1,new-2'
      && fs.readdirSync(path.join(root, '.build', 'page')).length === 0);
    const child = `
      const fs = require('node:fs'), path = require('node:path');
      const [driver, root, fault] = process.argv.slice(1);
      const tool = require(driver);
      if (fault === 'recover') {
        process.exit(tool.recoverStages(root) === 1 ? 0 : 1);
      }
      const rename = fs.renameSync, append = fs.appendFileSync;
      const kill = () => process.kill(process.pid, 'SIGKILL');
      fs.renameSync = (from, to) => {
        rename(from, to);
        if (fault === 'restore-c' && from === path.join(root, 'live', 'c')) kill();
        if (fault === 'install-lock' && to === path.join(root, 'live', 'lock')) kill();
      };
      fs.appendFileSync = (file, contents, opts) => {
        append(file, contents, opts);
        if (fault === 'after-commit' && String(contents).includes('"committed"')) kill();
      };
      tool.withStage(root, transaction => {
        const pairs = ['b','c','lock'].map((name, i) => {
          const staged = path.join(transaction.stage, 'new-' + i);
          fs.writeFileSync(staged, 'run-' + i);
          return [staged, path.join(root, 'live', name)];
        });
        tool.install(transaction, pairs.slice(0, 2), () => tool.install(transaction, pairs.slice(2), () => {}));
      });
    `;
    const runChild = fault => require('node:child_process').spawnSync(process.execPath,
      ['-e', child, require.resolve('../../scripts/tenonrail-page-build.cjs'), root, fault], {encoding: 'utf8', timeout: 10000});
    for (const point of ['restore-c', 'install-lock', 'after-commit']) {
      targets.forEach((target, i) => fs.writeFileSync(target, 'old-' + i));
      const interrupted = runChild(point);
      const stages = fs.readdirSync(path.join(root, '.build', 'page'));
      const recovered = runChild('recover');
      const expected = point === 'after-commit' ? 'run-0,run-1,run-2' : 'old-0,old-1,old-2';
      const killed = process.platform === 'win32'
        ? interrupted.status === 1 && interrupted.signal === null && !interrupted.stderr
        : interrupted.signal === 'SIGKILL';
      pass('真实进程中断后可核对恢复 ' + point, killed && stages.length === 1
        && recovered.status === 0 && current() === expected
        && fs.readdirSync(path.join(root, '.build', 'page')).length === 0);
    }
    const id = 'b'.repeat(64);
    const prior = path.join(root, '.page-history', id);
    const runtime = path.join(root, 'app/mobile/native');
    const hash = content => require('node:crypto').createHash('sha256').update(content).digest('hex');
    for (const folder of [path.join(root, 'mobile/www/app/tenonrail'), path.join(prior, 'b'), path.join(prior, 'c'), runtime]) {
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, 'asset.txt'), 'asset');
    }
    const files = [{ path: 'asset.txt', size: 5, hash: hash('asset') }];
    fs.writeFileSync(path.join(prior, 'b/asset-index.json'), JSON.stringify({ build_id: id, files }));
    fs.writeFileSync(path.join(prior, 'c/manifest.json'), JSON.stringify({ build_id: id, files }));
    fs.writeFileSync(path.join(runtime, 'manifest.json'), JSON.stringify({ revision: '7', builder: 'publish-mobile-native-ota',
      files, zip_sha256: hash('zip'), zip_bytes: 3 }));
    fs.writeFileSync(path.join(runtime, '7.zip'), 'zip');
    const savedZip = path.join(root, '.ota-history/7/7.zip');
    pass('新归档写完后再失败时撤回新增归档，页面原档仍在', capture(() => tool.withStage(root, txn => {
      tool.archivePage(txn, id, root);
      throw new Error('after archive');
    })) === 'after archive' && !fs.existsSync(savedZip) && fs.existsSync(path.join(prior, 'c/manifest.json')));
    pass('已发布 OTA 独立按修订归档，旧页面原档按原身份保留', tool.withStage(root, txn => tool.archivePage(txn, id, root))
      && fs.readFileSync(savedZip, 'utf8') === 'zip' && JSON.parse(fs.readFileSync(path.join(prior, 'c/manifest.json'))).build_id === id);
    const legacy = path.join(root, '.build', 'page', 'run-legacy', 'restore-0');
    fs.mkdirSync(legacy, { recursive: true });
    const original = path.join(legacy, '0');
    fs.writeFileSync(original, 'legacy-original');
    pass('缺日志的旧原件留在现场', /缺少动作凭据/.test(capture(() => tool.recoverStages(root)))
      && fs.readFileSync(original, 'utf8') === 'legacy-original');

  } finally {
    fs.renameSync = originalRename;
    fs.rmSync(root, { recursive: true, force: true });
  }
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/page-single-build', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
