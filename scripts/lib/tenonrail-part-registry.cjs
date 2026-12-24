#!/usr/bin/env node
'use strict';
/* 2026-12-01 只读化适配：登记处要写 arch-parts.json（444 受保护），必须自带 guard 临时解锁，
   否则全局解锁删除后登记处写册必 EPERM（实测）。受控产出端自己解锁写后恢复，不靠全局锁。 */
require('./tenonrail-ro-guard.cjs').install(module, __filename);
/**
 * 零件登记处（2026-11-26 主人令：登记零件本身的零件）
 *
 * 病：新增零件/脚本/套件该登记哪里、该不该登记、怎么被调用，全靠人读 AGENTS 猜。
 *     实测 tenonrail-machine-wrong-path.cjs 新增后没进任何工具册，--check 照样绿——
 *     因为 arch-parts / tenonrail-tools 判据方向反了（只拦幽灵、不拦孤儿）。
 *
 * 法：本件是"登记处的零件"，三件事：
 *   ① where(rel)   —— 给文件路径，机器回答"该登记哪些处、各由谁判"（决策表，不猜）；
 *   ② check()      —— 全盘双向核：盘上零件 ↔ 各登记册，孤儿（未登记）必红、幽灵（登记了不在盘）必红；
 *   ③ register()   —— 一键把该登记处写全（委托各册自己的 --add/--write，不重写轮子）。
 *
 * 白名单：exempt 表显式列"不该登记"的文件（夹具/配置/生成器产物），每条必须有理由；
 *         没有理由的豁免不算数——防"加个白名单让它闭嘴"。
 *
 * 边界：只判"登记在册"与"指向存在"，不判产品行为、不改判据松紧、不落刀。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

/** 2026-12-09：技术手册搬家后仍在项目仓（耦合未拆完），登记器不能只认机器仓 docs。
 *  正路：先找机器仓原位，找不到就按项目登记表 projectHome/docs 取——两仓兼容，不写死。 */
function manualRoot() {
  const here = path.join(ROOT, 'docs');
  try {
    if (fs.readdirSync(here).some(function (f) { return /技术手册.*\.md$/.test(f); })) return ROOT;
  } catch (e) { /* 机器仓 docs 没手册，回落项目仓 */ }
  try {
    const reg = require('./tenonrail-project-config.cjs').project();
    const home = String((reg && reg.projectHome) || '').replace(/\\/g, '/');
    if (home && fs.existsSync(path.join(home, 'docs'))) return path.resolve(home);
  } catch (e) { /* 无项目登记表则保留机器仓 */ }
  return ROOT;
}
const REG = {
  archParts: 'regression/manifests/arch-parts.json',
  tools: 'regression/manifests/tenonrail-tools.json',
  ciSubset: 'regression/ci-subset.json',
  labels: 'regression/suite-labels.json',
  runner: 'regression/run.cjs',
  sweepHosts: 'regression/manifests/sweep-hosts.json',
  shipRail: 'regression/manifests/ship-rail.json',
};
function read(rel) { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return ''; } }
function readJson(rel, load = read) { try { return JSON.parse(load(rel)); } catch (e) { return null; } }

/**
 * 决策表：按文件落点判"该不该登记、登记哪里、谁判"。
 * 这是"不告诉人怎么登记"的直接解药——机器给答案。
 */
const RULES = [
  {
    id: 'machine-entry', re: /^scripts\/(?:sdy|tenonrail)-[a-z0-9-]+-machine\.cjs$/,
    where: ['arch-parts.json（kind=machine）', 'tenonrail-tools.json（顶层工具册）', '对应分册手册'],
    judge: ['scripts/tenonrail-part-catalog.cjs --scan --write', 'scripts/tenonrail-tool-registry.cjs --check'],
    why: '整机入口既算零件又算工具，两册都要在',
  },
  {
    id: 'cli-tool', re: /^scripts\/(?:sdy|tenonrail)-[a-z0-9-]+\.cjs$/,
    where: ['tenonrail-tools.json（顶层工具册）', 'sweep-hosts.json（若写盘需 attach 清扫）', '总纲 §1b.2（若是整机/零件）'],
    judge: ['scripts/tenonrail-tool-registry.cjs --check', 'scripts/tenonrail-sweep-hosts.cjs --check'],
    why: '顶层 CLI 必须进工具册；写盘的要挂清扫钩子',
  },
  {
    id: 'lib-part', re: /^scripts\/lib\/(?:sdy|tenonrail)-[a-z0-9-]+\.cjs$/,
    where: ['arch-parts.json（零件册，含 name/deps/triggers）', '总纲 §1b.2 工具与零件（项数+表格行）', '所属机器的分册手册接入节'],
    judge: ['regression/local/arch-parts-sync.cjs', 'scripts/tenonrail-part-catalog.cjs --match=<能力>'],
    why: 'lib 零件必须进零件册＋四处同笔（表/1b.2/总纲/分册），否则没人知道它存在、也没人调用',
  },
  {
    id: 'suite', re: /^regression\/local\/[a-z0-9-]+\.cjs$/,
    where: ['ci-subset.json', 'suite-labels.json', 'regression/run.cjs 注册行'],
    judge: ['scripts/tenonrail-suite-count.cjs --add <path>（一键写全）', 'scripts/tenonrail-suite-count.cjs --check'],
    why: '套件三道账有全仓最健全的双向判据，--add 一键写全；漏登记（孤儿）必红',
  },
];

/** 不该登记的显式豁免（带理由；无理由不算）。 */
const EXEMPT = [
  { re: /^regression\/local\/_.*\.cjs$/, why: '下划线开头=内部夹具/临时件，不是登记套件' },
  { re: /^scripts\/lib\/(?:sdy|tenonrail)-[a-z0-9-]+-lib\.cjs$/, why: '纯库(-lib 后缀)由调用方登记，不作为独立零件' },
];

/**
 * 机器判"内部库"豁免（非人拍脑袋）：被恰好一个顶层机器 CLI require、无自己 CLI 入口的 lib
 * → 是那台机器的内件，不是独立零件，不必进 arch-parts；但必须有真实引用证据。
 * 多机共用的 lib（≥2 个顶层调用方）不算内件——那正是该登记的共享零件。
 */
function internalLibOwners(file, top, load) {
  if (!/^scripts\/lib\//.test(file)) return [];
  const base = path.basename(file);
  const owners = [];
  top.forEach(function (f) {
    const body = load('scripts/' + f);
    if (body.indexOf(base) >= 0) owners.push(f);
  });
  /* 也要看 lib 之间：被另一个 lib 间接引用不算顶层 owner（避免 chain 把它稀释成共享） */
  return owners;
}

function classify(rel) {
  const p = String(rel || '').replace(/\\/g, '/').replace(/^\.\//, '');
  for (let i = 0; i < EXEMPT.length; i += 1) if (EXEMPT[i].re.test(p)) return { id: 'exempt', rel: p, why: EXEMPT[i].why, where: [], judge: [] };
  for (let i = 0; i < RULES.length; i += 1) if (RULES[i].re.test(p)) {
    if (p.startsWith('scripts/tenonrail-')) {
      return {id:RULES[i].id,rel:p,why:'新前缀的顶层工具和机器按职责进入零件册，宿主钩子由配置认领',
        where:['arch-parts.json（工具或机器）','sweep-hosts.json（若写盘需 attach 清扫）','总纲 §1b.2','所属分册手册'],
        judge:['scripts/lib/tenonrail-part-registry.cjs --check','scripts/tenonrail-part-catalog.cjs --match=<能力>']};
    }
    return { id: RULES[i].id, rel: p, why: RULES[i].why, where: RULES[i].where.slice(), judge: RULES[i].judge.slice() };
  }
  return { id: 'other', rel: p, why: '非零件落点（配置/手册/产品件），无需零件登记', where: [], judge: [] };
}

function scriptEntry(file) {
  return ['lib-part','machine-entry','cli-tool'].includes(classify(file).id);
}
function partId(file) {
  return path.basename(file,'.cjs').replace(/^(?:sdy|tenonrail)-/,'');
}
function entryPaths(part) {
  return String(part.entry||'').match(/(?:scripts|adapters)\/[\w./-]+\.cjs/g)||[];
}
function registrationIdentity(file,requested,parts) {
  const owner=parts.find(p=>entryPaths(p).includes(file));
  const id=requested || owner?.id || partId(file);
  const conflict=parts.find(p=>p.id===id&&!entryPaths(p).includes(file));
  if (conflict || (owner && owner.id!==id)) {
    const other=conflict||owner;
    return {ok:false,why:'登记冲突：'+file+' 拟用 '+id+'，在册 '+other.id+' → '+other.entry,changed:[]};
  }
  return {ok:true,id,registered:!!owner};
}

/** 全盘扫描 scripts/ 与 regression/local/ 下的 .cjs，返回文件列表。 */
function scanFiles() {
  const out = [];
  function walk(dir, relBase) {
    let ents = [];
    try { ents = fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }); } catch (e) { return; }
    ents.forEach(function (e) {
      const rel = relBase + '/' + e.name;
      if (e.isDirectory()) { if (rel !== 'scripts/lib' && rel !== 'regression/local') walk(dir + '/' + e.name, rel); return; }
      if (/\.cjs$/.test(e.name)) out.push(rel.replace(/^\//, ''));
    });
  }
  /* 注意：顶层 walk 遇到 scripts/lib 会跳过（避免重复），必须单独扫 lib——
     否则 lib 零件（库形态）全部逃过孤儿核，正是"不登记也不红"的翻版（实测踩过）。 */
  walk('scripts', 'scripts');
  walk('scripts/lib', 'scripts/lib');
  walk('regression/local', 'regression/local');
  return out;
}

/** 某文件是否被任一登记册认领（文本出现其路径或 basename）。 */
function claimed(file, load = read) {
  if (/^scripts\/(?:lib\/)?tenonrail-/.test(file)) {
    const parts=readJson(REG.archParts,load)?.parts||[];
    const base=path.basename(file);
    if (parts.some(p=>entryPaths(p).includes(file) || JSON.stringify(p).includes(base))) return true;
    // 钩子由宿主配置直接接线，不因换前缀另造 CLI。
    if (file.endsWith('-hook.cjs')) {
      const hooks=readJson('config/archon-hooks.json',load)?.hooks||{};
      return Object.values(hooks).some(rows=>Array.isArray(rows)&&rows.some(r=>r.command==='node '+file));
    }
    return readJson(REG.tools,load)?.tools?.[file]?.status==='active';
  }
  const base = path.basename(file);
  return Object.keys(REG).some(function (k) {
    const body = load(REG[k]);
    return body.indexOf(file) >= 0 || body.indexOf(base) >= 0;
  });
}

/** 全盘双向核：孤儿（盘上有、无册认领）＋幽灵（册里有、盘上不存在）。 */
function check() {
  return scanRegistration(read);
}

function scanRegistration(source) {
  // 只在本次全盘核对中复用非空原文。下次重读，读失败也不缓存。
  const bodies = new Map();
  function load(rel) {
    if (bodies.has(rel)) return bodies.get(rel);
    const body = source(rel);
    if (body) bodies.set(rel, body);
    return body;
  }
  const files = scanFiles();
  const top = files.filter(f=>scriptEntry(f)&&path.posix.dirname(f)==='scripts').map(f=>path.basename(f));
  const orphans = [];
  const covered = [];
  const internal = [];
  files.forEach(function (f) {
    const c = classify(f);
    if (c.id === 'other' || c.id === 'exempt') return;
    if (claimed(f, load)) { covered.push(f); return; }
    /* 单 owner 的内部 lib：机器判豁免（有引用证据），不进孤儿红；多 owner 共享仍报 */
    const owners = internalLibOwners(f, top, load);
    // 声明了实际调用方的共享库须能从册反查。仅按顶层脚本数会漏掉库内第二个调用方。
    if (c.id === 'lib-part' && owners.length === 1 && !require('./tenonrail-part-links.cjs').declared(load(f))) {
      internal.push({ file: f, owner: owners[0] });
      return;
    }
    orphans.push({ file: f, rule: c.id, where: c.where, owners: owners });
  });
  /* 幽灵：arch-parts 的 entry/deps 指向的 scripts/*.cjs 必须在盘 */
  const ghosts = [];
  const ap = readJson(REG.archParts, load);
  (ap && ap.parts ? ap.parts : []).forEach(function (p) {
    const entries = [p.entry].concat(p.deps || []);
    entries.forEach(function (en) {
      const m = String(en || '').match(/(scripts\/[\w./-]+\.cjs)/);
      if (!m) return;
      const rel = m[1];
      if (!fs.existsSync(path.join(ROOT, rel))) ghosts.push({ owner: p.id, file: rel });
    });
  });
  return {
    ok: orphans.length === 0 && ghosts.length === 0,
    scanned: files.length, covered: covered.length,
    scanLibCount: files.filter(function (f) { return /^scripts\/lib\//.test(f); }).length,
    orphans: orphans, ghosts: ghosts, internal: internal,
    hint: orphans.length ? '孤儿零件：按 node scripts/lib/tenonrail-part-registry.cjs --where=<path> 的指引登记（套件用 tenonrail-suite-count --add；零件用 arch-parts 四处同笔）' : '',
  };
}

/**
 * 自动登记（2026-11-26 主人问"新零件会不会自动登记"）——补上"登记动作本身"。
 * 之前只有 --where 给指引 + --check 事后核，登记要人手动四处同笔；本函数一键写全
 * 可机器化的三处（arch-parts 表／总纲 1b.2 项数与表格行／总纲简表），第四处分册手册
 * 按机器给指路（归哪台要人判，不硬写）。幂等：已登记则不重复；默认 dry-run。
 * @param {{file:string,name:string,provides:string,machine?:string,id?:string}} input
 */
function writeRegistration(files,root=ROOT) {
  const wg = require('./tenonrail-release-write-guard.cjs').check();
  if (wg.blocked) throw new Error(wg.why);
  const ledger = require('./tenonrail-machine-ledger.cjs');
  const created = [];
  try {
    for (const f of files) {
      const original = fs.existsSync(f.abs) ? fs.readFileSync(f.abs, 'utf8') : null;
      if (original !== f.original) throw new Error('登记原件已被另一窗口更新：' + f.rel);
      if (original === f.next) continue;
      created.push(f);
      fs.writeFileSync(f.abs, f.next, 'utf8');
      const expected = ledger.hashOfText(f.next);
      const saved = ledger.record(root, 'apply', f.rel, { machine: 'tenonrail-part-registry' });
      if (saved?.hash !== expected || ledger.hashOfFile(root, f.rel) !== expected) {
        throw new Error('零件登记缺写后物证：' + f.rel);
      }
    }
  } catch (cause) {
    const failures=[];
    for (const f of created.reverse()) {
      try {
        const actual=fs.existsSync(f.abs)?fs.readFileSync(f.abs,'utf8'):null;
        if(actual===f.original)continue;
        if(actual!==f.next)throw Error('原件已另改，保留现场');
        if(f.original===null)fs.unlinkSync(f.abs);
        else {
          fs.writeFileSync(f.abs,f.original,'utf8');
          const restored=ledger.record(root,'apply',f.rel,{
            machine:'tenonrail-part-registry',why:'write-rollback',reason:'登记撤回'
          });
          if(restored?.hash!==ledger.hashOfText(f.original) || ledger.hashOfFile(root,f.rel)!==restored.hash)
            throw Error('恢复后凭据与原件不符');
        }
      } catch(error) {failures.push(f.rel+' '+error.message);}
    }
    if(failures.length)throw Error(cause.message+'；登记恢复未核实：'+failures.join('、'),{cause});
    throw cause;
  }
}

function insertManual(doc,{name,id,machine,entry:file,provides},table) {
  const headM = doc.match(/### 1b\.2 工具与零件（(\d+) 项）/);
  if (headM) {
    doc = doc.replace(headM[0], '### 1b.2 工具与零件（' + (Number(headM[1]) + 1) + ' 项）');
    const row = table?.[0] ?? '| ' + name + ' `' + id + '` | ' + machine + ' | `' + file + '` | — | ✅ | ' + provides.slice(0, 42) + ' |';
    const lines = doc.split(/\r?\n/);
    let lastTbl = -1;
    let inSec = false;
    lines.forEach(function (L, i) {
      if (/^### 1b\.2/.test(L)) { inSec = true; return; }
      if (inSec && /^#### |^## /.test(L)) inSec = false;
      if (inSec && /^\|/.test(L) && !/^\| ---/.test(L)) lastTbl = i;
    });
    if (lastTbl >= 0) { lines.splice(lastTbl + 1, 0, row); doc = lines.join('\n'); }
    const shortRow = table?.[1] ?? '| `' + id + '` | ' + machine + ' | ' + provides.slice(0, 30) + ' |';
    const shortAnchor = '| `part-duplicate` | all | 重复造轮子举报（provides 相似即报） |';
    if (doc.indexOf(shortAnchor) >= 0) doc = doc.replace(shortAnchor, shortAnchor + '\n' + shortRow);
    if(lastTbl<0||!doc.includes(shortRow))throw Error('总纲登记表或简表缺锚，原件保留');
  }
  if(!headM)throw Error('总纲缺零件登记节，原件保留');
  return doc;
}

function hasDirectLinks(file,src=read(file)) {
  return file.startsWith('scripts/lib/') && (require('./tenonrail-part-links.cjs').declared(src) ||
    !!readJson(REG.archParts)?.parts?.some(row=>row.entry===file && row.activation));
}

function register(input, opts) {
  const o = input || {};
  const file = String(o.file || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const category=classify(file).id;
  if (!scriptEntry(file) && category!=='suite') {
    return {ok:false,why:'非零件路径（'+(file||'空')+'）：只登记两种前缀的脚本或本地套件',changed:[]};
  }
  const name = String(o.name || '').trim();
  const provides = String(o.provides || '').trim();
  if (!name || !/[\u4e00-\u9fff]/.test(name)) return { ok: false, why: '缺全中文展示名 name（判据⑦硬要求）', changed: [] };
  if (!provides) return { ok: false, why: '缺 provides 能力描述（重复举报与 match 都靠它）', changed: [] };
  const write = !!(opts && opts.write);
  const changed = [];
  const archPath = path.join(ROOT, REG.archParts);
  const partsBefore=read(REG.archParts);
  const arch=readJson(REG.archParts,()=>partsBefore);
  if (!Array.isArray(arch?.parts)) return {ok:false,why:'零件册无法核对，保留原件',changed:[]};
  const identity=registrationIdentity(file,o.id,arch.parts);
  if (!identity.ok) return identity;
  const {id}=identity;
  const suite=category==='suite';
  const prior=arch.parts.find(p=>p.id===id);
  let links;
  if (!suite && file.startsWith('scripts/lib/')) {
    const src=write ? read(file) : opts?.source ?? read(file);
    if (prior?.activation || require('./tenonrail-part-links.cjs').declared(src)) {
      if (prior && prior.entry!==file) return {ok:false,why:'直调登记须为单一库文件 '+file,changed:[]};
      try {links=require('./tenonrail-part-links.cjs').describe(ROOT,file,src);}
      catch(error){return {ok:false,why:error.message,changed:[]};}
    }
  }
  if (identity.registered && !links) {
    return { ok: true, skipped: true, why: '已在 arch-parts 在册（' + id + '），不重复登记；套件另走 tenonrail-suite-count --add',
      changed: [] };
  }
  if (suite) {
    return { ok: true, needSuiteCount: true,
      why: '套件走三道账：node scripts/tenonrail-suite-count.cjs --add ' + file + '（自动写 ci-subset/labels/run.cjs，比手工准）',
      changed: [] };
  }
  const kind = category==='machine-entry' ? 'machine' :
    category==='cli-tool' && file.startsWith('scripts/tenonrail-') ? 'tool' : 'part';
  const machine = String(o.machine || (kind === 'machine' ? id.replace(/^tenonrail-/, '').replace(/-machine$/, '') : 'all'));
  /* events：结构化事件订阅（调度处按它在事件点自动调 entry）——"登记即用"的落点。
     校验事件 id 必须注册在 dispatch.EVENTS，不认识的事件不许写（防拼错永远不被调）。 */
  let events = [];
  if (o.events) {
    const dispatch = require('./tenonrail-part-dispatch.cjs');
    events = String(o.events).split(/[,，\s]+/).filter(Boolean);
    const bad = events.filter(function (e) { return !dispatch.EVENTS[e]; });
    if (bad.length) return { ok: false, why: '未注册事件 ' + bad.join(',') + '（先往 dispatch.EVENTS 加）', changed: [] };
  }
  const entry = prior ? {...prior, name, provides} : { id: id, kind: kind, machine: machine, provides: provides, entry: file,
    triggers: String(o.triggers || '见分册手册；需要时 --match 查询本册'),
    events: events, call: o.call ? String(o.call) : '',
    deps: Array.isArray(o.deps) ? o.deps : [file], name: name };
  if(links)Object.assign(entry,links);
  const archDocRel='docs/鲁班锁技术手册.md';
  const archDoc=path.join(manualRoot(),archDocRel);
  let docBefore,doc;
  if(write || prior){
    docBefore=fs.readFileSync(archDoc,'utf8');
    try {
      doc=prior ? require('./tenonrail-part-links.cjs').refresh(docBefore,entry) :
        insertManual(docBefore,entry,links && require('./tenonrail-part-links.cjs').rows(entry));
    } catch(error){return {ok:false,why:error.message,changed:[]};}
    if(prior && doc===docBefore && JSON.stringify(entry)===JSON.stringify(prior))
      return {ok:true,skipped:true,entry,changed:[]};
  }
  if (write) {
    if(prior)Object.assign(prior,entry);
    else arch.parts.push(entry);
    arch.updated = new Date().toISOString().slice(0, 10);
    if(doc!==docBefore)changed.push('总纲 1b.2','总纲简表');
    require('./tenonrail-router-registry.cjs').projectPublicIntents('parts', arch);
    writeRegistration([
      { rel: REG.archParts, abs: archPath, original: partsBefore, next: JSON.stringify(arch, null, 2) + '\n' },
      { rel: archDocRel, abs: archDoc, original: docBefore, next: doc },
    ]);
    changed.unshift('arch-parts.json');
  } else {
    changed.push('arch-parts.json（预览）', '总纲 1b.2（预览）', '总纲简表（预览）');
  }
  return { ok: true, write: write, entry: entry, refreshed:!!prior, changed: changed,
    subscribed: events.length ? events : [],
    next: '第四处：把 ' + file + ' 写进所属机器的分册手册接入节（归哪台机要人判）；再跑 part-registry --check 与 part-duplicate --provides 自查'
      + (events.length ? '；已订阅事件 ' + events.join(',') + '，机器在这些事件点会自动调它（node scripts/lib/tenonrail-part-dispatch.cjs --event=<id> --fire）' : '') };
}

/**
 * 能力召回（2026-11-26 主人问"登记了就能用上吗"）：给需求词，从册里 provides/name/triggers
 * 找能干的零件，返回 entry + 调用线索。这是裁决里的"查询"环节（不是 NLP 调度器）：
 * 机器/agent 拿到线索自己去调，不由本件自动执行、不插调用链。
 */
function recall(query, opts) {
  const q = String(query || '').toLowerCase();
  const parts = loadPartsForRecall(opts);
  if (!q) return { ok: false, why: '缺需求词', hits: [] };
  const words = q.split(/[\s,，、]+/).filter(function (w) { return w.length >= 2; });
  const hits = parts.map(function (p) {
    const blob = [p.name || '', p.id || '', p.provides || '', p.triggers || '', p.entry || ''].join(' ').toLowerCase();
    const matched = words.filter(function (w) { return blob.indexOf(w) >= 0; });
    return { part: p, score: matched.length, matched: matched };
  }).filter(function (x) { return x.score > 0; })
    .sort(function (a, b) { return b.score - a.score; });
  return {
    ok: hits.length > 0,
    query: q,
    hits: hits.slice(0, 8).map(function (x) {
      return { id: x.part.id, name: x.part.name || '', provides: x.part.provides || '',
        entry: x.part.entry || '', triggers: x.part.triggers || '', machine: x.part.machine || '',
        score: x.score, matched: x.matched };
    }),
    why: hits.length ? '命中零件：按 entry/triggers 调；本件只召回线索，不自动执行（裁决：不做调度器）'
      : '无命中：确认不是已有能力后再新开；新零件记得 --register 登记',
  };
}
function loadPartsForRecall(opts) {
  const o = opts || {};
  if (Array.isArray(o.parts)) return o.parts;
  return readJson(REG.archParts).parts || [];
}

/**
 * 2026-12-05 主人令：零件名必须按功能取，不得带「鲁班锁/鲁班锁」品牌，不得是泛名。
 * rename 只改展示名/能力描述，不动 entry/id/事件；arch-parts 与总纲 1b.2 的行同笔改，
 * 走 writeRegistration（444 账本由它统一处理），失败不半写。
 */
function rename(id, newName, newProvides, opts) {
  const o = opts || {};
  const nid = String(id || '').trim();
  const name = String(newName || '').trim();
  if (!nid || !name) return { ok: false, why: '缺 id 或 name', changed: [] };
  if (!/[\u4e00-\u9fff]/.test(name)) return { ok: false, why: 'name 须含中文', changed: [] };
  if (/(?:鲁班锁|鲁班锁)/.test(name)) return { ok: false, why: 'name 不得带鲁班锁/鲁班锁品牌', changed: [] };
  const archPath = path.join(ROOT, REG.archParts);
  const arch = readJson(REG.archParts);
  if (!arch || !Array.isArray(arch.parts)) return { ok: false, why: '读不到 arch-parts', changed: [] };
  const ed = arch.parts.filter(function (x) { return x.id === nid; })[0];
  if (!ed) return { ok: false, why: '不在册：' + nid, changed: [] };
  const oldName = ed.name;
  if (!o.write) return { ok: true, preview: true, old: oldName, next: name, changed: [] };
  ed.name = name;
  if (newProvides) ed.provides = String(newProvides);
  arch.updated = new Date().toISOString().slice(0, 10);
  const partsBefore = fs.existsSync(archPath) ? fs.readFileSync(archPath, 'utf8') : null;
  const rowFrom = '| ' + oldName + ' `' + nid + '` |';
  const rowTo = '| ' + name + ' `' + nid + '` |';
  const archDocRel = 'docs/鲁班锁技术手册.md';
  const archDoc = path.join(manualRoot(), 'docs', path.basename(archDocRel));
  let docBefore = null;
  let docNext = null;
  try {
    docBefore = fs.readFileSync(archDoc, 'utf8');
    if (docBefore.indexOf(rowFrom) >= 0) docNext = docBefore.split(rowFrom).join(rowTo);
  } catch (e) { /* 手册读不到只改册 */ }
  require('./tenonrail-router-registry.cjs').projectPublicIntents('parts', arch);
  const files = [{ rel: REG.archParts, abs: archPath, original: partsBefore, next: JSON.stringify(arch, null, 2) + '\n' }];
  if (docNext) files.push({ rel: archDocRel, abs: archDoc, original: docBefore, next: docNext });
  writeRegistration(files);
  return { ok: true, old: oldName, name: name, changed: files.map(function (f) { return f.rel; }) };
}
/**
 * 给【已登记件】追加触发词（能力族标签）——rename 的同源范式。
 * 动机（2026-12-18 主人诊断）：能力册查不到整族（--match=省流 无匹配），
 * 而 register() 幂等跳过已登记件、auto-register claimed() 跳过，缺"补标签"正路。
 * 只改 arch-parts.json 的 triggers 字段，仍走 writeRegistration（444 解锁＋机器写账＋失败回滚）；
 * 幂等：词已在 triggers 里则不重复写。不新增常驻闸、不改机器行为。
 */
function tagTriggers(id, extra, opts) {
  const o = opts || {};
  const nid = String(id || '').trim();
  const words = String(extra || '').split(/[,，\s、]+/).filter(Boolean);
  if (!nid || !words.length) return { ok: false, why: '缺 id 或触发词', changed: [] };
  const archPath = path.join(ROOT, REG.archParts);
  const arch = readJson(REG.archParts);
  if (!arch || !Array.isArray(arch.parts)) return { ok: false, why: '读不到 arch-parts', changed: [] };
  const ed = arch.parts.filter(function (x) { return x.id === nid; })[0];
  if (!ed) return { ok: false, why: '不在册：' + nid, changed: [] };
  const before = String(ed.triggers || '');
  const add = words.filter(function (w) { return before.indexOf(w) < 0; });
  if (!add.length) return { ok: true, preview: !!o.write, unchanged: true, id: nid, triggers: before, changed: [] };
  const next = before ? (before + '；' + add.join('；')) : add.join('；');
  if (!o.write) return { ok: true, preview: true, id: nid, old: before, next: next, changed: [] };
  ed.triggers = next;
  arch.updated = new Date().toISOString().slice(0, 10);
  const partsBefore = fs.readFileSync(archPath, 'utf8');
  require('./tenonrail-router-registry.cjs').projectPublicIntents('parts', arch);
  writeRegistration([{ rel: REG.archParts, abs: archPath, original: partsBefore, next: JSON.stringify(arch, null, 2) + '\n' }]);
  return { ok: true, id: nid, old: before, triggers: next, changed: [REG.archParts] };
}
function renderWhere(c) {
  return [
    '零件登记处 → ' + c.rel,
    '  类别：' + c.id,
    '  为什么：' + c.why,
    '  该登记：' + (c.where.length ? c.where.join('；') : '（无需登记）'),
    '  谁判/怎么登记：' + (c.judge.length ? c.judge.join('；') : '（无）'),
    '  一键登记：node scripts/tenonrail-console.cjs 造零件 --exec --registry=parts --register=' + c.rel
      + ' --name="<全中文展示名>" --provides="<能力描述>" --write（套件用 tenonrail-suite-count --add）',
  ].join('\n');
}

function rollbackProof(){
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-register-'));
  try{
    const rel='regression/manifests/arch-parts.json',abs=path.join(root,rel);
    fs.mkdirSync(path.dirname(abs),{recursive:true});
    const original='{"parts":[]}';
    fs.writeFileSync(abs,original);
    try {
      writeRegistration([{rel,abs,original,next:'{"parts":[{}]}'},
        {rel:'docs/manual.md',abs:path.join(root,'docs/manual.md'),original:'missing',next:'new'}],root);
      return false;
    } catch(error){
      const ledger=require('./tenonrail-machine-ledger.cjs');
      const rows=ledger.readLedger(root).filter(r=>r.path===rel);
      return error.message==='登记原件已被另一窗口更新：docs/manual.md' &&
        fs.readFileSync(abs,'utf8')===original && rows.length===2 &&
        rows[0].hash!==rows[1].hash && rows[1].why==='write-rollback' &&
        rows[1].hash===ledger.hashOfText(original);
    }
  }finally{fs.rmSync(root,{recursive:true,force:true});}
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  ck('第二件失效时保留原始失败，登记册恢复及写账均可核实',rollbackProof());
  ck('决策表覆盖四类零件', ['cli-tool', 'lib-part', 'suite', 'machine-entry']
    .every(function (id) { return RULES.some(function (r) { return r.id === id; }); }));
  const lib = classify('scripts/lib/tenonrail-foo.cjs');
  const suite = classify('regression/local/foo-gate.cjs');
  const cli = classify('scripts/tenonrail-foo.cjs');
  ck('lib 零件 → arch-parts＋三处', lib.id === 'lib-part' && lib.where.some(function (w) { return /arch-parts/.test(w); }));
  ck('套件 → 三道账', suite.id === 'suite' && suite.judge.some(function (j) { return /suite-count/.test(j); }));
  ck('顶层 CLI → 工具册＋清扫', cli.id === 'cli-tool' && cli.where.some(function (w) { return /sweep-hosts/.test(w); }));
  ck('豁免必须有理由', EXEMPT.every(function (e) { return e.why && e.why.length >= 6; }));
  /* 变异自证：伪造一个不在册的 lib 路径，classify 仍给登记指引（证明 where 不是恒空） */
  ck('变异自证：新 lib 路径给出登记指引',
    classify('scripts/lib/tenonrail-brand-new-xyz.cjs').where.length > 0
    && classify('docs/random.md').where.length === 0);
  const reads = new Map();
  const realCheck = scanRegistration(rel => {
    reads.set(rel, (reads.get(rel) || 0) + 1);
    return read(rel);
  });
  ck('单次全盘核对每份登记册和调用方只读一次', reads.has(REG.archParts)
    && Array.from(reads.values()).every(n => n === 1));
  const missing = 'scripts/tenonrail-missing-registry-probe.cjs';
  const changed = scanRegistration(rel => rel === REG.archParts
    ? JSON.stringify({ parts: [{ id: 'probe', entry: missing }] }) : read(rel));
  ck('下一次全盘核对重新取证并检出新增幽灵', changed.ghosts.some(g => g.file === missing) && !changed.ok);
  ck('全盘核真扫 lib（不是空扫恒绿）',
    realCheck.scanned > 900 && realCheck.scanLibCount > 100);
  ck('单 owner 内部库有豁免证据', realCheck.internal.every(function (x) { return x.owner && x.file; })
    && (realCheck.internal.length > 0 || realCheck.covered > 0));
  for (const prefix of ['tenonrail-','tenonrail-']) {
    const path='scripts/lib/'+prefix+'registration-probe.cjs';
    const sample={file:path,name:'登记路径验证',provides:'验证前缀兼容'};
    const preview=register(sample,{});
    ck(prefix+'登记、分类与豁免一致',preview.ok && preview.entry?.id==='registration-probe' &&
      classify(path).id==='lib-part' && classify('scripts/'+prefix+'sample-machine.cjs').id==='machine-entry' &&
      classify('scripts/'+prefix+'sample.cjs').id==='cli-tool' && classify(path.replace('.cjs','-lib.cjs')).id==='exempt');
    ck(prefix+'同号异路径拒绝',!register({...sample,id:'part-registry'},{}).ok);
  }
  /* 自动登记：dry-run 不写真盘、幂等、拒无中文名 */
  const dry = register({ file: 'scripts/lib/tenonrail-dryrun-probe.cjs', name: '干跑探测', provides: '只测登记不落盘' }, {});
  ck('register dry-run 不落盘', dry.ok === true && dry.write !== true && /预览/.test(JSON.stringify(dry.changed)));
  ck('register 拒无中文名（判据⑦）', register({ file: 'scripts/lib/tenonrail-x.cjs', provides: 'x' }).ok === false);
  ck('register 已登记件幂等跳过', register({ file: 'scripts/lib/tenonrail-part-registry.cjs', name: '零件登记处', provides: 'x' }).skipped === true);
  ck('register 套件改指 suite-count --add',
    register({ file: 'regression/local/probe.cjs', name: '探测套件', provides: 'x' }).needSuiteCount === true);
  const evOk = register({ file: 'scripts/lib/tenonrail-evprobe.cjs', name: '事件探测', provides: 'x', events: 'plan-cut:after-apply' }, {});
  const evBad = register({ file: 'scripts/lib/tenonrail-evprobe2.cjs', name: '事件探测二', provides: 'x', events: 'bad:event' }, {});
  ck('register 订阅已注册事件/拒未知事件',
    evOk.ok === true && evOk.entry.events[0] === 'plan-cut:after-apply'
    && evBad.ok === false && /未注册事件/.test(evBad.why));
  /* 召回：给需求词能查到零件+entry，不执行（裁决：查询非调度） */
  const parts = [{ id: 'p1', name: '岛构建', provides: 'Vue 岛 tools 到 content 构建', entry: 'scripts/tenonrail-island-build.cjs', triggers: 'plan-cut apply 后' }];
  const rec = recall('岛 构建', { parts: parts });
  ck('recall 命中零件并带 entry/triggers', rec.ok === true && rec.hits[0].entry === 'scripts/tenonrail-island-build.cjs'
    && /plan-cut/.test(rec.hits[0].triggers) && /不自动执行/.test(rec.why));
  ck('recall 无命中给指路（不硬凑）', recall('zzz量子', { parts: parts }).ok === false);
  /* 补标签正路判据（2026-12-18） */
  ck('已登记件可补触发词(dry)', (function () {
    const r = tagTriggers('tenonrail-band-coldhot', '__probe__', {});
    return r.ok && r.preview === true && /__probe__/.test(r.next) && r.changed.length === 0;
  })());
  ck('不在册件补标签被拒', tagTriggers('no-such-part-xyz', '省流', {}).ok === false);
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

module.exports = { hasDirectLinks, scriptEntry, partId, entryPaths, registrationIdentity, ROOT: ROOT, RULES: RULES, EXEMPT: EXEMPT, classify: classify, scanFiles: scanFiles, rename: rename,
  claimed: claimed, check: check, register: register, recall: recall, tagTriggers: tagTriggers,
  renderWhere: renderWhere, selfCheck: selfCheck, runRegistration, syncScannedCatalog };

// 全册扫描只从本项目的实物重建，复用逐件登记的原件核对、记账与失败恢复。
function syncScannedCatalog(args, env=process.env) {
  const deny = why => {throw Object.assign(new Error('[BLOCKED] 造零件 --exec --scan --write：'+why),{code:'CATALOG_AUTH'});};
  if (!(args.length===2 && args.includes('--scan') && args.includes('--write'))) deny('仅接收扫描和写回');
  const grant=require('./tenonrail-console-gate.cjs').enterAction(ROOT,'tenonrail-part-catalog',args,env);
  if (!grant.ok) deny(grant.why);
  const catalog=require('./tenonrail-part-catalog.cjs');
  const rel='regression/manifests/arch-parts.json', abs=path.join(ROOT,rel);
  let original=null, book={};
  try {original=fs.readFileSync(abs,'utf8');} catch(err){if(err.code!=='ENOENT') throw err;}
  if (original!==null) {
    book=JSON.parse(original);
    if (!Array.isArray(book.parts)) throw Error('零件登记册缺少有效 parts，原件保留');
  }
  const parts=catalog.mergeScan();
  if (JSON.stringify(book.parts)!==JSON.stringify(parts)) {
    const output = {...book,updated:new Date().toISOString().slice(0,10),parts};
    require('./tenonrail-machine-ledger.cjs').writeTrackedJson(ROOT,rel,'tenonrail-part-registry','零件登记册',output,{expectedBefore:original});
  }
  return parts;
}

function runRegistration(argv) {
  if (argv.includes('--write') || argv.some(a=>a.startsWith('--registry='))) {
    const reason = text => {console.error('[BLOCKED] '+text);process.exit(7);};
    if (argv[0] !== '--registry=parts' || !argv.includes('--write')) reason('写登记走中控“造零件 --exec --registry=parts”');
    const grant = require('./tenonrail-console-gate.cjs').enterAction(ROOT,'tenonrail-part-catalog',argv);
    if (!grant.ok) reason('零件登记需要此次中控派发：'+grant.why);
    const keys = argv.map(a=>a.split('=',1)[0]);
    const allowed = ['--registry','--register','--tag','--name','--provides','--id','--machine','--triggers','--events','--call','--write'];
    const project = JSON.stringify(argv) === JSON.stringify(['--registry=parts','--sync-public-intents','--write']);
    const fromSource = argv.length === 3 && argv[1].startsWith('--from-source=') && argv[2] === '--write';
    const isTag = argv.some(a=>a.startsWith('--tag='));
    const manual = (argv.some(a=>a.startsWith('--register=')) || isTag)
      && argv.every(a=>a==='--write' || /^--[^=]+=.+$/.test(a)) && keys.every(k=>allowed.includes(k));
    if ((!project && !fromSource && !manual) || new Set(keys).size !== keys.length) reason('须点名一种登记动作，参数不得重复');
    // ★2026-12-20 主人令：D3 把"造零件先查册"从 agent 自觉变机器必做——
    // 登记时机器自动查册并把命中端上桌，agent 当场看到有没有可复用件，不必记得先 --match。
    // 只端上桌、不硬拦（命中词误伤大，语义判断仍归 agent），符合 9999 产生端灌输。
    if (manual) {
      const nm = argv.find(a=>a.startsWith('--name='))?.slice(7) || '';
      const tg = argv.find(a=>a.startsWith('--triggers='))?.slice(11) || '';
      const q = (nm + ' ' + tg).trim();
      if (q) {
        const cat = require('./tenonrail-part-catalog.cjs');
        const hits = cat.matchQuery(q).filter(p => p.id !== (argv.find(a=>a.startsWith('--id=')) || '').slice(5));
        console.log('[查册·机器必做] 造零件前本册命中 ' + hits.length + ' 件可复用：'
          + (hits.length ? hits.slice(0,8).map(p=>p.id+'('+p.name+')').join('、') : '无（确属新缺口）'));
      }
    }
    if (!project && !isTag) {
      const file = argv.find(a=>a.startsWith(fromSource?'--from-source=':'--register=')).split('=').slice(1).join('=');
      if (classify(file).rel!==file || (!scriptEntry(file) && classify(file).id!=='suite')) reason('登记对象必须是本项目内的零件或套件');
      const dest=path.join(ROOT,file);
      if (!fs.existsSync(dest) || path.relative(path.join(fs.realpathSync(ROOT),file),fs.realpathSync(dest))) reason('登记对象缺失或重定向');
      const version = require('node:child_process').spawnSync('git',['cat-file','blob','HEAD:'+file],{cwd:ROOT,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
      if (version.status !== 0 || version.stdout.replace(/\r\n/g,'\n') !== fs.readFileSync(dest,'utf8').replace(/\r\n/g,'\n')) reason('登记对象必须与项目的已提交原件一致');
      const invocation=argv.find(a=>a.startsWith('--call='))?.slice(7);
      if (invocation && invocation!=='node '+file && invocation!=='node '+file+' --self-check') reason('登记的调用只能指向同一零件');
      const events=argv.find(a=>a.startsWith('--events='))?.slice(9).split(/[,，\s]+/).filter(Boolean) || [];
      if (events.some(e=>!Object.hasOwn(require('./tenonrail-part-dispatch.cjs').EVENTS,e))) reason('存在未在项目登记的事件');
      if (fromSource) {
        const result=require('./tenonrail-part-auto-register.cjs').apply([file],{});
        console.log(JSON.stringify(result));process.exit(result.ok?0:3);
      }
    }
  }
  const val = function (n) {
    const eq = '--' + n + '=';
    for (let i = 0; i < argv.length; i += 1) { if (argv[i].indexOf(eq) === 0) return argv[i].slice(eq.length); if (argv[i] === '--' + n) return argv[i + 1] || ''; }
    return '';
  };
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[零件登记处] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.includes('--sync-public-intents')) {
    const abs = path.join(ROOT, REG.archParts);
    const original = fs.readFileSync(abs, 'utf8');
    const book = JSON.parse(original);
    const before = JSON.stringify(book);
    require('./tenonrail-router-registry.cjs').projectPublicIntents('parts', book);
    const newline = original.includes('\r\n') ? '\r\n' : '\n';
    const next = JSON.stringify(book) === before ? original : (JSON.stringify(book, null, 2) + '\n').replace(/\n/g, newline);
    if (argv.includes('--write')) writeRegistration([{rel: REG.archParts, abs, original, next}]);
    console.log(JSON.stringify({ changed: next !== original, entries: book.parts.filter(p => p.intents).map(p => [p.id, p.intents]) }));
    process.exit(0);
  }
  if (val('where')) { console.log(renderWhere(classify(val('where')))); process.exit(0); }
  if (val('recall')) {
    const r = recall(val('recall'));
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.some(function (a) { return a.indexOf('--tag=') === 0; })) {
    const r = tagTriggers(val('tag'), val('triggers'), { write: argv.indexOf('--write') >= 0 });
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--register') >= 0 || argv.some(function (a) { return a.indexOf('--register=') === 0; })) {
    const r = register({ file: val('register'), name: val('name'), provides: val('provides'),
      machine: val('machine'), id: val('id'), triggers: val('triggers'),
      events: val('events'), call: val('call') }, { write: argv.indexOf('--write') >= 0 });
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--check') >= 0) {
    const r = check();
    console.log('[零件登记处] 扫 ' + r.scanned + ' 件，在册 ' + r.covered + '，孤儿 ' + r.orphans.length + '，幽灵 ' + r.ghosts.length);
    r.orphans.slice(0, 10).forEach(function (x) { console.log('  [孤儿] ' + x.file + '（' + x.rule + '）→ ' + x.where.join('；')); });
    r.ghosts.slice(0, 10).forEach(function (x) { console.log('  [幽灵] ' + x.owner + ' → ' + x.file); });
    if (r.hint) console.log('  ' + r.hint);
    process.exit(r.ok ? 0 : 1);
  }
  console.log('用法：--where=<路径> | --sync-public-intents [--write] | --check | --self-check（--register 由各册 --add/--write 承担，见 where 输出）');
}

if (require.main === module) runRegistration(process.argv.slice(2));
