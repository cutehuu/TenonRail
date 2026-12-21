#!/usr/bin/env node
'use strict';
/**
 * 流程看门狗（磨刀三件之二）：
 *   1) 三表对账——尺子/优秀/完美三张表逐行「百分比＝k/n」、均值与行数是否自洽，漂移即红；
 *   2) 陈旧托管锁——锁 mtime>60 分钟且交接未更新判死（orphan=交接已更新但锁没删）；
 *   3) 交接单摘要——轮次、最近一轮、下轮开工点；连续两轮首项相同报「疑似阻塞」；
 *   4) 锁外并发写——托管锁写入之后仍有产品件被改动＝同树他人并行写，报红（单写者机器化）。
 *
 *   node scripts/tenonrail-process-watchdog.cjs            # 报告（等价 --check）
 *   node scripts/tenonrail-process-watchdog.cjs --check    # 不一致退出 1
 *   node scripts/tenonrail-process-watchdog.cjs --digest   # 只打交接摘要（不判锁）
 *   node scripts/tenonrail-process-watchdog.cjs --json     # 机器可读
 *
 * 只读：不写任何文件（git status 只读）。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SCHEDULE = path.join('docs', '参考', '鲁班锁-架构成熟度评估与后续排期-2026-10-27.md');
const HANDOVER = path.join('docs', 'wip', '_托管交接.md');
const LOCK = path.join('docs', 'wip', '_托管.lock');
const SECURITY_SCAN = path.join('scripts', 'tenonrail-security-scan.cjs');
const DEP_SCAN = path.join('scripts', 'tenonrail-dep-scan.cjs');
const batchPipeline = require('./tenonrail-batch-pipeline.cjs');
const LOCK_LIMIT_MIN = 60;
/* 判活真源：三件心跳（docs/wip/_判活-<name>.json，scripts/tenonrail-heartbeat.cjs 写）。
   阈值与 scripts/tenonrail-workflow-audit.cjs 的 A1 一致，改这里必须同步那边。
   派单窗（IDLE-BEAT-THROTTLE ②）＝15 分钟一拍 ⇒ 阈值 40（两拍＋余量）；拍长、两枚阈值、_托管提示词 ⑦ 那句必须同源，
   锁在 regression/local/process-watchdog.cjs 的「阈值同源」那几枚上——只改一处＝下一拍就把派单窗判成停摆。
   ★写窗心跳（docs/wip/_判活-writer-<会话 id>.json）不在本表：它按窗动态，判据只 scripts/lib/tenonrail-dispatch-core.cjs 的 writerBeatState 一处。 */
const HEARTBEATS = [
  { name: 'managed', rel: path.join('docs', 'wip', '_判活-managed.json'), limitMin: 70 },
  { name: 'dispatch', rel: path.join('docs', 'wip', '_判活-dispatch.json'), limitMin: 40 },
  { name: 'sync', rel: path.join('docs', 'wip', '_判活-sync.json'), limitMin: 70 }
];
const HEARTBEAT_LOCK_SKEW_MIN = 2;
const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };

const TABLE_HEADS = [
  { id: '尺子', head: '## 一 尺子与现状' },
  { id: '优秀', head: '### 优秀层现状（工程能力）' },
  { id: '完美', head: '### 完美层现状（成熟架构七件）' }
];

function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function sectionOf(md, head) {
  const start = md.indexOf(head);
  if (start < 0) return null;
  const rest = md.slice(start + head.length);
  /* 二级表节（尺子）内允许 ### 小标题；三级表节（优秀/完美）仍按 2–3 级切 */
  const re = /^### /.test(head) ? /^#{2,3} /m : /^## /m;
  const m = re.exec(rest);
  return md.slice(start + head.length, m ? start + head.length + m.index : md.length);
}

function parseRow(line) {
  const cells = line.split('|').map(function (s) { return s.trim(); });
  const body = cells.slice(1, cells.length - 1);
  if (body.length < 2) return null;
  const label = body[0];
  const last = body[body.length - 1];
  const pm = /\*\*(\d+)%\*\*/.exec(last);
  const fm = /[（(](\d+)\s*[\/／]\s*(\d+)[）)]/.exec(last);
  if (!pm || !fm) return null;
  return {
    label: label,
    percent: parseInt(pm[1], 10),
    hit: parseInt(fm[1], 10),
    total: parseInt(fm[2], 10)
  };
}

function parseTable(section) {
  const rows = [];
  let headerSeen = false;
  let avg = null;
  const lines = section.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^#{2,3} /.test(line)) {
      if (headerSeen) break;
      continue;
    }
    if (line.indexOf('|') === 0) {
      if (/^\|[\s\-:|]+\|$/.test(line)) { headerSeen = true; continue; }
      if (!headerSeen) continue;
      const row = parseRow(line);
      if (row) rows.push(row);
      continue;
    }
    if (headerSeen && !avg) {
      const m = /([一二三四五六七八九十]+)条简单平均 \*\*(\d+)%\*\*/.exec(line);
      if (m) avg = { stated: parseInt(m[2], 10), declaredRows: CN_NUM[m[1]] || null };
    }
  }
  return { rows: rows, avg: avg };
}

function parseThreeTables(md) {
  const out = [];
  TABLE_HEADS.forEach(function (t) {
    const sec = sectionOf(md, t.head);
    if (sec == null) { out.push({ id: t.id, missing: true, rows: [], avg: null }); return; }
    const parsed = parseTable(sec);
    parsed.id = t.id;
    parsed.missing = false;
    out.push(parsed);
  });
  return out;
}

function checkTables(tables) {
  const errors = [];
  const warnings = [];
  tables.forEach(function (t) {
    if (t.missing) { errors.push(t.id + '：表节找不到'); return; }
    if (!t.rows.length) { errors.push(t.id + '：表体一行都没解析到'); return; }
    t.rows.forEach(function (r) {
      const expect = Math.round(100 * r.hit / r.total);
      if (expect !== r.percent) {
        errors.push(t.id + '/' + r.label + '：写 ' + r.percent + '% 但 ' + r.hit + '/' + r.total + '＝' + expect + '%');
      }
    });
    const mean = Math.round(t.rows.reduce(function (s, r) { return s + r.percent; }, 0) / t.rows.length);
    if (!t.avg) {
      errors.push(t.id + '：缺「N 条简单平均」行');
    } else {
      if (t.avg.declaredRows && t.avg.declaredRows !== t.rows.length) {
        errors.push(t.id + '：平均行写 ' + t.avg.declaredRows + ' 条，表体 ' + t.rows.length + ' 行');
      }
      if (t.avg.stated !== mean) {
        errors.push(t.id + '：写均值 ' + t.avg.stated + '%，表体逐行算 ' + mean + '%');
      }
    }
    if (t.avg && !t.avg.declaredRows) warnings.push(t.id + '：平均行条数用中文数字以外的写法，未核行数');
  });
  return { errors: errors, warnings: warnings };
}

function judgeLock(lockMtimeMs, handoverMtimeMs, nowMs, limitMin) {
  const limit = limitMin || LOCK_LIMIT_MIN;
  if (lockMtimeMs == null) return { status: 'none', ageMin: null };
  const ageMin = Math.round(((nowMs - lockMtimeMs) / 60000) * 10) / 10;
  if (ageMin <= limit) return { status: 'alive', ageMin: ageMin };
  if (handoverMtimeMs != null && handoverMtimeMs > lockMtimeMs) return { status: 'orphan', ageMin: ageMin };
  return { status: 'stale', ageMin: ageMin };
}

const NON_PRODUCT_PREFIXES = [
  'docs/', '.qoder/', 'node_modules/', 'tmp-webtest/', 'dist/', 'uploads/',
  'download/', 'legacy-notes/', 'vendor/', 'example.invalid_', 'storage.example.invalid_'
];

function isProductPath(p) {
  const norm = String(p).replace(/\\/g, '/');
  return NON_PRODUCT_PREFIXES.every(function (pre) { return norm.indexOf(pre) !== 0; });
}

/* 锁后写入＝并发红；锁前既存的未提交产品改动＝黄（在途刀/遗留，提交时只挑本刀文件） */
function classifyConcurrentWrites(entries, lockMtimeMs) {
  const during = [];
  const before = [];
  if (lockMtimeMs == null) return { during: during, before: before };
  (entries || []).forEach(function (e) {
    if (!isProductPath(e.path)) return;
    if (e.mtimeMs == null || e.mtimeMs > lockMtimeMs) during.push(e.path);
    else before.push(e.path);
  });
  return { during: during, before: before };
}

function listDirtyPaths(root) {
  const raw = execFileSync('git', ['status', '--porcelain=v1', '-z'], { cwd: root, encoding: 'utf8' });
  const parts = raw.split('\0');
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i];
    if (!s) continue;
    const xy = s.slice(0, 2);
    out.push(s.slice(3));
    if (xy.indexOf('R') >= 0 || xy.indexOf('C') >= 0) i++;
  }
  return out;
}

function readConcurrentWrites(root, lockMtimeMs) {
  const entries = listDirtyPaths(root).map(function (p) {
    let mtimeMs = null;
    try { mtimeMs = fs.statSync(path.join(root, p)).mtimeMs; } catch (e) { mtimeMs = Date.now(); }
    return { path: p, mtimeMs: mtimeMs };
  });
  return classifyConcurrentWrites(entries, lockMtimeMs);
}

/* 安全基线周期判据：--json 报告按 exit 语义分三态——0=绿、1=基线外新增汇点必红、2/解析失败=读失败必红（不许静默判绿） */
function classifySecurityScan(exitCode, stdout) {
  let report;
  try {
    report = JSON.parse(String(stdout || ''));
  } catch (e) {
    return { status: 'error', reason: '报告不可解析：' + (e && e.message), added: [] };
  }
  if (!report || !report.xss || !Array.isArray(report.xss.added)) {
    return { status: 'error', reason: '报告缺 xss.added 字段', added: [] };
  }
  const out = {
    status: 'ok',
    added: report.xss.added || [],
    hits: report.xss.hits,
    files: report.xss.files,
    csrf: report.csrf || null,
    csrfDrift: report.csrfDrift || null
  };
  if (out.added.length > 0) { out.status = 'added'; return out; }
  if (exitCode === 1) { out.status = 'added'; out.reason = '退出 1 但 added 为空（口径矛盾）'; return out; }
  if (exitCode !== 0) { out.status = 'error'; out.reason = '扫描退出 ' + exitCode; return out; }
  return out;
}

function readSecurityScan(root) {
  let exitCode = 0;
  let stdout = '';
  try {
    stdout = execFileSync(process.execPath, [path.join(root, SECURITY_SCAN), '--json'], { cwd: root, encoding: 'utf8' });
  } catch (e) {
    exitCode = (e && typeof e.status === 'number') ? e.status : 2;
    stdout = (e && e.stdout) ? String(e.stdout) : '';
  }
  return classifySecurityScan(exitCode, stdout);
}

/* 依赖清单周期判据：drift 非空必红；退出 1 但 drift 空＝口径矛盾也红；2/不可解析＝读失败必红 */
function classifyDepScan(exitCode, stdout) {
  let report;
  try {
    report = JSON.parse(String(stdout || ''));
  } catch (e) {
    return { status: 'error', reason: '报告不可解析：' + (e && e.message), drift: [] };
  }
  if (!report || !Array.isArray(report.drift) || typeof report.files !== 'number') {
    return { status: 'error', reason: '报告缺 drift/files 字段', drift: [] };
  }
  const out = { status: 'ok', drift: report.drift, files: report.files };
  if (out.drift.length > 0) { out.status = 'drift'; return out; }
  if (exitCode === 1) { out.status = 'drift'; out.reason = '退出 1 但 drift 为空（口径矛盾）'; return out; }
  if (exitCode !== 0) { out.status = 'error'; out.reason = '扫描退出 ' + exitCode; return out; }
  return out;
}

function readDepScan(root) {
  let exitCode = 0;
  let stdout = '';
  try {
    stdout = execFileSync(process.execPath, [path.join(root, DEP_SCAN), '--json'], { cwd: root, encoding: 'utf8' });
  } catch (e) {
    exitCode = (e && typeof e.status === 'number') ? e.status : 2;
    stdout = (e && e.stdout) ? String(e.stdout) : '';
  }
  return classifyDepScan(exitCode, stdout);
}

function parseHandover(md) {
  const rounds = [];
  const lines = md.split(/\r?\n/);
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = /^## (.+?)（(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})[–\-~](\d{1,2}):(\d{2})/.exec(line);
    if (h) {
      if (cur) rounds.push(cur);
      cur = {
        title: h[1],
        date: h[2],
        start: h[2] + ' ' + h[3].padStart(2, '0') + ':' + h[4],
        end: h[2] + ' ' + h[5].padStart(2, '0') + ':' + h[6],
        body: ''
      };
      continue;
    }
    if (cur) cur.body += line + '\n';
  }
  if (cur) rounds.push(cur);
  const HEAD_ANCHOR = /^(?:[-*]\s+|#{2,3}\s+)?\*{0,2}下轮[『「]?开工点[』」]?\*{0,2}(?:[（(][^）)\n]{0,160}[）)])?\*{0,2}[：:]?\s*$/;
  rounds.forEach(function (r) {
    const lines = String(r.body || '').split(/\r?\n/);
    const heads = [];
    for (let i = 0; i < lines.length; i++) { if (HEAD_ANCHOR.test(lines[i])) heads.push(i); }
    r.nextPoints = [];
    for (let k = 0; k < heads.length && !r.nextPoints.length; k++) {
      let inFence = false;
      for (let i = heads[k] + 1; i < lines.length; i++) {
        // \u0060{3}＝三个反引号；源码里写全字面会截断方案文档里的 diff 围栏（tenonrail-plan-diff-check 的非贪婪围栏）
        if (/^\u0060{3}/.test(lines[i])) { inFence = !inFence; continue; }
        if (inFence) continue;
        const m = /^\s*\d+\.\s+(.+)$/.exec(lines[i]);
        if (m) { r.nextPoints.push(m[1].trim()); continue; }
        if (/^#{2,3} /.test(lines[i]) || /^\*\*[^*]/.test(lines[i])) break;
      }
    }
  });
  rounds.sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  const latest = rounds[rounds.length - 1] || null;
  const prev = rounds[rounds.length - 2] || null;
  let repeated = null;
  if (latest && prev && latest.nextPoints[0] && prev.nextPoints[0]) {
    const norm = function (s) { return s.replace(/[*`]/g, '').replace(/\s+/g, '').slice(0, 24); };
    if (norm(latest.nextPoints[0]) === norm(prev.nextPoints[0])) repeated = latest.nextPoints[0];
  }
  return { rounds: rounds, latest: latest, prev: prev, repeatedFirstPoint: repeated };
}

function parseLocalMinute(ts) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(ts || ''));
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0).getTime();
}

/* 时间幻觉闸：交接标题写的起止时刻必须与交接落盘/当前时间对得上（§4.2-174 的机器侧）。 */
function checkRoundTime(handover, handoverMtimeMs, nowMs, clockMin) {
  const errors = [];
  const warnings = [];
  const latest = handover && handover.latest;
  if (!latest || !latest.start || !latest.end) return { errors: errors, warnings: warnings };
  const start = parseLocalMinute(latest.start);
  let end = parseLocalMinute(latest.end);
  if (start == null || end == null) {
    errors.push('交接标题时间解析失败：' + latest.start + '–' + latest.end);
    return { errors: errors, warnings: warnings };
  }
  if (end < start) end += 24 * 3600 * 1000;
  const now = nowMs == null ? Date.now() : nowMs;
  const hhmm = function (ms) { return new Date(ms).toTimeString().slice(0, 5); };
  const claimed = Math.round((end - start) / 60000);
  const actual = Math.round((handoverMtimeMs - start) / 60000);
  if (end > now + 2 * 60000) {
    errors.push('最近一轮结束时刻在未来：写 ' + latest.end + '，现在 ' + hhmm(now));
  }
  if (end > handoverMtimeMs + 2 * 60000) {
    errors.push('最近一轮结束时刻晚于交接落盘：写 ' + latest.end + '，落盘 ' + hhmm(handoverMtimeMs));
  }
  if (claimed > actual + 2) {
    errors.push('最近一轮声称 ' + claimed + ' 分钟，交接落盘时实际只 ' + Math.max(0, actual) + ' 分钟');
  }
  if (claimed <= 0) errors.push('最近一轮时长 ≤ 0：' + latest.start + '–' + latest.end);
  if (!latest.body || latest.body.indexOf('elapsed=') < 0) {
    errors.push('最近一轮未写 elapsed= 实算读数');
  } else {
    const em = /elapsed=(\d+)/.exec(latest.body);
    const claimedN = em ? Number(em[1]) : null;
    let actualMin = clockMin;
    if (actualMin == null) {
      const clock = require('./tenonrail-round-clock.cjs');
      const start = clock.readLockTime(path.join(ROOT, 'docs', 'wip', '_托管.lock'), clock.ROUND_KEY);
      if (start != null) actualMin = Math.floor(((nowMs == null ? Date.now() : nowMs) - start) / 60000);
    }
    if (claimedN == null) {
      errors.push('最近一轮 elapsed= 不是数字');
    } else if (actualMin == null) {
      errors.push('最近一轮 elapsed 对不上锁内实算：开锁时间取不到');
    } else if (Math.abs(claimedN - actualMin) > 2) {
      errors.push('最近一轮 elapsed 声称 ' + claimedN + ' 分钟，实算 ' + actualMin + ' 分钟，差超过 2');
    }
  }
  return { errors: errors, warnings: warnings };
}

function readHeartbeats(root) {
  const out = {};
  HEARTBEATS.forEach(function (h) {
    try { out[h.name] = JSON.parse(fs.readFileSync(path.join(root, h.rel), 'utf8')); } catch (e) { out[h.name] = null; }
  });
  return out;
}

/* 队列里「等人派」与「等人切」的件——停摆时点名用；不读 cron（cron 只有会话能读）。 */
function readQueueWork(root) {
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'wip', '_队列.json'), 'utf8')); } catch (e) { j = null; }
  const items = (j && Array.isArray(j.items)) ? j.items : [];
  const managed = [];
  const dispatch = [];
  items.forEach(function (i) {
    if (!i || !i.id) return;
    const waiting = i.status === 'waiting-writer' || i.status === 'ready';
    if (waiting) managed.push(i.id);
    if (waiting && i.writer === 'pending' && i.dispatch_prompt_file
      && fs.existsSync(path.join(root, i.dispatch_prompt_file))) dispatch.push(i.id);
  });
  return { managed: managed, dispatch: dispatch };
}

/* 判活：三件心跳校龄 + 锁/心跳时序比较。缺件必红；超阈必红，并把「有件可派/待切」叠进同一句。 */
function judgeHeartbeats(beats, lockMtimeMs, work, nowMs) {
  const errors = [];
  const rows = [];
  const at = {};
  HEARTBEATS.forEach(function (h) {
    const b = beats && beats[h.name];
    if (!b || !b.at) {
      errors.push(h.name + ' 心跳缺件：' + h.rel + ' 不在盘或没有 at');
      rows.push({ name: h.name, ageMin: null, status: 'missing' });
      return;
    }
    const t = Date.parse(b.at);
    if (!isFinite(t)) {
      errors.push(h.name + ' 心跳 at 不可解析：' + String(b.at));
      rows.push({ name: h.name, ageMin: null, status: 'bad-at' });
      return;
    }
    at[h.name] = t;
    const ageMin = Math.round(((nowMs - t) / 60000) * 10) / 10;
    if (ageMin > h.limitMin) {
      const ids = (work && work[h.name]) || [];
      const why = ids.length
        ? (h.name === 'dispatch' ? '；派单停摆（有件可派却无心跳）：' : '；托管停摆（有件待切）：') + ids.join('、')
        : '；无待派/待切件（静默）';
      errors.push(h.name + ' 心跳 ' + ageMin + 'min > ' + h.limitMin + 'min' + why);
      rows.push({ name: h.name, ageMin: ageMin, status: 'stale', ids: ids });
      return;
    }
    rows.push({ name: h.name, ageMin: ageMin, status: 'ok' });
  });
  let lock = { status: 'none', ageMin: null };
  if (lockMtimeMs != null) {
    const lockAgeMin = Math.round(((nowMs - lockMtimeMs) / 60000) * 10) / 10;
    if (at.managed == null) {
      lock = { status: 'no-beat', ageMin: lockAgeMin };
      errors.push('锁存在但托管心跳缺件，无法判活（锁龄 ' + lockAgeMin + 'min）');
    } else if (lockMtimeMs - at.managed > HEARTBEAT_LOCK_SKEW_MIN * 60000) {
      lock = { status: 'orphan', ageMin: lockAgeMin };
      errors.push('疑孤儿锁：锁 mtime ' + new Date(lockMtimeMs).toISOString() + ' 比托管心跳 at '
        + new Date(at.managed).toISOString() + ' 新 '
        + (Math.round(((lockMtimeMs - at.managed) / 60000) * 10) / 10) + 'min（轮已死而锁未删，核 git log 后清锁）');
    } else if (lockAgeMin > LOCK_LIMIT_MIN) {
      lock = { status: 'stale', ageMin: lockAgeMin };
      errors.push('锁龄 ' + lockAgeMin + 'min > ' + LOCK_LIMIT_MIN + 'min 上限（到点应只收当前件并删锁）');
    } else {
      lock = { status: 'busy', ageMin: lockAgeMin };
    }
  }
  return { errors: errors, rows: rows, lock: lock };
}

function collect(nowMs) {
  const root = ROOT;
  const md = fs.readFileSync(path.join(root, SCHEDULE), 'utf8');
  const tables = parseThreeTables(md);
  const tableOut = checkTables(tables);

  const handoverPath = path.join(root, HANDOVER);
  const handoverMd = fs.readFileSync(handoverPath, 'utf8');
  const handover = parseHandover(handoverMd);

  const lockPath = path.join(root, LOCK);
  const lockStat = fs.existsSync(lockPath) ? fs.statSync(lockPath) : null;
  const hStat = fs.statSync(handoverPath);
  const lock = judgeLock(lockStat ? lockStat.mtimeMs : null, hStat.mtimeMs, nowMs || Date.now());
  const heartbeats = judgeHeartbeats(readHeartbeats(root), lockStat ? lockStat.mtimeMs : null, readQueueWork(root), nowMs || Date.now());
  const concurrent = lockStat ? readConcurrentWrites(root, lockStat.mtimeMs) : { during: [], before: [] };
  const security = readSecurityScan(root);
  const dep = readDepScan(root);

  return {
    tables: {
      rows: tables.map(function (t) {
        return { id: t.id, missing: t.missing, rows: t.rows.map(function (r) { return r.label + ' ' + r.percent + '%(' + r.hit + '/' + r.total + ')'; }), avg: t.avg };
      }),
      errors: tableOut.errors,
      warnings: tableOut.warnings
    },
    lock: lock,
    heartbeats: heartbeats,
    concurrent: concurrent,
    pipeline: batchPipeline.check(root),
    security: security,
    dep: dep,
    handover: {
      count: handover.rounds.length,
      latest: handover.latest ? { title: handover.latest.title, start: handover.latest.start, end: handover.latest.end, nextPoints: handover.latest.nextPoints } : null,
      repeatedFirstPoint: handover.repeatedFirstPoint,
      roundTime: checkRoundTime(handover, hStat.mtimeMs, nowMs)
    }
  };
}

function summary(out) {
  const lines = [];
  const t = out.tables;
  lines.push('[看门狗] 三表对账：' + (t.errors.length === 0 ? '一致' : t.errors.length + ' 条不一致'));
  t.errors.forEach(function (e) { lines.push('[FAIL] ' + e); });
  t.warnings.forEach(function (w) { lines.push('[WARN] ' + w); });
  const lockText = {
    none: '无托管锁',
    alive: '托管锁在身（' + out.lock.ageMin + ' 分钟，允许）',
    orphan: '陈旧锁：已超 ' + out.lock.ageMin + ' 分钟且交接已更新（收尾漏删）→ 写交接、删锁继续',
    stale: '陈旧锁：已超 ' + out.lock.ageMin + ' 分钟且交接未更新 → 判死，写交接、删锁继续'
  };
  lines.push('[看门狗] ' + lockText[out.lock.status]);
  const hb = out.heartbeats || { rows: [], errors: [], lock: { status: 'none' } };
  lines.push('[看门狗] 判活：' + hb.rows.map(function (r) {
    return r.name + ' ' + (r.ageMin == null ? '缺件' : r.ageMin + 'min');
  }).join('／') + (hb.lock && hb.lock.status === 'busy' ? ' · 锁在忙（' + hb.lock.ageMin + 'min）' : ''));
  hb.errors.forEach(function (e) { lines.push('[FAIL] ' + e); });
  const p = out.pipeline || { status: 'skipped', reason: '未检查', lines: [] };
  lines.push('[看门狗] 批间预写：' + (p.status === 'ok' ? '预排已就位' : p.status === 'skipped' ? '跳过（' + p.reason + '）' : '红'));
  p.lines.filter(function (l) { return /^\[FAIL\]/.test(l); }).forEach(function (l) { lines.push(l); });
  if (out.concurrent.during.length > 0) {
    lines.push('[FAIL] 锁外并发写：' + out.concurrent.during.length + ' 个产品件在托管锁写入后被改动（含本窗自身刚改的件；剔除本窗写过的，其余＝同树他人/他窗在写，勿提交其文件面）：');
    out.concurrent.during.slice(0, 8).forEach(function (p) { lines.push('[FAIL]   ' + p); });
  }
  if (out.concurrent.before.length > 0) {
    lines.push('[WARN] 锁前既存的未提交产品改动 ' + out.concurrent.before.length + ' 件（在途刀或并发窗遗留，提交只挑本刀文件）：' + out.concurrent.before.slice(0, 5).join('、'));
  }
  const h = out.handover;
  const s = out.security;
  if (s.status === 'ok') {
    lines.push('[看门狗] 安全基线：XSS 汇点 ' + s.hits + ' 处 / ' + s.files + ' 件，无基线外新增'
      + (s.csrf ? '（CSRF/权限仅报告：写端点 ' + s.csrf.writeEndpoints + ' / ' + s.csrf.files + ' 件，无守卫标记 ' + s.csrf.unguarded.length + ' 件）' : ''));
    if (s.csrfDrift && s.csrfDrift.hasBaseline
      && ((s.csrfDrift.newUnguarded && s.csrfDrift.newUnguarded.length) || s.csrfDrift.writeEndpointsDelta)) {
      lines.push('[WARN] CSRF 基线漂移（仅报告，不影响退出码）：写端点 ' + (s.csrfDrift.writeEndpointsDelta >= 0 ? '+' : '') + s.csrfDrift.writeEndpointsDelta
        + '，新增无守卫 ' + (s.csrfDrift.newUnguarded || []).length + ' 件');
    }
  } else if (s.status === 'added') {
    lines.push('[FAIL] 安全基线新增 XSS 汇点 ' + s.added.length + ' 键（重写基线须人工确认后手动跑，勿自动放行）：');
    s.added.slice(0, 8).forEach(function (a) { lines.push('[FAIL]   ' + a.key + '：基线 ' + a.before + ' → 现 ' + a.after); });
  } else {
    lines.push('[FAIL] 安全基线扫描失败：' + (s.reason || '未知'));
  }
  const d = out.dep;
  if (d && d.status === 'ok') {
    lines.push('[看门狗] 依赖清单：第三方件 ' + d.files + ' 件，与基线一致（件数/版本/哈希）');
  } else if (d && d.status === 'drift') {
    lines.push('[FAIL] 依赖清单漂移 ' + d.drift.length + ' 处（重写基线须人工复核后手动跑，勿自动放行）：');
    d.drift.slice(0, 8).forEach(function (x) { lines.push('[FAIL]   ' + x.reason + ' ' + x.path); });
  } else {
    lines.push('[FAIL] 依赖清单扫描失败：' + ((d && d.reason) || '未知'));
  }
  lines.push('[看门狗] 交接：' + h.count + ' 轮' + (h.latest ? '，最近「' + h.latest.title + '」' + h.latest.start + '–' + (h.latest.end || '') : ''));
  if (h.roundTime) {
    h.roundTime.errors.forEach(function (e) { lines.push('[FAIL] 时间读数：' + e); });
    h.roundTime.warnings.forEach(function (w) { lines.push('[WARN] 时间读数：' + w); });
  }
  if (h.repeatedFirstPoint) lines.push('[WARN] 疑似阻塞：连续两轮下轮开工点首项相同——' + h.repeatedFirstPoint.slice(0, 60));
  return lines;
}

function digest(out) {
  const h = out.handover;
  const lines = [];
  lines.push('交接摘要：' + h.count + ' 轮');
  if (h.latest) {
    lines.push('最近一轮：' + h.latest.title + '（' + h.latest.start + '–' + h.latest.end + '）');
    h.latest.nextPoints.forEach(function (p, i) { lines.push((i + 1) + '. ' + p); });
  }
  if (h.repeatedFirstPoint) lines.push('疑似阻塞：连续两轮首项相同');
  return lines;
}

function main(argv) {
  const args = argv || process.argv.slice(2);
  const out = collect(Date.now());
  if (args.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
    return 0;
  }
  if (args.indexOf('--digest') >= 0) {
    digest(out).forEach(function (l) { console.log(l); });
    return 0;
  }
  const lines = summary(out);
  lines.forEach(function (l) { console.log(l); });
  const bad = out.tables.errors.length > 0 || (out.heartbeats && out.heartbeats.errors.length > 0) || out.lock.status === 'stale' || out.lock.status === 'orphan' || out.concurrent.during.length > 0 || (out.pipeline && out.pipeline.status === 'fail') || out.security.status !== 'ok' || out.dep.status !== 'ok' || (out.handover.roundTime && out.handover.roundTime.errors.length > 0);
  return bad ? 1 : 0;
}

module.exports = {
  LOCK_LIMIT_MIN: LOCK_LIMIT_MIN,
  HEARTBEATS: HEARTBEATS,
  HEARTBEAT_LOCK_SKEW_MIN: HEARTBEAT_LOCK_SKEW_MIN,
  readHeartbeats: readHeartbeats,
  readQueueWork: readQueueWork,
  judgeHeartbeats: judgeHeartbeats,
  parseThreeTables: parseThreeTables,
  checkTables: checkTables,
  judgeLock: judgeLock,
  isProductPath: isProductPath,
  classifyConcurrentWrites: classifyConcurrentWrites,
  readConcurrentWrites: readConcurrentWrites,
  classifySecurityScan: classifySecurityScan,
  readSecurityScan: readSecurityScan,
  classifyDepScan: classifyDepScan,
  readDepScan: readDepScan,
  parseHandover: parseHandover,
  checkRoundTime: checkRoundTime,
  parseLocalMinute: parseLocalMinute,
  collect: collect,
  summary: summary,
  digest: digest
};

if (require.main === module) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error('[看门狗] 读取失败：' + (e && e.message));
    process.exit(2);
  }
}
