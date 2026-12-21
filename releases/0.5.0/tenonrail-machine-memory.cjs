#!/usr/bin/env node
'use strict';
/**
 * 架构机 · 机器记忆（2026-11-25，主人令）
 *
 * 病：过去把"三机命名/工具闸/套件面/自纠教训"写在 .workbuddy/memory/（WorkBuddy 软件记忆），
 *     换软件、换会话就丢——机器记忆寄生在软件里，机器不独立。
 * 治：机器自己的记忆落仓内 docs/_机器记忆/，由本 lib 决定落点与格式；
 *     AGENTS.md 指路，任何软件打开仓都能读写；判据自检钉住。
 *
 * 不依赖任何 IDE/软件 API：纯 fs + JSONL，node 直接跑。
 * 三类内容：
 *   rule   长期规矩（三机命名、工具闸、判定纪律）——机器每次启动该读
 *   event  关键事件/自纠（谁纠正了什么、哪次涂绿被抓）——自进化要读的上下文
 *   note   过程摘要（哪轮做了什么、结论是什么）——给下次会话/机器续跑
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
/* 2026-11-27：记忆馆取消 git 跟踪 ⇒ 快照 worktree（HEAD 检出）里没有它。
   快照树里的套件读记忆必须回主树（发版链已传 TENONRAIL_CLEAN_GIT_ROOT=主树根），
   否则「规矩在馆/教训已带凭据」这类套件在快照里必假红。产品面仍锁 HEAD。 */
const LOCAL_ROOT = path.resolve(__dirname, '..', '..');
const LIVE_ROOT = process.env.TENONRAIL_CLEAN_GIT_ROOT ? path.resolve(process.env.TENONRAIL_CLEAN_GIT_ROOT)
  : require('./tenonrail-live-root.cjs').liveRoot();
const ROOT = (LIVE_ROOT && fs.existsSync(path.join(LIVE_ROOT, 'docs/_机器记忆')))
  ? LIVE_ROOT : LOCAL_ROOT;
const DIR = path.join(ROOT, 'docs/_机器记忆');
const FILE = path.join(DIR, '_机器记忆.jsonl');
const INDEX = path.join(DIR, '_索引.json');
const USES = path.join(DIR, '_使用痕迹.jsonl');

/** 准入判据（档案馆不是垃圾桶）：格式不合格不进馆。
 *  rule/event/note 三分 + 文本≥12字 + 来源必有 + supersedes 指向真 id。 */
function validate(kind, text, opts) {
  const o = opts || {};
  const k = norm(kind), t = norm(text).trim();
  if (['rule', 'event', 'note'].indexOf(k) < 0) return { ok: false, why: 'kind 只能是 rule|event|note' };
  if (t.length < 12) return { ok: false, why: 'text 至少 12 字（碎片不进馆）' };
  if (o.source === '' || (o.source != null && !String(o.source).trim())) return { ok: false, why: 'source 不能空' };
  if (o.supersedes && !/^[0-9a-f]{8,16}$/.test(String(o.supersedes))) {
    return { ok: false, why: 'supersedes 必须是有效记忆 id' };
  }
  return { ok: true };
}

function norm(s) { return String(s || ''); }
function fpOf(kind, text) {
  return crypto.createHash('sha1').update(norm(kind) + '|' + norm(text)).digest('hex').slice(0, 12);
}
function readRows(file, opts) {
  /* 机器记忆条目必须有 id；但整机账本总览读的是外部各账（无 id），
     用 noId 放开——否则 8 本账全是合法 JSON 却被滤空，总览永远 0 条。 */
  const anyObject = !!(opts && opts.noId);
  try {
    return String(fs.readFileSync(file || FILE, 'utf8')).split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(function (r) { return r && typeof r === 'object' && (anyObject || r.id); });
  } catch (e) { return []; }
}

/** 写一条机器记忆。同指纹默认更新（lastAt + 计数），不刷屏。
 *  source 标明来源：主会话/软件记忆迁移/机器自进化。 */
function write(kind, text, opts) {
  const o = opts || {};
  const k = norm(kind);
  const t = norm(text).trim();
  const v = validate(k, t, o);
  if (!v.ok) return v;
  const file = o.file || FILE;
  const id = fpOf(k, t);
  const rows = readRows(file);
  const hit = rows.filter(function (r) { return r.id === id; })[0];
  const at = o.at || new Date().toISOString();
  if (hit && !o.force) {
    if (o.ownerWords && !hit.ownerWords) hit.ownerWords = norm(o.ownerWords);
    hit.lastAt = at;
    hit.hits = (Number(hit.hits) || 1) + 1;
    fs.writeFileSync(file, rows.map(function (r) { return JSON.stringify(r); }).join('\n') + '\n', 'utf8');
    return { ok: true, updated: true, id: id, row: hit };
  }
  const row = { id: id, kind: k, text: t, at: at, lastAt: at, hits: 1,
    source: norm(o.source || '主会话'), tags: o.tags || [] };
  if (o.supersedes) row.supersedes = norm(o.supersedes);
  /* 2026-12-02 主人令：主人原话逐字留档——转述会漂移，决策依据必须能回读原话。 */
  if (o.ownerWords) row.ownerWords = norm(o.ownerWords);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
  rebuildIndex(file);
  /* 2026-12-02 主人令：记日志场景自动起进化机补能力——不再只停在笔记。
     新写入的 rule/event 若暴露「机器做不到/做错/缺口」，自动发 capability-gap 信号，
     进化机 intake→gap 论证→落件。防递归：TENONRAIL_NO_EVOLUTION=1；self-check 夹具；
     非真账（o.file 夹具）跳过。发信号失败不挡记忆写入。 */
  try {
    if ((k === "rule" || k === "event")
        && process.env.TENONRAIL_NO_EVOLUTION !== "1"
        && o.source !== "self-check"
        && !o.file) {
      const l2c = require("./tenonrail-log-to-capability.cjs");
      const evo = l2c.emit(id, t, { noEvolve: o.noEvolve, tags: o.tags });
      if (evo.ok || evo.skipped) row.capabilitySignal = evo.ok ? "sent" : "skipped";
    }
  } catch (eEvo) { /* 能力信号失败不挡记忆写入 */ }
  return { ok: true, updated: false, id: id, row: row };
}

/** 重建分类索引（机器读时用，避免每次全扫） */
function rebuildIndex(file, strict = false) {
  const f = file || FILE;
  const rows = readRows(f);
  const idx = {};
  rows.forEach(function (r) {
    idx[r.kind] = idx[r.kind] || [];
    idx[r.kind].push(r.id);
  });
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const dir = path.dirname(f);
    const temp = path.join(dir, '_索引.' + crypto.randomUUID() + '.tmp');
    // 并发写不同的项目时，以重读的清册收敛索引。最后一次成功修改的写者会看见全部项目。
    for (let pass = 0; pass < 5; pass++) {
      const projects = indexProjects(dir);
      fs.writeFileSync(temp,
      JSON.stringify({ updatedAt: new Date().toISOString(), counts: Object.keys(idx).reduce(function (a, k) {
        a[k] = idx[k].length; return a;
      }, {}), ids: idx, projects }, null, 2) + '\n', 'utf8');
      fs.renameSync(temp, path.join(dir, '_索引.json'));
      if (JSON.stringify(indexProjects(dir)) === JSON.stringify(projects)) break;
      if (pass === 4) throw Error('索引重建期间项目持续更新，请重试');
    }
  } catch (e) { if (strict) throw e; }
  return idx;
}

function projectBook(file, project) {
  if (typeof project !== 'string' || !project.trim() || project.length > 128) throw Error('项目标识无效');
  const key = crypto.createHash('sha256').update(project).digest('hex');
  return path.join(path.dirname(file || FILE), '_项目-' + key + '.jsonl');
}

function projectRows(file, project, history) {
  const book = projectBook(file, project);
  if (!fs.existsSync(book)) return [];
  const rows = fs.readFileSync(book, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  if (rows.some(row => row.project !== project || !row.field || !row.id)) throw Error('项目档案归属或内容有误');
  return history ? rows : Array.from(new Map(rows.map(row => [row.field, row])).values());
}

// 同一次造影先全量准入，再用原子替换入馆。不同项目可分别写同一记忆馆。
function recordProfile(project, facts, opts = {}) {
  const file = opts.file || FILE;
  const book = projectBook(file, project);
  if (!Array.isArray(facts) || facts.length !== 9 || new Set(facts.map(f => f.field)).size !== 9)
    throw Error('造影必须提交九个不同的项目维度');
  fs.mkdirSync(path.dirname(book), { recursive: true });
  const lock = book + '.lock';
  const fd = fs.openSync(lock, 'wx', 0o600);
  const temp = book + '.' + crypto.randomUUID();
  try {
    const history = projectRows(file, project, true);
    const latest = new Map(history.map(row => [row.field, row]));
    const additions = [];
    for (const fact of facts) {
      const text = '项目记忆（' + project + '）' + fact.field + '：' + fact.value;
      const previous = latest.get(fact.field);
      const source = String(fact.source || '').trim();
      const admission = validate('note', text, { source });
      if (!admission.ok || !fact.value || !fact.field) throw Error(admission.why || '缺项目实物');
      if (previous && previous.text === text && previous.source === source) continue;
      const at = new Date().toISOString();
      const id = fpOf('note', JSON.stringify([project, fact.field, text, source, previous?.id]));
      const row = { id, project, field: fact.field, kind: 'note', text, at, lastAt: at, hits: 1,
        source, tags: ['项目造影', project, fact.field] };
      if (previous) row.supersedes = previous.id;
      additions.push(row);
    }
    if (additions.length) {
      fs.writeFileSync(temp, history.concat(additions).map(row => JSON.stringify(row)).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
      fs.renameSync(temp, book);
    }
    rebuildIndex(file, true);
    return { project, fields: facts.length, changed: additions.length };
  } finally {
    fs.closeSync(fd);
    fs.rmSync(temp, { force: true });
    fs.unlinkSync(lock);
  }
}

function indexProjects(dir) {
  const projects = Object.create(null);
  for (const name of fs.readdirSync(dir).filter(name => /^_项目-[a-f0-9]{64}\.jsonl$/.test(name))) {
    const rows = readRows(path.join(dir, name));
    if (rows.length) projects[rows[0].project] = rows.map(row => row.id);
  }
  return projects;
}

/** 读机器记忆：按 kind / 近窗小时 / 关键字过滤 */
function read(opts) {
  const o = opts || {};
  let rows = o.project ? projectRows(o.file, o.project, o.history) : readRows(o.file || FILE);
  if (o.kind) rows = rows.filter(function (r) { return r.kind === o.kind; });
  if (o.sinceHours) {
    const cut = Date.now() - Number(o.sinceHours) * 3600 * 1000;
    rows = rows.filter(function (r) { return Date.parse(r.lastAt || r.at) >= cut; });
  }
  if (o.match) {
    const re = new RegExp(String(o.match), 'i');
    rows = rows.filter(function (r) { return re.test(r.text) || re.test((r.tags || []).join(' ')); });
  }
  return rows.sort(function (a, b) { return Date.parse(b.lastAt || b.at) - Date.parse(a.lastAt || a.at); });
}

/** 按当前问题检索 top-N（2026-11-26 主人令：回答时自动检索机器记忆）。
 *  零词表纪律（同 tenonrail-code-tracer）：中文按 2~4 字滑窗自切、英文按词，
 *  换项目不用改词典；命中即 consult 留痕，冷宫只剩"从没被任何问题唤醒"的规矩。 */
function termsOf(question) {
  var s = String(question || '').toLowerCase();
  var ascii = (s.match(/[a-z0-9][a-z0-9_-]{1,}/g) || []).filter(function (x, i, a) { return a.indexOf(x) === i; });
  var han = s.match(/[\u4e00-\u9fa5]+/g) || [];
  var cjk = {};
  han.forEach(function (run) {
    for (var n = 2; n <= 4; n++) {
      for (var i = 0; i + n <= run.length; i++) cjk[run.slice(i, i + n)] = 1;
    }
  });
  return { ascii: ascii, cjk: Object.keys(cjk) };
}

/** 打分：长词优先、短词被长词包含则不重复计（防 2 字滑窗灌水），
 *  kind 只在真命中后才加权（不白送分，否则无关问题命中所有 rule = 恒绿）。 */
function scoreRow(row, tx) {
  var text = String(row.text || '').toLowerCase();
  var tags = (row.tags || []).join(' ').toLowerCase();
  var score = 0, matched = [], covered = [];
  function hit(t) { return text.indexOf(t) >= 0 || tags.indexOf(t) >= 0; }
  tx.ascii.slice().sort(function (a, b) { return b.length - a.length; }).forEach(function (t) {
    if (hit(t)) { score += 2; matched.push(t); covered.push(t); }
  });
  tx.cjk.slice().sort(function (a, b) { return b.length - a.length; }).forEach(function (t) {
    if (!hit(t)) return;
    /* 被已命中长词包含的短词不重复计：参考文档命中 ⇒ 文档/考文 不再加分。 */
    if (covered.some(function (c) { return c.indexOf(t) >= 0; })) return;
    score += (t.length >= 4 ? 4 : t.length === 3 ? 2 : 1);
    matched.push(t);
    covered.push(t);
  });
  var uniq = matched.filter(function (x, i, a) { return a.indexOf(x) === i; });
  if (uniq.length && row.kind === 'rule') score += 1;  /* 同分时规矩优先，不白送 */
  return { score: score, matched: uniq };
}

/** 按问题取 top-N + 自动留痕。opts: {top, file, usesFile, decision, consult:false} */
function query(question, opts) {
  var o = opts || {};
  var q = norm(question).trim();
  var tx = termsOf(q);
  var ranked = [];
  /* 命中门槛：至少一条 ≥3 字词命中，或 ≥2 个 2 字词命中。
     只撞单个 2 字泛词（结论/发版/要不要）不算命中——那是噪音，不是相关。 */
  function substantial(sc) {
    return sc.matched.some(function (t) { return t.length >= 3; }) || sc.matched.length >= 2;
  }
  read({ file: o.file, project: o.project, history: o.history }).forEach(function (r) {
    var sc = scoreRow(r, tx);
    if ((o.project && q === o.project) || (sc.score > 0 && substantial(sc))) ranked.push({ id: r.id, kind: r.kind, text: r.text,
      ...(o.project ? { project: r.project, field: r.field, source: r.source, supersedes: r.supersedes } : {}),
      score: sc.score, matched: sc.matched, lastAt: r.lastAt || r.at });
  });
  ranked.sort(function (a, b) {
    return b.score - a.score || Date.parse(b.lastAt) - Date.parse(a.lastAt);
  });
  var topN = Number(o.top) > 0 ? Number(o.top) : 5;
  var top = ranked.slice(0, topN);
  var consulted = [];
  if (o.consult !== false) {
    top.forEach(function (h) {
      var r = consult(h.id, q.slice(0, 120), o.decision || '按题自动注入 top-N', { file: o.usesFile, noInvestigation: !!o.project, project: o.project });
      if (r.ok) consulted.push(h.id);
    });
  }
  var lines = top.map(function (h, i) {
    return (i + 1) + '. [' + h.kind + '] ' + h.text.slice(0, 160)
      + (h.matched.length ? '（命中：' + h.matched.slice(0, 6).join('/') + '）' : '');
  });
  return { ok: true, question: q, count: ranked.length, hits: top, consulted: consulted,
    context: lines.join('\n'),
    feedback: feedback(top, consulted.length ? 'top-' + consulted.length : '',
      o.decision || '按题自动注入候选，供本轮回答取用') };
}

/** 查询反馈：统一格式——命中几条 / 用了哪条 / 影响什么决定。
 *  查了不给反馈＝没查，反馈是"用上了"的凭证。 */
function feedback(hits, used, decision) {
  const h = Array.isArray(hits) ? hits : [];
  const u = used ? String(used) : '';
  return '[档案] 命中 ' + h.length + ' 条 → 采用 ' + (u || '(未采用，说明原因)')
    + ' → 影响：' + (norm(decision) || '(未记决定)');
}

/** 使用留痕：查了哪条、用在哪、何时。防"读了一堆不用"或"查完没反馈"。 */
function consult(id, forWhat, decision, opts) {
  const o = opts || {};
  if (!norm(id)) return { ok: false, why: 'consult 要 id' };
  const row = { at: new Date().toISOString(), id: String(id),
    forWhat: norm(forWhat), decision: norm(decision), ...(o.project ? { project: o.project } : {}) };
  const file = o.file || USES;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
  /* 2026-11-26"所有账自动更新"：每次 consult 同笔写调查留痕账——
     查过什么/为何查/影响什么决定，咨询台从这里答。记账失败不挡 consult 本身。 */
  if (!o.noInvestigation) {
    try {
      require('./tenonrail-machine-books.cjs').append('investigation', {
        at: row.at, what: norm(forWhat).slice(0, 200), result: norm(decision).slice(0, 200),
        source: 'machine-memory.consult', ref: String(id).slice(0, 80), auto: true,
      });
    } catch (eLog) { /* 记账失败不挡 consult */ }
  }
  return { ok: true, row: row, feedback: feedback([{ id: id }], id, decision) };
}

/** 冷宫点名：记了从没被 consult 过的 rule——防"记了白记"。 */
function coldRules(opts) {
  const o = opts || {};
  const uses = readRows(o.usesFile || USES);
  const used = {};
  uses.forEach(function (u) { if (u && u.id) used[u.id] = 1; });
  return read({ kind: 'rule', file: o.file }).filter(function (r) { return !used[r.id]; })
    .map(function (r) { return { id: r.id, text: r.text.slice(0, 60) }; });
}

/** 整机账本总览（2026-11-25）：机器记忆馆统一管全机账目入口。
 *  不搬实体账（各账格式/判据/消费方不同，合并会炸），而是**归一化读取**成单一视图：
 *  谁/何时/做了什么/出了什么问题/怎么解决/自进化成没成/事故/遗留。
 *  各机不必再各自翻账——整机自检从这里取依据。 */
const LEDGER_SOURCES = [
  { name: '收工账', sub: 'work-report', file: 'docs/wip/_机器收工账.jsonl', parse: function (r) {
    if (r.ok === false) return { kind: '问题', who: r.machine, what: r.phase + ' 失败',
      detail: (r.signals || []).map(function (s) { return s.kind; }).join(','),
      outcome: r.next ? '有 next' : '无 next', unresolved: !r.next };
    return { kind: '完成', who: r.machine, what: r.phase + ' 收工', detail: '', outcome: 'ok', unresolved: false };
  } },
  { name: '进化事件', sub: 'evolution', file: 'docs/wip/_进化机事件账.jsonl', parse: function (r) {
    return { kind: r.action === 'heal' ? '自进化' : (r.verdict === 'healed' ? '自愈' : '诊断'),
      who: 'evolution', what: String(r.action || ''),
      detail: String(r.gate || r.fingerprint || ''),
      outcome: String(r.verdict || ''), unresolved: /fail|red|no-auto/.test(String(r.verdict || '')) };
  } },
  { name: '审查报告', sub: 'audit-report', file: 'docs/wip/_审查报告账.jsonl', parse: function (r) {
    const fs0 = r.findings || [];
    return { kind: '审查', who: r.machine || 'audit', what: String(r.target || ''),
      detail: fs0.map(function (f) { return f.id; }).join(','),
      outcome: fs0.length ? fs0.length + ' 条发现' : '无发现', unresolved: fs0.length > 0 };
  } },
  { name: '机器写账', sub: 'machine-write', file: 'docs/wip/_机器写账.jsonl', parse: function (r) {
    return { kind: '自证', who: String(r.machine || ''), what: String(r.action || ''),
      detail: (r.paths || []).join(','), outcome: String(r.exitCode === 0 ? '绿' : '红'),
      unresolved: Number(r.exitCode) !== 0 };
  } },
  { name: '三机事件', sub: 'three-machine', file: 'docs/wip/_三机事件账.jsonl', parse: function (r) {
    return { kind: '编排', who: String(r.machine || ''), what: String(r.action || ''),
      detail: String(r.cell || ''), outcome: String(r.verdict || ''),
      unresolved: Number(r.exitCode) !== 0 };
  } },
  { name: '修红器召唤', sub: 'summon', file: 'docs/wip/_修红器-Agent召唤.jsonl', parse: function (r) {
    if (r.action === 'ack' || r.action === 'dismiss') return { kind: '处理', who: 'red-repair',
      what: r.action, detail: String(r.fingerprint || ''), outcome: '已结', unresolved: false };
    return { kind: '事故', who: 'red-repair', what: '召唤 Agent',
      detail: String(r.gate || r.typeId || ''), outcome: '待处理', unresolved: true };
  } },
  { name: '改件待收口', sub: 'pending-close', file: 'docs/wip/_改件待收口.jsonl', parse: function (r) {
    return { kind: '遗留', who: String(r.machine || r.writer || ''), what: '改件待收口',
      detail: String(r.path || r.file || ''), outcome: '待收口', unresolved: true };
  } },
  { name: '审查修复', sub: 'audit-fix', file: 'docs/wip/_审查修复账.jsonl', parse: function (r) {
    const bad = (r.rows || []).filter(function (x) { return x.state === 'FAIL' || x.state === 'DEFER'; });
    return { kind: '自修复', who: 'audit', what: 'fixBatch',
      detail: (r.rows || []).map(function (x) { return x.state; }).join(','),
      outcome: bad.length ? bad.length + ' 未修' : '全修', unresolved: bad.length > 0 };
  } },
];

function ledger(opts) {
  const o = opts || {};
  const sinceMs = Date.now() - (Number(o.hours) || 24) * 3600 * 1000;
  const rows = [];
  /* 读侧统一（2026-11-25d）：查询一律走账本馆册（真相源），不再各机翻旧账投影。
     旧账全量已由 split 迁入册；查旧资料与查新记录同一入口。
     o.files 夹具保留兼容（selfCheck 用），不传则走门面。 */
  const books = require('./tenonrail-machine-books.cjs');
  const sourceRows = function (src) {
    if (o.files && o.files[src.sub]) return readRows(o.files[src.sub], { noId: true });
    return books.read({ sub: src.sub, hours: Number(o.hours) || 24 }).map(function (x) { return x.raw; });
  };
  /* 修红器召唤的"已结"按 fingerprint 全局配对（同样读门面） */
  const settledCalls = {};
  sourceRows(LEDGER_SOURCES.filter(function (s) { return s.sub === 'summon'; })[0]).forEach(function (r) {
    if ((r.action === 'ack' || r.action === 'dismiss') && r.fingerprint) settledCalls[r.fingerprint] = 1;
  });
  LEDGER_SOURCES.forEach(function (src) {
    sourceRows(src).forEach(function (r) {
      if (!r.at || Date.parse(r.at) < sinceMs) return;
      let n;
      try { n = src.parse(r); } catch (e) { return; }
      if (src.name === '修红器召唤' && n.kind === '事故' && settledCalls[r.fingerprint]) {
        n = Object.assign({}, n, { outcome: '已结（后续 ack/dismiss）', unresolved: false });
      }
      rows.push(Object.assign({ at: r.at, source: src.name }, n));
    });
  });
  rows.sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); });
  const tally = {};
  let unresolved = 0;
  rows.forEach(function (r) {
    tally[r.kind] = (tally[r.kind] || 0) + 1;
    if (r.unresolved) unresolved += 1;
  });
  /* 未结分层（2026-11-25 全面审 F2）：笼统"未处理 N 条"会把 pending-close 常态待收口
     与真问题（问题/事故/诊断红）混在一起，读数误导。分开统计、分开报。 */
  const pendingClose = rows.filter(function (r) { return r.kind === '遗留' && r.unresolved; }).length;
  const actionable = unresolved - pendingClose;
  return { ok: true, hours: Number(o.hours) || 24, rows: rows, tally: tally,
    unresolved: unresolved, pendingClose: pendingClose, actionable: actionable, total: rows.length,
    summary: '近 ' + (Number(o.hours) || 24) + 'h 整机账本：' + rows.length + ' 条'
      + '（' + Object.keys(tally).map(function (k) { return k + ' ' + tally[k]; }).join('／') + '）'
      + '；待处理 ' + actionable + ' 条（问题/事故等）＋待收口 ' + pendingClose + ' 条（常态清单）' };
}

/** 启动摘要：机器每次开跑该读的三类条数 + 最近 rule/event */
function boot(opts) {
  const o = opts || {};
  const rows = read(o);
  const rules = rows.filter(function (r) { return r.kind === 'rule'; });
  const events = rows.filter(function (r) { return r.kind === 'event'; });
  const cold = coldRules(o);
  return { ok: true, total: rows.length,
    rules: rules.length, events: events.length, notes: rows.length - rules.length - events.length,
    recentRules: rules.slice(0, 10).map(function (r) { return r.text; }),
    recentEvents: events.slice(0, 5).map(function (r) { return r.text; }),
    coldRules: cold };
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const os = require('os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-machine-memory-'));
  const f = path.join(d, 'm.jsonl');
  const a = write('rule', '三机命名：写稿机/落刀机/真删机', { file: f, source: 'self-check' });
  const b = write('event', '不许为报告好看放宽判定分类', { file: f, source: 'self-check' });
  const c = write('rule', '三机命名：写稿机/落刀机/真删机', { file: f, source: 'self-check' });
  t('写入可读且分类过滤', a.ok && b.ok && read({ file: f, kind: 'rule' }).length === 1
    && read({ file: f, kind: 'event' }).length === 1);
  t('同指纹更新不重复刷屏', c.updated === true && readRows(f).length === 2);
  t('索引与主账同笔重建', (function () {
    try {
      const idx = JSON.parse(fs.readFileSync(path.join(d, '_索引.json'), 'utf8'));
      return idx.counts.rule === 1 && idx.counts.event === 1;
    } catch (e) { return false; }
  })());
  t('boot 摘要给规矩与事件', (function () {
    const s = boot({ file: f });
    return s.total === 2 && s.rules === 1 && s.events === 1 && s.recentRules.length === 1;
  })());
  t('关键字检索命中', read({ file: f, match: '放宽判定' }).length === 1);
  /* 2026-11-26：supersedes 字段定义了却 0 条使用——立废止口径必须有机器凭据。 */
  t('supersedes 废止凭据可写可读（新规矩钉死旧规矩 id）', (function () {
    const sf = path.join(d, 'sup.jsonl');
    try {
    const l2c = require("./tenonrail-log-to-capability.cjs");
    t("记日志能识别能力缺口信号（非恒绿）", l2c.isCapabilityGap("断点没自动修，假绿") && !l2c.isCapabilityGap("【主人令】改名"));
  } catch (eCk) { t("记日志能力信号零件在盘", false); }
  const w = write('rule', '新口径废止旧口径的本绝对版并改分流',
      { file: sf, source: 'self-check', supersedes: '6bea6b7abfc3', tags: ['口径'] });
    const row = readRows(sf)[0];
    return w.ok && row.supersedes === '6bea6b7abfc3' && row.tags[0] === '口径';
  })());
  /* 档案馆化判据（2026-11-25）：防"记了白记、记了用不上" */
  t('准入拒垃圾：空/短/非法kind/假supersedes 不进馆', !validate('rule', '短', { source: 'x' }).ok
    && !validate('bad', '这是一条足够长的合法文本', { source: 'x' }).ok
    && !validate('rule', '这是一条足够长的合法文本但没来源', { source: '' }).ok
    && !validate('rule', '这是一条足够长的合法文本', { source: 'x', supersedes: 'not-an-id' }).ok);
  t('查询必有反馈（命中/采用/影响三段）', (function () {
    const fb = feedback([{ id: 'a' }, { id: 'b' }], 'a', '因此改了判定');
    return /命中 2 条/.test(fb) && /采用 a/.test(fb) && /影响：因此改了判定/.test(fb);
  })());
  t('使用留痕可写可读（查了用在何处）', (function () {
    const uf = path.join(d, 'uses.jsonl');
    const c = consult('abc123', '判定发版红归哪区', '归灰区自决', { file: uf });
    return c.ok && /采用 abc123/.test(c.feedback) && readRows(uf).length === 1
      && readRows(uf)[0].decision === '归灰区自决';
  })());
  /* 2026-11-26：回答自动检索闭环——按题 top-N + 留痕 + 变异自证。 */
  t('按题检索 top-N 命中且分数排序（零词表中文滑窗）', (function () {
    const qf = path.join(d, 'q.jsonl');
    write('rule', '发版取数面必须与跑法同源，快照 worktree 读 git 跟踪面', { file: qf, source: 'self-check' });
    write('event', '清扫器只在入库机退出时挂，其余宿主退出跑 git 拖慢命令', { file: qf, source: 'self-check' });
    const r = query('发版取数面怎么和跑法同源？', { file: qf, consult: false });
    return r.count >= 1 && r.hits[0].score > 0
      && /取数面/.test(r.hits[0].text) && /命中/.test(r.feedback);
  })());
  t('检索自动 consult 留痕销冷宫（可关）', (function () {
    const qf = path.join(d, 'q2.jsonl'), uf = path.join(d, 'q2-uses.jsonl');
    const w = write('rule', '结论分流口径废止凡写方案必落 md 的绝对版', { file: qf, source: 'self-check' });
    const r = query('结论分流口径', { file: qf, usesFile: uf, top: 3 });
    const off = query('结论分流口径', { file: qf, usesFile: uf, top: 3, consult: false });
    const before = readRows(uf).length;
    return r.consulted.indexOf(w.id) >= 0 && before === 1 && off.consulted.length === 0;
  })());
  t('变异自证：问题换成无关词则不命中（非恒绿）', (function () {
    const qf = path.join(d, 'q3.jsonl');
    write('rule', '发版取数面必须与跑法同源', { file: qf, source: 'self-check' });
    const yes = query('发版取数面', { file: qf, consult: false });
    const no = query('播放器横屏皮肤配色', { file: qf, consult: false });
    return yes.count >= 1 && no.count === 0;
  })());
  t('整机账本八源都在盘（统一管账入口）', LEDGER_SOURCES.every(function (s) {
    return fs.existsSync(path.join(ROOT, s.file));
  }));
  t('整机账本归一读真账+未结分层（待处理/待收口分报）', (function () {
    const l = ledger({ hours: 24 * 30 });
    return l.ok && l.total > 0 && typeof l.unresolved === 'number'
      && typeof l.pendingClose === 'number' && typeof l.actionable === 'number'
      && l.unresolved === l.pendingClose + l.actionable
      && Object.keys(l.tally).length > 0 && /待处理/.test(l.summary) && /待收口/.test(l.summary);
  })());
  t('冷宫点名：记了从没consult的rule被列出', (function () {
    const uf = path.join(d, 'uses2.jsonl');
    fs.writeFileSync(uf, JSON.stringify({ at: new Date().toISOString(), id: 'other', forWhat: 'x', decision: 'y' }) + '\n');
    const cold = coldRules({ file: f, usesFile: uf });
    const ruleId = fpOf('rule', '三机命名：写稿机/落刀机/真删机');
    return cold.length >= 1 && cold.some(function (r) { return r.id === ruleId; });
  })());
  return { ok: checks.every(function (x) { return x.ok; }), checks: checks };
}

module.exports = {
  ROOT: ROOT, DIR: DIR, FILE: FILE, INDEX: INDEX,
  recordProfile, projectRows, fpOf: fpOf, readRows: readRows, validate: validate, write: write, read: read,
  termsOf: termsOf, scoreRow: scoreRow, query: query,
  feedback: feedback, consult: consult, coldRules: coldRules,
  rebuildIndex: rebuildIndex, boot: boot, ledger: ledger, LEDGER_SOURCES: LEDGER_SOURCES,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || 'boot';
  if (cmd === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  if (cmd === 'write') {
    /* 2026-11-26：write 命令补 --supersedes=<id> / --tags=a,b，让"新规矩废止旧规矩"落机器凭据。
       无 --supersedes 时行为与旧版逐字一致（兼容既有调用）。 */
    var supArg = argv.filter(function (a) { return a.indexOf('--supersedes=') === 0; })[0];
    var tagsArg = argv.filter(function (a) { return a.indexOf('--tags=') === 0; })[0];
    var wordsArg = argv.filter(function (a) { return a.indexOf('--owner-words=') === 0; })[0];
    var opts = { source: argv[3] && argv[3].indexOf('--') !== 0 ? argv[3] : '主会话' };
    if (supArg) opts.supersedes = supArg.slice('--supersedes='.length);
    if (tagsArg) opts.tags = tagsArg.slice('--tags='.length).split(',').filter(Boolean);
    if (wordsArg) opts.ownerWords = wordsArg.slice('--owner-words='.length);
    if (argv.indexOf('--no-evolve') >= 0) opts.noEvolve = true;
    var fileArg = argv.filter(function (a) { return a.indexOf('--file=') === 0; })[0];
    if (fileArg) opts.file = fileArg.slice('--file='.length);
    var r = write(argv[1], argv[2], opts);
    console.log(r.ok ? '已记 ' + r.id + (r.updated ? '（更新）' : '') : '拒绝：' + r.why);
    process.exit(r.ok ? 0 : 1);
  }
  if (cmd === 'project') {
    if (!argv[1]) { console.error('用法：project <项目标识> [--history]'); process.exit(2); }
    const project = argv[1];
    const file = process.env.TENONRAIL_ARCHIVE_DIR ? path.join(process.env.TENONRAIL_ARCHIVE_DIR, '_机器记忆.jsonl') : FILE;
    const usesFile = path.join(path.dirname(file), '_使用痕迹.jsonl');
    const history = argv.includes('--history');
    const count = read({ file, project, history }).length;
    console.log(JSON.stringify(query(project, { file, project, history, usesFile, top: count, decision: '核对项目画像' }), null, 2));
    process.exit(count ? 0 : 1);
  }
  if (cmd === 'read') {
    const rows = read({ kind: argv[1], match: argv[2], sinceHours: Number(argv[3]) || 0 });
    rows.forEach(function (r) { console.log(r.id + ' [' + r.kind + '] ' + r.text); });
    console.log(feedback(rows, '', '查询输出，未指定采用项'));
    process.exit(0);
  }
  if (cmd === 'consult') {
    const r = consult(argv[1], argv[2] || '', argv[3] || '');
    console.log(r.ok ? r.feedback : '拒绝：' + r.why);
    process.exit(r.ok ? 0 : 1);
  }
  if (cmd === 'query') {
    /* 回答时自动检索的 CLI 面：node ... query "当前问题" [--top=N] [--dry] */
    var qTopArg = argv.filter(function (a) { return a.indexOf('--top=') === 0; })[0];
    var qo = { top: qTopArg ? Number(qTopArg.slice(6)) : 5,
      decision: '回答前自动检索（CLI）' };
    if (argv.indexOf('--dry') >= 0) qo.consult = false;
    var qr = query(argv[1], qo);
    console.log('[检索] 问题：' + qr.question + '｜命中 ' + qr.count + ' 条，注入 top ' + qr.hits.length);
    if (qr.context) console.log(qr.context);
    console.log(qr.feedback);
    /* 2026-11-29：记忆馆统揽——查结论之外，再给"去哪找"的索引指路（压测脚本/改造任务等）。 */
    try {
      const idx = require('./tenonrail-memory-index.cjs').find(argv[1]);
      if (idx.hits.length) {
        console.log('[馆内索引] ' + idx.hint);
        idx.hits.slice(0, 3).forEach(function (x) {
          console.log('  · ' + x.topic + ' → ' + x.where);
        });
      }
    } catch (eIdx) { /* 索引不可用不挡主检索 */ }
    process.exit(0);
  }
  if (cmd === 'ledger') {
    const hours = Number(argv[1]) || 24;
    const l = ledger({ hours: hours });
    console.log(l.summary);
    if (argv.indexOf('--json') >= 0) {
      console.log(JSON.stringify({ tally: l.tally, unresolved: l.unresolved,
        rows: l.rows.slice(0, 50) }, null, 2));
    } else {
      l.rows.slice(0, 20).forEach(function (r) {
        console.log('  ' + r.at.slice(11, 19) + ' [' + r.source + '｜' + r.kind + '] '
          + r.who + '｜' + r.what + (r.unresolved ? '　⚠未结' : ''));
      });
    }
    process.exit(0);
  }
  /* 咨询台（2026-11-26 主人令：所有关于架构机/套件/零件/能力的问题只留这一个入口）。
     记忆馆本体不重复实现，转给 desk，由它调取记忆馆+套件管理器+零件册+运行账。 */
  if (cmd === 'desk' || cmd === '咨询') {
    const desk = require('./tenonrail-memory-desk.cjs');
    const rest = argv.slice(1);
    const sub = rest[0] || 'ask';
    let out;
    if (sub === '--capability' || sub === '--machine' || sub === '--overview') {
      out = sub === '--capability' ? desk.capability(rest.slice(1).join(' '))
        : sub === '--machine' ? desk.machine(rest.slice(1).join(' ')) : desk.overview();
    } else if (sub === 'ask') out = desk.ask(rest.slice(1).join(' '));
    else out = desk.ask(rest.join(' '));
    console.log(JSON.stringify(out, null, 2));
    /* 用了就留痕（记忆馆纪律：查了不采用=没查） */
    try { consult('desk-' + Date.now(), argv.slice(1).join(' '), '咨询台问答'); } catch (e) { }
    process.exit(0);
  }
  if (cmd === 'cold') {
    const cold = coldRules();
    console.log('[档案] 冷宫（记了从没用过）' + cold.length + ' 条');
    cold.forEach(function (r) { console.log('  ' + r.id + ' ' + r.text); });
    process.exit(0);
  }
  const s = boot();
  console.log('[机器记忆] ' + s.total + ' 条（规矩 ' + s.rules + '／事件 ' + s.events + '／摘要 ' + s.notes + '）');
  s.recentRules.forEach(function (x) { console.log('  [规矩] ' + x); });
  s.recentEvents.forEach(function (x) { console.log('  [事件] ' + x); });
  process.exit(0);
}
