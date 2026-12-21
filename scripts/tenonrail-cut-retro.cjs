'use strict';

/**
 * 鲁班锁 · 落刀段的成本对账与候选账（docs/鲁班锁-落刀自迭代进化实施方案.md 刀 A）
 *
 * 用法：node scripts/tenonrail-cut-retro.cjs --plan=docs/xxx实施方案.md [--commits=a,b,c]
 *        [--session=<文件>] [--json] [--write] [--verify] [--ledger-seed]
 *
 * 三源：git 侧（逐笔 `%aI`、区间与归属两清单）、会话侧（转调 `scripts/lib/tenonrail-session-trace.cjs`
 * 的归账判据，四段成本）、账侧（读第一把的写方案复盘件与本层上一份落刀复盘件做重复判定）。
 * 秒数一律由 lib 现算；件里的数字全靠 `--verify` 按锚重算，抄不出来。
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const retro = require('./tenonrail-plan-retro.cjs');
const trace = require('./lib/tenonrail-session-trace.cjs');
const isGateRedLine = trace.isGateRedLine;
const rules = require('./lib/tenonrail-retro-rules.cjs');
const execLog = require('./lib/tenonrail-plan-exec-log.cjs');
const cutGuard = require('./lib/tenonrail-plan-cut-guard.cjs');
const auditStd = require('./lib/tenonrail-impl-audit.cjs');
require('./lib/tenonrail-docs-read.cjs').installFsFallback();

const CUT_OUT_DIR = 'docs/plan-exec/落刀复盘';
const WRITING_OUT_DIR = 'docs/plan-exec/耗时复盘';
const PLAN_RE = /实施方案\.md$/;
const CUT_RETRO_FROM = '2026-10-17d';
const SEG_NAMES = ['真改码', '编译', '闸与回归', '返工调查'];

function arg(argv, key) {
  const pre = '--' + key + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(pre) === 0) return argv[i].slice(pre.length);
  }
  return '';
}
function hasFlag(argv, key) {
  return argv.indexOf('--' + key) >= 0;
}
function git(root, args) {
  // 非 ASCII 路径默认被 git 转成八进制转义（`"docs/\350\257..."`），与两份清单里的原文对不上
  // ⇒ 落刀复盘的归属与污染判据必须关 quotepath（实测同一件两种写法差集成"污染"）
  try {
    return execFileSync('git', ['-c', 'core.quotepath=false'].concat(args), { cwd: root, env:require('./lib/tenonrail-project-git.cjs').gitTargetEnv(), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  } catch (e) {
    return '';
  }
}
function norm(p) {
  return String(p || '').trim().replace(/\\/g, '/');
}
function planShortName(planRel) {
  return path.basename(String(planRel || ''), '.md');
}
function ledgerReady() {
  return typeof retro.readJsonl === 'function' && typeof retro.upsertLedger === 'function' && typeof retro.ledgerKey === 'function';
}
function prevLedgerRow(root, planRel, round) {
  if (!ledgerReady()) return null;
  const self = planShortName(planRel) + '.md';
  const rows = retro.readJsonl(root).filter(function (r) {
    return r && r.plan && r.plan !== self && (!round || r.round === round);
  });
  return rows.length ? rows[rows.length - 1] : null;
}
function cutAnchorFor(text, root) {
  const s = retro.peelLedgerFail(String(text || ''));
  const m = s.match(/((?:scripts|regression|docs|content|api|includes|mobile)\/[A-Za-z0-9_\-./\u4e00-\u9fff]+\.(?:cjs|js|php|md)):(\d+)/);
  if (m && fs.existsSync(path.join(root, m[1].split('/').join(path.sep)))) {
    return { anchor: m[1] + ':' + m[2], noAnchorReason: '' };
  }
  const spec = (s.match(/§4\.2-\d+/) || [])[0];
  if (spec && typeof rules.specLockIndex === 'function') {
    const idx = rules.specLockIndex(root);
    const names = (idx.idx && idx.idx[spec]) || [];
    for (let i = 0; i < names.length; i++) {
      const rel = 'regression/local/' + names[i] + '.cjs';
      if (fs.existsSync(path.join(root, rel.split('/').join(path.sep)))) {
        return { anchor: rel + ':1', noAnchorReason: '' };
      }
    }
  }
  return { anchor: '', noAnchorReason: '无锚候选' };
}
function wallNeedleOf(text) {
  return retro.peelLedgerFail(String(text || '')).replace(/^\s*\[(?:FAIL|regression)\]\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 48);
}
/** 与写方案 redSamples 同一条：同一红句出现至少两次，或跨刀仍是锁未覆盖，或已升到建议起规范条，才武装成墙。第一次的新坑不挡下一次。 */
function wallOn(g) {
  const needle = wallNeedleOf((g && g.字样) || '');
  if (!needle) return '';
  const repeat = Number(g.重复 || 0) >= 2;
  const again = g.第二次 === '锁未覆盖' || g.档 === rules.GRADE_ESCALATE;
  return (repeat || again) ? '1' : '';
}
// 件名与第一把（`docs/plan-exec/耗时复盘/`）取同一个形状：整份方案 basename。
// 落刀件要读第一把的候选行做重复判定，`planSlug` 会剥掉「鲁班锁-」与「实施方案」⇒ 两份件名对不上，
// 重复判定静默失效（永远不升格）。`planSlug` 仍用于件内标题与执行记录层，不改它。
function outRel(planRel) {
  return CUT_OUT_DIR + '/' + planShortName(planRel) + '.md';
}
function nowIso() {
  return new Date().toISOString();
}

/** 本刀文件面＝方案的两份清单（转调 cut-guard 的唯一解析，不另写正则）＋方案文档自己。 */
function knifeFiles(md, planRel) {
  const list = (cutGuard.parseProductList(md) || []).concat(cutGuard.parseGateList(md) || []);
  list.push(norm(planRel));
  const seen = {};
  return list.map(norm).filter(function (f) {
    if (!f || seen[f]) return false;
    seen[f] = 1;
    return true;
  });
}

/**
 * 笔次：`--commits` 优先；否则读 §SHA 关系 的「开刀父提交」，区间取 父..HEAD。
 * 禁止 `git log 父..HEAD` 直接当本刀账——区间里会夹他窗笔（不可违背 2）。
 */
function resolveCommits(md, opts, root) {
  const opened = (String(md).match(/开刀 commit[^\n`]{0,10}`([0-9a-f]{7,40})`/) || [])[1] || '';
  const parent = (String(md).match(/开刀父提交[^\n`]{0,12}`([0-9a-f]{7,40})`/) || [])[1] || '';
  let rows = [];
  let range = '';
  let gitRoot=root;
  const fromLog = function (rg) {
    const ends=rg.split('..').map(part=>part.replace(/\^$/,'')).filter(part=>part!=='HEAD');
    gitRoot=require('./lib/tenonrail-project-git.cjs').historyRoot(root,ends);
    return String(git(gitRoot, ['log', '--reverse', '--format=%h|%aI|%s', rg]))
      .split(/\r?\n/).filter(Boolean).map(function (ln) {
        const c = ln.split('|');
        return { h: c[0], aI: c[1], s: c.slice(2).join('|') };
      });
  };
  if (opts.range) {
    range = opts.range;
    rows = fromLog(range);
  } else if (opts.commits) {
    const ids = String(opts.commits).split(/[,\s]+/).filter(Boolean);
    // `a..z` 会把首笔自己排除在区间之外（git 的区间左开）⇒ 手工钉笔时必须从首笔的父算起；
    // 行仍按区间全量列（只钉两端），否则夹在中间的他窗笔不进"他窗笔"那一栏，污染件就没有出处。
    range = ids.length ? (ids[0] + '^..' + ids[ids.length - 1]) : '';
    rows = range ? fromLog(range) : [];
  } else if (parent && opened) {
    const same = parent === opened || parent.indexOf(opened) === 0 || opened.indexOf(parent) === 0;
    range = same ? (opened + '^..' + opened) : (parent + '..' + opened);
    rows = fromLog(range);
  } else if (parent) {
    range = parent + '..HEAD';
    rows = fromLog(range);
  }
  const mine = rows.filter(function (r) { return opened && r.h.indexOf(opened) === 0; })[0];
  const first = rows.length ? rows[0] : null;
  const last = rows.length ? rows[rows.length - 1] : null;
  return {
    ok: rows.length > 0,
    opened: opened,
    gitRoot,
    parent: parent,
    range: range,
    rows: rows,
    first: first,
    last: last,
    openedAt: (mine || first || {}).aI || '',
  };
}

/** 逐笔触碰的文件；用于把"区间"切成"归属本刀"与"他窗"两份清单。 */
function commitFiles(root, sha) {
  return String(git(root, ['show', '--name-only', '--format=', sha]))
    .split(/\r?\n/).map(norm).filter(Boolean);
}
function attribution(root, resolved, mine) {
  const mineSet = {};
  mine.forEach(function (f) { mineSet[f] = 1; });
  const interval = String(git(root, ['diff', '--name-only', resolved.range]))
    .split(/\r?\n/).map(norm).filter(Boolean);
  const touched = {};
  const ownedCommits = [];
  resolved.rows.forEach(function (r) {
    const fs2 = commitFiles(root, r.h);
    const hit = fs2.filter(function (f) { return mineSet[f]; });
    if (hit.length) {
      ownedCommits.push(r);
      fs2.forEach(function (f) { touched[f] = 1; });
    }
  });
  const ownedFiles = Object.keys(touched);
  const polluted = interval.filter(function (f) { return !touched[f]; });
  return {
    区间件数: interval.length,
    归属件数: ownedFiles.length,
    归属文件: ownedFiles,
    污染件数: polluted.length,
    污染文件: polluted,
    本刀笔: ownedCommits,
    他窗笔: resolved.rows.filter(function (r) { return !ownedCommits.some(function (o) { return o.h === r.h; }); }),
  };
}

/** 会话侧窗口：起点＝本刀首笔之前最近一条真人指令，终点＝本刀最后一笔（不是 HEAD，也不是区间尾）。 */
function sessionWindow(root, recs, ownedCommits, openedAt) {
  const prompts = trace.humanPrompts(recs);
  const last = ownedCommits.length ? ownedCommits[ownedCommits.length - 1] : null;
  const endIso = last ? last.aI : nowIso();
  const startRef = trace.toEpoch(openedAt) || (prompts.length ? trace.toEpoch(prompts[prompts.length - 1].timestamp) : 0);
  let from = '';
  for (let i = prompts.length - 1; i >= 0; i--) {
    if (trace.toEpoch(prompts[i].timestamp) <= startRef) { from = prompts[i].timestamp; break; }
  }
  if (!from && openedAt) from = openedAt;
  if (!from && prompts.length) from = prompts[0].timestamp;
  return { from: from, to: endIso };
}

/** 本轮跑过的套件与它们的真实绿证据（供 `已有锁但未跑` 档引用）。 */
function greenRuns(rows) {
  const calls = trace.callsOf(rows);
  const out = [];
  calls.forEach(function (c) {
    const cmd = String((c.input && c.input.command) || '');
    if (!/regression\/run\.cjs|regression\/local\/|plan-impl-audit|ship-spec/.test(cmd)) return;
    const body = trace.resultOf(rows, c.timestamp);
    if (!/all passed|suite OK/.test(body)) return;
    const name = (cmd.match(/--only=([A-Za-z0-9_.,-]+)/) || [])[1]
      || (cmd.match(/local\/([A-Za-z0-9_.-]+)\.cjs/) || [])[1] || 'local';
    out.push(name);
  });
  const seen = {};
  return out.filter(function (n) { if (seen[n]) return false; seen[n] = 1; return true; });
}
function greenRunStructs(rows) {
  const calls = trace.callsOf(rows);
  const out = [];
  calls.forEach(function (c) {
    const cmd = String((c.input && c.input.command) || '');
    if (!/regression\/run\.cjs|regression\/local\/|plan-impl-audit|ship-spec/.test(cmd)) return;
    const body = trace.resultOf(rows, c.timestamp);
    const name = (cmd.match(/--only=([A-Za-z0-9_.,-]+)/) || [])[1]
      || (cmd.match(/local\/([A-Za-z0-9_.-]+)\.cjs/) || [])[1] || 'local';
    out.push({ 套件: name, 命令: cmd.slice(0, 90), 结果: /all passed|suite OK/.test(body) ? 'all passed' : 'suite FAIL' });
  });
  return out;
}

/** 本轮的闸红样本（每段闸只取前三行，去重）。判据只住 lib。 */
function redRows(rows, 笔次, fails) {
  if (typeof isGateRedLine !== 'function') {
    if (fails) fails.push('落刀判据不在');
    return [];
  }
  const calls = trace.callsOf(rows);
  const pits = hardenPits();
  const out = [];
  calls.forEach(function (c) {
    const cmd = String((c.input && c.input.command) || '');
    if (!/--check|--ready|--cut-guard|--self-test|--lint-draft|preflight|plan-impl-audit|run\.cjs local|regression\/local\//.test(cmd)) return;
    const body = trace.resultOf(rows, c.timestamp);
    if (!/FAIL/.test(body)) return;
    trace.failLines(body).slice(0, 3).forEach(function (l) {
      const r = trace.classifyFail(l, pits, {});
      out.push({ 类: r.kind, spec: r.spec || '', 字样: l.trim().slice(0, 110), 笔次: 笔次, 候选: !!r.candidate });
    });
  });
  const n = {};
  out.forEach(function (x) { n[x.字样] = (n[x.字样] || 0) + 1; });
  const seen = {};
  return out.filter(function (x) {
    const k = x.类 + '|' + x.字样;
    if (seen[k]) return false;
    seen[k] = 1;
    x.重复 = n[x.字样] || 1;
    return true;
  });
}
function hardenPits() {
  try { return require('./lib/tenonrail-plan-harden.cjs').pitNames('2026-10-17a'); } catch (e) { return []; }
}

/** 跨刀上一行：排除本方案，避免落刀行把自己的写作行当成上一把刀。 */
function prevRows(root, planRel) {
  if (!ledgerReady()) return [];
  const self = planShortName(planRel) + '.md';
  const rows = [];
  retro.readJsonl(root).forEach(function (r) {
    if (!r || String(r.plan) === '') return;
    if (String(r.plan) !== self) {
      (r.samples || []).forEach(function (s) {
        rows.push({ 类: s.kind || s.类 || '', 字样: s.fp || s.needle || '', 笔次: r.cut_sha || '' });
      });
    }
  });
  return rows;
}

function buildDoc(planRel, got, candRows) {
  const L = [];
  L.push('# 落刀段成本对账 · ' + execLog.planSlug(planRel));
  L.push('');
  L.push('区间：`' + got.resolved.range + '`（笔数 ' + got.resolved.rows.length
    + '，归属本刀 ' + got.att.本刀笔.length + ' 笔，他窗 ' + got.att.他窗笔.length + ' 笔）');
  L.push('会话：' + got.sessionName + '（窗口内 ' + got.windowCount + ' 条）');
  L.push('窗口：' + got.from + ' → ' + got.to);
  L.push(got.pinned ? '窗口口径：人钉' : '窗口口径：推断');
  L.push('对照（同口径才比）：' + (got.对照 || '无对照（口径不齐）'));
  if (got.对照 && got.对照.indexOf('无对照') < 0) L.push('真改码占比 ' + got.真改码占比);
  L.push('门限：' + (typeof retro.consumeVer === 'function' ? retro.consumeVer(auditStd.planDocVer(got.md || ''), retro.readStamp()) : '判据缺席'));
  L.push('');
  L.push('成本表（四段列名与第一把的段类同源，每笔调用认领它到下一笔之间那段，超 90 秒截断；生成：scripts/tenonrail-cut-retro.cjs，`--verify` 可重算）：');
  L.push('');
  L.push('| 段 | 段数 | 调用数 | 活跃分钟 | 红返回数 |');
  L.push('|---|---|---|---|---|');
  SEG_NAMES.forEach(function (n) {
    const r = got.cost.rows.filter(function (x) { return x.kind === n; })[0];
    L.push('| ' + n + ' | ' + (r ? r.runs : 0) + ' | ' + (r ? r.n : 0) + ' | '
      + (r ? (r.ms / 60000).toFixed(2) : '0.00') + ' | ' + (r ? r.reds : 0) + ' |');
  });
  L.push('');
  L.push('合计：调用 ' + got.cost.span.calls + ' 次，活跃 ' + (got.activeMs / 60000).toFixed(2)
    + ' 分钟，首末调用跨度 ' + ((got.cost.span.lastMs - got.cost.span.firstMs) / 60000).toFixed(2) + ' 分钟。');
  L.push('');
  L.push('## 归属与污染');
  L.push('');
  L.push('| 面 | 件数 | 明细 |');
  L.push('|---|---|---|');
  L.push('| 区间（父..HEAD 全量） | ' + got.att.区间件数 + ' | ' + (got.att.区间件数 - got.att.归属件数) + ' 件不属本刀 |');
  L.push('| 归属本刀（清单∩逐笔触碰） | ' + got.att.归属件数 + ' | ' + got.att.归属文件.slice(0, 8).join('、')
    + (got.att.归属件数 > 8 ? ' 等 ' + got.att.归属件数 + ' 件' : '') + ' |');
  L.push('');
  if (got.att.污染件数) {
    L.push('污染 ' + got.att.污染件数 + ' 件（区间里有但不在本刀文件面，属他窗夹带）：'
      + got.att.污染文件.slice(0, 6).join('、') + (got.att.污染文件.length > 6 ? ' 等' : ''));
    L.push('污染笔：' + got.att.他窗笔.map(function (r) { return r.h; }).join('、'));
  } else {
    L.push('污染 0 件（区间与归属两份清单一致）');
  }
  L.push('');
  L.push('归属判据＝「方案两份清单的文件面（含方案文档自身）∩ 逐笔触碰」。两把闸面刀共用同一批件（`tenonrail-plan-gate.cjs`、`run.cjs`、规范）时，');
  L.push('后一把的笔会落进前一把的文件面 ⇒ 缺省区间（`开刀父..HEAD`）只能当粗账；要细账就 `--commits=首笔,尾笔` 钉死本刀自己的区间再跑。');
  L.push('下表逐笔列归属与 subject，供人核对"文件面说它是本刀、subject 说不是"的那种夹带（实测第四刀区间：');
  L.push('`87654798`/`39a09815` 是别人那把规范刀的笔，却因同改规范与套件被文件面认成本刀 ⇒ 只有这张表能让人看出来）。');
  L.push('');
  L.push('### 逐笔归属（人核这列，别只信上面的件数）');
  L.push('');
  L.push('| 笔 | 作者时间 | 归属 | subject |');
  L.push('|---|---|---|---|');
  const owned = {};
  got.att.本刀笔.forEach(function (r) { owned[r.h] = 1; });
  got.resolved.rows.forEach(function (r) {
    L.push('| ' + r.h + ' | ' + r.aI + ' | ' + (owned[r.h] ? '本刀' : '他窗') + ' | '
      + String(r.s || '').replace(/\|/g, '/').slice(0, 46) + ' |');
  });
  L.push('');
  L.push('## 坑类候选（三档：新坑候选 / 已有锁但未跑 / 建议起规范条）');
  L.push('');
  if (!candRows.length) {
    L.push('本轮闸面零红记录（或红样未落在会话件里）。');
  } else {
    L.push('| 类 | §4.2 号 | 档 | 字样 |');
    L.push('|---|---|---|---|');
    candRows.forEach(function (x) {
      L.push('| ' + x.类 + ' | ' + (x.spec || '—') + ' | ' + (x.档 || x.grade || '—') + ' | ' + (x.字样 || x.text || '') + ' |');
    });
  }
  L.push('');
  L.push('结论：' + got.结论);
  L.push('');
  return L.join('\n');
}

function collect(root, opts) {
  if (!ledgerReady()) {
    return { ok: false, fails: ['落刀收尾：判据缺席（归写方案自进化那把）——账落不了，闭环半截'] };
  }
  const planAbs = path.join(root, String(opts.plan).replace(/\//g, path.sep));
  if (!fs.existsSync(planAbs)) {
    return { ok: false, fails: ['方案不在盘上：' + opts.plan] };
  }
  const md = fs.readFileSync(planAbs, 'utf8');
  const resolved = resolveCommits(md, opts, root);
  if (!resolved.ok) {
    return {
      ok: false,
      fails: ['git 笔取不到（区间空或「开刀父提交」没钉）。取数命令：git log --format=%h|%aI|%s <父>..HEAD；'
        + '或显式传 --commits=a,b,c 后重跑 --write。'],
    };
  }
  const mine = knifeFiles(md, opts.plan);
  const att = attribution(resolved.gitRoot, resolved, mine);
  if (!att.本刀笔.length) {
    return { ok: true, skip: true, reason: '区间里没有一笔碰到本刀文件面，本轮没落刀 ⇒ 跳过成本对账且不产件' };
  }
  let recs;
  let sessionName = '';
  if (opts.session) {
    const found = trace.findSessionFile(root, opts.session);
    if (!found.ok) {
      return { ok: false, fails: ['指定的会话件不在目录里：' + opts.session + '；候选：' + (found.tried || []).join('、')] };
    }
    if (found.compaction) recs = trace.parseCompactionDir(found.file.abs, path.basename(String(opts.plan || '')).replace(/\.md$/i, ''));
    else recs = trace.parseFile(found.file.abs);
    if (found.cursor && !found.compaction) recs = trace.stampCursor(recs);
    sessionName = found.file.name;
  } else {
    const loaded = trace.loadForPlan(root, path.basename(String(opts.plan || '')));
    if (!loaded.ok) {
      return { ok: false, fails: ['会话件不可得；候选目录：' + (loaded.tried || []).join('、')
        + '。给动作：显式传 --session=<会话件> 后重跑 --write。'] };
    }
    recs = loaded.recs;
    sessionName = loaded.sessionName;
  }
  const win = opts.from && opts.to
    ? { from: opts.from, to: opts.to }
    : sessionWindow(root, recs, att.本刀笔, resolved.openedAt);
  const rows = trace.pickWindow(recs, win.from, win.to);
  const cost = trace.costByKind(rows, trace.cutClassify);
  const activeMs = cost.rows.reduce(function (a, r) { return a + r.ms; }, 0);
  const greens = greenRunStructs(rows);
  const table = rules.ruleTable(root, auditStd.planDocVer(md), opts.plan);
  const cur = redRows(rows, (resolved.opened || resolved.first.h || '').slice(0, 8));
  // 只有 lib 判成真候选的行才进三档表：汇总行与"已有条文拦截"是既有拦截面，进表就是把老红当新坑
  const graded = rules.escalate(cur.filter(function (r) { return r.候选; }), prevRows(root, opts.plan), table, greens, rules.specLockIndex(root), null, { from: win.from, to: win.to });
  const codeMs = (cost.rows.filter(function (x) { return x.kind === '真改码'; })[0] || {}).ms || 0;
  const pinned = !!(opts.from && opts.to);
  const prev = prevLedgerRow(root, opts.plan, '落刀');
  const 对照 = pinned && prev && prev.口径 === '钉住'
    ? ('上一刀 ' + prev.plan)
    : '无对照（口径不齐）';
  return {
    ok: true,
    md: md,
    resolved: resolved,
    att: att,
    sessionName: sessionName,
    from: win.from,
    to: win.to,
    windowCount: rows.length,
    cost: cost,
    activeMs: activeMs,
    greens: greens,
    graded: graded,
    结论: rules.conclusion(graded),
    pinned: pinned,
    对照: 对照,
    真改码占比: activeMs ? ((codeMs / activeMs) * 100).toFixed(1) + '%' : '0%',
  };
}

function elapsedWallMin(owned) {
  const rows = owned || [];
  if (rows.length < 2) return null;
  const a = Date.parse(String(rows[0].aI || ''));
  const b = Date.parse(String(rows[rows.length - 1].aI || ''));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Number(((b - a) / 60000).toFixed(2));
}
function cutCostSum(cost) {
  let s = 0;
  Object.keys(cost || {}).forEach(function (k) {
    const n = Number(cost[k]);
    if (Number.isFinite(n)) s += n;
  });
  return Number(s.toFixed(2));
}
function cutLedgerRow(root, got, graded, planRel) {
  const tail = (got.resolved.rows[got.resolved.rows.length - 1] || {}).h || '';
  const plan = planShortName(planRel) + '.md';
  const samples = (graded || []).map(function (g) {
    const anc = cutAnchorFor(g.字样 || '', root);
    const needle = wallNeedleOf(g.字样 || '');
    return {
      fp: trace.redFp(g.字样 || ''),
      kind: g.类 || '',
      anchor: anc.anchor,
      noAnchorReason: anc.noAnchorReason,
      needle: needle,
      // §4.2-678：无锚候选不立墙（noAnchorReason 已在上一行记着）——闸自己的汇总句不许再逼下一份方案逐字引用它
      wall: anc.anchor ? wallOn(g) : '',
      第二次: g.第二次 || trace.knifeHit([], g.字样 || '', null, null),
    };
  });
  const cost = {};
  SEG_NAMES.forEach(function (n) {
    const r = (got.cost.rows || []).filter(function (x) { return x.kind === n; })[0];
    cost[n] = r ? Number((r.ms / 60000).toFixed(2)) : 0;
  });
  const row = {
    key: retro.ledgerKey(planShortName(planRel) + '.md', tail),
    plan: plan,
    cut_sha: tail,
    from: got.from,
    to: got.to,
    window_count: got.windowCount,
    calls: got.cost.span.calls,
    active_min: (got.activeMs / 60000).toFixed(2),
    cut_cost_sum: cutCostSum(cost),
    samples: samples,
    round: '落刀',
    cut_cost: cost,
    处置: samples.map(function (s) { return s.anchor; }).filter(Boolean),
    口径: got.pinned ? '钉住' : '推断',
    来源: '本刀 --write',
  };
  const wall = elapsedWallMin(got.att && got.att.本刀笔);
  if (wall != null) row.elapsed_min = wall.toFixed(2);
  return row;
}
function writeCutLedger(root, got, planRel) {
  const row = cutLedgerRow(root, got, got.graded, planRel);
  const prev = retro.readJsonl(root).filter(function (r) { return r && r.key === row.key; })[0];
  if (prev && String(prev.active_min) === String(row.active_min) && String(prev.calls) === String(row.calls) && String(prev.elapsed_min) === String(row.elapsed_min) && prev.round === '落刀') {
    return '幂等跳过';
  }
  if (prev && prev.round === '写作') return '不回写写作行';
  const md = fs.readFileSync(path.join(root, planRel), 'utf8');
  row.fileFace = retro.planFileFace(md);
  row.ledgerFields = ['key', 'plan', 'cut_sha', 'from', 'to', 'window_count', 'calls', 'active_min', 'samples', 'fileFace', 'ledgerFields'];
  const up = retro.upsertLedger(root, row);
  if (!up || up.ok !== true) return (up && up.why) || '台账行缺格';
  return '已写';
}
function seedLedger(root) {
  [CUT_OUT_DIR, WRITING_OUT_DIR].forEach(function (dir) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) return;
    const have = {};
    retro.readJsonl(root).forEach(function (r) { if (r && r.plan) have[r.plan] = 1; });
    fs.readdirSync(abs).forEach(function (name) {
      if (!/实施方案\.md$/.test(name) || name.charAt(0) === '_' || have[name]) return;
      const row = {
        key: retro.ledgerKey(name, 'seed'),
        plan: name,
        cut_sha: 'seed',
        from: '',
        to: '',
        window_count: 0,
        calls: 0,
        active_min: '',
        samples: [],
        round: dir === CUT_OUT_DIR ? '落刀' : '写作',
        口径: '历史件原样',
        来源: '登记既有件',
      };
      const prev = retro.readJsonl(root).filter(function (r) { return r && r.key === row.key; })[0];
      if (prev) return;
      retro.upsertLedger(root, row);
    });
  });
}
function runCutRetro(root, opts) {
  const got = collect(root, opts);
  if (!got.ok) return { ok: false, fails: got.fails };
  if (got.skip) return { ok: true, skip: true, reason: got.reason };
  const doc = buildDoc(opts.plan, got, got.graded);
  return { ok: true, doc: doc, outRel: outRel(opts.plan), graded: got.graded, cost: got.cost, att: got.att, got: got };
}

/** --verify：按件头锚（区间笔数 / 窗口内条数 / 四段调用数）重算比对。 */
function verifyCutRetro(root, planRel) {
  const fails = [];
  const abs = path.join(root, outRel(planRel).replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) {
    fails.push('落刀复盘件不存在：' + outRel(planRel) + '。跑 node scripts/tenonrail-cut-retro.cjs --plan=' + planRel + ' --write');
    return fails;
  }
  const src = fs.readFileSync(abs, 'utf8');
  const rangeLine = (src.match(/^区间：`([^`]+)`（笔数 (\d+)，归属本刀 (\d+) 笔，他窗 (\d+) 笔）/m) || []);
  const sessLine = (src.match(/^会话：(\S+)（窗口内 (\d+) 条）/m) || []);
  const winLine = (src.match(/^窗口：(\S+) → (\S+)$/m) || []);
  if (!rangeLine[1] || !sessLine[1]) {
    fails.push('件缺锚（区间 / 会话）——无锚即不可复算，重跑 --write');
    return fails;
  }
  // 复算必须照件里钉的区间跑：缺省 `开刀父..HEAD` 会随仓库前进而变，那样 `--verify` 是自己跟自己对不上。
  // §4.2-665：件头那串**原样**当区间用，不拆成笔列表——拆了会被 commits 枝补成 `a^..b`（多算出父笔，
  // 缺省枝写出的 `父..开刀笔` 会从 1 笔变 2 笔并把父笔算成他窗），播放族刀落刀轮实测踩过。
  const got = collect(root, {
    plan: planRel,
    session: sessLine[1],
    from: winLine[1] || '',
    to: winLine[2] || '',
    range: String(rangeLine[1] || ''),
  });
  if (!got.ok) {
    fails.push('复算取不到数（' + (got.fails || []).join('；') + '）');
    return fails;
  }
  if (String(got.resolved.rows.length) !== String(rangeLine[2])) {
    fails.push('件区间笔数 ' + rangeLine[2] + ' 与现算 ' + got.resolved.rows.length + ' 不符 ⇒ 数字被手改过，重跑 --write');
  }
  if (String(got.att.本刀笔.length) !== String(rangeLine[3]) || String(got.att.他窗笔.length) !== String(rangeLine[4])) {
    fails.push('件归属/他窗笔数与现算不符（本刀 ' + got.att.本刀笔.length + '、他窗 ' + got.att.他窗笔.length + '）⇒ 重跑 --write');
  }
  if (String(got.windowCount) !== String(sessLine[2])) {
    fails.push('件窗口内条数 ' + sessLine[2] + ' 与现算 ' + got.windowCount + ' 不符 ⇒ 数字被手改过，重跑 --write');
  }
  SEG_NAMES.forEach(function (n) {
    const r = got.cost.rows.filter(function (x) { return x.kind === n; })[0];
    const row = src.match(new RegExp('\\|\\s*' + n + '\\s*\\|\\s*(\\d+)\\s*\\|\\s*(\\d+)\\s*\\|\\s*([0-9.]+)', ''));
    if (!row && r) { fails.push('件缺段行：' + n); return; }
    if (row && !r && (Number(row[1]) || Number(row[2]))) { fails.push('段 ' + n + ' 现算没有这段，件里却有数'); return; }
    if (row && r && (String(row[1]) !== String(r.runs) || String(row[2]) !== String(r.n) || String(row[3]) !== (r.ms / 60000).toFixed(2))) {
      fails.push('段 ' + n + ' 与现算不符：件 ' + row[1] + '/' + row[2] + '/' + row[3] + ' vs 现算 ' + r.runs + '/' + r.n + '/' + (r.ms / 60000).toFixed(2));
    }
  });
  if (!got.att.污染件数 && /污染 [1-9]/.test(src)) fails.push('件标了污染但现算差集为空 ⇒ 归属判据变了，重跑 --write');
  if (got.att.污染件数 && !/污染 \d+ 件/.test(src)) fails.push('现算差集非空却没有 `污染` 行（冒领他人改动）');
  if (ledgerReady()) {
    const plan = planShortName(planRel) + '.md';
    const same = retro.readJsonl(root).filter(function (r) { return r && r.key && r.plan === plan && r.round === '落刀'; });
    const keys = {};
    same.forEach(function (r) { keys[r.key] = (keys[r.key] || 0) + 1; });
    Object.keys(keys).forEach(function (k) { if (keys[k] > 1) fails.push('台账同 key 不唯一：' + k); });
    same.forEach(function (r) {
      if (r.round === '写作') fails.push('落刀核对回写了写作行');
      (r.samples || []).forEach(function (s) {
        if (s && !s.anchor && !s.noAnchorReason) fails.push('空锚没有 noAnchorReason');
      });
    });
  }
  return fails;
}

/** 翻面门转调：只 push 红，绝不 console.warn、绝不 return ok（§4.2-639）。 */
function cutRetroArtifact(md, planRel, root, fails) {
  root = root || process.cwd();
  fails = fails || [];
  if (!PLAN_RE.test(String(planRel || ''))) return;
  if (!/状态：\s*已开刀/.test(String(md || ''))) return;
  const ver = auditStd.planDocVer(md);
  if (!ver || String(ver) < CUT_RETRO_FROM) return;
  const rel = outRel(planRel);
  const abs = path.join(root, rel.replace(/\//g, path.sep));
  if (String(ver) >= '2026-10-17o' && typeof retro.consumeLedger === 'function') retro.consumeLedger(md, fails);
  if (!fs.existsSync(abs) && String(ver) >= '2026-10-17o') recordCutRow(root, planRel);
  if (!fs.existsSync(abs)) {
    fails.push('开刀守卫：缺落刀段成本件 ' + rel + '。跑 node scripts/tenonrail-cut-retro.cjs --plan=' + planRel + ' --write（规范 §4.2-639）');
    return;
  }
  const src = fs.readFileSync(abs, 'utf8');
  ['区间：', '会话：', '成本表', '归属', '候选', '结论：'].forEach(function (k) {
    if (src.indexOf(k) < 0) {
      fails.push('开刀守卫：成本件 ' + rel + ' 缺字段「' + k + '」（无锚即不可复算，重跑 --write；规范 §4.2-639）');
    }
  });
  if (!SEG_NAMES.every(function (n) { return new RegExp('\\|\\s*' + n + '\\s*\\|').test(src); })) {
    fails.push('开刀守卫：成本件 ' + rel + ' 的四段表不全（真改码 / 编译 / 闸与回归 / 返工调查 缺一即红；规范 §4.2-639）');
  }
  if (/结论：\s*$/.test(src)) {
    fails.push('开刀守卫：成本件 ' + rel + ' 的结论行空白＝冒充"无需复盘"（须写「有候选 N 条」或「本轮无可吸纳」；规范 §4.2-639）');
  }
  verifyCutRetro(root, planRel).forEach(function (f) {
    fails.push('开刀守卫：' + f + '（规范 §4.2-639）');
  });
  if (String(ver) < '2026-10-17o') return;
  if (typeof retro.readJsonl !== 'function' || typeof retro.consumeLedger !== 'function') {
    fails.push('开刀守卫：消费判据缺席（闭环半截，归写方案自进化那把）');
    return;
  }
  const plan = planShortName(planRel) + '.md';
  let hit = retro.readJsonl(root).filter(function (r) { return r && r.plan === plan && r.round === '落刀'; });
  if (!hit.length) {
    recordCutRow(root, planRel);
    hit = retro.readJsonl(root).filter(function (r) { return r && r.plan === plan && r.round === '落刀'; });
  }
  if (!hit.length) fails.push('开刀守卫：落刀行没落进台账（跑 --write）');
}
function recordCutRow(root, planRel) {
  const got = collect(root, { plan: planRel });
  if (!got.ok || got.skip) return;
  const doc = buildDoc(planRel, got, got.graded);
  const abs = path.join(root, outRel(planRel).replace(/\//g, path.sep));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  if (!fs.existsSync(abs)) fs.writeFileSync(abs, doc, 'utf8');
  writeCutLedger(root, got, planRel);
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const fx = [
    { type: 'user', timestamp: '2026-10-17T05:00:00.000Z', message: { role: 'user', content: [{ type: 'text', text: '开工' }] } },
    { type: 'assistant', timestamp: '2026-10-17T05:01:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'scripts/tenonrail-cut-retro.cjs' } }] } },
    { type: 'assistant', timestamp: '2026-10-17T05:02:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'cd mobile && ./gradlew compileReleaseJavaWithJavac' } }] } },
    { type: 'assistant', timestamp: '2026-10-17T05:03:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node regression/run.cjs local --only=ship-spec-lock' } }] } },
    { type: 'user', timestamp: '2026-10-17T05:03:30.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: '[regression] suite OK: local/ship-spec-lock\n[regression] all passed' }] } },
    { type: 'assistant', timestamp: '2026-10-17T05:04:00.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'scripts/lib/tenonrail-session-trace.cjs' } }] } },
  ];
  const cost = trace.costByKind(fx, trace.cutClassify);
  const kinds = cost.rows.map(function (r) { return r.kind; });
  pass('落刀夹具：四段各归其位（改码 / 编译 / 闸与回归 / 返工调查）',
    kinds.indexOf('真改码') >= 0 && kinds.indexOf('编译') >= 0 && kinds.indexOf('闸与回归') >= 0 && kinds.indexOf('返工调查') >= 0);
  pass('落刀夹具：段名不新造（与 CUT_SEGS 逐字同）',
    kinds.every(function (k) { return trace.CUT_SEGS.indexOf(k) >= 0; }));
  pass('落刀夹具：绿证据从 run.cjs 的真实绿返回里取', greenRuns(fx).indexOf('ship-spec-lock') >= 0);
  pass('升格门槛：单次出现不升格', (function () {
    const t = rules.ruleTable(process.cwd(), '2026-10-17a', 'docs/x.md');
    const r = rules.escalate([{ 类: '从没见过的形状', 字样: '[FAIL] 从没见过的形状', 笔次: 'aaaaaaa' }], [], t, []);
    return r.length === 1 && r[0].档 === rules.GRADE_NEW;
  })());
  pass('升格门槛：同类第二次出现且仍无锁才升格', (function () {
    const t = rules.ruleTable(process.cwd(), '2026-10-17a', 'docs/x.md');
    const r = rules.escalate([{ 类: '从没见过的形状', 字样: '[FAIL] 从没见过的形状', 笔次: 'bbbbbbb' }],
      [{ 类: '从没见过的形状', 字样: '[FAIL] 从没见过的形状', 笔次: 'aaaaaaa' }], t, []);
    return r.length === 1 && r[0].档 === rules.GRADE_ESCALATE;
  })());
  pass('已有锁档必须带绿证据，没证据退回候选', (function () {
    const t = rules.ruleTable(process.cwd(), '2026-10-17a', 'docs/x.md');
    const one = rules.escalate([{ 类: 'x', 字样: '[FAIL] 某条（规范 §4.2-119）', 笔次: 'c' }], [], t, []);
    const two = rules.escalate([{ 类: 'x', 字样: '[FAIL] 某条（规范 §4.2-119）', 笔次: 'c' }], [], t, ['§4.2-119']);
    return one[0].档 === rules.GRADE_NEW && two[0].档 === rules.GRADE_LOCKED;
  })());
  pass('结论行不留空白', rules.conclusion([]) === rules.GRADE_NONE
    && /^有候选 \d+ 条$/.test(rules.conclusion([{ 档: rules.GRADE_NEW }])));
  pass('墙：同一红句出现两次才武装，只出现一次不挡下一次',
    wallOn({ 字样: '[FAIL] 同一句红', 重复: 2, 档: rules.GRADE_NEW }) === '1'
    && wallOn({ 字样: '[FAIL] 同一句红', 重复: 1, 档: rules.GRADE_NEW }) === '');
  pass('墙必须带真锚（§4.2-678）：无锚候选只记账，有锚且够重复才武装', (function () {
    const root = path.join(__dirname, '..');
    const got = { resolved: { rows: [{ h: 'x' }] }, from: 'f', to: 't', windowCount: 1, activeMs: 0, cost: { rows: [], span: { calls: 1 } } };
    const noAnc = cutLedgerRow(root, got,
      [{ 字样: '[FAIL] 写方案门：这面墙还没变成检查', 类: '未分类', 重复: 2, 档: rules.GRADE_ESCALATE, 笔次: 'aaaaaaa' }], 'docs/某方案.md');
    const withAnc = cutLedgerRow(root, got,
      [{ 字样: '[FAIL] scripts/tenonrail-plan-retro.cjs:208 的墙取样漏了锚', 类: '未分类', 重复: 2, 档: rules.GRADE_ESCALATE, 笔次: 'bbbbbbb' }], 'docs/某方案.md');
    const a = (noAnc.samples || [])[0] || {};
    const b = (withAnc.samples || [])[0] || {};
    return a.wall !== '1' && a.anchor === '' && /无锚候选/.test(String(a.noAnchorReason || ''))
      && b.wall === '1' && b.anchor !== '';
  })());
  return { ok: ok, lines: lines };
}

function main() {
  const evolve = require('./lib/tenonrail-evolve-skip.cjs');
  const jumped = evolve.shouldSkip(process.argv);
  if (jumped) {
    process.stdout.write('[进化] 这条命令跑过，所读文件未变，直接停，不再重跑。要重跑：TENONRAIL_EVOLVE_RERUN=1\n');
    process.exit(jumped.code);
  }
  evolve.armExit(process.argv);
  const root = path.join(__dirname, '..');
  const argv = process.argv.slice(2);
  const plan = arg(argv, 'plan');
  if (!plan) {
    process.stderr.write('[tenonrail-cut-retro] 用法：--plan=docs/某实施方案.md [--commits=a,b,c --session --from --to --write --verify --json]\n');
    process.exit(2);
  }
  const planRel = plan.replace(/\\/g, '/');
  if (hasFlag(argv, 'verify')) {
    const f = verifyCutRetro(root, planRel);
    if (f.length) {
      f.forEach(function (x) { process.stderr.write('[FAIL] ' + x + '\n'); });
      process.exit(1);
    }
    process.stdout.write('[OK] 成本件与现算一致（' + outRel(planRel) + '）\n');
    process.exit(0);
  }
  const r = runCutRetro(root, {
    plan: planRel,
    commits: arg(argv, 'commits'),
    session: arg(argv, 'session'),
    from: arg(argv, 'from'),
    to: arg(argv, 'to'),
  });
  if (!r.ok) {
    (r.fails || []).forEach(function (x) { process.stderr.write('[FAIL] ' + x + '\n'); });
    process.exit(1);
  }
  if (r.skip) {
    process.stdout.write('[skip] ' + r.reason + '\n');
    process.exit(0);
  }
  if (hasFlag(argv, 'ledger-seed')) seedLedger(root);
  if (hasFlag(argv, 'write')) {
    const abs = path.join(root, r.outRel.replace(/\//g, path.sep));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, r.doc, 'utf8');
    process.stdout.write('[写] 成本件：' + r.outRel + '；台账 ' + writeCutLedger(root, r.got, planRel) + '\n');
  }
  if (hasFlag(argv, 'json')) {
    process.stdout.write(JSON.stringify({ cost: r.cost, att: r.att, graded: r.graded }, null, 2) + '\n');
  } else {
    process.stdout.write(r.doc);
  }
  process.exit(0);
}

if (require.main === module) {
  if (hasFlag(process.argv.slice(2), 'self-check')) {
    const s = selfCheck();
    console.log(s.lines.join('\n'));
    process.exit(s.ok ? 0 : 1);
  }
  main();
}

module.exports = {};
module.exports.CUT_OUT_DIR = CUT_OUT_DIR;
module.exports.SEG_NAMES = SEG_NAMES;
module.exports.CUT_RETRO_FROM = CUT_RETRO_FROM;
module.exports.outRel = outRel;
module.exports.runCutRetro = runCutRetro;
module.exports.verifyCutRetro = verifyCutRetro;
module.exports.cutRetroArtifact = cutRetroArtifact;
module.exports.selfCheck = selfCheck;
module.exports.elapsedWallMin = elapsedWallMin;
