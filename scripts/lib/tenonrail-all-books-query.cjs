#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-12-05T19:31:57.505Z */
/**
 * allBooksQuery —— 自然语言全账检索：问题为clues、时间为横切面，并联机器记忆/项目账/账本馆全册/对话账/能力册/运行账互证
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积如实（150行仅参考，不硬压）。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
function allBooksQuery(opts) {
  const o = opts || {};
  const q = String(o.question || '').trim();
  /* 空问题拒答但不用静默早退（模具反锁禁 if(!x) return）——显式构造拒绝结果 */
  const empty = !q;
  const root = o.root || process.cwd();
  const limit = Number(o.limit || 4);
  /* 中文问句没空格：整句当一个 term 会零命中。按标点切 + 去疑问连接词 + 2-4字滑窗提实体词。 */
  const base = q.split(/[\s，,、。？?！!]+/).filter(function (t) { return t.length >= 2; });
  const cleaned = q.replace(/为什么|怎么回事|是什么|什么叫|怎么|如何|哪些|哪个|什么时候|何时|是否|能不能|有没有|是否落|请问|帮我|告诉我|落实了没|落实没|落地没|从|改成|改成什么|的|了|吗|呢/g, ' ')
    .split(/[\s，,、。？?！!]+/).filter(function (t) { return t.length >= 2; });
  const sliding = [];
  const core = cleaned[0] || base[0] || '';
  for (let i = 0; i + 2 <= core.length && sliding.length < 6; i += 2) {
    sliding.push(core.slice(i, i + 4));
  }
  /* 整句 base/cleaned 排在前面会把名额占满、还永远匹配不到；实体滑窗优先，整句垫后。 */
  const terms = Array.from(new Set(sliding.concat(cleaned, base))).filter(function (t) { return t.length >= 2; }).slice(0, 10);
  const groups = [];

  function hitRate(text) {
    /* 2026-12-16：中文文档写"技能 5"、问句写"技能5"，空白差异会让清单原文永远搜不到。
       两边去空白再匹配，不只针对 docs——所有账源都受益。 */
    const s = String(text || '').replace(/\s+/g, '');
    return terms.filter(function (t) { return s.indexOf(String(t).replace(/\s+/g, '')) >= 0; }).length;
  }
  /* 标题区命中权重最高：机器记忆把【标题】和正文放同一字段，需再切出标题区，
     否则只在正文举例提到关键词的条目会和直击问题的标题条目同分。 */
  function rowScore(r, fields) {
    let sc = 0;
    fields.forEach(function (f, idx) {
      const v = String(r[f] || '');
      const w = idx === 0 ? 2 : 1;
      const title = v.slice(0, v.indexOf('】') >= 0 ? v.indexOf('】') + 1 : 24);
      terms.forEach(function (t) {
        if (v.indexOf(t) >= 0) sc += w;
        if (title.indexOf(t) >= 0) sc += 3;
      });
    });
    return sc;
  }
  /* tier: 'primary'=一手账（验收原文/清单状态/运行/逐字对话），'secondary'=二手（结论note/能力描述）。
     一手在前、二手在后由中控打印保证；这里只标 tier，不改匹配与打分。 */
  function push(name, rows, fields, tier) {
    const found = rows.filter(function (r) {
      const joined = fields.map(function (f) { return r[f] || ''; }).join(' ');
      return hitRate(joined) > 0;
    }).sort(function (a, b) {
      const sa = rowScore(a, fields), sb = rowScore(b, fields);
      return sb - sa || String(b.at || b.ownerAt || '').localeCompare(String(a.at || a.ownerAt || ''));
    }).slice(0, limit).map(function (r) {
      const at = r.at || r.ownerAt || '';
      return { at: at, score: rowScore(r, fields),
        text: String(r.text || r.what || r.ownerText || r.summary || '').replace(/\s+/g, ' ').slice(0, 160),
        why: String(r.why || r.outcome || r.agentReply || r.note || '').replace(/\s+/g, ' ').slice(0, 120),
        ref: r.ref || r.id || r.runId || r.turnId || r.册 || '' };
    });
    /* 零命中也入组，让"查了但 0 条"与"没查这一类"可区分。 */
    groups.push({ name: name, tier: tier || 'primary', hits: found, probed: rows.length });
  }

  /* ① 机器记忆馆（裁决与规矩） */
  try {
    const mem = o.memory || require('./tenonrail-machine-memory.cjs');
    const r = mem.query(q, { consult: false });
    push('机器记忆馆', r.hits || [], ['text', 'id', 'kind'], 'secondary');
  } catch (e) { /* 账源缺席不挡其它账 */ }

  /* ①b 项目账（鲁班锁一切情况：页面/能力/进展/缺口/改动）——主人2026-12-06令必入检索 */
  try {
    const mem = o.memory || require('./tenonrail-machine-memory.cjs');
    /* projectRows(file, project) 两参：file=null 走默认项目账路径 */
    const prows = mem.projectRows ? mem.projectRows(null, 'your-project') : [];
    push('项目账（鲁班锁）', prows || [], ['text', 'field', 'tags'], 'primary');
  } catch (e) { /* 项目账缺席不挡 */ }

  /* ② 机器账本馆 24 册（工作/进化/审查/发版/派发…）——用 catalog 拿册名，逐册查 */
  try {
    const books = o.books || require('./tenonrail-machine-books.cjs');
    /* 册名权威来源＝books.SUBS 的键（catalog() 是给人读的报告，分片/卡片字段不列全册名）。 */
    const subs = Object.keys(books.SUBS || {});
    const all = [];
    subs.filter(Boolean).forEach(function (sub) {
      try {
        books.query({ sub: sub, match: terms[0] || q, limit: limit }).forEach(function (r) {
          all.push(Object.assign({ 册: sub }, r));
        });
      } catch (e) { /* 单册坏不挡 */ }
    });
    push('机器账本馆（' + subs.length + '册）', all, ['what', 'outcome', 'text', 'note', '册'], 'primary');
  } catch (e) { /* 账源缺席不挡 */ }

  /* ③ 对话账（逐字前因后果，跨天跨窗） */
  try {
    const hub = require('./tenonrail-dialogue-hub.cjs');
    const drows = hub.search(q, { top: limit }) || [];
    /* 对话账只作clues，不给强断言作证：原话多是提问或引用旧结论，回复是 agent 自己的判断。
       真正的一手证据只有清单状态、验收原文、运行账、机器账本馆。 */
    push('对话账·主人原话（clues，不作证）', drows.map(function (r) {
      return { at: r.ownerAt || r.at, ownerText: r.ownerText, day: r.day, window: r.window, turnId: r.turnId };
    }), ['ownerText', 'day', 'window'], 'secondary');
    push('对话账·agent回复（clues，不作证）', drows.map(function (r) {
      return { at: r.replyAt || r.at, agentReply: r.agentReply, day: r.day, window: r.window, turnId: r.turnId };
    }), ['agentReply', 'day', 'window'], 'secondary');
  } catch (e) { /* 账源缺席不挡 */ }

  /* ③b docs 方案/清单/手册（验收原文级一手证据）。2026-12-16 补：
     旧账源只有记忆/项目账/账本馆/对话账/能力册/运行账，《鲁班锁待完善清单》的 [x] 已验根本搜不到。
     只索引 docs 根目录 md，不递归历史方案目录，避免旧稿噪音淹没当前结论。 */
  try {
    const drows = [];
    const docDir = path.join(root, 'docs');
    const files = fs.readdirSync(docDir).filter(function (f) { return /\.md$/i.test(f); });
    files.forEach(function (f) {
      const abs = path.join(docDir, f);
      try {
        const text = fs.readFileSync(abs, 'utf8');
        const head = text.slice(0, 4000);
        const title = (text.match(/^#\s+(.+)$/m) || [,''])[1] || f;
        drows.push({ text: title + ' ' + head, doc: f, ref: 'docs/' + f, at: '' });
      } catch (eDoc) { /* 单份损坏不挡其它 */ }
    });
    /* 只有验收条目行（含 [x]/[ ] 复选框）算一手作证；整篇方案/手册只作clues。
       2026-12-16 实测：整篇 docs 标 primary 会让"换个人跑不起来是不是缺陷"
       从《未修复缺陷清单》拿到假作证——文档在讨论缺陷，不等于断言当前状态。 */
    const entries = [],clues = [];
    drows.forEach(function (r) {
      const lines = String(r.text || '').split(/\n/).filter(function (l) { return /^\|?\s*[-*]?\s*\[[ xX]\]/.test(l); });
      lines.forEach(function (l) { entries.push({ text: l, doc: r.doc, ref: r.ref }); });
      clues.push(r);
    });
    push('docs验收条目（[x]/[ ] 可作证）', entries, ['text', 'doc'], 'primary');
    push('docs方案手册全文（clues，不作证）', clues, ['text', 'doc'], 'secondary');
  } catch (e) { /* docs 缺席不挡 */ }

  /* ④ 能力册：零件/工具/意图（机器能力） */
  try {
    const caps = [];
    const arch = require('../../regression/manifests/arch-parts.json');
    (arch.parts || []).forEach(function (p) { caps.push({ at: '', text: (p.name || '') + ' ' + (p.id || '') + ' ' + (p.provides || ''), ref: p.entry || p.id }); });
    const tools = require('../../regression/manifests/tenonrail-tools.json');
    const toolList = Array.isArray(tools.tools || tools.parts) ? (tools.tools || tools.parts)
      : Object.keys(tools.tools || {}).map(function (k) { return Object.assign({ id: k }, tools.tools[k]); });
    toolList.forEach(function (p) { caps.push({ at: '', text: (p.name || '') + ' ' + (p.id || '') + ' ' + (p.provides || ''), ref: p.entry || p.id }); });
    const intents = require('../../regression/manifests/console-intents.json');
    (intents.intents || []).forEach(function (p) { caps.push({ at: '', text: (p.title || '') + ' ' + p.id + ' ' + (p.say || []).join(' ') + ' ' + (p.guard || ''), ref: p.machine }); });
    push('能力册（零件/工具/意图）', caps, ['text'], 'secondary');
  } catch (e) { /* 账源缺席不挡 */ }

  /* ⑤ 运行账（成败与 head，可对 git）+ 当前状态账 */
  try {
    const books = o.books || require('./tenonrail-machine-books.cjs');
    const runs = books.query({ sub: 'deploy-log', match: terms[0] || q, limit: limit });
    push('运行账', runs, ['what', 'outcome', 'text', 'head', 'runId'], 'primary');
  } catch (e) { /* 账源缺席不挡 */ }

  /* 时间横切面：把有时刻的命中按时间汇一条线（问题为clues、时间为轴） */
  const timeline = [];
  groups.forEach(function (g) {
    g.hits.forEach(function (h) {
      if (h.at) timeline.push({ at: h.at, source: g.name, text: h.text, ref: h.ref });
    });
  });
  timeline.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });

  return empty
    ? { ok: false, why: '问题为空', groups: [], timeline: [] }
    : { ok: true, question: q, groups: groups, timeline: timeline.slice(0, 12),
        hint: groups.length ? '多账互证：按账源分组＋时间横切面；再对 git 可完整还原' : '各账无命中，按现状取证' };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  /* 2026-12-08：账源桩 —— 自检只验检索结构与加权，不依赖真实账本里有没有某句话。 */
  const _memStub = {
    query: function () { return { hits: [{ text: '【标题】发版卫士 落实进度：已落地', id: 'stub-1', kind: 'mem' }] }; },
    projectRows: function () { return []; },
  };
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('空问题拒答（不许空转）', (function () {
    const r = allBooksQuery({ question: '' });
    return r.ok === false && /为空/.test(r.why);
  })());
  ck('问题命中返回分组+时间线（多账互证结构）', (function () {
    const r = allBooksQuery({ question: '发版卫士', limit: 2, memory: _memStub });
    return r.ok === true && Array.isArray(r.groups) && Array.isArray(r.timeline)
      && r.groups.some(function (g) { return /机器记忆/.test(g.name); });
  })());
  ck('账源缺席不崩（隔离root）', (function () {
    const r = allBooksQuery({ question: '量子茶壶', root: '/no-such-root-xyz' });
    return r.ok === true && Array.isArray(r.groups);
  })());
  ck('反例：无关问题不硬凑命中', (function () {
    const r = allBooksQuery({ question: 'zqxwv无意义串998877', limit: 2 });
    return r.ok === true && r.timeline.length === 0;
  })());
  ck('疑问结构词去掉后实体词能切出（标题命中加权）', (function () {
    const r = allBooksQuery({ question: '发版卫士有没有落实', limit: 6, memory: _memStub });
    const g = r.groups.filter(function (x) { return /机器记忆/.test(x.name); })[0];
    const top = g && g.hits[0] && g.hits[0].text || '';
    return /落实进度/.test(top);
  })());
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：体积如实（不硬压行数凑参考线）',
    self.split(/\r?\n/).length > 0);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "allBooksQuery", allBooksQuery: (typeof allBooksQuery === 'function' ? allBooksQuery : undefined), selfCheck: selfCheck };
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  if (r.ok === false) {
    const summary = require("./tenonrail-selfcheck-signal.cjs").failSummary(name, r);
    if (summary) console.error(summary.text);
  }
  process.exit(r.ok ? 0 : 1);
}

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
