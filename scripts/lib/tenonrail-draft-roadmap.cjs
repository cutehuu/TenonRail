'use strict';
/**
 * 鲁班锁 · 总图纸 → 分稿图纸（roadmap，2026-11-16v）
 *
 * 规格：`docs/鲁班锁-写稿机技术手册-2026-11-16.md` §3 `--roadmap`、§9.4 欠账第 6 条（编排层的前置）。
 *
 * 为什么要有它：
 *   格位表（`scripts/knife-params/playback-line.json`）过去是**手写**的——27 格一条条抄进去，
 *   抄的时候没有判据，抄错了也没人知道。总图纸（总案）里明明有一张「分刀总表」，
 *   机器却读不出来，只能人眼对着抄。本件把这一步变成「读一张有约定列名的表」。
 *
 * ★ 只认一张约定表，不猜语义。
 *   节名 `## 分格表`；表头必须同时含 `格` 与 `稿` 两列；`类型` 缺省 `knife`。
 *   找不到就退 3，并把**可以直接粘进总图纸的模板**打出来——机器给的是「该长什么样」，
 *   不是「我猜你想写什么」。这条与落刀机器「图纸认不出就停，不改句子凑机器」同一口径。
 *
 * ★ 机器不碰总图纸本身。
 *   总案是在途稿／落刀稿，改它会撞锚、会改别人的判据。本件只读，模板由人粘贴。
 *
 * 纯函数：不读盘、不写盘、不 spawn、不 exit。
 */

const KNOWN_KINDS = ['knife', 'evidence', 'device', 'hold', 'stamp', 'out'];
const SELECTABLE = ['knife', 'evidence'];
/* 闸面格（2026-11-19 闸面刀下线，§4.2-763）：这三类格改的是图纸与账本，不起稿。
   判据是 Draft 列里的文件名——历史上它们就叫 `<块>总图纸-认领-…`／`-离开全量-…`／`-发版闸-…`。 */
const DIRECT_CELL_RE = /认领|离开全量|发版闸/;

/** 拆表格行：`| a | b |` → ['a','b']（去首尾空列、保内部空格）。 */
function cellsOf(line) {
  const t = String(line || '').trim();
  if (t.charAt(0) !== '|') return null;
  const body = t.replace(/^\|/, '').replace(/\|$/, '');
  return body.split('|').map(function (x) { return x.trim(); });
}

function isSeparator(row) {
  return Array.isArray(row) && row.length > 0 && row.every(function (x) { return /^:?-{2,}:?$/.test(x.replace(/\s/g, '')); });
}

/** 在 `## 分格表` 节里找第一张表（缺省口径：单表，行为自 2026-11-16v 起不变）。 */
function findTable(md) {
  const lines = String(md == null ? '' : md).split(/\r?\n/);
  let inSec = false;
  let rows = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^##\s+/.test(ln)) {
      if (inSec) break;                     // 出节即停：只认本节的第一张表
      inSec = /^##\s+分格表/.test(ln);
      continue;
    }
    if (!inSec) continue;
    if (/^\s*```/.test(ln)) { rows = []; continue; }   // 围栏里的竖线不算表
    const c = cellsOf(ln);
    if (c) rows.push({ at: i + 1, cells: c });
  }
  if (!rows.length) return null;
  const head = rows[0];
  let start = 1;
  if (rows.length > 1 && isSeparator(rows[1].cells)) start = 2;
  const data = rows.slice(start);
  return { head: head.cells, headAt: head.at, data: data };
}

/**
 * 人点名的节里找**全部**表（`--from=<节名>`，2026-11-16x／L-03）。
 *
 * 为什么不是 `findTable` 加个参数了事：既有总图纸把 39 行拆在 5 张 `###` 子表里，
 * 单表口径只能读到第一张的 7 行。这里按「节名定界、节内所有表」收，且**表与表各自带表头**
 * （P1 那张比 P2 多一列「挡不挡 OTA」，硬套一个表头会错列）。
 *
 * 定界：`#{2,6}` 标题里以点名节名**开头**即命中（`分刀总表` 命中 `分刀总表（待开 ≈ 28 刀）`）；
 * 遇到同级或更高级标题出节。这是「人点名 + 前缀」不是模糊匹配——点错名就一张表都取不到，退 3。
 */
function findTables(md, from) {
  const name = String(from || '').replace(/^#+\s*/, '').trim();
  if (!name) return [];
  const lines = String(md == null ? '' : md).split(/\r?\n/);
  let inSec = false;
  let level = 0;
  let cur = null;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const h = ln.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const lv = h[1].length;
      if (inSec && lv <= level) { inSec = false; }
      if (!inSec && lv >= 2 && String(h[2]).trim().indexOf(name) === 0) { inSec = true; level = lv; }
      cur = null;
      continue;
    }
    if (!inSec) continue;
    if (/^\s*```/.test(ln)) { cur = null; continue; }   // 围栏里的竖线不算表
    const c = cellsOf(ln);
    if (!c) { cur = null; continue; }
    if (!cur) { cur = { head: c, headAt: i + 1, data: [] }; out.push(cur); continue; }
    if (isSeparator(c)) continue;
    cur.data.push({ at: i + 1, cells: c });
  }
  return out.filter(function (t) { return t.data.length > 0; });
}

/** 表头定位：`格`／`稿` 必填，其余可选。别名按既有总图纸的实写收（L-03）。 */
function columns(head) {
  const idx = {};
  head.forEach(function (h, i) {
    const t = String(h).replace(/\s/g, '');
    if (idx.mix == null && /^(子稿\/套件|子稿或套件|稿或套件|子稿与套件)$/.test(t)) { idx.mix = i; return; }
    if (idx.id == null && /^(格|格位|格id|编号)$/i.test(t)) { idx.id = i; return; }
    if (idx.draft == null && /^(稿|稿件|子稿|分稿)$/.test(t)) { idx.draft = i; return; }
    if (idx.kind == null && /^类型$/.test(t)) { idx.kind = i; return; }
    if (idx.suite == null && /^套件$/.test(t)) { idx.suite = i; return; }
    if (idx.deletePage == null && /^删页$/.test(t)) { idx.deletePage = i; return; }
    if (idx.deleteLight == null && /^灯$/.test(t)) { idx.deleteLight = i; return; }
    if (idx.pointer == null && /^指针$/.test(t)) { idx.pointer = i; }
  });
  return idx;
}

/** 套件名判据：ASCII 标识形的裸词，不是描述、不是路径、不是文件名。 */
function isSuiteToken(s) {
  const t = String(s == null ? '' : s).replace(/`/g, '').trim();
  if (!t) return false;
  if (/\.md$/i.test(t)) return false;
  if (/[\s\u4e00-\u9fa5]/.test(t)) return false;      // 空格与中文一律不是套件名
  if (/[\/\\*]/.test(t)) return false;                // 路径与通配不是套件名
  return /^[A-Za-z][A-Za-z0-9_.-]*$/.test(t);
}

/**
 * 拆 `子稿/套件` 这类复合列：`.md` 段＝稿，标识形裸词＝套件，其余进 others（只报不改）。
 * 一列里写两三样的（`a2-standby-refresh`、`audio-standby`）不替人挑，取第一个并报多值。
 */
function splitMix(raw) {
  const segs = String(raw == null ? '' : raw).replace(/`/g, '').split(/[、,，]/)
    .map(function (s) { return s.trim(); }).filter(Boolean);
  const drafts = [];
  const suites = [];
  const others = [];
  segs.forEach(function (s) {
    if (/\.md$/i.test(s)) drafts.push(s);
    else if (isSuiteToken(s)) suites.push(s);
    else others.push(s);
  });
  return { drafts: drafts, suites: suites, others: others };
}

/**
 * 稿值 → 格里的稿路径。
 * 约定（不是猜）：非 `docs/` 开头但以 `.md` 结尾 ⇒ 按 `docs/wip/_drafts/` 补全；
 * 补全后**必须真存在**（`opts.exists` 给读数），不存在就报「读不出」而不是塞个假路径进格位表。
 */
function resolveDraft(raw, opts) {
  const v = String(raw == null ? '' : raw).replace(/`/g, '').trim();
  if (!v) return { ok: false, why: '这一格没写稿', dangling: false };
  if (!/\.md$/i.test(v)) return { ok: false, why: '稿列写的是「' + v + '」，不是 .md 稿路径', dangling: false };
  if (v.indexOf('docs/') === 0) {
    const there = typeof opts.exists === 'function' ? !!opts.exists(v) : true;
    /* 2026-11-16z 整链论证：**合法稿路径而文件不在盘＝「还没起骨架」，不是「脏数据」**。
       `--plan` 造出来的总图纸天生就是这个态（格已填、稿未起），而它打印的 next 命令
       `--roadmap --write --seed-missing` 原先在这里被判 problems ⇒ 退 3 ⇒ `--seed-missing`
       一步都走不到。更要紧的是编排层第①拍（缺稿→seed）的前提就是「表里有格、稿不在盘」，
       格进不了表，seed 那一拍在新线上是死代码。
       裸名补全失败与「带目录却不在 docs/」仍判 problems：那两种更像把套件名／产品路径填错了，
       不替人猜。 */
    return { ok: true, draft: v, guessed: false, pending: !there };
  }
  /* 带目录却不是 docs/ 开头（`content/a.md`）＝指到产品域去了，不是待写子稿：照旧丢。 */
  if (v.indexOf('/') >= 0) return { ok: false, why: '稿不在 docs/ 下「' + v + '」', dangling: true };
  const dir = String(opts.draftDir || 'docs/wip/_drafts').replace(/\/+$/, '');
  const guess = dir + '/' + v;
  if (typeof opts.exists === 'function' && !opts.exists(guess)) {
    return { ok: false, why: '稿「' + v + '」在 ' + dir + '/ 下也没有', dangling: true };
  }
  return { ok: true, draft: guess, guessed: true };
}

/** 总图纸缺节／缺列时给的可粘贴模板。**机器只给形，不给内容。** */
function roadmapTemplate(planRel) {
  return [
    '## 分格表（机器可读，`--roadmap` 只读这一节）',
    '',
    '| 格 | 类型 | 稿 | 套件 |',
    '|---|---|---|---|',
    '| <格id，如 P1-01> | knife | docs/wip/_drafts/<子稿>.md | <套件名，可留空> |',
    '',
    '> 类型：`knife` 产品刀／`evidence` 取证件／`device`·`hold`·`stamp`·`out` 停点格（永不被自动选）。',
    '> 稿：必须是 `docs/` 下的 `.md`；缺稿格由 `--seed` 起骨架。',
    '> 套件：产品刀必填（落刀后要点名跑）；取证件与停点格可留空。',
    '> 总图纸：' + (planRel || '<总图纸路径>'),
  ].join('\n');
}

/**
 * 一行 → 一格。**这是唯一的行判据**：单表口径与 `--from` 口径都走它，
 * 不存在「旧入口松、新入口紧」两套。
 *
 * 两类读数分开记（L-03）：
 *   problems＝这一行**本身不干净**（表头缺列、id 空／重复、类型不认识、一格多稿／多套件、
 *             稿名悬空）⇒ 人必须裁，`--roadmap` 退 1。
 *   gaps＝这一格**还没写子稿**（列里写的是套件名、描述、指向别处）⇒ 这是总表的正常状态，
 *         不挡解析（既有 28 刀里 21 刀就是这样），但必须逐条点名，否则就成了静默丢。
 * @returns { cell|null, problems[], gaps[] }
 */
function rowToCell(row, idx, opts) {
  const c = row.cells || [];
  const problems = [];
  const gaps = [];
  let direct = false;
  if (!c.length || (c.length === 1 && !c[0])) return { cell: null, problems: problems, gaps: gaps, noDraft: false };
  const id = String(idx.id == null ? '' : c[idx.id] || '').replace(/`/g, '').trim();
  if (!id) { problems.push('第 ' + row.at + ' 行：格 id 为空'); return { cell: null, problems: problems, gaps: gaps, noDraft: false }; }

  /* 复合列（`子稿/套件`）：一段 .md 是稿、一段裸标识是套件，其余只报不猜。 */
  let draftRaw = '';
  let suiteRaw = '';
  let others = [];
  if (idx.mix != null) {
    const m = splitMix(c[idx.mix]);
    draftRaw = m.drafts[0] || '';
    suiteRaw = m.suites[0] || '';
    others = m.others;
    if (m.drafts.length > 1) gaps.push('第 ' + row.at + ' 行：一格写了 ' + m.drafts.length + ' 份稿，只取第一份「' + m.drafts[0] + '」');
    if (m.suites.length > 1) gaps.push('第 ' + row.at + ' 行：一格点了 ' + m.suites.length + ' 个套件，只取第一个「' + m.suites[0] + '」');
  } else {
    draftRaw = idx.draft == null ? '' : String(c[idx.draft] || '');
    suiteRaw = idx.suite == null ? '' : String(c[idx.suite] || '');
  }

  const kind = (idx.kind == null ? 'knife' : String(c[idx.kind] || '').trim()) || 'knife';
  if (KNOWN_KINDS.indexOf(kind) < 0) { problems.push('第 ' + row.at + ' 行：类型不认识「' + kind + '」'); return { cell: null, problems: problems, gaps: gaps, noDraft: false }; }

  const rv = resolveDraft(draftRaw, opts);
  if (!rv.ok) {
    const tail = others.length ? '（该列另有「' + others.join('、') + '」，不是稿路径）' : '';
    const msg = '第 ' + row.at + ' 行：格「' + id + '」' + rv.why + tail;
    if (rv.dangling) problems.push(msg); else gaps.push(msg);
    return { cell: null, problems: problems, gaps: gaps, noDraft: !rv.dangling, pendingSeed: false };
  }
  /* 稿路径合法、文件还没落盘：格照样进表（`--seed-missing` 与编排层第①拍的对象），
     但必须逐条点名——不点名就成了「表里有格、盘上没稿、人以为机器会写」的静默缺口。 */
  if (rv.pending) {
    /* 2026-11-19 闸面刀下线（§4.2-763）：`认领`／`离开全量`／`发版闸` 这三类格要改的是
       图纸与账本（闸面），从来不起稿——它们 Draft 列写的子稿路径按设计就不会落盘。
       照旧报「待骨架」，每张特区图纸都会挂一条永久缺口：机器一直催人「补稿」，
       而补出来的四十一节没有任何机器会消费。改为进 directCells，不归 gaps。 */
    if (DIRECT_CELL_RE.test(String(rv.draft || ''))) {
      direct = true;
    } else {
      gaps.push('第 ' + row.at + ' 行：格「' + id + '」的稿还没起「' + rv.draft + '」（待骨架，不是脏数据；`--seed` 或 `--seed-missing` 补）');
    }
  }

  const suite = String(suiteRaw || '').replace(/`/g, '').trim();
  if (suite && !isSuiteToken(suite)) problems.push('第 ' + row.at + ' 行：套件「' + suite + '」不像套件名（含空格／中文／路径符），照抄不猜');
  /* 套件缺了不是错，是没写：`子稿/套件` 这类二选一列大多只填了稿。归 gaps 才挡得住
     「既有 28 刀一读就退 1」——那种红会逼人拿 `--lenient` 把真错一起按掉。 */
  if (kind === 'knife' && !suite) gaps.push('第 ' + row.at + ' 行：产品刀「' + id + '」没有点名套件（落刀后无法验收）');
  /* 套件名格式对、盘上没这件：现在落刀会先把产品文件写下去，第二圈跑 `--only` 才退 2
     （`--only` 点名取不到件），那时产品已改、只能人回滚。派生这一拍先点名，代价最小。
     归 gaps 不归 problems：先建线、后写套件是合理节奏；真正的硬挡在落刀机器 apply 之前。 */
  if (suite && typeof opts.suiteExists === 'function' && !opts.suiteExists(suite)) {
    gaps.push('第 ' + row.at + ' 行：套件「' + suite + '」在 regression/local|locks|domains 下找不到（落刀后验收跑不了；先写套件或改图纸）');
  }

  const pointer = idx.pointer == null ? '' : String(c[idx.pointer] || '').trim();
  const deletePage = idx.deletePage == null ? '' : String(c[idx.deletePage] || '').replace(/`/g, '').trim();
  const deleteLight = idx.deleteLight == null ? '' : String(c[idx.deleteLight] || '').replace(/`/g, '').trim();
  if (deleteLight && !/^(base|code|link|impact)$/.test(deleteLight)) {
    problems.push('第 ' + row.at + ' 行：灯「' + deleteLight + '」只许 base、code、link、impact');
    return { cell: null, problems: problems, gaps: gaps, noDraft: false, pendingSeed: false };
  }
  if (deleteLight && !deletePage) {
    problems.push('第 ' + row.at + ' 行：格「' + id + '」写了灯没写删页');
    return { cell: null, problems: problems, gaps: gaps, noDraft: false, pendingSeed: false };
  }
  if (deletePage && !deleteLight) gaps.push('第 ' + row.at + ' 行：格「' + id + '」写了删页没写灯');
  const cell = { id: id, kind: kind, draft: rv.draft };
  if (direct) cell.direct = true;
  if (suite) cell.suite = suite;
  if (pointer) cell.pointer = pointer;
  if (deletePage) cell.deletePage = deletePage;
  if (deleteLight) cell.deleteLight = deleteLight;
  return { cell: cell, problems: problems, gaps: gaps, noDraft: false, pendingSeed: !!rv.pending };
}

/**
 * 解析总图纸 → 格位表。
 * 缺省只读 `## 分格表` 一张表（2026-11-16v 行为不变）；`opts.from=<节名>` 读该节全部子表（L-03）。
 * @returns { ok, cells[], problems[], why, template, na }
 */
function parseRoadmap(md, opts) {
  opts = opts || {};
  const planRel = String(opts.plan || '').replace(/\\/g, '/');
  const from = String(opts.from || '').replace(/^#+\s*/, '').trim();
  const tables = from ? findTables(md, from) : (findTable(md) ? [findTable(md)] : []);
  if (!tables.length) {
    return {
      ok: false, cells: [], problems: [], from: from || null,
      why: from
        ? 'NA(总图纸里没有以「' + from + '」开头的节：机器不猜节名，先核人名对不对)'
        : 'NA(总图纸里没有 `## 分格表` 节：机器不猜分刀，先粘模板)',
      template: roadmapTemplate(planRel), na: [from ? 'NA(缺 ' + from + ' 节)' : 'NA(缺 ## 分格表)'],
    };
  }
  const cells = [];
  const problems = [];
  const gaps = [];
  const pendingSeed = [];
  const seen = {};
  const report = [];
  let noDraft = 0;
  tables.forEach(function (t) {
    const idx = columns(t.head);
    const budget = { at: t.headAt, head: t.head.join('|'), rows: t.data.length, used: 0 };
    report.push(budget);
    if (idx.id == null || (idx.draft == null && idx.mix == null)) {
      problems.push('第 ' + t.headAt + ' 行的表头缺 `格`／`稿` 列：不猜列义（表头=' + t.head.join('|') + '）');
      return;
    }
    t.data.forEach(function (row) {
      const one = rowToCell(row, idx, opts);
      one.problems.forEach(function (p) { problems.push(p); });
      one.gaps.forEach(function (g) { gaps.push(g); });
      if (one.pendingSeed && one.cell && !one.cell.direct) pendingSeed.push(one.cell.id);
      if (one.noDraft) noDraft += 1;
      if (!one.cell) return;
      if (seen[one.cell.id]) { problems.push('第 ' + row.at + ' 行：格 id 重复「' + one.cell.id + '」'); return; }
      seen[one.cell.id] = true;
      budget.used += 1;
      cells.push(one.cell);
    });
  });
  if (!cells.length) {
    return {
      ok: false, cells: [], problems: problems, gaps: gaps, from: from || null, tables: report,
      why: 'NA(解析出 0 格：' + problems.length + ' 条数据不干净、' + gaps.length + ' 格没写稿，见 problems／gaps)',
      template: roadmapTemplate(planRel), na: problems.concat(gaps).slice(0, 3),
    };
  }
  const selectable = cells.filter(function (c) { return c.pointer !== 'left' && SELECTABLE.indexOf(c.kind) >= 0; });
  const knifeN = cells.filter(function (c) { return c.kind === 'knife'; }).length;
  if (require('./tenonrail-draft-zone.cjs').isZoneDoc(md) && knifeN === 0) {
    problems.push('特区图纸没有刀格：删页 hold 不能当施工线（先加认领刀，或 --plan --zone 重出骨架）');
  }
  return {
    ok: true, plan: planRel, cells: cells, problems: problems, gaps: gaps, from: from || null, tables: report,
    headAt: tables[0].headAt,
    /* 闸面格：认领／离开全量／发版闸。它们的「稿」按设计不落盘，人要动就直接改图纸与账本。
       单列出来，免得和下一条 gaps 混着看（前者不是缺口）。 */
    directCells: cells.filter(function (c) { return c.direct === true; }).map(function (c) {
      return { id: c.id, kind: c.kind, draft: c.draft };
    }),
    counts: {
      total: cells.length,
      direct: cells.filter(function (c) { return c.direct === true; }).length,
      knife: cells.filter(function (c) { return c.kind === 'knife'; }).length,
      evidence: cells.filter(function (c) { return c.kind === 'evidence'; }).length,
      stop: cells.filter(function (c) { return SELECTABLE.indexOf(c.kind) < 0; }).length,
      selectable: selectable.length,
      unreadable: report.reduce(function (n, t) { return n + t.rows; }, 0) - cells.length,
      noDraft: noDraft,
      pendingSeed: pendingSeed.length,
      pendingSeedIds: pendingSeed.slice(),
      gapCount: gaps.length,
    },
    boundary: from
      ? '只读人点名的那一节（含其全部子表）；没写稿的格进 gaps、数据不干净的进 problems，两类都逐条点名不静默丢；不猜节名、不改总图纸'
      : '只读 `## 分格表`；缺节缺列即退 3 并给模板，不猜分刀、不改总图纸',
    na: [],
  };
}

/** 用解析结果造一份格位表 JSON 文本（与 `playback-line.json` 同形）。 */
function renderLineFile(cells, meta) {
  meta = meta || {};
  const out = {
    schema: 1,
    plan: meta.plan || '',
    note: meta.note || '由 `--roadmap` 从总图纸 `## 分格表` 派生（2026-11-16v）。改格改总图纸，别手改本文件。',
    cells: (cells || []).map(function (c) {
      const o = { id: c.id, kind: c.kind, draft: c.draft };
      if (c.suite) o.suite = c.suite;
      if (c.deletePage) o.deletePage = c.deletePage;
      if (c.deleteLight) o.deleteLight = c.deleteLight;
      o.pointer = c.pointer || null;
      return o;
    }),
  };
  return JSON.stringify(out, null, 2) + '\n';
}

/**
 * 派生不许改进度（2026-11-16z）。
 *
 * `--roadmap --write` 只该改「有哪些格」，不该改「哪些格做完了」：总图纸的 `## 分格表`
 * 里没有指针列，重派生一次就把所有 `pointer=left` 清成 null，`--next` 于是把落过刀的格
 * 重新派一遍——同一刀落第二次，比丢一次进度严重得多（实测：三格全 left 的表重派生后
 * 三格 pointer 全 null）。所以新表里没写指针的格，继承旧表同 id 的指针。
 * 新表显式写了指针（总图纸带指针列）则以新值为准，不拿旧的盖人的决定。
 *
 * @returns { cells, kept }  kept＝这次被继承的格 id（读数用，别静默）
 */
function mergePointers(cells, prevCells) {
  const old = Object.create(null);
  (prevCells || []).forEach(function (c) {
    if (c && c.id && c.pointer) old[c.id] = c;
  });
  const kept = [];
  const out = (cells || []).map(function (c) {
    if (!c || c.pointer || !old[c.id]) return c;
    const prev = old[c.id];
    /* 同 id 不等于同一件事：稿、类型、套件任一变了，旧 pointer 不能继承。
       否则「B-04 v2」这种改稿会被旧 left 静默跳过，永远不进下一圈。
       旧表可能只存了 pointer（没有 draft/kind/suite），缺字段不比，保兼容。 */
    const same = function (k) {
      return !prev[k] || !c[k] || String(prev[k]) === String(c[k]);
    };
    if (!same('draft') || !same('kind') || !same('suite')) {
      return c;
    }
    kept.push(c.id);
    const copy = {};
    Object.keys(c).forEach(function (k) { copy[k] = c[k]; });
    copy.pointer = prev.pointer;
    return copy;
  });
  return { cells: out, kept: kept };
}

/** 缺稿格清单（seed 的对象）。 */
function missingDrafts(cells, existsFn) {
  const list = [];
  (cells || []).forEach(function (c) {
    let has = false;
    try { has = typeof existsFn === 'function' ? !!existsFn(c.draft) : false; } catch (e) { has = false; }
    if (!has) list.push({ id: c.id, kind: c.kind, draft: c.draft });
  });
  return list;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const doc = [
    '# 总案', '', '## 分刀总表', '| 编号 | 刀名 |', '|---|---|', '| P1-01 | 甲 |', '',
    '## 分格表（机器可读）', '',
    '| 格 | 类型 | 稿 | 套件 |',
    '|---|---|---|---|',
    '| P1-01 | knife | docs/wip/_drafts/a.md | p1-01-suite |',
    '| P1-02 | evidence | docs/wip/_drafts/b.md | |',
    '| P1-03 | device | docs/wip/_drafts/c.md | |',
    '', '## 下一节', '| 格 | 稿 |', '|---|---|', '| X | docs/x.md |',
  ].join('\n');
  const r = parseRoadmap(doc, { plan: 'docs/p.md' });
  pass('只读 ## 分格表，不误取别节的表', r.ok && r.cells.length === 3);
  pass('类型缺省以外按表头取', r.ok && r.cells[0].kind === 'knife' && r.cells[0].suite === 'p1-01-suite');
  pass('计数分三类', r.ok && r.counts.knife === 1 && r.counts.evidence === 1 && r.counts.stop === 1);

  const noSec = parseRoadmap('# x\n\n## 别的节\n', { plan: 'docs/p.md' });
  pass('缺节 ⇒ 退 3 且给模板', !noSec.ok && /^NA\(/.test(noSec.why) && /## 分格表/.test(noSec.template));
  const noCol = parseRoadmap('## 分格表\n\n| 编号 | 名 |\n|---|---|\n| A | b |\n', {});
  pass('表头缺列 ⇒ 退 3 不猜', !noCol.ok && /^NA\(/.test(noCol.why));
  const dup = parseRoadmap('## 分格表\n\n| 格 | 稿 |\n|---|---|\n| A | docs/a.md |\n| A | docs/b.md |\n', {});
  pass('格 id 重复只留第一条并报问题', dup.ok && dup.cells.length === 1 && /重复/.test(dup.problems.join('')));
  const badKind = parseRoadmap('## 分格表\n\n| 格 | 类型 | 稿 | 套件 |\n|---|---|---|---|\n| A | knif | docs/a.md | s |\n', {});
  pass('类型不认识就丢这一行（不默认成产品刀）', !badKind.ok);
  const noSuite = parseRoadmap('## 分格表\n\n| 格 | 稿 |\n|---|---|\n| A | docs/a.md |\n', {});
  pass('产品刀缺套件要报（进 gaps 不挡解析）', noSuite.ok && /没有点名套件/.test(noSuite.gaps.join('')) && noSuite.problems.length === 0);
  const outDocs = parseRoadmap('## 分格表\n\n| 格 | 稿 |\n|---|---|\n| A | content/a.md |\n', {});
  pass('稿不在 docs/ 下就丢', !outDocs.ok);
  /* 2026-11-16z 整链论证：`--plan` 造的总图纸＝格已填、稿未起，这是**正常起步态**。
     原先它被判 problems、`--roadmap --write --seed-missing` 退 3 ⇒ 新线一格也派不出来。
     待骨架的格必须进表（`--seed-missing` 与编排层第①拍的对象），但要点名，不许静默。 */
  const pend = parseRoadmap(
    '## 分格表\n\n| 格 | 稿 |\n|---|---|\n| A | docs/wip/_drafts/none.md |\n| B | docs/a.md |\n',
    { plan: 'docs/p.md', exists: function (p) { return p === 'docs/a.md'; } });
  pass('合法稿路径而文件不在＝待起骨架，进 gaps 不进 problems',
    pend.ok && pend.cells.length === 2 && pend.problems.length === 0
    && pend.counts.pendingSeed === 1 && pend.counts.pendingSeedIds[0] === 'A'
    && /还没起/.test(pend.gaps.join('\n')));
  const bare = parseRoadmap('## 分格表\n\n| 格 | 稿 |\n|---|---|\n| A | 没这份.md |\n',
    { plan: 'docs/p.md', exists: function () { return false; } });
  pass('裸名补不出真文件仍判脏（待骨架只放开完整 docs/ 路径，不替人猜文件名）', !bare.ok);

  const j = renderLineFile(r.cells, { plan: 'docs/p.md' });
  let parsed = null;
  try { parsed = JSON.parse(j); } catch (e) { parsed = null; }
  pass('格位表可被 JSON.parse', !!parsed && parsed.cells.length === 3 && parsed.schema === 1);
  pass('pointer 缺省写 null 不写 undefined', !!parsed && parsed.cells[0].pointer === null);
  const bound = parseRoadmap(
    '## 分格表\n\n| 格 | 类型 | 稿 | 套件 | 删页 | 灯 |\n|---|---|---|---|---|---|\n| H-10 | knife | docs/a.md | vue-page-gate | history | link |\n',
    { exists: function () { return true; } });
  pass('删页和灯进格位', bound.ok && bound.cells[0].deletePage === 'history' && bound.cells[0].deleteLight === 'link');
  const badLight = parseRoadmap(
    '## 分格表\n\n| 格 | 类型 | 稿 | 套件 | 灯 |\n|---|---|---|---|---|\n| H-10 | knife | docs/a.md | vue-page-gate | surface |\n',
    { exists: function () { return true; } });
  pass('灯只许四盏套件灯', !badLight.ok && /只许 base/.test(badLight.problems.join('')));
  const boundJson = JSON.parse(renderLineFile(bound.cells, { plan: 'docs/p.md' }));
  pass('格位表带上删页和灯', boundJson.cells[0].deletePage === 'history' && boundJson.cells[0].deleteLight === 'link');

  const miss = missingDrafts(r.cells, function (p) { return p === 'docs/wip/_drafts/a.md'; });
  pass('缺稿清单只列真不存在的', miss.length === 2 && miss[0].id === 'P1-02');

  /* ── `--from`：既有总图纸兼容（L-03） ─────────────────────────────
     真形态：一个 `##` 节下若干 `###` 子节，每子节一张表，表头各写各的
     （P1 那张多一列「挡不挡 OTA」），稿列叫 `子稿/套件`、值多半只有裸文件名。 */
  const legacy = [
    '# 总案', '', '## 分刀总表（待开 ≈ 28 刀）', '',
    '### P1 · 甲', '',
    '| 编号 | 刀名 | 做什么 | 子稿/套件 | 通道 | 依赖 | 挡不挡 OTA |',
    '|---|---|---|---|---|---|---|',
    '| P1-01 | 甲刀 | 做甲 | `a2-standby-refresh`、`audio-standby` | 闸 | — | 否 |',
    '| P1-02 | 乙刀 | 做乙 | `P1-02-x-2026-11-14.md` | OTA | P1-01 | 否 |',
    '| P1-03 | 丙刀 | 做丙 | `p1-03-suite`、`P1-03-z-2026-11-14.md` | 闸 | — | 否 |',
    '', '### P2 · 乙', '',
    '| 编号 | 刀名 | 做什么 | 子稿/套件 | 通道 | 依赖 |',
    '|---|---|---|---|---|---|',
    '| P2-01 | 丙刀 | 做丙 | 子稿 2026-11-14b | OTA | — |',
    '| P2-02 | 丁刀 | 做丁 | `P2-02-y-2026-11-14.md` | 闸 | — |',
    '', '## 排期与队列', '| 编号 | 子稿 |', '|---|---|', '| Z-01 | docs/z.md |',
  ].join('\n');
  const runFrom = function (exists) {
    return parseRoadmap(legacy, {
      plan: 'docs/p.md', from: '分刀总表', draftDir: 'docs/wip/_drafts',
      exists: exists || function () { return true; },
    });
  };
  const lf = runFrom();
  pass('--from 合并节内全部子表（两张表 6 行 → 读得出 3 格）', lf.ok && lf.cells.length === 3 && lf.tables.length === 2);
  pass('--from 不吃别节的表（排期节那行没进来）', lf.ok && !lf.cells.some(function (c) { return c.id === 'Z-01'; }));
  pass('表头别名 `编号` 认成格、`子稿/套件` 一行给两样时拆成稿＋套件',
    (function () {
      const c = (lf.cells || []).filter(function (x) { return x.id === 'P1-03'; })[0];
      return !!c && c.suite === 'p1-03-suite' && c.draft === 'docs/wip/_drafts/P1-03-z-2026-11-14.md';
    })());
  pass('稿值只有裸文件名 ⇒ 按 docs/wip/_drafts/ 补全',
    lf.ok && lf.cells.some(function (c) { return c.id === 'P2-02' && /^docs\/wip\/_drafts\/P2-02-y-2026-11-14\.md$/.test(c.draft); }));
  pass('没写稿的格进 gaps 不静默丢（描述列与多值都点名）',
    /格「P2-01」这一格没写稿/.test(lf.gaps.join('\n')) && /格「P1-01」这一格没写稿/.test(lf.gaps.join('\n'))
    && /不是稿路径/.test(lf.gaps.join('\n')));
  pass('gap 不挡解析（28 刀大半没子稿是常态，不是解析错）', lf.ok && lf.problems.length === 0 && lf.gaps.length === 5);
  pass('unreadable 与 noDraft 各自记账', lf.ok && lf.counts.unreadable === 2 && lf.counts.noDraft === 2);

  const missFile = runFrom(function (rel) { return rel.indexOf('P2-02') < 0; });
  pass('补全后文件不存在 ⇒ 悬空稿算 problems 不入格', missFile.ok && missFile.cells.length === 2 && /稿「P2-02-y-2026-11-14.md」在 docs\/wip\/_drafts\/ 下也没有/.test(missFile.problems.join('\n')));

  const noFromSec = parseRoadmap(legacy, { plan: 'docs/p.md', from: '不存在的节' });
  pass('节名点错 ⇒ 退 3 且不说「缺 ## 分格表」', !noFromSec.ok && /没有以「不存在的节」开头的节/.test(noFromSec.why));
  const deflt = parseRoadmap(legacy, { plan: 'docs/p.md' });
  pass('缺省口径不变：仍只认 ## 分格表，不吃分刀总表', !deflt.ok && /## 分格表/.test(deflt.why));

  pass('套件判据不认中文描述', isSuiteToken('random-page') && !isSuiteToken('随机页只 submit') && !isSuiteToken('regression/emu/**'));
  pass('套件判据不认文件名', !isSuiteToken('P5-01-play-island-2026-11-14.md'));
  pass('复合列拆值不猜：多稿多套件各取第一个并报',
    (function () {
      const s = splitMix('`a-suite`、`b-suite`、`P5-01-x.md`、排期表 §三');
      return s.suites.length === 2 && s.drafts.length === 1 && s.others.length === 1;
    })());

  /* 2026-11-16z：重派生不许改进度。实测过三格全 left 的表重派生后指针全 null，
     下一圈 `--next` 会把落过刀的格重新派一遍——同一刀落第二次。 */
  const mp = mergePointers(
    [{ id: 'A', kind: 'knife', draft: 'docs/a.md' }, { id: 'B', kind: 'knife', draft: 'docs/b.md', pointer: 'left' }],
    [{ id: 'A', pointer: 'left' }, { id: 'B', pointer: 'left' }, { id: 'Z', pointer: 'left' }]
  );
  pass('重派生继承旧指针（已落刀的格不被重置）', mp.cells[0].pointer === 'left' && mp.kept.length === 1 && mp.kept[0] === 'A');
  pass('新表显式写了指针就以新值为准（不拿旧的盖人的决定）',
    mp.cells[1].pointer === 'left'
    && mergePointers([{ id: 'A', pointer: 'taken' }], [{ id: 'A', pointer: 'left' }]).cells[0].pointer === 'taken');
  pass('旧表多出来的格不带进新表（那是真删格）', mp.cells.length === 2);
  const mpChanged = mergePointers(
    [{ id: 'A', kind: 'knife', draft: 'docs/new.md' }],
    [{ id: 'A', kind: 'knife', draft: 'docs/old.md', pointer: 'left' }]
  );
  pass('同 id 改稿不继承旧 left（新稿必须重新进圈）',
    !mpChanged.cells[0].pointer && mpChanged.kept.length === 0);
  pass('合并不改原数组（纯函数）', mp.cells[0] !== undefined && mergePointers([{ id: 'A' }], [{ id: 'A', pointer: 'left' }]).cells[0].pointer === 'left');

  /* 2026-11-16ab：套件名格式对、盘上没这件——落刀会先把产品文件写下去，第二圈跑 --only
     才退 2（点名取不到件），那时产品已改、只能回滚。派生这拍先点名，代价最小。
     不传 suiteExists 时保持沉默（纯函数不读盘，判据由 CLI 注入）。 */
  const ghostSuite = parseRoadmap(
    '## 分格表\n\n| 格 | 类型 | 稿 | 套件 |\n|---|---|---|---|\n| G-01 | knife | docs/g.md | no-such-suite |\n',
    { plan: 'docs/p.md', exists: () => true, suiteExists: (n) => n !== 'no-such-suite' });
  pass('套件不在盘上 ⇒ 点名（落刀后验收跑不了）', ghostSuite.gaps.join('\n').indexOf('no-such-suite') >= 0);
  pass('套件不在盘上归 gaps 不归 problems（硬挡在落刀那拍，这里不阻断建线）',
    ghostSuite.ok && ghostSuite.problems.length === 0 && ghostSuite.cells.length === 1);
  pass('没注入 suiteExists 时不猜（纯函数不读盘）',
    parseRoadmap('## 分格表\n\n| 格 | 类型 | 稿 | 套件 |\n|---|---|---|---|\n| G-02 | knife | docs/g.md | whatever |\n',
      { plan: 'docs/p.md', exists: () => true }).gaps.every(function (g) { return !/找不到/.test(g); }));
  const zoneHold = parseRoadmap(
    '体裁：总图纸\n\n## 围墙\n\n## 分格表\n\n| 格 | 类型 | 稿 |\n|---|---|---|\n| S-01 | hold | docs/a.md |\n',
    { plan: 'docs/z.md', exists: function () { return true; } });
  pass('特区图纸零刀格进 problems', zoneHold.ok && /没有刀格/.test(zoneHold.problems.join('')));

  return { ok: ok, lines: lines };
}

module.exports = {
  KNOWN_KINDS: KNOWN_KINDS,
  SELECTABLE: SELECTABLE,
  findTable: findTable,
  findTables: findTables,
  columns: columns,
  isSuiteToken: isSuiteToken,
  splitMix: splitMix,
  resolveDraft: resolveDraft,
  rowToCell: rowToCell,
  parseRoadmap: parseRoadmap,
  renderLineFile: renderLineFile,
  mergePointers: mergePointers,
  missingDrafts: missingDrafts,
  roadmapTemplate: roadmapTemplate,
  selfCheck: selfCheck,
};
