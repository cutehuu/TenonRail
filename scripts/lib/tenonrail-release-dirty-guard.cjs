#!/usr/bin/env node
'use strict';
/**
 * 发版前工作树护栏（2026-12-03 主人令追问逼出的机制缺口）
 * 治的病：第2轮发版——判据在**工作树**绿了但没提交，HEAD 还是旧代码；
 *        快照冻结读 HEAD，qa_local 读到旧判据 → 红。我口头记了教训但没焊机制。
 * 正路：发版起链前查"影响快照判据的路径"是否有未提交改动，有就拒发、提示先入库。
 * 排除发版链自己运行时会写的账册（否则每轮都假红）。
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const { PRODUCT_PREFIXES, PRODUCT_EXACT, isProductFile } = require('./tenonrail-product-surface.cjs');

/* 只有这些路径的未提交改动会让工作树判据 ≠ HEAD 判据 */
const MACHINE_PATHS = ['scripts/', 'regression/'];
const GUARD_PATHS = [...MACHINE_PATHS, ...PRODUCT_PREFIXES, ...PRODUCT_EXACT];
/* 发版链/套件运行时自己会写、每轮都变——不算"待入库的修复" */
const RUNTIME_FILES = new Set([
  'regression/manifests/red-lab.jsonl',
  // 挡灯账由发版机刷新，只显示诊断结论，和工作树并发护栏采用同一归属。
  'regression/manifests/ship-block-lights.json',
]);
const EXCLUDE = [
  'regression/manifests/ci-clean-smoke',
  'regression/manifests/ship-rail',
  'regression/manifests/suite-count',
  'regression/manifests/red-repair-capability.json',
  'regression/manifests/red-repair-toolbox.json',
  /* 2026-12-10 主人令（运行时账不该挡住发版自己）：ship-chain-reds / ship-ready-last /
     质量绿凭据都是发版链与质检**每轮会重写**的账。旧排除表漏了它们 ⇒ 每次发版
     刚跑完就发现「影响快照判据的文件有未提交改动」，永远发不出去（实测第 17 次就死在这）。 */
  'regression/manifests/ship-chain-reds.json',
  'regression/manifests/ship-ready-last.json',
  'regression/manifests/quality-green-receipt.json',
  'regression/manifests/quality-fn-inventory.json',
];

function runGit(args, root = ROOT) {
  const r = cp.spawnSync('git',args,{cwd:root,encoding:'utf8',timeout:30000,
    env:require('./tenonrail-project-git.cjs').gitTargetEnv()});
  return { code: r.status == null ? 1 : r.status, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

function ownsReleaseInput(rel) {
  return (MACHINE_PATHS.some(prefix => rel.startsWith(prefix)) || isProductFile(rel))
    && !RUNTIME_FILES.has(rel)
    && !EXCLUDE.some(prefix => rel.startsWith(prefix));
}

/** 纯函数：从 porcelain 行里筛出真待入库改动（不含运行账）。 */
function filterDirty(lines) {
  return String(lines || '').split(/\r?\n/).map(function (l) {
    const m = /^(..)\s+(.+)$/.exec(l);
    if (!m) return null;
    const rel = m[2].replace(/^"|"$/g, '').replace(/\\/g, '/');
    if (!ownsReleaseInput(rel)) return null;
    return { status: m[1].trim(), path: rel };
  }).filter(Boolean);
}

function cleanProductAlias(root, rel) {
  if (!isProductFile(rel) || path.relative(ROOT,root)!=='') return false;
  const product = require('./tenonrail-paths.cjs').projectHome();
  if (!product || path.relative(root,product)==='') return false;
  try {
    const target = fs.realpathSync(path.join(root,rel));
    if (path.relative(target,path.join(fs.realpathSync(product),rel))!=='') return false;
  } catch (_) { return false; }
  const probe = runGit(['ls-files','--error-unmatch','--',rel],product);
  const status = runGit(['status','--porcelain=v1','--untracked-files=no','--',rel],product);
  return probe.code===0 && status.code===0 && !status.out.trim();
}
function check(root = ROOT) {
  // porcelain 的未刷新 stat 可报幻影。分别核对工作树和暂存与 HEAD 的实际差异。
  const base = ['--name-only','-z','HEAD','--',...GUARD_PATHS];
  const work = runGit(['diff',...base],root);
  const staged = runGit(['diff','--cached',...base],root);
  const failure = [work,staged].find(result => result.code !== 0);
  if (failure) return { ok:false, hard:true, why:'Git 内容不可读：' + failure.err.slice(0,120), dirty:[] };
  const stagedPaths = new Set(staged.out.split('\0'));
  const dirty = Array.from(new Set([...work.out.split('\0'),...stagedPaths]))
    .filter(ownsReleaseInput)
    .filter(rel=>stagedPaths.has(rel) || !cleanProductAlias(root,rel))
    .map(path=>({path}));
  return {
    ok: dirty.length === 0,
    hard: false,
    dirty: dirty,
    hint: dirty.length
      ? '发版前先入库：以下影响快照判据的文件有未提交改动 → ' + dirty.slice(0, 5).map(function (d) { return d.path; }).join('、') + (dirty.length > 5 ? ' 等' + dirty.length + ' 件' : '')
      : '快照判据路径工作树干净，可发版',
  };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  const sample = [
    ' M scripts/tenonrail-x.cjs',
    ' M regression/manifests/ci-clean-smoke.json',
    ' M regression/manifests/red-lab.jsonl',
    ' M regression/manifests/red-lab.jsonl.rules',
    ' M regression/manifests/ship-block-lights.json',
    ' M regression/manifests/ship-block-lights.json.rules',
    ' M regression/local/foo.cjs',
    ' M docs/wip/随便.md',
    ' M api/video-cover.php',
    ' M version_tenonrail.php',
    ' M version_tenonrail.php.example',
    ' M download/index.html',
    ' M share/index.php',
    ' M mobile/android/app/build.gradle',
    ' M mobile/android/app/src/main/AndroidManifest.xml',
    ' M mobile/www/index.html',
  ].join('\n');
  const got = filterDirty(sample);
  ck('抓scripts改动', got.some(function (d) { return d.path === 'scripts/tenonrail-x.cjs'; }));
  ck('抓api改动', got.some(function (d) { return d.path === 'api/video-cover.php'; }));
  ck('抓判据改动', got.some(function (d) { return d.path === 'regression/local/foo.cjs'; }));
  ck('排除运行账', !got.some(function (d) { return d.path.indexOf('ci-clean-smoke') >= 0; }));
  ck('仅忽略点名运行账，近名规则文件仍挡发版',
    [...RUNTIME_FILES].every(file =>
      !got.some(item => item.path === file) && got.some(item => item.path === file + '.rules')));
  ck('不管docs草稿', !got.some(function (d) { return d.path.indexOf('docs/') === 0; }));
  ck('实际产品入口与壳源码都进入冻结前检查',
    ['version_tenonrail.php','download/index.html','share/index.php','mobile/android/app/build.gradle',
      'mobile/android/app/src/main/AndroidManifest.xml'].every(path => got.some(item => item.path === path)));
  ck('仅发布根入口精确匹配，站点镜像不当作产品源码',
    !got.some(item => item.path === 'version_tenonrail.php.example' || item.path === 'mobile/www/index.html'));
  return { ok: t.every(function (x) { return x[1]; }), checks: t };
}

function main() {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]); });
    console.log('[发版护栏] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const r = check();
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 3);
}
module.exports = { check: check, filterDirty: filterDirty, selfCheck: selfCheck, GUARD_PATHS: GUARD_PATHS };
if (require.main === module) main();
