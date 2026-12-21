'use strict';
/**
 * 补对话账机（宿主会话原文 → 对话账）
 *
 * 存在理由：对话账靠 agent 每轮手调 dialogue-hub，漏了没人知道（2026-12-06 断了 125 轮）。
 * 本机直读宿主会话原文（zstd 多帧），把主人原话逐字补进对话账，幂等、可重跑。
 *
 * 三个阶段（对应两个身份）：
 *   --collect   读会话原文 → work-temp/dialogue-turns.json  （需读 DSH_HOME，通常须 Administrator）
 *   --apply     读导出的轮次 → 写对话账（幂等）              （需写 docs/_机器账本，通常须 TenonRailWriter）
 *   --report    只报缺口：会话几轮、账里已有几轮、差多少（不写任何东西）
 *
 * 其他开关：
 *   --session=<id>   指定会话（默认 DSH_SESSION_ID）
 *   --all            本 cwd 下所有会话都补
 *   --window=<名>     指定对话账分册（默认由 hub 按 cwd 认窗）
 *   --since=<ISO>    只补该时刻之后的轮
 *   --dry-run        与 --apply 同，但只统计不落盘
 *   --self-check     自检
 *
 * 设计纪律：
 *   1) 只认 user/message 且 source.kind==='user'（逐字原话）；系统注入消息一律不收。
 *   2) 幂等按 turnId：同一轮重跑只更新不新增。
 *   3) 读与写分两个身份，不把 Administrator 的写权限当正路。
 *   4) 失败必须报出具体轮次，不许静默吞。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const DSH_HOME = process.env.DSH_HOME || path.join(process.env.USERPROFILE || '', '.dsh');
const SESSIONS = path.join(DSH_HOME, 'sessions');
/* 导出件必须放在两种身份都能读写的公共位置（工位 work-temp），不能用 ROOT 的上级。 */
const TURNS = process.env.DIALOGUE_TURNS
  || path.join(process.env.ProgramData || 'C:\\ProgramData', 'TenonRail-Writer', 'work-temp', 'dialogue-turns.json');
const HUB = path.join(__dirname, 'lib', 'tenonrail-dialogue-hub.cjs');

function arg(name, dflt) {
  const hit = process.argv.find(x => x === '--' + name || x.startsWith('--' + name + '='));
  if (!hit) return dflt;
  const eq = hit.indexOf('=');
  return eq > 0 ? hit.slice(eq + 1) : true;
}
function has(name) {
  return process.argv.some(x => x === '--' + name || x.startsWith('--' + name + '='));
}

/* ---------- 会话文件：zstd 逐帧追加 ---------- */
function readZstdFrames(file) {
  const b = fs.readFileSync(file);
  const M = [0x28, 0xb5, 0x2f, 0xfd];
  const pos = [];
  for (let i = 0; i + 3 < b.length; i++) {
    if (b[i] === M[0] && b[i + 1] === M[1] && b[i + 2] === M[2] && b[i + 3] === M[3]) pos.push(i);
  }
  if (!pos.length) throw new Error('不是 zstd 多帧文件：' + file);
  const parts = [];
  let bad = 0;
  for (let k = 0; k < pos.length; k++) {
    const end = (k + 1 < pos.length) ? pos[k + 1] : b.length;
    try { parts.push(zlib.zstdDecompressSync(b.subarray(pos[k], end))); } catch (e) { bad++; }
  }
  return { text: Buffer.concat(parts).toString('utf8'), frames: pos.length, bad };
}

function textOf(content) {
  return (content || []).filter(c => c && c.type === 'text').map(c => String(c.text || '')).join('\n');
}

/** 从一份会话原文抽出逐轮记录（只认主人原话） */
function extractTurns(sessionFile) {
  const { text, frames, bad } = readZstdFrames(sessionFile);
  const rows = text.split(/\r?\n/).filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  const turns = [];
  let cur = null;
  for (const r of rows) {
    if (r.type === 'user/message' && r.data && r.data.source && r.data.source.kind === 'user') {
      const t = textOf(r.data.content);
      if (!t.trim()) continue;
      cur = { at: new Date(r.time).toISOString(), ownerText: t, reply: [], actions: [] };
      turns.push(cur);
    } else if (cur) {
      if (r.type === 'assistant/message') {
        const t = textOf(r.data && r.data.message && r.data.message.content);
        if (t.trim()) cur.reply.push(t);
      } else if (r.type === 'tool/call') {
        const n = r.data && r.data.name;
        if (n) cur.actions.push(n);
      }
    }
  }
  turns.forEach(t => { t.actions = Array.from(new Set(t.actions)); });
  return { turns, frames, bad, rows: rows.length };
}

/* ---------- 会话定位 ---------- */
function listSessions() {
  const out = [];
  if (!fs.existsSync(SESSIONS)) return out;
  for (const dir of fs.readdirSync(SESSIONS)) {
    const sub = path.join(SESSIONS, dir);
    let st;
    try { st = fs.statSync(sub); } catch (e) { continue; }
    if (!st.isDirectory()) continue;
    for (const s of fs.readdirSync(sub)) {
      const f = path.join(sub, s, 'session.v4.jsonl.zstd');
      if (!fs.existsSync(f)) continue;
      let m;
      try { m = fs.statSync(f); } catch (e) { continue; }
      out.push({ cwdKey: dir, id: s, file: f, mtime: m.mtimeMs, size: m.size });
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out;
}

function cwdKeyOf(cwd) {
  return '--' + String(cwd || '').replace(/[:\\/]+/g, '-').replace(/-+$/, '') + '--';
}

function pickSessions() {
  const all = listSessions();
  const key = cwdKeyOf(ROOT);
  const mine = all.filter(x => x.cwdKey === key);
  if (has('all')) return mine;
  const want = arg('session');
  if (want) {
    const hit = all.find(x => x.id === want);
    if (!hit) throw new Error('找不到会话：' + want);
    return [hit];
  }
  const envId = process.env.DSH_SESSION_ID;
  if (envId) {
    const hit = all.find(x => x.id === envId);
    if (hit) return [hit];
  }
  if (mine.length) return [mine[0]];
  throw new Error('本 cwd 下一个会话都找不到：' + key);
}

/* ---------- 写账 ---------- */
function applyTurns(turns, opts) {
  const hub = require(HUB);
  let ok = 0, fail = 0, skipped = 0;
  const failures = [];
  const since = opts.since ? new Date(opts.since).getTime() : 0;
  for (const t of turns) {
    if (since && new Date(t.at).getTime() < since) { skipped++; continue; }
    const turnId = 'session-' + (opts.sessionId || 'x') + '-t' + t.at.replace(/[-:.TZ]/g, '');
    if (opts.dryRun) { ok++; continue; }
    const r = hub.writeTurn({
      turnId,
      ownerText: t.ownerText,
      agentReply: t.reply.join('\n').slice(0, 6000),
      actions: t.actions,
      ownerAt: t.at,
      replyAt: t.at,
    }, { window: opts.window });
    if (r && r.ok !== false) ok++;
    else { fail++; failures.push({ at: t.at, why: (r && r.why) || '未知' }); }
  }
  return { ok, fail, skipped, failures };
}

/* ---------- 主流程 ---------- */
function main() {
  if (has('self-check')) {
    const checks = [
      ['zstd 解压可用', typeof zlib.zstdDecompressSync === 'function'],
      ['会话目录存在', fs.existsSync(SESSIONS)],
      ['对话账馆可 require', (() => { try { require(HUB); return true; } catch (e) { return false; } })()],
    ];
    let allOk = true;
    for (const [n, v] of checks) { console.log((v ? '  [OK] ' : '  [!!] ') + n); if (!v) allOk = false; }
    console.log(allOk ? 'SELF-CHECK GREEN' : 'SELF-CHECK RED');
    process.exit(allOk ? 0 : 1);
  }

  /* 只有 --report/--collect 需要读宿主会话；--apply 只读导出件，不碰会话目录（两身份分工）。 */
  if (has('report') || has('collect')) {
    const sessions = pickSessions();
    const bag = [];
    for (const s of sessions) {
      let r;
      try { r = extractTurns(s.file); }
      catch (e) { console.error('[补账机] 读取失败 ' + s.id + '：' + e.message); continue; }
      console.log('[补账机] ' + s.id + '  帧=' + r.frames + ' 坏帧=' + r.bad + ' 行=' + r.rows + ' 主人轮次=' + r.turns.length);
      for (const t of r.turns) bag.push(Object.assign({ sessionId: s.id }, t));
    }
    if (has('report')) { console.log('[补账机] 合计可补轮次=' + bag.length + '（只报不写）'); return; }
    fs.mkdirSync(path.dirname(TURNS), { recursive: true });
    fs.writeFileSync(TURNS, JSON.stringify(bag), 'utf8');
    console.log('[补账机] 已导出 ' + bag.length + ' 轮 → ' + TURNS + '（' + fs.statSync(TURNS).size + ' bytes）');
    if (!has('apply')) return;
  }

  if (has('apply')) {
    const bag = JSON.parse(fs.readFileSync(TURNS, 'utf8'));
    const bySession = {};
    for (const t of bag) (bySession[t.sessionId] = bySession[t.sessionId] || []).push(t);
    let totalOk = 0, totalFail = 0, totalSkip = 0;
    for (const sid of Object.keys(bySession)) {
      const r = applyTurns(bySession[sid], {
        sessionId: sid, window: arg('window'), since: arg('since'), dryRun: has('dry-run'),
      });
      totalOk += r.ok; totalFail += r.fail; totalSkip += r.skipped;
      console.log('[补账机] ' + sid + '  成功=' + r.ok + ' 失败=' + r.fail + ' 跳过=' + r.skipped);
      r.failures.slice(0, 5).forEach(f => console.error('    失败 ' + f.at + ' :: ' + f.why));
    }
    console.log('[补账机] 合计 成功=' + totalOk + ' 失败=' + totalFail + ' 跳过=' + totalSkip);
    process.exit(totalFail ? 2 : 0);
  }

  console.log('补对话账机');
  console.log('  --collect   读宿主会话原文 → ' + TURNS);
  console.log('  --apply     读导出的轮次 → 写对话账（幂等）');
  console.log('  --report    只报缺口，不写');
  console.log('  --all / --session=<id>  选会话');
  console.log('  --window=<名>  --since=<ISO>  --dry-run  --self-check');
  console.log('身份：--collect 须能读 ' + SESSIONS + '；--apply 须能写 docs\\_机器账本');
}

if (require.main === module) main();
module.exports = { extractTurns, readZstdFrames, listSessions, applyTurns };
