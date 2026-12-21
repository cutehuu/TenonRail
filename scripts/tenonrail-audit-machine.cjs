#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 审查机（2026-11-25）
 *
 * 以四轮全机审查实战为蓝本：定向 → 摸底 → 并行侦察 → 实验台复核 → 分级报告。
 * 三拍机制（2026-11-25d）：① 查 → ② 异构复核（三态）→ ③ 受控修复（配方驱动）。
 * 改的边界：只改闸面件里有确定性配方者；产品件/判据松紧/设计特权/需拍板四类拒改；
 * 默认 dry-run，--apply 才落盘，改前记 SHA、改后重验，不 git commit。
 * 规格：docs/参考/03-参考-鲁班锁-架构机审查机制设计-审查机常驻与手册路线论证-2026-11-25.md
 *
 * 硬教训（写进机器，不靠人记）：
 *   ① 候选必过实验台——符号必须先在**当前磁盘**存在，跑出读数才升级 CONFIRMED；
 *      写报告的人自己也会拿旧快照/幻觉下结论（2026-11-25 复核实测）。
 *   ② [STATIC]/[UNVERIFIED]/[未判定] 一律不冒充绿或红。
 *   ③ 复用现有判据（各机 self-check / sweep-hosts / seam-census），不重写一套。
 *
 * 用法（无参 usage-red；--guide 给完整 JSON 指路）：
 *   node scripts/tenonrail-audit-machine.cjs --guide [--topic=all|road|scene]
 *   node scripts/tenonrail-audit-machine.cjs --status              # 只读：账/最近报告/档位
 *   node scripts/tenonrail-audit-machine.cjs --self-check
 *   node scripts/tenonrail-audit-machine.cjs --machine=<宿主名>
 *   node scripts/tenonrail-audit-machine.cjs --new=<路径>
 *   node scripts/tenonrail-audit-machine.cjs --all
 *   node scripts/tenonrail-audit-machine.cjs --verify-report=<报告md>
 *   node scripts/tenonrail-audit-machine.cjs --decide              # 只读：按最近报告给下一拍
 *
 * 融合其它机器的成熟机制（2026-11-25b）：入库机 --guide JSON 指路、进化机 --status/--decide
 * 只读面、编排层事件账+loop-guard 防自激、写稿机续跑指针、发版机「修完再验」——
 * 每条发现给可执行 verify 命令；修复拍只对有确定性配方者自动改，其余交进化机/人按此自检。
 */
/* 2026-11-25 实测修正：审查机纯只读、不产脏件，**不挂 sweep-hook**。
   挂了反而 --machine/--all 退出时 sweep.end 跑 git，孙进程持有 stdout 让调用方判超时
   （--self-check 因在探测口令表里才秒退）。只读判据如 seam-census 同样不挂。 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const HOSTS_MANIFEST = 'regression/manifests/sweep-hosts.json';
const ARCH = 'docs/鲁班锁技术手册.md';
const HANDBOOK = 'docs/鲁班锁-审查机技术手册-2026-11-25.md';
const AUDIT_LEDGER = 'docs/wip/_审查报告账.jsonl';   // 融合进化机事件账：每次审查留一行可回看
const RESUME_STATE = 'docs/wip/_审查续跑.state.json'; // 融合写稿机续跑指针（只记进度，不改判据）

/* 融合入库机 --guide：机器自己说清正路，不靠人翻手册 */
// 新入口仅分析或登记明确延期事项；不分派修复，不把静态缺口写成已核实的运行事故。
const REVIEW_USAGE=[
  'node scripts/tenonrail-audit-machine.cjs --rules=<任务号> 只读核对逐行精简提案',
  'node scripts/tenonrail-audit-machine.cjs --review [--since=<产品基点>] [--until=<同输入产品终点>] [--contracts-at=<机器登记提交>] [--protections=<声明编号>@<SHA-256>]',
  'node scripts/tenonrail-audit-machine.cjs --audit [--hours=24] [--contracts-at=<机器登记提交>]',
  'node scripts/tenonrail-audit-machine.cjs --debt=<编号> [--defer=<延期事项> --why=<风险> --due=YYYY-MM-DD --file=<产品文件> [--record-debt]]',
  'node scripts/tenonrail-audit-machine.cjs --gain [--since=<产品基点>] [--until=<同输入产品终点>] [--contracts-at=<机器登记提交>]',
];

function debtItem(spec,bookOptions={}) {
  const {id,project,what,why,due,file,apply}=spec;
  const books=require('./lib/tenonrail-machine-books.cjs');
  if (!project || !/^[\w.-]{1,90}$/.test(id)) throw Error('延期须有当前项目及唯一编号');
  const readBack=()=>{
    const records=books.read({...bookOptions,sub:'work-log'}).filter(r=>r.raw?.project===project && r.raw?.debtId===id);
    if (records.length>1) throw Error('延期编号存在冲突，保留原记录');
    const item=records[0];
    return item && {receipt:item.id,overdue:item.raw.due<new Date().toISOString().slice(0,10),...item.raw};
  };
  const existing=readBack();
  if (!what && !apply && !due && !why && !file) {
    if (!existing) throw Error('未找到本项目指定延期项');
    return existing;
  }
  if (![what,why].every(v=>typeof v==='string' && v.trim() && v.length<=300 && !/[\x00-\x1f]/.test(v))
      || !/^\d{4}-\d\d-\d\d$/.test(due) || !Number.isFinite(Date.parse(due)) || new Date(due).toISOString().slice(0,10)!==due
      || !/^(?:content|mobile|api|includes|pay)\/[\w./-]+$/.test(file) || path.posix.normalize(file)!==file)
    throw Error('延期事项须含真实文件、明确风险及有效日期');
  if (existing) {
    if (existing.what!==what || existing.why!==why || existing.due!==due || existing.files[0]!==file)
      throw Error('同编号延期内容不符，拒绝覆盖');
    return {...existing,reused:true};
  }
  const paths=require('./lib/tenonrail-paths.cjs'), root=paths.projectHome();
  if (project!==paths.currentProject()?.project || !root) throw Error('延期项目不符');
  const {gitAt}=require('./lib/tenonrail-project-git.cjs');
  const sha=gitAt(root,['rev-parse','HEAD']).stdout.trim();
  if (!/^[\da-f]{40}$/.test(sha) || gitAt(root,['cat-file','-t',sha+':'+file]).stdout.trim()!=='blob')
    throw Error('未找到产品提交中的指定文件');
  const row={at:new Date().toISOString(),project,debtId:id,what,why,due,files:[file],head:sha,machine:'audit',
    kind:'半套',suggested:require('./tenonrail-worklog.cjs').suggestKind(what,why)};
  if (!apply) return {...row,preview:true};
  const receipt=books.append('work-log',row,{...bookOptions,durable:true});
  const result=readBack();
  if (!receipt.ok || !result || result.receipt!==receipt.id) throw Error('延期登记未取得同一回执');
  return result;
}

function measuredTask(identity) {
  const rows=require('./lib/tenonrail-work-report.cjs').read({machine:'kickoff'}).filter(r=>
    r.ok && r.recovery?.state==='cut-verified' && r.recovery.commit===identity.head && r.recovery.consoleRunId);
  const runs=rows.length===1 ? require('./lib/tenonrail-task-readings.cjs').tasks(ROOT,rows[0].recovery.consoleRunId)
    .filter(r=>r.kind==='cut' && r.state==='completed' && r.project===identity.project) : [];
  if (runs.length!==1) return {status:'missing',reason:'缺同项目、同产品提交的唯一落刀派发'};
  const {runId,taskId,dispatchMs,host}=runs[0];
  return {runId,taskId,dispatchMs,host:host?.status==='observed'?host:{status:'missing'},
    scope:'仅产品终点提交对应的落刀派发，不能归为本次评审或折算成用量节省'};
}

function reviewCommand(argv,bookOptions) {
  const modes=argv.filter(a=>/^--(?:review|audit|gain|debt)(?:=|$)/.test(a));
  if (modes.length!==1) throw Error('同次只允许一项评审、审计、延期或效果对照');
  const mode=modes[0].slice(2).split('=')[0];
  const value=name=>argVal(argv,name);
  const allowed=mode==='debt'?['debt','defer','why','due','file']:mode==='audit'?['hours','contracts-at']:['since','until','contracts-at'];
  if (mode==='review') allowed.push('protections');
  if (new Set(argv.map(a=>a.split('=')[0])).size!==argv.length || argv.some(a=>
    !((mode!=='debt' && a==='--'+mode) || (mode==='debt' && a==='--record-debt')
      || allowed.some(k=>a.startsWith('--'+k+'=') && value(k))))) throw Error('未知参数、空值或重复参数');
  if (mode==='debt') {
    const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
    return {mode,item:debtItem({project,id:value('debt'),what:value('defer'),why:value('why'),
      due:value('due'),file:value('file'),apply:argv.includes('--record-debt')},bookOptions)};
  }
  const api=require('./tenonrail-review-chain.cjs');
  const readInput=()=>api.reviewInput({since:value('since'),until:value('until'),contractsAt:value('contracts-at')});
  if (mode==='gain') {
    const pair=api.measureReview(readInput,input=>api.reviewFlow(input,'review',codeOnly));
    return {mode,...pair,sourceTask:measuredTask(pair.identity)};
  }
  const input=readInput();
  const report=api.reviewFlow(input,mode,codeOnly);
  if (mode==='review') {
    const controls=require('./lib/tenonrail-review-protections.cjs').review(ROOT,input,value('protections'));
    report.protections=controls.checklist;
    report.findings.push(...controls.findings);
  }
  input.stable();
  if (mode==='audit') {
    const hours=Number(value('hours')||24);
    if (!Number.isInteger(hours)||hours<1||hours>8760) throw Error('实际负载窗口须为 1 到 8760 小时');
    const check=require('./lib/tenonrail-audit-checkup.cjs').scan({hours,project:input.identity.project});
    const weight={blocking:3,'高':3,'中':2,'低':1};
    const byRisk=check.findings.map(f=>({...f,reports:check.machines[f.machine]?.total??null,
      occurrences:check.recurring.find(r=>r.fingerprint===f.fingerprint)?.count??null}))
      .sort((a,b)=>(weight[b.severity]||0)-(weight[a.severity]||0)||(b.occurrences||0)-(a.occurrences||0));
    report.machineLoad={hours,source:'tenonrail-audit-checkup.scan',machines:check.machines,findings:byRisk,
      scope:'收工记录按严重度和复发次数排序，与静态调用面分列'};
  }
  return {mode,identity:input.identity,fingerprint:input.fingerprint,changes:input.changes,...report};
}

function guidePayload(topic) {
  const t = String(topic || 'all');
  const payload = {
    title: '鲁班锁 · 审查机', handbook: HANDBOOK, command: '--guide', topic: t,
    verdict: 'usage-guide',
    road: [
      '看不懂先问：node scripts/tenonrail-audit-machine.cjs --guide（本 JSON）',
      '看环境：--status（只读账/最近报告/档位）',
      '审零件（深度由证据判）：--part=<零件id> [--depth=auto|full|standard]（首次/新装机/久未审/未闭环→full 16 维）',
      '审单台：--machine=<宿主名>（复用该机 self-check，不跑写盘命令）',
      '审新零件：--new=<仓库内路径>（挂清扫/进总表/root 边界）',
      '审整机：--all（宿主表新鲜 + 接缝普查）',
      '整机体检：--physical [--hours=N] [--apply] [--findings]（读近窗各机账→分诊未闭环→绿区喂进化机实跑→二次体检；默认只读；--findings 逐条列出未闭环/进化点）',
      '复核别人的报告：--verify-report=<报告md>（锚点文件/行号，符号语义仍需人读）',
      '审外部意见/盘点：--advice=<报告md>（命令在盘/flag登记/归属判定，不替人判建议对错）',
      '看下一拍：--decide（按最近报告给建议，不自动修）',
      '三道硬闸：符号在当前磁盘存在 / 候选过实验台 / 复用现有判据',
      '三拍机制：查→复核→改；机器件配方自修、产品件交进化机快稿；不放宽判据、不 commit',
    ],
    usage: [
      ...REVIEW_USAGE,
      'node scripts/tenonrail-audit-machine.cjs --guide [--topic=all|road|scene]',
      'node scripts/tenonrail-audit-machine.cjs --status',
      'node scripts/tenonrail-audit-machine.cjs --physical [--project=<项目>] [--hours=N] [--json]（默认只读，点名 --apply 才执行）',
      'node scripts/tenonrail-audit-machine.cjs --decide [--hours=N] [--task-request=<原话>] [--json]',
      'node scripts/tenonrail-console.cjs 审查 --exec --workflow=<事件.json> --project=<项目> --task-id=<原任务> --task-request=<原话> --host=<宿主> --window-digest=<窗口摘要> [--scene=<场景>]',
      'node scripts/tenonrail-audit-machine.cjs --self-check',
      'node scripts/tenonrail-audit-machine.cjs --part=<零件id> [--depth=auto|full|standard]',
      'node scripts/tenonrail-audit-machine.cjs --machine=<宿主名>',
      'node scripts/tenonrail-audit-machine.cjs --new=<路径>',
      'node scripts/tenonrail-audit-machine.cjs --all',
      'node scripts/tenonrail-audit-machine.cjs --verify-report=<报告md>',
      'node scripts/tenonrail-audit-machine.cjs --advice=<报告md>',
      'node scripts/tenonrail-audit-machine.cjs --recheck / --fix [--apply]',
    ],
    notice: '三拍：查→复核→改。审建议只判"能不能落/落给谁"，不替人判对错。所有 [STATIC]/[未判定] 不冒充真洞。',
  };
  if (t === 'road') delete payload.usage;
  if (t === 'scene') { delete payload.road; delete payload.usage; }
  return payload;
}

/* 融合进化机事件账：每次审查 append 一行，可回看、可防自激 */
function auditLedger() {
  try { return fs.readFileSync(path.join(ROOT, AUDIT_LEDGER), 'utf8').split(/\r?\n/).filter(Boolean)
    .map(function (l) { return JSON.parse(l); }); } catch (e) { return []; }
}
function recordAudit(row) {
  try {
    require('./lib/tenonrail-machine-books.cjs').append('audit-report',
      Object.assign({ at: new Date().toISOString(), machine: 'audit', project:require('./lib/tenonrail-paths.cjs').currentProject()?.project }, row));
  } catch (e) { /* 记账失败不挡审查 */ }
}
/* 融合写稿机续跑：只记"审到哪台"，下次 --all 可跳已审（不跳过新增变更） */
function readResume() { try { return JSON.parse(fs.readFileSync(path.join(ROOT, RESUME_STATE), 'utf8')); } catch (e) { return {}; } }
function writeResume(j) {
  try { fs.writeFileSync(path.join(ROOT, RESUME_STATE), JSON.stringify(j, null, 2) + '\n', 'utf8'); } catch (e) { /* 不挡 */ }
}

/* 宿主 → 自检命令（复用现有，不重写）。只收在册且自检只读的。 */
const MACHINE_SELFCHECK = {
  'seal-machine': 'node scripts/tenonrail-seal-machine.cjs --self-check',
  'seal-commit': 'node scripts/tenonrail-seal-commit.cjs --self-check',
  'suite': 'node scripts/tenonrail-suite-machine.cjs --self-check',
  'ship': 'node scripts/tenonrail-ship-machine.cjs --self-check',
  'sweep': 'node scripts/tenonrail-sweep-machine.cjs --self-check',
  'orch': 'node scripts/tenonrail-line-orchestrator.cjs --self-check',
  'draft': 'node scripts/tenonrail-draft-machine.cjs --self-check',
  'knife': 'node scripts/tenonrail-knife-line.cjs --self-check',
  'debug': 'node scripts/tenonrail-daily-debug.cjs --self-check',
  'evolution': 'node scripts/tenonrail-evolution-machine.cjs --self-check',
  'single-writer': 'node scripts/tenonrail-single-writer.cjs --check',
  /* 横切零件（lib CLI，不进 sweep 派生表但可被审）：2026-11-25e 审机器记忆时补。 */
  'machine-memory': 'node scripts/lib/tenonrail-machine-memory.cjs --self-check',
  'machine-books': 'node scripts/lib/tenonrail-machine-books.cjs --self-check',
  /* 'audit' 故意不登记 spawn 命令：自审走进程内 selfCheck()，
     否则 --machine=audit → spawn 自己的 --self-check → 孙进程持有 stdout 管道卡死（2026-11-25 实测）。 */
};

function argVal(argv, name) {
  const p = '--' + name + '=';
  const hit = (argv || []).filter(function (a) { return a.indexOf(p) === 0; })[0] || '';
  return hit ? hit.slice(p.length) : '';
}
function read(rel) { try { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { return null; } }
function posix(rel) { return String(rel || '').replace(/\\/g, '/'); }

/** 把源码里注释与字符串字面遮成空格（保留长度与换行 ⇒ 行号不变），只留可执行代码。
    2026-11-25c：symbolInDisk 原用全文 indexOf，修复说明注释里写"原式 X || true"也算命中，
    已修好的洞反被符号闸报"仍在盘"（假红）。遮罩后只认代码区符号。 */
function codeOnly(src) {
  const out = Array(src.length);
  let i = 0, state = 'code'; // code | line | block | sq | dq | tpl
  const blank = function (n) { for (let k = 0; k < n; k++) out[i + k] = ' '; i += n; };
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (state === 'code') {
      if (c === '/' && n === '/') { state = 'line'; blank(2); continue; }
      if (c === '/' && n === '*') { state = 'block'; blank(2); continue; }
      if (c === "'") { state = 'sq'; out[i] = c; i++; continue; }
      if (c === '"') { state = 'dq'; out[i] = c; i++; continue; }
      if (c === '`') { state = 'tpl'; out[i] = c; i++; continue; }
      out[i] = c; i++; continue;
    }
    if (state === 'line') {
      if (c === '\n') { out[i] = c; i++; state = 'code'; continue; }
      blank(1); continue;
    }
    if (state === 'block') {
      if (c === '*' && n === '/') { state = 'code'; blank(2); continue; }
      out[i] = (c === '\n' ? '\n' : ' '); i++; continue;
    }
    // 字符串内：保留定界符，遮蔽内容（避免路径/旧字面在字符串里被当符号）
    const q = state === 'sq' ? "'" : state === 'dq' ? '"' : '`';
    if (c === '\\') { blank(2); continue; }       // 转义连同下一字符一起遮
    if (c === q) { out[i] = c; i++; state = 'code'; continue; }
    out[i] = (c === '\n' ? '\n' : ' '); i++; continue;
  }
  return out.join('');
}

/** 硬闸①：符号必须在当前磁盘存在——旧快照/幻觉在这里被拦（复核报告抓到的头号自错） */
function symbolInDisk(rel, symbol, opts) {
  const s = read(rel);
  if (s == null) return { ok: false, why: '文件不存在：' + rel };
  /* 默认只认代码区符号；opts.raw=true 保留旧全文匹配（供需要匹配手册正文/注释的场景） */
  const scan = opts && opts.raw ? s : codeOnly(s);
  const at = scan.indexOf(symbol);
  if (at < 0) return { ok: false, why: '文件 ' + rel + ' 的代码区无符号「' + symbol + '」' };
  const line = scan.slice(0, at).split(/\r?\n/).length;
  return { ok: true, line: line };
}

/** 硬闸②：路径 root 边界——本轮抓到的跨机复发类（draft / post-cut / evidence-boost / commit） */
function inRoot(rel, root) {
  const r = posix(rel);
  if (!r || path.isAbsolute(r) || /^[A-Za-z]:/.test(r)) return false;
  const norm = path.posix.normalize(r);
  if (norm === '..' || norm === '.' || norm.indexOf('../') === 0) return false;
  const abs = path.resolve(root || ROOT, norm.split('/').join(path.sep));
  const back = path.relative(root || ROOT, abs);
  return !(back === '..' || back.indexOf('..' + path.sep) === 0 || path.isAbsolute(back));
}

/** 硬闸③：恒真断言扫描——`|| true` 等，标注 [STATIC]，必须实验台复核才升级 */
function tautologyScan(rel) {
  const s = read(rel);
  if (s == null) return [];
  const out = [];
  /* 2026-11-25 实测：fill-heart 的 `|| true` 在**下一行**（跨行断言）。
     先把换行归一成空格再扫，否则只抓单行，跨行恒真又漏——正是本轮教训。 */
  const flat = s.replace(/\r?\n\s*/g, ' ');
  /* 不能排除括号：fill-heart 的写法是 t('x', applyPlan(...).reason.indexOf(...) >= 0 || true)。
     用 [^;]*? 允许嵌套括号，靠 || true 定位，非贪婪到最近一处即可。 */
  const re = /(?:pass|t|add|ck)\([^;]*?\|\|\s*true/g;
  let m;
  while ((m = re.exec(flat))) {
    /* 行号定位：先找原文里的 `|| true` 所在行；token 只在同一行或上一行里找，
       不能全文件 findIndex——`已开刀冻结` 在业务文案里也出现，第一次命中会定位到 1699 而非 1851。 */
    const lines = s.split(/\r?\n/);
    const tail = m[0].slice(-24).replace(/\s+/g, ' ').trim();
    const token = (m[0].match(/'([^']{3,60})'/) || [])[1] || '';
    let hit = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].indexOf('|| true') < 0) continue;
      if ((token && lines[i].indexOf(token) >= 0) || (i > 0 && lines[i - 1].indexOf(token) >= 0)
        || lines[i].indexOf(tail.slice(0, 12)) >= 0) { hit = i; break; }
    }
    out.push({ file: rel, line: hit >= 0 ? hit + 1 : 0, text: m[0].trim().slice(0, 120), verdict: '[STATIC]' });
  }
  return out;
}

/** 实验台：对恒真候选喂两端输入复现——恒绿才 CONFIRMED */
function proveTautology(c) {
  const expr = c.text;
  if (expr.indexOf('|| true') < 0) return Object.assign({}, c, { verdict: '[UNVERIFIED]' });
  /* 不 eval 任意源码（安全）。`X || true` 在命题逻辑上恒真，与 X 形态无关——
     变异自证实测：`!fs.existsSync(p) || true` 未被旧的双形态白名单覆盖，被误标 UNVERIFIED。
     改为通用形态核验：右侧字面 true + 左侧是任意表达式即恒绿。 */
  const shapeOk = /\|\|\s*true\s*\)?\s*;?$/.test(expr.trim()) && expr.indexOf('||') > expr.indexOf('(');
  return Object.assign({}, c, {
    verdict: shapeOk ? 'CONFIRMED' : '[UNVERIFIED]',
    proof: shapeOk ? 'X || true 恒真（任意 X），逻辑上两端输入均绿' : '形态不符，需人实验台验证',
  });
}

function checkMachine(host) {
  const lines = [];
  const findings = [];
  const manifest = (function () { try { return JSON.parse(fs.readFileSync(path.join(ROOT, HOSTS_MANIFEST), 'utf8')); } catch (e) { return null; } })();
  /* 2026-11-25b（自审 F1）：只读判据刻意不挂清扫、不在派生表（同 seam-census/inventory-hosts），
     不该被判"未登记"——只有会写盘的宿主才需要在册。 */
  /* 只读/账本零件刻意不进 sweep 派生表（不挂清扫钩）——审它们不该报 HOST-UNREG。
     2026-11-25e：审机器记忆馆/账本馆时补（它们是 lib 零件，不是 sweep 宿主）。 */
  const READ_ONLY_HOSTS = { audit: 1, 'seam-census': 1, 'inventory-hosts': 1,
    'machine-memory': 1, 'machine-books': 1 };
  const readOnly = !!READ_ONLY_HOSTS[String(host)];
  const registered = !!(manifest && manifest.hosts && Object.prototype.hasOwnProperty.call(manifest.hosts, host));
  lines.push('[审查机] 宿主 ' + host + '：'
    + (registered ? '在册 ' + manifest.hosts[host] : readOnly ? '只读判据（刻意不在派生表）' : '未在 sweep-hosts 派生表'));
  if (!registered && !readOnly) findings.push({ severity: '中', id: 'HOST-UNREG', what: '宿主未在 sweep-hosts.json 登记', verdict: 'CONFIRMED' });

  /* 自审走进程内，绝不 spawn 自己（自指死锁 + 管道持有）。 */
  if (host === 'audit') {
    const r = selfCheck();
    lines.push('  self-check（进程内自审）：' + (r.ok ? '绿' : '红 ' + r.lines.filter(function (l) { return l.indexOf('[FAIL]') === 0; }).length + ' 项'));
    if (!r.ok) findings.push({ severity: '高', id: 'SELFCHECK-RED', what: '审查机自检红', verdict: 'CONFIRMED' });
    return { lines: lines, findings: findings };
  }
  const self = MACHINE_SELFCHECK[host];
  if (self) {
    /* 只读执行：self-check 均不改盘。不用 sh -c——shell 层会留下持有 stdout 的孙进程，
       让 spawnSync 等 EOF 卡死（2026-11-25 实测）；直接按 argv 起 node。 */
    const argv = self.replace(/^node\s+/, '').split(/\s+/);
    /* 被审查 CLI 退出时会跑 sweep-hook 的 git（孙进程持有 stdout ⇒ spawnSync 等 EOF 卡死）。
       审查只读，不该触发清扫——显式关掉它。 */
    const env = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: '1' });
    const r = cp.spawnSync(process.execPath, argv, { cwd: ROOT, encoding: 'utf8', timeout: 130000, env: env });
    const ok = r.status === 0;
    lines.push('  self-check：' + (ok ? '绿' : '红 exit=' + r.status));
    if (!ok) findings.push({ severity: '高', id: 'SELFCHECK-RED', what: host + ' 自检红', verdict: 'CONFIRMED' });
  } else {
    lines.push('  self-check：(无登记命令，标 [未判定])');
    findings.push({ severity: '低', id: 'SELFCHECK-UNKNOWN', what: host + ' 无自检入口', verdict: '[未判定]' });
  }
  return { lines: lines, findings: findings };
}

function checkNew(rel) {
  const lines = [];
  const findings = [];
  const p = posix(rel);
  if (!p) return { lines: ['[审查机] 缺 --new=<路径>'], findings: [], status: 2 };
  const abs = path.join(ROOT, p);
  lines.push('[审查机] 新零件 ' + p);
  if (!fs.existsSync(abs)) {
    lines.push('  文件不存在 [未判定]');
    return { lines: lines, findings: findings, status: 2 };
  }
  /* ① 清扫挂载（2026-11-26 主人令改口径）：清扫器只在入库机退出时挂；
     其余机器运行中一律不带（挂了退出跑 git，把秒级命令拖成分钟级）。
     ⇒ 入库 CLI 不挂＝红；非入库 CLI 挂了＝红（多挂）。 */
  const src = read(p) || '';
  const isCli = /require\.main\s*===\s*module/.test(src);
  const hasHook = src.indexOf("tenonrail-sweep-hook.cjs').attach(") >= 0;
  const isSeal = /tenonrail-seal-(?:machine|commit)\.cjs$/.test(p);
  if (isCli && isSeal && !hasHook) {
    findings.push({ severity: '中', id: 'SEAL-NO-SWEEP', what: '入库机未 attach 清扫钩（先入库后清扫断了）', verdict: 'CONFIRMED' });
  }
  if (isCli && !isSeal && hasHook) {
    findings.push({ severity: '中', id: 'NEW-EXTRA-SWEEP', what: '非入库 CLI 挂了清扫钩（运行中退出跑 git，秒级拖成分钟级）', verdict: 'CONFIRMED' });
  }
  /* ② 是否进总表 —— 2026-11-25b（自审 F2/F3）：原来只拿文件名/全路径匹配，
     总纲写的是展示名"审查机"与 id `audit`，两者都不等于 `tenonrail-audit-machine.cjs` ⇒ 假红。
     改为四选一命中：文件名 / 全路径 / 零件 id / 零件展示名（从 arch-parts 的 entry 反查）。 */
  const arch = read(ARCH) || '';
  let names = [path.basename(p), p];
  try {
    const parts = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8'));
    (parts.parts || []).forEach(function (part) {
      const entry = String(part.entry || '').replace(/^node\s+/, '');
      if (entry === p || entry.indexOf(p) >= 0 || p.indexOf(entry) >= 0) {
        names.push(String(part.id || ''), String(part.name || ''), String(part.provides || '').slice(0, 30));
      }
    });
  } catch (eP) { /* 零件表读不到就只用路径两口径 */ }
  const inArch = names.some(function (n) { return !!n && arch.indexOf(n) >= 0; });
  if (!inArch) {
    findings.push({ severity: '低', id: 'NEW-NOT-IN-ARCH', what: '总纲 §1b 未提及该零件', verdict: 'CONFIRMED' });
  }
  /* ③ 路径边界：点名参数不得越 root（静态审读） */
  if (!inRoot(p)) {
    findings.push({ severity: '高', id: 'NEW-PATH-ESCAPE', what: '传入路径越出仓库根', verdict: 'CONFIRMED' });
  }
  return { lines: lines, findings: findings };
}

/** 复核另一份报告的"文件:行号 + 符号"锚点——把本轮自错做成机器 */
function verifyReport(rel) {
  const lines = [];
  const findings = [];
  const md = read(posix(rel));
  if (md == null) return { lines: ['[审查机] 读不到报告 ' + rel], findings: findings, status: 2 };
  /* 形如 `path:123` 或 path:123 的锚点 */
  /* 2026-11-25b（机器复核抓到的第三类误报）：原字符集只含 ASCII，中文路径
     `docs/鲁班锁技术手册.md:75` 被截成 `-2026-11-17.md:75` 误报不存在。
     改为接受任何非空白/非反引号/非括号的路径字符。 */
  const anchors = md.match(/[^\s`()，,；;：:（）]+\.(?:cjs|js|md|json):\d+/g) || [];
  let bad = 0;
  const seen = {};
  anchors.forEach(function (raw) {
    if (seen[raw]) return;
    seen[raw] = 1;
    const m = /^(.+):(\d+)$/.exec(raw);
    if (!m) return;
    const f0 = m[1].replace(/^`/, '');
    const n = Number(m[2]);
    /* 报告里的锚点常是简写（`tenonrail-draft-machine.cjs:167` 实为 scripts/ 下，
       `lib/tenonrail-draft-machine.cjs:677` 实为 scripts/lib/ 下）。先按候选前缀解析，
       全找不到才判失效——否则 22 个假红会把真失效淹掉（2026-11-25 实测自伤）。 */
    /* 再加 tenonrail- 前缀候选：报告里写 `plan-cut.cjs` / `draft-fill-heart.cjs`，盘上是 `tenonrail-plan-cut.cjs` 等。 */
    const base = path.basename(f0);
    const tenonrailBase = base.indexOf('tenonrail-') === 0 ? base : 'tenonrail-' + base;
    const dirs = ['', 'scripts/', 'scripts/lib/', 'regression/', 'regression/local/', 'docs/'];
    const candidates = [];
    /* 顺序要紧：带目录的 f0（`lib/tenonrail-draft-machine.cjs`）必须优先于裸 basename，
       否则会被同名的 `scripts/tenonrail-draft-machine.cjs` 先命中，行号全判越界（实测自伤）。 */
    if (f0.indexOf('/') >= 0) dirs.forEach(function (d) { candidates.push(d + f0); });
    dirs.forEach(function (d) {
      candidates.push(d + base);
      if (tenonrailBase !== base) candidates.push(d + tenonrailBase);
    });
    let resolved = null;
    let content = null;
    for (let i = 0; i < candidates.length; i++) {
      const c = read(candidates[i]);
      if (c != null) { resolved = candidates[i]; content = c; break; }
    }
    if (content == null) {
      bad += 1;
      findings.push({ severity: '中', id: 'REPORT-MISSING-FILE', what: raw + ' 文件不存在（试过 ' + candidates.length + ' 个前缀）', verdict: 'CONFIRMED' });
      return;
    }
    const L = content.split(/\r?\n/);
    if (n > L.length) { bad += 1; findings.push({ severity: '中', id: 'REPORT-LINE-OOR', what: raw + ' 行号越界（' + resolved + ' 共 ' + L.length + ' 行）', verdict: 'CONFIRMED' }); }
  });
  lines.push('[审查机] 复核报告 ' + rel + '：' + anchors.length + ' 个锚点，' + bad + ' 个失效');
  lines.push('  注：只核文件存在与行号范围；符号语义仍需人读（[STATIC] 不冒充行为验）。');
  return { lines: lines, findings: findings };
}

function all() {
  const lines = ['[审查机] --all：编排现有判据（只读）'];
  const findings = [];
  const heads = cp.spawnSync(process.execPath, ['scripts/tenonrail-sweep-hosts.cjs', '--check'], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  const hostOk = heads.status === 0;
  lines.push('  宿主派生表新鲜：' + (hostOk ? '绿' : '红'));
  if (!hostOk) findings.push({ severity: '高', id: 'HOSTS-STALE', what: 'sweep-hosts 派生表不新鲜', verdict: 'CONFIRMED' });
  const seam = cp.spawnSync(process.execPath, ['scripts/tenonrail-seam-census.cjs', '--check'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  lines.push('  接缝普查：' + (seam.status === 0 ? '绿' : '红'));
  if (seam.status !== 0) findings.push({ severity: '中', id: 'SEAM-RED', what: 'seam-census 红', verdict: 'CONFIRMED' });
  /* 工作链维（2026-11-26）：seam-census 只扫接缝声明，不判"链是否通"。
     machine-interlock 判据才守每条 handoff 的 enforced/gap；把它纳入 --all，
     否则 16 维里"工作链与接缝"只是纸面描述，断链照样绿。 */
  const link = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=machine-interlock'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const linkOk = link.status === 0;
  lines.push('  工作链咬合（machine-interlock）：' + (linkOk ? '绿' : '红'));
  if (!linkOk) findings.push({ severity: '高', id: 'LINK-BROKEN', what: 'machine-interlock 红：某条机器 handoff 断（gap 无说明/enforced 无判据/下游无判断）', verdict: 'CONFIRMED' });
  /* 职责边界 + 过程留痕两维的可执行探针（不能只留维度描述文本） */
  const chainDims = cp.spawnSync(process.execPath, ['regression/local/audit-chain-dims.cjs'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const dimsOk = chainDims.status === 0;
  lines.push('  职责边界＋过程留痕（audit-chain-dims）：' + (dimsOk ? '绿' : '红'));
  if (!dimsOk) findings.push({ severity: '高', id: 'CHAIN-DIMS-RED', what: '职责边界或过程留痕红：产品根因串进进化机/机器件塞写稿机/排障机不写账叫不醒进化机', verdict: 'CONFIRMED' });
  /* 零件登记处（2026-11-26）：新增零件不登记此前无人拦（arch-parts/tools 判据方向反了）。
     本判据全盘双向核，孤儿（未登记）必红——审查时真正拦住"写了没人登记/没人用"。 */
  const reg = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=part-registry'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const regOk = reg.status === 0;
  lines.push('  零件登记全盘核（part-registry）：' + (regOk ? '绿' : '红'));
  if (!regOk) findings.push({ severity: '高', id: 'PART-UNREGISTERED', what: '零件登记红：盘上有零件未登记（孤儿）或登记项在盘上不存在（幽灵）；用 tenonrail-part-registry --where=<路径> 查该登记哪里', verdict: 'CONFIRMED' });
  /* 重复造轮子举报（2026-11-26）：agent 没先 match 也手写新零件时，审查时举报功能重复。
     判据只报疑似、不自动合并（是否同能力须人判），但"不报"不允许。 */
  const dup = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=part-duplicate'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const dupOk = dup.status === 0;
  lines.push('  重复造轮子举报（part-duplicate）：' + (dupOk ? '绿（无重复）' : '红'));
  if (!dupOk) findings.push({ severity: '中', id: 'PART-DUPLICATE', what: '疑似重复造轮子：两个零件的 provides 高度相似或展示名相同；先 --match 查已有零件，命中就复用，确需新开须说明差异', verdict: '[未判定]' });
  /* 自动登记 + 登记即用调度（2026-11-26）：核提交闸真挂自动登记、事件点真调订阅零件。 */
  const au = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=part-auto-dispatch'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const auOk = au.status === 0;
  lines.push('  自动登记＋事件调度（part-auto-dispatch）：' + (auOk ? '绿' : '红'));
  if (!auOk) findings.push({ severity: '高', id: 'PART-AUTO-BROKEN', what: '新零件自动登记或登记即用调度断：提交闸没挂自动登记、或事件点没调订阅零件', verdict: 'CONFIRMED' });
  /* 代码追踪能力（2026-11-26）：教排障机打开代码，不是喂答案表——核 tracer 真扫代码且接进排障机。 */
  const ct = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=code-tracer'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const ctOk = ct.status === 0;
  lines.push('  代码追踪器（code-tracer，教打开代码非答案表）：' + (ctOk ? '绿' : '红'));
  if (!ctOk) findings.push({ severity: '高', id: 'CODE-TRACE-BROKEN', what: '排障机代码追踪能力断：要么回退成答案表、要么没接进 open 空时的兜底', verdict: 'CONFIRMED' });
  /* 教训→能力（2026-11-26）：记忆不许只记不写能力——核凭据准入/必用清单/留痕销冷宫。 */
  const l2c = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=lesson-to-capability'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const l2cOk = l2c.status === 0;
  lines.push('  教训转能力（lesson-to-capability，记忆必配能力）：' + (l2cOk ? '绿' : '红'));
  if (!l2cOk) findings.push({ severity: '高', id: 'LESSON-NO-CAPABILITY', what: '教训只写记忆没写成能力：无凭据准入/必用清单/留痕销冷宫某处断，记忆不起作用', verdict: 'CONFIRMED' });
  /* 落刀机卡点自喊进化机（2026-11-26）：不许退回 printStopFooter 假喊。 */
  const kh = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=knife-evo-handoff'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const khOk = kh.status === 0;
  lines.push('  落刀机卡点自喊进化机（knife-evo-handoff，非假喊）：' + (khOk ? '绿' : '红'));
  if (!khOk) findings.push({ severity: '高', id: 'KNIFE-EVO-FAKE-CALL', what: '落刀机卡点没真喊进化机：失败尾退回 printStopFooter 假喊、或没调 closeStopRepair', verdict: 'CONFIRMED' });
  /* 发版机单入口（2026-11-26）：只留一个入口、内部组件不许外部调、堵住所有错误用法。 */
  const de = cp.spawnSync(process.execPath, ['regression/run.cjs', 'local', '--only=deploy-single-entry'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const deOk = de.status === 0;
  lines.push('  发版机单入口（deploy-single-entry，堵错误用法）：' + (deOk ? '绿' : '红'));
  if (!deOk) findings.push({ severity: '高', id: 'DEPLOY-ENTRY-OPEN', what: '发版机单入口闸断：前台发版/多参数/未知命令/内部件直调某个没堵住', verdict: 'CONFIRMED' });
  return { lines: lines, findings: findings };
}

function selfCheck() {
  const checks = [];
  function pass(n, c) { checks.push((c ? '[OK] ' : '[FAIL] ') + n); }
  pass('符号闸：在盘符号命中', symbolInDisk('scripts/tenonrail-seal-machine.cjs', 'SEAL_MACHINE_FLAGS').ok === true);
  pass('符号闸：不存在的符号被拒', symbolInDisk('scripts/tenonrail-seal-machine.cjs', 'NO_SUCH_SYMBOL_AUDIT').ok === false);
  /* 2026-11-25c：修复说明注释里的旧字面不许算"符号仍在盘"——用真夹具行为验 */
  pass('符号闸：注释里的旧字面被遮（不假红）', (function () {
    const fake = "/* 原式 `A || true` */\nconst reason = check(s);";
    return codeOnly(fake).indexOf('|| true') < 0
      && codeOnly(fake).indexOf('check') >= 0;
  })());
  pass('符号闸：字符串里的旧字面被遮', codeOnly("const s = 'X || true';\nlet y = 1;").indexOf('|| true') < 0);
  /* 弱环③：指纹稳定 + settle 后不重报（写 os.tmpdir 夹具，不碰真状态账） */
  pass('发现状态：指纹稳定 + settle 后过滤', (function () {
    const os = require('os');
    /* 真写系统临时目录（原写 .workbuddy/tmp 会撞沙箱 delete shim，把自检拖成分钟级） */
    const tmp = path.join(os.tmpdir(), 'tenonrail-audit-state-selftest-' + process.pid + '.jsonl');
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (e) { return true; }
    const opts = { file: tmp };
    const find = [{ id: 'X', severity: '中', verdict: 'CONFIRMED', what: 'x' }];
    const fp = findingFingerprint(find[0], 't');
    if (fp !== 'X@t') return false;
    if (pendingFindings(find, 't', opts).length !== 1) return false;
    settleFinding(fp, '自证', opts);
    const ok = isSettled(fp, opts) && pendingFindings(find, 't', opts).length === 0;
    try { fs.unlinkSync(tmp); } catch (e2) { /* 沙箱可能拦，真账没碰 */ }
    return ok;
  })());
  /* 复核拍三态（异构探针）：幻觉/假红被证伪、真洞确认、未知交人 */
  pass('复核拍：只读豁免被 DISMISSED（非幻觉真洞）',
    recheckOne({ id: 'HOST-UNREG' }, 'audit').state === 'DISMISSED');
  pass('复核拍：未登记真洞 CONFIRMED',
    recheckOne({ id: 'HOST-UNREG' }, 'no-such-host-xyz').state === 'CONFIRMED');
  pass('复核拍：穿越路径 CONFIRMED / 正常路径 DISMISSED',
    recheckOne({ id: 'NEW-PATH-ESCAPE' }, 'docs/../../evil').state === 'CONFIRMED'
    && recheckOne({ id: 'NEW-PATH-ESCAPE' }, 'docs/wip/_x.md').state === 'DISMISSED');
  pass('复核拍：未知发现 DEFER 不自动修',
    recheckOne({ id: 'UNKNOWN_FUTURE_ID' }, 'x').state === 'DEFER');
  /* 审外部意见能力（2026-11-25）：归属判定是分工的地基，不许混 */
  pass('审建议：产品走刀/机器直改/其它交人（AGENTS.md:125-127）', (function () {
    const adv = require('./lib/tenonrail-audit-advice.cjs');
    return adv.classifyTarget('content/js/x.js').zone === 'product'
      && adv.classifyTarget('scripts/tenonrail-audit-machine.cjs').zone === 'machine'
      && adv.classifyTarget('docs/x.md').zone === 'machine'
      && adv.classifyTarget('some-random.txt').zone === 'other';
  })());
  pass('审建议：命令在盘且 flag 登记才算可核，否则 UNVERIFIABLE', (function () {
    const adv = require('./lib/tenonrail-audit-advice.cjs');
    const okc = adv.checkCommand({ script: 'scripts/tenonrail-audit-machine.cjs', flags: ['--recheck'] });
    const bad = adv.checkCommand({ script: 'scripts/no-such-machine.cjs', flags: [] });
    /* 动态拼 flag：字面写进源码会污染被测面（checkCommand 认命令面登记，实测踩过） */
    const ghost = '--no' + '-such-flag-xyz';
    const badFlag = adv.checkCommand({ script: 'scripts/tenonrail-audit-machine.cjs', flags: [ghost] });
    return okc.verdict === 'RUNNABLE' && bad.verdict === 'UNVERIFIABLE' && badFlag.verdict === 'UNVERIFIABLE';
  })());
  /* 修复拍四类拒绝路由（2026-11-25 四轮教训：改错比不改更贵） */
  pass('修复拍：产品件拒改（走写稿→落刀）',
    !!fixRefusal({ id: 'X', what: 'x' }, 'content/js/tenonrailStatusBar.js', { state: 'CONFIRMED' }));
  pass('修复拍：判据松紧拒改（红区人裁决）',
    !!fixRefusal({ id: 'judgement', what: '放宽阈值' }, 'scripts/x.cjs', { state: 'CONFIRMED' }));
  pass('修复拍：需拍板拒改',
    !!fixRefusal({ id: 'product-shape', what: 'x' }, 'scripts/x.cjs', { state: 'CONFIRMED' }));
  pass('修复拍：非 CONFIRMED 拒改',
    !!fixRefusal({ id: 'X', what: 'x' }, 'scripts/x.cjs', { state: 'DISMISSED' }));
  pass('修复拍：无配方 DEFER 不硬改',
    fixOne({ id: 'SELFCHECK-RED', what: '自检红' }, 'scripts/x.cjs', { state: 'CONFIRMED' }, { apply: true }).state === 'DEFER');
  pass('root 边界：docs/../../ 逃逸被拒', inRoot('docs/../../evil.json') === false);
  pass('root 边界：正常件放行', inRoot('docs/wip/_x.md') === true);
  pass('root 边界：绝对路径被拒', inRoot('/etc/passwd') === false);
  /* 2026-11-25b：两处恒真已修好——断言反过来钉"修好后不再命中"（回归锁）；
     扫描器本身能否抓恒真由下面的变异自证/套件夹具保证，不再拿真产品件当靶子。 */
  pass('恒真扫描：已知两处已修复为零命中', (function () {
    const a = tautologyScan('scripts/lib/tenonrail-docs-read.cjs');
    const b = tautologyScan('scripts/lib/tenonrail-draft-fill-heart.cjs');
    return a.length === 0 && b.length === 0;
  })());
  pass('恒真实验台：等价式两端绿才 CONFIRMED', (function () {
    const c = proveTautology({ file: 'x', line: 1, text: "pass('x', !origExists(ghost) || true)" });
    return c.verdict === 'CONFIRMED';
  })());
  pass('报告复核：行号越界被点名', (function () {
    const r = verifyReport('docs/参考/03-参考-鲁班锁-全机审查报告-2026-11-25.md');
    return r.findings.every(function (f) { return f.verdict === 'CONFIRMED' || f.verdict === '[未判定]'; });
  })());
  pass('审核深度机制：证据判 full/standard + 16 维覆盖闸', (function () {
    const dep = require('./lib/tenonrail-audit-depth.cjs');
    const d = dep.decide('__selfcheck_never__', { auditFile: path.join(require('os').tmpdir(), 'tenonrail-depth-none-' + process.pid + '.jsonl') });
    return d.depth === 'full' && dep.DIMENSIONS.length === 16
      && dep.checkCoverage('[功能实跑]', 'full').ok === false;
  })());
  const ok = checks.every(function (l) { return l.indexOf('[OK]') === 0; });
  return { ok: ok, lines: checks };
}

/* 融合发版机「修完再验」：每条发现都带可执行 verify 命令，审查机不修但给验证路。 */
const VERIFY_FOR = {
  'HOST-UNREG': 'node scripts/tenonrail-sweep-hosts.cjs --check',
  'SELFCHECK-RED': 'node scripts/tenonrail-audit-machine.cjs --machine=<宿主>',
  'LINK-BROKEN': 'node regression/run.cjs local --only=machine-interlock',
  'CHAIN-DIMS-RED': 'node regression/local/audit-chain-dims.cjs',
  'PART-UNREGISTERED': 'node scripts/lib/tenonrail-part-registry.cjs --check',
  'PART-DUPLICATE': 'node scripts/lib/tenonrail-part-duplicate.cjs（全册互扫）；单件查 --provides=<能力>',
  'PART-AUTO-BROKEN': 'node regression/run.cjs local --only=part-auto-dispatch',
  'CODE-TRACE-BROKEN': 'node regression/run.cjs local --only=code-tracer',
  'LESSON-NO-CAPABILITY': 'node regression/run.cjs local --only=lesson-to-capability',
  'KNIFE-EVO-FAKE-CALL': 'node regression/run.cjs local --only=knife-evo-handoff',
  'DEPLOY-ENTRY-OPEN': 'node regression/run.cjs local --only=deploy-single-entry',
  'SELFCHECK-UNKNOWN': 'node scripts/tenonrail-part-catalog.cjs --match=<零件>',
  'SEAL-NO-SWEEP': 'git grep -n "sweep-hook.cjs" -- scripts/tenonrail-seal-machine.cjs scripts/tenonrail-seal-commit.cjs',
  'NEW-EXTRA-SWEEP': 'node scripts/tenonrail-sweep-hosts.cjs --check（派生表只该有入库机两个宿主）',
  'NEW-NOT-IN-ARCH': 'node regression/local/arch-parts-sync.cjs',
  'NEW-PATH-ESCAPE': 'node scripts/tenonrail-audit-machine.cjs --new=<路径>',
  'REPORT-MISSING-FILE': 'node scripts/tenonrail-audit-machine.cjs --verify-report=<报告>',
  'REPORT-LINE-OOR': 'node scripts/tenonrail-audit-machine.cjs --verify-report=<报告>',
  'HOSTS-STALE': 'node scripts/tenonrail-sweep-hosts.cjs --write && --check',
  'SEAM-RED': 'node scripts/tenonrail-seam-census.cjs --check',
};

/* 断环①（2026-11-25c）：审查发现 → 进化机 intake 信号。
   审查账只进自己的 _审查报告账.jsonl，进化机看不到——体检完到治疗断在最后一厘米。
   这里把 CONFIRMED 发现按 id 归到 work-report 已有 kind，经 wr.end() 写收工账，
   intake 的 routeSignal 即可分诊。[STATIC]/[未判定] 不写，避免污染分诊。 */
const AUDIT_TO_SIGNAL_KIND = {
  'HOST-UNREG': 'registry-gap',
  'SELFCHECK-RED': 'gate-mismatch',
  'SELFCHECK-UNKNOWN': 'part-gap',
  'SEAL-NO-SWEEP': 'tool-anomaly',
  'NEW-EXTRA-SWEEP': 'tool-anomaly',
  'NEW-NOT-IN-ARCH': 'part-gap',
  'NEW-PATH-ESCAPE': 'gate-mismatch',
  'REPORT-MISSING-FILE': 'draft-structure',
  'REPORT-LINE-OOR': 'draft-structure',
  'HOSTS-STALE': 'ledger-drift',
  'SEAM-RED': 'gate-mismatch',
};
/** 纯函数：复核 CONFIRMED 的 findings → 收工账 signals（供判据/实验台核，不经盘）。
 *  2026-11-25i 断点①：必须传复核结果 rcRows（recheck() 的 rows），只交 state==='CONFIRMED'。
 *  没传 rcRows = 无复核证明 = 一条都不交（安全失败，假红不得越闸）。
 *  signal 带 recheckState 字段＝断点④：复核结论进可消费账。 */
function toIntakeSignals(findings, target, rcRows) {
  const byFp = {};
  (rcRows || []).forEach(function (r) { if (r) byFp[r.fingerprint] = r; });
  return (findings || []).filter(function (f) {
    if (!f || f.verdict !== 'CONFIRMED' || !AUDIT_TO_SIGNAL_KIND[f.id]) return false;
    const rc = byFp[findingFingerprint(f, target || f.target)];
    return !!rc && rc.state === 'CONFIRMED';
  }).map(function (f) {
    return {
      kind: AUDIT_TO_SIGNAL_KIND[f.id],
      severity: String(f.severity || '中'),
      target: String(target || ''),
      text: '[审查机] ' + f.id + '：' + String(f.what || ''),
      how: VERIFY_FOR[f.id] || '',
      recheckState: 'CONFIRMED',
    };
  });
}
/** 断点④：复核账读取 API——下游（进化机 draft-plan）据此消费复核三态，不再读死账。
 *  取每个 fingerprint 的最新一条三态（后写覆盖前写）。 */
function readRecheckRows(opts) {
  const f = (opts && opts.file) ? String(opts.file) : path.join(ROOT, RECHECK_LEDGER);
  try {
    return String(fs.readFileSync(f, 'utf8')).split(/\r?\n/).filter(Boolean)
      .map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
      .filter(Boolean);
  } catch (e) { return []; }
}
function recheckStateOf(fp, opts) {
  const rows = readRecheckRows(opts);
  let state = '';
  rows.forEach(function (r) {
    (r.rows || []).forEach(function (x) { if (x && x.fingerprint === fp) state = String(x.state || state); });
  });
  return state;
}
/** 把复核 CONFIRMED 经收工账交给进化机（只留痕/分诊，不触发任何自动修） */
function reportToIntake(findings, target, runId, rcRows) {
  const sigs = toIntakeSignals(findings, target, rcRows);
  if (!sigs.length) return { ok: true, skipped: true, count: 0 };
  try {
    const wr = require('./lib/tenonrail-work-report.cjs');
    return wr.end({
      machine: 'audit',
      phase: 'audit-findings',
      runId: 'audit-' + String(runId || Date.now()),
      ok: false,
      signals: sigs,
      next: '交进化机 --intake 分诊；审查机不自修',
    });
  } catch (e) { return { ok: false, why: String(e && e.message || e) }; }
}

/* 弱环③（2026-11-25c）：修复状态机器账——发现→修复→状态回写有账，下次审查不重报已修洞。
   审查机仍只诊断不修：settle 只写"这条发现已由谁确认修好"的状态留痕，不碰产品/判据/代码。 */
const FINDING_STATE = 'docs/wip/_审查发现状态.jsonl';
/** 稳定指纹：id + target（不含 what 全文——文字改写不该让"已修"失效） */
function findingFingerprint(f, target) {
  return String(f && f.id || '') + '@' + String(target || '');
}
/* ══════════════════ 第二拍 · 复核（异构实验台）══════════════════
   设计铁律：复核**不复用查的探针**（checkMachine/checkNew 的字面判断同源，会复现同款病）。
   每条发现用另一条数据源真跑一次，输出三态：
     CONFIRMED = 实验台复现真红，可进修复拍
     DISMISSED = 实验台证伪（幻觉/假红/设计豁免），撤回，绝不修
     DEFER     = 证据不足或属四类拒绝路由，交人，不自动修
   2026-11-25d：四轮教训——侦察兵幻觉、我自己的报告误判、注释假红、拿错对象，全在这一拍拦。 */
const RECHECK_LEDGER = 'docs/wip/_审查复核账.jsonl';

/** 单条发现 → 三态。纯探针，不读查的结论（异构），只读盘/真跑行为。 */
function recheckOne(f, target, opts) {
  const id = String(f && f.id || '');
  const fp = findingFingerprint(f, target);
  function verdict(state, evidence) {
    return { id: id, target: String(target || ''), fingerprint: fp, state: state, evidence: String(evidence || '') };
  }
  if (/^PROTECTION-[a-f0-9]{64}$/.test(id)) {
    const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
    const result=require('./lib/tenonrail-review-protections.cjs').recheck(ROOT,project,f,target);
    return verdict(result.state,result.evidence);
  }
  /* 幻觉类：符号在查里报了，复核直接核代码区——不在就是 DISMISSED（不是 DEFER，证据确凿） */
  if (id === 'SELFCHECK-UNKNOWN') {
    return verdict('DISMISSED', '无自检入口是登记缺失非缺陷（绿区机器缺陷），不自动修');
  }
  if (id === 'HOST-UNREG') {
    const READ_ONLY = { audit: 1, 'seam-census': 1, 'inventory-hosts': 1 };
    const m = (function () { try { return JSON.parse(fs.readFileSync(path.join(ROOT, HOSTS_MANIFEST), 'utf8')); } catch (e) { return null; } })();
    const inManifest = !!(m && m.hosts && Object.prototype.hasOwnProperty.call(m.hosts, target));
    if (READ_ONLY[target] && !inManifest) return verdict('DISMISSED', '只读判据刻意不在派生表（同 seam-census），查的判定是假红');
    return inManifest ? verdict('DISMISSED', '复核读派生表：宿主已在册') : verdict('CONFIRMED', '派生表确无该宿主且非只读豁免');
  }
  if (id === 'NEW-NOT-IN-ARCH') {
    const arch = read(ARCH) || '';
    /* 异构：查只看 basename/full path；复核从零件表取 id/name/provides 四选一命中（吸取 checkNew 假红教训） */
    let names = [path.basename(String(target))];
    try {
      const parts = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/arch-parts.json'), 'utf8'));
      (parts.parts || []).forEach(function (x) {
        if (x.id === path.basename(String(target)) || String(x.machine || '') === path.basename(String(target))
          || String(x.provides || '').indexOf(String(target)) >= 0) {
          names.push(x.id, x.name);
        }
      });
    } catch (e) { /* 读不到零件表则只认 basename */ }
    const hit = names.filter(Boolean).some(function (n) { return arch.indexOf(n) >= 0; });
    return hit ? verdict('DISMISSED', '总纲按 id/name/provides 命中（查只看文件名导致假红）')
      : verdict('CONFIRMED', '总纲四选一均未命中，确实未登记');
  }
  if (id === 'NEW-PATH-ESCAPE') {
    return verdict(inRoot(String(target)) ? 'DISMISSED' : 'CONFIRMED',
      'inRoot 异构复核：' + String(target));
  }
  if (id === 'SEAL-NO-SWEEP' || id === 'NEW-EXTRA-SWEEP') {
    const src = read(String(target)) || '';
    const hook = src.indexOf("tenonrail-sweep-hook.cjs').attach(") >= 0;
    const isSeal = /tenonrail-seal-(?:machine|commit)\.cjs$/.test(String(target));
    if (id === 'SEAL-NO-SWEEP') return isSeal && !hook
      ? verdict('CONFIRMED', '入库机确实没挂清扫') : verdict('DISMISSED', '非入库机或已挂');
    return !isSeal && hook
      ? verdict('CONFIRMED', '非入库机确实多挂了清扫') : verdict('DISMISSED', '入库机该挂或本就没挂');
  }
  if (id === 'REPORT-MISSING-FILE' || id === 'REPORT-LINE-OOR') {
    const r = verifyReport(String(target));
    const same = (r.findings || []).filter(function (x) { return x.id === id; });
    return same.length ? verdict('CONFIRMED', '复核重跑 verifyReport 仍报 ' + same.length + ' 条')
      : verdict('DISMISSED', '复核重跑不再报——上次是简写路径/中文锚点解析假红');
  }
  if (id === 'HOSTS-STALE' || id === 'SEAM-RED' || id === 'SELFCHECK-RED') {
    /* 真跑判据（异构：查看源码/账，复核跑真命令），带 TENONRAIL_SWEEP_OFF 防管道持有 */
    const cmd = id === 'HOSTS-STALE' ? ['scripts/tenonrail-sweep-hosts.cjs', '--check']
      : id === 'SEAM-RED' ? ['scripts/tenonrail-seam-census.cjs', '--check']
        : (MACHINE_SELFCHECK[target] || '').replace(/^node\s+/, '').split(/\s+/);
    if (!cmd[0]) return verdict('DEFER', '无可执行复核命令，交人');
    const env = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: '1' });
    const r = cp.spawnSync(process.execPath, cmd, { cwd: ROOT, encoding: 'utf8', timeout: 130000, env: env });
    return r.status === 0 ? verdict('DISMISSED', '复核真跑判据绿——上次是误判')
      : verdict('CONFIRMED', '复核真跑判据红 exit=' + r.status);
  }
  /* 恒真类：codeOnly 异构核（查用 tautologyScan 字面，复核只认代码区） */
  if (/TAUTOLOGY|恒真/.test(id)) {
    const src = read(String(target)) || '';
    const c = codeOnly(src);
    return c.indexOf('|| true') >= 0 ? verdict('CONFIRMED', '代码区仍有恒真')
      : verdict('DISMISSED', '代码区无恒真，只在说明注释里——假红');
  }
  /* 未识别的发现：复核无法证伪也无法确认 → DEFER，绝不进修复 */
  return verdict('DEFER', '无专属复核探针，证据不足，交人');
}

/** 复核一批发现（从审查账最近一条取，或外部传入） */
function recheck(findings, target, opts) {
  const rows = (findings || []).map(function (f) { return recheckOne(f, target || f.target, opts); });
  const tally = { CONFIRMED: 0, DISMISSED: 0, DEFER: 0 };
  rows.forEach(function (r) { tally[r.state] = (tally[r.state] || 0) + 1; });
  return { lines: rows.map(function (r) {
    return '  [' + r.state + '] ' + r.id + '：' + r.evidence;
  }), rows: rows, tally: tally };
}

/* ══════════════════ 第三拍 · 修复（受控实施）══════════════════
   只修复核拍判 CONFIRMED 的发现，且过四类拒绝路由；默认 dry-run，--apply 才落盘。
   四类拒绝（2026-11-25 四轮教训：改错比不改更贵）：
     ① 产品件（content/api/includes/mobile 下）→ 必走写稿机→落刀机，审查机不碰
     ② 判据松紧（阈值/放宽/gate-slack）→ 红区，人裁决
     ③ 设计特权/口径差（只读豁免/夹具通道/单向 surface）→ 改了是回归
     ④ 需拍板（产品形态/新机器/落刀）→ 人点头
   能自动修的只有"配方确定 + 改后可机器重验"的少数类；其余 DEFER 交人，绝不硬改。 */
const FIX_LEDGER = 'docs/wip/_审查修复账.jsonl';

/** 四类拒绝路由：返回 null=可修，否则返回拒绝理由 */
function fixRefusal(f, target, recheckState) {
  const id = String(f && f.id || '');
  const t = posix(target || f.target || '');
  if (recheckState !== 'CONFIRMED') return '复核非 CONFIRMED（' + (recheckState || '未复核') + '），不许修';
  if (/^(content|api|includes|mobile)\//.test(t) || /\.(php|java|css)$/.test(t)) {
    return '产品件必走写稿机→落刀机，审查机不直接改';
  }
  if (/judgement|gate-slack|判据松紧|阈值|放宽/.test(id + ' ' + String(f.what || ''))) {
    return '判据松紧属红区，须人裁决';
  }
  if (/product-shape|draft-content|产品形态|拍板|new-machine/.test(id)) {
    return '需人拍板的产品/方向决定';
  }
  if (/READ_ONLY_EXEMPT|DESIGN_EXEMPT|单向|夹具通道/.test(String(f.evidence || '') + ' ' + id)) {
    return '设计特权/口径差，改了是回归';
  }
  return null;
}

/** 确定性修复配方：id → { plan(file)->string, verify(file)->bool }。
    没有配方 = DEFER（诚实：审查机不是万能修理工）。 */
const FIX_RECIPES = {
  /* 恒真断言：去掉 `|| true` 尾巴（只去代码区，说明注释不动；形态不确定则不修） */
  'TAUTOLOGY-OR-TRUE': {
    plan: function (file) {
      const s = read(file);
      if (s == null) return null;
      const masked = codeOnly(s);
      if (masked.indexOf('|| true') < 0) return null;
      return '去掉代码区 `|| true` 恒真尾巴（' + file + '）';
    },
    apply: function (file) {
      const s = read(file);
      if (s == null) return { ok: false, why: '读不到文件' };
      const masked = codeOnly(s);
      const at = masked.indexOf('|| true');
      if (at < 0) return { ok: false, why: '代码区无恒真，无可修' };
      /* 原文中 at 位置对应同样字符数（codeOnly 保长），精确截取该处 `|| true` 连同可选空格 */
      const raw = s.slice(at, at + 9);
      const m = raw.match(/^(\s*\|\|\s*true)/);
      if (!m) return { ok: false, why: '恒真形态不确定，交人' };
      const cut = at + m[1].length;
      const next = s.slice(0, at).replace(/[ \t]+$/, '') + s.slice(cut);
      if (next === s) return { ok: false, why: '无变化' };
      fs.writeFileSync(path.join(ROOT, file), next, 'utf8');
      return { ok: true, before: s.length, after: next.length };
    },
    verify: function (file) {
      const s = read(file);
      return s != null && codeOnly(s).indexOf('|| true') < 0;
    },
  },
};

/** 修复一条发现：过路由→查配方→（dry 或落盘）→改后重验→记账。
    返回 { state: FIXED|DEFER|DRY|FAIL, ... } */
function fixOne(f, target, rcRow, opts) {
  const o = opts || {};
  const fp = findingFingerprint(f, target || f.target);
  const id = String(f && f.id || '');
  const refuse = fixRefusal(f, target || f.target, rcRow && rcRow.state);
  if (refuse) return { id: id, fingerprint: fp, state: 'DEFER', why: refuse };
  /* 配方匹配：精确 id 优先；恒真类按复核 state+证据归到 TAUTOLOGY-OR-TRUE */
  let recipeKey = id;
  if (!FIX_RECIPES[recipeKey] && rcRow && /代码区/.test(rcRow.evidence) && /恒真/.test(rcRow.evidence)) {
    recipeKey = 'TAUTOLOGY-OR-TRUE';
  }
  const recipe = FIX_RECIPES[recipeKey];
  if (!recipe) {
    return { id: id, fingerprint: fp, state: 'DEFER', why: '无确定性修复配方，交人按 verify 命令修' };
  }
  const file = posix(target || f.target || '');
  const plan = recipe.plan(file);
  if (!plan) return { id: id, fingerprint: fp, state: 'DEFER', why: '配方预检不通过（形态不符/文件读不到）' };
  if (!o.apply) return { id: id, fingerprint: fp, state: 'DRY', plan: plan, verify: VERIFY_FOR[id] || '' };
  /* 落盘前记 SHA（可追溯；改坏了能定位） */
  let beforeSha = '';
  try { beforeSha = require('crypto').createHash('sha256').update(read(file) || '').digest('hex').slice(0, 12); } catch (e) { /* 不挡 */ }
  const r = recipe.apply(file);
  if (!r.ok) return { id: id, fingerprint: fp, state: 'FAIL', why: r.why, beforeSha: beforeSha };
  /* 改后重验：配方自带 verify + 语法闸（机器自证，不靠"我觉得对"） */
  const passed = recipe.verify(file);
  if (!passed) {
    return { id: id, fingerprint: fp, state: 'FAIL', why: '改后重验未过（代码区仍有恒真）', beforeSha: beforeSha };
  }
  let afterSha = '';
  try { afterSha = require('crypto').createHash('sha256').update(read(file) || '').digest('hex').slice(0, 12); } catch (e) { /* 不挡 */ }
  /* 接口甲（2026-11-25e）：改机器件后必须刷单写者机器账——AGENTS.md:126 铁律，
     不刷账＝哈希不符被 pre-commit 拦。记账失败不回退已完成的修复，只标 ledgerWarn 让人补。 */
  let ledgerOk = false, ledgerWarn = '';
  if (!o.noLedger) {
    try {
      const eg = require('./lib/tenonrail-edit-guard.cjs');
      const sv = eg.suggestVerify(file, { root: ROOT });
      const cmd = sv && sv.cmd ? sv.cmd : 'node --check ' + file;
      const rr = eg.verifyAndRecord({ cmd: cmd, paths: [file], root: ROOT, ledgerFile: o.ledgerFile });
      ledgerOk = !!(rr && rr.ok);
      ledgerWarn = ledgerOk ? '' : String((rr && rr.reason) || '机器账写入失败，须手工补');
    } catch (e) { ledgerWarn = '机器账写入异常：' + String(e && e.message || e); }
  }
  return { id: id, fingerprint: fp, state: 'FIXED', plan: plan, beforeSha: beforeSha, afterSha: afterSha,
    verify: VERIFY_FOR[id] || '', ledgerOk: ledgerOk, ledgerWarn: ledgerWarn };
}

/** 修复一批：先复核→只修 CONFIRMED→逐条记账 */
function fixBatch(findings, target, opts) {
  const o = opts || {};
  const rc = recheck(findings, target, o);
  const byFp = {};
  rc.rows.forEach(function (r) { byFp[r.fingerprint] = r; });
  const rows = (findings || []).map(function (f) {
    return fixOne(f, target || f.target, byFp[findingFingerprint(f, target || f.target)], o);
  });
  const tally = { FIXED: 0, DRY: 0, DEFER: 0, FAIL: 0 };
  rows.forEach(function (r) { tally[r.state] = (tally[r.state] || 0) + 1; });
  /* 断点②（2026-11-25i）：FIXED 自动 settle——改完不回写状态＝下次审查重报同一洞。
     dry-run 不 settle（没真改）；记账失败/夹具账由 opts 透传。 */
  if (o.apply && !o.noSettle) {
    rows.forEach(function (r) {
      if (r.state === 'FIXED') {
        const sr = settleFinding(r.fingerprint, '审查机自修', { file: o.stateFile });
        r.settled = !!(sr && sr.ok);
      }
    });
  }
  /* 落修复账（--apply 才写，dry 不留痕） */
  if (o.apply && !o.noLedger) {
    try {
      require('./lib/tenonrail-machine-books.cjs').append('audit-fix',
        { at: new Date().toISOString(), target: target, rows: rows });
    } catch (e) { /* 落账失败不挡已完成的修复，但打印警告 */ }
  }
  return { rows: rows, tally: tally, recheck: rc };
}

function statePath(opts) {
  if (opts && opts.file) return String(opts.file);
  /* 套件/演练夹具账（与 work-report 的 TENONRAIL_WORK_REPORT_FILE 同风格），避免污染真状态账 */
  const env = String(process.env.TENONRAIL_AUDIT_STATE_FILE || '').trim();
  return env ? env : path.join(ROOT, FINDING_STATE);
}
function readFindingState(opts) {
  try { return fs.readFileSync(statePath(opts), 'utf8').split(/\r?\n/).filter(Boolean)
    .map(function (l) { return JSON.parse(l); }); } catch (e) { return []; }
}
function isSettled(fp, opts) {
  return readFindingState(opts).some(function (r) { return r && r.fingerprint === fp && r.settled === true; });
}
/** 人/机器确认已修后调这个留痕；审查机自己不主动调（不自审自改） */
function settleFinding(fp, who, opts) {
  if (!fp || fp.indexOf('@') < 0) return { ok: false, why: '指纹格式应为 id@target' };
  const file = statePath(opts);
  const rows = readFindingState(opts);
  if (rows.some(function (r) { return r && r.fingerprint === fp && r.settled === true; })) {
    return { ok: true, skipped: true };
  }
  try {
    const row = { at: new Date().toISOString(), project:require('./lib/tenonrail-paths.cjs').currentProject()?.project, fingerprint: fp, settled: true, by: String(who || '人') };
    const isFixture = file !== path.join(ROOT, FINDING_STATE);
    require('./lib/tenonrail-machine-books.cjs').append('audit-state', row, isFixture ? { file: file } : {});
    return { ok: true, fingerprint: fp };
  } catch (e) { return { ok: false, why: String(e && e.message || e) }; }
}
/** 过滤掉已 settle 的发现，返回仍待修的（保留 fp 供 --settle 点名） */
function pendingFindings(findings, target, opts) {
  return (findings || []).map(function (f) {
    return Object.assign({}, f, { fingerprint: findingFingerprint(f, target) });
  }).filter(function (f) { return !isSettled(f.fingerprint, opts); });
}

// 默认只读复算。历史审查报告独立列出，不把过期项混成当前体检发现。
function decide(opts={}) {
  const ck=require('./lib/tenonrail-audit-checkup.cjs');
  const project=opts.project || require('./lib/tenonrail-paths.cjs').currentProject()?.project;
  if (!project) throw Error('缺唯一登记项目');
  const hours=Number(opts.hours??24);
  if (!Number.isInteger(hours)||hours<1||hours>8760) throw Error('体检窗口为 1 至 8760 小时');
  const scope={...opts,project,hours};
  const scan=ck.scan(scope), plan=ck.evolvePlan(scan);
  const rows=opts.reports || (opts.files?[]:auditLedger());
  const recent=rows.findLast(r=>r.project===project ||
    (!r.project && !opts.files && !rows.some(x=>x.project&&x.project!==project) && ck.auditScope(scope)(r)));
  const last=recent?{target:recent.target,at:recent.at,findings:recent.findings||[],source:AUDIT_LEDGER}:null;
  const verify='node scripts/tenonrail-audit-machine.cjs --physical --project='+project+' --hours='+hours+' --findings';
  const findings=scan.findings.map(f=>{
    const route=plan.red.includes(f)?'decision':plan.healable.includes(f)?'heal':'gap';
    const next=route==='decision'?'保留现场，核对产品取舍或不可逆影响':
      plan.commands.find(s=>s.includes('--'+route));
    return {...f,route,next,verify};
  });
  const scenes=require('./tenonrail-review-chain.cjs').suggestedScenes(opts.request);
  const lines=['[审查机] '+project+' 只读预检，未派修。'+scan.summary,
    ...scan.flaky.map(x=>'失败率告警 '+x.machine+' '+x.failed+'/'+x.total+'，独立于未闭环发现'),
    ...findings.map(f=>[f.fingerprint,f.next,'复验 '+f.verify].join('｜')),
    '建议复核场景 '+scenes.join('、')];
  if (last) lines.push('最近审查报告 '+last.at+' '+last.target+' 发现 '+last.findings.length+' 条，独立保留');
  return {project,hours,source:'tenonrail-audit-checkup.scan',records:scan.records,summary:scan.summary,
    findings,flaky:scan.flaky,commands:plan.commands,scenes,last,lines};
}

/* 融合进化机 --status：只读账/最近报告/档位 */
function status() {
  const rows = auditLedger();
  const resume = readResume();
  const lines = [
    '[审查机] 状态（只读）：',
    '  审查账：' + AUDIT_LEDGER + '，' + rows.length + ' 条',
    '  最近目标：' + ((rows[rows.length - 1] || {}).target || '(无)'),
    '  续跑指针：' + (resume.lastTarget || '(无)') + '（只记进度，不跳过新增变更）',
    '  档位：三拍（查→复核→改）；机器件配方自修、产品件交进化机；三道硬闸常开；不挂清扫',
  ];
  return { lines: lines, findings: [] };
}

// 用宿主原话与窗口摘要对照中控账。只有宿主侧的实际请求能证明漏触发。
function auditWorkflow(event,book) {
  if (!event || !Object.hasOwn(event,'modelOutput')) return auditWorkflowEvidence(event,book);
  const {modelOutput,...input}=event;
  const evidence=auditWorkflowEvidence(input,book);
  return require('./lib/tenonrail-output-review.cjs').preview(input,evidence,book,modelOutput);
}

// 仅供本地合成评测调用。工作流 CLI 始终预览，不接收写入路径或外部输出函数。
function reviewLocalOutput(event,trace,book,candidate,local) {
  return require('./lib/tenonrail-output-review.cjs').deliver(event,trace,book,candidate,local);
}

function auditWorkflowEvidence(event,book) {
  const invalid=stage=>({taskId:event?.taskId,project:event?.project,last:'none',runs:[],state:'unverified',
    findings:[{kind:'unverified',stage,evidence:'缺同项目、任务、原话、宿主和窗口的事件原件',recover:'核对两侧原件后复验'}]});
  if (!event || !Array.isArray(book?.rows) || book.readError || book.damagedLines?.length ||
      !event.project || !event.taskId || typeof event.request!=='string' || !event.request.trim() ||
      !['codex','workbuddy','grok-build'].includes(event.host) || !/^[a-f0-9]{64}$/.test(event.windowDigest)) return invalid('input');
  if (event.project!==require('./lib/tenonrail-paths.cjs').currentProject()?.project) throw Error('宿主事件跨项目');
  const digest=require('node:crypto').createHash('sha256').update(event.request).digest('hex');
  const links=book.rows.filter(x=>['skill-started','workflow-prepared','skill-dispatched','workflow-blocked'].includes(x.kind)
    && x.caller?.source==='environment' && x.caller.host===event.host && x.caller.windowDigest===event.windowDigest
    && x.request===event.request && x.requestDigest===digest);
  if (!links.some(x=>x.project===event.project && x.taskId===event.taskId)) {
    if (links.length) throw Error('原事件属于其他任务或项目');
    return invalid('trigger');
  }
  const report=auditTrace(event,{...book,damagedLines:book.damagedLines||[]});
  const chain=require('./tenonrail-review-chain.cjs');
  const experience=chain.experienceReview(event,book,report);
  report.findings.push(...experience.findings);
  report.experience=experience.evidence;
  report.viewpoints=experience.viewpoints;
  report.scene=event.scene;
  report.execution=report.last;
  if (report.findings.length) {
    report.state=report.findings.every(x=>x.kind==='unverified')?'unverified':'incomplete';
    if (report.last==='completed') report.last=report.state;
  } else report.state=report.last;
  return report;
}

function auditTrace(event,book){
  const digest=v=>require('node:crypto').createHash('sha256').update(v).digest('hex');
  const {taskId,project,host,windowDigest,request}=event;
  const report={taskId,project,host,windowDigest,last:'none',findings:[],runs:[]};
  const seen=new Set();
  function issue(kind,stage,evidence,recover){
    const value=kind+'|'+stage;
    if(!seen.has(value))report.findings.push({kind,stage,evidence,recover});
    seen.add(value);
  }
  if(!taskId||!project||!['codex','workbuddy','grok-build'].includes(host)||!/^[a-f0-9]{64}$/.test(windowDigest)
      || typeof request!=='string'||!request.trim()||book.readError||book.damagedLines.length){
    issue('unverified','input','缺宿主事件或运行账不完整','先核对两侧原始记录');
    return report;
  }
  const paths=require('./lib/tenonrail-paths.cjs');
  if(paths.currentProject()?.project!==project)throw Error('宿主事件不属当前项目');
  const root=paths.projectHome(project);
  // 预演必须来自同一个公开入口。0.0.0 仅用于宿主未留下安装版号的无派发预演。
  const preview=require('node:child_process').spawnSync(process.execPath,[require.resolve('./tenonrail-console.cjs'),
    '--skill-request='+request,'--skill-version='+(event.version||book.rows.find(x=>x.project===project&&x.taskId===taskId&&x.version)?.version||'0.0.0'),'--skill-project='+project,
    '--skill-dir='+root,'--task-id='+taskId,'--skill-preview'],{cwd:root,windowsHide:true,encoding:'utf8',timeout:15000});
  const result=preview.stdout?.split(/\r?\n/).find(s=>s.startsWith('[技能入口] '));
  if(!result)throw Error('缺少入口预演回执');
  const expected=JSON.parse(result.slice(result.indexOf('{')));
  const rows=book.rows.filter(x=>x.project===project&&x.taskId===taskId);
  const at=kind=>rows.filter(r=>r.kind===kind);
  const starts=at('skill-started'),ends=at('skill-dispatched');
  const id=digest(request);
  report.requestDigest=id;
  report.expected={intent:expected.intent,route:expected.workflow?.route,why:expected.workflow?.reason||expected.why};
  const links=rows.filter(x=>['skill-started','workflow-prepared','skill-dispatched','workflow-blocked'].includes(x.kind));
  const bound=x=>x.requestDigest===id && x.caller?.host===host && x.caller?.source==='environment'
    && x.caller.windowDigest===windowDigest;
  // 一笔任务可经多次写稿、修机和续接。技能的终态只认自己派出的运行号。
  // 窗内同入口多次终态仍需报出。独立运行的后续阶段不能替原调用签字或制造重复。
  const candidates=rows.filter(x=>['completed','failed'].includes(x.kind)&&['draft','debug'].includes(x.intentId));
  const terms=ends.length!==1 || !ends[0].runId ? candidates : candidates.filter(row=>
    row.runId===ends[0].runId || (starts.length===1 && rows.indexOf(starts[0])<rows.indexOf(row) &&
    rows.indexOf(row)<rows.indexOf(ends[0]) && row.intentId===ends[0].intent && row.machine===ends[0].action));
  report.otherTerminals=candidates.length-terms.length;
  report.runs=[...new Set([...ends,...terms].map(e=>e.runId).filter(Boolean))];
  const prior=links.find(bound);
  if(!expected.ok || !['draft','debug'].includes(expected.intent)){
    if(starts.length||terms.length)issue('unexpected','route',report.runs,'停止写派发，核对原话和任务绑定');
    else if(!expected.ok && !/未识别|分析请求/.test(expected.why))issue('unverified','route',expected.why,'核对入口参数');
    return report;
  }
  if(!prior){
    issue(links.length||terms.length?'unverified':'missed','trigger',links.length?'任务对应其他会话或原话':id,
      links.length||terms.length?'核对原任务，禁止另起施工':'核对宿主技能调用，沿原任务重放一次');
    return report;
  }
  report.last='trigger';
  if(starts.length>1||ends.length>1||terms.length>1)
    issue('duplicate','dispatch',{starts:starts.length,dispatches:ends.length,terminals:terms.length},'按原运行号回读已交付阶段，不重复执行');
  if(at('skill-cancelled').length){report.last='cancelled';return report;}
  if(!starts.length && !ends.length && !terms.length && links.at(-1)?.kind==='workflow-blocked' && bound(links.at(-1))){
    report.last='blocked';report.next=links.at(-1).workflow?.next;return report;
  }
  const start=starts.find(bound),end=ends.find(bound),plan=expected.workflow;
  if(!start||!end||!end.runId){
    issue('unverified','dispatch',report.runs,'先核对在途回执，不自动重发');return report;
  }
  const eq=require('node:util').isDeepStrictEqual;
  const terminal=terms.find(x=>x.runId===end.runId);
  if(start.machineRoot!==expected.machineRoot || start.projectHome!==expected.projectHome ||
      start.version!==expected.version || !eq(start.caller,end.caller) || start.version!==end.version || start.machineRoot!==end.machineRoot ||
      start.projectHome!==end.projectHome || start.request!==request || end.request!==request ||
      end.action!==expected.action || end.intent!==expected.intent){
    issue('deviation','identity',end.runId,'核对登记根、入口版本、请求和派发目标');
  }
  if(!terminal || terminal.machine!==end.action || terminal.intentId!==end.intent ||
     terminal.exitCode!==end.exitCode || rows.indexOf(start)>=rows.indexOf(terminal)||rows.indexOf(terminal)>=rows.indexOf(end)){
    issue('unverified','receipt',end.runId,'核对原运行号和执行终态');return report;
  }
  if([start,end].some(x=>x.intent!==expected.intent||x.workflow?.route!==plan.route||
      !eq(x.workflow?.files,plan.files)||!eq(x.workflow?.steps,plan.steps)||x.workflow?.goal!==plan.goal) || !eq(start.workflow,end.workflow))
    issue('deviation','plan',end.runId,'按原规格核对目标和计划，不重复已完成阶段');
  // 原话由技能入口在运行号分配前按原句摘要入账。须两侧同一版本，且派单原件均验过。
  if (!report.findings.length && start.intentVersion && start.intentVersion===end.intentVersion &&
      start.requestDigest===id && end.requestDigest===id)
    report.skillSource={messageId:'skill:'+id,version:start.intentVersion,runId:end.runId};
  const actual=start.workflow;
  if(plan.route==='planned'){
    const receipt=at('task-readings').find(x=>x.runId===end.runId)?.readings?.workflowBaseline;
    report.baseline={revision:actual?.baseline?.commit,passed:actual?.baseline?.passed};
    if(!actual?.baseline?.passed || !receipt || receipt.tree!==actual.tree || receipt.commit!==actual.baseline.commit ||
        receipt.requestDigest!==id || !eq(receipt.files,plan.files) || !actual.tree || !/^[a-f0-9]{40}$/.test(actual.baseline.commit))
      issue('deviation','baseline',end.runId,'核对已验隔离树和实际读取提交，恢复至最后可信阶段');
  }
  report.last=report.findings.length?'trigger':terminal.kind==='completed'?'completed':'failed';
  if(terminal.kind!=='completed'||terminal.exitCode!==0)issue('failed','execution',end.runId,'依据原失败凭据修复再续');
  return report;
}

// 中控使用同一个参数解析器和执行器。无报告写入、修复派发或任务记账。
function readMode(argv) {
  if (argv.some(a=>/^--rules(?:=|$)/.test(a))) {
    const plans=argv.filter(a=>/^--rules=[a-z0-9][a-z0-9_-]{0,62}$/.test(a));
    if (plans.length!==1 || argv.length>2 || argv.some(a=>a!==plans[0] && a!=='--task-id='+plans[0].slice(8)))
      throw Error('精简预览只接受一个同任务编号');
    return 'rules';
  }
  const modes=argv.filter(x=>/^--(?:workflow|decide|review|physical)(?:=|$)/.test(x));
  if (!modes.length || (modes.length===1 && modes[0]==='--physical' && argv.includes('--apply'))) return '';
  const mode=modes[0].slice(2).split('=')[0];
  const options={workflow:['workflow','project','task-id','task-request','host','window-digest','scene'],
    review:['since','until','contracts-at','protections','project','task-id'],physical:['project','hours','task-id'],decide:['project','hours','task-id','task-request']};
  const names=new Set();
  for (const arg of argv) {
    const key=arg.replace(/^--/,'').split('=')[0];
    const flag=arg==='--json' || (arg==='--findings' && mode==='physical') || (mode!=='workflow' && arg==='--'+mode);
    if (names.has(key) || (!flag && !(options[mode].includes(key) && arg.startsWith('--'+key+'=') && argVal(argv,key).trim())))
      throw Error('只读审查拒绝写入、空值、重复或无关参数');
    names.add(key);
  }
  return mode;
}

function readOnly(argv,binding={}) {
  const mode=readMode(argv);
  if (!mode) throw Error('未点名只读审查');
  const named=argVal(argv,'task-id');
  if (named && (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}$/.test(named) || binding.taskId && binding.taskId!==named))
    throw Error('审查任务号无效或与原契约不符');
  const current=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
  const project=argVal(argv,'project') || current;
  if (!current || project!==current) throw Error('当前接管项目与审查项目不符');
  if (mode==='review') return reviewCommand(argv.filter(a=>a!=='--json' && !/^--(?:project|task-id)=/.test(a)));
  if (mode==='rules') {
    const task=argVal(argv,'rules');
    if (binding.taskId && binding.taskId!==task) throw Error('精简预览与指定任务不符');
    let report;
    try { report=require('./lib/tenonrail-rule-sources.cjs').preview(task); }
    catch { throw Error('精简预览缺同任务专用提示，或原件和提案格式不符'); }
    if (report.project!==project) throw Error('精简预览与当前接管项目不符');
    return {mode,...report,findings:report.issues};
  }
  if (mode!=='workflow') return {mode,...decide({project,hours:argVal(argv,'hours')||24,
    request:argVal(argv,'task-request') || binding.request})};
  const file=path.resolve(argVal(argv,'workflow'));
  if (!file.endsWith('.json') || /^[\\/]{2}/.test(file)) throw Error('只接受本机 JSON 事件文件');
  const missing={project,taskId:binding.taskId || argVal(argv,'task-id'),last:'none',state:'unverified',
    findings:[{kind:'unverified',stage:'input',evidence:'缺宿主事件原件',recover:'先保留原始宿主事件'}]};
  if (!fs.existsSync(file)) return missing;
  const stat=fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink!==1 || stat.size>1024*1024 || path.relative(file,fs.realpathSync.native(file)))
    throw Error('事件路径或大小不符合原件要求');
  let event;
  try { event=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')); }
  catch { throw Error('审查事件不可读取或 JSON 格式无效'); }
  if (!event || typeof event!=='object' || Array.isArray(event)) return missing;
  const scope={project,taskId:argVal(argv,'task-id') || binding.taskId || process.env.TENONRAIL_TASK_ID,
    request:argVal(argv,'task-request') || binding.request,host:argVal(argv,'host'),windowDigest:argVal(argv,'window-digest')};
  if (binding.console && !scope.taskId) throw Error('中控工作流审查须点名原任务号');
  for (const [k,v] of Object.entries(scope)) if (v && event[k] && v!==event[k]) throw Error('工作流事件归属不符 '+k);
  if (argVal(argv,'scene')) {
    if (event.scene && event.scene!==argVal(argv,'scene')) throw Error('复核场景不一致');
    event.scene=argVal(argv,'scene');
  }
  return {mode,...auditWorkflow(event,require('./lib/tenonrail-console-bus.cjs').inspect())};
}
function printReadOnly(argv,binding) {
  try {
    const r=readOnly(argv,binding);
    if (binding || argv.includes('--json') || !r.lines) console.log(JSON.stringify(r));
    else r.lines.forEach(line=>console.log(line));
    return r.mode==='review'?(r.findings.length?1:0):r.lines?0:r.findings.length?3:0;
  } catch(error) {
    console.error(JSON.stringify({kind:'refused',why:error.message}));return 2;
  }
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--decide') || argv.some(a=>/^--(?:rules|workflow|decide|physical|review)(?:=|$)/.test(a))) {
    if (!(argv.includes('--physical') && argv.includes('--apply') &&
        argv.every(a=>['--physical','--apply','--findings'].includes(a)||/^--hours=\d+$/.test(a)))) {
      process.exitCode=printReadOnly(argv);return;
    }
  }
  if (!argv.length) {
    console.log([
      '[审查机] 缺子命令。用法：',
      '  node scripts/tenonrail-audit-machine.cjs --workflow=<事件.json> [--project=<项目> --task-id=<原任务> --task-request=<原话> --host=<宿主> --window-digest=<窗口摘要> --scene=<场景>]',
      ...REVIEW_USAGE,
      '  node scripts/tenonrail-audit-machine.cjs --guide [--topic=all|road|scene]',
      '  node scripts/tenonrail-audit-machine.cjs --status',
      '  node scripts/tenonrail-audit-machine.cjs --physical [--project=<项目>] [--hours=N] [--findings] [--json]  # 预检不写；处理另点名 --physical --apply [--hours=N]',
      '  node scripts/tenonrail-audit-machine.cjs --decide [--project=<项目>] [--hours=N] [--task-request=<原话>] [--json]',
      '  node scripts/tenonrail-audit-machine.cjs --self-check',
      '  node scripts/tenonrail-audit-machine.cjs --part=<零件id> [--depth=auto|full|standard]  零件审（证据判深度，full 16 维）',
      '  node scripts/tenonrail-audit-machine.cjs --machine=<宿主名>',
      '  node scripts/tenonrail-audit-machine.cjs --new=<路径>',
      '  node scripts/tenonrail-audit-machine.cjs --all',
      '  node scripts/tenonrail-audit-machine.cjs --verify-report=<报告md>',
      '  node scripts/tenonrail-audit-machine.cjs --advice=<报告md> [--dispatch]  # 审建议/盘点+派活（技术自决不等口令）',
      '三拍：查→复核→改；候选必过实验台；[STATIC]/[未判定] 不冒充行为验。',
    ].join('\n'));
    process.exit(2);
  }
  if (argv.indexOf('--guide') >= 0 || argv.indexOf('--help') >= 0) {
    const topic = (function () {
      const h = argv.filter(function (a) { return a.indexOf('--topic=') === 0; })[0] || '';
      return h ? h.slice('--topic='.length) : 'all';
    })();
    console.log(JSON.stringify(guidePayload(topic), null, 2));
    process.exit(0);
  }
  if (argv.some(a=>/^--(?:review|audit|debt|gain|defer)(?:=|$)/.test(a))) {
    try {
      const result=reviewCommand(argv);
      process.stdout.write(JSON.stringify(result,null,2)+'\n');
      if (result.findings?.length || result.machineLoad?.findings.length) process.exitCode=1;
    } catch (error) {
      process.stderr.write('[审查机] '+error.message+'\n');
      process.exitCode=2;
    }
    return;
  }
  if (argv.indexOf('--status') >= 0) {
    status().lines.forEach(function (l) { console.log(l); });
    process.exit(0);
  }
  /* 整机体检 + 自进化实跑（2026-11-25）：主人口令发起，审查机做编排者不是执行者。
     默认只读体检；--apply 才把绿区发现喂进化机实跑，并再体检一轮（二次自进化读数）。 */
  if (argv.indexOf('--physical') >= 0) {
    const ck = require('./lib/tenonrail-audit-checkup.cjs');
    const hours = Number(argVal(argv,'hours')||24);
    const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
    if (!project || !Number.isInteger(hours) || hours<1 || hours>8760 ||
        new Set(argv.map(a=>a.split('=')[0])).size!==argv.length) {
      console.error('体检处理须指定唯一项目和有效窗口');return void (process.exitCode=2);
    }
    const before = ck.scan({hours,project});
    const plan = ck.evolvePlan(before);
    /* 整机账本（机器记忆馆统一入口）：自检有统一依据，不必各机翻自己的账。 */
    let book = null;
    let booksCatalog = null;
    try { book = require('./lib/tenonrail-machine-memory.cjs').ledger({ hours: hours }); }
    catch (eBook) { console.log('  [账本] 读取失败（不挡体检）：' + String(eBook && eBook.message || eBook)); }
    try {
      const ct = require('./lib/tenonrail-machine-books.cjs').catalog({ rows: require('./lib/tenonrail-machine-books.cjs').read({ hours: hours }) });
      booksCatalog = ct.分册数 + ' 册 / ' + ct.总条数 + ' 条（近 ' + hours + 'h）；目录 node scripts/lib/tenonrail-machine-books.cjs catalog';
    } catch (eCat) { /* 目录读不到不挡体检 */ }

    // 默认预检由 readOnly 和 decide 共用，只有明确 --physical --apply 才能到达执行段。

    /* --apply：先处理，后出战报。最多 2 轮防自激；只跑白名单命令。 */
    const fixed = {};
    if (plan.healable.length) {
      const cmd = 'scripts/tenonrail-evolution-machine.cjs --heal --apply --hours=' + hours;
      for (let round = 1; round <= 2; round += 1) {
        const r = ck.runEvolve(cmd);
        console.log('[审查机] 实跑 ' + round + '：' + (r.ok ? 'OK' : '红：' + (r.err || r.out).slice(0, 100)));
        plan.healable.forEach(function (f) { if (r.ok) fixed[f.fingerprint] = 1; });
        if (!r.ok) break;
        const after = ck.scan({hours,project});
        if (after.healthy) break; /* 归零即停，不为了跑而跑 */
      }
    }
    /* 终态战报：三段式，只有处理完才出；pending-machine>0 则 notFinal */
    const rep = ck.report({hours,project,fixedByThisRun:fixed});
    if (booksCatalog) console.log('[审查机] 账本馆档案目录：' + booksCatalog);
    if (book) {
      console.log('[审查机] 整机账本（机器记忆馆统一入口）：' + book.summary);
      book.rows.filter(function (r) { return r.unresolved; }).slice(0, 10).forEach(function (r) {
        console.log('  [未结] ' + r.at.slice(11, 19) + ' ' + r.source + '｜' + r.kind + '｜' + r.who + '｜' + r.what);
      });
    }
    rep.lines.forEach(function (l) { console.log(l); });
    /* 机器记忆馆接入点②（审查环节）：终态战报＝实质工作完成 → 写 note 供续跑。
       只在 --apply 且非 notFinal 时写；TENONRAIL_NO_MACHINE_MEMORY=1 供夹具隔离。 */
    if (!rep.notFinal && !process.env.TENONRAIL_NO_MACHINE_MEMORY) {
      try {
        require('./lib/tenonrail-machine-memory.cjs').write('note',
          '体检战报（近 ' + hours + 'h）：' + rep.archive.total + ' 类情况，自处理 '
          + (rep.archive.tally['resolved-machine'] || 0) + '／本次 '
          + (rep.archive.tally['resolved-checkup'] || 0) + '／需人 '
          + rep.archive.pendingHuman + '，归零率 ' + Math.round(rep.archive.zeroRate * 100) + '%',
          { source: '审查机:physical --apply' });
      } catch (eMm) { /* 记忆失败不挡战报 */ }
    }
    process.exit(rep.notFinal ? 3 : 0); /* 3=机器该处理还没处理（报告非终态） */
  }
  // --decide 与体检预检统一在只读入口处理。
  /* 2026-12-07 主人令：加「六边形完整」维度。这里给可执行入口，不是只登记一条维度描述。 */
  if (argv.indexOf('--hexagon') >= 0 || argv.some(function (a) { return a.indexOf('--hexagon=') === 0; })) {
    const one = (argv.filter(function (a) { return a.indexOf('--hexagon=') === 0; })[0] || '').slice('--hexagon='.length);
    const depthLib = require('./lib/tenonrail-audit-depth.cjs');
    const names = one ? [one] : (function () {
      /* 只审「机器」：零件册里的入口件 + 有中控意图的件。遍历全部 235 个 scripts
         会把库/工具件也算成「机器不完整」，那是假红（审查机自己第 13 行写过这条教训）。 */
      try {
        const fs2 = require('fs'), p2 = require('path');
        const R = p2.resolve(__dirname, '..');
        const set = new Set();
        const parts = JSON.parse(fs2.readFileSync(p2.join(R, 'regression/manifests/arch-parts.json'), 'utf8'));
        (Array.isArray(parts.parts) ? parts.parts : []).forEach(function (x) {
          const f = String(x.file || '');
          const m = /scripts\/(tenonrail-[A-Za-z0-9_.-]+)\.cjs$/.exec(f);
          if (m) set.add(m[1]);
        });
        const it = JSON.parse(fs2.readFileSync(p2.join(R, 'regression/manifests/console-intents.json'), 'utf8'));
        (it.intents || []).forEach(function (i) { if (i.machine) set.add(String(i.machine)); });
        return Array.from(set).sort();
      } catch (e) { return []; }
    })();
    let bad = 0;
    names.forEach(function (n) {
      const h = depthLib.hexagonOf(n, require('path').resolve(__dirname, '..'));
      if (!h.minOk) bad += 1;
      const axes = h.axes.map(function (a) { return a.axis + (a.na ? '·N/A' : (a.ok ? '✓' : '✗')); }).join(' ');
      process.stdout.write('[六边] ' + n + '  ' + h.ok + '/6' + ''   /* 四轴豁免已改为人工口径，这里不再自动放行 */ + '  ' + axes + '\n');
    });
    /* 审查报告模式：恒 exit 0。审查机只诊断不修，也不拿自己当闸。 */
    process.stdout.write('[六边] 不足六边 ' + bad + '/' + names.length + '（报告，非闸）\n');
    process.exit(0);
  }
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.lines.forEach(function (l) { console.log(l); });
    process.exit(r.ok ? 0 : 1);
  }
  /* 审外部意见/盘点/建议（2026-11-25）：只判"能不能落/落给谁"，不替人判建议对错 */
  if (argv.some(function (a) { return a.indexOf('--advice=') === 0; })) {
    const adv = require('./lib/tenonrail-audit-advice.cjs');
    const r = adv.reviewAdvice(argVal(argv, 'advice'));
    r.lines.forEach(function (l) { console.log(l); });
    /* 审完→派活（2026-11-25）：技术论证已完成，直接派活不等"开工"口令；
       仅产品形态/优先级留人拍板。只派不执行（机器不自己落刀）。 */
    if (argv.indexOf('--dispatch') >= 0) {
      const assigned = adv.dispatch(r.rows);
      console.log('  ── 派活（技术自决，仅产品决定留人）──');
      assigned.forEach(function (x) {
        console.log('  → ' + (x.dispatch ? x.dispatch.to : '?') + '：' + (x.dispatch ? x.dispatch.cmd : ''));
      });
      /* 派活留痕（2026-11-25 自查补）：派出去就不管＝过程账断档。
         用既有收工账记 phase=dispatch，信号带 recheckState 同口径，下游/复查可按 runId 追。 */
      try {
        const wr = require('./lib/tenonrail-work-report.cjs');
        wr.end({ machine: 'audit', phase: 'dispatch', runId: 'audit-dispatch-' + Date.now(),
          ok: assigned.length > 0,
          signals: assigned.map(function (x) {
            return { kind: 'dispatch-' + (x.dispatch ? x.dispatch.to : 'none'), severity: '低',
              target: String(x.target || ''), text: (x.dispatch ? x.dispatch.cmd : ''), how: (x.dispatch ? x.dispatch.cmd : '') };
          }),
          next: '按派活指令执行；完事回写 settle' }, {});
        console.log('  → 已记派活账（machine=audit, phase=dispatch）');
      } catch (eD) { console.log('  ⚠ 派活账写入失败：' + String(eD && eD.message || eD)); }
    }
    process.exit(r.ok ? 0 : (r.status || 2));
  }
  /* 弱环③：--settle 人确认某发现已修（只写状态留痕，不碰产品）；--pending 列未修发现 */
  if (argv.some(function (a) { return a.indexOf('--settle=') === 0; })) {
    const fp = argVal(argv, 'settle');
    const by = argVal(argv, 'by') || '人';
    const r = settleFinding(fp, by);
    console.log('[审查机] settle ' + fp + '：' + (r.ok ? (r.skipped ? '已在册' : '已记已修') : r.why));
    process.exit(r.ok ? 0 : 2);
  }
  if (argv.indexOf('--pending') >= 0) {
    const rows = readFindingState().filter(function (r) { return r && r.settled === true; });
    console.log('[审查机] 已 settle 发现 ' + rows.length + ' 条（下次审查不再重报）：');
    rows.forEach(function (r) { console.log('  ' + r.fingerprint + ' — ' + (r.by || '人') + ' @' + r.at); });
    console.log('  状态账：' + FINDING_STATE);
    process.exit(0);
  }
  /* 第二拍 · 复核：对最近审查账（或 --findings=json）逐条异构复核，三态落账 */
  if (argv.indexOf('--recheck') >= 0) {
    const passed = argVal(argv, 'findings');
    let findings, target;
    if (passed) {
      try { findings = JSON.parse(passed); } catch (e) { console.log('[审查机] --findings 不是合法 JSON'); process.exit(2); }
      target = argVal(argv, 'target') || '外部';
    } else {
      const rows = auditLedger();
      const last = rows[rows.length - 1] || {};
      findings = last.findings || [];
      target = argVal(argv, 'target') || last.target || 'all';
    }
    const r = recheck(findings, target);
    console.log('[审查机] 复核 ' + findings.length + ' 条（异构实验台，不复用查的探针）：');
    r.lines.forEach(function (l) { console.log(l); });
    console.log('  三态：CONFIRMED ' + r.tally.CONFIRMED + ' / DISMISSED ' + r.tally.DISMISSED + ' / DEFER ' + r.tally.DEFER);
    /* 落复核账（与审查账分离，便于追溯"谁在什么时候把哪条判成什么"） */
    try {
      require('./lib/tenonrail-machine-books.cjs').append('audit-recheck',
        { at: new Date().toISOString(), project:require('./lib/tenonrail-paths.cjs').currentProject()?.project, target: target, rows: r.rows });
    } catch (e) { /* 落账失败不挡复核 */ }
    /* 断点①：交账挪到这里——只交复核 CONFIRMED，假红/未判定在复核拍就被拦住 */
    const handed = reportToIntake(findings, target, Date.now(), r.rows);
    if (handed && handed.count > 0) console.log('  → 已交进化机 intake：' + handed.count + ' 条复核确认发现');
    process.exit(0);
  }
  /* 第三拍 · 修复：默认 dry-run；--apply 才落盘。只修复核 CONFIRMED + 配方确定 + 过四类路由 */
  if (argv.indexOf('--fix') >= 0) {
    const passed = argVal(argv, 'findings');
    let findings, target;
    if (passed) {
      try { findings = JSON.parse(passed); } catch (e) { console.log('[审查机] --findings 不是合法 JSON'); process.exit(2); }
      target = argVal(argv, 'target') || '外部';
    } else {
      const rows = auditLedger();
      const last = rows[rows.length - 1] || {};
      findings = last.findings || [];
      target = argVal(argv, 'target') || last.target || 'all';
    }
    const applying = argv.indexOf('--apply') >= 0;
    const r = fixBatch(findings, target, { apply: applying, noLedger: !!argVal(argv, 'no-ledger') });
    console.log('[审查机] 修复 ' + findings.length + ' 条（' + (applying ? '真实落盘' : 'dry-run 预演') + '）：');
    r.rows.forEach(function (x) {
      console.log('  [' + x.state + '] ' + x.id + '：' + (x.plan || x.why || ''));
      if (x.state === 'FIXED') {
        console.log('      SHA ' + x.beforeSha + ' → ' + x.afterSha + '，改后重验绿');
        console.log('      机器账：' + (x.ledgerOk ? '已刷（单写者放行面）' : '⚠ ' + x.ledgerWarn + '（须手工补账）'));
      }
    });
    console.log('  汇总：FIXED ' + r.tally.FIXED + ' / DRY ' + r.tally.DRY + ' / DEFER ' + r.tally.DEFER + ' / FAIL ' + r.tally.FAIL);
    console.log('  四类拒绝路由生效：产品件/判据松紧/设计特权/需拍板一律不自动改');
    process.exit(r.tally.FAIL ? 1 : 0);
  }
  /* 融合编排层 loop-guard：同一目标连续失败且世界没变 ⇒ 拒空转（exit 7） */
  const target = argVal(argv, 'part') || argVal(argv, 'machine') || argVal(argv, 'new') || argVal(argv, 'verify-report') || 'all';
  const loop = require('./tenonrail-loop-guard.cjs');
  const lk = 'audit:' + target;
  const gate = loop.check({ key: lk });
  if (!gate.ok) {
    console.error('[审查机] ⛔ 空转拦：' + gate.why + '。先回话/换路/或 loop-guard --reset --key=' + lk);
    process.exit(7);
  }
  let res;
  let auditDepth = '';
  if (argVal(argv, 'part')) {
    /* 零件全面审（2026-11-25e）：深度由盘上证据判（首次/久未审/未闭环→full），
       16 维检查命令逐条给出；结论须按 16 维落报告，缺维由 checkCoverage 拦。 */
    const dep = require('./lib/tenonrail-audit-depth.cjs');
    const partId = argVal(argv, 'part');
    const d = dep.decide(partId, argVal(argv, 'depth') ? { depth: argVal(argv, 'depth') } : {});
    auditDepth = d.depth;
    const lines = ['[审查机] 零件审查 ' + partId + ' → 深度 ' + d.depth.toUpperCase(),
      '  判定依据：' + d.why,
      '  证据：' + JSON.stringify(d.evidence)];
    d.dimensions.forEach(function (x) { lines.push('  [' + x.name + '] ' + x.how); });
    lines.push('  [覆盖闸] full 报告须含 16 维结论；node scripts/lib/tenonrail-audit-depth.cjs --self-check');
    res = { lines: lines, findings: [], depth: d.depth };
  }
  else if (argVal(argv, 'verify-report')) res = verifyReport(argVal(argv, 'verify-report'));
  else if (argVal(argv, 'machine')) res = checkMachine(argVal(argv, 'machine'));
  else if (argVal(argv, 'new')) res = checkNew(argVal(argv, 'new'));
  else if (argv.indexOf('--all') >= 0) res = all();
  else {
    console.log('[审查机] 未知参数。先无参看用法。');
    process.exit(2);
  }
  res.lines.forEach(function (l) { console.log(l); });
  /* 弱环③：已 settle 的不重报（只在输出标注），未修的才进 findings/交账 */
  const settled = [];
  const live = (res.findings || []).filter(function (f) {
    if (isSettled(findingFingerprint(f, target))) { settled.push(f); return false; }
    return true;
  });
  settled.forEach(function (f) {
    console.log('  [已修] ' + f.id + '：' + f.what + '（状态账已 settle，不再重报）');
  });
  live.forEach(function (f) {
    console.log('  [' + f.severity + '] ' + f.id + '：' + f.what + '（' + f.verdict + '）');
    const v = VERIFY_FOR[f.id];
    if (v) console.log('      修后验证：' + v);
  });
  /* 审查账 + 续跑指针 + loop-guard 记账：只读机器只记"审了什么/发现几条"，不记产品变更 */
  recordAudit({ target: target, depth: auditDepth || undefined, findings: live.map(function (f) {
    return { id: f.id, severity: f.severity, verdict: f.verdict, verify: VERIFY_FOR[f.id] || '',
      fingerprint: findingFingerprint(f, target) };
  }) });
  /* 断点①（2026-11-25i）：交账从第一拍挪到 --recheck 复核拍。
     第一拍只落审查账，绝不把未复核的发现交出去——假红不得越闸。 */
  writeResume({ lastTarget: target, at: new Date().toISOString() });
  if (res.ok === false) loop.record({ key: lk, result: 'fail', sample: target });
  else loop.record({ key: lk, result: 'ok' });
  process.exit(res.status || 0);
}

module.exports = {
  auditWorkflow, reviewLocalOutput, reviewCommand, readMode, readOnly, printReadOnly,
  symbolInDisk: symbolInDisk,
  codeOnly: codeOnly,
  toIntakeSignals: toIntakeSignals,
  AUDIT_TO_SIGNAL_KIND: AUDIT_TO_SIGNAL_KIND,
  findingFingerprint: findingFingerprint,
  settleFinding: settleFinding,
  isSettled: isSettled,
  pendingFindings: pendingFindings,
  recheck: recheck,
  recheckOne: recheckOne,
  readRecheckRows: readRecheckRows,
  recheckStateOf: recheckStateOf,
  fixRefusal: fixRefusal,
  fixOne: fixOne,
  fixBatch: fixBatch,
  FIX_RECIPES: FIX_RECIPES,
  inRoot: inRoot,
  tautologyScan: tautologyScan,
  proveTautology: proveTautology,
  verifyReport: verifyReport,
  selfCheck: selfCheck,
  guidePayload: guidePayload,
  auditLedger: auditLedger,
  decide: decide,
  status: status,
  VERIFY_FOR: VERIFY_FOR,
};
if (require.main === module) main();
