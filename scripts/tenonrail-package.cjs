#!/usr/bin/env node
'use strict';
/**
 * 机器打包（tenonrail-package）—— 把仓打成可分发的「机器包」
 *
 * 2026-12-09 主人令：打一个机器包，机器账本留在本地。
 * 意思很明确：包要能装、能跑、能接管；但 47 MB 的运行账、发版日志、对话账不带——
 * 那些是「跑过的记录」，不是「机器本身」。别人装了也不该继承我们的账。
 *
 * 带：scripts/（全部）. regression/（全部）config/ adapters/ .tenonrail/ docs 里的人写文档
 * 不带：docs/_机器账本（47 MB 账本）、docs/plan-exec（12 MB 发版日志与耗时记录）、
 *       docs/_机器记忆（本地记忆）、releases/ dist/ .git/ node_modules/
 *
 * 用法：
 *   node scripts/tenonrail-package.cjs --dry-run        只列清单与体量
 *   node scripts/tenonrail-package.cjs                  只显示用法
 *   node scripts/tenonrail-package.cjs --out=<目录>      指定输出
 *   node scripts/tenonrail-package.cjs --out=<新目录> --tar 另外打一个 .tgz
 *   node scripts/tenonrail-package.cjs --self-check     自检
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SRC = path.resolve(__dirname,'..');

/** 整目录带走。 */
const INCLUDE_DIRS = ['scripts', 'regression', 'config', 'adapters', '.tenonrail'];

/** 整目录不带（账本与记录，留本地）。 */
const EXCLUDE_DIRS = [
  'docs/_机器账本',
  'docs/plan-exec',
  'docs/_机器记忆',
  'releases',
  'dist',
  '.git',
  'node_modules',
];

/** 只带 .md 的目录（人写的文档）。 */
const MD_ONLY_DIRS = ['docs'];

function norm(p) { return p.replace(/\\/g, '/'); }

function excluded(rel) {
  const r = norm(rel);
  return EXCLUDE_DIRS.some(function (d) { return r === d || r.indexOf(d + '/') === 0; });
}

function verifiedIssuer(file) {
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!stat || !stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1 ||
     require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex')!=='08815d7bffcbfe1dbba1ca2107eed8a00af03c2fc2d2949842c52786e9c5391f')
    throw Error('Skill 安装器必须配套已核准的发行公钥，请从原发行渠道核对');
}

/** 收集要带的文件（相对路径）。 */
function collect(srcRoot, opts) {
  const o = opts || {};
  const out = [];
  const seen = new Set();

  function addFile(abs, rel) {
    if (excluded(rel)) return;
    if (o.mdOnlyDocs && norm(rel).indexOf('docs/') === 0 && !abs.endsWith('.md')) return;
    if (seen.has(rel)) return;
    seen.add(rel);
    let st;
    try { st = fs.statSync(abs); } catch (e) { return; }
    out.push({ rel: norm(rel), abs: abs, bytes: st.size });
  }

  if (fs.existsSync(path.join(srcRoot,'scripts/lib/tenonrail-skill-deploy.cjs'))) {
    const issuer=path.join(srcRoot,'issuer-public.pem');
    verifiedIssuer(issuer);
    addFile(issuer,'issuer-public.pem');
  }
  for (const d of INCLUDE_DIRS) {
    const abs = path.join(srcRoot, d);
    if (!fs.existsSync(abs)) continue;
    (function walk(cur, relBase) {
      for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
        const p = path.join(cur, e.name);
        const rel = relBase ? relBase + '/' + e.name : e.name;
        if (excluded(rel)) continue;
        if (e.isDirectory()) walk(p, rel);
        else addFile(p, rel);
      }
    })(abs, d);
  }

  /* docs 只收 .md（且排除账本/记录/记忆目录） */
  const docsAbs = path.join(srcRoot, 'docs');
  if (fs.existsSync(docsAbs)) {
    (function walk(cur, relBase) {
      for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
        const p = path.join(cur, e.name);
        const rel = relBase ? relBase + '/' + e.name : e.name;
        if (excluded(rel)) continue;
        if (e.isDirectory()) walk(p, rel);
        else if (p.endsWith('.md')) addFile(p, rel);
      }
    })(docsAbs, 'docs');
  }

  return out;
}

function totalOf(files) {
  return files.reduce(function (n, f) { return n + f.bytes; }, 0);
}

function mb(n) { return (n / 1024 / 1024).toFixed(2) + ' MB'; }

/** 执行打包。 */
function run(srcRoot, outDir) {
  const files = collect(srcRoot);
  const rel=path.relative(srcRoot,outDir);
  if(!rel||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)))throw Error('输出目录必须在机器仓之外');
  if(fs.existsSync(outDir))throw Error('输出目录已存在，须另取新路径');
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of files) {
    const dst = path.join(outDir, f.rel.split('/').join(path.sep));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(f.abs, dst);
    if(f.rel==='issuer-public.pem')verifiedIssuer(dst);
  }
  return { files: files, bytes: totalOf(files), outDir: outDir };
}

/* ---------------- 自检 ---------------- */

function selfCheck() {
  const checks = [];
  const ck = function (n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading == null ? '' : reading).slice(0, 80) }); };
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-pkg-'));
  try {
    const src = path.join(tmp, 'repo');
    /* 造一个迷你仓：脚本、manifest、config、账本、日志 */
    fs.mkdirSync(path.join(src, 'scripts', 'lib'), { recursive: true });
    fs.mkdirSync(path.join(src, 'regression', 'manifests'), { recursive: true });
    fs.mkdirSync(path.join(src, 'config'), { recursive: true });
    fs.mkdirSync(path.join(src, 'docs', '_机器账本'), { recursive: true });
    fs.mkdirSync(path.join(src, 'docs', 'plan-exec'), { recursive: true });
    fs.mkdirSync(path.join(src, 'docs', '_机器记忆'), { recursive: true });
    fs.mkdirSync(path.join(src, 'releases'), { recursive: true });
    fs.writeFileSync(path.join(src, 'scripts', 'a.cjs'), 'x', 'utf8');
    fs.writeFileSync(path.join(src, 'scripts', 'lib', 'b.cjs'), 'y', 'utf8');
    fs.writeFileSync(path.join(src, 'regression', 'manifests', 'arch-parts.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(src, 'config', 'registry.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(src, 'docs', '设计.md'), '# 设计', 'utf8');
    fs.writeFileSync(path.join(src, 'docs', '_机器账本', '账.jsonl'), '{}', 'utf8');
    fs.writeFileSync(path.join(src, 'docs', 'plan-exec', 'log.txt'), 'log', 'utf8');
    fs.writeFileSync(path.join(src, 'docs', '_机器记忆', 'mem.jsonl'), '{}', 'utf8');
    fs.writeFileSync(path.join(src, 'releases', 'x.tgz'), 'tgz', 'utf8');

    const files = collect(src);
    const rels = files.map(function (f) { return f.rel; });
    ck('带上了脚本', rels.indexOf('scripts/a.cjs') >= 0 && rels.indexOf('scripts/lib/b.cjs') >= 0, rels.length + ' 个文件');
    ck('带上了 manifest 与 config', rels.indexOf('regression/manifests/arch-parts.json') >= 0 && rels.indexOf('config/registry.json') >= 0);
    ck('带上了人写的 md', rels.indexOf('docs/设计.md') >= 0);
    ck('不带机器账本', !rels.some(function (r) { return r.indexOf('_机器账本') >= 0; }));
    ck('不带发版记录', !rels.some(function (r) { return r.indexOf('plan-exec') >= 0; }));
    ck('不带机器记忆', !rels.some(function (r) { return r.indexOf('_机器记忆') >= 0; }));
    ck('不带 releases', !rels.some(function (r) { return r.indexOf('releases/') === 0; }));
    ck('docs 只收 md', !rels.some(function (r) { return r.indexOf('docs/') === 0 && !r.endsWith('.md'); }));

    const out = path.join(tmp, 'out');
    const r = run(src, out);
    ck('产出文件数与清单一致', fs.existsSync(path.join(out, 'scripts', 'a.cjs')) && r.files.length === files.length, r.files.length);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 夹具不构成判据 */ }
  }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

/* ---------------- CLI ---------------- */

function main(argv) {
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
    console.log('[机器打包] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    return r.ok ? 0 : 1;
  }
  const outArg = (argv.find(function (a) { return a.indexOf('--out=') === 0; }) || '').slice(6);
  if(!outArg && !argv.includes('--dry-run')){
    console.log('用法：--dry-run 或 --out=<仓外新目录> [--tar]');
    return argv.length?2:0;
  }
  const outDir=outArg?path.resolve(outArg):null;
  const files = collect(SRC);
  const bytes = totalOf(files);

  const byTop = {};
  files.forEach(function (f) {
    const top = f.rel.split('/')[0];
    if (!byTop[top]) byTop[top] = { n: 0, b: 0 };
    byTop[top].n++;
    byTop[top].b += f.bytes;
  });

  console.log('[机器打包] 源=' + SRC);
  console.log('  将带 ' + files.length + ' 个文件，' + mb(bytes));
  Object.keys(byTop).sort(function (a, b) { return byTop[b].b - byTop[a].b; }).forEach(function (k) {
    console.log('    ' + String(byTop[k].n).padStart(5) + ' 个  ' + mb(byTop[k].b).padStart(10) + '  ' + k + '/');
  });
  const dropped = ['docs/_机器账本', 'docs/plan-exec', 'docs/_机器记忆', 'releases', 'dist', '.git', 'node_modules'];
  console.log('  不带：' + dropped.join('、'));

  if (argv.indexOf('--dry-run') >= 0) { console.log('（--dry-run 未落盘）'); return 0; }

  const r = run(SRC, outDir);
  console.log('  已产出：' + outDir + '  ' + r.files.length + ' 个文件，' + mb(r.bytes));

  if (argv.indexOf('--tar') >= 0) {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const tgz = path.join(path.dirname(outDir), path.basename(outDir) + '-' + stamp + '.tgz');
    if(fs.existsSync(tgz))throw Error('同日归档已存在');
    execFileSync('tar', ['-czf', tgz, '-C', path.dirname(outDir), path.basename(outDir)], { windowsHide: true });
    const sz = fs.statSync(tgz).size;
    console.log('  已打 tar：' + tgz + '  ' + mb(sz));
  }
  return 0;
}

module.exports = { collect: collect, run: run, selfCheck: selfCheck, INCLUDE_DIRS: INCLUDE_DIRS, EXCLUDE_DIRS: EXCLUDE_DIRS };
// 签名包输入清单：machine-scope 据此按组包交集判红（脱敏映射自本仓 sourceFiles）。
module.exports.sourceFiles = Object.freeze(["scripts/tenonrail-package.cjs","scripts/lib/tenonrail-skill-deploy.cjs","regression/manifests/tenonrail-skill-baselines.json","scripts/tenonrail-publish.cjs","scripts/tenonrail-package.cjs","scripts/lib/tenonrail-takeover.cjs","scripts/lib/tenonrail-draft.cjs","scripts/lib/tenonrail-readiness.cjs","scripts/lib/tenonrail-deliver-receipt.cjs","scripts/lib/tenonrail-draft-freeze-state.cjs","scripts/lib/tenonrail-project-git.cjs","scripts/lib/tenonrail-ship-frozen-source.cjs","scripts/lib/tenonrail-knife-machine.cjs","scripts/lib/tenonrail-draft-check.cjs","scripts/lib/tenonrail-project-imaging.cjs","scripts/lib/tenonrail-machine-memory.cjs","scripts/lib/tenonrail-live-root.cjs","scripts/lib/tenonrail-project-capture.cjs","scripts/lib/tenonrail-machine-books.cjs"]);

if (require.main === module) process.exitCode = main(process.argv.slice(2));
