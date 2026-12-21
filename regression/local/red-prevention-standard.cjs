'use strict';
/* 修红器收单和快照套件选择，按现行入口验证。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function exists(rel) { return fs.existsSync(path.join(ROOT, rel)); }

function verifyAcknowledgement(pass) {
  const cp = require('node:child_process');
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-ack-rule-'));
  try {
    const cli = 'scripts/tenonrail-red-repair-machine.cjs';
    require('../lib/fixture-tree.cjs').copyRuntime(ROOT,tmp,[cli,'scripts/tenonrail-red-trace.cjs']);
    const env = { ...process.env, TENONRAIL_CLEAN_GIT_ROOT:tmp,TENONRAIL_MAIN_ROOT:tmp,TENONRAIL_STATION:path.join(tmp,'station'),TENONRAIL_SUMMON_SCOPE:'release' };
    const call = args => {
      const runId='isolated-ack-'+require('node:crypto').randomUUID();
      const grant=require(path.join(tmp,'scripts/lib/tenonrail-console-gate.cjs')).actionEnv(tmp,runId,'tenonrail-red-repair-machine',args,'验收收单');
      return cp.spawnSync(process.execPath,[cli,...args],{cwd:tmp,env:{...env,...grant,TENONRAIL_CONSOLE_RUNID:runId},encoding:'utf8',windowsHide:true,timeout:15000});
    };
    const why = '产生端按工单指纹写单，重复输入复用原凭据';
    const run = reason => call(['--ack','--why='+reason]);
    const ticket=path.join(env.TENONRAIL_STATION,'work-temp','_修红器-立刻修.md');
    const queue=path.join(tmp,'docs','wip','_修红器-Agent召唤.jsonl');
    const book = path.join(tmp,'docs/_机器账本/册/repair-log.jsonl');
    const rows = () => fs.existsSync(book) ? fs.readFileSync(book,'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse) : [];
    fs.mkdirSync(path.dirname(ticket),{recursive:true});
    fs.mkdirSync(path.dirname(queue),{recursive:true});
    const empty = run(why);
    pass('无工单时收单被拒，修红账无新增',empty.status === 7 && /没有立刻修单/.test(empty.stderr) && !rows().length);
    const text = '- 召唤指纹：fix-ack\n';
    fs.writeFileSync(ticket,text);
    const short = run('已修好');
    pass('原因过短时原工单保留',short.status === 7 && fs.readFileSync(ticket,'utf8') === text && !rows().length);
    fs.writeFileSync(queue,'{bad json\n');
    const refused = run(why);
    pass('召唤账损坏时不撤单、不登记修复',refused.status === 7 && /召唤账无法读取/.test(refused.stderr)
      && fs.readFileSync(ticket,'utf8') === text && !rows().length);
    fs.writeFileSync(queue,JSON.stringify({summon:true,scope:'release',fingerprint:'fix-ack',at:new Date().toISOString()})+'\n');
    const generic = fs.readFileSync(queue,'utf8');
    const issue = {summon:true,source:'release-close',scope:'release',fingerprint:'fix-bound',
      runId:'first',consoleRunId:'grant',snapshotHead:'a'.repeat(40),members:[{step:'verify'}]};
    const mixed = text + '- 召唤指纹：fix-bound\n';
    const original = generic + JSON.stringify(issue) + '\n';
    fs.writeFileSync(ticket,mixed);
    fs.writeFileSync(queue,original);
    for (const args of [['--ack','--why='+why],['--dismiss=重复召唤']]) {
      const result = call(args);
      pass(args[0]+' 不能关闭绑定发版任务的混合修单',result.status === (args[0] === '--ack' ? 7 : 2) && /同一任务/.test(result.stdout + result.stderr)
        && fs.existsSync(ticket) && fs.readFileSync(ticket,'utf8') === mixed
        && fs.readFileSync(queue,'utf8') === original && !rows().length);
    }
    const inbox = require(path.join(tmp,'scripts/lib/tenonrail-summon-inbox.cjs'));
    const ack = {scope:'release',fingerprint:'fix-bound',source:'verified-successor',action:'ack',
      runId:'first',consoleRunId:'grant',successor:'second',revision:'12',snapshot:'b'.repeat(40)};
    const count = (...extra) => inbox.pendingFor([issue,...extra],'release',Infinity).length;
    pass('已归档的发版红只认本轮对应的后继线上回执',count(ack) === 0 && count({...ack,consoleRunId:undefined}) === 0
      && [{action:'dismiss'},{source:'manual'},{successor:'first'},{scope:'other'},{runId:'unrelated'},
        {consoleRunId:'another'},{revision:''},{snapshot:issue.snapshotHead}].every(change => count({...ack,...change}) === 1)
      && count({...issue,source:'manual'},{...ack,source:'manual'}) === 1);
    fs.writeFileSync(ticket,text);
    fs.writeFileSync(queue,generic);
    const success = run(why);
    const closed = fs.readFileSync(queue,'utf8').trim().split(/\r?\n/).map(JSON.parse);
    const log = rows();
    pass('按产生端原因撤单，召唤关闭且修红账可回读',success.status === 0 && !fs.existsSync(ticket)
      && closed.some(row => row.action === 'ack' && row.fingerprint === 'fix-ack')
      && log.length === 1 && log[0].raw.what === why && log[0].raw.kind === '治根');
    fs.writeFileSync(ticket,text);
    const summon = {summon:true,scope:'release',fingerprint:'fix-ack',at:new Date().toISOString()};
    fs.appendFileSync(queue,JSON.stringify(summon)+'\n');
    const dismiss = reason => call(['--dismiss='+reason]);
    const denied = dismiss('本轮质量检查失败');
    pass('真实故障不能按误召唤撤销',denied.status !== 0 && fs.existsSync(ticket) && rows().length === 1);
    const dropped = dismiss('重复召唤');
    pass('重复召唤可撤销且不计作修复',dropped.status === 0 && !fs.existsSync(ticket) && rows().length === 1
      && JSON.parse(fs.readFileSync(queue,'utf8').trim().split(/\r?\n/).at(-1)).action === 'dismiss');
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const heal = read('scripts/tenonrail-self-heal.cjs');
  const repair = require(path.join(ROOT, 'scripts/tenonrail-self-heal.cjs'));
  verifyAcknowledgement(pass);
  pass('④ 腐烂锚点棘轮在册', exists('regression/local/anchor-rot.cjs') && exists('regression/manifests/anchor-rot-baseline.json'));
  const scope = require(path.join(ROOT,'scripts/lib/tenonrail-machine-scope.cjs'));
  const names = ['local/ship-ready','local/syntax-changed','local/single-writer','local/ship-quality-gate','local/quality-scan'];
  const registry = names.map(name => ({ name }));
  const plan = snapshot => scope.planExecution(registry, null, {root:ROOT, receipt:{snapshot}});
  const frozen = plan(true), gitTree = plan(false);
  const expected = names.slice(0,-1).map(name => name.split('/').pop()).sort();
  pass('快照只移交需要 Git 的套件，每项说明承接入口',
    JSON.stringify(frozen.skipped.map(item=>item.name).sort()) === JSON.stringify(expected)
    && frozen.skipped.every(item=>/Git/.test(item.why) && /预检|入库/.test(item.why))
    && frozen.names.length === 1 && frozen.names[0] === names.at(-1)
    && gitTree.skipped.length === 0 && names.every(name=>gitTree.names.includes(name)));
  /* 行动表是对象字面量：`'roster-drift': {` 这种键（不是 `id:`） */
  const actionKeys = (heal.match(/^ {2}'[a-z][a-z0-9-]+':\s*\{/gm) || []).length;
  pass('⑥ 机械类自修行动表 ≥ 6 类', actionKeys >= 6, '现 ' + actionKeys + ' 类');
  // 同一条可识别的登记差异，只有已经分诊的机械类才可自动处置。
  const sample = { gate:'registration', message:'点名之外的文件 regression/manifests/arch-parts.json' };
  const proposal = repair.plan({ reds:[
    { ...sample, zone:'green' }, { ...sample, zone:'gray' }, sample,
    { gate:'unclassified', zone:'green', message:'fixture-unrecognized' }
  ] });
  pass('⑦ 自动修复只接获准的已知类别，未知、未分诊及灰区均须保留',
    proposal.heal.length === 1 && proposal.heal[0].kind === 'seal-auto-register'
    && typeof proposal.heal[0].action.run === 'function'
    && proposal.manual.map(row=>row.zone).join() === 'gray,?,green'
    && repair.staleGuard({ stale:true }, false).ok === false);
  pass('⑧ 无人自动撤单入口保持下线',
    !fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-deploy-heal-loop.cjs')));
  /* 2026-11-23（主人问「修红期间我干半截的活会不会被卷进修红提交」）：
     `tenonrail-commit` 本就要求**暂存面必须先清**（`拒绝：暂存面非空`），提交只认 `--file=` 点名 ——
     所以在飞的半截活天然进不了修红提交（除非有人先 `git add` 它，那是人主动叠面）。
     这条把该保证钉住：改回"允许在别人的暂存面上叠"就红。 */
  const commitSrc = read('scripts/tenonrail-commit.cjs');
  pass('⑨ 提交只许点名：暂存面非空即拒（在飞半截活进不了修红提交）',
    /拒绝：暂存面非空/.test(commitSrc) && /--reuse-staged/.test(commitSrc)
    && /commit',\s*'-q',\s*'--only'/.test(commitSrc));
  return { name: 'local/red-prevention-standard', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/red-prevention-standard', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
