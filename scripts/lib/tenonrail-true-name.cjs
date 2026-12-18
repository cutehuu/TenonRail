#!/usr/bin/env node
'use strict';
/**
 * 全册真名解析器（2026-12-03 主人令：几百个机器/零件/工具都要用真实名称，不许钉特例）
 * 主人纠正：只钉三个名字是"用特例掩盖机器能力没有真实覆盖"。
 * 查真名默认正路：按实物反查 byThing(thing) / --reverse=<实物>，产出端真名优先。
 * 本件把散在册里的真名聚合成单一真相源，提供 lookup(word)——
 * 回答"我说的这个词，是不是某个机器/零件/工具/意图的真名？真名是什么？"
 * 覆盖：零件册 126（name/id/provides/entry）、工具册 237（文件名）、意图表 8（title/id）、
 *       以及手册/代码头注里的专门叫法（施工口/直写者等，从实物注释登记）。
 * 只读解析，不改零件、不造名字——查无就如实说查无。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

const M = 'regression/manifests/arch-parts.json';
const T = 'regression/manifests/tenonrail-tools.json';
const I = 'regression/manifests/console-intents.json';

/** 手册/代码头注里已实存的专门叫法（真名，非自造）——值是真名所指的实物。 */
const CANONICAL = {
  '施工口': { real: '施工口', thing: 'scripts/lib/tenonrail-edit-guard.cjs', kind: '闸面', from: '技术手册§3.5 / tenonrail-edit-guard.cjs 头注' },
  '直写者': { real: '直写者', thing: 'scripts/lib/tenonrail-machine-edit.cjs', kind: '产出端', from: 'tenonrail-machine-edit.cjs:228 自称' },
  '直写口': { real: '直写口', thing: 'scripts/lib/tenonrail-machine-edit.cjs', kind: '产出端（12-01 主人令，与直写者同指）', from: 'tenonrail-edit-guard.cjs:525' },
  'stdin': { real: 'stdin', thing: '直写者 tenonrail-machine-edit 的入参方式（--content/--file/stdin 之一）', kind: '入参', from: 'tenonrail-machine-edit.cjs:628-647' },
  '探路者': { real: '探路者', thing: 'scripts/tenonrail-pathfinder.cjs', kind: '零件·探针绿色通道', from: '零件册 pathfinder' },
};

function readJson(rel) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch (e) { return null; }
}
function baseName(p) { return String(p).split(/[\\/]/).pop(); }

/** 全册索引：词 → [{real, thing, kind, from}]。单一真相源，按需构建带缓存。 */
let INDEX = null;
function buildIndex() {
  if (INDEX) return INDEX;
  const idx = Object.create(null);
  function add(word, real, thing, kind, from) {
    const w = String(word || '').trim();
    if (!w || (idx[w] || []).some(function (x) { return x.real === real && x.thing === thing; })) return;
    (idx[w] = idx[w] || []).push({ real: real, thing: thing, kind: kind, from: from });
  }
  for (const word of ['鲁班锁', 'TenonRail', '架构机', '架构进化机']) {
    add(word, '鲁班锁', 'docs/鲁班锁技术手册-2026-12-09.md', '整套系统', '总纲名词表');
  }
  /* 零件册 */
  const parts = readJson(M) || {};
  (parts.parts || []).forEach(function (p) {
    add(p.name, p.name, p.entry || p.id, '零件', '零件册 name');
    add(p.id, p.name || p.id, p.entry || p.id, '零件 id', '零件册 id');
    (p.provides || '').split(/[、,，/]/).map(function (s) { return s.trim(); }).filter(function (s) { return s.length >= 2 && s.length <= 12; })
      .forEach(function (s) { add(s, p.name || p.id, p.entry || p.id, '零件能力', '零件册 provides'); });
  });
  /* 工具册：路径与文件名都是真名 */
  const tools = readJson(T) || {};
  Object.keys(tools.tools || {}).forEach(function (rel) {
    add(baseName(rel), baseName(rel), rel, '工具', '工具册键');
    add(rel, baseName(rel), rel, '工具路径', '工具册键');
  });
  /* 意图表 */
  const intents = readJson(I) || {};
  (intents.intents || []).forEach(function (it) {
    add(it.title, it.title, it.machine || it.id, '意图', '意图表 title');
    add(it.id, it.title, it.machine || it.id, '意图 id', '意图表 id');
  });
  /* 手册/代码头注的专门叫法 */
  Object.keys(CANONICAL).forEach(function (k) {
    const c = CANONICAL[k];
    add(k, c.real, c.thing, c.kind, c.from);
  });
  INDEX = idx;
  return idx;
}

/** 查一个词是不是真名；返回 {ok, word, hits:[...]}。查无如实说查无，不猜测。 */
function lookup(word) {
  const idx = buildIndex();
  const w = String(word || '').trim();
  const hits = idx[w] || [];
  return { ok: hits.length > 0, word: w, hits: hits };
}
/** 批量查：把一段表述里的候选词（调用方给）逐个查，返回未入册的词——供"表述前先查真名"。 */
function checkWords(words) {
  return (words || []).map(function (w) {
    const r = lookup(w);
    return { word: w, ok: r.ok, real: r.hits.length ? r.hits[0].real : '', kind: r.hits.length ? r.hits[0].kind : '查无' };
  });
}
function intentName(intent) {
  const hit = lookup(intent.id).hits.find(row => row.kind === '意图 id' && row.real === intent.title && row.thing === intent.machine);
  if (!hit) throw Error('意图名称与登记不符：' + intent.id);
  return hit.real;
}
/* 反查：给实物（文件路径/零件id/已知真名），列出它在册的全部真名，产出端优先。
   查真名的默认正路是"按实物反查"，不是"拿自己想当然的词去验合法性"。 */
const KIND_RANK = ['产出端', '产出端（12-01 主人令，与直写者同指）', '闸面', '零件', '零件 id', '零件能力', '工具', '工具路径', '意图', '意图 id', '入参', '整套系统'];
function sameThing(a, b) {
  const norm = s => String(s || '').replace(/\\/g, '/').replace(/^(?:scripts\/)?(?:lib\/)?/, '').replace(/\.cjs$/, '').trim();
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  // thing 可能带描述（如 stdin 的 thing），用包含关系兜
  return x.length >= 4 && y.length >= 4 && (x.indexOf(y) >= 0 || y.indexOf(x) >= 0);
}
function byThing(q) {
  const idx = buildIndex();
  const key = String(q || '').trim();
  if (!key) return { ok: false, thing: key, names: [] };
  // q 若本身是册内词，取它的 thing 作为实物键
  const seeds = [];
  (idx[key] || []).forEach(function (h) { seeds.push(h.thing); });
  if (!seeds.length) seeds.push(key);
  const seen = Object.create(null);
  const names = [];
  Object.keys(idx).forEach(function (word) {
    (idx[word] || []).forEach(function (h) {
      if (!seeds.some(function (s) { return sameThing(s, h.thing); })) return;
      const k = word + '|' + h.kind;
      if (seen[k]) return;
      seen[k] = true;
      names.push({ word: word, real: h.real, kind: h.kind, from: h.from });
    });
  });
  names.sort(function (a, b) {
    const ra = KIND_RANK.indexOf(a.kind), rb = KIND_RANK.indexOf(b.kind);
    if (ra !== rb) return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb);
    return a.word.localeCompare(b.word);
  });
  return { ok: names.length > 0, thing: key, names: names };
}
function size() { return Object.keys(buildIndex()).length; }

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('全册索引覆盖数百词（非三词特例）', size() > 300);
  ck('施工口入册（闸面）', lookup('施工口').ok && /tenonrail-edit-guard/.test(lookup('施工口').hits[0].thing));
  ck('直写者入册（产出端）', lookup('直写者').ok && /tenonrail-machine-edit/.test(lookup('直写者').hits[0].thing));
  ck('stdin入册（入参）', lookup('stdin').ok && lookup('stdin').hits[0].kind === '入参');
  ck('零件真名入册（岛构建）', lookup('岛构建').ok);
  ck('工具文件名入册', lookup('tenonrail-console.cjs').ok);
  ck('意图真名入册（发版）', lookup('发版').ok);
  const sample = {id:'release', title:'发版', machine:'deploy-orchestrator'};
  ck('输出前从意图册解析真实名称', intentName(sample) === '发版');
  let refused = false;
  try { intentName({ ...sample, title:'自造的发版名称' }); } catch { refused = true; }
  ck('同一意图换成自造名称时拒绝表述', refused);
  ck('查无如实说查无', lookup('这个名词绝对不存在xyzzy').ok === false);
  ck('批量查返回未入册词', checkWords(['直写者', '自造词xyzzy']).some(function (r) { return !r.ok; }));
  const rev = byThing('scripts/lib/tenonrail-machine-edit.cjs');
  ck('反查直写者实物能列出真名', rev.ok && rev.names.some(x => x.word === '直写者'));
  ck('反查产出端排在零件id前', rev.names.findIndex(x => x.kind === '产出端') < rev.names.findIndex(x => x.kind === '零件 id'));
  ck('按零件id反查也能回到直写者', byThing('machine-edit').names.some(x => x.word === '直写者'));
  return { ok: t.every(function (x) { return x[1]; }), checks: t, size: size() };
}
function main() {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]); });
    console.log('[全册真名] ' + (r.ok ? '全绿' : '有红') + '（索引 ' + r.size + ' 词）');
    process.exit(r.ok ? 0 : 1);
  }
  const revArg = process.argv.find(function (a) { return a.indexOf('--reverse=') === 0; });
  if (revArg) { console.log(JSON.stringify(byThing(revArg.slice('--reverse='.length)), null, 2)); process.exit(0); }
  const words = process.argv.slice(2).filter(function (a) { return a.indexOf('--') !== 0; });
  console.log(JSON.stringify(words.length ? checkWords(words) : { indexed: size() }, null, 2));
}
module.exports = { intentName, lookup: lookup, checkWords: checkWords, byThing: byThing, buildIndex: buildIndex, size: size, selfCheck: selfCheck, CANONICAL: CANONICAL };
if (require.main === module) main();
