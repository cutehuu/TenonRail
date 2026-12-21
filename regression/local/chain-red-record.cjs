'use strict';
/**
 * 发版机全程红灯记录的契约锁（2026-11-19）。
 * 治的是"发版停了不知道为什么停"：红在 recordRun／stdout／发版机三处蒸发的旧病。
 * 本套件不依赖某次真发版留下的账——它验四处改造的代码/文档契约，故任何时刻可跑。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function read(rel) {
    try { return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8'); } catch (e) { return ''; }
  }

  /* 1. 脱敏库：四类凭据真被换掉、普通文本不动、超长截断 */
  let redact = null;
  try { redact = require('../../scripts/lib/tenonrail-redact.cjs'); } catch (e) { redact = null; }
  pass('脱敏库在盘可 require', !!redact && typeof redact.redact === 'function');
  if (redact) {
    pass('脱敏库自检绿', redact.selfCheck() === true);
    pass('AKIA 被脱敏', redact.redact('key=AKIA1234567890ABCDEF').indexOf('AKIA') < 0);
    pass('sk- 被脱敏', redact.redact('sk-abcdefghijklmnopqrstuvwx').indexOf('sk-abcdef') < 0);
    pass('password 赋值被脱敏', redact.redact('password=hunter2').indexOf('hunter2') < 0);
    pass('Bearer token 被脱敏', redact.redact('Bearer abcdefghijklmnopqrst').indexOf('Bearer abcdef') < 0);
    pass('普通文本不被误伤', redact.redact('gate OK: quality-scan') === 'gate OK: quality-scan');
    pass('超长截断', redact.redact('x'.repeat(1000)).indexOf('截断') > 0);
  }

  /* 2. 编排器：每个 gate 失败追加红灯账、recordRun 落 fails、stdout 落盘、日志过脱敏 */
  const orch = read('scripts/deploy-orchestrator.cjs');
  pass('编排器引入脱敏库', /require\(['"]\.\/lib\/tenonrail-redact\.cjs['"]\)/.test(orch));
  pass('红灯账路径钉死', orch.indexOf('ship-chain-reds.json') >= 0);

  /* 2b. gate 账「红也要落」（2026-11-23 实测病）：原来这段写在 `if (fails.length) throw` 之后，
     于是 qa_local 只要有一个门红，本轮已跑绿的其余门全丢——下一轮 resume 的 prevGates 为空，
     skipOk=false，七盏灯从头再跑，`.qa-gates.json` 永远不存在。
     钉法：账写入（ledPath）必须出现在 qa_local 的 throw 之前。 */
  const iPersist = orch.indexOf('persistQaGates()');
  const iLedger = orch.indexOf('ledPath', iPersist);
  const iThrow = orch.indexOf('throw err;', iPersist);
  pass('gate 账在 throw 之前落盘（红一轮不许把已绿的门全丢）',
    iPersist > 0 && iLedger > iPersist && iThrow > iLedger);

  /* 2c. gate 跳过判据（2026-11-23）：无 scope 的门（virus-clock／quality-scan）输入指纹恒为空串。
     空串是**已知值**，不是「不知道」；旧写法 `oldIn && oldIn === curIn` 把它当假 ⇒ 这两个门永远跳不了。 */
  let gateSkipLib = null;
  try { gateSkipLib = require('../../scripts/lib/tenonrail-qa-gate-skip.cjs'); } catch (eGs) { gateSkipLib = null; }
  pass('gate 跳过判据库在盘（纯函数，可单测）', !!gateSkipLib && typeof gateSkipLib.shouldSkipGate === 'function');
  if (gateSkipLib) {
    const f = gateSkipLib.shouldSkipGate;
    pass('gate 跳过：无 scope 的空指纹也算已知、输入未变 ⇒ 跳过',
      f({ prevGate: 'ok', prevInputKnown: true, prevInput: '', curInput: '' }) === true);
    pass('gate 跳过：上次红 ⇒ 不跳过',
      f({ prevGate: 'fail', prevInputKnown: true, prevInput: '', curInput: '' }) === false);
    pass('gate 跳过：指纹未知 ⇒ 不跳过（不可证就重跑）',
      f({ prevGate: 'ok', prevInputKnown: false, prevInput: '', curInput: '' }) === false);
    pass('gate 跳过：指纹变了 ⇒ 不跳过',
      f({ prevGate: 'ok', prevInputKnown: true, prevInput: 'a', curInput: 'b' }) === false);
  }
  pass('编排器把「指纹是否已知」与「指纹值」分开算（不再用 oldIn 的真假判已知）',
    /gateSkip\.shouldSkipGate\(/.test(orch) && /prevInputKnown/.test(orch));
  pass('gate 解释器在盘且用同一份判据库（断点不能只靠「我改过代码」自证）',
    fs.existsSync(path.join(root, 'scripts/tenonrail-qa-gates-explain.cjs'))
    && /tenonrail-qa-gate-skip/.test(read('scripts/tenonrail-qa-gates-explain.cjs')));

  /* 2d. 两套账接线（§7.5，2026-11-23）：一次发版只跑一遍全量（不再是 585＋585）。
     四条判据各钉一个可执行面，不是钉字面：
       ① 回归门在**快照**上跑 clean（命令面 `--tree=.`，cwd=快照 ⇒ 跑的是快照里的机器件）；
       ② 发版链内不再跑 worktree clean（ship_ready.writeAll 与 preflight.healClean 都让路；
          日常/发版机 --once 不在链内，一字未变）；
       ③ clean 发版模式：永远全量、不录读集（`mobile/www/**` 进 reads 会让日常账永久噪声）、
          账名 `.snapshot.json`、报告带 `tree`；
       ④ 门指纹认**整棵树**（`@tree`）：只提交产品件时 `HEAD:regression` 不变，旧 scope 会让
          这个门被上一轮绿灯冒充。
     刀一的快照族切分零件已删（`lib/tenonrail-snapshot-gate-split.cjs`＋门内切分），
     `--print-selection` 本身可留（选择器独立于切分）。 */
  pass('编排器：回归门在快照上跑 clean（--tree=. --only-rail=ship），不再自己铺 --only= 名单',
    /regArgs = \['scripts\/tenonrail-ci-clean-smoke\.cjs', '--tree=\.', '--only-rail=ship'\]/.test(orch)
    && !/splitForSnapshot/.test(orch));
  pass('编排器：日志点名「只跑 ship 轨」（机器/卫生轨不进发版体检）',
    /only-rail=ship/.test(orch) && /machine\/hygiene/.test(orch));
  const smokeSrc = read('scripts/tenonrail-ci-clean-smoke.cjs');
  const scopeSrc = read('scripts/lib/tenonrail-machine-scope.cjs');
  const cleanDecision = require('../../scripts/lib/tenonrail-machine-scope.cjs').decideClean;
  pass('clean 消费套件机的冻结差集，旧绿可用时按重跑集执行',
    /scope\.planExecution\(fullSet\.suites, null,/.test(smokeSrc)
    && /merge-base', '--is-ancestor'/.test(scopeSrc)
    && cleanDecision({ havePrev: true, redo: ['one'] }).redo.join() === 'one'
    && cleanDecision({ havePrev: false, redo: [] }).mode === 'full');
  /* 2026-11-23 防红（这条同症状连着复发三次，才补的判据）：差集能不能真的生效，取决于三件事
     同时成立——① 账在主仓（快照是目录拷贝，`regression/manifests/*.json` 不进快照，账若留在
     快照里就永远读不到 ⇒ 每次回落全量）；② git 查询打到主仓（快照不是 git 仓库）；
     ③ 快照 HEAD 由发版机传入。少一条就退回全量，而且只在发版日志里显形。
     `--plan --tree=.` 是唯一能在 3 秒内看见「这轮会跑几个」的入口，所以这里钉它的接线。 */
  pass('clean 差集接线三件齐（账在主仓／git 打主仓／快照 HEAD 传入）',
    /ACCOUNT_ROOT = SNAPSHOT_TREE \? GIT_ROOT : ROOT/.test(smokeSrc)
    && /path\.join\(ACCOUNT_ROOT, REPORT_REL\)/.test(smokeSrc)
    && /TENONRAIL_CLEAN_GIT_ROOT/.test(smokeSrc)
    && /TENONRAIL_CLEAN_SNAP_HEAD/.test(smokeSrc)
    && /args\.includes\('--plan'\)/.test(smokeSrc)
    && /receipt:\s*\{\s*report:\s*prevReport,\s*head:\s*headNow,\s*gitRoot:\s*GIT_ROOT,\s*snapshot:\s*!!SNAPSHOT_TREE,\s*product:\s*separateProduct/.test(smokeSrc)
    && /TENONRAIL_CLEAN_GIT_ROOT: repoRoot/.test(orch)
    && /TENONRAIL_CLEAN_SNAP_HEAD/.test(orch));
  pass('clean 发版模式不录读集（mobile/www 不许进 reads，日常账不脏）',
    /if \(!SNAPSHOT_TREE\) \{\s*chunkDumps\.push/.test(smokeSrc)
    && /!fail\.length && !SNAPSHOT_TREE/.test(smokeSrc));
  pass('clean 账名分两份（worktree=.json／snapshot=.snapshot.json）且报告带 tree',
    /SNAPSHOT_TREE \? 'regression\/manifests\/ci-clean-smoke\.snapshot\.json'/.test(smokeSrc)
    && /tree: SNAPSHOT_TREE \? 'snapshot' : 'worktree'/.test(smokeSrc));
  const readySrc = read('scripts/tenonrail-ship-ready.cjs');
  pass('ship_ready：发版链内不跑 worktree clean、不覆核日常账（日常入口一字未变）',
    /function inShip\(\)/.test(readySrc)
    && /if \(inShip\(\)\) \{[\s\S]{0,200}跳过 worktree clean/.test(readySrc)
    && readySrc.indexOf('if (!inShip()) {') > 0
    && /TENONRAIL_DEPLOY_DAEMON/.test(readySrc));
  const pfSrc2 = read('scripts/tenonrail-deploy-preflight.cjs');
  pass('preflight：发版链内 clean 整格让路（不再 --write 跑 worktree 全量）',
    /function inShip\(\)/.test(pfSrc2)
    && /if \(inShip\(\)\) \{[\s\S]{0,600}clean 由 qa_local/.test(pfSrc2));
  const skipSrc = read('scripts/lib/tenonrail-qa-gate-skip.cjs');
  pass('门指纹：regression-local 按两条线取（产品线 + 验证线 + ship 套件读的 docs）',
    /* 2026-11-25 主人令：@tree 会把任何提交（含文档）都算成「输入变了」。
       现在要求：产品目录与根级产品件在 scope 里（只提交产品件也必须重跑）；docs 输入按
       「ship 轨套件实际读的路径」派生（没人读的 docs 不影响门）；scope 与两锚同源（tree-head）。 */
    (function () {
      const sc = require(require('path').join(root, 'scripts/lib/tenonrail-qa-gate-skip.cjs')).GATE_SCOPES['regression-local'] || [];
      const has = function (x) { return sc.indexOf(x) >= 0; };
      return has('content') && has('index.php') && has('regression') && has('version_tenonrail.php')
        && !has('@tree')
        && /DOCS_INPUTS/.test(skipSrc)
        && /tenonrail-tree-head/.test(skipSrc)
        && /scopeRef\('HEAD', s\)/.test(skipSrc);
    })());
  pass('run.cjs 有 --print-selection（选择器可留，切分零件已删）',
    /--print-selection/.test(read('regression/run.cjs')) && /TENONRAIL_SELECTION=/.test(read('regression/run.cjs')));
  pass('gate 失败追加 chainReds', /ctx\.chainReds\.push\(/.test(orch));
  pass('qa_local 的 fails 挂到 error 上', orch.indexOf('err.chainFails') >= 0);
  pass('step item 带 fails', /item\.fails = e\.chainFails/.test(orch));
  pass('recordRun 把 fails 落 jsonl', /row\.fails = s\.fails\.map/.test(orch));
  pass('stdout 落盘 deploy-<stamp>', /deploy-['"] \+ stamp/.test(orch) || /'deploy-' \+ stamp/.test(orch));
  pass('落盘日志过脱敏', /ctx\.logLines.*redactLib\.redact|\.map\(redactLib\.redact\)/.test(orch));
  pass('链末将本轮快照身份和红因写入总账', /writeChainReds\(result\.head, result\.ok === true, ctx\.chainReds/.test(orch));

  /* 3. 发版机：第 6 盏 chain 灯读新账、报 step/gate、print 带红名、不自动修 */
  const ship = read('scripts/tenonrail-ship-machine.cjs');
  pass('第6盏灯在 LIGHT_IDS', /'product',\s*'chain'\]/.test(ship));
  pass('chain 灯标签在册', /chain:\s*'链中红'/.test(ship));
  pass('chain 灯读新账', ship.indexOf('CHAIN_REDS') >= 0 && /chainReds.*readJsonFile\(CHAIN_REDS\)/.test(ship));
  pass('chain 判 run_ok=false 或 reds 非空', /run_ok === false/.test(ship));
  pass('chain 灯报 step/gate', /r\.step.*r\.gate/.test(ship));
  pass('print 带出链中红明细', /链中红.*ship-chain-reds\.json/.test(ship));
  pass('显示层再脱敏（纵深防御）', /redactLib\.redact\(r\.message\)/.test(ship));
  pass('发版机引入脱敏库', /require\(['"]\.\/lib\/tenonrail-redact\.cjs['"]\)/.test(ship));
  pass('chain 下一拍不自动修', /链中红：看 docs\/plan-exec\/发布记录/.test(ship));
  pass('self-check 核六盏', /六盏挡灯/.test(ship) && /product,chain'\)/.test(ship));

  // 直接观察同一提交的红、绿、旧账，以及失败却没收齐明细时的挡灯。
  const monitor = require('../../scripts/tenonrail-ship-machine.cjs');
  const current = 'a'.repeat(40);
  function boardFor(chainReds) {
    return monitor.collectLights({ head: current, skipLive: true, jsdomOnDisk: true,
      clean: { fail: [], diagnose: [] }, chainReds }).board;
  }
  const record = { head: current, run_ok: false, reds: [{ step: 'qa_local', gate: 'suite:ship' }] };
  const failed = boardFor(record);
  const chainLight = failed.find(lamp => lamp.id === 'chain');
  pass('实跑六盏，链中红能追到具体步骤和闸', failed.map(l => l.id).join(',') === 'diagnose,env,account,gate,product,chain'
    && chainLight.on && chainLight.reason.includes('qa_local/suite:ship'));
  pass('本轮成功且无红不亮链灯', !boardFor({ head: current, run_ok: true, reds: [] }).find(l => l.id === 'chain').on);
  pass('过期红账不挡本轮', !boardFor({ ...record, head: 'b'.repeat(40) }).find(l => l.id === 'chain').on);
  pass('失败缺明细仍亮链灯', boardFor({ ...record, reds: [] }).find(l => l.id === 'chain').on);

  /* 5. 三道账登记：本套件已在册 */
  const reg = read('regression/run.cjs');
  pass('已注册进 run.cjs', reg.indexOf("require('./local/chain-red-record.cjs')") >= 0);
  const labels = read('regression/suite-labels.json');
  pass('已入 suite-labels', /"chain-red-record"/.test(labels));
  const sub = read('regression/ci-subset.json');
  pass('已入 ci-subset incloud', sub.indexOf('chain-red-record') >= 0);

  /* 6. 反锁：把关键字面改成不存在的串，判据必须认得出（防套件空转） */
  pass('不静默：套件的 pass() 真会记 FAIL', (function () {
    const src = fs.readFileSync(__filename, 'utf8');
    return /else \{ ok = false; lines\.push\('\[FAIL\] ' \+ name\); \}/.test(src);
  })());

  /* 7. 反锁（新套件三道账要求：正文 ≥2 条真反锁；串一律 ASCII，且现网确不存在） */
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  pass('反锁：本套件不得出现恒真桩把判据涂绿', !/pass\([^\n]*\|\|\s*true/.test(selfSrc));
  pass('反锁：writeChainReds 不得被掏成空函数', !/function\s+writeChainReds\s*\([^)]*\)\s*\{\s*\}/.test(orch));
  pass('反锁：recordRun 不得把 fails 直赋成空数组', !/row\.fails\s*=\s*\[\]/.test(orch));
  /* 红因机器化（2026-11-20）：发版红了当场打印原因并写进账，不用人翻日志。 */
  const causeLib = read('scripts/lib/tenonrail-red-causes.cjs');
  pass('红因机器：发版机接线到红因库并提取入账',
    /tenonrail-red-causes\.cjs/.test(orch) && /attachToRed/.test(orch)
    && /function extractCauses/.test(causeLib) && /function attachToRed/.test(causeLib)
    && /causeSummary/.test(orch));
  pass('反锁：红因库不得把 OK 行当红因', !/causes\.push\([^)]*OK/.test(causeLib) && /\[OK\]/.test(causeLib));

  /* 8. 入口硬拒「前台发版」（2026-11-20 主人：「发版不是不能挡对话吗」「一次都没记住过，
        连项目记忆都拦不住你」）。不靠记性：入口直接不接受前台调用，并打印那条准确命令。 */
  const orch2 = read('scripts/deploy-orchestrator.cjs');
  pass('入口硬拒：无 TENONRAIL_DEPLOY_DAEMON 时不执行发版，直接 exit 3',
    /TENONRAIL_DEPLOY_DAEMON/.test(orch2) && /process\.exit\(3\)/.test(orch2));
  pass('入口保留只读进度，并移除手设 daemon 的发版指引',
    !/TENONRAIL_DEPLOY_DAEMON=1 node scripts\/deploy-orchestrator\.cjs/.test(orch2) && /--status/.test(orch2));
  pass('反锁：入口不得用 spawnSync 等自己把发版跑完（阻塞式等待的原形）',
    !/spawnSync\(\s*process\.execPath\s*,\s*\[\s*__filename/.test(orch2));
  pass('反锁：入口不得保留「自己 spawn detached 子进程」的假后台（本机沙箱会杀它）',
    !/detached:\s*true/.test(orch2));
  pass('前台调用 5 秒内拒绝，错误输出指向主仓中控', (function () {
    const cp = require('child_process');
    const t0 = Date.now();
    /* 走隔离机库做净环境：DAEMON 继承会让子进程以为「我已是 daemon」而不拒；
       CODEBUDDY_SAFE_DELETE_ENABLED 未清会撞 safe-delete relaunch 的 46s 同步 spawn，
       让本应秒退的入口拖过 5s 判据（2026-11-20 两处假红的根因）。 */
    const isolation = require('../../scripts/lib/tenonrail-red-isolation.cjs');
    const env = isolation.cleanEnv(process.env, {}).env;
    delete env.TENONRAIL_RELEASE_INTERNAL;
    const r = cp.spawnSync(process.execPath, ['scripts/deploy-orchestrator.cjs', 'ota_fast'], {
      cwd: root, encoding: 'utf8', timeout: 20000, env: env,
    });
    const ms = Date.now() - t0;
    // 净环境的裸调用由参数入口拒绝，错误输出给调用者可直接使用的主仓命令。
    const errText = String((r && r.stderr) || '');
    return !r.error && r.status === 2 && ms < 5000
      && errText.includes('node scripts/tenonrail-console.cjs "发版" --exec')
      && !errText.includes('TENONRAIL_DEPLOY_DAEMON=1');
  })());

  /* 9. 2026-11-20 自查修复：非 qa 步骤红因、有界缓存、进化机接线、旧账不采信 */
  const orch3 = read('scripts/deploy-orchestrator.cjs');
  pass('非 qa_local 步骤也抽红因', /step\.id !== 'qa_local'/.test(orch3)
    && /redFromStepError\(step\.id/.test(orch3));
  const orchLib = require('../../scripts/deploy-orchestrator.cjs');
  const stepRed = orchLib.redFromStepError('verify', 'exited 1', {
    causeLines: ['[FAIL] early.cjs  1s'],
    outputLines: new Array(5000).fill('[OK] filler'),
  });
  pass('步骤红因不受输出截断影响（早期红因保住）',
    stepRed.causes.some(function (x) { return /early\.cjs/.test(x.text); })
    && !stepRed.causes.some(function (x) { return /filler/.test(x.text); }));
  pass('子进程输出有界但早期红因不丢', /MAX_OUTPUT_LINES: 4000/.test(orch3)
    && /MAX_CAUSE_LINES: 200/.test(orch3) && /causeLines\.push\(line\)/.test(orch3));
  pass('recordRun 把 causes 落 jsonl', /row\.causes = s\.causes\.map/.test(orch3));
  pass('发版失败后自动递红给进化机', /tenonrail-evolution-machine\.cjs', '--catch'/.test(orch3)
    && /if \(!result\.ok\) catchEvolutionReds/.test(orch3) && /TENONRAIL_NO_EVOLUTION/.test(orch3));
  pass('红账 head 优先取本轮快照、链末主树另存，熔断清计数取入口', /guardHead/.test(orch3)
    && /markSuccess\(result\.guardHead/.test(orch3) && /const snapHead = ctx\.shipReadHead/.test(orch3)
    && /result\.head = snapHead \|\| chainHead/.test(orch3)
    && /result\.liveHeadAtEnd = chainHead/.test(orch3));
  pass('--status 印机器红因且过期账不采信', /readChainRedsWithMeta/.test(orch3)
    && /redactLib\.redact\(String\(r\.gate/.test(orch3));
  pass('红因库有 matchCause 与反证红件数形', /function matchCause/.test(causeLib)
    && /counterproof-count/.test(causeLib));
  /* 2026-11-26 三层断链①的防红：clean-smoke 的真实输出形态必须能逐条抽红因。
     变异自证——删掉任一 CAUSE_PATTERNS 形态或 expandSuiteFails 的 diagnose 分支，本条即红。 */
  const causeLibRun = require('../../scripts/lib/tenonrail-red-causes.cjs');
  const cleanSample = [
    '[clean-smoke] 判据未过：须 清单件全覆盖、pass=ran（失败 2 条：a1-native-url,ship-rail）',
    '[clean-smoke] diagnose content-player-heart exit=2',
    '[clean-smoke] chunk 1/7 LIST-FAIL',
    '[clean-smoke] diagnose good-suite exit=0',
  ];
  const cleanCauses = causeLibRun.extractCauses(cleanSample);
  pass('clean-smoke 三形态抽红因（判据未过/diagnose exit≠0/LIST-FAIL）',
    cleanCauses.some(function (x) { return x.kind === 'clean-verdict'; })
    && cleanCauses.some(function (x) { return x.kind === 'clean-diagnose' && /content-player-heart/.test(x.text); })
    && !cleanCauses.some(function (x) { return /good-suite/.test(x.text); }));
  const qualified = causeLibRun.extractCauses([
    '[FAIL] [suite dep-graph] Cannot find module ./product-root.cjs',
    '[FAIL] [suite dep-graph-cache] unrelated failure',
    '[FAIL] [suite ship-snapshot] missing execution root',
    '[clean-smoke] diagnose dep-graph exit=1',
  ]);
  pass('发版按具体套件保留断言且相近名称不串红因',
    orchLib.ownSuiteCauses(qualified, 'dep-graph').map(row => row.text).join('') ===
      '[suite dep-graph] Cannot find module ./product-root.cjs'
    && orchLib.ownSuiteCauses(qualified, 'ship-snapshot').map(row => row.text).join('') ===
      '[suite ship-snapshot] missing execution root');
  const expanded = orchLib.expandSuiteFails(cleanSample);
  pass('clean-smoke 套件红逐条展开（不退化成泛化 node exited）',
    expanded.indexOf('content-player-heart') >= 0
    && expanded.indexOf('(clean:LIST-FAIL)') < 0   /* 2026-11-26：chunk 标记不许当假套件展开 */
    && expanded.indexOf('good-suite') < 0 && expanded.length === 1);
  /* 断链②③是①的下游：红因逐条进账后，修红器 blob 自然匹配到具体 type、ack 能取到套件名。
     这里钉住下游自通，不许再给②③单加闸（闸只兜底）。 */
  const repairLib = require('../../scripts/lib/tenonrail-red-repair-machine.cjs');
  const withCauses = repairLib.redBlob({
    gate: 'regression-local', step: 'qa_local', message: 'node exited with code 1',
    causes: [{ kind: 'clean-diagnose', text: 'diagnose content-player-heart exit=2' }],
    causeSummary: ['clean套件红：content-player-heart'], why: '',
  });
  pass('逐条红因进账后修红器能匹配（②下游自通，无泛化空转）',
    !!repairLib.classifyBlob(withCauses) && /content-player-heart/.test(withCauses));
  /* 断链③旁路口：dismiss 不许绕过 ack 门槛撤真 bug 单。 */
  const tbLib = require('../../scripts/lib/tenonrail-red-repair-toolbox.cjs');
  pass('dismiss 白名单：非bug准、真bug拒（不绕过ack防红门槛）',
    typeof tbLib.isDismissable === 'function'
    && tbLib.isDismissable('等主人拍板补料') && tbLib.isDismissable('误召唤重复单')
    && !tbLib.isDismissable('这是机器bug先撤单绕过ack'));

  const evoLib = require('../../scripts/tenonrail-evolution-machine.cjs');
  const os = require('os');
  const tmpReds = path.join(os.tmpdir(), 'tenonrail-chain-suite-reds-' + process.pid + '.json');
  fs.writeFileSync(tmpReds, JSON.stringify({
    head: 'old-head', run_ok: false, reds: [{ step: 'verify', gate: '(step)', message: 'exited 1' }]
  }));
  const meta = evoLib.readChainRedsWithMeta({ file: tmpReds, head: 'now-head' });
  pass('进化机不把上一轮账当当前红', meta.stale === true && meta.reds.length === 0);
  try { fs.unlinkSync(tmpReds); } catch (eU) { /* 临时件清理失败不挡套件 */ }

  const tmpLedger = path.join(os.tmpdir(), 'tenonrail-chain-suite-ledger-' + process.pid + '.jsonl');
  fs.writeFileSync(tmpLedger, JSON.stringify({
    fingerprint: 'fp-suite-old', action: 'settle', verdict: 'healed', at: '2026-01-01T00:00:00.000Z'
  }) + '\n');
  const greenRed = { gate: 'probe', message: 'MODULE_NOT_FOUND: Cannot find module abc' };
  const scoped = evoLib.decide(greenRed, { ledger: tmpLedger, since: '2026-11-20T00:00:00.000Z', limit: 1 });
  const unscoped = evoLib.decide(greenRed, { ledger: tmpLedger, limit: 1 });
  pass('自愈次数按本轮划窗（不是全history）', scoped.canAuto === true && unscoped.canAuto === false);
  try { fs.unlinkSync(tmpLedger); } catch (eU2) { /* 临时件清理失败不挡套件 */ }

  /* ── 全机接入（2026-11-20）：收工账 ＋ 进化机 --intake ────────────
   * 主人要的：落刀发现稿有问题 → 收工后让进化机调施工口修写稿机；
   * 撞上未知异常 → 修不了就停，让进化机修落刀机，修完继续落刀。
   * 这里钉「报告格式」「分诊分层」「幂等」三件。 */
  const wr = require('../../scripts/lib/tenonrail-work-report.cjs');
  const wrFile = path.join(os.tmpdir(), 'tenonrail-wr-suite-' + process.pid + '.jsonl');
  try {
    fs.writeFileSync(wrFile, '');
    wr.end({ machine: 'knife', phase: 'apply', ok: false, runId: 'S1',
      signals: [{ kind: 'draft-structure', target: 'docs/wip/a.md', text: '引文锚找不到' }] }, { file: wrFile });
    wr.end({ machine: 'knife', phase: 'apply', ok: false, runId: 'S1' }, { file: wrFile });
    wr.end({ machine: 'draft', phase: 'deliver', ok: true, runId: 'S2',
      signals: [{ kind: 'ledger-drift', patched: true, how: 'roster-sync' }] }, { file: wrFile });
    wr.end({ machine: 'knife', phase: 'apply2', ok: false, runId: 'S3',
      signals: [{ kind: 'part-gap', target: 'scripts/tenonrail-plan-cut.cjs',
        text: 'cut-guard 要 §执行记录，但落完刀没人产' }] }, { file: wrFile });
    pass('收工账：同 runId+phase 幂等（重复上报不产生两条）', wr.read({ file: wrFile }).length === 3);
    /* 并发安全（2026-11-20c）：宿主多、收工点可能同时到（落刀 + 清扫 + 套件）。
       实测四进程各 50 条并发写同一本账：200 行、0 坏行、200 个唯一 runId。
       这里锁「写法」——必须是单次追加，不许退化成「读全量→拼→写回」（那会在并发下丢账）。 */
    const wrSrc = fs.readFileSync(path.join(root, 'scripts', 'lib', 'tenonrail-work-report.cjs'), 'utf8');

    /* 接入矩阵锁（2026-11-20c）：干实事的机器都必须写收工账，否则进化机看不见它。
       白名单例外有明确理由，不许悄悄加机器不接账：
         发版机＝走发版红账 --catch（另一条道，已进 --intake）；
         方案闸／单写者／施工口＝闸不是干活的机器，红有自己的账。
       写稿机（2026-11-20d）：--fill/--deliver/--once 收工必记账并跳进化机（过程问题≠只算「稿没写完」）。
       新增机器时若这条红，先想清楚它属于哪一类，再决定接还是进白名单。 */
    const MUST_REPORT = ['scripts/tenonrail-knife-line.cjs', 'scripts/tenonrail-kickoff-cut.cjs',
      'scripts/tenonrail-suite-machine.cjs', 'scripts/tenonrail-sweep-machine.cjs',
      'scripts/tenonrail-draft-machine.cjs'];
    const noReport = MUST_REPORT.filter(function (f) {
      return !/tenonrail-work-report/.test(fs.readFileSync(path.join(baseFor(root, f), f), 'utf8'));
    });
    pass('接入矩阵：干实事的机器都写收工账（漏接的：' + (noReport.join(',') || '无') + '）',
      noReport.length === 0);
    /* 2026-11-25（另一窗把收工账统一到机器账本 3b58c677e 之后这条假红）：写入口从
       tenonrail-work-report.cjs 搬到了 tenonrail-machine-books.cjs 的 appendLine()，断言还盯旧文件。
       判据改成盯**真正落盘的那一处**：账本入口必须单次 append，不许对 .jsonl 做读-改-写全量覆盖。 */
    const booksSrc = fs.readFileSync(path.join(root, 'scripts/lib/tenonrail-machine-books.cjs'), 'utf8');
    /* 反向那一半收窄：只禁「同一个账文件变量 f 被全量覆盖」。
       2026-11-25 晚：别窗新增了 `writeFileSync(path.join(qdir,'summon.jsonl'), …)`（队列整体改写，
       不是账本追加），旧正则 `writeFileSync\([^)]*\.jsonl` 把它一并判红——那是**误伤**：
       这条锁要守的是「账本追加不许退化成读-改-写」，不是「任何 .jsonl 都不许整体写」。 */
    /* 2026-11-26：收窄误伤——原 `!/writeFileSync\(file,/.test(wrSrc)` 扫整个 work-report.cjs，
       把 patch 写回（224/680 行）也算成"收工账全量覆盖"，那是别的功能，不是 end() 收工账。
       正路：只核 end() 函数体——收工账走 books 门面(append)，不在 end 里 writeFileSync(file,)。 */
    const endBody = (function () {
      const i = wrSrc.indexOf('function end(');
      if (i < 0) return '';
      const j = wrSrc.indexOf('\nfunction ', i + 12);
      return wrSrc.slice(i, j < 0 ? wrSrc.length : j);
    })();
    pass('收工账并发安全：appendFileSync 单次追加，不做读-改-写全量覆盖',
      /appendFileSync\(f, line/.test(booksSrc) && !/writeFileSync\(\s*f\b/.test(booksSrc)
      && /books\.append\s*\(/.test(endBody) && !/writeFileSync\(file,/.test(endBody));

    pass('收工账：每台机器只留最近一条', Object.keys(wr.latestPerMachine({ file: wrFile })).length === 2);
    const pend = wr.pendingSignals({ file: wrFile });
    pass('收工账：已就地修补的信号不进待办（但会被统计为「过程修补」）',
      pend.length === 2 && pend.some(function (x) { return x.kind === 'draft-structure'; }));

    pass('分诊：稿结构问题 → 写稿机可自动（只补结构，不代写内容）',
      wr.routeSignal({ kind: 'draft-structure' }).owner === 'draft-machine'
      && wr.routeSignal({ kind: 'draft-structure' }).auto === true);
    pass('分诊：机器代码异常 → 灰区施工口（限次，不许无脑自动）',
      wr.routeSignal({ kind: 'tool-anomaly' }).owner === 'edit-guard'
      && wr.routeSignal({ kind: 'tool-anomaly' }).zone === 'gray'
      && wr.routeSignal({ kind: 'tool-anomaly' }).auto === false);
    pass('分诊：稿内容 → 红区转人（机器不许代写拍板）',
      wr.routeSignal({ kind: 'draft-content' }).owner === 'human'
      && wr.routeSignal({ kind: 'draft-content' }).auto === false);
    pass('分诊：产品行为/判据 → 灰区监督自决（非主人停点）',
      ['product-behavior', 'judgement'].every(function (k) {
        return wr.routeSignal({ kind: k }).owner === 'supervisor'
          && wr.routeSignal({ kind: k }).zone === 'gray'
          && wr.routeSignal({ kind: k }).auto === false;
      }));
    pass('分诊：未登记信号不猜（灰区转人 + 说清先补表）',
      wr.routeSignal({ kind: 'no-such-kind' }).zone === 'gray'
      && /先往 SIGNAL_ROUTES 补一条/.test(wr.routeSignal({ kind: 'no-such-kind' }).why));

    /* 落刀流水（tenonrail-knife-line --once）的收工点：这才是天天跑的那条路。
       它以前一条账都不写，只有 kickoff 包装链会报——接上才算「全机接入」。 */
    const nDraft = wr.fromKnife({ code: 'apply-red', cell: 'c1', draft: 'docs/wip/a.md',
      message: 'apply 因行号凹槽未对齐失败' });
    pass('fromKnife：apply-red 报「凹槽/锚」⇒ draft-structure，target 指稿',
      nDraft.signals.length === 1 && nDraft.signals[0].kind === 'draft-structure'
      && nDraft.signals[0].target === 'docs/wip/a.md');
    pass('fromKnife：没见过的停点 ⇒ tool-anomaly（让施工口看落刀机，不猜）',
      wr.fromKnife({ code: 'never-seen', cell: 'c1' }).signals[0].kind === 'tool-anomaly');
    pass('fromKnife：绿收工无信号且 ok=true',
      (function () { const r = wr.fromKnife({ code: 'leave', cell: 'c1' }); return r.ok === true && r.signals.length === 0; })());
    const knifeCli = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-knife-line.cjs'), 'utf8');
    pass('落刀机：收工上报接在 finish（唯一出口，接一次全覆盖）',
      /function finish\(code, payload\) \{\s*report\(code, payload\);/.test(knifeCli));
    pass('落刀机：--next／--self-check 是探测不记账（只 --once 收工才写）',
      /CURRENT\.mode !== 'once'/.test(knifeCli) && /CURRENT\.mode = argv\.indexOf\('--once'\)/.test(knifeCli));
    const draftCli = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-draft-machine.cjs'), 'utf8');
    pass('写稿机：fill/deliver/once 收工接 draft-work-close（唯一进化固定入口）',
      /tenonrail-draft-work-close\.cjs/.test(draftCli) && /function closeDraftWork/.test(draftCli)
      && /beginDraftWorkClose\('fill'/.test(draftCli) && /beginDraftWorkClose\('deliver'/.test(draftCli)
      && /beginDraftWorkClose\('once'/.test(draftCli));
    const dMach = wr.fromDraft({ command: '--fill', plan: 'docs/wip/a.md', exitCode: 1, ok: false,
      unfillable: ['论证.错走法'] });
    pass('fromDraft：稿结构 unfillable ⇒ draft-structure',
      dMach.signals.length === 1 && dMach.signals[0].kind === 'draft-structure'
      && dMach.signals[0].target === 'docs/wip/a.md');
    const dPartial = wr.fromDraft({ command: '--fill', plan: 'docs/wip/partial.md', exitCode: 1, ok: false,
      heartUnfillable: ['拍板2 无唯一现网锚'], heartHitN: 2 });
    pass('fromDraft：拍板行无锚但已有命中 ⇒ draft-structure（不当机器灰）',
      dPartial.signals.length === 1 && dPartial.signals[0].kind === 'draft-structure'
      && dPartial.signals[0].target === 'docs/wip/partial.md');
    /* ── 写稿机收工进化：第一次实跑踩出来的四个坑（2026-11-20d）──────
       ① 套件跑一次就写真账、真跳进化机、还真 renew 别人的稿；
       ② 用法错被记成 tool-anomaly，指向写稿机代码；
       ③ 自动 renew 不限本稿；
       ④ deliver 后 heal --apply 把树弄脏，反手拦掉自己的入库。
       四条各钉一条正反，防止「接上了」被当成「接对了」。 */
    const dUsage = wr.fromDraft({ command: '--deliver', exitCode: 2, ok: false,
      message: '--deliver 必须给一个目标稿路径' });
    pass('fromDraft：用法错不产信号（不许把「没给稿」记成写稿机代码异常）',
      dUsage.ok === false && dUsage.signals.length === 0);
    const dCommit = wr.fromDraft({ command: '--deliver', plan: 'docs/wip/a.md', exitCode: 1, ok: false,
      message: '交付绿但入库未绿：点名提交未绿' });
    pass('fromDraft：入库被拦（并发窗／手改稿）⇒ part-gap，不指 scripts',
      dCommit.signals.length === 1 && dCommit.signals[0].kind === 'part-gap'
      && !/^scripts\//.test(dCommit.signals[0].target || ''));
    const dwc = fs.readFileSync(path.join(root, 'scripts', 'lib', 'tenonrail-draft-work-close.cjs'), 'utf8');
    const wm = fs.readFileSync(path.join(root, 'regression', 'local', 'writing-machine.cjs'), 'utf8');
    pass('写稿收工：隔离账与套件都不跳进化机（否则 525 套件真修仓库）',
      /TENONRAIL_WORK_REPORT_FILE/.test(dwc) && /test-ledger/.test(dwc)
      && /TENONRAIL_NO_EVOLUTION/.test(wm) && /TENONRAIL_WORK_REPORT_FILE/.test(wm));
    pass('写稿收工：自动 renew 只动本次这份稿（别的稿只上报）', /t !== plan/.test(dwc));
    /* 2026-11-27 主人令「自进化不是说说而已，必须真的实现」推翻旧拍板：
       原锁 deliver 一律 dry-run → 报红只喊进化机就停、人肉找命令续跑，满地断点。
       新口径：默认 --heal --apply --takeover --resume 真进场；只有显式
       TENONRAIL_DRAFT_EVOLVE_HEAL=dry 才干跑。反向锁：旧 `|| o.phase === 'deliver'` 不许回来。 */
    pass('写稿收工：deliver 也真 heal+resume（仅显式 dry 开关才干跑）',
      /const dry = process\.env\.TENONRAIL_DRAFT_EVOLVE_HEAL === 'dry';/.test(dwc)
      && !/dry = [^\n]*\|\|\s*o\.phase === 'deliver'/.test(dwc)
      && /'--apply', '--takeover', '--resume'/.test(dwc)
      && /healMode/.test(dwc));
    pass('写稿收工：不再自动起稿（分诊必拒，只会打印假成功）', !/ensureMachineFixDraft/.test(dwc));
    /* 这条锁第一版是「词在不在」——把 fill 分支注释掉它还是绿的（变异自证抓到的）。
       改成行首锚：只有**有效代码行**才算，注释掉必红。 */
    pass('写稿收工：--fill 只记账不盘点（盘点留 --once／--deliver，fill 的 skipped 必须在 spawn 之前）',
      /^\s*if \(String\(o\.phase \|\| ''\) === 'fill'\) return \{ skipped: 'fill-ledger-only' \};/m.test(dwc)
      && dwc.indexOf('fill-ledger-only') < dwc.indexOf("'--intake'"));
    /* ── clean 红逐组进账（2026-11-20e）─────────────────────────
       34 条红按套件摊开没人看；按受影响的账本键归并才有动手粒度。
       三条一起钉：归并、分诊（抬顶转人/产品红区/计数才可自动）、过期报告不许自动修。 */
    const cr = require('../../scripts/lib/tenonrail-clean-reds.cjs');
    const fx = { reportHead: 'aaa111', head: 'bbb222', fail: ['dep-graph', 'ci-subset', 'debt-freeze'],
      diagnose: [
        { name: 'dep-graph', fails: ['[FAIL] 棘轮：五格读数不超基线（crossDomainEdges=1486 vs 基线 1481）'] },
        { name: 'ci-subset', fails: ['[FAIL] C2 total 与盘上一致'] },
        { name: 'debt-freeze', fails: ['[FAIL] 空 catch ignore 不增（现 706 / 基线 705）'] }] };
    const g = cr.groupReds(fx);
    pass('clean 红：按根因归并不按套件摊开（3 套件 → 3 组，且认出报告过期）',
      g.groups.length === 3 && g.stale === true && g.failN === 3);
    const sgStale = cr.toSignals(fx);
    pass('clean 红：过期报告一条都不许自动（全是 human/rerun）',
      sgStale.signals.length === 3 && sgStale.signals.every(function (x) {
        const rt = wr.routeSignal(x); return rt.auto === false;
      }) && /报告过期/.test(sgStale.signals[0].text));
    pass('clean 红：过期只作线索——下一步先重跑，不抬顶', /先重跑/.test(cr.nextOf(fx)));
    const fxFresh = Object.assign({}, fx, { head: 'aaa111' });
    const sgFresh = cr.toSignals(fxFresh);
    const drift = sgFresh.signals.filter(function (x) { return x.kind === 'ledger-drift'; })[0];
    pass('clean 红：报告新鲜时计数类才是绿区（可同步），抬顶类永远转人',
      !!drift && wr.routeSignal(drift).zone === 'green'
      && wr.routeSignal({ kind: 'ledger-raise' }).zone === 'gray'
      && wr.routeSignal({ kind: 'ledger-raise' }).auto === false);
    const pfSrc = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-deploy-preflight.cjs'), 'utf8');
    pass('preflight：clean 红逐组进账（failN>0 一处分派，runId 用报告 head 幂等）',
      /^\s*if \(failN > 0\) reportCleanReds\(light\);/m.test(pfSrc)
      && /function reportCleanReds/.test(pfSrc) && /runId: 'clean-'/.test(pfSrc));
    /* 旧红报告挡死发版（2026-11-20j）：12:04 的报告 head=9ea6de239，之后把 13 个套件的重复五格断言拆了，
       旧报告仍说「产品失败 32」——红修好了也发不出去。修法是「先复核失败名单、再决定要不要全量」。 */
    /* 用行首锚的精确正则，不用 indexOf 找字面：变异自证时把复核换成死代码，字面还在、indexOf 照样命中，
       锁就假绿了（2026-11-20j 实测踩到）。 */
    const recheckRe = /^\s*const recheck = node\(\['regression\/run\.cjs', 'local', '--only=' \+ light\.fail\.join\(','\)\],/m;
    const iRecheck = pfSrc.search(recheckRe);
    const iRewrite = pfSrc.indexOf("const w2 = node(['scripts/tenonrail-ship-ready.cjs', '--write']");
    pass('preflight：旧红报告先只复核失败名单（几十秒），不直接跑全量 527 套件',
      /^\s*const reportBehind = String\(light\.reportHead/m.test(pfSrc) && recheckRe.test(pfSrc));
    pass('preflight：复核排在全量重跑之前（顺序反了就是每轮白跑 20 分钟）',
      iRewrite > 0 && iRecheck > 0 && iRewrite > iRecheck);
    pass('preflight：复核仍有红就如实报，不拿全量重跑掩盖真红',
      /^\s*if \(stillRed\.length\) \{/m.test(pfSrc) && /红是真的，不是旧账/.test(pfSrc));
    pass('preflight：重跑后报告 head=当前树（否则下一轮又是 behind，成死循环）',
      /scripts\/tenonrail-ship-ready\.cjs', '--write'/.test(pfSrc));


    /* ── 修红处方库（2026-11-20f）────────────────────────────────
       修红一直是人记：红是一段文字，怎么修散在四五处。这里钉「红文本 → 命令+参数+自证」，
       同时钉住三类边界（可自动/人拍/别猜），防止处方库被写成「什么都自动修」。 */
    const presc = require('../../scripts/lib/tenonrail-red-prescriptions.cjs');
    const pRaise = presc.prescribe({ blob: '棘轮：五格读数不超基线（crossDomainEdges=1486 vs 基线 1481）' });
    pass('处方：抬顶类给出 --to 现值（从红文本解析）且缺 knife/why 不猜',
      !!pRaise && pRaise.id === 'dep-raise-cross' && pRaise.auto === false
      && /--to=1486/.test(pRaise.cmd) && pRaise.missing.some(function (x) { return /knife/.test(x); })
      && pRaise.ready === false);
    const pCatch = presc.prescribe({ blob: '空 catch ignore 不增（现 706 / 基线 705）' });
    pass('处方：产品件类不自动改，给两条路并要人选',
      !!pCatch && pCatch.id === 'empty-catch' && pCatch.auto === false
      && /705→706/.test(pCatch.cmd) && pCatch.missing.length > 0);
    const pShape = presc.prescribe({ blob: 'regression/local/hero-heart.cjs 未登记 ci-subset' });
    pass('处方：套件形状可自动（--repair），并带上套件名',
      !!pShape && pShape.id === 'suite-shape' && pShape.auto === true
      && /--repair hero-heart/.test(pShape.cmd));
    pass('处方：入库被拦归流程（并发窗/手改稿），不引施工口',
      (function () { const p = presc.prescribe({ blob: '交付绿但入库未绿：点名提交未绿' });
        return !!p && p.id === 'commit-blocked' && p.auto === false && /git status/.test(p.cmd); })());
    pass('处方：没见过的红类不猜（返回 null，调用方照旧转人）',
      presc.prescribe({ blob: '某个从未登记过的红因 XYZ-42' }) === null);
    const healSrc = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-evolution-machine.cjs'), 'utf8');
    pass('进化机 --heal：每条转人后面补处方（转人≠只丢一句转人）',
      /^\s*const p = presc\.prescribe\(\{ blob: m\.blob \}\);/m.test(healSrc)
      && /^\s*const presc = require\('\.\/lib\/tenonrail-red-prescriptions\.cjs'\);/m.test(healSrc));
    pass('进化机 --prescribe：单查一条红（只读，给命令+自证+缺什么）',
      /argv\.indexOf\('--prescribe'\) >= 0/.test(healSrc) && /还缺：/.test(healSrc));

    /* ── 修红规范（2026-11-20g）──────────────────────────────────
       主人交代：技术取舍由我定，定成规范，以后由机器修。规范的可信度全在这几条：
       阈值内才自动、超阈值停、解析必须精确（带 report head 的文本别算假增量）、读不出就不猜。 */
    const pol = require('../../scripts/lib/tenonrail-red-policy.cjs');
    const pa = pol.evaluate({ blob: 'crossDomainEdges=1486 vs 基线 1481' }, { head: 'HEAD' });
    pass('规范：带宽内不动作（判据已放行，不抬账本、不抹历史最好水平）',
      pa.decision === 'band' && pa.key === 'crossDomainEdges'
      && /保留历史最好水平/.test(pa.reason));
    /* 带宽与教训（2026-11-20h）：3 周抬顶 28 次（cross 7 次）说明「涨 1 就红」没拦住耦合，
       只是给增长盖章；改带宽后基线不动、漂移可见、超带宽才红。 */
    const rat = require('../../scripts/lib/dep-ratchet.cjs');
    const baseFx = { unmappedFiles: 0, crossDomainEdges: 1481, sccNodes: 212, maxScc: 212, multiWriterSymbols: 32 };
    const nowIn = { unmappedFiles: 0, crossDomainEdges: 1486, sccNodes: 213, maxScc: 213, multiWriterSymbols: 32 };
    const jIn = rat.judge(nowIn, baseFx, Date.now());
    pass('依赖棘轮：带宽内不红，但偏离记成 drift（趋势可见）',
      jIn.ok === true && jIn.drifts.length === 3 && jIn.drifts.filter(function (d) { return d.key === 'crossDomainEdges'; })[0].drift === 5);
    const jOut = rat.judge(Object.assign({}, nowIn, { crossDomainEdges: 1490 }), baseFx, Date.now());
    pass('依赖棘轮：超带宽仍红，并点名「超 N 点」（不是只说超基线）',
      jOut.ok === false && jOut.violations.length === 1 && /超带宽 4 点/.test(jOut.violations[0].reason));
    pass('依赖棘轮：带宽只此一处（修红规范引用它，不许两处数字）',
      rat.BAND.crossDomainEdges === 5 && rat.BAND.sccNodes === 1
      && require('../../scripts/lib/tenonrail-red-policy.cjs').RAISE_THRESHOLDS.crossDomainEdges === 5);
    pass('规范：超阈值不自动（结构变了要人设计，不是放宽闸）',
      pol.evaluate({ blob: 'crossDomainEdges=1600 vs 基线 1481' }, { head: 'HEAD' }).decision === 'stop');
    pass('规范：解析必须精确——带 report head 的文本不许算出假增量',
      (function () { const r = pol.raiseOf('[报告过期 head=9ea6de239] clean 红 9 个套件：crossDomainEdges=1486 vs 基线 1481');
        return !!r && r.delta === 5; })());
    pass('规范：读不出「现读/基线」就不猜（maxScc:320 与现读 213 那种写法）',
      pol.raiseOf('防：!/"maxScc": 320/ 且基线 = 现读（现读 213）') === null);
    pass('规范：键不在阈值表就停（新增键＝定判据，人拍）',
      pol.evaluate({ blob: 'someNewKey=10 vs 基线 5' }, { head: 'HEAD' }).decision === 'stop');
    pass('规范：同键一轮只抬一次（干跑也标记，避免刷屏）',
      /raisedKeys\[pol\.key\] = true/.test(healSrc));

    /* ── 稿件分档 + 小稿自动落刀（2026-11-20i，主人两条交代）────────
       ① 基准抬高：改个按钮常动 4~5 个文件，按 1 个文件卡会把正常小改挡在门外；
       ② 小稿写完直接落刀，不再等「开工」口令。
       边界靠「敏感域」而不是文件数硬卡：钱/账号/权限/依赖再小也要口令。 */
    const tier = require('../../scripts/lib/tenonrail-draft-tier.cjs');
    function mkDraft(n, first) {
      const files = []; for (let i = 0; i < n; i += 1) files.push('content/js/f' + i + '.js');
      if (first) files[0] = first;
      return '## 本刀产品文件清单' + String.fromCharCode(10) + '本刀产品文件清单：' + files.join('\u3001')
        + String.fromCharCode(10) + String.fromCharCode(10) + '## 落刀正文' + String.fromCharCode(10) + 'old line -> new line' + String.fromCharCode(10);
    }
    pass('档位：6 个产品文件仍算小改（改按钮常动 4~5 个）', tier.tierOf(mkDraft(6)).tier === 'A');
    pass('档位：7 个文件转 B（这不是小改，走全稿）', tier.tierOf(mkDraft(7)).tier === 'B');
    pass('档位：碰付费路径一律 B（钱不自动）', tier.tierOf(mkDraft(2, 'content/js/payCenter.js')).tier === 'B');
    pass('档位：player 不被误判成 pay（子串匹配会误伤，分词才对）',
      tier.tierOf(mkDraft(2, 'content/js/playerCore.js')).tier === 'A');
    pass('档位：碰登录路径一律 B（账号不自动）', tier.tierOf(mkDraft(2, 'content/js/loginModal.js')).tier === 'B');
    pass('档位：依赖清单文件一律 B', tier.tierOf(mkDraft(2, 'package.json')).tier === 'B');
    pass('档位：落刀正文为空则 B（没施工语言不落刀）',
      tier.tierOf('## 本刀产品文件清单' + String.fromCharCode(10) + '本刀产品文件清单：content/js/a.js') .tier === 'B');
    pass('自动落刀：TENONRAIL_AUTO_CUT=0 时不动作（可关）', (function () {
      process.env.TENONRAIL_AUTO_CUT = '0';
      const rr = tier.maybeAutoCut('docs/wip/_nope.md', { root: root });
      delete process.env.TENONRAIL_AUTO_CUT;
      return rr.skipped === 'TENONRAIL_AUTO_CUT=0';
    })());
    const dmSrc = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-draft-machine.cjs'), 'utf8');
    const tierSrc = fs.readFileSync(path.join(root, 'scripts', 'lib', 'tenonrail-draft-tier.cjs'), 'utf8');
    pass('自动落刀：deliver 绿后调，且子进程带 TENONRAIL_NO_AUTO_CUT 防递归',
      /maybeAutoCut\(target/.test(dmSrc) && /TENONRAIL_NO_AUTO_CUT: '1'/.test(tierSrc));

    const orchCli = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-line-orchestrator.cjs'), 'utf8');
    pass('编排层第⑤拍：验收后读回落刀收工账（信号＋归谁修进这一拍输出）',
      /function knifeSignalsSince/.test(orchCli) && /recordSignals: knifeSigs/.test(orchCli));
    const suiteCli = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-suite-machine.cjs'), 'utf8');
    const sweepCli = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-sweep-machine.cjs'), 'utf8');
    pass('套件机 --repair／清扫机 --end 也上报（全机接入，不是只有落刀）',
      /machine: 'suite', phase: 'repair'/.test(suiteCli) && /machine: 'sweep', phase: 'end'/.test(sweepCli));
    /* P2 自动续跑：只跑白名单里的活。这里用「next 是发版」做负例——
       真跑一次发版是线上动作，套件只验它**拒绝**（不许拿夹具去撞线上）。 */
    const resumeFile = path.join(os.tmpdir(), 'tenonrail-resume-suite-' + process.pid + '.jsonl');
    try {
      fs.writeFileSync(resumeFile, JSON.stringify({ at: new Date().toISOString(), runId: 'RR1',
        machine: 'ship', phase: 'ota', ok: false,
        signals: [{ kind: 'env-anomaly', text: '锁残留', patched: false }],
        next: 'node scripts/deploy-orchestrator.cjs ota_fast' }) + '\n');
      const rs = require('child_process').spawnSync(process.execPath,
        ['scripts/tenonrail-evolution-machine.cjs', '--resume', '--file=' + resumeFile,
          '--event-file=' + resumeFile + '.ev'], { cwd: root, encoding: 'utf8', timeout: 60000 });
      pass('--resume：next 是发版就不续跑（线上重发要人点头）',
        rs.status === 0 && /没有可续跑的命令/.test(String(rs.stdout || '')));
    } finally {
      try { fs.unlinkSync(resumeFile); } catch (eR1) { /* 清不掉不挡 */ }
      try { fs.unlinkSync(resumeFile + '.ev'); } catch (eR2) { /* 没有事件账也正常 */ }
    }


    const intake = require('child_process').spawnSync(process.execPath,
      ['scripts/tenonrail-evolution-machine.cjs', '--intake', '--file=' + wrFile, '--hours=24'],
      { cwd: root, encoding: 'utf8', timeout: 60000 });
    const io2 = String(intake.stdout || '');
    pass('--intake：能读多机报告并按机器汇总（2 台 / 2 份）',
      intake.status === 0 && /2 台机器 \/ 3 份报告/.test(io2));
    pass('--intake：绿区给写稿机续稿命令（稿 .md：--resume --follow --plan= 或 --renew）',
      /tenonrail-draft-machine\.cjs --(?:resume --follow --plan=|renew )docs\/wip\/a\.md/.test(io2));
    pass('分诊：流程缺环(part-gap)=灰区，三件事分清——该长零件但人点头才落刀',
      wr.routeSignal({ kind: 'part-gap' }).zone === 'gray'
      && wr.routeSignal({ kind: 'part-gap' }).owner === 'draft-machine'
      && wr.routeSignal({ kind: 'part-gap' }).auto === false
      && /人点头后才落刀/.test(wr.routeSignal({ kind: 'part-gap' }).why));
    pass('--intake：机器件（.cjs）不给 --renew，改给「先起提案稿」（喂 cjs 给 --renew 是错的）',
      /起提案稿/.test(io2) && !/--renew scripts\/tenonrail-plan-cut\.cjs/.test(io2));
    pass('--intake：draft-machine-gap 不指 edit-guard --check fill-heart',
      !/--check scripts\/lib\/tenonrail-draft-fill-heart/.test(io2));
    const intakeLib = require('../../scripts/lib/tenonrail-evolution-intake.cjs');
    pass('evolution-intake 自证绿', intakeLib.selfCheck().ok === true);
    pass('evolution-intake：重复 gap×2 指路 renew→follow',
      /--renew --plan=docs\/wip\/a\.md --write/.test(intakeLib.cmdForIntake(
        { kind: 'draft-machine-gap', owner: 'draft-machine' },
        { kind: 'draft-machine-gap', target: 'docs/wip/a.md', text: '语义槽' },
        { count: 2 })));
    /* --heal：默认干跑不执行；同指纹已 heal 过就跳过（反自激） */
    const healFile = path.join(os.tmpdir(), 'tenonrail-heal-suite-' + process.pid + '.jsonl');
    const evFile = path.join(os.tmpdir(), 'tenonrail-heal-ev-' + process.pid + '.jsonl');
    try {
      fs.writeFileSync(healFile, '');
      wr.end({ machine: 'knife', phase: 'apply', ok: false, runId: 'H1',
        signals: [{ kind: 'ledger-drift', text: 'clean total 523 与 incloud 525 不符' }] }, { file: healFile });
      const dry = require('child_process').spawnSync(process.execPath,
        ['scripts/tenonrail-evolution-machine.cjs', '--heal', '--file=' + healFile, '--event-file=' + evFile],
        { cwd: root, encoding: 'utf8', timeout: 60000 });
      const dryOut = String(dry.stdout || '');
      pass('--heal 默认干跑：给计划不执行（输出含「干跑」，不含「[执行]」）',
        dry.status === 0 && /干跑/.test(dryOut) && dryOut.indexOf('[执行]') < 0
        && /清 clean 报告与套件账不同步/.test(dryOut));
      /* 2026-11-23（值守）：无事可修也要落一条 heal-scan 事件——原来早退不留痕，
         「它今天看过没有」只能靠猜（实测一整天 50 份报告、事件账停在前一天）。 */
      pass('无自动可修时也落 heal-scan 事件（值守能审计「看过了」）', (function () {
        const src = read('scripts/tenonrail-evolution-machine.cjs');
        if (!/action: 'heal-scan'/.test(src)) return false;
        const f = path.join(os.tmpdir(), 'tenonrail-heal-scan-' + process.pid + '.jsonl');
        const e = f + '.ev';
        try {
          fs.writeFileSync(f, JSON.stringify({ machine: 'draft', phase: 'fill', ok: false, runId: 'SC1',
            signals: [{ kind: 'draft-content', text: '拍板内容缺失，机器不许代写' }] }) + '\n');
          require('child_process').spawnSync(process.execPath,
            ['scripts/tenonrail-evolution-machine.cjs', '--heal', '--file=' + f, '--event-file=' + e],
            { cwd: root, encoding: 'utf8', timeout: 60000 });
          return fs.existsSync(e) && fs.readFileSync(e, 'utf8').indexOf('heal-scan') >= 0;
        } catch (eScan) { return false; } finally {
          try { fs.unlinkSync(f); } catch (e1) { /* 清不掉不挡 */ }
          try { fs.unlinkSync(e); } catch (e2) { /* 同上 */ }
        }
      })());
      /* 2026-11-23（主人令）：进化机不许再「表里没有就转人」。每条红先过诊断层定性
         （bug/part/logic/human），四类各给可执行计划；未知归 logic/low + 取证，不归「表里没有」。 */
      pass('诊断层四类＋未知都有计划（不靠自愈表：未知也要给取证路线）', (function () {
        let dg = null;
        try { dg = require('../../scripts/lib/tenonrail-evolution-diagnose.cjs'); } catch (eDg) { return false; }
        if (!dg || typeof dg.diagnose !== 'function' || typeof dg.selfCheck !== 'function') return false;
        const sc = dg.selfCheck();
        const unknown = dg.diagnose({ zone: 'green', gate: 'g', blob: '从没见过的红 XYZ-42' });
        return sc.ok === true && unknown.confidence === 'low' && unknown.auto === false
          && unknown.plan.kind === 'gather-evidence';
      })());
      pass('编排器把诊断接进 --heal（每条红都打 mode／落点／下一步／自证）',
        /诊断：mode=/.test(read('scripts/tenonrail-evolution-machine.cjs'))
        && /evolution-diagnose/.test(read('scripts/tenonrail-evolution-machine.cjs'))
        && /诊断汇总/.test(read('scripts/tenonrail-evolution-machine.cjs')));
      pass('三条已知接缝的修法在盘：落刀首行小标题可剥／取证件三节可抄／命中只收可落刀件',
        /stripLeadingProse/.test(read('scripts/lib/tenonrail-draft-fill-claims.cjs'))
        && /copyEvidence/.test(read('scripts/lib/tenonrail-draft-fill-claims.cjs'))
        && /function hitAllowed/.test(read('scripts/lib/tenonrail-draft-fill-heart.cjs'))
        && /checkEvidence/.test(read('scripts/lib/tenonrail-draft-deliver.cjs')));
      fs.writeFileSync(evFile, JSON.stringify({ at: new Date().toISOString(), action: 'settle',
        verdict: 'healed', fingerprint: 'selfheal-roster-drift|knife/apply' }) + '\n');
      const again = require('child_process').spawnSync(process.execPath,
        ['scripts/tenonrail-evolution-machine.cjs', '--heal', '--file=' + healFile, '--event-file=' + evFile],
        { cwd: root, encoding: 'utf8', timeout: 60000 });
      pass('--heal 反自激：同指纹已自愈过 ⇒ 跳过（不许反复修同一件）',
        /反自激/.test(String(again.stdout || '')));
    } finally {
      try { fs.unlinkSync(healFile); } catch (eH1) { /* 清不掉不挡 */ }
      try { fs.unlinkSync(evFile); } catch (eH2) { /* 同上 */ }
    }
  } finally {
    try { fs.unlinkSync(wrFile); } catch (eWr) { /* 清不掉不挡 */ }
  }

  return {
    ok: ok,
    lines: lines,
    name: 'chain-red-record',
    asserts: lines.length,
  };
}

module.exports = {
  name: 'chain-red-record',
  run: run,
};

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  console.log('[regression] suite asserts=' + r.asserts + ': local/chain-red-record');
  console.log('[regression] suite ' + (r.ok ? 'OK' : 'FAIL') + ': local/chain-red-record');
  process.exit(r.ok ? 0 : 1);
}
