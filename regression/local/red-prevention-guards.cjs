#!/usr/bin/env node
'use strict';
/** 锁：修红工具箱 prevention 与防红零件在仓内接线 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();

function read(rel) {
  const p = path.join(ROOT, rel.replace(/\\/g, path.sep));
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(n, c) {
    lines.push((c ? '[OK] ' : '[FAIL] ') + n);
    if (!c) ok = false;
  }
  const tb = JSON.parse(read('regression/manifests/red-repair-toolbox.json') || '{}');
  pass('工具箱有 prevention', !!tb.prevention && Object.keys(tb.prevention).length >= 4);
  pass('pass-scope 库存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-suite-pass-scope.cjs')));
  pass('suite-triad 库存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-suite-triad.cjs')));
  pass('machine-commit 库存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-machine-commit.cjs')));
  pass('machine-commit 分桶白名单', read('scripts/lib/tenonrail-machine-commit.cjs').indexOf('validateExplicitPaths') > 0);
  pass('seal-commit explicit 分桶闸', read('scripts/tenonrail-seal-commit.cjs').indexOf('validateExplicitPaths') > 0);
  const sm = read('scripts/tenonrail-suite-machine.cjs');
  pass('套件机 check 含 pass 作用域', sm.indexOf('diagnosePassScope') > 0);
  pass('suite-count --add 补 labels', read('scripts/tenonrail-suite-count.cjs').indexOf('registerLabel') > 0);
  pass('近端闸拦 pass 作用域', read('scripts/lib/tenonrail-near-gate.cjs').indexOf('tenonrail-suite-pass-scope') > 0);
  pass('修红器接 machine-commit', read('scripts/lib/tenonrail-red-repair-machine.cjs').indexOf('tenonrail-machine-commit') > 0);
  pass('改件尾调度存在', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-edit-tail.cjs')));
  pass('提交器失败带指路', read('scripts/lib/tenonrail-machine-commit.cjs').indexOf('tenonrail-edit-tail') > 0);
  pass('写者 exit 库', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-writer-exit.cjs')));
  pass('修红器接 writer-exit', read('scripts/lib/tenonrail-red-repair-machine.cjs').indexOf('tenonrail-writer-exit') > 0);
  pass('preflight 灰区 tail', read('scripts/tenonrail-deploy-preflight.cjs').indexOf('healGrayTail') > 0);
  const failedPreflight = read('scripts/tenonrail-deploy-preflight.cjs');
  pass('预检保留当前红因，发版失败终态交进化机，一次收齐后处理',
    !/tryMachineRedRepair|_修红器-当场红/.test(failedPreflight)
    && /reportCleanReds\(light\)/.test(failedPreflight)
    && /dispatchFailedRound\(st\)/.test(read('scripts/tenonrail-release-auto.cjs')));
  pass('Save 不绑 IDE 钩', read('scripts/lib/tenonrail-edit-tail.cjs').indexOf('TENONRAIL_CURSOR_HOOK_COMMIT') > 0
    && read('scripts/lib/tenonrail-edit-tail.cjs').indexOf('-deferred') > 0);
  pass('IDE 钩仅登记（可选）', read('scripts/tenonrail-edit-tail-hook.cjs').indexOf('saveCommitOnWrite') > 0);
  pass('正路三行含 edit-tail', read('scripts/lib/tenonrail-machine-road.cjs').indexOf('edit-tail') > 0);
  pass('正路写 writer-exit', read('scripts/lib/tenonrail-machine-road.cjs').indexOf('writer-exit') > 0);
  pass('负锁跟读现网库', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-negative-lock-live.cjs')));
  pass('fill-heart 跟读', read('scripts/lib/tenonrail-draft-fill-heart.cjs').indexOf('tenonrail-negative-lock-live') > 0);
  pass('page-build 跟读 heart', read('scripts/tenonrail-page-build.cjs').indexOf('tenonrail-negative-lock-live') > 0);
  pass('修红器拒产品路径', read('scripts/lib/tenonrail-red-repair-machine.cjs').indexOf('PRODUCT_FORBID') > 0);
  const inbox = require('../../scripts/lib/tenonrail-summon-inbox.cjs');
  const toolbox = require('../../scripts/lib/tenonrail-red-repair-toolbox.cjs');
  pass('修红召唤登记和既有钩子均可用，发布端只记录红账',
    toolbox.AGENT_TICKET === inbox.TICKET && typeof toolbox.ackAgentTicket === 'function'
    && read('scripts/tenonrail-red-summon-hook.cjs').includes('additional_context')
    && read('config/archon-hooks.json').includes('tenonrail-red-summon-hook')
    && !read('scripts/tenonrail-release-auto.cjs').includes('writeAgentTicket'));
  pass('工具箱灰区 pending 类', (tb.types || []).some(function (t) { return t.id === 'gray-pending-commit'; }));
  pass('防红拓展库', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-red-repair-prevent.cjs')));
  pass('修法后调防红拓展', read('scripts/lib/tenonrail-red-repair-machine.cjs').indexOf('tenonrail-red-repair-prevent') > 0);
  pass('处方带防红字段', read('scripts/lib/tenonrail-red-prescriptions.cjs').indexOf('prevent:') > 0);
  const machineTypes = (tb.types || []).filter(function (t) { return !t.agentOnly && (t.methods || []).length; });
  pass('机器类 preventKey 或 prevention', machineTypes.every(function (t) {
    return !!t.preventKey || !!(tb.prevention || {})[t.id];
  }));
  pass('发版只读快照', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-ship-read-snapshot.cjs')));
  /* 2026-11-26：从钉死文案「快照质检窗」改钉行为——该文案早已不在编排器，
     但并发污染检测在（D4：快照树内 touchedSince + ship-concurrent.json 落账）。
     验真机制在，不钉具体注释文案。 */
  pass('快照窗不记并发污染', (function () {
    const src = read('scripts/deploy-orchestrator.cjs');
    return /touchedSince\(snapRoot/.test(src) && /快照内污染/.test(src)
      && /ship-concurrent\.json/.test(src);
  })());
  /* 2026-11-24 主人令：heal-loop 下线（红即停→监督方修→resume）。反向锁：它不许回来，
     编排器也不许再出现「自动跟正路再 resume」的循环。 */
  pass('heal-loop 已下线（两份文件不在盘、编排器无 followThenShouldResume）',
    !fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-deploy-heal-loop.cjs'))
    && !fs.existsSync(path.join(ROOT, 'scripts/tenonrail-deploy-heal-loop.cjs'))
    && read('scripts/deploy-orchestrator.cjs').indexOf('followThenShouldResume') < 0);
  pass('发版灰区尾拒文档脏树', (function () {
    const tail = require('../../scripts/lib/tenonrail-edit-tail.cjs');
    return tail.filterTailPaths(['docs/wip/a.md', 'docs/运维维护手册.md']).length === 0
      && tail.filterTailPaths(['scripts/a.cjs']).length === 1
      && String(tail.SHIP_TAIL_RE) !== '';
  })());
  const shipBaseTracked = require('node:child_process').spawnSync('git',
    ['ls-files', '--error-unmatch', '--', 'regression/ship-base.txt'], { cwd: ROOT, encoding: 'utf8' });
  pass('机器仓跟踪发版基准且只在本轮线上验收后推进',
    shipBaseTracked.status === 0 && /step\.id === 'verify' && step\.status === 'ok'/.test(
      read('scripts/deploy-orchestrator.cjs').split('function writeShipBase')[1] || ''));
  pass('发版零件入库闸', fs.existsSync(path.join(ROOT, 'scripts/lib/tenonrail-ship-required-tracked.cjs'))
    && read('scripts/lib/tenonrail-ship-read-snapshot.cjs').indexOf('tenonrail-ship-required-tracked') > 0
    && read('scripts/tenonrail-deploy-preflight.cjs').indexOf('healRequiredTracked') > 0
    && read('scripts/deploy-orchestrator.cjs').indexOf('发版零件未入库') > 0
    && read('scripts/deploy-orchestrator.cjs').indexOf('不准退回主树体检') > 0
    && require('../../scripts/lib/tenonrail-ship-required-tracked.cjs').REQUIRED.includes('regression/lib/red-prevention-baseline.cjs'));
  pass('挂钩实测剥 GIT_DIR', read('regression/local/single-writer.cjs').indexOf('nestedGitEnv') > 0
    && read('regression/local/single-writer.cjs').indexOf('GIT_DIR') > 0
    && read('regression/local/single-writer.cjs').indexOf('GIT_INDEX_FILE') > 0);
  pass('工具箱快照未入库类', (tb.types || []).some(function (t) {
    return t.id === 'snapshot-untracked-required' && t.preventKey === 'snapshot-untracked-required';
  }));
  pass('e2e 防红不是只复核', (tb.types || []).some(function (t) {
    return t.id === 'single-writer-e2e' && t.preventKey === 'e2e-git-env-isolate';
  }));
  const baseline = require('../lib/red-prevention-baseline.cjs');
  const fixed = baseline.byType['snapshot-untracked-required'];
  const nested = baseline.byType['single-writer-e2e'];
  pass('快照缺件样本锁定入库修法', fixed?.preventKey==='snapshot-untracked-required' &&
    fixed.methodId==='commit-untracked-required' && fixed.healOk===true);
  pass('嵌套提交样本锁定独立 Git 环境', nested?.preventKey==='e2e-git-env-isolate' &&
    nested.methodId==='nested-git-env' && nested.healOk===true);
  const guards = baseline.classGuards;
  pass('随包规则的每份判据都有实物，拒绝无目标或产品日志', Object.keys(guards).length===17 &&
    Object.values(guards).every(v=>Object.keys(v).join()==='guard' &&
      /^regression\/[\w/-]+\.cjs$/.test(v.guard) && fs.existsSync(path.join(ROOT,v.guard))) &&
    guards['red-cause-opaque']?.guard==='regression/local/landed-escape.cjs' &&
    guards['counterproof-env-precondition']?.guard==='regression/local/syntax-changed.cjs');
  const temp = require('node:os').tmpdir();
  const fixture = fs.mkdtempSync(path.join(temp,'tenonrail-red-counts-'));
  try {
    const assert = require('node:assert/strict');
    const cp = require('node:child_process');
    const rel = 'regression/manifests/red-repair-toolbox.json';
    const file = path.join(fixture,rel);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    const old = {types:[{id:'fixture',label:'rule',stats:{agent:10}}],updatedAt:'old'};
    const initial = JSON.stringify(old,null,2)+'\n';
    fs.writeFileSync(file,initial);
    const git = (...args) => cp.execFileSync('git',
      ['-c','user.name=fixture','-c','user.email=fixture@example.invalid',...args],{cwd:fixture,encoding:'utf8'}).trim();
    git('init','-q');git('add','--',rel);git('commit','-qm','configured');
    const legacy = structuredClone(old);
    legacy.updatedAt='later';
    legacy.types[0].stats.agent=22;
    const migrated = JSON.stringify(legacy,null,2)+'\n';
    fs.writeFileSync(file,migrated);
    const module = require('../../scripts/lib/tenonrail-red-repair-toolbox.cjs');
    let seals=0;
    const commit = options=>{
      seals++;
      assert.deepEqual(options.files,[rel]);
      git('add','--',rel);git('commit','-qm','legacy baseline');
      return {ok:true,sha:git('rev-parse','HEAD')};
    };
    const sealed = module.sealLegacyCounters(fixture,commit);
    assert.equal(sealed.count,12);
    assert.equal(module.sealLegacyCounters(fixture,commit).changed,false);
    module.bumpStat('fixture','agent',fixture);
    module.bumpStat('fixture','healed',fixture);
    assert.equal(fs.readFileSync(file,'utf8'),migrated);
    assert.equal(git('status','--porcelain','--',rel),'');
    const report = module.projectObservations(module.load(fixture),fixture);
    assert.equal(report.types[0].stats.agent,23);
    assert.equal(report.types[0].stats.healed,1);
    legacy.types[0].label='intentional config change';
    fs.writeFileSync(file,JSON.stringify(legacy));
    assert.throws(()=>module.sealLegacyCounters(fixture,commit),/配置变更/);
    assert.equal(seals,1);
    pass('修红工具箱历史运行计数只封一次，后续计数不碰静态定义，配置变化保留',true);
  } catch (error) { pass('修红工具箱隔离运行计数验收：'+error.message,false); }
  finally { if(path.dirname(fixture)===temp)fs.rmSync(fixture,{recursive:true,force:true}); }
  return { ok: ok, lines: lines, name: 'local/red-prevention-guards' };
}

module.exports = { name: 'local/red-prevention-guards', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}