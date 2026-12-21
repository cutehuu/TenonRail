#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 机器收工账（2026-11-20）
 *
 * 病：进化机只接发版机。落刀机落刀时发现稿有问题、或撞上未知异常，这件事
 *     没有任何账可查——机器只吐 exit code，过程全丢。进化机也就没法"据此修机器"。
 *
 * 法：每台机器收工时写一份**过程账**（不是结果账）：
 *   { machine, phase, ok, head, signals[], next }
 * 信号只记「看到的事实」（可核原文），不记猜测；临时修补过也要记（说明这里出过问题）。
 *
 * 归属：账本类（docs/wip/_机器收工账.jsonl），追加写、不参与施工口追责。
 *
 * 用法：
 *   node scripts/lib/tenonrail-work-report.cjs                 看最近报告摘要
 *   node scripts/lib/tenonrail-work-report.cjs --json          机读
 *   node scripts/lib/tenonrail-work-report.cjs --routes        信号分类表
 *   node scripts/lib/tenonrail-work-report.cjs --self-check    判定器自证
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const LEDGER_REL = 'docs/wip/_机器收工账.jsonl';

/**
 * 信号 → 谁修、能不能自动。
 * 这张表是本方案的核心知识：**修"机器怎么干活"可以自动，修"产品长什么样、内容写什么"必须人**。
 */
const SIGNAL_ROUTES = [
  { kind: 'ledger-drift', re: /clean total[^|]*不符|账不同步|ranList|名单基线|incloud|账.*过期/i, owner: 'ledger-tool', zone: 'green',
    why: '账与树对齐（跑对应工具的 --write/--add）' },
  { kind: 'pending-commit', re: /改完不提交|HEAD 漂移|clean.*过期|灰区.*脏|待收口/i, owner: 'edit-tail', zone: 'green',
    why: 'node scripts/tenonrail-edit-tail.cjs --flush（或写者命令成功自动跟尾）' },
  { kind: 'registry-gap', re: /未登记|漏注册|孤儿套件|幽灵套件|unnamed|ci-subset|suite-labels|三道账/i, owner: 'suite-machine', zone: 'green',
    why: '套件机 --repair 一次做齐三道账' },
  { kind: 'half-archive', re: /半截|缺 manifest\.json|rollback-shadow|\.partial/i, owner: 'ota-history', zone: 'green',
    why: '清 .partial 残渣（sweepPartials）' },
  { kind: 'env-anomaly', re: /写盘|沙箱|环境不合格|锁残留|端口占用|TENONRAIL_DEPLOY_DAEMON|safe-delete|shim/i, owner: 'env-isolation', zone: 'green',
    why: '隔离机净环境重跑' },
  { kind: 'draft-structure', re: /行号|凹槽|引文|锚.*(找不到|失效|对不上|未对齐)|槽位|census|未齐|写作成稿/i, owner: 'draft-machine', zone: 'green',
    why: '只补结构（--renew 重钉/--fill 补槽），不代写内容' },
  /* 抬顶类（基线涨了）：抬顶＝放宽棘轮，--raise 要 knife+why，必须人点头。
     单列一类是为了不让它掉进 ledger-drift（那一类是绿区、会被自动修）。 */
  { kind: 'ledger-raise', re: /抬顶|基线.*(涨|超)|现读.*(高于|超).*基线|五格|未申报的涨/i, owner: 'human', zone: 'gray',
    why: '基线/棘轮涨了：--raise 要 knife+why，人点头；或把新增边/环消掉' },
  { kind: 'draft-machine-gap', re: /无唯一现网锚|语义槽仍余|heartUnfillable|fill-heart|语义槽未齐.*停机/i, owner: 'edit-guard', zone: 'gray',
    why: '写稿机填心/语义槽：改 scripts/ 或起进化快稿，不拿 renew 糊机器件' },
  { kind: 'tool-anomaly', re: /MODULE_NOT_FOUND|Cannot find module|undefined|TypeError|工具自身|exit 钩子|清扫钩子|探路/i, owner: 'edit-guard', zone: 'gray',
    why: '要改机器代码：施工口报锚点＋自证，每轮最多 1 次' },
  { kind: 'gate-mismatch', re: /闸.*(误判|拦住|拖死)|假红|假绿|ready 红|gate FAIL|全仓闸/i, owner: 'edit-guard', zone: 'gray',
    why: '改闸必须变异自证（改坏→闸红→改回→绿）' },
  /* 流程缺环：闸要的东西没人产、某个顺序只靠人记。
     这是「该长零件」的信号——进化机六步的③起草④落刀，但**必须人点头才落刀**（长零件是设计决定）。 */
  /* 反证红/污染：反证件自身崩了或环境被污染，不是产品行为问题。
     单列一类，避免文本里的「断言红」把它误判到 product-behavior（红区）。 */
  { kind: 'counterproof-red', re: /反证红|反证.*红|污染工作区|counterproof/i, owner: 'edit-guard', zone: 'gray',
    why: '反证件/污染：先隔离机判真假（环境/污染假红），再决定改反证件' },
  { kind: 'ship-suite-red', re: /suite FAIL|套件红|local\/[a-z0-9-]+-heart/i, owner: 'supervisor', zone: 'gray',
    why: '套件红：停链后监督方（主会话）对照拍板与断言自决续修，不停等主人' },
  { kind: 'ship-chain-red', re: /preflight|链红|发版五检|产品件收口/i, owner: 'supervisor', zone: 'gray',
    why: '先收齐发版红因并停止外发。进化机逐组核验，原派发取得完整修复交接后才能续发' },
  { kind: 'part-gap', re: /没人产|没有口|缺环|只写在人脑|靠人记|要 §|执行记录/i, owner: 'draft-machine', zone: 'gray',
    why: '缺零件：该长零件须人点头后才落刀；过程内能加则加；越边界进化机 intake；监督方技术自决' },
  /* 排障机专用（2026-11-25）：定层剧本的"未建层"是 scripts/lib 机器件缺口，不是产品提案稿。
     单列一类避免被 part-gap 的 owner=draft-machine 引去写产品稿（实战 J1 根因）。 */
  { kind: 'debug-layer-gap', re: /未建层剧本|层=unknown|缺层剧本零件|层剧本/i, owner: 'edit-guard', zone: 'gray',
    why: '排障机未建层剧本：机器件(scripts/lib/tenonrail-root-layer.cjs)补层，走施工口变异自证；监督方技术自决，不写产品提案稿' },
  { kind: 'draft-content', re: /内容.*不对|写错|拍板.*(缺|未定)|正文.*错/i, owner: 'human', zone: 'red',
    why: '稿写什么、拍板怎么定，是主人停点（未拍板才等人）' },
  { kind: 'product-behavior', re: /产品.*(行为|不符)|断言红|付费开关|排版|点击无响应|paid notify/i, owner: 'supervisor', zone: 'gray',
    why: '行为与断言：监督方对照拍板与行业最优自决；真产品形态未定才升主人停点' },
  { kind: 'judgement', re: /判据.*(松|紧|该不该)|阈值|放宽|缩小.*范围/i, owner: 'supervisor', zone: 'gray',
    why: '判据松紧：监督方技术自决（须抬顶时走 --raise 带 knife+why，不默默改断言）' },
];

const KNOWN_KINDS = SIGNAL_ROUTES.map(function (r) { return r.kind; });

function norm(rel) { return String(rel || '').replace(/\\/g, '/'); }

/** 未登记的信号类型不猜：一律灰区转人，并说清「先补表」。 */
function routeSignal(sig) {
  const kind = String((sig && sig.kind) || '');
  const hit = SIGNAL_ROUTES.filter(function (r) { return r.kind === kind; })[0];
  if (hit) {
    const owner=kind==='ship-chain-red' && sig.machine==='ship' ? 'evolution-machine' : hit.owner;
    return { kind: hit.kind, owner: owner, zone: hit.zone, auto: hit.zone === 'green', why: hit.why,
      matched: 'kind' };
  }
  /* 文本兜底：别的机器给的 kind 未必是我们的词汇（如红因库的 gate-fail/assert-fail）。
     只在**唯一命中**时才认——多类都像，说明分不清，转人。 */
  const blob = [String((sig && sig.text) || ''), String((sig && sig.target) || '')].join(' ');
  const byText = blob.trim() ? SIGNAL_ROUTES.filter(function (r) { return r.re && r.re.test(blob); }) : [];
  if (byText.length === 1) {
    const r = byText[0];
    return { kind: r.kind, owner: r.owner, zone: r.zone, auto: r.zone === 'green',
      why: r.why + '（按文本判，原 kind=' + (kind || '空') + ' 不是本表词汇）', matched: 'text' };
  }
  return {
    kind: kind || '(空)', owner: 'human', zone: 'gray', auto: false, matched: 'none',
    why: byText.length > 1
      ? '文本同时像 ' + byText.map(function (r) { return r.kind; }).join('/') + '：分不清，转人'
      : '未登记的信号类型：先往 SIGNAL_ROUTES 补一条，别猜',
  };
}

function normalizeSignal(sig) {
  const s = sig || {};
  return {
    kind: String(s.kind || ''),
    severity: String(s.severity || 'blocking'),
    target: norm(s.target),
    text: String(s.text || '').slice(0, 400),
    patched: s.patched === true,
    how: String(s.how || ''),
  };
}

function ledgerPath(opts) {
  if (opts && opts.file) return String(opts.file);
  /* TENONRAIL_WORK_REPORT_FILE：套件/演练用，避免往真账写测试数据 */
  const env = String(process.env.TENONRAIL_WORK_REPORT_FILE || '').trim();
  if (env) return env;
  return path.join(ROOT, LEDGER_REL);
}

function read(opts) {
  const o = opts || {};
  const file = ledgerPath(o);
  if (!fs.existsSync(file)) return [];
  let rows = [];
  try {
    rows = String(fs.readFileSync(file, 'utf8')).split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(Boolean);
  } catch (e) { return []; }
  // 排障复核以追加的同窗回执收敛。原始问题及当时的只读投影均保留，不把历史失败改成成功。
  const resolved=new Map();
  for(let i=rows.length-1;i>=0;i--){
    const r=rows[i];
    if(r?.machine!=='debug' || !r.runId)continue;
    if(r.phase==='daily-verified' && r.ok===true)resolved.set(r.runId,r.at);
    if(!r.ok && (r.phase==='daily'||r.phase==='daily-pending') && resolved.has(r.runId)){
      rows[i]={...r,resolveAt:resolved.get(r.runId),signals:(r.signals||[]).map(s=>({...s,patched:true,patchedHow:'排障同窗复核'}))};
    }
  }
  if (o.sinceHours) {
    const cut = Date.now() - Number(o.sinceHours) * 3600 * 1000;
    rows = rows.filter(function (r) { return (Date.parse(String(r.at || '')) || 0) >= cut; });
  }
  if (o.machine) rows = rows.filter(function (r) { return r.machine === o.machine; });
  return rows;
}

/** 失败的收工账必须有可抄的 next（2026-11-25 十维·过程账）。
 *  历史 2 条失败账 next 为空 = 断档。默认按 signal.how → 按 kind 标准命令 → 通用排查入口，
 *  全是真能抄的命令，不是占位假值。成功账仍可空。 */
function defaultNext(machine, phase, signals) {
  const first = (signals || []).filter(Boolean)[0];
  if (first && first.how) return String(first.how);
  const byKind = {
    'gate-mismatch': 'node scripts/tenonrail-ship-machine.cjs --status',
    'ship-chain-red': 'node scripts/deploy-orchestrator.cjs --status',
    'draft-structure': 'node scripts/tenonrail-draft-machine.cjs --resume --follow',
    'registry-gap': 'node scripts/tenonrail-sweep-hosts.cjs --check',
    'ledger-drift': 'node scripts/tenonrail-suite-machine.cjs --repair',
  };
  if (first && byKind[first.kind]) return byKind[first.kind];
  return 'node scripts/tenonrail-ship-machine.cjs --status（未登记 next，先查发版断点）';
}

// Only the matching admission entry created by the release producer may supply
// a dispatch to a new closeout. This never changes previously recorded rows.
function admissionBinding(report,book,project) {
  if (report.machine!=='deploy' || !report.runId || !report.taskId || !report.phase || !report.head) return null;
  if (!book || book.readError || book.damagedLines?.length) return null;
  const matches=book.rows.filter(r=>r.kind==='release-admission-failed' && r.intentId==='release'
    && r.failureId===report.runId);
  if (matches.length!==1) return null;
  const row=matches[0];
  return row.taskId===report.taskId && row.stage===report.phase && row.admissionHead===report.head
    && project && row.project===project && /^console-\d+-[a-f0-9]+$/.test(row.runId)
    ? {consoleRunId:row.runId,taskId:row.taskId,project:row.project} : null;
}

/**
 * 收工上报（机器在收工路径上调这个）。成功也要报——成功但过程修过，尤其要报。
 * 幂等：同一 runId + phase 只留第一条（重复调用不产生两条）。
 */
function end(report, opts) {
  const r = report || {};
  if (!r.machine) return { ok: false, why: '缺 machine：收工报告必须说清是哪台机器' };
  const row = {
    at: new Date().toISOString(),
    runId: String(r.runId || (r.machine + '-' + Date.now())),
    machine: String(r.machine),
    phase: String(r.phase || ''),
    ok: r.ok === true,
    head: String(r.head || ''),
    signals: (Array.isArray(r.signals) ? r.signals : []).map(normalizeSignal),
    /* 失败必带可抄 next（过程账验收）；成功保留原样 */
    next: String(r.next || (r.ok === true ? '' : defaultNext(r.machine, r.phase,
      (Array.isArray(r.signals) ? r.signals : []).map(normalizeSignal)))),
  };
  if (r.channel) row.channel = String(r.channel);
  // 在收工时绑定项目，避免体检时按当前窗口猜旧账归属。
  const owner=opts?.file || process.env.TENONRAIL_WORK_REPORT_FILE ? r.project : require('./tenonrail-paths.cjs').currentProject()?.project;
  if (owner) row.project=owner;
  if (r.taskResult) {
    try {
      const key={project:owner,taskId:r.taskId,runId:row.runId,version:r.version,dispatch:r.dispatch};
      const value=require('./tenonrail-task-result.cjs').read(r.taskResult,key);
      if (value.action==='commit'&&(value.scope.version!==row.head||row.machine!=='machine-edit'))
        return {ok:false,why:'入库凭据与原件不符'};
      if (row.ok!==(value.state==='completed')) return {ok:false,why:'收工与原任务结果不符'};
      row.taskId=r.taskId;
      row.taskResult=value;
    } catch { return {ok:false,why:'收工缺原任务结果或归属不符'}; }
  }
  if (r.machine==='deploy' && !opts?.file && !process.env.TENONRAIL_WORK_REPORT_FILE) {
    const binding=admissionBinding(r,require('./tenonrail-console-bus.cjs').inspect(),require('./tenonrail-paths.cjs').currentProject()?.project);
    if (binding) Object.assign(row,binding);
  }
  if (r.recovery) {
    row.recovery = { ...r.recovery, consoleRunId: process.env.TENONRAIL_CONSOLE_RUNID || '' };
  }
  const file = ledgerPath(opts);
  const exists = read(opts).find(function (x) {
    return x.machine === row.machine && x.runId === row.runId && x.phase === row.phase;
  });
  if(exists && (exists.taskResult||row.taskResult)) {
    if (!require('node:util').isDeepStrictEqual(row.taskResult,exists.taskResult)||row.ok!==exists.ok)
      return {ok:false,why:'同次收工已有其他结果'};
    return {ok:true,skipped:true,row:exists};
  }
  if(exists && row.machine==='machine-memory' && row.phase==='write'){
    if(exists.signals?.[0]?.text!==row.signals[0]?.text)return {ok:false,why:'记忆信号正文与原件不同'};
    return {ok:true,skipped:true,row:exists};
  }
  if (exists) return { ok: true, skipped: true, row: row };
  /* 统一写入门面：总账真相源 + 旧路径投影。
     夹具识别以"最终 file ≠ 真账路径"为准（覆盖 opts.file 与 TENONRAIL_WORK_REPORT_FILE 两种夹具）。 */
  try {
    const books = require('./tenonrail-machine-books.cjs');
    const isFixture = file !== path.join(ROOT, LEDGER_REL);
    if (!isFixture && (row.machine==='debug' || (row.machine==='machine-memory' && row.phase==='write'))) {
      // 只修复主册已写、兼容账漏写的中断，不重发原单，不按本次时间重造历史行。
      const current=books.inspectRows(file);
      if(current.readError || current.damagedLines.length) return {ok:false,why:'收工投影不可核实'};
      const prior=[];
      for (const f of books.bookFiles('work-report')) {
        const page=books.inspectRows(f);
        if(page.readError||page.damagedLines.length)return {ok:false,why:'收工主册不可核实'};
        prior.push(...page.rows.filter(r=>r.sub==='work-report' && r.raw?.machine===row.machine && r.raw.runId===row.runId));
      }
      for(const {raw} of prior) {
        if(row.machine==='machine-memory' && (raw.phase!==row.phase || raw.signals?.[0]?.text!==row.signals[0]?.text))
          return {ok:false,why:'不能以不同记忆正文补写已有收工信号'};
        if(current.rows.some(r=>r.machine===raw.machine && r.runId===raw.runId && r.phase===raw.phase))continue;
        const recovered=books.restoreProjection('work-report',raw);
        if(!recovered.ok)return recovered;
        if(raw.phase===row.phase)return {ok:true,skipped:true,recovered:true,row:raw};
      }
    }
    const w = books.append('work-report', row, isFixture ? { file: file } : {});
    if (!w.ok) return { ok: false, why: w.totalOk?'收工主册已写，兼容投影失败':'收工主册写入失败', row: row };
  } catch (e) { return { ok: false, why: '写不进账：' + ((e && e.message) || e), row: row }; }
  return { ok: true, row: row };
}

/**
 * 消账（2026-11-25 排障机实战 L1）：同一 runId 的旧 pending 账，在新一轮已无缺口时收敛。
 * 只动 signals 的 patched 标记 + ok，保留原行其它字段与 at（可追溯"这是一次收敛"）；
 * 不是删行、不是涂绿——触发条件是调用方实测确认缺口消失，且有 resolveAt 留痕。
 * 只有同 machine + 同 runId + 当前 ok!==true 的行会被收敛；找不到就 no-op。
 */
function resolvePending(machine, runId, opts) {
  const file = ledgerPath(opts);
  if (!fs.existsSync(file)) return { ok: false, why: '账不存在' };
  const lines = String(fs.readFileSync(file, 'utf8')).split(/\r?\n/);
  let hit = 0;
  const out = lines.map(function (ln) {
    if (!ln.trim()) return ln;
    let r;
    try { r = JSON.parse(ln); } catch (e) { return ln; }
    if (String(r.machine) !== String(machine) || String(r.runId) !== String(runId) || r.ok === true) return ln;
    hit += 1;
    r.ok = true;
    r.resolveAt = new Date().toISOString();
    r.signals = (Array.isArray(r.signals) ? r.signals : []).map(function (s) {
      return Object.assign({}, s, { patched: true, patchedHow: '同窗重跑已无缺口（排障机收敛）' });
    });
    return JSON.stringify(r);
  });
  if (!hit) return { ok: true, changed: 0 };
  try {
    fs.writeFileSync(file, out.join('\n'), 'utf8');
    return { ok: true, changed: hit };
  } catch (eW) { return { ok: false, why: '写回失败：' + ((eW && eW.message) || eW) }; }
}

/** 每台机器最近一条报告（看"现在各机什么状态"）。 */
function latestPerMachine(opts) {
  const rows = read(opts);
  const map = {};
  rows.forEach(function (r) {
    const m = String(r.machine || '?');
    const t = Date.parse(String(r.at || '')) || 0;
    if (!map[m] || t > (Date.parse(String(map[m].at || '')) || 0)) map[m] = r;
  });
  return map;
}

/** 发版单飞锁在跑（与 release-auto 同判据）。脏产品树在此窗内不催写稿续跑。 */
function shipWindowActive() {
  let intake;
  try { intake = require('./tenonrail-evolution-intake.cjs'); } catch (e) { return false; }
  return intake.shipWindowActive();
}

function enrichRoute(sig, route) {
  const r = Object.assign({}, route);
  const text = String((sig && sig.text) || '');
  if (shipWindowActive() && /产品面树不干净|treeDirty|树不干净|C 层状态槽/.test(text)) {
    r.defer = true;
    r.why = String(r.why || '') + '；发版窗内产品脏树预期，推迟写稿/落刀续跑';
    r.auto = false;
  }
  return r;
}

/** 拍平成待办信号（不含已修补的、不含 ok 的）。 */
function pendingSignals(opts) {
  const out = [];
  read(opts).forEach(function (r) {
    if (r.ok === true) return;
    (r.signals || []).forEach(function (s) {
      if (s.patched === true) return;
      const route = enrichRoute(s, routeSignal(s));
      const original = r.machine==='deploy' && r.consoleRunId
        ? {consoleRunId:r.consoleRunId,taskId:r.taskId,project:r.project} : {};
      out.push(Object.assign({}, s, original, { machine: r.machine, phase: r.phase, runId: r.runId, at: r.at,
        next: String(r.next || ''), route: route }));
    });
  });
  return out;
}

/**
 * 开工链（kickoff-cut）的收工点 → 信号。
 * 它的形状是「一串 step，任一红即 return」，所以每个 return 都是收工点——
 * 接入只需一行：`wr.end(wr.fromKickoff({ ok: r.ok, steps: r.steps, plan: rel, out: r.out }))`。
 * 步骤名→信号是**白名单映射**；不在表里的步骤记 tool-anomaly（未知即灰区，不猜）。
 */
/** 开工装配链（kickoff-cut）vs 落刀格位流水（knife-line --once）；旧账 machine=knife 靠启发式区分。 */
function isKickoffMachine(machine, row) {
  const m = String(machine || '');
  if (m === 'kickoff') return true;
  if (m !== 'knife') return false;
  const r = row || {};
  if (/kickoff-cut/.test(r.next || '')) return true;
  if (String(r.channel) === 'assembly') return true;
  if (String(r.phase) === 'apply') {
    return (r.signals || []).some(function (s) {
      return /^(deliver|flip-phase|receipt|ready|apply|commit|cut-guard) 红/.test(String(s.text || ''));
    });
  }
  return false;
}

function isKnifeLineMachine(machine, row) {
  const m = String(machine || '');
  if (m === 'knife-line') return true;
  if (m !== 'knife') return false;
  return !isKickoffMachine(m, row);
}

const KICKOFF_STEP_SIGNAL = {
  deliver: 'draft-structure',        // 稿不齐 → 写稿机（只补结构）
  'flip-phase': 'tool-anomaly',      // 相位翻不动 → 工具
  receipt: 'tool-anomaly',           // 凭据续签失败 → 工具
  'review-sync': 'part-gap',         // 审结同步没有口 → 缺环
  ready: 'gate-mismatch',            // 全仓闸拦住 → 改闸（须人点头）
  'exec-readback': 'part-gap',       // 闸要执行记录但没人产 → 长零件
  commit: 'tool-anomaly',
  'virus-bump': 'env-anomaly',       // 病毒钟/环境
  'virus-commit': 'tool-anomaly',
  'cut-guard': 'tool-anomaly',
  'cut-evidence': 'tool-anomaly',
};

function fromKickoff(res) {
  const r = res || {};
  const steps = Array.isArray(r.steps) ? r.steps : [];
  const plan = norm(r.plan);
  const signals = [];
  steps.forEach(function (st) {
    if (!st || st.ok !== false) return;
    let kind = KICKOFF_STEP_SIGNAL[String(st.id)] || 'tool-anomaly';
    const note = String(st.note || '');
    /* apply 红要看它到底红在哪：
       行号/凹槽/锚/引文对不上 ⇒ 稿的结构问题（写稿机可修）；
       其余 ⇒ 落刀机自己的代码异常。 */
    if (String(st.id) === 'apply') {
      kind = /行号|凹槽|锚|引文|对不上|未对齐/.test(note + ' ' + String(r.out || ''))
        ? 'draft-structure' : 'tool-anomaly';
    }
    signals.push({
      kind: kind,
      severity: 'blocking',
      target: (kind === 'draft-structure' || kind === 'gate-mismatch') && plan ? plan : '',
      text: String(st.id) + ' 红：' + (note || '（无说明）'),
      patched: false,
    });
  });
  /* 开工链自己抛异常（没有 steps 可映射）：记一条 tool-anomaly，别让它消失。 */
  if (r.crash) {
    signals.push({
      kind: 'tool-anomaly', severity: 'blocking', target: plan,
      text: '开工链抛异常：' + String(r.crash).slice(0, 200), patched: false,
    });
  }
  // 同一派发只能有一份复验结果。没有实际复验时保留生成进度，不能把提交号升级成通过。
  const checks=steps.filter(st=>st?.id==='cut-evidence');
  const commit=steps.findLast(st=>st?.id==='commit' && st.sync)?.sync;
  const evidence=checks.length===1 ? checks[0].evidence : null;
  const invalid=!!(commit || checks.length) && (!evidence || !checks[0].ok || evidence.verified!==true
    || evidence.productSha!==r.commitSha || !evidence.sync?.complete
    || !require('node:util').isDeepStrictEqual(evidence.sync,commit));
  return {
    machine: 'kickoff',
    channel: 'assembly',
    phase: 'apply',
    ok: r.ok === true,
    head: String(r.head || ''),
    signals: signals,
    next: plan ? 'node scripts/tenonrail-kickoff-cut.cjs ' + plan : '',
    recovery: recovery(plan, r.ok ? (r.verified && !invalid ? 'cut-verified' : 'cut-applied') : 'cut-stopped', {
      // ready 等前置红可能已按规则继续施工。保留所有信号，续接点只取最终停下的步骤。
      step: steps.findLast(st => st && st.ok === false)?.id,
      commit: r.commitSha || '',
      ...(evidence ? {cutEvidence:evidence} : commit ? {sync:commit} : {}),
    }),
  };
}

/**
 * 落刀流水（`tenonrail-knife-line --once`）的收工点 → 信号。
 *
 * 病：以前只有 `tenonrail-kickoff-cut` 这条包装链会上报，真正天天跑的是 `tenonrail-knife-line --once`
 *     （编排层第⑤拍、人手工落刀都走它）。于是「落刀停在哪」，机器一条账也没有。
 * 法：它的所有出口都过 `finish(code,payload)`，接一次就全覆盖——不必在二十个 return 上各写一行。
 *
 * 表里没有的 code 一律 tool-anomaly（未知即灰区：让进化机调施工口看落刀机代码，不猜）。
 */
const KNIFE_CODE_SIGNAL = {
  'apply-red': 'draft-structure',   // 还要看红在哪：锚/凹槽归稿，其余归落刀机
  'not-six-green': 'draft-structure',
  'bad-draft': 'draft-structure',
  'missing-draft': 'part-gap',
  'not-cut-draft': 'part-gap',
  'untracked-draft': 'part-gap',
  'dirty-tree': 'part-gap',
  'no-suite': 'part-gap',
  'left-cell': 'part-gap',
  'suite-red': 'ship-suite-red',
  'write-partial': 'tool-anomaly',
  'shell-unbumped': 'tool-anomaly',
  'leave-failed': 'tool-anomaly',
  'event-failed': 'tool-anomaly',
  'head-missing': 'tool-anomaly',
};
const KNIFE_OK_CODES = { applied: 1, leave: 1, 'leave-delegated': 1, empty: 1, next: 1 };

function recovery(plan, state, evidence = {}) {
  if (!plan) return undefined;
  const draft = norm(path.relative(ROOT, path.resolve(ROOT, plan)));
  if (!/^docs\/.+\.md$/i.test(draft)) return undefined;
  return { taskId: 'draft:' + (process.platform === 'win32' ? draft.toLowerCase() : draft), draft, state, ...evidence };
}

/**
 * 写稿机（--fill / --deliver / --once）收工点 → 信号。
 * 成功也报；过程里 unfillable／写完门／自检红要分开：稿结构 vs 机器件。
 */
function fromDraft(res) {
  const r = res || {};
  const cmd = String(r.command || '').replace(/^--/, '') || String(r.phase || 'unknown');
  const plan = norm(r.plan || r.target || '');
  const ec = r.exitCode != null ? Number(r.exitCode) : (r.ok === true ? 0 : 1);
  const ok = r.ok === true && ec === 0;
  const signals = [];
  function push(kind, text, target, severity) {
    signals.push({
      kind: kind,
      severity: severity || 'blocking',
      target: norm(target || plan),
      text: String(text || '').slice(0, 400),
      patched: false,
    });
  }
  const blob = [String(r.reason || ''), String(r.message || '')].join(' ');
  /* 用法错不是机器故障（2026-11-20d）：`--deliver` 不给稿、多交位置参数这类，
     原先把它们记成 tool-anomaly 指向 scripts/tenonrail-draft-machine.cjs，等于叫施工口去改一段没坏的代码。
     纯用法错只写报告（留一条 ok:false 便于看谁在用错），不产信号。 */
  const usageOops = /必须给|不认识的参数|缺子命令|多交了位置参数/.test(blob);
  if (!ok && usageOops) {
    return {
      machine: 'draft', phase: cmd, ok: false, head: String(r.head || ''),
      signals: [], next: '', runId: String(r.runId || ''),
    };
  }
  const slots = []
    .concat(Array.isArray(r.unfillable) ? r.unfillable : [])
    .concat(Array.isArray(r.heartUnfillable) ? r.heartUnfillable : [])
    .concat(Array.isArray(r.nonWallGaps) ? r.nonWallGaps : []);
  const heartHitN = Number(r.heartHitN || 0);
  slots.forEach(function (u) {
    const label = typeof u === 'string' ? u : String((u && (u.slot || u.id || u.cell)) || JSON.stringify(u)).slice(0, 120);
    const machineish = /无唯一现网锚|fill-heart|语义槽|heart/i.test(label + blob);
    const partialRowGap = /^拍板\d+ 无唯一现网锚/.test(label) && heartHitN > 0;
    const kind = partialRowGap ? 'draft-structure'
      : (machineish ? 'draft-machine-gap' : 'draft-structure');
    const target = partialRowGap ? plan
      : (machineish ? 'scripts/lib/tenonrail-draft-fill-heart.cjs' : plan);
    push(kind, '语义槽：' + label, target);
  });
  (Array.isArray(r.blockedBy) ? r.blockedBy : []).forEach(function (b) {
    const kind = /行号|凹槽|锚|引文|写作成稿|槽位|census/.test(String(b)) ? 'draft-structure' : 'part-gap';
    push(kind, '写完门：' + b, plan);
  });
  if (Array.isArray(r.failed) && r.failed.length) {
    push('tool-anomaly', '零件自检红：' + r.failed.map(function (f) { return f.name || f; }).join('；').slice(0, 200),
      'scripts/lib/tenonrail-draft-machine.cjs');
  }
  if (!ok && !signals.length) {
    if (/无唯一现网锚|fill-heart|heartUnfillable|语义槽.*停机/.test(blob)) {
      push('draft-machine-gap', blob.slice(0, 200), 'scripts/lib/tenonrail-draft-fill-heart.cjs');
    } else if (/零件自检|抛错|TypeError|MODULE_NOT_FOUND|工具自身/.test(blob)) {
      push('tool-anomaly', blob.slice(0, 200), 'scripts/tenonrail-draft-machine.cjs');
    } else if (/入库未绿|点名提交|pre-commit|暂存面/.test(blob)) {
      /* 交付绿但入库被拦（暂存面里有别人的件 / 稿被手改）＝并发窗或流程，不是写稿机代码坏。
         2026-11-20d：原先这里落到 tool-anomaly→scripts，把施工口引去改写稿机。 */
      push('part-gap', blob.slice(0, 200), '');
    } else if (/取不到目标稿|缺稿|稿不存在/.test(blob)) {
      /* 缺稿＝机器不造稿（写稿机的既有边界），归流程缺环，不指任何脚本 */
      push('part-gap', blob.slice(0, 200), '');
    } else if (/树不干净|treeDirty|产品面树/.test(blob)) {
      push('part-gap', blob.slice(0, 200), '');
    } else if (/行号|凹槽|锚|引文|槽位|census|写作成稿|drift|机器账/.test(blob)) {
      push('draft-structure', blob.slice(0, 200), plan);
    } else if (r.message) {
      push('tool-anomaly', String(r.message).slice(0, 200), 'scripts/tenonrail-draft-machine.cjs');
    } else if (blob.trim()) {
      push('draft-structure', blob.slice(0, 200), plan);
    }
  }
  let next = '';
  if (!ok && plan) {
    if (signals.some(function (s) { return s.kind === 'draft-structure' && /\.md$/i.test(s.target); })) {
      next = 'node scripts/tenonrail-draft-machine.cjs --renew ' + plan + ' --write（或 --fill 补槽）';
    } else if (signals.some(function (s) { return s.kind === 'draft-machine-gap' || /^scripts\//.test(s.target); })) {
      next = 'node scripts/tenonrail-evolution-machine.cjs --intake --hours=1（机器件：进化快稿→落刀 scripts/）';
    } else {
      next = 'node scripts/tenonrail-draft-machine.cjs --blueprint ' + plan;
    }
  } else if (ok && plan && /\.md$/i.test(plan)) {
    next = 'node scripts/tenonrail-draft-machine.cjs --deliver ' + plan + '（或主人写开工→kickoff-cut）';
  }
  return {
    machine: 'draft',
    phase: cmd,
    ok: ok,
    head: String(r.head || ''),
    signals: signals,
    next: next,
    runId: String(r.runId || ''),
    recovery: cmd === 'deliver' ? recovery(plan,
      ok && r.deliverable === true ? 'draft-delivered' : 'draft-stopped', {
        commit: typeof r.commit?.sha === 'string' ? r.commit.sha : '',
      }) : undefined,
  };
}

function fromKnife(res) {
  const r = res || {};
  const code = String(r.code || '');
  const draft = norm(r.draft);
  const cell = String(r.cell || '');
  const message = String(r.message || '').slice(0, 200);
  const blob = [message, String(r.lines || '')].join(' ');
  const signals = [];
  if (!KNIFE_OK_CODES[code]) {
    let kind = KNIFE_CODE_SIGNAL[code] || 'tool-anomaly';
    /* apply 红分两种：锚/凹槽/引文对不上＝稿的结构（写稿机 --renew 可修）；
       其余（写一半、壳号、异常）＝落刀机自己的事。 */
    if (code === 'apply-red' && !/行号|凹槽|锚|引文|槽位|census|未齐/.test(blob)) kind = 'tool-anomaly';
    signals.push({
      kind: kind,
      severity: 'blocking',
      target: (kind === 'draft-structure' || kind === 'part-gap') ? draft : '',
      text: '落刀停在 ' + (code || '(空 code)') + (cell ? '（' + cell + '）' : '') + '：' + (message || '（无说明）'),
      patched: false,
    });
  }
  return {
    machine: 'knife-line',
    channel: 'cell',
    phase: String(r.phase || 'once'),
    ok: r.ok === true || !!KNIFE_OK_CODES[code],
    head: String(r.head || ''),
    signals: signals,
    next: String(r.next || (draft
      ? 'node scripts/tenonrail-knife-line.cjs --once --cell=' + cell
      : 'node scripts/tenonrail-knife-line.cjs --next')),
    recovery: cell && code !== 'left-cell' ? recovery(draft,
      ['leave', 'leave-delegated'].includes(code) ? 'cell-verified'
        : code === 'applied' ? 'cut-applied' : 'cut-stopped', { cell, result: code }) : undefined,
  };
}

function summarize(opts) {
  const rows = read(opts || { sinceHours: 24 });
  if (!rows.length) return '（近 24h 没有机器收工报告）';
  const L = [];
  const byMachine = {};
  rows.forEach(function (r) {
    byMachine[r.machine] = byMachine[r.machine] || [];
    byMachine[r.machine].push(r);
  });
  L.push('机器 ' + Object.keys(byMachine).length + ' 台 / 报告 ' + rows.length + ' 份');
  Object.keys(byMachine).forEach(function (m) {
    const rs = byMachine[m];
    const bad = rs.filter(function (r) { return r.ok !== true; }).length;
    const patched = rs.reduce(function (n, r) {
      return n + (r.signals || []).filter(function (s) { return s.patched === true; }).length;
    }, 0);
    L.push('  ' + m + '：' + rs.length + ' 份，失败 ' + bad + (patched ? '，过程修补 ' + patched + ' 处' : ''));
  });
  const pend = pendingSignals(opts || { sinceHours: 24 });
  const green = pend.filter(function (s) { return s.route.zone === 'green'; });
  const gray = pend.filter(function (s) { return s.route.zone === 'gray'; });
  const red = pend.filter(function (s) { return s.route.zone === 'red'; });
  L.push('待办信号：绿区可自动 ' + green.length + '／灰区监督续修 ' + gray.length + '／红区主人停点 ' + red.length);
  pend.slice(0, 8).forEach(function (s) {
    L.push('  [' + s.route.zone + '] ' + s.machine + '/' + s.phase + ' ' + s.kind + ' → ' + s.route.owner
      + '：' + String(s.text).slice(0, 50));
  });
  return L.join('\n');
}

function selfCheck() {
  const os = require('os');
  const checks = [];
  function add(name, ok) { checks.push({ name: name, ok: !!ok }); }

  add('路由：账本类=绿区自动（ledger-drift/registry-gap/half-archive/env-anomaly）',
    ['ledger-drift', 'registry-gap', 'half-archive', 'env-anomaly'].every(function (k) {
      return routeSignal({ kind: k }).zone === 'green' && routeSignal({ kind: k }).auto === true;
    }));
  add('路由：稿结构=写稿机可自动（只补结构，不代写内容）',
    routeSignal({ kind: 'draft-structure' }).owner === 'draft-machine'
    && routeSignal({ kind: 'draft-structure' }).auto === true);
  add('路由文本兜底：外来 kind（红因库 gate-fail）也能按文本判对',
    routeSignal({ kind: 'gate-fail', text: 'clean total 523 与 incloud 525 不符' }).kind === 'ledger-drift'
    && routeSignal({ kind: 'gate-fail', text: 'clean total 523 与 incloud 525 不符' }).matched === 'text'
    && routeSignal({ kind: 'assert-fail', text: '行号凹槽未对齐' }).kind === 'draft-structure');
  add('路由文本兜底：文本像多类时分不清就转人（不许猜）',
    (function () {
      const r = routeSignal({ kind: 'gate-fail', text: '放宽判据 并 闸误判' });
      return r.owner === 'human' && /分不清/.test(r.why);
    })());
  add('路由：kind 精确命中优先于文本（本表词汇不被文本改判）',
    routeSignal({ kind: 'half-archive', text: 'clean total 不符' }).kind === 'half-archive'
    && routeSignal({ kind: 'half-archive', text: 'clean total 不符' }).matched === 'kind');
  add('路由：流程缺环(part-gap)=灰区——该长零件，但长零件是设计决定，必须人点头',
    routeSignal({ kind: 'part-gap' }).zone === 'gray'
    && routeSignal({ kind: 'part-gap' }).owner === 'draft-machine'
    && routeSignal({ kind: 'part-gap' }).auto === false
    && /人点头后才落刀/.test(routeSignal({ kind: 'part-gap' }).why));
  add('路由：抬顶类=灰区转人（基线涨了要 --raise 带 knife+why，不许被自动修）',
    routeSignal({ kind: 'ledger-raise' }).zone === 'gray'
    && routeSignal({ kind: 'ledger-raise' }).auto === false
    && routeSignal({ kind: 'ledger-raise' }).owner === 'human');
  const ownAdmission={machine:'deploy',runId:'rk',taskId:'fixture',phase:'snapshot',head:'a'};
  const rowAdmission={kind:'release-admission-failed',intentId:'release',failureId:'rk',stage:'snapshot',admissionHead:'a',
    project:'test',taskId:'fixture',runId:'console-12345-abcd'};
  const receipt=(...rows)=>admissionBinding(ownAdmission,{rows},'test');
  add('准入失败仅凭同任务和唯一原派发显示查询，旧轮和错锚不借用',
    receipt(rowAdmission)?.consoleRunId===rowAdmission.runId && !receipt() && !receipt(rowAdmission,rowAdmission)
    && ['project','taskId','failureId','admissionHead','stage'].every(k=>!receipt({...rowAdmission,[k]:'other'}))
    && routeSignal({machine:'ship',kind:'ship-chain-red'}).owner==='evolution-machine');
  add('路由：机器代码异常=灰区（施工口，每轮限次）',
    routeSignal({ kind: 'tool-anomaly' }).owner === 'edit-guard'
    && routeSignal({ kind: 'tool-anomaly' }).zone === 'gray'
    && routeSignal({ kind: 'tool-anomaly' }).auto === false);
  add('路由：稿内容=主人停点；产品行为/判据=监督方灰区续修',
    routeSignal({ kind: 'draft-content' }).zone === 'red' && routeSignal({ kind: 'draft-content' }).owner === 'human'
    && routeSignal({ kind: 'product-behavior' }).owner === 'supervisor'
    && routeSignal({ kind: 'judgement' }).owner === 'supervisor');
  add('路由：未登记的信号类型不猜（灰区转人 + 说清先补表）',
    (function () {
      const r = routeSignal({ kind: 'never-registered-xyz' });
      return r.zone === 'gray' && r.owner === 'human' && /先往 SIGNAL_ROUTES 补一条/.test(r.why);
    })());

  /* 开工链收工点映射：这是「落刀发现稿有问题→修写稿机」那条路的入口 */
  const kDraft = fromKickoff({ ok: false, plan: 'docs/wip/a.md', steps: [
    { id: 'deliver', ok: true }, { id: 'apply', ok: false, note: 'apply 因行号凹槽未对齐失败' }] });
  add('fromKickoff：apply 报「行号凹槽/锚」⇒ draft-structure（写稿机可修），target 指稿',
    kDraft.signals.length === 1 && kDraft.signals[0].kind === 'draft-structure'
    && kDraft.signals[0].target === 'docs/wip/a.md');
  const kGate = fromKickoff({ ok: false, plan: 'docs/wip/a.md', steps: [
    { id: 'ready', ok: false, note: 'ready 红（全仓闸）' }] });
  add('fromKickoff：ready 红 ⇒ gate-mismatch（改闸须人点头）',
    kGate.signals[0].kind === 'gate-mismatch');
  const kGap = fromKickoff({ ok: false, plan: 'docs/wip/a.md', steps: [
    { id: 'exec-readback', ok: false, note: '缺 §执行记录' }] });
  add('fromKickoff：exec-readback 红 ⇒ part-gap（闸要的东西没人产＝该长零件）',
    kGap.signals[0].kind === 'part-gap'
    && routeSignal({ kind: kGap.signals[0].kind }).auto === false);
  const splitSha = 'a'.repeat(40);
  const sync={productSha:splitSha,complete:true}, evidence={productSha:splitSha,verified:true,sync};
  const replay=(checks,withSync=true)=>fromKickoff({ok:true,plan:'docs/wip/a.md',commitSha:splitSha,verified:true,
    steps:[{id:'commit',ok:true,sync:withSync?sync:null},...checks.map(e=>({id:'cut-evidence',ok:true,evidence:e}))]}).recovery;
  add('收工账保留本刀跟账与实测，缺件、重复、串刀及未完成不得签绿',
    replay([evidence]).cutEvidence===evidence && replay([evidence]).state==='cut-verified'
    && replay([]).sync===sync && replay([evidence],false).state==='cut-applied'
    && [[],[evidence,evidence],[{...evidence,productSha:'b'.repeat(40)}],[{...evidence,verified:false}]]
      .every(v=>replay(v).state==='cut-applied'));
  const stopped=fromKickoff({ok:false,plan:'docs/wip/a.md',commitSha:splitSha,
    steps:[{id:'commit',ok:true,sync},{id:'cut-evidence',ok:false,evidence:{...evidence,verified:false}}]});
  add('复验失败保留本刀产品提交和中断位置', stopped.recovery.commit===splitSha
    && stopped.recovery.step==='cut-evidence' && !stopped.recovery.cutEvidence.verified && stopped.recovery.state==='cut-stopped');
  const split = fromKickoff({ok:false, plan:'docs/wip/_drafts/split.md', commitSha:splitSha,
    steps:[{id:'ready',ok:false},{id:'apply',ok:true},{id:'commit',ok:false,note:'正锁跟行未入库'}]});
  add('前置红保留，真实停点和产品提交共同交给续接', split.signals.length===2
    && split.recovery.state==='cut-stopped' && split.recovery.step==='commit' && split.recovery.commit===splitSha);
  const kOk = fromKickoff({ ok: true, plan: 'docs/wip/a.md', steps: [{ id: 'apply', ok: true }] });
  add('fromKickoff：全绿 ⇒ 无信号，但报告照样写（成功也要报）',
    kOk.ok === true && kOk.signals.length === 0 && /kickoff-cut/.test(kOk.next));
  add('fromKickoff：machine=kickoff channel=assembly',
    kDraft.machine === 'kickoff' && kDraft.channel === 'assembly' && kOk.machine === 'kickoff');

  /* 落刀流水收工点：这才是天天跑的那条（编排层第⑤拍／人手工落刀），必须也看得见 */
  const nApply = fromKnife({ code: 'apply-red', cell: 'c1', draft: 'docs/wip/a.md',
    message: 'apply 因行号凹槽未对齐失败' });
  add('fromKnife：apply-red 报「凹槽/锚」⇒ draft-structure，target 指稿',
    nApply.signals.length === 1 && nApply.signals[0].kind === 'draft-structure'
    && nApply.signals[0].target === 'docs/wip/a.md');
  const nOdd = fromKnife({ code: 'apply-red', cell: 'c1', draft: 'docs/wip/a.md', message: '写出中断' });
  add('fromKnife：apply-red 但不是锚的问题 ⇒ tool-anomaly（不许一律推给写稿机）',
    nOdd.signals[0].kind === 'tool-anomaly');
  const nOk = fromKnife({ code: 'leave', cell: 'c1', draft: 'docs/wip/a.md' });
  add('fromKnife：绿收工无信号，且 ok=true', nOk.ok === true && nOk.signals.length === 0);
  add('fromKnife：machine=knife-line channel=cell',
    nApply.machine === 'knife-line' && nApply.channel === 'cell' && nOk.machine === 'knife-line');
  const nUnk = fromKnife({ code: 'never-seen-code', cell: 'c1', draft: 'docs/wip/a.md' });
  add('fromKnife：没见过的停点 ⇒ tool-anomaly（让施工口看落刀机，不猜）',
    nUnk.ok === false && nUnk.signals[0].kind === 'tool-anomaly'
    && /never-seen-code/.test(nUnk.signals[0].text));
  const nSuite = fromKnife({ code: 'suite-red', cell: 'c1', draft: 'docs/wip/a.md' });
  add('fromKnife：套件红 ⇒ ship-suite-red（监督方续修）',
    nSuite.signals[0].kind === 'ship-suite-red'
    && routeSignal({ kind: nSuite.signals[0].kind }).owner === 'supervisor');

  const dGap = fromDraft({ command: '--fill', plan: 'docs/wip/a.md', exitCode: 3, ok: false,
    reason: '无唯一现网锚', heartUnfillable: ['论证.错走法'] });
  add('fromDraft：无唯一现网锚 ⇒ draft-machine-gap，target 指 fill-heart',
    dGap.signals.length === 1 && dGap.signals[0].kind === 'draft-machine-gap'
    && dGap.signals[0].target === 'scripts/lib/tenonrail-draft-fill-heart.cjs');
  const dOk = fromDraft({ command: '--deliver', plan: 'docs/wip/a.md', exitCode: 0, ok: true });
  add('fromDraft：全绿可无信号，machine=draft',
    dOk.ok === true && dOk.machine === 'draft' && dOk.signals.length === 0);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-work-report-'));
  const file = path.join(tmp, 'ledger.jsonl');
  try {
    const r1 = end({ machine: 'kickoff', channel: 'assembly', phase: 'apply', ok: false, runId: 'r1',
      signals: [{ kind: 'draft-structure', target: 'docs/wip/a.md', text: '锚找不到' }] }, { file: file });
    add('end：写出报告并保留信号原文', r1.ok === true && r1.row.signals.length === 1
      && r1.row.signals[0].text === '锚找不到');
    const r2 = end({ machine: 'kickoff', phase: 'apply', ok: false, runId: 'r1' }, { file: file });
    add('end：同 runId+phase 幂等（重复上报不产生两条）',
      r2.skipped === true && read({ file: file }).length === 1);
    end({ machine: 'draft', phase: 'deliver', ok: true, runId: 'r2',
      signals: [{ kind: 'ledger-drift', patched: true, how: 'roster-sync' }] }, { file: file });
    const latest = latestPerMachine({ file: file });
    add('latestPerMachine：每台机器只留最近一条', Object.keys(latest).length === 2
      && latest.kickoff.runId === 'r1' && latest.draft.runId === 'r2');
    const pend = pendingSignals({ file: file });
    add('pendingSignals：已修补的、ok 的都不进待办', pend.length === 1
      && pend[0].kind === 'draft-structure' && pend[0].route.owner === 'draft-machine');
    add('end：缺 machine 直接拒（收工报告要说清是哪台机器）',
      end({ phase: 'x' }, { file: file }).ok === false);
    /* 消账行为验 + 变异自证（2026-11-25 L1） */
    const isolated=path.join(path.dirname(file),'debug-isolated.jsonl');
    const memoryFile=path.join(path.dirname(file),'memory-only.jsonl');
    const msg={machine:'machine-memory',phase:'write',runId:'capgap-0123456789ab',ok:false,
      signals:[{kind:'capability-gap',text:'机器记忆 0123456789ab：原文'}]};
    const once=end(msg,{file:memoryFile}), again=end(msg,{file:memoryFile});
    add('能力信号同号须回读原件，异文不回成功',once.ok && again.skipped && again.row.at===once.row.at
      && !end({...msg,signals:[{text:'异文'}]},{file:memoryFile}).ok && read({file:memoryFile}).length===1);
    const pending={machine:'debug',runId:'debug-0123456789',phase:'daily-pending',ok:false,signals:[{kind:'debug-layer-gap',text:'未建层剧本'}]};
    const done={...pending,ok:true,signals:[],phase:'daily-verified'};
    add('排障复核仅收敛同窗缺口，不覆盖旧失败，不串机器',end(pending,{file:isolated}).ok
      &&end({...pending,machine:'other'},{file:isolated}).ok &&end({...done,runId:'debug-0123456788'},{file:isolated}).ok
      &&pendingSignals({file:isolated}).length===2 &&end(done,{file:isolated}).ok
      &&pendingSignals({file:isolated}).length===1 &&read({file:isolated})[0].ok===false
      &&!JSON.parse(fs.readFileSync(isolated,'utf8').split('\n')[0]).signals[0].patched);
    const resolved = resolvePending('kickoff', 'r1', { file: file });
    add('resolvePending：收敛同 runId 旧 pending 账',
      resolved.ok === true && resolved.changed === 1
      && pendingSignals({ file: file }).length === 0
      && read({ file: file })[0].resolveAt !== undefined);
    add('resolvePending：找不到/已 ok 的 no-op（不误伤）',
      resolvePending('kickoff', 'r1', { file: file }).changed === 0
      && resolvePending('nobody', 'zzz', { file: file }).changed === 0);
    /* 变异：把信号改回未 patched、ok 改回 false，pendingSignals 必须重新点名（证明消账不是恒绿） */
    const rows0 = read({ file: file });
    rows0[0].ok = false; rows0[0].signals[0].patched = false;
    fs.writeFileSync(file, rows0.map(function (x) { return JSON.stringify(x); }).join('\n'), 'utf8');
    add('变异自证：撤销收敛后 pending 重现', pendingSignals({ file: file }).length === 1);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 清不掉不挡 */ }
  }

  const ok = checks.every(function (c) { return c.ok; });
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  console.log('[收工账] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return ok;
}

module.exports = {
  ROOT: ROOT, LEDGER_REL: LEDGER_REL,
  SIGNAL_ROUTES: SIGNAL_ROUTES, KNOWN_KINDS: KNOWN_KINDS,
  routeSignal: routeSignal, normalizeSignal: normalizeSignal, defaultNext: defaultNext,
  read: read, end: end, resolvePending: resolvePending, latestPerMachine: latestPerMachine,
  pendingSignals: pendingSignals, shipWindowActive: shipWindowActive, summarize: summarize, selfCheck: selfCheck,
  isKickoffMachine: isKickoffMachine, isKnifeLineMachine: isKnifeLineMachine,
  KICKOFF_STEP_SIGNAL: KICKOFF_STEP_SIGNAL, fromKickoff: fromKickoff,
  KNIFE_CODE_SIGNAL: KNIFE_CODE_SIGNAL, fromKnife: fromKnife, fromDraft: fromDraft, fromDeployStop: null,
};
/* fromDeployStop 在 arch-stop-repair，避免循环引 */
try {
  module.exports.fromDeployStop = require('./tenonrail-arch-stop-repair.cjs').fromDeployStop;
} catch (eArch) { /* */ }

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) process.exit(selfCheck() ? 0 : 1);
  if (argv.indexOf('--routes') >= 0) {
    console.log('[收工账] 信号分类表（谁修、能不能自动）：');
    SIGNAL_ROUTES.forEach(function (r) {
      console.log('  ' + r.zone.padEnd(5) + ' ' + r.kind.padEnd(18) + ' → ' + r.owner + '：' + r.why);
    });
    process.exit(0);
  }
  if (argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify(read({ sinceHours: 24 }), null, 2) + '\n');
    process.exit(0);
  }
  console.log('[收工账] ' + LEDGER_REL);
  console.log(summarize({ sinceHours: 24 }));
}
