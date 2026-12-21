#!/usr/bin/env node
'use strict';
/**
 * 对话账自动落账器（2026-12-20 主人令：对话账自动落，换窗口说继续无缝衔接）。
 *
 * 为什么不另造账：机器侧 dialogue-hub 早有 writeTurn（幂等认窗落账）+ fillGaps（检漏）。
 * 缺的是一个让每轮落账省事、且能强制检漏的入口。本件是薄壳，复用那些能力，不另起体系。
 *
 * 用法：
 *   --turn-id=<id> --turn=<原话|@文件> [--reply=<回复|@文件>] [--actions=<...>]  落一笔（幂等）
 *   --check                                                                   检漏（有原话无答复）
 *   --resume [--limit=N]                                                      换窗口接续：读本窗最近逐字账
 *   --self-check                                                              判据自检
 *
 * 诚实边界：宿主不给对话正文 hook，本件不假装能自动捕获。它把"落账"从人肉拼 4 参数
 * 变成一行命令 + 机器强制检漏；原话/回复由 agent 每轮喂入（这是宿主能力边界，非本件缺陷）。
 */
const fs = require('fs');
const path = require('path');
const hub = require('./lib/tenonrail-dialogue-hub.cjs');
/* 2026-12-20 Mem0 式闭环：落账后从原话抽事实入记忆（acceptTurns），接续时召回（recallTurns）。
   抽取引擎早就在 machine-memory 里造好（从对话账原文回读防幻觉），这里只是接进每轮流程。 */
const memory = require('./lib/tenonrail-machine-memory.cjs');

// 记忆馆用 file 和 dialogueRoot 定位分册。传入隔离根时，读写与来源回查都用同一临时目录。
function memoryOptions(opt) {
  const env = opt.env || process.env;
  if (!opt.root) return { env };
  const dir = path.join(path.resolve(opt.root), '.memory');
  return { env, file: path.join(dir, '_机器记忆.jsonl'), dialogueRoot: path.join(dir, '对话账') };
}

/** 文本入参：直接给文本，或 @文件路径（读文件，逐字）。 */
function asText(v) {
  if (v == null) return '';
  const s = String(v);
  if (s.charAt(0) === '@') {
    try { return fs.readFileSync(path.resolve(s.slice(1)), 'utf8').trim(); }
    catch (e) { throw Error('读文件失败：' + s); }
  }
  return s.trim();
}

/** 一行命令落一笔账（open+reply 可同笔）。幂等：同 turnId 更新不追加。 */
function logTurn(o, opts) {
  const opt = opts || {};
  const turnId = String(o.turnId || '').trim();
  if (!turnId) return { ok: false, why: '缺 --turn-id（轮次身份，幂等键）' };
  /* 空串视为未提供——CLI 未传的参数是空串，不能覆盖 --turn/--reply。 */
  const ownerText = asText(o.turnText ? o.turnText : o.turn);
  const agentReply = asText(o.agentReply ? o.agentReply : o.reply);
  if (!ownerText) return { ok: false, why: '缺原话（--turn-text 或 --turn）' };
  const row = {
    turnId, ownerText, agentReply,
    actions: o.actions ? asText(o.actions).split(/\r?\n/).filter(Boolean) : [],
  };
  if (o.ownerAt) row.ownerAt = o.ownerAt;
  if (o.replyAt) row.replyAt = o.replyAt;
  if (o.endAt) row.endAt = o.endAt;
  const r = hub.writeTurn(row, { env: opt.env || process.env, root: opt.root });
  /* Mem0 式 add：从刚落账的逐字原话抽事实入记忆。抽取规则很严（疑问/转述/未确认都不抽），
     大部分轮次无事实是正常的；抽取失败绝不阻塞落账——落账是主，抽取是增强。 */
  let facts = { ok: false, why: '未启用抽取' };
  if (opt.extract !== false && opt.scope && opt.scope.project) {
    try {
      const scope = { project: opt.scope.project, taskId: opt.scope.taskId || turnId };
      facts = memory.acceptTurns(ownerText, scope, memoryOptions(opt));
    } catch (e) { facts = { ok: false, why: '抽取异常（落账已保留）：' + e.message }; }
  }
  return { ok: true, turnId, hasReply: !!agentReply, book: (r && r.book) || '', facts };
}

/** 检漏：本窗有原话无答复的轮次。 */
function checkGaps(opts) {
  const opt = opts || {};
  const id = hub.identity(opt.env || process.env, {});
  const rows = hub.readAll({ window: id.window }, opt.root);
  const gaps = rows.filter(function (r) {
    return r.ownerText && String(r.ownerText).trim() && !(r.agentReply && String(r.agentReply).trim());
  }).map(function (r) { return { turnId: r.turnId, 原话: String(r.ownerText).slice(0, 50) }; });
  return { ok: gaps.length === 0, window: id.window, host: id.host, 轮次: rows.length, 缺答复: gaps };
}

/** 换窗口接续：读本窗最近 N 轮逐字账，供入口钩/中控注入上下文。 */
function resume(opts) {
  const opt = opts || {};
  const id = hub.identity(opt.env || process.env, {});
  const rows = hub.readAll({ window: id.window }, opt.root);
  const n = Math.max(1, Number(opt.limit) || 6);
  const recent = rows.slice(-n).map(function (r) {
    return { turnId: r.turnId, 主人: String(r.ownerText || '').slice(0, 300),
      助手: String(r.agentReply || '').slice(0, 300), 时刻: r.ownerClock || '' };
  });
  const out = { ok: true, window: id.window, host: id.host, 总轮次: rows.length,
    最近: recent, 提示: '以上为本窗最近逐字对话；跨窗口接续以此为准，不问宿主上下文。' };
  /* Mem0 式 search：给了 --q 和 scope 就按题召回偏好/进度事实，拼进接续上下文。 */
  if (opt.q && opt.scope && opt.scope.project) {
    try {
      out.召回 = memory.recallTurns(opt.q, opt.scope, memoryOptions(opt));
    } catch (e) { out.召回 = { ok: false, why: '召回异常：' + e.message }; }
  }
  return out;
}

/** CLI 入参解析：同时认 --k=v 与 --k v（usage 写等号，命令行常写空格）。 */
function argVal(argv, k) {
  const eq = argv.find(function (a) { return a.indexOf(k + '=') === 0; });
  if (eq) return eq.slice(k.length + 1);
  const p = argv.indexOf(k); return p >= 0 ? (argv[p + 1] || '') : '';
}
function argHas(argv, k) { return argv.some(function (a) { return a === k || a.indexOf(k + '=') === 0; }); }

function selfCheck() {
  const checks = [];
  const ck = (n, ok) => checks.push({ name: n, ok: !!ok });
  const os = require('node:os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-autolog-'));
  const env = { ...process.env, CODEBUDDY_SESSION_ID: 'autolog-fixture', TENONRAIL_HOST: 'workbuddy' };
  const topts = { env, root: d };
  try {
    const a = logTurn({ turnId: 'r1', turn: '第一句原话', reply: '第一句回复' }, topts);
    const b = logTurn({ turnId: 'r1', turn: '第一句原话', reply: '第一句回复（改）' }, topts);
    ck('一行落账成功', a.ok === true && a.hasReply === true);
    ck('幂等：同轮次更新不追加', b.ok === true && checkGaps(topts).轮次 === 1);
    const emptyGaps = checkGaps(topts);
    const env2 = { ...env, CODEBUDDY_SESSION_ID: 'autolog-fixture-gap' };
    logTurn({ turnId: 'g1', turn: '只有原话' }, { env: env2, root: d });
    const g2 = checkGaps({ env: env2, root: d });
    ck('检漏：只有原话无答复的轮次被点名', emptyGaps.ok === true && g2.ok === false && g2.缺答复.length === 1);
    const r = resume(topts);
    ck('接续：能读出本窗最近逐字账', r.ok === true && r.总轮次 === 1 && /第一句回复/.test(r.最近[0].助手));
    ck('反锁：缺 turn-id 拒绝', logTurn({ turn: '无身份' }, topts).ok === false);
    ck('反锁：缺原话拒绝', logTurn({ turnId: 'r2' }, topts).ok === false);
    /* Mem0 闭环自证：带 scope 落账会调抽取；抽取异常不阻塞落账；接续带 q 会调召回。 */
    const env3 = { ...env, CODEBUDDY_SESSION_ID: 'autolog-fixture-loop' };
    const topts3 = { env: env3, root: d, scope: { project: 'fixture', taskId: 't1' } };
    const loop = logTurn({ turnId: 'L1', turn: '以后回答默认用中文', reply: '好' }, topts3);
    ck('Mem0闭环：落账带 facts 字段（抽取接口已接）', loop.ok === true && loop.facts && typeof loop.facts.ok === 'boolean');
    const source = loop.facts?.source;
    ck('带隔离根的记忆来源可从临时分册回读，沿用测试窗口', !!source
      && source.window === hub.identity(env3, {}).window
      && hub.requestSource(source, {dialogueRoot: path.join(d, '.memory', '对话账')}) === '以后回答默认用中文');
    const rLoop = resume({ ...topts3, q: '回答语言偏好' });
    ck('Mem0闭环：接续带召回字段（search 接口已接）', rLoop.ok === true && rLoop.召回 && typeof rLoop.召回.ok === 'boolean');
    ck('CLI解析：--k=v 与 --k v 都认', argVal(['--turn=中文', '--project', 'tenonrail'], '--turn') === '中文'
      && argVal(['--turn=中文', '--project', 'tenonrail'], '--project') === 'tenonrail'
      && argHas(['--self-check'], '--self-check') === true);
    ck('反锁：空串不覆盖--turn/--reply', (function () {
      const x = logTurn({ turnId: 'empty-str', turnText: '', turn: '真原话', agentReply: '', reply: '真回复' }, topts);
      const g = checkGaps(topts);
      return x.ok === true && x.hasReply === true && g.轮次 === 2;
    })());
  } finally { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* 尽力 */ } }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { asText, argVal, argHas, logTurn, checkGaps, resume, selfCheck };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const val = function (k) { return argVal(argv, k); };
  const has = function (k) { return argHas(argv, k); };
  let out;
  const scope = val('--project') ? { project: val('--project'), taskId: val('--task') } : null;
  try {
    if (has('--self-check')) {
      const r = selfCheck();
      r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
      console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
      process.exitCode = r.ok ? 0 : 1;
    } else if (has('--resume')) out = resume({ limit: val('--limit'), q: val('--q'), scope: scope });
    else if (has('--check')) out = checkGaps({});
    else if (has('--turn-id')) out = logTurn({
      turnId: val('--turn-id'), turnText: val('--turn-text') || undefined, turn: val('--turn'),
      agentReply: val('--reply') || undefined, actions: val('--actions') || undefined,
      ownerAt: val('--owner-at') || undefined, replyAt: val('--reply-at') || undefined,
      endAt: val('--end-at') || undefined,
    }, { scope: scope });
    else out = { ok: false, why: '用法：--turn-id=<id> --turn=<原话|@文件> [--reply=<回复|@文件>] [--actions=…] [--project=<项目>] [--task=<任务号>] | --check | --resume [--limit=N] [--q=<问题>] [--project=…]' };
  } catch (e) { out = { ok: false, why: e.message }; }
  if (out) {
    console.log(JSON.stringify(out, null, 2));
    if (out.ok === false) process.exitCode = 1;
  }
}
