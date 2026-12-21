'use strict';

/**
 * 鲁班锁 · 会话轨迹取数与分段归因的唯一判据面
 * （docs/鲁班锁-写方案耗时复盘自迭代实施方案.md 刀 A）
 *
 * 一份判据三个出口（`scripts/tenonrail-plan-retro.cjs`、`--cut-guard` 的复盘核对、两把预写闸）：
 * 任何一处自己 `split('\n')` 解 `*.jsonl` 就是水平分叉（§4.2-634/635）。
 *
 * 实测口径（2026-10-17 从现网会话件里量出来的三条，改动必撞预写闸夹具）：
 * ① `user`/`assistant` 的 `timestamp` 是 ISO 串，`active-leaf`/`last-prompt` 的是毫秒数字 ⇒ 只认 ISO；
 * ② 工具调用住在 `assistant` 记录的 `message.content[]` 里（`type === 'tool_use'`，含 `name` 与 `input`），
 *    返回正文住在紧随其后的 `user` 记录（`content[].content` 有字符串与 `[{text}]` 两种形态）；
 * ③ 本机 `~/.qoder-cn/projects/<slug>` 与 `~/.qoder/projects/<slug>` 同名并存（国内版优先），
 *    仓库 `D:\example` 的 slug 是 `D--example`（盘符冒号与分隔符都换成 `-`）。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const OWNERS = ['.qoder-cn', '.qoder'];
const ISO_LEN = 20;
/** 单条相邻事件间隔超过这个数就算"人不在键盘前"，不计进活跃时间（墙钟 ≠ 干活时间） */
const ACTIVE_GAP_CAP_MS = 90 * 1000;

/** 段类：写方案/落刀两把复盘共用同一张表，改这里必须同改两份预写闸夹具 */
const SEG_KINDS = [
  'lint', 'check', 'gate', 'preflight', 'audit', 'suite-one', 'suite-full',
  'shell', 'write-doc', 'write-gate', 'commit', 'git-read', 'trace', 'scratch', 'other',
];

function slugOf(root) {
  // 实测：`D:\example` → `D--example`（盘符冒号与两种分隔符各换一个 `-`，不剥前导）
  return String(root || '').replace(/[\\/:]/g, '-');
}

function sessionDir(root) {
  const slug = slugOf(root || process.cwd());
  const tried = [];
  for (let i = 0; i < OWNERS.length; i++) {
    const dir = path.join(os.homedir(), OWNERS[i], 'projects', slug);
    tried.push(dir);
    if (fs.existsSync(dir)) return { ok: true, dir: dir, owner: OWNERS[i], tried: tried };
  }
  return { ok: false, tried: tried, slug: slug };
}

function cursorSlug(root) {
  return String(root || '').replace(/:/g, '').replace(/[\\/]/g, '-').toLowerCase();
}

function cursorTranscriptDir(root) {
  return path.join(os.homedir(), '.cursor', 'projects', cursorSlug(root), 'agent-transcripts');
}

function listCursorSessions(root) {
  const dir = cursorTranscriptDir(root);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  fs.readdirSync(dir).forEach(function (name) {
    const abs = path.join(dir, name, name + '.jsonl');
    if (!fs.existsSync(abs)) return;
    let st = null;
    try { st = fs.statSync(abs); } catch (e) { st = null; }
    out.push({ name: name + '.jsonl', abs: abs, mtime: st ? st.mtimeMs : 0 });
  });
  out.sort(function (a, b) { return b.mtime - a.mtime; });
  return out;
}

function cursorStampToIso(text) {
  const m = String(text || '').match(/<timestamp>([^<]+)<\/timestamp>/);
  if (!m) return '';
  const raw = m[1].replace(/\(UTC([+-]\d+)\)/, 'GMT$1');
  const t = Date.parse(raw);
  return isNaN(t) ? '' : new Date(t).toISOString();
}

function textOf(rec) {
  const c = rec && rec.message && rec.message.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return c.map(function (p) { return (p && (p.text || '')) || ''; }).join(' ');
}

/** Cursor 会话件没有 timestamp 字段，时刻写在用户原文的 timestamp 标签里。工具行沿用上一条用户时刻。 */
function stampCursor(recs) {
  let carry = '';
  return (recs || []).map(function (r) {
    if (!r) return r;
    const iso = cursorStampToIso(textOf(r)) || (isIso(r.timestamp) ? r.timestamp : '');
    if (iso) carry = iso;
    const type = r.type || r.role || '';
    if (!carry) return Object.assign({}, r, { type: type });
    return Object.assign({}, r, { type: type, timestamp: isIso(r.timestamp) ? r.timestamp : carry });
  });
}

function fileHas(abs, short) {
  if (!short) return false;
  var fd = null;
  try {
    var st = fs.statSync(abs);
    if (!st.isFile() || !st.size) return false;
    var needle = Buffer.from(short);
    var size = 64 * 1024;
    var buf = Buffer.alloc(size + needle.length);
    fd = fs.openSync(abs, 'r');
    var pos = 0;
    var carry = 0;
    while (pos < st.size) {
      var n = fs.readSync(fd, buf, carry, size, pos);
      if (n <= 0) break;
      if (buf.slice(0, carry + n).indexOf(needle) >= 0) return true;
      var keep = Math.min(needle.length - 1, carry + n);
      if (keep) buf.copy(buf, 0, carry + n - keep, carry + n);
      carry = keep;
      pos += n;
    }
    return false;
  } catch (e) {
    return false;
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}

function listCompactionDirs(root) {
  const base = cursorTranscriptDir(root);
  if (!fs.existsSync(base)) return [];
  const out = [];
  fs.readdirSync(base).forEach(function (name) {
    const dir = path.join(base, name, 'compaction');
    if (!fs.existsSync(dir)) return;
    let st = null;
    try { st = fs.statSync(dir); } catch (e) { st = null; }
    out.push({ name: 'compaction/' + name, abs: dir, mtime: st ? st.mtimeMs : 0 });
  });
  out.sort(function (a, b) { return b.mtime - a.mtime; });
  return out;
}

/** 压缩段把工具调用收成 `[tool_request: 名]`，时刻仍是上一条用户原文里的 timestamp 标签。 */
function toolsFromAssistant(chunk) {
  const out = [];
  const re = /\[tool_request: ([^\]]+)\]/g;
  let m;
  while ((m = re.exec(chunk))) {
    const after = chunk.slice(m.index + m[0].length, m.index + m[0].length + 600);
    const pathM = after.match(/\n- (?:path|file_path): ([^\n]+)/);
    const cmdM = after.match(/\n- command: ([^\n]+)/);
    const input = {};
    if (pathM) input.path = pathM[1].trim();
    if (cmdM) input.command = cmdM[1].trim();
    out.push({ type: 'tool_use', name: m[1].trim(), input: input });
  }
  return out;
}

function parseCompactionSegment(abs) {
  const text = fs.readFileSync(abs, 'utf8');
  const mark = '## Verbatim turns';
  const at = text.indexOf(mark);
  if (at < 0) return [];
  const parts = text.slice(at + mark.length).split(/\n### Turn \d+ \(/);
  const recs = [];
  let carry = '';
  for (let i = 1; i < parts.length; i++) {
    const chunk = parts[i];
    const kindEnd = chunk.indexOf(')');
    if (kindEnd < 0) continue;
    const kind = chunk.slice(0, kindEnd);
    const rest = chunk.slice(kindEnd + 1);
    if (kind === 'Human') {
      const iso = cursorStampToIso(rest);
      if (iso) carry = iso;
      if (!carry) continue;
      recs.push({
        type: 'user',
        timestamp: carry,
        message: { role: 'user', content: [{ type: 'text', text: rest }] },
      });
    } else if (kind === 'Assistant') {
      if (!carry) continue;
      const tools = toolsFromAssistant(rest);
      if (!tools.length) continue;
      recs.push({
        type: 'assistant',
        timestamp: carry,
        message: { role: 'assistant', content: tools },
      });
    }
  }
  return recs;
}

function parseCompactionDir(dir, short) {
  if (!dir || !fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter(function (n) { return /^segment_\d+\.md$/i.test(n); }).sort();
  const seen = {};
  const recs = [];
  files.forEach(function (n) {
    const abs = path.join(dir, n);
    if (short && !fileHas(abs, short)) return;
    parseCompactionSegment(abs).forEach(function (r) {
      if (r.type !== 'assistant') {
        const uk = 'u\0' + r.timestamp + '\0' + textOf(r).slice(0, 80);
        if (seen[uk]) return;
        seen[uk] = 1;
        recs.push(r);
        return;
      }
      const tools = [];
      (r.message.content || []).forEach(function (p) {
        const input = p.input || {};
        const tk = 't\0' + r.timestamp + '\0' + p.name + '\0' + (input.path || input.file_path || '') + '\0' + (input.command || '');
        if (seen[tk]) return;
        seen[tk] = 1;
        tools.push(p);
      });
      if (!tools.length) return;
      recs.push({
        type: 'assistant',
        timestamp: r.timestamp,
        message: { role: 'assistant', content: tools },
      });
    });
  });
  return recs;
}

function compactionCallsHit(recs, short) {
  return callsOf(recs).some(function (c) {
    const fp = String((c.input && (c.input.file_path || c.input.path)) || '');
    const cmd = String((c.input && c.input.command) || '');
    return fp.indexOf(short) >= 0 || cmd.indexOf(short) >= 0;
  });
}

/** jsonl 被压缩抽走之后，工具路径还在 compaction/segment_*.md 的逐字记录里。 */
function loadCompactionForPlan(root, short) {
  const dirs = listCompactionDirs(root);
  let best = null;
  dirs.forEach(function (d) {
    const names = fs.readdirSync(d.abs).filter(function (n) { return /^segment_\d+\.md$/i.test(n); });
    const hit = names.some(function (n) { return fileHas(path.join(d.abs, n), short); });
    if (!hit) return;
    if (!best || d.mtime > best.mtime) best = d;
  });
  if (!best) return null;
  const recs = parseCompactionDir(best.abs, short);
  if (!compactionCallsHit(recs, short)) return null;
  return { ok: true, recs: recs, sessionName: best.name, owner: 'cursor', compaction: true };
}

/** 在 qoder 与 Cursor 会话里找含方案全名的最新一件。jsonl 没有时再读压缩段逐字记录。 */
function loadForPlan(root, short) {
  const q = sessionDir(root);
  const qFiles = q.ok ? listSessions(q.dir) : [];
  if (!short) {
    if (!qFiles.length) return { ok: false, tried: q.tried || [] };
    return { ok: true, recs: parseFile(qFiles[0].abs), sessionName: qFiles[0].name, owner: q.owner };
  }
  let best = null;
  qFiles.forEach(function (f) {
    if (!fileHas(f.abs, short)) return;
    if (!best || f.mtime > best.mtime) best = { file: f, cursor: false, owner: q.owner };
  });
  listCursorSessions(root).forEach(function (f) {
    if (!fileHas(f.abs, short)) return;
    if (!best || f.mtime > best.mtime) best = { file: f, cursor: true, owner: 'cursor' };
  });
  if (!best) {
    const comp = short ? loadCompactionForPlan(root, short) : null;
    if (comp) return comp;
    if (!qFiles.length) return { ok: false, tried: (q.tried || []).concat([cursorTranscriptDir(root)]) };
    return { ok: true, recs: parseFile(qFiles[0].abs), sessionName: qFiles[0].name, owner: q.owner, miss: true };
  }
  let recs = parseFile(best.file.abs);
  if (best.cursor) recs = stampCursor(recs);
  return { ok: true, recs: recs, sessionName: best.file.name, owner: best.owner };
}

/** 按文件名找会话。qoder 目录里没有时，再到 Cursor 转录里找。复算必须和写件用同一份。 */
function findSessionFile(root, name) {
  const base = path.basename(String(name || ''));
  const q = sessionDir(root);
  const tried = (q.tried || []).slice();
  if (String(name || '').indexOf('compaction/') >= 0) {
    const id = String(name).split('compaction/').pop().replace(/\\/g, '/').split('/').pop();
    const dir = path.join(cursorTranscriptDir(root), id, 'compaction');
    tried.push(dir);
    if (id && fs.existsSync(dir)) {
      return { ok: true, file: { name: 'compaction/' + id, abs: dir, mtime: 0 }, cursor: true, compaction: true, tried: tried };
    }
  }
  const qFiles = q.ok ? listSessions(q.dir) : [];
  let i;
  for (i = 0; i < qFiles.length; i++) {
    if (qFiles[i].name === base || qFiles[i].abs === name) {
      return { ok: true, file: qFiles[i], cursor: false, tried: tried };
    }
  }
  tried.push(cursorTranscriptDir(root));
  const cursorFiles = listCursorSessions(root);
  for (i = 0; i < cursorFiles.length; i++) {
    if (cursorFiles[i].name === base || cursorFiles[i].abs === name) {
      return { ok: true, file: cursorFiles[i], cursor: true, tried: tried };
    }
  }
  return { ok: false, tried: tried };
}

function listSessions(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(function (n) { return /\.jsonl$/i.test(n); })
    .map(function (n) {
      const abs = path.join(dir, n);
      let st = null;
      try { st = fs.statSync(abs); } catch (e) { st = null; }
      return { name: n, abs: abs, mtime: st ? st.mtimeMs : 0, bytes: st ? st.size : 0 };
    })
    .sort(function (a, b) { return b.mtime - a.mtime; });
}

function isIso(v) {
  return typeof v === 'string' && v.length > ISO_LEN;
}

function parseFile(abs) {
  const out = [];
  if (!abs || !fs.existsSync(abs)) return out;
  const lines = fs.readFileSync(abs, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    try { out.push(JSON.parse(line)); } catch (e) { /* 坏行跳过，不算红 */ }
  }
  return out;
}

function toEpoch(v) {
  const t = Date.parse(String(v || ''));
  return isNaN(t) ? NaN : t;
}

function pickWindow(recs, from, to) {
  const out = [];
  const lo = toEpoch(from);
  const hi = toEpoch(to);
  (recs || []).forEach(function (r) {
    if (!r || !isIso(r.timestamp)) return;
    const t = toEpoch(r.timestamp);
    if (isNaN(t)) return;
    // 会话件里既有 UTC 的 `…Z` 也有带偏移的 `…+08:00`，必须换算成同一刻度再比；
    // 按字符串比会让 12:07+08（＝04:07Z）"小于" 04:41Z，窗口起点抓到开刀之后的指令。
    if (from && !isNaN(lo) && t < lo) return;
    if (to && !isNaN(hi) && t > hi) return;
    out.push(r);
  });
  return out;
}

function callsOf(records) {
  const out = [];
  (records || []).forEach(function (r) {
    const c = r && r.message && r.message.content;
    if (!Array.isArray(c)) return;
    c.forEach(function (p) {
      if (p && p.type === 'tool_use') out.push({ name: p.name, input: p.input || {}, timestamp: r.timestamp });
    });
  });
  return out;
}

function humanPrompts(records) {
  const out = [];
  (records || []).forEach(function (r) {
    if (!r || r.type !== 'user' || !isIso(r.timestamp)) return;
    const c = r.message && r.message.content;
    let text = '';
    if (typeof c === 'string') text = c;
    else if (Array.isArray(c)) {
      if (c.some(function (p) { return p && p.type === 'tool_result'; })) return;
      text = c.filter(function (p) { return p && p.type === 'text'; }).map(function (p) { return p.text; }).join(' ');
    }
    text = String(text || '').trim();
    if (!text) return;
    if (text.indexOf('<system-reminder') === 0) return;
    if (text.indexOf('[SYSTEM NOTIFICATION') === 0) return;
    // 上下文压缩后自动注入的接续提示也是 `user` 记录；把它当"真人指令"会让窗口起点晚到压缩点，
    // 把开工那一段整条漏掉（落刀轮实测：窗口起点落到 `This session is being continued…`）
    if (/^This session is being continued\b/.test(text)) return;
    out.push({ timestamp: r.timestamp, text: text });
  });
  return out;
}

function classify(call) {
  const name = String((call && call.name) || '');
  const input = (call && call.input) || {};
  const cmd = String(input.command || '');
  const fp = String(input.file_path || input.path || '').replace(/\\/g, '/');
  if (/^docs\/wip\//.test(fp) || /_measure|_probe|_tmp-/.test(cmd)) return 'scratch';
  if (/--lint-draft/.test(cmd)) return 'lint';
  if (/--check\s+docs/.test(cmd)) return 'check';
  if (/--ready|--draft|--cut-guard|--review-copy|--self-test/.test(cmd)) return 'gate';
  if (/tenonrail-plan-preflight/.test(cmd)) return 'preflight';
  if (/run\.cjs local --only/.test(cmd)) return 'suite-one';
  if (/run\.cjs local/.test(cmd)) return 'suite-full';
  if (/plan-impl-audit|regression\/local\//.test(cmd) && !/run\.cjs/.test(cmd)) return 'audit';
  if (/--shell|--text/.test(cmd)) return 'shell';
  if (/git commit|git add/.test(cmd)) return 'commit';
  if (/git log|git status|git show|git diff|cat-file|rev-parse/.test(cmd)) return 'git-read';
  if (/实施方案\.md$/.test(fp)) return 'write-doc';
  if (/regression\/local\/|regression\/run\.cjs$/.test(fp)) return 'write-gate';
  if (/^(Read|Grep|Glob)$/.test(name)) return 'trace';
  if (/node -e|sed -n|grep |ls |cat |readdirSync|statSync|find\(/.test(cmd)) return 'trace';
  return 'other';
}

function resultOf(records, afterTs) {
  let s = '';
  const after = toEpoch(afterTs);
  (records || []).forEach(function (r) {
    if (s || !r || r.type !== 'user' || !isIso(r.timestamp)) return;
    const t = toEpoch(r.timestamp);
    if (isNaN(t) || (!isNaN(after) && t <= after)) return;
    const c = r.message && r.message.content;
    if (Array.isArray(c)) {
      c.forEach(function (p) {
        if (!p) return;
        if (typeof p.content === 'string') s += p.content;
        else if (Array.isArray(p.content)) p.content.forEach(function (q) { if (q && q.text) s += q.text; });
      });
    }
  });
  return s;
}

/**
 * 入参是"整份记录"还是"已抽出的调用数组"？判据必须扫全表：窗口的第一条可能是
 * 没有 `message` 的 system/attachment 记录，只看首条会把 656 条记录当成 656 次调用，
 * 四段成本当场塌成一格（落刀轮实测）。
 */
function isRecordList(list) {
  const a = list || [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] && a[i].message) return true;
    if (a[i] && a[i].type === 'tool_use') return false;
  }
  return false;
}

function segments(records) {
  const isRecords = isRecordList(records);
  const calls = isRecords ? callsOf(records) : (records || []);
  const bag = isRecords ? records : null;
  const segs = [];
  let cur = null;
  const push = function (call) {
    const kind = classify(call);
    const body = bag ? resultOf(bag, call.timestamp) : '';
    const red = /FAIL|RED\]|✗/.test(body) ? 1 : 0;
    const t = Date.parse(call.timestamp);
    if (cur && cur.kind === kind) {
      cur.n += 1;
      cur.reds += red;
      cur.to = call.timestamp;
      cur.idle += Math.max(0, t - cur.lastCall - ACTIVE_GAP_CAP_MS);
      cur.spanMs = Math.max(0, t - Date.parse(cur.fromFirst));
      cur.ms = Math.max(0, cur.spanMs - cur.idle);
      cur.lastCall = t;
      return;
    }
    if (cur) segs.push(cur);
    cur = {
      kind: kind, from: call.timestamp, fromFirst: call.timestamp, to: call.timestamp,
      n: 1, reds: red, ms: 0, spanMs: 0, idle: 0, lastCall: t,
    };
  };
  calls.forEach(push);
  if (cur) segs.push(cur);
  return segs;
}

/**
 * 每笔调用认领"它到下一笔之间"那段，超过 `ACTIVE_GAP_CAP_MS` 的部分算挂机不计。
 * 汇总按传入的归类函数（缺省 `classify`＝写作期段类；落刀侧传 `cutClassify`＝四段成本），
 * 归账判据只有这一份——落刀复盘另写一份循环就是水平分叉（§4.2-634/638）。
 */
function costByKind(records, classifyFn) {
  const isRecords = isRecordList(records);
  const calls = isRecords ? callsOf(records) : (records || []);
  const bag = isRecords ? records : null;
  const kindOf = classifyFn || classify;
  const map = {};
  const order = [];
  let prevKind = '';
  calls.forEach(function (c, i) {
    const kind = kindOf(c);
    const t = Date.parse(c.timestamp);
    const next = i + 1 < calls.length ? Date.parse(calls[i + 1].timestamp) : t;
    const gap = Math.max(0, Math.min(next - t, ACTIVE_GAP_CAP_MS));
    const red = bag && /FAIL|RED\]|✗/.test(resultOf(bag, c.timestamp)) ? 1 : 0;
    if (!map[kind]) {
      map[kind] = { kind: kind, runs: 0, n: 0, ms: 0, reds: 0, firstMs: t, lastMs: t };
      order.push(kind);
    }
    if (prevKind !== kind) map[kind].runs += 1;
    prevKind = kind;
    map[kind].n += 1;
    map[kind].ms += gap;
    map[kind].reds += red;
    if (t < map[kind].firstMs) map[kind].firstMs = t;
    if (t > map[kind].lastMs) map[kind].lastMs = t;
  });
  const firstCall = calls.length ? Date.parse(calls[0].timestamp) : 0;
  const lastCall = calls.length ? Date.parse(calls[calls.length - 1].timestamp) : 0;
  return {
    rows: order.map(function (k) { return map[k]; })
      .sort(function (a, b) { return b.ms - a.ms || b.n - a.n; }),
    span: { firstMs: firstCall, lastMs: lastCall, calls: calls.length },
  };
}

/**
 * 落刀四段成本（真改码 / 编译 / 闸与回归 / 返工调查）——段名与 `docs/鲁班锁-落刀自迭代进化实施方案.md`
 * 的 §探针合同 逐字同。判据住本文件，CLI 只转调（禁止第二份归类）。
 */
const CUT_SEGS = ['真改码', '编译', '闸与回归', '返工调查'];
const CUT_COMPILE_RE = /gradlew|gradle |compileRelease|assembleRelease|javac|\btsc\b|npm run |npx |\.apk|docker build|tenonrail-plan-gate\.cjs --self-test/;
const CUT_GATE_RE = /tenonrail-plan-gate\.cjs|tenonrail-plan-preflight|regression\/run\.cjs|regression\/local\/|plan-impl-audit|ship-spec|tenonrail-lock-values|tenonrail-shell-version|tenonrail-cut-retro|tenonrail-plan-retro|node -c /;
const CUT_CODE_RE = /(^|[\\/])(content|api|includes|mobile)[\\/]/;
const CUT_GATEFILE_RE = /(^|[\\/])(scripts|regression)[\\/]/;

function cutClassify(call) {
  const name = String((call && call.name) || '');
  const input = (call && call.input) || {};
  const cmd = String(input.command || '');
  // 会话件里的 file_path 有绝对路径（`D:\example\scripts\a.cjs`）也有仓内相对路径两种形态，
  // 判据只认"路径里出现这一层"，否则绝对形态全被归成一段，四张成本表会塌成一格。
  const fp = String(input.file_path || '').replace(/\\/g, '/');
  if (/(^|\/)docs\/wip\//.test(fp) || /_measure|_probe|_tmp-|_chk-/.test(cmd) || /_chk-|_measure/.test(fp)) return '返工调查';
  if (/^(Edit|Write|NotebookEdit)$/.test(name)) {
    if (CUT_CODE_RE.test(fp) || CUT_GATEFILE_RE.test(fp) || /\.cjs$|\.js$|\.php$|\.java$|\.css$/.test(fp)) return '真改码';
    return '返工调查';
  }
  if (/^(Read|Grep|Glob|SearchKnowledge)$/.test(name)) return '返工调查';
  if (CUT_COMPILE_RE.test(cmd)) return '编译';
  if (CUT_GATE_RE.test(cmd)) return '闸与回归';
  return '返工调查';
}

function total(segs) {
  let wall = 0, active = 0, n = 0, reds = 0;
  (segs || []).forEach(function (s) {
    wall += s.spanMs || 0;
    active += s.ms || 0;
    n += s.n;
    reds += s.reds;
  });
  return { wallMs: wall, activeMs: active, calls: n, reds: reds };
}

/**
 * 红归因：命中现网已有拦截面（§4.2 条文或某把 local 套件的断言字样）⇒ 不算新坑；
 * 读现网与跑套件这两类是核验本身，永远不许被标成可删项（不可违背 1）。
 */
const NEVER_CANDIDATE = [
  { re: /trace|读现网|回读|Read/, kind: 'trace', spec: '§4.2-625' },
  { re: /suite-full|全量 local|all passed|邻居套件/, kind: 'suite-full', spec: '§4.2-508' },
  // 工具缺旗标是操作滑手，不是工程坑：记成"建议起规范条"只会逼下一把刀引用一句用法错
  { re: /^\[FAIL\]\s*--[A-Za-z][A-Za-z0-9-]*\s*须带/, kind: '用法错误', spec: '' },
];

function classifyFail(text, pitList, locks) {
  const s = String(text || '');
  for (let i = 0; i < NEVER_CANDIDATE.length; i++) {
    const rule = NEVER_CANDIDATE[i];
    if (rule.re.test(s)) return { kind: rule.kind, spec: rule.spec, candidate: false };
  }
  // 闸的汇总行（"XX 逻辑链"、"预演红 4 条："、run.cjs 的 FAIL list）后面才跟着真红；把汇总行当独立坑会把候选表灌水
  // 两道门的裁决句（`[FAIL] 第二道门闸未过…`）也是抬头：真红紧跟在下一行。不认这条，
  // 每次验收跑一次闸就记一条假候选（58 份落刀件里 38 份被灌成"建议起规范条"）。
  if (/[：:]\s*$/.test(s) || /(逻辑链|实现细节\/原句对照|原句对照|执行记录)\s*$/.test(s)
    || /^\[regression\]\s*(FAIL list|FAILED|suite FAIL)/.test(s)
    || /^\[FAIL\]\s*第[一二]道门(?:闸|回归)?未过/.test(s)) {
    return { kind: '汇总行', spec: '', candidate: false };
  }
  const pits = pitList || [];
  for (let j = 0; j < pits.length; j++) {
    if (s.indexOf(pits[j]) >= 0) return { kind: pits[j], spec: '§4.2-127', candidate: false };
  }
  // 红样自己就带 §4.2 号 ⇒ 现网已有条文在拦，不是新坑（落刀轮实测：不认这条，`§4.2-119 C`
  // 与 `§4.2-127` 的既有红全被算成"候选"，候选表淹掉，真正的新洞看不见）
  const spec = (s.match(/§4\.2-[0-9]+/g) || [])[0] || '';
  if (spec) return { kind: '已有条文拦截', spec: spec, candidate: false };
  const lk = locks || {};
  const keys = Object.keys(lk);
  for (let m = 0; m < keys.length; m++) {
    const k = keys[m];
    if (lk[k] && lk[k].suite && s.indexOf(k) >= 0) {
      return { kind: k, spec: lk[k].spec || '', suite: lk[k].suite, candidate: false };
    }
  }
  return { kind: '未分类', spec: '', suite: '', candidate: true };
}

function redFp(s) {
  return String(s || '')
    .replace(/`[^`]*`/g, '`_`')
    .replace(/\b[0-9a-f]{7,40}\b/gi, '#sha')
    .replace(/[A-Za-z0-9_./\\-]+:\d+/g, ':N')
    .replace(/(?:scripts|regression|docs|content|api|includes|mobile)\/[A-Za-z0-9_\-./\u4e00-\u9fff]+\.(?:cjs|js|mjs|php|java|md)/g, ':P')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

function windowOverlap(a, b) {
  const af = toEpoch(a && a.from);
  const at = toEpoch(a && a.to);
  const bf = toEpoch(b && b.from);
  const bt = toEpoch(b && b.to);
  if (isNaN(af) || isNaN(at) || isNaN(bf) || isNaN(bt)) return false;
  return !(at < bf || bt < af);
}

function knifeHit(prevFps, text, prevWin, curWin) {
  if (windowOverlap(prevWin, curWin)) return '候选';
  return (prevFps || []).indexOf(redFp(text)) >= 0 ? '锁未覆盖' : '候选';
}

function isGateRedLine(line) {
  const s = String(line || '').trim();
  if (!s || /^[|｜]/.test(s)) return false;
  if (/^\[FAIL\]/.test(s) || /\[FAIL\]/.test(s) && /^\s*\[?(gate|开刀守卫|预演|规范)/.test(s)) return true;
  return /^\[regression\]/.test(s) && /(suite FAIL|FAILED:|FAIL list)/.test(s);
}

function failLines(text) {
  return String(text || '').split(/\r?\n/).map(function (l) { return String(l || '').trim(); }).filter(isGateRedLine);
}

/** TOKEN-METER 口径只此一家（规范 §4.2-725）：一段内容进上下文的 UTF-8 字节数。
    会话件里工具返回既可能是字符串、也可能是 `[{type:'text',text}]`，还可能再套一层 content；
    三种形都要数到，否则账单会把"读了一大块"记成 0。取不到就算 0，不判红——这是账单不是判据。 */
function contentBytes(content) {
  if (typeof content === 'string') return Buffer.byteLength(content, 'utf8');
  if (!Array.isArray(content)) return 0;
  let n = 0;
  content.forEach(function (p) {
    if (!p) return;
    if (typeof p.text === 'string') n += Buffer.byteLength(p.text, 'utf8');
    if (typeof p.content === 'string') n += Buffer.byteLength(p.content, 'utf8');
    else if (Array.isArray(p.content)) n += contentBytes(p.content);
  });
  return n;
}

/** 一批会话记录 → 字节账：`outBytes`＝模型写出的 tool_use 入参，`inBytes`＝配对上的 tool_result 返回，
    `openUses`＝本段里还没等到结果的调用（交给调用方挂进游标，下一拍再折），`results`＝本段所有结果。
    配对靠 `tool_use_id`；配不上的不猜、不丢，留在 results 里。 */
function billOf(records) {
  const out = { calls: 0, inBytes: 0, outBytes: 0, assistantBytes: 0, byName: {}, results: [], openUses: [] };
  const useById = {};
  (records || []).forEach(function (r) {
    const c = r && r.message && r.message.content;
    if (!Array.isArray(c)) return;
    if (r.type === 'assistant') {
      c.forEach(function (p) {
        if (!p) return;
        if (p.type === 'text') out.assistantBytes += Buffer.byteLength(String(p.text || ''), 'utf8');
        if (p.type !== 'tool_use') return;
        const name = String(p.name || 'NA');
        const bytes = Buffer.byteLength(JSON.stringify(p.input || {}), 'utf8');
        out.calls++;
        out.outBytes += bytes;
        if (!out.byName[name]) out.byName[name] = { c: 0, i: 0, o: 0 };
        out.byName[name].c++;
        out.byName[name].o += bytes;
        if (p.id) useById[p.id] = { name: name, bytes: bytes };
      });
    } else if (r.type === 'user') {
      c.forEach(function (p) {
        if (!p || p.type !== 'tool_result') return;
        const bytes = contentBytes(p.content);
        out.results.push({ toolUseId: p.tool_use_id || '', bytes: bytes });
        const u = p.tool_use_id ? useById[p.tool_use_id] : null;
        if (!u) return;
        out.inBytes += bytes;
        out.byName[u.name].i += bytes;
      });
    }
  });
  Object.keys(useById).forEach(function (id) {
    const paired = out.results.some(function (x) { return x.toolUseId === id; });
    if (!paired) out.openUses.push({ id: id, name: useById[id].name, bytes: useById[id].bytes });
  });
  return out;
}

module.exports = {
  OWNERS: OWNERS,
  ISO_LEN: ISO_LEN,
  toEpoch: toEpoch,
  ACTIVE_GAP_CAP_MS: ACTIVE_GAP_CAP_MS,
  SEG_KINDS: SEG_KINDS,
  CUT_SEGS: CUT_SEGS,
  cutClassify: cutClassify,
  slugOf: slugOf,
  sessionDir: sessionDir,
  findSessionFile: findSessionFile,
  listCursorSessions: listCursorSessions,
  parseCompactionDir: parseCompactionDir,
  stampCursor: stampCursor,
  loadForPlan: loadForPlan,
  listSessions: listSessions,
  parseFile: parseFile,
  pickWindow: pickWindow,
  callsOf: callsOf,
  contentBytes: contentBytes,
  billOf: billOf,
  resultOf: resultOf,
  humanPrompts: humanPrompts,
  classify: classify,
  segments: segments,
  costByKind: costByKind,
  total: total,
  classifyFail: classifyFail,
  redFp: redFp,
  windowOverlap: windowOverlap,
  knifeHit: knifeHit,
  isGateRedLine: isGateRedLine,
  failLines: failLines,
};
