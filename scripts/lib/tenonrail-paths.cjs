#!/usr/bin/env node
/* 路径真相源（P2-11 验收②）。
 *
 * 为什么要有它：分家前后机器代码一行都不该改，只改配置。
 *   项目侧真相源＝已有的 config/projects/registry.json（每个项目的 projectHome）
 *   机器侧真相源＝config/archon-paths.json（archonHome/memoryHome/ledgerHome/suiteHome/productDirs）
 *
 * 取用一律走本件，不要在脚本里写死 固定的本机路径 或产品目录名。
 *
 *   node scripts/lib/tenonrail-paths.cjs --json       打印全部解析结果
 *   node scripts/lib/tenonrail-paths.cjs --self-check 自证
 *
 * 覆盖（供隔离测试与搬迁过渡）：TENONRAIL_ARCHON_HOME / TENONRAIL_PROJECT_HOME / TENONRAIL_PROJECT
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const config = require('./tenonrail-project-config.cjs');
const ARCHON_CFG_REL = 'config/archon-paths.json';
const STANDARD_PRODUCT_DIRECTORIES = new Set(['content', 'api', 'includes', 'mobile', 'pay', 'download',
  'share', 'legal', 'assets', 'app', 'tools', 'images', 'dist', 'player-shell', 'skins', 'splash',
  'products', 'sync', 'uploads', 'vendor', 'contracts']);
const MACHINE_DIRECTORIES = new Set(['docs', 'scripts', 'regression', 'config', 'adapters']);

function productNames(name) {
  const selected = currentProject(name);
  const configured = selected?.productDirs;
  const machineDefaults = archonConfig().productDirs;
  return [...new Set([...STANDARD_PRODUCT_DIRECTORIES,
    ...(Array.isArray(machineDefaults) ? machineDefaults : []),
    ...(Array.isArray(configured) ? configured : [])])]
    .filter(dir => typeof dir === 'string' && /^[\w-]+$/.test(dir) && !MACHINE_DIRECTORIES.has(dir.toLowerCase()));
}

/* 机器侧默认值：分家前 archonHome 就是本仓。 */
const ARCHON_DEFAULTS = {
  schema: 'tenonrail-archon-paths.v1',
  archonHome: '.',
  archonMemoryHome: 'docs/_机器记忆',
  archonLedgerHome: 'docs/_机器账本',
  projectLedgerHome: 'docs/plan-exec',
  projectDraftHome: 'docs/wip',
  suiteHome: 'regression',
  productDirs: ['content', 'includes', 'api', 'assets', 'app'],
};

function readJson(rel) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch (e) { return null; }
}

function archonConfig() {
  const cfg = readJson(ARCHON_CFG_REL);
  if (!cfg || typeof cfg !== 'object') return Object.assign({}, ARCHON_DEFAULTS);
  return Object.assign({}, ARCHON_DEFAULTS, cfg, {
    archonMemoryHome: cfg.archonMemoryHome || cfg.memoryHome || ARCHON_DEFAULTS.archonMemoryHome,
    archonLedgerHome: cfg.archonLedgerHome || cfg.ledgerHome || ARCHON_DEFAULTS.archonLedgerHome,
  });
}

function registry() { return config.registry(); }

function currentProject(name) {
  try { return config.project(name); } catch (_) { return null; }
}

function archonHome() {
  const raw = process.env.TENONRAIL_ARCHON_HOME || archonConfig().archonHome || '.';
  return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(ROOT, raw);
}

function projectHome(name) {
  const override = process.env.TENONRAIL_PROJECT_HOME;
  const selected = currentProject(name);
  if (!selected) {
    /* 2026-12-20 修：显式 TENONRAIL_PROJECT_HOME 指向临时隔离根（发版快照夹具、搬迁过渡）是合法用法。
       原来只要 registry 目录存在就无条件 return null，把 override 全拒了——
       单一接管项目 + 夹具临时根时 currentProject() 解析失败 ⇒ projectHome() 空 ⇒ 快照发版链断。
       这里对 override 做与下面 selected 分支同样的 owners 检查（拒绝误指另一个已接管项目及其子目录），
       合法就返回 override；点名 name / TENONRAIL_PROJECT 仍按原样拒绝。 */
    if (override && !name && !process.env.TENONRAIL_PROJECT) {
      if (!path.isAbsolute(override)) return null;
      const real = f => { try { return fs.realpathSync.native(f); } catch { return path.resolve(f); } };
      const target = real(override);
      const owners = registry().projects.filter(p => p && p.takenOver === true && p.projectHome && path.isAbsolute(p.projectHome))
        .map(p => ({ project: p.project, home: real(p.projectHome) }))
        .filter(p => { const rel = path.relative(p.home, target); return !rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)); })
        .sort((a, b) => b.home.length - a.home.length);
      const def = registry().defaultProject;
      if (owners.length && owners[0].project !== def) return null;
      return path.normalize(override);
    }
    if (name || process.env.TENONRAIL_PROJECT || process.env.TENONRAIL_PROJECTS_FILE
        || fs.existsSync(path.dirname(config.registryFile())) || fs.existsSync(path.join(ROOT, ARCHON_CFG_REL))) return null;
    return override ? path.normalize(override) : ROOT;
  }
  if (override && (!name || currentProject()?.project === selected.project)) {
    if (!path.isAbsolute(override)) return null;
    // 允许当前项目切到独立工作区，拒绝误指另一个已接管项目或其子目录。
    const real=file=>{try{return fs.realpathSync.native(file);}catch{return path.resolve(file);}};
    const target=real(override);
    const owners=registry().projects.filter(p=>p?.takenOver===true && p.projectHome && path.isAbsolute(p.projectHome))
      .map(p=>({project:p.project,home:real(p.projectHome)}))
      .filter(p=>{const rel=path.relative(p.home,target);
        return !rel || !path.isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+path.sep);})
      .sort((a,b)=>b.home.length-a.home.length);
    if (owners.length && (owners[0].project!==selected.project ||
        owners.length>1 && !path.relative(owners[0].home,owners[1].home))) return null;
    return path.normalize(override);
  }
  return selected.projectHome ? path.normalize(selected.projectHome) : null;
}

// 相对文件名不能决定项目归属。Skill 和中控用本次选中的项目解析产品锚。
function homeForPath() { return projectHome(); }

function under(base, rel) { return path.resolve(base, rel); }
function scopedHome(base,rel) {
  if (!base) return null;
  if (!rel || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) throw Error('配置路径必须在所属仓内');
  return under(base,rel);
}
function memoryHome() { return scopedHome(archonHome(), archonConfig().archonMemoryHome); }
function ledgerHome() { return scopedHome(archonHome(), archonConfig().archonLedgerHome); }
function projectLedgerHome(name) { return scopedHome(projectHome(name),archonConfig().projectLedgerHome); }
function projectDraftHome(name) { return scopedHome(projectHome(name),archonConfig().projectDraftHome); }
function suiteHome() { return under(archonHome(), archonConfig().suiteHome); }

/** 产品目录（项目侧）。名字必须在 productDirs 白名单里，拼接前拒绝越界。 */
function productDir(name, projectName) {
  if (!productNames(projectName).includes(String(name))) return null;
  const base = projectHome(projectName);
  return base ? path.resolve(base, name) : null;
}

function all(projectName) {
  return {
    archonHome: archonHome(),
    projectHome: projectHome(projectName),
    projectLedgerHome: projectLedgerHome(projectName),
    projectDraftHome: projectDraftHome(projectName),
    memoryHome: memoryHome(),
    ledgerHome: ledgerHome(),
    suiteHome: suiteHome(),
    productDirs: productNames(projectName).map(function (d) {
      return { name: d, abs: productDir(d, projectName) };
    }),
    project: (currentProject(projectName) || {}).project || '',
  };
}

function selfCheck() {
  const t = [];
  const ck = function (n, ok) { t.push({ name: n, ok: !!ok }); };
  const savedEnv = {
    a: process.env.TENONRAIL_ARCHON_HOME, p: process.env.TENONRAIL_PROJECT_HOME, j: process.env.TENONRAIL_PROJECT,
  };
  try {
    const r = all();
    ck('archonHome 是绝对路径且存在', path.isAbsolute(r.archonHome) && fs.existsSync(r.archonHome));
    ck('projectHome 是绝对路径且存在', !!r.projectHome && path.isAbsolute(r.projectHome) && fs.existsSync(r.projectHome));
    ck('project 认得当前接管项目', typeof r.project === 'string' && r.project.length > 0);
    ck('memoryHome/ledgerHome/suiteHome 都在 archonHome 之下',
      [r.memoryHome, r.ledgerHome, r.suiteHome].every(function (p) { return p.indexOf(r.archonHome) === 0; }));
    ck('产品账和项目稿目录不借机器仓', !!r.projectHome && r.projectLedgerHome===path.resolve(r.projectHome,archonConfig().projectLedgerHome)
      && r.projectDraftHome===path.resolve(r.projectHome,archonConfig().projectDraftHome)
      && projectLedgerHome('__不存在的项目__')===null);
    ck('productDir 白名单外一律拒绝', productDir('../../etc') === null && productDir('nope') === null && productDir('scripts') === null);
    ck('产品行为表不会随落刀混入机器仓，机器手册和运行账保持原归属',
      isProductPath(BEHAVIOR_TABLE) && !isProductPath('docs/鲁班锁-发版机技术手册-2026-11-18.md')
      && !isProductPath('docs/_机器账本/册/console-dispatch.jsonl') && !isProductDocument('docs/历史方案/鲁班锁-行为表.md')
      && !path.relative(absOf(BEHAVIOR_TABLE),path.join(projectHome(),BEHAVIOR_TABLE)));
    ck('产品归属与产品目录查询同口径', productNames().every(name => isProductPath(name) && productDir(name)));
    ck('productDir 白名单内可解析', (r.productDirs || []).every(function (d) {
      return d.abs === null || d.abs.indexOf(r.projectHome) === 0;
    }));
    /* 环境覆盖：换 projectHome 不改一行代码 */
    process.env.TENONRAIL_PROJECT_HOME = path.join(ROOT, 'docs');
    ck('TENONRAIL_PROJECT_HOME 覆盖生效', projectHome() === path.normalize(path.join(ROOT, 'docs')));
    ck('指定项目根优先于登记仓的同名产品件',
      homeForPath('content/player-shell/player.js') === projectHome()
      && absOf('content/player-shell/player.js') === path.join(projectHome(), 'content/player-shell/player.js'));
    process.env.TENONRAIL_PROJECT_HOME = savedEnv.p === undefined ? '' : savedEnv.p;
    if (savedEnv.p === undefined) delete process.env.TENONRAIL_PROJECT_HOME;
    /* 隔离项目：登记里没有的项目应返回 null，而不是回落到本仓 */
    ck('未登记项目返回 null（不静默回落到本仓）', projectHome('__不存在的项目__') === null);
    const savedHome = process.env.TENONRAIL_PROJECT_HOME;
    delete process.env.TENONRAIL_PROJECT_HOME;
    process.env.TENONRAIL_PROJECT = '__不存在的项目__';
    ck('显式未知项目拒绝借用已登记产品件', homeForPath('content/player-shell/player.js') === null);
    if (savedEnv.j === undefined) delete process.env.TENONRAIL_PROJECT; else process.env.TENONRAIL_PROJECT = savedEnv.j;
    if (savedHome !== undefined) process.env.TENONRAIL_PROJECT_HOME = savedHome;
    /* D2 补欠账：按区解析必须有区分力——产品件落 projectHome，机器件落 archonHome。 */
    ck('absOf 按区解析（产品→项目仓，机器→本体仓）', (function () {
      const pr = projectHome();
      if (!pr) return false;
      const a = absOf('content/index.html');
      const b = absOf('scripts/tenonrail-console.cjs');
      return !!a && a.indexOf(pr) === 0 && !!b && b.indexOf(archonHome()) === 0 && a !== b;
    })());
  } finally {
    if (savedEnv.a === undefined) delete process.env.TENONRAIL_ARCHON_HOME; else process.env.TENONRAIL_ARCHON_HOME = savedEnv.a;
    if (savedEnv.p === undefined) delete process.env.TENONRAIL_PROJECT_HOME; else process.env.TENONRAIL_PROJECT_HOME = savedEnv.p;
    if (savedEnv.j === undefined) delete process.env.TENONRAIL_PROJECT; else process.env.TENONRAIL_PROJECT = savedEnv.j;
  }
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

/* 2026-12-08（D2 补欠账）：按区解析绝对路径。
   分家后机器件在 archonHome、产品件在 projectHome；任何 readFileSync 都不能一律用 ROOT，
   否则写稿机/落刀机读不到产品源文件（实测：mobile/android/…/SdyVideoPlugin.java 在机器仓不存在）。 */
// 归属只决定去哪一仓读写，不扩大可部署文件清单。
const BEHAVIOR_TABLE = 'docs/鲁班锁-行为表.md';
function isProductDocument(rel) {
  return String(rel || '').replace(/\\/g,'/').toLowerCase() === BEHAVIOR_TABLE;
}
function behaviorTablePath(root = ROOT) {
  const frozen = [process.env.TENONRAIL_SHIP_READ_ROOT,process.env.TENONRAIL_CLEAN_VERIFY_ROOT]
    .some(dir => dir && !path.relative(dir,root));
  if (frozen || path.relative(ROOT,root)) return path.join(root,BEHAVIOR_TABLE);
  const home = projectHome();
  if (!home) throw Error('行为表缺登记产品根');
  return path.join(home,BEHAVIOR_TABLE);
}
function isProductPath(rel) {
  if (isProductDocument(rel)) return true;
  const parts = String(rel || '').replace(/\\/g, '/').split('/');
  const first = parts[0];
  if (STANDARD_PRODUCT_DIRECTORIES.has(first)) return true;
  if (parts.length === 1 && /\.(php|java|css)$/i.test(first)) return true;
  return /^[\w-]+$/.test(first) && !MACHINE_DIRECTORIES.has(first.toLowerCase()) && productNames().includes(first);
}

function absOf(rel) {
  const clean = String(rel || '').replace(/\\/g, '/');
  if (!clean || /^[\/]|:/.test(clean) || clean.split('/').some(part => !part || part === '.' || part === '..')) return null;
  const base = isProductPath(clean) ? projectHome() : archonHome();
  return base ? under(base, clean) : null;
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--json') >= 0) { console.log(JSON.stringify(all(), null, 2)); process.exit(0); }
  const r = all();
  console.log('archonHome  = ' + r.archonHome);
  console.log('projectHome = ' + (r.projectHome || '(未登记)') + (r.project ? '  [' + r.project + ']' : ''));
  console.log('memoryHome  = ' + r.memoryHome);
  console.log('ledgerHome  = ' + r.ledgerHome);
  console.log('suiteHome   = ' + r.suiteHome);
  (r.productDirs || []).forEach(function (d) { console.log('product ' + d.name.padEnd(10) + '= ' + (d.abs || '(未解析)')); });
}

module.exports = {
  ROOT: ROOT,
  ARCHON_DEFAULTS: ARCHON_DEFAULTS,
  archonConfig: archonConfig,
  isProductPath: isProductPath,
  isProductDocument, behaviorTablePath,
  absOf: absOf,
  registry: registry,
  currentProject: currentProject,
  archonHome: archonHome,
  projectHome: projectHome,
  homeForPath: homeForPath,
  projectLedgerHome,projectDraftHome,
  memoryHome: memoryHome,
  ledgerHome: ledgerHome,
  suiteHome: suiteHome,
  productDir: productDir,
  all: all,
  selfCheck: selfCheck,
};
