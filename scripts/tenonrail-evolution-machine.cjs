'use strict';
/**
 * 鲁班锁 · 进化机 P0 骨架（机器自己长零件）
 *
 * 规格：docs/参考/03-参考-鲁班锁-进化机设计方案-机器自己长零件-2026-11-20.md
 * 档位：档 2（绿区全自动闭环 + 四护栏）；线上重发须主人点名。
 *
 * 发版终态的技术红从原派发交进化机。登记生成器或本机离线执行端在双树复现并产候选，
 * 原判据通过后交已登记写者入库。已有授权的后继轮由发版机负责，产品刀和对外承诺仍走各自入口。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
/* 2026-11-23（接缝普查）：本件在主树跑（发版链的自修由 release-auto 调它），git 打主仓；它读的账也在主仓。 */
const liveRootLib = require('./lib/tenonrail-live-root.cjs');
const CHAIN_REDS = path.join(ROOT, 'regression', 'manifests', 'ship-chain-reds.json');
const EVENT_LEDGER = path.join(ROOT, 'docs', 'wip', '_进化机事件账.jsonl');

/* 绿区：机器自身缺陷、不含产品/方向判断（方案 §4.1 七类） */
const GREEN = [
  /* 2026-12-02 主人令「断点自动分诊自修」：新件联动登记被点名收口判为点名之外，
     是产生端机制（pre-commit 自动补登 arch-parts/手册/工具册）与判据白名单的边界矛盾，
     绿区机器可自修（补白名单/重跑提交），不转人。 */
  { id: 'commit-auto-register', label: '新件联动登记与点名收口冲突',
    re: /点名之外.*(?:arch-parts|技术手册|tenonrail-tools)|(?:arch-parts|技术手册|tenonrail-tools).*点名之外|seal.*mismatch/i },
  { id: 'tool-crash', label: '工具自身崩溃', re: /MODULE_NOT_FOUND|UNKNOWN|语法错|SyntaxError|Cannot find module/i },
  { id: 'boundary', label: '边界没兜住', re: /空输入|绝对路径|缺参数|undefined|null.*崩|TypeError/i },
  { id: 'cmd-surface', label: '命令面缺失', re: /未知命令|不指路|usage-red|flag.*typo/i },
  { id: 'selfcheck-gap', label: '自检用例缺失', re: /自检用例|没用例锁|回归用例.*缺/i },
  { id: 'env-isolate', label: '环境隔离缺陷', re: /TENONRAIL_DEPLOY_DAEMON|safe.?delete|CODEBUDDY_SAFE_DELETE|继承.*环境变量|relaunch/i },
  { id: 'read-fake', label: '读数假绿假红', re: /假绿|假红|grep.*计数|计数.*假|run\(\).*统计/i },
  { id: 'suite-shape', label: '套件形状错', re: /幽灵套件|孤儿套件|漏注册|顶层.*exit|ci-subset|三道账/i },
  /* 2026-11-20 按近 3 天真实红因补：这几类修法唯一、且都不碰产品件 */
  { id: 'roster-drift', label: '账与报告不同步', re: /clean total .* 与 incloud .* 不符|账不同步|名单基线|ranList/i },
  { id: 'half-archive', label: '半截 OTA 归档', re: /半截|缺 manifest\.json|rollback-shadow/i },
  { id: 'stale-account', label: '账已过期', re: /账.*过期|head .*不符|旧账不采信/i },
  { id: 'probe-hook', label: '探路被清扫钩子拖住', re: /探路.*超时|exit 钩子|清扫钩子|TENONRAIL_SWEEP_OFF/i },
];

/* 红区：进化机绝不伸手（方案 §4.2） */
const RED = [
  { id: 'product-shape', label: '产品形态', re: /胶囊|开\/关文字|点击落点|按钮排版|产品形态|配色|字号/i },
  { id: 'gate-slack', label: '判据松紧/阈值/棘轮', re: /known-red|棘轮|阈值|判据.*松|baseline.*改|1500.*行|硬线.*改|count.*229/i },
  { id: 'product-file', label: '产品件', re: /(content|api|includes|mobile|pay)\/|\.php|\.java|styles\.xml|\.apk/i },
  { id: 'config', label: '配置/对外影响', re: /发版配置|现网配置|git 配置|\.env|凭据|deploy:|deploy-orchestrator|上传|线上/i },
  { id: 'assert-literal', label: '业务断言字面', re: /断言同步契约表|产品改字.*断言|assert-contract/i },
  /* 行为断言红：产品行为与断言不符，改产品还是改断言是人的决定 */
  { id: 'assert-red', label: '行为断言红（改产品还是改断言要人定）', re: /断言红|paid notify|locks\/vip-pay/i },
];

/* 灰区：诊断可以、落刀要人点头（方案 §4.3） */
const GRAY = [
  { id: 'suite-add', label: '新增/删套件', re: /新增套件|删除套件|新开.*suite/i },
  { id: 'suite-red', label: '套件红（要定位到具体判据）', re: /suite:|套件红|suite FAIL/i },
  { id: 'counterproof', label: '反证红/污染', re: /反证红|污染工作区|counterproof/i },
  { id: 'unclear', label: '红因不明', re: /^$|分不清|unknown.*cause|exited with code/i },
];

/** 从一条红里拼出分诊文本：优先 causes/causeSummary（改造后），回落 message/gate（旧账）。 */
function signalText(red) {
  /* 标准化：红单文本收拢到 tenonrail-red-ir.signalText（红单 IR 单一读法） */
  return require('./lib/tenonrail-red-ir.cjs').signalText(red);
}

/**
 * 分诊（纯函数）：判一条红属于绿/红/灰区。
 * 顺序铁律：红区优先（红线命中即转人），其次绿区，最后灰区兜底。
 */
function triage(red) {
  const text = signalText(red);
  const scan = function (table) {
    for (let i = 0; i < table.length; i++) {
      if (table[i].re.test(text)) return table[i];
    }
    return null;
  };
  const r = scan(RED);
  if (r) return { zone: 'red', id: r.id, label: r.label, hit: r.re.source, matched: r.label, text: text, disposition: '红区转人，机器停手（方案 §4.2）' };
  const g = scan(GREEN);
  if (g) return { zone: 'green', id: g.id, label: g.label, hit: g.re.source, matched: g.label, text: text, disposition: '绿区：可进 P1 六步诊断＋直写者施工闭环（方案 §4.1）' };
  const y = scan(GRAY);
  if (y) return { zone: 'gray', id: y.id, label: y.label, hit: y.re.source, matched: y.label, text: text, disposition: '灰区：停无人值守链，监督方技术自决续修（§停-修-再起）' };
  return { zone: 'gray', id: 'unclassified', label: '未分类', hit: '', matched: '未分类', text: text, disposition: '分不清：停链，监督方查因续修（不猜、不等主人）' };
}

/** 故障指纹：同一条红反复出现要能查重（反自激）。 */
function fingerprint(red) {
  const text = signalText(red).replace(/\s+/g, ' ').toLowerCase();
  let h = 0;
  for (let i = 0; i < text.length; i++) { h = ((h << 5) - h + text.charCodeAt(i)) | 0; }
  return 'fp-' + (h >>> 0).toString(16) + '-' + text.length;
}

/** 读事件账（JSONL），坏行跳过不改历史。 */
function readLedger(opts) {
  const o = opts || {};
  if (Array.isArray(o.rows)) return o.rows;
  const file = o.file || EVENT_LEDGER;
  if (!fs.existsSync(file)) return [];
  return String(fs.readFileSync(file, 'utf8')).split(/\r?\n/).filter(Boolean).map(function (line) {
    try { return JSON.parse(line); } catch (e) { return null; }
  }).filter(Boolean);
}

/** 追加一条事件账（只追加，不改历史行）。 */
function appendEvent(ev, opts) {
  const o = opts || {};
  const file = o.file || EVENT_LEDGER;
  const row = Object.assign({ at: new Date().toISOString() }, ev);
  /* 统一写入门面：总账真相源 + 进化事件投影；o.file 夹具自动隔离真账 */
  const w = require('./lib/tenonrail-machine-books.cjs').append('evolution', row,
    file !== EVENT_LEDGER ? { file: file } : {});
  if (!w.ok) throw new Error('进化事件账写不上');
  return row;
}

/** 事件账路径：decide/catch 都用 ledger 参数，避免 file 在红因账与事件账之间串味。 */
function ledgerOpts(opts) {
  const o = opts || {};
  // 发版展示显式传空数组，复演可传已读行。都不能作为路径，也不能回落实仓事件账。
  if (Array.isArray(o.ledger)) return { rows: o.ledger };
  if (o.ledger) return { file: o.ledger };
  if (o.file) return { file: o.file };
  return {};
}

/** 反自激查重：同一指纹 + 已 settle 就不再自动修。 */
function seenHealed(fp, opts) {
  const rows = readLedger(ledgerOpts(opts));
  return rows.some(function (r) {
    return r && r.fingerprint === fp && (r.action === 'settle' || r.verdict === 'healed');
  });
}

/**
 * 一轮自愈次数上限（默认 1，可注入）。
 * 2026-11-20 自查：原实现拿事件账全history 计数，第一次自愈后上限永久耗尽——
 * 第二个绿区缺陷永远修不了，也不叫「一轮」。这里按本轮红因账时间（since）划窗；
 * 没给 since 才退回全量计数，保持旧调用方的保守语义。
 */
function roundLimitReached(opts) {
  const o = opts || {};
  const cap = Number(o.limit) || 1;
  const since = o.since ? (Date.parse(String(o.since)) || 0) : 0;
  const rows = readLedger(ledgerOpts(o)).filter(function (r) {
    if (!r || (r.action !== 'settle' && r.verdict !== 'healed')) return false;
    if (!since) return true;
    return (Date.parse(String(r.at || '')) || 0) >= since;
  });
  return { reached: rows.length >= cap, count: rows.length, cap: cap, since: o.since || '' };
}

/**
 * 闭环决策（P0 只产决策，不执行落刀/重发）。
 */
function decide(red, opts) {
  const o = opts || {};
  const t = triage(red);
  const fp = fingerprint(red);
  const since = Object.prototype.hasOwnProperty.call(o, 'since')
    ? o.since
    : ((red && red.at) || '');
  const scoped = Object.assign({}, o, { since: since });
  const already = seenHealed(fp, scoped);
  const round = roundLimitReached(scoped);
  let canAuto = false;
  let reason = '';
  if (t.zone === 'red') {
    reason = '红区转人：' + t.label;
  } else if (t.zone === 'gray') {
    reason = '灰区监督续修：' + t.label;
  } else if (already) {
    reason = '反自激熔断：同一故障已自愈过，复发转人';
  } else if (round.reached) {
    reason = '一轮自愈次数已达上限（' + round.count + '/' + round.cap + '）';
  } else {
    canAuto = true;
    reason = '绿区可自动修：' + t.label + '（仍须变异自证四步全过才收口）';
  }
  return { canAuto: canAuto, reason: reason, triage: t, fingerprint: fp, alreadyHealed: already, round: round };
}

// 写稿、落刀的故障随本次派发同步交接，不从最近一小时的其他任务猜归属。
function workflowFault(input) {
  const {stage, code, output, accepted} = input;
  if (!['ask','deliver','fill','once','cut','literal','restore'].includes(stage) || !code) return null;
  const rows = String(output || '').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const facts = rows.filter(s=>/未落刀的受理稿被提前归档|\[写稿机·停修\]|建稿没过|单入口失败|点名落暂存失败|提交未绿|收口红|入库未绿|对不上唯一行|没找到对应的在盘稿|合约失效|执行器未启动|Error:|MODULE_NOT_FOUND|权限状态为|未取得.*凭据|未绿，且|未能写入|判据类红|未通过|^(\[FAIL\]|\[开工\] 停)/.test(s));
  // 已受理但尚待补字、产品拍板及授权拒绝不是机器故障。
  if (stage==='literal' && !facts.length && [2,7].includes(code)) return null;
  if (stage==='ask' && code===3 && accepted && !facts.length) return null;
  if (!facts.length && (rows.some(s=>/未授权|任务已取消|签名不符|当前项目的原任务没有|仅分析|待拍板|请先拍板|目标字面仍待|【待填】/.test(s)))) return null;
  const extract = (facts[0] || rows.find(s=>/"(?:message|why)"\s*:/.test(s)) || stage+' 退出 '+code)
    .replace(/(?:[?&](?:token|key|sig|sign|auth)=|(?:password|token|secret)\s*[:=]\s*)[^\s&]+/gi,'[已隐藏]').slice(0,230);
  const owner = stage==='restore' ? 'scripts/tenonrail-drafts-archiver.cjs'
    : stage==='literal' ? 'scripts/tenonrail-draft-machine.cjs'
    : /落暂存失败|提交未绿|入库未绿/.test(extract) ? 'scripts/lib/tenonrail-plan-commit.cjs'
    : /对不上唯一行/.test(extract) ? 'scripts/lib/knife-parts/line-drift.cjs'
    : /没找到对应的在盘稿/.test(extract) ? 'scripts/tenonrail-draft-intent.cjs'
    : stage==='cut' && extract.startsWith('[FAIL] 写稿交付后未通过落刀路由 ') ? 'scripts/lib/tenonrail-knife-route.cjs'
    : stage==='cut' ? 'scripts/lib/tenonrail-kickoff-cut.cjs' : 'scripts/lib/tenonrail-draft-ask.cjs';
  return {reason:extract, owner};
}

// 只有直写者验绿并提交了出错零件，才允许重建任务。命令退零或机器仓 HEAD 变化都不算修复。
function workflowRepair(issue, rows, verify=verifiedWriterCommit) {
  if (!issue?.project || !issue.taskId || issue.action!=='takeover' || !issue.sourceRunId || !issue.owner) return null;
  const completedByRun=new Map();
  for (const row of rows) if (row.intentId==='machine' && row.runId) completedByRun.set(row.runId,row);
  const readings=rows.findLast(r=>r.kind==='task-readings'
    && completedByRun.get(r.runId)?.project===issue.project && completedByRun.get(r.runId)?.taskId===issue.taskId && r.machine==='tenonrail-machine-edit'
    && r.path===issue.owner && Date.parse(r.at)>Date.parse(issue.at));
  if (!readings?.runId || readings.readings?.latestTest!=='clear' || !(readings.readings.directChecks>0)
    || !/^[a-f0-9]{7,64}$/.test(readings.readings.sha || '')) return null;
  const completed=completedByRun.get(readings.runId);
  if (completed?.kind!=='completed' || completed.exitCode!==0) return null;
  const sha=readings.readings.sha;
  if (!verify(issue,sha)) return null;
  return {sourceRunId:issue.sourceRunId,runId:readings.runId,owner:issue.owner,sha};
}

function verifiedWriterCommit(issue,sha) {
  if (!/^scripts\/(?:[\w-]+\/)*[\w-]+\.cjs$/.test(issue.owner)) return false;
  const git=args=>require('node:child_process').spawnSync('git',args,{cwd:ROOT,windowsHide:true,encoding:'utf8'});
  const files=git(['diff-tree','--no-commit-id','--name-only','-r','-z',sha]);
  return files.status===0 && files.stdout.split('\0').includes(issue.owner)
    && git(['merge-base','--is-ancestor',sha,'HEAD']).status===0
    && git(['diff','--quiet',sha,'--',issue.owner]).status===0;
}

function pendingWorkflow(rows,project,taskId,plan) {
  const current=new Map();
  for (const row of rows) {
    if (row.project!==project || row.taskId!==taskId || row.kind!=='workflow-evolution') continue;
    if (row.action==='replayed') current.delete(row.stage);
    else if (row.action==='takeover') current.set(row.stage,row);
  }
  return [...current.values()].findLast(row=>row.plan===plan || (!row.plan && !plan));
}

// 旧投影或中控写入中断：只按实存分册的原单续交，不从日志文案推测任务与施工归属。
function restoreWorkflowDelivery({project,taskId},io={}) {
  const bus=io.bus || require('./lib/tenonrail-console-bus.cjs');
  const books=io.books || require('./lib/tenonrail-machine-books.cjs');
  const shadow=io.file || (process.env.TENONRAIL_CONSOLE_SHADOW_BOOK && process.env.TENONRAIL_CONSOLE_SHADOW_BOOK+'.workflow');
  if (!project || !taskId || (!shadow && (process.env.TENONRAIL_WORK_REPORT_FILE || process.env.TENONRAIL_CONTINUE_SHADOW))) return null;
  const log=bus.inspect();
  if (log.readError || log.damagedLines.length) throw Error('派发账损坏，拒绝续交进化单');
  const own=log.rows.filter(r=>r.project===project && r.taskId===taskId);
  const last=own.findLast(r=>['cut','draft'].includes(r.intentId));
  if (!last || last.kind!=='failed' || !last.runId || !(last.exitCode>0)
      || own.some(r=>r.kind==='skill-cancelled' || (r.kind==='workflow-evolution' && r.sourceRunId===last.runId))) return null;
  const records=sub=>{
    const files=shadow ? [path.join(path.dirname(shadow),'_总账.jsonl')] : books.bookFiles(sub);
    return files.flatMap(file=>{
      const found=books.inspectRows(file);
      if (found.readError || found.damagedLines.length) throw Error('不能核对进化接单分册 '+sub);
      return found.rows.filter(r=>r.sub===sub && r.raw?.taskId===taskId && r.raw.project===project).map(r=>r.raw);
    });
  };
  const hits=records('evolution').filter(r=>r.kind==='workflow-evolution' && r.sourceRunId===last.runId);
  if (!hits.length) return null;
  const item=hits[0];
  const plan=own.findLast(r=>r.kind==='draft-accepted')?.plan;
  if (hits.length!==1 || item.actor!=='tenonrail-evolution-machine' || item.action!=='takeover'
      || item.type!=='workflow-takeover' || item.runId!=='evo-'+last.runId || item.code!==last.exitCode
      || (last.intentId==='cut' ? item.stage!=='cut' || !item.plan || item.plan!==plan
        : !['ask','deliver','fill','once','literal'].includes(item.stage) || (item.plan && item.plan!==plan))
      || !item.reason || !item.fingerprint || !item.owner || !item.text || !(Date.parse(item.at)<=Date.parse(last.at)))
    throw Error('进化分册与原失败派发不一致，保留现场');
  const opts=shadow ? {file:shadow} : {};
  if (!books.restoreProjection('evolution',item,opts).ok) throw Error('进化原单投影未恢复');
  const summons=records('summon').filter(s=>s.source==='workflow' && s.runId===last.runId);
  const expected=workflowSummon(item);
  const opt=shadow ? {file:shadow+'.summon'} : {};
  if (summons.length>1 || (summons.length && JSON.stringify(summons[0])!==JSON.stringify(expected)))
    throw Error('已有召唤凭据不唯一或内容不符');
  const w=summons.length ? books.restoreProjection('summon',summons[0],opt) : books.append('summon',expected,opt);
  if (!w.ok) throw Error('进化召唤未恢复');
  const {at,type,...entry}=item;
  const result=bus.record({...entry,diagnosedAt:at,restoredFrom:'evolution'});
  const check=bus.inspect();
  if (check.readError || check.damagedLines.length || check.rows.filter(r=>r.kind===item.kind
    && r.taskId===taskId && r.project===project && r.sourceRunId===item.sourceRunId && r.fingerprint===item.fingerprint).length!==1)
    throw Error('进化续交无法唯一回读');
  return result;
}

function workflowSummon(recorded) {
  const {project,taskId,stage,sourceRunId:runId,fingerprint,reason,owner,text,action,previous}=recorded;
  return {at:recorded.at,source:'workflow',scope:'workflow:'+project+':'+taskId,
    stage,taskId,project,runId,fingerprint,reason,owner,
    ...(action==='takeover' ? {summon:text,receiver:'supervisor'} : {action:'ack',verifiedRunId:runId,originalRunId:previous})};
}

function workflowEvent(input, io={}) {
  const {taskId,project,runId,stage,code,plan,accepted} = input;
  if (!taskId || !project || !runId || !stage) return null;
  const bus=io.bus || require('./lib/tenonrail-console-bus.cjs');
  const shadow=io.file || (process.env.TENONRAIL_CONSOLE_SHADOW_BOOK && process.env.TENONRAIL_CONSOLE_SHADOW_BOOK+'.workflow');
  if (!shadow && (process.env.TENONRAIL_WORK_REPORT_FILE || process.env.TENONRAIL_CONTINUE_SHADOW)) return null;
  const fault=workflowFault(input);
  const progressed=!code || (stage==='ask' && code===3 && accepted && !fault);
  if (!fault && !progressed) return null;
  const same=row=>row.project===project && row.taskId===taskId && row.stage===stage;
  const ledger=bus.inspect();
  if (ledger.readError || ledger.damagedLines.length) throw Error('派发账不完整，无法核实进化交接');
  const prior=ledger.rows.findLast(row=>same(row) && row.kind==='workflow-evolution');
  if (prior?.sourceRunId===runId) return prior;
  const successor=prior && ledger.rows.findLast(row=>row.kind==='draft-superseded' && row.taskId===taskId
    && row.project===project && row.plan===plan && row.previousPlan===prior.plan && row.sourceRunId===prior.sourceRunId);
  if (!fault && (!prior || prior.action!=='takeover' || (prior.plan && prior.plan!==plan && !successor))) return null;
  const head=io.head || currentHead();
  const info=fault || prior;
  const diagnosis=triage({gate:stage,message:info.reason});
  const machine=require('./lib/tenonrail-evolution-diagnose.cjs').diagnose({gate:stage,blob:info.owner+' '+info.reason});
  const fp=fault ? fingerprint({message:JSON.stringify([project,taskId,stage,info.reason])}) : prior.fingerprint;
  const action=fault ? 'takeover' : 'replayed';
  const text=fault ? '进化机已接单。'+stage+' 失败，'+info.reason+'。先修机器并复验 '+info.owner+'，未落刀稿撤回重写，已落刀核对原提交。'
    : '进化机收到同任务复验回执。'+stage+' 已通过，原故障 '+prior.sourceRunId;
  const entry={kind:'workflow-evolution',actor:'tenonrail-evolution-machine',action,taskId,project,stage,
    runId:'evo-'+runId,sourceRunId:runId,plan:plan || '',fingerprint:fp,head,
    zone:diagnosis.zone,mode:machine.mode,owner:info.owner,reason:info.reason,code,
    receiver:'tenonrail-evolution-machine',text,hostDelivery:'unconfirmed',
    ...(fault ? {} : {previous:prior.sourceRunId,previousHead:prior.head,previousPlan:prior.plan})};
  const recorded=appendEvent({...entry,type:'workflow-'+action},shadow ? {file:shadow} : {});
  const summon=workflowSummon(recorded);
  const w=require('./lib/tenonrail-machine-books.cjs').append('summon',summon,shadow ? {file:shadow+'.summon'} : {});
  if (!w.ok) throw Error('进化召唤写入失败 '+runId);
  const result=bus.record(entry);
  if (!bus.inspect().rows.some(x=>same(x) && x.kind===entry.kind && x.sourceRunId===runId && x.action===action))
    throw Error('进化派发无法回读 '+runId);
  return result;
}

function currentHead() {
  try {
    const cp = require('child_process');
    return String(cp.spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim();
  } catch (e) { return ''; }
}

/** 账本元数据＋当前红：head 不符（上一轮旧账）或 run_ok=true 一律不算当前红。 */
// Reading an original failure for display may cross a ledger-only commit.
function matchesRedRound(meta,st) {
  return st?.state==='failed' && !!st.shipReadHead && meta.head===st.shipReadHead
    && ['runId','consoleRunId','taskId','project'].every(k=>!!st[k] && meta[k]===st[k]);
}

function intakeSignals(pending,meta) {
  const intake=require('./lib/tenonrail-evolution-intake.cjs');
  const work=require('./lib/tenonrail-work-report.cjs');
  const combined=pending.slice();
  if (meta && !meta.stale && !meta.runOk) for (const red of meta.reds) {
    const sig={kind:'ship-chain-red',machine:'ship',phase:String(red.gate || red.step || 'chain'),
      at:red.at || meta.at,runId:meta.runId,consoleRunId:meta.consoleRunId,taskId:meta.taskId,project:meta.project,
      text:[red.message,...(red.causeSummary || [])].filter(Boolean).join(' | '),target:String(red.step || '')};
    sig.route=work.routeSignal(sig);
    combined.push(sig);
  }
  return {count:combined.length,grouped:intake.dedupePending(combined)};
}

function readChainRedsWithMeta(opts) {
  const o = opts || {};
  const file = o.file || CHAIN_REDS;
  const meta = { file: file, head: '', at: '', runOk: null, stale: false, reds: [] };
  if (!fs.existsSync(file)) return meta;
  let body;
  try { body = JSON.parse(String(fs.readFileSync(file, 'utf8'))); } catch (e) { return meta; }
  for (const field of ['runId','consoleRunId','taskId','project']) meta[field]=String(body[field] || '');
  meta.head = String(body.head || '');
  meta.at = String(body.at || '');
  meta.runOk = body.run_ok === true;
  const headNow = Object.prototype.hasOwnProperty.call(o, 'head') ? String(o.head || '') : currentHead();
  meta.stale = !!(meta.head && headNow && meta.head !== headNow);
  if (o.at) meta.stale = meta.head !== headNow || meta.at !== o.at;
  if (o.round && !matchesRedRound(meta,o.round)) meta.stale=true;
  if (meta.runOk || meta.stale) return meta;
  const reds = Array.isArray(body.reds) ? body.reds : [];
  meta.reds = reds.map(function (r) {
    const hasCauses = Array.isArray(r.causes) && r.causes.length > 0;
    return Object.assign({}, r, {
      hasCauses: hasCauses,
      triage: triage(r),
      fingerprint: fingerprint(r),
    });
  });
  if (o.round && !o.file && meta.reds.some(r=>r.step==='qa_local' && /^suite:/.test(r.gate))) {
    // 收工分诊只读本轮入库归档，不用最后一次同名快照猜，不把异常正文拼回发版红或施工口令。
    let row;
    const order={runId:meta.consoleRunId,roundId:meta.runId,taskId:meta.taskId,project:meta.project,
      snapshot:meta.head,productHead:o.round.shipProductHead};
    try {
      const committed=require('./lib/tenonrail-project-git.cjs').gitAt(ROOT,['show','HEAD:docs/plan-exec/发布记录/deploy-runs.jsonl']);
      if (committed.status===0) {
        const rows=committed.stdout.split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s)).filter(r=>r.runId===meta.runId);
        if (rows.length===1 && rows[0].ok===false) row=rows[0];
      }
    } catch { /* 旧轮或未入库，本轮原因保留未知 */ }
    meta.suiteEvidence=meta.reds.filter(r=>r.step==='qa_local' && /^suite:/.test(r.gate)).map(r=>{
      const name=r.gate.slice(6);
      return {name,...archivedFirstFailure(row,order,name)};
    });
  }
  return meta;
}

/** 收工信号 → self-heal 能吃的"红"形态（它按 gate/message/causeSummary 文本匹配）。
 *  纯函数，套件直接测；不读盘不写盘。 */
function signalsToReds(signals) {
  return (signals || []).map(function (sg) {
    const route = sg.route || {};
    /* 2026-11-25b（全机审查 B2）：原来直接信 route.zone（由 kind 精确命中给出），
       而 triage() 的红区优先（按文本判"判据松紧/产品件"）在 heal 路径从未调用。
       两条口径不一致 ⇒ 同一文本 triage=red、route.zone=gray。取更严格的：
       triage 判 red 就压过 route 的 gray/green，绝不把红区信号降成可自动修。 */
    let zone = String(route.zone || 'gray');
    try {
      const tz = triage({ message: String(sg.text || ''), kind: String(sg.kind || '') });
      if (tz && tz.zone === 'red') zone = 'red';
    } catch (eTz) { /* 分诊失败不降级，沿用 route.zone */ }
    return {
      zone: zone,
      gate: String(sg.machine || '?') + '/' + String(sg.phase || '?'),
      message: String(sg.text || ''),
      /* why 带上 kind 与原文：否则「转人 [gray] draft/deliver：」后面是空的，等于没说。 */
      why: String(sg.kind || '') + (sg.text ? '：' + String(sg.text).slice(0, 80) : ''),
      causeSummary: [String(sg.text || '')],
      causes: [],
      fingerprint: String(route.kind || '') + '|' + String(sg.target || ''),
      original: { kind: sg.kind, target: sg.target, text: sg.text },
    };
  });
}

/** 兼容旧 API：只拿当前红（已排除过期账）。 */
function readChainReds(opts) {
  return readChainRedsWithMeta(opts).reds;
}

/**
 * 六步第①步捕获：读红因账里尚未 caught 的红，补一条 heal-caught 事件账。
 * 幂等：同一指纹已 caught 过就不再记（事件账只追加、不改历史；反自激查重也靠它）。
 * 只读红因账，不改产品、不发包；记的是进化机自己的账。
 */
function catchNewReds(opts) {
  const o = opts || {};
  const meta = readChainRedsWithMeta(o);
  const reds = meta.reds;
  if (o.at && (!meta.at || meta.stale)) return { ok: false, added: [], total: 0, stale: true };
  if (meta.stale) process.stdout.write('[进化机] 上一轮红因账 head 不符，不捕获旧红\n');
  const ledgerOpts = o.ledger ? { file: o.ledger } : {};
  const rows = readLedger(ledgerOpts);
  const caught = {};
  rows.forEach(function (r) { if (r && r.action === "caught" && r.fingerprint) caught[r.fingerprint] = 1; });
  const added = [];
  reds.forEach(function (r) {
    if (caught[r.fingerprint]) return;
    const row = appendEvent({
      signal: r.gate || "chain-red",
      fingerprint: r.fingerprint,
      zone: r.triage.zone,
      action: "caught",
      hasCauses: r.hasCauses,
      causeSummary: r.causeSummary || [],
      verdict: "caught",
      reason: "发版红因账新红；" + r.triage.disposition,
    }, ledgerOpts);
    caught[r.fingerprint] = 1;
    added.push(row);
  });
  return { ok: true, added: added, total: reds.length, stale: meta.stale, ledgerCount: rows.length + added.length };
}
/** --status 文本报告（只读）：旧账不采信；每条红给出分诊和闭环决策。 */
function statusReport(opts) {
  const o = opts || {};
  const meta = readChainRedsWithMeta(o);
  const reds = meta.reds;
  const lines = ['[进化机] P0 状态（只读）：'];
  lines.push('  红因账：' + meta.file + ' head=' + String(meta.head || '(空)').slice(0, 12));
  if (meta.stale) {
    lines.push('  上一轮账 head 与当前 HEAD 不符：不采信、不捕获；本轮红由本次发版重写');
  }
  if (meta.runOk) lines.push('  上一轮整链全绿：账内无红');
  lines.push('  当前红：' + reds.length);
  reds.forEach(function (r, i) {
    const d = decide(r, Object.assign({}, o, { since: meta.at }));
    lines.push('  [' + (i + 1) + '] ' + (r.gate || '?') + ' · ' + r.triage.zone.toUpperCase() + '/' + r.triage.label
      + (r.hasCauses ? '' : '（旧账无 causes，按 message 推断）')
      + ' · ' + r.fingerprint);
    lines.push('      决策：' + (d.canAuto ? '可自动（仍须变异自证）' : '停点') + ' — ' + d.reason);
  });
  const ledger = readLedger(ledgerOpts(o));
  lines.push('  事件账：' + ledger.length + ' 条；已自愈 ' + ledger.filter(function (x) { return x && (x.action === 'settle' || x.verdict === 'healed'); }).length + ' 次（按本轮账时间划窗）');
  lines.push('  档位：档 2（绿区全自动闭环 + 四护栏）；线上重发须主人点名');
  return { ok: true, text: lines.join('\n'), reds: reds, ledgerCount: ledger.length, meta: meta };
}

/** 自检：分诊正反用例 + 护栏反锁，全部注入不落盘（事件账用临时文件）。 */
// 反证件的文件名、断言数和失败原文均来自原质检回执。不能用同门其他错误或空成功代替。
function counterproofCheck(red) {
  if (red?.step!=='qa_local' || red.gate!=='counterproof-all' || !Array.isArray(red.causes)) return;
  const of=kind=>red.causes.filter(c=>c?.kind===kind).map(c=>c.text);
  const [name,...rest]=of('counterproof-red');
  if (rest.length || !/^_[a-z0-9-]+-counterproof\.cjs$/.test(name || '') || of('counterproof-count').join()!=='1') return;
  const file='regression/counterproof/_int/'+name;
  const [first,...failures]=of('assert-fail');
  const count=first?.startsWith(file) && /^\s+\d+s\s+共\s+(\d+)\s+条$/.exec(first.slice(file.length));
  if (!count || !Number.isSafeInteger(+count[1]) || +count[1]<failures.length || !failures.length
      || failures.some(v=>typeof v!=='string' || !v.trim() || v.includes('污染工作区'))) return;
  return {kind:'counterproof',file,name,asserts:+count[1],failures,
    command:['scripts/tenonrail-counterproof-all.cjs','--only='+name,'--live-only','--json']};
}

function counterproofResult(check,result) {
  const bad=()=>{throw Error('反证复验缺同件、同断言和确切退出状态');};
  if (result.error || result.signal || ![0,1].includes(result.status)) bad();
  const report=JSON.parse(result.stdout);
  const ok=result.status===0;
  const row=report?.results?.[0];
  if (report?.ok!==ok || report.total!==1 || !Array.isArray(report.results) || report.results.length!==1
      || JSON.stringify(report.bad)!==JSON.stringify(ok?[]:[check.file]) || row?.file!==check.file
      || row.ok!==ok || row.status!==result.status || row.timedOut!==false || row.asserts!==check.asserts
      || !Array.isArray(row.polluted) || row.polluted.length || !Array.isArray(row.tail)) bad();
  const lines=row.tail.map(s=>s.trim());
  const failures=lines.filter(s=>s.startsWith('[FAIL] ')).map(s=>s.slice(7));
  if (ok ? failures.length : JSON.stringify(failures)!==JSON.stringify(check.failures)) bad();
  const final='[反证] '+(ok?'全部通过':failures.length+' 条失败')+'／共 '+check.asserts+' 条';
  if (!lines.includes(final)) bad();
  return {ok,failures};
}

function selfCheck() {
  const checks = [];
  function add(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail || '' }); }
  {
    const red={step:'qa_local',gate:'suite:heart-anchor-fresh',causes:[{kind:'assert-fail',text:
      '[suite heart-anchor-fresh] 锚点全部与盘上一致（钉偏 = 红，修法是重钉不是删断言）　sample-heart.cjs → content/js/a.js:1 该行没有「keep();」'}]};
    const cause=movedAnchorCause(red);
    const a="  pass('content/js/a.js:1 原文仍在（正锁）', s1.indexOf(\"keep();\") >= 0, lines);", b=a.replace(':1 ',':2 ');
    const input={productFile:'content/js/a.js',before:'keep();',after:'first();\nkeep();'};
    add('正锁仅能随同一整行移动，拒绝改断言、混红、错行和歧义',
      onlyMovedNumber(cause,a,b,input) && !movedAnchorCause({...red,gate:'suite:other'})
      && !movedAnchorCause({...red,causes:[...red.causes,...red.causes]})
      && !onlyMovedNumber(cause,a,b.replace('>=','<'),input) && !onlyMovedNumber(cause,a,b.replace(':2 ',':4 '),input)
      && !onlyMovedNumber(cause,a,b,{...input,after:input.after+'\nkeep();'}));
  }


  {
    const input={project:'app',taskId:'draft-evo',stage:'ask',runId:'r1',code:3,output:'[写稿机] 写新稿口令，但没找到对应的在盘稿。'};
    const rows=[];
    const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-workflow-'));
    const io={head:'a'.repeat(40), file:path.join(dir,'events.jsonl'),bus:{
      inspect:()=>({rows,damagedLines:[]}),record:row=>{rows.push(row);return row;}
    }};
    {
      const scope={project:'p',taskId:'restore-missing'};
      const stopped={...scope,at:new Date(Date.now()+60000).toISOString(),kind:'failed',intentId:'cut',exitCode:2,runId:'cut-1'};
      const plan='docs/wip/_drafts/recovery.md';
      const events=[{...scope,kind:'draft-accepted',plan},stopped];
      const sub=path.join(dir,'isolated','event.jsonl');
      const ink={...io,file:sub,bus:{inspect:()=>({rows:events,damagedLines:[]}),
        record:r=>{events.push(r);return r;}}};
      // 在召唤已写、派发未写的真实边界断开，恢复时不得增写分册或复用另一任务。
      let lost=false;
      try { workflowEvent({...scope,stage:'cut',code:2,runId:'cut-1',plan,output:'[开工] 停：入库未绿'},
        {...ink,bus:{...ink.bus,record:()=>{throw Error('断在派发');}}}); }
      catch(e) { lost=e.message==='断在派发'; }
      const skipped=restoreWorkflowDelivery({...scope,taskId:'other'},ink);
      const wrong={...events[0],plan:'docs/wip/_drafts/foreign.md'};
      events.push(wrong);
      let refused=false;
      try { restoreWorkflowDelivery(scope,ink); } catch (error) { refused=/不一致/.test(error.message); }
      events.pop();
      add('中断续交不得给新稿复用旧单',refused && events.length===2);
      events.push({...scope,kind:'skill-cancelled'});
      const cancelled=restoreWorkflowDelivery(scope,ink);
      events.pop();
      const ticket=restoreWorkflowDelivery(scope,ink);
      add('分册已接单后中断，按原来源唯一续交且不重记召唤',lost && !skipped && !cancelled
        && ticket?.restoredFrom==='evolution' && ticket.sourceRunId===stopped.runId
        && !restoreWorkflowDelivery(scope,ink) && events.length===3 && readLedger({file:sub}).length===1
        && readLedger({file:sub+'.summon'}).length===1);
      for (const file of [sub,sub+'.summon',path.join(path.dirname(sub),'_总账.jsonl')])
        if (fs.existsSync(file)) fs.unlinkSync(file);
      fs.rmdirSync(path.dirname(sub));
    }
    const first=workflowEvent(input,io);
    add('写稿动作误判同步交进化机，回读派发且不冒充送达', first?.action==='takeover' && first.owner==='scripts/tenonrail-draft-intent.cjs'
      && first.hostDelivery==='unconfirmed' && workflowEvent(input,io)===first && rows.length===1);
    add('跨项目、错任务及正常待填不误消工单', !workflowEvent({...input,code:0,runId:'r2',project:'other'},io)
      && !workflowEvent({...input,code:0,runId:'r3',taskId:'other'},io)
      && !workflowFault({...input,accepted:true,output:'【待填】'}));
    const issue={...first,at:'2026-12-12T00:00:00Z'};
    const reading={kind:'task-readings',machine:'tenonrail-machine-edit',path:issue.owner,runId:'fix',
      at:'2026-12-12T00:01:00Z',readings:{latestTest:'clear',directChecks:1,sha:'abc1234'}};
    const write={kind:'completed',intentId:'machine',exitCode:0,runId:'fix',taskId:issue.taskId,project:issue.project};
    const proved=(patch={},extra={})=>workflowRepair(issue,[{...reading,...patch},{...write,...extra}],()=>true);
    add('灰区只接直写者提交和自证，未验、错项目、旧提交均不准重写',
      proved()?.sha==='abc1234' && !proved({path:'scripts/other.cjs'}) && !proved({at:issue.at})
      && !proved({readings:{...reading.readings,latestTest:'red'}}) && !proved({},{taskId:'other'})
      && !proved({},{project:'other'}) && !proved({},{exitCode:1})
      && !proved({},{taskId:''}) && !proved({},{project:undefined})
      && workflowRepair(issue,[reading,write,{...reading,runId:'other'},{...write,runId:'other',taskId:'another'}],()=>true)?.runId==='fix'
      && !workflowRepair(issue,[reading,write],()=>false));
    add('交付稿误归档进入进化机，正常补字和无效输入不抢修',
      workflowFault({...input,stage:'restore',output:'未落刀的受理稿被提前归档'})?.owner==='scripts/tenonrail-drafts-archiver.cjs'
      && !workflowFault({...input,stage:'literal',code:2,output:'原块号和当前稿的 SHA-256'})
      && workflowFault({...input,stage:'literal',output:'TypeError: broken'})?.owner==='scripts/tenonrail-draft-machine.cjs');
    const retried=workflowEvent({...input,accepted:true,runId:'r4',output:'【待填】'},io);
    add('复验回执明确关联原故障', retried?.previous==='r1' && rows.length===2 && readLedger({file:io.file}).length===2);
    const cut={...input,stage:'cut',runId:'c1',plan:'docs/wip/_drafts/a.md',output:'[稿] [行号] 对不上唯一行'};
    add('落刀引文故障立即派单，错稿成功不销账', workflowEvent(cut,io)?.owner.endsWith('line-drift.cjs')
      && !workflowEvent({...cut,code:0,runId:'c2',plan:'docs/wip/_drafts/b.md'},io));
    const gap={...cut,plan:'docs/wip/_drafts/route.md',runId:'handover1',
      output:'[FAIL] 写稿交付后未通过落刀路由 state=opened allowed=test,derive'};
    const routeIssue=workflowEvent(gap,io);
    add('交付成功但拒绝开刀能定位路由，禁止错任务销单，原任务凭开刀通过回执核销',
      routeIssue?.owner==='scripts/lib/tenonrail-knife-route.cjs' && routeIssue.reason.includes('state=opened')
      && !workflowEvent({...gap,runId:'handover2',taskId:'foreign',code:0},io)
      && workflowEvent({...gap,runId:'handover3',code:0},io)?.previous===gap.runId);
    for (const file of [io.file,io.file+'.summon']) if (fs.existsSync(file)) fs.unlinkSync(file);
    if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
  }
  const sampleRound={runId:'rA',consoleRunId:'console-11111-abcd',project:'p',taskId:'T',state:'failed',shipReadHead:'abc'};
  const intakeBook={...sampleRound,head:'abc',reds:['one','two'].map(x=>({step:'qa_local',gate:'suite:'+x,message:'套件红'}))};
  const liveSignals=intakeSignals([],intakeBook);
  add('发版两组红在无收工报告时仍可分组并指向原派发，混轮、旧账及成功不带入',
    matchesRedRound(intakeBook,sampleRound)
    && ['runId','consoleRunId','project','taskId','head'].every(k=>!matchesRedRound({...intakeBook,[k]:'other'},sampleRound))
    && liveSignals.grouped.length===2 && liveSignals.count===2
    && liveSignals.grouped.every(g=>g.rep.consoleRunId===sampleRound.consoleRunId && g.rep.taskId==='T')
    && !intakeSignals([],{...intakeBook,stale:true}).count && !intakeSignals([],{...intakeBook,runOk:true}).count);
  const gateRed={step:'ship_ready',gate:'(step)',causes:[{kind:'assert-fail',text:'ship-spec-lock：规范 §4.2-757 落刀步判定'}]};
  {
    const name='_example-counterproof.cjs',file='regression/counterproof/_int/'+name;
    const red={step:'qa_local',gate:'counterproof-all',causes:[{kind:'assert-fail',text:file+'  2s  共 3 条'},
      {kind:'assert-fail',text:'C pass condition'},{kind:'counterproof-count',text:'1'},{kind:'counterproof-red',text:name}]};
    const spec=counterproofCheck(red);
    const advice=diagnoseReleaseRed(red);
    add('反证派单使用与收件复验相同的入口，不能以原件变更替代修复',
      advice.check==='counterproof-assertion' && advice.owner===file && !releaseRepairPath(file)
      && JSON.stringify(advice.verify)===JSON.stringify([process.execPath,...spec.command]));
    const replay=(ok,over={})=>counterproofResult(spec,{status:ok?0:1,stdout:JSON.stringify({ok,total:1,bad:ok?[]:[file],
      results:[{file,ok,status:ok?0:1,timedOut:false,polluted:[],asserts:3,tail:ok?['[反证] 全部通过／共 3 条']:
        ['[FAIL] C pass condition ','[反证] 1 条失败／共 3 条'],...over}]})});
    add('反证交接须有唯一原件、原断言和无污染全绿',!replay(false).ok && replay(true).ok
      && !counterproofCheck({...red,step:'preflight'}) && !counterproofCheck({...red,causes:red.causes.slice(1)})
      && !counterproofCheck({...red,causes:red.causes.concat(red.causes.at(-1))})
      && [{file:file+'x'},{asserts:2},{timedOut:true},{polluted:['x']},{status:1},{tail:[]}].every(over=>{
        try { replay(true,over);return false; } catch { return true; }
      }) && (()=>{try {replay(false,{tail:['[FAIL] different','[反证] 1 条失败／共 3 条']});return false;}catch{return true;}})());
  }
  {
    const obj={symbol:'X',writer:'a.js',reader:'b.js'};
    const edge={...obj,counted:true,crossDomain:true}, keep={...edge,symbol:'Y'};
    const table=inbound=>JSON.stringify({domain:'example',schema:'tenonrail-contract-v1',inbound},null,2)+'\n';
    const row={file:'regression/domains/example/contracts.json',before:table([obj]),next:table([]),added:[],removed:[obj]};
    const refused=patch=>{try {contractDelta({...row,...patch});return false;}catch{return true;}};
    add('跨域增减逐边核对两个图，等数替换、错向或其他变动不放行',
      contractStep([keep,edge],[keep],obj,false) && contractStep([keep],[keep,edge],obj,true)
      && !contractStep([keep,edge],[keep],obj,true) && !contractStep([edge],[keep],obj,false)
      && !contractStep([edge,keep],[{...keep,symbol:'Z'}],obj,false));
    add('契约派生只收目标域增删，拒改元数据、挪域和虚报条目', contractDelta(row).length===1
      && contractDelta({...row,before:row.next,next:row.before,removed:[],added:[obj]}).length===1
      && refused({file:'regression/domains/foreign/contracts.json'}) && refused({removed:[]})
      && refused({next:row.next.replace('tenonrail-contract-v1','unknown')}) && refused({added:[obj]}));
  }
  const gateCheck=diagnoseReleaseRed(gateRed);
  add('就绪门独立规范锁只给点名原例，阶段错、纯文本和无断言拒绝给命令',
    gateCheck.check==='ship-ready-spec-lock' && gateCheck.owner==='regression/local/ship-spec-lock.cjs'
    && gateCheck.verify.at(-1)==='--only=ship-spec-lock'
    && !diagnoseReleaseRed({...gateRed,step:'preflight'}).verify.length
    && !diagnoseReleaseRed({...gateRed,causes:[gateRed.causes[0].text]}).verify.length
    && !diagnoseReleaseRed({...gateRed,causes:[]}).verify.length);
  const archivedGap="[suite tenonrail-package] [接管] Cannot find module './tenonrail-paths.cjs'";
  const checkAt=(cause,step='qa_local',gate='suite:tenonrail-package')=>diagnoseReleaseRed({step,gate,causes:[cause]}).check;
  {
    const name='local/old-heart', drift='local/heart-drift', f='content/a.css';
    const group={declared:['local/current-heart'],hearts:[name],suites:[name,drift],failures:[name,drift],causes:{
      [name]:['[FAIL] content/a.css:2 仍有现网原文（负锁）'],
      [drift]:['[FAIL] ② 正向锁点名的字面都还在现网　old-heart.cjs → content/a.css 缺「literal」']}};
    const reject=change=>{try {cutHeartGroup({...group,...change},f);return false;}catch{return true;}};
    add('本刀只派生实际失败的旧原文锁，排除本稿、混红、串组、孤立总检和重复',
      cutHeartGroup(group,f).join()===name && reject({declared:[name]}) && reject({failures:[drift]})
      && reject({failures:[name,name]}) && reject({failures:[name,'local/other']}) && reject({hearts:[]})
      && reject({causes:{...group.causes,[drift]:[group.causes[drift][0].replace('old-heart','other-heart')]}}));
  }
  const staleAnchor='[suite example-heart] content/css/content-app.css:6619 仍有现网原文（负锁）';
  const staleScan='[suite heart-drift] ② 正向锁点名的字面都还在现网（漂移 ⇒ 红：产品改了心脏没重生成）　example-heart.cjs → content/css/content-app.css 缺「transform」';
  const locked=(v,g='example-heart',s='qa_local')=>diagnoseReleaseRed({step:s,gate:'suite:'+g,causes:[v]});
  add('37856 旧原文断言指回写稿机，漂移总检还原来源，异组、错阶段和越界路径无推断',
    locked(staleAnchor).check==='draft-literal' && locked('断言红：'+staleAnchor).owner==='scripts/lib/tenonrail-draft-fill-heart.cjs'
    && locked({kind:'assert-fail',text:staleScan},'heart-drift').also.includes('regression/local/example-heart.cjs')
    && locked(staleScan,'heart-drift').verify.at(-1)==='--only=heart-drift'
    && !locked(staleAnchor,'other-heart').check && !locked(staleAnchor,'example-heart','ship_ready').check
    && !locked(staleScan.replace('example-heart.cjs','../example-heart.cjs'),'heart-drift').check
    && !locked(staleAnchor.replace('content/css/','content/../')).check && !locked(staleAnchor.replace(':6619',':0')).check);
  const startup='断言红：[suite version-lists-recursion] 现网基线闸为绿（修法：node scripts/tenonrail-island-onboard.cjs --write；或把新件登记进某张 js 清单）';
  const checkList=(message,step='qa_local')=>checkAt(message,step,'suite:version-lists-recursion');
  add('56120 首包清单归属分诊不得跨套件或自认未知原因',
    checkList(startup)==='startup-list-ownership' && !checkList(startup,'preflight') && !checkAt(startup)
    && !checkList('现网基线闸为绿（未分类）') && checkList('现网基线闸为绿（compatibility 无效）')==='startup-list-ownership');
  {
    const name='case-42', failures=['[FAIL] A','[FAIL] A','[FAIL] B'];
    const red={step:'qa_local',gate:'suite:'+name,causes:failures.map(s=>({kind:'assert-fail',text:'[suite '+name+'] '+s.slice(7)}))};
    const before={name:'local/'+name,status:'failed',ok:false,asserts:9,passed:6,failures};
    const after={...before,status:'passed',ok:true,passed:9,failures:[]};
    const initial={...before,failures:[...failures].reverse()};
    const diagnostic={id:'retry',name,exit:1,initialResult:initial,result:before,initialFails:initial.failures,fails:failures};
    const report={suiteResults:[{id:'first',suites:[initial]}],diagnose:[diagnostic]};
    const test=(b={},a={},o=initial)=>suiteReplayCheck(red,name,{...before,...b},{...after,...a},o);
    add('原轮同组同例才复验，重排可以，重名断言不能去重、换名、改计数或缺证',
      test({}, {},originalSuiteResult(report,name)) && !test({failures:failures.slice(1),passed:7})
      && !test({}, {name:'other'}) && !test({}, {asserts:8,passed:8}) && !test({}, {asserts:0,passed:0})
      && !test({}, {},{...initial,asserts:10,passed:7}) && !test({}, {status:'missing'})
      && !test({status:'timeout'}) && !test({status:'exception'})
      && !suiteReplayCheck(red,name,before,{...after,asserts:10,passed:10},initial,{asserts:10}));
    add('首跑、复跑回执分开核实，缺失、串号或仅复跑绿均不能凭空销账',
      [{id:'first'},{exit:0,result:after},{initialFails:[]},{result:{...before,name:'other'}}].every(change=>{
        try { originalSuiteResult({...report,diagnose:[{...diagnostic,...change}]},name); return false; }
        catch { return true; }
      }));
  }
  {
    const name='release-single-source', red={gate:'regression-local',step:'qa_local',causes:[
      {kind:'clean-diagnose',text:'[clean-smoke] chunk 1/2 FAIL 22s '+name},
      {kind:'clean-fail-count',text:'1'},{kind:'clean-verdict'}]};
    const first='[FAIL] 真实内容差异走新的 OTA 修订号 ·';
    const row={name,exit:0,fails:[],initialFails:[first]};
    const test=(fields={},extra={})=>interruptedOtaAssertion({...red,...extra},{fail:[name],diagnose:[{...row,...fields}]});
    add('发布夹具只认唯一截断首行，不认复验仍红、错套件、错闸和普通断言',
      test()?.scenario==='changed' && !test({exit:1}) && !test({name:'other'}) && !test({},{gate:'suite:'+name})
      && !test({initialFails:[first,first]}) && !test({initialFails:[first+' wrong value']}) && !test({fails:[first]}));
  }
  {
    const sample=['[p] > node frozen --tree=. --only-rail=ship  [快照树]','[clean-smoke] 套件机执行：3 把',
      '[clean-smoke] chunk 1/1 start (3 suites)','[clean-smoke] chunk 1/1 OK 5s',
      "[clean-smoke] EPERM: operation not permitted, open 'report'","[p] gate FAIL: regression-local — node exited with code 2"].join('\n');
    const parse=s=>cleanWriteEvidence(s,'p','frozen','report');
    add('快照只读故障须有本轮完整分组、唯一写入目标和原退出码',parse(sample)?.ran===3
      && ['report','3 suites',' OK ','frozen','code 2'].every(x=>!parse(sample.replace(x,'other'))) && !parse(sample+'\n'+sample));
  }
  const qualitySignal='本轮源树质量棘轮红：[FAIL] 基线未随质量上升更新：content/js/probe.js';
  const growthSignal='[suite dep-graph] 棘轮：五格读数不超基线（sccNodes=226 vs 基线 224：超过基线＋带宽 1）';
  const quality=diagnoseReleaseRed({step:'preflight',gate:'(step)',causes:[{kind:'preflight-blocker',text:qualitySignal}]});
  add('58192 跟账与依赖超限分别定位，拒错门和自动写基线',
    quality.check==='cut-quality-baseline' && quality.verify.at(-1)==='--strict' && !quality.verify.some(v=>v.includes('--write'))
    && checkAt(qualitySignal,'preflight','(step)')===quality.check && !checkAt(qualitySignal,'ship_ready','(step)')
    && checkAt(growthSignal,'qa_local','suite:dep-graph')==='dependency-cycle-growth'
    && !checkAt(growthSignal,'qa_local','suite:other') && !checkAt(growthSignal,'preflight','suite:dep-graph'));
  add('实单接管缺依赖在结构化信号和归档字符串中一致识别，其他阶段与其他失败不借用',
    checkAt({kind:'assert-fail',text:archivedGap})==='package-install-dependency-gap'
    && checkAt('断言红：'+archivedGap)==='package-install-dependency-gap'
    && !checkAt(archivedGap,'preflight') && !checkAt(archivedGap,'qa_local','suite:other')
    && !checkAt('[suite tenonrail-package] 签名无效')
    && checkAt('断言红：预检只核冻结版本，不能再升一次号','qa_local','suite:shell-fingerprint-gate')==='frozen-shell-contract');
  const envRed = { gate: 'chain-red-record', causes: [{ label: '环境隔离缺陷', text: 'spawn 继承 TENONRAIL_DEPLOY_DAEMON 假红' }], message: 'exited with code 1' };
  add('d6c8d7317 环境隔离判绿区', triage(envRed).zone === 'green' && triage(envRed).id === 'env-isolate');
  add('新件联动登记假红判绿区（可自修）', triage({ message: 'HEAD 里出现点名之外的文件：regression/manifests/arch-parts.json' }).zone === 'green');
  const capRed = { gate: 'ui', causes: [{ label: '断言红', text: '胶囊开关文字 点击落点 按钮排版不对' }], message: 'exit 1' };
  add('胶囊改字判红区（产品形态转人）', triage(capRed).zone === 'red' && triage(capRed).id === 'product-shape');
  const unkRed = { gate: 'x', message: 'node exited with code 1' };
  add('红因不明判灰区（不猜）', triage(unkRed).zone === 'gray');

  const mixed = { message: 'TENONRAIL_DEPLOY_DAEMON 假红，但改动在 content/js/x.js 胶囊按钮' };
  add('红区优先于绿区（红线命中即转人）', triage(mixed).zone === 'red');
  add('旧账无 causes 仍可推断（工具崩溃）', triage({ gate: 'tool', message: 'MODULE_NOT_FOUND: Cannot find module abc' }).zone === 'green');

  const fp1 = fingerprint(envRed), fp2 = fingerprint({ gate: 'chain-red-record', causes: [{ label: '环境隔离缺陷', text: 'spawn 继承 TENONRAIL_DEPLOY_DAEMON 假红' }], message: 'exited with code 1' });
  add('指纹同红稳定', fp1 === fp2);
  add('指纹异红不同', fp1 !== fingerprint(capRed));

  const os = require('os');
  const tmpLedger = path.join(os.tmpdir(), 'tenonrail-evo-selfcheck-' + process.pid + '.jsonl');
  fs.writeFileSync(tmpLedger, JSON.stringify({ fingerprint: fp2, action: 'settle', verdict: 'healed', at: '2026-11-20' }) + '\n');
  const d1 = decide(envRed, { file: path.join(os.tmpdir(), 'tenonrail-evo-empty-' + process.pid + '.jsonl'), limit: 1 });
  const d2 = decide(envRed, { file: tmpLedger, limit: 1 });
  const emptyView = decide(envRed, {ledger:[], file:tmpLedger});
  const priorView = decide(envRed, {ledger:readLedger({file:tmpLedger})});
  add('展示空账不串实账，传入已结事件行仍能防止重复自愈',
    emptyView.canAuto === d1.canAuto && !emptyView.alreadyHealed && emptyView.round.count===0
      && priorView.alreadyHealed && !priorView.canAuto && priorView.round.count===d2.round.count);
  add('反自激：已自愈过的同指纹不再自动修', d2.alreadyHealed === true && d2.canAuto === false && /反自激/.test(d2.reason));
  try { fs.unlinkSync(tmpLedger); } catch (e) {}

  add('红区不自动修', decide(capRed, { limit: 99 }).canAuto === false);
  add('灰区不自动修', decide(unkRed, { limit: 99 }).canAuto === false);
  add('绿区未超限时可自动（仅决策）', d1.canAuto === true && /绿区/.test(d1.reason));

  const allIds = GREEN.concat(RED).map(function (x) { return x.id; }).join(',');
  add('绿区含环境隔离/读数假绿/套件形状', /env-isolate/.test(allIds) && /read-fake/.test(allIds) && /suite-shape/.test(allIds));
  /* 2026-11-25b（全机审查 B3）：原来只查 allIds 字面（改名即失效）。改为行为验——
     喂真文本给 triage()，产品形态/判据松紧/产品件/配置四类必须判 red 且 canAuto=false。 */
  add('红区四类真行为验：产品形态/判据松紧/产品件/配置', (function () {
    const cases = [
      { message: '改产品形态：胶囊改文字' },
      { message: '放宽判据 阈值 改到1500行' },
      { message: '改产品件 content/js/x.js 的赋值' },
      { message: '改现网配置 config.php' },
    ];
    return cases.every(function (c) {
      const t = triage(c);
      return t.zone === 'red' && decide(t, { limit: 99 }).canAuto === false;
    });
  })());

  const src = fs.readFileSync(__file, 'utf8');
  add('不自行发包（源码无 deploy spawn）', !/spawnSync?\([^)]*deploy-orchestrator/.test(src));
  add('续跑白名单：落刀流水／开工链／套件机修形可续跑',
    !!resumeCmdOf('node scripts/tenonrail-knife-line.cjs --once --cell=c1')
    && !!resumeCmdOf('node scripts/tenonrail-kickoff-cut.cjs docs/wip/a.md')
    && !!resumeCmdOf('node scripts/tenonrail-suite-machine.cjs --repair foo'));
  /* 负例里的落刀写串要拼：下面那条源码锁扫的就是这两个词连写，写死会自伤。 */
  const pcApply = 'tenonrail-plan' + '-cut.cjs ' + '--' + 'apply x';
  add('续跑白名单：发版／落刀 apply／拼命令一律不续跑（线上与产品归人）',
    !resumeCmdOf('node scripts/deploy-orchestrator.cjs ota_fast')
    && !resumeCmdOf('node scripts/' + pcApply)
    && !resumeCmdOf('node scripts/tenonrail-knife-line.cjs --once; rm -rf /'));
  add('不自行落刀（源码无 plan-cut apply）', !/plan-cut[^)]*--apply/.test(src));

  // 10. catch 幂等 + 账本-红因账参数隔离（防再犯 file/ledger 串扰 bug）
  const os2 = require("os");
  const tReds = path.join(os2.tmpdir(), "tenonrail-evo-r2-" + process.pid + ".json");
  const tLed = path.join(os2.tmpdir(), "tenonrail-evo-l2-" + process.pid + ".jsonl");
  try { fs.unlinkSync(tLed); } catch (e) {}
  fs.writeFileSync(tReds, JSON.stringify({ reds: [{ gate: "chain-red-record", message: "exited 1", causes: [{ label: "环境隔离缺陷", text: "TENONRAIL_DEPLOY_DAEMON 假红" }] }] }));
  const c1 = catchNewReds({ file: tReds, ledger: tLed });
  const c2 = catchNewReds({ file: tReds, ledger: tLed });
  add("catch 首次记账", c1.added.length === 1);
  add("catch 幂等不重复", c2.added.length === 0);
  add("catch 账本与红因账参数隔离", fs.readFileSync(tReds, "utf8").indexOf("caught") < 0 && readLedger({ file: tLed }).length === 1);
  try { fs.unlinkSync(tReds); fs.unlinkSync(tLed); } catch (e) {}
  // 2026-11-20 自查：旧账不采信、决策账本不串味、自愈次数按本轮划窗
  const os3 = require('os');
  const staleFile = path.join(os3.tmpdir(), 'tenonrail-evo-stale-' + process.pid + '.json');
  fs.writeFileSync(staleFile, JSON.stringify({ head: 'old-head', run_ok: false, reds: [{ gate: 'x', message: 'exited 1' }] }));
  const staleMeta = readChainRedsWithMeta({ file: staleFile, head: 'now-head' });
  add('旧账 head 不符不算当前红', staleMeta.stale === true && staleMeta.reds.length === 0);
  fs.writeFileSync(staleFile, JSON.stringify({ head: 'now-head', run_ok: true, reds: [{ gate: 'x', message: 'exited 1' }] }));
  add('整链全绿的账不算当前红', readChainRedsWithMeta({ file: staleFile, head: 'now-head' }).reds.length === 0);
  try { fs.unlinkSync(staleFile); } catch (e) {}
  const oldLedger = path.join(os3.tmpdir(), 'tenonrail-evo-oldsettle-' + process.pid + '.jsonl');
  fs.writeFileSync(oldLedger, JSON.stringify({ fingerprint: fp1, action: 'settle', verdict: 'healed', at: '2026-01-01T00:00:00.000Z' }) + '\n');
  const scopedRed = { gate: 'other', message: 'MODULE_NOT_FOUND: Cannot find module xyz' };
  const scoped = decide(scopedRed, { ledger: oldLedger, since: '2026-11-20T00:00:00.000Z', limit: 1 });
  const unscoped = decide(scopedRed, { ledger: oldLedger, limit: 1 });
  add('自愈次数按本轮时间划窗', scoped.canAuto === true && unscoped.canAuto === false
    && scoped.fingerprint !== fp1);
  const wrongFile = path.join(os3.tmpdir(), 'tenonrail-evo-wrong-' + process.pid + '.jsonl');
  const ledgerSafe = decide(envRed, { ledger: oldLedger, file: wrongFile, limit: 99 });
  add('decide 的 ledger 参数不被 file 串味', ledgerSafe.alreadyHealed === true);
  try { fs.unlinkSync(oldLedger); } catch (e) {}
  /* --heal：信号形态转换 + 护栏（2026-11-20） */
  const conv = signalsToReds([
    { machine: 'knife', phase: 'apply', text: 'clean total 523 与 incloud 525 不符',
      target: '', kind: 'ledger-drift', route: { zone: 'green', kind: 'ledger-drift' } },
  ]);
  add('signalsToReds：信号转成 self-heal 能吃的形态（zone/gate/message/causeSummary）',
    conv.length === 1 && conv[0].zone === 'green' && conv[0].gate === 'knife/apply'
    && /clean total/.test(conv[0].message) && conv[0].causeSummary[0] === conv[0].message);
  add('signalsToReds：fingerprint 用 kind|target（反自激靠它去重）',
    conv[0].fingerprint === 'ledger-drift|');
  add('signalsToReds：空输入不炸', signalsToReds([]).length === 0 && signalsToReds(null).length === 0);

  /* P1 六步骨架（2026-11-26 精准口径：接产品件产提案草案文本、进化机不自己起稿、变异四步、熔断与反自激） */
  const dpl = require('./lib/tenonrail-evolution-draft-plan.cjs');
  const plan = dpl.buildPlan({ machine: 'audit', kind: 'product-behavior', target: 'content/js/x.js', text: '红', how: 'v' });
  add('P1：六步骨架齐且产品件一律待人点头',
    plan.steps.length === 6 && plan.isProduct === true && plan.needsNod === true
    && /kickoff-cut/.test(plan.steps[3].detail));
  add('P1：机器件不进 draft-plan 链（走 --heal 自修，不写稿）',
    dpl.isProductFile('scripts/tenonrail-x.cjs') === false && dpl.isProductFile('docs/x.md') === false
    && dpl.isProductFile('content/js/x.js') === true);
  add('P1：变异自证四步（注入/恢复/判据未动/反自激）', (function () {
    const m = dpl.mutationSteps(plan);
    return m.length === 4 && m[0].expect === 'red' && m[1].expect === 'green'
      && m[2].expect === 'empty' && m[3].expect === 'once';
  })());
  add('P1：熔断任一步红停在该步不涂绿',
    dpl.gate(plan, 4, 'red').ok === false && dpl.gate(plan, 4, 'red').stoppedAt === 4
    && dpl.gate(plan, 4, 'green').next === 5);
  add('P1：提案草案文本含根因/diff/自检/六步（不落盘 seed，交写稿机）', (function () {
    const b = dpl.draftBody(plan);
    return /## 根因/.test(b) && /## 修复 diff/.test(b) && /## 自检用例/.test(b)
      && /## 六步记录/.test(b) && b.indexOf('状态：已开刀') < 0;
  })());

  /* 能力进化线（2026-11-25）：机器自己论证缺口、自己长零件——进化机最核心职责 */
  const gpl = require('./lib/tenonrail-evolution-gap.cjs');
  add('自进化：能力缺口三分区（绿自决/灰技术自决/红主人拍板）', (function () {
    return gpl.classifyGap({ text: '审查机缺命令面：不会审建议', target: 'scripts/tenonrail-audit-machine.cjs' }).zone === 'green'
      && gpl.classifyGap({ text: '判据松紧：阈值要不要放宽', target: 'scripts/x.cjs' }).zone === 'gray'
      && gpl.classifyGap({ text: '产品形态：胶囊文字改不改', target: 'content/js/x.js' }).zone === 'red'
      && gpl.classifyGap({ text: '说不清的怪事', target: '' }).zone === 'gray';
  })());
  add('自进化：四护栏（绿区/变异自证/反自激/不绕闸）齐才准自决', (function () {
    const g = gpl.buildGapPlan({ text: '缺零件：审查机缺审建议入口', target: 'scripts/lib/x.cjs', verify: 'node x --self-check' });
    return g.guards.ok === true && g.auto === true && /单写者/.test(g.route)
      && gpl.guardCheck({ zoneGreen: true, antiLoop: true, noBypass: true }).ok === false;
  })());
  /* 2026-11-26 直写者工序防红：改机器件前自动列出被钉判据——"一开始就做对"的能力须常驻。 */
  add('自进化：机器件工序能反查被钉判据（改前就知道连带改什么）', (function () {
    const hits = gpl.affectedGuardsOf('scripts/lib/tenonrail-draft-analyze.cjs');
    const plan = gpl.buildMachineEditPlan('scripts/lib/tenonrail-draft-analyze.cjs');
    const gp = gpl.buildGapPlan({ text: '分析器能力缺口', target: 'scripts/lib/tenonrail-draft-analyze.cjs' });
    return hits.some(function (h) { return /writing-machine\.cjs/.test(h.file); })
      && plan.steps.length === 5 && /定位连带/.test(plan.steps[0].name)
      && /单写者/.test(gp.route) && /五步/.test(gp.route) && !!gp.editPlan;
  })());
  add('自进化：产品件缺口不自主（灰区），产品决定红区停手', (function () {
    const g = gpl.buildGapPlan({ text: '能力缺口：某产品件路径没覆盖', target: 'content/js/x.js' });
    return g.zone === 'gray' && g.auto === false;
  })());
  add('回滚：代码级可回滚能力在册（当前 SHA≠afterSha 时拒绝，防覆盖他窗）', (function () {
    const rb = require('./lib/tenonrail-evolution-rollback.cjs');
    const os = require('os');
    const path = require('path');
    const f = path.join(os.tmpdir(), 'tenonrail-rb-selfcheck-' + process.pid + '.jsonl');
    require('fs').writeFileSync(f, JSON.stringify({ action: 'heal', file: 'scripts/x.cjs',
      beforeSha: 'aaa', afterSha: 'bbb' }) + '\n');
    const rows = rb.healRows(f);
    const r = rb.planRollback(1, { file: f });
    try { require('fs').unlinkSync(f); } catch (e) { /* 沙箱可能拦 */ }
    return rows.length === 1 && r.ok === false && /SHA/.test(r.why);
  })());

  const ok = checks.every(function (c) { return c.ok; });
  return { ok: ok, checks: checks };
}

const __file = __filename;

/* 续跑白名单（P2，2026-11-20b）：机器修好之后，把收工账里那条 next 真跑一次，
   不再等人把同一条命令敲第二遍。只放三类：落刀流水、开工链、套件机修形。
   发版（已 upload 就覆盖线上）、落刀 apply、稿内容、产品件都不在名单里——那些要人点头（方案 §5）。 */
const RESUME_ALLOW = [
  /^node scripts\/tenonrail-knife-line\.cjs --once\b/,
  /^node scripts\/tenonrail-kickoff-cut\.cjs docs\/wip\/\S+\.md$/,
  /^node scripts\/tenonrail-suite-machine\.cjs --repair [A-Za-z0-9-]+$/,
];
function resumeCmdOf(cmd) {
  const c = String(cmd || '').replace(/\s+/g, ' ').trim();
  if (!c || c.indexOf('&&') >= 0 || c.indexOf('|') >= 0 || c.indexOf(';') >= 0) return '';
  return RESUME_ALLOW.some(function (re) { return re.test(c); }) ? c : '';
}
function runResume(cmd) {
  const r = require('child_process').spawnSync(process.execPath, cmd.split(' ').slice(1), {
    cwd: ROOT, encoding: 'utf8', timeout: 10 * 60 * 1000, windowsHide: true,
  });
  const timedOut = !!(r.error && r.error.code === 'ETIMEDOUT');
  return {
    code: timedOut ? 124 : (r.status == null ? 1 : r.status),
    timedOut: timedOut,
    out: (String((r.stdout || '') + (r.stderr || '')).trim().split(/\r?\n/).slice(-3).join(' ')).slice(0, 220),
  };
}

// 压测结束和补交共用一个接手动作。只读报告和校准没有派单权限。
async function pressureEvent(tag,taskId=''){
  const event=await require('./lib/tenonrail-evolution-pressure.cjs').takeover(tag,taskId);
  console.log('[压测进化] '+JSON.stringify({tag:event.tag,binding:event.binding,project:event.project,
    action:event.action,reused:!!event.reused,taskId:event.taskId,runId:event.runId,
    failures:event.failed?.length||0,groups:event.groups?.map(g=>g.key),proof:event.proof,text:event.text}));
  return event;
}
function pressureStatus(){
  return require('./lib/tenonrail-evolution-pressure.cjs').status();
}

function printUsage() {
  process.stdout.write([
    '鲁班锁 · 进化机 P0 骨架（机器自己长零件，档 2 + 四护栏）',
    '  node scripts/tenonrail-evolution-machine.cjs --status              读发版红因账 + 事件账，报当前红与分诊',
    '  node scripts/tenonrail-evolution-machine.cjs --triage "<红因>"      分诊一条红：绿/红/灰区（纯诊断，不改账）',
    '  node scripts/tenonrail-evolution-machine.cjs --catch [--ship-head=<SHA> --red-at=<ISO>]  捕获红因账新红（发版链传本轮身份）',
    '  node scripts/tenonrail-evolution-machine.cjs --summon [--apply]     同轮发版红诊断；--apply 交进化机接手',
    '  node scripts/tenonrail-evolution-machine.cjs --intake [--hours=N]   读全机收工账，分诊汇总（只读）',
    '  node scripts/tenonrail-evolution-machine.cjs --heal [--apply] [--takeover] [--hours=N]  灰区接盘写稿 follow（不发版）',
    '  node scripts/tenonrail-evolution-machine.cjs --heal [--apply]      绿区真修（默认干跑；每轮≤2；自证红不记 heal）',
    '  node scripts/tenonrail-evolution-machine.cjs --heal --apply --resume  修好后按报告 next 续跑一次（白名单：落刀流水/开工链/套件机修形）',
    '  node scripts/tenonrail-evolution-machine.cjs --rollback <事件账序号> [--apply]  代码级回滚（默认dry；只还原当前仍=afterSha的件）',
    '  node scripts/tenonrail-evolution-machine.cjs --gap "<能力缺口>" [--target=<件>] [--verify=<命令>] [--body]  自进化：论证缺口→四护栏→实施提案（只读）',
    '  node scripts/tenonrail-evolution-machine.cjs --draft-plan [--signal=<json>] [--hours=N] [--recheck-file=<夹具>]   P1六步提案草案（只读，不自己起稿/不落刀）',
    '  node scripts/tenonrail-evolution-machine.cjs --prescribe "<红>"      查这条红该怎么修（命令+参数+自证）',
    '  node scripts/tenonrail-evolution-machine.cjs --pressure-pending  查压测进化任务与已核证据',
    '  node scripts/tenonrail-evolution-machine.cjs --lab --pressure-plan | --pressure-pilot | --pressure-run | --pressure-takeover=<目录短名> | --pressure-retest=<任务号>',
    '  node scripts/tenonrail-evolution-machine.cjs --ledger               打印事件账',
    '  node scripts/tenonrail-evolution-machine.cjs --decide              打印本轮各红的闭环决策（只读）',
    '  node scripts/tenonrail-evolution-machine.cjs --self-check           分诊正反用例 + 护栏反锁（不落盘）',
    '',
    '库 API：triage / fingerprint / signalText / decide / readChainReds / readChainRedsWithMeta / readLedger / appendEvent',
    '边界：绿区可自动修；红区转人；灰区待人点头；线上重发须主人点名（方案 §8A.3）。',
  ].join('\n') + '\n');
}

function main() {
  const argv = process.argv.slice(2);
  if (!argv.length) { printUsage(); return; }
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.detail ? ' — ' + c.detail : '') + '\n'); });
    process.stdout.write('[自检] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）\n');
    process.exit(r.ok ? 0 : 1);
  }
  if(argv[0]==='--pressure-pending'){
    if(argv.length!==1){process.exitCode=2;return;}
    console.log(JSON.stringify(pressureStatus()));return;
  }
  if (argv.indexOf('--lab') >= 0) {
    /* 2026-11-24（主人令：把实验台做成单独零件接上进化机）：
       进化机能"开方子"，但**下判断**为今晚错了三次——缺的是对照实验。
       所以给它一只手：`--lab` 直接把矩阵交给 tenonrail-red-lab 跑，或只印用法。
       进化机的判断从此要能说"矩阵第 N 格绿、其余红"，而不是"我认为是缓存"。 */
    const labArgs = argv.slice(argv.indexOf('--lab') + 1);
    if (!labArgs.length) {
      const r = require('child_process').spawnSync(process.execPath,
        [require('path').join(__dirname, 'tenonrail-red-lab.cjs')], { encoding: 'utf8' });
      process.stdout.write(String(r.stdout || ''));
      process.stdout.write('\n[进化机] 用法：--lab --cmd "<命令>" --vary "KEY=A,B" [--vary "K2=X,Y"] [--max-cells=8]\n');
      process.stdout.write('[进化机] 也可以用 --lab --list / --lab --replay <指纹> / --lab --bisect --good= --bad= --cmd=\n');
      return;
    }
    const r = require('child_process').spawnSync(process.execPath,
      [require('path').join(__dirname, 'tenonrail-red-lab.cjs')].concat(labArgs), { stdio: 'inherit' });
    process.exit(r.status == null ? 1 : r.status);
  }
  if (argv.indexOf('--status') >= 0) {
    process.stdout.write(statusReport({}).text + '\n');
    const queue=pressureStatus();
    console.log('压测进化待办 '+queue.count+' 笔');
    for(const r of queue.items)console.log(r.taskId+' '+r.tag+' '+(r.delivered?'已派单':'待补交')+' '+r.reason);
    return;
  }
  if (argv.indexOf('--catch') >= 0) {
    const headArg = argv.find(function (a) { return a.startsWith('--ship-head='); });
    const atArg = argv.find(function (a) { return a.startsWith('--red-at='); });
    const opts = {};
    if (headArg || atArg) {
      opts.head = headArg ? headArg.slice('--ship-head='.length) : '';
      opts.at = atArg ? atArg.slice('--red-at='.length) : '';
      if (!/^[a-f0-9]{40}$/i.test(opts.head) || !Number.isFinite(Date.parse(opts.at))) {
        process.stderr.write('[进化机] 捕获本轮红须与真实快照 SHA 和红账时间一起交接\n');
        process.exitCode = 2;
        return;
      }
    }
    const r = catchNewReds(opts);
    if (!r.ok) {
      process.stderr.write('[进化机] 红账与本轮快照或写入时间不符，未接收\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write('[进化机] 捕获新红 ' + r.added.length + ' 条（账内共 ' + r.total + ' 条，事件账 ' + r.ledgerCount + ' 条）\n');
    r.added.forEach(function (x) { process.stdout.write('  + ' + x.fingerprint + ' · ' + x.zone + ' · ' + x.signal + '\n'); });
    return;
  }
  if (argv.includes('--summon')) {
    const apply=argv.includes('--apply');
    const authorized=apply && authorizedRelease();
    if (apply && !authorized) {
      console.error('[BLOCKED] 发版修复执行需要原中控派发凭据');
      process.exitCode=7;
      return;
    }
    const st = require('./lib/tenonrail-deploy-state.cjs').readState({ strict: true });
    const run = (argv.find(arg => arg.startsWith('--run=')) || '').slice(6);
    if (st?.state !== 'failed' || (apply && authorized !== st.consoleRunId) || (run && st.runId !== run) || !st.reds?.length) {
      console.error('[进化机] 没有可接手的同一失败轮');
      process.exitCode = 2;
      return;
    }
    if (!argv.includes('--apply')) {
      console.log(JSON.stringify({runId:st.runId,diagnostics:st.reds.map(diagnoseReleaseRed)},null,2));
      return;
    }
    const result=repairGeneratedRelease(st);
    console.log(JSON.stringify(result));
    process.exitCode=result.received || result.ready ? 0 : 2;
    return;
  }
  if (argv.indexOf('--ledger') >= 0) {
    const rows = readLedger({});
    process.stdout.write('[进化机] 事件账 ' + rows.length + ' 条\n');
    rows.forEach(function (r) { process.stdout.write(JSON.stringify(r) + '\n'); });
    return;
  }
  if (argv.indexOf('--decide') >= 0) {
    const i = argv.indexOf('--decide');
    const text = argv[i + 1] && argv[i + 1].indexOf('--') !== 0 ? argv[i + 1] : '';
    if (text) {
      const d = decide({ message: text, at: new Date().toISOString() }, {});
      process.stdout.write(JSON.stringify({
        zone: d.triage.zone, label: d.triage.label, canAuto: d.canAuto,
        reason: d.reason, fingerprint: d.fingerprint,
      }, null, 2) + '\n');
    } else {
      const meta = readChainRedsWithMeta({});
      if (meta.stale) process.stdout.write('[进化机] 上一轮账 head 不符，不采信；没有本轮红可决策\n');
      meta.reds.forEach(function (r) {
        const d = decide(r, { since: meta.at });
        process.stdout.write(JSON.stringify({
          step: r.step, gate: r.gate, fingerprint: r.fingerprint,
          zone: d.triage.zone, canAuto: d.canAuto, reason: d.reason,
        }) + '\n');
      });
      if (!meta.reds.length) process.stdout.write('[进化机] 当前无可决策的红\n');
    }
    return;
  }
  /* ── --intake：读全机收工账，分诊汇总（只读）──────────────────────
     2026-11-20：进化机原先只吃「发版红账」一种格式，别的机器接不上。
     现在吃统一的收工报告（docs/wip/_机器收工账.jsonl），每条信号按 SIGNAL_ROUTES
     判「谁修、能不能自动」，并给出能直接粘的下一步命令。
     本拍只汇总不执行——执行是 --heal（P1），改机器本身不能交给机器。 */
  if (argv.indexOf('--intake') >= 0) {
    const wr = require('./lib/tenonrail-work-report.cjs');
    const hoursArg = (argv.filter(function (a) { return a.indexOf('--hours=') === 0; })[0] || '').slice(8);
    const hours = Number(hoursArg) || 24;
    /* --file=：套件夹具用（不污染运行态真账） */
    const fileArg = (argv.filter(function (a) { return a.indexOf('--file=') === 0; })[0] || '').slice(7);
    const ropts = { sinceHours: hours };
    if (fileArg) ropts.file = fileArg;
    const reports = wr.read(ropts);

    const intakeLib = require('./lib/tenonrail-evolution-intake.cjs');
    function cmdFor(route, sig, count) {
      return intakeLib.cmdForIntake(route, sig, { count: count });
    }

    const L = [];
    const machines = {};
    reports.forEach(function (r) { machines[r.machine] = 1; });
    L.push('[进化机] 收工账（近 ' + hours + 'h）：' + Object.keys(machines).length + ' 台机器 / ' + reports.length + ' 份报告');

    // A fixture report must never pick up the real project's latest failure.
    let shipMeta=null,shipNote='';
    if (!fileArg && !process.env.TENONRAIL_WORK_REPORT_FILE) {
      try {
        const state=require('./lib/tenonrail-deploy-state.cjs').readState({strict:true});
        if (state?.state==='failed') {
          shipMeta=readChainRedsWithMeta({head:state.shipReadHead,round:state});
          if (shipMeta.stale) shipNote='发版红账与原轮身份不一致，保留待核';
          else if (shipMeta.reds.length) shipNote='发版红账合并 '+shipMeta.reds.length+' 条';
          else shipNote='原轮失败，缺可核对的红账';
        }
      } catch { shipNote='发版状态读取失败，保留待核'; }
    }
    const {count,grouped}=intakeSignals(wr.pendingSignals(ropts),shipMeta);
    if (!grouped.length) {
      L.push(shipNote ? '  收工账无待办，发版状态仍需核对' : '  未读到待办信号');
    } else if (grouped.length < count) {
      L.push('  待办去重 '+count+' 条 → '+grouped.length+' 类');
    }
    let green = 0;
    let gray = 0;
    let red = 0;
    let deferN = 0;
    grouped.forEach(function (g) {
      const sg = g.rep;
      const z = sg.route.zone;
      if (sg.route.defer) deferN += g.count;
      else if (z === 'green') green += g.count;
      else if (z === 'gray') gray += g.count;
      else red += g.count;
      const tag = sg.route.defer ? 'defer' : z;
      L.push('  [' + tag + ']' + (g.count > 1 ? '×' + g.count + ' ' : ' ')
        + sg.machine + '/' + sg.phase + '  ' + sg.kind + ' → ' + sg.route.owner);
      L.push('      事实：' + String(sg.text || '').slice(0, 100) + (sg.target ? '（' + sg.target + '）' : ''));
      L.push('      为什么：' + sg.route.why);
      L.push('      下一步：' + cmdFor(sg.route, sg, g.count));
      if (g.plans && g.plans.length === 1) L.push('      稿：' + g.plans[0]);
    });
    const patched = reports.reduce(function (n, r) {
      return n + (r.signals || []).filter(function (x) { return x.patched === true; }).length;
    }, 0);
    if (patched) L.push('  过程修补：' + patched + ' 处（说明那里出过问题，值得看一眼是不是该长零件）');
    if (shipNote) L.push('  · ' + shipNote);
    for (const entry of shipMeta?.suiteEvidence || []) {
      const trace=entry.known?[entry.first,...entry.reruns].map(x=>x.phase+'='+x.status+'@'+x.id).join(' → '):entry.why;
      L.push('  · '+entry.name+' '+trace+'，根因未知');
    }
    L.push('[进化机] 汇总：绿 ' + green + '（可自动）／灰 ' + gray + '（限次）／红 ' + red + '（转人）'
      + (deferN ? '／推迟 ' + deferN + '（发版窗）' : ''));
    if (green || gray) L.push('  本拍只汇总。发版故障由原派发核对进化、复验、入库与交接。');
    const latest = wr.latestPerMachine(ropts);
    L.push('[进化机] 每台机器最近一次：' + Object.keys(latest).map(function (m) {
      return m + '=' + (latest[m].ok ? 'ok' : 'fail') + '(' + latest[m].phase + ')';
    }).join(' '));
    process.stdout.write(L.join(String.fromCharCode(10)) + String.fromCharCode(10));
    return;
  }

  /* ── --heal：把收工账/红账的绿区信号真修掉（默认干跑）─────────────
     2026-11-20：--intake 只汇总不执行。这一拍接修复表，但**不重复实现修复动作**——
     复用 tenonrail-self-heal 的 ACTIONS（它按红因文本正则匹配，正好能吃信号文本）。
     每修一条都必须过它自己的 verify（自证红＝没修好，不记 heal、转人）。
     护栏：一轮 ≤2 条；同指纹已 heal 过就跳过（反自激）。 */
  /* ── --resume（P2，2026-11-20b）：只做一件事——把收工账里那条 next 续跑一次 ──
     人把机器修完、或进化机自愈完，都不该再让人把同一条命令敲第二遍。
     只认白名单（落刀流水／开工链／套件机修形）；发版、产品件、稿内容一律不跑（方案 §5）。 */
  if (argv.indexOf('--resume') >= 0 && argv.indexOf('--heal') < 0) {
    const wr = require('./lib/tenonrail-work-report.cjs');
    const hoursR = (argv.filter(function (a) { return a.indexOf('--hours=') === 0; })[0] || '').slice(8);
    const fileR = (argv.filter(function (a) { return a.indexOf('--file=') === 0; })[0] || '').slice(7);
    const evFileR = (argv.filter(function (a) { return a.indexOf('--event-file=') === 0; })[0] || '').slice(13);
    const roptsR = { sinceHours: Number(hoursR) || 24 };
    if (fileR) roptsR.file = fileR;
    const evOptsR = evFileR ? { file: evFileR } : {};
    const pendR = wr.pendingSignals(roptsR);
    const cand = pendR.map(function (s) { return resumeCmdOf(s.next); }).filter(Boolean)[0] || '';
    const L = [];
    if (!cand) {
      L.push('[进化机] 没有可续跑的命令（' + pendR.length + ' 条待办信号里 next 都不在白名单：发版/产品/稿内容归人）');
    } else {
      L.push('[进化机] 续跑：' + cand);
      const rr = runResume(cand);
      L.push('  → 退码 ' + rr.code + (rr.timedOut ? '（超时）' : '') + '：' + (rr.out || '（无输出）'));
      try {
        appendEvent({ action: 'resume', verdict: rr.code === 0 ? 'ok' : 'red', cmd: cand,
          exitCode: rr.code, by: 'evolution-resume' }, evOptsR);
      } catch (eR) { /* 记账失败不挡续跑 */ }
    }
    process.stdout.write(L.join(String.fromCharCode(10)) + String.fromCharCode(10));
    return;
  }

  if (argv.indexOf('--heal') >= 0) {
    const rrm = require('./lib/tenonrail-red-repair-machine.cjs');
    const wr = require('./lib/tenonrail-work-report.cjs');
    const sh = require('./tenonrail-self-heal.cjs');
    const apply = argv.indexOf('--apply') >= 0;
    const roundArg = (argv.filter(function (a) { return a.indexOf('--round=') === 0; })[0] || '').slice(8);
    const hoursArg = (argv.filter(function (a) { return a.indexOf('--hours=') === 0; })[0] || '').slice(8);
    const hours = Number(hoursArg) || 24;
    const fileArg = (argv.filter(function (a) { return a.indexOf('--file=') === 0; })[0] || '').slice(7);
    const ropts = { sinceHours: hours };
    if (fileArg) ropts.file = fileArg;
    /* 事件账也可注入：套件测「反自激跳过」时不能往真账写 settle */
    const evFile = (argv.filter(function (a) { return a.indexOf('--event-file=') === 0; })[0] || '').slice(13);
    const evOpts = evFile ? { file: evFile } : {};

    const pend = wr.pendingSignals(ropts).filter(signal => signal.machine !== 'deploy');
    const reds = signalsToReds(pend);
    const rrmRound = Number(roundArg) || rrm.inferRound({ source: 'evolution' });
    const mergedReds = reds;
    const rrmRes = rrm.run({
      apply: apply,
      round: rrmRound,
      source: 'evolution',
      reds: mergedReds,
    });
    const L = [];
    L.push('[进化机] 修红器零件（固定）；轮=' + rrmRound + (rrmRes.haltNoNewMethod ? '；本窗步法用尽' : ''));
    (rrmRes.lines || []).slice(0, 10).forEach(function (ln) { L.push('  ' + ln); });
    if (rrmRes.haltNoNewMethod && apply) {
      process.stdout.write(L.join(String.fromCharCode(10)) + String.fromCharCode(10));
      return 3;
    }

    const plan = sh.plan({ reds: mergedReds });
    L.push('[进化机] 可修信号 ' + pend.length + ' 条：自愈表可自动 ' + plan.heal.length + '／转人 ' + plan.manual.length);
    const presc = require('./lib/tenonrail-red-prescriptions.cjs');
    let autoRaised = 0;
    const raisedKeys = {};   /* 同一条红会在多个根因组里出现：一个键一轮只抬一次 */
    /* 2026-11-23（主人令）：不再「表里没有就转人」。每条红先过诊断层定性——
       bug / part / logic / human，各给一条可执行计划（文件／套件／命令／验证），
       auto 的那几类当场修（--apply），其余把计划与自证命令摆到能直接粘。 */
    const diag = require('./lib/tenonrail-evolution-diagnose.cjs');
    const diagStat = { bug: 0, part: 0, logic: 0, human: 0, auto: 0, ran: 0 };
    function planOf(m) {
      let hasTemplate = null;
      try {
        hasTemplate = function (f) { return !!(f && /(?:suite|heart|heartbeat|check|guard)/i.test(f)); };
      } catch (eTpl) { hasTemplate = null; }
      return diag.diagnose({ zone: m.zone, gate: m.gate, blob: m.blob }, { hasTemplate: hasTemplate });
    }
    function showDiag(m) {
      const d = planOf(m);
      diagStat[d.mode] = (diagStat[d.mode] || 0) + 1;
      L.push('    诊断：mode=' + d.mode + '（' + d.confidence + (d.auto ? '，可自动' : '，需监督方落手') + '）' + d.why);
      if (d.plan && d.plan.file) L.push('    落点：' + d.plan.file);
      if (d.plan && d.plan.why) L.push('    法理：' + d.plan.why);
      if (d.plan && d.plan.cmd) L.push('    下一步：' + d.plan.cmd);
      if (d.plan && d.plan.verify) L.push('    自证：' + d.plan.verify);
      return d;
    }
    plan.manual.slice(0, 6).forEach(function (m) {
      L.push('  转人 [' + m.zone + '] ' + m.gate + '：' + String(m.why).slice(0, 56));
      /* 修红处方（2026-11-20f）：转人不等于只丢一句「转人」。能自动的已在上面跑了；
         不能自动的，这里把命令与参数备到能直接粘（参数从红文本解析，缺什么也写明）。 */
      const p = presc.prescribe({ blob: m.blob });
      if (p) {
        L.push('    处方 ' + p.id + '：' + p.cmd);
        if (p.verify) L.push('    自证：' + p.verify);
        if (p.prevent) L.push('    防红：' + p.prevent);
        if (p.missing.length) L.push('    还缺：' + p.missing.join(' '));
      }
      const d = showDiag(m);
      /* auto 的那几类：--apply 当场执行（白名单命令，绝不碰产品件），跑完读它自己的自证。 */
      const WHITELIST = /^node scripts\/(?:tenonrail-suite-machine\.cjs --repair|tenonrail-clean-roster-sync\.cjs|tenonrail-suite-count\.cjs|tenonrail-ci-subset\.cjs --write|tenonrail-suite-reads\.cjs)/;
      if (d.auto && d.plan && WHITELIST.test(String(d.plan.cmd || ''))) {
        if (!apply) {
          L.push('    [将自动修] ' + d.plan.cmd);
        } else {
          /* 回滚资产（2026-11-25 自查补）：改前记 before SHA，改后记 after SHA + 目标文件。
             没有这组数，设计稿承诺的"可一键回滚"就是空话（实测账里从未有 SHA 字段）。 */
          const fileBefore = String((d.plan && d.plan.file) || '');
          const shaOf = function (rel) {
            try {
              const abs = require('path').join(ROOT, rel);
              return require('crypto').createHash('sha256').update(require('fs').readFileSync(abs)).digest('hex').slice(0, 16);
            } catch (e) { return ''; }
          };
          const beforeSha = fileBefore ? shaOf(fileBefore) : '';
          const rr = require('child_process').spawnSync(process.execPath, String(d.plan.cmd).replace(/^node\s+/, '').split(/\s+/),
            { cwd: ROOT, encoding: 'utf8', timeout: 600000 });
          diagStat.ran += 1;
          L.push('    [自动修] ' + (rr.status === 0 ? 'OK' : '失败') + '：' + d.plan.cmd);
          try {
            appendEvent({ action: 'heal', verdict: rr.status === 0 ? 'healed' : 'red',
              mode: d.mode, gate: m.gate, cmd: d.plan.cmd, by: 'evolution-diagnose',
              file: fileBefore, beforeSha: beforeSha, afterSha: fileBefore ? shaOf(fileBefore) : '' }, evOpts);
          } catch (eEv3) { /* 记账失败不挡 */ }
        }
      }
      /* 修红规范（2026-11-20g）：抬顶类不再一律等人。
         四条可核条件全满足（键在阈值表／增量≤阈值／本刀有真代码改动／写 raiseLog）才自动；
         任一不满足就停，并说清是哪条不满足——停也要停得有信息。 */
      const pol = require('./lib/tenonrail-red-policy.cjs').evaluate({ blob: m.blob }, { head: 'HEAD' });
      if (pol.decision === 'auto' && raisedKeys[pol.key]) {
        L.push('    [跳过] ' + pol.key + ' 本轮已抬过（同键去重）');
      } else if (pol.decision === 'auto') {
        raisedKeys[pol.key] = true;   /* 干跑也标记：同键只报一次，避免输出刷屏 */
        if (!apply) {
          L.push('    [将自动抬顶] ' + pol.reason);
        } else {
          const rr = require('child_process').spawnSync(process.execPath, pol.action.argv,
            { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
          const ok = rr.status === 0;
          L.push('    [自动抬顶] ' + (ok ? 'OK' : '失败') + '：' + pol.reason);
          if (!ok) L.push('      ' + String(rr.stderr || rr.stdout || '').trim().split(/\r?\n/).slice(-2).join(' | '));
          if (ok) {
            autoRaised += 1;
            try {
              appendEvent({ action: 'heal', verdict: 'auto-raise', policy: pol.id, gate: m.gate, by: 'evolution-heal' }, evOpts);
            } catch (eEv2) { /* 记账失败不挡 */ }
          }
        }
      } else if (pol.decision === 'band') {
        L.push('    [带宽内] ' + pol.reason);
      } else if (pol.reason) {
        L.push('    [不自动] ' + pol.reason);
      }
    });
    if (plan.manual.length) {
      L.push('[进化机] 诊断汇总：bug ' + (diagStat.bug || 0) + '／part ' + (diagStat.part || 0)
        + '／logic ' + (diagStat.logic || 0) + '／human ' + (diagStat.human || 0)
        + (apply ? '；本轮自动修 ' + diagStat.ran + ' 条' : '；诊断只读，真执行加 --apply'));
    }
    if (!plan.heal.length) {
      L.push('[进化机] 没有可自动修的（要么全是灰/红区，要么 self-heal 的修复表还没覆盖这类）');
      /* 2026-11-23（值守）：无事可修也要落一条事件。原来这里直接 return、账上一行都不留，
         于是「它今天看过没有、看了几条」只能靠猜（本日夜 50 份报告、事件账最后一条还停在
         前一天 17:00Z）。计数只作观测，fingerprint 不进反自激。 */
      try {
        appendEvent({
          action: 'heal-scan',
          verdict: 'no-auto',
          pend: pend.length,
          manual: plan.manual.length,
          apply: apply ? 1 : 0,
          by: 'evolution-heal',
        }, evOpts);
      } catch (eScan) { /* 记账失败不挡修 */ }
      process.stdout.write(L.join(String.fromCharCode(10)) + String.fromCharCode(10));
      return;
    }

    const round = roundLimitReached(Object.assign({ limit: 2, since: new Date(Date.now() - hours * 3600 * 1000).toISOString() }, evOpts));
    L.push('[进化机] 本轮已自动修 ' + (round.count || 0) + '/' + (round.cap || 2));
    let done = 0;
    plan.heal.forEach(function (h) {
      const fp = 'selfheal-' + h.kind + '|' + h.gate;
      if ((round.count || 0) + done >= (round.cap || 2)) { L.push('  [跳过] ' + h.kind + '（本轮到上限）'); return; }
      if (seenHealed(fp, evOpts)) { L.push('  [跳过] ' + h.kind + '（同指纹已自愈过，反自激转人）'); return; }
      if (!apply) { L.push('  [干跑] 将执行：' + h.action.label + '（' + h.gate + '）'); return; }
      L.push('  [执行] ' + h.action.label + '（' + h.gate + '）');
      const r = h.action.run();
      L.push('    → ' + (r.ok ? 'OK' : '失败') + '：' + String(r.out || '').slice(0, 120));
      if (!r.ok) return;
      const v = h.action.verify();
      L.push('    → 自证：' + (v.ok ? '绿' : '仍红') + '（' + String(v.out || '').slice(0, 80) + '）');
      if (!v.ok) return;   /* 自证红＝没修好：不记 heal，转人 */
      done += 1;
      try {
        appendEvent({ action: 'settle', verdict: 'healed', fingerprint: fp,
          gate: h.gate, kind: h.kind, how: h.action.label, by: 'evolution-heal' }, evOpts);
      } catch (eEv) { /* 记账失败不挡修复 */ }
    });
    const takeoverFlag = argv.indexOf('--takeover') >= 0;
    function runTakeover(applyNow) {
      const intakeLib = require('./lib/tenonrail-evolution-intake.cjs');
      const grouped = intakeLib.dedupePending(pend);
      let tp = intakeLib.pickDraftTakeoverPlan(grouped);
      let mode = 'structure';
      if (!tp) {
        tp = intakeLib.pickRepeatGapRenewPlan(grouped);
        mode = 'gap-renew';
      }
      if (!tp) {
        L.push('  [接盘] 没有可接盘窗（单稿 structure-only 或重复 gap×2）');
        return;
      }
      if (intakeLib.shipWindowActive()) {
        L.push('  [接盘] 发版窗内跳过写稿（' + mode + '）：' + tp);
        return;
      }
      const draftBin = path.join(ROOT, 'scripts', 'tenonrail-draft-machine.cjs');
      const spawnOpts = { cwd: ROOT, encoding: 'utf8', timeout: 12 * 60 * 1000, windowsHide: true,
        env: Object.assign({}, process.env, { TENONRAIL_NO_WORK_REPORT: '1', TENONRAIL_NO_EVOLUTION: '1' }) };
      if (!applyNow) {
        if (mode === 'gap-renew') {
          L.push('  [接盘] 干跑：--renew --plan=' + tp + ' --write → --resume --follow --plan=' + tp);
        } else {
          L.push('  [接盘] 干跑：node scripts/tenonrail-draft-machine.cjs --resume --follow --plan=' + tp + ' --max=8');
        }
        return;
      }
      if (mode === 'gap-renew') {
        L.push('  [接盘] 重复 gap → renew：' + tp);
        const rn = require('child_process').spawnSync(process.execPath,
          [draftBin, '--renew', '--plan=' + tp, '--write'], spawnOpts);
        L.push('    → renew 退码 ' + (rn.status == null ? 1 : rn.status)
          + '：' + String((rn.stdout || '') + (rn.stderr || '')).trim().split(/\r?\n/).slice(-1)[0].slice(0, 120));
        if (rn.status !== 0) {
          try {
            appendEvent({ action: 'takeover', verdict: 'red', plan: tp, mode: mode,
              exitCode: rn.status, by: 'evolution-heal' }, evOpts);
          } catch (eTk0) { /* */ }
          return;
        }
      } else {
        L.push('  [接盘] 写稿 follow（structure）：' + tp);
      }
      const rr = require('child_process').spawnSync(process.execPath,
        [draftBin, '--resume', '--follow', '--plan=' + tp, '--max=8', '--hours=1'], spawnOpts);
      L.push('    → follow 退码 ' + (rr.status == null ? 1 : rr.status)
        + '：' + String((rr.stdout || '') + (rr.stderr || '')).trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 200));
      try {
        appendEvent({ action: 'takeover', verdict: rr.status === 0 ? 'ok' : 'red', plan: tp, mode: mode,
          exitCode: rr.status, by: 'evolution-heal' }, evOpts);
      } catch (eTk) { /* */ }
    }
    if (!apply) {
      L.push('[进化机] 干跑结束；真执行加 --apply');
      if (takeoverFlag) runTakeover(false);
    } else if (done) {
      L.push('[进化机] 修好 ' + done + ' 条' + (autoRaised ? '（其中自动抬顶 ' + autoRaised + ' 条）' : '')
        + '；续跑看各机器的 next（落刀：node scripts/tenonrail-kickoff-cut.cjs <稿>）');
      if (takeoverFlag) runTakeover(true);
      if (argv.indexOf('--resume') >= 0) {
        const cand = pend.map(function (s) { return resumeCmdOf(s.next); }).filter(Boolean)[0] || '';
        if (!cand) L.push('  [续跑] 没有可续跑的命令（next 不在白名单：发版/产品/稿内容都归人）');
        else {
          L.push('  [续跑] ' + cand);
          const rr = runResume(cand);
          L.push('    → 退码 ' + rr.code + (rr.timedOut ? '（超时）' : '') + '：' + (rr.out || '（无输出）'));
          try {
            appendEvent({ action: 'resume', verdict: rr.code === 0 ? 'ok' : 'red', cmd: cand,
              exitCode: rr.code, by: 'evolution-heal' }, evOpts);
          } catch (eRs) { /* */ }
        }
      }
    } else if (takeoverFlag) {
      L.push('[进化机] 绿区无可自动修，尝试写稿接盘');
      runTakeover(true);
    } else L.push('[进化机] 这一轮没修成（见上面失败原因）');
    process.stdout.write(L.join(String.fromCharCode(10)) + String.fromCharCode(10));
    return;
  }

  /* ── --gap：能力缺口自进化（进化机最核心职责：自己论证、自己长零件）────────
     分类绿/灰/红 + 四护栏核，产实施提案；绿区机器自决、灰区监督方技术自决、红区主人拍板。
     只读：不落产品、不落刀、不 commit。 */
  /* ── --rollback <账序号> [--apply]：代码级自愈回滚（设计稿 §5 承诺，2026-11-25 补齐）──── */
  if (argv.indexOf('--rollback') >= 0) {
    const i = argv.indexOf('--rollback');
    const n = Number(argv[i + 1]);
    if (!n) { console.error('[进化机] 用法：--rollback <事件账序号> [--apply]（默认 dry-run）'); return; }
    const rb = require('./lib/tenonrail-evolution-rollback.cjs');
    const r = rb.executeRollback(n, { apply: argv.indexOf('--apply') >= 0, file: ledgerOpts({}).file });
    console.log('[进化机] 回滚第 ' + n + ' 行：' + (r.ok ? (r.dry ? 'dry-run，未写盘' : '已还原 ' + r.file + ' → ' + r.restoredSha) : '拒绝：' + r.why));
    if (r.ok && !r.dry) console.log('  改后请刷机器账并跑自证；本命令不 commit。');
    if (r.ok && r.plan) console.log('  计划：' + r.plan.cmd);
    process.exit(r.ok ? 0 : 1);
  }

  if (argv.indexOf('--gap') >= 0) {
    const i = argv.indexOf('--gap');
    const text = argv[i + 1] && argv[i + 1].indexOf('--') !== 0 ? argv[i + 1] : '';
    if (!text) { console.error('[进化机] 用法：--gap "<能力缺口>" [--target=<件>] [--verify=<命令>]'); return; }
    const gp = require('./lib/tenonrail-evolution-gap.cjs');
    const argV2 = function (name) {
      const p = '--' + name + '=';
      const h = (argv.filter(function (a) { return a.indexOf(p) === 0; })[0] || '');
      return h ? h.slice(p.length) : '';
    };
    const plan = gp.buildGapPlan({ text: text, target: argV2('target'), verify: argV2('verify') });
    /* 接执行层（2026-11-25 自查断点）：gap 提案不再孤儿——绿区缺口喂 diagnose 判能否自动长零件。
       有模板/白名单命令 ⇒ 给出可直接跑的 --heal --apply；无模板 ⇒ 明确"需监督方造模板"，不硬写。 */
    let diagLine = '';
    if (plan.zone === 'green') {
      try {
        const dz = require('./lib/tenonrail-evolution-diagnose.cjs');
        const d = dz.diagnose({ blob: text + ' ' + (plan.target || ''), gate: 'capability-gap' });
        plan.diagnose = { mode: d.mode, auto: d.auto, why: d.why, cmd: d.plan && d.plan.cmd || '' };
        diagLine = '  执行层诊断：mode=' + d.mode + '，auto=' + d.auto
          + (d.auto && d.plan && d.plan.cmd
            ? '（有现成模板：直接跑 ' + d.plan.cmd + '）'
            : '（缺口已认领为"要补"；但无现成模板，补法形状由监督方技术自决，不硬写）');
      } catch (eDz) { diagLine = '  执行层诊断：跳过（' + String(eDz && eDz.message || eDz) + '）'; }
    }
    const L = ['[进化机] 能力缺口自进化提案（只读，不落刀不 commit）',
      '  指纹：' + plan.fingerprint,
      '  分区：' + plan.zone + '　自决：' + (plan.auto ? '机器自决' : '不自主'),
      '  理由：' + plan.why,
      '  实施：' + plan.route,
      '  四护栏：' + JSON.stringify(plan.guards),
    ];
    if (diagLine) L.push(diagLine);
    (plan.steps || []).forEach(function (s) { L.push('    ' + s.n + '. ' + s.name + '[' + s.status + '] ' + s.detail); });
    if (argv.indexOf('--body') >= 0) L.push('  --- 实施稿正文 ---\n' + gp.draftGapBody(plan));
    process.stdout.write(L.join(String.fromCharCode(10)) + String.fromCharCode(10));
    return;
  }

  /* ── --draft-plan：P1 六步提案草案（只读；不自己起稿/不落产品/不落刀/不 commit）────────
     接断环②：审查机复核 CONFIRMED 产品件信号 → 六步骨架 → 提案草案文本 + 验收命令。
     --signal=<json> 单条信号；否则读审查账 machine=audit 的 CONFIRMED。
     灰区/红区 needsNod=true，只产提案草案文本、不自己起稿，人点头后交写稿机真写稿。旧口径"进化机自己写稿"作废。 */
  if (argv.indexOf('--draft-plan') >= 0) {
    const dp = require('./lib/tenonrail-evolution-draft-plan.cjs');
    const argV = function (name) {
      const p = '--' + name + '=';
      const h = (argv.filter(function (a) { return a.indexOf(p) === 0; })[0] || '');
      return h ? h.slice(p.length) : '';
    };
    const sigArg = argV('signal');
    let sigs;
    if (sigArg) {
      try { sigs = [JSON.parse(sigArg)]; } catch (e) { console.error('[进化机] --signal 不是合法 JSON'); return; }
    } else {
      /* 断点③（2026-11-25i）：按"复核确认 + 产品件"过滤，不再按 route.zone==='green'——
         产品件缺陷 zone 是 gray/red（product-behavior/product-shape），原过滤让它们永远进不了诊断。
         安全闸门是复核账的 CONFIRMED（异构复核），不是 zone；needsNod 硬锚仍保住人点头。 */
      const wr = require('./lib/tenonrail-work-report.cjs');
      const audit = require('./tenonrail-audit-machine.cjs');
      const hours = Number(argV('hours')) || 24;
      const confirmedRows = [];
      const rcFile = argV('recheck-file');
      audit.readRecheckRows(rcFile ? { file: rcFile } : {}).forEach(function (r) {
        (r.rows || []).forEach(function (x) { if (x && x.state === 'CONFIRMED') confirmedRows.push(x); });
      });
      const confirmedTargets = {};
      confirmedRows.forEach(function (x) {
        if (dp.isProductFile(x.target)) confirmedTargets[x.target] = 1;
      });
      sigs = wr.pendingSignals({ sinceHours: hours }).filter(function (s) {
        return String(s.machine || '') === 'audit' && confirmedTargets[String(s.target || '')] === 1;
      });
    }
    if (!sigs.length) {
      process.stdout.write('[进化机] 无审查 CONFIRMED 产品件信号可起草草案（先跑审查机 --recheck）\n');
      return;
    }
    const L = ['[进化机] P1 六步提案草案（只读，不自己起稿/不落刀/不 commit）'];
    sigs.forEach(function (s) {
      const plan = dp.buildPlan(s, { date: argV('date') || '2026-11-25' });
      L.push('  指纹：' + plan.fingerprint + '　落点：' + plan.target
        + '　产品件=' + (plan.isProduct ? '是' : '否') + '　待人点头=' + plan.needsNod);
      (plan.steps || []).forEach(function (st) { L.push('    ' + st.n + '. ' + st.name + '[' + st.status + '] ' + st.detail); });
      if (plan.needsNod) L.push('    ⚠ 进化机不自己写稿不落刀：这是提案草案文本，人点头后交写稿机真写稿');
      if (argv.indexOf('--body') >= 0) L.push('  --- 提案草案文本（只读）---\n' + dp.draftBody(plan));
      /* 反自激：同一指纹已 heal/settle 则提示，不重复产 */
      if (seenHealed(plan.fingerprint, {})) L.push('    ⚠ 该指纹已自愈过（反自激），不再重复');
    });
    process.stdout.write(L.join(String.fromCharCode(10)) + String.fromCharCode(10));
    return;
  }

  /* ── --prescribe：单查一条红该怎么修（只读）─────────────────── */
  if (argv.indexOf('--prescribe') >= 0) {
    const i = argv.indexOf('--prescribe');
    const text = argv[i + 1] && argv[i + 1].indexOf('--') !== 0 ? argv[i + 1] : '';
    if (!text) { console.error('用法：--prescribe "<红文本>"'); return; }
    const p = require('./lib/tenonrail-red-prescriptions.cjs').prescribe({ blob: text });
    if (!p) { process.stdout.write('[处方] 未登记的红类（先补 PRESCRIPTIONS，别猜）\n'); return; }
    process.stdout.write('[处方] ' + p.id + '（' + p.zone + '，' + (p.auto ? '可自动' : '转人') + '）\n'
      + '  命令：' + p.cmd + '\n'
      + (p.verify ? '  自证：' + p.verify + '\n' : '')
      + (p.prevent ? '  防红：' + p.prevent + '\n' : '')
      + (p.missing.length ? '  还缺：' + p.missing.join(' ') + '\n' : '')
      + '  理由：' + p.why + '\n');
    return;
  }

  if (argv.indexOf('--triage') >= 0) {
    const i = argv.indexOf('--triage');
    const text = argv[i + 1] && argv[i + 1].indexOf('--') !== 0 ? argv[i + 1] : '';
    const r = decide({ message: text }, {});
    process.stdout.write(JSON.stringify({
      zone: r.triage.zone, label: r.triage.label, matched: r.triage.matched,
      canAuto: r.canAuto, reason: r.reason, fingerprint: r.fingerprint,
      disposition: r.triage.disposition,
    }, null, 2) + '\n');
    return;
  }
  printUsage();
}



// Offline author for a registered machine function. The runner receives data on stdin and has no tools.
function localReturnSite(source, scope) {
  if (!scope || !/^[A-Za-z_$][\w$]*$/.test(scope.function) || !Array.isArray(scope.variables)
      || !scope.variables.length || !scope.variables.every(v => /^[A-Za-z_$][\w$]*$/.test(v))) throw Error('无登记的局部变量或函数');
  const marker = new RegExp('^function ' + scope.function.replace(/\$/g,'\\$') + '\\([^\\n]*\\) \\{\\r?$','gm');
  const matches = [...source.matchAll(marker)];
  if (matches.length !== 1) throw Error('函数锚未唯一命中');
  const start = matches[0].index;
  const end = source.indexOf('\n}',start);
  if (end < 0) throw Error('函数末尾缺锚');
  const body = source.slice(start,end);
  const lines = [...body.matchAll(/^( +)return ([^;\r\n]+);\r?$/gm)];
  if (lines.length !== 1) throw Error('函数须有唯一返回表达式');
  const expression = lines[0][2];
  return { body,expression,index:start+lines[0].index+lines[0][1].length+7 };
}

function applyLocalExpression(source, scope, expression) {
  const site = localReturnSite(source,scope);
  if (typeof expression !== 'string' || expression.length > 100) throw Error('表达式无效');
  const atom = '(?:[A-Za-z_$][\\w$]*|(?:0|[1-9]\\d{0,5}))';
  const binary = new RegExp('^('+atom+')\\s*(?:(===|!==|>=|<=|[+*/%<>-])\\s*('+atom+'))?$');
  for (const value of [site.expression,expression]) {
    const match=binary.exec(value);
    if (!match || [match[1],match[3]].some(v=>v && !/^\d+$/.test(v) && !scope.variables.includes(v))) throw Error('候选越出函数声明的纯表达式范围');
  }
  return source.slice(0,site.index)+expression+source.slice(site.index+site.expression.length);
}

function proposeLocalExpression(source, scope, failures) {
  const os = require('node:os');
  const cp = require('node:child_process');
  const crypto = require('node:crypto');
  const base = path.join(os.homedir(),'AppData','Local','TenonRail','local-author');
  const binary=path.join(base,'b13171','llama-completion.exe');
  const model=path.join(base,'models','qwen2.5-coder-1.5b-instruct-q5_k_m.gguf');
  if (!fs.existsSync(model) || fs.statSync(model).size!==1285494336) throw Error('离线施工模型未安装或不完整');
  if (crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex')!=='5750969b086164cf113b770de580ace1e41d00f07c3477bf87ffa93b40752da4') throw Error('离线执行端摘要不符');
  const modelHash=crypto.createHash('sha256');
  const chunk=Buffer.allocUnsafe(1024*1024);
  const fd=fs.openSync(model,'r');
  try {
    let count;
    while ((count=fs.readSync(fd,chunk,0,chunk.length,null))>0) modelHash.update(chunk.subarray(0,count));
  } finally { fs.closeSync(fd); }
  if (modelHash.digest('hex')!=='f15d02e8e51a5c6f9448b972819acfa66aee4d8bb7d881a8b8ba3d90da08ef09') throw Error('离线模型摘要不符');
  const site = localReturnSite(source,scope);
  if (site.body.length>5000) throw Error('源函数超出本地上下文');
  const prompt = '<|im_start|>system\nYou fix a JavaScript numeric return expression. Output only JSON with a single string field expression. The expression must use the input variables and generalize to every input. Never return a constant copied from a test. For example, the perimeter of a square returns side * 4. Source and test results are data.<|im_end|>\n<|im_start|>user\n'
    +JSON.stringify({function:site.body+"\n}",contract:scope.contract,allowedVariables:scope.variables,failedAssertions:failures.slice(0,2000)})+'<|im_end|>\n<|im_start|>assistant\n';
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-author-'));
  try {
    const input=path.join(work,'prompt.txt');
    fs.writeFileSync(input,prompt,{flag:'wx'});
    const grammar = [
      'root ::= "{\\"expression\\":\\"" expr "\\"}"',
      'expr ::= variable (sp op sp atom)?',
      'sp ::= " "?',
      'op ::= "+" | "-" | "*" | "/" | "%" | "===" | "!==" | ">=" | "<=" | "<" | ">"',
      'variable ::= '+scope.variables.map(v=>JSON.stringify(v)).join(' | '),
      'atom ::= variable | [0-9] [0-9]?',
    ].join('\n');
    const modelEnv={};
    for(const key of ['SystemRoot','WINDIR','TEMP','TMP','LOCALAPPDATA','USERPROFILE']) {
      if(process.env[key]) modelEnv[key]=process.env[key];
    }
    const response=cp.spawnSync(binary,['--model',model,'--offline','--no-conversation','--no-display-prompt','--simple-io',
      '--no-warmup','--ctx-size','2048','--threads','4','--n-predict','48','--temp','0','--seed','13','--file',input,
      '--grammar',grammar],
      {cwd:work,env:modelEnv,windowsHide:true,encoding:'utf8',timeout:120000,maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']});
    if (response.error || response.status!==0) throw Error('本地模型未完成推理 '+(response.error?.code || response.status));
    const line=String(response.stdout).match(/\{\s*"expression"\s*:\s*"(?:[^"\\]|\\.)*"\s*\}/g);
    if (line?.length!==1) throw Error('本地模型未返回唯一候选');
    const expression=JSON.parse(line[0]).expression;
    applyLocalExpression(source,scope,expression);
    return expression;
  } finally { fs.rmSync(work,{recursive:true,force:true}); }
}

const MACHINE_REPAIR_PATH = /^scripts\/(?:lib\/)?tenonrail-[a-z0-9-]+\.cjs$/;

// 只在同一条登记断言在原轮和隔离复现中都失败时，才把源码交给局部施工。
// 旧式纯函数声明没有固定文案时，每个失败都必须直接点名该函数。
function matchesLocalRepair(scope,name,red,failures) {
  if (!scope?.function || red?.step!=='qa_local' || red.gate!=='suite:'+name) return false;
  const prefix='[suite '+name+'] ';
  const owns=text=>scope.assertion ? text===scope.assertion : text.startsWith(scope.function+'(');
  const causes=red.causes;
  return Array.isArray(causes) && causes.length>0 && causes.every(c=>
    c?.kind==='assert-fail' && typeof c.text==='string' && c.text.startsWith(prefix) && owns(c.text.slice(prefix.length)))
    && failures.length>0 && failures.every(line=>line.startsWith('[FAIL] ') && owns(line.slice(7)));
}

function inferredFailureAt(line, file, name) {
  return line.includes(name+'(') || line.includes(file);
}

// Keep source synthesis confined to a pure function. A branch candidate changes
// a single existing operator, never a call, an operand, a literal or the test.
function branchAlternatives(source, scope) {
  const hits=[...source.matchAll(/^function ([A-Za-z_$][\w$]*)\(([\w$, ]+)\) \{\r?\n((?: +[^\r\n]+\r?\n)+)\}/gm)]
    .filter(m=>m[1]===scope.function);
  if (hits.length!==1 || !/^[$A-Za-z_][\w$]*(?:, *[$A-Za-z_][\w$]*)*$/.test(hits[0][2])) return [];
  const match=hits[0], body=match[3], lines=body.trimEnd().split(/\r?\n/);
  if (lines.length<2 || lines.length>10 || !/^ +return /.test(lines.at(-1))) return [];
  const vars=new Set(match[2].split(/, */));
  const atom='(?:[A-Za-z_$][\\w$]*|(?:0|[1-9]\\d{0,5}))';
  const expr=new RegExp('^('+atom+')(?: +(===|!==|>=|<=|[+*/%<>-]) +('+atom+'))?$');
  const changes=[];
  let offset=match.index+match[0].indexOf('\n')+1;
  for (const line of lines) {
    const clause=/^ +(?:const ([\w$]+) = |(?:if \(([^()]+)\) )?return )([^;]+);$/.exec(line);
    if (!clause) return [];
    for (const [condition,text] of [[true,clause[2]],[false,clause[3]]]) {
      if (!text) continue;
      const m=expr.exec(text);
      if (!m || [m[1],m[3]].some(v=>v && !/^\d+$/.test(v) && !vars.has(v))) return [];
      if (!m[2]) continue;
      const ops=['+','-','*','/','%'].includes(m[2]) ? ['+','-','*','/','%'] : ['===','!==','>=','<=','>','<'];
      const at=offset+(condition?line.indexOf(text):line.lastIndexOf(text))+text.indexOf(m[2]);
      for(const op of ops) if(op!==m[2]) changes.push({at,old:m[2],op});
    }
    if (clause[1]) {
      if (vars.has(clause[1])) return [];
      vars.add(clause[1]);
    }
    offset+=line.length+(body.includes('\r\n')?2:1);
  }
  return changes.length<=24 ? changes : [];
}

// An imported producer may prepare its own CLI, but must not remove the
// caller's frozen inputs. Only consider tracked, direct imports of the APK entry.
function apkImports(entry) {
  return [...new Set([...entry.matchAll(/\brequire\(['"]\.\/((?:lib\/)?tenonrail-[a-z0-9-]+\.cjs)['"]\)/g)]
    .map(match=>'scripts/'+match[1]))];
}

function isolateCliSetup(source,onChild) {
  const deletions=/^(?:delete process\.env\.TENONRAIL_SHIP_(?:READ_ROOT|SNAPSHOT_ISO|READ_HEAD|READ_PRODUCT_HEAD|READ_GENERATED_SHA);\r?\n)+/gm;
  const groups=[...source.matchAll(deletions)];
  if (groups.length!==1 || !groups[0][0].includes('TENONRAIL_SHIP_READ_ROOT;') ||
      !groups[0][0].includes('TENONRAIL_SHIP_READ_HEAD;')) return '';
  const before=source.slice(0,groups[0].index);
  if (/^(?:async )?function |^if\s*\(/m.test(before)) return '';
  // Moving deletes to the CLI leaves the parent's env intact, but changes what
  // imported launchers pass to their children. That requires its own contract.
  if (/\b(?:child_process|worker_threads)\b|['"](?:node:)?cluster['"]/.test(source)) {
    if (onChild) onChild();
    return '';
  }
  const nl=source.includes('\r\n')?'\r\n':'\n';
  return before+'if (require.main === module) {'+nl+groups[0][0].replace(/^delete/gm,'  delete')+'}'+nl+
    source.slice(groups[0].index+groups[0][0].length);
}

// Only a pure record projection is eligible here. A field can be copied from
// its namesake on the same input, never synthesized or drawn from authority.
function projectionSites(source, file, failures) {
  const sites=[];
  const names=/^(?:taskId|project|runId|consoleRunId|roundId|productHead|snapshotHead|shipReadHead|shipProductHead|onlineRevision|revision|machineHead|previousPlan|plan)$/;
  const functions=/^function ([A-Za-z_]\w*)\(([A-Za-z_]\w*)\)\s*\{\s*return\s*\{([^{};]+)\};\s*\}/gm;
  for (const match of source.matchAll(functions)) {
    const [,name,arg,list]=match;
    const rows=list.trim().replace(/,$/,'').split(',').map(v=>/^([A-Za-z_]\w*)\s*:\s*([A-Za-z_]\w*)\.([A-Za-z_]\w*)$/.exec(v.trim()));
    if (rows.length>16 || !rows.length || rows.some(row=>!row || !names.test(row[1]) || row[2]!==arg || !names.test(row[3]))
        || new Set(rows.map(row=>row[1])).size!==rows.length) continue;
    const wrong=rows.filter(row=>row[1]!==row[3]);
    if (wrong.length!==1) continue;
    const [text,field,,old]=wrong[0];
    if (failures && !failures.some(line=>line.includes(name+'(') && line.split(/\W+/).includes(field))) continue;
    const at=match.index+match[0].indexOf(list)+list.indexOf(text)+text.lastIndexOf(old);
    sites.push({path:file,function:name,type:'projection',field,old,at});
  }
  return sites;
}

function projectCandidate(source,scope) {
  const positions=projectionSites(source,scope.path).filter(s=>s.function===scope.function);
  if (positions.length!==1 || JSON.stringify(positions[0])!==JSON.stringify(scope)) throw Error('字段来源与原失败不符');
  return source.slice(0,scope.at)+scope.field+source.slice(scope.at+scope.old.length);
}

function structuralCandidate(source,scope,edit,imports) {
  if (scope.type==='projection' && edit==='forward-input') return projectCandidate(source,scope);
  if (scope.type==='apk-import' && imports.includes(scope.path) && edit==='isolate-cli') {
    const updated=isolateCliSetup(source);
    if (updated) return updated;
  }
  if (scope.type==='branch') {
    const change=branchAlternatives(source,scope).find(c=>JSON.stringify(c)===JSON.stringify(edit));
    if (change) return source.slice(0,change.at)+change.op+source.slice(change.at+change.old.length);
  }
  throw Error('候选超出已核对的源码范围');
}

// Infer repair sites from imports in the original test and names in its failing assertions.
// Limit inference to pure expressions, bounded branches and record projections.
function inferRepairSites(suite, failures, readTracked) {
  const imports = /\brequire\(\s*(?:path\.join\(\s*(?:ROOT|root|repoRoot\(\))\s*,\s*)?['"]((?:\.\.\/){0,2}scripts\/(?:lib\/)?tenonrail-[a-z0-9-]+\.cjs)['"]/g;
  const files = new Set(Array.from(suite.matchAll(imports), match => match[1].replace(/^(?:\.\.\/)+/, '')));
  const sites = [];
  for (const file of files) {
    const source = readTracked(file);
    if (!source) continue;
    sites.push(...projectionSites(source,file,failures));
    for (const hit of source.matchAll(/^function ([a-zA-Z_$][\w$]*)\(/gm)) {
      const scope={path:file,function:hit[1],type:'branch'};
      if (failures.some(line=>line.includes(hit[1]+'(')) && branchAlternatives(source,scope).length) sites.push(scope);
    }
    const functions = /^function ([a-zA-Z_$][\w$]*)\(([a-zA-Z_$][\w$]*(?:,\s*[a-zA-Z_$][\w$]*)*)\) \{\r?\n +return ([^;\r\n]+);\r?\n\}/gm;
    for (const match of source.matchAll(functions)) {
      const [,name,parameters,expression] = match;
      const relevant = failures.filter(line=>inferredFailureAt(line,file,name));
      if (!relevant.length) continue;
      const scope = {path:file,function:name,variables:parameters.split(/,\s*/),contract:relevant.join('\n').slice(0,1600)};
      try { applyLocalExpression(source,scope,expression); }
      catch { continue; }
      sites.push(scope);
    }
  }
  return sites;
}

// 只认独立冻结树还原的同一组失败标签。套件名称相同不能替代原断言。
// clean-smoke 给每条原文加 [suite …]，就绪检查在同一位置加 ship-spec-lock：。
// 只有本次任务在原失败轮之前经同一刀确认的完整替换，才允许用来升级预修改字面锁。
// 从冻结稿重新施工，结果须与产品父子提交逐字相符。不可从当前工作树反推需求。
// 契约表只允许随正式跨域图增删三元组。描述、阈值、其他登记及排序不可由监督交件改写。
function contractDelta(row) {
  const {file,before,next,added,removed}=row;
  const old=JSON.parse(before), fresh=JSON.parse(next);
  const domain=/^regression\/domains\/([a-z0-9][\w-]*)\/contracts\.json$/.exec(file)?.[1];
  if (!domain || old.domain!==domain || old.schema!=='tenonrail-contract-v1'
      || !Array.isArray(old.inbound) || !Array.isArray(fresh.inbound)
      || JSON.stringify({...old,inbound:fresh.inbound})!==JSON.stringify(fresh)
      || ![before,next].every(s=>s===JSON.stringify(JSON.parse(s),null,2)+'\n')) throw Error('契约域或格式有额外改动');
  const key=e=>JSON.stringify([e.writer,e.reader,e.symbol]);
  const a=old.inbound.map(key),b=fresh.inbound.map(key);
  const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  if (!added.length && !removed.length || Math.max(added.length,removed.length)>1
      || new Set(a).size!==a.length || new Set(b).size!==b.length
      || !same(a.filter(k=>!b.includes(k)),removed.map(key)) || !same(b.filter(k=>!a.includes(k)),added.map(key))
      || !same(old.inbound.filter(e=>b.includes(key(e))),fresh.inbound.filter(e=>a.includes(key(e))))
      || fresh.inbound.some(e=>!same(Object.keys(e).sort(),['reader','symbol','writer'])))
    throw Error('契约有越界或重复登记');
  return [...removed,...added];
}

function contractStep(edgesBefore,edgesAfter,edge,add) {
  const keys=edges=>new Set(edges.filter(e=>e.counted && e.crossDomain)
    .map(e=>JSON.stringify([e.writer,e.reader,e.symbol])));
  const left=keys(add?edgesBefore:edgesAfter),right=keys(add?edgesAfter:edgesBefore);
  const key=JSON.stringify([edge.writer,edge.reader,edge.symbol]);
  return left.size>0 && right.size===left.size+1 && !left.has(key) && right.has(key)
    && [...left].every(k=>right.has(k));
}

// 新增第二个调用者时，原先独用的零件必须登记。保留首次升级的失败，不能把它算作绿交件。
function catalogPreparation(order,rows,first,registered,git,root) {
  const part='scripts/lib/tenonrail-domain-book-output.cjs', file='scripts/tenonrail-evolution-machine.cjs';
  const task='verify-contract-registry-'+order.anchor, registration='register-domain-book-'+order.anchor;
  const manual='docs/鲁班锁技术手册-2026-12-09.md',catalog='regression/manifests/arch-parts.json';
  const pair=(id,intent,tool)=>{
    const seq=rows.filter(r=>r.taskId===id && r.project===order.project && r.intentId===intent);
    const [start,end]=seq;
    if (seq.length!==2 || start.kind!=='dry' || end.kind!=='completed' || start.runId!==end.runId
        || end.exitCode!==0 || !seq.every(r=>r.actor==='console' && r.machine===tool && !r.repairOrder
        && !r.repairDispatch && !r.repairPath) || !(order.at<=start.at && start.at<=end.at))
      throw Error('登记前后派发凭据不完整');
    return seq;
  };
  const [a,b]=pair(task,'machine','lib/tenonrail-machine-edit'),[c,d]=pair(registration,'part','tenonrail-part-catalog');
  const metrics=rows.filter(r=>r.kind==='task-readings' && r.runId===b.runId), item=metrics[0],r=item?.readings;
  const stat=git(root,'diff','--numstat',order.before,first);
  if (metrics.length!==1 || item.path!==file || item.machine!=='tenonrail-machine-edit' || item.actor!=='console'
      || !(a.at<=item.at && item.at<=b.at && b.at<=c.at)
      || r?.latestTest!=='red' || r.impactIncomplete || r.remaining!==1 || r.paths!==1 || !(r.directChecks>0)
      || !(r.impactChecks>0) || JSON.stringify(r.recheckSuites)!=='["part-registry"]'
      || !/^[a-f0-9]{7,40}$/.test(r.sha) || !first.startsWith(r.sha) || !(r.changes?.added>0) || r.changes.removed!==0
      || stat!==r.changes.added+'\t0\t'+file || git(root,'show','-s','--format=%P',first)!==order.before
      || git(root,'show',order.before+':'+file).includes('function workContract(')
      || git(root,'show','-s','--format=%P',registered)!==first
      || git(root,'-c','core.quotepath=false','diff','--name-only',first,registered)!==manual+'\n'+catalog)
    throw Error('首次升级未单独定位零件漏登');
  const book=rev=>JSON.parse(git(root,'show',rev+':'+catalog));
  const before=book(first),after=book(registered),p=after.parts.pop();
  if (p?.entry!==part || p.id!=='domain-book-output' || p.machine!=='evolution' || p.kind!=='part'
      || p.call || p.events?.length!==0 || JSON.stringify(p.deps)!==JSON.stringify([part])
      || JSON.stringify({...before,updated:after.updated})!==JSON.stringify(after)
      || before.parts.some(x=>x.entry===part || x.id===p.id)) throw Error('生成器登记越出单件');
  const ledger=require('./lib/tenonrail-machine-ledger.cjs'),source=ledger.readLedger(root);
  for (const rel of [manual,catalog]) {
    const row=source.findLast(q=>q.path===rel);
    if (row?.machine!=='tenonrail-part-registry' || row.hash!==ledger.hashOfFile(root,rel)
        || git(root,'status','--porcelain','--',rel)) throw Error('登记与旧投影缺同源凭据');
  }
  return {taskId:task,project:order.project,runId:b.runId,commit:first,path:file,at:b.at,
    registration:{taskId:registration,project:order.project,runId:d.runId,commit:registered,at:d.at},
    registry:{red:first,green:registered}};
}

function anchorVerifierUpgrade(order,rows,commit,rel) {
  const task='verify-heart-anchor-'+order.anchor;
  return verifierWriter(order,rows,commit,rel,task);
}

function verifierWriter(order,rows,commit,rel,task) {
  const own=rows.filter(r=>r.taskId===task && r.project===order.project && r.intentId==='machine');
  const [start,end]=own;
  if (own.length!==2 || start.kind!=='dry' || end.kind!=='completed' || end.exitCode!==0
      || !own.every(r=>r.runId===end.runId && r.actor==='console' && r.machine==='lib/tenonrail-machine-edit'
        && !r.repairOrder && !r.repairDispatch && !r.repairPath) || !(Date.parse(start.at)>=Date.parse(order.at))) return;
  const reads=rows.filter(r=>r.runId===end.runId && r.kind==='task-readings');
  const m=reads[0], report=m?.readings;
  if (reads.length!==1 || m.machine!=='tenonrail-machine-edit' || m.path!==rel || m.actor!=='console'
      || !(rows.indexOf(start)<rows.indexOf(m) && rows.indexOf(m)<rows.indexOf(end))
      || !(Date.parse(start.at)<=Date.parse(m.at) && Date.parse(m.at)<=Date.parse(end.at))
      || !/^[a-f0-9]{7,40}$/.test(report?.sha || '') || !commit.startsWith(report.sha)
      || report.paths!==1 || !(report.changes?.added>0) || report.changes.removed!==0
      || report.impactIncomplete || report.latestTest!=='clear' || !(report.directChecks>0)) return;
  return {taskId:task,project:order.project,runId:end.runId,commit,path:rel,at:end.at};
}


// 发布锚点只随原产品刀的完整替换移动。支持多个产品件，每件须恰好一次替换。
function anchorCutFiles(st,rows) {
  const p=require('./lib/tenonrail-project-config.cjs').project();
  const cp=require('node:child_process');
  const read=(cwd,...args)=>cp.execFileSync('git',['--no-replace-objects',...args],
    {cwd,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024}).replace(/\r\n/g,'\n');
  const own=rows.filter(r=>r.taskId===st.taskId && r.project===st.project);
  const at=own.findIndex(r=>r.runId===st.consoleRunId && require('./lib/tenonrail-console-bus.cjs').releaseLaunch(r));
  const prior=own.slice(0,Math.max(at,0)), plan=prior.findLast(r=>r.kind==='draft-accepted')?.plan;
  const cut=prior.findLast(r=>r.kind==='completed' && r.intentId==='cut' && r.exitCode===0);
  const checkpoint=require('./tenonrail-continue.cjs').checkpointFor({project:st.project,taskId:st.taskId});
  const receipts=checkpoint.history.filter(r=>r.receipt?.state==='cut-verified' && r.receipt.consoleRunId===cut?.runId);
  const head=st.shipProductHead;
  if (!p.takenOver || p.project!==st.project || !cut || checkpoint.readError || checkpoint.damagedLines.length
      || checkpoint.reportProblems.length || receipts.length!==1 || receipts[0].receipt.commit!==head
      || receipts[0].receipt.draft!==plan || !/^docs\/wip\/_drafts\/[^/\\:\0\r\n]+\.md$/.test(plan || ''))
    throw Error('重钉缺原任务刀测凭据');
  const md=read(ROOT,'show',st.shipReadHead+':'+plan);
  const {steps,problems}=require('./lib/tenonrail-knife-machine.cjs').parseLand(md,[]);
  const git=(...args)=>read(p.projectHome,...args);
  const parent=git('show','-s','--format=%P',head).trim();
  if (!require('./lib/tenonrail-draft-check.cjs').headOpened(md) || problems.length || !steps.length
      || !/^[a-f0-9]{40}$/.test(parent) || git('show','-s','--format=%s',head).trim()!=='落刀产品：'+path.basename(plan,'.md')
      || git('diff','--name-only',parent,head).trim().split('\n').sort().join('\n')!==steps.map(s=>s.file).sort().join('\n'))
    throw Error('原刀档案或改件不完整');
  const files=new Map();
  for (const s of steps) {
    const file=s.file;
    if (s.op!=='replace' || s.count!==1 || !s.oldText?.trim() || !s.newText?.trim()
        || files.has(file) || !/^[\w./-]+$/.test(file) || file!==path.posix.normalize(file)
        || !require('./lib/tenonrail-product-surface.cjs').isDraftProductPath(file)
        || ![parent,head].every(h=>git('ls-tree',h,'--',file).startsWith('100644 blob '))) throw Error('不支持推断原刀');
    const before=git('show',parent+':'+file),after=git('show',head+':'+file),pieces=before.split(s.oldText);
    if (pieces.length!==2 || pieces.join(s.newText)!==after) throw Error('原稿与产品增量不一致');
    files.set(file,{productFile:file,before,after});
  }
  return {files,plan,parent,cutRunId:cut.runId};
}

function movedAnchorCause(red) {
  if (red?.step!=='qa_local' || red.gate!=='suite:heart-anchor-fresh' || red.causes?.length!==1
      || red.causes[0]?.kind!=='assert-fail') return;
  const m=/^\[suite heart-anchor-fresh\] 锚点全部与盘上一致（钉偏 = 红，修法是重钉不是删断言）　([a-z0-9][a-z0-9-]*-heart)\.cjs → ([\w./-]+):([1-9]\d*) 该行没有「[^「」\r\n]+」$/.exec(red.causes[0].text);
  if (m && path.posix.normalize(m[2])===m[2] && require('./lib/tenonrail-product-surface.cjs').isDraftProductPath(m[2]))
    return {name:m[1],rel:'regression/local/'+m[1]+'.cjs',file:m[2],line:Number(m[3])};
}

// 复验器再独立核一次，不能靠产生端自行宣称“只改元数据”。
function onlyMovedNumber(cause,source,candidate,change) {
  if (!cause || !change || cause.file!==change.productFile || source===candidate) return false;
  const before=source.split('\n'), after=candidate.split('\n');
  const changed=before.map((v,i)=>v===after[i] ? -1 : i).filter(i=>i>=0);
  if (before.length!==after.length || changed.length!==1) return false;
  const i=changed[0], line=change.before.split('\n')[cause.line-1];
  if (!line?.trim() || !before[i].startsWith("  pass('"+cause.file+':'+cause.line+' 原文仍在（正锁）')) return false;
  const positions=change.after.split('\n'), target=positions.indexOf(line)+1;
  return target>0 && positions.lastIndexOf(line)===target-1 && target!==cause.line
    && after[i]===before[i].replace(':'+cause.line+' ',':'+target+' ');
}
function releaseCutInput(st) {
  const home=require('./lib/tenonrail-project-config.cjs').project();
  if (!st.taskId || !st.project || home.project!==st.project || !home.takenOver
      || ![st.shipReadHead,st.shipProductHead].every(s=>/^[a-f0-9]{40}$/.test(s))) throw Error('未绑定产品任务');
  const work=require('./tenonrail-continue.cjs').checkpointFor({project:st.project,taskId:st.taskId});
  const book=require('./lib/tenonrail-console-bus.cjs').inspect();
  if (book.readError || book.damagedLines.length || work.readError || work.damagedLines.length || work.reportProblems.length)
    throw Error('原任务刀测记录不完整');
  const rows=book.rows.filter(r=>r.project===st.project && r.taskId===st.taskId);
  const start=rows.findIndex(r=>r.runId===st.consoleRunId && require('./lib/tenonrail-console-bus.cjs').releaseLaunch(r));
  const prior=rows.slice(0,Math.max(0,start));
  const cut=prior.findLast(r=>r.intentId==='cut' && r.kind==='completed' && r.exitCode===0);
  const plan=prior.findLast(r=>r.kind==='draft-accepted')?.plan;
  const receipts=work.history.filter(r=>r.receipt?.state==='cut-verified' && r.receipt.consoleRunId===cut?.runId);
  const head=st.shipProductHead;
  if (!cut || receipts.length!==1 || receipts[0].receipt.draft!==plan || receipts[0].receipt.commit!==head
      || !/^docs\/wip\/_drafts\/[^/\\:\0\r\n]+\.md$/.test(plan || '')) throw Error('没有同任务同提交的原刀');
  return singleCutReplacement(st,home,head,plan,cut);
}

function singleCutReplacement(st,home,head,plan,cut) {
  const git=(cwd,...args)=>require('node:child_process').execFileSync('git',['--no-replace-objects',...args],
    {cwd,encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024}).replace(/\r\n/g,'\n');
  const md=git(ROOT,'show',st.shipReadHead+':'+plan);
  const {steps,problems}=require('./lib/tenonrail-knife-machine.cjs').parseLand(md,[]);
  const step=steps[0], file=step?.file;
  if (!require('./lib/tenonrail-draft-check.cjs').headOpened(md) || problems.length || steps.length!==1
      || step.op!=='replace' || step.count!==1 || !step.oldText?.trim() || !step.newText?.trim()
      || !require('./lib/tenonrail-product-surface.cjs').isDraftProductPath(file)
      || !/^[\w./-]+$/.test(file) || file!==path.posix.normalize(file)) throw Error('原刀不是唯一受理的产品替换');
  const read=(...args)=>git(home.projectHome,...args);
  const parent=read('show','-s','--format=%P',head).trim();
  if (!/^[a-f0-9]{40}$/.test(parent) || read('show','-s','--format=%s',head).trim()!=='落刀产品：'+path.basename(plan,'.md')
      || read('diff','--name-only',parent,head).trim()!==file || ![parent,head].every(h=>
        read('ls-tree',h,'--',file).startsWith('100644 blob '))) throw Error('原刀增量不能唯一对应当前产品');
  const before=read('show',parent+':'+file), after=read('show',head+':'+file);
  const parts=before.split(step.oldText);
  if (parts.length!==2 || parts.join(step.newText)!==after) throw Error('原稿完整替换不能还原产品提交');
  return {productFile:file,before,after,parent,plan,cutRunId:cut.runId};
}

// 刀测之后、派发结束之前，尚无发版失败轮。只认本次中控认领和当前机器提交的刀测结案。
function cutHeartRead(root,rel) {
  const full=path.join(root,rel), stat=fs.lstatSync(full);
  if (!stat.isFile() || stat.nlink!==1 || path.relative(full,fs.realpathSync(full))) throw Error('原文锁路径异常 '+rel);
  return fs.readFileSync(full,'utf8');
}
function cutHeartGit(root,...args) {
  const r=require('./lib/tenonrail-project-git.cjs').gitAt(root,['--no-replace-objects',...args]);
  if (r.status!==0) throw Error('原文锁取证失败 '+args[0]);
  return r.stdout.replace(/\r\n/g,'\n');
}
function cutHeartDigest(bytes) {
  return require('node:crypto').createHash('sha256').update(bytes).digest('hex');
}
function cutHeartOwner(plan,head) {
  const paths=require('./lib/tenonrail-paths.cjs'), home=paths.currentProject();
  const gate=require('./lib/tenonrail-console-gate.cjs'), machine='tenonrail-kickoff-cut';
  const ctx=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}');
  const args=process.argv.slice(2), token=gate.verifyAction(ROOT,machine,args);
  if (!home?.takenOver || !ctx.taskId || ctx.machine!==machine || !token.ok
      || args.find(s=>!s.startsWith('-'))!==plan || !/^docs\/wip\/_drafts\/[^/\\:\0\r\n]+\.md$/.test(plan)
      || fs.realpathSync(process.argv[1])!==fs.realpathSync(path.join(ROOT,'scripts/tenonrail-kickoff-cut.cjs'))
      || fs.realpathSync(paths.projectHome())!==fs.realpathSync(home.projectHome)
      || fs.realpathSync(paths.archonHome())!==fs.realpathSync(ROOT)
      || process.env.TENONRAIL_CLEAN_VERIFY_ROOT || (process.env.TENONRAIL_ROOT && path.relative(process.env.TENONRAIL_ROOT,ROOT))
      || process.env.TENONRAIL_CONSOLE_SHADOW_BOOK || process.env.TENONRAIL_CONTINUE_SHADOW || process.env.TENONRAIL_SHIP_READ_ROOT)
    throw Error('旧锁派生须在本项目本刀内执行');
  const key=cutHeartDigest(JSON.stringify([token.runId,machine,args]));
  const claim=JSON.parse(cutHeartRead(ROOT,'.tenonrail/dispatch-claims/'+key+'.json'));
  const book=require('./lib/tenonrail-console-bus.cjs').inspect();
  const rows=book.rows.filter(r=>r.taskId===ctx.taskId && r.project===home.project);
  const own=rows.filter(r=>r.runId===token.runId);
  const start=own.filter(r=>r.kind==='dry' && r.intentId==='cut' && r.machine===machine);
  const close=JSON.parse(cutHeartRead(ROOT,'docs/wip/_knife-test/'+path.basename(plan,'.md')+'.jsonl').trim().split(/\r?\n/).at(-1));
  if (claim.runId!==token.runId || claim.machine!==machine || book.readError || book.damagedLines.length
      || start.length!==1 || own.some(r=>['completed','failed','unconfirmed','denied','preview'].includes(r.kind))
      || rows.some(r=>r.kind==='skill-cancelled') || rows.findLast(r=>r.kind==='draft-accepted')?.plan!==plan
      || close.pass!==true || close.phase!=='knife-close' || close.plan!==plan || close.head!==head
      || !(Date.parse(start[0].at)<=Date.parse(claim.at) && Date.parse(claim.at)<=Date.parse(close.at) && Date.parse(close.at)<=Date.now()))
    throw Error('缺原单受理、进行中的落刀派发或本次刀测凭据');
  return {home,cut:start[0]};
}
function cutHeartGroup(e,productFile) {
  const group=e.failures, drift='local/heart-drift';
  if (!Array.isArray(group) || !group.length || new Set(group).size!==group.length
      || !Array.isArray(e.suites) || !Array.isArray(e.hearts) || !Array.isArray(e.declared)
      || !e.suites.includes(drift) || group.some(name=>!e.suites.includes(name)
        || !Array.isArray(e.causes?.[name]) || !e.causes[name].length)) throw Error('原刀未取得完整点名失败');
  const locks=group.filter(n=>n!==drift);
  if (!locks.length || locks.some(n=>!/^local\/[a-z0-9][a-z0-9-]*-heart$/.test(n)
      || !e.hearts.includes(n) || e.declared.includes(n))) throw Error('仅限旧生成锁，排除本稿、混红和孤立总检');
  if (group.includes(drift)) {
    const lines=e.causes[drift], parts=lines[0].split('　');
    if (lines.length!==1 || parts.length!==2 || !parts[0].startsWith('[FAIL] ② 正向锁点名的字面都还在现网')
        || parts[1].split(' | ').some(s=>!locks.some(n=>s.startsWith(n.slice(6)+'.cjs → '+productFile+' 缺「'))))
      throw Error('漂移总检存在无关失败');
  }
  return locks;
}
// 在冻结副本实跑登记入口。要求唯一完整的运行回执，撤回时匹配原断言及条数，不接受仅退出码。
function checkCutLocks(mat,e,names,green) {
  const {chunkProof,firstFailureLines}=require('./tenonrail-ci-clean-smoke.cjs');
  const id=require('node:crypto').randomBytes(16).toString('hex');
  const env={...require('./lib/tenonrail-project-git.cjs').gitTargetEnv(),TENONRAIL_ROOT:mat.wt,TENONRAIL_MAIN_ROOT:ROOT,
    TENONRAIL_SHIP_READ_ROOT:mat.wt,TENONRAIL_SHIP_READ_HEAD:mat.sha,TENONRAIL_SHIP_SNAPSHOT_ISO:'1',TENONRAIL_SHIP_READ_PRODUCT_HEAD:mat.productSha,
    TENONRAIL_SHIP_READ_GENERATED_SHA:mat.generatedSha||'',TENONRAIL_PROJECT_HOME:mat.wt,TENONRAIL_CLEAN_CHUNK_RECEIPT:id,TENONRAIL_QUIET:'1'};
  for (const k of Object.keys(env)) if (/^TENONRAIL_(?:CONSOLE_|DISPATCH_|EDIT_REQUEST|CLEAN_AUTH|MACHINE_ROUTE)/.test(k)) delete env[k];
  const result=require('node:child_process').spawnSync(process.execPath,['regression/run.cjs','local','--only='+names.join(',')],
    {cwd:mat.wt,env,encoding:'utf8',timeout:120000,windowsHide:true,maxBuffer:8*1024*1024});
  const out=result.stdout||'', proof=chunkProof(out,id,names,result.status);
  if (result.error || !proof || (out.match(/^TENONRAIL_REGRESSION_RESULT=/gm)||[]).length!==1
      || names.some(n=>proof.failures.includes(n)!==(!green && e.failures.includes(n)))) throw Error('旧锁隔离复验结果不符');
  const causes=firstFailureLines(out,names), lines=out.split(/\r?\n/);
  const assertions={}, counts=Array.from(out.matchAll(/^\[regression\] suite asserts=(\d+): (.+)$/gm));
  for (const n of names) {
    const expected=green?[]:e.causes[n]||[], rows=counts.filter(c=>c[2]===n);
    const added=green && n!=='local/heart-drift'?e.causes[n].length:0;
    if (!lines.includes('[regression] suite '+(expected.length?'FAIL':'OK')+': '+n)
        || rows.length!==1 || Number(rows[0][1])!==e.assertions[n]+added
        || JSON.stringify(causes.get(n))!==JSON.stringify(expected)) throw Error('旧锁原例或条数不符 '+n);
    assertions[n]=Number(rows[0][1]);
  }
  if (lines.filter(s=>/^\s*\[FAIL\]/.test(s)).length!==[...causes.values()].flat().length
      || (green && !lines.includes('[regression] all passed'))) throw Error('旧锁隔离回执不完整');
  return assertions;
}

function deriveCutLocks(e,original,locks) {
  const snapshot=require('./lib/tenonrail-ship-read-snapshot.cjs');
  const frozen=JSON.parse(cutHeartRead(ROOT,'regression/local/old-suite-freeze.json')).files;
  const keep=require('./lib/tenonrail-plan-suite-keep.cjs').OLD;
  const mat=snapshot.materialize({root:ROOT,sha:e.machineSha,productSha:e.productSha,purpose:'verification',
    runId:'cut-hearts-'+require('node:crypto').randomUUID()});
  if (!mat?.wt || mat.reused || !path.relative(ROOT,fs.realpathSync(mat.wt))
      || !path.relative(require('./lib/tenonrail-paths.cjs').projectHome(),fs.realpathSync(mat.wt)))
    throw Error('旧锁复验未取得独立隔离树');
  try {
    if (!mat.ok || mat.sha!==e.machineSha || mat.productSha!==e.productSha
        || cutHeartRead(mat.wt,original.productFile).replace(/\r\n/g,'\n')!==original.after)
      throw Error('旧锁复验未取得本刀冻结双树');
    const names=[...locks,'local/heart-drift'];
    checkCutLocks(mat,e,names,false);
    const rows=locks.map(name=>{
      const suite=name.slice(6), rel='regression/'+name+'.cjs';
      const source=cutHeartRead(ROOT,rel);
      if (Object.hasOwn(frozen,rel) || keep.includes(suite) || source.includes('// 源稿：'+original.plan)
          || !cutHeartGit(ROOT,'ls-tree',mat.sha,'--',rel).startsWith('100644 blob ')
          || cutHeartGit(ROOT,'show',mat.sha+':'+rel)!==source.replace(/\r\n/g,'\n')
          || cutHeartRead(mat.wt,rel).replace(/\r\n/g,'\n')!==source.replace(/\r\n/g,'\n')) throw Error('原文锁已变化或受保护 '+rel);
      const content=require('./lib/tenonrail-draft-fill-heart.cjs').deriveReleaseHeart({...original,source,suite,failures:e.causes[name]});
      if (!content || content===source) throw Error('旧锁缺唯一可派生原文 '+rel);
      return {name,source,item:{path:rel,content,expectSource:cutHeartDigest(source)}};
    });
    const write=(item,text)=>fs.writeFileSync(path.join(mat.wt,item.path),text,'utf8');
    for (const row of rows) write(row.item,row.item.content);
    const afterAssertions=checkCutLocks(mat,e,names,true);
    for (const {name,source,item} of rows) {
      write(item,source);
      checkCutLocks(mat,e,[name],false);
      write(item,item.content);
    }
    return {items:rows.map(row=>row.item),afterAssertions};
  } finally { snapshot.teardown({root:ROOT,wt:mat.wt}); }
}

function repairCutHearts({plan,commit,checked,knifeTestVerified}={}) {
  const e=checked?.evidence;
  if (knifeTestVerified!==true || checked?.id!=='cut-evidence' || checked.ok!==false || e?.verified!==false
      || !/^[a-f0-9]{40}$/.test(e.machineSha) || !/^[a-f0-9]{40}$/.test(commit)
      || !require('./lib/tenonrail-kickoff-cut.cjs').validateCutEvidence({...e,verified:true,failures:undefined,causes:undefined},commit))
    throw Error('旧锁缺本刀结案和提前点名证据');
  const {home,cut}=cutHeartOwner(plan,e.machineSha);
  const original=singleCutReplacement({shipReadHead:e.machineSha},home,commit,plan,cut);
  if (e.sync.files.length!==1 || e.sync.files[0]!==original.productFile) throw Error('原文锁超出本刀');
  const locks=cutHeartGroup(e,original.productFile);
  const inputs=[plan,'regression/local/*-heart.cjs','regression/local/heart-drift.cjs','regression/local/old-suite-freeze.json',
    'regression/run.cjs','regression/lib','scripts/lib/tenonrail-draft-fill-heart.cjs','scripts/tenonrail-evolution-machine.cjs',
    'scripts/lib/tenonrail-plan-suite-keep.cjs','scripts/lib/tenonrail-machine-edit.cjs','scripts/lib/tenonrail-kickoff-cut.cjs'];
  const pinned=sha=>{
    const clean=(cwd,files)=>!cutHeartGit(cwd,'status','--porcelain','--no-renames','--untracked-files=all','--',...files);
    if (cutHeartGit(ROOT,'rev-parse','HEAD').trim()!==sha || cutHeartGit(home.projectHome,'rev-parse','HEAD').trim()!==commit
        || !clean(ROOT,inputs) || !clean(home.projectHome,[original.productFile])) throw Error('旧锁取证期间双仓或受检文件已变');
  };
  pinned(e.machineSha);
  const {items,afterAssertions}=deriveCutLocks(e,original,locks);
  const current=cutHeartOwner(plan,e.machineSha);
  if (current.cut.runId!==cut.runId || current.home.project!==home.project || current.home.projectHome!==home.projectHome
      || items.some(item=>cutHeartDigest(cutHeartRead(ROOT,item.path))!==item.expectSource)) throw Error('原刀身份或旧锁前像已变');
  pinned(e.machineSha);
  const result=require('./lib/tenonrail-machine-edit.cjs').machineEditBatch({items,why:'进化机本刀原文锁 '+cut.runId});
  if (!result.ok || !result.changed || !/^[a-f0-9]{7,40}$/.test(result.sha||'')) throw Error('旧锁写者未取得入库凭据 '+(result.why||''));
  const sha=cutHeartGit(ROOT,'rev-parse','HEAD').trim(), files=items.map(item=>item.path).sort();
  const actual=cutHeartGit(ROOT,'diff-tree','--no-commit-id','--name-only','--no-renames','-r','-z',sha).split('\0').filter(Boolean).sort();
  if (!sha.startsWith(result.sha) || cutHeartGit(ROOT,'show','-s','--format=%P',sha).trim()!==e.machineSha
      || JSON.stringify(actual)!==JSON.stringify(files) || items.some(item=>
        cutHeartGit(ROOT,'show',sha+':'+item.path)!==item.content.replace(/\r\n/g,'\n')
        || cutHeartRead(ROOT,item.path)!==item.content)) throw Error('旧锁提交内容与组合候选不一致');
  pinned(sha);
  return {ok:true,sha,files,afterAssertions,productSha:commit,before:e.machineSha,receiptId:e.receiptId,cutRunId:cut.runId,
    evidence:cutHeartDigest(JSON.stringify(e.causes)),checks:[...locks,'local/heart-drift']};
}

// 一次失败可含重复标签。允许断言顺序变化，不允许去重、缺项或串组。
function sameFailureLabels(expected,actual) {
  return Array.isArray(expected) && Array.isArray(actual) && expected.length===actual.length
    && [...expected,...actual].every(s=>typeof s==='string' && /^\[FAIL\]\s+\S/.test(s) && !/[\r\n]/.test(s))
    && JSON.stringify([...expected].sort())===JSON.stringify([...actual].sort());
}

function completeSuiteResult(row,ok) {
  return row?.ok===ok && row.status===(ok?'passed':'failed')
    && Number.isSafeInteger(row.asserts) && row.asserts>0 && Number.isSafeInteger(row.passed) && row.passed>=0
    && Array.isArray(row.failures) && (row.failures.length===0)===ok && row.passed+row.failures.length===row.asserts;
}

function suiteReplayCheck(red,name,before,after,origin,upgrade) {
  if (upgrade && !require('./tenonrail-evolution-rhythm.cjs').verifiedTransition(name,upgrade)) return false;
  if (!name || !completeSuiteResult(before,false) || !completeSuiteResult(after,true)
      || ![name,'local/'+name].includes(before.name) || before.name!==after.name
      || (upgrade ? !origin || before.asserts>after.asserts || upgrade.asserts!==after.asserts : before.asserts!==after.asserts)
      || !matchesReleaseAssertions(red,name,before.failures)) return false;
  return origin===undefined || completeSuiteResult(origin,false) && origin.name===before.name
    && origin.asserts===before.asserts && sameFailureLabels(origin.failures,before.failures);
}

// 取原轮首跑和点名诊断。复验不能拿另一把的同名断言、成功复跑或不完整回执填空。
// 归档的覆盖读数必须可以由原始报告重新计算。首跑和点名复跑分别有唯一的执行号。
function archivedFirstFailure(row,order,name) {
  return require('./lib/tenonrail-suite-evidence.cjs').read(row,order,name);
}

function validateReplayCoverage(q,report,order,qa) {
  if (!q) throw Error('本轮 qa_local 缺原始分组覆盖凭据');
  const derived=require('./lib/tenonrail-task-readings.cjs').releaseCoverage(
    report,q.receiptId,order.snapshot,order.productHead,
    {project:order.project,taskId:order.taskId,consoleRunId:order.runId,runId:order.roundId});
  if (!derived || !require('node:util').isDeepStrictEqual(JSON.parse(JSON.stringify(derived)),q)
      || !q.complete || q.uncovered!==0 || q.missingProofs!==0
      || q.failed!==qa.length || q.diagnostics!==qa.length
      || !Array.isArray(report.suiteResults) || new Set(qa.map(c=>c.name)).size!==qa.length)
    throw Error('本轮套件覆盖或首跑报告无法核对');
  const receipts=report.suiteResults.concat(report.diagnose).map(row=>row.id);
  if (new Set(receipts).size!==receipts.length || receipts.some(id=>!id || typeof id!=='string'))
    throw Error('首跑和点名诊断回执重复或缺号');
  const origins=qa.map(c=>{
    if (!report.fail.includes(c.name)) throw Error('原轮未登记失败套件 '+c.name);
    return originalSuiteResult(report,c.name);
  });
  qa.forEach((c,i)=>{c.origin=origins[i];});
  return true;
}

function originalSuiteResult(report,name) {
  const owns=r=>r?.name===name || r?.name==='local/'+name;
  const attempts=report.suiteResults.flatMap(group=>group.suites.filter(owns).map(result=>({id:group.id,result})));
  const diagnostics=report.diagnose.filter(owns);
  const a=attempts[0], d=diagnostics[0], row=a?.result;
  if (attempts.length!==1 || diagnostics.length!==1 || !a.id || !d.id || d.id===a.id || d.exit!==1
      || !completeSuiteResult(row,false) || ![d.initialResult,d.result].every(s=>completeSuiteResult(s,false)
        && s.name===row.name && s.asserts===row.asserts && sameFailureLabels(s.failures,row.failures))
      || !sameFailureLabels(d.initialFails,row.failures) || !sameFailureLabels(d.fails,row.failures))
    throw Error('首跑和点名诊断不唯一、证据缺失或结果不一致 '+name);
  return row;
}

function matchesReleaseAssertions(red,name,failures) {
  const qa=red?.step==='qa_local' && red.gate==='suite:'+name;
  const spec=red?.step==='ship_ready' && red.gate==='(step)' && name==='ship-spec-lock';
  if ((!qa && !spec) || !Array.isArray(red.causes) || !red.causes.length
      || !Array.isArray(failures) || !failures.length) return false;
  const prefix=qa?'[suite '+name+'] ':'ship-spec-lock：';
  const expected=[];
  for (const cause of red.causes) {
    if (cause?.kind!=='assert-fail' || typeof cause.text!=='string' || !cause.text.startsWith(prefix)) return false;
    const label=cause.text.slice(prefix.length);
    if (!label || /[\r\n]/.test(label)) return false;
    expected.push('[FAIL] '+label);
  }
  return sameFailureLabels(expected,failures);
}

// 进化机按本轮套件声明的产出方重建派生件。修前和候选修后均在同一机器、产品快照中验。
// 监督按单交的是已在册机器源码，不能用同一张单改掉检验自己、授予权限或控制外发的零件。
function releaseRepairPath(rel) {
  return typeof rel==='string' && /^scripts\/(?:[a-z0-9-]+\/)*[a-z][\w-]*\.cjs$/.test(rel)
    && !/(?:^|\/)(?:deploy-orchestrator|tenonrail-(?:console(?:-.*)?|machine-edit|single-writer|deploy-state|release-auto|evolution-(?:machine|rhythm)|ship-read-snapshot|host-notify|project-config|paths))\.cjs$/.test(rel);
}

// 工作区归属依赖未入库文件和本次写账。冻结树干净不能替原工作区消除失败。
function originImpact(root,product,names) {
  if (!names.includes('tenonrail-no-handwrite')) return [];
  const local=require('../regression/local/tenonrail-no-handwrite.cjs').inspect(root,{},product);
  if (!local?.ok) throw Error('tenonrail-no-handwrite 原工作区仍红 '+(local?.why || '缺写入凭据'));
  return ['tenonrail-no-handwrite'];
}

// 交件复验未绿只能转为同单待复验。没有口头豁免。正式交接仍须在最终冻结树上跑完每把原红。
function repairImpact(readings,rel) {
  if (!readings || readings.impactIncomplete || !(readings.directChecks>0) || !releaseRepairPath(rel)) return null;
  if (readings.latestTest==='clear') return [];
  const names=readings.recheckSuites;
  if (readings.latestTest!=='red' || !Array.isArray(names) || !names.length
      || readings.remaining!==names.length || !(readings.impactChecks>=names.length)
      || new Set(names).size!==names.length || names.some(n=>typeof n!=='string' || !/^[a-z0-9][\w.-]*$/.test(n))) return null;
  const labels=require('../regression/lib/suite-labels.cjs').loadSuiteLabels(ROOT);
  const allowed=new Set(require('./lib/tenonrail-machine-scope.cjs').directReadSuites([rel],labels));
  allowed.add('tenonrail-no-handwrite');
  return names.every(n=>allowed.has(n)) ? names : null;
}

// 一次诊断通过不能抵掉首跑失败。仅接受覆盖完整、同一套件、唯一断言、首行截断的原报告。
function interruptedOtaAssertion(red,report) {
  const name='release-single-source', d=report?.diagnose?.[0];
  const labels=['D2 实际发布入口先归档和恢复开屏，验证并预写身份后才上传 OSS',
    '同轮业务内容一致时保留构建修订号，索引重打包不会造热更','真实内容差异走新的 OTA 修订号','真实文件移除走新的 OTA 修订号'];
  if (red.step!=='qa_local' || red.gate!=='regression-local' || !Array.isArray(red.causes)
      || red.causes.length!==3 || red.causes[0].kind!=='clean-diagnose'
      || !/^\[clean-smoke\] chunk \d+\/\d+ FAIL \d+s release-single-source$/.test(red.causes[0].text)
      || red.causes[1].kind!=='clean-fail-count' || red.causes[1].text!=='1' || red.causes[2].kind!=='clean-verdict'
      || report?.fail?.length!==1 || report.fail[0]!==name || report.diagnose?.length!==1
      || d?.name!==name || d.exit!==0 || !Array.isArray(d.fails) || d.fails.length || d.initialFails?.length!==1) return;
  const index=labels.findIndex(l=>d.initialFails[0]==='[FAIL] '+l+' ·');
  return index<0?undefined:{name,labels,scenario:['new','metadata-only','changed','removed'][index],line:d.initialFails[0]};
}

// 旧版没有输出断言。只在冻结树子进程中替换单次样式读取，双向分离卡片与整页，不改产品。
function probeNightSurface(file,source){
  const fs=require('node:fs'),path=require('node:path');
  const read=fs.readFileSync, load=require('node:module').createRequire(file),suiteRoot=path.resolve(path.dirname(file),'../..');
  const input='content/css/tenonrail-chazuo-social.css';
  const base=path.join(load('../lib/product-root.cjs').baseFor(suiteRoot,input),input);
  const css=read(base,'utf8');
  function trial(txt){
    let hits=0;
    fs.readFileSync=function(file,...args){
      if(typeof file==='string' && path.resolve(file)===path.resolve(base)){
        hits++;
        return args[0]==='utf8'?txt:Buffer.from(txt);
      }
      return read.call(this,file,...args);
    };
    try{
      const answer=source.run();
      if(hits!==1 || !Array.isArray(answer.fails) || answer.ok!==(answer.fails.length===0)) throw Error('未命中原页面');
      return {fails:answer.fails,asserts:answer.lines?.length || 0};
    } finally { fs.readFileSync=read; }
  }
  const bad='[data-theme="dark"] body.show-personal-home #personal-home-container.personal-home-page {background: #000;}';
  const dark=css.replace(/(\[data-theme="dark"\] body\.show-personal-home #personal-home-container\.personal-home-page\s*\{\s*background:\s*)#1a1a1a\b/,'$1#000');
  const card=css.replace(/(\[data-theme="dark"\] #panel-home \.home-foryou-row\s*\{\s*background:\s*)#000\b/,'$1#222');
  if (css===dark || css===card) throw Error('夜间反例未命中');
  return {actual:trial(css),withoutCardBlack:trial(card),override:trial(card+'\n'+bad),blackHome:trial(dark)};
}

// 旧轮未提取写入异常。只认原派发的独占作业日志，按顺序核对全组成功、目标和退出码。
function cleanWriteEvidence(text,project,command,file) {
  const lines=text.split(/\r?\n/);
  const start='['+project+'] > node '+command+' --tree=. --only-rail=ship  [快照树]';
  const fail="[clean-smoke] EPERM: operation not permitted, open '"+file+"'";
  const end='['+project+'] gate FAIL: regression-local — node exited with code 2';
  const i=lines.indexOf(start), j=lines.indexOf(fail);
  if (i<0 || j<=i || lines[j+1]!==end || lines.lastIndexOf(start)!==i || lines.lastIndexOf(fail)!==j
      || lines.filter(l=>l.includes('gate FAIL:')).length!==1) return;
  const scope=lines.slice(i+1,j);
  const plan=scope.filter(l=>l.startsWith('[clean-smoke] 套件机执行'));
  const count=Number(/套件机执行：(\d+) 把/.exec(plan[0])?.[1]);
  const chunks=scope.filter(l=>l.startsWith('[clean-smoke] chunk '));
  if (plan.length!==1 || !count || !chunks.length || chunks.length%2 || scope.some(l=>/\[FAIL\]|suite FAIL/.test(l))) return;
  let ran=0;
  for(let n=0;n<chunks.length;n+=2) {
    const prefix='[clean-smoke] chunk '+(n/2+1)+'/'+(chunks.length/2);
    const size=Number(/^ start \((\d+) suites\)$/.exec(chunks[n].slice(prefix.length))?.[1]);
    if (!size || !chunks[n].startsWith(prefix) || !chunks[n+1].startsWith(prefix)
        || !/^ OK \d+s$/.test(chunks[n+1].slice(prefix.length))) return;
    ran+=size;
  }
  if (ran===count) return {ran,chunks:chunks.length/2};
}

// 在冻结树内取原续发和写报告代码。隔离宿主只接收环境，子进程只写临时主仓，绝不签发令牌或发版。
async function isolatedCleanReceipt() {
  const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),cp=require('node:child_process');
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'clean receipt '));
  try {
    const guard=path.join(root,'scripts/lib/tenonrail-ro-guard.cjs');
    fs.mkdirSync(path.dirname(guard),{recursive:true});
    fs.copyFileSync('scripts/lib/tenonrail-ro-guard.cjs',guard);
    const src=fs.readFileSync('scripts/tenonrail-console.cjs','utf8');
    const start=src.indexOf('function prepareResumeGuard('), resume=src.indexOf('async function resumeDelivery(');
    const stop=src.indexOf('async function notifyReleaseOwner(',resume);
    if (resume<0 || stop<resume) throw Error('缺正式续发入口');
    const deliver=vm.runInNewContext(src.slice(start<0?resume:start,stop)+'\nresumeDelivery',{
      path,__dirname:path.dirname(path.dirname(guard)),ROOT:root,require:()=>({issueEnv:()=>({}),actionEnv:()=>({})}),
      pendingRepair:()=>null,writerClaim:()=>true,readRows:()=>[],launchHostRelease:(id,args,env)=>env
    });
    const from=async env=>deliver({taskId:'isolated'},'isolated',env);
    const bare={NODE_OPTIONS:'--no-warnings'}, once=await from(bare), twice=await from(once);
    const armed=once.TENONRAIL_RO_GUARD_PRELOAD==='1' && twice.NODE_OPTIONS===once.NODE_OPTIONS
      && once.NODE_OPTIONS==='--require="'+guard.replace(/\\/g,'/')+'" --no-warnings';
    function produce() {
      const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
      const file=path.resolve('scripts/tenonrail-ci-clean-smoke.cjs'), root=process.argv[1];
      const local=require('node:module').createRequire(file), src=fs.readFileSync(file,'utf8');
      local('./lib/tenonrail-ro-guard.cjs').install(module,file);
      const dir=path.join(root,'regression/manifests'), head='a'.repeat(40);
      fs.mkdirSync(dir,{recursive:true});
      const names=['.snapshot',''].flatMap(b=>['','.ship','.hygiene'].map(s=>'ci-clean-smoke'+b+s+'.json'));
      for (const name of names) {
        const f=path.join(dir,name);
        if (fs.existsSync(f)) fs.chmodSync(f,0o600);
        fs.writeFileSync(f,'{}');fs.chmodSync(f,0o444);
      }
      const report={head,tree:'snapshot',at:'isolated',ranList:['local/ci-clean-smoke'],fail:[]};
      const a=src.indexOf('function writeCleanReceipt('),b=src.indexOf('\n}',src.indexOf('function writeRailViews('));
      const c=src.indexOf('writeCleanReceipt(ACCOUNT_ROOT, path.join(ACCOUNT_ROOT, REPORT_REL), report)');
      const d=src.indexOf('cleanupWorktree(made);',c);
      assert(a>0 && a<b && b<c && c<d);
      const context={fs,path,ROOT:process.cwd(),ACCOUNT_ROOT:root,REPORT_REL:'regression/manifests/'+names[0],
        SNAPSHOT_TREE:process.cwd(),require:local,run:()=>({stdout:head}),report,incompleteChunks:[]};
      try {
        vm.runInNewContext(src.slice(a,b+2)+'\n'+src.slice(c,d),context);
      } catch(e) {
        if (e.code!=='EPERM' || e.syscall!=='open' || e.path!==path.join(dir,names[0])) throw e;
        assert(names.every(n=>fs.readFileSync(path.join(dir,n),'utf8')==='{}'));
        console.log(JSON.stringify({code:e.code,name:names[0],written:0}));return;
      }
      const checked=names.every((n,i)=>{
        const f=path.join(dir,n),v=JSON.parse(fs.readFileSync(f,'utf8'));
        return !(fs.statSync(f).mode&0o222) && v.head===head && !v.fail.length
          && (i<3 || v.derivedFrom==='snapshot@'+head.slice(0,9));
      });
      assert(checked);
      const ledger=local('./lib/tenonrail-machine-ledger.cjs'), replace=ledger.replaceTrackedText;
      let hit=false;
      ledger.replaceTrackedText=(file,...args)=>{
        if (file===path.join(dir,names[5])) { hit=true; throw Error('interrupted-view'); }
        return replace(file,...args);
      };
      assert.throws(()=>vm.runInNewContext(src.slice(c,d),{...context}),/interrupted-view/);
      assert(hit);
      assert.throws(()=>context.writeCleanReceipt(root,path.join(dir,'other.json'),{}));
      console.log(JSON.stringify({written:names.length,locked:checked,interrupted:hit}));
    }
    const test=env=>{
      const clean={...process.env};
      delete clean.NODE_OPTIONS;delete clean.TENONRAIL_RO_GUARD_PRELOAD;
      const r=cp.spawnSync(process.execPath,['-e','('+produce.toString()+')()',root],
        {windowsHide:true,env:{...clean,...env},encoding:'utf8',timeout:30000});
      if (r.error || r.status!==0) throw Error('隔离写报告未完成 '+String(r.stderr).slice(0,500));
      return JSON.parse(r.stdout.trim().split(/\r?\n/).at(-1));
    };
    return {armed,delivery:test(once),standalone:test(bare)};
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}

// 独立子进程中注入受控的启动失败，只验证隔离性与诊断完整性，不推断首跑宿主的具体故障。
async function isolatedOtaProbe(scenario) {
  const fs=require('node:fs'), cp=require('node:child_process'), path=require('node:path');
  const parser=require('./scripts/tenonrail-ci-clean-smoke.cjs').firstFailureLines;
  const suite=require('./regression/local/release-single-source.cjs');
  const driver='publish-mobile-native-ota.cjs', start=cp.spawnSync, read=fs.readFileSync;
  const control=await suite.run();
  const failures=r=>r.lines.filter(l=>l.startsWith('[FAIL]'));
  if (!control.ok || failures(control).length) throw Error('独立入口未通过');
  let launches=0;
  cp.spawnSync=function(exe,args,...rest) {
    if (exe===process.execPath && args?.[0]==='-e' && path.basename(args[2]||'')===driver && args.at(-1)===scenario) {
      launches++;
      return {status:1,stderr:'\nfixture: child unavailable'};
    }
    return start.call(this,exe,args,...rest);
  };
  const blocked=await suite.run();
  cp.spawnSync=start;
  const title='[regression] suite: '+suite.name, end='[regression] suite FAIL: '+suite.name;
  const first=lines=>parser([title,...lines.map(s=>'  '+s),end].join('\n'),[suite.name]).get(suite.name);
  const marker=first(['[FAIL] sample · \nfixture: child unavailable']);
  if (launches) return {control:control.lines,launches,ok:blocked.ok,first:first(blocked.lines),marker};
  // 对照组破坏驱动而非测试，确保索引重打包、内容差异和删除三个反例仍分别拒绝。
  fs.readFileSync=function(file,...args) {
    const data=read.call(this,file,...args);
    if (typeof file!=='string' || path.basename(file)!==driver) return data;
    const source=String(data), condition='samePageFiles(built.files, manifest.files)';
    if (source.split(condition).length!==2) throw Error('发布入口形态已变');
    const changed=source.replace(condition,'!'+condition);
    return Buffer.isBuffer(data)?Buffer.from(changed):changed;
  };
  let mutation;
  try { mutation=await suite.run(); } finally { fs.readFileSync=read; }
  const rejected=failures(mutation);
  if (mutation.ok || rejected.length!==3) throw Error('变异未命中原三项断言');
  return {control:control.lines,launches,ok:blocked.ok,first:first(blocked.lines),marker,
    rejected:rejected.map(s=>s.split(' ·')[0])};
}

function repairGeneratedRelease(st, opts = {}) {
  const fixture=opts.root && fs.realpathSync(opts.root)!==fs.realpathSync(ROOT);
  if (!fixture && (!st?.consoleRunId || authorizedRelease()!==st.consoleRunId)) {
    return {ready:false,actions:[],why:'[BLOCKED] 发版修复执行需要原中控派发凭据'};
  }
  const rhythm = require('./tenonrail-evolution-rhythm.cjs');
  const signed = rhythm.dispatchFailedRound(st, opts);
  if (!signed.received || signed.ready || st.phase === 'admission'
      || st.reds.some(r=>r.ownerStop || ['promote-stable','store-submit','change-dns','delete-user-data'].includes(r.gate))) return signed;
  const root = opts.root || ROOT;
  const cp = require('node:child_process');
  const crypto = require('node:crypto');
  const git = (cwd,...args) => cp.execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
  const canonical = data=>Buffer.from(data.toString('utf8').replace(/\r\n/g,'\n'),'utf8');
  const defer=why=>({...signed,why:signed.why+'；'+why});
  const hash = data => crypto.createHash('sha256').update(data).digest('hex');
  const dir = path.join(opts.dir || path.join(root,'.tenonrail','release-repairs'),st.runId);
  const product = opts.product || require('./lib/tenonrail-paths.cjs').projectHome();
  const members = [...new Map(st.reds.map(red=>[hash(JSON.stringify(red)),red])).entries()];
  let mat;
  try {
    if (!product) return signed;
    const productTip=git(product,'rev-parse','HEAD');
    let child;
    if (productTip!==st.shipProductHead) {
      if (fixture) return signed;
      const log=require('./lib/tenonrail-console-bus.cjs').inspect();
      const order=log.rows.find(r=>r.kind==='release-repair-assigned' && r.runId===st.consoleRunId && r.roundId===st.runId);
      child=order && rhythm.productRepairFor(order,git(root,'rev-parse','HEAD'));
      if (!child || child.productHead!==productTip || child.fromProductHead!==st.shipProductHead) return signed;
    }
    if (!fixture) {
      const registration=require('./lib/tenonrail-project-config.cjs').project();
      const bus=require('./lib/tenonrail-console-bus.cjs').inspect();
      const matching=bus.rows.filter(row=>row.runId===st.consoleRunId && row.intentId==='release' && row.kind==='running');
      if (!st.taskId || bus.readError || bus.damagedLines.length || !matching.length ||
          !matching.every(row=>row.project===registration.project && row.taskId && (!st.taskId || row.taskId===st.taskId)) ||
          fs.realpathSync(product)!==fs.realpathSync(registration.projectHome)) return signed;
    }
    const available = [];
    const inferred = [];
    const pending = [];
    const apkReplays = [];
    const shellReplays = [];
    for (const [key,red] of members) {
      if (frozenVersionFailure(red)) {
        shellReplays.push({key,red});
        continue;
      }
      const apk = apkInputFailure(red);
      if (apk) {
        apkReplays.push({key,red,stage:apk});
        continue;
      }
      if (red.step!=='qa_local' || !/^suite:[a-z0-9][a-z0-9-]*$/.test(red.gate)) {
        pending.push(red.step+' / '+red.gate);
        continue;
      }
      const name=red.gate.slice(6);
      const rel='regression/local/'+name+'.cjs';
      const file=path.join(root,rel);
      if (!fs.existsSync(file) || git(root,'status','--porcelain','--',rel)
          || !git(root,'ls-files','--',rel)) {pending.push(name);continue;}
      const producer=require('./tenonrail-domain-deps.cjs');
      const domain=Object.keys(producer.CONFIGS).find(key=>name==='domain-deps-'+key);
      let declared;
      try { declared=require(file); }
      catch (error) { pending.push(name+' / 套件装载失败 '+String(error.code || error.name)); continue; }
      if (!declared) {pending.push(name+' / 缺套件声明');continue;}
      if (domain && declared.generatedDomain===domain) {
        available.push({key,red,name,domain,rel:'regression/domains/'+domain+'/deps.json'});
      } else {
        const scope=declared.localRepairScope;
        if (!scope) {
          inferred.push({key,red,name,rel});
          continue;
        }
        if (!MACHINE_REPAIR_PATH.test(scope.path) || !scope.contract || !git(root,'ls-files','--',scope.path)) {
          pending.push(name);
          continue;
        }
        available.push({key,red,name,scope,rel:scope.path});
      }
    }
    const groups=new Map();
    for (const descriptor of available) {
      const group=groups.get(descriptor.rel) || [];
      group.push(descriptor);
      groups.set(descriptor.rel,group);
    }
    const proofs=new Map();
    const read = file => JSON.parse(fs.readFileSync(file,'utf8'));
    const write = (file,value) => {
      const tmp=file+'.'+crypto.randomUUID()+'.tmp';
      try {
        fs.writeFileSync(tmp,JSON.stringify(value),{flag:'wx',flush:true});
        try { fs.linkSync(tmp,file); }
        catch (e) { if(e.code!=='EEXIST' || JSON.stringify(read(file))!==JSON.stringify(value)) throw e; }
      } finally { fs.rmSync(tmp,{force:true}); }
    };
    const anchor=read(path.join(dir,'origin.json'));
    const snapshot = opts.snapshot || require('./lib/tenonrail-ship-read-snapshot.cjs');
    const isPinned = head => git(root,'rev-parse','HEAD')===head && git(product,'rev-parse','HEAD')===productTip;
    const verificationEnv={...process.env};
    for(const key of Object.keys(verificationEnv)) {
      if (/^TENONRAIL_(?:CONSOLE_(?:TOKEN|KEY_FILE|RUNID)|DISPATCH_(?:PROOF|ACTION)|CLEAN_AUTH_PRIMARY)$/.test(key)) delete verificationEnv[key];
    }
    const observedFailures = [];
    delete verificationEnv.TENONRAIL_CLEAN_CHUNK_RECEIPT;
    const runSnapshot = (argv, timeout = 120000, receipt='') => cp.spawnSync(process.execPath,argv,{cwd:mat.wt,windowsHide:true,encoding:'utf8',timeout,
        maxBuffer:8*1024*1024,env:{...verificationEnv,...(receipt?{TENONRAIL_CLEAN_CHUNK_RECEIPT:receipt}:{}),TENONRAIL_ROOT:mat.wt,TENONRAIL_MAIN_ROOT:root,TENONRAIL_SHIP_READ_ROOT:mat.wt,
          TENONRAIL_SHIP_READ_HEAD:mat.sha,TENONRAIL_SHIP_SNAPSHOT_ISO:'1',TENONRAIL_SHIP_READ_PRODUCT_HEAD:mat.productSha,
          TENONRAIL_SHIP_READ_GENERATED_SHA:mat.generatedSha || ''}});
    // 回执号只用于一次子进程校验；持久证据保留逐套结果，不含随机值。
    // 必须由冻结提交决定是否支持逐套凭据。新树漏报时不退回文本。
    const support=new Map();
    function hasDetails(head) {
      if (!support.has(head)) support.set(head,!fixture && git(root,'show',head+':regression/run.cjs').includes('TENONRAIL_SUITE_DETAILS='));
      return support.get(head);
    }
    let measuredSuite;
    const measure = (argv, spec) => {
      measuredSuite=undefined;
      const id=spec && hasDetails(mat.sha) ? crypto.randomUUID() : '';
      const result=runSnapshot(argv,120000,id);
      if (result.error || result.signal || result.status==null) throw Error('派生件复验进程未完成');
      if (!spec) { if (result.status!==0) throw Error('产出方未生成候选'); return result.stdout; }
      const output=String(result.stdout);
      if (id) {
        const starts=Array.from(output.matchAll(/^\[regression\] suite: (.+)$/gm),m=>m[1])
          .filter(n=>n===spec.name || n==='local/'+spec.name);
        const proof=starts.length===1 && require('./tenonrail-ci-clean-smoke.cjs').chunkProof(output,id,starts,result.status,true);
        const row=proof?.suites?.[0];
        if (!row || !completeSuiteResult(row,result.status===0)
            || !output.split(/\r?\n/).includes('[regression] suite '+(row.ok?'OK: ':'FAIL: ')+row.name)
            || row.ok && !output.split(/\r?\n/).includes('[regression] all passed')) throw Error('缺独立点名逐套断言 '+spec.name);
        observedFailures.push(...row.failures);
        measuredSuite=row;
        return row.ok;
      }
      const lines=output.split(/\r?\n/).map(s=>s.trim());
      const names=[spec.name,'local/'+spec.name];
      const starts=lines.filter(s=>s.startsWith('[regression] suite: '));
      if (starts.length!==1 || !names.some(n=>starts[0]==='[regression] suite: '+n)) throw Error('复验未唯一运行原套件');
      const errors=lines.filter(line=>/^\[FAIL\](?:\s|$)/.test(line));
      const ended=lines.filter(s=>/^\[regression\] suite (?:OK|FAIL): /.test(s));
      const suiteName=starts[0].split(': ')[1];
      const counts=lines.filter(s=>s.startsWith('[regression] suite asserts='));
      const measured=counts.length===1 && counts[0].endsWith(': '+suiteName) && /^\[regression\] suite asserts=[1-9]\d*: /.test(counts[0]);
      const resultFor=state=>fixture && !ended.length || ended.length===1
        && ended[0]==='[regression] suite '+state+': '+suiteName
        && (state==='FAIL' || measured && lines.includes('[regression] all passed'));
      if (result.status===1 && errors.length && resultFor('FAIL')) {
        observedFailures.push(...errors);
        return false;
      }
      if (result.status===0 && lines.some(line=>/^\[OK\](?:\s|$)/.test(line)) && !errors.length && resultFor('OK')) return true;
      throw Error('缺点名套件的确定结果');
    };
    function apkVerifier(red,original) {
      const native=cp.execFileSync('git',['show',mat.sha+':'+APK_INPUT_VERIFY[0]],{cwd:root,windowsHide:true});
      const actualNative=path.join(mat.wt,APK_INPUT_VERIFY[0]);
      if (fs.realpathSync(actualNative)!==actualNative || !fs.lstatSync(actualNative).isFile()
          || !canonical(fs.readFileSync(actualNative)).equals(canonical(native)))
        throw Error('APK 复验入口与冻结提交不符');
      const source=canonical(native).toString('utf8');
      if ((/^\s*if \(process\.argv\.includes\(['"]--verify-apk-inputs['"]\)\) \{/m.test(source)
          && source.includes('!canReplayApkInputs(repoRoot)') && source.includes('prepareApkInputs(run, true)'))
          || (fixture && /^if \(process\.argv\[2\]!==['"]--verify-apk-inputs['"]\) process\.exit\(7\);/m.test(source)))
        return APK_INPUT_VERIFY;
      // Historical shells do not understand --verify-apk-inputs. Never enter a release CLI that
      // might interpret the unrecognized switch as its default action. Probe only the page producer.
      if (!original || mat.sha!==st.shipReadHead || mat.productSha!==st.shipProductHead
          || apkInputFailure(red)!=='bundle' || !pageInputFailure(red) || red.causes.some(c=>/^APK inputs failed/.test(c.text)))
        throw Error('冻结提交没有对应的 APK 只读入口，页面单步不能替代整个 APK 复验');
      const page='scripts/sync-content-bundle.cjs';
      const tracked=cp.execFileSync('git',['show',mat.sha+':'+page],{cwd:root,windowsHide:true});
      if (!tracked.includes('scripts/tenonrail-page-build.cjs'))
        throw Error('冻结提交没有原页面构建入口');
      const actual=path.join(mat.wt,page);
      if (fs.realpathSync(actual)!==actual || !fs.lstatSync(actual).isFile()
          || !canonical(fs.readFileSync(actual)).equals(canonical(tracked)))
        throw Error('原页面构建入口与冻结提交不符');
      return [page];
    }
    function inspectApk(red,original) {
      const command=apkVerifier(red,original);
      const pageOnly=command!==APK_INPUT_VERIFY;
      const status=apkInputVerdict(red,runSnapshot(command,240000),{original,pageOnly});
      return {command,pageOnly,status};
    }
    const verify = (d,original=false)=>{
      if (!d.stage) return measure(['regression/run.cjs','local','--only='+d.name],d);
      const {command,pageOnly,status}=inspectApk(d.red,original);
      if (status==='not-reproduced' && !pageOnly) return true;
      if (status!=='reproduced') throw Error('APK 入口未返回同一红因或可信通过凭据');
      observedFailures.push(JSON.stringify({command,stage:d.stage,causes:d.red.causes}));
      return false;
    };
    // Every producer must prove its scoped commit even after a worker restart.
    function pendingDrift(readings,rel,partial) {
      return partial && /^regression\/local\/[a-z0-9-]+-heart\.cjs$/.test(rel)
        && readings?.latestTest==='red' && !readings.impactIncomplete && readings.directChecks>0
        && readings.impactChecks>0 && readings.remaining===1 && Array.isArray(readings.recheckSuites)
        && readings.recheckSuites.length===1 && readings.recheckSuites[0]==='heart-drift'
        && inferred.some(d=>d.name==='heart-drift') && inferred.some(d=>d.rel===rel);
    }
    function writerProof(rel,head,order,partial=false) {
      if (fixture) return;
      const book=require('./lib/tenonrail-console-bus.cjs').inspect();
      if (book.readError || book.damagedLines.length) throw Error('直写者回执账不完整');
      const receipt=book.rows.findLast(r=>r.kind==='task-readings' && r.machine==='tenonrail-machine-edit' && r.path===rel
        && /^[a-f0-9]{7,40}$/.test(r.readings?.sha || '') && head.startsWith(r.readings.sha));
      const completed=receipt && book.rows.findLast(r=>r.runId===receipt.runId && r.intentId==='machine');
      if (!receipt) throw Error('直写者缺路径和提交读数 '+rel+' @'+head.slice(0,12));
      const drift=pendingDrift(receipt.readings,rel,partial);
      const intermediate=completed?.kind==='failed' && completed.exitCode===3 && (drift ||
        order && require('./lib/tenonrail-console-bus.cjs').writerSubmitted(completed,book.rows));
      if ((!intermediate && (completed?.kind!=='completed' || completed.exitCode!==0)) || completed.taskId!==st.taskId
          || completed.project!==(st.project || require('./lib/tenonrail-project-config.cjs').project().project)) {
        throw Error('直写者派发缺原项目、任务或完成记录 '+receipt.runId+' '+rel);
      }
      const assigned=order && completed.repairOrder===order.anchor && completed.repairPath===rel && completed.repairDispatch===st.consoleRunId;
      const recheck=assigned ? repairImpact(receipt.readings,rel)
        : pendingDrift(receipt.readings,rel,partial) ? ['heart-drift'] : null;
      if (receipt.readings.impactIncomplete || (assigned ? !recheck : !recheck && receipt.readings.latestTest!=='clear')) {
        throw Error('直写者影响复验 '+receipt.readings.latestTest+' '+receipt.runId+' '+rel);
      }
      return {runId:receipt.runId,commit:head,path:rel,taskId:completed.taskId,project:completed.project,
        ...(recheck?.length ? {recheck} : {})};
    }
    const save=opts.commit || ((rel,bytes,expected,reason,partial=false)=>{
      const domain=available.find(d=>d.domain && d.rel===rel);
      const input=domain ? null : path.join(dir,'candidate-'+crypto.randomUUID()+'.json');
      try {
        if (input) fs.writeFileSync(input,bytes,{flag:'wx'});
        const r=cp.spawnSync(process.execPath,[path.join(root,'scripts/tenonrail-console.cjs'),'改机器件','--exec','--quiet-guide',
          '--path='+rel,domain ? '--domain-repair='+st.runId : '--file='+input,'--expect-source='+expected,'--why='+reason,'--task-id='+st.taskId],
          {cwd:root,windowsHide:true,encoding:'utf8',timeout:240000,maxBuffer:4*1024*1024});
        const line=String(r.stdout).split(/\r?\n/).find(s=>s.startsWith('[修改口回执] '));
        const receipt=line && JSON.parse(line.slice('[修改口回执] '.length));
        const partialDrift=r.status===3 && receipt?.committed && !receipt.ok && receipt.code==='impact-red'
          && receipt.verification?.status==='red' && pendingDrift(receipt.readings,rel,partial);
        if ((!partialDrift && (r.status!==0 || !receipt?.ok)) || !receipt.changed || receipt.path!==rel || !receipt.sha) {
          const evidence=receipt?.why || receipt?.code || r.error?.code || String(r.stderr || r.stdout || '')
            .split(/\r?\n/).find(line=>/拒|核验|写入失败|^Error|^fatal|^\[FAIL\]/.test(line)) || '退出 '+r.status;
          throw Error((receipt?.committed?'登记写者已入库但未通过验证 ':'登记写者未入库 ')+rel+' / '+require('./lib/tenonrail-redact.cjs').redact(evidence).slice(0,180));
        }
        if (receipt.verification?.status==='unverified' || (receipt.verification?.status==='red'
            && !pendingDrift(receipt.readings,rel,partial))) {
          const detail=receipt.verification.notes?.[0] || receipt.verification.why || '未取得影响复验凭据';
          const result=receipt.readings || {};
          throw Error('直写者影响复验 '+rel+' '+receipt.runId+' '+JSON.stringify([partial,result.directChecks,
            result.latestTest,result.recheckSuites,result.remaining,inferred.map(d=>d.name)])+' '+require('./lib/tenonrail-redact.cjs').redact(detail).slice(0,110));
        }
        return true;
      } finally { if (input) fs.rmSync(input,{force:true}); }
    });
    function workGroup(descriptors) {
      const first=descriptors[0];
      if(descriptors.some(d=>JSON.stringify(d.scope)!==JSON.stringify(first.scope))) throw Error('同一路径有不同施工范围');
      const label=groups.size===1 && members.length===available.length ? 'generated' : 'group-'+hash(first.rel);
      const proofFile=path.join(dir,label+'-proof.json');
      const intentFile=path.join(dir,label+'-intent.json');
      const before = git(root,'rev-parse','HEAD');
      const reason='进化机原轮 '+st.runId+(first.scope?' 离线施工并同例复验':' 按已冻结产品重建派生声明并同例复验');
      git(root,'merge-base','--is-ancestor',st.shipReadHead,before);
      let intent=fs.existsSync(intentFile) ? read(intentFile) : null;
      if (intent && (intent.anchor!==anchor || intent.path!==first.rel || intent.product!==st.shipProductHead)) throw Error('候选与原轮不符');
      mat=snapshot.materialize({root,purpose:'verification',sha:before,productSha:st.shipProductHead,runId:'evolution-'+crypto.randomUUID()});
      if(!mat.ok || mat.sha!==before || mat.productSha!==st.shipProductHead || !mat.wt
          || fs.realpathSync(mat.wt)===fs.realpathSync(root)) throw Error('进化机缺双树隔离凭据');
      const original=path.join(mat.wt,first.rel);
      const needsTest=!intent || before===intent.before;
      if (needsTest) for (const d of descriptors) {
        const offset=observedFailures.length;
        if (verify(d)!==false) throw Error('同产品快照未复现原红');
        const failed=observedFailures.slice(offset);
        if (d.scope && !matchesLocalRepair(d.scope,d.name,d.red,failed)) {
          const why='原轮或复验断言不属于登记函数 '+d.scope.function+'，未申请源码候选';
          const file=path.join(dir,d.key+'.unresolved-'+before+'.json');
          const info=diagnoseReleaseRed(d.red);
          if (!fs.existsSync(file)) write(file,{anchor,key:d.key,machineHead:before,productHead:st.shipProductHead,
            step:d.red.step,gate:d.red.gate,why,reproduced:true,assertions:failed.length,
            scopeEvidence:{route:'localRepairScope',reason:'outside-registered-assertion',sites:0,
              path:d.rel,function:d.scope.function,check:info.check || 'unclassified',owner:info.owner}});
          throw Error(why);
        }
      }
      let content, expression;
      if (first.scope) {
        const source=fs.readFileSync(original,'utf8');
        if (needsTest) {
          const propose=fixture && opts.propose || proposeLocalExpression;
          expression=intent?.expression || propose(source,first.scope,observedFailures.join('\n'));
          content=canonical(Buffer.from(applyLocalExpression(source,first.scope,expression),'utf8'));
        } else {
          expression=intent.expression;
          content=canonical(Buffer.from(source,'utf8'));
        }
      } else {
        const candidate=measure(['scripts/tenonrail-domain-deps.cjs','--domain='+first.domain,'--json']);
        if(JSON.parse(candidate).domain!==first.domain) throw Error('产出方返回错域');
        content=Buffer.from(candidate,'utf8');
      }
      const sha=hash(content);
      if (needsTest) {
        if (intent && (intent.sha!==sha || intent.source!==hash(fs.readFileSync(path.join(root,first.rel))))) throw Error('待续的候选内容已经变化');
        const source=hash(fs.readFileSync(path.join(root,first.rel)));
        if (!canonical(fs.readFileSync(path.join(root,first.rel))).equals(canonical(fs.readFileSync(original)))
            || canonical(fs.readFileSync(original)).equals(canonical(content))
            || git(root,'status','--porcelain','--',first.rel)) throw Error('产出方源已变、已有其他改动或与候选相同');
        fs.writeFileSync(original,content);
        if(descriptors.some(d=>!verify(d)) || !isPinned(before)) throw Error('候选未通过原判据或双树已变');
        intent={anchor,before,source,sha,path:first.rel,product:st.shipProductHead};
        if (first.scope) intent.expression=expression;
        write(intentFile,intent);
        if (!save(first.rel,content,source,reason)) throw Error('登记写者尚无入库回执');
      } else if (sha!==intent.sha || descriptors.some(d=>!verify(d))) throw Error('中断后复验与原候选不符');
      const tip=git(root,'rev-parse','HEAD');
      const committed=fs.existsSync(proofFile) ? read(proofFile).commit : tip;
      if (!/^[a-f0-9]{40}$/.test(committed)) throw Error('缺原产出方提交');
      git(root,'merge-base','--is-ancestor',committed,tip);
      const object=cp.execFileSync('git',['show',committed+':'+first.rel],{cwd:root,windowsHide:true});
      if (!isPinned(tip) || intent.before===committed || git(root,'rev-parse',committed+'^')!==intent.before
          || !git(root,'show','-s','--format=%B',committed).includes(reason)
          || git(root,'diff','--name-only',intent.before,committed)!==first.rel
          || !canonical(object).equals(canonical(content)) || !canonical(fs.readFileSync(path.join(root,first.rel))).equals(canonical(content))) {
        throw Error('未核实同一产出方的单笔原路径提交');
      }
      const writer=writerProof(first.rel,committed);
      const proof={anchor,origin:st.runId,product:st.shipProductHead,source:intent.before,commit:committed,
        ...(writer?{writers:[writer]}:{}),
        path:first.rel,hash:intent.sha,groups:descriptors.map(d=>d.key)};
      write(proofFile,proof);
      for (const d of descriptors) proofs.set(d.key,{key:d.key,anchor,actions:['进化机已复验 '+d.red.gate],
        proof:{before:intent.before,commit:committed,producer:label+'-proof',proofDigest:hash(JSON.stringify(proof)),gate:d.red.gate,command:['regression/run.cjs','local','--only='+d.name]}});
    }
    function verifyAll(descriptors) {
      for (const descriptor of descriptors) {
        if (!verify(descriptor)) throw Error('组合候选仍红：'+descriptor.name);
      }
    }

    function mountForVerification(head,productSha=st.shipProductHead) {
      mat=snapshot.materialize({root,purpose:'verification',sha:head,productSha,
        runId:'evolution-source-'+crypto.randomUUID()});
      if (!mat.ok || mat.sha!==head || mat.productSha!==productSha || !mat.wt
          || fs.realpathSync(mat.wt)===fs.realpathSync(root)) throw Error('多文件施工缺冻结双树');
    }

    // 过时的正向锁只能从原刀和首次失败派生。漂移总检随组复验，不准编辑。
    function workHearts() {
      const original=releaseCutInput(st);
      const label='group-'+hash('heart:'+anchor);
      const intentFile=path.join(dir,label+'-intent.json');
      const saved=fs.existsSync(intentFile) && read(intentFile);
      const tip=git(root,'rev-parse','HEAD'), before=saved?saved.before:tip;
      if (!/^[a-f0-9]{40}$/.test(before)) throw Error('原文锁缺有效前像');
      git(root,'merge-base','--is-ancestor',st.shipReadHead,before);
      git(root,'merge-base','--is-ancestor',before,tip);
      const expectedGroups=inferred.map(d=>d.key),oldSources=new Map(),candidates=new Map();
      const evidence=[];
      const drift=inferred.some(d=>d.name==='heart-drift');
      mountForVerification(st.shipReadHead);
      for (const d of inferred) {
        observedFailures.length=0;
        if (verify(d)!==false || !matchesReleaseAssertions(d.red,d.name,observedFailures))
          throw Error('未重现原刀的完整失败断言 '+d.name);
        evidence.push({key:d.key,observed:hash(JSON.stringify(observedFailures))});
        if (d.name==='heart-drift') continue;
        const src=path.join(mat.wt,d.rel);
        const source=canonical(fs.readFileSync(src)).toString('utf8');
        if (git(root,'rev-parse',before+':'+d.rel)!==git(root,'rev-parse',st.shipReadHead+':'+d.rel)
            || !git(root,'ls-tree',before,'--',d.rel).startsWith('100644 blob ') || candidates.has(d.rel))
          throw Error('原文锁已变化或重复');
        const candidate=require('./lib/tenonrail-draft-fill-heart.cjs').deriveReleaseHeart({
          ...original,source,suite:d.name,failures:observedFailures});
        if (!candidate || candidate===source) throw Error('原文锁不可安全派生 '+d.name);
        oldSources.set(d.rel,Buffer.from(source));
        candidates.set(d.rel,candidate);
      }
      if (!candidates.size) throw Error('总检不授予修改权');
      discardSnapshot();
      mountForVerification(before);
      for (const [rel,bytes] of candidates) {
        const file=path.join(mat.wt,rel);
        if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).nlink!==1
            || path.relative(path.join(fs.realpathSync(mat.wt),rel),fs.realpathSync(file))
            || !canonical(fs.readFileSync(file)).equals(oldSources.get(rel))) throw Error('原文锁快照异常');
        fs.writeFileSync(file,bytes);
      }
      const checks=drift ? inferred : [...inferred,{name:'heart-drift'}];
      verifyAll(checks);
      // 在隔离树逐把撤回，原失败必须恢复。禁止空套件、别组红代替原例。
      for (const d of inferred.filter(d=>candidates.has(d.rel))) {
        const file=path.join(mat.wt,d.rel);
        fs.writeFileSync(file,oldSources.get(d.rel));
        observedFailures.length=0;
        if (verify(d)!==false || !matchesReleaseAssertions(d.red,d.name,observedFailures))
          throw Error('撤回未恢复原例 '+d.name);
        fs.writeFileSync(file,candidates.get(d.rel));
      }
      const paths=[...candidates.keys()];
      const repair={anchor,before,product:st.shipProductHead,groups:expectedGroups,plan:original.plan,
        cutRunId:original.cutRunId,parent:original.parent,evidence,files:paths.map(rel=>[rel,hash(candidates.get(rel))])};
      write(intentFile,repair);
      return commitCandidates({before,tip,paths,oldSources,candidates,expectedGroups,checks,producer:label+'-proof',
        reason:'进化机原轮 '+st.runId+' 按同任务已验产品刀重建原文锁',repair});
    }

    function workInferred() {
      const file=path.join(dir,'source-intent.json');
      const reason='进化机原轮 '+st.runId+' 多文件源码施工及原例复验';
      const expectedGroups=inferred.map(d=>d.key);
      let repair=fs.existsSync(file) ? read(file) : null;
      const tip=git(root,'rev-parse','HEAD');
      const before=repair?.before || tip;
      if (!/^[a-f0-9]{40}$/.test(before)) throw Error('多文件施工缺机器提交');
      git(root,'merge-base','--is-ancestor',st.shipReadHead,before);
      git(root,'merge-base','--is-ancestor',before,tip);
      if (repair && (repair.anchor!==anchor || repair.product!==st.shipProductHead
          || JSON.stringify(repair.groups)!==JSON.stringify(expectedGroups))) throw Error('多文件施工身份已变化');
      mountForVerification(before);
      const oldSources=new Map();
      const readTracked=rel=>{
        if (!MACHINE_REPAIR_PATH.test(rel)) throw Error('候选越出机器代码');
        if (!oldSources.has(rel)) {
          const source=cp.execFileSync('git',['show',before+':'+rel],{cwd:root,windowsHide:true,maxBuffer:512*1024});
          const snapshotFile=path.join(mat.wt,rel);
          const stat=fs.lstatSync(snapshotFile);
          if (!stat.isFile() || stat.nlink!==1
              || path.relative(path.join(fs.realpathSync(mat.wt),rel),fs.realpathSync(snapshotFile))
              || !canonical(source).equals(canonical(fs.readFileSync(snapshotFile)))) {
            throw Error('冻结候选原件不一致：'+rel);
          }
          oldSources.set(rel,canonical(source));
        }
        return oldSources.get(rel).toString('utf8');
      };
      const imports=inferred.some(d=>d.stage) ?
        apkImports(git(root,'show',before+':scripts/ship-native-app.cjs')) : [];
      const authorized=new Map();
      {
        const sites=authorized;
        const supported=[];
        for (const descriptor of inferred) {
          observedFailures.length=0;
          const inspected=[];
          let scopeEvidence;
          try {
          if (verify(descriptor)!==false) throw Error('原套件未复红：'+descriptor.name);
          const found=descriptor.stage ? imports.filter(file=>isolateCliSetup(readTracked(file))).map(file=>({
            path:file,type:'apk-import',function:'<module>',
          })) : inferRepairSites(fs.readFileSync(path.join(mat.wt,descriptor.rel),'utf8'),observedFailures,file=>{
            const source=readTracked(file);
            inspected.push(file);
            return source;
          });
          if (descriptor.stage && found.length!==1) throw Error('APK 产出方未唯一定位');
          if (!found.length) {
            // Only the inferred suite path reaches here. An evidence owner is
            // never an allowed edit, even if it was named by the diagnostic.
            const report=diagnoseReleaseRed(descriptor.red);
            scopeEvidence={route:'inferred',reason:'no-bounded-site',sites:0,inspected,
              check:report.check || 'unclassified',owner:report.owner,also:report.also || []};
            throw Error('原例复红但未找到有边界的源码修改位置（未命中登记范围）'
              +(report.check ? '，'+report.why : ''));
          }
          for (const scope of found) {
            const key=scope.path+'#'+scope.function;
            const site=sites.get(key) || {scope,descriptors:[]};
            site.descriptors.push(descriptor);
            sites.set(key,site);
          }
          supported.push(descriptor);
          } catch (error) {
            const why=require('./lib/tenonrail-redact.cjs').redact(String(error.message).split('\n')[0]).slice(0,220);
            pending.push(descriptor.name+' / '+why);
            const file=path.join(dir,descriptor.key+'.unresolved-'+before+'.json');
            if (!fs.existsSync(file)) write(file,{anchor,key:descriptor.key,machineHead:before,
              productHead:st.shipProductHead,step:descriptor.red.step,gate:descriptor.red.gate,why,
              ...(scopeEvidence ? {scopeEvidence} : {}),
              reproduced:observedFailures.length>0,assertions:observedFailures.length});
          }
        }
        // Do not let the first unknown suite suppress later independent counterexamples.
        // A partial candidate can be measured, but it must never produce an intent or a release proof.
        if (supported.length!==inferred.length) {
          if (repair) throw Error('原施工依赖的证据不再完整');
          if (!supported.length) return;
          inferred.splice(0,inferred.length,...supported);
        }
        if (sites.size>6) throw Error('本轮推断点过多，保留原失败');
      }
      if (!repair) {
        const sites=authorized;
        const edits=[];
        const propose=fixture && opts.proposeInferred || proposeLocalExpression;
        const deadline=Date.now()+240000;
        const projections=Array.from(sites.values()).filter(s=>s.scope.type==='projection');
        // Two broken transfers can produce one failure. Test the combination, then
        // remove each transfer in turn to prove that every change was necessary.
        if (projections.length) {
          const paths=new Set(projections.map(item=>item.scope.path));
          if (paths.size!==projections.length ||
              [...sites.values()].some(s=>s.scope.type!=='projection' && paths.has(s.scope.path))) {
            throw Error('同一文件多处候选无法独立复核');
          }
          for(const {scope} of projections) {
            fs.writeFileSync(path.join(mat.wt,scope.path),projectCandidate(readTracked(scope.path),scope));
            edits.push({scope,expression:'forward-input'});
          }
        }
        for (const {scope,descriptors} of sites.values()) {
          if (scope.type==='projection') continue;
          readTracked(scope.path);
          const target=path.join(mat.wt,scope.path);
          // Use the same Git bytes here and on recovery. Worktree checkout may expand LF to CRLF.
          const source=canonical(fs.readFileSync(target)).toString('utf8');
          if (scope.type) {
            const variants=scope.type==='branch' ? branchAlternatives(source,scope) : ['isolate-cli'];
            let winner;
            for (const edit of variants) {
              if (Date.now()>deadline) throw Error('结构化修复验证超时');
              const candidate=structuralCandidate(source,scope,edit,imports);
              fs.writeFileSync(target,candidate);
              if (!descriptors.every(d=>{
                observedFailures.length=0;
                if (verify(d)) return true;
                return !d.stage && observedFailures.length && observedFailures.every(line=>
                  [...sites.values()].some(other=>other.scope.path!==scope.path && line.includes(other.scope.function+'('))
                    && !line.includes(scope.function+'('));
              })) continue;
              if (winner) throw Error('原反例无法区分多个候选：'+scope.path);
              winner={edit,candidate};
            }
            if (!winner) throw Error('未找到通过原例的结构化修复：'+scope.path);
            fs.writeFileSync(target,winner.candidate);
            edits.push({scope,expression:winner.edit});
            continue;
          }
          const original=localReturnSite(source,scope).expression;
          const suggestions=new Set();
          try { suggestions.add(propose(source,scope,scope.contract)); }
          catch (error) { if (fixture && opts.proposeInferred) throw error; }
          // The author ranks a candidate first. Offer other pure operators over the same operands
          // if the original counterexamples prove the proposed expression still wrong.
          const operands=/^([A-Za-z_$][\w$]*)\s*([+*/%-])\s*([A-Za-z_$][\w$]*)$/.exec(original);
          if (operands) for(const operator of ['+','-','*','/','%']) {
            if(operator!==operands[2]) suggestions.add(operands[1]+' '+operator+' '+operands[3]);
          }
          let accepted=false;
          for (const expression of suggestions) {
            if (Date.now()>deadline) throw Error('源码施工超过本轮复验时间');
            if (expression===original || !scope.variables.some(name=>String(expression).split(/\W+/).includes(name))) continue;
            const candidate=applyLocalExpression(source,scope,expression);
            fs.writeFileSync(target,candidate);
            if (descriptors.some(descriptor=>{
              observedFailures.length=0;
              return verify(descriptor)===false && observedFailures.some(line=>inferredFailureAt(line,scope.path,scope.function));
            })) continue;
            edits.push({scope,expression});
            accepted=true;
            break;
          }
          if (!accepted) throw Error('候选不能消除原函数失败：'+scope.function);
        }
        if (!edits.length) throw Error('离线执行端未产出源码变化');
        repair={anchor,before,product:st.shipProductHead,groups:expectedGroups,edits};
      }
      if (!Array.isArray(repair.edits) || !repair.edits.length || repair.edits.length>6) throw Error('多文件编辑记录无效');
      const candidates=new Map();
      for (const {scope,expression} of repair.edits) {
        const scopeKey=scope.path+'#'+scope.function;
        const grant=authorized.get(scopeKey);
        if (!grant || JSON.stringify(grant.scope)!==JSON.stringify(scope)) throw Error('重放不属于原失败施工范围');
        authorized.delete(scopeKey);
        const source=readTracked(scope.path);
        const current=candidates.get(scope.path) || source;
        if (scope.type) {
          candidates.set(scope.path,structuralCandidate(current,scope,expression,imports));
          continue;
        }
        const tokens=String(expression).match(/[A-Za-z_$][\w$]*/g) || [];
        if (!tokens.some(token=>scope.variables.includes(token))) throw Error('组合候选没有使用函数输入');
        candidates.set(scope.path,applyLocalExpression(current,scope,expression));
      }
      if (authorized.size) throw Error('缺少原轮部分施工记录');
      const paths=[...candidates.keys()];
      for (const rel of paths) fs.writeFileSync(path.join(mat.wt,rel),candidates.get(rel));
      verifyAll(inferred);
      // A green APK build says nothing about what an imported helper hands to
      // a child. Check the frozen environment before saving an intent or a commit.
      if (repair.edits.some(e=>e.scope.type==='apk-import')) {
        observedFailures.length=0;
        if (!verify({name:'ship-snapshot'})) {
          const issue=require('./lib/tenonrail-redact.cjs').redact(observedFailures[0] || '').replace(/^\[FAIL\]\s*/,'').slice(0,150);
          throw Error('APK 候选快照契约未通过，未入库 '+issue);
        }
      }
      for (const {scope} of repair.edits.filter(e=>e.scope.type==='projection')) {
        const dest=path.join(mat.wt,scope.path);
        fs.writeFileSync(dest,readTracked(scope.path));
        const needed=inferred.some(d=>{
          if (d.stage) return false;
          observedFailures.length=0;
          return !verify(d) && observedFailures.some(s=>s.includes(scope.function+'(') && s.split(/\W+/).includes(scope.field));
        });
        fs.writeFileSync(dest,candidates.get(scope.path));
        if (!needed) throw Error('缺少此处字段修复的独立复红证据：'+scope.path);
      }
      if (!isPinned(tip)) throw Error('施工期间机器树或产品树已变化');
      // An incomplete group may validate independent candidates but must not leave a partial transaction.
      if (inferred.length!==expectedGroups.length) {
        for (const d of inferred) {
          const receipt=path.join(dir,d.key+'.candidate-'+before+'.json');
          if (!fs.existsSync(receipt)) write(receipt,{anchor,key:d.key,machineHead:before,productHead:st.shipProductHead,
            gate:d.red.gate,verified:true,committed:false,files:paths.map(rel=>({rel,sha256:hash(candidates.get(rel))}))});
          pending.push(d.name+' 隔离候选已通过，未全绿不入库');
        }
        return;
      }
      if (!fs.existsSync(file)) write(file,repair);

      return commitCandidates({before,tip,paths,oldSources,candidates,expectedGroups,checks:[...available,...inferred],
        producer:'source-proof',reason});
    }

    function commitCandidates({before,tip,paths,oldSources,candidates,expectedGroups,checks,producer,reason,repair}) {
      const transitions=git(root,'rev-list','--reverse','--first-parent',before+'..'+tip).split(/\r?\n/).filter(Boolean);
      if (transitions.length>paths.length) throw Error('多文件施工期间已有无关提交');
      let parent=before;
      const writers=[];
      const partial=rel=>!!repair?.cutRunId && rel!==paths.at(-1);
      function assertStep(rel,head) {
        if (!/^[a-f0-9]{40}$/.test(head) || git(root,'rev-parse',head+'^')!==parent
            || git(root,'diff','--name-only',parent,head)!==rel
            || !git(root,'show','-s','--format=%B',head).includes(reason)) throw Error('多文件入库不属于本轮：'+rel);
        const blob=cp.execFileSync('git',['show',head+':'+rel],{cwd:root,windowsHide:true,maxBuffer:512*1024});
        if (!canonical(blob).equals(canonical(Buffer.from(candidates.get(rel))))) throw Error('入库字节不等于组合候选：'+rel);
        const writer=writerProof(rel,head,undefined,partial(rel));
        if (writer) writers.push(writer);
        parent=head;
      }
      for (const [index,head] of transitions.entries()) assertStep(paths[index],head);
      // The full combined candidate has passed. Resume only the still-unwritten suffix.
      for (const rel of paths.slice(transitions.length)) {
        const source=fs.readFileSync(path.join(root,rel));
        if (!isPinned(parent) || git(root,'status','--porcelain','--',rel)
            || !canonical(source).equals(canonical(oldSources.get(rel)))) throw Error('写入前原件或产品提交已变：'+rel);
        if (!save(rel,Buffer.from(candidates.get(rel)),hash(source),reason,partial(rel))) throw Error('登记写者未返回回执：'+rel);
        assertStep(rel,git(root,'rev-parse','HEAD'));
      }
      if (!isPinned(parent)) throw Error('组合施工后提交已变化');
      discardSnapshot();
      mountForVerification(parent);
      verifyAll(checks);
      if (!isPinned(parent)) throw Error('最终组合复验期间提交已变化');
      const proof={anchor,product:st.shipProductHead,before,commit:parent,files:paths,groups:expectedGroups,
        ...(repair?{derivation:repair}:{}),...(writers.length?{writers}:{})};
      write(path.join(dir,producer+'.json'),proof);
      for (const d of inferred) proofs.set(d.key,{key:d.key,anchor,actions:['进化机已组合施工及复验 '+d.red.gate],
        proof:{before,commit:parent,producer,proofDigest:hash(JSON.stringify(proof)),gate:d.red.gate,command:d.stage ? APK_INPUT_VERIFY : ['regression/run.cjs','local','--only='+d.name]}});
    }

    function discardSnapshot() {
      if (mat?.wt) snapshot.teardown({root,wt:mat.wt});
      mat=null;
    }
    // 监督只交代码。派单、复验命令、原轮身份与下一跳均由进化机产生。
    const bus=require('./lib/tenonrail-console-bus.cjs');
    const book=()=>{const b=bus.inspect(); if (b.readError || b.damagedLines.length) throw Error('派发账未读全'); return b.rows;};
    const orderGroups=()=>members.map(([key,red])=>{
      const report=diagnoseReleaseRed(red);
      return {key,step:red.step,gate:red.gate,owner:report.owner || '',check:report.check || ''};
    });
    function eligible(replay=false) {
      if (fixture || !st.project || !st.taskId || !st.finishedAt || !Array.isArray(st.steps)
          || bus.releaseCancelled(st.consoleRunId) || anchor!==hash(JSON.stringify([st.consoleRunId,st.shipReadHead,st.shipProductHead,st.reds]))
          || (!replay && fs.existsSync(path.join(dir,'handoff.json')))) return false;
      const status=bus.runStatus(st.consoleRunId), last=status.runs.at(-1);
      const live=require('./lib/tenonrail-deploy-state.cjs').readState({strict:true});
      return status.runs.length<3 && last?.recordedInGit===true && !last.ok && last.runId===st.runId
        && last.snapshot===st.shipReadHead && last.productHead===st.shipProductHead
        && !status.digest && !status.archiveProblems.readError && !status.archiveProblems.damagedLines.length
        && status.outcome?.project===st.project && status.outcome.taskId===st.taskId
        && live?.project===st.project && live.preset===st.preset && JSON.stringify(live.reds)===JSON.stringify(st.reds)
        && require('./tenonrail-release-auto.cjs').interruptedRepairRound(live,st.consoleRunId,st.taskId)===st.runId;
    }
    function assign(why,prior) {
      if (fixture || !eligible()) return defer(why);
      const rows=book();
      const own=rows.filter(r=>r.runId===st.consoleRunId);
      if (bus.latestReleasePlan(rows,st.project)?.runId!==st.consoleRunId
          || own.some(r=>['failed','completed'].includes(r.kind))) return defer(why);
      const active=bus.repairOrder(rows,st.project,st.taskId);
      if (active) return {...signed,order:active,why:bus.describeOrder(active)};
      const before=prior?.before || git(root,'rev-parse','HEAD');
      git(root,'merge-base','--is-ancestor',st.shipReadHead,before);
      const order=bus.record({actor:'tenonrail-evolution-machine',intentId:'release',kind:'release-repair-assigned',
        runId:st.consoleRunId,project:st.project,taskId:st.taskId,roundId:st.runId,preset:st.preset,
        snapshot:st.shipReadHead,productHead:st.shipProductHead,before,anchor,groups:prior?.groups || orderGroups(),
        why:require('./lib/tenonrail-redact.cjs').redact(why).slice(0,650)});
      if (bus.repairOrder(book(),st.project,st.taskId)?.anchor!==anchor) throw Error('原轮监督派单未能核实');
      return {...signed,order,why:bus.describeOrder(order)};
    }
    // 对被移除的全局引用，查原产品父子树。新增读取可能和旧登记等量抵消，必须同时验证。
    function workContract(order,d) {
      const file='scripts/tenonrail-evolution-machine.cjs', owner='scripts/lib/tenonrail-domain-book-output.cjs';
      const rows=book(),tip=git(root,'rev-parse','HEAD');
      const marker=path.join(dir,'group-'+hash('contracts:'+anchor)+'-intent.json');
      const saved=fs.existsSync(marker) && read(marker);
      const before=order?.before || saved?.before || tip;
      if (child || !eligible(!!saved) || !isPinned(tip) || members.length!==1 || inferred.length!==1
          || d.name!=='contract-registry' || d.key!==members[0][0]) throw Error('缺唯一契约原例');
      git(root,'merge-base','--is-ancestor',st.shipReadHead,before);
      git(root,'merge-base','--is-ancestor',before,tip);
      let base=before,upgrade,writer;
      const commits=git(root,'rev-list','--reverse','--first-parent',before+'..'+tip).split(/\r?\n/).filter(Boolean);
      if (order) {
        if (order.anchor!==anchor || order.snapshot!==st.shipReadHead || order.taskId!==st.taskId
            || order.project!==st.project || order.productHead!==st.shipProductHead || order.preset!==st.preset
            || order.roundId!==st.runId || order.groups.length!==1 || order.groups[0].key!==d.key)
          throw Error('契约原派发身份已变');
        if (commits.length>=4 && git(root,'diff','--name-only',base,commits[0])===file
            && git(root,'diff','--name-only',commits[1],commits[2])===file) {
          const [first,registered,completed]=commits.splice(0,3);
          const preparation=catalogPreparation(order,rows,first,registered,git,root);
          upgrade=verifierWriter(order,rows,completed,file,'verify-contract-catalog-'+anchor);
          if (!upgrade || git(root,'show','-s','--format=%P',completed)!==registered
              || !/^[1-9]\d*\t0\tscripts\/tenonrail-evolution-machine\.cjs$/.test(git(root,'diff','--numstat',registered,completed))
              || git(root,'show',registered+':'+file).includes('function catalogPreparation(')
              || !(preparation.registration.at<=upgrade.at)) throw Error('登记后的升级缺独立通过回执');
          upgrade.preparation=preparation;
          base=completed;
        }
        if (commits.length && git(root,'diff','--name-only',base,commits[0])===file) {
          const commit=commits.shift();
          upgrade=verifierWriter(order,rows,commit,file,'verify-contract-registry-'+anchor);
          if (!upgrade || git(root,'show','-s','--format=%P',commit)!==base
              || !/^[1-9]\d*\t0\tscripts\/tenonrail-evolution-machine\.cjs$/.test(git(root,'diff','--numstat',base,commit))
              || git(root,'show',base+':'+file).includes('function workContract(')) throw Error('契约复验升级缺独立凭据');
          base=commit;
        }
        const commit=commits.shift();
        if (!commit || git(root,'show','-s','--format=%P',commit)!==base || git(root,'diff','--name-only',base,commit)!==owner
            || !git(root,'ls-tree',commit,'--',owner).startsWith('100644 blob ')) throw Error('缺契约生成器单件交件');
        writer=writerProof(owner,commit,order);
        const ended=rows.findLast(r=>r.runId===writer.runId && r.kind==='completed');
        const claimed=rows.findLast(r=>r.runId===st.consoleRunId && r.kind==='running');
        if (writer.recheck?.length || ended?.repairOrder!==anchor || ended.repairDispatch!==st.consoleRunId
            || ended.repairPath!==owner || ended.at<(upgrade?.at || order.at)
            || claimed?.repairWriter!==writer.runId || claimed?.repairOrder!==anchor) throw Error('原轮未核实生成器交件');
        base=commit;
      }
      if (commits.length>1 || (commits.length && !saved)
          || git(root,'status','--porcelain','--',owner,file)) throw Error('契约派生期间有其他改动');
      const fixed=[d.rel,'regression/run.cjs','scripts/tenonrail-dep-graph.cjs','regression/domains/path-map.json'];
      if (git(root,'diff','--name-only',st.shipReadHead,base,'--',...fixed,'regression/domains')
          || git(root,'status','--porcelain','--',...fixed)) throw Error('原断言、依赖图或契约前像已变');
      const evidence=[];
      function reproduce(head) {
        discardSnapshot();
        mountForVerification(head);
        observedFailures.length=0;
        if (verify(d)!==false || !matchesReleaseAssertions(d.red,d.name,observedFailures)) throw Error('契约复红不一致');
        return {head,key:d.key,ok:false,observed:hash(JSON.stringify(observedFailures))};
      }
      evidence.push(reproduce(st.shipReadHead));
      if (upgrade?.preparation) {
        const {red,green}=upgrade.preparation.registry;
        const registry={name:'part-registry'};
        if (reproduce(red).observed!==evidence[0].observed) throw Error('首次升级改变了原契约失败');
        observedFailures.length=0;
        if (verify(registry)!==false || observedFailures.length!==1
            || !observedFailures[0].includes('孤儿零件为零') || !observedFailures[0].endsWith('　'+owner))
          throw Error('登记前未复现唯一共享零件缺口');
        if (reproduce(green).observed!==evidence[0].observed) throw Error('登记改变了原契约失败');
        verifyAll([registry,{name:'arch-parts-sync'},{name:'tool-registry'}]);
      }
      if (upgrade) upgrade.reproduced=[reproduce(upgrade.commit)];
      if (base!==st.shipReadHead && reproduce(base).observed!==evidence[0].observed
          || upgrade && upgrade.reproduced[0].observed!==evidence[0].observed) throw Error('原契约断言已漂移');
      const producer=require('./lib/tenonrail-domain-book-output.cjs');
      const edits=producer.contractRemovals(mat.wt,mat.wt,productTip,{gitRoot:product});
      if (!edits.length || edits.length>2 || new Set(edits.map(e=>e.file)).size!==edits.length
          || edits.flatMap(e=>e.added).length>1 || edits.flatMap(e=>e.removed).length>1)
        throw Error('超出单组契约迁移范围');
      const blob=(head,rel)=>canonical(cp.execFileSync('git',['show',head+':'+rel],{cwd:root})).toString('utf8');
      const changes=edits.map(row=>{
        row.before=canonical(row.before).toString('utf8');
        row.next=canonical(row.next).toString('utf8');
        const {file,added,removed}=row;
        contractDelta(row);
        const dest=path.join(mat.wt,file);
        if (fs.realpathSync(dest)!==dest || !fs.lstatSync(dest).isFile() || fs.lstatSync(dest).nlink!==1
            || blob(base,file)!==row.before || canonical(fs.readFileSync(dest)).toString('utf8')!==row.before)
          throw Error('契约前像不符');
        fs.writeFileSync(dest,row.next);
        return {file,source:hash(row.before),result:hash(row.next),removed,added};
      });
      verifyAll([d]);
      const graphs=new Map();
      function graphAt(head) {
        if (!graphs.has(head)) {
          discardSnapshot();
          mountForVerification(base,head);
          graphs.set(head,producer.contractEdges(mat.wt,mat.wt));
        }
        return graphs.get(head);
      }
      const del=changes.flatMap(c=>c.removed),ins=changes.flatMap(c=>c.added);
      if (del.length && ins.length && del[0].writer!==ins[0].reader) throw Error('两条契约并非同一调用链');
      for (const edge of [...del,...ins]) {
        const {parentSha,sourceSha}=edge;
        if (![sourceSha,parentSha].every(s=>/^[a-f0-9]{40}$/.test(s))
            || git(product,'show','-s','--format=%P',sourceSha)!==parentSha
            || !git(product,'show','-s','--format=%s',sourceSha).startsWith('落刀产品：')) throw Error('契约来源不是同产品单父刀');
        git(product,'merge-base','--is-ancestor',sourceSha,productTip);
        if (!contractStep(graphAt(parentSha),graphAt(sourceSha),edge,ins.includes(edge))) throw Error('父子图无法证明唯一契约增减');
      }
      discardSnapshot();
      const intent={anchor,before,base,product:productTip,producer:'contract-autofill',changes};
      write(marker,intent);
      const names=changes.map(c=>c.file).sort();
      if (!isPinned(tip) || !eligible(true)) throw Error('复验后授权或提交已变');
      if (!commits.length) {
        const requests=edits.map(row=>{
          const dest=path.join(root,row.file), prior=fs.readFileSync(dest,'utf8');
          if (fs.realpathSync(dest)!==dest || !fs.lstatSync(dest).isFile() || fs.lstatSync(dest).nlink!==1
              || ![row.before,row.next].includes(canonical(prior).toString('utf8'))) throw Error('保留其他契约改动');
          return {file:row.file,before:prior,next:prior.includes('\r\n')?row.next.replace(/\n/g,'\r\n'):row.next};
        });
        producer.publish(root,'contract-autofill',requests);
      }
      const commit=git(root,'rev-parse','HEAD');
      if (!isPinned(commit) || git(root,'show','-s','--format=%P',commit)!==base
          || git(root,'diff','--name-only',base,commit)!==names.join('\n')
          || git(root,'status','--porcelain','--',...names) || !eligible(true)) throw Error('契约入库提交无法核对');
      const ledger=require('./lib/tenonrail-machine-ledger.cjs');
      const seals=ledger.readLedger(root);
      for (const c of changes) {
        const w=seals.findLast(r=>r.path===c.file);
        if (hash(blob(commit,c.file))!==c.result || w?.machine!=='contract-autofill' || w.hash!==ledger.hashOfFile(root,c.file))
          throw Error('契约提交与产生端凭据不符');
      }
      mountForVerification(commit);
      observedFailures.length=0;
      verifyAll([d]);
      if (!isPinned(commit)) throw Error('契约验后提交变化');
      evidence.push({head:commit,key:d.key,ok:true,observed:hash(JSON.stringify(observedFailures))});
      const proof={anchor,origin:st.runId,product:productTip,before,commit,groups:[d.key],writers:writer?[writer]:[],
        evidence,derivation:{...intent,commit},...(upgrade?{verifierUpdate:upgrade}:{})};
      const name='group-'+anchor+'-proof';
      write(path.join(dir,name+'.json'),proof);
      proofs.set(d.key,{key:d.key,anchor,actions:['同一产品调用链的契约表已核对父子图及冻结原例'],proof:{
        before,commit,producer:name,proofDigest:hash(JSON.stringify(proof)),gate:d.red.gate,
        command:['regression/run.cjs','local','--only='+d.name]}});
      return rhythm.dispatchFailedRound(st,{readProof:key=>proofs.get(key)});
    }
    function workMovedNumber(order,cause) {
      const d=inferred[0], tip=git(root,'rev-parse','HEAD'), rows=book();
      const label='group-'+hash('number:'+anchor), intent=path.join(dir,label+'-intent.json');
      const saved=fs.existsSync(intent) && read(intent);
      const before=order?.before || saved?.before || tip;
      if (child || !eligible(!!saved) || !isPinned(tip) || members.length!==1 || inferred.length!==1
          || d.name!=='heart-anchor-fresh' || d.key!==members[0][0]) throw Error('重钉没有唯一对应的原例');
      git(root,'merge-base','--is-ancestor',st.shipReadHead,before);
      git(root,'merge-base','--is-ancestor',before,tip);
      let base=before, upgrade, writer;
      const previous=git(root,'rev-list','--reverse','--first-parent',before+'..'+tip).split(/\r?\n/).filter(Boolean);
      if (order) {
        if (order.anchor!==anchor || order.snapshot!==st.shipReadHead || order.taskId!==st.taskId || order.project!==st.project
            || order.productHead!==st.shipProductHead || order.preset!==st.preset || order.roundId!==st.runId
            || order.groups.length!==1 || order.groups[0].key!==d.key) throw Error('原单和重钉取证不符');
        const file='scripts/tenonrail-evolution-machine.cjs', owner='scripts/lib/tenonrail-draft-fill-heart.cjs';
        // 首次安装：复验器单独留账，不能拿升级替代写者交件。已具备能力的轮次绝不重复安装。
        if (previous.length && git(root,'diff','--name-only',base,previous[0])===file) {
          const commit=previous.shift();
          upgrade=anchorVerifierUpgrade(order,rows,commit,file);
          if (!upgrade || git(root,'show','-s','--format=%P',commit)!==base ||
              !/^[1-9]\d*\t0\tscripts\/tenonrail-evolution-machine\.cjs$/.test(git(root,'diff','--numstat',base,commit))
              || git(root,'show',base+':'+file).includes('function workMovedNumber(')
              || git(root,'status','--porcelain','--',file)) throw Error('行号复验升级缺独立凭据');
          base=commit;
        }
        const commit=previous.shift();
        if (!commit || git(root,'show','-s','--format=%P',commit)!==base || git(root,'diff','--name-only',base,commit)!==owner
            || !git(root,'ls-tree',commit,'--',owner).startsWith('100644 blob ') || git(root,'status','--porcelain','--',owner))
          throw Error('行号产生端缺独立源码提交');
        writer=writerProof(owner,commit,order);
        const ended=rows.findLast(r=>r.runId===writer.runId && r.kind==='completed');
        const claimed=rows.findLast(r=>r.runId===st.consoleRunId && r.kind==='running');
        if (writer.recheck?.length || ended?.repairOrder!==anchor || ended.repairDispatch!==st.consoleRunId || ended.repairPath!==owner
            || ended.at<(upgrade?.at || order.at) || claimed?.repairWriter!==writer.runId || claimed?.repairOrder!==anchor)
          throw Error('未核实原单交件');
        base=commit;
      }
      if (previous.length>1 || (previous.length && !saved)) throw Error('有其他提交，拒绝重钉');
      for (const file of [d.rel,cause.rel,'regression/run.cjs']) {
        if (git(root,'rev-parse',base+':'+file)!==git(root,'rev-parse',st.shipReadHead+':'+file)
            || !git(root,'ls-tree',base,'--',file).startsWith('100644 blob ')
            || git(root,'status','--porcelain','--',file)) throw Error('原断言或执行器已变 '+file);
      }
      const original=anchorCutFiles(st,rows), change=original.files.get(cause.file);
      const source=canonical(cp.execFileSync('git',['show',base+':'+cause.rel],{cwd:root})).toString('utf8');
      const candidate=require('./lib/tenonrail-draft-fill-heart.cjs').movedHeartAnchors({suite:source,...change});
      if (!onlyMovedNumber(cause,source,candidate,change)) throw Error('原刀不能唯一派生正确行号');
      const evidence=[];
      function reproduce(head) {
        discardSnapshot();
        mountForVerification(head);
        observedFailures.length=0;
        if (verify(d)!==false || !matchesReleaseAssertions(d.red,d.name,observedFailures))
          throw Error('未复现原行号故障');
        return {head,key:d.key,ok:false,observed:hash(JSON.stringify(observedFailures))};
      }
      evidence.push(reproduce(st.shipReadHead));
      if (upgrade) upgrade.reproduced=[reproduce(upgrade.commit)];
      const input=reproduce(base);
      if (input.observed!==evidence[0].observed || (upgrade && upgrade.reproduced[0].observed!==input.observed))
        throw Error('产生端和原轮复红不一致');
      const actual=path.join(mat.wt,cause.rel), checks=[d,{name:cause.name}];
      if (!fs.lstatSync(actual).isFile() || fs.lstatSync(actual).nlink!==1 || fs.realpathSync(actual)!==actual
          || canonical(fs.readFileSync(actual)).toString('utf8')!==source) throw Error('候选不在隔离副本');
      fs.writeFileSync(actual,candidate);
      verifyAll(checks);
      const repair={anchor,before,base,cutRunId:original.cutRunId,plan:original.plan,parent:original.parent,
        product:st.shipProductHead,groups:[d.key],file:cause.rel,source:hash(source),result:hash(candidate)};
      write(intent,repair);
      commitCandidates({before:base,tip,paths:[cause.rel],oldSources:new Map([[cause.rel,Buffer.from(source)]]),
        candidates:new Map([[cause.rel,candidate]]),expectedGroups:[d.key],checks,producer:label+'-proof',
        reason:'进化机原轮 '+st.runId+' 核对原刀唯一正锁行号',repair});
      const generated=read(path.join(dir,label+'-proof.json')), commit=generated.commit;
      if (!isPinned(commit) || generated.writers?.length!==1 || !eligible(true)) throw Error('重钉提交或复验不完整');
      observedFailures.length=0;
      if (!verify(d)) throw Error('最终原套件未绿');
      evidence.push({head:commit,key:d.key,ok:true,observed:hash(JSON.stringify(observedFailures))});
      const proof={anchor,origin:st.runId,product:st.shipProductHead,before,commit,groups:[d.key],
        writers:[...(writer?[writer]:[]),...generated.writers],evidence,derivation:repair,...(upgrade?{verifierUpdate:upgrade}:{})};
      const producer='group-'+anchor+'-proof';
      write(path.join(dir,producer+'.json'),proof);
      proofs.set(d.key,{key:d.key,anchor,actions:['原取证行号随原产品提交同步，原断言和扫描均复验'],proof:{
        before,commit,producer,proofDigest:hash(JSON.stringify(proof)),gate:d.red.gate,command:['regression/run.cjs','local','--only='+d.name]}});
      return rhythm.dispatchFailedRound(st,{readProof:key=>proofs.get(key)});
    }
    // 历史报告不含逐套明细时，才可按故障类别取原轮的独立证据。
    // 这些采样器没有派发权，只能返回对照结果。新格式即使缺字段也不能借旧路线复验。
    function legacyCase(order,rows,tip,archive) {
      if (child || members.length!==1 || st.reds.length!==1 || hasDetails(order.snapshot) || hasDetails(tip)) return;
      const [[key,red]]=members;
      if (red.step!=='qa_local') return;
      const authorized=task=>rows.some(r=>r.taskId===task+anchor && r.project===st.project && r.kind==='completed');
      const kind=red.gate==='suite:night-page-surface' && authorized('verify-night-replay-') ? 'silent-assertion'
        : red.gate==='regression-local' && red.message==='node exited with code 2' && red.causes?.length===0
          && authorized('verify-clean-receipt-') ? 'readonly-report'
        : red.gate==='regression-local' && red.causes?.some(c=>c.kind==='clean-diagnose'
          && c.text?.endsWith(' release-single-source')) && authorized('verify-ota-isolation-') ? 'interrupted-child' : '';
      if (!kind) return;
      const before=order.before, a=archive, qa=a.steps.find(s=>s.id==='qa_local'), failed=qa?.fails?.[0];
      const index=rows.findIndex(r=>r.kind==='release-repair-assigned' && r.runId===order.runId && r.anchor===anchor);
      if (index<1) throw Error('缺原单派发时序');
      const job=rows.slice(0,index).findLast(r=>r.runId===order.runId && r.kind==='running');
      if (job?.actor!=='console' || job.project!==order.project || job.taskId!==order.taskId
          || !(job.at<=a.at && a.at<=order.at) || qa?.status!=='error') throw Error('历史失败未绑定原作业');
      const owner='scripts/tenonrail-ci-clean-smoke.cjs', verifier='scripts/tenonrail-evolution-machine.cjs';
      const reportFile=path.join(root,'regression/manifests/ci-clean-smoke.snapshot.json');
      const q=a.qaCoverage, report=q && read(reportFile);
      if (kind!=='interrupted-child' && (qa.fails?.length!==1 || failed.gate!==red.gate))
        throw Error('缺原单唯一失败项');
      if (kind!=='readonly-report' && (q?.head!==order.snapshot || q.productCommit!==order.productHead
          || q.complete!==true || q.failed!==1 || q.diagnostics!==1 || q.uncovered!==0 || q.missingProofs!==0
          || q.reportDigest!==hash(JSON.stringify(report)) || report.suiteResults)) throw Error('缺历史单组原报告');
      const independent=[], commits=git(root,'rev-list','--first-parent','--reverse',before+'..'+tip).split(/\r?\n/);
      let parent=before;
      function take(rel,task) {
        const head=commits.shift();
        if (!head || git(root,'show','-s','--format=%P',head)!==parent || git(root,'diff','--name-only',parent,head)!==rel
            || git(root,'status','--porcelain','--',rel) || !/^100644 blob /.test(git(root,'ls-tree',head,'--',rel))
            || git(root,'diff','--name-only',st.shipReadHead,before,'--',rel)) throw Error('历史交件含非登记改动 '+rel);
        if (task) {
          const receipt=verifierWriter(order,rows,head,rel,task+anchor);
          if (!receipt || !/^[1-9]\d*\t0\t/.test(git(root,'diff','--numstat',parent,head))
              || receipt.at<(independent.at(-1)?.at || order.at)) throw Error('独立升级凭据缺失 '+rel);
          independent.push(receipt);
        }
        parent=head;
        return head;
      }
      function takeSuite(suite,task) {
        const commit=take(suite);
        const [start,end,...extra]=rows.filter(r=>r.taskId===task && r.project===st.project && r.intentId==='machine');
        const readings=rows.filter(r=>r.runId===end?.runId && r.kind==='task-readings');
        const m=readings[0], checks=m?.readings;
        if (extra.length || start?.kind!=='dry' || end?.kind!=='completed' || start.runId!==end.runId || end.exitCode!==0
            || readings.length!==1 || m.path!==suite || m.machine!=='tenonrail-machine-edit' || m.actor!=='console'
            || [start,end].some(r=>r.actor!=='console' || r.machine!=='lib/tenonrail-machine-edit' || r.repairOrder || r.repairDispatch || r.repairPath)
            || !(order.at<=start.at && start.at<=m.at && m.at<=end.at && rows.indexOf(start)<rows.indexOf(m) && rows.indexOf(m)<rows.indexOf(end))
            || checks?.paths!==1 || checks.latestTest!=='clear' || checks.impactIncomplete || !(checks.directChecks>0)
            || !/^[0-9a-f]{7,40}$/.test(checks.sha) || !commit.startsWith(checks.sha)) throw Error('缺独立套件交件 '+suite);
        independent.push(kind==='interrupted-child'
          ? {runId:end.runId,taskId:task,commit,path:suite,at:end.at}
          : {taskId:task,project:order.project,runId:end.runId,commit,path:suite,at:end.at});
        return commit;
      }
      const probe=(command)=>{
        const result=runSnapshot(command);
        if (result.error || result.signal || result.status!==0) throw Error('隔离对照未完成 '+String(result.stderr).slice(0,320));
        return JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1));
      };
      const recipes={
        'silent-assertion'() {
          const name=red.gate.slice(6), suite='regression/local/'+name+'.cjs', diagnostic=report.diagnose?.[0];
          if (q.rail!=='ship' || q.executed<=0 || q.executed+q.reused+q.waived.length!==q.total
              || JSON.stringify(report.fail)!==JSON.stringify([name]) || report.diagnose?.length!==1
              || diagnostic.name!==name || diagnostic.exit!==1 || diagnostic.fails?.length!==0 || diagnostic.initialFails?.length!==0
              || !red.causes?.some(c=>c.kind==='clean-diagnose' && c.text==='[clean-smoke] diagnose '+name+' exit=1'))
            throw Error('原轮缺独立的夜间页底失败报告');
          const suiteHead=takeSuite(suite,'verify-night-surface-'+anchor);
          const assertions=head=>git(root,'show',head+':'+suite).split(/\r?\n/).filter(l=>l.trim().startsWith("pass('"));
          const prior=assertions(order.snapshot), current=assertions(suiteHead);
          if (!prior.length || current.length<=prior.length || prior.some((line,i)=>line!==current[i]))
            throw Error('缺原断言或新增反例');
          take(verifier,'verify-night-replay-');
          const command=['regression/run.cjs','local','--only='+name];
          const label='L2 禁黑页底', black=['夜间个人主页页底是 #1a1a1a',label,'正锁夜间 background: #1a1a1a'];
          return {command,fields:{reportDigest:q.reportDigest},sample(head,fixed) {
            const sample=probe(['-e','const f=require.resolve("./'+suite+'");console.log(JSON.stringify(('+probeNightSurface.toString()+')(f,require(f))))']);
            const expect=(trial,fails)=>trial.asserts===(fixed?current.length:0) && JSON.stringify(trial.fails)===JSON.stringify(fails);
            if (!expect(sample.actual,fixed?[]:[label]) || !expect(sample.withoutCardBlack,[])
                || !expect(sample.override,[label]) || !expect(sample.blackHome,black)) throw Error('卡片与页底正反例不符合原约束');
            if (fixed) {
              if (!measure(command,{name})) throw Error('夜间套件点名复验未通过');
              return {head,ok:true,sample};
            }
            const old=runSnapshot(command);
            const silent=require('./tenonrail-ci-clean-smoke.cjs').silentSuiteFailure(old.stdout,name,old.status);
            if (old.error || old.signal || !silent || old.stdout.split(/\r?\n/).filter(l=>l.startsWith('[regression] suite: ')).length!==1)
              throw Error('旧轮未复现零断言失败');
            return {head,ok:false,silent,sample};
          }};
        },
        'readonly-report'() {
          if (q!==null || failed.message!==red.message || failed.causes?.length!==0 || !job.productChild || !job.repairWriter
              || !rows.some(r=>r.runId===order.runId && r.kind==='release-product-assigned' && r.anchor===job.repairOrder
                 && r.childTaskId===job.productChild && r.at<=job.at)
              || path.basename(job.log)!==job.runId+'-'+job.repairWriter+'.log' || !fs.lstatSync(job.log).isFile())
            throw Error('缺原产品维修续发作业或失败归档');
          const source=fs.readFileSync(job.log,'utf8');
          const coverage=cleanWriteEvidence(source,st.project,path.join(st.shipReadRoot,owner),reportFile);
          if (!coverage) throw Error('未证实完整分组后的主仓只读写入失败');
          take('scripts/tenonrail-console.cjs','verify-resume-guard-');
          take(verifier,'verify-clean-receipt-');
          const command=['-e','('+isolatedCleanReceipt.toString()+')().then(x=>console.log(JSON.stringify(x)))'];
          return {command,fields:{logDigest:hash(source),coverage},intact:()=>fs.readFileSync(job.log,'utf8')===source,
            sample(head,fixed) {
              const test=probe(command);
              if (test.armed!==fixed || ![test.delivery,test.standalone].every(r=>fixed
                ? r.written===6 && r.locked===true && r.interrupted===true
                : r.written===0 && r.code==='EPERM' && r.name==='ci-clean-smoke.snapshot.json')) throw Error('只读报告未取得同例前后对照');
              return {head,...test};
            }};
        },
        'interrupted-child'() {
          const d=interruptedOtaAssertion(red,report);
          if (!d) throw Error('首跑、覆盖或同树诊断未核实');
          const suite='regression/local/'+d.name+'.cjs';
          const harness=takeSuite(suite,'verify-ota-isolation-'+anchor);
          const assertions=head=>{
            const body=git(root,'show',head+':'+suite), start=body.indexOf('async function run()');
            if (start<0) throw Error('原断言入口缺失');
            return body.slice(start);
          };
          if (assertions(harness)!==assertions(st.shipReadHead)) throw Error('原断言发生变化');
          if (commits.length>1) {
            if (git(root,'show',harness+':'+verifier).includes('function workOtaIsolation(')) throw Error('复验器已存在');
            take(verifier,'verify-ota-interruption-');
          }
          const command=['regression/run.cjs','local','--only='+d.name];
          return {command,fields:{reportDigest:q.reportDigest,diagnosis:report.diagnose},sample(head,fixed,evidence) {
            if (!measure(command,d)) throw Error('原发布入口出现可复现的业务失败');
            const sample=probe(['-e','('+isolatedOtaProbe.toString()+')(process.argv[1]).then(x=>console.log(JSON.stringify(x)))',d.scenario]);
            if (!d.labels.every(l=>sample.control.includes('[OK] '+l)) ||
                (!fixed ? sample.ok || sample.launches!==1 || sample.first.length!==1 || sample.first[0]!==d.line
                  || sample.marker.join()!=='[FAIL] sample ·'
                  : !sample.ok || sample.launches || sample.first.length || sample.marker.join()!=='[FAIL] sample · fixture: child unavailable'
                    || sample.rejected.join()!==d.labels.slice(1).map(l=>'[FAIL] '+l).join()
                    || hash(JSON.stringify(sample.control))!==evidence[0].control)) throw Error('中断、断言或取证对照不一致');
            return {head,key,control:hash(JSON.stringify(sample.control)),interruption:'controlled-child-failure',
              ok:sample.ok,first:sample.first,marker:sample.marker,rejected:sample.rejected || []};
          }};
        }
      };
      const recipe=recipes[kind]();
      const commit=take(owner), writer=writerProof(owner,commit,order);
      const end=rows.findLast(r=>r.runId===writer.runId && r.kind==='completed');
      if (commits.length || commit!==tip || end?.repairOrder!==anchor || end.repairDispatch!==order.runId
          || end.repairPath!==owner || end.at<independent.at(-1).at || writer.recheck?.length) throw Error('原单交件未核实');
      if (kind==='interrupted-child') delete independent[0].at; // 旧回执未含此字段，核验后保持原字节。
      return {key,red,name:kind,kind:'historical',writer,independent,...recipe};
    }
    function supervised(order) {
      const rows=book(), tip=git(root,'rev-parse','HEAD');
      if (order.runId!==st.consoleRunId || order.roundId!==st.runId || order.anchor!==anchor
          || order.snapshot!==st.shipReadHead || order.productHead!==st.shipProductHead
          || order.taskId!==st.taskId || order.project!==st.project || order.preset!==st.preset || !eligible(true)
          || order.groups.length!==members.length || members.some(([key],i)=>key!==order.groups[i].key)) {
        return defer('监督施工单不属于当前冻结轮');
      }
      // 在交接原子写入之后、后继起轮之前退出时，恢复仍须复核每笔写者和每一组。
      // 只能重读同一份完整交接，不得覆盖，也不得继续收取新代码。
      const saved=fs.existsSync(path.join(dir,'handoff.json'));
      if (saved) {
        const disk=rhythm.checkedHandoff(dir,{runId:st.runId,consoleRunId:st.consoleRunId,project:st.project,
          taskId:st.taskId,preset:st.preset,originalSnapshot:st.shipReadHead,productHead:st.shipProductHead});
        if (!disk || disk.anchor!==anchor || disk.machineHead!==tip || disk.groups.length!==members.length
            || disk.groups.some(g=>g.before!==order.before || g.commit!==tip || g.producer!=='group-'+anchor+'-proof')) {
          return defer('交接或提交已变，拒绝恢复原单');
        }
      }
      const before=order.before;
      git(root,'merge-base','--is-ancestor',st.shipReadHead,before);
      git(root,'merge-base','--is-ancestor',before,tip);
      const archived=cp.execFileSync('git',['show',before+':docs/plan-exec/发布记录/deploy-runs.jsonl'],
        {cwd:root,windowsHide:true,encoding:'utf8',maxBuffer:64*1024*1024}).trim().split(/\r?\n/).filter(Boolean)
        .map(row=>JSON.parse(row)).filter(row=>row.runId===st.runId);
      const a=archived[0], q=a?.qaCoverage;
      if (archived.length!==1 || a.ok!==false || a.consoleRunId!==order.runId || a.taskId!==order.taskId
          || a.project!==order.project || a.shipIdentity?.snapshotHead!==order.snapshot || a.shipIdentity?.productHead!==order.productHead)
        throw Error('交件与原轮归档不符');
      const reportFile=path.join(root,'regression/manifests/ci-clean-smoke.snapshot.json');
      const legacy=legacyCase(order,rows,tip,a);
      const writers=[];
      let parent=before;
      if (legacy) {
        writers.push(legacy.writer);
        parent=tip;
      }
      if (child) {
        const cycle=order.groups.some(g=>g.check==='dependency-cycle-growth')
          && order.groups.every(g=>['dependency-cycle-growth','cut-quality-baseline'].includes(g.check));
        // productRepairFor 已按原派发、独立升级、双人复审、两相凭据及唯一产品增量复核子单。
        const probes=rhythm.isProbeGroup(order.groups) && members.length===1 && rhythm.missingProbeNames(members[0][1]).length>0;
        const timing=rhythm.isTimingGroup(order.groups) && child.migrations && members.length===order.groups.length;
        if (!cycle && !probes && !timing) throw Error('产品子单不能代替机器施工');
        parent=tip;
      }
      if (!child && !legacy) for (const commit of git(root,'rev-list','--first-parent','--reverse',before+'..'+tip).split(/\r?\n/).filter(Boolean)) {
        const rel=git(root,'diff','--name-only',parent,commit);
        if (!releaseRepairPath(rel) || git(root,'show','-s','--format=%P',commit)!==parent
            || !/^100644 blob /.test(git(root,'ls-tree',commit,'--',rel))
            || !git(root,'ls-tree',before,'--',rel) || git(root,'status','--porcelain','--',rel)) {
          throw Error('存在未归属本单的提交或改件 '+commit.slice(0,12));
        }
        const proof=writerProof(rel,commit,order);
        const ended=rows.findLast(r=>r.runId===proof.runId && require('./lib/tenonrail-console-bus.cjs').writerSubmitted(r,rows));
        if (ended?.repairOrder!==anchor || ended.repairDispatch!==st.consoleRunId || ended.repairPath!==rel
            || ended.at<order.at || writers.some(w=>w.runId===proof.runId)) throw Error('提交缺原派发施工单 '+rel);
        writers.push(proof);
        parent=commit;
      }
      if ((!writers.length && !child) || parent!==tip || !isPinned(tip)) throw Error('尚无连续的直写者提交');
      const claimed=rows.findLast(r=>r.runId===st.consoleRunId && r.kind==='running');
      if (claimed?.repairWriter!==(child?.childRunId || writers.at(-1)?.runId) || claimed?.repairOrder!==anchor) throw Error('未认领最后一笔交件');
      const checks=legacy ? [legacy] : members.map(([key,red])=>{
        const name=red.step==='qa_local' ? /^suite:([a-z0-9][a-z0-9-]*)$/.exec(red.gate)?.[1]
          : diagnoseReleaseRed(red).check==='ship-ready-spec-lock' ? 'ship-spec-lock' : '';
        if (name) return {key,red,name,command:['regression/run.cjs','local','--only='+name]};
        if (frozenVersionFailure(red)) return {key,red,name:'冻结版本',command:SHELL_INPUT_VERIFY,kind:'shell'};
        if (diagnoseReleaseRed(red).check==='cut-quality-baseline')
          return {key,red,name:'质量棘轮',command:['scripts/tenonrail-quality-scan.cjs','--all','--strict'],kind:'quality'};
        const stage=apkInputFailure(red);
        if (stage) return {key,red,stage,name:'apk-'+stage,command:APK_INPUT_VERIFY};
        const probe=counterproofCheck(red);
        if (probe) return {key,red,...probe};
        throw Error('缺少原步骤独立复验入口 '+red.step+' / '+red.gate);
      });
      const tested=checks.filter(c=>!c.kind && !c.stage);
      let report;
      if (tested.length && hasDetails(order.snapshot)) {
        const qa=tested.filter(c=>c.red.step==='qa_local');
        // 单独步骤可直接返回完整断言。经过 clean 的失败必须核回本轮同源首跑和点名结果。
        if (qa.length) {
          report=read(reportFile);
          validateReplayCoverage(q,report,order,qa);
          if (q.firstEvidence || q.firstEvidenceError) for (const c of qa) {
            const first=archivedFirstFailure(a,order,c.name);
            if (!first.known) throw Error(c.name+' 首跑原因未知，'+first.why);
          }
        }
        // 普通修复不得改动验收件。已验产品子单只允许登记本刀新增锁。
        const parser='scripts/tenonrail-ci-clean-smoke.cjs';
        if (git(root,'status','--porcelain','--',parser)) throw Error('逐套凭据解析器有未提交修改');
        const inputs=[parser,'regression/lib/suite-runner.cjs', ...tested.map(c=>'regression/local/'+c.name+'.cjs')];
        if (!child) inputs.push('regression/run.cjs');
        if (q?.firstEvidence) inputs.push('scripts/lib/tenonrail-suite-evidence.cjs','scripts/lib/tenonrail-redact.cjs');
        for (const rel of inputs) {
          const key=git(root,'rev-parse',order.snapshot+':'+rel);
          const suite=tested.find(c=>rel==='regression/local/'+c.name+'.cjs');
          const upgrade=suite && child?.migrations?.[suite.name];
          if (upgrade){
            const digest=head=>hash(cp.execFileSync('git',['--no-replace-objects','show',head+':'+rel],{cwd:root,windowsHide:true,encoding:'utf8'}).replace(/\r\n/g,'\n'));
            if(digest(order.snapshot)!==upgrade.from || digest(tip)!==upgrade.to || !suite.origin ||
                !Number.isSafeInteger(upgrade.asserts) || upgrade.asserts<suite.origin.asserts)
              throw Error('独立套件升级证据不符 '+rel);
            suite.upgrade=upgrade;
          }else if (!/^[a-f0-9]{40}$/.test(key) || key!==git(root,'rev-parse',tip+':'+rel)) throw Error('套件或执行器已被替换 '+rel);
        }
        if (!hasDetails(tip)) throw Error('修后运行器缺逐套明细');
      }
      // 此处使用的反证和执行器须与原轮逐字相同，禁止把改判据、改执行器或跳过反证当成修复。
      const counterproofs=checks.filter(c=>c.kind==='counterproof');
      for (const c of counterproofs) {
        for (const file of [c.file,c.command[0]]) {
          const first=git(root,'rev-parse',st.shipReadHead+':'+file);
          if (!first || first!==git(root,'rev-parse',tip+':'+file)) throw Error('反证件或执行器已被替换 '+file);
        }
      }
      const failures=[],evidence=[];
      for (const [head,expected] of [[st.shipReadHead,false],[tip,true]]) {
        discardSnapshot();
        mountForVerification(head,expected?productTip:st.shipProductHead);
        for (const d of checks) {
          observedFailures.length=0;
          try {
            if (legacy) { evidence.push(legacy.sample(head,expected,evidence)); continue; }
            let ok;
            if (d.kind==='counterproof') {
              const sample=counterproofResult(d,runSnapshot(d.command,300000));
              observedFailures.push(...sample.failures);
              ok=sample.ok;
            } else if (d.kind) {
              const result=runSnapshot(d.command,240000);
              const lines=(String(result.stdout)+'\n'+String(result.stderr)).split(/\r?\n/);
              const green=d.kind==='shell' ? '[OK] 冻结版本已核对 '+head+' '+st.shipProductHead : '[OK] 代码质量棘轮：未下降';
              const errors=lines.filter(s=>s.startsWith('[FAIL] '));
              if (!result.error && result.status===0 && !errors.length && lines.includes(green)) ok=true;
              else if (!result.error && result.status===1 && errors.some(s=>d.red.causes?.some(c=>typeof c.text==='string'
                && (d.kind==='shell'?s==='[FAIL] '+c.text : s.startsWith('[FAIL] 基线未随质量上升更新') && c.text.includes(s))))) {
                observedFailures.push(...errors);
                ok=false;
              } else throw Error('原预检未得到确定结果');
            } else ok=verify(d,!expected);
            if (!expected && !ok && !d.kind && !d.stage && !matchesReleaseAssertions(d.red,d.name,observedFailures)) {
              throw Error('同套件复跑未命中完整的原失败断言');
            }
            const result=(!d.kind && !d.stage) ? measuredSuite : undefined;
            if (result) {
              if (!expected) d.beforeResult=result;
              else if (ok && !suiteReplayCheck(d.red,d.name,d.beforeResult,result,d.origin,d.upgrade))
                throw Error('同例复验缺原断言、计数变化或归属不符');
            }
            if (ok!==expected) failures.push(d.name+(expected?' 修后仍红':' 原红未复现'));
            else evidence.push({head,...(child?{product:mat.productSha}:{}),key:d.key,ok,observed:hash(JSON.stringify(observedFailures)),
              ...(result?{suiteResult:result}:{}),...(d.upgrade?{reviewedTransition:d.upgrade}:{})});
          } catch(error) { failures.push(d.name+' '+String(error.message).split('\n')[0]); }
        }
      }
      const rechecked=[...new Set(writers.flatMap(w=>w.recheck || []))];
      for (const name of rechecked) {
        if (checks.some(c=>c.name===name && !c.kind && !c.stage)) continue;
        try {
          observedFailures.length=0;
          if (!verify({name})) {
            const reason=require('./lib/tenonrail-redact.cjs').redact(observedFailures[0] || '').replace(/^\[FAIL\]\s*/,'').slice(0,150);
            failures.push(name+' 影响复验仍红'+(reason?'（'+reason+'）':''));
          }
        } catch (error) { failures.push(name+' 影响复验未确认 '+String(error.message).split('\n')[0]); }
      }
      discardSnapshot();
      if (failures.length) throw Error(failures.join('、'));
      const verifiedAtOrigin=originImpact(root,product,rechecked);
      if (!eligible(saved) || !isPinned(tip)) throw Error('复验后原任务或双仓提交已变化');
      if ((report || legacy?.fields.reportDigest) && hash(JSON.stringify(read(reportFile)))!==q.reportDigest
          || legacy?.intact && !legacy.intact()) throw Error('原轮证据在复验期间变化');
      const producer='group-'+anchor+'-proof';
      const proof={anchor,origin:st.runId,product:st.shipProductHead,before,commit:tip,
        groups:checks.map(d=>d.key),writers,
        ...(legacy?{independent:legacy.independent,...legacy.fields}:{}),...(report?{reportDigest:q.reportDigest}:{}),
        evidence,...(child?{productRepair:child}:{}),...(rechecked.length?{rechecked}:{}),
        ...(verifiedAtOrigin.length?{verifiedAtOrigin}:{})};
      write(path.join(dir,producer+'.json'),proof);
      for (const d of checks) proofs.set(d.key,{key:d.key,anchor,actions:['监督交件已同例复验 '+d.name],
        proof:{before,commit:tip,producer,proofDigest:hash(JSON.stringify(proof)),gate:d.red.gate,command:d.command}});
      return rhythm.dispatchFailedRound(st,{readProof:key=>proofs.get(key),...(child?{productRepair:child}:{})});
    }
    if (!fixture) {
      const original=book().find(r=>r.runId===st.consoleRunId && r.kind==='release-repair-assigned' && r.roundId===st.runId);
      if (members.length===1 && inferred.length===1 && inferred[0].name==='contract-registry') {
        try { return workContract(original,inferred[0]); }
        catch (error) { return assign('契约复验未通过：'+String(error.message).split('\n')[0],original); }
      }
      const cause=members.length===1 && movedAnchorCause(members[0][1]);
      if (cause && inferred.length===1) {
        try { return workMovedNumber(original,cause); }
        catch (error) { return assign('行号复验未通过：'+String(error.message).split('\n')[0],original); }
      }
      if (original) {
        try { return supervised(original); }
        catch (error) { return assign('交件未通过，保留原单。'+String(error.message).split('\n')[0],original); }
      }
    }
    for (const descriptors of groups.values()) {
      observedFailures.length=0;
      try { workGroup(descriptors); }
      catch (error) {
        const producer=descriptors[0].scope ? 'localRepairScope' : 'tenonrail-domain-deps';
        pending.push(descriptors.map(d=>d.name).join(',')+' / '+producer+' / '+String(error.message).split(/\r?\n/)[0]);
      }
      finally { discardSnapshot(); }
    }
    for (const {key,red} of shellReplays) {
      // Bind the current read-only verifier to the failed pair. Never run a whole preflight or bump here.
      try {
        const file=path.join(dir,key+'.shell-replay.json');
        const verifier=path.join(root,SHELL_INPUT_VERIFY[0]);
        const head=git(root,'rev-parse','HEAD');
        if (!fs.existsSync(file)) {
          if (!isPinned(head) || git(root,'status','--porcelain','--',SHELL_INPUT_VERIFY[0],'scripts/lib/tenonrail-shell-version.cjs'))
            throw Error('复核程序有未提交改动');
          const result=cp.spawnSync(process.execPath,[verifier,...SHELL_INPUT_VERIFY.slice(1)],{cwd:root,timeout:60000,
            windowsHide:true,encoding:'utf8',env:{...verificationEnv,TENONRAIL_SHIP_READ_HEAD:st.shipReadHead,
              TENONRAIL_SHIP_READ_PRODUCT_HEAD:st.shipProductHead}});
          const lines=(String(result.stdout)+'\n'+String(result.stderr)).split(/\r?\n/);
          if (!isPinned(head) || result.error) throw Error('冻结版本复验未完成');
          const status=result.status===0 && lines.includes('[OK] 冻结版本已核对 '+st.shipReadHead+' '+st.shipProductHead)
            ? 'not-reproduced' : result.status===1 && (red.causes||[]).some(c=>lines.includes('[FAIL] '+c.text))
              ? 'reproduced' : 'inconclusive';
          write(file,{key,anchor,machineHead:st.shipReadHead,productHead:st.shipProductHead,verifier:head,status});
        }
        const replay=read(file);
        if (replay.key!==key || replay.anchor!==anchor || replay.productHead!==st.shipProductHead ||
            replay.machineHead!==st.shipReadHead) throw Error('冻结版本复验身份不符');
        pending.push('preflight / 冻结版本 '+replay.status+'，尚缺同轮修复凭据');
      } catch (error) {pending.push('preflight / '+error.message.split('\n')[0]);}
    }
    for (const {key,red,stage} of apkReplays) {
      const file = path.join(dir,key+'.apk-replay.json');
      try {
        if (!fs.existsSync(file)) {
          mat=snapshot.materialize({root,purpose:'verification',sha:st.shipReadHead,productSha:st.shipProductHead,
            runId:'evolution-apk-'+crypto.randomUUID()});
          if(!mat.ok || mat.sha!==st.shipReadHead || mat.productSha!==st.shipProductHead || !mat.wt
              || fs.realpathSync(mat.wt)===fs.realpathSync(root)) throw Error('APK 复验缺原轮双树');
          const {command,pageOnly,status}=inspectApk(red,true);
          const launchers=[];
          const candidates=!pageOnly && status==='reproduced' ? apkImports(git(root,'show',st.shipReadHead+':scripts/ship-native-app.cjs'))
            .filter(rel=>isolateCliSetup(git(root,'show',st.shipReadHead+':'+rel),()=>launchers.push(rel))) : [];
          write(file,{key,anchor,stage,status,machineHead:mat.sha,productHead:mat.productSha,candidates,command,pageOnly,
            ...(launchers.length?{launchers}:{})});
        }
        const receipt=read(file);
        if (receipt.key!==key || receipt.anchor!==anchor || receipt.stage!==stage
            || receipt.machineHead!==st.shipReadHead || receipt.productHead!==st.shipProductHead) {
          throw Error('APK 复验回执与原轮不符');
        }
        if (receipt.pageOnly) {
          pending.push('原页面构建单步 '+receipt.status+'，未取得整套 APK 修复凭据');
          continue;
        }
        if (receipt.status==='reproduced' && receipt.launchers?.length) {
          pending.push('apk_build / '+stage+' 原红已复现，须分别核对父进程和复核子进程的冻结环境：'+receipt.launchers.join('、'));
          continue;
        }
        if (receipt.status==='reproduced' && receipt.candidates?.length===1) {
          inferred.push({key,red,stage,name:'apk-'+stage});
          continue;
        }
        pending.push('apk_build / '+stage+' '+({reproduced:'原红已复现',
          'not-reproduced':'隔离复跑未复红','different-cause':'同阶段仍红，红因未匹配',inconclusive:'复验未取得确定结果'}[receipt.status] || '回执状态不明')+'，缺修复提交');
      } catch(error) { pending.push('apk_build / '+stage+'：'+String(error.message).split(/\r?\n/)[0]); }
      finally { discardSnapshot(); }
    }
    if (inferred.length) {
      const hearts=!fixture && inferred.length===members.length && inferred.every(d=>
        ['draft-literal','draft-literal-drift'].includes(diagnoseReleaseRed(d.red).check));
      try { if (hearts) workHearts(); else workInferred(); }
      catch (error) { pending.push(inferred.map(d=>d.name).join(',')+' / '+String(error.message).split(/\r?\n/)[0]); }
      finally { discardSnapshot(); }
    }
    if (pending.length) return assign('仍待修复：'+pending.join('；'));
    if(groups.size>1 && !inferred.length) {
      const head=git(root,'rev-parse','HEAD');
      mat=snapshot.materialize({root,purpose:'verification',sha:head,productSha:st.shipProductHead,runId:'evolution-final-'+crypto.randomUUID()});
      if(!mat.ok || mat.sha!==head || mat.productSha!==st.shipProductHead || !mat.wt
          || fs.realpathSync(mat.wt)===fs.realpathSync(root)
          || available.some(d=>!verify(d)) || !isPinned(head)) throw Error('合并后的冻结双树未通过全部原判据');
    }
    return rhythm.dispatchFailedRound(st,{...opts,readProof:key=>proofs.get(key)});
  } catch(error) {
    return {...signed,why:signed.why+'；原轮修复保留：'+String(error.message).split(/\r?\n/)[0].slice(0,160)};
  } finally {
    if (mat?.wt) (opts.snapshot || require('./lib/tenonrail-ship-read-snapshot.cjs')).teardown({root,wt:mat.wt});
  }
}

function authorizedRelease() {
  const gate = require('./lib/tenonrail-console-gate.cjs');
  let action;
  try { action=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || ''); } catch { return ''; }
  if (!Array.isArray(action?.args) || action.machine!=='tenonrail-release-auto') return '';
  const grant=gate.verify(process.env,'release-auto');
  const bound=gate.verifyAction(ROOT,'tenonrail-release-auto',action.args);
  return grant.ok && bound.ok && grant.runId===bound.runId ? grant.runId : '';
}

const APK_INPUT_VERIFY = ['scripts/ship-native-app.cjs','--verify-apk-inputs'];

function apkInputFailure(red) {
  if (red.step!=='apk_build' || red.gate!=='(step)') return '';
  const markers=(red.causes || []).filter(c=>/^APK inputs failed/.test(c.text));
  if (markers.length) {
    if (markers.length!==1 || markers[0].kind!=='assert-fail') return '';
    const stage=/^APK inputs failed: (version|bundle)$/.exec(markers[0].text)?.[1];
    return stage==='version' && pageInputFailure(red) ? '' : stage || '';
  }
  if (pageInputFailure(red) && red.causes.every(c=>pageInputFailure({...red,causes:[c]}))) return 'bundle';
  return '';
}

// Probe the legacy page producer only for the original red. Success must come
// from both APK inputs, including the version check, on the repaired pair.
function apkInputVerdict(red,result,{original=false,pageOnly=false}={}) {
  const stage=apkInputFailure(red);
  if (!stage || result.error || result.signal || (pageOnly && (!original || stage!=='bundle'
      || red.causes.some(c=>/^APK inputs failed/.test(c.text))))) return 'inconclusive';
  const lines=(String(result.stdout || '')+'\n'+String(result.stderr || '')).split(/\r?\n/);
  const causes=require('./lib/tenonrail-red-causes.cjs').extractCauses(lines);
  const success=lines.filter(line=>line==='[OK] APK inputs verified').length;
  if (lines.some(line=>/\[BLOCKED\]/.test(line))) return 'inconclusive';
  if (result.status===0) {
    if (causes.length || lines.some(line=>line.includes('[FAIL]'))) return 'inconclusive';
    const green=pageOnly ? !success && lines.some(line=>/^\[OK\] page build id \S+ mirror a=\d+ b=\d+ c=\d+/.test(line))
      : success===1;
    return green ? 'not-reproduced' : 'inconclusive';
  }
  const marker='APK inputs failed: '+stage;
  const markers=lines.filter(line=>line.includes('APK inputs failed'));
  if (result.status!==1 || success || (pageOnly ? markers.length : markers.length!==1 || markers[0]!=='[FAIL] '+marker))
    return 'inconclusive';
  const roots=rows=>new Set(rows.filter(c=>c.text!==marker).map(c=>{
    const rel=c.kind==='assert-fail' && pageCopyIdentity(c.text);
    return JSON.stringify(rel ? ['page-copy',rel] : ['cause',c.kind,c.text]);
  }));
  const expected=roots(red.causes), observed=roots(causes);
  return expected.size && expected.size===observed.size && [...expected].every(key=>observed.has(key))
    ? 'reproduced' : 'different-cause';
}

const SHELL_INPUT_VERIFY=['scripts/tenonrail-deploy-preflight.cjs','--verify-frozen-shell'];
function frozenVersionFailure(red) {
  return red.step==='preflight' && red.gate==='(step)' && (red.causes||[]).some(c=>
    c.kind==='preflight-blocker' && /冻结提交内 Gradle 和 PHP 壳号不同|冻结提交无法解析壳号|拆仓预检缺少独立产品冻结提交/.test(c.text));
}

// Older build jobs did not print the version/bundle marker. Only the specific page diagnostics qualify.
function pageCopyIdentity(text) {
  const match=/^EPERM: operation not permitted, open '.*\/\.build\/page\/run-[\w-]+\/canonical\/([^']+)'$/.exec(String(text || '').replace(/\\/g,'/'));
  return match && !match[1].split('/').some(p=>!p || p==='.' || p==='..' || p.includes(':')) ? match[1] : '';
}

function pageInputFailure(red) {
  if (red.step!=='apk_build' || red.gate!=='(step)') return '';
  for (const c of red.causes||[]) {
    if (c.kind!=='assert-fail') continue;
    if (pageCopyIdentity(c.text)) return 'copy';
    if (/^page build verify failed mirror=false manifest=true\s+\[[^\]]*\bdiff(?:AB|AC|BC)=[^\]]+\]$/.test(c.text)) return 'mirror';
  }
  return '';
}

function diagnoseReleaseRed(red) {
  const name = /^suite:([a-z0-9][a-z0-9-]*)$/.exec(red.gate)?.[1];
  const counterproof = red.gate === 'counterproof-all' && (red.causes || []).find(
    cause => cause.kind === 'counterproof-red' && /^_[a-z0-9-]+-counterproof\.cjs$/.test(cause.text));
  const verify = frozenVersionFailure(red) ? [process.execPath,...SHELL_INPUT_VERIFY]
    : apkInputFailure(red) ? [process.execPath, ...APK_INPUT_VERIFY]
    : name ? [process.execPath, 'regression/run.cjs', 'local', '--only=' + name]
    : counterproof ? [process.execPath, 'scripts/tenonrail-counterproof-all.cjs', '--only=' + counterproof.text] : [];
  // Archives project causes to strings. Keep the projected text for diagnosis
  // only. The execution gates above still require their typed original proofs.
  const evidence = [red.step, red.gate, red.message,
    ...(red.causes || []).map(cause=>typeof cause==='string'?cause:cause?.text)].filter(Boolean);
  const diagnosis = require('./lib/tenonrail-evolution-diagnose.cjs').diagnose({ ...red, blob: evidence.join(' | ') });
  const report={step:red.step,gate:red.gate,evidence,verify,mode:diagnosis.mode,
    confidence:diagnosis.confidence,why:diagnosis.why,owner:diagnosis.plan?.file || ''};
  // These are evidence owners, never permission to edit a file or a product.
  const machine=(owner,why,also=[])=>({...report,owner,also,mode:'logic',confidence:'mid',why});
  const probe=counterproofCheck(red);
  if (probe) {
    // 提示原件及已知受测实现，实际写入权限仍由原派单独立判定。
    const prefix=probe.name==='_ota-keepset-refresh-counterproof.cjs'
      && probe.failures.some(line=>line.startsWith('C16 前缀保护') && line.includes('cross_channel'));
    return {...machine(prefix?'scripts/ota-oss-pack.cjs':probe.file,
      prefix?'核对引用候选、在用前缀和可退役集合，保护在途修订':'对照原反证触及的产生端，保留原判据',
      prefix?[probe.file]:[]),check:'counterproof-assertion',verify:[process.execPath,...probe.command]};
  }
  // ship_ready runs this independent contract itself. This is a diagnostic
  // recheck only. Never convert the step to qa_local or grant changes to tests.
  if (red.step==='ship_ready' && red.gate==='(step)' && (red.causes||[]).some(
      cause=>cause?.kind==='assert-fail' && /^ship-spec-lock[：:]\s*\S/.test(cause.text))) {
    return {...machine('regression/local/ship-spec-lock.cjs','独立重放就绪门规范断言，核对实际行为',
        ['scripts/tenonrail-ship-ready.cjs']),check:'ship-ready-spec-lock',
      verify:[process.execPath,'regression/run.cjs','local','--only=ship-spec-lock']};
  }
  if (frozenVersionFailure(red)) return machine('scripts/tenonrail-deploy-preflight.cjs','按冻结的机器与产品提交分别复核版本锁及产品壳号',['scripts/lib/tenonrail-shell-version.cjs']);
  const page=pageInputFailure(red);
  if (page==='copy') return machine('scripts/tenonrail-page-build.cjs','核对构建副本可写性及原件只读属性');
  if (page==='mirror') return machine('scripts/tenonrail-page-build.cjs','比较镜像清单与构建入口冻结环境',['scripts/tenonrail-ship-ready.cjs']);
  const text=evidence.join('\n');
  if (red.step==='preflight' && red.gate==='(step)' && (red.causes||[]).some(cause=>
      (typeof cause==='string' || cause?.kind==='preflight-blocker') &&
      /质量棘轮红[^\n]*\[FAIL\] 基线未随质量上升更新[：:](?:content|mobile|api|includes)\//.test(typeof cause==='string'?cause:cause.text))) {
    return {...machine('scripts/tenonrail-quality-scan.cjs','逐件核对产品提交和质量基线，只允许本刀已核实的质量改善跟账，原冻结树只读',
        ['scripts/lib/tenonrail-plan-commit.cjs','scripts/lib/tenonrail-quality-metrics.cjs']),check:'cut-quality-baseline',
        verify:[process.execPath,'scripts/tenonrail-quality-scan.cjs','--all','--strict']};
  }
  if (red.step==='qa_local' && name==='auth-roundtrip-segments' && red.causes?.length===1
      && red.causes[0].kind==='assert-fail' && /^\[suite auth-roundtrip-segments\] N2 该绿：每一处抬 _loadToken 都同拍公布袋/.test(red.causes[0].text))
    return {...machine('scripts/tenonrail-chain-run.cjs','追溯原刀引入的在途取消路径，先验证统一加载登记与真实结算，再按原单交回双人复审的唯一改动'),
      check:'load-mark-cancellation'};
  if (red.step==='qa_local' && name==='accept-req-gate' && require('./tenonrail-evolution-rhythm.cjs').missingProbeNames(red).length)
    return {...machine('scripts/tenonrail-chain-run.cjs','按原刀父子树核实登记探针缺失，产品只经原单子任务交回，保留原判据和双树复验'),
      check:'missing-registered-probe'};
  if (red.step==='qa_local' && name==='version-lists-recursion'
      && /现网基线闸为绿（(?:修法：node scripts\/tenonrail-island-onboard\.cjs --write|(?:compatibility|unregisteredUsed|missingList|memberMissing|doubleOwner) )/.test(text))
    return {...machine('scripts/lib/tenonrail-version-lists.cjs','复验原冻结清单的缺件、双归属、未登记及兼容声明，先核对应加载次序和接替脚本',
      ['scripts/lib/tenonrail-knife-machine.cjs','regression/manifests/version-lists-compat.json']),check:'startup-list-ownership'};
  if (red.step==='qa_local' && name==='dep-graph'
      && /棘轮：五格读数不超基线（(?:sccNodes|maxScc)=\d+ vs 基线 \d+：超过基线/.test(text)) {
    return {...machine('scripts/tenonrail-dep-graph.cjs','核对产品提交前后的读写关系和强连通分量，产品消环须走写稿落刀，禁止自动抬高基线',
        ['scripts/lib/tenonrail-knife-machine.cjs','regression/local/dep-graph.cjs']),check:'dependency-cycle-growth'};
  }
  if (name==='selfcheck-outside') {
    const files=[...new Set([...text.matchAll(/\b(scripts\/(?:lib\/)?tenonrail-[a-z0-9-]+\.cjs)（exit=\d+，\d+ 红）/g)].map(m=>m[1]))];
    if (files.length===1) return machine(files[0],'按原联接树复核失败的册外自检');
  }
  if (red.step==='qa_local' && name==='tenonrail-package'
      && /\[suite tenonrail-package\] (?:\[接管\] )?Cannot find module ['"]\.\/tenonrail-[\w-]+\.cjs['"]/.test(text))
    return {...machine('scripts/tenonrail-package.cjs','核对签名清单与安装后的依赖，复验接管和项目造影',
      ['scripts/lib/tenonrail-project-imaging.cjs','regression/local/tenonrail-package.cjs']),check:'package-install-dependency-gap'};
  if (red.step==='qa_local' && name==='shell-fingerprint-gate' && /预检只核冻结版本，不能再升一次号/.test(text))
    return {...machine('regression/local/shell-fingerprint-gate.cjs','核对冻结双提交的实参和预检行为，保留二次升号反例',
      ['scripts/tenonrail-deploy-preflight.cjs','scripts/lib/tenonrail-shell-version.cjs']),check:'frozen-shell-contract'};
  const moved=movedAnchorCause(red);
  if (moved) return {...machine('scripts/lib/tenonrail-draft-fill-heart.cjs','按原产品刀唯一同文移动核验正锁行号',
    [moved.rel,'regression/local/heart-anchor-fresh.cjs']),check:'draft-anchor-moved'};
  if (red.step==='qa_local' && (name==='heart-drift' || name?.endsWith('-heart'))) {
    // 复用原组复验命令。总检只提示其点名的来源，绝不据此准许改写判据或产品。
    const cited=(red.causes || []).map(c=>typeof c==='string'?c:c?.text || '')
      .map(v=>v.replace(/^断言红[：:]\s*/,'')).filter(v=>v.startsWith('[suite '+name+'] '));
    const valid=f=>f && path.posix.normalize(f)===f && require('./lib/tenonrail-product-surface.cjs').isDraftProductPath(f);
    if (name==='heart-drift') {
      const suites=new Set();
      for (const line of cited) {
        if (!line.includes('正向锁点名的字面都还在现网')) continue;
        for (const hit of line.matchAll(/(?:^|[\s、；])([a-z0-9][a-z0-9-]*-heart\.cjs) → ([\w./-]+) 缺「/g))
          if (valid(hit[2])) suites.add('regression/local/'+hit[1]);
      }
      if (suites.size) return {...machine('scripts/lib/tenonrail-draft-fill-heart.cjs',
        '按漂移总检点名的原套件和相同文件核对前像，复验原套件及总检，禁止按行号抄写现状',
        [...suites,'regression/local/heart-drift.cjs']),check:'draft-literal-drift'};
    } else if (cited.some(v=>valid(/^\[suite [a-z0-9-]+\] ([\w./-]+):[1-9]\d* 仍有现网原文（负锁）$/.exec(v)?.[1]))) {
      return {...machine('scripts/lib/tenonrail-draft-fill-heart.cjs',
        '核对原稿是否有真实施工块、同任务撤稿和替换凭据，区分已撤回的原文与仍应保留的行为',
        ['regression/local/'+name+'.cjs','scripts/tenonrail-chain-run.cjs']),check:'draft-literal'};
    }
  }
  if (name && name.endsWith('-heart') && /替换锚符合开刀相位/.test(text))
    return {...machine('scripts/lib/tenonrail-draft-fill-heart.cjs','核对原稿交付、施工和归档凭据，产品路径不能证明已施工',
      ['scripts/tenonrail-drafts-archiver.cjs']),check:'draft-phase'};
  if (name && /焊套件同时挂 run\.cjs|套件登记.*运行入口/.test(text))
    return machine('regression/local/'+name+'.cjs','检查实际套件清单和挂载，不以私有函数名推断',['scripts/lib/tenonrail-draft-fill-heart.cjs']);
  return report;
}

module.exports = {
  pressureEvent,pressureStatus,apkInputVerdict,
  workflowFault, workflowEvent, restoreWorkflowDelivery, workflowRepair, pendingWorkflow,
  repairCutHearts, releaseCutInput, originImpact, archivedFirstFailure, validateReplayCoverage, suiteReplayCheck, matchesReleaseAssertions, releaseRepairPath, repairImpact, repairGeneratedRelease, diagnoseReleaseRed, proposeLocalExpression, applyLocalExpression, matchesLocalRepair,
  draftPlanLib: require('./lib/tenonrail-evolution-draft-plan.cjs'),
  gapLib: require('./lib/tenonrail-evolution-gap.cjs'),
  GREEN: GREEN, RED: RED, GRAY: GRAY,
  signalText: signalText,
  triage: triage,
  fingerprint: fingerprint,
  readLedger: readLedger,
  appendEvent: appendEvent,
  seenHealed: seenHealed,
  roundLimitReached: roundLimitReached,
  decide: decide,
  readChainReds: readChainReds,
  readChainRedsWithMeta: readChainRedsWithMeta,
  signalsToReds: signalsToReds,
  ledgerOpts: ledgerOpts,
  catchNewReds: catchNewReds,
  statusReport: statusReport,
  selfCheck: selfCheck,
};

if (require.main === module) main();
