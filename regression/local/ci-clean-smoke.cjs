'use strict';
/* 防：!/fail: \['x'\]/（假失败不得当绿）
   防：!/incloud=2/（假清单不得当绿）；字段 `"incloud"` 必须与报告 total 对账
   防（追加面 11-02 18:21）：!/const head = String\(run\('git', \['rev-parse', 'HEAD'\], made\.wt\)\.stdout \|\| ''\)\.trim\(\);/
       ＝取不到 head 也照样写报告那一形；正锁：/^[0-9a-f]{7,40}$/.test(head) 与 !== made.baseHead 两道都在写盘之前
   防：!/judge(report, false)/（豁免只能按「报告 head 是否等于当前 HEAD」传，不许写死成假） */
/* 正锁字面（追加面 11-02 18:21，§4.2-127 环 5／6）：baseHead: made.baseHead（报告字段） ＋ clean.at（体检打印来源时刻的那一处） */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const smoke = require('../../scripts/tenonrail-ci-clean-smoke.cjs');

const OUT = 'regression/manifests/ci-clean-smoke.json';
const SUB = 'regression/ci-subset.json';
const SCRIPT = 'scripts/tenonrail-ci-clean-smoke.cjs';

function read(rel) {
  return fs.readFileSync(path.join(repoRoot(), rel), 'utf8');
}
function judge(report, strictFail) {
  const f = [];
  if (!report || report.version !== 1) f.push('报告缺/版本不对');
  if (!/^[0-9a-f]{7,40}$/.test(String(report && report.head || ''))) f.push('head 不合形');
  if (!(report.total >= 300)) f.push('total 过小');
  if (!Array.isArray(report.fail) || (strictFail !== false && report.fail.length)) f.push('clean 未全绿');
  if (!(report.chunks >= 1)) f.push('chunks 缺失');
  if (typeof report.ran === 'number') {
    const uncovered = Array.isArray(report.uncovered) ? report.uncovered : [];
    const skipped = typeof report.skipped === 'number' ? report.skipped : uncovered.length;
    if (report.ran < 1) f.push('0 实跑');
    /* 2026-11-26：快照模式合法跳过 3 把需真 git 仓的套件（ship-quality-gate/ship-ready/
       single-writer），报告有 skippedBySnapshot 字段。允许 ran >= total - 跳过数；
       无该字段的旧报告/合成用例按 0 处理，不放宽。 */
    const skippedSnap = Array.isArray(report.skippedBySnapshot) ? report.skippedBySnapshot.length : 0;
    if (report.ran < report.total - skippedSnap) f.push('实跑少于清单');
    if (skipped !== uncovered.length) f.push('skipped 与 uncovered 不符');
    if (uncovered.length) f.push('清单件未跑');
    if (report.pass + report.fail.length !== report.ran) f.push('算术不符');
  }
  return f;
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const report = JSON.parse(read(OUT));
  const sub = JSON.parse(read(SUB));
  const headNow = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot(), encoding: 'utf8' }).trim();
  /* 2026-11-26：C1 与绿账派生口径对齐——派生账允许 soft 红记债（ship 轨全绿即可派生，
     见 tenonrail-ci-clean-smoke.cjs:840）。原来 head 相等就要求 fail=[]，派生账 head 正好等于当前 HEAD
     却带 soft 红 ⇒ C1 假红。正路：ship 全绿时不把 soft 红当结构失败；无 failRails 的旧报告
     仍走老口径（fail 必须空），不放宽。 */
  const c1Strict = report.head === headNow && !(report.failRails && Array.isArray(report.failRails.ship)
    && report.failRails.ship.length === 0);
  pass('C1 报告结构', judge(report, c1Strict).length === 0);
  pass('C2 报告与清单一致', report.head !== headNow || report.total === sub.incloud.length);
  const dry = require('../lib/regression-project.cjs').withProject('ci-clean-smoke', () =>
    execFileSync(process.execPath, [path.join(repoRoot(), SCRIPT), '--dry-run', '--json'], { cwd: repoRoot(), encoding: 'utf8' }));
  const selection = JSON.parse((/^TENONRAIL_CLEAN_PLAN=(.*)$/m.exec(dry) || [])[1] || 'null');
  const paths = selection && selection.names.concat(selection.reuse, selection.skipped.map(item => item.name));
  pass('C3 dry-run 实际计划包含冻结身份、完整范围及互不重叠的取证名单',
    !!selection && selection.head === headNow && /^[a-f0-9]{40}$/.test(selection.head)
      && paths.length === sub.incloud.length && new Set(paths).size === paths.length);
  const names = ['local/valid', 'local/red'];
  const receipt = 'TENONRAIL_REGRESSION_RESULT=' + JSON.stringify({ id: 'c3-run', suites: [
    { name: names[0], ok: true }, { name: names[1], ok: false },
  ] });
  const proof = smoke.chunkProof(receipt, 'c3-run', names, 1);
  pass('C3b 组执行必须在原轮给出每把终态，取不到时不能复用',
    proof && proof.failures.join(',') === names[1]
      && smoke.chunkProof('TENONRAIL_LIST=' + JSON.stringify(names), 'c3-run', names, 0) === null
      && smoke.chunkProof(receipt, 'other-round', names, 1) === null
      && smoke.chunkProof(receipt, 'c3-run', names, 0) === null);
  (function () {
    const tmp = path.join(repoRoot(), '.tmp');
    fs.mkdirSync(tmp, { recursive: true });
    const fixture = fs.mkdtempSync(path.join(tmp, 'cost-input-'));
    const manifestDir = path.join(fixture, 'regression', 'manifests');
    const file = path.join(manifestDir, 'knife-cost-readings.json');
    fs.mkdirSync(manifestDir, { recursive: true });
    try {
      const at = Date.parse(execFileSync('git', ['show', '-s', '--format=%cI', headNow],
        { cwd: repoRoot(), encoding: 'utf8' }).trim());
      const now = Date.now();
      const sample = {
        machine: 'kickoff', ok: true,
        recovery: { state: 'cut-verified', commit: headNow.slice(0, 12), draft: 'docs/wip/cost-fixture.md',
          cost: { from: new Date(at).toISOString(), to: new Date(now).toISOString(), activeMin: (now - at) / 60000 } },
      };
      const empty = '{"readings":[]}';
      fs.writeFileSync(file, empty, 'utf8');
      const noProof = smoke.readKnifeCostReadings(fixture, [
        { ...sample, ok: false },
        { ...sample, recovery: { ...sample.recovery, state: 'cut-applied' } },
      ]);
      pass('耗时无可信验收回执时不产生实测读数', noProof.collected === 0 && noProof.readings.readings.length === 0);
      const proof = smoke.readKnifeCostReadings(fixture, [sample, { ...sample, recovery: { ...sample.recovery, commit: headNow } }]);
      const merged = proof.readings.readings;
      pass('已验刀耗时折叠为同一个真实 Git 提交，历史读数文件保持只读',
        proof.collected === 1 && merged.length === 1 && merged[0].commit === headNow
        && merged[0].activeMin === sample.recovery.cost.activeMin && fs.readFileSync(file, 'utf8') === empty);
    } finally {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      fs.rmdirSync(manifestDir);
      fs.rmdirSync(path.dirname(manifestDir));
      fs.rmdirSync(fixture);
    }
  })();
  (function () {
    const runId = 'console-20261202-fixture';
    const dispatch = { runId, intentId: 'machine', machine: 'lib/tenonrail-machine-edit' };
    const start = { ...dispatch, kind: 'dry', at: '2026-01-02T00:00:00Z' };
    const end = { ...dispatch, kind: 'completed', at: '2026-01-02T00:01:00Z', exitCode: 0 };
    const sample = {
      kind: 'task-readings', runId, machine: 'tenonrail-machine-edit', path: 'scripts/tenonrail-example.cjs',
      at: '2026-01-02T00:00:59Z',
      readings: { sha: headNow, wallMs: 59000, latestTest: 'clear', directChecks: 1, paths: 1, changes: { added: 1 } },
    };
    const picks = smoke.verifiedMachineCosts([start, sample, end]);
    pass('只将完成入库且自证通过的机器改件纳入耗时',
      picks.length === 1 && picks[0].commit === headNow && picks[0].cost.activeMin === 59 / 60
      && smoke.verifiedMachineCosts([start, sample]).length === 0
      && smoke.verifiedMachineCosts([start, sample, { ...end, exitCode: 1 }]).length === 0
      && smoke.verifiedMachineCosts([start, { ...sample, path: 'docs/状态.md' }, end]).length === 0
      && smoke.verifiedMachineCosts([start, sample, { ...end, runId: runId + '-other' }]).length === 0);
  })();
  (function () {
    const old = {
      head: '1'.repeat(40), at: '2026-01-02T00:01:00Z', startedAt: '2026-01-02T00:00:00Z',
      executionProof: 1, executed: ['local/known-green', 'old-red'], ranList: ['known-green', 'old-red', 'unproved'],
      fail: ['old-red'], incompleteChunks: [],
    };
    const next = {
      ...old, head: '2'.repeat(40), at: '2026-01-02T00:03:00Z', startedAt: '2026-01-02T00:02:00Z',
      executed: ['new-green'], fail: [],
    };
    const originals = smoke.greenExecutionProofs(next, old, ['known-green', 'unproved', 'old-red']);
    pass('增量报告保留真实原回执，拒绝把合并名单、旧红或未完成当绿',
      Object.keys(originals).sort().join() === 'known-green,new-green'
      && originals['known-green'].head === old.head && originals['known-green'].at === old.at
      && originals['new-green'].head === next.head
      && Object.keys(smoke.greenExecutionProofs({ ...next, incompleteChunks: ['timeout'] }, null, [])).length === 0
      && !Object.hasOwn(smoke.greenExecutionProofs({ ...next, fail: ['known-green'] }, old, ['known-green']), 'known-green'));
  })();
  (function () {
    const meter = require('../../scripts/lib/tenonrail-task-readings.cjs');
    const id='1'.repeat(32), head='a'.repeat(40), product='b'.repeat(40);
    const startedAt='2026-10-11T01:02:03.000Z', at='2026-10-11T01:02:05.000Z';
    const old='2026-10-10T01:02:03.000Z';
    const q={executionProof:1,head,productCommit:product,releaseReceipt:id,startedAt,at,tree:'snapshot',railFilter:'ship',
      total:3,pass:2,ran:2,selection:{head,names:['one'],reuse:['two'],skipped:[{name:'three'}]},
      ranList:['one','two'],executed:['local/one'],skippedBySnapshot:['three'],diagnose:[],replayGroups:[],
      uncovered:[],fail:[],dupName:[],extra:[],incompleteChunks:[],
      greenReceipts:{one:{head,startedAt,at},two:{head,startedAt:old,at:old}}};
    const read=(p={})=>meter.releaseCoverage({...q,...p},id,head,product);
    const coverage=read();
    pass('本轮计量区分实跑、复用、豁免，拒绝同提交旧轮和串仓报告',
      coverage?.complete && coverage.wallMs===2000 && coverage.executed===1 && coverage.reused===1
      && coverage.waived.join()==='three' && !read({releaseReceipt:'0'.repeat(32)})
      && !read({productCommit:head}) && !read({railFilter:''}) && !read({head:product})
      && !read({selection:{...q.selection,reuse:['one']}}));
    const noop=read({selection:{...q.selection,mode:'noop',names:[],reuse:['one','two']},executed:[],
      greenReceipts:{one:q.greenReceipts.two,two:q.greenReceipts.two}});
    pass('同树全复用仍须记录本次范围，失败重复不能凑齐覆盖',
      noop?.complete && noop.executed===0 && noop.reused===2 && noop.receiptId===id
      && !read({pass:1,fail:['one','one']}).complete);
    const red=read({pass:1,fail:['one'],diagnose:[{name:'one'}],greenReceipts:{two:q.greenReceipts.two}});
    pass('无原凭据或丢分组不证明覆盖，红轮保留实际运行读数',
      !read({greenReceipts:{one:q.greenReceipts.one}}).complete && !read({incompleteChunks:['timeout']}).complete
      && !read({executed:[]}).complete && red.complete && red.failed===1 && red.diagnostics===1);
    const p={project:'sample',taskId:'fixture',runId:'console-fixture-launch',intentId:'release',input:'发版'};
    const child={...p,runId:'console-fixture-child',intentId:'machine'};
    const window=[{...p,kind:'planned',at:startedAt},{...child,kind:'dry',at:startedAt},
      {...child,kind:'completed',at,exitCode:0},{...p,kind:'completed',at,exitCode:0}];
    const sample={schema:1,runId:child.runId,sampleId:'fixture-event',provider:'codex',inputTokens:9,outputTokens:2};
    const usage={kind:'task-usage',runId:child.runId,usage:sample};
    const receipt={runId:p.runId,digest:'c'.repeat(64),outcome:{project:p.project,taskId:p.taskId,state:'completed',
      control:{writerRuns:[child.runId]}},runs:[{runId:'round',recordedInGit:true,snapshot:head,productHead:product}]};
    const archive=[{...p,consoleRunId:p.runId,runId:'round',shipIdentity:{snapshotHead:head,productHead:product},
      steps:[{id:'qa_local',ms:2000,status:'ok'}],qaCoverage:coverage}];
    const profile=meter.releaseProfile([...window,usage,usage],receipt,archive);
    pass('嵌套指令不叠加墙钟，监督保留明细，不按派发推算总量',
      profile.wallToReleaseMs===2000 && profile.stages.length===2 && profile.releaseDispatches===1
      && profile.rounds[0].coverage.executed===1 && profile.supervision.length===1
      && profile.supervision[0].usage.inputTokens===9 && !('taskTokens' in profile)
      && !meter.releaseProfile([...window,{...usage,runId:p.runId}],receipt,archive).supervision[0].usage
      && !meter.releaseProfile(window,receipt,[{...archive[0],taskId:undefined}]).rounds[0].coverage);
    const second={...usage,runId:p.runId,usage:{...sample,runId:p.runId}};
    const incomplete=meter.releaseProfile([...window,{...child,kind:'dry',at:startedAt,runId:'console-orphan'},
      usage,second],receipt,archive);
    pass('跨派发复用同一宿主样本不重计，未配对阶段保留缺证',
      incomplete.unpaired.join()==='console-orphan' && incomplete.stages.filter(r=>r.usage).length===1
      && !meter.releaseProfile([...window,{...usage,project:'foreign'}],receipt,archive).supervision[0].usage);
    const bill=(span,sampleId,inputTokens,outputTokens)=>({
      at,kind:'task-usage',project:span.project,taskId:span.taskId,runId:span.runId,
      usage:{schema:1,provider:'codex',project:span.project,taskId:span.taskId,
        runId:span.runId,sampleId,inputTokens,outputTokens,cacheReadTokens:inputTokens}});
    const parentBill=bill(p,'parent-event',20,3), writerBill=bill(child,'writer-event',9,2);
    const measured=(...more)=>meter.releaseProfile([...window,...more],receipt,archive);
    const complete=measured(parentBill,writerBill,writerBill);
    const writer=r=>r.supervision.find(t=>t.runId===child.runId)?.usage;
    pass('同源样本只展示一份，缓存不叠加，监督与阶段明细一致',
      !('taskTokens' in complete) && !('usageCoverage' in complete) && complete.openBindings.length===0
      && complete.stages.length===2 && complete.supervision.length===1 && writer(complete).outputTokens===2
      && writer(complete).inputTokens===9 && writer(complete).cacheReadTokens===9
      && writer(measured(bill(p,'parent-zero',0,0),bill(child,'child-zero',0,0))).inputTokens===0);
    pass('缺阶段样本仍有质量读数，跨项目和同样本冲突不冒充有效回执',
      measured(writerBill).rounds[0].coverage.executed===1 && !writer(measured(parentBill,{...writerBill,project:'other'}))
      && !writer(measured(parentBill,bill(child,'parent-event',1,1)))
      && !writer(measured(parentBill,writerBill,bill(child,'writer-event',15,1)))
      && !('taskTokens' in measured(parentBill,writerBill,bill({...child,taskId:'another',runId:'console-foreign'},'writer-event',9,2))));
    pass('派发归属、输入输出缺项、小数和整数越界各自拒绝',
      !meter.normalizeUsage({...writerBill.usage,taskId:''}) && !meter.normalizeUsage({...writerBill.usage,outputTokens:null})
      && !meter.normalizeUsage({...writerBill.usage,inputTokens:1.5}) && !meter.normalizeUsage({...writerBill.usage,scope:'inclusive'})
      && !meter.normalizeUsage({...writerBill.usage,inputTokens:Number.MAX_SAFE_INTEGER})
      && !meter.normalizeUsage({...writerBill.usage,cacheReadTokens:10})
      && !writer(measured(parentBill,{...writerBill,at:old}))
      && !('taskTokens' in measured(bill(p,'unsafe-sum',Number.MAX_SAFE_INTEGER,0),writerBill))
      && !writer(measured(parentBill,{...writerBill,usage:{...writerBill.usage,taskId:'other'}})));
    const earlier={...p,runId:'console-earlier'};
    const previous=[{...earlier,kind:'planned',at:old},{...earlier,kind:'failed',at:old,exitCode:1}];
    const earlierBill=bill(earlier,'older-failure',2,3);
    const retries=(...extra)=>meter.releaseProfile([...previous,...window,parentBill,writerBill,...extra],receipt,archive);
    const retried=retries(earlierBill);
    pass('重派保留早期失败，未交接子单或未配对阶段仍须上报',
      retried.releaseDispatches===2 && retried.stages.find(t=>t.runId===earlier.runId)?.usage.inputTokens===2
      && retries().stages.some(t=>t.runId===earlier.runId && t.state==='failed' && !t.usage)
      && measured(parentBill,writerBill,{...p,at,kind:'release-product-assigned',childTaskId:'unverified'}).openBindings.includes(p.runId)
      && measured(parentBill,writerBill,{...child,at,kind:'dry',runId:'console-orphan'}).unpaired.includes('console-orphan')
      && measured(parentBill,writerBill,{...child,at,kind:'completed',runId:'missing-start'}).unpaired.includes('missing-start'));
    const productStage={...child,runId:'console-product',taskId:'product-subtask',intentId:'chain'};
    const productReceipt={...receipt,outcome:{...receipt.outcome,control:{writerRuns:[child.runId],
      productRepairs:[{childTaskId:productStage.taskId,childRunId:productStage.runId}]}}};
    const sub=(...extra)=>meter.releaseProfile([...window,parentBill,writerBill,{...productStage,at:startedAt,kind:'dry'},
      {...productStage,at,kind:'completed',exitCode:0},...extra],productReceipt,archive);
    const subBill=bill(productStage,'product-event',5,1);
    pass('子单按交接核验，父子共用样本拒绝认领，缺样本不改变监督范围',
      sub(subBill).supervision.length===2 && sub().supervision.length===2
      && sub(subBill).supervision.some(t=>t.runId===productStage.runId && t.usage?.inputTokens===5)
      && !sub(bill(productStage,'parent-event',5,1)).stages.some(t=>t.usage?.sampleId==='parent-event'));
    const invalid=rows=>{try{meter.releaseProfile(rows,receipt,archive);return false;}catch{return true;}};
    pass('同号多次终态、结束串项目、没有开始时间均不能核算',
      invalid([...window,window.at(-1)]) && invalid([...window.slice(0,-1),{...window.at(-1),project:'foreign'}])
      && invalid(window.slice(1)));
  })();
  const listed = execFileSync(process.execPath, [path.join(repoRoot(), 'regression', 'run.cjs'), 'local', '--only=ci-clean-smoke', '--list'], { cwd: repoRoot(), encoding: 'utf8', env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' }) });
  pass('C21 --list 取真实匹配面', smoke.listNames(listed).join(',') === 'local/ci-clean-smoke');
  pass('C7 失败名单只记真实套件', smoke.failNames('[regression] FAIL list (2): local/a, local/b\n', ['a', 'b', 'c']).join(',') === 'a,b');
  pass('C9 失败名单剥 .cjs 后缀', smoke.failNames('[regression] FAIL list (1): local/a.cjs\n', ['a', 'b']).join(',') === 'a');
  pass('C13 优先汇总行不取夹具红', smoke.failNames('[regression] FAIL list (1): (unnamed)\n[regression] FAIL list (1): local/fixture-red\n[regression] FAIL list: local/ui-matrix.cjs\n', ['ui-matrix', 'other']).join(',') === 'ui-matrix');
  pass('C10 实跑数入账', smoke.ranCount('[regression] mode=local suites=45 only=a,b\n', 47) === 45 && smoke.ranCount('crash', 47) === 47);
  pass('C11 算术不符红', judge({ version: 1, head: 'deadbeef', total: 400, ran: 400, pass: 399, fail: [], skipped: 0, chunks: 2 }).length > 0);
  pass('C12 0 实跑红', judge({ version: 1, head: 'deadbeef', total: 400, ran: 0, pass: 0, fail: [], skipped: 400, chunks: 2 }).length > 0);
  pass('C14 多跑不红（清单外多出来的名字不单独红）', judge({ version: 1, head: 'deadbeef', total: 400, ran: 403, pass: 403, fail: [], skipped: 0, uncovered: [], extra: ['locks/debt-freeze'], chunks: 7 }).length === 0);
  pass('C15 清单件漏跑红', judge({ version: 1, head: 'deadbeef', total: 400, ran: 400, pass: 400, fail: [], skipped: 1, uncovered: ['a'], extra: [], chunks: 7 }).length > 0);
  pass('C16 实跑少于清单红', judge({ version: 1, head: 'deadbeef', total: 400, ran: 390, pass: 390, fail: [], skipped: 0, uncovered: [], extra: [], chunks: 7 }).length > 0);
  pass('C17 skipped 与 uncovered 不符红', judge({ version: 1, head: 'deadbeef', total: 400, ran: 400, pass: 400, fail: [], skipped: 1, uncovered: [], extra: [], chunks: 7 }).length > 0);
  pass('C18 清单展开行可解析', smoke.listNames('noise\nSDY_LIST=["local/a","local/b"]\n').join(',') === 'local/a,local/b' && smoke.listNames('noise only').length === 0);
  pass('C19 覆盖按归一后精确相等', smoke.uncoveredOf([], ['x']).join(',') === 'x' && smoke.uncoveredOf(['locks/debt-freeze'], ['debt-freeze']).length === 0 && smoke.uncoveredOf(['regression/local/a.cjs'], ['a']).length === 0 && smoke.uncoveredOf(['local/lazy-lists-moments'], ['moments']).length === 1);
  pass('C20 覆盖归一与 filterOnly 同形', smoke.uncoveredOf(['local/foo'], ['Foo']).length === 0 && smoke.uncoveredOf(['locks/foo'], ['local/foo.cjs']).length === 0);
  pass('C4 假失败红', judge({ version: 1, head: 'deadbeef', total: 400, fail: ['x'], chunks: 2 }).length > 0);
  pass('C5 空报告红', judge({ version: 1, head: '', total: 0, fail: [], chunks: 0 }).length > 0);
  const runSrc = read('regression/run.cjs');
  pass('C6 点名套件已注册', runSrc.indexOf("require('./local/ci-clean-smoke.cjs'),") >= 0);
  const scriptSrc = read(SCRIPT);
  pass('C8 组内红计数', scriptSrc.indexOf('chunkRed: chunkRed.length') >= 0);
  pass('L2 禁 失败仍退 0', !/process\.exit\(0\)/.test(scriptSrc));
  pass('L2 禁 分块红被吞', !/if\s*\(\s*r\.status\s*!==\s*0\s*\)\s*\{\s*\}/.test(scriptSrc));
  pass('L2 禁 进化缓存回放分块', /TENONRAIL_EVOLVE_RERUN:\s*'1'/.test(scriptSrc));
  pass('L2 禁 旧 HEAD 报告误红', /report\.head !== headNow \|\| report\.total === sub\.incloud\.length/.test(read('regression/local/ci-clean-smoke.cjs')));
  const selfSrc = read('regression/local/ci-clean-smoke.cjs');
  const codeSrc = selfSrc.slice(selfSrc.indexOf('const fs ='));
  const judgeBody = codeSrc.slice(codeSrc.indexOf('function judge(report, strictFail)'), codeSrc.indexOf('async function run()'));
  /* 2026-11-26：从钉死调用字面改钉语义——豁免条件随派生口径升级（ship 全绿即可），
     正路锁三件：① 测试源里用 headNow 参与 strict（不是无脑放行）② judge 体内不认 headNow
     ③ 实现源不写死 judge(report,false)。原字面一升级口径就假红。 */
  pass('L2 禁 豁免写死或挪进 judge 体内（strict 由 headNow 派生）',
    /headNow/.test(selfSrc) && judgeBody.indexOf('headNow') < 0
      && !/judge\(report, false\)/.test(codeSrc));
  pass('L2 分块始终记录进度及超时，一轮只补验无完整凭据的小批',
    /'chunk '\s*\+\s*\(idx\s*\+\s*1\)/.test(scriptSrc) && /label \+ ' start/.test(scriptSrc)
      && /TIMEOUT/.test(scriptSrc) && /if \(replay\(reason\)\) return/.test(scriptSrc)
      && /fileTag\+'-r'\+index,false/.test(scriptSrc));
  pass('L2 禁 分块不传套件超时', /--timeout=\d{5,}/.test(scriptSrc));
  pass('L2 禁 套件 timeoutMs 被全局默认压死', /suite\.timeoutMs/.test(read('regression/lib/suite-runner.cjs')));
  pass('L2 禁 不 prune worktree', /worktree', 'prune'/.test(scriptSrc));
  pass('L2 禁 分离树不接宿主 jsdom', /function linkHostDeps\(wt\)/.test(scriptSrc)
    && /vue-home/.test(scriptSrc) && /symlinkSync/.test(scriptSrc));
  pass('L2 红套件同树再跑一次才卸树', (function () {
    const diag = scriptSrc.indexOf('const diagnose = observedFailures.length ? diagnoseFails(made.wt, observedFailures, proofEnv)');
    /* 写盘点用「报告本体那一次」（REPORT_REL ＋ 报告 JSON），不用泛 `fs.writeFileSync(path.join(ROOT, OUT)`：
       2026-11-23 加 `--tree=` 后账名变成变量，旧锚恒 -1，这三条会假红（实测）。 */
    const write = scriptSrc.indexOf('writeCleanReceipt(ACCOUNT_ROOT, path.join(ACCOUNT_ROOT, REPORT_REL), report)');
    return /function diagnoseFails\(wt, names, proofEnv\)/.test(scriptSrc)
      && diag >= 0 && write >= 0 && diag < write;
  })());

  /* ── 追加面（11-02 18:21 提速令第 4 条，同把不另立条目）：工具静默交坏读数 ── */
  pass('C22 行为核：head 为空串的报告判红（不许当"没跑过"，也不许当绿）',
    judge({ version: 1, head: '', total: 400, ran: 400, pass: 400, fail: [], skipped: 0, uncovered: [], extra: [], chunks: 1 })
      .some(function (f) { return /head 不合形/.test(f); }));
  pass('C23 取数口自核走在写盘之前：head 不合形或与建树那一刻不等 ⇒ 不写报告并退出 2（追加面①）',
    (function () {
      const guard = scriptSrc.indexOf('/^[0-9a-f]{7,40}$/.test(head)');
      const mismatch = scriptSrc.indexOf('!== made.baseHead');
      const write = scriptSrc.indexOf('writeCleanReceipt(ACCOUNT_ROOT, path.join(ACCOUNT_ROOT, REPORT_REL), report)');
      return guard >= 0 && mismatch >= 0 && write >= 0 && guard < write && mismatch < write;
    })());
  pass('C24 报告带来源时刻与 baseHead；体检把不等判成「过期」而不是「读不到」，空 head 判「坏读数」（追加面②）',
    /baseHead: made\.baseHead/.test(scriptSrc)
      && /head: head,/.test(scriptSrc)
      && (function () {
        const a = read('scripts/tenonrail-workflow-audit.cjs');
        return /过期（不是读不到）/.test(a) && /坏读数/.test(a) && /clean\.at/.test(a);
      })());
  pass('L2 禁 坏读数入库那一形回潮（旧「stdout 空串 trim 后照写报告」不得复现）',
    !/const head = String\(run\('git', \['rev-parse', 'HEAD'\], made\.wt\)\.stdout \|\| ''\)\.trim\(\);/.test(scriptSrc));
  /* 2026-11-27：三账同源从 ship-rail 挪回 clean 自己——写账的归写账的核。
     ship-rail 在发版时序里读账会撞写账瞬态、形成自锁；clean 判据在主树跑，时序正确。 */
  (function () {
    const M = 'regression/manifests/';
    function j(rel) { try { return JSON.parse(read(rel)); } catch (e) { return null; } }
    const r = j(M + 'ci-clean-smoke.json');
    const s = j(M + 'ci-clean-smoke.ship.json');
    const h = j(M + 'ci-clean-smoke.hygiene.json');
    if (!r || !s || !h) { pass('三账同源：三份账都在盘', false); return; }
    const union = {};
    (s.fail || []).forEach(function (n) { union[n] = 1; });
    (h.fail || []).forEach(function (n) { union[n] = 1; });
    const fail = (r.fail || []).slice().sort().join(',');
    const names = Object.keys(union).sort().join(',');
    pass('三账同源：两视图恰好划分主账 fail 集（无遗漏／无重复）', fail === names,
      '主账 ' + (r.fail || []).length + ' / 视图 ' + Object.keys(union).length);
    pass('三账同源：两视图 head 与主账一致（同源派生）',
      !!r.head && r.head === s.head && r.head === h.head);
  })();
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/ci-clean-smoke', run: run, judge: judge };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
