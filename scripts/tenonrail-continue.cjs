#!/usr/bin/env node
'use strict';

/** 鲁班锁跨窗口恢复卡。检查点留在项目自己的机器账，支持旧单任务记录。 */
const fs = require('node:fs');
const path = require('node:path');
const { bookFiles, inspectRows } = require('./lib/tenonrail-machine-books.cjs');

// 历史无项目行保留旧归属。新事件和续接按本次登记解析，无法唯一识别时不得借用旧项目。
const PROJECT = 'your-project';
function selectedProject(name) {
  const config=require('./lib/tenonrail-project-config.cjs');
  const owner=config.project(name);
  if (process.env.TENONRAIL_PROJECT && config.project().project!==owner.project)
    throw Error('原任务的项目与当前项目不符');
  if (!require('./lib/tenonrail-paths.cjs').projectHome(owner.project)) throw Error('原任务的项目根与登记不符');
  return owner.project;
}
const REL_BOOK = path.join('docs', '_机器账本', '册', 'continue-checkpoint.jsonl');
const LOCAL_BOOK = path.resolve(__dirname, '..', REL_BOOK);
const REAL_BOOK = path.join(require('./lib/tenonrail-live-root.cjs').liveRoot(), REL_BOOK);
function BOOK() { return process.env.TENONRAIL_CONTINUE_SHADOW || REAL_BOOK; }

function write(row, file = BOOK()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const entry = {
    at: new Date().toISOString(),
    from: process.env.TENONRAIL_SESSION || '',
    ...row,
    project: row.project || selectedProject(),
  };
  // 单次追加自带分隔符，前一次中断留下的尾行不会吞掉新记录。
  fs.appendFileSync(file, '\n' + JSON.stringify(entry) + '\n', 'utf8');
  return entry;
}

const PHASES = new Map([
  ['draft-stopped', ['写稿交付待处理', '查看交付报告，处理停点后复验。']],
  ['draft-delivered', ['写稿已交付', '核对开工条件。']],
  ['cut-stopped', ['落刀待处理', '核对落刀报告和当前现场。']],
  ['cut-applied', ['落刀已执行，待确认验收', '查本稿的套件与入库回执。']],
  ['cell-verified', ['格位套件已通过', '核对指针及入库回执。']],
  ['cut-verified', ['落刀测试已结案', '回读入库与验收回执。']],
]);

function checkpointFor({ project = selectedProject(), taskId = '', file = BOOK(),
  reportFile = process.env.TENONRAIL_WORK_REPORT_FILE } = {}) {
  const valid = row =>
    row && typeof row.at === 'string' && typeof row.what === 'string'
    && typeof row.stage === 'string' && typeof row.next === 'string'
    && (row.project === undefined || typeof row.project === 'string')
    && (row.taskId === undefined || typeof row.taskId === 'string');
  const base = inspectRows(file, valid);
  const legacy = file === REAL_BOOK && LOCAL_BOOK !== REAL_BOOK ? inspectRows(LOCAL_BOOK, valid) : null;
  const rows = legacy ? [...new Map(legacy.rows.concat(base.rows).map(row => [JSON.stringify(row), row])).values()]
    .sort((a,b) => a.at.localeCompare(b.at)) : base.rows;
  const damagedLines = base.damagedLines.concat(legacy?.damagedLines.map(n => LOCAL_BOOK + '#' + n) || []);
  const readError = base.readError || legacy?.readError || null;
  const reports = reportFile ? [reportFile]
    : file === REAL_BOOK ? bookFiles('work-report',path.dirname(REAL_BOOK)) : [];
  const scoped = rows.filter(row => (row.project || PROJECT) === project);
  // 工作账可能被多项目共用。只认中控原派发唯一对应的项目和任务，不能把别的项目贴成本项目。
  const owners=new Map();
  for (const row of rows) {
    if (row.from!=='中控' || !row.eventId || !row.taskId) continue;
    const owner={project:row.project || PROJECT,taskId:row.taskId};
    const old=owners.get(row.eventId);
    if (old===undefined) owners.set(row.eventId,owner);
    else if (!old || old.project!==owner.project || old.taskId!==owner.taskId) owners.set(row.eventId,null);
  }
  const workHistory = [];
  const recovered = new Map();
  const reportProblems = [];
  let reportReadError = false;
  for (const reportPath of reports) {
    const report = inspectRows(reportPath);
    if (report.readError) {
      reportReadError = true;
      reportProblems.push(reportPath + '（读取失败：' + report.readError + '）');
    }
    if (report.damagedLines.length) reportProblems.push(reportPath + '（损坏行：' + report.damagedLines.join('、') + '）');
    for (const row of report.rows) {
      const receipt = row.raw?.recovery || row.recovery;
      const source = row.raw || row;
      const phase = PHASES.get(receipt?.state);
      if (!phase || typeof receipt.taskId !== 'string' || typeof source.at !== 'string') continue;
      const owner=owners.get(receipt.consoleRunId);
      if (owner===null || owner && owner.project!==project ||
          [receipt.project,source.project].some(x=>x && x!==project)) continue;
      // 无派发归属的历史记录保留原单项目口径，不能补绑给新项目。
      if (!owner && project!==PROJECT) continue;
      const id = owner?.taskId || receipt.taskId;
      const record = { project, taskId: id, at: source.at, what: receipt.draft,
        stage: phase[0], next: phase[1], receipt: { ...receipt, runId: source.runId, head: source.head } };
      workHistory.push(record);
      const prior = recovered.get(id);
      if (prior && (prior.at > source.at
        || (!prior.receipt.state.startsWith('draft-') && receipt.state.startsWith('draft-')))) continue;
      recovered.set(id, record);
    }
  }
  const tasks = Array.from(new Set(scoped.map(row => row.taskId).concat([...recovered.keys()]).filter(Boolean)));
  const selected = taskId || (tasks.length <= 1 ? (tasks[0] || '') : null);
  const matches = selected === null ? [] : scoped.filter(row => (row.taskId || '') === selected);
  const phase = recovered.get(selected);
  const manual = matches.at(-1);
  const sameRun = phase?.receipt.consoleRunId && phase.receipt.consoleRunId === manual?.eventId;
  const checkpoint = phase && (!manual || phase.at >= manual.at || sameRun) ? phase : (manual || null);
  const history = matches.concat(workHistory.filter(row => row.taskId === selected));
  history.sort((a, b) => a.at.localeCompare(b.at));
  return { checkpoint, history, damagedLines, readError,
    reportProblems, reportReadError,
    taskChoices: !taskId && tasks.length > 1 ? tasks : [] };
}

function taskEvent(input) {
  const { taskId, from, kind, text, evidence, eventId } = input;
  if (!taskId || !from || !['request', 'result'].includes(kind) || typeof text !== 'string' || !text.trim()) {
    throw new Error('任务记录需要任务、来源和实际交付的原文或结果');
  }
  const project=input.project || selectedProject();
  const state = checkpointFor({ taskId, project, file: input.file });
  if (state.readError || state.damagedLines.length) throw new Error('任务账不完整，无法确认该事件是否已记');
  const prior = eventId && state.history.find(row => row.kind === kind && row.from === from && row.eventId === eventId);
  if (prior) {
    if (prior.text !== text || prior.evidence !== (evidence || '')) throw new Error('同一事件身份对应不同内容');
    return prior;
  }
  const request = state.history.findLast(row => row.kind === 'request');
  return write({ project, taskId, from, kind, eventId: eventId || '',
    text, evidence: evidence || '', what: kind === 'request' ? text : (request?.text || '宿主未交付原话'),
    stage: kind === 'request' ? '已收到要求' : text, next: kind === 'request' ? '待处理' : '按任务凭据核对' }, input.file);
}

function latest(options) {
  return checkpointFor(options).checkpoint;
}

function resumeCard(options) {
  const {history, ...state} = checkpointFor(options);
  const cp = state.checkpoint;
  const code = state.readError || state.reportReadError ? 1
    : (state.damagedLines.length || state.reportProblems.length || state.taskChoices.length ? 3 : 0);
  const lines = [];
  if (state.readError) lines.push('检查点账读取失败：' + state.readError);
  if (state.damagedLines.length) lines.push('检查点账损坏行：' + state.damagedLines.join('、') + '。以下仅供人工核对。');
  if (state.reportProblems.length) lines.push('收工账异常：' + state.reportProblems.join('；') + '。以下仅供人工核对。');
  if (state.taskChoices.length) lines.push('此项目有多个任务，请用 --task= 指定：' + state.taskChoices.join('、'));
  if (cp) {
    lines.push('=== 继续 · 恢复卡 ===',
      '项目／任务：' + (cp.project || PROJECT) + '／' + (cp.taskId || '旧式无标识记录'),
      '在做什么：' + (cp.what || '(未记)'),
      '做到哪步：' + (cp.stage || '(未记)'),
      '下一步　：' + (cp.next || '(未记)'));
    if (cp.ctx) lines.push('上下文　：' + cp.ctx);
    if (cp.receipt) lines.push('收工凭据：' + cp.receipt.runId + '／' + (cp.receipt.commit || cp.receipt.head || cp.receipt.state));
    lines.push('检查点时间：' + cp.at + (cp.from ? '（来自 ' + cp.from + '）' : ''));
  } else if (!lines.length) {
    lines.push('此项目或任务还没有检查点。先 --write 记一条当前进度。');
  }
  return { ok: code === 0 && !!cp, canResume: code === 0 && !!cp, code, ...state, human: lines.join('\n') };
}

function selfCheck() {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-continue-'));
  const file = path.join(root, 'continue-checkpoint.jsonl');
  const reportFile = path.join(root, 'phase-reports.jsonl');
  const checks = [];
  const check = (name, ok) => checks.push({ name, ok: Boolean(ok) });
  const packet={id:'task',head:'a'.repeat(40),base:'b'.repeat(40),rules:[],files:[],draft:{path:'docs/test.md'}};
  const response={repository:'owner/project',pr:1,head:packet.head,ci:[{context:'test',state:'success'}],
    reviews:[{id:1,head:packet.base,state:'APPROVED'},{id:2,head:packet.head,state:'CHANGES_REQUESTED'}]};
  const same=taskPrReview(packet,response),stale=taskPrReview(packet,{...response,head:packet.base});
  check('工单归集同提交的评审，保留要求修改的原判且排除旧意见',
    same.status==='same-head' && same.reviews.length===1 && same.reviews[0].id===2 && same.reviews[0].state==='CHANGES_REQUESTED');
  check('不同提交的 PR 不向任务出具评审和 CI 回执',stale.status==='head-mismatch' && !stale.reviews && !stale.ci);
  const sample = { at: '2026-12-02T00:00:00Z', what: '样例', stage: '旧检查点', next: '复验' };
  try {
    check('空账与读取失败有区别', resumeCard({ file }).code === 0 && resumeCard({ file: root }).code === 1);
    fs.writeFileSync(file, JSON.stringify(sample) + '\n', 'utf8');
    check('旧检查点仍可读且无归属行不出现在新项目',
      resumeCard({ file,project:PROJECT }).checkpoint?.stage===sample.stage &&
      !resumeCard({ file,project:'other' }).checkpoint);
    write({ ...sample, taskId: 'a', stage: '已交付' }, file);
    write({ ...sample, taskId: 'b', stage: '已入库' }, file);
    write({ ...sample, project: 'other', taskId: 'a', stage: '另一项目' }, file);
    const first = resumeCard({ file, taskId: 'a' });
    check('项目和任务都匹配才继续', first.canResume && first.checkpoint.stage === '已交付'
      && resumeCard({ file, taskId: 'b' }).checkpoint.stage === '已入库'
      && resumeCard({ file, project: 'other', taskId: 'a' }).checkpoint.stage === '另一项目');
    check('多任务无选项时不自动续跑', !resumeCard({ file }).canResume && resumeCard({ file }).taskChoices.length === 2);
    const event = {taskId:'task-c', from:'terminal', kind:'request', text:'  原始要求\\n保留原话  ', eventId:'req1', file};
    taskEvent(event);
    taskEvent(event);
    taskEvent({...event, kind:'result', eventId:'done1', text:'已完成', evidence:'commit-123'});
    const events = checkpointFor({taskId:'task-c', file}).history;
    check('独立入口按任务回读原文、来源和动作凭据，重复事件只记一次', events.length === 2 && events[0].text === event.text && events[1].what === event.text && events[1].evidence === 'commit-123');
    const report = require('./lib/tenonrail-work-report.cjs');
    const plan = 'docs/wip/sample.md';
    // 这些旧收工样本没有中控派发归属，只能按原单项目复验。
    const scope = { file, reportFile, project:PROJECT, taskId: 'draft:' + plan };
    const record = (r, runId) => report.end({ ...r, runId }, { file: reportFile });
    const drafted = report.fromDraft({ command: '--deliver', plan, ok: true, deliverable: true });
    const cut = report.fromKickoff({ plan, ok: true });
    record(drafted, 'delivered');
    check('历史无主收工行不得认领到新项目',!resumeCard({...scope,project:'other'}).checkpoint);
    check('收工入口自动提供写稿检查点', resumeCard(scope).checkpoint?.receipt.state === 'draft-delivered');
    record(cut, 'applied');
    check('跳过验收的落刀保留待验状态', resumeCard(scope).checkpoint?.receipt.state === 'cut-applied');
    const verified = report.fromKickoff({ plan, ok: true, verified: true, commitSha: 'verified-sha' });
    record(verified, 'verified');
    check('重复收工同轮幂等', record(verified, 'verified').skipped);
    record(drafted, 'late-deliver');
    check('迟到的交付报告保留已验收凭据', resumeCard(scope).checkpoint?.receipt.commit === 'verified-sha');
    const mapped = { taskId: 'named-task', from: '中控', eventId: 'phase-run', file };
    taskEvent({ ...mapped, kind: 'request', text: '校验命名任务' });
    const priorRun = process.env.TENONRAIL_CONSOLE_RUNID;
    try {
      process.env.TENONRAIL_CONSOLE_RUNID = mapped.eventId;
      record(drafted, 'named-deliver');
    } finally {
      if (priorRun === undefined) delete process.env.TENONRAIL_CONSOLE_RUNID;
      else process.env.TENONRAIL_CONSOLE_RUNID = priorRun;
    }
    taskEvent({ ...mapped, kind: 'result', text: '命令已返回' });
    check('同一中控任务优先显示实际阶段，仍可回读原话和执行结果',
      resumeCard({ file, reportFile, taskId: mapped.taskId }).checkpoint?.receipt.runId === 'named-deliver'
      && checkpointFor({ file, reportFile, taskId: mapped.taskId }).history.length === 3);
    const alternate={...mapped,project:'other',eventId:'other-run',kind:'result',text:'落刀完成'};
    taskEvent(alternate);
    const example={...verified,at:new Date(Date.now()+1).toISOString(),runId:'other-cut',
      recovery:{...verified.recovery,consoleRunId:alternate.eventId}};
    fs.appendFileSync(reportFile,'\n'+JSON.stringify(example)+'\n');
    const readOther=()=>checkpointFor({file,reportFile,project:'other',taskId:mapped.taskId}).history;
    check('非默认项目凭唯一派发取本刀凭据，不串入同名任务',
      readOther().some(x=>x.receipt?.runId==='other-cut') &&
      !checkpointFor({file,reportFile,taskId:mapped.taskId}).history.some(x=>x.receipt?.runId==='other-cut'));
    write({...sample,from:'中控',eventId:alternate.eventId,taskId:'conflict'},file);
    check('同一派发号出现两个项目时均不签收',!readOther().some(x=>x.receipt?.runId==='other-cut'));
    fs.appendFileSync(reportFile, '{"unfinished":');
    const partialReport = resumeCard(scope);
    check('收工账截断保留可信阶段，禁止自动续跑',
      !partialReport.canResume && partialReport.checkpoint?.receipt.runId === 'verified');
    const damagedLine = fs.readFileSync(file, 'utf8').split('\n').length;
    fs.appendFileSync(file, '{"unfinished"', 'utf8');
    const damaged = resumeCard({ file, taskId: 'a' });
    check('截断保留可信检查点、位置和禁止自动续跑状态', damaged.checkpoint.stage === '已交付'
      && damaged.damagedLines[0] === damagedLine && !damaged.canResume);
    write({ ...sample, taskId: 'a', stage: '已核对' }, file);
    const recovered = resumeCard({ file, taskId: 'a' });
    check('追加越过截断行并保留诊断', recovered.checkpoint.stage === '已核对'
      && recovered.damagedLines.length === 1 && !recovered.canResume);
  } finally {
    for (const name of fs.readdirSync(root)) fs.unlinkSync(path.join(root, name));
    fs.rmdirSync(root);
  }
  return { ok: checks.every(check => check.ok), checks };
}

// 从验收产生的收工账和入库稿投影；未验收的 Git 改动不会生效。
function specForFile(file, { root = path.resolve(__dirname, '..'), reports = bookFiles('work-report') } = {}) {
  if (!/^(content|api|includes|mobile|pay|download|share|legal)\//.test(file)
    || /[:\\\x00-\x1f*?\[\]]/.test(file) || file.split('/').some(part => !part || part === '.' || part === '..')) {
    throw Error('需要一条仓内产品文件路径');
  }
  const { execFileSync } = require('node:child_process');
  const git = (...args) => execFileSync('git', ['--literal-pathspecs', ...args], {
    cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 12 * 1024 * 1024,
  });
  const { landBlocks } = require('./lib/tenonrail-knife-route.cjs');
  const { replacementApplied } = require('./lib/tenonrail-knife-machine.cjs');
  const changes = git('log', '--first-parent', '--format=%H', 'HEAD', '--', file).trim().split(/\s+/).filter(Boolean);
  const history = [];
  const problems = [];
  const seen = new Set();
  for (const report of reports) {
    const ledger = inspectRows(report);
    if (ledger.readError || ledger.damagedLines.length) {
      problems.push({ report: path.basename(report), error: ledger.readError, damagedLines: ledger.damagedLines });
    }
    for (const entry of ledger.rows) {
      const row = entry.raw || entry;
      const receipt = row.recovery;
      if (row.machine !== 'kickoff' || row.ok !== true || receipt?.state !== 'cut-verified'
        || !/^[a-f0-9]{7,64}$/i.test(receipt.commit || '') || !/^docs\/.+\.md$/.test(receipt.draft || '')) continue;
      const matches = changes.filter(sha => sha.startsWith(receipt.commit));
      if (matches.length !== 1) continue;
      const [commit] = matches;
      const id = commit + ':' + receipt.draft;
      if (seen.has(id)) continue;
      seen.add(id);
      try {
        const plan = git('show', id).replace(/\r\n/g, '\n');
        const blocks = landBlocks(plan).filter(block => block.file === file);
        if (!blocks.length) continue;
        const before = git('show', commit + '^:' + file).replace(/\r\n/g, '\n');
        const after = git('show', commit + ':' + file).replace(/\r\n/g, '\n');
        if (!blocks.every(block => block.oldText && block.newText && block.oldText !== block.newText
          && before.includes(block.oldText) && !replacementApplied(before,block)
          && replacementApplied(after,block))) {
          problems.push({ commit, draft: receipt.draft, error: '稿面换文与提交前后内容不符' });
          continue;
        }
        // 按节边界取完整拍板表，保留决定的原始编号和上下文。
        const start = plan.split(/^## 已拍板[^\n]*\n/m)[1];
        const decisions = start?.split(/^## /m, 1)[0].trim() || '';
        if (!decisions) { problems.push({ commit, draft: receipt.draft, error: '缺拍板原文' }); continue; }
        history.push({ commit, before: git('rev-parse', commit + '^').trim(), draft: receipt.draft,
          decisions, blocks, runId: row.runId, consoleRunId: receipt.consoleRunId || '' });
      } catch (error) {
        problems.push({ commit, draft: receipt.draft, error: '无法核对已入库的原稿或产品版本' });
      }
    }
  }
  history.sort((a, b) => changes.indexOf(a.commit) - changes.indexOf(b.commit));
  const current = history.find(change => change.commit === changes[0]) || null;
  return { file, latestChange: changes[0] || null, status: problems.length ? 'incomplete'
    : current ? 'accepted' : history.length ? 'pending-verification' : 'no-accepted-delta',
    current: problems.length ? null : current, history, problems };
}

// 评审宿主、SSH 配置和默认仓库均由接管项目在本地 Git 配置中声明。
function privatePr(number, repository, taskBound = false) {
  const { execFileSync } = require('node:child_process');
  const root = path.resolve(__dirname, '..');
  const readConfig = key => {
    try { return execFileSync('git', ['config', '--local', '--get', 'tenonrail.' + key],
      { cwd: root, env:require('./lib/tenonrail-project-git.cjs').gitTargetEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
    catch { throw Error('当前项目缺 Git 配置 tenonrail.' + key); }
  };
  const repo = repository || readConfig('reviewRepository');
  if (taskBound && repository && repo!==readConfig('reviewRepository')) throw Error('复审工单只读取当前项目登记的评审仓库');
  const host = readConfig('reviewHost');
  const config = readConfig('reviewSshConfig');
  if (!/^[1-9]\d{0,8}$/.test(number) || !/^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(repo)
    || !/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(host) || !path.isAbsolute(config)) throw Error('PR 编号、项目名或 SSH 配置无效');
  const reply = execFileSync('ssh', ['-F', config, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    '-o', 'ClearAllForwardings=yes', host, 'pr-status ' + repo + ' ' + number],
    { cwd: root, encoding: 'utf8', timeout: 25000, windowsHide: true, maxBuffer: 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'] });
  const state = JSON.parse(reply);
  if (state.repository !== repo || state.pr !== Number(number) || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(state.head)) {
    throw Error('评审回执与点名仓库、PR 或提交不符');
  }
  return state;
}

// 私有服务提供按提交查询的 CI 和 PR 评审。规则和原稿只从任务基线获取。
function taskPrReview(packet,state) {
  const result={task:packet.id,base:packet.base,head:packet.head,repository:state.repository,pr:state.pr,prHead:state.head};
  if (packet.head!==state.head) return {...result,status:'head-mismatch'};
  if (!Array.isArray(state.reviews) || !Array.isArray(state.ci)) throw Error('私有服务未返回评审或 CI 列表');
  const reviews=[];
  for (const row of state.reviews) {
    if (row?.head!==packet.head) continue;
    if (!Number.isSafeInteger(row.id) || row.id<1 || typeof row.state!=='string' || !row.state) throw Error('评审回执缺少编号或状态');
    reviews.push({id:row.id,head:row.head,state:row.state});
  }
  const ci=state.ci.map(row=>{
    if (typeof row?.context!=='string' || !row.context || typeof row.state!=='string' || !row.state) throw Error('CI 回执缺少名称或状态');
    return {context:row.context,state:row.state};
  });
  return {...result,status:'same-head',rules:packet.rules,draft:packet.draft,files:packet.files,ci,reviews};
}

function main(argv) {
  if (argv.includes('--help')) {
    console.log('用法：node scripts/tenonrail-continue.cjs [--json] [--project=<项目>] [--task=<任务>]\n'
      + '      --write --what=<目标> --stage=<阶段> --next=<下一步> [--ctx=<上下文>]\n'
      + '      --request|--result --task=<任务> --source=<宿主> --text=<原话或结论> [--evidence=<凭据>] [--event=<事件>]\n'
      + '      --history --task=<任务> [--project=<项目>] | --spec=<产品路径> | --pr=<编号> [--task=<工作树任务>] [--repository=<属主/仓库>] | --self-check');
    return 0;
  }
  if (argv.includes('--self-check')) {
    const result = selfCheck();
    result.checks.forEach(check => console.log((check.ok ? '[OK] ' : '[FAIL] ') + check.name));
    return result.ok ? 0 : 1;
  }
  const value = name => {
    const inline = argv.find(arg => arg.startsWith(name + '='));
    if (inline) return inline.slice(name.length + 1);
    const index = argv.indexOf(name);
    return index < 0 ? '' : (argv[index + 1] || '');
  };
  if (argv.some(arg => arg === '--pr' || arg.startsWith('--pr='))) {
    try {
      const task=value('--task'), hasTask=argv.some(a=>a==='--task' || a.startsWith('--task='));
      if (hasTask && !task) throw Error('评审凭据需要已登记的工作树任务号');
      const tree=hasTask ? require('./tenonrail-line-orchestrator.cjs').developmentTree : null;
      const packet=tree ? tree('review',task) : null;
      const state=privatePr(value('--pr'),value('--repository'),hasTask);
      if (!packet) { console.log(JSON.stringify(state,null,2)); return 0; }
      const current=tree('status',task);
      if (current.head!==packet.head || current.pending.length || current.active) throw Error('查询私有 PR 期间任务树已变化，请按当前提交重新核对');
      const result=taskPrReview(packet,state);
      console.log(JSON.stringify(result,null,2));
      return result.status==='same-head' ? 0 : 3;
    }
    catch (error) { console.error(error.message); return 3; }
  }
  if (argv.some(arg => arg === '--spec' || arg.startsWith('--spec='))) {
    try {
      const reports = process.env.TENONRAIL_WORK_REPORT_FILE ? [process.env.TENONRAIL_WORK_REPORT_FILE] : bookFiles('work-report');
      const spec = specForFile(value('--spec'), { reports });
      console.log(JSON.stringify(spec, null, 2));
      return spec.status === 'accepted' ? 0 : spec.status === 'incomplete' ? 3 : 4;
    } catch (error) { console.error(error.message); return 2; }
  }
  let project;
  try {
    const names=argv.filter(arg=>arg==='--project' || arg.startsWith('--project='));
    if (names.length>1 || names.length && !value('--project').trim()) throw Error('项目参数为空或重复');
    project=selectedProject(value('--project'));
  } catch (error) {console.error(error.message);return 2;}
  const taskId = value('--task');
  if (argv.includes('--history')) {
    if (!taskId) { console.error('--history 需要 --task=<任务>'); return 2; }
    const state = checkpointFor({ project, taskId });
    console.log(JSON.stringify({ project, taskId, records: state.history, damagedLines: state.damagedLines,
      readError: state.readError, reportProblems: state.reportProblems }));
    return state.readError || state.reportReadError ? 1 : state.damagedLines.length || state.reportProblems.length ? 3 : 0;
  }
  if (argv.includes('--request') || argv.includes('--result')) {
    if (argv.includes('--request') && argv.includes('--result')) return 2;
    try {
      const kind = argv.includes('--request') ? 'request' : 'result';
      taskEvent({ project, taskId, kind, text: value('--text'), from: value('--source'), evidence: value('--evidence'), eventId: value('--event') });
      return 0;
    } catch (error) { console.error(error.message); return 2; }
  }
  if (argv.includes('--write')) {
    const entry = write({ project, taskId, what: value('--what'), stage: value('--stage'),
      next: value('--next'), ctx: value('--ctx') });
    console.log('[继续] 检查点已记：' + entry.at);
    return 0;
  }
  const card = resumeCard({ project, taskId });
  console.log(argv.includes('--json') ? JSON.stringify(card, null, 2) : card.human);
  return card.code;
}

module.exports = { write, specForFile, taskEvent, checkpointFor, latest, resumeCard, selfCheck, BOOK };
if (require.main === module) process.exit(main(process.argv.slice(2)));
