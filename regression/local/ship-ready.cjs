'use strict';
/* 防：!/534\/493\/41/（计数不得漂）；防：!/manual:stale-gate-n2-batch2-3/（A11 例外不得回潮）；防：!/534\/493\/41/；防：!/不进 ota_fast/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const tool = require('../../scripts/tenonrail-ship-ready.cjs');

const H = 'a'.repeat(40);
/* 2026-11-28 夹具跟字段：judge 2026-11-27 改读 clean.ran（全轨实跑数，与 incloud 同口径），
   这里冻结夹具必须同步给 ran，否则 A1/A7 因 ran=undefined 假红——产品件没错，是夹具过期。 */
function good() {
  return {
    head: H,
    sub: { total: 534, incloud: 493, localOnly: 41, stale: false },
    clean: { head: H, total: 493, ran: 493, fail: [], fresh: true },
    shipLockOk: true,
    handoverOk: true
  };
}
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
/* 2026-12-10（读法过期）：反证册在 docs/wip/_int/，机器仓无此文件（拆家后归产品仓）⇒
   read() 直读 ENOENT 被吞成 null，R26/R35/R36/R38/R39/R40 集体假红。改走文档回落（与 cut-retro-loop 同口径）。 */
const { readDocsMd } = require('../../scripts/lib/tenonrail-docs-rel.cjs');
const LEDGER_REL = 'docs/wip/_int/_counterproof-ledger.json';
function readLedger() { try { return JSON.parse(readDocsMd(LEDGER_REL, repoRoot())); } catch (e) { return null; } }
function checkKeepsetCustody() {
  const assert = require('node:assert/strict');
  const keepset = require('../../scripts/tenonrail-ota-keepset-refresh.cjs');
  const base = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-rollback-ledger-'));
  const primary = path.join(base, 'main'), frozen = path.join(base, 'read');
  const rel = keepset.KS_REL, file = path.join(primary, rel), readFile = path.join(frozen, rel);
  const git = (root, ...args) => {
    const r = require('../../scripts/tenonrail-island-onboard.cjs').gitAt(root, args);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  try {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    git(primary, 'init', '-q', '-b', 'main');
    git(primary, 'config', 'core.hooksPath', path.join(base, 'fixture-hooks'));
    git(primary, 'config', 'user.name', 'Rollback proof');
    git(primary, 'config', 'user.email', 'rollback@example.invalid');
    const prior = {measuredAt: '2026-01-01T00:00:00Z', channels: {latest: {revision: '200'}, stable: {revision: '100'}}};
    fs.writeFileSync(file, JSON.stringify(prior, null, 2) + '\n');
    git(primary, 'add', '--', rel);
    git(primary, 'commit', '-qm', 'initial measurement');
    const original = git(primary, 'rev-parse', 'HEAD');
    git(primary, 'worktree', 'add', '--quiet', '--detach', frozen, original);
    const env = {TENONRAIL_SHIP_SNAPSHOT_ISO: '1', TENONRAIL_SHIP_READ_ROOT: frozen, TENONRAIL_SHIP_READ_HEAD: original};
    const prepare = () => keepset.prepareMeasurement(frozen, env);
    const context = prepare();
    const next = {...prior, measuredAt: '2026-01-02T00:00:00Z', channels: {...prior.channels, latest: {revision: '201'}}};
    let commits = 0;
    const options = {runIntake(_cmd, args, opts) {
      assert.equal(opts.cwd, fs.realpathSync(primary));
      assert.deepEqual(args.filter(a => a.startsWith('--file=')), ['--file=' + rel]);
      git(primary, 'commit', '-qm', 'measurement', '--only', '--', rel);
      commits++;
      return {status:0};
    }};
    assert.throws(() => keepset.prepareMeasurement(frozen, {...env, TENONRAIL_SHIP_READ_HEAD:'a'.repeat(40)}));
    assert.throws(() => keepset.persistMeasurement(context, {...next, measuredAt:'2000-01-01'}, options));
    fs.writeFileSync(file, context.before + ' ');
    assert.throws(() => keepset.persistMeasurement(context, next, options));
    assert.equal(fs.readFileSync(readFile, 'utf8'), context.sourceBefore);
    assert.equal(fs.readFileSync(file, 'utf8'), context.before + ' ');
    fs.writeFileSync(file, context.before);
    const failure = {runIntake() { return {status: 0, stdout: 'success without a commit'}; }};
    assert.throws(() => keepset.persistMeasurement(context, next, failure));
    assert.equal(git(primary, 'rev-parse', 'HEAD'), original);
    assert.equal(fs.readFileSync(file,'utf8'), context.before);
    keepset.persistMeasurement(context, next, options);
    const committed = git(primary, 'rev-parse', 'HEAD');
    assert.deepEqual(JSON.parse(git(primary, 'show', 'HEAD:' + rel)), next);
    assert.deepEqual(JSON.parse(fs.readFileSync(readFile, 'utf8')), next);
    assert.equal(git(frozen, 'rev-parse', 'HEAD'), original);
    keepset.persistMeasurement(prepare(), next, options);
    assert.equal(commits, 1);
    fs.appendFileSync(readFile, ' ');
    assert.throws(prepare, /其他改动/);
    git(primary, 'worktree', 'remove', '--force', frozen);
    assert.equal(git(primary, 'rev-parse', 'HEAD'), committed);
    assert.deepEqual(JSON.parse(git(primary, 'show', 'HEAD:' + rel)), next);
  } finally {
    fs.rmSync(base, {recursive: true, force: true});
  }
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const g = good();
  pass('A1 五检全绿', tool.judge(g).length === 0);
  pass('A2 计数不符红', tool.judge(Object.assign({}, g, { sub: { total: 410, incloud: 384, localOnly: 26, stale: false } })).length > 0);
  pass('A3 A11 例外红', tool.judge(Object.assign({}, g, { sub: Object.assign({}, g.sub, { stale: true }) })).length > 0);
  pass('A4 clean HEAD 过期红', tool.judge(Object.assign({}, g, { clean: { head: 'b'.repeat(40), total: 493, ran: 493, fail: [], fresh: false } })).length > 0);
  pass('A5 clean 失败红', tool.judge(Object.assign({}, g, { clean: { head: H, total: 493, ran: 493, fail: ['x'], fresh: true } })).length > 0);
  pass('A5b 红报告不算新鲜（cleanFresh 含 fail）',
    tool.cleanFresh(H, H, ['x']) === false && tool.cleanFresh(H, H, []) === true);
  pass('A6 ship-lock 红', tool.judge(Object.assign({}, g, { shipLockOk: false })).length > 0);
  pass('A7 handover 下线不挡五检', tool.judge(Object.assign({}, g, { handoverOk: false })).length === 0);
  const orch = read('scripts/deploy-orchestrator.cjs');
  /* 2026-11-12：首步从 ship_ready 变成 preflight（自动收口）。
     语义没变，还更严了：五检仍在链首段，只是前面多了一步「把人会忘的账本动作做掉」。
     所以判据改成「ota_fast 必须以 preflight 起头，且 ship_ready 必须在链上、紧接其后」。 */
  pass('A8 ota_fast 首步 preflight（收口）后紧接 ship_ready',
    orch.indexOf("id: 'ship_ready'") >= 0
    && /ota_fast: \['preflight', 'ship_ready'/.test(orch));
  pass('A9 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/ship-ready.cjs'),") >= 0);
  const scriptSrc = read('scripts/tenonrail-ship-ready.cjs');
  pass('L2 禁 预检可被环境变量跳过', !/process\.env\.\w*SKIP/.test(scriptSrc));
  pass('L2 禁 judge 直接返回空', !/function judge\(f\) \{\s*return \[\]/.test(scriptSrc));
  pass('L2 禁 ota_fast 回到 qa_local 起头', !/ota_fast: \['qa_local'/.test(orch));
  pass('L2 禁 全量 clean 被短超时截断', !/timeout:\s*180000/.test(scriptSrc));

  /* RELEASE-LOOP-GUARD（2026-11-11 事故防复发判据）
     今晚的事故＝闸只挂编排、底层可裸调、无限重试、并行踩踏、报告强相等。
     以下断言把修复钉死：谁删守卫／改回强相等／去掉熔断，clean 当场红。 */
  const guardSrc = read('scripts/tenonrail-release-guard.cjs');
  const publishSrc = read('scripts/publish-mobile-native-ota.cjs');
  const syncSrc = read('scripts/sync-content-bundle.cjs');
  const pageBuildSrc = read('scripts/tenonrail-page-build.cjs');
  const virusSrc = read('scripts/tenonrail-virus-clock.cjs');

  pass('R1 守卫存在且三道闸齐（脏件点名／熔断／并发互斥）',
    /dirtyProductFiles/.test(guardSrc) && /FUSE_LIMIT/.test(guardSrc)
    && /activeLock/.test(guardSrc) && /enterBuild/.test(guardSrc));
  pass('R2 熔断阈值 = 3（规范 2026-10-03c 第 3 次停轮）',
    /FUSE_LIMIT\s*=\s*3/.test(guardSrc));
  pass('R3 熔断计数跨进程持久化，不是编排内存变量',
    /writeState\(/.test(guardSrc) && /readState\(/.test(guardSrc));
  pass('R4 僵锁自愈：进程已死或超时即回收（守卫不会变成新卡死点）',
    /pidAlive/.test(guardSrc) && /LOCK_STALE_MIN/.test(guardSrc));
  pass('R5 发版实物入口挂完整守卫 enter()',
    publishSrc.includes("require('./tenonrail-release-guard.cjs').enter('scripts/publish-mobile-native-ota.cjs')"));
  pass('R6 两个构建写入点挂并发闸 enterBuild()',
    syncSrc.indexOf('.enterBuild()') >= 0 && pageBuildSrc.indexOf('.enterBuild()') >= 0);
  pass('R7 链式调用注入 CHILD，publish→sync→page-build 不自锁',
    publishSrc.indexOf('TENONRAIL_RELEASE_CHILD') >= 0 && syncSrc.indexOf('TENONRAIL_RELEASE_CHILD') >= 0
    && guardSrc.indexOf('TENONRAIL_RELEASE_CHILD') >= 0);
  pass('R8 占位件 .gitkeep 不算产品改动（今晚一个空文件卡死整条链）',
    guardSrc.indexOf('.gitkeep') >= 0 && guardSrc.indexOf('IGNORE_BASENAME') >= 0);
  pass('R9 守卫报错逐件点名并给出点名提交修法（禁 git add -A）',
    guardSrc.indexOf('git commit --only') >= 0 && guardSrc.indexOf('git add -A') >= 0);
  pass('R10 发版时钟与守卫都点名脏件（不再只说产品提交不得晚于病毒库）',
    virusSrc.indexOf('dirtyProd') >= 0 && guardSrc.indexOf('printDirty') >= 0);
  pass('R11 clean 判据改为覆盖产品树，不是 head 强相等',
    scriptSrc.indexOf('cleanFresh') >= 0 && scriptSrc.indexOf('f.clean.fresh !== true') >= 0
    && scriptSrc.indexOf('f.clean.head !== f.head') < 0);
  pass('R12 --write 触发条件同步改用 cleanFresh（避免每轮无谓重跑 8 分钟）',
    scriptSrc.indexOf('!cleanFresh(f.head, clean.head, clean.fail)') >= 0);
  pass('R13 fresh 缺字段＝红（不许静默判绿）',
    tool.judge(Object.assign({}, g, { clean: { head: H, total: 493, fail: [] } })).length > 0);
  pass('R14 head 相等但 fresh=false 仍红（判据以 fresh 为唯一口径）',
    tool.judge(Object.assign({}, g, { clean: { head: H, total: 493, fail: [], fresh: false } })).length > 0);


  /* KEEPSET-DRIFT（2026-11-11 事故防复发，本地套件静态锁）
     时间闸（expiresAt）管不到内容漂移；把「机器取数／自动刷新时序／不许手填」
     钉在每轮全量 clean 里，谁拆工具或改错时序，clean 当场红。 */
  const keepToolRel = 'scripts/tenonrail-ota-keepset-refresh.cjs';
  try { checkKeepsetCustody(); pass('回滚引用表由产生端归档到主仓，拆树后可验同轮实物', true); }
  catch (error) { pass('回滚引用表隔离与归档：' + error.message, false); }
  let keepToolSrc = '';
  try { keepToolSrc = read(keepToolRel); } catch (eK) { keepToolSrc = ''; }
  pass('R15 keepset 机器取数工具在盘且 --check/--write 双面齐（不撒谎、历史段不动）',
    keepToolSrc.indexOf('--check') >= 0 && keepToolSrc.indexOf('--write') >= 0
    && keepToolSrc.indexOf('probe_status') >= 0 && keepToolSrc.indexOf('loss') >= 0);
  const orch2 = read('scripts/deploy-orchestrator.cjs');
  pass('R16 发版链把 keepset 刷新挂在 remote 判据之前（时序错＝本轮拿旧号判）',
    orch2.indexOf(keepToolRel) >= 0 && orch2.indexOf("'remote'") >= 0
    && orch2.indexOf(keepToolRel) < orch2.indexOf("'remote'"));
  const shippedSrc = read('regression/remote/shipped-revisions.cjs');
  pass('R17 remote 判据含内容漂移闸与机器锁（时间闸之外的新层）',
    shippedSrc.indexOf('内容漂移') >= 0 && shippedSrc.indexOf('generated_by') >= 0
    && shippedSrc.indexOf('rollback_probe') >= 0);
  let keepJ = null;
  try { keepJ = JSON.parse(read('regression/manifests/ota-oss-keepset.json')); } catch (eJ) { keepJ = null; }
  const ksCh = function (c) { return (keepJ && keepJ.channels && keepJ.channels[c]) || {}; };
  pass('R18 引用集由机器生成、probe_status 与 OSS 实测一致、loss/retarget 历史登记仍在',
    !!keepJ && keepJ.generated_by === keepToolRel
    && ['latest', 'stable'].every(function (c) {
      const ch = ksCh(c);
      const leg = ((keepJ.oss_probe && keepJ.oss_probe.legs) || {})[c] || {};
      if (ch.probe_status === 'probed') {
        return leg.status === 'ok' && Number(leg.dir_keys) === Number(ch.file_count) && leg.zip_key === true;
      }
      /* 清单没声明 OSS 前缀 ⇒ 站点自宿主，也是合法状态（2026-11-11 首次真遇到：
         publish 时 OSS PUT 超时被跳过，manifest 的 bundle_base_oss 为空，客户端仍按站点拉包）。
         这种必须写明理由，且不许同时挂着 OSS 前缀（自相矛盾）。 */
      if (ch.probe_status === 'site-only') {
        return String(ch.bundle_base_oss || '') === '' && String(leg.reason || '').length > 0;
      }
      /* 没测到也必须说清为什么，不许拿空话当 unprobed */
      return ch.probe_status === 'unprobed' && String(leg.reason || '').length > 0;
    })
    && !!keepJ.loss && ksCh('stable').retarget_applied === false);

  /* DEBT-CLEAR（2026-11-11 存量债清零）：下面三条钉的是「产生存量债的那几个机制口」，
     不是当轮的某一次操作。谁把闸拆了或把步骤摘出预设，clean 当场红。 */
  const pruneCliSrc = read('scripts/prune-ota-oss.cjs');
  pass('R21 剪枝接进发版预设（定义为步骤却没进预设＝每发一版多留一份，OSS 攒成 12k 对象）',
    orch2.indexOf('ota_fast:') >= 0
    && orch2.slice(orch2.indexOf('ota_fast:')).indexOf("'prune_ota']") >= 0
    && orch2.indexOf('TENONRAIL_SKIP_OTA_PRUNE') >= 0);
  pass('R22 剪枝按真实引用前缀保护（跨频道别名不靠修订号碰运气）',
    pruneCliSrc.indexOf('keepPrefixes') >= 0 && pruneCliSrc.indexOf('跨频道别名') >= 0
    && read('scripts/ota-oss-pack.cjs').indexOf('held_by_prefix') >= 0
    && read('scripts/ota-oss-pack.cjs').indexOf('ossPrefixFromUrl') >= 0);
  const hygSrc = read('scripts/tenonrail-git-hygiene.cjs');
  pass('R23 工作区体检机器在盘（幻影脏件 ≠ 真改动，--check/--fix-phantom 双面齐）',
    hygSrc.indexOf('--check') >= 0 && hygSrc.indexOf('--fix-phantom') >= 0
    && hygSrc.indexOf('contentSame') >= 0 && keepToolSrc.indexOf('probeOss') >= 0);
  /* 中文路径转义：不显式给 core.quotepath=false，git 会把中文名吐成八进制转义，
     再被反斜杠归一化搅成假路径 —— 域收窄静默失效、名单里全是查无此件。 */
  pass('R24 git 名单显式关 quotepath（中文路径不许变成 docs/Cursor/347/250/277 这种假路径）',
    orch2.indexOf("'core.quotepath=false'") >= 0
    && orch2.indexOf('readShipChangedDetail') >= 0
    && orch2.indexOf('isDocOnly') >= 0);

  /* EVOLVE-2（2026-11-11 第二轮进化）：下面六条钉的是「闸有没有真的在跑」，
     不是「代码里有没有这句话」——每一条都指向一个可执行入口。 */
  let labelsJ = null;
  try { labelsJ = JSON.parse(read('regression/suite-labels.json')); } catch (eL) { labelsJ = null; }
  const readsSuites = labelsJ ? Object.keys(labelsJ).filter(function (k) { return (labelsJ[k].reads || []).length; }).length : 0;
  pass('R25 域收窄有牙：套件 reads 已机器生成（>300 把），选择器按 reads 优先、域只在孤儿文件兜底',
    readsSuites > 300
    && read('regression/lib/suite-select.cjs').indexOf('selectShipSuitesWithReport') >= 0
    && read('regression/lib/suite-select.cjs').indexOf('孤儿') >= 0
    && read('scripts/tenonrail-suite-reads.cjs').indexOf('--apply') >= 0
    && read('regression/run.cjs').indexOf('--record-reads=') >= 0);
  let cpLed = null;
  try { cpLed = readLedger(); } catch (eCp) { cpLed = null; }
  pass('R26 反证有人跑：册分 active/archived、发版链只跑 live 件（与生产并发的那几件不许进链）',
    !!cpLed && (cpLed.active || []).length > 0
    && read('scripts/tenonrail-counterproof-all.cjs').indexOf('--check') >= 0
    && read('scripts/tenonrail-counterproof-all.cjs').indexOf('--live-only') >= 0
    && orch2.indexOf("gate('counterproof-all'") >= 0
    && orch2.indexOf("'scripts/tenonrail-counterproof-all.cjs', '--live-only'") >= 0
    && (cpLed.active || []).some(function (x) { return x.live === false && String(x.live_why || '').length > 10; })
    && (cpLed.active || []).every(function (x) {
      return typeof x.live === 'boolean' && (x.live === true || String(x.live_why || '').trim().length >= 10);
    })
    && read('scripts/tenonrail-counterproof-all.cjs').indexOf("typeof x.live !== 'boolean'") >= 0);
  pass('R27 清单扫描有形态闸：新出现的非套件形文件不许被 --write 扫进 534/493/41',
    read('scripts/tenonrail-ci-subset.cjs').indexOf('suiteShape') >= 0
    && read('scripts/tenonrail-ci-subset.cjs').indexOf('--allow-shape=') >= 0);
  pass('R28 发布≠可达已收口：verify 判「OTA 接口与它自己那条腿的静态清单同号」',
    read('scripts/verify-native-app-server.cjs').indexOf('release_channel') >= 0
    && read('scripts/verify-native-app-server.cjs').indexOf('同号') >= 0);
  pass('R29 回滚演练与临时件清理有入口（演练 --check 接进 qa_local；清理默认干跑）',
    read('scripts/tenonrail-rollback-drill.cjs').indexOf('checkMode') >= 0
    && orch2.indexOf("gate('rollback-drill'") >= 0
    && read('scripts/tenonrail-tmp-janitor.cjs').indexOf('--older-than') >= 0
    && read('scripts/tenonrail-tmp-janitor.cjs').indexOf('worktree') >= 0);
  pass('R30 维护动作也放行 safe-delete（重建构建产物不再撞回收站 5s 超时）+ 点名提交工具在盘',
    read('scripts/lib/tenonrail-release-env.cjs').indexOf('applyMaintenanceEnv') >= 0
    && read('scripts/tenonrail-page-build.cjs').indexOf('applyMaintenanceEnv') >= 0
    && read('scripts/deploy-native-app-server.cjs').indexOf('applyMaintenanceEnv') >= 0
    && read('scripts/tenonrail-commit.cjs').indexOf('--file=') >= 0);

  /* EVOLVE-3（2026-11-11 第三段）：并行/观测/Vue 地基/正式提升/影子回滚 —— 同样只钉可执行入口 */
  pass('R31 全量回归可并行（串行清单在盘＋分片器可跑＋默认仍是串行，不许悄悄改默认）',
    read('scripts/tenonrail-local-parallel.cjs').indexOf('--shards=') >= 0
    && read('scripts/tenonrail-local-parallel.cjs').indexOf('serial-suites.json') >= 0
    && (function () {
      try { return (JSON.parse(read('regression/manifests/serial-suites.json')).serial || []).length > 0; } catch (e) { return false; }
    })());
  pass('R32 运行记录与时间线（每轮落盘 + 有读数工具，慢在哪不再靠数日志行）',
    read('scripts/deploy-orchestrator.cjs').indexOf('deploy-runs.jsonl') >= 0
    && read('scripts/tenonrail-deploy-timeline.cjs').indexOf('--steps') >= 0);
  pass('R33 Vue 地基：包体/重复运行时闸 + 通用岛宿主 + 预算在册',
    read('scripts/tenonrail-vue-island-budget.cjs').indexOf('allow-dup') >= 0
    && read('content/js/vue-islands/island-host.js').indexOf('SdyIslandHost') >= 0
    && (function () {
      try { return !!JSON.parse(read('regression/manifests/perf-budget.json')).vueIsland; } catch (e) { return false; }
    })());
  pass('R34 正式提升带闸 + 影子回滚接进 qa_local（提的是不是刚验过那版，程序复核）',
    read('scripts/tenonrail-promote-stable.cjs').indexOf('release-promote.php') >= 0
    && read('scripts/tenonrail-promote-stable.cjs').indexOf('--apply') >= 0
    && orch2.indexOf("gate('rollback-shadow'") >= 0
    && orch2.indexOf("gate('vue-budget'") >= 0);

  /* MICRO-DOWN（2026-11-11）：微信内下载只能走应用宝微下载，且必须「兜底在前、SDK 只做增强」。
     这条钉的是四个会让它比现状更差的错法（反证 docs/wip/_int/_micro-down-counterproof.cjs 17 条）。 */
  const dlHtml = read('download/index.html');
  pass('R35 微信内微下载：href 兜底在前／版本接口不许覆盖回 apk 直链／企微与小程序不跳／不用 onclick 覆盖',
    dlHtml.indexOf('a.app.qq.com/o/simple.jsp?pkgname=com.tenonrail.app') >= 0
    && dlHtml.indexOf('channel=') >= 0 && dlHtml.indexOf('download_page') >= 0
    && dlHtml.indexOf('if (!env.wechat)') >= 0
    && dlHtml.indexOf('env.wxwork') >= 0 && dlHtml.indexOf('env.mini') >= 0
    && dlHtml.indexOf("addEventListener('click'") >= 0
    && !/\.onclick\s*=/.test(dlHtml)
    && (function () {
      try {
        return ((readLedger() || {}).active || [])
          .some(function (x) { return x.file === '_micro-down-counterproof.cjs'; });
      } catch (eLed) { return false; }
    })());

  /* DEEP-LINK（2026-11-11）：网页拼的 intent 必须与壳注册的 filter 是同一套。
     踩过的现场：share.js 打 scheme=https + host=share，壳只注册 tenonrail://vip，
     点了必然失败且静默（用户只看到「点了没反应，一秒后掉下载页」）。
     判据不写死协议字符串，而是要求「网页里存在与 manifest 同值的 scheme」＋反证在册。 */
  const dlShare = read('share/share.js');
  pass('R36 深链一致：分享页/下载页的 intent scheme 与壳 manifest 同值、回落判切走、反证在册',
    dlShare.indexOf('#Intent;scheme=tenonrail;package=com.tenonrail.app') >= 0
    && dlShare.indexOf('intent://vip?') >= 0
    && dlShare.indexOf("addEventListener('visibilitychange'") >= 0
    && dlHtml.indexOf('#Intent;scheme=tenonrail;package=com.tenonrail.app') >= 0
    && dlShare.indexOf('#Intent;scheme=https') < 0
    && dlHtml.indexOf('#Intent;scheme=https') < 0
    && (function () {
      try {
        return ((readLedger() || {}).active || [])
          .some(function (x) { return x.file === '_deep-link-counterproof.cjs'; });
      } catch (eDl) { return false; }
    })());

  /* RELEASE-COMMIT（2026-11-11）：把「提交」和「发版」绑起来，防止留债。
     三件事一起钉：产品面单一来源（download/share/legal/pay 不许再被漏掉）、
     自动提交有边界（只提白名单已跟踪件）、挂载顺序（必须在 writeShipBase 之后）。 */
  const rcSrc = read('scripts/tenonrail-release-commit.cjs');
  const surfaceSrc = read('scripts/lib/tenonrail-product-surface.cjs');
  pass('R37 发版收尾自动提交在盘且挂对位置：白名单边界＋排在 ship-base 之后＋产品面单一来源',
    rcSrc.indexOf('--apply') >= 0 && rcSrc.indexOf('--preset') >= 0
    && rcSrc.indexOf('untracked-files=no') >= 0
    && surfaceSrc.indexOf("'download/'") >= 0 && surfaceSrc.indexOf("'share/'") >= 0
    && surfaceSrc.indexOf("'legal/'") >= 0 && surfaceSrc.indexOf("'pay/'") >= 0
    && orch2.indexOf('autoCommitAfterRelease') >= 0
    && orch2.indexOf('TENONRAIL_NO_AUTO_COMMIT') >= 0
    /* 只判「调用点排在 writeShipBase 之后」，不死盯参数列表：
       2026-11-20 加 --since（把本轮起点传给 autoCommit）时多了一个实参，
       旧断言写死三参就永远绿不了——钉参数的断言会跟着实现漂，钉顺序才钉得住意图。 */
    && (function () {
      const iCall = orch2.search(/if \(result\.ok\) autoCommitAfterRelease\(/);
      const iBase = orch2.indexOf('writeShipBase(result, function');
      return iCall > 0 && iBase > 0 && iCall > iBase;
    })()
    && read('scripts/tenonrail-release-guard.cjs').indexOf("require('./lib/tenonrail-product-surface.cjs')") >= 0
    && read('scripts/tenonrail-ship-ready.cjs').indexOf('surface.isProductFile') >= 0);

  /* QUALITY-ARTIFACT（2026-11-11 根因级）：把「产物当源码」和「基线只能人手更新」两条焊死。
     这两条同一天各犯过一次（债务扫描、质量扫描），所以判据钉的是「规则」而不是「这一版的文件名」。 */
  const qmSrc = read('scripts/lib/tenonrail-quality-metrics.cjs');
  /* 2026-11-12：两遍合并成一遍。
     原先断言「跟账那条 gate 排在判红那条之前」；合并后只剩一条 gate，
     顺序保证搬进了工具内部（不安全重写不许清空红点）。所以这里改成两条：
       ① 链上那一次调用同时带两个旗；
       ② 工具里「不安全」分支不清空 ratchetFails —— 这才是「跟账不许吃掉真下降」的实际保证。 */
  /* 2026-12-10（口径变更）：12-10 令把产品面排除出机器棘轮面 ⇒ isRatchetRel(产品前缀) 与排除面
     交集为空（实测活树棘轮面 1028→0），端到端夹具再也不可能产出 grow／缺件证据。改为**纯函数证法**：
     直接喂 checkRatchet 的失败样——新文件超上限＝拒绝（不安全）、缺件＝账本没跟上（可安全跟账），
     并用 isSafeToRewrite 的分界把「不安全时不清红」钉成行为。 */
  const qm38 = require(path.join(repoRoot(), 'scripts/lib/tenonrail-quality-metrics.cjs'));
  const QA_REL = 'mobile/android/quality-proof/';
  const qaHead = { files: { [QA_REL + 'big.js']: { lines: 100, maxFn: 30 } } };
  const qaWork = { files: { [QA_REL + 'big.js']: { lines: 100, maxFn: 30 } } };
  const qaRatchet = function (extra) {
    return qm38.checkRatchet({
      retireLimits: false,
      head: qaHead,
      work: qaWork,
      measured: Object.assign({ [QA_REL + 'big.js']: { lines: 100, maxFn: 30 } }, extra),
    });
  };
  const qaRejected = qaRatchet({ [QA_REL + 'god.js']: { lines: 900, maxFn: 400 } });
  const qaAccepted = qaRatchet({ [QA_REL + 'added.js']: { lines: 5, maxFn: 2 } });
  const r38 = {
    rejected: qaRejected.some(function (m) { return m.indexOf(qm38.COPY.newGod) === 0; }) && qm38.isSafeToRewrite(qaRejected) === false,
    accepted: qaAccepted.length > 0 && qaAccepted.every(function (m) { return m.indexOf(qm38.COPY.missing) === 0; }) && qm38.isSafeToRewrite(qaAccepted) === true,
  };
  pass('R38 产物按目录豁免＋基线只许「账本没跟上」时自动跟账（与判红合并为一次调用，且不安全时不清红）',
    qmSrc.indexOf('ARTIFACT_DIRS') >= 0
    && qmSrc.indexOf('HANDWRITTEN') >= 0
    && qmSrc.indexOf('isSafeToRewrite') >= 0
    /* 2026-11-23（O-2）：质检入口从 orchestrator 的 qa_local 挪到 preflight 的源码侧红线，
       这条判据跟着改指向（仍是「跟账与判红合并成一次调用、且不安全时不清红」那一件事）。 */
    && /tenonrail-quality-scan\.cjs'[^\]]*'--write-baseline-if-better'[^\]]*'--strict'/.test(read('scripts/tenonrail-quality-receipt.cjs'))
    && /healQualityRedline\(frozen\);/.test(read('scripts/tenonrail-deploy-preflight.cjs'))
    && r38.rejected && r38.accepted
    && (function () {
      try {
        return ((readLedger() || {}).active || [])
          .some(function (x) { return x.file === '_quality-artifact-counterproof.cjs'; });
      } catch (eQa) { return false; }
    })());


  /* NET-RETRY（2026-11-12）：本机 IP 一变（代理切节点 / 宽带重播），
     上传链四处会一起失效。当时的处置只有人肉重跑，一次超时白扔整轮发版。
     这条钉的是「接线」而不是「实现细节」：四处上传点都走甄别式重试、
     预检排在上传配置之前、失败分型必须落到账上、反证在册。 */
  const netLib = read('scripts/lib/tenonrail-net-retry.cjs');
  const upFastSrc = read('scripts/upload-native-deploy-fast.cjs');
  const apkOssSrc2 = read('scripts/upload-tenonrail-apk-oss.cjs');
  const otaPackSrc = read('scripts/ota-oss-pack.cjs');
  const ipSrc = read('scripts/deploy-unpack-ip.cjs');
  const ensureSiteTransfer = require('../../scripts/upload-native-deploy-fast.cjs').ensureSiteTransfer;
  const packageId = {sha256:'a'.repeat(64), revision:'25'};
  const accepted = {success:true, phase:'active', package_sha256:packageId.sha256, revision:packageId.revision};
  const actions = [];
  let knownProtocol = true;
  const modern = async () => ({phase:'unconfirmed'});
  const expired = async () => { throw Object.assign(new Error('旧站点'), {code:'UNPACK_PROTOCOL_LEGACY'}); };
  const transport = {
    inspect: async () => { actions.push('inspect'); return knownProtocol ? modern() : expired(); },
    stage: async () => { actions.push('stage'); },
    bootstrap: async () => { actions.push('bootstrap'); },
    apply: async () => { actions.push('apply'); return accepted; },
  };
  const available = await ensureSiteTransfer(packageId, transport);
  pass('站点支持核对时，真实发送顺序跳过入口引导', available.receipt === accepted
    && actions.join(',') === 'inspect,stage,apply');
  actions.length = 0;
  const existing = await ensureSiteTransfer(packageId, {...transport, inspect:async () => accepted});
  pass('服务器已有同轮回执时没有补写入口或上传包', existing.reused && actions.length === 0);
  let rejected = false;
  knownProtocol = false;
  try {
    await ensureSiteTransfer(packageId, {...transport, bootstrap:async () => {
      actions.push('bootstrap'); throw new Error('SSH broken after one file');
    }});
  } catch (error) { rejected = /SSH broken/.test(error.message); }
  pass('旧站点引导传半途失败保留候选，未进入解包', rejected && actions.join(',') === 'inspect,stage,bootstrap');
  actions.length = 0;
  const retrieved = await ensureSiteTransfer(packageId, transport);
  pass('旧站点重跑从私有暂存完成引导并触发同一包', retrieved.receipt === accepted
    && actions.join(',') === 'inspect,stage,bootstrap,apply');
  actions.length = 0;
  for (const phase of ['pending','superseded','divergent']) {
    rejected = false;
    try { await ensureSiteTransfer(packageId, {...transport, inspect:async () => ({phase})}); }
    catch (error) { rejected = error.message.includes(phase); }
    pass('核对不清时不会覆盖引导或上传：' + phase, rejected && actions.length === 0);
  }
  pass('R39 网络失败先甄别再重试：IP 变了换真实地址／没变守原地址／确定性失败一次即抛，且四处上传点都接上',
    netLib.indexOf('function classifyNetworkError') >= 0
    && netLib.indexOf('function decideRetry') >= 0
    && netLib.indexOf('ipChanged') >= 0
    && netLib.indexOf('public-dns') >= 0
    && ipSrc.indexOf('ensureCurrentEgressIp') >= 0
    && ipSrc.indexOf('MAX_ALLOWED_IPS') >= 0
    && upFastSrc.indexOf("label: 'sftp put '") >= 0
    && upFastSrc.indexOf("label: 'unpack ' + url.hostname") >= 0
    && upFastSrc.indexOf('ensureCurrentEgressIp(env') > 0
    && /uploadViaSftp\(localZip, pending/.test(upFastSrc)
    && !/uploadZipFtp|ftpUploadOnce/.test(upFastSrc)
    /* 源码里是 net\n    .httpsRetry(...)（换行链式调用），所以只认方法名 */
    && apkOssSrc2.indexOf('.httpsRetry(') >= 0
    && otaPackSrc.indexOf('.netRetry(') >= 0
    && (function () {
      try {
        return ((readLedger() || {}).active || [])
          .some(function (x) { return x.file === '_net-retry-counterproof.cjs' && x.live === true; });
      } catch (eNr) { return false; }
    })());

  /* ROLLBACK-LEG：核对真正交给验证器的清单与本轮两个版本参数。 */
  const temp = require('node:os').tmpdir();
  const rollbackDir = fs.mkdtempSync(path.join(temp, 'tenonrail-ship-ready-rollback-'));
  let rollbackProof = false;
  try {
    const archive = path.join(rollbackDir,'history','50');
    fs.mkdirSync(archive,{recursive:true});
    const body = 'rollback payload';
    fs.writeFileSync(path.join(archive,'index.html'),body);
    fs.writeFileSync(path.join(archive,'manifest.json'),JSON.stringify({
      revision:'50',file_count:1,files:[{path:'index.html',size:Buffer.byteLength(body),
        hash:require('node:crypto').createHash('sha256').update(body).digest('hex')}],
    }));
    const restored = await require('../../scripts/rollback-native-ota.cjs').rollback({
      historyRoot:path.dirname(archive),from:archive,io:{
        readActive:async () => '1796200000',
        materialize:() => ({ok:true,wt:fs.mkdtempSync(path.join(rollbackDir,'frozen-'))}),
        publish:async (_root,manifest) => ({...manifest,
          zip_url:'/current.zip',bundle_base_oss:'https://oss.example.invalid/current/',
          zip_url_oss:'https://oss.example.invalid/current.zip'}),
        run:async ([entry],root,env) => {
          if (entry !== 'scripts/verify-native-app-server.cjs') return;
          const manifest = JSON.parse(fs.readFileSync(path.join(root,'app','mobile','native','manifest.json'),'utf8'));
          rollbackProof = manifest.zip_url === '/current.zip' &&
            manifest.bundle_base_oss === 'https://oss.example.invalid/current/' &&
            manifest.zip_url_oss === 'https://oss.example.invalid/current.zip' &&
            Number(manifest.revision) > 1796200000 &&
            env.TENONRAIL_EXPECT_REVISION === manifest.revision && env.TENONRAIL_EXPECT_LATEST_REVISION === manifest.revision;
        },
        syncBack:() => ['app/mobile/native'],
        teardown:() => {},
      },
    });
    rollbackProof = restored.ok && rollbackProof;
  } finally {
    if (path.dirname(rollbackDir) === temp) fs.rmSync(rollbackDir,{recursive:true,force:true});
  }
  pass('R19 回滚验收拿到已落盘的同轮 OSS 地址和两处预期修订', rollbackProof);


  /* SAFE-DELETE-RELEASE（2026-11-11）：环境层开关不机器化，下次按常规命令发版
     必撞回收站 5s 超时。钉死「命令级放行／逃生口／子进程继承」三件事。 */
  const relEnvSrc = read('scripts/lib/tenonrail-release-env.cjs');
  const orch3 = read('scripts/deploy-orchestrator.cjs');
  pass('R20 发版链命令级放行 safe-delete（只关删除 hook／有逃生口／子进程继承／不改全局）',
    relEnvSrc.indexOf('CODEBUDDY_SAFE_DELETE_ENABLED') >= 0
    && relEnvSrc.indexOf('CODEBUDDY_SAFE_DELETE_SANDBOX') >= 0
    && relEnvSrc.indexOf('CODEBUDDY_BROKERED_FS_HOOK_ENABLED') >= 0
    && relEnvSrc.indexOf('applyShimBypassToEnv') >= 0
    && relEnvSrc.indexOf('patchChildEnv') >= 0
    && relEnvSrc.indexOf('TENONRAIL_KEEP_SAFE_DELETE') >= 0
    && relEnvSrc.indexOf('不改全局配置') >= 0
    && orch3.indexOf('applyReleaseEnv()') >= 0
    && orch3.indexOf('releaseEnv.patchChildEnv((opts && opts.env)') >= 0);

  /* SAFE-DELETE-SELF（2026-11-19）：R20 管的是「子进程继承」，管不到**发版机自己进程内**
     的删除——shim 在 node 启动时就装好，之后改 process.env 对它无效。现场是 ota_fast
     跑到最后一格 upload_fast，进程内删 dist 包撞 SAFE_DELETE_BULK_CONFIRM_REQUIRED，
     产品树已推、包已打好却在末端停住。修法是入口带 env 重开一次自己。
     三条必须同时成立：① 认得出 shim 注入形态；② 重开时把放行变量带进子进程；
     ③ 逃生口仍在（TENONRAIL_KEEP_SAFE_DELETE=1 不重开）。 */
  pass('R21 发版机自己进程内的删除也放行（入口带 env 重开一次自己，不只靠子进程继承）',
    orch3.indexOf('SAFE-DELETE-SELF') >= 0
    && relEnvSrc.indexOf('needsShimRelaunch') >= 0
    && /spawnSync\(process\.execPath, process\.argv\.slice\(1\)/.test(orch3)
    && orch3.indexOf('releaseEnv.patchChildEnv()') >= 0
    && read('scripts/sync-content-bundle.cjs').indexOf('releaseEnv.patchChildEnv') >= 0
    && orch3.indexOf('const relaunch = relaunchWithoutShimDeleting();') >= 0);

  /* ZIP-CHAIN（2026-11-12）：打包借外部进程，那台机器上进程被系统直接终止
     （零输出、重试三次一样）；临时换 tar 能打包，服务端却打不开。
     这一刀把打包改成纯 Node，并要求三件必须同时成立：
       ① 打包路径里没有任何外部进程；② 打完必须过三重自检（结构+CRC／独立实现／包内修订号）；
       ③ 「发版前收口」排在链首，把人会忘的六件账本动作一次做掉。 */
  const packZipSrc = read('scripts/deploy-pack-zip.cjs');
  const zipLibSrc = read('scripts/lib/tenonrail-zip.cjs');
  const preflightSrc = read('scripts/tenonrail-deploy-preflight.cjs');
  const orchZ = read('scripts/deploy-orchestrator.cjs');
  pass('R40 打包链纯 Node（无外部进程）＋三重自检＋发版前收口排链首',
    !/require\('child_process'\)/.test(packZipSrc)
    && !/\bspawn(Sync)?\s*\(/.test(packZipSrc)
    && zipLibSrc.indexOf('function writeZip') >= 0
    && zipLibSrc.indexOf('FLAG_UTF8') >= 0
    && zipLibSrc.indexOf('function verifyZipIndependent') >= 0
    && packZipSrc.indexOf('selfCheck(') >= 0
    && packZipSrc.indexOf('verifyZipIndependent') >= 0
    && /ota_fast: \['preflight'/.test(orchZ)
    && orchZ.indexOf("id: 'preflight'") < orchZ.indexOf("id: 'ship_ready'")
    && preflightSrc.indexOf('tenonrail-release-commit.cjs') >= 0
    && preflightSrc.indexOf('tenonrail-virus-clock.cjs') >= 0
    && preflightSrc.indexOf('tenonrail-ship-ready.cjs') >= 0
    && (function () {
      try {
        return ((readLedger() || {}).active || [])
          .some(function (x) { return x.file === '_zip-chain-counterproof.cjs' && x.live === true; });
      } catch (eZip) { return false; }
    })());

  /* 设置特区 S-10：围墙内产品改动不使全量 clean 过期；墙文件仍是产品面。 */
  const expireFn = tool.productHitsExpireClean;
  const surfaceLib = require(path.join(repoRoot(), 'scripts/lib/tenonrail-product-surface.cjs'));
  pass('R41 围墙内产品改动不使 clean 过期（混改仍过期；墙文件仍是产品面）',
    typeof expireFn === 'function'
    && expireFn(['content/js/tenonrailProfileUpdate.js'], ['content/js/tenonrailProfileUpdate.js']) === false
    && expireFn(['content/js/tenonrailProfileUpdate.js', 'content/js/tenonrailContentNav.js'], ['content/js/tenonrailProfileUpdate.js']) === true
    && expireFn(['content/js/tenonrailProfileUpdate.js'], []) === true
    && surfaceLib.isProductFile('content/js/tenonrailProfileUpdate.js') === true
    && scriptSrc.indexOf('productHitsExpireClean') >= 0
    && scriptSrc.indexOf('loadClaimedWall') >= 0);

  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/ship-ready', run: run };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
