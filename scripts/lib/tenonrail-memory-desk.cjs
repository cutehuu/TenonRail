#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 机器记忆馆咨询台（2026-11-26，主人令：所有问题唯一入口）
 *
 * 主人只留这一个入口：关于架构机、套件、零件、能力、运行史的问题，全从这里答。
 * 它自己不产生新数据，只调取并汇总——数据各有唯一真相源：
 *   记忆/口径   → tenonrail-machine-memory.cjs（rule/event/note）
 *   套件       → tenonrail-suite-manager.cjs（ask/status/info/group/select/scene）
 *   零件       → regression/manifests/arch-parts.json
 *   机器       → 零件册的 machine 字段 + 机器账
 *   运行史     → tenonrail-suite-runlog.cjs（history/estimate/freshness）
 *
 * 用法：
 *   node scripts/lib/tenonrail-memory-desk.cjs ask "<问题>"     自然语言问答（唯一入口）
 *   node scripts/lib/tenonrail-memory-desk.cjs --capability <词>  有没有某种能力/零件
 *   node scripts/lib/tenonrail-memory-desk.cjs --machine <名>     某机器有哪些能力/零件
 *   node scripts/lib/tenonrail-memory-desk.cjs --suite <问题>     套件问题直转管理器
 *   node scripts/lib/tenonrail-memory-desk.cjs --overview         全局汇总（机器数/零件数/套件数）
 *   node scripts/lib/tenonrail-memory-desk.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const SUITE_MGR = require('../tenonrail-suite-manager.cjs');
const RUNLOG = require('./tenonrail-suite-runlog.cjs');
const MEM = require('./tenonrail-machine-memory.cjs');
const BOOKS = require('./tenonrail-machine-books.cjs');

function parts() {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8'));
    return d.parts || d;
  } catch (e) { return []; }
}

/** 能力检索：某功能有没有零件/机器能做。 */
function capability(word) {
  const q = String(word || '').toLowerCase();
  if (!q) return { ok: false, why: '要给能力关键词' };
  const hits = parts().filter(function (p) {
    return [p.id, p.name, p.provides, p.triggers, p.machine].join(' ').toLowerCase().indexOf(q) >= 0;
  }).map(function (p) {
    return { id: p.id, name: p.name, machine: p.machine, provides: p.provides, entry: p.entry };
  });
  /* 记忆馆里也查一遍口径（规则/事件） */
  let memHits = [];
  try { memHits = MEM.query(q, { top: 5, consult: false }).hits; } catch (e) { }
  const definitions=require('./tenonrail-evolution-gap.cjs').queryCatalogLines().filter(line=>line.toLowerCase().includes(q));
  return { q: word, ok: hits.length > 0 || memHits.length > 0 || definitions.length>0, queries:definitions,
    parts: hits, partCount: hits.length, memoryHits: memHits.length,
    a: definitions.length ? definitions.join('\n') : hits.length ? '有 ' + hits.length + ' 个零件能做「' + word + '」'
      : (memHits.length ? '零件册没有，但机器记忆里有相关口径' : '没找到相关零件或口径') };
}

/** 某机器有哪些能力/零件。 */
function machine(name) {
  const n = String(name || '').trim().toLowerCase();
  const all = parts();
  const hit = all.filter(function (p) { return !!n && String(p.machine || '').toLowerCase().includes(n); });
  const machines = {};
  all.forEach(function (p) {
    const m = String(p.machine || '(未标)');
    machines[m] = (machines[m] || 0) + 1;
  });
  const matched = [...new Set(hit.map(p => p.machine))];
  return { machine: name, matched, ok: hit.length > 0, count: hit.length,
    capabilities: hit.map(function (p) { return { id: p.id, name: p.name, provides: p.provides }; }),
    allMachines: machines,
    a: hit.length ? '匹配到「' + matched.join('」「') + '」，共 ' + hit.length + ' 个零件' : '零件册无匹配，已登记名称有 ' + Object.keys(machines).join('/') };
}

/** 全局汇总：一眼看清机器/零件/套件规模。 */
function overview() {
  const publicQueries = require('./tenonrail-evolution-gap.cjs').queryCatalogLines();
  const all = parts();
  const machines = {};
  all.forEach(function (p) { const m = String(p.machine || '(未标)'); machines[m] = (machines[m] || 0) + 1; });
  const sSuite = SUITE_MGR.status();
  const runRows = RUNLOG.readAll();
  /* 六账健康度：每册条数/起止/是否自动更新——让"信息边界"本身可见，不假装全。 */
  const accounts = (function () {
    const subs = [
      ['work-log', '工作活动', '提交时自动'],
      ['repair-log', '修红过程', 'ack 时自动'],
      ['capability-log', '能力演进', '零件登记时自动'],
      ['investigation', '调查留痕', 'consult 时自动'],
      ['doc-log', '文档动态', '归档时自动'],
      ['deploy-log', '发版记录', '发版落账时自动'],
    ];
    return subs.map(function (x) {
      const rows = BOOKS.read({ sub: x[0] }) || [];
      const times = rows.map(function (r) { return r.at; }).filter(Boolean).sort();
      return { sub: x[0], name: x[1], count: rows.length,
        since: times[0] || '(建账后无记录)', last: times[times.length - 1] || '', autoUpdate: x[2] };
    }).concat([{ sub: 'suite-runlog', name: '套件运行', count: runRows.length,
      since: (runRows[0] && runRows[0].at) || '(无)', last: (runRows[runRows.length - 1] || {}).at || '',
      autoUpdate: '套件跑时自动' }]);
  })();
  /* 闸/断言底数：每次问时从实物现算，不存死数（主人令"随时更新"）。 */
  const gates = (function () {
    const d = path.join(ROOT, 'regression', 'local');
    const files = fs.existsSync(d) ? fs.readdirSync(d).filter(function (f) { return /\.cjs$/.test(f); }) : [];
    let asserts = 0, suites = 0;
    files.forEach(function (f) {
      try {
        const src = fs.readFileSync(path.join(d, f), 'utf8');
        const n = (src.match(/\bpass\s*\(/g) || []).length;
        if (n) { asserts += n; suites += 1; }
      } catch (e) { }
    });
    const shipRail = SUITE_MGR.scene('ship');
    return { suiteFiles: files.length, suitesWithAssert: suites, asserts: asserts,
      shipSuites: shipRail.count, note: '现算自 regression/local 实物；每次问答重算，不存死数' };
  })();
  return {
    publicQueries,
    parts: { total: all.length, byMachine: machines,
      kinds: all.reduce(function (a, p) { a[p.kind || '?'] = (a[p.kind || '?'] || 0) + 1; return a; }, {}) },
    suites: sSuite,
    accounts: accounts,
    gates: gates,
    runlog: { records: runRows.length },
    memory: (function () { try { return MEM.boot(); } catch (e) { return null; } })(),
  };
}

/** 发版记录问答：从发版富账答——何时发/发了什么/方案/红/遗留/能力何时有。 */
function deploys(q) {
  /* 2026-11-29 主人令「发版方式的历史变迁/打包记录/APK-OTA 版本漂移进记忆馆」：
     这类聚合问题走 tenonrail-deploy-history 现算（真相源 deploy-runs.jsonl），不再现翻脚本。 */
  if (/发版方式|打没打.*apk|打.*apk|打包.*历史|apk.*比例|版本漂移|apk.*ota|ota.*apk|两张皮/.test(q)) {
    try {
      const hist = require('../tenonrail-deploy-history.cjs');
      if (/漂移|版本差|两张皮|ota.*apk|apk.*ota/.test(q)) {
        const d = hist.query({ drift: true });
        return { via: 'tenonrail-deploy-history', q: q, data: d,
          a: 'APK 内置代码版本 ' + d.bundledRev + '，OTA 版本 ' + d.otaRev
            + (d.otaAhead ? '，OTA 领先 ' + d.gap + '（靠热更覆盖，正常）' : '，版本无领先') };
      }
      const h = hist.query({ by: 'day' });
      const overview = h.rows.filter(function (r) { return r.day <= '2026-11-19'; })
        .reduce(function (a, r) { a.runs += r.runs; a.apk += r.apk; return a; }, { runs: 0, apk: 0 });
      const recent = h.rows.filter(function (r) { return r.day >= '2026-11-20'; })
        .reduce(function (a, r) { a.runs += r.runs; a.apk += r.apk; return a; }, { runs: 0, apk: 0 });
      return { via: 'tenonrail-deploy-history', q: q, byDay: h.rows,
        a: '共 ' + h.totalRuns + ' 次发版，' + h.totalApk + ' 次打 APK（' + Math.round(h.totalApk / h.totalRuns * 100) + '%）。'
          + '11-19 前 ' + overview.runs + ' 次仅 ' + overview.apk + ' 次打包（纯 OTA 设计）；'
          + '11-20 起 ' + recent.runs + ' 次中 ' + recent.apk + ' 次打包。逐日明细见 byDay。' };
    } catch (e) { /* 查询口不在时回落普通发版账 */ }
  }
  const rows = (BOOKS.read({ sub: 'deploy-log' }) || []).map(function (r) { return r.raw || r; });
  const real = rows.filter(function (r) { return r.head && r.head !== 'test'; });
  const last = real[real.length - 1];
  if (/哪次|最近.*发版|上次.*发版|发版.*情况|发版.*记录/.test(q) && last) {
    return { via: 'deploy-log', q: q, latest: last,
      a: '最近发版 ' + String(last.at).slice(0, 19) + ' ' + (last.ok ? '成功' : '失败')
        + '，head=' + last.head + '，自上次成功以来 ' + (last.updateCount || 0) + ' 条更新'
        + '，方案 ' + (last.plans || []).length + ' 份，红 ' + (last.fails || []).length + ' 处'
        + (last.unresolved && last.unresolved.length ? '，遗留：' + last.unresolved.join('；') : '') };
  }
  return { via: 'deploy-log', q: q, count: real.length, recent: real.slice(-10),
    a: '发版富账 ' + real.length + ' 次（含历史回填；早期回填的更新条数口径不准，以实时自动记的为准）' };
}

/** 文档动态问答：打通文档管家 + 文档账（放哪/归档/滞留/副产物）。 */
function documents(q) {
  const docRows = BOOKS.read({ sub: 'doc-log' }) || [];
  let report = '';
  try {
    report = String(require('child_process').execFileSync(process.execPath,
      [path.join(ROOT, 'scripts', 'tenonrail-docs-steward.cjs'), '--check'],
      { cwd: ROOT, encoding: 'utf8', timeout: 60000 }) || '').trim();
  } catch (e) { report = '（管家报告读不到：' + (e && e.message) + '）'; }
  /* 放哪：问具体文件 */
  const m = /([\w\u4e00-\u9fff./-]+\.(?:md|txt|json|cjs))/.exec(q);
  let place = '';
  if (m && /放哪|该放|放哪个|归档/.test(q)) {
    try {
      place = String(require('child_process').execFileSync(process.execPath,
        [path.join(ROOT, 'scripts', 'tenonrail-docs-steward.cjs'), '--place', m[1]],
        { cwd: ROOT, encoding: 'utf8', timeout: 30000 }) || '').trim();
    } catch (e) { place = '（放位查询失败）'; }
  }
  const archives = docRows.filter(function (r) { return (r.kind || '').indexOf('归档') >= 0
    || (r.raw && r.raw.event === '归档'); });
  return { via: 'docs-steward + doc-log', q: q, report: report, place: place,
    archived: archives.length, recent: docRows.slice(-10),
    a: '文档账 ' + docRows.length + ' 条（归档 ' + archives.length + '）；管家现状：' + report
      + (place ? '；放位：' + place : '') };
}

/** 活动账问答：工作/修红/能力演进/调查留痕——架构机全部动态。 */
function activity(q) {
  /* books.read 的签名是 read({sub})，不是 read(sub, opts)——用错会静默返回空（假绿）。 */
  const work = BOOKS.read({ sub: 'work-log' }) || [];
  const repair = BOOKS.read({ sub: 'repair-log' }) || [];
  const cap = BOOKS.read({ sub: 'capability-log' }) || [];
  const probe = BOOKS.read({ sub: 'investigation' }) || [];
  /* 兼容旧册行（kind 被压成"记录"，真值在 raw.kind）与新行（归一后 kind 正确）。 */
  const field = function (r, k) { return (r.raw && r.raw[k] != null) ? r.raw[k] : r[k]; };
  const tally = { 治根: 0, 兜底: 0, 半套: 0, 补丁: 0, 待定: 0 };
  /* 2026-11-26：待定项用同一个 suggestKind 现算补齐——词族升级后，历史"待定"里
     大量是修红（根治/修复/消红/清债），但账里 kind 还是旧分类器写的"待定"。
     不改存量账（无迁移风险），取数时用同一函数重算，咨询台才答得出真实修红分布。 */
  let suggestKind = null;
  try { suggestKind = require('../tenonrail-worklog.cjs').suggestKind; } catch (e) { suggestKind = null; }
  work.forEach(function (r) {
    const k = field(r, 'kind');
    if (k !== '待定' && tally[k] != null) { tally[k] += 1; return; }
    const msg = field(r, 'commitMsg') || field(r, 'what') || '';
    const re = suggestKind && suggestKind(msg, msg);
    const finalK = (k !== '待定' && tally[k] != null) ? k : (re && re !== '待定' ? re : k);
    if (tally[finalK] != null) tally[finalK] += 1;
    else if (k === '记录' && field(r, 'suggested')) tally[field(r, 'suggested')] = (tally[field(r, 'suggested')] || 0) + 1;
  });
  const capEvents = {};
  cap.forEach(function (r) { const e = field(r, 'event') || r.kind; if (e) capEvents[e] = (capEvents[e] || 0) + 1; });
  if (/修.{0,8}红|怎么修|从根上|临时补丁|故障/.test(q)) {
    /* 2026-11-26：修红有两个账，口径不同不许混——repair-log 只记走 --ack 的正式修红单；
       大多数修红（今天几十处）直接改代码+提交、落在 work-log 的治根/兜底项里。
       两口径分开报，不再用"修红记录2条"掩盖真实修红量。 */
    return { via: 'activity/repair-log', q: q, repairs: repair.slice(-20), kindTally: tally,
      a: '正式修红单（ack）' + repair.length + ' 条；工作账修红类：治根' + tally.治根 + '/兜底' + tally.兜底
        + '/半套' + tally.半套 + '/补丁' + tally.补丁 + '（待定项已用同一分类器现算归入）' };
  }
  if (/什么时候有|坏过|能力缺口|缺口|能力/.test(q)) {
    return { via: 'activity/capability-log', q: q, capabilities: cap.slice(-20), capEvents: capEvents,
      a: '能力演进 ' + cap.length + ' 条（' + Object.keys(capEvents).map(function (k) { return k + '=' + capEvents[k]; }).join('/') + '）' };
  }
  if (/调查过|查过|留痕/.test(q)) {
    return { via: 'activity/investigation', q: q, probes: probe.slice(-20), a: '调查留痕 ' + probe.length + ' 条' };
  }
  return { via: 'activity/work-log', q: q, works: work.slice(-20), kindTally: tally,
    a: '工作记录 ' + work.length + ' 条；治根' + tally.治根 + '/兜底' + tally.兜底 + '/半套' + tally.半套 + '/补丁' + tally.补丁 };
}

/** 套件运行史问答（从运行账调取，不问现网）。 */
function runHistory(file) {
  const bare = file.replace(/\.cjs$/, '').replace(/^local\//, '');
  /* 运行账写口记裸名（ci-subset.cjs），查询可能给 local/ci-subset 或裸名——两种都试。 */
  let h = RUNLOG.history(bare);
  if (!h.runs) h = RUNLOG.history(bare + '.cjs');
  if (!h.runs) return { ok: false, why: '「' + file + '」还没有运行记录（跑过一次后自动有账）' };
  h.file = bare;
  return { ok: true, file: h.file, a: '跑过 ' + h.runs + ' 次；最近 ' + RUNLOG.fmt(h.lastMs)
    + '，平均 ' + RUNLOG.fmt(h.avgMs) + '，最快 ' + RUNLOG.fmt(h.minMs) + '，最慢 ' + RUNLOG.fmt(h.maxMs)
    + '；当前' + (h.current === 'green' ? '绿' : '红'), detail: h };
}

/** 总入口：自然语言问答，先判类型再调对应账。 */
function ask(question) {
  const q = String(question || '').trim();
  if (!q) return { ok: false, why: '要问什么' };
  if(/(?:能力盘点|有哪些能力|有什么能力|有什么缺口|有哪些缺口|多少(?:主入口|工具|零件|判据))/.test(q)){
    return {ok:true,via:'登记册与当前检出',a:require('./tenonrail-router-registry.cjs').inventoryReport(ROOT)};
  }
  /* 运行史：多久/最快/最慢/跑过几次/最近绿红/维修 */
  if (/跑多久|耗时|最快|最慢|平均|跑过几|运行|最近.*绿|最近.*红|维修/.test(q)) {
    const m = /([\w][\w-]*)(?:\.cjs)?/.exec(q.replace(/套件|这把|那把/g, ''));
    if (m && m[1] && !/多少|多久$|几秒|分钟/.test(m[1])) return runHistory(m[1]);
  }
  /* 发版富账：哪次发版/发了什么/方案/遗留——放在"发版跑多少套件"之前会被套件分支接走，
     这里只接"发版情况/哪次发版/最近发版/发了什么"。 */
  if (/哪次.*发版|最近.*发版|上次.*发版|发版.*情况|发版.*记录|发了什么|什么时候发版|发版方式|打.*apk|打包.*历史|apk.*比例|版本漂移|两张皮/.test(q)) return deploys(q);
  /* 账本健康度：信息全不全、从何时起、是否自动更新。 */
  if (/哪些账|信息全不全|账.*边界|账.*起|自动更新|留痕/.test(q) && !/调查过|查过/.test(q)) {
    const acc = overview().accounts;
    return { via: 'overview/accounts', q: q, accounts: acc,
      a: '共 ' + acc.length + ' 本账，全部自动更新：' + acc.map(function (x) {
        return x.name + ' ' + x.count + '条(' + String(x.since).slice(0, 10) + '起)';
      }).join('；') + '。历史边界：语义账从建账日起，之前无真账不编。' };
  }
  /* 文档动态：放哪/归档/滞留/副产物——打通文档管家与文档账。 */
  if (/放哪|该放|归档|滞留|文档现状|副产物|文档管理/.test(q)) return documents(q);
  /* 闸与断言底数（现算，不存死数）。 */
  /* 判据旧账（2026-11-29 主人令：认旧账不添新账、遇则治理）——字面钉死存量现算。 */
  if (/判据旧账|字面钉死|字面.*判据|降级.*判据|判据.*降级|四级.*判据|旧账.*判据/.test(q)) {
    try {
      const forge = require('./tenonrail-assert-forge.cjs');
      const high = forge.sweep();
      const total = high.reduce(function (a, x) { return a + x.risky.length; }, 0);
      return { via: 'assert-forge/sweep', q: q, checked: forge.sweepChecked(), highSuites: high.length,
        high: high.slice(0, 10),
        a: '判据旧账（认账不添账）：受检 ' + forge.sweepChecked() + ' 把心脏锁，' + high.length + ' 把有整行字面钉死，共 '
          + total + ' 处。按四级梯度（行为>结构>语义>文本）遇则治理；新判据由锻造机按四级生成，不添新账。' };
    } catch (e) { /* 锻造机不在回落通用底数 */ }
  }
  if (/多少闸|多少断言|多少判据|闸.*底|断言.*底/.test(q)) {
    const g = overview().gates;
    return { via: 'overview/gates', q: q, gates: g,
      a: '现有 ' + g.suitesWithAssert + ' 把套件含 ' + g.asserts + ' 条断言；套件文件 ' + g.suiteFiles
        + ' 把，其中发版跑 ' + g.shipSuites + ' 把（每次问答现算，不是存数）' };
  }
  /* 活动账：修了什么红/怎么修/是不是从根上/何时有这能力/坏过没/缺口/调查过什么。
     优先于静态零件检索——这些问的是"动态",答案在活动账不在零件册。 */
  if (/修了.{0,8}红|怎么修|怎么修的|从根上|临时补丁|半套|坏过|什么时候有|能力缺口|缺口|调查过|查过|留痕|故障|出了什么/.test(q)) {
    return activity(q);
  }
  /* 能力/零件：有没有…零件/功能/能力（优先于套件问题——"有没有套件管理的零件"是问零件不是问套件数） */
  if (/有没有|哪个零件|哪些零件|能力|功能|零件/.test(q) && !/多少|几把|跑多少/.test(q)) {
    const w = q.replace(/有没有|请问|什么|哪些|哪个|零件|能力|功能|管理|的|吗|？|\?/g, '').trim();
    return capability(w || q);
  }
  /* 机器：某机器有什么 */
  if (/机器/.test(q)) {
    const m = /(写稿机|落刀机|发版机|套件机|进化机|编排层|入库机|清扫机|审查机|记忆馆|档案机|鲁班锁|架构机)/.exec(q);
    if (m) return machine(m[1]);
  }
  /* 套件问题一律转管理器（它的 ask 已答发版多少/总数/播放/改文件用哪些） */
  if (/套件|发版|播放|改.*用哪些|一共多少/.test(q)) {
    const r = SUITE_MGR.ask(q);
    return Object.assign({ via: 'suite-manager' }, r);
  }
  /* 其余查记忆馆口径 */
  try {
    const r = MEM.query(q, { top: 5, consult: false });
    return { via: 'machine-memory', q: question, a: (r && r.hits || r && r.rows || []).length
      ? '机器记忆里查到相关口径' : '没查到，试试问套件/零件/机器/运行史', hits: (r && r.hits || r && r.rows || []).slice(0, 5) };
  } catch (e) { return { ok: false, why: '记忆馆查询失败：' + (e && e.message) }; }
}

function selfCheck() {
  const checks = [];
  function add(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const ov = overview();
  add('总览汇总机器/零件/套件/运行账', ov.parts.total > 20 && Object.keys(ov.parts.byMachine).length >= 3
    && Array.isArray(ov.suites) && typeof ov.runlog.records === 'number');
  const cap = capability('套件');
  add('能力检索能找到零件（非恒空）', cap.ok === true && cap.partCount > 0);
  const mc = machine('all');
  add('机器查询给能力清单', mc.ok === true && mc.count > 0);
  const partial = [...new Set(parts().map(p=>p.machine))].find(value=>typeof value==='string' && value.length>1);
  const partialHit = machine(partial.slice(0,-1)), unknown = machine('虚构且未登记的机器名称');
  add('部分匹配只显示登记的完整名称，查无结果不回显为机器名称', partialHit.matched.includes(partial) &&
    partialHit.a.includes('「'+partial+'」') && !unknown.a.includes(unknown.machine) && !machine('').ok);
  const totalQ = ask('一共多少套件');
  add('套件问转管理器且给数', /一共 \d+ 把/.test(totalQ.a || ''));
  const ov2 = ask('鲁班锁总览');
  add('未识别问题走记忆馆口径（不编答案）', !!ov2.via);
  const noHist = runHistory('zz-never-run-suite');
  add('无运行史如实说没有（不拿0冒充）', noHist.ok === false);
  const act = activity('修了什么红');
  add('活动账可查（工作/修红/能力动态留痕）', !!act.a && typeof act.kindTally === 'object'
    && Array.isArray(act.repairs));
  const doc = documents('文档现状');
  add('文档账接咨询台（管家报告+归档动态）', /文档账 \d+ 条/.test(doc.a || '')
    && !!doc.report && typeof doc.archived === 'number');
  const dep = deploys('最近发版');
  add('发版富账接咨询台（何时/更新/方案/红/遗留）', !!dep.a && (!!dep.latest || typeof dep.count === 'number'));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { ROOT: ROOT, ask: ask, capability: capability, machine: machine,
  overview: overview, runHistory: runHistory, activity: activity, documents: documents,
  deploys: deploys, parts: parts, selfCheck: selfCheck };

if (require.main === module) {
  const a = process.argv.slice(2);
  const cmd = a[0] || 'ask';
  if (cmd === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  let out;
  if (cmd === 'ask') out = ask(a.slice(1).join(' '));
  else if (cmd === '--capability') out = capability(a.slice(1).join(' '));
  else if (cmd === '--machine') out = machine(a.slice(1).join(' '));
  else if (cmd === '--suite') out = SUITE_MGR.ask(a.slice(1).join(' '));
  else if (cmd === '--overview') out = overview();
  else if (cmd === '--activity') out = activity(a.slice(1).join(' '));
  else if (cmd === '--docs') out = documents(a.slice(1).join(' ') || '文档现状');
  else if (cmd === '--deploys') out = deploys(a.slice(1).join(' ') || '最近发版');
  else out = { ok: false, why: '未知命令，先无参看用法' };
  console.log(JSON.stringify(out, null, 2));
}
