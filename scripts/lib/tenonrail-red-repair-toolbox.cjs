#!/usr/bin/env node
'use strict';
/**
 * 修红器工具箱：类型目录 +  ingest + Agent 召唤 + promote
 * 进化机固定零件；可执行步绑定在 tenonrail-red-repair-machine 的 handlers 上。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const TOOLBOX_REL = 'regression/manifests/red-repair-toolbox.json';
const TOOLBOX_JSON = path.join(ROOT,TOOLBOX_REL);
const inbox = require('./tenonrail-summon-inbox.cjs');
const AGENT_TICKET = inbox.TICKET;
const AGENT_QUEUE = inbox.QUEUE;
const writerScope = inbox.scopeOf;
const ticketPathFor = inbox.ticketFor;
const CHAIN_REDS = path.join(ROOT, 'regression', 'manifests', 'ship-chain-reds.json');
const EVENT_LEDGER = path.join(ROOT, 'docs', 'wip', '_进化机事件账.jsonl');

const OBSERVATIONS_REL = '.tenonrail/red-repair-observations.jsonl';

function observations(root = ROOT) {
  try {
    return fs.readFileSync(path.join(root,OBSERVATIONS_REL),'utf8').split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function appendObservation(entry, root = ROOT) {
  const file = path.join(root,OBSERVATIONS_REL);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.appendFileSync(file,JSON.stringify(entry)+'\n',{encoding:'utf8',flush:true});
}

function projectObservations(body, root = ROOT) {
  const types = new Map((body.types || []).map(type=>[type.id,type]));
  for (const row of observations(root)) {
    for (const delta of row.counts || []) {
      const type = types.get(delta.typeId);
      if (!type || !['seen','healed','agent'].includes(delta.field) || !Number.isSafeInteger(delta.by) || delta.by <= 0) continue;
      type.stats = type.stats || {seen:0,healed:0,agent:0};
      type.stats[delta.field] = (type.stats[delta.field] || 0) + delta.by;
      if (!type.origin && delta.origin) type.origin = delta.origin;
    }
    if (row.samples?.length) body.uncategorized = (body.uncategorized || []).concat(row.samples).slice(0,50);
  }
  return body;
}

function sealLegacyCounters(root = ROOT, seal = require('./tenonrail-machine-commit.cjs').commitMachineEdit) {
  const rel = TOOLBOX_REL;
  const file = path.join(root,rel);
  const git = args=>cp.execFileSync('git',['--no-optional-locks',...args],{cwd:root,windowsHide:true});
  if (git(['diff','--cached','--name-only','--',rel]).length) throw Error('工具箱已有暂存内容，保留现场');
  const before = fs.readFileSync(file);
  const original = git(['show','HEAD:'+rel]);
  if (before.equals(original)) return {ok:true,changed:false,count:0};
  const previous = JSON.parse(original), current = JSON.parse(before);
  function policy(data) {
    const clean = structuredClone(data);
    delete clean.updatedAt;
    for (const row of clean.types || []) delete row.stats;
    return JSON.stringify(clean);
  }
  if (policy(previous)!==policy(current)) throw Error('工具箱还有配置变更，保留原件');
  const counts = [];
  for (const [index,type] of current.types.entries()) {
    for (const field of ['seen','healed','agent']) {
      const base = previous.types[index].stats?.[field] || 0;
      const value = type.stats?.[field] || 0;
      if (!Number.isSafeInteger(value) || value < base) throw Error('工具箱运行计数冲突，保留原件');
      if (value > base) counts.push({typeId:type.id,field,by:value-base});
    }
    if (Object.keys(type.stats || {}).some(key=>!['seen','healed','agent'].includes(key))) throw Error('存在未知运行计数');
  }
  if (!counts.length) throw Error('工具箱没有新增运行计数');
  if (!fs.readFileSync(file).equals(before) || !git(['show','HEAD:'+rel]).equals(original)) {
    throw Error('工具箱前像已变化，保留原件');
  }
  require('./tenonrail-machine-ledger.cjs').record(root,'apply',rel,
    {machine:'tenonrail-red-repair-toolbox',why:'red-repair-baseline',reason:'核对 Git 目录定义不变，封存原有运行计数'});
  const receipt = seal({files:[rel],message:'修红：封存现有历史运行计数基准'});
  if (!receipt.ok || !receipt.sha || !git(['show','HEAD:'+rel]).equals(before)) {
    return {ok:false,why:receipt.why || receipt.out || '没有运行计数基准的 Git 回执'};
  }
  return {ok:true,changed:true,count:counts.reduce((sum,row)=>sum+row.by,0),sha:receipt.sha};
}

function load(root = ROOT) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root,TOOLBOX_REL), 'utf8'));
  } catch (e) {
    return { schema: 1, types: [], uncategorized: [] };
  }
}

function save(body) {
  body.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(TOOLBOX_JSON), { recursive: true });
  fs.writeFileSync(TOOLBOX_JSON, JSON.stringify(body, null, 2) + '\n', 'utf8');
}

function compileMatch(pat) {
  try { return new RegExp(pat, 'i'); } catch (e) { return null; }
}

/**
 * @param {object} handlers map handlerId -> { run(ctx), verify(ctx) }
 */
function buildPrograms(handlers) {
  const tb = load();
  const h = handlers || {};
  return (tb.types || []).filter(function (t) {
    return !t.agentOnly && (t.methods || []).length;
  }).map(function (t) {
    const methods = (t.methods || []).map(function (m) {
      const bind = h[m.handler];
      if (!bind) return null;
      return {
        id: m.id,
        label: m.label,
        run: bind.run,
        verify: bind.verify,
      };
    }).filter(Boolean);
    const re = compileMatch(t.match);
    if (!re || !methods.length) return null;
    return {
      id: t.id,
      priority: Number(t.priority) || 50,
      match: re,
      methods: methods,
      meta: { zone: t.zone, origin: t.origin },
    };
  }).filter(Boolean).sort(function (a, b) { return b.priority - a.priority; });
}

function classifyBlob(blob, programs) {
  const list = programs || buildPrograms({});
  let best = null;
  list.forEach(function (p) {
    if (!p.match.test(blob)) return;
    if (!best || p.priority > best.priority) best = p;
  });
  return best;
}

function classifyTypeId(blob, tb) {
  const body = tb || load();
  let hit = null;
  (body.types || []).forEach(function (t) {
    const re = compileMatch(t.match);
    if (re && re.test(blob)) {
      if (!hit || (Number(t.priority) || 0) > (Number(hit.priority) || 0)) hit = t;
    }
  });
  return hit;
}

function bumpStat(typeId, field, root = ROOT) {
  if (!['seen','healed','agent'].includes(field) || !(load(root).types || []).some(type=>type.id===typeId)) return;
  appendObservation({at:new Date().toISOString(),counts:[{typeId,field,by:1}]},root);
}

/* 2026-11-25（主人问「为什么没喊到你」）：单子必须带**当轮链账指纹**。
   旧单写的是修前的红文本，看的人会当成「早已修完」而忽略——这就是我漏掉它的直接原因。
   收件箱读到指纹与当前链账不符 ⇒ 视为过期单（不再当待办）。 */
function chainFingerprint() {
  try {
    const raw = require('fs').readFileSync(require('path').join(ROOT, 'regression', 'manifests', 'ship-chain-reds.json'), 'utf8');
    const j = JSON.parse(raw);
    const texts = (j.reds || []).map(function (r) {
      return String(r.step || '') + '|' + String(r.gate || '') + '|' + ((r.causes || []).map(function (c) { return String(c.text || ''); }).join('；'));
    }).join('\n');
    return require('crypto').createHash('sha1').update(String(j.head || '') + '\n' + texts).digest('hex').slice(0, 12);
  } catch (e) { return ''; }
}

function writeAgentTicket(row) {
  const lines = [
    '# 修红器立刻修',
    '',
    '写稿机填空图纸同形：机器步法已尽，这一格由**本对话监督会话 Agent**当轮修完。',
    '禁止回主人「只能人修 / 等你敲代码」。修完：施工口自证 → commit → `node scripts/tenonrail-red-repair-machine.cjs --ack`。',
    '',
    '- 时刻：' + (row.at || ''),
    '- 来源：' + (row.source || ''),
    '- 闸：' + (row.gate || ''),
    '- 类型：' + (row.typeId || '未覆盖'),
    '- 原因：' + (row.reason || ''),
    '- 已试步法：' + ((row.triedMethods || []).join('、') || '无'),
    '- 处方：' + (row.prescription || '无'),
    '- 账指纹：' + chainFingerprint(),
    ...(row.fingerprint ? ['- 召唤指纹：' + row.fingerprint] : []),
    '',
    '## 红文本',
    '',
    '```',
    String(row.blob || '').slice(0, 1500),
    '```',
    '',
  ];
  const tpath = ticketPathFor();   /* 2026-11-24：修单按窗分域，A 窗的红不点亮 B 窗的闸 */
  fs.mkdirSync(path.dirname(tpath), { recursive: true });
  fs.writeFileSync(tpath, lines.join('\n'), 'utf8');
  return AGENT_TICKET;
}

function readAgentTicket() {
  try {
    const t = fs.readFileSync(ticketPathFor(), 'utf8').trim();
    return t || '';
  } catch (e) { return ''; }
}

function closeTicket(action, note) {
  const scope = inbox.scopeOf();
  const ticket = ticketPathFor(scope);
  let text;
  try { text = fs.readFileSync(ticket, 'utf8'); }
  catch (error) { return { ok: false, why: '修单无法读取：' + error.code }; }
  const listed = new Set(Array.from(text.matchAll(/^- 召唤指纹：([\w.-]+)\s*$/gm), match => match[1]));
  let rows;
  try { rows = inbox.readRows({ strict: true }); }
  catch (error) { return { ok: false, why: '召唤账无法读取：' + (error.code || error.message) }; }
  const outstanding = inbox.pendingFor(rows, scope, -Infinity);
  const members = outstanding.filter(row => listed.has(inbox.fpOf(row)));
  if (members.some(member => member.source === 'release-close')) {
    return { ok: false, why: '发版红须由同一任务的后继发版核验线上回执，保留原修单' };
  }
  for (const member of members) {
    const written = require('./tenonrail-machine-books.cjs').append('summon',
      { at: new Date().toISOString(), action, fingerprint: inbox.fpOf(member), scope, note }, { projectAfterTotal: true });
    if (!written.ok) return { ok: false, why: '召唤回执写入未完成，保留修单以便重试' };
  }
  try {
    if (fs.readFileSync(ticket, 'utf8') !== text) return { ok: false, why: '修单已变更，保留新单' };
    fs.unlinkSync(ticket);
  } catch (error) { return { ok: false, why: '修单移除失败：' + error.code }; }
  return { ok: true, note, ackedAll: members.length, fingerprint: members[0] ? inbox.fpOf(members[0]) : '' };
}

function ackAgentTicket(note) {
  return closeTicket('ack', note || 'acked');
}

const DISMISS_KINDS = /等(主人|人)?拍板|拍板补料|补料|等待.*(输入|事实|确认)|产品决定|语义槽.*待|非机器\s*bug|误召唤|重复召唤/;

/** 纯判定（零副作用）：dismiss 原因是否属"非机器 bug"白名单。判据可直接变异自证。 */
function isDismissable(why) { return DISMISS_KINDS.test(String(why || '').trim()); }

function dismissAgentTicket(why) {
  const reason = String(why || '').trim();
  if (!reason) return { ok: false, why: 'dismiss 必须给原因（为什么这不是机器 bug）' };
  if (!isDismissable(reason)) {
    return { ok: false, why: 'dismiss 原因不属「非机器 bug」白名单（等拍板/补料/产品决定/误召唤）；真 bug 请走 --ack --guard --class --why，不许用 dismiss 绕过防红门槛' };
  }
  const closed = closeTicket('dismiss', reason);
  return closed.ok ? { ...closed, dismissed: true, removed: true, reason } : closed;

}

function appendAgentSummon(entry) {
  const cryptoX = require('crypto');
  /* 2026-11-24（主人问「209 条怎么会这么多」「撤单是不是没生效」）：
     两个真 bug：
       ① 有 65 条召唤**没带 fingerprint**，收件箱按 `at+blob` 派生 ⇒ 每次派生都不一样 ⇒ ack 永远配不上；
       ② 同一条红被反复喊，一次一行，攒成 209 行。
     修：fingerprint 一律由 `typeId|blob` **稳定派生**（与时间无关），并且**同一 fingerprint 有未 ack 的就只更新 lastAt，不再追行**。
     另加 scope（窗名），让召唤按窗分域。 */
  const typeIdX = String(entry.typeId || '');
  const blobX = String(entry.blob || '');
  const stableFp = String(entry.fingerprint || '').trim()
    || ('fp-' + cryptoX.createHash('sha1').update(typeIdX + '|' + blobX).digest('hex').slice(0, 10));
  const scope = String(entry.scope || inbox.scopeOf());
  const cutoff = Date.now() - Number(process.env.TENONRAIL_SUMMON_INBOX_HOURS || 2) * 3600 * 1000;
  const previous = inbox.pendingFor(inbox.readRows({ strict: true }), scope, cutoff)
    .find(row => inbox.fpOf(row) === stableFp);
  if (previous) return previous;
  const row = {
    at: new Date().toISOString(),
    summon: '监督会话按本轮运行账接续修复',
    doc: 'docs/参考/鲁班锁-修红器工具箱与Agent钩子-2026-11-21.md',
    ...entry,
    fingerprint: stableFp,
    scope,
  };
  const written = require('./tenonrail-machine-books.cjs').append('summon', row, { projectAfterTotal: true });
  if (!written.ok) throw new Error('修红召唤回执未完整写入');
  bumpStat(entry.typeId || '', 'agent');
  /* 2026-12-01 废立刻修单模式：同上，召唤只留 summon.jsonl 账，不写盘上修单文件。 */
  return row;
}

function summonForRed(opts) {
  const o = opts || {};
  const blob = String(o.blob || '');
  const tb = load();
  const type = classifyTypeId(blob, tb);
  /* force：步法还在，但这条红解析不出套件名，再跑只会「未点名套件」。必须把红文本交给监督。 */
  if (!o.force && type && !type.agentOnly && (type.methods || []).length) {
    return { summoned: false, why: '仍有机器步法可试' };
  }
  const row = appendAgentSummon({
    fingerprint: o.fingerprint || '',
    blob: blob.slice(0, 2000),
    typeId: type ? type.id : null,
    triedMethods: o.triedMethods || [],
    reason: o.reason || (type && type.agentOnly ? 'agent-only-type' : 'no-program-match'),
    /* 2026-11-22：静态 types 没写处方时，读「修好即自动收」的 cap 处方（防红之后自动加的那条）。 */
    prescription: (function () {
      if (type && type.prescription) return type.prescription;
      try {
        const cap = require('./tenonrail-red-repair-prevent.cjs').loadCap();
        const row = cap && cap.byType && type ? cap.byType[type.id] : null;
        if (row && row.prescription) {
          return '步法 ' + (row.prescription.methodId || '?') + '（' + String(row.prescription.hint || '').slice(0, 160) + '）';
        }
      } catch (eCap) { /* 读不到不挡召唤 */ }
      return '';
    })(),
    gate: o.gate || '',
    source: o.source || 'repair',
  });
  return { summoned: true, row: row };
}

/** 近 N 小时：归并 clean + 链红 + 事件账 → 更新 stats / uncategorized */
function ingest(opts) {
  const o = opts || {};
  const hours = Number(o.hours) || 72;
  const since = Date.now() - hours * 3600 * 1000;
  const tb = load();
  const seen = {};
  const counts = new Map(), samples = [];
  let policyChanged = false;

  function touch(blob, src) {
    if (!blob || seen[blob]) return;
    seen[blob] = 1;
    const t = classifyTypeId(blob, tb);
    if (t) {
      const delta = counts.get(t.id) || {typeId:t.id,field:'seen',by:0,origin:src};
      delta.by++;
      counts.set(t.id,delta);
    } else if (samples.length<50) {
      samples.push({at:new Date().toISOString(),sample:blob.slice(0,240),source:src});
    }
  }
  try {
    const cleanReds = require('./tenonrail-clean-reds.cjs');
    const light = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'manifests', 'ci-clean-smoke.json'), 'utf8'));
    const g = cleanReds.groupReds(light);
    g.groups.forEach(function (grp) {
      const r = cleanReds.ruleOf(grp.key);
      touch((grp.samples[0] || '') + ' ' + grp.key + ' ' + (r && r.kind || ''), 'clean-reds:' + grp.key);
    });
  } catch (eCl) { /* */ }

  try {
    const chain = JSON.parse(fs.readFileSync(CHAIN_REDS, 'utf8'));
    (chain.reds || []).forEach(function (r) {
      if (r.at && Date.parse(r.at) < since) return;
      const blob = [r.message].concat(r.causeSummary || []).join(' | ');
      touch(blob, 'ship-chain');
    });
  } catch (eCh) { /* */ }

  try {
    const lines = fs.readFileSync(EVENT_LEDGER, 'utf8').trim().split(/\r?\n/).filter(Boolean);
    lines.forEach(function (ln) {
      let ev;
      try { ev = JSON.parse(ln); } catch (e) { return; }
      if (ev.at && Date.parse(ev.at) < since) return;
      if (ev.action !== 'red-repair' && ev.action !== 'catch' && ev.action !== 'settle') return;
      touch(String(ev.how || '') + ' ' + String(ev.gate || '') + ' ' + String(ev.signal || ''), 'evolution-ledger');
    });
  } catch (eEv) { /* */ }

  /* 融入近3天工作：处方库 auto 类登记为类型注记（不重复造类） */
  try {
    const presc = require('./tenonrail-red-prescriptions.cjs');
    (presc.PRESCRIPTIONS || []).forEach(function (p) {
      if (!p.auto) return;
      const t = (tb.types || []).filter(function (x) { return x.id === p.id; })[0];
      if (t && !t.prescriptionLinked) {
        t.prescriptionLinked = p.id;
        policyChanged = true;
        t.origin = (t.origin || '') + '；处方库 ' + p.id;
      }
    });
  } catch (eP) { /* */ }

  if (policyChanged) save(tb);
  if (counts.size || samples.length) {
    appendObservation({at:new Date().toISOString(),counts:Array.from(counts.values()),samples});
  }
  try {
    require('./tenonrail-red-repair-prevent.cjs').syncToolboxPreventKeys();
  } catch (eSync) { /* */ }
  const report = projectObservations(tb);
  return {
    types: (report.types || []).length,
    uncategorized: (report.uncategorized || []).length,
    hours: hours,
  };
}

function promote(opts) {
  const o = opts || {};
  const typeId = String(o.typeId || '');
  const method = {
    id: String(o.methodId || ('agent-' + Date.now())),
    label: String(o.label || 'Agent 登记修法'),
    handler: String(o.handler || ''),
    verify: String(o.verify || 'rerun-suite'),
    addedBy: 'agent',
    at: new Date().toISOString(),
  };
  if (!typeId || !method.handler) return { ok: false, out: '缺 typeId 或 handler' };
  const tb = load();
  let t = (tb.types || []).filter(function (x) { return x.id === typeId; })[0];
  if (!t) {
    t = {
      id: typeId,
      label: o.typeLabel || typeId,
      priority: Number(o.priority) || 30,
      match: String(o.match || '.'),
      zone: 'machine',
      origin: 'Agent --promote',
      methods: [],
      stats: { seen: 0, healed: 0, agent: 0 },
    };
    tb.types.push(t);
  }
  if (t.agentOnly) t.agentOnly = false;
  t.methods = t.methods || [];
  if (t.methods.filter(function (m) { return m.id === method.id; })[0]) {
    return { ok: false, out: 'methodId 已存在' };
  }
  t.methods.push(method);
  if (o.match) t.match = String(o.match);
  const pkey = String(o.preventKey || o.prevent || '');
  if (pkey) {
    t.preventKey = pkey;
    const tbPrev = tb.prevention || (tb.prevention = {});
    if (!tbPrev[pkey] && o.preventHint) tbPrev[pkey] = String(o.preventHint);
  } else if (!t.preventKey && (tb.prevention || {})[typeId]) {
    t.preventKey = typeId;
  }
  save(tb);
  return { ok: true, out: '已扩展 ' + typeId + ' 步法 ' + method.id
    + (t.preventKey ? '；防红 key=' + t.preventKey : '（警告：未绑 preventKey）') };
}

function catalogText() {
  const tb = projectObservations(load());
  const L = [];
  L.push('=== 修红器工具箱（schema ' + tb.schema + '）===');
  (tb.methodology || []).forEach(function (line, i) { L.push((i + 1) + '. ' + line); });
  L.push('');
  L.push('来源：' + (tb.sources || []).join('；'));
  L.push('');
  (tb.types || []).forEach(function (t) {
    const steps = (t.methods || []).map(function (m) { return m.id; }).join(' → ') || '（Agent-only）';
    L.push(String(t.priority).padStart(3) + ' | ' + t.id.padEnd(28) + ' | ' + String(t.zone).padEnd(8)
      + ' | ' + steps);
    L.push('      match: ' + t.match);
    if (t.origin) L.push('      来历: ' + t.origin);
    if (t.stats) L.push('      统计: seen=' + t.stats.seen + ' healed=' + t.stats.healed + ' agent=' + t.stats.agent);
  });
  if ((tb.uncategorized || []).length) {
    L.push('');
    L.push('未分类样本 ' + tb.uncategorized.length + '（ingest 写入，promote 后可消）');
    tb.uncategorized.slice(0, 5).forEach(function (u) { L.push('  · ' + u.sample); });
  }
  L.push('');
  L.push('Agent 队列：' + AGENT_QUEUE);
  return L.join('\n');
}

function pendingAgentCount() {
  try {
    const t = fs.readFileSync(AGENT_QUEUE, 'utf8').trim();
    return t ? t.split(/\r?\n/).filter(Boolean).length : 0;
  } catch (e) { return 0; }
}

module.exports = {
  ROOT: ROOT,
  TOOLBOX_JSON: TOOLBOX_JSON,
  AGENT_QUEUE: AGENT_QUEUE,
  AGENT_TICKET: AGENT_TICKET, ticketPathFor: ticketPathFor, writerScope: writerScope,
  load: load,
  save: save,
  buildPrograms: buildPrograms,
  classifyBlob: classifyBlob,
  classifyTypeId: classifyTypeId,
  isDismissable: isDismissable,
  bumpStat: bumpStat,
  projectObservations,
  sealLegacyCounters,
  summonForRed: summonForRed,
  appendAgentSummon: appendAgentSummon,
  ingest: ingest,
  promote: promote,
  catalogText: catalogText,
  pendingAgentCount: pendingAgentCount,
  writeAgentTicket: writeAgentTicket,
  readAgentTicket: readAgentTicket,
  ackAgentTicket: ackAgentTicket,
  dismissAgentTicket: dismissAgentTicket,
};