'use strict';
// 项目造影机。只从所选项目的登记、README 和登记点名的 Markdown 取事实。
const fs = require('node:fs');
const path = require('node:path');
const memory = require('./tenonrail-machine-memory.cjs');

const fields = ['项目名称', '定位', '功能', '能力', '能力边界', '当前开发阶段', '计划中的开发目标', '当前开发进度', '能力缺口'];
function inspect(project, registry, projects) {
  if (typeof project.projectHome !== 'string' || !path.isAbsolute(project.projectHome) ||
      projects.filter(p => p.project === project.project).length !== 1)
    throw Error('项目须有唯一标识以及绝对根路径');
  const root = fs.realpathSync(project.projectHome);
  const owners = projects.filter(p => {
    try { return path.relative(root, fs.realpathSync(p.projectHome)) === ''; } catch { return false; }
  });
  if (owners.length !== 1 || owners[0].project !== project.project) throw Error('项目根归属不唯一');
  const nested = projects.filter(p => p !== owners[0]).flatMap(p => {
    try { const home = fs.realpathSync(p.projectHome); return inside(root, home) ? [home] : []; } catch { return []; }
  });
  function inside(parent, file) {
    const rel = path.relative(parent, file);
    return !rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep));
  }
  const cache = new Map();
  function lines(rel) {
    if (cache.has(rel)) return cache.get(rel);
    if (typeof rel !== 'string' || !/\.md$/i.test(rel) || path.isAbsolute(rel) || rel.split(/[\\/]/).some(part => ['..', '.', '.git', '.tenonrail', '.tenonrail'].includes(part))) throw Error('造影来源须为项目内 Markdown');
    const file = path.resolve(root, rel);
    let data = [];
    if (fs.existsSync(file)) {
      const real = fs.realpathSync(file);
      if (path.relative(file, real) || !inside(root, real) || nested.some(home => inside(home, real))) throw Error('造影来源越过项目边界');
      const st = fs.statSync(real);
      if (!st.isFile() || st.size > 2 * 1024 * 1024) throw Error('造影来源要求为 2 MiB 以内的文档');
      data = fs.readFileSync(real, 'utf8').split(/\r?\n/);
    }
    cache.set(rel, data);
    return data;
  }
  return fields.map(field => {
    if (field === '项目名称') return { field, value: project.productName, source: path.basename(registry) + ' / projects[' + project.project + '].productName' };
    const anchor = project.profileSources?.[field];
    const rel = anchor ? anchor.file : 'README.md';
    if (!anchor && field === '当前开发进度' && !(lines(rel).some(line => line.trim().startsWith(field + '：')))) {
      const dirs = project.productDirs || [];
      if (Array.isArray(dirs) && dirs.length && dirs.every(dir => typeof dir === 'string' && /^[\w.-]+(?:\/[\w.-]+)*$/.test(dir) && !dir.split('/').some(p => p === '.' || p === '..'))) {
        const git = require('./tenonrail-project-git.cjs').gitAt;
        const top = git(root, ['rev-parse', '--show-toplevel']);
        if (top.status === 0 && path.relative(root, fs.realpathSync(top.stdout.trim())) === '') {
          const log = git(root, ['--literal-pathspecs','log','-1','--format=%H %cI','--',...dirs]);
          const match = log.status === 0 && /^([0-9a-f]{40,64}) (\S+)$/.exec(log.stdout.trim());
          if (match) return { field, value: '登记产品目录最近一次提交 ' + match[2] + ' ' + match[1], source: 'git:' + match[1] + ' / ' + dirs.join(',') };
        }
      }
    }
    const doc = lines(rel);
    const token = field + '：';
    const matches = doc.map((line, index) => ({ line: line.trim(), index })).filter(({line}) =>
      anchor ? typeof anchor.startsWith === 'string' && anchor.startsWith.length > 0 && line.startsWith(anchor.startsWith) : line.startsWith(token));
    if (matches.length !== 1) return { field, value: '未造影', source: rel + ' / ' + (matches.length ? '锚点有多处' : '查无唯一项目声明') };
    const { line, index } = matches[0];
    const value = anchor ? line : line.slice(token.length).trim();
    if (!value || value.length > 500) return { field, value: '未造影', source: rel + ':' + (index+1) + ' / 声明为空或过长' };
    return { field, value, source: rel + ':' + (index+1) };
  });
}

function archiveOptions() {
  // 同一登记站上，包入口与项目执行器共用一个记忆馆。独立登记文件默认使用其相邻的 docs。
  const registry = process.env.TENONRAIL_PROJECTS_FILE;
  const parent = registry && path.dirname(path.resolve(registry));
  const station = !parent ? null : path.basename(parent) === 'projects' && path.basename(path.dirname(parent)) === 'config'
    ? path.resolve(parent, '..', '..') : parent;
  const dir = process.env.TENONRAIL_ARCHIVE_DIR || (station ? path.join(station, 'docs', '_机器记忆') : memory.DIR);
  return { file: path.join(dir, '_机器记忆.jsonl'), usesFile: path.join(dir, '_使用痕迹.jsonl') };
}
function lookup(project, history = false) {
  const options = archiveOptions();
  const rows = memory.read({ ...options, project: project.project, history });
  return memory.query(project.project, { ...options, project: project.project, history,
    top: rows.length, decision: '按接管项目核对九项造影及实物依据' });
}
function capture(project, registry, projects, options = archiveOptions()) {
  return memory.recordProfile(project.project, inspect(project, registry, projects), options);
}
/* ── 2026-12-06 主人令：造影机完整能力——运行一次摸遍全项目 ──
   除九项造影外，还收：能力清单（零件册/工具册）、行为维度（行为表必须/不得登记）、
   改动时间线（git log 按产品目录，哪天几点改了什么）。纯函数只读，写盘由调用方正路执行。 */
function capabilityProfile(root) {
  /* 2026-12-08（拆耦合）：三本册属机器仓，不在项目里。传入 root 若有册（夹具）就用它，否则用机器仓。 */
  const _machineRoot = path.resolve(__dirname, '..', '..');
  const base = (root && fs.existsSync(path.join(root, 'regression/manifests/arch-parts.json'))) ? root : _machineRoot;
  const out = { parts: 0, tools: 0, intents: 0, names: [] };
  try {
    const p = require(path.join(base, 'regression/manifests/arch-parts.json'));
    out.parts = (p.parts || []).length;
    out.names = (p.parts || []).slice(0, 12).map(function (x) { return x.name || x.id; });
  } catch (e) { /* 册缺席不崩 */ }
  try {
    const t = require(path.join(base, 'regression/manifests/tenonrail-tools.json'));
    out.tools = Object.keys(t.tools || {}).length;
  } catch (e) { /* 册缺席不崩 */ }
  try {
    const c = require(path.join(base, 'regression/manifests/console-intents.json'));
    out.intents = (c.intents || []).length;
  } catch (e) { /* 册缺席不崩 */ }
  return out;
}

function behaviorProfile(root) {
  const out = { file: 'docs/鲁班锁-行为表.md', exists: false, lines: 0, must: 0, never: 0, openItems: 0 };
  // captureFull supplies the selected product's absolute projectHome. The
  // signed installation has no machine checkout or global project resolver.
  if (!root || !path.isAbsolute(root)) throw Error('造影缺已登记产品绝对目录');
  const file = path.join(root, out.file);
  if (!fs.existsSync(file)) return out;
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  out.exists = true;
  out.lines = lines.length;
  lines.forEach(function (l) {
    if (/必须/.test(l)) out.must += 1;
    if (/不得/.test(l)) out.never += 1;
    if (/\|未记\||问题.*未记/.test(l)) out.openItems += 1;
  });
  return out;
}

function changeTimeline(project, limit) {
  const root = project.projectHome;
  const dirs = Array.isArray(project.productDirs) ? project.productDirs : [];
  if (!dirs.length) return [];
  const git = require('./tenonrail-project-git.cjs').gitAt;
  const r = git(root, ['--literal-pathspecs', 'log', '-' + String(Number(limit) || 30),
    '--format=%H|%cI|%s', '--', ...dirs]);
  if (r.status !== 0) return [];
  return String(r.stdout || '').split(/\r?\n/).filter(Boolean).map(function (line) {
    const p = line.split('|');
    return { at: p[1] || '', head: (p[0] || '').slice(0, 12), what: p.slice(2).join('|'), project: project.project };
  }).filter(function (x) { return x.at && x.what; });
}

/* 2026-12-06 主人令：运行账里也能自动识别鲁班锁所有改动——
   work-log.raw.files（提交自动留痕，95%带文件清单）+ machine-write.raw.path/hash（机器写盘）。
   与 git log 的 commit 时间线互补：git 记已入库的提交，运行账记 agent/机器的改动动作。 */
/* 2026-12-06 主人令：机器改动 vs 项目改动必须分开——机器改动有机器的账（machine-write/work-log），
   项目进化账只记项目产品目录的改动。按 registry.productDirs 前缀判定，非产品目录一律不进项目账。 */
function isProjectFile(file, project) {
  const f = String(file || '').replace(/^"|"$/g, '').replace(/\\/g, '/');
  const dirs = Array.isArray(project.productDirs) ? project.productDirs : [];
  return dirs.some(function (d) { return f === d || f.indexOf(d + '/') === 0; });
}

function changeTimelineFromRuns(project, limit, books = require('./tenonrail-machine-books.cjs')) {
  // 一台机器可以先后接管多个项目。仅有一个项目在册不能证明历史行属于它。
  const own=row=>{
    const names=[row.raw?.project,row.project].filter(x=>x!==undefined);
    return names.length>0 && names.every(x=>x===project.project);
  };
  const out = [];
  const n = Number(limit) || 30;
  try {
    books.query({ sub: 'work-log', limit: 10000 }).forEach(function (r) {
      if (!own(r)) return;
      const files = (r.raw && Array.isArray(r.raw.files)) ? r.raw.files : [];
      if (!files.length) return;
      files.forEach(function (f) {
        const file = String(f).replace(/^"|"$/g, '').replace(/\\/g, '/');
        if (!isProjectFile(file, project)) return;
        out.push({ at: r.at || '', file: file, what: String(r.what || '').slice(0, 160),
          source: 'work-log', head: r.raw?.head || '', project: project.project });
      });
    });
    books.query({ sub: 'machine-write', limit: 10000 }).forEach(function (r) {
      if (!own(r)) return;
      const p = r.raw && r.raw.path;
      if (!p) return;
      if (!isProjectFile(p, project)) return;
      out.push({ at: r.at || '', file: String(p).replace(/\\/g, '/'),
        what: String(r.raw.action || '') + ' ' + String(r.raw.machine || '') + ' ' + String(r.raw.hash || '').slice(0, 12),
        source: 'machine-write', head: '', project: project.project });
    });
  } catch (e) { /* 账本馆缺席不崩 */ }
  return out.filter(function (x) { return x.at && x.file; })
    .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); }).slice(0, n);
}

function captureFull(project, registry, projects, options) {
  const o = options || {};
  const root = project.projectHome;
  return {
    project: project.project,
    at: new Date().toISOString(),
    profile: inspect(project, registry, projects),
    capabilities: capabilityProfile(root),
    behavior: behaviorProfile(root),
    timeline: changeTimeline(project, o.limit || 30),
    runChanges: changeTimelineFromRuns(project, o.limit || 30),
    hint: '九项造影＋能力清单＋行为维度＋双源改动时间线（git提交+运行账改动动作）；九项走 recordProfile，改动进项目进化账'
  };
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('九项字段齐全且互异', fields.length === 9 && new Set(fields).size === 9);
  const fixture = {
    project: 'pytest', productName: '测试项目',
    /* 2026-12-08（拆耦合）：夹具的项目根不能用机器仓 —— productDirs 里的 content/api 属产品仓。 */
    projectHome: (function () {
      try {
        const _p = require('./tenonrail-project-config.cjs').project();
        const home = String((_p && _p.projectHome) || '').replace(/\\/g, '/');
        if (home) return home;
      } catch (e) { /* 回落机器仓 */ }
      return path.resolve(__dirname, '..', '..');
    })(),
    productDirs: ['content', 'api'], profileSources: {}
  };
  const full = captureFull(fixture, 'registry.json', [fixture], { limit: 3 });
  ck('captureFull 产出全五块', !!(full.profile && full.capabilities && full.behavior && Array.isArray(full.timeline)));
  ck('改动时间线带时刻且按产品目录取', full.timeline.length > 0 && /^\d{4}-\d\d-\d\dT/.test(full.timeline[0].at));
  ck('行为维度读得到行为表', full.behavior.exists === true && full.behavior.lines > 0);
  ck('反例：无产品目录时时间线空（不硬凑）', changeTimeline({ projectHome: fixture.projectHome, productDirs: [] }, 3).length === 0);
  ck('运行账改动可识别：带时刻+文件+来源', (function () {
    // 正式账不应包含 pytest。用同一投影函数读两册有明确归属的样例，项目同名路径故意相撞。
    const at = '2026-12-16T00:00:00.000Z', project = fixture.project;
    const ch = changeTimelineFromRuns(fixture, 8, {
      query({sub}) {
        if (sub === 'work-log') return [
          {at,raw:{project,files:['content/a.js','scripts/lib/x.cjs'],head:'abc'}},
          {at,raw:{project:'other',files:['content/a.js']}},
          {at,raw:{files:['content/unbound.js']}},
          {at,project:'other',raw:{project,files:['content/disagree.js']}}
        ];
        if (sub === 'machine-write') return [
          {at,project,raw:{path:'api/example.php'}},
          {at,project:'other',raw:{path:'api/example.php'}},
          {at,raw:{path:'content/unbound.js'}}
        ];
        throw Error('未知账册');
      }
    });
    return ch.length===2 && ch.every(x=>x.at===at && x.project===project && isProjectFile(x.file,fixture))
      && ch.some(x=>x.source==='work-log' && x.file==='content/a.js' && x.head==='abc')
      && ch.some(x=>x.source==='machine-write' && x.file==='api/example.php');
  })());
  ck('反锁：机器件改动不进项目账（scripts/regression 归机器账）', (function () {
    const p = { project: 'p', productDirs: ['content', 'api'] };
    return !isProjectFile('scripts/lib/tenonrail-x.cjs', p) && !isProjectFile('regression/local/y.cjs', p)
      && isProjectFile('content/js/a.js', p) && isProjectFile('api/content/x.php', p);
  })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { fields, inspect, capture, lookup, captureFull, capabilityProfile, behaviorProfile, changeTimeline, archiveOptions, selfCheck };

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
