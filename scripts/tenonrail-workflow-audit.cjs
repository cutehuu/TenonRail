#!/usr/bin/env node
'use strict';

/**
 * 鲁班锁 · 工作流体检：把「文件/git 能算出来的健康判据」收进一条确定性命令。
 *   node scripts/tenonrail-workflow-audit.cjs --check
 * 只读：不改文件、不 commit、不删锁、不 enable cron（cron 状态只有主窗会话能读）。
 * 退出码：0 全绿；2 有红（点名到件）。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../regression/lib/repo-root.cjs');
/* 名额/阈值/缺窗号那句话的真源＝派单核心件；A4 这里只取读数不另写一份判据（同族锁 L2「两处各写一份」正锁这一形） */
const core = require('./lib/tenonrail-dispatch-core.cjs');
/* 待发位读法同样转调队列件（单份文件＋目录槽两条通道），A5 不另写一份 */
const queueTool = require('./tenonrail-queue.cjs');

const ROOT = repoRoot();
const WIP = path.join(ROOT, 'docs', 'wip');
const PRODUCT = /^(api|content|includes|mobile|app)\//;
const out = [];
let reds = 0;
let warns = 0;
let skips = 0;

function ok(id, msg) { out.push('[OK] ' + id + '：' + msg); }
function warn(id, msg) { out.push('[WARN] ' + id + '：' + msg); warns += 1; }
function red(id, msg) { out.push('[RED] ' + id + '：' + msg); reds += 1; }
/* 跳过＝「当前模式下这条判据不适用」，不是「永远不判」：判据本体照跑，读数照打，
   只是不计红。模式落回 managed 时同一条红必须原样回来（见上面边界③）。 */
function skip(id, msg) { out.push('[SKIP] ' + id + '：' + msg); skips += 1; }

/* ——— 运行模式（A0）：主窗直做 ｜ 托管 ———
   为什么要有这一层：A1 心跳与 A16 跑道判的是「托管/派单/同步三窗开着没有」「队列够不够派」。
   主窗直做时这三窗没有发出者、也不派单 ⇒ 这两条判的是**不存在的东西**：红着不是「坏了」，是「问错了」。
   而红海会淹掉真红（11-08 21:4x 那轮 9 红里 3 条是停摆窗的尸检，要靠人工分辨）。

   **边界四条（写在代码里，不只写在稿里）**：
   ① **默认严判**：声明件缺、读不到、不是对象、键集不对、模式值不认识、since/reason 为空 ——
      一律落回 `managed`。所以「删件」「拼错字」「多带一个键」都不能变成免费放行。
   ② **跳过名单不许从件里来**：跳过表写死在 `MODE_SKIP`；声明件键集必须**恰好** `mode/reason/since`
      三键，多一个（比如 `skip`）整件失效落回严判。这样「给档里加一行就多跳两条」这条路不存在。
   ③ **SKIP 不是「永远跳过」**：模式一改回 `managed`，同一条红必须原样回来。
      反证：`node docs/wip/_int/_audit-mode-counterproof.cjs`（六例，逐例只打中自己）。
   ④ **声明件入库、不进 gitignore**：换模式要单独一笔提交，模式切换因此在史册里留痕，
      不像锁/判活件那样是本地运行态。

   换模式的判据（不是心情）：三窗有心跳发出者＝托管；无发出者且队列不派单＝主窗直做。
   A1/A16 判据本体一个字没动，这里只把「判为红」改判为「不适用」，读数照原样打出来。 */
const RUN_MODE_REL = path.join('docs', 'wip', '_运行模式.json');
const RUN_MODE_DEFAULT = 'managed';
const RUN_MODE_KEYS = ['mode', 'reason', 'since'];
const MODE_STALE_DAYS = 7;
const MODE_SKIP = {
  managed: {},
  'main-window-direct': {
    A1: '主窗直做：托管/派单/同步三窗没有心跳发出者',
    A16: '主窗直做：不派单，跑道不适用（队列一致性仍由 A13/A14 管）'
  }
};
function runMode(root) {
  const abs = path.join(root || ROOT, RUN_MODE_REL);
  let j = null;
  try { j = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) {
    return { mode: RUN_MODE_DEFAULT, declared: false, why: '声明件缺或读不到' };
  }
  const plain = j && typeof j === 'object' && !Array.isArray(j);
  const keys = plain ? Object.keys(j).sort() : [];
  if (keys.join(',') !== RUN_MODE_KEYS.join(',')) {
    return { mode: RUN_MODE_DEFAULT, declared: false,
      why: '键集应恰好 ' + RUN_MODE_KEYS.join('/') + '，实为 ' + (keys.join('/') || '非对象') };
  }
  if (!Object.prototype.hasOwnProperty.call(MODE_SKIP, String(j.mode))) {
    return { mode: RUN_MODE_DEFAULT, declared: false, why: '模式值「' + String(j.mode) + '」不认识' };
  }
  if (!String(j.since || '').trim() || !String(j.reason || '').trim()) {
    return { mode: RUN_MODE_DEFAULT, declared: false, why: 'since/reason 为空' };
  }
  return { mode: String(j.mode), declared: true, since: String(j.since).trim(), reason: String(j.reason).trim() };
}
/** 该判据在当前模式下是否「不适用」：不适用返回理由串，否则 null（判据本体照常判）。 */
function skipWhy(id, mode) {
  const m = mode || runMode();
  const map = MODE_SKIP[m.mode] || {};
  return Object.prototype.hasOwnProperty.call(map, id) ? map[id] : null;
}
function auditMode() {
  const m = runMode();
  const ids = Object.keys(MODE_SKIP[m.mode] || {});
  const body = '模式 ' + m.mode + '；本模式下不适用：' + (ids.length ? ids.join('/') : '无')
    + (m.declared ? '（声明的理由：' + m.reason + '）' : '（' + m.why + ' ⇒ 按严判）');
  const sinceMs = m.declared ? Date.parse(m.since) : NaN;
  const ageDays = isNaN(sinceMs) ? null : (Date.now() - sinceMs) / 86400000;
  /* 声明久未复核只报不红：但这正是「SKIP 永久化」的入口，所以必须每轮在读数里露头 */
  if (m.declared && ageDays !== null && ageDays > MODE_STALE_DAYS) {
    warn('A0 模式', body + '；since 已 ' + ageDays.toFixed(1) + ' 天未复核（> ' + MODE_STALE_DAYS + ' 天），请确认这个模式还成立');
  } else {
    ok('A0 模式', body);
  }
}

function git(args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 ? String(r.stdout || '').trim() : null;
}
function mtimeMs(abs) {
  try { return fs.statSync(abs).mtimeMs; } catch (e) { return null; }
}
function readJson(abs) {
  try { return JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) { return null; }
}
function minutesAgo(ms) { return ms === null ? null : (Date.now() - ms) / 60000; }
function readText(abs) {
  try { return String(fs.readFileSync(abs, 'utf8')); } catch (e) { return ''; }
}
/** 从锁正文取一枚本地时刻（认两种冒号，秒可缺）；取不到返回 null。 */
function readLockTime(abs, key) {
  let txt = '';
  try { txt = String(fs.readFileSync(abs, 'utf8')); } catch (e) { return null; }
  const re = new RegExp('^\\s*' + key + '\\s*[:：]\\s*(\\d{4})-(\\d{2})-(\\d{2})[ T](\\d{2}):(\\d{2})(?::(\\d{2}))?', 'm');
  const m = re.exec(txt);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
    Number(m[4]), Number(m[5]), m[6] ? Number(m[6]) : 0).getTime();
}
/* 标记与落盘时刻的容差（分钟）：写锁/写账都在同一拍里，分钟级取整最多差 1-2 分钟 */
const MARK_SLACK_MIN = 5;
const HEAD_WINDOW = 120;
/** 名头里的日期：`2026-11-01`／`11-02` 两形；年缺省取落盘那年。
    后面必须跟空白或 `T`（UUID、`PEEL-2` 这类"字母-数字"片段不算日期）。 */
const DATE_RE = /(?:(\d{4})-)?(\d{1,2})-(\d{1,2})(?=[\sT]|$)/;
/** 名头里的时刻：`H:MM`、`H:MMx`（十分钟桶取下界）、`H:Mx`、`H:MMb`；带秒的只取到分。 */
const TIME_RE = /(?:^|[\s（(【*★:：为于，,、/])(\d{1,2}):(\d{1,2})(x|b)?(?::\d{2})?(?![\d:])/;
/** 取"名头"那一枚时刻（不是正文里扫到的第一枚）；日期取不到就用 dateHint。
    返回 { raw, min, dateAt|null }；名头没有时刻返回 null。 */
function headStamp(head, dateHint) {
  const txt = String(head || '');
  if (txt.indexOf(':') < 0) return null;
  let dm = null;
  let scan = txt;
  let scanAt = 0;
  while (true) {
    const cand = DATE_RE.exec(scan);
    if (!cand) break;
    const mo = Number(cand[2]);
    const da = Number(cand[3]);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) { dm = cand; dm.index = (dm.index || 0) + scanAt; break; }
    scanAt += cand.index + cand[0].length;
    scan = txt.slice(scanAt);
  }
  let dateAt = null;
  let yearExplicit = false;
  let rest = txt;
  if (dm) {
    yearExplicit = !!dm[1];
    const y = yearExplicit ? Number(dm[1])
      : (dateHint ? new Date(dateHint).getFullYear() : new Date().getFullYear());
    dateAt = new Date(y, Number(dm[2]) - 1, Number(dm[3])).getTime();
    rest = txt.slice(dm.index + dm[0].length);
  } else if (dateHint) {
    const d = new Date(dateHint);
    dateAt = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  const tm = TIME_RE.exec(rest.slice(0, HEAD_WINDOW));
  if (!tm) return null;
  const hh = Number(tm[1]);
  let mm = Number(tm[2]);
  if (tm[2].length === 1) {
    if (tm[3] !== 'x') return null;
    mm = mm * 10;
  } else if (tm[3] === 'x') {
    mm -= mm % 10;
  }
  if (hh > 23 || mm > 59) return null;
  return { raw: tm[1] + ':' + tm[2] + (tm[3] || ''), min: hh * 60 + mm, dateAt: dateAt, yearExplicit: yearExplicit };
}
/** 标记落成绝对时刻；无显式日（也没件名日）⇒ null＝不判红只计数。
    无年份且比基准晚一个月以上按去年读（跨年头），但"同日更晚的钟点"仍算未来戳＝照样红。 */
function markInstant(mk, baseMs) {
  if (!mk || mk.dateAt === null) return null;
  const lim = baseMs + MARK_SLACK_MIN * 60000;
  let at = mk.dateAt + mk.min * 60000;
  if (!mk.yearExplicit && at > lim && at - lim > 30 * 86400000) {
    const d = new Date(mk.dateAt);
    at = new Date(d.getFullYear() - 1, d.getMonth(), d.getDate(),
      Math.floor(mk.min / 60), mk.min % 60).getTime();
  }
  return at;
}
function hhmmOf(minuteOfDay) {
  return String(Math.floor(minuteOfDay / 60) % 24).padStart(2, '0') + ':' + String(Math.floor(minuteOfDay) % 60).padStart(2, '0');
}
/** epoch 毫秒落成人读的本地时刻（分/秒都补零，差多少分钟要能一眼算出）。 */
function fmtStamp(ms) {
  if (ms === null || ms === undefined || isNaN(ms)) return '取不到';
  const d = new Date(ms);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
    + ':' + String(d.getSeconds()).padStart(2, '0');
}
/** 该件第一次进 git 那一笔的作者时刻（epoch ms）；未入库、件不在库内或取不到 ⇒ null。 */
function firstAddMs(rel) {
  const relKey = String(rel || '').replace(/\\/g, '/');
  if (!relKey) return null;
  const out = git(['-c', 'core.quotepath=false', 'log', '--diff-filter=A', '--reverse', '--format=@%at', '--', relKey]);
  if (out === null) return null;
  const first = (out.split(/\r?\n/)[0] || '').trim();
  return /^@\d{9,}$/.test(first) ? Number(first.slice(1)) * 1000 : null;
}
/** 一批件的首次入库笔，只开一次 git（A2g 每拍要扫 80+ 份派单件，逐件 spawn 实测把 --check 从秒级拖到 76 秒）。
    返回 { 'docs/wip/xxx.txt': epochMs }；没进过库的件不在表里（调用方按未入库处理）。 */
function firstAddMap(rels) {
  const list = (rels || []).map(function (r) { return String(r || '').replace(/\\/g, '/'); })
    .filter(function (r) { return r !== ''; });
  const map = {};
  if (!list.length) return map;
  const out = git(['-c', 'core.quotepath=false', 'log', '--diff-filter=A', '--reverse',
    '--format=@%at', '--name-only', '--'].concat(list));
  if (out === null) return map;
  let cur = null;
  String(out).split(/\r?\n/).forEach(function (ln) {
    const line = ln.trim();
    if (/^@\d{9,}$/.test(line)) { cur = Number(line.slice(1)) * 1000; return; }
    if (!line || cur === null) return;
    if (map[line] === undefined) map[line] = cur;
  });
  return map;
}
/** 落盘机器时刻的双轨基准＝min(首次入库笔, mtime)。
    取不到入库笔（未提交的新件）才只取 mtime 并把来源标成 `mtime(未入库)`；
    mtime 比入库笔晚过容差＝这件入库后又被改笔（diverge），交调用方显形，不许静默。 */
function pickStampBase(gitAdd, mt) {
  if (mt === null || mt === undefined || isNaN(mt)) return null;
  if (gitAdd === null || gitAdd === undefined || isNaN(gitAdd)) {
    return { ms: mt, gitAddMs: null, mtimeVal: mt, src: 'mtime(未入库)', diverge: false };
  }
  return {
    ms: Math.min(gitAdd, mt),
    gitAddMs: gitAdd,
    mtimeVal: mt,
    src: 'min(入库笔,mtime)',
    diverge: mt - gitAdd > MARK_SLACK_MIN * 60000
  };
}
function stampBase(abs, rel) {
  return pickStampBase(firstAddMs(rel), mtimeMs(abs));
}
/** 单轨基准（累积型账件用）：控制文件名头与队列 note 的账是多天叠在一起的，
    它们的"第一次入库笔"是几个月前那一晚，拿它当基准会把之后每一天都读成未来日＝整维失明；
    所以这两支保持原基准（落盘 mtime／数据字段 q.updated），只有派单件那一支换双轨取小值。 */
function plainBase(ms, src) {
  if (ms === null || ms === undefined || isNaN(ms)) return null;
  return { ms: ms, gitAddMs: null, mtimeVal: ms, src: src, diverge: false };
}
/** 本地日的零点（跨日只比日，不比到分钟的绝对差）。 */
function dayStart(ms) {
  if (ms === null || ms === undefined || isNaN(ms)) return null;
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
/** 单枚标记对基准的判定：noMark｜noDate｜noBase｜ok｜red（同日且晚过容差）｜skipDay（晚过容差但标记日已到后面一天）。
    跨日一律不判红＝11-03 04:2x 那次"只比时分不比日"误改 10 份的机器形（本窗同法复算：今天仍有 11 份会被那种比法误伤）。
    标记早于基准本来就是 ok，所以跨日只剩"标记日到后面一天"这一支要跳过并计数——早一天那一形不可达，不留死枝。 */
function stampVerdict(mk, baseMs, slackMs) {
  const slack = slackMs === undefined ? MARK_SLACK_MIN * 60000 : slackMs;
  if (!mk) return { kind: 'noMark' };
  const at = markInstant(mk, baseMs === null || baseMs === undefined ? Date.now() : baseMs);
  if (at === null) return { kind: 'noDate' };
  if (baseMs === null || baseMs === undefined) return { kind: 'noBase' };
  if (at <= baseMs + slack) return { kind: 'ok', at: at };
  const dm = dayStart(at);
  const db = dayStart(baseMs);
  if (dm === null || db === null) return { kind: 'noBase' };
  if (dm > db) return { kind: 'skipDay', at: at };
  return { kind: 'red', at: at };
}
/** 把一枚只到分的钟点落成 baseMs 那一天的绝对时刻（锁整件重写⇒无日时刻按落盘日算，红得住）。 */
function dayAt(baseMs, minuteOfDay) {
  const d = new Date(baseMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(),
    Math.floor(minuteOfDay / 60), minuteOfDay % 60).getTime();
}

function auditHeartbeats() {
  const spec = [
    { name: 'managed', max: 70, label: '主托管（开锁/每件/收尾三戳）' },
    { name: 'dispatch', max: 40, label: '派单窗（15 分钟一拍，每拍一戳）' },
    { name: 'sync', max: 70, label: '同步窗（每次一戳）' },
  ];
  const parts = [];
  let bad = [];
  spec.forEach(function (s) {
    const j = readJson(path.join(WIP, '_判活-' + s.name + '.json'));
    if (!j || !j.at) { bad.push(s.name + ' 缺件'); return; }
    const age = minutesAgo(Date.parse(j.at));
    parts.push(s.name + ' ' + (age === null ? '?' : age.toFixed(1)) + 'min');
    if (age > s.max) bad.push(s.name + ' 心跳 ' + age.toFixed(1) + 'min > ' + s.max + 'min（' + s.label + '疑停）');
  });
  if (bad.length) {
    const why = skipWhy('A1', runMode());
    bad.forEach(function (b) {
      if (why) skip('A1 心跳', b + '｜本模式不判红：' + why);
      else red('A1 心跳', b);
    });
  } else ok('A1 心跳', parts.join('／'));
}

function auditLock() {
  const lockAbs = path.join(WIP, '_托管.lock');
  const lockM = mtimeMs(lockAbs);
  if (lockM === null) { ok('A2 锁', '无锁'); return; }
  const lockAge = minutesAgo(lockM);
  const txt = String(fs.readFileSync(lockAbs, 'utf8'));
  /* MANAGED-CAP-REOPEN：本轮起点只认「本轮开锁时间」；「当前项开工时间」每件重写。
     旧形拿锁 mtime 当本轮起点 ⇒ 每件重写都把 60 分钟上限续期（82 轮 18:57→19:43 那形）。 */
  const roundAt = readLockTime(lockAbs, '本轮开锁时间');
  const itemAt = readLockTime(lockAbs, '当前项开工时间');
  const roundMin = roundAt === null ? null : (Date.now() - roundAt) / 60000;
  const itemMin = itemAt === null ? lockAge : (Date.now() - itemAt) / 60000;
  const hb = readJson(path.join(WIP, '_判活-managed.json'));
  const hbAt = hb && hb.at ? Date.parse(hb.at) : null;
  if (hbAt === null) {
    red('A2 锁', '锁存在但托管心跳缺件，无法判活（锁龄 ' + lockAge.toFixed(1) + 'min）');
  } else if (lockM - hbAt > 2 * 60000) {
    red('A2 锁', '疑孤儿锁：锁 mtime 比托管心跳新 ' + ((lockM - hbAt) / 60000).toFixed(1) + 'min（轮已死而锁未删，请主窗核 git log 后清锁）');
  } else if (roundAt === null) {
    red('A2 锁', '锁缺「本轮开锁时间」行 ⇒ 本轮分钟数取不到（锁龄 ' + lockAge.toFixed(1)
      + 'min 是 mtime 口径，每件重写会刷新，不许拿它当本轮起点）');
  } else if (roundMin > 150) {
    red('A2 锁', '本轮分钟数 ' + roundMin.toFixed(1) + 'min > 150min 兜底上限（当前件分钟数 ' + itemMin.toFixed(1)
      + 'min；到点只收当前件并删锁。起不起新刀看把数＝心跳 note 的 把数 满 3 不起新刀，钟只兜底）');
  } else {
    ok('A2 锁', '在忙（本轮分钟数 ' + roundMin.toFixed(1) + 'min／当前件分钟数 ' + itemMin.toFixed(1)
      + 'min，与心跳同步新）· 当前项 '
      + (txt.split('\n').filter(function (l) { return /当前项[：:]/.test(l); })[0] || '?').replace(/\s+/g, ' ').slice(0, 64));
  }
  if (/接班复核|复核中/.test(txt) && lockAge > 10) {
    red('A3 复核超时', '锁里留着「接班复核」已 ' + lockAge.toFixed(1) + 'min（规矩 ≤10min：要么落当前项 id，要么收尾删锁）');
  }
  auditCapLocks();
  auditLockClock();
  auditLockAxis();
}

/** 两把反锁（真 !/re/.test()）：钉住本轮时钟与 A2 的取数口，防旧形回潮与判据被写死。 */
function auditCapLocks() {
  const clockSrc = readText(path.join(ROOT, 'scripts', 'tenonrail-round-clock.cjs'));
  const selfSrc = readText(path.join(ROOT, 'scripts', 'tenonrail-workflow-audit.cjs'));
  if (/const start = fs\.statSync\(LOCK\)\.mtimeMs;/.test(clockSrc)) {
    red('A2d 本轮起点反锁', '!/const start = fs\\.statSync\\(LOCK\\)\\.mtimeMs;/ 回潮：mtime 每开一件被重写就续 60 分钟上限');
  } else if (!/readLockTime\(LOCK, ROUND_KEY\)/.test(clockSrc)) {
    red('A2d 本轮起点反锁', '本轮起点没走「本轮开锁时间」解析口（ROUND_KEY），或被写死');
  } else if (!/readLockTime\(lockAbs, '本轮开锁时间'\)/.test(selfSrc)) {
    red('A2d 本轮起点反锁', 'A2 未从本轮开锁时间行取数');
  } else {
    ok('A2d 本轮起点反锁', 'mtime 不作本轮起点；本轮取「本轮开锁时间」、当前件取「当前项开工时间」');
  }
  const thOk = /roundMin > 150\)/.test(selfSrc) && !/roundMin > 15[1-9]/.test(selfSrc) && !/roundMin > 1[6-9][0-9]/.test(selfSrc)
    && !/roundMin > [2-9][0-9][0-9]/.test(selfSrc) && !/roundMin > \d{4,}/.test(selfSrc);
  const prOk = /本轮分钟数 ' \+ roundMin\.toFixed\(1\)/.test(selfSrc) && !/本轮分钟数 [0-9]/.test(selfSrc);
  const rdOk = /readLockTime\(lockAbs, '本轮开锁时间'\)/.test(selfSrc);
  if (!thOk || !prOk || !rdOk) {
    red('A2e 本轮分钟数反锁', 'A2 的「本轮分钟数」被摘、被写死或阈值被放宽（须读本轮开锁时间行＋打 roundMin 实值＋阈值 150）：'
      + [thOk ? '' : '阈值', prOk ? '' : '打印值', rdOk ? '' : '取数口'].filter(Boolean).join('／'));
  } else {
    ok('A2e 本轮分钟数反锁', '本轮分钟数取数＋>150 兜底阈值＋红绿两枝都在位（起新刀的主判据＝把数，见 A19）');
  }
  const slackOk = /MARK_SLACK_MIN = \d;/.test(selfSrc) && !/MARK_SLACK_MIN = \d{2,}/.test(selfSrc);
  const stampOk = /function auditStamps\(\)/.test(selfSrc) && !/function auditStamps\(\)\s*\{\s*return/.test(selfSrc);
  const axisOk = /function auditLockAxis\(\)/.test(selfSrc) && !/q\.next = cur/.test(selfSrc)
    && !/some\(function \(i\) \{ return i\.status === 'cutting'; \}\)/.test(selfSrc);
  if (!slackOk || !stampOk || !axisOk) {
    red('A2i 时间戳与轴反锁', '容差被放宽／记账面核对被掏空／轴判据被写成拿 next 迁就当前项（或把 cutting 当装饰位）：'
      + [slackOk ? '' : '容差', stampOk ? '' : '记账面核对', axisOk ? '' : '轴判据'].filter(Boolean).join('／'));
  } else {
    ok('A2i 时间戳与轴反锁', '!/MARK_SLACK_MIN = \\d{2,}/＋!/function auditStamps\\(\\)\\{\\s*return/＋!/q\\.next = cur/＋!/把 cutting 当任意位/ 四枚都在位');
  }
}

/** A2f：锁正文三条时刻行（开锁时间／本轮开锁时间／当前项开工时间）都不许晚于本次落盘或心跳。 */
function auditLockClock() {
  const lockAbs = path.join(WIP, '_托管.lock');
  const lockM = mtimeMs(lockAbs);
  if (lockM === null) return;
  const txt = readText(lockAbs);
  const hb = readJson(path.join(WIP, '_判活-managed.json'));
  const hbAt = hb && hb.at ? Date.parse(hb.at) : null;
  const lineRe = /^\s*(开锁时间|本轮开锁时间|当前项开工时间)\s*[:：]\s*(?:(\d{4})-(\d{2})-(\d{2})[ T])?(\d{1,2}):(\d{2})(?::(\d{2}))?/gm;
  const bad = [];
  let m;
  while ((m = lineRe.exec(txt))) {
    const min = Number(m[5]) * 60 + Number(m[6]);
    const at = m[2] ? new Date(Number(m[2]), Number(m[3]) - 1, Number(m[4]),
      Number(m[5]), Number(m[6]), m[7] ? Number(m[7]) : 0).getTime() : dayAt(lockM, min);
    if (at === null || isNaN(at)) continue;
    if (at > lockM + MARK_SLACK_MIN * 60000) {
      bad.push(m[1] + ' = ' + hhmmOf(min) + ' 晚于锁落盘 ' + new Date(lockM).toTimeString().slice(0, 5));
    } else if (hbAt !== null && at > hbAt + MARK_SLACK_MIN * 60000) {
      bad.push(m[1] + ' = ' + hhmmOf(min) + ' 晚于托管心跳 ' + new Date(hbAt).toTimeString().slice(0, 5));
    }
  }
  if (bad.length) red('A2f 锁内时刻', bad.slice(0, 4).join('；') + '（容差 ' + MARK_SLACK_MIN + 'min；订正要在正文留痕，不许抹平）');
  else ok('A2f 锁内时刻', '三条时刻行都不晚于落盘／心跳（容差 ' + MARK_SLACK_MIN + 'min）');
}

/** A2g：记账面的标记时刻不许晚于该件的落盘机器时刻。
    派单件那一支的基准＝min(该件第一次入库笔的作者时刻, 文件 mtime)——只取 mtime 时，补一笔就把这一维整块关掉
    （11-03 04:2x 实测：四件表头 13:4x＞mtime 13:22 报红，主窗改完一笔 mtime 跳到次日后 A2g 转绿，而四件第一次入库笔都在 21:25）。
    取不到入库笔（未提交的新件）才只取 mtime，并在尾注标 `mtime(未入库)`；
    控制文件名头与队列 note 是多天叠在一起的累积账，它们的"第一次入库笔"远早于任何在途标记，
    拿它当基准会把之后每一天都读成"标记日晚于基准日"＝整维失明（本窗在 19ac0ed7 的临时树现跑过这一形：跳过 8 枚里 WARN 列出的前 3 枚全是控制文件名头，而该件第一次入库笔是 10-31 21:45），
    所以这两支保持单轨基准（mtime／q.updated），只有派单件换双轨。
    跨日不判红（11-03 04:2x 那次"只比时分不比日"把 12 份派单件误改 10 份，全靠 git checkout -- 退回），只计数显形；
    两基准分歧（mtime 比入库笔晚过容差＝入库后又被改笔）出 [WARN] 并印两个时刻，不判红也不许当没看见。
    无显式日期（也没件名日）的标记照旧只计数——多日累积的账里「23:4x」这类无日标记按落盘日推会假红。 */
function auditStamps() {
  const bad = [];
  const div = [];
  const laterDay = [];
  let checked = 0;
  let noDate = 0;
  let skipDay = 0;
  function judge(label, mk, base, where) {
    if (!base) return;
    const v = stampVerdict(mk, base.ms);
    if (v.kind === 'noMark' || v.kind === 'noBase') return;
    if (v.kind === 'noDate') { noDate += 1; return; }
    if (v.kind === 'skipDay') {
      skipDay += 1;
      laterDay.push(label + ' ' + mk.raw + '（基准在 ' + fmtStamp(base.ms).slice(0, 10) + '）');
      return;
    }
    checked += 1;
    if (v.kind === 'red') {
      bad.push(label + ' ' + mk.raw + '＞' + where + ' ' + fmtStamp(base.ms) + '〔基准=' + base.src + '〕');
      return;
    }
    if (base.diverge) {
      div.push(label + ' 入库 ' + fmtStamp(base.gitAddMs) + '／mtime ' + fmtStamp(base.mtimeVal)
        + '（差 ' + Math.round((base.mtimeVal - base.gitAddMs) / 60000) + 'min）');
    }
  }
  /* ① 控制文件的块名头：行首 `★`／`current=`／`next=`／`note=` 才算名头；累积型账件，基准仍＝该件落盘 mtime */
  const ctrlAbs = path.join(WIP, '_托管控制.txt');
  const ctrlM = mtimeMs(ctrlAbs);
  const ctrlBase = plainBase(ctrlM, 'mtime(累积件)');
  if (ctrlBase !== null) {
    readText(ctrlAbs).split(/\r?\n/).forEach(function (ln) {
      if (!/^\s*\**\s*(?:★|current\s*=|next\s*=|note\s*=)/.test(ln)) return;
      judge('_托管控制.txt 名头', headStamp(ln), ctrlBase, '该件基准');
    });
    /* ② 派单件表头＝第一行；日期先认行内 `YYYY-MM-DD`，再退到件名里的日期。
          一支件＝一次派单，它的"第一次入库笔"就是原始落盘的下界，所以这一支用 min(入库笔, mtime)：
          补一笔把 mtime 推到次日起不了作用（11-03 04:2x 那四件正是这么从红变绿的）。 */
    let dispatchFiles = [];
    try {
      dispatchFiles = fs.readdirSync(WIP).filter(function (f) { return /^_派单-.*\.txt$/.test(f); });
    } catch (eDir) { dispatchFiles = []; }
    const addMap = firstAddMap(dispatchFiles.map(function (f) { return 'docs/wip/' + f; }));
    dispatchFiles.forEach(function (f) {
      const abs = path.join(WIP, f);
      const mt = mtimeMs(abs);
      if (mt === null) return;
      const base = pickStampBase(addMap['docs/wip/' + f] === undefined ? null : addMap['docs/wip/' + f], mt);
      if (base === null) return;
      const nm = /-(\d{4})-(\d{2})-(\d{2})\.txt$/.exec(f);
      const nameAt = nm ? new Date(Number(nm[1]), Number(nm[2]) - 1, Number(nm[3])).getTime() : null;
      const firstLine = readText(abs).split(/\r?\n/)[0] || '';
      judge(f + ' 表头', headStamp(firstLine, nameAt), base, '该件基准');
    });
  }
  /* ③ 队列每条 note 的首枚时间戳，基准用 q.updated（数据字段，每次写都刷新）。
     这一支不换成 git 轴：`_队列.json` 的首次入库笔远早于任何在途 note，换轴会把整维变成假红；
     代价是 note 支只拦得住「note 写了未来时刻」那一形，本件不动它的语义，只把它并进下面三格计数。 */
  const q = readJson(path.join(WIP, '_队列.json'));
  const qAt = q && q.updated ? Date.parse(q.updated) : null;
  if (qAt !== null) {
    const qBase = plainBase(qAt, 'q.updated');
    (q.items || []).forEach(function (i) {
      if (!i || !i.note) return;
      judge('_队列.json ' + i.id + ' note', headStamp(i.note), qBase, 'q.updated');
    });
  } else if (q) {
    red('A2g 记账面时刻', '队列缺 `updated` 字段 ⇒ 这一维无法核对（不许当绿）');
    return;
  }
  const tail = '（容差 ' + MARK_SLACK_MIN + 'min；核过 ' + checked + ' 枚带日标记／跳过 ' + skipDay
    + ' 枚（日不同轴，全是标记日到后面一天那一形）／无显式日期 ' + noDate
    + ' 枚只计数；派单件基准＝min(该件第一次入库笔, mtime)，控制文件名头与队列 note 是累积账、基准仍＝mtime／q.updated；订正请在正文留痕，不许先写标记再改文件让 mtime 追上来）';
  if (div.length) {
    warn('A2g 入库后改笔', '该件入库后又被改笔，早于原始落盘的那类标记不可回溯，请在正文留痕：'
      + div.slice(0, 8).join('；') + (div.length > 8 ? '…共 ' + div.length + ' 枚' : '')
      + '（两基准分歧只显形、不判红——按 git 轴它不是未来戳；但把 mtime 推到次日本不该顺手关掉这一维）');
  }
  if (laterDay.length) {
    warn('A2g 跨日跳过', '标记日落到基准日之后（跨日不判红，逐条列前 3 枚）：' + laterDay.slice(0, 3).join('；'));
  }
  if (bad.length) red('A2g 记账面时刻', bad.slice(0, 12).join('；') + (bad.length > 12 ? '…共 ' + bad.length + ' 处' : '') + tail);
  else ok('A2g 记账面时刻', '控制文件名头／派单表头／队列 note 无一晚于该件基准时刻' + tail);
}

/** A2h：锁「当前项」与队列 next 同轴——next==当前项，或该条目状态已是 cutting。 */
function auditLockAxis() {
  const lockAbs = path.join(WIP, '_托管.lock');
  const txt = readText(lockAbs);
  if (!txt.trim()) { ok('A2h 轴一致', '无锁 ⇒ 没有当前项可对（不算红）'); return; }
  const curLine = (txt.split(/\r?\n/).filter(function (l) { return /^\s*当前项\s*[:：]/.test(l); })[0] || '');
  const m = /当前项\s*[:：]\s*([A-Za-z][\w.-]{2,})/.exec(curLine);
  if (!m) {
    red('A2h 轴一致', '锁「当前项」行取不出条目 id（现读：' + curLine.replace(/\s+/g, ' ').slice(0, 48) + '）⇒ 取件与指针无法对账');
    return;
  }
  const cur = m[1];
  const q = readJson(path.join(WIP, '_队列.json'));
  if (!q || !q.next) { red('A2h 轴一致', '队列或 `next` 读不到 ⇒ 无法与锁当前项 ' + cur + ' 对账'); return; }
  const it = (q.items || []).filter(function (i) { return i && String(i.id) === cur; })[0];
  if (q.next === cur) {
    ok('A2h 轴一致', '锁当前项＝next＝' + cur + (it ? '（status=' + it.status + '）' : '（队列无此条）'));
  } else if (it && it.status === 'cutting' && String(it.id) === cur) {
    ok('A2h 轴一致', 'next=' + q.next + ' 与锁当前项 ' + cur + ' 不同轴，但该条目 status=cutting＝确实已在刀上');
  } else {
    red('A2h 轴一致', '取了没标／标了没取：锁当前项 `' + cur + '`（队列 status=' + (it ? it.status : '无此条')
      + '）≠ 队列 next `' + q.next + '` ⇒ 开刀轮要么在落刀那一拍把该条目标 cutting，要么把 next 交回真在做的件；'
      + '不许为了绿把 next 写成锁当前项，也不许把 cutting 当装饰位提前写');
  }
}

function auditQueue() {
  const q = readJson(path.join(WIP, '_队列.json'));
  if (!q) { red('A4 队列', '_队列.json 读不到'); return; }
  if (fs.existsSync(path.join(WIP, '_派单通道.retired'))) {
    ok('A4 在飞', '派单通道下线，不核投递自证');
    ok('A5 双通道', '派单通道下线，不核待发位');
    const stopFile = fs.existsSync(path.join(WIP, '_托管停.txt'));
    if (stopFile) warn('A6 停文件', '_托管停.txt 存在（只在每件开工前生效，不是即时刹车）');
    return;
  }
  const intDir = path.join(WIP, '_int');
  let sent = [];
  try {
    sent = fs.readdirSync(intDir).filter(function (f) { return /^_代写窗待发\.sent-\d{8}-\d{4}\.txt$/.test(f); })
      .map(function (f) { return { name: f, ms: mtimeMs(path.join(intDir, f)) }; })
      .filter(function (x) { return x.ms !== null; })
      .sort(function (a, b) { return b.ms - a.ms; });
  } catch (e) { sent = []; }
  const newestSent = sent.length ? sent[0] : null;
  const stuck = [];
  /* A4 名额记账：在飞按 writer_session 去重（同一窗压两件只占一格），缺窗号＝配置缺失当场红；
     「疑虚占」阈值按件分型取 core.ghostMinFor（归因/复核 20min、重刀 40min），旧的 90min 一刀作废——90min 在双窗下能饿掉三小时产能 */
  const acct = core.flightAccount(q);
  const slotsReg = core.dispatchSlots(q);
  const byDone = function (d) { return (q.items || []).some(function (x) { return x.id === d && x.status === 'done'; }); };
  const waitNow = core.waitingForWriter(ROOT, q, byDone);
  const idle = String(process.env.TENONRAIL_IDLE_SESSIONS || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  if (acct.missing.length) {
    red('A4 名额记账', core.missingSessionNote(acct) + '（现读在飞按窗去重=' + acct.count + '/' + (slotsReg === null ? '未登记' : slotsReg) + '）');
  }
  const ghost = [];
  const idleNoOut = [];
  acct.items.forEach(function (i) {
    const t = i.dispatchedAt ? Date.parse(i.dispatchedAt) : null;
    const age = t === null ? null : (Date.now() - t) / 60000;
    const lim = core.ghostMinFor(i);
    const rel = core.draftPath(ROOT, i);
    const dm = rel ? mtimeMs(path.join(ROOT, rel)) : null;
    /* 「没动产出」＝目标稿 mtime 不晚于投递时刻，或稿压根不在盘；缺 mtime 一律按最坏算，不许当没超时 */
    const still = (dm === null || t === null || dm <= t) ? age : (Date.now() - dm) / 60000;
    if (still === null || still <= lim) return;
    const ses = String(i.writer_session || '').trim();
    const read = i.id + ' 窗=' + (ses || '无窗号') + ' 投于=' + (i.dispatchedAt || '无戳') + ' 目标稿=' + (rel || '未点名')
      + (dm === null ? '（不在盘）' : ' mtime=' + new Date(dm).toISOString())
      + ' 静默 ' + still.toFixed(0) + 'min＞该型阈值 ' + lim + 'min';
    if (ses && idle.indexOf(ses) >= 0 && waitNow.length) ghost.push(read + ' 该窗现读空闲×可派面 ' + waitNow.length + ' 条＝疑虚占（复位归开刀轮 --mark ' + i.id + ' pending）');
    else idleNoOut.push(read + (idle.length ? ' 该窗不在空闲表＝真在写' : ' 未注入 TENONRAIL_IDLE_SESSIONS＝activeTurn 起始读不出'));
  });
  if (newestSent && newestSent.ms && (Date.now() - newestSent.ms) / 60000 < 240) {
    let body = '';
    try { body = String(fs.readFileSync(path.join(intDir, newestSent.name), 'utf8')); } catch (e) { body = ''; }
    const named = new Set([...body.matchAll(/条目\s*id=([A-Za-z0-9_-]+)/g)].map(function (m) { return m[1]; }));
    (q.items || []).forEach(function (i) {
      if (i.writer !== 'pending' || i.status !== 'waiting-writer') return;
      if (!named.has(i.id)) return;
      if (i.dispatchedAt) return;
      stuck.push(i.id + '（' + newestSent.name + ' 已投出，队列仍 pending 无 dispatchedAt）');
    });
  }
  if (stuck.length) {
    red('A4 在飞', '已投未标：' + stuck.join('、') + '（归档 ' + (newestSent ? newestSent.name : '?') + ' 晚于队列 dispatchedAt ⇒ 下一拍会重投同一件）');
  } else if (ghost.length) {
    red('A4 在飞', '幽灵在飞（超该型阈值仍零产出＋该窗现读空闲＋可派面非空＝名额被虚占）：' + ghost.join(' ／ '));
  } else if (idleNoOut.length) {
    warn('A4 在飞', '在飞件超该型阈值仍零产出，但窗空闲/可派面这两条不齐＝只报不红：' + idleNoOut.join(' ／ '));
  } else {
    ok('A4 在飞', '无「已投未标」；在飞 ' + acct.count + '/' + (slotsReg === null ? '未登记' : slotsReg) + ' 格（按窗去重）均未超该型阈值零产出；可派面=' + waitNow.length);
  }
  /* 槽读法不另写一份：待发位有「单份文件」与「目录槽」两条通道（PEEL 那把落的），A5 只认单份就会把「槽里有件」读成无件 */
  const pslot = queueTool.pendingSlots();
  const pend = pslot.hasSingle || pslot.dirSlots.length > 0;
  /* A5 双通道：旧判据只取 nextWriter 的 id，把「槽内件目标」和「队列取件」当同一件事——09:3x 现读槽里是 APPLY-PARENT-DRIFT、
     nextWriter 回的是 OTA-OSS-PEEL，两形（槽堵／队列饿）被并成了一条「双投」。现在两个 id 都打印，相等才叫重投风险。 */
  let pendId = '';
  if (pend) {
    const slotRel = pslot.hasSingle ? path.join(WIP, '_代写窗待发.txt')
      : path.join(WIP, '_代写窗待发', pslot.dirSlots.slice().sort()[pslot.dirSlots.length - 1]);
    try {
      const pb = String(fs.readFileSync(slotRel, 'utf8'));
      const pm = /目标件[:：]\s*([A-Za-z0-9_-]+)/.exec(pb) || /条目\s*id=([A-Za-z0-9_-]+)/.exec(pb) || /#\s*派单\s*·\s*([A-Za-z0-9_-]+)/.exec(pb) || /待投：([A-Za-z0-9_-]+)/.exec(pb);
      pendId = pm ? pm[1] : '';
    } catch (e) { pendId = ''; }
  }
  const nw = spawnSync('node', ['scripts/tenonrail-queue.cjs', '--next-writer'], { cwd: ROOT, encoding: 'utf8' });
  const got = String(nw.stdout || '').trim();
  const gotId = got && got !== 'none' ? (JSON.parse(got).id || '') : '';
  if (pend && gotId && pendId && pendId === gotId) {
    red('A5 双通道', '待发件与队列同一件（' + gotId + '）⇒ 有重投风险，先发待发件、当拍复核队列');
  } else if (pend && gotId) {
    warn('A5 双通道', '两通道目标不同＝两种形状不是双投：槽内件目标=' + (pendId || '读不出') + '／队列 nextWriter=' + gotId
      + '（槽堵的那件投它前先核目标窗是否已在飞——在飞就留件；队列饿死那条另算）');
  } else {
    ok('A5 双通道', '待发件=' + (pend ? '有（槽内件目标=' + (pendId || '读不出') + '）' : '无') + '／nextWriter=' + (gotId || 'none'));
  }
  const stopFile = fs.existsSync(path.join(WIP, '_托管停.txt'));
  if (stopFile) warn('A6 停文件', '_托管停.txt 存在（只在每件开工前生效，不是即时刹车）');
}

function auditMounts() {
  const product = require('../regression/lib/product-root.cjs');
  const { gitAt } = require('./lib/tenonrail-project-git.cjs');
  const home = product.productGitRoot(ROOT);
  const ref = product.productGitRef(ROOT) || 'HEAD';
  const pinned = gitAt(home, ['rev-parse', '--verify', ref + '^{commit}']);
  if (pinned.status !== 0) return red('A7 挂载', '无法核实产品仓提交');
  const commit = pinned.stdout.trim();
  const tree = gitAt(home, ['ls-tree', '-r', '-z', '--name-only', commit, '--', 'content']);
  if (tree.status !== 0) return red('A7 挂载', '无法读取本轮产品提交清单');
  const paths = new Set(tree.stdout.split('\0').filter(Boolean));
  const lists = [...paths].filter(file => /^content\/version-lists\/[^/]+\.php$/.test(file));
  if (!lists.length) return red('A7 挂载', '该产品提交没有可核对的挂载清单');
  let checked = 0;
  const missing = [];
  for (const file of lists) {
    const blob = gitAt(home, ['show', commit + ':' + file]);
    if (blob.status !== 0) return red('A7 挂载', '无法读取挂载清单 ' + file);
    for (const match of blob.stdout.matchAll(/'(js\/[^']+\.js)'/g)) {
      checked++;
      if (!paths.has('content/' + match[1])) missing.push(file + ' → content/' + match[1]);
    }
  }
  if (missing.length) red('A7 挂载', '产品提交中清单引用缺失：' + missing.join('、'));
  else ok('A7 挂载', checked + ' 条挂载逐条核产品提交 ' + commit.slice(0,12) + '，缺失 0');
}

function auditCommits() {
  const staged = git(['diff', '--cached', '--name-only']);
  if (staged === null) { warn('A8 index', 'git 读不到暂存区'); return; }
  const list = staged ? staged.split('\n').filter(Boolean) : [];
  const product = require('../regression/lib/product-root.cjs');
  const home = product.productGitRoot(ROOT);
  if (path.relative(ROOT, home) && !product.productGitRef(ROOT)) {
    const receipt = require('./lib/tenonrail-project-git.cjs').gitAt(home, ['diff', '--cached', '--name-only', '-z']);
    if (receipt.status !== 0) warn('A8 index', '读不到产品仓暂存区');
    else list.push(...receipt.stdout.split('\0').filter(Boolean));
  }
  const prod = list.filter(function (p) { return PRODUCT.test(p); });
  if (prod.length) red('A8 index', '暂存区里有他窗产品件：' + prod.join('、') + ' ⇒ 本窗提交必须 `git commit --only <自己的路径>`，禁止裸 commit');
  else ok('A8 index', '暂存区空或只含文档面（' + list.length + ' 件）');
  const count = spawnSync('node', ['scripts/tenonrail-suite-count.cjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  const cmsg = String(count.stdout || count.stderr || '').trim().split('\n').pop() || '无输出';
  if (count.status === 0) ok('A9 计数', cmsg);
  else red('A9 计数', cmsg + '（计数链四处不一致）');
  const clean = readJson(path.join(ROOT, 'regression', 'manifests', 'ci-clean-smoke.json'));
  const head = git(['rev-parse', 'HEAD']) || '';
  const cleanAt = String((clean && clean.at) || '未记');
  if (!clean) warn('A10 clean', '读不到 clean 报告（文件不在盘）');
  else if (!clean.head) red('A10 clean', '坏读数：报告在盘但 `head` 为空（来源时刻 ' + cleanAt + '）⇒ 既不许当"没跑过"，也不许当绿；重跑 `node scripts/tenonrail-ci-clean-smoke.cjs --write`');
  else if (clean.head !== head) warn('A10 clean', '过期（不是读不到）：报告 head ' + clean.head.slice(0, 8) + ' ≠ HEAD ' + head.slice(0, 8)
    + '；来源时刻 ' + cleanAt + '／取数那一刻 baseHead ' + String(clean.baseHead || '未记').slice(0, 8)
    + '（' + clean.total + '/' + clean.pass + '/fail ' + (clean.fail ? clean.fail.length : 0) + '）：发版前须 --write 重跑');
  else ok('A10 clean', 'head 与 HEAD 一致（' + clean.total + '/' + clean.pass + '，来源时刻 ' + cleanAt + '）');
  const failN = clean && clean.fail ? clean.fail.length : 0;
  if (clean && clean.pass + failN !== clean.ran) {
    red('A11 口径', 'clean 记账不自洽：pass ' + clean.pass + ' ＋ fail ' + failN + ' ≠ ran ' + clean.ran
      + '（total ' + clean.total + '／extra ' + ((clean.extra || []).length) + '／dup ' + ((clean.dupName || []).length) + '）');
  } else if (failN > 0 || (clean.chunkRed || 0) > 0) {
    red('A12 clean 真红', 'fail ' + failN + ' 条（' + clean.fail.slice(0, 5).join('、') + (failN > 5 ? '…' : '') + '）'
      + '／chunkRed ' + (clean.chunkRed || 0) + ' @' + String(clean.head).slice(0, 8) + ' ⇒ 这份报告不能当全绿用（五件套/发版都算没过）'
      + '；口径分界写死＝A12 只显形不咬合（体检窗零写权），咬合只在 tenonrail-knife-postflight 的本刀面交集那一支：本刀面有红＝红不签锁，件面零交集且对得上在册条目＝放行但在 gap3/check3 正文逐枚点名，判据只此一家＝cleanScope（--write 与 --check 两条支路同源）');
  } else {
    ok('A11 口径', 'pass＋fail＝ran（' + clean.pass + '＋' + failN + '＝' + clean.ran + '），fail 0／chunkRed 0');
  }
}

function auditChecklist() {
  let r;
  try {
    r = require('./tenonrail-queue-checklist.cjs').check();
  } catch (e) {
    red('A13 清单', '对账跑不起来：' + (e && e.message ? e.message : e));
    return;
  }
  if (r.ok) ok('A13 清单', '与队列一致（' + r.total + ' 条）');
  else red('A13 清单', r.lines.join('；'));
}

function auditQueueNext() {
  let r;
  try {
    r = require('./tenonrail-queue-next.cjs').check();
  } catch (e) {
    red('A14 next', '计算跑不起来：' + (e && e.message ? e.message : e));
    return;
  }
  if (r.ok) ok('A14 next', '与拓扑一致（' + r.current + '）');
  else red('A14 next', r.lines.join('；'));
}

/* A15 债读数：剩余债务条数与最早到期日必须出现在体检面；豁免在位也只关发版拦截，不许把读数吞掉 */
function auditDebt() {
  let r;
  try {
    r = require('./tenonrail-debt-register.cjs').check(ROOT);
  } catch (e) {
    red('A15 债', '债读数取不到：' + (e && e.message ? e.message : e));
    return;
  }
  if (!r.ok) red('A15 债', r.fails.join('；') + '｜' + r.summaryLine);
  else ok('A15 债', r.summaryLine + '（阶梯与到期判据照旧，豁免只放行那一班发版）');
}

function runwayMinutes(dispatchableN, inFlightN, slots) {
  if (!Number.isInteger(dispatchableN) || dispatchableN < 0) return null;
  if (!Number.isInteger(inFlightN) || inFlightN < 0) return null;
  if (!Number.isInteger(slots) || slots < 1) return null;
  return (dispatchableN + inFlightN) * 45 / slots;
}
function runwayParts(root, q) {
  if (!q || !Array.isArray(q.items)) return null;
  const byDone = function (d) {
    return q.items.some(function (x) { return x.id === d && x.status === 'done'; });
  };
  return {
    wait: core.waitingForWriter(root, q, byDone).length,
    flight: core.flightAccount(q).count,
    slots: core.dispatchSlots(q)
  };
}
function auditRunway() {
  /* 三个出口共用同一枚判红/不判红的开关：判据本体（跑道分钟数怎么算）一个字没动 */
  const why = skipWhy('A16', runMode());
  const miss = function (msg) {
    if (why) skip('A16 跑道', msg + '｜本模式不判红：' + why);
    else red('A16 跑道', msg);
  };
  const q = readJson(path.join(WIP, '_队列.json'));
  if (!q) { miss('队列读不到，缺读数。请主窗补批'); return; }
  const parts = runwayParts(ROOT, q);
  const mins = parts ? runwayMinutes(parts.wait, parts.flight, parts.slots) : null;
  if (!parts || mins === null) {
    const slotsText = parts && parts.slots !== null ? String(parts.slots) : '未登记';
    miss('缺读数：可派=' + (parts ? parts.wait : '?') + ' 在飞=' + (parts ? parts.flight : '?') + ' 名额=' + slotsText + '。请主窗补批');
    return;
  }
  const text = '可派 ' + parts.wait + '＋在飞 ' + parts.flight + '，名额 ' + parts.slots + '，跑道 ' + mins.toFixed(0) + 'min（ready 不计入）';
  if (mins < 4 * 60) miss(text + ' ＜ 240min。请主窗补批');
  else ok('A16 跑道', text + ' ≥ 240min');
}

/* A17 上送口径（ESCALATE-GATE）：技术类事项写成「等主人」＝该主窗自决却上送，主人 11-02 05:0x 第四次纠同一件事，
   靠记性必复发，故落机器闸。编号：A15 已被债读数占、A16 由 RUNWAY-REFILL 预留（AGENTS.md 批间预写条＋_队列.json 条目）。
   判据只朝一边——罚「该自决却上送」，不罚「产品定位去问主人」；ESCALATE_KEYS 只准收紧不准扩。 */
const ESCALATE_WORDS = ['等主人', '取一句词', '要你一句话', '待主人', '请主人', '上送主人', '要主人批'];
const ESCALATE_KEYS = ['功能定位', '产品本意', '样式', '视觉', '按钮', '定价', '商店', '上架', 'DNS', '解析', '支付', '删数据', '下线', 'stable'];
const ESCALATE_NEG = ['不', '别', '勿', '莫', '未', '没', '禁'];
const ESCALATE_Q_OPEN = ['「', '『', '“', '`', '"'];
const ESCALATE_Q_CLOSE = ['」', '』', '”', '`', '"'];
const ESCALATE_RULING = /^##\s*主窗裁定/;
const ESCALATE_PATTERNS = [
  'docs/wip/_托管控制.txt',
  'docs/wip/_托管交接.md',
  'docs/wip/_派单-*.txt',
  'docs/历史方案/02-在途-鲁班锁-两窗协作看板-*.md'
];
/* A17 的存量在册。原计划放 regression/manifests/escalation-baseline.json，实测本仓 plan-apply 的重放目录不为新建件建目录（`git apply` 在 root/.tmp-review-replay 里打新文件报
   Skipped patch'还退 0），双门过不去 ⇒ 册内嵌在本件，形状照 regression/manifests/session-boot-whitelist.cjs：逐条 file/line/words/n/why，件级 owner/due/undo_when，条数 ceiling 只降不升。
   生成法：写窗 .tmp/es_gen_baseline.cjs 于 HEAD 现读生成、逐条人工核对；还掉一句（改写／补关键字／落 ## 主窗裁定）⇒ 同笔删该条并重钉 ceiling。工具自己不写盘。 */
const ESCALATE_STOCK = {
  owner: '主窗',
  due: '2026-11-30',
  undo_when: "逐条：该行改写（去掉上送字样、或同行补产品定位/真停点关键字）、或被同件更晚的「## 主窗裁定」覆盖 ⇒ 同笔删行并下钉 ceiling",
  _about: "A17「上送口径」闸的存量在册（ESCALATE-GATE）。闸落地时（钉在 HEAD 99b06d77）已经在场、且写在只增不改的史册/派单件里的上送字样行，逐条按签名豁免；不在册的新句一律红。",
  _ratchet: "ceiling＝在册条数（按出现次数计，重复行各计一次）；只降不升。句被改写或被同件更晚的「## 主窗裁定」覆盖 ⇒ 同笔删行并重钉 ceiling。",
  ceiling: 28,
  entries: {
    "docs/wip/_托管控制.txt#bc9a7bc6369f": { file: "docs/wip/_托管控制.txt", line: 6, words: ["取一句词"], n: 1, why: "控制文件旧口径：由主窗改写" },
    "docs/wip/_托管控制.txt#42882faeeddd": { file: "docs/wip/_托管控制.txt", line: 25, words: ["等主人"], n: 1, why: "控制文件旧口径：由主窗改写" },
    "docs/wip/_托管控制.txt#a74cdb4acf02": { file: "docs/wip/_托管控制.txt", line: 43, words: ["上送主人"], n: 1, why: "控制文件旧口径：由主窗改写" },
    "docs/wip/_托管控制.txt#c198f0859023": { file: "docs/wip/_托管控制.txt", line: 159, words: ["等主人","待主人"], n: 1, why: "控制文件旧口径：由主窗改写" },
    "docs/wip/_托管控制.txt#7c42ea781983": { file: "docs/wip/_托管控制.txt", line: 161, words: ["等主人"], n: 1, why: "控制文件旧口径：由主窗改写" },
    "docs/wip/_托管交接.md#d25d4d702c3f": { file: "docs/wip/_托管交接.md", line: 75, words: ["取一句词"], n: 1, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#c68ba2ec7b1b": { file: "docs/wip/_托管交接.md", line: 425, words: ["上送主人"], n: 1, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#7fa463e6c1aa": { file: "docs/wip/_托管交接.md", line: 525, words: ["上送主人"], n: 1, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#64d3203547c9": { file: "docs/wip/_托管交接.md", line: 721, words: ["等主人","取一句词"], n: 1, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#f2445891ea40": { file: "docs/wip/_托管交接.md", line: 1182, words: ["等主人"], n: 1, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#3eed5d99d85b": { file: "docs/wip/_托管交接.md", line: 1429, words: ["等主人"], n: 3, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#1d2507071a1c": { file: "docs/wip/_托管交接.md", line: 2701, words: ["待主人"], n: 1, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#6ba3bec46bbf": { file: "docs/wip/_托管交接.md", line: 2901, words: ["待主人"], n: 2, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#c975e25933bc": { file: "docs/wip/_托管交接.md", line: 2997, words: ["等主人"], n: 2, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#13fe9218519b": { file: "docs/wip/_托管交接.md", line: 3027, words: ["请主人"], n: 2, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#db2e45337ede": { file: "docs/wip/_托管交接.md", line: 3080, words: ["待主人"], n: 1, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#63a2c9e07047": { file: "docs/wip/_托管交接.md", line: 3167, words: ["请主人"], n: 2, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_托管交接.md#2f08212777e1": { file: "docs/wip/_托管交接.md", line: 3185, words: ["请主人"], n: 1, why: "史册只增不改：该轮笔写于 11-02 05:0x 口径变更之前，事后改写＝篡改记录" },
    "docs/wip/_派单-APPLY-PARENT-DRIFT-2026-11-02.txt#5a4b31dc9d6d": { file: "docs/wip/_派单-APPLY-PARENT-DRIFT-2026-11-02.txt", line: 22, words: ["上送主人"], n: 1, why: "派单件旧口径：主窗下达时的原话，由主窗自行改写或补「## 主窗裁定」覆盖" },
    "docs/wip/_派单-ARCH-SAMPLE-10-2026-11-02.txt#15025812c03a": { file: "docs/wip/_派单-ARCH-SAMPLE-10-2026-11-02.txt", line: 17, words: ["等主人"], n: 1, why: "派单件旧口径：主窗下达时的原话，由主窗自行改写或补「## 主窗裁定」覆盖" },
    "docs/历史方案/02-在途-鲁班锁-两窗协作看板-2026-10-31.md#7df595e63f98": { file: "docs/历史方案/02-在途-鲁班锁-两窗协作看板-2026-10-31.md", line: 151, words: ["待主人"], n: 1, why: "看板历史行：已被清单/对账引用，改写会让别窗的锚漂掉" },
    "docs/历史方案/02-在途-鲁班锁-两窗协作看板-2026-10-31.md#dfd65e5b84ec": { file: "docs/历史方案/02-在途-鲁班锁-两窗协作看板-2026-10-31.md", line: 250, words: ["待主人"], n: 1, why: "看板历史行：已被清单/对账引用，改写会让别窗的锚漂掉" }
  }
};

const ESCALATE_PREVIEW = 60;

function readRelText(root, rel) {
  try { return fs.readFileSync(path.join(root || ROOT, String(rel).replace(/\//g, path.sep)), 'utf8'); } catch (e) { return ''; }
}
function escalateFiles(root) {
  const rels = [];
  ESCALATE_PATTERNS.forEach(function (pat) {
    const cut = pat.lastIndexOf('/');
    const dirRel = cut < 0 ? '.' : pat.slice(0, cut);
    const base = pat.slice(cut + 1).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
    const rx = new RegExp('^' + base + '$');
    let names = [];
    try { names = fs.readdirSync(path.join(root || ROOT, dirRel.replace(/\//g, path.sep))); } catch (e) { return; }
    names.filter(function (f) { return rx.test(f); }).sort().forEach(function (f) { rels.push(dirRel + '/' + f); });
  });
  return rels;
}
/* 命中＝字样出现、紧邻前 3 字内没有否定词（「不用等主人」不是上送）、且没被引号整对包住（引用不算使用）。
   escalateHitList 是唯一的判定口（位置也带出来，给下面的豁免面二用），escalateHits 只是它的字样投影。 */
function escalateHitList(line) {
  const hit = [];
  const s = String(line);
  ESCALATE_WORDS.forEach(function (w) {
    let i = s.indexOf(w);
    while (i >= 0) {
      const before = s.slice(Math.max(0, i - 3), i);
      const prevCh = i > 0 ? s.charAt(i - 1) : '';
      const nextCh = s.charAt(i + w.length) || '';
      const quoted = ESCALATE_Q_OPEN.indexOf(prevCh) >= 0 && ESCALATE_Q_CLOSE.indexOf(nextCh) >= 0;
      if (!ESCALATE_NEG.some(function (n) { return before.indexOf(n) >= 0; }) && !quoted) {
        hit.push({ word: w, at: i, len: w.length });
      }
      i = s.indexOf(w, i + w.length);
    }
  });
  return hit;
}
function escalateHits(line) {
  return escalateHitList(line).map(function (h) { return h.word; });
}
/* ── A17-DESC-EXEMPT：豁免只放两形，别扩 ─────────────────────────────────────
   面一＝`<!-- handover-auto:start -->` 与 `<!-- handover-auto:end -->` 之间的行：那一块由
        `tenonrail-handover.cjs --write` 生成，行号每轮漂、内容是对队列条目的题名复述，不是一次上送动作；
        所以认成对标记、不认行号，且只认标记之间（标记外一视同仁仍红）。
   面二＝引号整对包住的片段，且片段与 `_队列.json` 某条目的 `title`／`note` 逐字同源＝题名性复述。
        两个条件缺一不豁免：① 本行每一个命中都必须落在某个引号对内部（引号外还有一个裸命中＝动作句）；
        ② 至少一个被包住的片段去空白后 ≥ DESC_MIN_INNER 字且能在池里原样找到（自己编一句带触发字的引用不算）。
        池取不到（`_队列.json` 读不到或解析失败）⇒ 面二整形失效，宁可红不给假绿。
   真上送句仍红：裸写的动作句、只包住半个词、片段不在任何题名/note 里，都走原路。 */
const HANDOVER_AUTO_START = '<!-- handover-auto:start -->';
const HANDOVER_AUTO_END = '<!-- handover-auto:end -->';
const DESC_MIN_INNER = 12;
const QUOTE_PAIRS = [['「', '」'], ['『', '』'], ['“', '”'], ['`', '`'], ['"', '"']];

function normDesc(s) { return String(s == null ? '' : s).replace(/\s+/g, '').trim(); }
/** 机器块区间（[开始标记行, 结束标记行]，1-based，闭区间外侧使用）；未闭合的那一截不认。 */
function autoBlockRanges(lines) {
  const out = [];
  let open = -1;
  lines.forEach(function (ln, i) {
    const s = String(ln);
    if (open < 0 && s.indexOf(HANDOVER_AUTO_START) >= 0) open = i + 1;
    else if (open >= 0 && s.indexOf(HANDOVER_AUTO_END) >= 0) { out.push([open, i + 1]); open = -1; }
  });
  return out;
}
function inAutoBlock(ranges, n) {
  return (ranges || []).some(function (r) { return n > r[0] && n < r[1]; });
}
/** 行内的成对引号片段：[inner 起, inner 止, inner 文本]（反引号与直引号同字符也能配对，按出现顺序两两成对） */
function quoteSpans(line) {
  const out = [];
  const s = String(line);
  QUOTE_PAIRS.forEach(function (p) {
    let from = 0;
    for (;;) {
      const a = s.indexOf(p[0], from);
      if (a < 0) break;
      const b = s.indexOf(p[1], a + p[0].length);
      if (b < 0) break;
      if (b > a + p[0].length) out.push([a + p[0].length, b, s.slice(a + p[0].length, b)]);
      from = b + p[1].length;
    }
  });
  return out;
}
/** 题名池：队列每条目的 title 与 note 各归一化一份；读不到返回 null（面二随即失效） */
function escalateTitlePool(root) {
  const p = path.join(root || ROOT, 'docs', 'wip', '_队列.json');
  let j = null;
  try { j = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
  if (!j || !Array.isArray(j.items)) return null;
  const out = [];
  j.items.forEach(function (it) {
    if (it && it.title) out.push(normDesc(it.title));
    if (it && it.note) out.push(normDesc(it.note));
  });
  return out.length ? out : null;
}
/** 面二判据：每一个命中都在引号对内 ＋ 至少一个片段与题名逐字同源 */
function descExempt(line, pool) {
  if (!pool || !pool.length) return false;
  const hits = escalateHitList(line);
  if (!hits.length) return false;
  const spans = quoteSpans(line);
  if (!spans.length) return false;
  const allWrapped = hits.every(function (h) {
    return spans.some(function (sp) { return sp[0] <= h.at && h.at + h.len <= sp[1]; });
  });
  if (!allWrapped) return false;
  return spans.some(function (sp) {
    const inner = normDesc(sp[2]);
    return inner.length >= DESC_MIN_INNER && pool.some(function (t) { return t.indexOf(inner) >= 0; });
  });
}
function escalateSig(rel, line) {
  const norm = String(line).trim().replace(/\s+/g, ' ');
  return rel + '#' + crypto.createHash('sha1').update(rel + '\u0000' + norm).digest('hex').slice(0, 12);
}
function escalateRows(root, baseline) {
  const entries = (baseline && baseline.entries) || {};
  const rows = [];
  const pool = escalateTitlePool(root);
  escalateFiles(root).forEach(function (rel) {
    const src = readRelText(root, rel);
    if (!src) return;
    const lines = src.split(/\r?\n/);
    const ranges = autoBlockRanges(lines);
    const rulings = [];
    lines.forEach(function (ln, i) { if (ESCALATE_RULING.test(ln)) rulings.push(i + 1); });
    lines.forEach(function (ln, i) {
      const words = escalateHits(ln);
      if (!words.length) return;
      const at = { file: rel, line: i + 1, words: words, text: ln };
      if (ESCALATE_RULING.test(ln)) { at.kind = 'ruler'; rows.push(at); return; }
      const keys = ESCALATE_KEYS.filter(function (k) { return ln.indexOf(k) >= 0; });
      if (keys.length) { at.kind = 'keyword'; at.keys = keys; rows.push(at); return; }
      at.sig = escalateSig(rel, ln);
      if (rulings.some(function (r) { return r > i + 1; })) { at.kind = 'ruled'; rows.push(at); return; }
      if (entries[at.sig]) { at.kind = 'stock'; at.stock = entries[at.sig]; rows.push(at); return; }
      /* 两形豁免排在存量在册之后＝作用面最小：只把"本来要新增即红"的那一类救回来，
         不改既有分类（keyword/stock 各自照旧），也不给在册条数留绕道（要下钉仍得同笔）。
         面一＝机器块内的行；面二＝引号内且与队列题名/note 逐字同源的复述（自己编的不算）。 */
      if (inAutoBlock(ranges, i + 1)) { at.kind = 'machine'; at.exempt = 'auto-block'; rows.push(at); return; }
      if (descExempt(ln, pool)) { at.kind = 'desc'; at.exempt = 'title-quote'; rows.push(at); return; }
      at.kind = 'new'; rows.push(at);
    });
  });
  return rows;
}
function describeEscalate(r) {
  return r.file + ':' + r.line + '〔' + r.words.join('｜') + '〕「' + String(r.text).trim().slice(0, ESCALATE_PREVIEW) + '」';
}
function checkEscalate(root, opts) {
  const o = opts || {};
  const bl = (o.baseline !== undefined ? o.baseline : ESCALATE_STOCK);
  if (!bl || typeof bl !== 'object' || typeof bl.ceiling !== 'number' || !bl.entries || typeof bl.entries !== 'object' || Array.isArray(bl.entries)) {
    return { ok: false, fails: ['上送存量在册不成形（缺 ceiling 或非空 entries 对象＝闸不能判绿）'], rows: null, stat: null };
  }
  const rows = escalateRows(root, bl);
  const fileN = escalateFiles(root).length;
  const stat = { keyword: 0, ruler: 0, ruled: 0, stock: 0, new: 0, machine: 0, desc: 0 };
  rows.forEach(function (r) { stat[r.kind] += 1; });
  const fails = [];
  rows.filter(function (r) { return r.kind === 'new'; }).forEach(function (r) {
    fails.push('该主窗自决却上送：' + describeEscalate(r));
  });
  if (stat.stock > bl.ceiling) {
    fails.push('存量条数 ' + stat.stock + ' > 上限 ' + bl.ceiling + '（棘轮只降不升；要放行只许写「## 主窗裁定」覆盖，不许往存量册里加签名）');
  }
  const seen = {};
  rows.filter(function (r) { return r.kind === 'stock'; }).forEach(function (r) { seen[r.sig] = (seen[r.sig] || 0) + 1; });
  Object.keys(bl.entries).forEach(function (sig) {
    if (!seen[sig]) fails.push('存量册里这条已不在场，须同笔下钉：' + sig + '（' + bl.entries[sig].file + ':' + bl.entries[sig].line + '）');
  });
  if (bl.due && Date.parse(String(bl.due) + 'T23:59:59') < Date.now()) {
    fails.push('存量册到期（due=' + bl.due + '，负责人 ' + bl.owner + '）：在册的 ' + stat.stock
      + ' 条一句没少——要么改写那句／补关键字，要么由负责人重钉 due，不许默认续期');
  }
  return {
    ok: fails.length === 0, fails: fails, rows: rows, stat: stat, ceiling: bl.ceiling,
    files: fileN,
    summaryLine: '扫 ' + fileN + ' 件／含字样 ' + rows.length
      + '／关键字豁免 ' + stat.keyword + '／裁定 ' + (stat.ruler + stat.ruled)
      + '／机器块行 ' + stat.machine + '／题名复述 ' + stat.desc
      + '／存量在册 ' + stat.stock + '（上限 ' + bl.ceiling + '）／新增 ' + stat.new
  };
}

function auditEscalate() {
  let r;
  try {
    r = checkEscalate(ROOT);
  } catch (e) {
    red('A17 上送', '判据跑不起来：' + (e && e.message ? e.message : e));
    return;
  }
  if (!r.ok) r.fails.forEach(function (f) { red('A17 上送', f); });
  else ok('A17 上送', r.summaryLine + '（新增即红；存量只降不升，还完同笔下钉）');
}

/* A18 等裁位（PENDING-DECISION-STALL-BRAKE；11-05 换判轴＝A18-QUEUE-DEPTH-NOT-AGE）。
   A16 留给跑道补给，A17 是上送口径，本枚用 A18；枚号不改，只换判轴。
   红＝三件同立：① 可切面深度（队列里 status=ready 的条数，取数口＝core.readyDraftReadout 的 depth 那一格，不新开第二处数法）
     ≥ STALL_DEPTH_MIN；② 本轮起刀数＝0——把数只读既有那一族正则（note 面 FILL_KNIFE_NOTE_RE、交接面 FILL_KNIFE_HANDOVER_RE），
     两面都取不到＝NA，NA 不算 0、不判红；③ 停文件不在盘（沿用 A19 的 FILL_STOP_REL，不写第二处路径字面）。
   缺任一 ⇒ 不红。稿龄那一维不删也不抬：仍算、仍逐字打进输出，只是从 red 降到 warn（等的是开刀轮还是作者窗，靠深度与把数判，不靠"放了多久"）。
   阈值只许 STALL_MIN=60 与 STALL_DEPTH_MIN＝5 两枚。不许写成 Infinity，不许放成大于 24 小时，不许把深度阈调成 0 或 12。 */
const STALL_MIN = 60;
const STALL_DEPTH_MIN = 5;
function stallHand(status, draftText) {
  const done = String(draftText || '').indexOf('写作成稿：齐') >= 0;
  if (status === 'ready') return '开刀轮取件';
  if (status === 'pending-decision' && !done) return '作者自标';
  if (status === 'pending-decision') return '主窗验收';
  return '';
}
function decisionStall(root, q, nowMs) {
  const now = nowMs || Date.now();
  const hits = [];
  (q && q.items || []).forEach(function (i) {
    if (!i) return;
    if (i.status !== 'pending-decision' && i.status !== 'ready') return;
    const rel = core.draftPath(root, i);
    if (!rel) return;
    const abs = path.join(root, rel);
    let st = null;
    try { st = fs.statSync(abs); } catch (e) { return; }
    const readyAt = Date.parse(i.readyAt || '');
    const base = Math.max(Number.isFinite(readyAt) ? readyAt : 0, st.mtimeMs);
    const ageMin = Math.floor((now - base) / 60000);
    if (ageMin <= STALL_MIN) return;
    let text = '';
    try { text = fs.readFileSync(abs, 'utf8'); } catch (e2) { text = ''; }
    const hand = stallHand(i.status, text);
    hits.push({
      id: i.id, ageMin: ageMin,
      text: i.id + ' 等的是' + hand + '：稿 ' + rel + ' ' + st.size + 'B 末次写字 ' + new Date(st.mtimeMs).toISOString()
        + '，now-max(readyAt,末次写字)=' + ageMin + ' 分钟＞' + STALL_MIN
    });
  });
  return hits;
}
/** 判据只此一家（纯函数，不吃盘不吃钟，三面读数只从形参进＝与 A19 的 fillZeroVerdict 同形）。 */
function stallVerdict(hits, faces) {
  const list = Array.isArray(hits) ? hits : [];
  const f = faces || {};
  const depth = typeof f.depth === 'number' && Number.isFinite(f.depth) ? f.depth : null;
  const knives = typeof f.knives === 'number' && Number.isFinite(f.knives) ? f.knives : null;
  let maxAge = 0;
  let maxId = '';
  list.forEach(function (h) { if (h && h.ageMin > maxAge) { maxAge = h.ageMin; maxId = h.id; } });
  const out = {
    depth: depth, knives: knives, stopFile: f.stopFile === true, maxAge: maxAge, maxId: maxId,
    hits: list, knifeFace: f.knifeFace || 'NA(把数取数面未给)',
    readout: '深度=' + (depth === null ? 'NA(队列读不到)' : depth)
      + ' 本轮把数=' + (knives === null ? 'NA(两面都取不到)' : knives)
      + ' 稿龄最大一枚=' + (list.length ? maxAge + ' 分钟（' + maxId + '）' : '0 枚命中')
  };
  if (depth === null || knives === null) { out.kind = 'warn'; out.why = 'NA 不判红（读数缺在哪面写进 knifeFace）'; return out; }
  if (out.stopFile) { out.kind = 'warn'; out.why = '停文件在盘＝合闸不是停摆'; return out; }
  if (knives !== 0) { out.kind = 'warn'; out.why = '本轮已起刀＝开刀轮在取件'; return out; }
  if (depth < STALL_DEPTH_MIN) { out.kind = 'warn'; out.why = '深度＜' + STALL_DEPTH_MIN + '＝没货不怪轮'; return out; }
  out.kind = 'red';
  out.text = '可切面深度=' + depth + '＞=' + STALL_DEPTH_MIN
    + ' 且 本轮起刀数=0 且 停文件不在盘＝开刀轮没在取件（稿龄只作读数，最大一枚 ' + maxAge + ' 分钟）';
  return out;
}
/** 三面读数现取：深度走 readyDraftReadout 那一家、把数走 A19 那一族正则、停文件沿用 FILL_STOP_REL，三处都不新开第二家。 */
function stallFaces(q) {
  const hb = readJson(path.join(WIP, '_判活-managed.json'));
  const note = hb && hb.note ? String(hb.note) : '';
  const roundText = latestRoundText(readText(path.join(WIP, '_托管交接.md')));
  const nm = FILL_KNIFE_NOTE_RE.exec(note);
  const hm = FILL_KNIFE_HANDOVER_RE.exec(roundText);
  return {
    depth: q ? core.readyDraftReadout(ROOT, q).depth : null,
    knives: nm ? Number(nm[1]) : (hm ? Number(hm[1]) : null),
    knifeFace: nm ? 'note(起第N把)' : (hm ? '交接最近一段(把数=N)' : 'NA(两面都取不到)'),
    stopFile: fs.existsSync(path.join(ROOT, FILL_STOP_REL))
  };
}
function auditDecisionStall() {
  const q = readJson(path.join(WIP, '_队列.json'));
  if (!q) { red('A18 等裁', '_队列.json 读不到'); return; }
  const hits = decisionStall(ROOT, q, Date.now());
  const v = stallVerdict(hits, stallFaces(q));
  if (v.kind === 'red') { red('A18 等裁', v.text + '；逐枚=' + v.hits.map(function (h) { return h.text; }).join(' ／ ')); return; }
  if (!v.hits.length) {
    ok('A18 等裁', v.readout + '（取数面＝' + v.knifeFace + '；pending-decision 与 ready 且稿在盘者，距 max(readyAt,稿末次写字) 都未超过 ' + STALL_MIN + ' 分钟）');
    return;
  }
  warn('A18 等裁', v.readout + '（取数面＝' + v.knifeFace + '；三件不同立＝' + v.why + '，只警不红）；逐枚='
    + v.hits.map(function (h) { return h.text; }).join(' ／ '));
}

/* A21 一轮 clean 次数（CLEAN-REPORT-EXEMPT-ZEROFACE，2026-11-05）。
   主人 11-05 00:4x 裁「一轮内全量 clean 只许跑一次，位置＝轮末签锁那一拍」，157 轮那把实测跑了两次
   （00:22:08 与 00:31:37）⇒ 光有口径话＝又一句自觉。取数只认两处实物：
   ① 本轮区间里把报告写进 HEAD 的笔（git log 逐枚带作者时刻与 subject，红语要点名第二次那一枚的时刻）；
   ② .tmp/clean-*.log 的件数（mtime 不早于本轮开锁）。两值取 **max** 不加总：
   同一跑既落日志又入库是常态，加总就把一次数成两次＝假红。
   发版预检段只认实物：区间内任一 commit 的 subject 命中 A21_PRECHECK_RE 才算，不认自述。 */
const A21_MAX_RUNS = 1;
const A21_MAX_RUNS_PRECHECK = 2;
const A21_CLEAN_REL = 'regression/manifests/ci-clean-smoke.json';
const A21_TMP_PREFIX = 'clean-';
const A21_PRECHECK_RE = /发版预检|deploy:fast|deploy:ota-only|assembleRelease|内测 APK|五检/;
function a21LockOpenMs(lockText) {
  const m = /本轮开锁时间\s*[:：]\s*(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?)/.exec(String(lockText == null ? '' : lockText));
  if (!m) return null;
  const ms = Date.parse(m[1].replace(' ', 'T'));
  return Number.isFinite(ms) ? ms : null;
}
function a21GitRows(git, sinceIso, rel) {
  const out = String((git ? git(['log', '--since=' + sinceIso, '--format=%H%x1f%aI%x1f%s', '--', rel]) : '') || '').trim();
  if (!out) return [];
  return out.split(/\r?\n/).map(function (l) {
    const c = l.split('\u001f');
    return { sha: String(c[0] || '').slice(0, 8), at: String(c[1] || ''), subject: String(c[2] || '') };
  }).filter(function (r) { return r.sha; });
}
function a21TmpRows(ctx, sinceMs) {
  const names = (ctx && ctx.names) || [];
  const out = [];
  names.forEach(function (n) {
    if (String(n).indexOf(A21_TMP_PREFIX) !== 0 || !/\.log$/i.test(String(n))) return;
    const ms = ctx.mtime ? ctx.mtime(n) : null;
    if (typeof ms === 'number' && ms >= sinceMs) out.push({ name: n, ms: ms });
  });
  return out;
}
/** 判定本体：纯函数，夹具只注 ctx（git 取数＋.tmp 名单与 mtime＋盘上报告的 at），两处都不许在件里另算一份。 */
function cleanRunsJudge(lockText, ctx) {
  const c = ctx || {};
  const startMs = a21LockOpenMs(lockText);
  if (startMs == null) return { kind: 'na', runs: 0, cap: A21_MAX_RUNS, lockOpenAt: 'NA(无锁或缺「本轮开锁时间」行)', rows: [], redText: '' };
  const p = function (x) { return x < 10 ? '0' + x : String(x); };
  const d = new Date(startMs);
  const sinceIso = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  const rows = a21GitRows(c.git, sinceIso, A21_CLEAN_REL).sort(function (a, b) { return String(a.at) < String(b.at) ? -1 : 1; });
  const tmp = a21TmpRows(c, startMs);
  /* 第三腿＝票 §七.1 点名的另一枚实物：盘上报告的 at。它晚于本轮最后一枚**已入库**的报告笔
     ⇒ 至少还有一跑写了盘没入库（157 轮那种"跑了两次、收尾只入库一次"就藏在这一格里）。
     本轮一枚都没入库时它只算一跑，不翻倍。 */
  const diskAt = c && c.reportAt ? Date.parse(String(c.reportAt)) : NaN;
  const lastCommitted = rows.length ? Date.parse(String(rows[rows.length - 1].at)) : 0;
  const hasDisk = Number.isFinite(diskAt) && diskAt >= startMs;
  const extraUncommitted = hasDisk && rows.length > 0 && diskAt > lastCommitted ? 1 : 0;
  let runs = Math.max(rows.length, tmp.length) + extraUncommitted;
  /* 一跑都没入库、盘上却有本轮的 at＝跑了还没提交：算一跑（多算就成假红，不算就漏掉整轮） */
  if (runs === 0 && hasDisk) runs = 1;
  const pre = rows.some(function (r) { return A21_PRECHECK_RE.test(r.subject); })
    || String(lockText || '').indexOf('发版预检') >= 0;
  /* 上一行旧形留着当历史：先只取两腿 max，再补第三腿 */
  const cap = pre ? A21_MAX_RUNS_PRECHECK : A21_MAX_RUNS;
  if (runs > cap) {
    const sec = rows.length > cap ? rows[cap] : null;
    const t = '[RED] A21 一轮 clean 次数：本轮（开锁 ' + sinceIso + '）实跑 ' + runs + ' 次，上限 ' + cap
      + (pre ? '（发版预检段，放宽到 ' + A21_MAX_RUNS_PRECHECK + '）' : '')
      + '；第二次＝' + (sec ? sec.at + '（' + sec.sha + '）' : (tmp[1] ? new Date(tmp[1].ms).toISOString() + '（' + tmp[1].name + '）' : (extraUncommitted ? '盘上报告 at ' + String(c.reportAt) + '（写了没入库的那一跑）' : 'NA(点名不到第二枚)'))) 
      + '；处置＝轮末改用 node scripts/tenonrail-knife-postflight.cjs --batch 一次签完；刀笔后只跑影响子集'
      + '（tenonrail-impact-subset.cjs）＋六把同族件，别再各跑一次全量 clean';
    return { kind: 'red', runs: runs, cap: cap, pre: pre, lockOpenAt: sinceIso, rows: rows, redText: t };
  }
  return { kind: 'ok', runs: runs, cap: cap, pre: pre, lockOpenAt: sinceIso, rows: rows, redText: '' };
}
/** 体检那一支：NA 不咬人但必须显形（不许把读不到写成绿）。 */
function auditCleanRuns() {
  const lockAbs = path.join(WIP, '_托管.lock');
  const lock = fs.existsSync(lockAbs) ? String(fs.readFileSync(lockAbs, 'utf8')) : '';
  const tmpDir = path.join(ROOT, '.tmp');
  const names = fs.existsSync(tmpDir) ? fs.readdirSync(tmpDir) : [];
  const v = cleanRunsJudge(lock, {
    git: function (a) { return String(git(a) || ''); },
    names: names,
    mtime: function (n) { try { return fs.statSync(path.join(tmpDir, n)).mtimeMs; } catch (e) { return null; } },
    reportAt: (function () {
      try { return String(JSON.parse(fs.readFileSync(path.join(ROOT, A21_CLEAN_REL), 'utf8')).at || ''); } catch (e) { return ''; }
    })()
  });
  if (v.kind === 'na') { warn('A21 一轮 clean 次数', v.lockOpenAt + '（读不到本轮开锁时刻＝不判红也不判绿，签锁那一拍自行核）'); return v; }
  if (v.kind === 'red') { red('A21 一轮 clean 次数', v.redText.replace(/^\[RED\] A21 一轮 clean 次数：/, '')); return v; }
  ok('A21 一轮 clean 次数', '本轮（开锁 ' + v.lockOpenAt + '）实跑 ' + v.runs + ' 次，上限 ' + v.cap
    + (v.pre ? '（发版预检段）' : '') + '＝绿');
  return v;
}
/* A22 效果读数（三审三核第一刀 §四 刀 4；第五刀判据稿）。
   只 [OK] 报数：不调 red/warn/skip、不改计数与 exit 条件；读数本体只在
   tenonrail-review-chain.cjs 的 effectReadings()，本处不复制第二份口径、不造第二份 headWarn。
   坏读数不许写占位 0 或静默省略：逐字显形 NA + 原因。 */
function effectReadoutLine(r) {
  if (!r || r.ok === false) {
    return 'NA(读数取不到，不写占位值)：' + String((r && r.why) || '');
  }
  return '事前拦截 ' + r.pre + ' ／事后逃逸 ' + r.post
    + ' ／有链审结 ' + r.chains + '/' + r.reviews
    + ' ／clean head=' + String(r.head || '').slice(0, 8) + ' at=' + String(r.at || '');
}
function auditEffectReadings() {
  ok('A22 效果读数', effectReadoutLine(require('./tenonrail-review-chain.cjs').effectReadings()));
}
/* 刀数读数（KNIFE-COUNT-READING）：§六「下 N 把刀」现读第几把。
   与 A22 效果读数同形——只 ok() 报数，不调 red/warn/skip、不改计数与 exit 条件；坏读数写 NA(...) 不写占位 0。
   为什么要单立一行：`chains` 是「审结件里带合法轮次链的占比」（分母是 docs/wip/*-review.md），
   「刀数」是「gap3 锁首次入库数」，两个量分属不同观测面；并排显示时极易被混读——
   本会话就曾拿 chains=0/18 去否定「刀存在」，断言「0 把」，实为混读。单立一行各自带口径即可解。 */
function knifeCountLine(r) {
  if (!r || r.ok === false) {
    return 'NA(读数取不到，不写占位值)：' + String((r && r.why) || '');
  }
  const target = Number(r.target) > 0 ? Number(r.target) : 0;
  /* 差额不许出现负数：n 超过目标时写「已达标（超 N 把）」。
     首版直接写 target - n，实测出现过「差 -1」——读起来像「还差 1 把」，是会被误读的读数。 */
  let tail = '；目标取不到';
  if (target > 0) {
    const gap = target - Number(r.n);
    if (gap > 0) tail = '；§六 目标 ' + target + '，差 ' + gap;
    else if (gap === 0) tail = '；§六 目标 ' + target + '，已达标';
    else tail = '；§六 目标 ' + target + '，已达标（超 ' + (-gap) + ' 把）';
  }
  return String(r.n) + ' 把（起算 ' + String(r.start || '').slice(0, 8) + ' 之后首次入库的 gap3.lock' + tail + '）';
}
function auditKnifeCount() {
  ok('A22 刀数', knifeCountLine(require('./tenonrail-review-chain.cjs').knifeCount()));
}
/* A19 一轮吃满（ROUND-FILL-JUDGE）。
   A18 名额留给等裁位那一稿，本枚用 A19。
   只看最近一轮：交接里第一条「## 本轮产出」到下一条二级标题。
   取数＝同一面取同一对，不许跨面拼：note 那一面认 `remaining=数字min` 与 `起第数字把` 这一对，
   两面都齐就整对用 note；note 不成对时整对取交接最近一段（`remaining=数字min` 与 `把数` 后接数字）。
   两面都不成对 ⇒ 只警，并把缺在哪一面的哪个字面写进 NA(…) 文案，不许静默绿。
   ★ROUND-ZERO-KNIFE-CATCH 补第三态：把数=0 不是「读数缺失」，它必须被判定，两支都绿不了才让它红。
     把数=0 且 remaining 不少于 FILL_REMAIN_MIN 且 停文件不在盘 且 可切面非空 且 本轮段没写「零起刀原因：」那一格 ⇒ 红（kind=redZero），
       红语逐字走 fillZeroRedText：以「本轮零起刀」打头，带 开锁时刻／remaining／当前项／该条目状态 四段，比把数=1 那一支更重＝整轮零刀；
     把数=0 且 remaining 不足 ⇒ 绿，豁免来源逐字＝预算不够老实收；停文件在盘 ⇒ 绿，逐字＝停文件在盘；可切面 0 条 ⇒ 绿，逐字＝队列可切面为空；
       本轮段写了那一格且正文不是补签／验收／派生重刷那种假豁免 ⇒ 绿，逐字回抄那一行。绿必须点名是哪一条豁免成立，不许静默绿。
     把数=1 那一支随 ROUND-CAP-3-KNIVES 换成「把数少于 FILL_KNIFE_CAP(3) 且那一拍可派面>0」＝"一轮只切一把"从允许改成红；把数=0 那一支的内容与位置一格不动（零起刀比未满更重）。
   红语点名第几轮／remaining／把数／可派面／现读 HEAD。
   可派面走 fillZeroFaces 里那一枚现取（＝A4 同一枚 core.waitingForWriter），本枝不开第二本账；取不到＝null ⇒ NA 走只警，不许猜成 0 也不许猜成正数。
   不接队列全局桩。阈值只许 15。 */
const FILL_REMAIN_MIN = 15;
const FILL_KNIFE_CAP = 3;
const FILL_REMAIN_RE = /remaining=([0-9]+)min/;
const FILL_KNIFE_NOTE_RE = /起第([0-9]+)把/;
const FILL_KNIFE_HANDOVER_RE = /把数[=:：]([0-9]+)/;
const FILL_ROUND_RE = /托管\s*([0-9]+)\s*轮/;
/* 「零起刀原因」那一格只认这个字面形：行首允许列表符，冒号两种，正文不许空。 */
const FILL_ZERO_REASON_RE = /^[ \t>*-]*零起刀原因[：:][ \t]*(\S[^\r\n]*)/m;
/* 假豁免三枚逐字：补签／验收／派生重刷都不算本轮起过刀（151 轮就是这么过去的）。 */
const FILL_ZERO_FAKE_RE = /补签|验收|派生重刷/;
const FILL_STOP_REL = 'docs/wip/_托管停.txt';
function latestRoundText(md) {
  const lines = String(md || '').split(/\r?\n/);
  let start = -1;
  let i;
  for (i = 0; i < lines.length; i += 1) {
    if (/^## 本轮产出/.test(lines[i])) { start = i; break; }
  }
  if (start < 0) return '';
  let end = lines.length;
  let j;
  for (j = start + 1; j < lines.length; j += 1) {
    if (/^## /.test(lines[j])) { end = j; break; }
  }
  return lines.slice(start, end).join('\n');
}
/* 同一面内取同一对：这一面缺任一个字面就返回 null，整对换到另一面去取（绝不各取首个命中）。 */
function fillPairOf(src, knifeRe) {
  const rm = FILL_REMAIN_RE.exec(src);
  const kn = knifeRe.exec(src);
  if (!rm || !kn) return null;
  const rd = FILL_ROUND_RE.exec(src);
  return {
    remaining: Number(rm[1]),
    knives: Number(kn[1]),
    round: rd ? rd[1] : 'NA(轮次)',
    face: knifeRe === FILL_KNIFE_NOTE_RE ? 'note' : '交接最近一段'
  };
}
function fillMissingText(note, roundText) {
  const miss = [];
  if (!FILL_REMAIN_RE.test(note)) miss.push('note缺remaining=数字min');
  if (!FILL_KNIFE_NOTE_RE.test(note)) miss.push('note缺起第数字把');
  if (!FILL_REMAIN_RE.test(roundText)) miss.push('交接最近一段缺remaining=数字min');
  if (!FILL_KNIFE_HANDOVER_RE.test(roundText)) miss.push('交接最近一段缺把数后接数字');
  return 'NA(' + miss.join('／') + ')';
}
/** 把数=0 那一支的三态（题面 §二）。zero＝外部三面读数，只从形参进，判据本体不碰盘。 */
function fillZeroVerdict(pair, t, zero) {
  const z = zero || {};
  const out = { remaining: pair.remaining, knives: pair.knives, round: pair.round, face: pair.face };
  if (pair.remaining < FILL_REMAIN_MIN) {
    out.kind = 'ok';
    out.exempt = '预算不够老实收（remaining=' + pair.remaining + 'min＜' + FILL_REMAIN_MIN + 'min）';
    return out;
  }
  if (z.stopFile === true) {
    out.kind = 'ok';
    out.exempt = '停文件在盘（' + FILL_STOP_REL + '）';
    return out;
  }
  if (z.dispatchable === 0) {
    out.kind = 'ok';
    out.exempt = '队列可切面为空（waiting-writer 且 writer=pending＝0 条）';
    return out;
  }
  const rm = FILL_ZERO_REASON_RE.exec(String(t || ''));
  if (rm && !FILL_ZERO_FAKE_RE.test(rm[1])) {
    out.kind = 'ok';
    out.exempt = '本轮已写零起刀原因格（逐字：' + rm[1].replace(/\s+/g, ' ').slice(0, 48) + '）';
    return out;
  }
  out.kind = 'redZero';
  out.fake = rm ? rm[1].replace(/\s+/g, ' ').slice(0, 48) : '';
  out.lockOpenAt = String(z.lockOpenAt || 'NA(开锁时刻)');
  out.currentItem = String(z.currentItem || 'NA(当前项)');
  out.itemStatus = String(z.itemStatus || 'NA(条目状态)');
  out.dispatchable = typeof z.dispatchable === 'number' ? z.dispatchable : 'NA(可切面)';
  return out;
}
/** 「本轮零起刀」那句红语的唯一出处：auditRoundFill 与套件夹具都走这一枚，两处各写一份必漂。 */
function fillZeroRedText(r) {
  return '本轮零起刀：开锁 ' + r.lockOpenAt + '／remaining=' + r.remaining
    + 'min／当前项 ' + r.currentItem + '／该条目状态 ' + r.itemStatus;
}
/** 锁正文那行是本地钟，就按同一形给，别倒成 UTC 让读的人换算。 */
function fillLocalClock(ms) {
  const d = new Date(ms);
  const p = function (x) { return x < 10 ? '0' + x : String(x); };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
    + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}
/** 三面读数一律现取：可切面走 A4 同一枚 waitingForWriter、锁面走 A2 同一枚 readLockTime，不另造第二把尺。 */
function fillZeroFaces() {
  const q = readJson(path.join(WIP, '_队列.json'));
  const items = q && q.items ? q.items : [];
  const byDone = function (d) { return items.some(function (x) { return x.id === d && x.status === 'done'; }); };
  const waitNow = q ? core.waitingForWriter(ROOT, q, byDone) : null;
  const lockAbs = path.join(WIP, '_托管.lock');
  const openMs = readLockTime(lockAbs, '本轮开锁时间');
  const cur = /^\s*当前项\s*[:：]\s*([A-Za-z][\w.-]{2,})/.exec(readText(lockAbs));
  const curId = cur ? cur[1] : '';
  const curIt = curId ? items.filter(function (x) { return x.id === curId; })[0] : null;
  return {
    stopFile: fs.existsSync(path.join(WIP, '_托管停.txt')),
    dispatchable: waitNow ? waitNow.length : null,
    lockOpenAt: openMs === null ? 'NA(无锁或锁缺本轮开锁时间行)' : fillLocalClock(openMs),
    currentItem: curId || 'NA(无锁或当前项取不出条目 id)',
    itemStatus: curIt ? String(curIt.status) : (curId ? '队列无此条' : 'NA(无锁)')
  };
}
function fillHead8() {
  return String(git(['rev-parse', 'HEAD']) || '').slice(0, 8) || 'NA(head)';
}
function roundFillJudge(note, roundText, zero) {
  const n = String(note || '');
  const t = String(roundText || '');
  const pair = fillPairOf(n, FILL_KNIFE_NOTE_RE) || fillPairOf(t, FILL_KNIFE_HANDOVER_RE);
  if (!pair) return { kind: 'warn', missing: fillMissingText(n, t) };
  const z = zero || {};
  /* 可派面只从 zero.dispatchable 进（ROUND-CAP-3-KNIVES 返修 1 裁的形②）：取数口仍是 fillZeroFaces 那一枚，
     判语自己不碰盘，调用点 roundFillJudge(note, roundText, fillZeroFaces()) 一字不改＝不留第二本账。 */
  const disp = (z.dispatchable === null || z.dispatchable === undefined || !Number.isFinite(Number(z.dispatchable)))
    ? null : Number(z.dispatchable);
  /* 把数=0 必须被判定，不许折成「读数缺失」那一支（题面 §三 反锁①） */
  if (pair.knives === 0) return fillZeroVerdict(pair, t, zero);
  if (disp === null) return { kind: 'warn', missing: 'NA(可派面取不到＝不许猜成 0 也不许猜成正数)' };
  if (pair.remaining >= FILL_REMAIN_MIN && pair.knives < FILL_KNIFE_CAP && disp > 0) {
    return { kind: 'red', remaining: pair.remaining, knives: pair.knives, round: pair.round, face: pair.face, dispatchable: disp };
  }
  return { kind: 'ok', remaining: pair.remaining, knives: pair.knives, round: pair.round, face: pair.face, dispatchable: disp };
}
function auditRoundFill() {
  const hb = readJson(path.join(WIP, '_判活-managed.json'));
  const note = hb && hb.note ? String(hb.note) : '';
  const roundText = latestRoundText(readText(path.join(WIP, '_托管交接.md')));
  const r = roundFillJudge(note, roundText, fillZeroFaces());
  if (r.kind === 'redZero') {
    red('A19 一轮吃满', fillZeroRedText(r) + '（把数=0 且 remaining≥' + FILL_REMAIN_MIN
      + 'min、停文件不在盘、可切面=' + r.dispatchable + ' 条、本轮段没写零起刀原因格 ⇒ 比把数=1 那一支更重＝整轮零刀；第 '
      + r.round + ' 轮，取数面＝' + r.face + '）；现读 HEAD ' + fillHead8()
      + (r.fake ? '；那一格有写但正文属假豁免（补签／验收／派生重刷）＝逐字：' + r.fake : ''));
    return;
  }
  if (r.kind === 'red') {
    red('A19 一轮吃满', '第 ' + r.round + ' 轮（取数面＝' + r.face + '）remaining=' + r.remaining
      + 'min 不少于 ' + FILL_REMAIN_MIN + ' 且 把数=' + r.knives + ' 未满 knifeCap=' + FILL_KNIFE_CAP
      + ' 且可派面=' + r.dispatchable + '＞0（一轮切满 3 把再收尾）；现读 HEAD ' + fillHead8());
    return;
  }
  if (r.kind === 'warn') {
    warn('A19 一轮吃满', '最近一轮取数不成对 ' + r.missing + '（只警不红，不许静默绿）');
    return;
  }
  ok('A19 一轮吃满', '第 ' + r.round + ' 轮（取数面＝' + r.face + '）remaining=' + r.remaining + 'min 把数=' + r.knives
    + (typeof r.dispatchable === 'number' ? '／knifeCap=' + FILL_KNIFE_CAP + ' 可派面=' + r.dispatchable : '')
    + (r.exempt ? '（豁免成立＝' + r.exempt + '）' : ''));
}

/* A20 零起刀（ROUND-IDLE-PICK）。排在 A19 之后。
   把数只读 roundFillJudge 那一对，不另开 git log 计数；那一枚现在是三态（含 fillZeroVerdict 的豁免），
   A20 跟着同一个豁免走，不在 A19 已豁免的那一轮上另开一家红。
   不改 FILL_REMAIN_MIN、不改 60 分钟软线、不改 NEW_KNIFE_MIN。 */
const IDLE_ELAPSED_MIN = 15;
const IDLE_BARE_MIN = 8;
const IDLE_BARE = ['待取件', '接班复核', '无（待认领）'];
function lockCurrentItem(txt) {
  const m = /^[ \t>]*当前项[ \t]*[:：][ \t]*(.*)$/m.exec(String(txt || ''));
  if (!m) return '';
  return String(m[1]).trim();
}
function roundIdleJudge(pair, elapsedMin, ctx) {
  const c = ctx || {};
  const p = pair || { kind: 'warn', missing: 'NA(无对)', knives: null, round: 'NA(轮次)', face: 'NA(面)' };
  const elapsed = Number(elapsedMin);
  if (p.kind === 'warn') {
    return { kind: 'warn', knives: null, text: '最近一轮取数不成对 ' + (p.missing || '') + '（只警不红，与 A19 同色）' };
  }
  if (p.exempt) {
    return { kind: 'ok', knives: p.knives, text: '第 ' + p.round + ' 轮把数=' + p.knives + ' elapsed=' + elapsed.toFixed(1)
      + '（豁免成立＝' + p.exempt + '，与 A19 同一对、同一个豁免）' };
  }
  if (!(elapsed >= IDLE_ELAPSED_MIN) || p.knives !== 0) {
    return { kind: 'ok', knives: p.knives, text: '第 ' + p.round + ' 轮把数=' + p.knives + ' elapsed=' + elapsed.toFixed(1) + '（取数面＝' + p.face + '，与 A19 同一对）' };
  }
  const openText = c.openText || 'NA(开锁时刻)';
  const cur = c.cur != null ? c.cur : lockCurrentItem(c.txt);
  const st = c.status || 'NA(状态)';
  const last = c.lastKnife || 'NA(本轮0把)';
  return {
    kind: 'red',
    knives: 0,
    text: '第 ' + p.round + ' 轮零起刀：开锁 ' + openText + '／elapsed=' + elapsed.toFixed(1)
      + '／当前项 ' + cur + '／该条目状态 ' + st + '／最近一笔刀笔 ' + last
  };
}
function roundIdleBare(txt, elapsedMin, ids) {
  if (!(Number(elapsedMin) > IDLE_BARE_MIN)) return '';
  const cur = lockCurrentItem(txt);
  const placeholder = cur === '' || IDLE_BARE.indexOf(cur) >= 0;
  const unknown = Array.isArray(ids) && ids.indexOf(cur) < 0 && !placeholder;
  if (!placeholder && !unknown) return '';
  return '当前项 ' + (cur || '(空)') + ' 不是在切的条目 id，elapsed=' + Number(elapsedMin).toFixed(1) + ' > ' + IDLE_BARE_MIN;
}
function roundIdleInputs(nowMs) {
  const lockAbs = path.join(WIP, '_托管.lock');
  const txt = readText(lockAbs);
  const openMs = readLockTime(lockAbs, '本轮开锁时间');
  const hb = readJson(path.join(WIP, '_判活-managed.json'));
  const note = hb && hb.note ? String(hb.note) : '';
  const roundText = latestRoundText(readText(path.join(WIP, '_托管交接.md')));
  const pair = roundFillJudge(note, roundText, fillZeroFaces());
  const q = readJson(path.join(WIP, '_队列.json'));
  const ids = q && q.items ? q.items.map(function (i) { return i && i.id; }).filter(Boolean) : null;
  const cur = lockCurrentItem(txt);
  const it = q && q.items ? q.items.filter(function (i) { return i && i.id === cur; })[0] : null;
  const openLine = (String(txt || '').split(/\r?\n/).filter(function (l) { return /^\s*本轮开锁时间\s*[:：]/.test(l); })[0] || '');
  const openText = openLine.replace(/^\s*本轮开锁时间\s*[:：]\s*/, '').trim() || 'NA(开锁时刻)';
  return { txt: txt, openMs: openMs, pair: pair, ids: ids, cur: cur, status: it && it.status ? it.status : 'NA(状态)', openText: openText, nowMs: nowMs };
}
function auditRoundIdle() {
  const lockAbs = path.join(WIP, '_托管.lock');
  if (!fs.existsSync(lockAbs)) { ok('A20 零起刀', '无锁'); return; }
  const inp = roundIdleInputs(Date.now());
  if (inp.openMs === null) {
    red('A20 零起刀', '锁缺「本轮开锁时间」行，不许回落 mtime');
    return;
  }
  const elapsed = (Date.now() - inp.openMs) / 60000;
  const r = roundIdleJudge(inp.pair, elapsed, inp);
  if (r.kind === 'red') red('A20 零起刀', r.text);
  else if (r.kind === 'warn') warn('A20 零起刀', r.text);
  else ok('A20 零起刀', r.text);
}

function main() {
  auditMode();
  auditHeartbeats();
  auditLock();
  auditStamps();
  auditQueue();
  auditMounts();
  auditCommits();
  auditChecklist();
  auditQueueNext();
  auditDebt();
  auditRunway();
  auditEscalate();
  auditDecisionStall();
  auditRoundFill();
  auditCleanRuns();
  auditEffectReadings();
  auditKnifeCount();
  auditRoundIdle();
  out.push('[体检] 模式 ' + runMode().mode + ' 红 ' + reds + ' ／警 ' + warns
    + (skips ? ' ／跳 ' + skips : '') + '；cron 熔断状态只有主窗会话能读（本命令不猜）');
  out.forEach(function (l) { console.log(l); });
  process.exit(reds ? 2 : 0);
}

if (require.main === module) main();
/* 纯函数一并交出：自测面要拿夹具跑判定（只读源码字面不算测过），git/mtime 两支都要能被同一份口径核到。 */
module.exports = {
  name: 'tenonrail-workflow-audit',
  main: main,
  MARK_SLACK_MIN: MARK_SLACK_MIN,
  headStamp: headStamp,
  markInstant: markInstant,
  firstAddMs: firstAddMs,
  firstAddMap: firstAddMap,
  pickStampBase: pickStampBase,
  stampBase: stampBase,
  plainBase: plainBase,
  stampVerdict: stampVerdict,
  dayStart: dayStart,
  fmtStamp: fmtStamp,
  escalateFiles: escalateFiles, escalateHits: escalateHits, escalateSig: escalateSig,
  escalateRows: escalateRows, checkEscalate: checkEscalate, describeEscalate: describeEscalate,
  escalateHitList: escalateHitList, autoBlockRanges: autoBlockRanges, inAutoBlock: inAutoBlock,
  quoteSpans: quoteSpans, normDesc: normDesc, escalateTitlePool: escalateTitlePool, descExempt: descExempt,
  HANDOVER_AUTO_START: HANDOVER_AUTO_START, HANDOVER_AUTO_END: HANDOVER_AUTO_END,
  DESC_MIN_INNER: DESC_MIN_INNER,
  ESCALATE_WORDS: ESCALATE_WORDS, ESCALATE_KEYS: ESCALATE_KEYS, ESCALATE_NEG: ESCALATE_NEG,
  ESCALATE_RULING: ESCALATE_RULING, ESCALATE_PATTERNS: ESCALATE_PATTERNS,
  ESCALATE_STOCK: ESCALATE_STOCK,
  STALL_MIN: STALL_MIN,
  STALL_DEPTH_MIN: STALL_DEPTH_MIN,
  stallVerdict: stallVerdict,
  stallFaces: stallFaces,
  stallHand: stallHand,
  decisionStall: decisionStall,
  A21_MAX_RUNS: A21_MAX_RUNS, A21_MAX_RUNS_PRECHECK: A21_MAX_RUNS_PRECHECK,
  A21_CLEAN_REL: A21_CLEAN_REL, A21_TMP_PREFIX: A21_TMP_PREFIX, A21_PRECHECK_RE: A21_PRECHECK_RE,
  a21LockOpenMs: a21LockOpenMs, a21GitRows: a21GitRows, a21TmpRows: a21TmpRows,
  cleanRunsJudge: cleanRunsJudge, auditCleanRuns: auditCleanRuns,
  effectReadoutLine: effectReadoutLine, auditEffectReadings: auditEffectReadings,
  knifeCountLine: knifeCountLine, auditKnifeCount: auditKnifeCount,
  FILL_REMAIN_MIN: FILL_REMAIN_MIN,
  FILL_KNIFE_CAP: FILL_KNIFE_CAP,
  FILL_KNIFE_HANDOVER_RE: FILL_KNIFE_HANDOVER_RE,
  latestRoundText: latestRoundText,
  roundFillJudge: roundFillJudge,
  roundIdleJudge: roundIdleJudge,
  roundIdleBare: roundIdleBare,
  roundIdleInputs: roundIdleInputs,
  IDLE_ELAPSED_MIN: IDLE_ELAPSED_MIN,
  IDLE_BARE_MIN: IDLE_BARE_MIN,
  fillZeroVerdict: fillZeroVerdict,
  fillZeroRedText: fillZeroRedText,
  FILL_ZERO_REASON_RE: FILL_ZERO_REASON_RE,
  FILL_ZERO_FAKE_RE: FILL_ZERO_FAKE_RE,
  FILL_STOP_REL: FILL_STOP_REL,
  runwayMinutes: runwayMinutes, runwayParts: runwayParts,
  runMode: runMode, skipWhy: skipWhy, MODE_SKIP: MODE_SKIP,
  RUN_MODE_REL: RUN_MODE_REL, RUN_MODE_KEYS: RUN_MODE_KEYS, RUN_MODE_DEFAULT: RUN_MODE_DEFAULT,
  MODE_STALE_DAYS: MODE_STALE_DAYS
};
