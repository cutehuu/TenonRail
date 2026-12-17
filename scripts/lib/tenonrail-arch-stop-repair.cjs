#!/usr/bin/env node
'use strict';
/**
 * 架构机 · 停—修—再起（2026-11-21）
 *
 * 红了/坏了：无人值守链立刻停 → 监督方（主会话）技术自决续修 → 修好再起。
 * 主人停点（不可逆、对外承诺、稿内容未拍板）才等人；其余不靠等人。
 *
 * 过程内能修就修；越机器能力边界 → 收工账 + 进化机 --intake。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const LEDGER_REL = 'docs/wip/_架构机停修工单.jsonl';

const OWNER_STOP_RE = [
  /转正式版|promote-stable|上架|商店提交|切\s*DNS|支付通道|改变对外承诺/i,
  /不可逆|删库|DROP\s+TABLE|清空.*用户数据/i,
];

function gitHead() {
  try {
    const r = cp.spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    return r.status === 0 ? String(r.stdout || '').trim() : '';
  } catch (e) { return ''; }
}

function readChainReds(root) {
  const file = path.join(root || ROOT, 'regression', 'manifests', 'ship-chain-reds.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

function isOwnerStopPoint(blob) {
  return OWNER_STOP_RE.some(function (re) { return re.test(String(blob || '')); });
}

/**
 * 发版链 heal-loop / preflight 停点 → 收工报告形状（接 work-report.end）。
 */
function fromDeployStop(opts) {
  const o = opts || {};
  const reds = Array.isArray(o.reds) ? o.reds : [];
  const blob = reds.map(function (r) {
    return [r.message, r.why].concat(r.causeSummary || []).join(' ');
  }).join(' ');
  const ownerStop = o.ownerStop === true || isOwnerStopPoint(blob + ' ' + String(o.reason || ''));
  const signals = [];
  if (String(o.reason || '').trim()) {
    signals.push({
      kind: ownerStop ? 'draft-content' : 'ship-chain-red',
      severity: 'blocking',
      target: '',
      text: String(o.reason).slice(0, 400),
      patched: false,
    });
  }
  reds.slice(0, 8).forEach(function (r) {
    const line = (r.causeSummary && r.causeSummary[0]) || r.message || r.why || '';
    if (!line) return;
    signals.push({
      kind: /suite FAIL|套件红/i.test(line) ? 'ship-suite-red' : 'ship-chain-red',
      severity: 'blocking',
      target: String(r.step || r.gate || ''),
      text: String(line).slice(0, 400),
      patched: false,
    });
  });
  const resume = String(o.resumeCmd || '按原中控任务号回读进化机接手与复验');
  return {
    machine: 'deploy',
    phase: String(o.phase || 'stop-repair'),
    ok: false,
    head: String(o.head || gitHead()),
    signals: signals,
    next: ownerStop ? '（主人停点：不可逆或对外承诺，须主人一句话后再动）' : resume,
    runId: String(o.runId || ('deploy-stop-' + Date.now())),
    ownerStop: ownerStop,
    needsEvolution: o.needsEvolution !== false && !ownerStop,
  };
}

function printStopFooter(report) {
  const r = report || {};
  if (r.ok === true) return;
  const owner = r.ownerStop === true;
  console.log('[鲁班锁] 停—修—再起：链已停（不让无人值守空转）');
  if (owner) {
    console.log('[鲁班锁] 主人停点：须主人拍板后再续');
  } else {
    console.log('[鲁班锁] 监督方续修：技术判定由主会话自决（对照拍板/行业最优），不等你逐条点按钮');
  }
  if (r.next) console.log('[鲁班锁] 修好再起：' + r.next);
  if (r.needsEvolution) {
    /* 2026-11-26 纠正旧假话术：单看 footer 并没有喊进化机，真喊只在 closeStopRepair。
       这里说"待叫醒"；closeStopRepair 喊完后会另印"已叫醒"。 */
    console.log('[鲁班锁] 卡点归机器能力边界 → 进化机待叫醒（真叫在 closeStopRepair）；仍缺零件见收工账');
  }
}

function appendLedger(row, root) {
  const file = path.join(root || ROOT, 'docs', 'wip', '_架构机停修工单.jsonl');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(row) + '\n');
  } catch (e) { /* */ }
}

/**
 * 落账 + 控制台 + 可选进化机 intake（不重开链）。
 */
// 同一次收工只认领一个主人停点。决定只交还原步骤，外部动作仍走原执行入口。
function ownerStopFile(root, task, id) {
  if (!task || !/^[a-f0-9]{24}$/.test(id)) throw Error('待决事项需要原任务身份和有效编号');
  return path.join(root || ROOT, '.tenonrail', 'owner-decisions', id);
}
function openOwnerDecision(root, report, task, now=Date.now()) {
  if (report.ownerStop!==true || !report.runId || !task || !report.phase) return null;
  const evidence=(report.signals || []).map(s=>String(s.text || '')).filter(Boolean);
  if(!evidence.length) return null;
  const request={task,runId:report.runId,phase:report.phase,head:report.head || '',evidence,
    recommendation:'请核实原步骤和影响；确认后由原任务接续，取消即停止该步骤。'};
  const id=require('node:crypto').createHash('sha256').update(JSON.stringify([task,report.runId,report.phase])).digest('hex').slice(0,24);
  const dir=ownerStopFile(root,task,id);
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'request.json');
  try {fs.writeFileSync(file,JSON.stringify({...request,id,openedAt:now,deadline:now+24*3600000}),{flag:'wx',flush:true});}
  catch(e) {if(e.code!=='EEXIST') throw e;}
  const prior=JSON.parse(fs.readFileSync(file,'utf8'));
  if(Object.entries(request).some(([k,v])=>JSON.stringify(prior[k])!==JSON.stringify(v))) throw Error('待决事项的原步骤或证据变更');
  return prior;
}
function ownerDecision(root, task, id, action, now=Date.now()) {
  const dir=ownerStopFile(root,task,id), card=JSON.parse(fs.readFileSync(path.join(dir,'request.json'),'utf8'));
  if(card.task!==task || card.id!==id) throw Error('此待决事项属于另一任务');
  const file=path.join(dir,'decision.json');
  const prior=()=>{try{return JSON.parse(fs.readFileSync(file,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}};
  const actions={确认:'accepted',取消:'cancelled',超时接手:'takeover',查看:''};
  if(!Object.hasOwn(actions,action)) throw Error('待决动作无效');
  let result=prior();
  if(action!=='查看' && !result) {
    if(action==='超时接手' && now<card.deadline) throw Error('原任务尚在答复期限内');
    if(action==='确认' && now>=card.deadline) throw Error('确认已超时，需监督方接手核实');
    try {fs.writeFileSync(file,JSON.stringify({state:actions[action],task,runId:card.runId,phase:card.phase}),{flag:'wx',flush:true});}
    catch(e) {if(e.code!=='EEXIST') throw e;}
    result=prior();
  }
  if(result && action!=='查看' && result.state!==actions[action]) throw Error('待决事项已有不同结论');
  const state=result?.state || (now>=card.deadline?'expired':'pending');
  return {...card,state,next:state==='accepted'?'从原任务的 '+card.phase+' 接续核对；对外执行仍须对应入口验权':state==='takeover'?'监督方从 '+card.phase+' 接管核对，原动作未获批准':state==='cancelled'?'原步骤已取消':card.recommendation};
}

function closeStopRepair(root, report, opts) {
  const o = opts || {};
  if (process.env.TENONRAIL_NO_WORK_REPORT === '1') {
    printStopFooter(report);
    return { skipped: 'no-work-report' };
  }
  let wrEnd = { ok: false };
  try {
    const wr = require('./tenonrail-work-report.cjs');
    wrEnd = wr.end(report, o);
  } catch (e) {
    wrEnd = { ok: false, why: String(e && e.message || e) };
  }
  const row = {
    at: new Date().toISOString(),
    machine: report.machine,
    phase: report.phase,
    ok: false,
    head: report.head,
    next: report.next,
    ownerStop: !!report.ownerStop,
    signals: (report.signals || []).slice(0, 5),
  };
  const ownerCard=openOwnerDecision(root,report,report.taskId || process.env.TENONRAIL_TASK_ID || report.runId);
  if(ownerCard) {
    row.ownerDecision=ownerCard.id;
    console.log('[鲁班锁] 待决 '+ownerCard.id+'　任务 '+ownerCard.task+'　步骤 '+ownerCard.phase+'　'+ownerCard.evidence.join('；')+'　'+ownerCard.recommendation);
  }
  appendLedger(row, root);
  printStopFooter(report);
  let intake = null;
  if (report.needsEvolution && process.env.TENONRAIL_NO_EVOLUTION !== '1') {
    const evo = path.join(root || ROOT, 'scripts', 'tenonrail-evolution-machine.cjs');
    /* 2026-11-27 主人令「自进化不是说说而已」：卡点当场真修+续跑，不是只 --intake 喊一声等人。
       takeover 只碰机器件（灰区），不写稿不进产品件；护栏在进化机侧不变。 */
    intake = cp.spawnSync(process.execPath,
      [evo, '--heal', '--apply', '--takeover', '--resume', '--hours=1'], {
        cwd: root || ROOT,
        encoding: 'utf8',
        timeout: 300000,
        env: Object.assign({}, process.env, { TENONRAIL_NO_WORK_REPORT: '1' }),
      }).status;
    /* 动作回执：footer 说"待叫醒"，这里报真结果——话术与动作一致，不再只印"已尝试"。 */
    console.log('[鲁班锁] 进化机真进场：真修+续跑 退码 ' + intake + (intake === 0 ? '（已修并续跑）' : '（真修失败，需人接手）'));
  }
  return { workReport: wrEnd, intake: intake, ledger: row };
}

function selfCheck() {
  const checks = [];
  function add(name, ok) { checks.push({ name: name, ok: !!ok }); }
  add('fromDeployStop 非主人停点指向原任务与进化机',
    fromDeployStop({ reason: '套件红', reds: [{ causeSummary: ['suite FAIL x'] }] }).ownerStop === false
      && /原中控任务号.*进化机/.test(fromDeployStop({ reason: 'x', reds: [] }).next));
  add('ownerStop 转正式版',
    fromDeployStop({ reason: '准备转正式版', reds: [] }).ownerStop === true);
  add('suite 信号 kind=ship-suite-red',
    fromDeployStop({ reds: [{ causeSummary: ['regression suite FAIL'] }] }).signals.some(function (s) {
      return s.kind === 'ship-suite-red';
    }));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = {
  ROOT: ROOT,
  LEDGER_REL: LEDGER_REL,
  openOwnerDecision, ownerDecision, OWNER_STOP_RE: OWNER_STOP_RE,
  isOwnerStopPoint: isOwnerStopPoint,
  fromDeployStop: fromDeployStop,
  closeStopRepair: closeStopRepair,
  printStopFooter: printStopFooter,
  readChainReds: readChainReds,
  selfCheck: selfCheck,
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
