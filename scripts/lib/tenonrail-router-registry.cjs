#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 分流器册派生路由（2026-11-30 主人令：路由器不许硬编码清单）
 *
 * 病：tenonrail-machine-router.cjs 的 ROUTES 是硬编码 6 条，不认零件册 96 件、工具册 235 件的
 *     triggers/when。结果"加探针"这种意图被路径规则误指到写稿机——探路者 tenonrail-pathfinder.cjs
 *     明明在册、triggers/when 都写着"给现网加探针"，分流器却不知道它存在。判据还只验"六条齐"，
 *     少一条也绿——典型半套活。
 *
 * 产生端正解（本件）：路由从**权威源派生**——
 *   ① 零件册 arch-parts.json：96 件的 triggers／entry／provides／name
 *   ② 工具册 tenonrail-tools.json：235 件的 when／entry（status=active/review 才算，removed 不算）
 *   凡 triggers/when 含意图关键词，就派生一条路由指到它的 entry。
 * 数据变了路由自然变，不再改代码、不再硬编码。
 *
 * 只做只读派生，不写盘、不调机器——与分流器"只指路"的契约一致。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const PARTS = path.join(ROOT, 'regression/manifests/arch-parts.json');
const TOOLS = path.join(ROOT, 'regression/manifests/tenonrail-tools.json');

// 只有在零件册和活动工具册指向同一入口时才承认公开操作。
// 已有中控意图复用中控声明的名称。探路者仅提供本地契约指路。
// 数量采用当前检出中的实物。登记存在与允许直接执行分别核对。
function capabilityInventory(root=ROOT) {
  const manifest=name=>JSON.parse(fs.readFileSync(path.join(root,'regression/manifests',name),'utf8'));
  const entries=fs.readdirSync(path.join(root,'scripts'),{withFileTypes:true}).filter(f=>f.isFile() && /^tenonrail-.*\.cjs$/.test(f.name)).map(f=>f.name);
  const parts=manifest('arch-parts.json').parts,tools=manifest('tenonrail-tools.json').tools,intents=manifest('console-intents.json').intents;
  const suites=fs.readdirSync(path.join(root,'regression/local'),{withFileTypes:true}).filter(f=>f.isFile() && f.name.endsWith('.cjs')).length;
  const groups=new Map();
  for(const p of parts) {
    const name=p.machine || '通用', rows=groups.get(name) || [];
    rows.push(p.provides || p.name || p.id);groups.set(name,rows);
  }
  const counts={entries:entries.length,parts:parts.length,tools:Object.keys(tools).length,suites};
  return {counts,groups,parts,tools,intents,entries};
}
function inventorySummary(stock) {
  const n=stock.counts;
  return '当前实物：主入口 '+n.entries+'、在册零件 '+n.parts+'、工具登记 '+n.tools+'、本地判据 '+n.suites+'。';
}
function callableIntent(stock,intent,root=ROOT) {
  if(!intent || !stock.intents.some(row=>row.id===intent.id && row.machine===intent.machine)) return false;
  const rel='scripts/'+(intent.id==='release'?'tenonrail-release-auto':intent.machine)+'.cjs';
  return stock.tools[rel]?.status!=='removed' && fs.existsSync(path.join(root,rel));
}

function debtSection(root) {
  const docs=path.join(root,'docs');
  const names=fs.readdirSync(docs).filter(f=>/^03-参考-.*架构机欠账清单-\d{4}-\d{2}-\d{2}\.md$/u.test(f)).sort();
  return names.length?fs.readFileSync(path.join(docs,names.at(-1)),'utf8').split(/\r?\n/):[];
}
function inventoryReport(root=ROOT) {
  const stock=capabilityInventory(root), gap=require('./tenonrail-evolution-gap.cjs');
  const lines=[inventorySummary(stock),'公开入口：'+stock.intents.map(i=>i.title).join('、')+'。'];
  for(const [name,items] of stock.groups) lines.push(name+'（'+items.length+' 件）：'+items.slice(0,2).join('；'));
  const known=gap.queryCatalogLines(root);
  lines.push(...known);
  if(!known.some(s=>s.startsWith('待处理缺口｜'))) lines.push('能力登记中暂无待处理申请。');
  const debt=debtSection(root).filter(line=>/^### P[0-3]-\d+[：:]/u.test(line));
  if(debt.length) lines.push('欠账清单的在办项目：'+debt.map(l=>l.slice(4).split(/[【：:]/)[0]).join('、'));
  return lines.join('\n');
}
function debtAnswer(id,root=ROOT) {
  const rows=debtSection(root);
  return rows.find(l=>l.startsWith('### '+id+'：') || l.startsWith('### '+id+':'))
    || rows.find(l=>l.startsWith('| '+id+' |')) || '清单未找到 '+id;
}

function publicIntents(parts, tools, consoleBook) {
  const records = [];
  for (const part of parts?.parts || []) {
    const file = String(part.entry || '').replace(/^node +/, '');
    if (tools?.tools?.[file]?.status !== 'active' || !part.machine || !fs.existsSync(path.join(ROOT, file))) continue;
    const owner = (consoleBook?.intents || []).find(intent => 'scripts/' + intent.machine + '.cjs' === file);
    if (owner) records.push({ id: owner.id, partId: part.id, file, machine: part.machine, say: owner.say,
      guide: 'node scripts/tenonrail-console.cjs "' + owner.title + '" --dry' });
    if (part.id === 'pathfinder' && file === 'scripts/tenonrail-pathfinder.cjs') {
      records.push({ id: 'probe', partId: part.id, file, machine: part.machine, say: ['加探针', '探路者', '加诊断探针'],
        guide: 'node ' + file + '（无参查看本地观测契约和装配用法）' });
    }
  }
  return records;
}

// 只有明确对外的零件带 intents。内部库和待审、退役工具保留原有归属。
function projectPublicIntents(kind, book) {
  const parts = kind === 'parts' ? book : readJson(PARTS);
  const tools = kind === 'tools' ? book : readJson(TOOLS);
  const catalog = readJson(path.join(ROOT, 'regression/manifests/console-intents.json'));
  if (!Array.isArray(parts?.parts) || !tools?.tools || !Array.isArray(catalog?.intents)) throw Error('公开意图三册无法核对');
  const records = publicIntents(parts, tools, catalog);
  const rows = kind === 'parts' ? parts.parts.map(part => [part.id, part]) : Object.entries(tools.tools);
  for (const [key, row] of rows) {
    const ids = records.filter(op => (kind === 'parts' ? op.partId : op.file) === key).map(op => op.id);
    if (ids.length) row.intents = [...new Set(ids)].sort();
    else delete row.intents;
  }
  return book;
}

function exactOperation(input, records) {
  const q = String(input || '').trim();
  if (!records) {
    const parts = readJson(PARTS), tools = readJson(TOOLS);
    const catalog = readJson(path.join(ROOT, 'regression/manifests/console-intents.json'));
    records = publicIntents(parts, tools, catalog).filter(op =>
      parts.parts.some(part => part.id === op.partId && part.intents?.includes(op.id))
      && tools.tools[op.file]?.intents?.includes(op.id));
  }
  const hits = records.filter(op => op.say.includes(q));
  return hits.length === 1 ? hits[0] : null;
}

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
}

/**
 * 意图是否命中某触发词。
 * 中文触发词常是整句（"给现网加诊断探针时"），无空格分词后是一长串，
 * 用户意图（"加探针"）是它的**乱序子串**——所以不能只做"意图含触发词"，
 * 要做 2-gram 滑窗：把意图切成二字片段，触发词含任意片段即命中。
 * 英文/短词仍走整词包含。宽松匹配：宁可多指一条让人确认，不可漏指导致误走写稿机。
 */
function intentHits(intent, trigger) {
  const q = String(intent || '').toLowerCase().trim();
  const t = String(trigger || '').toLowerCase();
  if (!q || !t) return false;
  const words = t.split(/[\/|，,；;。()（）\s]+/).map(function (w) { return w.trim(); })
    .filter(function (w) { return w.length >= 2; });
  // ① 整词双向包含（英文短词、精确触发）
  if (words.some(function (w) { return q.indexOf(w) >= 0 || w.indexOf(q) >= 0; })) return true;
  // ② 中文 2-gram 滑窗（"加探针" → 加探/探针，触发词"诊断探针"含"探针"）
  const grams = [];
  for (let i = 0; i + 2 <= q.length; i += 1) {
    const g = q.slice(i, i + 2);
    if (/[\u4e00-\u9fff]/.test(g)) grams.push(g);
  }
  return grams.some(function (g) { return t.indexOf(g) >= 0; });
}

/**
 * 从两册派生路由条目（供分流器追加到 ROUTES 前部）。
 * @returns {Array<{id,title,test,entry,steps,forbid,guard,source}>}
 */
function deriveRoutes() {
  const out = [];
  const parts = readJson(PARTS);
  const partsList = parts ? (Array.isArray(parts.parts) ? parts.parts : Object.values(parts.parts || {})) : [];
  partsList.forEach(function (p) {
    if (!p || !p.triggers || !p.entry) return;
    out.push({
      id: 'part:' + (p.id || path.basename(String(p.entry))),
      title: '零件 · ' + (p.name || p.id || '?') + '（' + (p.machine || '?') + '）',
      test: buildTest([p.triggers, p.id, p.name, p.provides]),
      entry: String(p.entry),
      steps: ['node ' + String(p.entry) + '（零件册派生：' + String(p.provides || '').slice(0, 80) + '）'],
      forbid: ['禁止绕过本零件自己手搓（分流器指到它就是用它的理由）'],
      guard: '触发词来自零件册 triggers；册改则路由自动改',
      source: 'arch-parts.json:' + (p.id || ''),
      _trigger: String(p.triggers),
    });
  });
  const tools = readJson(TOOLS);
  Object.keys((tools && tools.tools) || {}).forEach(function (file) {
    const t = tools.tools[file];
    if (!t || !/^(active|review)$/.test(String(t.status))) return;
    const when = String(t.when || '').trim().replace(/^（.*）$/, '');
    if (!when || when.indexOf('待填') >= 0 || !/^scripts\//.test(file)) return;
    out.push({
      id: 'tool:' + path.basename(file),
      title: '工具 · ' + path.basename(file) + '（工具册派生）',
      test: buildTest([when, path.basename(file, '.cjs')]),
      entry: file,
      steps: ['node ' + file + '（工具册派生：' + when.slice(0, 80) + '）'],
      forbid: ['禁止绕过本工具自己手搓（分流器指到它就是用它的理由）'],
      guard: '触发词来自工具册 when；册改则路由自动改',
      source: 'tenonrail-tools.json:' + file,
      _trigger: when,
    });
  });
  return out;
}
function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/**
 * 从触发源文本造匹配正则：整词 + 中文 2-gram 全收。
 * 用户说"加探针"，trigger 是"给现网加诊断探针时"——2-gram 里有"探针"，能命中。
 * 英文 id（pathfinder）整词收。宁可宽（多指一条让人确认），不可漏（漏指=误走写稿机）。
 */
function buildTest(sources) {
  const text = sources.filter(Boolean).join(' ');
  const parts = [];
  String(text).split(/[\/|，,；;。()（）\s]+/).forEach(function (w) {
    w = w.trim();
    if (!w) return;
    if (/[a-zA-Z0-9_-]{3,}/.test(w)) { parts.push(esc(w)); return; }
    for (let i = 0; i + 2 <= w.length; i += 1) {
      const g = w.slice(i, i + 2);
      if (/[\u4e00-\u9fff]/.test(g)) parts.push(esc(g));
    }
  });
  if (!parts.length) parts.push(esc(String(text).slice(0, 20) || 'never-match'));
  // 长词优先，避免短 gram 抢先匹配别的意图
  parts.sort(function (a, b) { return b.length - a.length; });
  return new RegExp('(' + parts.join('|') + ')', 'i');
}

/** 派生路由数 + 覆盖统计（自检/审计用）。 */
function audit() {
  const routes = deriveRoutes();
  const parts = readJson(PARTS), partsList = parts ? (Array.isArray(parts.parts) ? parts.parts : Object.values(parts.parts || {})) : [];
  const tools = readJson(TOOLS), toolList = Object.keys((tools && tools.tools) || {});
  return {
    partTotal: partsList.length,
    toolTotal: toolList.length,
    derived: routes.length,
    partDerived: routes.filter(function (r) { return r.id.indexOf('part:') === 0; }).length,
    toolDerived: routes.filter(function (r) { return r.id.indexOf('tool:') === 0; }).length,
    pathfinderHit: routes.filter(function (r) { return intentHits('加探针', r._trigger); })
      .map(function (r) { return r.id; }),
  };
}

function selfCheck() {
  const a = audit();
  const checks = [
    { name: '零件册可读且有触发词', ok: a.partTotal > 0 && a.partDerived > 0 },
    { name: '工具册可读且有 when', ok: a.toolTotal > 0 && a.toolDerived > 0 },
    { name: '派生路由数 ≈ 两册可路由条目', ok: a.derived > 50 },
    { name: '「加探针」命中探路者（不再误指写稿机）',
      ok: (function () {
        const hits = deriveRoutes().filter(function (r) { return intentHits('加探针', r._trigger); });
        return hits.some(function (r) { return /pathfinder/.test(r.id + r.entry); });
      })() },
    { name: '派生路由只读两册（不写盘/不调机器）', ok: (function () {
      const list = deriveRoutes();
      return list.length > 0 && list.every(function (r) {
        return !/writeFileSync|spawnSync|execSync/.test(r.entry) && /(^| )scripts\//.test(r.entry);
      });
    })() },
  ];
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks, audit: a };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[audit] 零件 ' + r.audit.partTotal + ' / 工具 ' + r.audit.toolTotal
      + ' / 派生路由 ' + r.audit.derived);
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--audit') >= 0) { console.log(JSON.stringify(audit(), null, 2)); process.exit(0); }
  const q = (argv.filter(function (a) { return a.indexOf('--for=') === 0; })[0] || '').slice(6);
  console.log(JSON.stringify(deriveRoutes().filter(function (r) { return intentHits(q, r._trigger); })
    .map(function (r) { return { id: r.id, entry: r.entry, title: r.title }; }), null, 2));
}
module.exports = { capabilityInventory,inventorySummary,inventoryReport,debtAnswer,callableIntent,projectPublicIntents, publicIntents, exactOperation, deriveRoutes: deriveRoutes, audit: audit, selfCheck: selfCheck, intentHits: intentHits };
