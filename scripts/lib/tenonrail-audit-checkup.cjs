#!/usr/bin/env node
'use strict';
/**
 * 审查机 · 整机体检 + 自进化实跑（2026-11-25）
 *
 * 主人构想：口令发起整机体检 → 查近期各机器问题有没有正常自进化 → 找漏洞/新进化点
 *   → 有发现就自动喂自进化系统实跑 → 实跑发现的问题二次自进化 → 越用越好用。
 *
 * 本件是编排器，不是执行器：审查机只"读账判健康 + 分诊 + 调进化机"，
 * 不改产品、不改判据、不 commit——实跑全交进化机（分工不变）。
 *
 * 读四类账（都只读，不重跑各机 self-check）：
 *   收工账 / 复核账 / 发现状态账 / 进化机收工信号
 * 判三件事：① 近期哪些机器在闹 ② 发现有没有闭环(settle/heal) ③ 反复指纹＝新进化点
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');

const LEDGERS = {
  work: 'docs/wip/_机器收工账.jsonl',
  recheck: 'docs/wip/_审查复核账.jsonl',
  state: 'docs/wip/_审查发现状态.jsonl',
  audit: 'docs/wip/_审查报告账.jsonl',
};

function readLines(rel, file) {
  try {
    return String(fs.readFileSync(file ? (path.isAbsolute(file) ? file : path.join(ROOT, file)) : path.join(ROOT, rel), 'utf8'))
      .split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  } catch (e) { return []; }
}

// 新账只认产生端的项目。拆仓前无归属的历史账只在唯一接管且整份账无异项目时保留。
function auditScope(opts) {
  const project=opts.project;
  if (!project || opts.files) return row=>!!row && (!project || row.project===project);
  const owners=require('./tenonrail-project-config.cjs').registry().projects.filter(p=>p.takenOver===true);
  const legacy=owners.length===1 && owners[0].project===project;
  return row=>!!row && (row.project===project || (!row.project && legacy));
}
function loadWindow(opts) {
  const files=opts.files||{}, end=opts.now ?? Date.now(), start=end-(Number(opts.hours)||24)*3600000;
  const select=auditScope(opts);
  const at=r=>Date.parse(r.at);
  const read=kind=>opts.files && !files[kind]?[]:readLines(LEDGERS[kind],files[kind]);
  const work=read('work');
  const state=read('state'), recheck=read('recheck');
  const mixed=opts.project && [work,state,recheck].some(list=>list.some(row=>row.project && row.project!==opts.project));
  const match=row=>select(row) && (!mixed || !!row.project);
  return {work:work.filter(r=>match(r) && at(r)>=start && (opts.now==null && !opts.project || at(r)<=end)),
    state:state.filter(match),recheck:recheck.filter(match),end};
}

// 同一指纹再次失败时，旧处置不能覆盖新现场。体检和归档都按失败时点核对。
function closedAt({state,recheck,end}) {
  const decisions=new Map();
  function note(fp,stamp,closed) {
    const time=Date.parse(stamp);
    if (!fp || !Number.isFinite(time) || time>end) return;
    if (!decisions.has(fp) || time>=decisions.get(fp).time) decisions.set(fp,{time,closed});
  }
  for (const row of state) {
    if (typeof row.settled==='boolean') note(row.fingerprint,row.at,row.settled);
  }
  for (const row of recheck) {
    if (!Array.isArray(row.rows)) continue;
    for (const item of row.rows) {
      if (['DISMISSED','CONFIRMED','DEFER'].includes(item?.state))
        note(item.fingerprint,row.at,item.state==='DISMISSED');
    }
  }
  return (fp,failedAt)=>{
    const latest=decisions.get(fp);
    return !!latest?.closed && latest.time>=Date.parse(failedAt);
  };
}

/** 近窗整机体检（纯读）。hours 由调用方给（默认 24），不猜窗口。 */
function scan(opts) {
  const o = opts || {};
  const data=loadWindow(o);
  const {work}=data;
  const closed=closedAt(data);

  /* 发版正在跑时，上一轮遗留的红账不算"未闭环"——当前轮已重启，旧红属于过去。
     2026-11-25 实测：deploy 08:16 红账，但 08:18 已起新轮 apk_build running；体检报旧红误导。 */
  let activeRunStart = 0;
  try {
    const ds = require('./tenonrail-deploy-state.cjs');
    const st = !o.files && ds.readState();
    if (st && (!o.project || st.project===o.project) && st.state === 'running') activeRunStart = Date.parse(st.startedAt) || 0;
  } catch (e) { /* 状态账不在当作没在跑 */ }

  const byMachine = {};
  const fpCount = {};
  const latestByMachine = {};
  work.forEach(function (r) {
    const m = String(r.machine || '?');
    byMachine[m] = byMachine[m] || { total: 0, failed: 0, noNext: 0 };
    byMachine[m].total += 1;
    /* 反复指纹用全窗统计（趋势有意义），但未闭环只看每台**最新**一次收工：
       历史失败多已自动消（同机后面有 ok:true 账），累加会把过去暂态当活 bug，
       heal 扫完 no-auto、二次体检读数不变＝实跑空转。 */
    if (!latestByMachine[m] || Date.parse(r.at) >= Date.parse(latestByMachine[m].at)) latestByMachine[m] = r;
    if (r.ok === false) {
      byMachine[m].failed += 1;
      if (!r.next) byMachine[m].noNext += 1;
    }
  });
  const failures = [];
  /* 反复趋势 = 全窗同指纹出现≥3次，但**该 machine 最新账仍失败**才算活进化点；
     后续已 ok 的机器其历史失败是暂态（实测定案：kickoff/draft 都已有 ok:true 账，
     旧 commit 红/取证不足不该算能力缺口）。
     指纹带 machine + kind + text 前缀，避免不同根因按空 target 合成一个假"进化点"。 */
  Object.keys(latestByMachine).forEach(function (m) {
    const latest = latestByMachine[m];
    if (latest.ok !== false) return; /* 已恢复：历史失败全不算 */
    if (m === 'deploy' && activeRunStart && Date.parse(latest.at) < activeRunStart) return; /* 发版新轮已起 */
    work.filter(function (r) { return String(r.machine || '?') === m && r.ok === false; }).forEach(function (r) {
      (r.signals || []).forEach(function (s) {
        if (!s || !s.kind) return;
        const fp = m + '|' + String(s.kind) + '|' + String(s.target || '')
          + '|' + String(s.text || '').slice(0, 40);
        fpCount[fp] = (fpCount[fp] || 0) + 1;
      });
    });
    (latest.signals || []).forEach(function (s) {
      if (!s || !s.kind) return;
      const fp = m + '|' + String(s.kind) + '|' + String(s.target || '')
        + '|' + String(s.text || '').slice(0, 40);
      if (closed(fp,latest.at)) return;
      failures.push({ fingerprint: fp, machine: m, phase: String(latest.phase || ''),
        source:{ledger:LEDGERS.work,at:latest.at,runId:latest.runId||null,project:latest.project||null},
        kind: String(s.kind), severity: String(s.severity || '低'),
        text: String(s.text || '').slice(0, 160) });
    });
  });

  /* 反复指纹也须出现在本机最近一轮的未闭环项里，避免用已恢复的老问题补数。 */
  const active=new Set(failures.map(f=>f.fingerprint));
  const recurring = Object.keys(fpCount).filter(function (fp) {
    return fpCount[fp] >= 3 && active.has(fp);
  }).map(function (fp) { return { fingerprint: fp, count: fpCount[fp] }; })
    .sort(function (a, b) { return b.count - a.count; });

  /* 健康度告警（不算未闭环、不触发实跑）：失败率 ≥50% 且 ≥3 份账的机器。
     "只看最新"策略会把"反复失败最终蒙成功"盖住——2026-11-25 实测 kickoff 8/9 失败，
     体检却报全绿；这不叫未闭环，但必须点名，否则体检就成了涂绿器。 */
  const flaky = Object.keys(byMachine).filter(function (m) {
    const x = byMachine[m];
    return x.total >= 3 && x.failed / x.total >= 0.5;
  }).map(function (m) {
    return { machine: m, failed: byMachine[m].failed, total: byMachine[m].total };
  });

  const unique=new Map(failures.map(f=>[f.fingerprint,f]));
  for (const r of recurring) unique.get(r.fingerprint).occurrences=r.count;
  const findings=[...unique.values()];
  const tally = findings.reduce(function (a, f) {
    a[f.kind] = (a[f.kind] || 0) + 1; return a;
  }, {});

  return {
    ok: true, project:o.project||null, records:work.length, hours: Number(o.hours) || 24,
    machines: byMachine, findings: findings, recurring: recurring, flaky: flaky, tally: tally,
    healthy: findings.length === 0,
    summary: '近 ' + (Number(o.hours) || 24) + 'h：' + Object.keys(byMachine).length
      + ' 台机器 / ' + work.length + ' 份收工账 / ' + findings.length + ' 条未闭环发现'
      + (recurring.length ? ' / ' + recurring.length + ' 个反复进化点' : '')
      + (flaky.length ? ' / ' + flaky.length + ' 台失败率高（告警，不算未闭环）' : ''),
  };
}

/**
 * 终态战报归档（2026-11-25 主人重定义）：
 * 报告不是"实时未闭环清单"，是**处理完才出的战报**——出现过什么 / 谁处理的 / 现状。
 * 每条历史失败按根因指纹聚合，归因四类：
 *   resolved-machine：架构机自己恢复（该机后续有 ok:true 账，或状态账已 settle）
 *   resolved-checkup：本次体检实跑消掉（调用方传入本次实跑消掉的指纹）
 *   pending-human  ：产品/方向/线上不可逆，须主人拍板（不算未闭环，单列）
 *   pending-machine：机器该处理还没处理（报告不该在此态出——先处理）
 */
function archive(opts) {
  const o = opts || {};
  const data=loadWindow(o);
  const {work}=data;
  const closed=closedAt(data);
  const fixedByThisRun = o.fixedByThisRun || {};
  /* 与 scan 同口径：发版新轮已起 ⇒ 旧轮失败账被接续，不算未闭环。
     archive 首版漏了这条，导致战报把 deploy 4 类已接续的红报成"未处理"。 */
  let activeRunStart = 0;
  try {
    const ds = require('./tenonrail-deploy-state.cjs');
    const st = !o.files && ds.readState();
    if (st && (!o.project || st.project===o.project) && st.state === 'running') activeRunStart = Date.parse(st.startedAt) || 0;
  } catch (e) { /* 无状态账当作没在跑 */ }

  /* 每台机器最新 ok 时间：晚于末次失败的 ok 账说明架构机已自恢复 */
  const latestOk = {};
  work.forEach(function (r) {
    if (r.ok === true) {
      const m = String(r.machine || '?');
      if (!latestOk[m] || Date.parse(r.at) > Date.parse(latestOk[m])) latestOk[m] = r.at;
    }
  });

  const items = {};
  work.forEach(function (r) {
    if (r.ok !== false) return;
    const m = String(r.machine || '?');
    (r.signals || []).forEach(function (s) {
      if (!s || !s.kind) return;
      const fp = m + '|' + String(s.kind) + '|' + String(s.target || '')
        + '|' + String(s.text || '').slice(0, 40);
      const it = items[fp] || (items[fp] = { fingerprint: fp, machine: m,
        kind: String(s.kind), text: String(s.text || '').slice(0, 160),
        how: String(s.how || ''), target: String(s.target || ''),
        count: 0, first: r.at, last: r.at });
      it.count += 1;
      if (Date.parse(r.at) < Date.parse(it.first)) it.first = r.at;
      if (Date.parse(r.at) > Date.parse(it.last)) it.last = r.at;
    });
  });

  const rows = Object.keys(items).map(function (fp) {
    const it = items[fp];
    let status;
    if (fixedByThisRun[fp] || fixedByThisRun[String(it.kind)]) status = 'resolved-checkup';
    else if (closed(fp,it.last)) status = 'resolved-machine';
    else if (latestOk[it.machine] && Date.parse(latestOk[it.machine]) >= Date.parse(it.last)) status = 'resolved-machine';
    else if (it.machine === 'deploy' && activeRunStart && Date.parse(it.last) < activeRunStart) status = 'resolved-machine'; /* 发版新轮接续 */
    else {
      const z = zoneOf(it);
      status = z === 'red' ? 'pending-human' : z === 'gray' ? 'pending-supervisor' : 'pending-machine';
    }
    return Object.assign({}, it, { status: status, zone: zoneOf(it) });
  }).sort(function (a, b) { return b.count - a.count; });

  const tally = rows.reduce(function (a, r) { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
  const total = rows.length;
  const resolved = (tally['resolved-machine'] || 0) + (tally['resolved-checkup'] || 0);
  return {
    ok: true, hours: Number(o.hours) || 24, rows: rows, tally: tally,
    total: total, resolved: resolved,
    pendingMachine: tally['pending-machine'] || 0,
    pendingSupervisor: tally['pending-supervisor'] || 0,
    pendingHuman: tally['pending-human'] || 0,
    zero: total > 0 && resolved === total && !tally['pending-machine'],
    /* 归零率：机器+监督方职责内该处理的都处理了；只有 red 产品决定不计入分母 */
    zeroRate: (function () {
      const inScope = total - (tally['pending-human'] || 0);
      return inScope ? resolved / inScope : 1;
    })(),
  };
}

/** 灰区监督方自决指引（给我/主会话，不抛主人）：人话问题 + 我该跑的命令。 */
function supervisorAdvice(r) {
  const t = String(r.text || '');
  if (/ship-chain-red|发版链|断言红/.test(r.kind + t)) {
    return { what: '发版链上有一项断言没过，链子停在那儿（不是产品做错了，是发版前的检查在报警）。',
      do: '我会：查这条红的具体原因 → 判断是机器件要修还是断言口径要调 → 修完自证 → '
        + 'node scripts/deploy-orchestrator.cjs resume。真要重发包会单独找你点名。' };
  }
  if (/取证不足|入库未绿|review-sync|点名提交未绿/.test(t)) {
    return { what: '某份稿走到交付/开工时，缺了下一步要用的材料（比如目标稿没找到、或提交那一步没成功）。',
      do: '我会：按收工账的 next 续跑一次（node scripts/tenonrail-evolution-machine.cjs --heal --apply --resume），'
        + '若是暂存面被并发占用则等它空了再提。' };
  }
  if (/判据松紧|放宽|阈值|改断言/.test(t)) {
    return { what: '有个检查太紧/太松，需要调判据口径——这属于改规矩，不能偷偷改。',
      do: '我会：先核这条断言在防什么 → 写清口径变更理由 → 改判据同时补反锁套件 → 自证+入库。' };
  }
  return { what: '一项技术问题还没定位清楚（不确定是机器坏还是检查报假警）。',
    do: '我会：按 signal 的 how 取证 → 能自决就自决，判不准再列成人话选项找你。' };
}

/** 红区主人拍板简报：大白话 + 明确选项 + 后果 + 怎么回。
 *  禁止只给技术名——主人要能"看懂问题、看懂选项、知道回什么"。 */
function humanBrief(r) {
  const t = String(r.text || '');
  if (/胶囊|文案|文字|点击落点|界面/.test(t)) {
    return { what: '产品的样子/文字要改——这属于你的产品决定，机器不替你拍。',
      options: [
        'A 改：回「改」+ 一句话说改成什么（例：把按钮文字改成「开始诵读」）',
        'B 不改：回「不改」',
        'C 先不定：回「放着」，机器不会再报这一项',
      ],
      consequence: '选 A 才会走写稿机→落刀机改产品件；选 B/C 机器不动产品。' };
  }
  if (/定价|付费|价格/.test(t)) {
    return { what: '价格/付费方案要定——这是商业决定，机器不替你拍。',
      options: ['A 定价：回「定 X 元/期」', 'B 维持：回「不变」', 'C 暂缓：回「放着」'],
      consequence: '选 A 才会改付费相关配置；其余不动。' };
  }
  if (/优先级|取舍|要不要做/.test(t)) {
    return { what: '两件事只能先做一件，要你定先后——这是优先级决定。',
      options: ['A 先做前者：回「先 A」', 'B 先做后者：回「先 B」', 'C 都不急：回「放着」'],
      consequence: '没定之前机器不会替你挑先后。' };
  }
  if (/线上重发|发包|不可逆/.test(t)) {
    return { what: '要把新包发到线上——这是不可逆动作，必须你点名。',
      options: ['A 发：回「发包」', 'B 不发：回「不发」'],
      consequence: '只有你回「发包」机器才会发；否则只停在本地包。' };
  }
  return { what: '一件需要你拍板的事：' + t,
    options: ['A 同意：回「做」', 'B 不同意：回「不做」', 'C 暂缓：回「放着」'],
    consequence: '不回之前机器不会动这一项。' };
}

/** 兼容别名（旧判据/自检引用 humanAdvice） */
function humanAdvice(r) {
  const b = humanBrief(r);
  return b.what + ' ' + b.options.join('；') + ' ' + b.consequence;
}

/** 三段式终态战报：出现过什么 / 谁处理的 / 现状。
 *  若有 pending-machine（机器该处理未处理）→ 返回 notFinal=true，调用方应先处理再出报告。 */
function report(opts) {
  const a = archive(opts);
  const L = [];
  L.push('[审查机] 整机体检战报（近 ' + a.hours + 'h）');
  L.push('', '## 一、出现过什么（' + a.total + ' 类情况 / ' + a.rows.reduce(function (n, r) { return n + r.count; }, 0) + ' 次）');
  a.rows.forEach(function (r) {
    L.push('  - ' + r.machine + '｜' + r.kind + '｜' + r.count + ' 次｜'
      + r.first.slice(11, 19) + '→' + r.last.slice(11, 19) + '｜' + r.text.slice(0, 60));
  });
  L.push('', '## 二、谁处理的（处理 ' + a.resolved + '/' + (a.total - a.pendingHuman) + '，归零率 ' + Math.round(a.zeroRate * 100) + '%）');
  L.push('  - 鲁班锁自处理：' + (a.tally['resolved-machine'] || 0) + ' 类（后续收工账已绿／状态账已 settle）');
  L.push('  - 本次体检处理：' + (a.tally['resolved-checkup'] || 0) + ' 类（实跑消掉）');
  L.push('  - 监督方待自决：' + a.pendingSupervisor + ' 类（灰区，我处理，不抛主人）');
  L.push('  - 主人拍板：' + a.pendingHuman + ' 类（只产品/方向/不可逆，逐条见下）');
  L.push('', '## 三、现状');
  L.push('  - 机器职责内：' + (a.pendingMachine ? '尚有 ' + a.pendingMachine + ' 类未处理（报告非终态，应先处理）' : '全部归零'));
  const supRows = a.rows.filter(function (r) { return r.status === 'pending-supervisor'; });
  if (supRows.length) {
    L.push('  - 监督方待办（我来做，不用你拍板）：' + supRows.length + ' 类');
    supRows.forEach(function (r, i) {
      const adv = supervisorAdvice(r);
      L.push('    ' + (i + 1) + ') 什么事：' + adv.what);
      L.push('       我怎么做：' + adv.do);
    });
  }
  const humanRows = a.rows.filter(function (r) { return r.status === 'pending-human'; });
  if (!humanRows.length) {
    L.push('  - 需要你拍板：无');
  } else {
    L.push('  - 需要你拍板：' + humanRows.length + ' 类，逐条（看懂问题→选一项→照着回）：');
    humanRows.forEach(function (r, i) {
      const b = humanBrief(r);
      L.push('    ' + (i + 1) + ') 什么事：' + b.what);
      b.options.forEach(function (o) { L.push('       ' + o); });
      L.push('       后果：' + b.consequence);
      L.push('       （技术定位：' + r.machine + '｜' + r.kind + '｜' + r.count + ' 次）');
    });
  }
  return { ok: a.ok, notFinal: a.pendingMachine > 0, lines: L, archive: a };
}

/** 分诊（与进化机 classifyGap 同源三分，不重造口径） */
function zoneOf(f) {
  const t = String(f.text || '') + ' ' + String(f.kind || '');
  /* 严格三分区（手册 2026-11-25 口径）：
     red = 只有产品形态/定价/优先级/线上不可逆——**唯一**交主人拍板的类；
     gray = 判据松紧/发版链红/断言红/判不准——监督方（主会话）技术自决，机器不抛给主人；
     green = 机器零件级有确定配方——机器自修。
     2026-11-25 修正：上一版为"让战报终态"把 ship-chain-red 归 red 是**放宽判定换好看**＝涂绿，
     主人指出"非产品形态类应纳入自决序列"——发版链红归 gray，由我核红因后自决。 */
  if (/(产品形态|定价|胶囊|文字改|点击落点|优先级|取舍|线上重发|发包|不可逆)/.test(t)) return 'red';
  if (/(判据松紧|放宽|阈值|涂绿|改断言|ship-chain-red|发版链失败|断言红|review-sync|取证不足|入库未绿)/.test(t)) return 'gray';
  if (/(recurring|能力缺口|缺命令|没登记|bug|tool-anomaly|gate-mismatch|part-gap|draft-structure)/.test(t)) return 'green';
  return 'gray'; /* 判不准交监督方技术自决，不猜、不抛主人 */
}

/** 实跑计划（只读产出，真正执行由调用方白名单调进化机） */
function evolvePlan(report) {
  const green = [], gray = [], red = [];
  (report.findings || []).forEach(function (f) {
    const z = zoneOf(f);
    (z === 'green' ? green : z === 'gray' ? gray : red).push(f);
  });
  /* 绿区再分：可自动修的红（heal 白名单）vs 反复能力缺口（gap 提案）——
     heal 修的是有确定配方的红，能力缺口要走 --gap 论证，别拿 heal 空跑。 */
  const gap=f=>f.kind==='recurring'||f.occurrences>=3;
  const healable = green.filter(f=>!gap(f));
  const gaps = green.filter(gap).concat(gray);
  return {
    green: green, gray: gray, red: red, healable: healable, gaps: gaps,
    commands: [
      healable.length ? 'node scripts/tenonrail-evolution-machine.cjs --heal --apply --hours=' + report.hours : '',
      gaps.length ? 'node scripts/tenonrail-evolution-machine.cjs --gap "<逐条能力缺口>"（只读提案，监督方技术自决）' : '',
    ].filter(Boolean),
    note: '红区停手交主人；可修绿区实跑 heal 白名单；反复进化点/灰区走 gap 提案不自动落。',
  };
}

/** 白名单：审查机实跑只准调这些进化机命令，不接受报告里任意命令（防注入） */
const RUN_ALLOW = [
  /^scripts\/tenonrail-evolution-machine\.cjs --heal --apply(?: --hours=\d+)?$/,
];
function runEvolve(command, opts) {
  if (!RUN_ALLOW.some(function (re) { return re.test(String(command || '')); })) {
    return { ok: false, why: '命令不在实跑白名单（审查机不许执行任意命令）' };
  }
  const parts = String(command).replace(/^node\s+/, '').split(/\s+/);
  const r = cp.spawnSync(process.execPath, parts, { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
  return { ok: r.status === 0, status: r.status, out: String(r.stdout || '').slice(-2000), err: String(r.stderr || '').slice(-1000) };
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const os = require('os');
  const fDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-checkup-'));
  const mk = function (name, rows) {
    const p = path.join(fDir, name);
    fs.writeFileSync(p, rows.map(function (r) { return JSON.stringify(r); }).join('\n') + '\n');
    return p;
  };
  const now = new Date().toISOString();
  const work = mk('work.jsonl', [
    { at: now, machine: 'audit', phase: 'check', ok: false, next: 'n', signals: [{ kind: 'tool-anomaly', target: 'a', text: 'x' }] },
    { at: now, machine: 'audit', phase: 'check', ok: false, signals: [{ kind: 'tool-anomaly', target: 'a', text: 'x' }] },
    { at: now, machine: 'deploy', phase: 'check', ok: true, signals: [] },
  ]);
  const rep = scan({ hours: 1, files: { work: work, state: path.join(fDir, 'none.jsonl'), recheck: path.join(fDir, 'none.jsonl') } });
  t('体检读近窗账并判失败/无next', rep.machines.audit.failed === 2 && rep.machines.audit.noNext === 1 && rep.machines.deploy.failed === 0);
  t('未闭环只看每台最新账（历史已消的不算活 bug）', rep.findings.length === 1 && rep.findings[0].kind === 'tool-anomaly');
  {
    const value=Date.parse(now), fingerprint='audit|tool-anomaly|a|x';
    const trial=(offset,review)=>{
      const at=new Date(value+offset).toISOString();
      const files={work,state:mk('closed-state.jsonl',review?[]:[{at,fingerprint,settled:true}]),
        recheck:mk('closed-review.jsonl',review?[{at,rows:[{fingerprint,state:'DISMISSED'}]}]:[])};
      const scope={hours:1,files,now:value+1000};
      return [scan(scope).findings.length,archive(scope).pendingMachine].join();
    };
    t('旧闭环与旧驳回不能压掉同指纹复发，归档与预检同判',
      [false,true].every(review=>trial(-1000,review)==='1,1' && trial(0,review)==='0,0'
        && trial(500,review)==='0,0' && trial(2000,review)==='1,1'));
  }
  t('体检分诊绿/红/灰', zoneOf({ kind: 'tool-anomaly', text: 'x' }) === 'green'
    && zoneOf({ text: '产品形态改胶囊' }) === 'red' && zoneOf({ text: '判据松紧放宽阈值' }) === 'gray');
  /* 机器级纪律（AGENTS.md 上送与定权）：不许为报告好看把技术红归"需人"。
     这是 2026-11-25 真踩过的坑——zoneOf 曾把 ship-chain-red 归 red 以让战报终态。 */
  t('判定不涂绿：发版链红/断言红/取证不足必须 gray，不抛主人', (function () {
    const tech = [
      { kind: 'ship-chain-red', text: '发版链失败' },
      { kind: 'ship-chain-red', text: '断言红：锚原文不在' },
      { kind: 'part-gap', text: '取证不足：取不到目标稿' },
      { kind: 'part-gap', text: '交付绿但入库未绿' },
    ];
    return tech.every(function (f) { return zoneOf(f) === 'gray'; });
  })());
  t('判定不猜：判不准归 gray（监督方），只有产品决定才 red', (function () {
    return zoneOf({ kind: 'unknown-x', text: '说不清的怪事' }) === 'gray'
      && zoneOf({ text: '线上重发 APK' }) === 'red'
      && zoneOf({ text: '胶囊文案改不改' }) === 'red';
  })());
  t('实跑白名单拒绝任意命令', runEvolve('node -e "bad"').ok === false);
  t('终态战报：出现过什么+谁处理的+现状归零', (function () {
    const p = path.join(fDir, 'arc.jsonl');
    fs.writeFileSync(p, [
      JSON.stringify({ at: now, machine: 'x', ok: false, signals: [{ kind: 'tool-anomaly', target: '', text: 'a' }] }),
      JSON.stringify({ at: new Date(Date.now() + 1000).toISOString(), machine: 'x', ok: true, signals: [] }),
      JSON.stringify({ at: now, machine: 'y', ok: false, signals: [{ kind: 'part-gap', target: '', text: 'b' }] }),
      JSON.stringify({ at: now, machine: 'z', ok: false, signals: [{ kind: 'host-behavior', target: '', text: '产品形态改胶囊' }] }),
    ].join('\n') + '\n');
    const r4 = report({ hours: 1, files: { work: p, state: path.join(fDir, 'none.jsonl') } });
    const a = r4.archive;
    return a.rows.length === 3
      && a.rows.some(function (x) { return x.machine === 'x' && x.status === 'resolved-machine'; })
      && a.rows.some(function (x) { return x.machine === 'y' && x.status === 'pending-machine'; })
      && a.rows.some(function (x) { return x.machine === 'z' && x.status === 'pending-human'; })
      && r4.notFinal === true && r4.lines.some(function (l) { return /## 一、出现过什么/.test(l); })
      && r4.lines.some(function (l) { return /## 三、现状/.test(l); });
  })());
  t('发版链红归监督方自决（灰区），不抛主人、也不涂绿', (function () {
    const p = path.join(fDir, 'ship.jsonl');
    fs.writeFileSync(p, JSON.stringify({ at: now, machine: 'deploy', ok: false,
      signals: [{ kind: 'ship-chain-red', target: '', text: '发版链失败，红即停' }] }) + '\n');
    const r5 = report({ hours: 1, files: { work: p, state: path.join(fDir, 'none.jsonl') } });
    const joined = r5.lines.join('\n');
    return r5.archive.pendingSupervisor === 1 && r5.archive.pendingHuman === 0
      && r5.notFinal === false && /什么事：/.test(joined) && /我怎么做：/.test(joined);
  })());
  t('红区拍板简报：人话+选项+怎么回（不许只给技术名）', (function () {
    const p = path.join(fDir, 'human.jsonl');
    fs.writeFileSync(p, JSON.stringify({ at: now, machine: 'x', ok: false,
      signals: [{ kind: 'product-behavior', target: '', text: '产品形态：胶囊文字要不要改' }] }) + '\n');
    const rp = report({ hours: 1, files: { work: p, state: path.join(fDir, 'none.jsonl') } });
    const joined = rp.lines.join('\n');
    const b = humanBrief({ text: '产品形态：胶囊文字要不要改' });
    return rp.archive.pendingHuman === 1 && b.options.length === 3
      && b.options.some(function (o) { return /回「改」/.test(o); })
      && /什么事：/.test(joined) && /A 改/.test(joined) && /后果：/.test(joined);
  })());
  t('归零率：机器职责内处理完即100%（需人项不计分母）', (function () {
    const a = archive({ hours: 1, files: {
      work: mk('zero.jsonl', [{ at: now, machine: 'x', ok: false, signals: [{ kind: 'tool-anomaly', text: 'a' }] }]),
      state: path.join(fDir, 'none.jsonl'),
    } });
    return a.zeroRate === 0; /* 全未处理=0%，不是假100% */
  })());
  t('失败率高=健康告警（不算未闭环，不涂绿）', (function () {
    const p = path.join(fDir, 'flaky.jsonl');
    fs.writeFileSync(p, [1, 2, 3, 4].map(function (i) {
      return JSON.stringify({ at: now, machine: 'x', ok: i === 4,
        signals: i === 4 ? [] : [{ kind: 'tool-anomaly', target: '', text: 'x' }] });
    }).join('\n') + '\n');
    const r3 = scan({ hours: 1, files: { work: p, state: path.join(fDir, 'none.jsonl'), recheck: path.join(fDir, 'none.jsonl') } });
    return r3.healthy === true && r3.flaky.length === 1 && r3.flaky[0].machine === 'x';
  })());
  t('反复进化点走 gap 提案，不拿 heal 空跑', (function () {
    const p = evolvePlan({ hours: 1, findings: [
      { kind: 'recurring', text: '近窗反复出现 6 次', machine: 'recurring' },
      { kind: 'tool-anomaly', text: 'x', machine: 'audit' },
    ] });
    return p.healable.length === 1 && p.healable[0].kind === 'tool-anomaly'
      && p.gaps.length === 1 && p.gaps[0].kind === 'recurring';
  })());
  t('反复指纹=新进化点候选', (function () {
    const many = mk('many.jsonl', [1, 2, 3].map(function () {
      return { at: now, machine: 'x', ok: false, signals: [{ kind: 'part-gap', target: 'b', text: 'y' }] };
    }));
    const r2 = scan({ hours: 1, files: { work: many, state: path.join(fDir, 'none.jsonl'), recheck: path.join(fDir, 'none.jsonl') } });
    return r2.recurring.length === 1 && r2.recurring[0].count === 3;
  })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  ROOT: ROOT, LEDGERS: LEDGERS, RUN_ALLOW: RUN_ALLOW,
  auditScope,
  scan: scan, archive: archive, report: report, humanAdvice: humanAdvice,
  supervisorAdvice: supervisorAdvice, humanBrief: humanBrief,
  zoneOf: zoneOf, evolvePlan: evolvePlan, runEvolve: runEvolve, selfCheck: selfCheck,
};

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  process.exit(r.ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
