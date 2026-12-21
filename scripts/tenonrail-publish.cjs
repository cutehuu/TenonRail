#!/usr/bin/env node
'use strict';
/**
 * 发布物同步（tenonrail-publish）—— 改一份，所有发布物自动跟上
 *
 * 由来（2026-12-09，第三次踩同一个坑）：
 *   仓里改了件，发布物各有副本：<MACHINE_ROOT>-bundle、<MACHINE_ROOT>-skill。
 *   每次都是「改完仓 → 想起来才同步」，漏一个就交付半成品：
 *   先是 bundle 落后（21 族/180 册/缺 3 件），然后 skill 又落后（同样）。
 *   本件把「同步」从记性变成一条命令，并挂在机器仓 post-commit 上——提交即补齐。
 *
 * 权威关系（单向，不许倒灌）：
 *   机器仓 <MACHINE_ROOT>  ──→  bundle、skill   （脚本与三份 manifest）
 *   bundle → Skill 的图标及背景资料。安装指南归 Skill 源维护。
 *   正式已装目录由独立签装入口核对并部署，禁止从未签发目录直接覆盖。
 *   --deploy=<签发包绝对路径> --dry-run|--apply 仅处理第四端，目标为 TENONRAIL_SKILL_INSTALLED 或默认已装目录。
 *
 * 用法：
 *   node scripts/tenonrail-publish.cjs            --check（默认）：列出所有差异，不写
 *   node scripts/tenonrail-publish.cjs --sync      补齐差异
 *   node scripts/tenonrail-publish.cjs --sync --quiet   安静模式（给 post-commit 用，只报错）
 *   node scripts/tenonrail-publish.cjs --self-check      自检（临时造源与两产物，验证 check/sync）
 *
 * 退出码：0 一致（或 sync 成功）；1 有差异（--check）；2 用法/环境错。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');

const ROOTS = {
  repo: '<MACHINE_ROOT>',
  bundle: '<MACHINE_ROOT>-bundle',
  skill: process.env.TENONRAIL_SKILL_SOURCE || '<MACHINE_ROOT>-skill',
  installed: process.env.TENONRAIL_SKILL_INSTALLED || path.join(os.homedir(), '.workbuddy', 'skills', 'tenonrail'),
};

// Never recurse into an installation or copy installation data back to a source tree.
function managedFiles() {
  return require('../regression/manifests/tenonrail-skill-baselines.json').managed;
}
function deploy(source,mode,installed=ROOTS.installed) {
  if(!path.isAbsolute(source)||!path.isAbsolute(installed)||!['--apply','--dry-run'].includes(mode))throw Error('指定签发包和安装目录绝对路径，并指定 --dry-run 或 --apply');
  const cli=path.join(__dirname,'tenonrail-package.cjs');
  const r=require('node:child_process').spawnSync(process.execPath,[cli,'skill-deploy',ROOTS.skill,source,installed,mode],
    {windowsHide:true,encoding:'utf8'});
  if(r.error||r.status!==0)throw Error(r.error?.message||r.stderr||'签装未通过');
  return JSON.parse(r.stdout);
}

/** 仓 → 各产物：脚本与 manifest 一视同仁。 */
const REPO_FILES = [
  'regression/manifests/arch-parts.json',
  'regression/manifests/console-intents.json',
  'regression/manifests/tenonrail-tools.json',
  'scripts/tenonrail-lock-boot.cjs',
  /* 2026-12-09：薄壳 tenonrail-lock-boot.cjs 依赖 ./lib/tenonrail-writer.cjs；
     此前它不在同步清单里 ⇒ 源包与已装端都缺这个依赖 ⇒ boot/self-check 红。补进清单从产生端根治。 */
  'scripts/lib/tenonrail-writer.cjs',
  'scripts/tenonrail-takeover.cjs',
  'scripts/tenonrail-project-edit.cjs',
  'scripts/tenonrail-text.cjs',
  'scripts/tenonrail-wiring.cjs',
  'scripts/tenonrail-publish.cjs',
  'scripts/tenonrail-package.cjs',
];

/** 产物 → 产物：bundle 是二级源。 */
const BUNDLE_TO_SKILL = [
  'docs/DETAIL.md',
  'icon.svg',
];

function sha256(p) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); } catch (e) { return null; }
}

function resolve(spec, roots) {
  const i = spec.indexOf(':');
  const ns = spec.slice(0, i);
  const rel = spec.slice(i + 1);
  const base = roots[ns];
  if (!base) throw new Error('未知命名空间：' + ns);
  return path.join(base, rel.split('/').join(path.sep));
}

/** 最新版本 tgz（bundle 里）。 */
function latestTgz(roots) {
  const dir = roots.bundle;
  if (!fs.existsSync(dir)) return null;
  const list = fs.readdirSync(dir).filter(function (f) { return /^tenonrail-dsh-plugin-\d+\.\d+\.\d+\.tgz$/.test(f); });
  if (!list.length) return null;
  list.sort(function (a, b) {
    const va = a.match(/(\d+)\.(\d+)\.(\d+)\.tgz/).slice(1).map(Number);
    const vb = b.match(/(\d+)\.(\d+)\.(\d+)\.tgz/).slice(1).map(Number);
    for (let i = 0; i < 3; i++) if (va[i] !== vb[i]) return vb[i] - va[i];
    return 0;
  });
  return list[0];
}

/**
 * 计算所有差异。
 * @returns {{diffs:Array, warnings:Array, roots:object}}
 */
function plan(roots) {
  const r = Object.assign({}, ROOTS, roots || {});
  const diffs = [];
  const warnings = [];

  /* 1) 仓 → bundle / skill */
  for (const rel of REPO_FILES) {
    const src = path.join(r.repo, rel.split('/').join(path.sep));
    if (!fs.existsSync(src)) { warnings.push('源缺件：repo:' + rel); continue; }
    const h = sha256(src);
    for (const ns of ['bundle', 'skill']) {
      const dst = path.join(r[ns], 'machines', rel.split('/').join(path.sep));
      const hd = sha256(dst);
      if (hd === null) diffs.push({ kind: 'missing', from: 'repo:' + rel, to: ns + ':machines/' + rel });
      else if (hd !== h) diffs.push({ kind: 'stale', from: 'repo:' + rel, to: ns + ':machines/' + rel });
    }
  }

  /* 2) bundle → skill */
  for (const rel of BUNDLE_TO_SKILL) {
    const src = path.join(r.bundle, rel.split('/').join(path.sep));
    if (!fs.existsSync(src)) { warnings.push('源缺件：bundle:' + rel); continue; }
    const dst = path.join(r.skill, rel.split('/').join(path.sep));
    const h = sha256(src);
    const hd = sha256(dst);
    if (hd === null) diffs.push({ kind: 'missing', from: 'bundle:' + rel, to: 'skill:' + rel });
    else if (hd !== h) diffs.push({ kind: 'stale', from: 'bundle:' + rel, to: 'skill:' + rel });
  }

  /* 3) bundle → skill 的 dsh-legacy 最新 tgz */
  const tgz = latestTgz(r);
  if (tgz) {
    const src = path.join(r.bundle, tgz);
    const dstDir = path.join(r.skill, 'dsh-legacy');
    const dst = path.join(dstDir, tgz);
    const h = sha256(src);
    const hd = sha256(dst);
    if (hd === null) diffs.push({ kind: 'missing', from: 'bundle:' + tgz, to: 'skill:dsh-legacy/' + tgz });
    else if (hd !== h) diffs.push({ kind: 'stale', from: 'bundle:' + tgz, to: 'skill:dsh-legacy/' + tgz });
    /* 旧的 tgz 应该清掉 */
    if (fs.existsSync(dstDir)) {
      const olds = fs.readdirSync(dstDir).filter(function (f) { return f.endsWith('.tgz') && f !== tgz; });
      olds.forEach(function (f) { diffs.push({ kind: 'obsolete', from: '(none)', to: 'skill:dsh-legacy/' + f }); });
    }
  }

  /* 4) SKILL.md 的「N 族」是否等于 manifest 实数 */
  const manifest = path.join(r.repo, 'regression', 'manifests', 'console-intents.json');
  const skillMd = path.join(r.skill, 'SKILL.md');
  if (fs.existsSync(manifest) && fs.existsSync(skillMd)) {
    let n = -1;
    try { n = (JSON.parse(fs.readFileSync(manifest, 'utf8')).intents || []).length; } catch (e) { n = -1; }
    const md = fs.readFileSync(skillMd, 'utf8');
    const found = (md.match(/(\d+) 族/g) || []).map(function (s) { return parseInt(s, 10); });
    const bad = found.filter(function (x) { return x !== n; });
    if (bad.length) warnings.push('SKILL.md 族数与 manifest 不符：写 ' + bad.join('/') + '，实际 ' + n + '（--sync 会改）');
  }

  const installedDiffs=[];
  if (fs.existsSync(r.installed) && fs.existsSync(r.skill)) {
    for(const rel of managedFiles()) {
      const src=path.join(r.skill,rel),dst=path.join(r.installed,rel);
      if(!fs.existsSync(src))continue;
      const to={from:'skill:'+rel,to:'installed:'+rel};
      if(!fs.existsSync(dst))installedDiffs.push({kind:'missing',...to});
      else if(sha256(src)!==sha256(dst))installedDiffs.push({kind:'stale',...to});
    }
  }
  if(installedDiffs.length)warnings.push('已装端有 '+installedDiffs.length+' 件差异。请核对签发包后单独执行 --deploy');
  return { installedDiffs, diffs: diffs, warnings: warnings, roots: r };
}

/** 执行同步。 */
function apply(roots) {
  if(!fs.existsSync(path.join(__dirname,'tenonrail-package.cjs')))throw Error('请从可信的完整机器运行发布同步');
  const p = plan(roots);
  const r = p.roots;
  let done = 0;
  for (const d of p.diffs) {
    if (d.kind === 'obsolete') {
      const abs = resolve(d.to, r);
      /* 发布物里的脚本常是 444 只读，rmSync 的 force 不会清属性 */
      try { fs.chmodSync(abs, 0o666); } catch (e) { /* 不存在就算了 */ }
      fs.rmSync(abs, { force: true });
      done++;
      continue;
    }
    const src = resolve(d.from, r);
    const dst = resolve(d.to, r);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    /* copyFileSync 不处理只读目标（Copy-Item -Force 会，node 不会）⇒ 先清属性再写，
       否则报 EPERM。这是 2026-12-09 实测踩到的。 */
    try { fs.chmodSync(dst, 0o666); } catch (e) { /* 目标还不存在时正常 */ }
    fs.copyFileSync(src, dst);
    done++;
  }
  /* SKILL.md 族数校正 */
  const manifest = path.join(r.repo, 'regression', 'manifests', 'console-intents.json');
  const skillMd = path.join(r.skill, 'SKILL.md');
  if (fs.existsSync(manifest) && fs.existsSync(skillMd)) {
    let n = -1;
    try { n = (JSON.parse(fs.readFileSync(manifest, 'utf8')).intents || []).length; } catch (e) { n = -1; }
    if (n > 0) {
      const md = fs.readFileSync(skillMd, 'utf8');
      const md2 = md.replace(/\d+ 族/g, n + ' 族');
      if (md2 !== md) { fs.writeFileSync(skillMd, md2, 'utf8'); done++; }
    }
  }
  const readback=plan(r);
  if(readback.diffs.length)throw Error('同步后回读仍有差异');
  return {applied:done,diffs:p.diffs,installedDiffs:readback.installedDiffs,warnings:readback.warnings};
}

/* ---------------- 自检 ---------------- */

function selfCheck() {
  const checks = [];
  const ck = function (n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading == null ? '' : reading).slice(0, 80) }); };
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-publish-'));
  try {
    const repo = path.join(tmp, 'repo');
    const bundle = path.join(tmp, 'bundle');
    const skill = path.join(tmp, 'skill');
    const installed = path.join(tmp, 'installed');
    for (const d of [repo, bundle, skill, installed]) fs.mkdirSync(d, { recursive: true });
    fs.mkdirSync(path.join(repo, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'regression', 'manifests'), { recursive: true });
    fs.mkdirSync(path.join(bundle, 'docs'), { recursive: true });
    for (const ns of [bundle, skill]) {
      fs.mkdirSync(path.join(ns, 'machines', 'scripts'), { recursive: true });
      fs.mkdirSync(path.join(ns, 'machines', 'regression', 'manifests'), { recursive: true });
    }
    const roots = { repo: repo, bundle: bundle, skill: skill, installed: installed };

    /* 源文件 */
    fs.writeFileSync(path.join(repo, 'scripts', 'tenonrail-lock-boot.cjs'), 'v2', 'utf8');
    fs.writeFileSync(path.join(repo, 'regression', 'manifests', 'arch-parts.json'), JSON.stringify({ parts: [{ id: 'a' }] }), 'utf8');
    fs.writeFileSync(path.join(repo, 'regression', 'manifests', 'console-intents.json'), JSON.stringify({ intents: [{ id: 'x' }, { id: 'y' }] }), 'utf8');
    fs.writeFileSync(path.join(repo, 'regression', 'manifests', 'tenonrail-tools.json'), JSON.stringify({ tools: [] }), 'utf8');
    for (const f of ['tenonrail-takeover.cjs', 'tenonrail-project-edit.cjs', 'tenonrail-text.cjs', 'tenonrail-wiring.cjs']) {
      fs.writeFileSync(path.join(repo, 'scripts', f), 'v2-' + f, 'utf8');
    }
    /* 薄壳机器件的依赖：必须在同步清单里，否则 boot/self-check 红 */
    fs.mkdirSync(path.join(repo, 'scripts', 'lib'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'scripts', 'lib', 'tenonrail-writer.cjs'), 'writer-v2', 'utf8');
    /* skill 包内也要有 wiring 的初始副本（REPO_FILES 则只有上列会被 publish 同步到 machines/）。
       夹具必须复现真实 skill 里有 wiring 的形态，否则第四端 stale 断言无从谈起。 */
    fs.writeFileSync(path.join(skill, 'machines', 'scripts', 'tenonrail-wiring.cjs'), 'v2-tenonrail-wiring.cjs', 'utf8');
    fs.writeFileSync(path.join(bundle, 'docs', 'DETAIL.md'), 'detail', 'utf8');
    fs.writeFileSync(path.join(bundle, 'docs', 'INSTALL.md'), 'install', 'utf8');
    fs.writeFileSync(path.join(bundle, 'icon.svg'), '<svg/>', 'utf8');
    fs.writeFileSync(path.join(bundle, 'tenonrail-dsh-plugin-9.9.9.tgz'), 'tgz', 'utf8');
    fs.writeFileSync(path.join(skill, 'SKILL.md'), '完整 21 族机器', 'utf8');
    fs.mkdirSync(path.join(skill, 'dsh-legacy'), { recursive: true });
    fs.writeFileSync(path.join(skill, 'dsh-legacy', 'tenonrail-dsh-plugin-0.0.1.tgz'), 'old', 'utf8');
    /* 已装目录：先放一份用户数据，sync 后必须原样保住 */
    fs.mkdirSync(path.join(installed, 'config', 'projects'), { recursive: true });
    fs.writeFileSync(path.join(installed, 'config', 'projects', 'registry.json'), '用户接管数据-不可覆盖', 'utf8');
    fs.writeFileSync(path.join(installed, '_user_meta.json'), '安装元数据-不可覆盖', 'utf8');

    /* 一开始：产物全缺/全旧 */
    const p1 = plan(roots);
    ck('能检出全部缺失', p1.diffs.length >= 10, p1.diffs.length + ' 条');

    const a = apply(roots);
    ck('sync 后有补写', a.applied > 0, a.applied + ' 处');
    const p2 = plan(roots);
    ck('sync 后再 check 为 0 差异', p2.diffs.length === 0, p2.diffs.length + ' 条');

    /* 内容真的一致 */
    const hRepo = sha256(path.join(repo, 'scripts', 'tenonrail-lock-boot.cjs'));
    const hBundle = sha256(path.join(bundle, 'machines', 'scripts', 'tenonrail-lock-boot.cjs'));
    const hSkill = sha256(path.join(skill, 'machines', 'scripts', 'tenonrail-lock-boot.cjs'));
    ck('仓→bundle→skill 同哈希', hRepo === hBundle && hBundle === hSkill);
    ck('tenonrail-writer 依赖同步到 machines/scripts/lib', fs.existsSync(path.join(skill, 'machines', 'scripts', 'lib', 'tenonrail-writer.cjs')));

    /* SKILL.md 族数被校正 */
    ck('SKILL.md 族数校正为 2', fs.readFileSync(path.join(skill, 'SKILL.md'), 'utf8').indexOf('2 族') >= 0, fs.readFileSync(path.join(skill, 'SKILL.md'), 'utf8'));

    /* 旧 tgz 被清 */
    ck('旧 tgz 被清', !fs.existsSync(path.join(skill, 'dsh-legacy', 'tenonrail-dsh-plugin-0.0.1.tgz')));

    /* 再改仓一件 → check 能检出 stale */
    fs.writeFileSync(path.join(repo, 'scripts', 'tenonrail-text.cjs'), 'v3', 'utf8');
    const p3 = plan(roots);
    ck('改源一件即检出 stale×2', p3.diffs.filter(function (d) { return d.kind === 'stale'; }).length === 2, p3.diffs.length + ' 条');

    /* 幂等：sync 两次后仍 0 差异 */
    apply(roots); apply(roots);
    ck('sync 幂等', plan(roots).diffs.length === 0);

    ck('已装程序有差异时提示单独验签，禁止自动覆盖',p2.installedDiffs.length>0&&!fs.existsSync(path.join(installed,'SKILL.md')));
    ck('已装目录用户数据未被覆盖', fs.readFileSync(path.join(installed, 'config', 'projects', 'registry.json'), 'utf8') === '用户接管数据-不可覆盖'
      && fs.readFileSync(path.join(installed, '_user_meta.json'), 'utf8') === '安装元数据-不可覆盖');
    fs.mkdirSync(path.join(installed,'machines/scripts'),{recursive:true});
    const local=path.join(installed,'machines/scripts/tenonrail-wiring.cjs');
    fs.writeFileSync(local,'custom');
    fs.writeFileSync(path.join(repo,'scripts/tenonrail-wiring.cjs'),'v4-repo');
    const changed=apply(roots);
    ck('只报告已装定制差异',changed.installedDiffs.some(d=>d.to==='installed:machines/scripts/tenonrail-wiring.cjs'&&d.kind==='stale')
      &&fs.readFileSync(local,'utf8')==='custom');
    ck('仓和 Skill 源同步',fs.readFileSync(path.join(skill,'machines/scripts/tenonrail-wiring.cjs'),'utf8')==='v4-repo');
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 夹具不构成判据 */ }
  }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

/* ---------------- CLI ---------------- */

function main(argv) {
  if(!['tenonrail-package.cjs','../regression/manifests/tenonrail-skill-baselines.json'].every(f=>fs.existsSync(path.join(__dirname,f))))
    throw Error('Skill 内的同步脚本仅供查阅。请从可信的完整机器执行同步与部署。');
  if(argv.some(a=>a.startsWith('--deploy='))){
    if(argv.length!==2 || !argv[0].startsWith('--deploy='))throw Error('用法 --deploy=<签发包绝对路径> --dry-run|--apply');
    console.log(JSON.stringify(deploy(argv[0].slice(9),argv[1])));
    return 0;
  }
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
    console.log('[发布物同步] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    return r.ok ? 0 : 1;
  }
  const sync = argv.indexOf('--sync') >= 0;
  const quiet = argv.indexOf('--quiet') >= 0;

  if (sync) {
    const a = apply();
    if (!quiet) {
      console.log('[发布物同步] 已补 ' + a.applied + ' 处');
      a.diffs.forEach(function (d) { console.log('  ' + d.kind + '  ' + d.to + '  ← ' + d.from); });
    }
    a.warnings.forEach(function (w) { console.error('[发布物同步] 警告：' + w); });
    return 0;
  }

  const p = plan();
  if (!quiet) {
    console.log('[发布物同步] 源差异 ' + p.diffs.length + ' 条，已装端差异 '+p.installedDiffs.length+' 条');
    p.installedDiffs.forEach(d=>console.log('  '+d.kind+'  '+d.to+'  ← '+d.from));
    p.diffs.forEach(function (d) { console.log('  ' + d.kind + '  ' + d.to + '  ← ' + d.from); });
    p.warnings.forEach(function (w) { console.log('  ⚠ ' + w); });
  }
  return p.diffs.length || p.installedDiffs.length ? 1 : 0;
}

module.exports = { deploy, plan: plan, apply: apply, selfCheck: selfCheck, REPO_FILES: REPO_FILES, BUNDLE_TO_SKILL: BUNDLE_TO_SKILL };

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch(e) { console.error('[发布物同步] '+e.message);process.exitCode=2; }
}
