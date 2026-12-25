'use strict';
// 项目造影机。只从所选项目的登记、README 和登记点名的 Markdown 取事实。
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const memory = require('./tenonrail-machine-memory.cjs');

const fields = ['项目名称', '定位', '功能', '能力', '能力边界', '当前开发阶段', '计划中的开发目标', '当前开发进度', '能力缺口'];
/* 九项字段的中英标签别名——结构/语言不同的项目也认得出声明行。
   「字段名：」是中文项目写法；英文项目用 "Field:"，两边都收。 */
const FIELD_LABELS = {
  '定位': ['定位', 'Positioning', 'Overview'],
  '功能': ['功能', 'Features', 'Functions'],
  '能力': ['能力', 'Capabilities'],
  '能力边界': ['能力边界', 'Capability Boundary', 'Limits'],
  '当前开发阶段': ['当前开发阶段', 'Current Stage', 'Development Stage'],
  '计划中的开发目标': ['计划中的开发目标', 'Planned Goals', 'Roadmap'],
  '当前开发进度': ['当前开发进度', 'Current Progress', 'Progress'],
  '能力缺口': ['能力缺口', 'Capability Gaps', 'Gaps'],
};
/* 文档目录探测：不写死 docs/。常见目录名都认，找不到退回项目根（根目录也可能有 md）。 */
const DOC_DIR_NAMES = ['docs', 'doc', 'wiki', 'documentation', 'Documents', 'documents'];
function docRoots(root) {
  const out = [];
  for (const name of DOC_DIR_NAMES) {
    const p = path.join(root, name);
    try { if (fs.statSync(p).isDirectory()) out.push(name); } catch (e) { /* 无此目录 */ }
  }
  if (!out.length) out.push('.');
  return out;
}
/* README 候选：不写死 README.md，多语言/多目录都认。 */
function readmeCandidates(root) {
  const out = [];
  for (const dir of docRoots(root)) {
    for (const name of ['README.md', 'Readme.md', 'readme.md', 'README.MD', '项目说明.md', '介绍.md']) {
      const rel = dir === '.' ? name : dir + '/' + name;
      try { if (fs.statSync(path.join(root, rel)).isFile()) out.push(rel); } catch (e) { /* 无此文件 */ }
    }
  }
  return out;
}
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
    /* 不写死 README.md：按候选探测（docs/README、wiki/README、根 README、项目说明…）。
       profileSources 登记过的字段优先用登记锚点，没登记的从候选里找第一个含该字段声明的。 */
    const candidates = anchor ? [anchor.file] : readmeCandidates(root);
    const rel = candidates.find(function (c) {
      return lines(c).some(function (line) {
        const t = line.trim();
        return (FIELD_LABELS[field] || [field]).some(function (label) { return t.indexOf(label + '：') === 0 || t.indexOf(label + ':') === 0; });
      });
    }) || candidates[0] || 'README.md';
    if (!anchor && field === '当前开发进度' && !(lines(rel).some(function (line) {
      const t = line.trim();
      return (FIELD_LABELS[field] || [field]).some(function (label) { return t.indexOf(label + '：') === 0 || t.indexOf(label + ':') === 0; });
    }))) {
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
    const labels = FIELD_LABELS[field] || [field];
    const matches = doc.map((line, index) => ({ line: line.trim(), index })).filter(({line}) =>
      anchor ? typeof anchor.startsWith === 'string' && anchor.startsWith.length > 0 && line.startsWith(anchor.startsWith)
        : labels.some(function (label) { return line.indexOf(label + '：') === 0 || line.indexOf(label + ':') === 0; }));
    if (matches.length !== 1) return { field, value: '未造影', source: rel + ' / ' + (matches.length ? '锚点有多处' : '查无唯一项目声明') };
    const { line, index } = matches[0];
    const hitLabel = anchor ? '' : (labels.find(function (label) { return line.indexOf(label + '：') === 0 || line.indexOf(label + ':') === 0; }) || '');
    const value = anchor ? line : line.slice(hitLabel.length + 1).trim();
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
  /* 2026-12-20 普适性修：原来写死 'docs/鲁班锁-行为表.md'，甲项目等别的项目没有这个文件，
     行为维度恒空——把鲁班锁的文件名当成全项目的契约。改成按项目在 docs 下探测行为表，
     找不到就诚实留空（exists=false），不拿某个项目的文件名当普适规则。 */
  const out = { file: '', exists: false, lines: 0, must: 0, never: 0, openItems: 0 };
  // captureFull supplies the selected product's absolute projectHome. The
  // signed installation has no machine checkout or global project resolver.
  if (!root || !path.isAbsolute(root)) throw Error('造影缺已登记产品绝对目录');
  let rel = '';
  try {
    const found = [];
    for (const dir of docRoots(root)) {
      fs.readdirSync(path.join(root, dir), { recursive: true })
        .filter(f => /\.md$/i.test(String(f)))
        .forEach(function (f) {
          const r = (dir === '.' ? '' : dir + '/') + String(f).replace(/\\/g, '/');
          if (/(?:行为表|behavior[-_]?table)/i.test(r)) found.push(r);
        });
    }
    found.sort((a, b) => a.length - b.length);
    rel = found[0] || '';
  } catch (e) { /* docs 不存在则无行为表 */ }
  if (!rel) return out;
  out.file = rel;
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return out;
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  out.exists = true;
  out.lines = lines.length;
  lines.forEach(function (l) {
    if (/必须|\bmust\b/i.test(l)) out.must += 1;
    if (/不得|\bmust\s+not\b|\bnever\b/i.test(l)) out.never += 1;
    if (/\|未记\|问题.*未记|\bunrecorded\b|\bopen\b/i.test(l)) out.openItems += 1;
  });
  return out;
}

function changeTimeline(project, limit, git = require('./tenonrail-project-git.cjs').gitAt) {
  const root = project.projectHome;
  const dirs = Array.isArray(project.productDirs) ? project.productDirs : [];
  if (!dirs.length) return [];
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

/* 2026-12-20 主人令：造影不强制全项目扫描，但接管后提到某功能/页面，中控须立刻知道从哪入手。
   实现＝采"入口索引"：①优先收索引类文档（查根因链索引/行为表/车道/手册——它们本身就是"现象→入口"的答案）；
   ②没有索引类文档时，从 docs 下 md 标题建"功能词→文档"次级索引。只存文档名+标题词，不存全文，
   体积可控。结果进项目账（记忆 note，带 project 标签），中控按功能词 query 即定位。 */
const ENTRY_HINT = /(索引|行为表|车道|根因|入口|手册|manual|guide|readme|index|behavior|faq|troubleshoot|architecture|overview)/i;
function entryIndex(root, limit) {
  const out = { primary: [], secondary: [], dirs: [] };
  if (!root || !path.isAbsolute(root)) return out;
  /* 扫所有探测到的文档目录，不写死 docs/——wiki/documentation/根目录的 md 都采。 */
  let files = [];
  for (const dir of docRoots(root)) {
    try {
      fs.readdirSync(path.join(root, dir), { recursive: true })
        .filter(f => /\.md$/i.test(String(f)))
        .forEach(function (f) { files.push({ dir: dir, rel: (dir === '.' ? '' : dir + '/') + String(f).replace(/\\/g, '/') }); });
    } catch (e) { /* 目录读不到不挡 */ }
  }
  const cap = Math.max(5, Number(limit) || 40);
  for (const entry of files) {
    const rel = entry.rel;
    const full = path.join(root, rel);
    let text = '';
    try { text = fs.readFileSync(full, 'utf8'); } catch (e) { continue; }
    const titles = [];
    for (const line of text.split(/\r?\n/)) {
      const m = /^#{1,3}\s+(.+?)\s*$/.exec(line);
      if (m && m[1] && titles.indexOf(m[1]) < 0) titles.push(m[1]);
      if (titles.length >= 12) break;
    }
    const isPrimary = ENTRY_HINT.test(rel) || ENTRY_HINT.test(titles[0] || '');
    const row = { file: rel, words: titles.slice(0, 12) };
    if (isPrimary) out.primary.push(row);
    else out.secondary.push(row);
  }
  out.primary = out.primary.slice(0, cap);
  out.secondary = out.secondary.slice(0, cap);
  try {
    out.dirs = fs.readdirSync(root, { withFileTypes: true })
      .filter(e => e.isDirectory() && !/^\./.test(e.name) && !/^(node_modules|dist|build)$/.test(e.name) && DOC_DIR_NAMES.indexOf(e.name) < 0)
      .map(e => e.name).slice(0, 24);
  } catch (e) { /* 目录探不到不挡 */ }
  return out;
}

/* 2026-12-20 主人追问：没有任何文档的项目怎么办？
   文档索引（entryIndex）无输入就全空。补代码结构扫描——从代码文件本身提取功能线索：
   文件名拆词 + 顶层声明（class/function/def/func/接口）+ 首个注释块。
   这些是所有编程语言共有的东西，不盯某语言。多语言扩展名全覆盖。 */
const CODE_EXT = /\.(js|jsx|ts|tsx|mjs|cjs|py|java|kt|php|go|rb|rs|c|cc|cpp|h|hpp|cs|swift|vue|svelte|dart|lua|scala|sh)$/i;
const DECL_RE = /\b(?:class|function|def|func|fn|interface|struct|enum|method)\s+([A-Za-z_$][\w$]*)/g;
function splitWords(name) {
  return String(name || '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/\s+/).map(w => w.trim()).filter(function (w) { return w.length >= 2; });
}
function codeIndex(root, productDirs, limit) {
  const out = [];
  if (!root || !path.isAbsolute(root)) return out;
  const dirs = (Array.isArray(productDirs) && productDirs.length) ? productDirs
    : fs.readdirSync(root, { withFileTypes: true }).filter(function (e) {
      return e.isDirectory() && !/^\./.test(e.name) && !/^(node_modules|dist|build|docs|doc|wiki|documentation)$/.test(e.name);
    }).map(function (e) { return e.name; });
  const cap = Math.max(5, Number(limit) || 40);
  /* 按目录均匀分配配额——不能让前几个目录吃光 cap 导致后面的功能域（pay/player）完全查不到。
     每目录至少 6 个，保证指哪打哪覆盖各功能域。 */
  const perDir = Math.max(6, Math.ceil(cap / Math.max(1, dirs.length)));
  for (const dir of dirs) {
    const base = path.join(root, dir);
    let files = [];
    try { files = fs.readdirSync(base, { recursive: true }).filter(f => CODE_EXT.test(String(f))); }
    catch (e) { continue; }
    let taken = 0;
    for (const f of files) {
      if (taken >= perDir) break;
      const rel = dir + '/' + String(f).replace(/\\/g, '/');
      const words = splitWords(path.basename(String(f)).replace(CODE_EXT, ''));
      try {
        const text = fs.readFileSync(path.join(base, f), 'utf8').slice(0, 8192); // 只读头部，体积可控
        const decls = [];
        let m;
        DECL_RE.lastIndex = 0;
        while ((m = DECL_RE.exec(text)) && decls.length < 8) { if (decls.indexOf(m[1]) < 0) decls.push(m[1]); }
        const comment = (text.match(/\/\*[\s\S]{0,300}?\*\/|(?:^|\n)\s*\/\/[^\n]{2,120}|(?:^|\n)\s*#[^\n]{2,120}/) || [''])[0]
          .replace(/^\/\*|\*\/|^\s*\/\/|^\s*#/g, '').trim();
        if (comment) words.push(comment.slice(0, 40));
        words.push(...decls.map(splitWords).reduce(function (a, b) { return a.concat(b); }, []));
      } catch (e) { /* 文件读不到不挡 */ }
      const uniq = [];
      for (const w of words) { if (w && uniq.indexOf(w) < 0) uniq.push(w); }
      if (uniq.length) { out.push({ file: rel, words: uniq.slice(0, 12) }); taken += 1; }
    }
  }
  /* 不再按 cap 截断——perDir 已按目录均匀限流，再把总长度切到 cap 会重新吃掉后面的功能域。 */
  return out;
}

/** 提功能词查入口：从项目进化账的 entry / code-entry 维度里找该从哪个文档/代码入手。
    入口索引由 projectCapture 以 kind=entry（文档）与 kind=code-entry（代码）写进 project-evolution 账，
    所以查询必须读同一本账——不读机器记忆（那是另一本，读它恒 0）。 */
function findEntry(project, question) {
  const books = require('./tenonrail-machine-books.cjs');
  const q = String(question || '').trim();
  const rows = books.query({ sub: 'project-evolution', limit: 2000 });
  const hits = [];
  for (const r of rows) {
    /* project 在 raw 里（books.query 的 normalize 投影不提升到顶层） */
    const proj = (r.raw && r.raw.project) || r.project;
    if ((r.kind !== 'entry' && r.kind !== 'code-entry') || proj !== project.project) continue;
    const what = String(r.what || '');
    if (!q || what.indexOf(q) >= 0) {
      hits.push({ file: String(what.match(/→\s*((?:docs|doc|wiki|documentation|src|app|api|content|lib|packages)\/[^\s，,]+)/i) || [])[1] || '', what: what });
    }
  }
  return { project: project.project, question: q, hits: hits.slice(0, 20), count: hits.length };
}

/* ── 2026-12-20 Merkle 增量造影 ──
   行业做法（Cursor/Aider）：用 Merkle 树比对文件哈希，只重扫变化部分。
   这里做项目级增量：算项目所有"造影输入文件"的聚合哈希，与缓存比对——
   根相同 ⇒ 复用上次的 entry/code 结果，0 重扫；不同 ⇒ 全量重扫并更新缓存。
   最常见的收益来自重复造影（项目没变），这正是 post-commit 每提交都跑的场景。 */
const CACHE_DIR = path.resolve(__dirname, '..', '..', '.tenonrail', 'imaging-cache');
function imageInputFiles(root, productDirs, limit) {
  const out = new Set();
  /* md 全收（entryIndex 全扫），但单目录上限 2000 防止大仓爆量。 */
  for (const dir of docRoots(root)) {
    try {
      fs.readdirSync(path.join(root, dir), { recursive: true })
        .filter(f => /\.md$/i.test(String(f))).slice(0, 2000)
        .forEach(function (f) { out.add((dir === '.' ? '' : dir + '/') + String(f).replace(/\\/g, '/')); });
    } catch (e) { /* 目录读不到不挡 */ }
  }
  /* 代码目录：跟 codeIndex 同款 perDir 配额，只收造影实际会读的文件——
     不收全部 4 万文件（那比全量造影还重，是负优化），第 7 个之后的文件变了也不影响造影结果。 */
  const dirs = (Array.isArray(productDirs) && productDirs.length) ? productDirs : [];
  const cap = Math.max(5, Number(limit) || 40);
  const perDir = Math.max(6, Math.ceil(cap / Math.max(1, dirs.length)));
  for (const dir of dirs) {
    try {
      fs.readdirSync(path.join(root, dir), { recursive: true })
        .filter(f => CODE_EXT.test(String(f))).slice(0, perDir)
        .forEach(function (f) { out.add(dir + '/' + String(f).replace(/\\/g, '/')); });
    } catch (e) { /* 目录读不到不挡 */ }
  }
  return Array.from(out).sort();
}
/* 轻量指纹：文件大小 + mtime + 头部 512 字节 hash。
   不用全文件 hash——造影本身只读文件头 8KB，全文件 hash 比全量造影还重（负优化）。
   size+mtime 能捕捉绝大多数改动，头部 hash 兜住"同大小同 mtime 被改"的极端情况。 */
function merkleOf(root, files) {
  const h = crypto.createHash('sha256');
  for (const rel of files) {
    let digest = 'MISSING';
    try {
      const full = path.join(root, rel);
      const st = fs.statSync(full);
      const fd = fs.openSync(full, 'r');
      const buf = Buffer.alloc(512);
      let n = 0;
      try { n = fs.readSync(fd, buf, 0, 512, 0); } finally { fs.closeSync(fd); }
      digest = st.size + ':' + st.mtimeMs + ':' + crypto.createHash('sha256').update(buf.subarray(0, n)).digest('hex');
    } catch (e) { /* 读不到就记 MISSING，仍参与哈希 */ }
    h.update(rel + '\0' + digest + '\n');
  }
  h.update(String(files.length));
  return h.digest('hex');
}
function readCache(project, dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir || CACHE_DIR, project + '.json'), 'utf8')); }
  catch (e) { return null; }
}
function writeCache(project, data, dir) {
  try {
    const base = dir || CACHE_DIR;
    fs.mkdirSync(base, { recursive: true });
    const file = path.join(base, project + '.json');
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.renameSync(tmp, file);
    return true;
  } catch (e) { return false; }
}

function captureFull(project, registry, projects, options) {
  const o = options || {};
  // 先验证物理归属，未通过的项目不得提前触发索引或缓存写入。
  const profile = inspect(project, registry, projects);
  const root = project.projectHome;
  const incremental = { enabled: o.incremental !== false, hit: false, scanned: 0, reused: 0, files: 0 };
  let entry, code, merkle = '';
  if (incremental.enabled) {
    const files = imageInputFiles(root, project.productDirs, o.limit || 40);
    incremental.files = files.length;
    merkle = merkleOf(root, files);
    const cache = readCache(project.project, o.cacheDir);
    if (cache && cache.merkle === merkle && cache.entry && cache.code) {
      entry = cache.entry; code = cache.code;
      incremental.hit = true; incremental.reused = files.length;
    }
  }
  if (!incremental.hit) {
    incremental.scanned = 1;
    entry = entryIndex(root, o.limit || 40);
    /* 文档索引为空（无 README/无 md）时，用代码结构扫描兜底——无文档项目也能摸清功能入口。 */
    code = codeIndex(root, project.productDirs, o.limit || 40);
    if (incremental.enabled && merkle && !o.readOnly) writeCache(project.project, { merkle, at: new Date().toISOString(), entry, code }, o.cacheDir);
  }
  return {
    project: project.project,
    at: new Date().toISOString(),
    profile,
    capabilities: capabilityProfile(root),
    behavior: behaviorProfile(root),
    timeline: changeTimeline(project, o.limit || 30),
    runChanges: changeTimelineFromRuns(project, o.limit || 30),
    entry, code, incremental, merkle,
    hint: '九项造影＋能力清单＋行为维度＋双源改动时间线＋入口索引（功能→文档）；九项走 recordProfile；增量靠 Merkle 哈希比对'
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
  const full = captureFull(fixture, 'registry.json', [fixture], { limit: 3, readOnly: true });
  ck('captureFull 产出全五块', !!(full.profile && full.capabilities && full.behavior && Array.isArray(full.timeline)));
  // 空项目和新安装都可能没有历史。用固定 Git 返回记录核实目录、时间、提交和项目归属。
  const at = '2026-12-16T00:00:00+08:00';
  const timeline = changeTimeline(fixture, 3, (cwd, args) => {
    const expected = ['--literal-pathspecs', 'log', '-3', '--format=%H|%cI|%s', '--', 'content', 'api'];
    if (cwd !== fixture.projectHome || JSON.stringify(args) !== JSON.stringify(expected)) return {status:1};
    return { status: 0, stdout: '1'.repeat(40) + '|' + at + '|update|entry\n' };
  });
  ck('改动时间线带时刻且按产品目录取', timeline.length === 1 && timeline[0].at === at &&
    timeline[0].project === fixture.project && timeline[0].head === '1'.repeat(12) &&
    timeline[0].what === 'update|entry' && full.timeline.every(row => /^\d{4}-\d\d-\d\dT/.test(row.at)));
  /* 2026-12-20 普适性：行为表按项目探测，不写死鲁班锁文件名。
     两个夹具——有行为表的能读到、没有的诚实留空（不拿别项目文件名硬套）。 */
  (function () {
    const d = fs.mkdtempSync(require('node:os').tmpdir() + path.sep + 'tenonrail-behavior-');
    try {
      fs.mkdirSync(path.join(d, 'docs'), { recursive: true });
      const empty = behaviorProfile(d);
      ck('行为表：无行为表的项目诚实留空（不套鲁班锁文件名）', empty.exists === false && empty.file === '');
      fs.writeFileSync(path.join(d, 'docs', '某某产品-行为表.md'), '# 行为表\n必须看见播放键\n不得出现空白\n', 'utf8');
      const b = behaviorProfile(d);
      ck('行为表：按项目探测到行为表并统计 must/never', b.exists === true
        && /行为表/.test(b.file) && b.must >= 1 && b.never >= 1 && b.lines > 0);
    } finally { try { fs.rmSync(d, { recursive: true, force: true }); } catch (eRm) { /* 尽力 */ } }
  })();
  /* 2026-12-20：入口索引自证——索引类文档进 primary，普通文档进 secondary，功能词可查。 */
  (function () {
    const d = fs.mkdtempSync(require('node:os').tmpdir() + path.sep + 'tenonrail-entry-');
    try {
      fs.mkdirSync(path.join(d, 'docs'), { recursive: true });
      fs.writeFileSync(path.join(d, 'docs', '查根因链索引.md'), '# 查根因链索引\n## 播放不出声\n## 首页迷你条\n', 'utf8');
      fs.writeFileSync(path.join(d, 'docs', '随机页改造.md'), '# 随机页改造\n## 分享逻辑\n', 'utf8');
      const e = entryIndex(d, 10);
      ck('入口索引：索引类进 primary，普通进 secondary，功能词可查',
        e.primary.length === 1 && /查根因链索引/.test(e.primary[0].file)
        && e.primary[0].words.some(w => /播放/.test(w))
        && e.secondary.length === 1 && /随机页/.test(e.secondary[0].file));
    } finally { try { fs.rmSync(d, { recursive: true, force: true }); } catch (eRm) { /* 尽力 */ } }
  })();
  /* 2026-12-20 普适性终证：结构完全不同的项目（无 README、无 docs、非 git、文档在 wiki、
     源码在 src、英文标签）也能造影并"指哪打哪"——不靠鲁班锁/甲项目那套布局。 */
  (function () {
    const d = fs.mkdtempSync(require('node:os').tmpdir() + path.sep + 'tenonrail-alien-');
    try {
      fs.mkdirSync(path.join(d, 'src'), { recursive: true });
      fs.mkdirSync(path.join(d, 'wiki'), { recursive: true });
      fs.writeFileSync(path.join(d, 'src', 'player.js'), '// player');
      fs.writeFileSync(path.join(d, 'wiki', 'README.md'), '# Alien\nOverview: an alien app\nFeatures: playback\n');
      fs.writeFileSync(path.join(d, 'wiki', 'Playback-Guide.md'), '# Playback Guide\n## Audio flow\n## Seeking\n');
      fs.writeFileSync(path.join(d, 'wiki', 'Behavior-Table.md'), '# Behavior Table\nmust show play button\nmust not show blank\n');
      const alien = { project: 'alien', productName: 'Alien', projectHome: d, productDirs: ['src'], profileSources: {} };
      const full = captureFull(alien, 'registry.json', [alien], { limit: 5, readOnly: true });
      const readmeHit = full.profile.filter(f => /Overview|playback/i.test(f.value)).length;
      ck('异构项目：wiki 文档被采到、英文标签造影生效、行为表与入口索引非空',
        readmeHit >= 1 && full.behavior.exists === true && full.behavior.must >= 1
        && (full.entry.primary.length + full.entry.secondary.length) >= 2
        && full.entry.dirs.indexOf('wiki') < 0 /* wiki 是文档目录，不混进产品目录 */);
    } finally { try { fs.rmSync(d, { recursive: true, force: true }); } catch (eRm) { /* 尽力 */ } }
  })();
  /* 2026-12-20 三无项目终证：无 README、无任何 md 文档、非 git、只有代码——
     代码结构扫描兜底，文件名/类名当功能线索，提功能词仍能定位到代码文件。 */
  (function () {
    const d = fs.mkdtempSync(require('node:os').tmpdir() + path.sep + 'tenonrail-nodoc-');
    try {
      fs.mkdirSync(path.join(d, 'src', 'player'), { recursive: true });
      fs.mkdirSync(path.join(d, 'src', 'pay'), { recursive: true });
      fs.writeFileSync(path.join(d, 'src', 'player', 'AudioPlayer.js'), 'class AudioPlayer { play() {} seek() {} }\n');
      fs.writeFileSync(path.join(d, 'src', 'pay', 'WechatPay.js'), 'function wechatPay() {}\n');
      const proj = { project: 'nodoc', productName: 'NoDoc', projectHome: d, productDirs: ['src'], profileSources: {} };
      const full = captureFull(proj, 'registry.json', [proj], { limit: 5, readOnly: true });
      const ci = full.code || [];
      ck('三无项目：无文档也能从代码结构摸出功能入口',
        full.entry.primary.length === 0 && full.entry.secondary.length === 0
        && ci.length >= 2
        && ci.some(function (r) { return /AudioPlayer/i.test(r.file) && r.words.some(function (w) { return /Audio|Player|play|seek/i.test(w); }); })
        && ci.some(function (r) { return /WechatPay/i.test(r.file) && r.words.some(function (w) { return /Wechat|Pay/i.test(w); }); }));
    } finally { try { fs.rmSync(d, { recursive: true, force: true }); } catch (eRm) { /* 尽力 */ } }
  })();
  /* 2026-12-20 Merkle 增量自证：第一次全扫、第二次命中缓存 0 重扫、改文件后重扫。 */
  (function () {
    const d = fs.mkdtempSync(require('node:os').tmpdir() + path.sep + 'tenonrail-merkle-');
    const cacheDir = path.join(d, 'cache');
    try {
      fs.mkdirSync(path.join(d, 'docs'), { recursive: true });
      fs.mkdirSync(path.join(d, 'src'), { recursive: true });
      fs.writeFileSync(path.join(d, 'docs', '手册.md'), '# 手册\n## 播放\n', 'utf8');
      fs.writeFileSync(path.join(d, 'src', 'Player.js'), 'class Player {}\n', 'utf8');
      const proj = { project: 'merkle-fixture', productName: 'M', projectHome: d, productDirs: ['src'], profileSources: {} };
      const dry = captureFull(proj, 'r.json', [proj], { incremental: true, cacheDir, readOnly: true });
      ck('干跑生成索引但不写缓存', dry.incremental.scanned === 1 && !fs.existsSync(cacheDir));
      let rejected = false;
      try { captureFull(proj, 'r.json', [proj, proj], { incremental: true, cacheDir }); }
      catch (e) { rejected = /唯一标识/.test(e.message); }
      ck('重复登记拒绝造影且不写缓存', rejected && !fs.existsSync(cacheDir));
      const first = captureFull(proj, 'r.json', [proj], { incremental: true, cacheDir });
      const second = captureFull(proj, 'r.json', [proj], { incremental: true, cacheDir });
      ck('Merkle 增量：首次全扫、再次命中缓存0重扫', first.incremental.hit === false
        && first.incremental.files >= 2 && second.incremental.hit === true
        && second.incremental.scanned === 0 && second.incremental.reused === first.incremental.files
        && JSON.stringify(first.entry) === JSON.stringify(second.entry));
      fs.writeFileSync(path.join(d, 'src', 'Player.js'), 'class Player { play() {} }\n', 'utf8');
      const third = captureFull(proj, 'r.json', [proj], { incremental: true, cacheDir });
      ck('Merkle 增量：文件变化后重扫且不复用旧索引', third.incremental.hit === false
        && third.incremental.scanned === 1 && third.merkle !== first.merkle);
    } finally { try { fs.rmSync(d, { recursive: true, force: true }); } catch (eRm) { /* 尽力 */ } }
  })();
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

module.exports = { fields, inspect, capture, lookup, captureFull, capabilityProfile, behaviorProfile, changeTimeline, entryIndex, codeIndex, merkleOf, imageInputFiles, readCache, writeCache, findEntry, archiveOptions, selfCheck, CACHE_DIR };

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
