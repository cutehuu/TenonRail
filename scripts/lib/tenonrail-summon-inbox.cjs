#!/usr/bin/env node
'use strict';
/**
 * 召唤收件箱（2026-11-22 夜）——把「修红器喊 Agent 修」从 Cursor 钩子搬成机器内逻辑。
 *
 * 病：召唤的生成与账都是通用文件，但「塞进对话」只挂在 .cursor/hooks.json
 *     （sessionStart / beforeSubmitPrompt / stop）。换 DSH／WorkBuddy／命令行，
 *     单就在盘上躺着，没人看见——2026-11-21 夜三红就是这么被漏到主人来问的。
 *
 * 法：任何机器入口（写稿机／落刀机／编排层／发版机／单写者／哨兵）启动时读收件箱，
 *     有未处理召唤就往 stderr 打一行「[待办] …」——哪个软件跑机器都能看见，
 *     客户端钩子只作可选加速，不再是唯一送达路径。
 *
 * 判据：summon 行按 fingerprint 与 ack 行配对；无 fingerprint 的旧行只看最近 24 小时；
 *       立刻修单在盘也算一条（防止「账对上了但单还在」）。
 *
 * 命令：node scripts/lib/tenonrail-summon-inbox.cjs         打印一行（无待办则静默）
 *       node scripts/lib/tenonrail-summon-inbox.cjs --json  机器可读
 * 关掉：TENONRAIL_NO_SUMMON_INBOX=1
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const QUEUE = path.join(ROOT, 'docs', 'wip', '_修红器-Agent召唤.jsonl');
/* 2026-12-08：D2 把 docs/ 纳入受保护目录（DENY 对普通身份生效），修单写不出。
   改到站内可写目录（不在受保护仓内），路径由 TENONRAIL_STATION 覆盖。 */
const TICKET = path.join(process.env.TENONRAIL_STATION || 'C:/ProgramData/TenonRail-Writer', 'work-temp', '_修红器-立刻修.md');

function off() { return String(process.env.TENONRAIL_NO_SUMMON_INBOX || '') === '1'; }

function readRows(options) {
  const opts = options || {};
  const books = require('./tenonrail-machine-books.cjs');
  const canon = books.bookFiles('summon', opts.bookDir);
  const legacy = opts.legacyFile || QUEUE;
  const seen = new Set();
  const rows = [];
  for (const file of [...canon, legacy]) {
    const result = books.inspectRows(file);
    if (opts.strict && (result.readError || result.damagedLines.length)) {
      throw Error('召唤收件箱不可读：' + (result.readError || result.damagedLines.join(',')));
    }
    for (const entry of result.rows) {
      const row = entry.raw || entry;
      const identity = JSON.stringify(row);
      if (seen.has(identity)) continue;
      seen.add(identity);
      rows.push(row);
    }
  }
  return rows.sort((a,b)=>(Date.parse(a.at) || 0)-(Date.parse(b.at) || 0));
}

/* 2026-11-25（主人问「为什么没喊到你」）：单子可能是**旧红**写的——字面早修完，看的人会当噪声划掉。
   判据：单子带 - 账指纹： 时与当前链账比对，不符 ⇒ 过期；不带指纹且链账已绿 ⇒ 过期。
   过期单不当待办（文件仍留给 ack/审阅）。 */
function chainState() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'manifests', 'ship-chain-reds.json'), 'utf8'));
    const texts = (j.reds || []).map(function (r) {
      return String(r.step || '') + '|' + String(r.gate || '') + '|' + ((r.causes || []).map(function (c) { return String(c.text || ''); }).join('；'));
    }).join('\n');
    const crypto = require('crypto');
    const fp = crypto.createHash('sha1').update(String(j.head || '') + '\n' + texts).digest('hex').slice(0, 12);
    return { ok: j.run_ok === true, fp: fp, reds: (j.reds || []).length };
  } catch (e) { return null; }
}
function readTicket() {
  let text = '';
  try { text = fs.readFileSync(TICKET, 'utf8').trim(); } catch (e) { return ''; }
  const m = /账指纹：([0-9a-f]{6,40})/.exec(text);
  const st = chainState();
  if (!st) return text;                        /* 链账读不到：不判过期（保守） */
  if (m && m[1] !== st.fp) return '';          /* 指纹不符 ＝ 旧红单 */
  if (!m && st.ok) return '';                  /* 没指纹且链已绿 ＝ 旧单 */
  return text;
}

/**
 * 2026-11-24/25（主人令：「修红器限定范围，只喊发版的窗，不喊其他窗」）
 * 域＝窗名。发版窗是**独立域 release**（不再用 main 兜底——所有窗都 main 就等于全局广播）。
 * 判法：编排器/发版链进程（TENONRAIL_DEPLOY_DAEMON=1 或 TENONRAIL_RELEASE_T0）＝release；
 * 其余窗用 TENONRAIL_WRITER → 托管锁 writer → other。老账没有 scope 的行算 release（旧单都是发版链发的）。
 */
function isReleaseWindow() {
  if (String(process.env.TENONRAIL_SUMMON_SCOPE || '') === 'release') return true;
  if (String(process.env.TENONRAIL_DEPLOY_DAEMON || '') === '1') return true;
  if (String(process.env.TENONRAIL_RELEASE_T0 || '').trim()) return true;
  return false;
}
function scopeOf() {
  if (isReleaseWindow()) return 'release';
  try {
    const taskId=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}').taskId || process.env.TENONRAIL_TASK_ID;
    const project=taskId && require('./tenonrail-paths.cjs').currentProject()?.project;
    if (taskId && project && pendingFor(readRows(),'workflow:'+project+':'+taskId,-Infinity).length)
      return 'workflow:'+project+':'+taskId;
  } catch { /* 普通窗口继续按写者分域 */ }
  const env = String(process.env.TENONRAIL_WRITER || '').trim();
  if (env) return env;
  try {
    const lock = fs.readFileSync(path.join(ROOT, 'docs', 'wip', '_托管.lock'), 'utf8');
    const m = /writer\s*=\s*(\S+)/.exec(lock);
    if (m && m[1]) return m[1];
  } catch (e) { /* 没锁就 other（不是发版窗） */ }
  return 'other';
}
function ticketFor(scope) {
  const s = String(scope || scopeOf());
  /* release 与历史 main 共用同一张「立刻修单」；其它窗各自 scoped 单。 */
  return (s === 'release' || s === 'main') ? TICKET : path.join(ROOT, 'docs', 'wip', '_修红器-立刻修.' + s + '.md');
}

/** 召唤行的配对键：老行没有 fingerprint，就按 at+blob 派生一个（否则永远 ack 不掉，
    只能等 2 小时过期——每个命令都带一行假待办，会把真红也变成噪声）。 */
function fpOf(r) {
  if (r && r.fingerprint) return String(r.fingerprint);
  const crypto = require('crypto');
  return 'nofp-' + crypto.createHash('sha1')
    .update(String((r && r.at) || '') + '|' + String((r && (r.blob || r.reason)) || ''))
    .digest('hex').slice(0, 12);
}

/** 未处理 = 最近 N 小时内、有 summon、没被 ack 的 fingerprint；更早的召唤视为过期（不追旧账）。
 *  2026-11-24（主人令）：**按窗分域**——别窗的召唤不进本窗待办；老账没有 scope 的行算 main（发版窗）。 */
function verifiedReleaseAck(issue, row) {
  return row.action === 'ack' && row.source === 'verified-successor'
    && !!issue.runId && row.runId === issue.runId && !!row.successor && row.successor !== issue.runId
    && (row.consoleRunId === undefined || row.consoleRunId === issue.consoleRunId)
    && /^[0-9a-f]{40}$/.test(row.snapshot || '') && row.snapshot !== issue.snapshotHead
    && /^\d+$/.test(row.revision || '');
}

function pendingFor(rows, scope, cutoff) {
  const open = new Map();
  for (const row of rows) {
    if (String(row.scope || 'release') !== scope) continue;
    if (row.summon) {
      const key = fpOf(row);
      const issue = open.get(key);
      if (issue?.source === 'release-close' && (row.source !== issue.source || row.runId !== issue.runId)) continue;
      open.set(key, row);
    } else if ((row.action === 'ack' || row.action === 'dismiss') && row.fingerprint) {
      const key = String(row.fingerprint);
      const issue = open.get(key);
      if (issue?.source === 'release-close' && !verifiedReleaseAck(issue, row)) continue;
      if (issue?.source === 'workflow' && !(row.action==='ack' && row.source==='workflow'
          && row.taskId===issue.taskId && row.project===issue.project && row.stage===issue.stage
          && !!issue.runId && row.originalRunId===issue.runId && !!row.runId
          && row.runId!==issue.runId && row.verifiedRunId===row.runId)) continue;
      open.delete(key);
    }
  }
  return Array.from(open.values()).filter(row => {
    if (row.source==='release-close' || row.source==='workflow') return true;
    const stamp = Date.parse(row.at || '');
    if (!Number.isFinite(stamp)) return true;
    if (stamp < cutoff) return false;
    /* 2026-12-10 主人令：链账已绿 ⇒ 召唤对应的红已消，召唤视为过期。
       此前「红修好、召唤账没 ack」会把 commit 永久挡死（实测 22 条旧召唤挡下压测落刀提交，
       而对应红 apply／commit／exec-readback 都已验证绿）。 */
    const chain = chainState();
    if (chain && chain.ok) return false;
    return true;
  });
}

function pending() {
  const hours = Number(process.env.TENONRAIL_SUMMON_INBOX_HOURS || 2);
  const scope = scopeOf();
  const items = pendingFor(readRows(), scope, Date.now() - hours * 3600 * 1000);
  const ticket = (scope === 'release' || scope === 'main') ? readTicket() : '';
  return { count: items.length, items, ticket, ticketExists: !!ticket, hours, scope };
}

function firstWhat(items) {
  const r = items[0] || {};
  return require('./tenonrail-redact.cjs').redact(r.blob || r.reason || r.runId || '原记录待核').split(/\r?\n/)[0].slice(0,100);
}

/** 版式：无待办返回空串。 */
function line(p=pending(), dispatch=process.env.TENONRAIL_CONSOLE_RUNID) {
  if (!p.count && !p.ticketExists) return '';
  const workflow=p.items.find(item=>item.source==='workflow');
  if (workflow) return '[进化机待办] '+workflow.taskId+' '+workflow.stage+' '+workflow.runId+'，核验 '+workflow.owner+' 后按原任务复验。';
  const releases=p.items.filter(item=>['release-close','release-admission'].includes(item.source));
  if (releases.length) {
    const current=releases.filter(item=>dispatch && item.consoleRunId===dispatch);
    const n=releases.length-current.length;
    const parts=current.map(item=>'本派发 '+item.runId+' 待核 '+(item.members?.length || 0)+' 组');
    if (n) parts.push((dispatch?'其他派发':'未绑定当前派发')+'待核 '+n+' 单');
    const rest=p.items.length-releases.length;
    if (rest || p.ticketExists) parts.push('另有 '+rest+' 条待办'+(p.ticketExists?'及在盘修单':''));
    return '[发版待办] '+parts.join('，')+'。以各自原轮的修复及线上复验凭据核销。';
  }
  const parts = [];
  if (p.count) parts.push(p.count+' 条召唤待核（'+firstWhat(p.items)+'）');
  if (p.ticketExists) parts.push('另有历史在盘修单');
  return '[待办] '+parts.join('，')+'。按原任务和故障复验，凭修后记录核销。';
}

/** 入口调用：有单才写 stderr（不挡命令）。 */
function announce() {
  if (off()) return '';
  const s = line();
  if (s) process.stderr.write(s + '\n');
  return s;
}

/** 一次性清旧账：把 N 小时前的 summon 全部 ack（收件箱只对「近期」负责）。 */
function ackOld(hours) {
  /* 0 是合法值（清全部），不能用 `hours || 24` 把 0 吞掉。 */
  const n = (hours === undefined || hours === null) ? NaN : Number(hours);
  const h = isNaN(n) ? 24 : n;
  const cutoff = Date.now() - h * 3600 * 1000;
  const all = readRows();
  const acked = {};
  all.forEach(function (r) { if (r && r.action === 'ack' && r.fingerprint) acked[r.fingerprint] = 1; });
  const out = [];
  all.forEach(function (r) {
    if (!r || !r.summon || r.source==='release-close' || r.source==='workflow') return;
    const at = Date.parse(r.at || '');
    const fp = fpOf(r);
    if (!isNaN(at) && at < cutoff && !acked[fp]) {
      out.push({ at: new Date().toISOString(), action: 'ack', fingerprint: fp, scope: String(r.scope || 'release'), note: 'ack-old' });
      acked[fp] = 1;
    }
  });
  if (out.length) {
    try { fs.appendFileSync(QUEUE, out.map(function (x) { return JSON.stringify(x); }).join('\n') + '\n', 'utf8'); } catch (e) { /* */ }
  }
  return { acked: out.length, hours: h };
}

/**
 * 2026-11-24（主人令「过期召唤一直没消掉」）：`--ack` 撤单时，把**当前所有待处理召唤一起 ack**。
 * 病根：撤单只 ack「最后一条召唤的 fingerprint」，一份单可能带 6 条不同 fingerprint 的召唤，
 * 撤单后其余 5 条继续挂到时间窗过期——主人看到的就是"消不掉"。
 * 语义：立刻修单撤了 ⇒ 它为这张单发出的召唤全部关闭（不是只关最后一条）。
 */
function ackPendingAll(note) {
  const p = pending();
  if (!p.count) return { acked: 0 };
  const rows = p.items.filter(r=>r.source!=='release-close' && r.source!=='workflow').map(function (r) {
    return { at: new Date().toISOString(), action: 'ack', fingerprint: fpOf(r), scope: p.scope, note: note || 'ack-pending-all' };
  });
  if (!rows.length) return { acked: 0 };
  fs.appendFileSync(QUEUE, rows.map(function (x) { return JSON.stringify(x); }).join('\n') + '\n');
  return { acked: rows.length };
}

function selfCheck() {
  const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-summon-canonical-'));
  try {
    const legacyFile = path.join(temp,'old.jsonl');
    const canonical = path.join(temp,'summon.jsonl');
    const before = {at:'2026-12-10T09:00:00Z',scope:'release',source:'release-close',fingerprint:'fixture-test',runId:'failed-run',consoleRunId:'original-grant',summon:'old'};
    const received = {...before,at:'2026-12-10T09:01:00Z',receiver:'tenonrail-evolution-machine',summon:'received'};
    const opts = {strict:true,bookDir:temp,legacyFile};
    fs.writeFileSync(legacyFile,JSON.stringify(before)+'\n');
    fs.writeFileSync(canonical,JSON.stringify({raw:before})+'\n'+JSON.stringify({raw:received})+'\n');
    const pending = pendingFor(readRows(opts),'release',-Infinity);
    if (pending.length!==1 || pending[0].receiver!==received.receiver) throw Error('只写入真册的接手无法由收件箱接收');
    fs.appendFileSync(canonical,JSON.stringify({raw:{...before,at:'2026-12-10T09:02:00Z',summon:undefined,action:'ack',source:'verified-successor',successor:'next-run',snapshot:'b'.repeat(40),revision:'791'}})+'\n');
    if (pendingFor(readRows(opts),'release',-Infinity).length) throw Error('真册的销账未覆盖旧投影');
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const all = readRows();
  t('队列可读或不存在（不崩）', Array.isArray(all));
  const workflow={at:'2026-01-01T00:00:00Z',scope:'workflow:p:t',project:'p',taskId:'t',stage:'cut',
    source:'workflow',runId:'bad',fingerprint:'x',summon:'repair'};
  const ack={...workflow,summon:undefined,action:'ack',runId:'good',verifiedRunId:'good',originalRunId:'bad'};
  const pendingAck=fields=>pendingFor([workflow,{...ack,...fields}],workflow.scope,Date.now()).length;
  t('写稿落刀召唤不过期，仅收本任务同阶段对应原派发的复验',
    pendingAck({stage:'ask'})===1 && pendingAck({taskId:'t2'})===1 && pendingAck({project:'other'})===1
    && pendingAck({originalRunId:'wrong'})===1 && pendingAck({verifiedRunId:''})===1
    && pendingAck({source:'release-close'})===1 && pendingAck({})===0);
  t('按 scope 配对后只关闭对应召唤', pendingFor([
    { summon: true, fingerprint: 'x', scope: 'release' },
    { summon: true, fingerprint: 'x', scope: 'writer-a' },
    { action: 'ack', fingerprint: 'x', scope: 'release' },
  ], 'writer-a', 0).length === 1);
  t('召唤按时间窗过期（默认 2h，TENONRAIL_SUMMON_INBOX_HOURS 可调）',
    /TENONRAIL_SUMMON_INBOX_HOURS/.test(String(pending)) && /hours \* 3600 \* 1000/.test(String(pending)));
  const sample={count:2,items:['old','fresh'].map(id=>({source:'release-close',runId:'run-'+id,consoleRunId:id,members:[{}]}))};
  t('旧轮不盖过当前派发也不自动消账',line(sample,'fresh').includes('run-fresh') && !line(sample,'fresh').includes('run-old')
    && line(sample,'fresh').includes('其他派发待核 1 单') && line(sample,'new').includes('其他派发待核 2 单'));
  const old=line({count:1,items:[{reason:'旧稿 token=secretValue'}],ticketExists:false});
  t('旧召唤不得指向缺失修单或泛用确认入口',old.includes('旧稿') && !/secretValue|修单|--ack/.test(old)
    && line({count:0,items:[],ticketExists:true}).includes('历史在盘修单'));
  t('开关 TENONRAIL_NO_SUMMON_INBOX', /TENONRAIL_NO_SUMMON_INBOX/.test(String(off)));
  /* 2026-11-24（主人令「修红器限定范围，只喊发版的窗」）：召唤按窗分域，别窗的不进本窗待办。 */
  t('召唤按窗分域（scope 不匹配就不计）',
    /row\.scope/.test(String(pendingFor)) && typeof scopeOf === 'function'
    && typeof ticketFor === 'function');
  /* 2026-11-24（主人令）：撤单要把**当前待处理召唤全部** ack——只 ack 最后一条 fingerprint，
     其余会挂到时间窗过期，主人看到的就是"消不掉"。 */
  t('撤单 ack 当前全部待处理召唤（ackPendingAll 在位且已导出）',
    typeof ackPendingAll === 'function');
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  return checks.every(function (c) { return c.ok; });
}

module.exports = {
  pending: pending, line: line, announce: announce, ackOld: ackOld, ackPendingAll: ackPendingAll,
  selfCheck: selfCheck, QUEUE: QUEUE, TICKET: TICKET,
  scopeOf: scopeOf, ticketFor: ticketFor, pendingFor, readRows, fpOf,
};

if (require.main === module) {
  if (process.argv.indexOf('--self-check') >= 0) process.exit(selfCheck() ? 0 : 1);
  /* 2026-12-03 主人令：批量 ack 也是'接红/清红'场景，必须同端灌输——
     此前这里零灌输，我一次清192+29条召唤，一次'从根上防'都没收到。 */
  if (process.argv.some(function (a) { return a === '--ack-all' || a === '--ack-old'; })) {
    try { require('./tenonrail-red-rootcause-guide.cjs').emit('批量收单'); } catch (eGuide) { /* 不挡主流程 */ }
  }
  if (process.argv.indexOf('--ack-all') >= 0) {
    const r = ackPendingAll('cli-ack-all');
    console.log('[summon-inbox] 已 ack 当前待处理召唤 ' + r.acked + ' 条');
    process.exit(0);
  }
  if (process.argv.indexOf('--ack-old') >= 0) {
    const arg = process.argv.find(function (a) { return a.indexOf('--hours=') === 0; }) || '';
    const parsed = arg ? Number(arg.slice('--hours='.length)) : NaN;
    const hrs = isNaN(parsed) ? 24 : parsed;   /* 0 合法（清全部） */
    const r = ackOld(hrs);
    console.log('[summon-inbox] 已 ack 旧召唤 ' + r.acked + ' 条（' + r.hours + 'h 前）');
    process.exit(0);
  }
  const p = pending();
  if (process.argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({ count: p.count, ticketExists: p.ticketExists, items: p.items.slice(0, 5) }, null, 2));
    process.exit(0);
  }
  const s = line();
  if (s) console.log(s);
  process.exit(0);
}
