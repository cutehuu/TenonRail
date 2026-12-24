#!/usr/bin/env node
'use strict';
/**
 * 对话账馆 · 跨软件通用对话账（2026-12-05 主人令）
 *
 * 一套管理方式，五件事：
 *   ① 识别软件 + 窗口：复用 tenonrail-host-notify.detectHost(env)，会话 ID 从 env 读
 *   ② 分册不串台：docs/_机器账本/对话账/<本地日期>/<软件>/<窗口>.jsonl
 *   ③ 精确计时：每轮记 ownerAt / replyAt / endAt / elapsedMs（ISO 带毫秒 + 本地 HH:MM:SS）
 *   ④ 查漏补缺：按 spike 指纹幂等，缺的补上、已有的不动
 *   ⑤ 模糊检索：复用机器记忆馆 2–4 字滑窗打分 + 命中门槛 + top-N，命中留痕
 *
 * 正路：换软件只认 env，不写死 WorkBuddy；窗口靠 CODEBUDDY_SESSION_ID / CLAUDE_SESSION_ID /
 * CODEX_SESSION_ID / CURSOR_SESSION_ID 等，取不到才用 --window= 显式认领，绝不胡编身份。
 *
 * 用法：
 *   node scripts/lib/tenonrail-dialogue-hub.cjs --identify                    当前软件/窗口/分册路径
 *   node scripts/lib/tenonrail-dialogue-hub.cjs --open   --turn=<id> --text=<主人原话文件> [--at=<ISO>]
 *   node scripts/lib/tenonrail-dialogue-hub.cjs --reply --turn=<id> --text=<回复文件> [--actions=<动作文件>]
 *   node scripts/lib/tenonrail-dialogue-hub.cjs --backfill --from=<对话文本文件> [--turn-prefix=<前缀>]
 *   node scripts/lib/tenonrail-dialogue-hub.cjs --search "<模糊问题>" [--top=N]
 *   node scripts/lib/tenonrail-dialogue-hub.cjs --catalog                    列出所有分册账
 *   node scripts/lib/tenonrail-dialogue-hub.cjs --fill-gaps                  查漏补缺（跨分册扫缺轮）
 *   node scripts/lib/tenonrail-dialogue-hub.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = path.join(ROOT, 'docs', '_机器账本', '对话账');
const hostNotify = require('./tenonrail-host-notify.cjs');

/** 本地日期（不用 toISOString，避免 UTC+8 凌晨串日）——沿用 tenonrail-token-meter 的正路 */
function localDay(d) {
  const n = d || new Date();
  const p = x => String(x).padStart(2, '0');
  return n.getFullYear() + '-' + p(n.getMonth() + 1) + '-' + p(n.getDate());
}
function localClock(d) {
  const n = d || new Date();
  const p = x => String(x).padStart(2, '0');
  return p(n.getHours()) + ':' + p(n.getMinutes()) + ':' + p(n.getSeconds());
}
/** 从 ISO 时刻派生本地 clock：带 offset 用本地时区解释，纯本地串直接截。绝不拿落账时刻冒充。 */
function clockOf(iso) {
  if (!iso) return '';
  const s = String(iso);
  /* 2026-12-06 踩坑：带 Z 的 UTC ISO 直接截字面得到 15:36:18，本地实为 23:36:18——
     时分秒字段混了两个时区。带 Z 必须解析后按本地时区取 clock；不带 Z 的本地串才直接截。 */
  if (/Z$|[+-]\d{2}:\d{2}$/.test(s)) {
    const n = new Date(s);
    return isNaN(n.getTime()) ? '' : localClock(n);
  }
  const m = /[T ](\d{2}:\d{2}:\d{2})/.exec(s);
  if (m) return m[1];
  const n = new Date(s);
  return isNaN(n.getTime()) ? '' : localClock(n);
}
function stamp(d) {
  const n = d || new Date();
  return { at: n.toISOString(), clock: localClock(n), day: localDay(n) };
}

/** 会话身份：软件 + 窗口。env 优先，显式参数兜底，绝不编造。 */
function identity(env, o) {
  const e = env || process.env;
  const opt = o || {};
  const host = hostNotify.detectHost(e);
  const explicitHost = String(opt.host || e.TENONRAIL_DIALOGUE_HOST || '').trim();
  const hostId = explicitHost || host.id;
  const sid = String(
    opt.window || e.TENONRAIL_DIALOGUE_WINDOW || e.CODEBUDDY_SESSION_ID || e.CLAUDE_SESSION_ID
    || e.CODEX_SESSION_ID || (host.id==='codex' && e.CODEX_THREAD_ID) || e.CHATGPT_SESSION_ID || e.CURSOR_SESSION_ID || e.DSH_SESSION_ID || host.sessionId || ''
  ).trim();
  const safe = s => String(s || '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 48) || 'unclaimed';
  return {
    host: safe(hostId),
    window: safe(sid),
    hostNote: host.note,
    sessionRaw: sid,
    claimed: !!sid,
  };
}

/** 分册路径：日期 / 软件 / 窗口，一窗一账。 */
function bookPath(id, day, root) {
  const d = String(day || localDay());
  return path.join(root || BASE, d, id.host, id.window + '.jsonl');
}

/** 幂等指纹：原话逐字 + 轮次 + 发起时刻；同一 spike 重复落不产生第二笔。 */
function spike(o) {
  const s = String(o.ownerText || '') + '|' + String(o.turnId || '') + '|' + String(o.ownerAt || '');
  return crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
}

/** 读某分册全部行。 */
function readBook(file) {
  if (!fs.existsSync(file)) return [];
  return String(fs.readFileSync(file, 'utf8')).split(/\r?\n/).filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
}
/** 跨所有分册（可选按日/软件/窗口收窄）。 */
function readAll(filters, root) {
  const f = filters || {};
  const base = root || BASE;
  const out = [];
  if (!fs.existsSync(base)) return out;
  const days = f.day ? [String(f.day)] : fs.readdirSync(base).filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort();
  days.forEach(day => {
    const hosts = f.host ? [String(f.host)] : (() => { try { return fs.readdirSync(path.join(base, day)); } catch (e) { return []; } })();
    hosts.forEach(host => {
      const dir = path.join(base, day, host);
      let files;
      if (f.window) files = [path.join(dir, String(f.window).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 48) + '.jsonl')];
      else { try { files = fs.readdirSync(dir).filter(n => n.endsWith('.jsonl')).map(n => path.join(dir, n)); } catch (e) { files = []; } }
      files.forEach(file => readBook(file).forEach(row => out.push(Object.assign({ _分册: path.relative(base, file).replace(/\\/g, '/') }, row))));
    });
  });
  return out;
}

/** 落一笔（open / reply 同笔更新）。幂等：同 spike 只更新不追加。 */
// 与 --control 共用本窗读数。回复尚在生成时只记截至落账的累计；下次开账按原回合号取终值。
function tokenLine(t) {
  if(!t?.tokens && t?.tokens!==0)return '本轮 token 暂无可信读数';
  const n=x=>x.toLocaleString('en-US');
  return '本轮'+(t.state==='complete'?'合计':'截至收尾')+' '+n(t.tokens)+' token（未缓存输入 '+
    n(t.uncachedInputTokens)+'，缓存读取 '+n(t.cacheReadTokens)+'，输出 '+n(t.outputTokens)+'）';
}

function settleLast(rows,id,except,meter) {
  const pending=rows.findLast(r=>r.window===id.window && r.host===id.host &&
    r.turnId!==except && r.tokenUsage?.state==='partial');
  if(pending){
    const old=pending.tokenUsage;
    try{
      const closed=meter.control(old.turnId,true);
      if(closed.state==='complete' && closed.turnId===old.turnId && closed.startedAt===old.startedAt &&
          closed.tokens>=old.tokens && closed.requests>=old.requests){
        pending.tokensAtReply=old;
        pending.tokenUsage=closed;
        return true;
      }
    }catch{ /* 无终态时保留已经核实的部分读数。 */ }
  }
  return false;
}

// 首次打开今天分册时，只回看同一窗口最近一册。沿用旧册的锁和原子替换。
function settlePreviousBook(id,day,base) {
  const prior=fs.readdirSync(base).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d) && d<day).sort().reverse()
    .find(d=>fs.existsSync(bookPath(id,d,base)));
  if(!prior)return;
  const book=bookPath(id,prior,base);
  if(!readBook(book).some(r=>r.tokenUsage?.state==='partial'))return;
  writeTurn({day:prior,host:id.host,window:id.window,meterPhase:'settle'},{root:base});
}

function attachTokens(rows,row,phase,meter) {
  if(phase==='open'){
    settleLast(rows,row,row.turnId,meter);
    const turn=meter.activeTurn();
    if(turn && !row.controlTurn && !row.agentReply &&
        !rows.some(r=>r.turnId!==row.turnId && r.controlTurn===turn))row.controlTurn=turn;
    return;
  }
  if(row.tokenUsage?.state==='complete')return;
  if(!row.controlTurn){row.tokenUsage={state:'unavailable',reason:'unbound-turn'};return;}
  const t=meter.control(meter.activeTurn()===row.controlTurn?'current':row.controlTurn,true);
  if(t.turnId!==row.controlTurn || t.startedAt*1000>Date.parse(row.ownerAt)+1000 ||
      t.tokens<(row.tokenUsage?.tokens||0))throw Error('回合与对话账不符');
  row.tokenUsage=t;
}

function writeTurn(o, opts) {
  const opt = opts || {};
  const id = identity(opt.env, o);
  const book = opt.file || bookPath(id, o.day, opt.root);
  if(o.meterPhase==='open' && id.host==='codex' && id.window===process.env.CODEX_THREAD_ID &&
      !opt.file && !o.day && !fs.existsSync(book) && fs.existsSync(opt.root||BASE)){
    try{settlePreviousBook(id,localDay(),opt.root||BASE);}catch{ /* 旧册占用不挡本轮开账。 */ }
  }
  fs.mkdirSync(path.dirname(book), { recursive: true });
  const lock = book + '.lock';
  const fd = fs.openSync(lock, 'wx', 0o600);
  const temporary = book + '.' + crypto.randomUUID() + '.tmp';
  try {
    return updateTurn(o, id, book, temporary);
  } finally {
    fs.closeSync(fd);
    try { fs.rmSync(temporary, { force: true }); } finally { fs.unlinkSync(lock); }
  }
}

function saveRows(rows,temporary,book) {
  fs.writeFileSync(temporary, rows.map(r => JSON.stringify(r)).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  fs.renameSync(temporary, book);
}

function updateTurn(o, id, book, temporary) {
  const rows = fs.existsSync(book) ? fs.readFileSync(book, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)) : [];
  if(o.meterPhase==='settle'){
    if(id.host!=='codex' || id.window!==process.env.CODEX_THREAD_ID ||
        !settleLast(rows,id,null,require('./tenonrail-codex-usage.cjs')))return;
    return saveRows(rows,temporary,book);
  }
  /* 幂等键：turnId 优先（同一轮永远更新不追加），无 turnId 才用原话指纹。
     2026-12-05 踩坑：spike 含 ownerAt，回溯换真时刻就变新笔，同一轮记两遍。 */
  const key = o.spike || (o.turnId ? 'turn:' + String(o.turnId) : (o.ownerText ? spike(o) : ''));
  let idx = rows.findIndex(r => r.spike === key);
  /* 兼容旧键：老行按原话+轮次认，换真时刻重填时更新它，不另起一笔。 */
  if (idx < 0 && o.turnId && o.ownerText) {
    idx = rows.findIndex(r => r.turnId === String(o.turnId) && r.ownerText === String(o.ownerText));
  }
  const prev = idx >= 0 ? rows[idx] : null;
  if (prev?.requestScope && ((o.ownerText!=null && prev.ownerText!==o.ownerText)
      || (o.ownerAt && o.ownerAt!==prev.ownerAt) || (o.ownerMessage && o.ownerMessage!==prev.ownerText)
      || (o.requestScope && (o.requestScope.project!==prev.requestScope.project || o.requestScope.taskId!==prev.requestScope.taskId)))) {
    throw Error('原请求身份或逐字原文冲突，保留原册');
  }
  const now = stamp();
  const ownerAt = o.ownerAt || (prev && prev.ownerAt) || now.at;
  const replyAt = o.replyAt || (prev && prev.replyAt) || '';
  const endAt = o.endAt || (prev && prev.endAt) || '';
  const row = Object.assign({}, prev || {}, {
    spike: key,
    turnId: String(o.turnId || (prev && prev.turnId) || ''),
    host: id.host, window: id.window,
    day: o.day || now.day,
    ownerText: o.ownerText != null ? String(o.ownerText) : (prev && prev.ownerText) || '',
    ownerAt: ownerAt,
    ownerClock: clockOf(ownerAt),
    agentReply: o.agentReply != null ? String(o.agentReply) : (prev && prev.agentReply) || '',
    actions: o.actions != null ? (Array.isArray(o.actions) ? o.actions : [String(o.actions)]) : (prev && prev.actions) || [],
    replyAt: replyAt,
    replyClock: clockOf(replyAt),
    endAt: endAt,
    endClock: clockOf(endAt),
    elapsedMs: o.elapsedMs != null ? Number(o.elapsedMs) : (prev && prev.elapsedMs) || 0,
  });
  if (o.requestScope && !prev) row.requestScope={project:o.requestScope.project,taskId:o.requestScope.taskId};
  if (typeof o.ownerMessage === 'string') {
    const messages = prev?.ownerMessages || (prev?.ownerText ? [prev.ownerText] : []);
    row.ownerMessages = messages.at(-1) === o.ownerMessage ? messages : [...messages, o.ownerMessage];
    row.ownerText = row.ownerMessages[0];
  }
  if (o.assistantMessages != null) row.assistantMessages = o.assistantMessages;
  if (o.ownerText && o.ownerAt && o.replyAt) {
    row.elapsedMs = Date.parse(row.replyAt) - Date.parse(row.ownerAt);
  }
  if (o.endAt) row.elapsedMs = Date.parse(o.endAt) - Date.parse(row.ownerAt);
  /* 计时可信度：不许拿落账时刻冒充发出/回复时刻。无真实时刻如实标，等有据再补。 */
  row.计时可信 = o.计时来源 || (o.ownerAt ? '实时' : (prev && prev.计时可信) || '无时刻');
  if (row.计时可信 !== '实时' && !o.replyAt) { row.replyAt = ''; row.replyClock = ''; row.elapsedMs = 0; }
  if(o.meterPhase && id.host==='codex' && id.window===process.env.CODEX_THREAD_ID){
    try{attachTokens(rows,row,o.meterPhase,require('./tenonrail-codex-usage.cjs'));}
    catch{if(o.meterPhase==='reply' && !row.tokenUsage)row.tokenUsage={state:'unavailable',reason:'missing-evidence'};}
  }
  if(o.meterPhase==='reply'){
    if(!row.tokenUsage)row.tokenUsage={state:'unavailable',reason:'no-host-usage'};
    row.agentReply=row.agentReply.replace(/\{\{本轮用量\}\}$/u,()=>tokenLine(row.tokenUsage));
  }
  rows[idx >= 0 ? idx : rows.length] = row;
  saveRows(rows,temporary,book);
  return { ok: true, added: idx < 0, updated: idx >= 0, row, 册: path.relative(ROOT, book).replace(/\\/g, '/') };
}

/**
 * 查漏补缺：只报缺口，不拿落账时刻伪造 replyAt/endAt（2026-12-05 踩坑）。
 * 有真实时刻的补齐由 --open/--reply 幂等覆盖；这里专管"报缺"，缺的明细交调用方用真数据补。
 */
function fillGaps(opts) {
  const rows = readAll(opts && opts.filters, opts && opts.root);
  const missing = [];
  rows.forEach(r => {
    if (!r.spike || !r.ownerText) return;
    const lacks = [];
    if (!r.ownerAt) lacks.push('ownerAt');
    if (!r.replyAt) lacks.push('replyAt');
    if (!r.endAt) lacks.push('endAt');
    if (!r.elapsedMs) lacks.push('elapsedMs');
    if (lacks.length) missing.push({ spike: r.spike, turnId: r.turnId, 缺: lacks, 计时可信: r.计时可信 || '未知', 册: r._分册 });
  });
  return { ok: true, 总轮次: rows.length, 缺计时轮次: missing.length, 明细: missing };
}

/** 模糊检索：复用机器记忆馆的 2–4 字滑窗打分 + 长词优先 + 命中门槛。 */
function termsOf(q) {
  const s = String(q || '').toLowerCase();
  /* ASCII/技术代号：容纳 B+ / v2.0 / c++ 这类"字母数字+符号"的叫法。
     2026-12-05 踩坑：旧正则 [a-z0-9][a-z0-9_-]{1,} 提不出 B+，主人举例"发版 B+"零命中。 */
  const ascii = (s.match(/[a-z0-9][a-z0-9_.+#]*/g) || [])
    .filter(x => x.length >= 2)
    .filter((x, i, a) => a.indexOf(x) === i);
  const han = s.match(/[\u4e00-\u9fa5]+/g) || [];
  const cjk = {};
  han.forEach(run => { for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= run.length; i++) cjk[run.slice(i, i + n)] = 1; });
  return { ascii: ascii, cjk: Object.keys(cjk) };
}
function scoreRow(row, tx) {
  const text = [row.ownerText, row.agentReply, (row.actions || []).join(' ')].join(' ').toLowerCase();
  let score = 0; const matched = []; const covered = [];
  const hit = t => text.indexOf(t) >= 0;
  tx.ascii.slice().sort((a, b) => b.length - a.length).forEach(t => { if (hit(t)) { score += 2; matched.push(t); covered.push(t); } });
  tx.cjk.slice().sort((a, b) => b.length - a.length).forEach(t => {
    if (!hit(t)) return;
    if (covered.some(c => c.indexOf(t) >= 0)) return;
    score += t.length >= 4 ? 4 : t.length === 3 ? 2 : 1;
    matched.push(t); covered.push(t);
  });
  const uniq = matched.filter((x, i, a) => a.indexOf(x) === i);
  return { score: score, matched: uniq };
}
function substantial(sc) { return sc.matched.some(t => t.length >= 3) || sc.matched.length >= 2; }
function search(q, opts) {
  const tx = termsOf(q);
  // 受理原话只能按同一项目、同一任务回读，不能从通用全文检索绕过时态判别。
  const scoped=opts?.project!==undefined || opts?.taskId!==undefined;
  const rows = readAll(opts && opts.filters, opts && opts.root).filter(r=>scoped
    ? !!r.requestScope && !!opts.project && opts.project===r.requestScope.project &&
      typeof opts.taskId==='string' && opts.taskId===r.requestScope.taskId
    : !r.requestScope);
  const scored = rows.map(r => Object.assign({ _s: scoreRow(r, tx) }, r))
    .filter(r => substantial(r._s))
    .sort((a, b) => b._s.score - a._s.score || String(b.ownerAt).localeCompare(String(a.ownerAt)));
  const top = Number((opts && opts.top) || 5);
  return scored.slice(0, top).map(r => ({
    score: r._s.score, matched: r._s.matched,
    at: r.ownerAt, ownerClock: r.ownerClock, day: r.day, host: r.host, window: r.window,
    ownerText: r.ownerText, agentReply: r.agentReply, actions: r.actions,
    elapsedMs: r.elapsedMs, 册: r._分册,
  }));
}

/** 回溯补账：解析对话文本（逐行 "主人：<原话>" / "agent：<回复>" 或纯文本行段），幂等落账。 */
/** 从行里剥出 [HH:MM:SS] 或 [YYYY-MM-DD HH:MM:SS] 真时刻；没有就返回空串，绝不编。 */
function stampOf(line) {
  const m = /^\[(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\]\s*(.*)$/.exec(line)
    || /^\[(\d{2}:\d{2}:\d{2})\]\s*(.*)$/.exec(line);
  if (!m) return { at: '', body: line };
  if (m.length === 4) return { at: m[1] + 'T' + m[2] + '.000', body: m[3] };
  return { at: localDay() + 'T' + m[1] + '.000', body: m[2] };
}
function backfill(text, opts) {
  const lines = String(text || '').split(/\r?\n/);
  const prefix = String((opts && opts.turnPrefix) || 'backfill-' + localDay());
  const out = []; let cur = null; let n = 0; let timed = 0;
  const flush = () => {
    if (cur && cur.ownerText) {
      cur.计时来源 = cur.ownerAt ? '回溯带时分秒' : '回溯无时刻';
      if (cur.ownerAt) timed += 1;
      out.push(writeTurn(cur, opts));
    }
    cur = null;
  };
  lines.forEach(line => {
    const s0 = line.trim();
    if (!s0) return;
    const th = stampOf(s0);
    const s = th.body;
    const m = /^(主人|我|user|human|owner|agent|助手|assistant)\s*[：:]\s*(.*)$/i.exec(s);
    if (m && /^(主人|我|user|human|owner)$/i.test(m[1])) {
      flush(); n += 1;
      cur = { turnId: prefix + '-' + n, ownerText: m[2], ownerAt: th.at, day: opts && opts.day };
    } else if (m && /^(agent|助手|assistant)$/i.test(m[1])) {
      if (!cur) { n += 1; cur = { turnId: prefix + '-' + n, ownerText: '' }; }
      cur.agentReply = (cur.agentReply ? cur.agentReply + '\n' : '') + m[2];
      if (th.at && !cur.replyAt) cur.replyAt = th.at;
    } else if (cur) {
      cur.agentReply = (cur.agentReply ? cur.agentReply + '\n' : '') + s;
    }
  });
  flush();
  return { ok: true, 轮次: out.length, 带时分秒: timed, 新增: out.filter(x => x.added).length, 更新: out.filter(x => x.updated).length, rows: out.map(x => x.册) };
}

/**
 * 补对话账（2026-12-06 主人令「隔几轮说一次补对话账就能补齐，别手工逐轮贴」）。
 * 输入＝一份「上下文原文」文本（agent 把当前上下文里还看得见的对话逐字倒进去，追加式）：
 *   每行形如 `[2026-12-06 00:25:11] 主人：…` / `[…] 助手：…`，或裸的 `主人：…`。
 * 本函数只做机械活：读该文件 → backfill（幂等：已有不动、缺的补、按窗分册）→ 报账册现状。
 * 逐字铁律由 backfill/writeTurn 保证（不摘要、不改写）；agent 倒进去的是什么就落什么。
 * 诚实边界：上下文裁掉的轮次原文不在此文件里 ⇒ catchup 补不到，报告会显示"仍缺"，
 * 需主人从界面贴原文追加进该文件再跑一次。
 */
const CATCHUP_REL = '.tmp/对话账-上下文原文.txt';
function catchup(opts) {
  opts = opts || {};
  const root = opts.root || ROOT;
  const file = opts.file || path.join(root, CATCHUP_REL);
  if (!fs.existsSync(file)) {
    return { ok: false, why: '上下文原文文件不存在：' + CATCHUP_REL
      + '（把当前上下文里看得见的对话逐字倒进去，格式 `[时:分:秒] 主人：…`）' };
  }
  const text = fs.readFileSync(file, 'utf8');
  const prefix = opts.turnPrefix || ('catchup-' + localDay());
  /* 2026-12-06 修：生产不传 root 给 backfill，writeTurn 用默认 BASE(docs/_机器账本/对话账)；
     传 root=仓根会把册写到 <仓根>/<日期>/ 丢掉 BASE 前缀(实测 bug)。
     仅夹具(opts.root 显式)才透传 root 做隔离。 */
  /* 2026-12-06 修：env 必须透传给 backfill，否则写轮用 process.env 的 window、报缺用 opts.env 的，
     两边 window 不一致 ⇒ 缺答复检测永远读空（自证抓出）。 */
  const bOpts = { turnPrefix: prefix, window: opts.window, host: opts.host, day: opts.day, env: opts.env || process.env };
  if (opts.root) bOpts.root = opts.root;
  const r = backfill(text, bOpts);
  /* 2026-12-06 修：catalog 不传 root（生产用默认 BASE），传仓根会读空分册；仅夹具透传。 */
  const cat = opts.root ? catalog({ root: root }) : catalog();
  /* 2026-12-06 主人令「记教训不如做成能力」：补账只补一半（有原话无答复）过去靠我自觉，
     实测会偷懒。现在机器自己扫本窗册，把「有原话无答复」的轮次列成 缺答复 清单，
     main 见清单给 exit=3（部分完成）——不靠记得，靠机器当场逼着补完。 */
  const id = identity(opts.env || process.env, opts);
  const all = readAll({ window: id.window }, opts.root);
  const halfDone = all.filter(function (row) {
    return row.ownerText && String(row.ownerText).trim() && !(row.agentReply && String(row.agentReply).trim());
  }).map(function (row) {
    return { turnId: row.turnId, ownerClock: row.ownerClock || '', 册: row._分册, 原话: String(row.ownerText).slice(0, 40) };
  });
  return { ok: r.ok, 上下文文件: CATCHUP_REL, 回填: { 轮次: r.轮次, 新增: r.新增, 更新: r.更新 },
    账册分册: cat, 缺答复: halfDone,
    部分完成: halfDone.length > 0,
    诚实边界: '上下文裁掉的轮次不在原文文件里，补不到；须主人贴原文追加后重跑。缺答复轮次非完成态，须补 [时刻] 助手：… 再跑。' };
}

/**
 * 落账后自动查上一轮缺口（2026-12-06 主人令：掐断的运行那段对话可能没入账）。
 * 只读扫本窗账册，列「有原话无答复」的半截轮次——不凭记忆、不靠 agent 记得跑查漏。
 * 机器边界：看不到上下文里被裁掉的原文，只能报缺口；补原文仍是 agent 把看得见的逐字倒进来。
 */
function scanGaps(window, root) {
  const rows = readAll({ window: window }, root);
  const half = rows.filter(function (r) {
    return r.ownerText && String(r.ownerText).trim() && !(r.agentReply && String(r.agentReply).trim());
  });
  return half.map(function (r) {
    return { turnId: r.turnId, ownerClock: r.ownerClock || '', 册: r._分册,
      原话: String(r.ownerText).slice(0, 40) };
  });
}

function catalog(opts) {
  const rows = readAll({}, opts && opts.root);
  const by = {};
  rows.forEach(r => {
    const k = [r.day, r.host, r.window].join('/');
    if (!by[k]) by[k] = { 日: r.day, 软件: r.host, 窗口: r.window, 轮次: 0, 册: r._分册 };
    by[k].轮次 += 1;
  });
  return Object.keys(by).sort().map(k => by[k]);
}

function selfCheck() {
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dialogue-hub-'));
  const env = { CLIENT_INFO_PRODUCT_NAME: 'WorkBuddy', WORKBUDDY_APP_VERSION: '5.11.3', CODEBUDDY_SESSION_ID: 'session-A' };
  const opt = { root: dir, env: env };
  const t = [];
  const ck = (n, f) => { let ok = false, why = ''; try { ok = f() === true; } catch (e) { why = e.message; } t.push([n, ok, why]); };
  ck('识别软件+窗口不编造', () => { const i = identity(env, {}); return i.host === 'workbuddy' && i.window === 'session-A'; });
  ck('分册路径含日期/软件/窗口', () => { const i = identity(env, {}); const p = bookPath(i, '2026-12-05', dir); return /2026-12-05/.test(p) && /workbuddy/.test(p) && /session-A/.test(p); });
  ck('精确计时字段', () => {
    const a = '2026-12-05T10:00:00.000Z', b = '2026-12-05T10:00:03.500Z';
    const r = writeTurn({ turnId: 't1', ownerText: '测试', ownerAt: a, replyAt: b }, opt);
    return r.ok && r.row.elapsedMs === 3500 && !!r.row.ownerClock;
  });
  ck('幂等：同轮重复写不新增', () => {
    const r1 = writeTurn({ turnId: 't2', ownerText: '同一句', ownerAt: '2026-12-05T11:00:00.000Z' }, opt);
    const r2 = writeTurn({ turnId: 't2', ownerText: '同一句', ownerAt: '2026-12-05T11:00:00.000Z' }, opt);
    return r1.added && r2.updated && readAll({}, dir).filter(x => x.turnId === 't2').length === 1;
  });
  ck('不同窗口分册不串台', () => {
    writeTurn({ window: 'session-B', turnId: 't3', ownerText: '另一窗', ownerAt: '2026-12-05T12:00:00.000Z' }, opt);
    const a = catalog(opt).filter(x => x.窗口 === 'session-A'), b = catalog(opt).filter(x => x.窗口 === 'session-B');
    return a.length === 1 && b.length === 1 && a[0].册 !== b[0].册;
  });
  ck('模糊检索命中+门槛', () => {
    writeTurn({ turnId: 't4', ownerText: '把对话账做成跨软件通用的分册管理', agentReply: '已做', ownerAt: '2026-12-05T13:00:00.000Z' }, opt);
    const hit = search('跨软件通用对话账', { root: dir, top: 5 });
    return hit.length >= 1 && hit[0].matched.length >= 2;
  });
  ck('查漏补缺只报缺不伪造时刻', () => {
    const g = fillGaps(opt);
    const rows = readAll({}, dir);
    const forged = rows.filter(r => r.计时可信 !== '实时' && r.replyAt && r.replyAt === r.ownerAt && r.elapsedMs === 0);
    return g.ok && forged.length === 0 && typeof g.缺计时轮次 === 'number';
  });
  ck('同轮换时刻回填只更新不追加（查漏补缺）', () => {
    const t1 = writeTurn({ turnId: 'fix-1', ownerText: '同一句', ownerAt: '2026-12-05T20:00:00.000' }, opt);
    const t2 = writeTurn({ turnId: 'fix-1', ownerText: '同一句', ownerAt: '2026-12-05T20:05:00.000' }, opt);
    return t1.added && t2.updated && readAll({}, dir).filter(x => x.turnId === 'fix-1').length === 1;
  });
  ck('UTC的Z时刻转本地clock不串时区', () => {
    const c = clockOf('2026-12-05T15:36:18.278Z');
    return c === localClock(new Date('2026-12-05T15:36:18.278Z'));
  });
  ck('本地时刻串直接截不偏移', () => clockOf('2026-12-05T23:36:18.000') === '23:36:18');
  ck('回溯带时分秒用真时刻', () => {
    const r = backfill('[23:05:12] 主人：带时刻的一句\n[23:05:15] agent：回了', Object.assign({}, opt, { turnPrefix: 'timed' }));
    const hit = readAll({}, dir).filter(x => x.turnId === 'timed-1')[0];
    return r.带时分秒 === 1 && hit && hit.计时可信 === '回溯带时分秒' && /23:05:12/.test(hit.ownerClock) && hit.elapsedMs === 3000;
  });
  ck('技术代号B+可被检索（主人举例）', () => {
    const t = termsOf('发版 B+');
    if (!t.ascii.includes('b+')) return false;
    writeTurn({ turnId: 'bp', ownerText: '发版的 B+ 稳定指针方案', agentReply: '查到了', ownerAt: '2026-12-05T20:30:00.000' }, opt);
    const hit = search('发版 B+', { root: dir, top: 5 });
    return hit.length >= 1 && hit.some(x => x.matched.includes('b+'));
  });
  ck('backfill带day写到指定日不串今天', () => {
    const r = backfill('[08:00:00] 主人：昨天的一句\n[08:00:10] 助手：昨天回的',
      Object.assign({}, opt, { turnPrefix: 'byday', day: '2026-12-04' }));
    const hit = readAll({}, dir).filter(x => x.turnId === 'byday-1');
    return r.轮次 === 1 && hit.length === 1 && hit[0].day === '2026-12-04' && /2026-12-04/.test(hit[0]._分册);
  });
  ck('回溯补账解析主仆轮次', () => {
    const r = backfill('主人：第一句\nagent：回复一\n主人：第二句\nagent：回复二', Object.assign({}, opt, { turnPrefix: 'bf' }));
    return r.轮次 === 2 && r.新增 === 2;
  });
  ck('夹具不写真账', () => !String(bookPath(identity(env, {}), localDay(), dir)).startsWith(BASE));
  ck('本轮累计只取一次，下轮按原号补终值，异号和缺证不顶替',()=>{
    let key='a',calls=0;
    const meter={activeTurn:()=>key,control:id=>{
      calls++;return {turnId:id==='current'?key:id,state:id==='current'?'partial':'complete',
        startedAt:1,requests:id==='current'?1:2,tokens:id==='current'?13:21};
    }};
    const one={turnId:'one',ownerAt:new Date(1000).toISOString()},two={turnId:'two'};
    attachTokens([],one,'open',meter);
    attachTokens([one],one,'reply',meter);
    if(calls!==1 || one.tokenUsage.tokens!==13)return false;
    key='b';
    attachTokens([one],two,'open',meter);
    const missing={turnId:'none'};
    attachTokens([one,two],missing,'reply',meter);
    return one.tokensAtReply.tokens===13 && one.tokenUsage.tokens===21 && one.tokenUsage.state==='complete'
      && two.controlTurn==='b' && missing.tokenUsage.state==='unavailable' && !('tokens' in missing.tokenUsage);
  });
  /* 2026-12-06 主人令「补对话账机器化」：catchup 一键回填 + 幂等 + 空文件拒。 */
  ck('catchup 空原文文件拒绝（不伪造空账）', () => {
    const noFile = path.join(dir, 'none.txt');
    const r = catchup({ file: noFile, root: dir, env: env });
    return !r.ok && /不存在/.test(r.why);
  });
  ck('catchup 一键回填幂等（两跑不重复、逐字不摘要）', () => {
    const f = path.join(dir, 'ctx.txt');
    fs.writeFileSync(f, '[00:25:11] 主人：补对话账机器化测试\n[00:25:20] 助手：好的逐字回填', 'utf8');
    const r1 = catchup({ file: f, root: dir, env: env, turnPrefix: 'cu' });
    const hit1 = readAll({}, dir).filter(x => /^cu-/.test(x.turnId));
    const r2 = catchup({ file: f, root: dir, env: env, turnPrefix: 'cu' });
    const hit2 = readAll({}, dir).filter(x => /^cu-/.test(x.turnId));
    return r1.ok && r2.ok && hit1.length === 1 && hit2.length === 1
      && /补对话账机器化测试/.test(hit1[0].ownerText) && /00:25:11/.test(hit1[0].ownerClock);
  });
  ck('catchup 报缺答复：只补原话不算完成，补上答复后缺口消失（教训做成能力）', () => {
    const f = path.join(dir, 'half.txt');
    fs.writeFileSync(f, '[00:30:00] 主人：只给原话的一轮', 'utf8');
    const r1 = catchup({ file: f, root: dir, env: env, turnPrefix: 'half' });
    const hasGap = r1.部分完成 && Array.isArray(r1.缺答复) && r1.缺答复.some(x => /只给原话/.test(x.原话));
    fs.writeFileSync(f, '[00:30:00] 主人：只给原话的一轮\n[00:30:10] 助手：现在答复也补上了', 'utf8');
    const r2 = catchup({ file: f, root: dir, env: env, turnPrefix: 'half' });
    /* 只断言本次 half-1 轮不再缺答复——夹具 dir 里其它自证轮可能本就无答复，不算本能力失败。 */
    const noGap = !r2.缺答复.some(x => x.turnId === 'half-1');
    return hasGap && noGap;
  });
  ck('scanGaps 落账后自动报半截轮：有原话无答复才报，补齐即消失', () => {
    const gdir = path.join(dir, 'scan-gaps');
    fs.mkdirSync(gdir, { recursive: true });
    const genv = Object.assign({}, env, { TENONRAIL_DIALOGUE_WINDOW: 'scan-window' });
    writeTurn({ turnId: 'gap-half', ownerText: '掐断前只剩原话的一轮', ownerAt: '2026-12-06T01:28:00.000' },
      { window: 'scan-window', root: gdir, env: genv });
    const before = scanGaps('scan-window', gdir);
    writeTurn({ turnId: 'gap-half', agentReply: '掐断后补上的答复', replyAt: '2026-12-06T01:29:00.000' },
      { window: 'scan-window', root: gdir, env: genv });
    const after = scanGaps('scan-window', gdir);
    return before.some(x => x.turnId === 'gap-half') && !after.some(x => x.turnId === 'gap-half');
  });
  return { ok: t.every(x => x[1]), checks: t };
}

function val(a, k) { const x = a.find(v => v.indexOf('--' + k + '=') === 0); return x ? x.slice(k.length + 3) : ''; }
function readFile(p) { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return ''; } }

function main() {
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0] + (c[2] ? '：' + c[2] : '')));
    process.exit(r.ok ? 0 : 1);
  }
  if (a.indexOf('--identify') >= 0) {
    const i = identity(process.env, { host: val(a, 'host'), window: val(a, 'window') });
    console.log(JSON.stringify(Object.assign(i, { 分册: bookPath(i, localDay()) }), null, 2));
    return;
  }
  if (a.indexOf('--catalog') >= 0) { console.log(JSON.stringify(catalog(), null, 2)); return; }
  if (a.indexOf('--fill-gaps') >= 0) {
    const r = fillGaps();
    console.log(JSON.stringify({ 总轮次: r.总轮次, 缺计时轮次: r.缺计时轮次, 明细: r.明细.slice(0, 20) }, null, 2));
    return;
  }
  const qi = a.indexOf('--search');
  if (qi >= 0 || val(a, 'search')) {
    const q = qi >= 0 ? (a[qi + 1] || '') : val(a, 'search');
    const hits = search(q, { top: Number(val(a, 'top') || 5) });
    console.log(JSON.stringify({ 问: q, 命中: hits.length, hits: hits }, null, 2));
    return;
  }
  if (a.indexOf('--open') >= 0 || a.indexOf('--reply') >= 0) {
    const turn = val(a, 'turn') || ('turn-' + Date.now());
    const txt = readFile(val(a, 'text')) || val(a, 'text-inline') || '';
    const isOpen = a.indexOf('--open') >= 0;
    const actionsRaw = readFile(val(a, 'actions'));
    let actions = actionsRaw;
    try { const p = JSON.parse(actionsRaw); if (Array.isArray(p)) actions = p; } catch (e) {}
    /* 2026-12-05 踩坑：--reply 曾把 --at 误写进 ownerAt，覆盖回溯真时刻还把可信度改成"实时"。
       open 才写 ownerAt；reply 只写 replyAt/endAt，绝不碰发话时刻。 */
    const o = { turnId: turn, host:val(a,'host'), window:val(a,'window'),
      meterPhase:isOpen?'open':'reply', ownerText: isOpen ? txt : undefined, agentReply: isOpen ? undefined : txt,
      actions: isOpen ? undefined : actions,
      ownerAt: isOpen ? (val(a, 'at') || undefined) : undefined,
      day: val(a, 'day') || undefined,
      replyAt: isOpen ? undefined : (val(a, 'at') || undefined),
      endAt: val(a, 'end') || undefined };
    const r = writeTurn(o, { window: val(a, 'window'), host: val(a, 'host') });
    console.log((r.ok ? '[对话账馆] OK ' : '[对话账馆] 拒 ') + (r.added ? '新增' : '更新') + ' ' + r.册 + ' 轮次=' + r.row.turnId);
    if(!isOpen)console.log('[对话账馆] '+tokenLine(r.row.tokenUsage));
    /* 2026-12-06 主人令：落账后自动查本窗半截轮（掐断/漏答复），不靠 agent 记得跑查漏。
       只读、零副作用；机器看不到被裁原文，只报缺口，补仍是 agent 逐字倒。 */
    try {
      const gaps = scanGaps(r.row.window);
      if (gaps.length) console.log('[对话账馆] ⚠ 本窗有 ' + gaps.length + ' 轮缺答复：'
        + gaps.map(function (g) { return g.turnId + '(' + g.ownerClock + ')'; }).join('、')
        + '——把上下文里看得见的逐字倒进 ' + CATCHUP_REL + ' 再跑 --catchup');
    } catch (eGap) { /* 扫账失败不挡落账，缺口靠 --fill-gaps 兜底 */ }
    return;
  }
  if (a.indexOf('--backfill') >= 0) {
    const r = backfill(readFile(val(a, 'from')), { turnPrefix: val(a, 'turn-prefix'), window: val(a, 'window'), host: val(a, 'host'), day: val(a, 'day') || undefined });
    console.log(JSON.stringify({ ok: r.ok, 轮次: r.轮次, 新增: r.新增, 更新: r.更新, 册: [...new Set(r.rows)] }, null, 2));
    return;
  }
  if (a.indexOf('--catchup') >= 0) {
    const r = catchup({ file: readFile(val(a, 'file')) ? val(a, 'file') : undefined,
      turnPrefix: val(a, 'turn-prefix'), window: val(a, 'window'), host: val(a, 'host'), day: val(a, 'day') || undefined });
    console.log(JSON.stringify(r, null, 2));
    if (r.部分完成) {
      console.error('[补账机] 部分完成：' + r.缺答复.length + ' 轮只有主人原话、没有答复——不是完成态。'
        + '把逐字答复按 `[时刻] 助手：…` 追加进 ' + CATCHUP_REL + ' 再跑一次。');
    }
    process.exit(!r.ok ? 2 : r.部分完成 ? 3 : 0);
  }
  console.log('对话账馆 · 跨软件通用对话账');
  console.log('  --identify                          识别软件/窗口/分册');
  console.log('  --open --turn=<id> --text=<原话文件> [--at=<ISO>]');
  console.log('  --reply --turn=<id> --text=<回复文件> [--actions=<动作文件>] [--at=<回复ISO>] [--end=<结束ISO>]（自动记本轮 token，正文末尾 {{本轮用量}} 可替换为实测行）');
  console.log('  --backfill --from=<对话文本> [--turn-prefix=<前缀>]  回溯补账（幂等）');
  console.log('  --catchup  一键补齐：读 .tmp/对话账-上下文原文.txt（逐字倒进去的对话）→ 幂等回填 → 报账册现状；exit 3＝有轮只有原话没答复（部分完成，须补 [时刻] 助手：… 再跑）');
  console.log('  --search "<模糊问题>" [--top=N]  模糊检索');
  console.log('  --catalog                           列分册；--fill-gaps 查漏补缺');
  console.log('  --self-check');
}

// 受理时间不冒充宿主消息发出时间。逐字原话仍由分册统一写入。
function requestRef(row) {
  return {host:row.host,window:row.window,day:row.day,turnId:row.turnId,at:row.ownerAt,
    project:row.requestScope?.project,taskId:row.requestScope?.taskId,
    sha256:crypto.createHash('sha256').update(row.ownerText).digest('hex')};
}
function acceptRequest(text,scope,opts={}) {
  if (typeof text!=='string' || !text.trim() || !scope?.project || typeof scope.taskId!=='string')
    throw Error('缺原请求或项目范围');
  const id=identity(opts.env);
  const turnId='request-'+crypto.randomUUID();
  const result=writeTurn({host:id.host,window:id.window,turnId,requestScope:scope,ownerText:text,
    计时来源:'中控受理'}, {root:opts.dialogueRoot,env:opts.env});
  if (!result.ok || result.row.ownerText!==text) throw Error('原话未入账');
  return requestRef(result.row);
}
function requestSource(ref,opts={},cache=new Map()) {
  const safe=v=>typeof v==='string' && /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,47}$/.test(v);
  if (!ref || !safe(ref.host) || !safe(ref.window) || ref.window==='unclaimed'
      || !/^\d{4}-\d\d-\d\d$/.test(ref.day) || !/^request-[a-f0-9-]{36}$/.test(ref.turnId)
      || !Number.isFinite(Date.parse(ref.at))) throw Error('缺可回读的真实来源窗口、消息或时刻');
  const file=bookPath(ref,ref.day,opts.dialogueRoot);
  if (!cache.has(file)) {
    const stat=fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink!==1 || path.relative(file,fs.realpathSync(file))) throw Error('原话分册路径不符');
    const rows=new Map();
    for (const line of fs.readFileSync(file,'utf8').split(/\r?\n/).filter(Boolean)) {
      const row=JSON.parse(line);
      if (!row.turnId?.startsWith('request-')) continue;
      if (rows.has(row.turnId)) throw Error('原话轮次重复');
      rows.set(row.turnId,row);
    }
    cache.set(file,rows);
  }
  const row=cache.get(file).get(ref.turnId);
  if (!row || row.spike!=='turn:'+ref.turnId || row.计时可信!=='中控受理'
      || !require('node:util').isDeepStrictEqual(requestRef(row),ref)) throw Error('原话、项目、任务或时间不能互证');
  return row.ownerText;
}
module.exports = { identity, bookPath, writeTurn, readAll, readBook, fillGaps, search, backfill, catchup, catalog, spike, localDay, localClock, clockOf, stamp, selfCheck,
  acceptRequest,requestSource };
if (require.main === module) main();
