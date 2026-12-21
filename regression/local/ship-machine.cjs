'use strict';
/**
 * 发版机：查明一次、挡灯五盏、环境／记账可修、产品类停、不打包装。
 *
 * 防：!/ota_fast/ 本机不 spawn 发版手册通道
 * 防：!/writeFileSync\(path\.join\(ROOT, 'content'/ 本机不写产品树
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const machine = require('../../scripts/tenonrail-ship-machine.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, '/')), rel.replace(/\//g, '/')), 'utf8');
}

function lamp(pack, id) {
  return (pack.board || []).filter(function (l) { return l.id === id; })[0] || {};
}

/* 本件全是合成场景：不读盘上真实链账（否则一轮发版失败就把后面每轮 S10b 顶红）。
   chainReds: null ＝ 这次不看账，与 scripts/tenonrail-ship-machine.cjs 的 selfCheck 同口径。 */
function lights(opts) {
  return machine.collectLights(Object.assign({ chainReds: null }, opts));
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const src = read('scripts/tenonrail-ship-machine.cjs');
  const smoke = read('scripts/tenonrail-ci-clean-smoke.cjs');
  const ready = read('scripts/tenonrail-ship-ready.cjs');
  const runSrc = read('regression/run.cjs');

  pass('S1 KNOWN_FLAGS 八枚含 --ship', machine.KNOWN_FLAGS.length === 8
    && machine.KNOWN_FLAGS.indexOf('--repair') >= 0
    && machine.KNOWN_FLAGS.indexOf('--repair-env') >= 0
    && machine.KNOWN_FLAGS.indexOf('--once') >= 0
    && machine.KNOWN_FLAGS.indexOf('--ship') >= 0);
  pass('S1b 六盏挡灯', machine.LIGHT_IDS.join(',') === 'diagnose,env,account,gate,product,chain');
  const sc = machine.selfCheck();
  pass('S2 --self-check 绿', sc.ok);
  (sc.failed || []).forEach(function (c) { lines.push('[FAIL] self-check ' + c.name); });

  pass('S4 五检不核交接', ready.indexOf("fails.push('handover-auto 红')") < 0);
  pass('S4b 五检写 last.json', ready.indexOf('ship-ready-last.json') >= 0);
  const surface=require('node:child_process').spawnSync(process.execPath,
    [path.join(repoRoot(),'scripts/tenonrail-ship-machine.cjs'),'--surface'],{cwd:repoRoot(),encoding:'utf8',timeout:15000,windowsHide:true});
  const flags=String(surface.stdout).match(/--[\w-]+/g) || [];
  pass('S5 实际命令面列出自检与两种修复入口，入口各自交给对应实现',
    surface.status===0 && ['--self-check','--repair','--repair-env'].every(f=>flags.includes(f))
      && src.includes("if (has('--self-check', args))") && src.includes("if (has('--repair', args)) return repair()")
      && src.includes("if (has('--repair-env', args)) return repairEnv()"));
  pass('S6 点名套件已注册', runSrc.indexOf("require('./local/ship-machine.cjs'),") >= 0);
  pass('S7 分类认缺 jsdom', (function () {
    const r = machine.classify([{ name: 'island-counterproof-sync', fails: ['[FAIL] 缺 jsdom'] }]);
    return r.env.length === 1 && r.product.length === 0 && r.env[0].kind === 'jsdom';
  })());
  pass('S7b 一条里环境与产品拆开', (function () {
    const r = machine.classify([{
      name: 'island-counterproof-sync',
      fails: ['[FAIL] 缺 jsdom', '[FAIL] live act missing']
    }]);
    return r.env.length === 1 && r.product.length === 1 && r.env[0].kind === 'jsdom';
  })());
  pass('S7c 磁盘满走环境', (function () {
    const r = machine.classify([{ name: 'x', fails: ['[FAIL] ENOSPC 磁盘满'] }]);
    return r.env.length === 1 && r.product.length === 0;
  })());
  pass('S8 其余 FAIL 走产品类', (function () {
    const r = machine.classify([{ name: 'vip-pay-free-strip', fails: ['[FAIL] live act missing'] }]);
    return r.env.length === 0 && r.product.length === 1;
  })());

  pass('S9 无 diagnose 亮查明未跑', lamp(lights({
    skipLive: true, jsdomOnDisk: true, clean: { fail: ['x'], diagnose: [] }
  }), 'diagnose').on === true);
  pass('S10 盘上缺 jsdom 亮环境且下一拍 --repair-env', (function () {
    const p = lights({
      skipLive: true,
      jsdomOnDisk: false,
      clean: { fail: ['x'], diagnose: [] }
    });
    const beat = machine.nextBeat(p.board);
    return lamp(p, 'env').on === true && lamp(p, 'env').next === '--repair-env'
      && lamp(p, 'product').on === false
      && beat.line.indexOf('--repair-env') >= 0
      && beat.line.indexOf('--once') < 0;
  })());
  pass('S10b 盘上已有则旧 diagnose 不亮环境，但红报告仍亮一盏', (function () {
    const p = lights({
      skipLive: true,
      jsdomOnDisk: true,
      clean: {
        fail: ['island-counterproof-sync'],
        diagnose: [{ name: 'island-counterproof-sync', fails: ['[FAIL] 缺 jsdom'] }]
      }
    });
    return lamp(p, 'env').on === false && lamp(p, 'product').on === false
      && lamp(p, 'diagnose').on === true && lamp(p, 'diagnose').next === '--once';
  })());
  pass('S10c 非 jsdom 环境类不静默丢', (function () {
    const p = lights({
      skipLive: true,
      jsdomOnDisk: true,
      clean: { fail: ['x'], diagnose: [{ name: 'x', fails: ['[FAIL] ENOSPC 磁盘满'] }] }
    });
    return lamp(p, 'env').on === true && lamp(p, 'env').next.indexOf('看原因列') >= 0
      && machine.nextBeat(p.board).line.indexOf('--repair-env') < 0;
  })());
  pass('S11 其余 FAIL 亮产品', (function () {
    const p = lights({
      skipLive: true,
      jsdomOnDisk: true,
      clean: { fail: ['vip-pay-free-strip'], diagnose: [{ name: 'vip-pay-free-strip', fails: ['[FAIL] live act missing'] }] }
    });
    return lamp(p, 'product').on === true && lamp(p, 'env').on === false;
  })());
  pass('S12 孤儿亮记账', lamp(lights({
    skipLive: true,
    jsdomOnDisk: true,
    clean: { fail: [], diagnose: [] },
    verifyFails: ['盘上有未登记套件（孤儿）：regression/local/foo.cjs（node scripts/tenonrail-suite-count.cjs --add regression/local/foo.cjs）']
  }), 'account').on === true);
  pass('S13 幽灵亮闸面', lamp(lights({
    skipLive: true,
    jsdomOnDisk: true,
    clean: { fail: [], diagnose: [] },
    verifyFails: ['登记项在盘上不存在（幽灵）：regression/local/gone.cjs']
  }), 'gate').on === true);
  pass('S14 同因并一盏', (function () {
    const p = lights({
      skipLive: true,
      jsdomOnDisk: false,
      clean: {
        fail: ['a', 'b'],
        diagnose: [
          { name: 'a', fails: ['[FAIL] 缺 jsdom'] },
          { name: 'b', fails: ['[FAIL] 缺 jsdom'] }
        ]
      }
    });
    return lamp(p, 'env').on === true && lamp(p, 'env').suites.length === 2 && lamp(p, 'product').on === false;
  })());
  pass('S17 红报告不入库', (function () {
    const rc = require('../../scripts/tenonrail-release-commit.cjs');
    return rc.redCleanReason('regression/manifests/ci-clean-smoke.json') !== ''
      || rc.redCleanReason('content/js/a.js') === '';
  })());
  /* S18/S19：自动提交器两处自锁（60022e6da 被自己产物挡住 / 6bc37156c 放行仍算 extra）。
     纯函数 judgeStaged 抽出来就是为了锁这两条不回退——修红记录变成机器能力。 */
  pass('S18 自动提交器：暂存面只有本链产物 ⇒ 放行，混入别家 ⇒ 拒（解死锁第一半）', (function () {
    const rc = require('../../scripts/tenonrail-release-commit.cjs');
    const onlyChain = rc.judgeStaged('regression/manifests/ci-clean-smoke.json\nregression/local/virus-stamp.txt');
    const mixed = rc.judgeStaged('regression/manifests/ci-clean-smoke.json\ncontent/js/a.js');
    return onlyChain.foreign.length === 0 && mixed.foreign.length === 1
      && mixed.foreign[0] === 'content/js/a.js';
  })());
  pass('S19 自动提交器：本链产物并进 want 后无 extra（解死锁第二半）', (function () {
    const rc = require('../../scripts/tenonrail-release-commit.cjs');
    /* 模拟第二半实证：候选是 content/js/a.js，暂存面还多出 ci-clean-smoke.json。
       若没并进 want，它就成 extra ⇒ 停手死锁；并进去后 extra 应为空。 */
    const st = rc.judgeStaged('', ['content/js/a.js'], 'content/js/a.js\nregression/manifests/ci-clean-smoke.json');
    const bad = rc.judgeStaged('', ['content/js/a.js'], 'content/js/a.js\ncontent/js/b.js');
    return st.chainStaged.length === 1 && st.extra.length === 0 && st.missing.length === 0
      && bad.extra.length === 1 && bad.foreign.length === 0;
  })());
  pass('S16 clean total 与 incloud 不符亮闸面', (function () {
    const p = lights({
      skipLive: true,
      jsdomOnDisk: true,
      incloud: 513,
      clean: { fail: [], diagnose: [], total: 509 }
    });
    return lamp(p, 'gate').on === true && lamp(p, 'gate').next === '--once'
      && String(lamp(p, 'gate').reason).indexOf('509') >= 0
      && String(lamp(p, 'gate').reason).indexOf('513') >= 0;
  })());
  pass('S15 产品下一拍不是 --repair', machine.nextBeat([
    { id: 'product', on: true, next: '交写稿机／落刀机。本机停' }
  ]).line.indexOf('本机停') >= 0
    && machine.nextBeat([
      { id: 'product', on: true, next: '交写稿机／落刀机。本机停' }
    ]).line.indexOf('--repair') < 0);

  /* 防：本机不打包装、不写产品 */
  pass('L2 缺模块函数名不得改', !/function jsdomMissing\(/.test('') && /function jsdomMissing\(/.test(src));
  pass('L2 闸面件数对不上仍走一次', !/clean\.total\s*!==/.test('') && /incloudCount/.test(src));
  const oldButton = src.match(/^function ship\([^)]*\)\s*\{[\s\S]*?^\}/m);
  let guidance = '';
  const closed = oldButton && require('node:vm').runInNewContext('(' + oldButton[0] + ')()',
    {console:{error: message => { guidance = message; }}}, {timeout:1000});
  pass('L2 旧按钮退出并指向唯一发版入口', closed === 7
    && guidance.includes('node scripts/tenonrail-console.cjs "发版" --exec') && src.includes("if (has('--ship', args)) return ship(args)"));
  pass('L2 禁 写 content/', src.indexOf("writeFileSync(path.join(ROOT, 'content'") < 0);

  /* ── 2026-11-20 环境能力闸（发版只留一条正路）──────────────────────
   * 事故：发版链在受限环境（沙箱）里跑，单文件写 20~188 秒，publish 复制 785 个文件
   *      要几小时；日志停在 publish 第一行，被误判成「子进程崩了」两轮，白耗两小时。
   * 纪律：不是在 publish 阶段「慢了才拦」，是链一步没跑就先验能力，不合格根本进不来。
   */
  const guardSrc = read('scripts/tenonrail-release-guard.cjs');
  const orchSrc = read('scripts/deploy-orchestrator.cjs');
  const envCap = require('../../scripts/lib/tenonrail-env-capability.cjs');
  const envGate = require('../../scripts/tenonrail-probe-env-gate.cjs');

  const calls = [];
  const guardModule = {exports:{}};
  const stopped = new Error('fixture exit');
  require('node:vm').runInNewContext(guardSrc, {
    __dirname: path.join(repoRoot(), 'scripts'), module: guardModule,
    process: {env:{}, exit: code => { calls.push(code); throw stopped; }}, console:{error:() => {}},
    require(id) {
      if (id === './lib/tenonrail-deploy-entry-guard.cjs') return {requireArtifact: script => calls.push(script)};
      if (id === './lib/tenonrail-env-capability.cjs') return {assertCapable() { calls.push('probe'); throw new Error('环境拒绝'); }};
      if (id === './lib/tenonrail-product-surface.cjs') return {};
      if (id === 'path' || id === 'os') return require(id);
      if (id === 'child_process') return {};
      if (id === 'fs') return new Proxy({}, {get(target, key) { calls.push('fs.' + String(key)); throw new Error('访问状态'); }});
      throw new Error('未声明依赖 ' + id);
    }
  }, {timeout:1000});
  const publisher = 'scripts/publish-mobile-native-ota.cjs';
  try { guardModule.exports.enter(publisher); } catch (err) { if (err !== stopped) throw err; }
  pass('E1 已获步骤授权时环境不合格，退出 3 且熔断账零读写',
    JSON.stringify(calls) === JSON.stringify([publisher, 'probe', 3]));
  pass('E2 环境不合格 exit 3（不用 2：环境错不是「被拦」，不许把熔断计数打满）',
    /assertCapable[\s\S]{0,600}process\.exit\(3\)/.test(guardSrc));
  pass('E3 编排口也验（publish 之外还有编排口，两个口都堵才不会漏）',
    orchSrc.indexOf('tenonrail-env-capability.cjs') > 0
    && orchSrc.indexOf('tenonrail-env-capability.cjs') < orchSrc.indexOf('releaseEnv.applyReleaseEnv()'));
  pass('E4 长静默看门狗：5 分钟无输出机器自己通报，步骤结束清定时器（不靠人盯日志）',
    /STALL_MS\s*=\s*5 \* 60 \* 1000/.test(orchSrc)
    && /clearInterval\(wd\)/.test(orchSrc)
    && orchSrc.indexOf('lastOutAt = Date.now()') > 0);
  pass('E5 环境判定与计时解耦：judge(5000,3,400)=false／judge(3,1,400)=true／judge(3,-1,400)=true',
    envCap.judge(5000, 3, 400) === false
    && envCap.judge(3, 1, 400) === true
    && envCap.judge(3, -1, 400) === true);
  /* 夹具字符串按片段拼：本文件也在 scanDir 的扫描面里，源码里出现字面「spawn<Sync(」
     会被自己判成红（自指污染）。拼接后运行时内容不变，扫描器看不到那个调用形。 */
  const SP = 's' + 'pawnSync(';
  /* 2026-11-26 修：清扫宿主已收缩到 seal-machine/seal-commit（sweep-hosts.json 派生态），
     旧夹具写死 tenonrail-plan-gate.cjs（不再挂 hook）⇒ redForm 抓不到、E6 假红。
     从 HOSTS 现取当前宿主，判据随宿主表走，不再写死过期名。 */
  const PROBE_HOST = Object.keys(envGate.HOSTS)[0] || 'tenonrail-seal-commit.cjs';
  const hostCjs = 'scripts/' + PROBE_HOST;
  const redForm = 'const r = ' + SP + "process.execPath, ['" + hostCjs + "', '--shell'], { encoding: 'utf8', timeout: 60000 });";
  const greenForm = 'const PROBE_ENV = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: ' + "'1' });\n"
    + 'const r = ' + SP + "process.execPath, ['" + hostCjs + "'], { timeout: 60000, env: PROBE_ENV });";
  const noTimeoutForm = 'const r = ' + SP + "process.execPath, ['" + hostCjs + "', '--x'], { encoding: 'utf8' });";
  pass('E6 探路净环境闸真能抓（红形必抓、带 PROBE_ENV 的绿形不误伤、无 timeout 不判红）',
    envGate.scan(redForm).length === 1
    && envGate.scan(greenForm).length === 0
    && envGate.scan(noTimeoutForm).length === 0);
  /* 2026-11-23（实测白烧一整轮）：AAPT2 对**内容完好**的 PNG 报 `file failed to compile`，
     属 AAPT2/构建缓存中间态腐烂（同样的件单跑该任务立刻 UP-TO-DATE 成功）。
     机器必须认出特征 → 清中间物 + `--no-build-cache` 重打一次，而不是让整轮发版重来。 */
  pass('E8 AAPT2 中间态腐烂可自愈（认特征 → 清中间物 → 停 daemon → --rerun-tasks 单验 → 关缓存重打）',
    /AAPT: error: file failed to compile/.test(read('scripts/ship-native-app.cjs'))
    && /no-build-cache/.test(read('scripts/ship-native-app.cjs'))
    && /--stop/.test(read('scripts/ship-native-app.cjs'))
    && /rerun-tasks/.test(read('scripts/ship-native-app.cjs'))
    && /merged_res/.test(read('scripts/ship-native-app.cjs')));
  /* 2026-11-23（真实事故）：给快照建的 `mobile/node_modules` 联接**留着没摘**，快照被递归删除时
     把主仓那份依赖一起带走了（主仓 node_modules 被清空，只能 `npm ci` 重装）。
     判据：联接必须只在 cap sync 期间存在——代码里必须同时有"临时联接"与 finally 里的 `rmdirSync` 摘除。 */
  (function () {
    const bma = read('scripts/build-mobile-app.cjs');
    pass('E9 依赖联接是临时的（用完 rmdirSync 摘除，绝不留指回主仓的链接）',
      /临时联接/.test(bma) && /rmdirSync\(local\)/.test(bma) && /finally/.test(bma)
      && /candidateRoots/.test(bma));
    /* 2026-11-23 事故二：主仓依赖被清空过一次 ⇒ 机器必须自己装回来，不许让发版在 10 分钟后才红。 */
    pass('E10 依赖被清空可自修（主仓跑 npm ci 后重解析 CLI）',
      /ensureDepsInstalled/.test(bma) && /npm', \['ci'/.test(bma) && /package-lock\.json/.test(bma));
    /* 2026-11-23 真因（第三次才查对）：三变体并发打 ⇒ AAPT2 worker 成片报"完好 PNG 无法编译"。
       修法＝一次只打一个变体。判据：ship-native-app 里必须是**按变体循环**，不许再一次塞三个。 */
    const sna = read('scripts/ship-native-app.cjs');
    pass('E11 三变体顺序打（并发是 AAPT2 假红的真因）',
      /for \(let vi = 0; vi < buildVariants\.length/.test(sna)
      && !/buildVariants\.concat\(extra/.test(sna));
    /* 2026-11-23 夜（主人问「这个情况就没有机器来管吗」）：
       "自己写的账被自己当成别人的面"已经挡了 preflight 两次，原因是**逐个列文件名**。
       现在按目录判：`regression/manifests/**`、`regression/domains/**` 是账区（只由工具写）。
       判据：① 规则必须是目录级的（不许再退回到逐个文件名）；② 账区里不许出现人手写的源码（.cjs 只许是数据模块）。 */
    const rcm = read('scripts/tenonrail-release-commit.cjs');
    /* 2026-11-23 第四次定位（矩阵实测）：AAPT2 报"完好 PNG 无法编译"的真因是**主仓 `.gradle` 那份缓存烂了**——
       同快照、同任务、同参数下：主仓 home 必红，默认 home BUILD SUCCESSFUL。所以默认不许再钉 GRADLE_USER_HOME。 */
    (function () {
      const sna2 = read('scripts/ship-native-app.cjs');
      pass('E13 默认不钉 Gradle home（主仓 .gradle 那份缓存会烂，实测必红）',
        /const gradleHome = String\(process\.env\.TENONRAIL_GRADLE_HOME/.test(sna2)
        && /if \(gradleHome\) base\.GRADLE_USER_HOME/.test(sna2));
    })();

    pass('E12 账区按目录判（regression/manifests|domains 全算链上产物）',
      /regression\\\/\(manifests\|domains\)/.test(rcm) || /regression\/(manifests\|domains)/.test(rcm));
    (function () {
      const dirs = ['regression/manifests', 'regression/domains'];
      const bad = [];
      dirs.forEach(function (d) {
        let files = [];
        try { files = fs.readdirSync(path.join(ROOT, d)); } catch (e) { files = []; }
        files.filter(function (f) { return /\.cjs$/.test(f); }).forEach(function (f) {
          let src = '';
          try { src = fs.readFileSync(path.join(ROOT, d, f), 'utf8'); } catch (e) { return; }
          /* 数据模块：只导出常量/数组，不含 process.exit / spawnSync / main() 这类可执行逻辑 */
          if (/process\.exit|spawnSync|function main\s*\(/.test(src)) bad.push(d + '/' + f);
        });
      });
      pass('E12b 账区里的 .cjs 都是数据模块（不是会写盘/退出的脚本）', bad.length === 0, bad.join(', '));
    })();
  })();

  pass('E7 盘上套件零探路红（G8／writing-machine 那两处已收口，别再回流）',
    envGate.scanDir().length === 0);

  /* ── 2026-11-20 正路状态机 P0/P1：状态账 ＋ 断点续跑 ＋ 每步下一步 ──
   * 病：只有闸没有路。中断一次整链重来（preflight 15 分钟 + qa_local 15 分钟再付一遍），
   *     `--status` 读的是日志尾巴而不是「我在第几步」。这里钉住四件事：
   *     账按 order 记全、resume 从第一个非 ok 步起、head 漂移必须显式放行、红后给下一步。 */
  const stLib = require('../../scripts/lib/tenonrail-deploy-state.cjs');
  const osState = require('os');
  const fx = path.join(osState.tmpdir(), 'tenonrail-deploy-state-suite-' + process.pid + '.json');
  const order = ['preflight', 'ship_ready', 'qa_local', 'verify'];
  stLib.begin({ file: fx, preset: 'ota_fast', order: order, head: 'h1' });
  stLib.stepEnd('preflight', { status: 'ok', ms: 10 }, { file: fx });
  stLib.stepEnd('ship_ready', { status: 'ok', ms: 20 }, { file: fx });
  stLib.stepStart('qa_local', { file: fx });
  stLib.stepEnd('qa_local', { status: 'error', ms: 30, error: 'counterproof-all 红' }, { file: fx });
  stLib.finish({ ok: false }, { file: fx });
  const stFx = stLib.readState({ file: fx });

  pass('F1 状态账按 preset 顺序记全步，ok/error/pending 各自落位',
    !!stFx && stFx.steps.length === 4 && stFx.steps[0].id === 'preflight'
    && stFx.steps[0].status === 'ok' && stFx.steps[2].status === 'error'
    && stFx.steps[3].status === 'pending');
  pass('F2 账是完整可解析 JSON（原子写后不留半截）',
    !!stFx && stFx.state === 'failed' && stFx.steps[2].error.indexOf('counterproof') >= 0);

  const planOk = stLib.resumePlan({ file: fx, head: stFx.head });
  pass('F3 resume 从第一个非 ok 步起，跳过已 ok 的 2 步（走过的不再走）',
    planOk.ok === true && planOk.remaining[0] === 'qa_local' && planOk.remaining.length === 2
    && planOk.order.length === 4);

  const drift = stLib.resumePlan({ file: fx, head: 'h2-not-same' });
  pass('F4 head 漂移拒绝静默续跑，且点名账内 SHA 与当前 SHA',
    drift.ok === false && drift.why === 'head-drift' && drift.from === stFx.head && drift.to === 'h2-not-same');

  const allow = stLib.resumePlan({ file: fx, head: 'h2-not-same', allowHeadChange: true });
  pass('F5 显式 --allow-head-change 才放行（修过东西的正常路径）',
    allow.ok === true && allow.drift === true && allow.remaining[0] === 'qa_local');

  pass('F6 独立质检收齐后转进化机，发版机收到本轮复验入库凭据才续轮',
    /下一步（定位）/.test(orchSrc) && /收齐红因后交进化机/.test(orchSrc)
    && /if \(handoff\.ready && !repeated\)/.test(read('scripts/tenonrail-release-auto.cjs'))
    && /retryProof=handoff\.retry/.test(read('scripts/tenonrail-release-auto.cjs')));

  pass('F7 status 读账不读日志尾（源码锁：summarize 在 printStatus 内）',
    /function printStatus\(\)[\s\S]{0,600}deployState\.summarize\(\)/.test(orchSrc));
  /* F8（2026-11-20k）：正路的完整性不只在机器内部，也在「调用方怎么跟机器交互」。
     只要 --status 还能在跑着时吐出步骤清单和日志尾，调用方就一定回来盯（一晚三次，都是我自己）。
     所以跑着时只给一行，另开 --alive 只回答「挂没挂」。
     两条件缺一不可：只锁「一行」但不给 --alive，人就会去 ps／翻日志，等于换个地方等。 */
  pass('F8 跑着时 status 只给一行，另开 --alive 判存活（中间态不可轮询）',
    /if \(probe\.running\) \{[\s\S]{0,500}return 0;/.test(orchSrc)
    && /--alive/.test(orchSrc)
    && /alive=' \+ \(a && a\.alive \? 1 : 0\)/.test(orchSrc));

  {
    // 30732 九步均已结束，终态晚 48 秒落盘。检查运行账投影，不把归档虚构成执行步骤。
    const { statusProbe } = require('../../scripts/deploy-orchestrator.cjs');
    const otaSteps = ['preflight','ship_ready','qa_local','assert_oss_apk','publish_ota','deploy_pack','upload_fast','verify','prune_ota'];
    function queryPhase(statuses, state='running') {
      stLib.writeState({...stFx, state, pid:process.pid, shipReadHead:'123456789abcd',
        steps:otaSteps.map((id,i)=>({id,status:statuses[i] || 'pending'}))}, {file:fx});
      return {view:statusProbe({file:fx}), actual:stLib.activeRun({file:fx}).step?.id};
    }
    const initial=queryPhase([]), between=queryPhase(['ok']), during=queryPhase(['ok','ok','running']);
    const allDone=otaSteps.map(()=>'ok'), sealing=queryPhase(allDone);
    const stopped=queryPhase(['ok','error','ok',...Array(6).fill('skipped')]);
    const deferred=queryPhase([...allDone.slice(0,-1),'deferred']);
    pass('F8 九步结束、红后跳过或清理延后均只显示本轮归档，未虚构新步骤',
      [sealing,stopped,deferred].every(x=>x.view.running && !x.actual && x.view.line.includes('收尾归档中')
        && x.view.line.includes(stFx.runId) && x.view.line.includes('123456789abc') && !/[\r\n]|启动中/.test(x.view.line)));
    pass('F8 启动、切换、实际运行及终态能区分', initial.view.line.includes('启动中')
      && between.view.line.includes('步骤切换中') && during.actual==='qa_local'
      && during.view.line.includes('qa_local') && !queryPhase(allDone,'ok').view.running);
  }
  try { stLib.clear({ file: fx }); } catch (eFx) { /* 临时件清不掉不挡套件 */ }

  /* ── 2026-11-20 自查：并发／续跑校验／中断提示／探针重试 ──────────
   * 这些是「正路」的护栏：没有它们，resume 可以双开、可以静默少跑步骤。 */
  const envCapSrc = read('scripts/lib/tenonrail-env-capability.cjs');
  const claimRoot = fs.mkdtempSync(path.join(osState.tmpdir(), 'tenonrail-ship-claim-'));
  const role = 'fixture-pipeline-' + process.pid + '-' + path.basename(claimRoot);
  const release = await stLib.claimRelease(claimRoot, role);
  let blocked = false;
  try {
    const unexpected = await stLib.claimRelease(claimRoot, role);
    await unexpected();
  } catch (e) { blocked = e.code === 'EADDRINUSE'; }
  finally { await release(); }
  const reclaimed = await stLib.claimRelease(claimRoot, role);
  await reclaimed();
  fs.rmdirSync(claimRoot);
  pass('F8 本机同仓发版单飞，持有时拒第二次，释放后可再认领', blocked
    && /await deployState\.claimRelease\(repoRoot, 'pipeline'\)/.test(orchSrc));
  const recoveryDir = fs.mkdtempSync(path.join(osState.tmpdir(), 'tenonrail-ship-recovery-'));
  const proof = { file: path.join(recoveryDir, 'state.json'), receiptFile: path.join(recoveryDir, 'runs.jsonl'),
    baseFile: path.join(recoveryDir, 'base.txt') };
  const recoveryHead = 'a'.repeat(40);
  try {
    const start = stLib.begin({ ...proof, head: recoveryHead, consoleRunId: 'fixture', order: ['upload_fast', 'verify'] });
    const owned = { ...proof, runId: start.runId, strict: true };
    stLib.stepStart('upload_fast', owned);
    const identity = { revision: '42', sha256: 'b'.repeat(64) };
    const observed = { success: true, phase: 'active', revision: '42', package_sha256: identity.sha256 };
    stLib.recordUploadIdentity(identity, owned);
    const originalIntent=stLib.readState(proof).effects.upload_fast;
    let duplicates=0;
    for(const run of [()=>stLib.recordUploadIdentity(identity,owned),()=>stLib.stepStart('upload_fast',owned)]) {
      try {run();} catch (_) {duplicates++;}
    }
    pass('F8b 同轮再次授权和重开步骤均不能覆盖已有传输意图',
      duplicates===2 && originalIntent.instance?.action==='upload_fast' &&
      require('node:util').isDeepStrictEqual(stLib.readState(proof).effects.upload_fast,originalIntent));
    let rejectedReplacement = false;
    try { stLib.recordUploadIdentity({ ...identity, sha256: 'a'.repeat(64) }, owned); }
    catch (_) { rejectedReplacement = true; }
    pass('F8b 活进程及换包均不得改变预写发布身份',
      rejectedReplacement && !stLib.acceptInspectedUpload(observed, owned).ok);
    stLib.patch({ shipReadHead: recoveryHead, pid: 2147483646 }, owned);
    const seen = stLib.markInterruptedIfStale(proof);
    const saved = stLib.readState(proof);
    pass('F8b 查询中断保留检查点，外部已开始仍待核',
      seen.changed && saved.state === 'running' && stLib.reconciliationNeed(saved).includes('upload_fast'));
    const view = stLib.reconcileTerminal(proof);
    fs.writeFileSync(proof.baseFile, recoveryHead + '\n');
    const receipt = { runId: start.runId, consoleRunId: 'fixture', ok: true,
      steps: [{ id: 'upload_fast', status: 'ok' }, { id: 'verify', status: 'ok' }], shipIdentity: { snapshotHead: recoveryHead,
        otaRevision: '42', nativeRevision: '42', onlineRevision: '42' } };
    fs.writeFileSync(proof.receiptFile, JSON.stringify({ ...receipt, runId: 'other' }) + '\n');
    const wrong = stLib.reconcileTerminal(proof);
    fs.writeFileSync(proof.receiptFile, JSON.stringify(receipt) + '\n{');
    const noStepProof = stLib.reconcileTerminal(proof);
    stLib.stepEnd('upload_fast', { status: 'error' }, owned);
    const mismatch = stLib.acceptInspectedUpload({ ...observed, package_sha256: 'c'.repeat(64) }, owned);
    const wrongPhase = stLib.acceptInspectedUpload({ ...observed, phase: 'superseded' }, owned);
    const upload = stLib.acceptInspectedUpload(observed, owned);
    pass('F8b 远端同包确认只恢复解包一步，错摘要和过期回执拒绝',
      !mismatch.ok && !wrongPhase.ok && upload.ok && upload.pending.includes('verify')
        && stLib.readState(proof).state === 'running');
    const replay={...owned,readExisting:true,expectedRequest:identity};
    const originalAck=stLib.readState(proof).effects.upload_fast;
    const known=stLib.stepStart('upload_fast',replay);
    let invalid=0;
    for(const fn of [()=>stLib.stepStart('upload_fast',{...replay,expectedRequest:{...identity,revision:'43'}}),
      ()=>stLib.stepEnd('upload_fast',{status:'error'},owned)]) {
      try {fn();} catch (_) {invalid++;}
    }
    pass('F8b 同轮同包读原回执，同号换包和覆盖已确认回执都不行',
      known?.reused && known.receipt.packageSha256===identity.sha256 && invalid===2 &&
      require('node:util').isDeepStrictEqual(stLib.readState(proof).effects.upload_fast,originalAck));
    stLib.stepStart('verify', owned);
    stLib.stepEnd('verify', { status: 'ok', receipt: { revision: '42', checked: true } }, owned);
    const recovered = stLib.reconcileTerminal(proof);
    pass('F8c 无凭据或错轮均待核，同轮完整回执可幂等收尾',
      !view.ok && !wrong.ok && !noStepProof.ok && recovered.recovered === true && stLib.reconcileTerminal(proof).recovered === undefined);
  } finally { fs.rmSync(recoveryDir, { recursive: true, force: true }); }
  pass('F9 续跑前校验步骤集：账里的步骤在当前代码里不存在 ⇒ 拒（防静默少跑）',
    /账里的步骤在当前代码里不存在/.test(orchSrc) && /known\.indexOf\(id\) < 0/.test(orchSrc));
  pass('F10 续跑前校验 preset 顺序：不一致 ⇒ 拒并列出两边序列（preset 改过就 restart）',
    /账里的步骤序列与当前预设不一致/.test(orchSrc) && /expectOrder\.join/.test(orchSrc));
  pass('F11 账说在跑但 pid 已不在 ⇒ status 明说「中断」并给 resume 命令',
    /账说在跑，但 pid=/.test(orchSrc) && orchSrc.indexOf('这是**中断**') > 0);
  pass('F12 环境探针超时重试一次（一次 2 秒判死会误伤负载高的正常机）',
    /const tries = Number\(o\.tries \|\| 2\)/.test(envCapSrc) && /function probeOnce\(/.test(envCapSrc));

  const fx2 = path.join(require('os').tmpdir(), 'tenonrail-active-run-' + process.pid + '.json');
  stLib.writeState({ runId: 't1', preset: 'ota_fast', state: 'running', pid: 999999,
    steps: [{ id: 'qa_local', status: 'running' }] }, { file: fx2 });
  const deadRun = stLib.activeRun({ file: fx2 });
  stLib.writeState({ runId: 't2', preset: 'ota_fast', state: 'running', pid: process.pid,
    steps: [{ id: 'qa_local', status: 'running' }] }, { file: fx2 });
  const liveRun = stLib.activeRun({ file: fx2 });
  pass('F13 activeRun 用 kill(pid,0) 判活：死 pid 不算在跑、活 pid 算',
    deadRun.running === true && deadRun.alive === false
    && liveRun.running === true && liveRun.alive === true && liveRun.step.id === 'qa_local');
  stLib.writeState({ runId: 't3', preset: 'ota_fast', state: 'ok', pid: 0, steps: [] }, { file: fx2 });
  pass('F14 已完成（state=ok）不算在跑', stLib.activeRun({ file: fx2 }).running === false);
  try { stLib.clear({ file: fx2 }); } catch (eF2) { /* 清不掉不挡 */ }

  pass('F15 失败账自解释：门级红带 causes（不再只有 exited with code 1）',
    /causes: f\.causeSummary \|\| \[\]/.test(orchSrc)
    && /causes: \(f\.causes \|\| \[\]\)/.test(orchSrc));

  /* ── 2026-11-20 第二批：账与报告自动同步、聚合门展开 ─────────────── */
  const orchLib = require('../../scripts/deploy-orchestrator.cjs');
  const expanded = orchLib.expandSuiteFails([
    '[regression] suite FAIL: local/a.cjs',
    '[regression] suite FAIL: local/a.cjs',
    '[regression] suite OK: local/b.cjs',
  ]);
  pass('F16 聚合门展开成具体套件（去重、只认 FAIL 行）',
    expanded.length === 1 && expanded[0] === 'local/a.cjs');

  const syncSrc = read('scripts/tenonrail-clean-roster-sync.cjs');
  /* 2026-11-23：B2（9c04b7fa0）把差集同步收成一份实现——roster-sync 不再自己算差集，改成委托
     clean。本断言当时没跟着改，还在找旧实现里的两个字面（`missing.length`、`不许用 patch 洗绿`），
     于是从那一笔起就是假红：它测的东西已经不存在了。
     断言改为钉「现在的架构」而不是「已撤的实现」：报告记 ranList、同步只有一份实现（委托）、
     上次红必须进重跑集（不许洗绿）。 */
  pass('F17 clean 报告记 ranList ＋ 差集同步只有一份实现（委托 clean）＋ 上次红必进重跑集',
    /ranList/.test(read('scripts/tenonrail-ci-clean-smoke.cjs'))
    && syncSrc.indexOf('tenonrail-ci-clean-smoke.cjs') > 0
    && syncSrc.indexOf('spawnSync') > 0
    && /scope\.planExecution/.test(read('scripts/tenonrail-ci-clean-smoke.cjs'))
    && /failed\.has\(key\(name\)\)/.test(read('scripts/lib/tenonrail-machine-scope.cjs')));
  const smSrc = read('scripts/tenonrail-ship-machine.cjs');
  pass('F17b 状态入口按原派发核对发版断点',
    smSrc.indexOf('tenonrail-release-resume-hint.cjs') > 0
    && require('../../scripts/lib/tenonrail-release-resume-hint.cjs').selfCheck().ok);
  pass('F18 挡灯点名差集并指向 --repair；无基线时才要 --once',
    smSrc.indexOf('未跑：') > 0 && smSrc.indexOf('报告无名单基线') > 0
    && smSrc.indexOf('clean total ') > 0);

  /* ── 2026-11-20 并发护栏：临窗改造 ＋ 我跑全量 ⇒ 套件读半截 ⇒ 假红 ── */
  const wgSrc = read('scripts/lib/tenonrail-worktree-guard.cjs');
  pass('F19 主树在改也起跑：全量读独立 worktree，不等人停手',
    smSrc.indexOf('全量读独立 worktree') > 0 && smSrc.indexOf('assertQuiet(ROOT') > 0);
  pass('F20 主树改动不把本轮判失败（worktree 隔离）',
    smSrc.indexOf('touchedSince(ROOT, null, t0)') > 0
    && smSrc.indexOf('本轮结果仍按 worktree 算') > 0
    && smSrc.indexOf('ship-concurrent.json') > 0);
  pass('F21 挡灯读并发标记（30 分钟窗口）⇒ 闸面亮',
    smSrc.indexOf('并发污染：') > 0 && smSrc.indexOf('30 * 60 * 1000') > 0);

  const wg = require('../../scripts/lib/tenonrail-worktree-guard.cjs');
  pass('F22 本机产物不算外部写入（否则自己把自己判死）',
    wg.isOwn('regression/manifests/ci-clean-smoke.json') === true
    && wg.isOwn('docs/plan-exec/发布记录/deploy-x.log') === true
    && wg.isOwn('scripts/tenonrail-draft-machine.cjs') === false);

  const tmpWg = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-wg-'));
  fs.mkdirSync(path.join(tmpWg, 'local'), { recursive: true });
  fs.writeFileSync(path.join(tmpWg, 'local', 'a.cjs'), 'x');
  const hitWg = wg.touchedSince(tmpWg, ['local'], Date.now() - 5000);
  pass('F23 事后检测抓得住「跑之后被改」的文件（功能腿，非纸面）',
    hitWg.length === 1 && hitWg[0].path === 'local/a.cjs');
  try { fs.rmSync(tmpWg, { recursive: true, force: true }); } catch (eWg) { /* 清不掉不挡 */ }
  pass('F24 护栏库有白名单与事后扫描两个出口', wgSrc.indexOf('OWN_PREFIX') > 0 && wgSrc.indexOf('function touchedSince') > 0);

  /* ── 2026-11-20 第三批：发版链的并发事后标记 ＋ 状态账 tmp 清理 ── */
  /* 2026-11-26：从"钉实现字面"改成"钉行为/结构"。
     原断言钉 `touchedSince(repoRoot, null, runT0)` 整串，实现按第一方针改成快照口径
     （换树/换目录/换基准）就假红——验的是历史源码快照，不是当前行为。
     功能腿由 F23 真跑 touchedSince 覆盖；这里只验发版链**接了**这套检测：
       ①起跑时刻有记录（runT0 定义存在）②并发检测被调用（touchedSince 在 orchSrc 出现）
       ③调用真传了目录与基准（不是裸调）——不钉具体变量名/实参字面。 */
  pass('F25 发版链记起跑时刻并做事后并发检测（行为/结构锚，不钉实现字面）',
    /runT0\s*=/.test(orchSrc)
    && /\.touchedSince\s*\(/.test(orchSrc)
    && /touchedSince\([\s\S]{0,160},/.test(orchSrc)
    && typeof wg.touchedSince === 'function'
    && hitWg.length === 1);
  pass('F26 并发污染只落标记、不判发版失败（成败不该由别人改文件决定）',
    orchSrc.indexOf('result.concurrent = touched') > 0
    && /并发污染：跑的过程中[\s\S]{0,900}result\.ok = false/.test(orchSrc) === false);

  const stTmpLib = require('../../scripts/lib/tenonrail-deploy-state.cjs');
  const fxT = path.join(require('os').tmpdir(), 'tenonrail-state-tmp-' + process.pid + '.json');
  const oldTmp = fxT + '.99999.tmp';
  fs.writeFileSync(oldTmp, 'x');
  const past = new Date(Date.now() - 2 * 3600 * 1000);
  try { fs.utimesSync(oldTmp, past, past); } catch (eUt) { /* 改不了 mtime 就跳过这条 */ }
  stTmpLib.writeState({ runId: 'tmp-t', state: 'ok', steps: [] }, { file: fxT });
  pass('F27 状态账写时清掉 1 小时前的 .tmp 残留（崩溃留下的垃圾不再越积越多）',
    !fs.existsSync(oldTmp));
  try { fs.unlinkSync(fxT); } catch (eC1) { /* 清不掉不挡 */ }

  /* ── 2026-11-20 第四批：收尾自动提交不替别窗背书 ── */
  const rcSrc = read('scripts/tenonrail-release-commit.cjs');
  pass('F28 收尾提交只收「本轮起跑后写过」的 scripts/regression 件（别窗在途件不替它提交）',
    rcSrc.indexOf('other-window-edit') > 0
    && rcSrc.indexOf('olderThan(p, sinceMs)') > 0
    && rcSrc.indexOf("argVal(argv, 'since')") > 0);
  /* 2026-12-02 按 F25 先例改行为锚：实现已从「把 runT0 当 --since 传收尾」改成
     「基准取本轮快照记录 shipReadAt，fallback 才用 runT0」——旧字面已不存在，钉字面必假红。
     这里只验结构：基准取本轮快照时刻 + 有 fallback + 落盘可回读，不钉具体变量名/写法。 */
  pass('F29 发版并发基准取本轮快照记录而非链首起跑时刻（行为/结构锚，不钉实现字面）',
    /shipReadAt/.test(orchSrc)
    && /sinceMs\s*=/.test(orchSrc)
    && /runT0/.test(orchSrc)
    && /since:\s*new Date\(sinceMs\)/.test(orchSrc));

  /* ── P1.1 分诊接进链：每条红带绿/灰/红结论（只写结论、不动手）── */
  const orchFn = require('../../scripts/deploy-orchestrator.cjs');
  const zGreen = orchFn.enrichReds([{ gate: 'gate', message: 'clean total 523 与 incloud 525 不符' }])[0];
  const zGray = orchFn.enrichReds([{ gate: 'suite:local/x', message: '套件红' }])[0];
  const zRed = orchFn.enrichReds([{ gate: 'locks/vip-pay-debt', message: '断言红：paid notify sends owner dm' }])[0];
  pass('F30 分诊三分：账不同步=绿可自动／套件红=灰转人／行为断言=红转人',
    zGreen.zone === 'green' && zGreen.canAuto === true
    && zGray.zone === 'gray' && zGray.canAuto === false
    && zRed.zone === 'red' && zRed.canAuto === false);
  pass('F31 红账 schema=2，每条红带 zone/canAuto/why/fingerprint',
    orchSrc.indexOf('schema: 2') > 0
    && orchSrc.indexOf('zone: d && d.triage') > 0
    && orchSrc.indexOf('canAuto: d ? !!d.canAuto') > 0
    && orchSrc.indexOf('fingerprint: d ? String(d.fingerprint') > 0);
  pass('F32 分诊纯函数不读盘不写盘（enrichReds 单独可测）',
    orchSrc.indexOf('function enrichReds(reds)') > 0 && orchSrc.indexOf('enrichReds(reds),') > 0);
  const triageStatus=orchFn.failureStatusLines({state:'failed',runId:'triage-1',
    reds:[zGreen,zGray,zRed].map(r=>({...r,step:'qa_local'}))}).join('\n');
  pass('F33 原轮显示分诊与可自动范围，灰红不误称已修或已交接',
    triageStatus.includes('[green/可自动]') && triageStatus.includes('[gray/待判定]')
    && triageStatus.includes('[red/待判定]') && !/已自动修复|已喊会话/.test(triageStatus));

  /* ── P1.2 自愈：只修两类，其余转人 ── */
  const shSrc = read('scripts/tenonrail-self-heal.cjs');
  const sh = require('../../scripts/tenonrail-self-heal.cjs');
  /* 用例必须用**真实红因文本**：kind 是红因库词汇，光写 kind='roster-drift' 的夹具会
     喂给错误实现也照样绿（2026-11-20 实测到这一点才改的匹配口径）。 */
  const pSh = sh.plan({ reds: [
    { zone: 'green', gate: '(step)', causes: [{ kind: 'gate-fail', text: 'clean total 523 与 incloud 525 不符' }] },
    { zone: 'green', gate: 'qa_local', causes: [{ kind: 'error-line', text: 'MODULE_NOT_FOUND: Cannot find module y' }] },
    { zone: 'green', gate: 'rollback-shadow', causes: [{ kind: 'assert-fail', text: '缺 manifest.json' }] },
    { zone: 'red', gate: 'r' },
  ] });
  pass('F34 自愈只收「修法唯一且不碰产品」的两类（roster-drift／half-archive）',
    pSh.heal.length === 2 && pSh.heal[0].kind === 'roster-drift' && pSh.heal[1].kind === 'half-archive');
  pass('F35 同为绿区的「工具崩溃」转人（机器事的外壳、代码 bug 的里子，不许自动改）',
    pSh.manual.some(function (m) { return String(m.why).indexOf('工具自身崩溃') >= 0; }));
  pass('F36 自愈默认干跑、--apply 才真执行，且一轮上限 2',
    shSrc.indexOf("argv.indexOf('--apply')") > 0 && shSrc.indexOf('limit: 2') > 0
    && shSrc.indexOf('[干跑]') > 0);

  /* ── P1.3-a：自愈对真实红账必须匹配得上 ─────────────────────────
   * 原先按 `causes[0].kind` 匹配动作表，而 kind 是红因库的词汇（gate-fail/assert-fail），
   * 与动作名（roster-drift/half-archive）不是一套 ⇒ 真实红账 0 条可修、全部转人（等于白做）。
   * 现在按红因文本（gate/message/causeSummary/causes[].text）匹配。 */
  const shLib = require('../../scripts/tenonrail-self-heal.cjs');
  const realShaped = { reds: [
    { zone: 'green', gate: '(step)', causes: [{ kind: 'gate-fail', text: 'clean total 523 与 incloud 525 不符' }],
      causeSummary: ['clean total 523 与 incloud 525 不符'], why: '绿区' },
    { zone: 'green', gate: 'rollback-shadow', causes: [{ kind: 'assert-fail', text: '缺 manifest.json' }],
      causeSummary: ['缺 manifest.json'], why: '绿区' },
    { zone: 'green', gate: 'qa_local', causes: [{ kind: 'error-line', text: 'MODULE_NOT_FOUND: Cannot find module x' }],
      causeSummary: ['MODULE_NOT_FOUND'], why: '绿区' },
    { zone: 'red', gate: 'locks/vip-pay', why: '红区转人' },
  ] };
  const rp = shLib.plan(realShaped);
  pass('F37 自愈按红因文本匹配：真实红账（kind=gate-fail/assert-fail）也能修 2 条', rp.heal.length === 2
    && rp.heal[0].kind === 'roster-drift' && rp.heal[1].kind === 'half-archive');
  pass('F38 绿区的「工具崩溃」与红区都转人，且各自说清为什么', rp.manual.length === 2
    && /工具自身崩溃/.test(rp.manual[0].why) && /非绿区/.test(rp.manual[1].why));
  const dispatchId='console-1234567890000-aabbccddee00';
  const failedRound={state:'failed',runId:'round-A',consoleRunId:dispatchId,
    reds:[{step:'qa_local',gate:'suite:tenonrail-package',causes:['缺少接管依赖']},
      {step:'publish_ota',gate:'(step)',message:'远端未核对'}]};
  const failedText=orchFn.failureStatusLines(failedRound).join('\n');
  const unbound=orchFn.failureStatusLines({...failedRound,consoleRunId:''}).join('\n');
  pass('F39 --status 只展示原轮原因、点名检查及原派发回读，禁止处方、重发与串用旧轮',
    failedText.includes('round-A') && failedText.includes('缺少接管依赖') && failedText.includes('--only=tenonrail-package')
    && failedText.includes('远端未核对') && failedText.includes('不得重发')
    && failedText.includes('node scripts/tenonrail-console.cjs --status '+dispatchId)
    && unbound.includes('缺原派发绑定') && !unbound.includes('--status')
    && !/--apply|--exec|<红套件>|修复后经|publish-mobile-native-ota/.test(failedText)
    && orchFn.failureStatusLines({...failedRound,state:'ok'}).length===0
    && orchFn.failureStatusLines({...failedRound,state:'running'}).length===0
    && /failureStatusLines\(state\)\.forEach/.test(orchSrc)
    && !/tenonrail-self-heal\.cjs --apply|回人写拦得|<红套件>/.test(orchSrc));
  pass('F40 自愈的文本匹配表两动作都在（账不同步／半截归档）',
    !!(shLib.ACTIONS['roster-drift'] && shLib.ACTIONS['roster-drift'].re)
    && !!(shLib.ACTIONS['half-archive'] && shLib.ACTIONS['half-archive'].re));

  pass('F41 过期红账默认拒：head 不符＝上一轮的账，按它修等于修空气（并点名两个 SHA）',
    shLib.staleGuard({ stale: true, head: 'aaa111' }, false).ok === false
    && /上一轮的账/.test(shLib.staleGuard({ stale: true, head: 'aaa111' }, false).why)
    && /aaa111/.test(shLib.staleGuard({ stale: true, head: 'aaa111' }, false).why));
  pass('F42 --allow-stale 才放行，且明说自担',
    shLib.staleGuard({ stale: true, head: 'aaa111' }, true).ok === true
    && /自担/.test(shLib.staleGuard({ stale: true, head: 'aaa111' }, true).why));
  pass('F43 新鲜账直接过（不误伤）', shLib.staleGuard({ stale: false }, false).ok === true);
  pass('F44 staleGuard 排在 run_ok 之前（过期账的 run_ok 也不可信）',
    shSrc.indexOf('staleGuard(meta') > 0
    && shSrc.indexOf('staleGuard(meta') < shSrc.indexOf('上一轮整链全绿'));

  /* 2026-11-24 主人令：heal-loop 下线（红了就是停→修→防红→再跑；自动 resume 无意义）。
     反向锁：文件不许回来、编排器不许再出现自动 resume 的循环，红即停要落停—修账后退出。 */
  pass('F45 heal-loop 已下线：两份文件都不在盘、编排器不再自动 resume',
    !fs.existsSync(path.join(repoRoot(), 'scripts/lib/tenonrail-deploy-heal-loop.cjs'))
    && !fs.existsSync(path.join(repoRoot(), 'scripts/tenonrail-deploy-heal-loop.cjs'))
    && orchSrc.indexOf('healLoop') < 0
    && orchSrc.indexOf('heal-loop 已下线') > 0);
  pass('F45b 本轮失败只捕获一次，修复交中控协调',
    (orchSrc.match(/^\s*if \(!result\.ok\) catchEvolutionReds\(ctx, result\);/gm) || []).length === 1);
  pass('F47 不可自动红交监督方（守卫件仍在盘）',
    fs.existsSync(path.join(repoRoot(), 'scripts/lib/tenonrail-ship-supervisor-repair.cjs')));
  const arch = require('../../scripts/lib/tenonrail-arch-stop-repair.cjs');
  const archSrc = read('scripts/lib/tenonrail-arch-stop-repair.cjs');
  pass('F48 停—修—再起：灰区停链不判主人停点',
    arch.fromDeployStop({ reds: [{ causeSummary: ['suite FAIL'] }] }).ownerStop === false);
  pass('F49 停—修—再起：转正式版=主人停点', arch.fromDeployStop({ reason: '转正式版' }).ownerStop === true);
  pass('F50 停—修—再起自证', arch.selfCheck().ok === true);
  pass('F51 收工账路由 suite=supervisor', (function () {
    const wr = require('../../scripts/lib/tenonrail-work-report.cjs');
    const r = wr.routeSignal({ kind: 'ship-suite-red', text: 'local/foo suite FAIL' });
    return r.owner === 'supervisor' && r.zone === 'gray';
  })());
  pass('F52 进化机灰区口径=监督续修',
    read('scripts/tenonrail-evolution-machine.cjs').indexOf('灰区监督续修') > 0
    && read('scripts/tenonrail-evolution-machine.cjs').indexOf('停-修-再起') > 0);
  pass('F53 建岛器入口与落刀后钩',
    fs.existsSync(path.join(repoRoot(), 'scripts/tenonrail-island-build.cjs'))
    && read('scripts/tenonrail-plan-cut.cjs').indexOf('tenonrail-post-cut-islands') > 0
    && read('scripts/lib/tenonrail-post-cut-islands.cjs').indexOf('rebuild') >= 0);
  pass('F54 收口门面',
    fs.existsSync(path.join(repoRoot(), 'scripts/tenonrail-seal-commit.cjs'))
    && read('scripts/tenonrail-deploy-preflight.cjs').indexOf('tenonrail-seal-commit.cjs') > 0
    && read('scripts/tenonrail-release-commit.cjs').indexOf('tenonrail-commit.cjs') > 0);
  pass('F54b release-commit 禁止裸 git commit',
    (function () {
      const src = read('scripts/tenonrail-release-commit.cjs').replace(/\/\*[\s\S]*?\*\//g, '');
      return !/\bgit\s+commit\b/.test(src);
    })());
  pass('F55 快照窗 head 闸',
    fs.existsSync(path.join(repoRoot(), 'scripts/lib/tenonrail-ship-snapshot.cjs'))
    && read('scripts/tenonrail-deploy-preflight.cjs').indexOf('healSnapshotWindow') > 0);
  pass('F56 零件总册 match',
    fs.existsSync(path.join(repoRoot(), 'scripts/tenonrail-part-catalog.cjs'))
  && read('scripts/lib/tenonrail-part-catalog.cjs').indexOf('island-build') > 0);
  pass('F57 发版零件必须已入库才建快照',
    read('scripts/lib/tenonrail-ship-read-snapshot.cjs').indexOf('tenonrail-ship-required-tracked') > 0
    && read('scripts/tenonrail-deploy-preflight.cjs').indexOf('healRequiredTracked') > 0
    && read('scripts/deploy-orchestrator.cjs').indexOf('发版零件未入库') > 0
    && fs.existsSync(path.join(repoRoot(), 'scripts/lib/tenonrail-ship-required-tracked.cjs')));
  pass('F58 挂钩实测隔离父进程 git 环境',
    read('regression/local/single-writer.cjs').indexOf('nestedGitEnv') > 0
    && read('regression/local/single-writer.cjs').indexOf("delete env[k]") >= 0);

  const bad = lines.filter(function (ln) { return ln.indexOf('[FAIL]') === 0; });
  if (!bad.length) lines.push('[OK] ship-machine');
  return { ok: ok && bad.length === 0, lines: lines };
}

module.exports = { name: 'local/ship-machine', run: run };
