'use strict';
/**
 * 交接单自动整理（流程工具化第 2 格）：
 *   把交接单顶部的「交接头」交给机器生成——轮次、当前项、队列计数、阻塞、
 *   最近提交（逐个用 git cat-file 核存在）、下轮开工点，全部从看板/锁件/交接/仓库现取。
 *
 *   node scripts/tenonrail-handover.cjs --check    # 交接头与机器重算不一致退 1
 *   node scripts/tenonrail-handover.cjs --write    # 重写两个标记之间的交接头
 *   node scripts/tenonrail-handover.cjs --report   # 只打印机器重算的交接头
 *
 * 只读机器事实；--write 只改 <!-- handover-auto:start/end --> 之间。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const watchdog = require('./tenonrail-process-watchdog.cjs');
const clock = require('./tenonrail-round-clock.cjs');

const ROOT = path.resolve(__dirname, '..');
const HANDOVER_REL = path.join('docs', 'wip', '_托管交接.md');
const ARCHIVE = 'docs/wip/_托管交接归档-2026-10-31.md';
/* 主人 2026-11-18：交接闸下线，不再挡发版。--check/--write 退出 0 且不改正文。 */
const RETIRED = true;
const BOARD_PREFIX = '两窗协作看板-';
const MARK_START = '<!-- handover-auto:start -->';
const MARK_END = '<!-- handover-auto:end -->';
const QUEUE_KEYS = ['可开刀', '稿已交', '开刀中', '无稿', '待返修', '写稿中', '修稿中', '认领中'];
const STATUS_MAP = [
  ['托管写稿中', '写稿中'],
  ['托管修稿中', '修稿中'],
  ['认领中', '认领中'],
  ['已收', '已收'],
  ['可开刀', '可开刀'],
  ['稿已交', '稿已交'],
  ['开刀中', '开刀中'],
  ['待返修', '待返修'],
  ['无稿', '无稿']
];

function readHandover(root) {
  return fs.readFileSync(path.join(root || ROOT, HANDOVER_REL), 'utf8');
}

function boardPath(root) {
  const dir = path.join(root || ROOT, 'docs');
  const files = fs.readdirSync(dir).filter(function (f) {
    return f.indexOf(BOARD_PREFIX) >= 0 && /\.md$/.test(f);
  }).sort();
  return files.length ? path.join(dir, files[files.length - 1]) : null;
}

function classifyStatus(status) {
  const s = String(status || '').trim();
  for (let i = 0; i < STATUS_MAP.length; i += 1) {
    if (s.indexOf(STATUS_MAP[i][0]) === 0) return STATUS_MAP[i][1];
  }
  return '其他';
}

function parseQueue(md) {
  const counts = {};
  QUEUE_KEYS.forEach(function (k) { counts[k] = 0; });
  counts['已收'] = 0;
  String(md).split(/\r?\n/).forEach(function (line) {
    if (!/^\|\s*\d+\s*\|/.test(line)) return;
    const cells = line.split('|').map(function (s) { return s.trim(); });
    const kind = classifyStatus(cells[5]);
    if (counts[kind] == null) counts[kind] = 0;
    counts[kind] += 1;
  });
  return counts;
}

function parseBlockers(md) {
  const out = [];
  String(md).split(/\r?\n/).forEach(function (line) {
    if (!/^\|/.test(line)) return;
    const cells = line.split('|').map(function (s) { return s.trim(); });
    if (cells.length < 4) return;
    if (classifyStatus(cells[2]) !== '其他') return;
    if (String(cells[2] || '').indexOf('阻塞') !== 0) return;
    out.push(cells[1]);
  });
  return out;
}

function currentItem(md) {
  const rows = [];
  String(md).split(/\r?\n/).forEach(function (line) {
    if (!/^\|\s*\d+\s*\|/.test(line)) return;
    const cells = line.split('|').map(function (s) { return s.trim(); });
    const kind = classifyStatus(cells[5]);
    if (kind === '开刀中' || kind === '写稿中' || kind === '修稿中') {
      rows.push({ kind: kind, label: String(cells[2] || '').replace(/\*/g, '').trim() });
    }
  });
  const pick = rows.filter(function (r) { return r.kind === '开刀中'; })[0] || rows[0];
  return pick ? pick.label + '（' + pick.kind + '）' : '无（待认领）';
}

function recentCommitsLine(md, latest) {
  if (!latest) return null;
  const m = /^-\s+\*\*最近提交\*\*：(.*)$/m.exec(latest.body);
  if (!m) return null;
  return m[1].trim();
}

/**
 * 零提交轮的出口：产出段没写「最近提交」时，回落现取仓库 HEAD 当引用。
 *
 * 为什么要它（11-02 15:34 实测的循环自锁）：停文件期间不推 HEAD ⇒ 那一轮就是零提交 ⇒
 * 取不到那行 ⇒ `shas` 空 ⇒ `local/handover-auto` 的 `shas.length > 0` 必红 ⇒ `deploy:fast`
 * 被顶回 ⇒ 停文件不能删 ⇒ 下一轮还是零提交。闸要有牙（零引用不能算绿），但出口不能只有一条
 * 「本轮必须提交」——那正是停文件期间给不了的。回落出来的短 SHA 与手写的行走同一套
 * `verifyCommits`，取不到 HEAD 就返回 null（交接头退回「未写」那句，让闸照红）。
 *
 * @returns {?{sha: string, line: string}}
 */
function headCommitFallback(root) {
  let out;
  try {
    out = execFileSync('git', ['-c', 'core.quotepath=false', 'rev-parse', '--short', 'HEAD'],
      { cwd: root || ROOT, encoding: 'utf8' });
  } catch (eHead) {
    return null;
  }
  const sha = String(out || '').trim();
  if (!/^[0-9a-f]{7,40}$/.test(sha)) return null;
  return { sha: sha, line: '本轮零提交（引用现 HEAD `' + sha + '`）' };
}

/**
 * 「最近提交」那行的错形：写了这行但分隔符不是冒号（`＝`／`:` 之后直接接内容等）。
 * 11-03 00:3x 交接实测排除过的第二形——`recentCommitsLine` 只认 `：`，写成 `＝` 就取不到，
 * 于是 `citedCommitsLine` 会把它当成「产出段没这行」回落现 HEAD，机器块静默打成「本轮零提交」。
 * 取到错形就交给 `check` 报 `commits-shape`，并让 `citedCommitsLine` 拒绝回落。
 */
function misShapedCommitsLine(latest) {
  if (!latest) return null;
  const m = /^[ \t]*[-*][ \t]+\*\*最近提交\*\*[^：:]/m.exec(latest.body);
  return m ? m[0].trim() : null;
}

/** 产出段那行优先；没那行才回落现 HEAD；那是错形就不回落（回落＝把错形读成零提交）。返回 null 时调用方不得编造引用。 */
function citedCommitsLine(md, latest, root) {
  const written = recentCommitsLine(md, latest);
  if (written) return written;
  if (misShapedCommitsLine(latest)) return null;
  const fb = headCommitFallback(root);
  return fb ? fb.line : null;
}

function verifyCommits(shas, root) {
  const missing = [];
  (shas || []).forEach(function (sha) {
    try {
      if (!/^[a-f0-9]{7,40}$/.test(sha)) throw Error('交接提交号无效');
      const history = require('./lib/tenonrail-project-git.cjs');
      const owner = history.historyRoot(root || ROOT, [sha]);
      if (history.gitAt(owner, ['cat-file', '-e', sha + '^{commit}']).status !== 0) throw Error('提交未核实');
    } catch (e) {
      missing.push(sha);
    }
  });
  return { ok: missing.length === 0, missing: missing };
}

function nextPointsFromBoard(md, limit) {
  const lines = String(md || '').split(/\r?\n/);
  let inZero = false;
  const out = [];
  lines.forEach(function (line) {
    if (/^## 零、/.test(line)) { inZero = true; return; }
    if (inZero && /^## /.test(line)) { inZero = false; return; }
    if (!inZero) return;
    const m = /^\s*\d+\.\s+\*\*(.+?)\*\*/.exec(line);
    if (!m) return;
    if (/已收/.test(line)) return;
    const label = m[1].replace(/\*/g, '').trim();
    if (out.indexOf(label) < 0) out.push(label);
  });
  return out.slice(0, limit || 2);
}

function nextPointsFromQueue(root, limit) {
  const p = path.join(root || ROOT, 'docs', 'wip', '_队列.json');
  if (!fs.existsSync(p)) return [];
  let q;
  try { q = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return []; }
  const m = {};
  (q.items || []).forEach(function (i) { m[i.id] = i; });
  const out = [];
  function push(i) {
    if (!i || out.length >= (limit || 2)) return;
    if (['done', 'skipped', 'pending-decision'].indexOf(i.status) >= 0) return;
    const label = (i.id + ' ' + (i.title || '')).trim();
    if (out.indexOf(label) < 0) out.push(label);
  }
  push(m[q.next]);
  (q.items || []).forEach(push);
  return out.slice(0, limit || 2);
}

function pruneRounds(md, keep) {
  const text = String(md || '');
  const re = /^## .+?（(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})[–\-~](\d{1,2}:\d{2}).*$/gm;
  const heads = [];
  let m;
  while ((m = re.exec(text))) heads.push({ at: m.index, ct: Date.parse(m[1] + 'T' + (m[2].length < 5 ? '0' + m[2] : m[2]) + ':00') || 0 });
  const n = keep == null ? 2 : keep;
  if (heads.length <= n) return { md: text, archived: '' };
  const kept = heads.slice().sort(function (a, b) { return b.ct - a.ct; }).slice(0, n).map(function (h) { return h.at; });
  let body = '';
  let archived = '';
  heads.forEach(function (h, i) {
    const seg = text.slice(h.at, i + 1 < heads.length ? heads[i + 1].at : text.length);
    if (kept.indexOf(h.at) >= 0) body += seg;
    else archived += seg;
  });
  return { md: text.slice(0, heads[0].at) + body, archived: archived };
}

function context(root) {
  const r = root || ROOT;
  const handoverMd = readHandover(r);
  const boardMd = boardPath(r) ? fs.readFileSync(boardPath(r), 'utf8') : '';
  return { root: r, handoverMd: handoverMd, boardMd: boardMd };
}

/* ── AUTO-LEDGER-TEXT · 本轮读数块 ─────────────────────────────────────────────
 * 记账笔的读数正文改由脚本生成：七组读数的取数口只有一处（ledgerFacts），同一份 facts
 * 既打印成人读的那一段，也打印成块尾的机器副本；--ledger-check 逐键比「正文行 vs 机器副本」，
 * 改一个数字即红并点名到键（这就是「不许模型改写数字」的牙齿）。
 * 取不到的键一律 NA(原因)，并且整块退非零（2）——禁占位绿（提速 2.0 ④ 那一格）。
 * 「裁定」那一行留给本轮补一句（取哪把＋为什么）；被扩写成整段只 WARN，不判红（别造脆闸）。
 */
const LEDGER_MARK_START = '<!-- ledger-block:start -->';
const LEDGER_MARK_END = '<!-- ledger-block:end -->';
const LEDGER_COPY_LABEL = '机器副本：';
const LEDGER_VERDICT_LABEL = '裁定：';
const LEDGER_VERDICT_WARN = 160;
const LEDGER_LOCK = path.join('docs', 'wip', '_托管.lock');
const LEDGER_QUEUE = path.join('docs', 'wip', '_队列.json');
const LEDGER_CLEAN = 'regression/manifests/ci-clean-smoke.json';
const LEDGER_KEYS = [
  'lock.round', 'lock.item',
  'beat.managed', 'beat.dispatch', 'beat.sync',
  'queue.fail', 'queue.warn', 'queue.lines',
  'queue.hist', 'queue.ready',
  'clean.total', 'clean.ran', 'clean.pass', 'clean.fail', 'clean.head', 'clean.headEq',
  'clock.round', 'clock.item'
];

function ledgerNa(why) { return 'NA(' + why + ')'; }
function ledgerIsNa(v) { return String(v).indexOf('NA(') === 0; }

/** 锁的两枚时刻行（正源＝docs/wip/_托管.lock，取法复用轮时钟那一枚 readLockTime，不另抄正则）。
    LEDGER-BLOCK-OPEN-KEY 乙形：第三枚 `lock.open` 摘除——现读该件只有五行（本轮开锁时间／当前项开工时间
    ／本轮上限／当前项／收尾删锁），没有独立的「开锁时间」那一行；行首键名匹配取不到就每轮 NA，而任何一格 NA
    按设计要让整块退 2（禁占位绿那一枚牙不退），于是轮末收尾被一格永远取不到的字段挡死。
    不许改成子串匹配去凑中「本轮开锁时间」（一枚字段担两个角色＝§4.2-624），也不许把它补回 LEDGER_KEYS。 */
function ledgerLocks(root) {
  const values = {};
  const missing = [];
  const abs = path.join(root || ROOT, LEDGER_LOCK);
  const spec = [['lock.round', '本轮开锁时间'], ['lock.item', '当前项开工时间']];
  if (!fs.existsSync(abs)) {
    spec.forEach(function (p) { values[p[0]] = ledgerNa('读不到 ' + String(LEDGER_LOCK).replace(/\\/g, '/')); missing.push(p[0]); });
    return { values: values, missing: missing };
  }
  spec.forEach(function (p) {
    const t = clock.readLockTime(abs, p[1]);
    if (t === null) { values[p[0]] = ledgerNa('锁里没有「' + p[1] + '」那一行'); missing.push(p[0]); }
    else values[p[0]] = clock.fmt(t);
  });
  return { values: values, missing: missing };
}

/** 三枚心跳龄：读件与算龄都走看门狗那一口（watchdog.readHeartbeats／judgeHeartbeats），不在这里再算一遍。 */
function ledgerBeats(root, nowMs) {
  const values = {};
  const missing = [];
  const beats = watchdog.readHeartbeats(root || ROOT);
  const judged = watchdog.judgeHeartbeats(beats, null, null, nowMs || Date.now());
  [['beat.managed', 'managed'], ['beat.dispatch', 'dispatch'], ['beat.sync', 'sync']].forEach(function (p) {
    const row = judged.rows.filter(function (r) { return r.name === p[1]; })[0];
    if (!row || row.ageMin == null) {
      values[p[0]] = ledgerNa(row ? '心跳 ' + row.status : '取不到该枚心跳件');
      missing.push(p[0]);
    } else values[p[0]] = row.ageMin + 'min';
  });
  return { values: values, missing: missing };
}

/** `--check` 的 FAIL／WARN 计数与原文行：跑的是那条命令本身，输出原样搬，不在这里重述判据。 */
function ledgerQueueCheck(root) {
  const values = {};
  const missing = [];
  let so = '';
  let code = 0;
  try {
    so = execFileSync(process.execPath, ['scripts/tenonrail-queue.cjs', '--check'],
      { cwd: root || ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024 });
  } catch (eQ) {
    so = String((eQ && eQ.stdout) || '') + String((eQ && eQ.stderr) || '');
    code = eQ && typeof eQ.status === 'number' ? eQ.status : 1;
    if (!so) {
      ['queue.fail', 'queue.warn', 'queue.lines'].forEach(function (k) {
        values[k] = ledgerNa('--check 跑不起来（退 ' + code + '，零输出）');
        missing.push(k);
      });
      return { values: values, missing: missing };
    }
  }
  const ls = String(so).split(/\r?\n/).filter(function (l) { return l.trim() !== ''; });
  const fails = ls.filter(function (l) { return l.indexOf('[FAIL]') >= 0; });
  const warns = ls.filter(function (l) { return l.indexOf('[WARN]') >= 0; });
  const rows = fails.concat(warns);
  values['queue.fail'] = fails.length + ' 枚（exit ' + code + '）';
  values['queue.warn'] = warns.length + ' 枚';
  values['queue.lines'] = rows.length ? rows.join(' ⏎ ') : '本拍无 FAIL 无 WARN';
  return { values: values, missing: missing };
}

/** 状态直方图与 ready 面逐名：直方图现数 `_队列.json`，可切面复用队列件那条 `readyDraftGaps`。 */
function ledgerQueue(root) {
  const values = {};
  const missing = [];
  const r = root || ROOT;
  const p = path.join(r, LEDGER_QUEUE);
  if (!fs.existsSync(p)) {
    values['queue.hist'] = ledgerNa('读不到 ' + String(LEDGER_QUEUE).replace(/\\/g, '/'));
    values['queue.ready'] = ledgerNa('同上一格');
    missing.push('queue.hist', 'queue.ready');
    return { values: values, missing: missing };
  }
  let q = null;
  try { q = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (eQ) {
    values['queue.hist'] = ledgerNa('队列 JSON 解析失败：' + String(eQ.message).slice(0, 40));
    values['queue.ready'] = ledgerNa('同上一格');
    missing.push('queue.hist', 'queue.ready');
    return { values: values, missing: missing };
  }
  const items = Array.isArray(q.items) ? q.items : [];
  const c = {};
  items.forEach(function (i) { const s = String((i && i.status) || '无状态'); c[s] = (c[s] || 0) + 1; });
  values['queue.hist'] = Object.keys(c).sort(function (a, b) { return c[b] - c[a] || (a < b ? -1 : 1); })
    .map(function (k) { return k + ' ' + c[k]; }).join('／') + '（共 ' + items.length + ' 条）';
  const queue = require('./tenonrail-queue.cjs');
  const gaps = queue.readyDraftGaps(r, q);
  const blocked = {};
  gaps.red.forEach(function (g) { blocked[String(g).split('：')[0]] = '稿不在盘'; });
  gaps.exempt.forEach(function (g) { blocked[String(g).split('：')[0]] = '稿未入库'; });
  const ready = items.filter(function (i) { return i && i.status === 'ready'; })
    .map(function (i) { return i.id + (blocked[i.id] ? '（' + blocked[i.id] + '）' : ''); });
  values['queue.ready'] = ready.length ? ready.join('、') : '无（ready 面空）';
  return { values: values, missing: missing };
}

/** clean 那一格：报告在盘就逐键搬，`head` 与现 HEAD 是否同一枚单独给一格（过期不是读不到）。 */
function ledgerClean(root) {
  const values = {};
  const missing = [];
  const r = root || ROOT;
  const p = path.join(r, LEDGER_CLEAN.replace(/\//g, path.sep));
  const keys = ['clean.total', 'clean.ran', 'clean.pass', 'clean.fail', 'clean.head', 'clean.headEq'];
  if (!fs.existsSync(p)) {
    keys.forEach(function (k) { values[k] = ledgerNa('读不到 ' + LEDGER_CLEAN); missing.push(k); });
    return { values: values, missing: missing };
  }
  let j = null;
  try { j = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (eJ) {
    keys.forEach(function (k) { values[k] = ledgerNa('clean 报告解析失败：' + String(eJ.message).slice(0, 40)); missing.push(k); });
    return { values: values, missing: missing };
  }
  let head = '';
  try {
    head = String(execFileSync('git', ['-c', 'core.quotepath=false', 'rev-parse', 'HEAD'],
      { cwd: r, encoding: 'utf8' })).trim();
  } catch (eH) { head = ''; }
  values['clean.total'] = String(j.total);
  values['clean.ran'] = String(j.ran);
  values['clean.pass'] = String(j.pass);
  values['clean.fail'] = Array.isArray(j.fail) ? (j.fail.length ? j.fail.join('、') : '0 枚') : ledgerNa('报告里没有 fail 那一格');
  values['clean.head'] = String(j.head || '');
  if (!head) {
    values['clean.headEq'] = ledgerNa('取不到现 HEAD，没法比');
    missing.push('clean.headEq');
  } else {
    values['clean.headEq'] = String(j.head || '') === head ? '是' : '否（报告 ' + String(j.head || '').slice(0, 8) + ' ≠ HEAD ' + head.slice(0, 8) + '）';
  }
  keys.forEach(function (k) { if (ledgerIsNa(values[k]) && missing.indexOf(k) < 0) missing.push(k); });
  return { values: values, missing: missing };
}

/** 轮时钟两拍：本轮那一拍直接跑轮时钟的 --json（判据在它手里，不在这里重算），当前项那一拍复用同一枚 readLockTime。 */
function ledgerClock(root, nowMs) {
  const values = {};
  const missing = [];
  const r = root || ROOT;
  let so = '';
  let code = 0;
  try {
    so = String(execFileSync(process.execPath, ['scripts/tenonrail-round-clock.cjs', '--json'],
      { cwd: r, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
  } catch (eC) {
    so = String((eC && eC.stdout) || '');
    code = eC && typeof eC.status === 'number' ? eC.status : 1;
  }
  let j = null;
  try { j = JSON.parse(so); } catch (eP) { j = null; }
  if (!j) {
    values['clock.round'] = ledgerNa('轮时钟没出 JSON（退 ' + code + '）');
    missing.push('clock.round');
  } else if (j.status === 'NO-LOCK' || j.status === 'NO-ROUND-START') {
    values['clock.round'] = ledgerNa(j.status + '：' + String(j.reason || '').slice(0, 40));
    missing.push('clock.round');
  } else {
    values['clock.round'] = 'elapsed ' + j.elapsed + 'min／remaining ' + j.remaining
      + 'min／newKnife=' + j.newKnifeAllowed + '／decision=' + j.decision;
  }
  const itemAt = clock.readLockTime(path.join(r, LEDGER_LOCK), '当前项开工时间');
  if (itemAt === null) {
    values['clock.item'] = ledgerNa('锁里取不到「当前项开工时间」');
    missing.push('clock.item');
  } else {
    values['clock.item'] = 'item elapsed ' + Math.floor(((nowMs || Date.now()) - itemAt) / 60000) + 'min';
  }
  return { values: values, missing: missing };
}

/** 唯一取数口：七组读数一次取齐，正文块与机器副本都从这份 facts 打印（同源的前提是同一份数据）。 */
function ledgerFacts(opts) {
  const o = opts || {};
  const r = o.root || ROOT;
  const nowMs = o.nowMs || Date.now();
  const parts = [
    ledgerLocks(r), ledgerBeats(r, nowMs), ledgerQueueCheck(r),
    ledgerQueue(r), ledgerClean(r), ledgerClock(r, nowMs)
  ];
  const values = {};
  const missing = [];
  parts.forEach(function (p) {
    Object.keys(p.values).forEach(function (k) { values[k] = p.values[k]; });
    p.missing.forEach(function (k) { if (missing.indexOf(k) < 0) missing.push(k); });
  });
  LEDGER_KEYS.forEach(function (k) {
    if (values[k] === undefined) { values[k] = ledgerNa('取数口没产出这一键'); missing.push(k); }
  });
  return { values: values, missing: missing, root: r, nowMs: nowMs };
}

function ledgerBlockText(facts) {
  const lines = [LEDGER_MARK_START, '- 生成：node scripts/tenonrail-handover.cjs --ledger-block（本轮读数块，数字勿手改）'];
  LEDGER_KEYS.forEach(function (k) { lines.push('- ' + k + '：' + facts.values[k]); });
  lines.push('- ' + LEDGER_VERDICT_LABEL + '（本轮补一句：取哪把＋为什么）');
  lines.push('- ' + LEDGER_COPY_LABEL + JSON.stringify(facts.values));
  lines.push(LEDGER_MARK_END);
  return lines.join('\n');
}

function extractLedger(md) {
  const text = String(md || '');
  const a = text.indexOf(LEDGER_MARK_START);
  const b = text.indexOf(LEDGER_MARK_END);
  if (a < 0 && b < 0) return { state: 'missing', text: null };
  if (a < 0 || b < 0 || b < a) return { state: 'broken', text: null };
  if (text.indexOf(LEDGER_MARK_START, a + 1) >= 0 || text.indexOf(LEDGER_MARK_END, b + 1) >= 0) return { state: 'duplicate', text: null };
  return { state: 'ok', text: text.slice(a, b + LEDGER_MARK_END.length) };
}

function ledgerValueLine(body, key) {
  const mark = '- ' + key + '：';
  const rows = String(body).split(/\r?\n/).filter(function (l) { return l.indexOf(mark) === 0; });
  return rows.length ? rows[rows.length - 1].slice(mark.length) : null;
}

/** 逐键对账：正文 vs 块尾机器副本＝同源（不同源即红）；`--live` 才再比机器副本 vs 现取（现取会变，只 WARN）。 */
function ledgerCheck(md, facts, opts) {
  const o = opts || {};
  const problems = [];
  const warnings = [];
  const got = extractLedger(md);
  if (got.state !== 'ok') {
    problems.push('ledger-missing：交接里没有唯一一对 ' + LEDGER_MARK_START + '／' + LEDGER_MARK_END
      + '（现读 ' + got.state + '）⇒ 由中控 账本馆 handover --ledger-write --exec 更新，或把 --ledger-block 的输出整段贴进 handover-auto 标记之外那一格');
    return { ok: false, problems: problems, warnings: warnings, desync: [] };
  }
  const copyLine = ledgerValueLine(got.text, LEDGER_COPY_LABEL.replace(/：$/, ''));
  let copy = null;
  try { copy = JSON.parse(String(copyLine)); } catch (eC) { copy = null; }
  if (!copy) {
    problems.push('ledger-copy：块尾的机器副本取不到或解析不了（这一格没了就对不出同源）');
    return { ok: false, problems: problems, warnings: warnings, desync: [] };
  }
  const desync = [];
  LEDGER_KEYS.forEach(function (k) {
    const shown = ledgerValueLine(got.text, k);
    if (shown === null) { problems.push('ledger-key-missing：正文里没有 ' + k + ' 那一行'); return; }
    if (copy[k] === undefined) { desync.push(k + ' 正文「' + shown + '」≠ 机器副本没有这一键'); return; }
    if (String(shown) !== String(copy[k])) desync.push(k + ' 正文「' + shown + '」≠ 机器副本「' + copy[k] + '」');
    if (ledgerIsNa(copy[k])) problems.push('ledger-NA：' + k + ' 是 ' + copy[k] + '＝那一格没证到，整块不算成数');
  });
  if (desync.length) {
    problems.push('ledger-desync：' + desync.length + ' 个键的正文与机器副本不同源（改数字＝重述机器已经产出的读数，正是这一把要拦的）——' + desync.join('；'));
  }
  const verdict = ledgerValueLine(got.text, LEDGER_VERDICT_LABEL.replace(/：$/, ''));
  if (verdict === null) problems.push('verdict-missing：裁定那一行整条没了');
  else if (verdict.indexOf('（本轮补一句') === 0) problems.push('verdict-empty：裁定仍是占位（本轮必须补一句：取哪把＋为什么）');
  else if (verdict.length > LEDGER_VERDICT_WARN) warnings.push('verdict-length：裁定写了 ' + verdict.length + ' 字（阈值 ' + LEDGER_VERDICT_WARN + '）＝只警不红，别把读数块再念一遍');
  if (o.live && facts) {
    const drift = [];
    LEDGER_KEYS.forEach(function (k) {
      if (copy[k] !== undefined && facts.values[k] !== undefined && String(copy[k]) !== String(facts.values[k])) drift.push(k);
    });
    if (drift.length) warnings.push('ledger-stale：机器副本与现取不一致的键＝' + drift.join('、') + '（块是上一拍的读数，本拍只报不拦；要重贴就由中控 账本馆 handover --ledger-write --exec 更新）');
  }
  return { ok: problems.length === 0, problems: problems, warnings: warnings, desync: desync };
}

/** 落在 handover-auto 标记之外：紧跟交接头那一格之后，两段各自独立重写，互不吃对方的内容。 */
function writeLedgerBlock(md, block) {
  const text = String(md);
  const got = extractLedger(text);
  if (got.state === 'ok') {
    const a = text.indexOf(LEDGER_MARK_START);
    const b = text.indexOf(LEDGER_MARK_END);
    return text.slice(0, a) + block + text.slice(b + LEDGER_MARK_END.length);
  }
  const ls = text.split('\n');
  let at = -1;
  for (let i = 0; i < ls.length; i += 1) {
    if (ls[i].indexOf(MARK_END) === 0) { at = i + 1; break; }
  }
  if (at < 0) {
    for (let i = 0; i < ls.length; i += 1) {
      if (/^#{1,3} /.test(ls[i])) { at = i + 1; break; }
    }
    while (at >= 0 && at < ls.length && !ls[at].trim()) at += 1;
  }
  if (at < 0) at = 0;
  return ls.slice(0, at).join('\n') + (at ? '\n' : '') + '\n' + block + '\n\n' + ls.slice(at).join('\n');
}

/** NA 的出口只有一处算法：有取不到的键就退 2，全取到才退 0（禁占位绿＝不许把 NA 折成 0 或忽略）。 */
function ledgerExit(facts) {
  return (facts && facts.missing && facts.missing.length) ? 2 : 0;
}

async function publishLedger(env) {
  const action=['handover','--ledger-write'];
  const grant=require('./lib/tenonrail-console-gate.cjs').enterAction(ROOT,'lib/tenonrail-machine-books',action,env || {});
  if (!grant.ok) throw Error('[BLOCKED] 更新交接读数须从中控账本馆派发');
  return require('./lib/tenonrail-deploy-state.cjs').withProjectLock(ROOT,'handover-ledger',()=>{
    const root=fs.realpathSync(ROOT);
    const file=path.join(root,HANDOVER_REL);
    if (path.relative(file,fs.realpathSync(file)) || !fs.lstatSync(file).isFile()) throw Error('交接原件必须是本项目的普通文件');
    const original=fs.readFileSync(file,'utf8');
    const eol=original.includes('\r\n')?'\r\n':'\n';
    const md=original.replaceAll('\r\n','\n');
    if (!['ok','missing'].includes(extractLedger(md).state)) throw Error('交接读数标记损坏，请核实原件');
    const facts=ledgerFacts({root});
    if (facts.missing.length) throw Error('交接读数不全：'+facts.missing.join('、'));
    const updated=writeLedgerBlock(md,ledgerBlockText(facts));
    if (updated===md) return {changed:false};
    const temporary=file+'.'+require('node:crypto').randomUUID()+'.tmp';
    try {
      fs.writeFileSync(temporary,updated.replaceAll('\n',eol),{flag:'wx',flush:true});
      if (fs.readFileSync(file,'utf8')!==original) throw Error('交接原件已变，请重取读数');
      fs.renameSync(temporary,file);
    } finally { try { fs.unlinkSync(temporary); } catch(error) { if(error.code!=='ENOENT') throw error; } }
    return {changed:true};
  });
}

function ledgerMain(args) {
  if (args.includes('--ledger-write')) {
    console.error('[BLOCKED] 更新交接读数请用中控 账本馆 handover --ledger-write --exec');
    return 7;
  }
  const facts = ledgerFacts({});
  const text = ledgerBlockText(facts);
  const naNote = facts.missing.length
    ? '[NA] ' + facts.missing.join('、') + ' 取不到⇒整块退非零（禁占位绿：取不到的那一格不许写成 0 或不写）\n'
    : '';
  if (args.indexOf('--ledger-block') >= 0) {
    process.stdout.write(text + '\n' + naNote);
    return ledgerExit(facts);
  }
  const md = readHandover(ROOT);
  const verdict = ledgerCheck(md, facts, { live: args.indexOf('--live') >= 0 });
  verdict.problems.forEach(function (p) { console.log('[FAIL] ' + p); });
  verdict.warnings.forEach(function (w) { console.log('[WARN] ' + w); });
  if (verdict.ok) console.log('[读数块] 正文与机器副本逐键同源（' + LEDGER_KEYS.length + ' 键，裁定一句已补）');
  return verdict.ok ? 0 : 1;
}

const ROUND_ANY_HEADING = /^## 本轮产出/;
const ROUND_TIME_HEADING = /^## 本轮产出（(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})[–\-~](\d{1,2}:\d{2})/;
const ROUND_NUMBER_TAG = /托管\s*(\d+)\s*轮/;

/**
 * 「轮次」那一格的取数：只认「最近一轮」那条段头自己声明的轮号（`托管 N 轮`），与同一格里打印的
 * 时间段来自同一条段头＝同源；取不到号就明写「本轮未收尾⇒取上一轮 M」并带上轮号，绝不另算一遍。
 *
 * 为什么要换（11-03 01:0x 实测的恒少一拍）：旧取法吃的是 watchdog `parseHandover` 解析出的**段头条数**，与作者手写轮号无关：`21:5x` 这类非数字形段头被丢（−2），
 * `## 上轮产出` 这类同形状的别节被算进来（+1），两头错到一处就成了「比最近那一轮的号少一拍」。
 * 段头条数会随归档／重写漂移，用它当轮号本身就是各算一遍；轮号的正源是段头里那个作者写下的数。
 */
function roundCell(md, parsed) {
  const problems = [];
  const heads = [];
  String(md).split(/\r?\n/).forEach(function (line, i) {
    if (!ROUND_ANY_HEADING.test(line)) return;
    const t = ROUND_TIME_HEADING.exec(line);
    const tag = ROUND_NUMBER_TAG.exec(line);
    heads.push({ at: i + 1, timeOk: !!t, start: t ? t[1] + ' ' + t[2] : null, number: tag ? Number(tag[1]) : null });
  });
  const newest = heads.length ? heads[0] : null;
  if (newest && !newest.timeOk) {
    problems.push('heading-unparseable：最近一轮段头（交接单第 ' + newest.at + ' 行）时间区间不可解析⇒轮次不许静默退回上一轮');
  }
  const declared = heads.filter(function (h) { return h.timeOk && h.number != null; }).map(function (h) { return h.number; });
  const maxDeclared = declared.length ? Math.max.apply(null, declared) : null;
  const latestHead = parsed.latest ? heads.filter(function (h) { return h.start === parsed.latest.start; })[0] : null;
  const shown = parsed.latest ? '最近一轮 ' + parsed.latest.start + '–' + parsed.latest.end : '交接单无「本轮产出」段头';
  let text;
  if (newest && !newest.timeOk) {
    text = '本轮未收尾⇒取上一轮 ' + (maxDeclared == null ? '无声明轮号' : maxDeclared) + '（第 ' + newest.at + ' 行段头不可解析）';
  } else if (latestHead && latestHead.number != null) {
    text = latestHead.number + ' 轮（最近一轮 ' + parsed.latest.start + '–' + parsed.latest.end + '）';
  } else {
    text = '本轮未收尾⇒取上一轮 ' + (maxDeclared == null ? '无声明轮号' : maxDeclared) + '（' + shown + ' 段头未声明轮号）';
  }
  return { text: text, problems: problems, heads: heads, number: latestHead ? latestHead.number : null };
}

function buildBlock(ctx) {
  const parsed = watchdog.parseHandover(ctx.handoverMd);
  const round = roundCell(ctx.handoverMd, parsed);
  const queue = parseQueue(ctx.boardMd);
  const blockers = parseBlockers(ctx.boardMd);
  const recent = citedCommitsLine(ctx.handoverMd, parsed.latest, ctx.root);
  const shas = recent ? (recent.match(/`([0-9a-f]{7,40})`/g) || []).map(function (s) { return s.slice(1, -1); }) : [];
  const verify = verifyCommits(shas, ctx.root);
  const queuePoints = nextPointsFromQueue(ctx.root, 2);
  const boardPoints = nextPointsFromBoard(ctx.boardMd, 2);
  const points = queuePoints.length ? queuePoints : (boardPoints.length ? boardPoints : (parsed.latest ? parsed.latest.nextPoints.slice(0, 2) : []));
  const lines = [];
  lines.push(MARK_START);
  lines.push('- 生成：node scripts/tenonrail-handover.cjs --write（机器块，勿手改）');
  lines.push('- 轮次：' + round.text);
  lines.push('- 当前项：' + currentItem(ctx.boardMd));
  lines.push('- 队列：' + QUEUE_KEYS.map(function (k) { return k + ' ' + (queue[k] || 0); }).join('／'));
  lines.push('- 阻塞：' + (blockers.length ? blockers.join('、') : '无'));
  const trimDot = function (s) { return String(s).replace(/[。；]+$/, ''); };
  lines.push('- 最近提交：' + (recent ? trimDot(recent) : '（最近一轮未写「最近提交」）') + (shas.length ? '（git 核 ' + (shas.length - verify.missing.length) + '/' + shas.length + '）' : ''));
  lines.push('- 下轮开工点：' + (points.length ? points.map(trimDot).join('；') : '（最近一轮未写「下轮开工点」）'));
  lines.push(MARK_END);
  return { lines: lines, shas: shas, missing: verify.missing, parsed: parsed, queue: queue, round: round };
}

function extractBlock(md) {
  const text = String(md);
  const a = text.indexOf(MARK_START);
  const b = text.indexOf(MARK_END);
  if (a < 0 && b < 0) return { state: 'missing', text: null };
  if (a < 0 || b < 0 || b < a) return { state: 'broken', text: null };
  if (text.indexOf(MARK_START, a + 1) >= 0 || text.indexOf(MARK_END, b + 1) >= 0) return { state: 'duplicate', text: null };
  return { state: 'ok', text: text.slice(a, b + MARK_END.length) };
}

function check(md, ctx) {
  const built = buildBlock(ctx);
  if (RETIRED) {
    return { ok: true, problems: [], block: built.lines.join('\n'), built: built, retired: true };
  }
  const problems = [];
  const got = extractBlock(md);
  if (got.state !== 'ok') problems.push('block-' + got.state + '：交接单缺唯一一对 ' + MARK_START + '／' + MARK_END);
  else if (got.text !== built.lines.join('\n')) problems.push('block-drift：交接头与机器重算不一致（跑 --write）');
  if (built.missing.length) problems.push('commit-missing：最近提交引用不存在 ' + built.missing.join('、'));
  built.round.problems.forEach(function (p) { problems.push(p); });
  const misshape = misShapedCommitsLine(built.parsed.latest);
  if (misshape) problems.push('commits-shape：「最近提交」那行的分隔符不是冒号形（现读 ' + misshape.slice(0, 20) + '）——按「没这行」回落＝把错形静默读成「本轮零提交」');
  if (!built.parsed.latest) problems.push('round-missing：交接单没有可解析的「本轮产出」轮次标题');
  if (!nextPointsFromBoard(ctx.boardMd, 2).length && (!built.parsed.latest || !built.parsed.latest.nextPoints.length)) problems.push('next-missing：看板无可派生项且最近一轮缺「下轮开工点」条目');
  return { ok: problems.length === 0, problems: problems, block: built.lines.join('\n'), built: built };
}

function writeBlock(md, ctx) {
  if (RETIRED) return String(md);
  const built = buildBlock(ctx);
  const block = built.lines.join('\n');
  const got = extractBlock(md);
  const text = String(md);
  if (got.state === 'ok') {
    const a = text.indexOf(MARK_START);
    const b = text.indexOf(MARK_END);
    return text.slice(0, a) + block + text.slice(b + MARK_END.length);
  }
  const ls = text.split('\n');
  let at = 0;
  for (let i = 0; i < ls.length; i += 1) {
    if (/^#{1,3} /.test(ls[i])) { at = i + 1; break; }
  }
  while (at < ls.length && !ls[at].trim()) at += 1;
  const head = ls.slice(0, at);
  const tail = ls.slice(at);
  return head.join('\n') + (head.length ? '\n' : '') + block + '\n\n' + tail.join('\n');
}

function main(argv) {
  const args = argv || process.argv.slice(2);
  if (args.indexOf('--ledger-block') >= 0 || args.indexOf('--ledger-write') >= 0 || args.indexOf('--ledger-check') >= 0) {
    return ledgerMain(args);
  }
  if (RETIRED) {
    process.stdout.write('[交接] 交接闸下线，不核交接头、不写托管交接\n');
    return 0;
  }
  const ctx = context();
  if (args.indexOf('--report') >= 0) {
    process.stdout.write(buildBlock(ctx).lines.join('\n') + '\n');
    return 0;
  }
  if (args.indexOf('--rotate') >= 0) {
    const md = readHandover(ROOT);
    const pr = pruneRounds(md, 2);
    if (pr.archived) {
      const ap = path.join(ROOT, ARCHIVE);
      fs.appendFileSync(ap, pr.archived.endsWith('\n') ? pr.archived : pr.archived + '\n');
      fs.writeFileSync(path.join(ROOT, HANDOVER_REL), pr.md);
    }
    process.stdout.write('交接轮转：保留最近两轮，归档 ' + (pr.archived ? '有' : '无') + '\n');
    return 0;
  }
  if (args.indexOf('--write') >= 0) {
    const p = path.join(ROOT, HANDOVER_REL);
    const md = readHandover(ROOT);
    const next = writeBlock(md, ctx);
    if (next !== md) fs.writeFileSync(p, next);
    process.stdout.write((next === md ? '交接头已是最新（零 diff）' : '交接头已重写') + '\n' + buildBlock(ctx).lines.join('\n') + '\n');
    return 0;
  }
  const verdict = check(readHandover(ROOT), ctx);
  verdict.problems.forEach(function (p) { console.log('[FAIL] ' + p); });
  if (verdict.ok) console.log('[交接] 交接头与机器重算一致（' + ctx.handoverMd.split(/\r?\n/).length + ' 行交接单）');
  return verdict.ok ? 0 : 1;
}

module.exports = {
  RETIRED: RETIRED,
  ARCHIVE: ARCHIVE,
  nextPointsFromBoard: nextPointsFromBoard,
  pruneRounds: pruneRounds,
  MARK_START: MARK_START,
  MARK_END: MARK_END,
  QUEUE_KEYS: QUEUE_KEYS,
  parseQueue: parseQueue,
  parseBlockers: parseBlockers,
  classifyStatus: classifyStatus,
  currentItem: currentItem,
  verifyCommits: verifyCommits,
  headCommitFallback: headCommitFallback,
  citedCommitsLine: citedCommitsLine,
  misShapedCommitsLine: misShapedCommitsLine,
  roundCell: roundCell,
  buildBlock: buildBlock,
  extractBlock: extractBlock,
  check: check,
  writeBlock: writeBlock,
  boardPath: boardPath,
  context: context,
  LEDGER_MARK_START: LEDGER_MARK_START,
  LEDGER_MARK_END: LEDGER_MARK_END,
  LEDGER_KEYS: LEDGER_KEYS,
  LEDGER_COPY_LABEL: LEDGER_COPY_LABEL,
  LEDGER_VERDICT_LABEL: LEDGER_VERDICT_LABEL,
  LEDGER_VERDICT_WARN: LEDGER_VERDICT_WARN,
  ledgerNa: ledgerNa,
  ledgerIsNa: ledgerIsNa,
  ledgerExit: ledgerExit,
  ledgerLocks: ledgerLocks,
  ledgerFacts: ledgerFacts,
  ledgerBlockText: ledgerBlockText,
  extractLedger: extractLedger,
  ledgerValueLine: ledgerValueLine,
  ledgerCheck: ledgerCheck,
  writeLedgerBlock: writeLedgerBlock,
  publishLedger,
  ledgerMain: ledgerMain
};

if (require.main === module) {
  let code;
  try {
    code = main(process.argv.slice(2));
  } catch (e) {
    console.error('[交接] 读取失败：' + (e && e.message));
    code = 2;
  }
  process.exitCode = code;
}
