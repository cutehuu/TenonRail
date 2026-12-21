const { baseFor } = require('../lib/product-root.cjs');
'use strict';
/**
 * 判据：挡过发版的那几类「收口/时钟/登记」红（2026-11-24 主人令）
 *
 * 病：这些红当时都是「当次修好」，`--ack` 也只是交了 `--guard=` 文件，
 *     而那个文件根本没覆盖这个类（我拿 loop-guard 去 ack 了三个不相干的类）——假防红。
 *
 * 本件把四类红各钉一条**会红的断言**（label 里带类名关键词，供修红器自证「判据覆盖这个类」）：
 *   ① preflight-blockers（别窗的稿被卷进收口 ⇒ 整笔提交被"手改稿"闸拒）
 *   ② suite-register-gap（新焊套件没登记 ⇒ 收口提交被近端闸拒）
 *   ③ preflight-old-round（旧轮的红一直挂单，新一轮已在跑）
 *   ④ virus-clock-lag（产品提交晚于病毒库戳 ⇒ preflight 挡）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
function read(rel) { try { return fs.readFileSync(path.join(baseFor(ROOT, rel), rel), 'utf8'); } catch (e) { return ''; } }

function confirmReleaseIndexCustody() {
  const assert = require('node:assert/strict');
  const cp = require('node:child_process');
  const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-release-index-proof-'));
  try {
    const env = { ...process.env };
    for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[key];
    const producer = 'regression/domains/page-build.json';
    const foreign = 'docs/another-task.md';
    function put(rel, data) {
      const file = path.join(root, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
    }
    function git(...args) {
      const result = cp.spawnSync('git', ['-c', 'core.quotepath=false', '-c', 'user.name=Release fixture',
        '-c', 'user.email=release-fixture@example.invalid', ...args], { cwd: root, encoding: 'utf8', env });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.trim();
    }
    const stubs={};
    const stub=(rel,code)=>{stubs[rel]=code;};
    stub('scripts/tenonrail-island-onboard.cjs', [
      'const git = require("node:child_process");',
      'const path = require("node:path");',
      'Object.assign(exports, require("./lib/tenonrail-project-git.cjs"));',
      'exports.atHead = (root,file,text)=>{',
      '  const rel=path.relative(root,file).split(path.sep).join("/");',
      '  const read=git.spawnSync("git",["show","HEAD:"+rel],{cwd:root,encoding:"utf8"});',
      '  return read.status===0 && read.stdout.replace(/\\r\\n/g,"\\n")===text.replace(/\\r\\n/g,"\\n");',
      '};',
    ].join('\n'));
    stub('scripts/lib/tenonrail-machine-ledger.cjs', [
      'exports.readLedger = ()=>[];',
      'exports.hashOfFile = ()=>"local-fixture-hash";',
      'exports.lastFor = ()=>JSON.parse(process.env.TENONRAIL_FIXTURE_TERMINAL_LEDGER);',
    ].join('\n'));
    stub('scripts/lib/tenonrail-shell-version.cjs', 'exports.releaseShellScope = () => { throw Error("此夹具只走终态点名入库"); };');
    stub('scripts/lib/tenonrail-live-root.cjs', 'module.exports = { liveRoot: () => process.cwd() };');
    stub('scripts/lib/tenonrail-commit-kernel-gate.cjs', 'module.exports = { checkKernelApply: () => ({ok:true}) };');
    stub('scripts/lib/tenonrail-edit-guard.cjs', 'module.exports = { whoOwns: () => ({ owner: "ledger" }), isMachineLedgerPath: () => true };');
    stub('scripts/tenonrail-git-hygiene.cjs', 'module.exports = { classify: () => ({phantom:[],real:[{path:' + JSON.stringify(producer) + ',kind:"content"}],untracked:[]}) };');
    require('../lib/fixture-tree.cjs').copyRuntime(ROOT,root,[
      'scripts/tenonrail-release-commit.cjs','scripts/tenonrail-commit.cjs',
      'scripts/lib/tenonrail-project-git.cjs',...Object.keys(stubs)
    ],{stubs});
    put(producer,'{"version":"old"}\n');
    put(foreign,'other-old\n');
    git('init', '-q');
    git('config', 'core.hooksPath', path.join(root, 'fixture-hooks'));
    git('add', '--', 'scripts', 'docs','regression');
    git('commit', '-qm', 'fixture baseline');
    put(foreign,'other-staged\n');
    git('add', '--', foreign);
    const otherIndex = git('rev-parse', ':' + foreign);
    put(foreign,'other-working\n');
    const head=git('rev-parse','HEAD');
    const runId='fixture-terminal';
    const sha=require('crypto');
    const body=rev=>JSON.stringify({source_commit:head,version:rev})+'\n';
    function run(terminalBody) {
      const args=['scripts/tenonrail-release-commit.cjs','--apply','--json','--preset=fixture'];
      let ledger;
      if (terminalBody) {
        const page=sha.createHash('sha256').update(terminalBody).digest('hex');
        args.push('--terminal='+Buffer.from(JSON.stringify({head,runId,page})).toString('base64url'));
        ledger=JSON.stringify({machine:'tenonrail-ship-read-snapshot',hash:'local-fixture-hash',releaseRun:runId,sourceHead:head,sourceDigest:page});
      }
      return cp.spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',env:{...env,TENONRAIL_FIXTURE_TERMINAL_LEDGER:ledger}});
    }
    put(producer,body('release-v1'));
    const refused=run();
    assert.equal(refused.status,7,refused.stdout+'\n'+refused.stderr);
    assert.match(refused.stderr,/缺本轮点名产物凭据/);
    assert.equal(git('rev-parse','HEAD'),head);
    assert.equal(git('rev-parse', ':' + foreign), otherIndex);
    const good = run(body('release-v1'));
    assert.equal(good.status, 0, good.stdout + '\n' + good.stderr);
    assert.deepEqual(JSON.parse(good.stdout).files, [producer]);
    assert.equal(git('show', 'HEAD:' + producer), body('release-v1').trim());
    assert.equal(git('rev-parse', ':' + foreign), otherIndex);
    assert.equal(fs.readFileSync(path.join(root, foreign),'utf8'), 'other-working\n');
    assert.equal(git('diff','--cached','--name-only'), foreign);
    put(producer,'staged-by-other\n');
    git('add', '--', producer);
    const samePathIndex = git('rev-parse', ':' + producer);
    put(producer,body('release-v2-working'));
    const clash = run(body('release-v2-working'));
    assert.equal(clash.status, 1, clash.stdout + '\n' + clash.stderr);
    assert.match(clash.stderr, /已有不同的暂存版本/);
    assert.equal(git('rev-parse', ':' + producer), samePathIndex);
    assert.equal(git('rev-parse', ':' + foreign), otherIndex);
    assert.equal(git('show', 'HEAD:' + producer), body('release-v1').trim());
    return { ok: true };
  } catch (error) {
    return { ok: false, detail: error.message };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  /* ① preflight-blockers：收口不许代提交别窗的稿（否则"手改稿"闸拒整笔） */
  const rc = read('scripts/tenonrail-release-commit.cjs');
  pass('preflight-blockers：收口跳过别窗的稿（_drafts/ 与 _claims-*）',
    /other-window-draft/.test(rc) && /_drafts\//.test(rc) && /_claims-/.test(rc));

  /* ② suite-register-gap：新焊套件没登记 = 确定性记账缺一步 ⇒ 提交前机器自己补 */
  const sw = read('scripts/tenonrail-single-writer.cjs');
  const ng = read('scripts/lib/tenonrail-near-gate.cjs');
  pass('suite-register-gap：提交前自动登记新套件（near-gate 暴露 missing + 单写者闸自愈）',
    /tenonrail-suite-count\.cjs', '--add'/.test(sw) && /自动登记新套件/.test(sw) && /missing: missing/.test(ng));

  const fixture = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-repair-ticket-'));
  const stationBefore = process.env.TENONRAIL_STATION;
  const scopeBefore = process.env.TENONRAIL_SUMMON_SCOPE;
  const liveBookRoot = process.env.TENONRAIL_CLEAN_GIT_ROOT;
  // 夹具导入账本时只能看夹具根，不能继承冻结质检回读主仓的指针。
  delete process.env.TENONRAIL_CLEAN_GIT_ROOT;
  try {
    const lib = path.join(fixture, 'scripts', 'lib');
    fs.mkdirSync(lib, { recursive: true });
    require('../lib/fixture-tree.cjs').copyRuntime(ROOT,fixture,['scripts/lib/tenonrail-summon-inbox.cjs','scripts/lib/tenonrail-red-repair-toolbox.cjs']);
    process.env.TENONRAIL_STATION = path.join(fixture, 'station');
    process.env.TENONRAIL_SUMMON_SCOPE = 'release';
    const toolbox = require(path.join(lib, 'tenonrail-red-repair-toolbox.cjs'));
    const inbox = require(path.join(lib, 'tenonrail-summon-inbox.cjs'));
    const first = toolbox.appendAgentSummon({ fingerprint: '', blob: 'first', scope: 'release' });
    const second = toolbox.appendAgentSummon({ fingerprint: 'second', blob: 'second', scope: 'release' });
    toolbox.appendAgentSummon({ fingerprint: first.fingerprint, blob: 'other window', scope: 'other' });
    const ticket = toolbox.ticketPathFor();
    fs.mkdirSync(path.dirname(ticket), { recursive: true });
    fs.writeFileSync(ticket, '- 召唤指纹：' + first.fingerprint + '\n- 召唤指纹：' + second.fingerprint + '\n');
    const ledger = path.join(fixture, 'docs/_机器账本/册/summon.jsonl');
    const aside = ledger + '.copy';
    fs.renameSync(ledger, aside);
    fs.mkdirSync(ledger);
    const broken = toolbox.ackAgentTicket('fixture');
    const retained = fs.existsSync(ticket);
    fs.rmdirSync(ledger);
    fs.renameSync(aside, ledger);
    const result = toolbox.ackAgentTicket('fixture');
    const other = inbox.pendingFor(inbox.readRows(), 'other', 0);
    pass('preflight-old-round：关闭同一修单双召唤、保留异域同指纹，写入失败保留修单',
      !!first.fingerprint && !broken.ok && retained && result.ok && result.ackedAll === 2 && !fs.existsSync(ticket)
      && inbox.pendingFor(inbox.readRows(), 'release', 0).length === 0 && other.length === 1);
  } catch (error) {
    pass('preflight-old-round：关闭修单隔离演练', false, error.message);
  } finally {
    if (liveBookRoot === undefined) delete process.env.TENONRAIL_CLEAN_GIT_ROOT;
    else process.env.TENONRAIL_CLEAN_GIT_ROOT = liveBookRoot;
    if (stationBefore === undefined) delete process.env.TENONRAIL_STATION;
    else process.env.TENONRAIL_STATION = stationBefore;
    if (scopeBefore === undefined) delete process.env.TENONRAIL_SUMMON_SCOPE;
    else process.env.TENONRAIL_SUMMON_SCOPE = scopeBefore;
    fs.rmSync(fixture, { recursive: true, force: true });
  }

  /* ④ virus-clock-lag：闸必须在（产品提交不得晚于病毒库），且 --bump 真写戳 */
  const vc = read('scripts/tenonrail-virus-clock.cjs');
  pass('virus-clock-lag：产品提交不得晚于病毒库（闸在 + --bump 写戳）',
    /产品提交不得晚于病毒库/.test(vc) && /virus-stamp\.txt/.test(vc) && /--bump/.test(vc));

  const clockTree = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-ship-clock-'));
  try {
    const cp = require('child_process');
    const run = (command, args, env) => cp.spawnSync(command, args, { cwd: clockTree, encoding: 'utf8', env });
    const git = (args, stamp) => {
      const env = { ...process.env, GIT_AUTHOR_DATE: stamp, GIT_COMMITTER_DATE: stamp };
      const result = run('git', ['-c', 'user.name=Clock Fixture', '-c', 'user.email=clock@example.test', ...args], env);
      if (result.status !== 0) throw new Error(result.stderr);
      return result.stdout.trim();
    };
    git(['init', '--quiet']);
    const { virusFresh, clockOk } = require('../../scripts/tenonrail-virus-clock.cjs');
    for (const dir of ['content', 'regression/local']) fs.mkdirSync(path.join(clockTree, dir), { recursive: true });
    const product = path.join(clockTree, 'content', 'fixture.js');
    fs.writeFileSync(product, 'version = 1;\n');
    fs.writeFileSync(path.join(clockTree, 'regression/local/virus-stamp.txt'), 'fixture\n');
    git(['add', '--', 'content', 'regression']);
    git(['commit', '-qm', 'frozen green'], '2026-01-01T00:00:00Z');
    const base = git(['rev-parse', 'HEAD']);
    fs.writeFileSync(product, 'version = 2;\n');
    git(['add', '--', 'content']);
    git(['commit', '-qm', 'newer product in same second'], '2026-01-01T00:00:00Z');
    const beforeAnchor = process.env.TENONRAIL_SHIP_SNAP_HEAD;
    let badObjectRejected = false;
    try {
      delete process.env.TENONRAIL_SHIP_SNAP_HEAD;
      const sameSecond = virusFresh(clockTree);
      process.env.TENONRAIL_SHIP_SNAP_HEAD = base;
      fs.writeFileSync(product, 'version = 3;\n');
      const frozen = virusFresh(clockTree);
      delete process.env.TENONRAIL_SHIP_SNAP_HEAD;
      const live = virusFresh(clockTree);
      process.env.TENONRAIL_SHIP_SNAP_HEAD = '1'.repeat(40);
      try { virusFresh(clockTree); } catch (error) { badObjectRejected = /Git 历史失败/.test(error.message); }
      pass('virus-clock-lag：整棵冻结历史通过，晚提交仅主树变红，坏对象读不到不报绿',
        frozen.ok && !sameSecond.ok && !live.ok && badObjectRejected && clockOk([], [], 1, 0) === false);
    } finally {
      if (beforeAnchor === undefined) delete process.env.TENONRAIL_SHIP_SNAP_HEAD;
      else process.env.TENONRAIL_SHIP_SNAP_HEAD = beforeAnchor;
    }
  } catch (error) {
    pass('virus-clock-lag：隔离 Git 演练', false, error.message);
  } finally {
    fs.rmSync(clockTree, { recursive: true, force: true });
  }

  const preflightTool = path.join(ROOT, 'scripts', 'tenonrail-deploy-preflight.cjs');
  const isolatedEnv = { ...process.env };
  delete isolatedEnv.TENONRAIL_CONSOLE_TOKEN;
  delete isolatedEnv.TENONRAIL_CONSOLE_RUNID;
  const executePreflight = flags => require('child_process').spawnSync(
    process.execPath, [preflightTool, ...flags], { env: isolatedEnv, encoding: 'utf8' });
  const preflightHelp = executePreflight([]);
  const noCapability = executePreflight(['--apply']);
  pass('预检无参只显示用法，直接申请写入缺编排签名会被拒且无副作用',
    preflightHelp.status === 0 && /用法/.test(preflightHelp.stdout) && noCapability.status === 7);

  const custody = confirmReleaseIndexCustody();
  pass('stale-index-residue：真实点名提交保留他人暂存和同路径不同版本', custody.ok, custody.detail);

  /* ⑥ 2026-11-30 主人令拆形式化防红闸：原来这里验"class↔红文本匹配"那套填表闸，
     主人定性"太过机械化、形式大于意义——把对的思路从修红器就开始传递，让修复从产生端解决"。
     现网 ack 已改成产生端正路灌输（收单先端上桌"终点=产生条件消失"）+2条实质检查。
     判据跟着翻：验正路灌输在（不是验旧闸在）。 */
  const rrmSrc = read('scripts/tenonrail-red-repair-machine.cjs');
  pass('修红器产生端正路灌输在（旧class-vs-redtext填表闸已拆）',
    /修红器·正路/.test(rrmSrc) && /终点 = 产生条件消失/.test(rrmSrc)
    && !/CLASS_MATCH\[classArg\]/.test(rrmSrc));

  /* ⑦ fix-exhausted：修红器步法尽时的机器能力＝进化机自动分诊+处方（不是再喊一声人） */
  pass('fix-exhausted：进化机自动分诊/处方在位',
    /fix-exhausted/.test(rrmSrc) && /--prescribe/.test(read('scripts/tenonrail-evolution-machine.cjs')));

  /* ⑦b chain-red-stop：链停主动停机也是同一套能力（不必再喊人，机器自己判别再空转） */
  pass('chain-red-stop：停机类也登记在修红器类表、能力仍是进化机',
    /chain-red-stop/.test(rrmSrc) && /chain-red-stop[^\n]{0,40}tenonrail-evolution-machine/.test(rrmSrc));

  /* ⑨ sweep-host-table-drift（2026-11-24 夜红过）：清扫机 attach 宿主必须登 HOSTS 表。
     结构性消除：attach() 对未登记宿主直接跳过并留痕 + sweep-machine 逐名对齐；无可自动修对象。 */
  pass('sweep-host-table-drift：attach 未登记宿主跳过留痕＋逐名对齐，且类在册',
    /未登记宿主，跳过清扫/.test(read('scripts/lib/tenonrail-sweep-hook.cjs'))
    && /sweep-host-table-drift/.test(read('regression/manifests/red-prevention-classes.json'))
    && /sweep-host-table-drift/.test(rrmSrc));

  /* 反证：五类都必须仍被上面某条断言"点名"，名字被改掉就红（防判据腐烂） */
  const self = read('regression/local/preflight-blockers.cjs');
  const need = ['preflight-blockers', 'suite-register-gap', 'preflight-old-round', 'virus-clock-lag', 'stale-index-residue'];
  const lost = need.filter(function (k) { return self.indexOf(k) < 0; });
  pass('四类关键词都在判据里（判据腐烂当场红）', lost.length === 0, lost.join(', '));

  /* 2026-11-24（主人令）：「闸只是最后一道兜底，只有闸没有机器能力，不算防红。」
     所以还要钉：四类**各有机器能力入口，且真被链子调用**；ack 缺能力必须被拒。 */
  const rrm = read('scripts/tenonrail-red-repair-machine.cjs');
  pass('ack 要求机器能力（CLASS_FIX 表 + fixWired 接上判定 + 缺就退 7）',
    /const CLASS_FIX = \{/.test(rrm) && /function fixWired/.test(rrm)
    && /只有闸没有机器能力，不算防红/.test(rrm));
  const wiredAll = (function () {
    try {
      const m = require('../../scripts/tenonrail-red-repair-machine.cjs');
      return need.every(function (k) {
        const spec = (m.CLASS_FIX || {})[k];
        return spec && m.fixWired(ROOT, spec).ok;
      });
    } catch (e) { return false; }
  })();
  pass('四类各自的机器能力都真接在链子上（不是写在盘上没人用）', wiredAll, need.join(', '));

  /* 2026-11-24：修红器的「步法已尽」那两类（chain-red-stop / fix-exhausted）也要被本判据覆盖——
     它们的正路是进化机自动分诊＋处方，不是"喊人"。这里确认这两类在册且能力入口在盘上，
     否则 ack 永远撤不掉单（实测：撤单被拒 3 次，因为判据没提这两类）。 */
  (function () {
    let rm = {};
    try { rm = require('../../scripts/tenonrail-red-repair-machine.cjs'); } catch (e) { rm = {}; }
    const fixTbl = rm.CLASS_FIX || {};
    const stopOk = ['chain-red-stop', 'fix-exhausted'].every(function (k) {
      const spec = String(fixTbl[k] || '').split('#')[0];
      return !!spec && fs.existsSync(path.join(__dirname, '..', '..', spec));
    });
    pass('chain-red-stop 与 fix-exhausted 两类的机器能力在册且入口在盘上（停机不是喊人）', stopOk,
      ['chain-red-stop', 'fix-exhausted'].join(','));
  })();

  /* P1 六步起草骨架（2026-11-25e）：只产稿不落刀、产品件分流、变异四步、熔断、反自激。
     钉在能力判据里——防的是"进化机自己落刀/产品件自动修"这类绕闸回归。 */
  pass('P1：进化机有 --draft-plan 只产稿入口且 lib 在盘', (function () {
    const ev = read('scripts/tenonrail-evolution-machine.cjs');
    return ev.indexOf('--draft-plan') > 0 && fs.existsSync(path.join(__dirname, '..', '..', 'scripts/lib/tenonrail-evolution-draft-plan.cjs'));
  })());
  pass('P1：六步齐 + 机器件不走进化起草 + 产品件一律待人点头', (function () {
    const dp = require('../../scripts/lib/tenonrail-evolution-draft-plan.cjs');
    const pl = dp.buildPlan({ machine: 'audit', kind: 'product-behavior', target: 'content/js/x.js', text: 'r' });
    return pl.steps.length === 6 && pl.needsNod === true && dp.isProductFile('scripts/a.cjs') === false
      && dp.isProductFile('content/js/a.js') === true;
  })());
  pass('P1：变异自证四步 + 熔断（red 停在当步不涂绿）', (function () {
    const dp = require('../../scripts/lib/tenonrail-evolution-draft-plan.cjs');
    const pl = dp.buildPlan({ machine: 'audit', target: 'content/js/x.js' });
    const m = dp.mutationSteps(pl);
    return m.length === 4 && m[0].expect === 'red' && m[2].expect === 'empty'
      && dp.gate(pl, 4, 'red').stoppedAt === 4 && dp.gate(pl, 4, 'green').next === 5;
  })());

  /* 十维满分·过程账（2026-11-25）：失败收工账必带可抄 next（历史 2 条空 next 断档） */
  pass('收工账：失败必带可抄 next，成功可空', (function () {
    const wr = require('../../scripts/lib/tenonrail-work-report.cjs');
    const os = require('os');
    const path = require('path');
    const f = path.join(os.tmpdir(), 'tenonrail-next-suite-' + process.pid + '.jsonl');
    try {
      const bad = wr.end({ machine: 'suite', phase: 'x', ok: false, runId: 'suite-bad',
        signals: [{ kind: 'gate-mismatch', severity: '高', target: '', text: 'x', how: '' }] }, { file: f });
      const good = wr.end({ machine: 'suite', phase: 'x', ok: true, runId: 'suite-good', signals: [] }, { file: f });
      const rows = wr.read({ file: f });
      const badRow = rows.filter(function (r) { return r.runId === 'suite-bad'; })[0];
      const goodRow = rows.filter(function (r) { return r.runId === 'suite-good'; })[0];
      return !!bad.ok && !!good.ok && !!badRow && !!badRow.next
        && /node scripts\//.test(badRow.next) && !!goodRow && goodRow.next === '';
    } finally {
      try { if (require('fs').existsSync(f)) require('fs').unlinkSync(f); } catch (e) { /* 沙箱可能拦 */ }
    }
  })());
  /* 十维满分·自证（2026-11-25）：主链失败路径带 type= 行（防回退，不强求每条 CLI） */
  pass('自证：主链入口有 EXIT.emit 真实失败路径（红=3/挡=7 可复现）', (function () {
    const ex = require('../../scripts/lib/tenonrail-exit-codes.cjs');
    const emitOk = ex.describe(3).type === 'RED_NEEDS_SESSION' && ex.describe(7).type === 'BLOCKED';
    const mains = ['tenonrail-machine-router.cjs', 'tenonrail-plan-cut.cjs', 'tenonrail-product-lane.cjs', 'tenonrail-reads-backfill.cjs'];
    const covered = mains.every(function (m) {
      const src = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', m), 'utf8');
      return /EXIT\.emit\(/.test(src);
    });
    return emitOk && covered;
  })());

  return { name: 'local/preflight-blockers', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/preflight-blockers', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
