'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/copyTree(bundleSrc, publishRoot);/；防：!/rmrf(publishRoot)/；防：!/copyTwins(repoRoot)/；防：!/copyTwins/；防：!/copyTree\(bundleSrc/；防：!/require\('\.\/restore-www-twins\.cjs'\)/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
// 每个场景只给正式驱动一个独立的同步内存文件系统和已登记的上传替身。
// 所有依赖只用内存，不定时、不接网。VM 排空微任务后必须已经取得入口 Promise 终态。
function publishEffects(scenario = 'new') {
  const vm = require('node:vm');
  const assert = require('node:assert/strict');
  const driver = path.join(repoRoot(), 'scripts', 'publish-mobile-native-ota.cjs');
  const root = path.resolve(repoRoot(), '.virtual-ota', scenario);
  const held = path.join(root, 'app/mobile/native');
  const bundle = path.join(root, 'mobile/www/app/tenonrail');
  const file = path.join(held, 'manifest.json');
  const events = [], errors = [];
  let contents;
  const memory = {
    existsSync(name) { return name === held || name === bundle || (name === file && contents !== undefined); },
    readFileSync(name) {
      assert.equal(name, file);
      assert.equal(typeof contents, 'string');
      return contents;
    },
    writeFileSync(name, data) {
      assert.equal(name, file);
      assert.equal(typeof data, 'string');
      contents = data;
    },
    readdirSync(dir) { assert.equal(dir, held); return contents === undefined ? [] : ['manifest.json']; },
    statSync(name) {
      assert.equal(name, file);
      return { isDirectory: () => false, size: Buffer.byteLength(contents) };
    },
  };
  try {
    const sheet = { path: 'index.html', hash: 'old', size: 3 };
    const manifest = { revision: '101', files: [
      { path: 'asset-index.json', hash: 'repacked', size: 7 },
      ...(scenario === 'removed' ? [] : [scenario === 'changed' ? {...sheet, hash: 'new'} : sheet]),
    ] };
    if (scenario !== 'new') {
      memory.writeFileSync(file, JSON.stringify({ revision: '100', build_id: 'fixture-build', files: [
        { path: 'asset-index.json', hash: 'copied', size: 6 }, sheet,
      ] }));
    }
    const steps = {
      './lib/tenonrail-release-env.cjs': {applyReleaseEnv() {}, describeReleaseEnv: () => 'fixture'},
      /* 2026-12-10（断言过期）：publish-mobile-native-ota.cjs 新增 require('./lib/tenonrail-project-config.cjs').host()，
         桩表没跟上 ⇒ 四条全红「Unexpected dependency」。补桩（只用 host()）。 */
      './lib/tenonrail-project-config.cjs': {host: () => 'https://tenonrail.example',
        get: (p,k) => k === 'server.webBase' ? '/tenonrail' : (k === 'server.verifyBase' ? 'https://tenonrail.example/tenonrail' : '')},
      './tenonrail-release-guard.cjs': {enter() {}},
      './inject-ota-runtime-into-bundle.cjs': {injectOtaRuntimeIntoBundle() {}},
      './ota-history.cjs': {archiveCurrent(dir) { assert.equal(dir, held); events.push('archive'); }},
      './splash-pack.cjs': {restoreOtaSplash(dir) { assert.equal(dir, path.join(held, 'chazuo-assets/images/splash')); events.push('splash'); }},
      './mobile-native-ota-index.cjs': {
        buildNativeOtaManifest: () => manifest, assertManifestMatchesDisk: () => events.push('hash'), isOtaHeavyAsset: () => false,
      },
      './ota-oss-pack.cjs': {
        uploadIntent: item => structuredClone(item),
        async attachOssToManifest(dir, supplied, channel, options) {
          assert.deepEqual([dir, supplied, channel], [held, manifest, 'latest']);
          const rebuiltSamePage = scenario === 'metadata-only';
          assert.equal(supplied.revision, rebuiltSamePage ? '100' : '101');
          assert.equal(supplied.build_id, rebuiltSamePage ? 'fixture-build' : undefined);
          options.beforeUpload({...supplied, zip_sha256: 'fixture'});
          events.push('upload');
          return {...supplied, bundle_base_oss: 'fixture-origin'};
        },
      },
      './lib/tenonrail-deploy-state.cjs': {recordOtaIdentity(identity, opts) {
        assert.equal(identity.zip_sha256, 'fixture');
        assert.deepEqual(JSON.parse(memory.readFileSync(file, 'utf8')), identity);
        assert.equal(opts.runId, 'fixture-run');
        events.push('journal');
      }},
    };
    const context = vm.createContext({
      __dirname: path.join(root, 'scripts'),
      process: {
        argv: ['node', driver, '--skip-export'],
        env: {TENONRAIL_RELEASE_OTA_STATE_FILE: path.join(root, 'isolated.json'), TENONRAIL_RELEASE_OTA_RUN_ID: 'fixture-run'},
        exit(code) { throw Error('process.exit(' + code + ')'); },
      },
      console: {log() {}, error(...args) { errors.push(args.join(' ')); }},
      require(name) {
        if (name === 'fs' || name === 'node:fs') return memory;
        if (name === 'path' || name === 'node:path') return {join: path.join, resolve: path.resolve};
        if (name === 'child_process' || name === 'node:child_process') {
          return {spawnSync() { throw Error('Unexpected export'); }};
        }
        if (!Object.hasOwn(steps, name)) throw Error('Unexpected dependency ' + name);
        return steps[name];
      },
    }, {microtaskMode: 'afterEvaluate', codeGeneration: {strings: false, wasm: false}});
    const source = fs.readFileSync(driver, 'utf8');
    context.result = vm.runInContext(source, context, {filename: driver, timeout: 15000});
    assert.ok(require('node:util').types.isPromise(context.result), '发布入口未返回 Promise');
    let done = false, failure;
    context.settle = (success, reason) => { done = success; failure = reason; };
    vm.runInContext('result.then(() => settle(true), e => settle(false, e))', context, {timeout: 15000});
    if (failure) throw failure;
    assert.equal(done, true, '发布入口未成功完成');
    assert.equal(context.process.exitCode || 0, 0);
    assert.deepEqual(events, ['archive', 'splash', 'hash', 'journal', 'upload']);
    assert.equal(JSON.parse(memory.readFileSync(file, 'utf8')).bundle_base_oss, 'fixture-origin');
    return {ok: true, why: ''};
  } catch (err) {
    const why = errors.concat(err?.message || String(err)).join(' / ').replace(/\s+/g, ' ').trim().slice(0, 450);
    return {ok: false, why: scenario + ': ' + why};
  }
}
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const publish = read('scripts/publish-mobile-native-ota.cjs');
  const orch = read('scripts/deploy-orchestrator.cjs');
  const ship = read('scripts/ship-native-app.cjs');
  const restore = read('scripts/restore-www-twins.cjs');
  const pageBuild = read('scripts/tenonrail-page-build.cjs');
  const sync = read('scripts/sync-content-bundle.cjs');
  pass('D0 产品读锚仍在', read('content/js/native/native-config.js').indexOf('if (!r.ok)') >= 0);
  pass('D1 publish 不再 B→C 拷贝/删 C', publish.indexOf('copyTree(bundleSrc, publishRoot)') < 0 && publish.indexOf('rmrf(publishRoot)') < 0 && publish.indexOf('missing OTA bundle') >= 0);
  const effects = publishEffects();
  pass('D2 实际发布入口先归档和恢复开屏，验证并预写身份后才上传 OSS' + (effects.why ? ' · ' + effects.why : ''), effects.ok);
  for (const [scenario, label] of [
    ['metadata-only', '同轮业务内容一致时保留构建修订号，索引重打包不会造热更'],
    ['changed', '真实内容差异走新的 OTA 修订号'],
    ['removed', '真实文件移除走新的 OTA 修订号'],
  ]) {
    const effect = publishEffects(scenario);
    pass(label + (effect.why ? ' · ' + effect.why : ''), effect.ok);
  }
  pass('D3 orchestrator 不再 copyTwins', orch.indexOf('copyTwins') < 0 && orch.indexOf('restore-www-twins') < 0 && orch.indexOf("publish-mobile-native-ota.cjs") >= 0);
  pass('D4 ship-native 不再 copyTwins', ship.indexOf('copyTwins') < 0 && ship.indexOf('restore-www-twins') < 0 && ship.indexOf("'scripts/publish-mobile-native-ota.cjs'") >= 0);
  pass('D5 restore 桩已退役', restore.indexOf('已退役') >= 0 && restore.indexOf('module.exports = {};') >= 0 && restore.indexOf('copyTwins') < 0 && restore.indexOf('copyFileSync') < 0);
  pass('D6 page-build 是唯一 C 源', pageBuild.indexOf('function buildC(') >= 0 && pageBuild.indexOf('copyCanonical(canonical, out)') >= 0 && !/copyTree\(\s*bOut\s*,\s*path\.join\(ROOT,\s*C\)/.test(pageBuild));
  pass('D7 sync 入口转 page-build', sync.indexOf('tenonrail-page-build.cjs') >= 0 && sync.indexOf('--write') >= 0 && sync.indexOf('copyTree(contentRoot') < 0);
  pass('D8 四条旧锁随形态', read('regression/local/enter-close-www.cjs').indexOf('发版不再 copyTwins') >= 0 && read('regression/local/ship-spec-lock.cjs').indexOf("!/copyTwins/.test(readRel(root, 'scripts/restore-www-twins.cjs'))") >= 0 && read('regression/local/suite-domain-ship.cjs').indexOf('twins 已退役') >= 0 && read('regression/local/ota-rollback.cjs').indexOf('归档在重建 manifest 之前') >= 0);
  pass('D9 注册', read('regression/run.cjs').indexOf("require('./local/release-single-source.cjs'),") >= 0);
  pass('D10 计数自洽（现读）', (function () {
    const j = JSON.parse(read('regression/ci-subset.json'));
    return countLib.verify(path.join(__dirname, '..', '..')).ok && j.incloud.indexOf('regression/local/release-single-source.cjs') >= 0;
  })());
  pass('L2 禁 publish B→C 拷贝', publish.indexOf('copyTree(bundleSrc, publishRoot)') < 0 && !/copyTree\(\s*bundleSrc\s*,\s*publishRoot/.test(publish));
  pass('L2 禁 publish 删 C', publish.indexOf('rmrf(publishRoot)') < 0 && !/rmrf\(publishRoot\)/.test(publish));
  pass('L2 禁发版链 copyTwins', orch.indexOf('copyTwins(repoRoot)') < 0 && ship.indexOf('copyTwins(repoRoot)') < 0 && !/copyTwins\(repoRoot\)/.test(orch) && !/copyTwins\(repoRoot\)/.test(ship));
  pass('L2 禁 require 旧桩', !/require\('\.\/restore-www-twins\.cjs'\)/.test(orch) && !/require\('\.\/restore-www-twins\.cjs'\)/.test(ship));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/release-single-source', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
