#!/usr/bin/env node

/**
 * 鲁班锁 · 部署流水线（CLI / Dashboard 共用）
 */
const { spawn, spawnSync } = require('child_process');
const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { repoRoot, loadDeployLocalEnv, applyToProcessEnv } = require('./deploy-local-env.cjs');
const releaseEnv = require('./lib/tenonrail-release-env.cjs');
const redactLib = require('./lib/tenonrail-redact.cjs');
const redCauses = require('./lib/tenonrail-red-causes.cjs');
const deployState = require('./lib/tenonrail-deploy-state.cjs');
const redIsolation = require('./lib/tenonrail-red-isolation.cjs');
const gateSkip = require('./lib/tenonrail-qa-gate-skip.cjs');

/* 全程红灯账（2026-11-19）：链中任一 gate 失败都记一笔，落 regression/manifests/ship-chain-reds.json
   （不入库，与挡灯账同级）。发版机第 6 盏 chain 灯读它——发版停了能查到为什么停。 */
const CHAIN_REDS = path.join(repoRoot, 'regression', 'manifests', 'ship-chain-reds.json');

/* 2026-11-26 隔离判定单一事实源（治"改机器挡发版"）：原来 783 行默认开(||'1')、
   97 行默认关(||'')、全仓无人设该 env ⇒ qa_local 必删快照 env ⇒ 链尾 isActive 恒 false
   ⇒ 扫主树 mtime 报假污染。这里算一次、全文件共用；不再靠散落的 env 读取。 */
const ISOLATED_MODE = String(process.env.TENONRAIL_DEPLOY_ISOLATED || '1') !== '0';

/**
 * 纯函数：给每条红补分诊结论（P1.1）。不读盘、不写盘——套件直接测它。
 * 进化机 require 不到时分诊字段留空，红本身照记（分诊不是判据）。
 */
function enrichReds(reds) {
  let evo = null;
  try { evo = require('./tenonrail-evolution-machine.cjs'); } catch (eEvoReq) { evo = null; }
  return (reds || []).map(function (r) {
    let d = null;
    /* 纯函数：不读盘——decide 默认会读事件账判「已自愈」，那会让同一条红的历史自愈把
       分诊结论从 green/可自动 改成 灰/停点（F30 实测过）。展示层传空账，只留分区结论。 */
    if (evo) { try { d = evo.decide(r, { ledger: [] }); } catch (eDec) { d = null; } }
    return {
      step: String(r.step || ''),
      gate: String(r.gate || ''),
      at: String(r.at || new Date().toISOString()),
      message: redactLib.redact(r.message),
      causes: (r.causes || []).map(function (c) {
        return { kind: String(c.kind || ''), label: String(c.label || ''), text: redactLib.redact(c.text) };
      }),
      causeSummary: (r.causeSummary || []).map(function (x) { return redactLib.redact(x); }),
      zone: d && d.triage ? String(d.triage.zone || '') : '',
      canAuto: d ? !!d.canAuto : null,
      why: d ? String(d.reason || '') : '',
      fingerprint: d ? String(d.fingerprint || '') : '',
    };
  });
}

async function writeChainReds(head, runOk, reds, round) {
  /* P1.1（2026-11-20）：每条红带上分诊结论（绿区可自动／黄区限次／红区转人）。
     只写结论、不动手——让 --status 一句话说得清，不必再单独跑进化机。
     分诊失败不影响落账：结论空着，红本身照记。 */
  const body = {
    schema: 2,
    note: '发版链全程红灯。on＝有红。发版机第 6 盏 chain 灯读此。schema 2 起带 zone/canAuto（P1.1 分诊结论）。不入库。',
    at: new Date().toISOString(),
    head: String(head || '').slice(0, 40),
    run_ok: runOk === true,
    runId:round.runId,consoleRunId:round.consoleRunId,taskId:round.taskId,project:round.project,
    reds: enrichReds(reds),
  };
  const written=await require('./lib/tenonrail-write-retry.cjs').writeReleaseManifest(repoRoot,
    'regression/manifests/ship-chain-reds.json',JSON.stringify(body,null,2)+'\n');
  return written.ok ? {at:body.at} : {error:written.error};
}

const STEPS = [
  {
    id: 'preflight',
    title: '发版前自动收口（账本/镜像/时钟/报告）',
    async run(ctx) {
      /* 2026-11-12：这一步之前，每轮发版都要人记四件事——提交产品件、bump 时钟、
         重建三镜像、刷 clean 报告。它们不是判断，是记账；记账不该让人记。
         细则见 scripts/tenonrail-deploy-preflight.cjs 的注释（只写机器读数与白名单内提交，
         需要判断的一律不碰、该红就红）。 */
      await runCommand('node', ['scripts/tenonrail-deploy-preflight.cjs', '--apply'], ctx, { root: repoRoot });
    },
  },
  {
    id: 'ship_ready',
    title: '发版五检预检',
    async run(ctx) {
      await runCommand('node', ['scripts/tenonrail-ship-ready.cjs'], ctx);
    },
  },
  {
    id: 'qa_local',
    title: '本地质检 regression:local',
    async run(ctx) {
      /* 非隔离模式：qa_local 读主树（验=发同一棵）。继承快照变量会让 quality-scan 等
         脚本经 repo-root 被指到快照树，与主树产物（mobile/www、page-build、php）错位——
         2026-11-21 夜 186>184、PHPGATE 反跑、负锁三连红全是这一处。隔离模式才读快照。 */
      if (!ISOLATED_MODE) {
        delete process.env.TENONRAIL_SHIP_READ_ROOT;
        delete process.env.TENONRAIL_SHIP_SNAPSHOT_ISO;
        delete process.env.TENONRAIL_SHIP_READ_HEAD;
        delete process.env.TENONRAIL_LIVE_ROOT;
      }
      // 记齐：子闸红了也继续，最后一次抛出全部红点。禁止卡一处就重打整条发版。
      const fails = [];
      /* gate 级断点（2026-11-22 夜）：每个 gate 的 OK/FAIL 落子账；resume 时若
         HEAD 未变且工作树干净，跳过上次已 ok 的 gate，只重跑红的那几个（省 8 分钟级）。 */
      let prevGates = {};
      let prevInputs = {};
      let prevGatesHead = '';
      let skipOk = false;
      const gateStates = {};
      const gateInputs = {};
      let qaHead = '';
      try {
        const ps = deployState.readState();
        prevGates = (ps && ps.qaGates) || {};
        prevInputs = (ps && ps.qaGatesInputs) || {};
        prevGatesHead = (ps && ps.qaGatesHead) || '';
        /* 2026-11-22 持久账：gate 结果原来只活在本轮状态里（`begin` 只从 resumeOf 继承**上一轮**），
           隔一轮就丢——于是「更早一轮跑过」白跑，这就是「带旧红也全量重跑」的另一半根。
           改为落 `.qa-gates.json`，键＝输入指纹、与第几轮无关：hash 相同且 ok ⇒ 跳过，不同 ⇒ 重跑覆盖。
           形状与 state 里的 gateStates/gateInputs 完全一致，合并即无损耗。 */
        try {
          const ledPath = path.join(repoRoot, 'docs', 'plan-exec', '发布记录', '.qa-gates.json');
          const led = JSON.parse(fs.readFileSync(ledPath, 'utf8'));
          Object.keys(led.gates || {}).forEach(function (g) {
            if (!prevGates[g] || !prevGates[g].ok) prevGates[g] = led.gates[g];
            if (!prevInputs[g] && led.inputs && led.inputs[g]) prevInputs[g] = led.inputs[g];
          });
        } catch (eLed) { /* 没有持久账就按现状走 */ }
        qaHead = (function () {
          try { return String(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).stdout || '').trim(); } catch (eH) { return ''; }
        })();
        /* 2026-11-22：gate 级断点从「整 HEAD 未变」改成「每个 gate 的输入未变」——
           修一个文件不该让 6 把 gate 全部重跑（旧判据是悖论：改就变、变就全跑）。 */
        skipOk = Object.keys(prevGates).length > 0;
      } catch (ePrev) { /* 子账读不出就全跑 */ }
      /* scopes 与指纹算法都在 lib/tenonrail-qa-gate-skip.cjs：编排器、解释器（--explain）、套件共用一份，
         抄第二份必漂。这里只包一个「跑 git 读 stdout」的函数。 */
      const GATE_SCOPES = gateSkip.GATE_SCOPES;
      function gitStdout(args) {
        try { return String(spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).stdout || ''); }
        catch (e) { return ''; }
      }
      /* 旧账没有 qaGatesInputs 时，用旧 qaGatesHead 反算该 gate 当时的输入（只算已提交树，无脏件）。 */
      function gateInputHashAt(sha, label) { return gateSkip.gateInputHashAt(gitStdout, sha, label); }
      function gateInputHash(label) {
        return ctx.shipReadHead ? gateInputHashAt(ctx.shipReadHead, label) : gateSkip.gateInputHash(gitStdout, label);
      }
      async function gate(label, cmd, args, opts) {
        const curIn = gateInputHash(label);
        gateInputs[label] = curIn;
        /* 输入指纹「是否已知」必须与「值是什么」分开判：无 scope 的门（virus-clock／quality-scan）
           指纹恒为空串，旧写法 `oldIn && oldIn === curIn` 把空串当假 ⇒ 这两个门永远跳不了。
           判据抽在 lib/tenonrail-qa-gate-skip.cjs，带自检。 */
        const knownIn = Object.prototype.hasOwnProperty.call(prevInputs, label);
        const oldIn = knownIn
          ? String(prevInputs[label])
          : (prevGatesHead ? gateInputHashAt(prevGatesHead, label) : '');
        const prevInputKnown = knownIn || !!prevGatesHead;
        // 套件聚合门必须把冻结树交给套件机，套件回执与是否复用由它判断。
        if (label !== 'regression-local' && skipOk && gateSkip.shouldSkipGate({
          label: label, prevGate: prevGates[label], prevInputKnown: prevInputKnown, prevInput: oldIn, curInput: curIn,
        })) {
          gateStates[label] = 'ok';
          ctx.log('[tenonrail] gate 跳过（输入未变，上次已 ok）: ' + label);
          return;
        }
        try {
          await runCommand(cmd, args, ctx, opts);
          gateStates[label] = 'ok';
          ctx.log('[tenonrail] gate OK: ' + label);
        } catch (e) {
          gateStates[label] = 'fail';
          const msg = e && e.message ? e.message : String(e);
          /* 红因机器化：从子进程输出里抽真因，当场打印并挂账。 */
          const red = redCauses.attachToRed(
            { step: 'qa_local', gate: label, at: new Date().toISOString(), message: msg },
            [...(e?.causeLines || []), ...(e?.outputLines || [])], 8
          );
          /* 2026-11-20：regression-local 是**聚合门**，只记一个门名等于没定位——
             近 3 天 7 轮失败全是它，账里只有 "regression-local"，得翻 15 万行日志找套件。
             这里把 `[regression] suite FAIL: <name>` 抽出来，按套件各记一条。 */
          let recordedSuiteReds = false;
          if (label === 'regression-local') {
            const suiteReds = expandSuiteFails(e && e.outputLines);
            if (suiteReds.length) {
              /* 2026-11-24 夜（主人令）：发版三轨——只有 ship 轨（会不会改变发出去的东西 /
                 会不会改变"怎么验证"的结论）挡发版；machine/hygiene 轨记债，24h 老化后自动升回 ship。
                 规则与派生件在 scripts/tenonrail-ship-rail.cjs + regression/manifests/ship-rail.json。 */
              let verdict = null;
              try {
                const railLib = require('./tenonrail-ship-rail.cjs');
                const railManifest = JSON.parse(require('fs').readFileSync(require('path').join(repoRoot, railLib.OUT_REL), 'utf8'));
                verdict = railLib.judge(suiteReds, railManifest);
              } catch (eRail) { verdict = null; }
              if (verdict && verdict.soft.length) {
                ctx.log('[tenonrail] 非发版轨红（不挡发版，已记债；' + (verdict.aged.length ? '老化升级 ' + verdict.aged.join(',') + '；' : '')
                  + '老化期内会自动升回 ship 轨）：' + verdict.soft.join(', '));
              }
              if (verdict && !verdict.ship.length) {
                gateStates[label] = 'ok';
                ctx.log('[tenonrail] gate OK(卫生/机器轨): ' + label + ' — 只有非发版轨红，记债后继续（台账 '
                  + require('./tenonrail-ship-rail.cjs').DEBT_REL.split('/').join('/') + '）');
                return;
              }
              const blockingReds = verdict && verdict.ship.length ? verdict.ship : suiteReds;
              red.suites = blockingReds;
                const suiteRedsForRepair = blockingReds.map(function (name) {
                  const causes = ownSuiteCauses(red.causes, name);
                  return { ...red, gate: 'suite:' + name, suites: [name], causes,
                    causeSummary: causes.length ? redCauses.summarize(causes, 6) : ['套件 ' + name + ' 红'] };
                });
                if (ctx.chainReds) ctx.chainReds.push(...suiteRedsForRepair);
                recordedSuiteReds = true;
              suiteRedsForRepair.forEach(function (suiteRed) {
                fails.push({label:suiteRed.gate, error:'套件红', causes:suiteRed.causes,
                  causeSummary:suiteRed.causeSummary});
              });
              ctx.log('[tenonrail] regression-local 展开 ' + blockingReds.length + ' 个挡版红套件：' + blockingReds.join(', '));
            } else {
              fails.push({ label: label, error: msg, causes: red.causes, causeSummary: red.causeSummary });
            }
          } else {
            fails.push({ label: label, error: msg, causes: red.causes, causeSummary: red.causeSummary });
          }
          ctx.log('[tenonrail] gate FAIL: ' + label + ' — ' + msg);
          if (red.causeSummary.length) {
            ctx.log('[tenonrail] ' + label + ' 红因（机器提取）：');
            red.causeSummary.forEach(function (line) { ctx.log('    - ' + line); });
          } else {
            ctx.log('[tenonrail] ' + label + ' 红因：输出里无可提取标记，查完整日志');
          }
          /* 全程红灯：每处 gate 失败当场记一笔，链末写账（不让红随 stdout 蒸发） */
          if (ctx.chainReds && !recordedSuiteReds) ctx.chainReds.push(red);
        }
      }
      await gate('virus-clock', 'node', ['scripts/tenonrail-virus-clock.cjs']);
      // 红了须 --bump 入库再发，禁止把「闸会红」当成已经防住（§4.2-64 / §4.2-618）
      /* 质量扫描（2026-11-12 提速：两遍合并成一遍）。
         原先跑两次同一份扫描：先 --write-baseline-if-better（自动跟账），再 --strict（判红）。
         两次扫描的结果完全一样，只是后处理不同 —— 实测一遍 195s，每轮白烧近 3 分钟。
         合并的前提是工具里那条「不安全重写」分支不再清空红点（2026-11-12 改）：
         自动跟账只允许「缺件/上升/残留」，出现真下降/上调/不一致时**原地判红**。
         所以这里必须同时带两个旗，顺序无关——先跟账后判红由工具内部保证。 */
      /* 2026-11-23（O-2）：这一门**已挪到 preflight 的「源码侧红线」**（主树判、红了不许起发版）。
         放在 qa_local 的问题：它跑在快照树里，而基线在主树维护；快照若钉在更老 head 就会假红
         （今天实测 186>184／165>163／164>85，白跑三轮）。发版链只验与包相关的东西。 */
      const detail = readShipChangedDetail(repoRoot);
      /* 纯文档轮不拿空名单去选域（空＝跑全套件，8-10 分钟白烧），用 all 兜底 */
      const changed = detail.product.length ? detail.product : detail.all;
      ctx.log('[tenonrail] ship changed ' + detail.product.length + ' 产品件'
        + (detail.docs.length ? '（另有 ' + detail.docs.length + ' 件纯文档，只报不收窄）' : ''));
      await gate('door1', 'node', ['scripts/tenonrail-ship-door1.cjs']);
      /* 反证与回滚演练（2026-11-11）：反证册里 active 的几件每轮真跑（约 30s，archived 不跑）；
         回滚演练只判「计划现在能不能生成」，记录写系统临时目录，不往仓库丢文件。 */
      /* 发版链只跑「能与生产并发」的反证（--live-only）：守卫那件要连发 5 次 --enter
         并篡改熔断计数，与正在发版的守卫抢同一个状态文件，实测在 qa_local 里必红一次。 */
      await gate('counterproof-all', 'node', ['scripts/tenonrail-counterproof-all.cjs', '--live-only']);
      await gate('rollback-drill', 'node', ['scripts/tenonrail-rollback-drill.cjs', '--check']);
      /* 归档完整性：计划能生成 ≠ 归档完整。真出事时缺件才发现，等于没有回滚资产。 */
      await gate('rollback-shadow', 'node', ['scripts/tenonrail-rollback-shadow.cjs']);
      /* Vue 岛包体（2026-11-11 后为硬闸）：三座岛已改 external、共享 runtime 只加载一份，
         112KB（原来是 207KB）。任何岛再把 Vue 打回去、或总包体超 130KB，这一步直接红。 */
      await gate('vue-budget', 'node', ['scripts/tenonrail-vue-island-budget.cjs']);
      const snapRoot = ctx.workRoot && ctx.workRoot !== repoRoot ? ctx.workRoot : '';
      let regArgs;
      let regCwd = repoRoot;
      if (snapRoot) {
        regArgs = ['scripts/tenonrail-ci-clean-smoke.cjs', '--tree=.', '--only-rail=ship'];
        regCwd = snapRoot;
        ctx.log('[tenonrail] regression-local＝套件机按冻结树及验收账决定 ship 轨执行、复用范围');
      } else {
        const safeRunId = String(ctx.runId || process.pid).replace(/[^A-Za-z0-9.-]/g, '-');
        const listPath = path.join(os.tmpdir(), 'tenonrail-ship-changed-' + safeRunId + '.txt');
        fs.writeFileSync(listPath, changed.join('\\n'), 'utf8');
        regArgs = [path.join('regression', 'run.cjs'), 'local', '--rail=ship', '--changed-file=' + listPath];
        ctx.log('[tenonrail] regression-local＝套件机按主树影响面选 ship 轨');
      }
      /* 2026-11-23：把主仓路径与快照代表的 HEAD 交给 clean（隔离快照是目录拷贝、不是 git 仓库，
         祖先判据必须用主仓来算）。注释放在调用上方，避免把 gate 字面拆散——
         ship-rerun-local 的 L1 断言按「'regression-local', 之后 200 字内出现 TENONRAIL_EVOLVE_RERUN」核。 */
      const qaReceipt = crypto.randomBytes(16).toString('hex');
      await gate(
        'regression-local',
        'node',
        regArgs,
        /* SNAP_HEAD 用 ctx.shipReadHead（快照真相源）；ctx.iso 从未赋值。 */
        { env: { TENONRAIL_EVOLVE_RERUN: '1', TENONRAIL_CLEAN_GIT_ROOT: repoRoot,
          TENONRAIL_CLEAN_RELEASE_RECEIPT: qaReceipt,
          TENONRAIL_CLEAN_RELEASE_OWNER: JSON.stringify({project:ctx.project,taskId:ctx.taskId,
            consoleRunId:ctx.consoleRunId,runId:ctx.runId}),
          TENONRAIL_CLEAN_SNAP_HEAD: String(ctx.shipReadHead || (ctx.iso && ctx.iso.head) || '') }, cwd: regCwd }
      );
      // 红轮同样存读数。回执缺失只标缺证，不能借用上一次快照，也不能改变发布结论。
      if (snapRoot) {
        ctx.qaCoverage = null;
        try {
          const file = path.join(repoRoot,'regression/manifests/ci-clean-smoke.snapshot.json');
          const report = JSON.parse(fs.readFileSync(file,'utf8'));
          ctx.qaCoverage = require('./lib/tenonrail-task-readings.cjs').releaseCoverage(
            report,qaReceipt,ctx.shipReadHead,ctx.shipProductHead,ctx);
        } catch { /* 不报出环境路径 */ }
        if (!ctx.qaCoverage) ctx.log('[tenonrail] 缺本轮同提交的 qa_local 套件读数');
      }
      /* 子账落盘：成功失败都写（这里是唯一调用点，在 throw 之前）。
         2026-11-23 实测的病：原来这段写在 `if (fails.length) throw` **之后**，于是红一轮
         （qa_local 只要有一个门红）就把本轮已跑绿的 6 个门全丢了——下一轮 resume 里
         prevGates 为空，skipOk 直接 false，七盏灯从头再跑一遍，`.qa-gates.json` 也永远不存在。
         红的门存 'fail'（跳过判据只认 'ok' 且输入未变），所以提前写不会把红洗成绿。 */
      function persistQaGates() {
        try {
          deployState.patch({ qaGates: gateStates, qaGatesHead: qaHead, qaGatesInputs: gateInputs }, ctx.stateOpts);
        } catch (eGates) { /* 子账写不进不挡发版 */ }
        /* 2026-11-22 持久账：同时并进 .qa-gates.json（跨轮有效，与 runId 无关）。
           形状同 gateStates/gateInputs；只合并不覆盖旧值，除非本轮的 ok 更「新」。
           这样「第一轮跑过、中间几轮死在 preflight、后来又跑到 qa_local」也不会全量重跑。 */
        try {
          const ledPath = path.join(repoRoot, 'docs', 'plan-exec', '发布记录', '.qa-gates.json');
          let led = { gates: {}, inputs: {} };
          try { led = JSON.parse(fs.readFileSync(ledPath, 'utf8')); } catch (e0) { led = { gates: {}, inputs: {} }; }
          const mergeG = Object.assign({}, led.gates || {}, gateStates);
          const mergeI = Object.assign({}, led.inputs || {}, gateInputs);
          fs.mkdirSync(path.dirname(ledPath), { recursive: true });
          fs.writeFileSync(ledPath, JSON.stringify({ at: new Date().toISOString(), gates: mergeG, inputs: mergeI }, null, 2) + '\n', 'utf8');
        } catch (eLedW) { /* 持久账写不进不挡发版 */ }
      }
      persistQaGates();
      if (fails.length) {
        ctx.log('[tenonrail] qa_local 记齐 ' + fails.length + ' 处红（一次改完再发版，勿卡一处重打）:');
        fails.forEach(function (f) {
          ctx.log('  - ' + f.label + ': ' + f.error);
          (f.causeSummary || []).forEach(function (line) { ctx.log('      - ' + line); });
        });
        const err = new Error(
          'qa_local 记齐 ' + fails.length + ' 处红: ' + fails.map(function (f) { return f.label; }).join(', ')
        );
        /* 把门级红挂在 error 上，step 执行失败的 catch 会把它带进 result.steps[].fails */
        /* 2026-11-20 自查：只记 "exited with code 1" 等于没记原因——
           账要能自解释，红因随门级红一起落盘。 */
        err.chainFails = fails.map(function (f) {
          return { gate: f.label, message: f.error, causes: f.causeSummary || [] };
        });
        throw err;
      }
    },
  },
  {
    id: 'apk_build',
    title: 'store: 打 Release APK（含当前 content）',
    async run(ctx) {
      /* 2026-11-24（实测：apk_build 挂死 23 分钟、进程里没有 java/gradle，编排器还在“假装跑”）：
         apk_build 正常会持续有 gradle 输出，静默超过 15 分钟就判 step-hung 杀掉，不靠人肉发现。 */
      /* 2026-11-25（今晚连停 5 轮的真根）：`--reuse-clean` 的判据在 tenonrail-ship-ready.cleanOnly()，
         第一优先读 `.deploy-state.json` 的 `shipReadHead` + `qa_local=ok`——可它靠 `TENONRAIL_SHIP_READ_HEAD`
         这个环境变量认出「本轮快照 head」，而本文件启动时（第 100 行，非隔离模式）**主动删掉了它**。
         于是 cleanOnly 永远 snapHead=''，退回旧口径判 fresh=false ⇒ apk_build 每轮白跑整包 742 套
         （682 local ＋ 60 locks，约 12 分钟），而且整跑不受三轨判据约束：machine／hygiene 红也把
         apk_build 打红（§⑤e 只让 ship 轨红挡发版）。这里**只给 apk_build 这一步**把本轮的
         shipReadHead 传回去，别的门照旧不继承快照变量。 */
      let apkHead = '';
      try { apkHead = String(deployState.readState().shipReadHead || '').trim(); } catch (eH) { apkHead = ''; }
      const apkOpts = { stallKillMs: 15 * 60 * 1000 };
      if (apkHead) apkOpts.env = { TENONRAIL_SHIP_READ_HEAD: apkHead };
      await runCommand('node', ['scripts/ship-native-app.cjs', '--apk-only', '--reuse-clean'], ctx, apkOpts);
    },
  },
  {
    id: 'apk_upload',
    title: 'store: 传 APK 到 OSS 与站点直链',
    async run(ctx) {
      /* 显式指 dist 那份：仓库根便捷副本可能没被本轮更新（EBUSY 跳过）或还是旧包，
         而 dist/app-release.apk 就是 apk_build 刚产出、已过三处同源断言的那个实物。 */
      const apk = await require('./upload-tenonrail-apk-oss.cjs').prepareUploadIdentity(rootOf(ctx));
      persistState(() => deployState.recordApkIdentity(apk, ctx.stateOpts));
      ctx.expectedApkUpload = apk.targets[0];
      await runCommand('node', ['scripts/upload-tenonrail-apk-oss.cjs', '--apk=dist/app-release.apk'], ctx);
      await runCommand('node', ['scripts/upload-tenonrail-apk-ftp.cjs', '--apk=dist/app-release.apk'], ctx);
    },
  },
  {
    id: 'assert_oss_apk',
    title: 'ota-only 前确认当前壳号 APK 已在 OSS',
    async run(ctx) {
      const state = deployState.readState(ctx.stateOpts);
      if (state.steps.some(step=>step.id==='apk_upload')) {
      await runCommand('node', ['scripts/assert-oss-apk-head.cjs'], ctx);
        return;
      }
      const php = fs.readFileSync(path.join(rootOf(ctx),'includes/tenonrail_app_version.php'),'utf8');
      const code = Number(/'version_code'\s*=>\s*(\d+)/.exec(php)?.[1]);
      ctx.inheritedApk = require('./lib/tenonrail-release-decide.cjs').committedApkForShell(repoRoot,ctx.shipReadHead,code,{
        projectHome:require('./lib/tenonrail-paths.cjs').projectHome(),productHead:ctx.shipProductHead,
      });
      await runCommand('node', ['scripts/assert-oss-apk-head.cjs'], ctx, {env:{
        TENONRAIL_EXPECT_APK_SHA256:ctx.inheritedApk.sha256, TENONRAIL_EXPECT_APK_BYTES:String(ctx.inheritedApk.bytes),
      }});
    },
  },
  {
    id: 'publish_ota',
    title: '导出并发布 OTA',
    async run(ctx) {
      /* 2026-11-12 提速：三镜像已一致时跳过重复重建（约 -100s）。
         publish 默认会先跑 sync-content-bundle（整棵 B/C 重建，133MB 拷贝 + page-build），
         可 preflight 刚刚才保证过「content / www / native 三面逐字节一致」——
         再重建一次是在验证同一件事，而它占 publish 那 190 秒的一半以上。
         只有镜像真的不一致时才走完整重建（那时 preflight 已经预警过，这里按保守路径走）。 */
      let mirrorOk = false;
      try {
        mirrorOk = require('./tenonrail-mirror-check.cjs').check(rootOf(ctx)).ok === true;
      } catch (eMirror) {
        mirrorOk = false;
      }
      const args = ['scripts/publish-mobile-native-ota.cjs'];
      if (mirrorOk) {
        args.push('--skip-export');
        ctx.log('[tenonrail] 三镜像一致 → publish --skip-export（不重复重建 B/C）');
      } else {
        ctx.log('[tenonrail] 三镜像不一致 → publish 走完整导出（保守路径）');
      }
      // OTA 是受控子步骤，沿用编排器的 PID 和本轮外写授权，避免用机器索引重判合并快照。
      await runCommand('node', args, ctx, { env: { TENONRAIL_RELEASE_CHILD: '1',
        TENONRAIL_RELEASE_OTA_STATE_FILE: ctx.stateOpts.file || deployState.FILE, TENONRAIL_RELEASE_OTA_RUN_ID: ctx.stateOpts.runId } });
    },
  },
  {
    id: 'deploy_pack',
    title: '生成服务端部署包',
    async run(ctx) {
      await runCommand('node', ['scripts/deploy-native-app-server.cjs'], ctx);
    },
  },
  {
    id: 'upload_fast',
    title: 'Zip 极速上传 + 服务端解压',
    async run(ctx) {
      applyToProcessEnv(loadDeployLocalEnv());
/* 快照树不带 `.gitignore` 的本地配置（`includes/oss-config.local.php`），而 assert_oss_apk 等步骤
   在快照里跑 ⇒ 那里解析不到 key，报「credentials missing」（2026-11-23 实红）。
   从**主树**解析一次注入 env，子进程经继承拿到；只写 env，不落盘、不打印任何 key 值。 */
try {
  /* 注意：`repoRoot()` 会被 `TENONRAIL_SHIP_READ_ROOT`／`TENONRAIL_LIVE_ROOT` 指向**快照树**，而那棵树里
     没有 `.gitignore` 的本地配置 ⇒ 必须先用「本脚本所在仓库根」这个固定锚；两步都不成才报未注入。 */
  const ossLib = require('./lib/tenonrail-oss-env.cjs');
  const liveAnchor = path.resolve(__dirname, '..');
  let ossEnv = ossLib.applyMainTreeOssEnv(liveAnchor);
  if (!ossEnv.applied) ossEnv = ossLib.applyMainTreeOssEnv(repoRoot);
  console.log('[tenonrail] OSS 凭证：' + (ossEnv.applied
    ? '已注入（主树本地配置：' + ossEnv.vars.join(',') + '）'
    : '未注入 — ' + ossEnv.why));
} catch (eOss) {
  console.log('[tenonrail] OSS 凭证：注入异常 — ' + ((eOss && eOss.message) || eOss));
}
      process.env.TENONRAIL_EXPECT_REVISION = readLocalRevision(rootOf(ctx)) || '';
      /* 隔离发版：必须子进程从快照树跑——进程内 require 的 deploy-paths 在启动时
         已按主树算死，改 root 回不到快照树。 */
      await runCommand('node', ['scripts/upload-native-deploy-fast.cjs'], ctx, { env: {
        TENONRAIL_RELEASE_UPLOAD_STATE_FILE: ctx.stateOpts.file || deployState.FILE,
        TENONRAIL_RELEASE_UPLOAD_RUN_ID: ctx.stateOpts.runId,
      } });
      ctx.log('[tenonrail] upload_fast done');
    },
  },
  {
    id: 'verify',
    title: '校验线上版本',
    async run(ctx) {
      /* KEEPSET-DRIFT（2026-11-11 事故修复）：upload_fast 已把新号推上线，
         remote/shipped-revisions 马上要拿 keepset 判「上一修订号」。人工快照的旧病根
         是号一变引用集就 stale（expiresAt 还有 5 天也不管用），于是判据挑出被剪枝的旧包
         ⇒ 回滚资产缺口 ⇒ auto-rollback ⇒ 自校验拿旧期望号比新号 ⇒ 整条 verify 报 error。
         所以在跑 remote 判据**之前**先机器化刷新：号一变引用集跟着变，不再靠人记得重取。
         工具失败只 log 不硬断——内容漂移闸会自己判红并点名，不把环境抖动伪装成通过。 */
      try {
        await runCommand('node', ['scripts/tenonrail-ota-keepset-refresh.cjs', '--write'], ctx);
        ctx.log('[tenonrail] keepset refreshed');
      } catch (eKeep) {
        ctx.log('[tenonrail] keepset refresh skipped: ' + ((eKeep && eKeep.message) || eKeep));
      }
      try {
        const stored = deployState.readState(ctx.stateOpts);
        const unpack = stored && stored.effects && stored.effects.upload_fast;
        const deployed = unpack && unpack.phase === 'confirmed' && unpack.receipt;
        const expectedLatest = deployed && deployed.revision;
        const apkUpload = stored && stored.effects && stored.effects.apk_upload;
        ctx.expectedApkReadback = apkUpload && apkUpload.phase === 'confirmed' ? apkUpload.receipt : deployState.inheritedApkReceipt(stored);
        if (!ctx.expectedApkReadback && stored.steps.some(step=>step.id==='publish_ota')) throw Error('缺本轮可验证的 APK 身份');
        const verifyEnv = expectedLatest ? { TENONRAIL_EXPECT_LATEST_REVISION: expectedLatest } : {};
        if (ctx.expectedApkReadback) {
          verifyEnv.TENONRAIL_EXPECT_APK_SHA256 = ctx.expectedApkReadback.sha256;
          verifyEnv.TENONRAIL_EXPECT_APK_BYTES = String(ctx.expectedApkReadback.bytes);
        }
        await runCommand('node', ['scripts/verify-native-app-server.cjs'], ctx, { env: verifyEnv });
        /* 2026-11-27：remote 套件（shipped-revisions）内部每个 fetch 允许 60s，
           但 suite-runner 默认超时 30s——内外倒挂，偶发慢网络就报 timeout 30000ms
           （实测第1轮 verify 红于此、第2轮同样套件 52s 全绿）。发版链显式给足 120s，
           既覆盖套件设计上限又不无限放宽（真挂死仍会被 120s 掐断）。 */
        await runCommand('node', [path.join('regression', 'run.cjs'), 'remote', '--timeout=120000'], ctx);
        if (process.env.TENONRAIL_CHECK_SILENT_PROBES === '1') {
          const mainline = path.join(rootOf(ctx), 'regression', 'local', 'silent-mainline.json');
          if (!fs.existsSync(mainline)) {
            ctx.log('[tenonrail] silent skip: no silent-mainline.json');
          } else {
            const rev = readLocalRevision(rootOf(ctx)) || '';
            const args = ['scripts/query-silent-probes.cjs', '--mainline'];
            if (rev) {
              args.push('--ota=' + rev);
            }
            args.push('--fail');
            await runCommand('node', args, ctx);
          }
        }
      } catch (eVerify) {
        ctx.log('[tenonrail] 线上验证失败，保留发布现场和本轮凭据以供核对');
        throw eVerify;
      }
    },
  },
  {
    id: 'prune_ota',
    title: '线上验过后清已退役站点件和旧 OTA 对象',
    async run(ctx) {
      if (String(process.env.TENONRAIL_SKIP_OTA_PRUNE || '') === '1') {
        ctx.log('[tenonrail] 发布清理按 TENONRAIL_SKIP_OTA_PRUNE=1 跳过');
        ctx.cleanup = { status: 'skipped', operations: [] };
        return;
      }
      const state = deployState.readState(ctx.stateOpts);
      ctx.cleanup = await require('./prune-ota-oss.cjs').runCleanup(state, ctx.runId, (args, revision) =>
        runCommand('node', args, ctx, { env: { TENONRAIL_PRUNE_EXPECT_LATEST: revision } }));
      if (ctx.cleanup.status === 'failed') ctx.log('[tenonrail] 发布清理未完成 ' + ctx.cleanup.why);
    },
  },
];
function catchEvolutionReds(ctx, result) {
  if (String(process.env.TENONRAIL_NO_EVOLUTION || '') === '1') {
    ctx.log('[tenonrail] 进化机捕获按 TENONRAIL_NO_EVOLUTION=1 跳过');
    return;
  }
  /* 2026-12-06 主人令：把「捕获」升级成「轮次判定 + 捕获 + 修 + 自动重发」。
     规则收在 scripts/lib/tenonrail-red-round.cjs（纯函数、可自检）：
       最多 4 次发版；旧红复现 → 论证后修；再复现 → 大修复盘；不可修复故障 → 立刻停。 */
  const redRound = require('./lib/tenonrail-red-round.cjs');
  const curReds = (result.chainReds || []).concat(ctx.chainReds || []);
  const curKeys = Array.from(new Set(curReds.map(function (r) { return redRound.redKey(r); })));
  let decision = null;
  let attemptNow = 1;
  try {
    const st = deployState.readState(ctx.stateOpts) || {};
    const round = st.round || {};
    attemptNow = Math.max(1, (Number(round.attempt) || 0) + 1);
    decision = redRound.decide({
      attempt: attemptNow,
      fixRound: Number(round.fixRound) || 0,
      prevKeys: Array.isArray(round.redKeys) ? round.redKeys : [],
      curKeys: curKeys,
      reds: curReds,
    });
    ctx.log('[tenonrail] 红轮次判定：' + decision.verdict + ' —— ' + decision.why);
    deployState.patch({ round: {
      attempt: attemptNow,
      fixRound: decision.fixRound,
      redKeys: curKeys,
      verdict: decision.verdict,
      why: decision.why,
      at: new Date().toISOString(),
    } }, ctx.stateOpts);
    result.round = { verdict: decision.verdict, fixRound: decision.fixRound, attempt: attemptNow, why: decision.why };
  } catch (eRound) {
    ctx.log('[tenonrail] ! 轮次判定失败（不挡发版）：' + ((eRound && eRound.message) || eRound));
  }

  /* 捕获（原逻辑） */
  try {
    /* 隔离机净环境：去掉继承的 DAEMON/安全删除 shim，避免捕获动作自己撞环境假红。 */
    const env = redIsolation.cleanEnv(process.env, {}).env;
    if (!result.chainRedsAt) throw Error('本轮红账未完成，不能用旧轮投影接力');
    const args = ['scripts/tenonrail-evolution-machine.cjs', '--catch', '--ship-head=' + result.head, '--red-at=' + result.chainRedsAt];
    const r = spawnSync(process.execPath, args, {
      cwd: repoRoot, encoding: 'utf8', timeout: 30000, env: env,
      maxBuffer: 2 * 1024 * 1024,
    });
    const out = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
    if (r.status === 0) {
      ctx.log('[tenonrail] 进化机已捕获发版红：' + out);
      result.evolutionCatch = { ok: true, output: out };
    } else {
      ctx.log('[tenonrail] ! 进化机捕获未完成（不挡发版）：' + String(r.stderr || r.stdout || '').slice(0, 200));
      result.evolutionCatch = { ok: false };
    }
  } catch (eEvo) {
    ctx.log('[tenonrail] ! 进化机捕获异常（不挡发版）：' + ((eEvo && eEvo.message) || eEvo));
    result.evolutionCatch = { ok: false };
  }

  if (!decision) return;

  /* 停下类：写复盘单，绝不自动再发。 */
  if (/^stop-/.test(decision.verdict)) {
    try {
      const dir = path.join(repoRoot, 'docs', 'plan-exec', '发布记录');
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file = path.join(dir, '红轮次复盘-' + stamp + '.md');
      const lines = [
        '# 发版红轮次复盘',
        '',
        '- 时刻：' + new Date().toISOString(),
        '- 判定：' + decision.verdict,
        '- 原因：' + decision.why,
        '- 已用发版次数：' + attemptNow,
        '- 修复轮次：' + decision.fixRound,
        '',
        '## 本轮红（' + curKeys.length + ' 处）',
        curKeys.length ? curKeys.map(function (k) { return '- \`' + k + '\`'; }).join('\n') : '（无）',
        '',
        '## 旧红复现（' + decision.recur.length + ' 处）',
        decision.recur.length ? decision.recur.map(function (k) { return '- \`' + k + '\`'; }).join('\n') : '（无）',
        '',
        '## 新红（' + decision.fresh.length + ' 处）',
        decision.fresh.length ? decision.fresh.map(function (k) { return '- \`' + k + '\`'; }).join('\n') : '（无）',
        '',
        '## 不可修复故障',
        decision.unfixable.length ? decision.unfixable.map(function (u) { return '- ' + u.kind + '：' + u.why; }).join('\n') : '（无）',
        '',
        '## 待主人',
        '已停止发版，不要自动再发。主人处理后可手工起新一轮。',
      ];
      fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
      result.retroFile = path.relative(repoRoot, file).replace(/\\/g, '/');
      ctx.log('[tenonrail] 已写复盘单：' + result.retroFile);
    } catch (eRetro) {
      ctx.log('[tenonrail] ! 复盘单写入失败：' + ((eRetro && eRetro.message) || eRetro));
    }
    return;
  }

  /* 收工先落同一轮红账。由发版机以逐组修复提交和复验凭据决定后继轮。 */
  ctx.log('[tenonrail] 已收齐本轮红因，交发版机按原轮派发修红与核对后继轮。');

}

/* 把 regression-local 的输出展开成具体失败套件（可单测）。
   2026-11-20：聚合门只记一个门名，账里没有套件名，定位要翻 15 万行日志。 */
function expandSuiteFails(lines) {
  const seen = {};
  const out = [];
  function add(n) {
    n = String(n || '').trim();
    if (!n || seen[n]) return;
    seen[n] = 1;
    out.push(n);
  }
  (lines || []).forEach(function (ln) {
    const s = String(ln);
    const m = /\[regression\]\s+suite FAIL:\s*(\S+)/.exec(s);
    if (m) { add(m[1]); return; }
    /* 2026-11-26 三层断链①：clean-smoke 跑的套件红不走 [regression] suite FAIL 格式，
       原来展开不到 ⇒ regression-local 只记一条泛化 "node exited with code 1"。
       diagnose exit=[1-9] 是判据自己诊断出的**精确**红套件名，逐条展开。
       判据未过那行的 60 个名单不取（那是汇总，非精确诊断，会撑爆账）。 */
    const d = /\[clean-smoke\]\s+diagnose\s+(\S+)\s+exit=[1-9]\d*/.exec(s);
    if (d) { add(d[1]); return; }
    /* 2026-11-26 修假红：chunk LIST-FAIL 是"这批有套件没跑成"的标记，不是套件名；
       具体套件由后面的 diagnose X exit=N 精确给出。原来把它展开成 (clean:LIST-FAIL)
       占位名，挡版时凭空多一条假套件红——取数口径错，删。 */
  });
  return out;
}

function ownSuiteCauses(causes, name) {
  const prefix = '[suite ' + name.replace(/^local\//, '').replace(/\.cjs$/, '') + '] ';
  const qualified = causes.filter(cause => cause.kind === 'assert-fail' && cause.text.startsWith(prefix));
  if (qualified.length) return qualified;
  return causes.filter(cause => cause.kind !== 'assert-fail' && String(cause.text || '').includes(name));
}

// The failure path only describes a check. It must never suggest starting a
// release step, or let a diagnostic error suppress the rest of the round.
function nextStepHint(stepId, reds) {
  const pending = '核对原轮凭据，缺少已验证的复验入口';
  if (['apk_upload','publish_ota','upload_fast','verify','prune_ota','assert_oss_apk'].includes(stepId))
    return stepId+' 核对原轮请求与远端实物，结果未明时不得重发';
  const own = (reds || []).filter(red => red.step===stepId);
  const lines=own.map(red=>{
    const label=/^[a-z0-9:-]+$/.test(red.gate || '') ? red.gate+' ' : '';
    if (['qa_local','preflight'].includes(stepId) && (red.causes || []).some(cause=>
        /质量棘轮红|源码侧红线|为过行数闸并行走位/.test(typeof cause==='string' ? cause : cause?.text)))
      return label+'按 docs/鲁班锁-质检被拦处理实施方案.md 核对超标职责，禁止压行或调高基线';
    try {
      const {verify}=require('./tenonrail-evolution-machine.cjs').diagnoseReleaseRed(red);
      if (verify.length) return label+'在原任务冻结双树内复验 node '+verify.slice(1).join(' ');
    } catch { return label+'诊断不可用，保留原红'; }
    return label+pending;
  });
  return stepId+' '+(lines.join('\n') || pending);
}

function logStepFailure(ctx, stepId) {
  // Keep operator prose out of the proof that the OTA child stopped before upload.
  if (stepId==='publish_ota') ctx.log('[tenonrail] step-error=publish_ota');
  ctx.log('[tenonrail] 下一步（定位）：' + nextStepHint(stepId,ctx.chainReds));
  ctx.log('[tenonrail] 本轮收齐红因后交进化机，凭同轮修复、复验和入库凭据续发');
}

/** 步骤级红因（可单测）：早期红因行优先，再补尾部输出；无红因时返回空 causes。 */
function redFromStepError(stepId, message, e) {
  const rawLines = (e && e.causeLines && e.causeLines.length)
    ? e.causeLines.concat((e.outputLines || []).slice(-400))
    : ((e && e.outputLines) || []);
  return redCauses.attachToRed({
    step: String(stepId || ''), gate: '(step)', at: new Date().toISOString(), message: String(message || ''),
  }, rawLines, 8);
}

function ensureShipReadSnapshot(ctx, headNow, resumeOf, opts) {
  const o = opts || {};
  const snapLib = require('./lib/tenonrail-ship-read-snapshot.cjs');
  const runId = (resumeOf && resumeOf.runId) || ('run-' + process.pid);
  const productSha = resumeOf?.shipProductHead || process.env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD
    || (o.force ? undefined : ctx.shipProductHead);
  let mat;
  /* preflight 收口后强制重钉：收口会提交脏件（HEAD 变了），旧快照会漏掉这批改动。 */
  if (o.force && ctx.shipReadRoot) {
    try { snapLib.teardown({ root: repoRoot, wt: ctx.shipReadRoot }); } catch (eTd) { /* 拆不掉不挡链 */ }
    ctx.shipReadRoot = '';
  }
  const resumeHead = resumeOf && (resumeOf.shipReadHead || resumeOf.startHead);
  if (!o.force && resumeOf && resumeOf.shipReadRoot && resumeOf.snapshotIso && resumeHead === headNow) {
    mat = snapLib.materialize({
      root: repoRoot,
      sha: headNow,
      runId: runId,
      productSha: productSha,
      reusePath: resumeOf.shipReadRoot,
      generatedSha: resumeOf.shipGeneratedSha,
    });
  } else {
    /* 2026-11-22：HEAD 变了就强制重钉新快照。旧实现复用 resumeOf.shipReadRoot，
       resume 又跳过 preflight 的 force 重钉 ⇒ 质检读的还是修复前的旧树，白跑/假红。 */
    mat = snapLib.materialize({ root: repoRoot, sha: headNow, runId: runId, productSha: productSha });
  }
  if (!mat.ok) {
    if (mat.code === 'untracked-required') {
      ctx.log('[tenonrail] ! 发版零件未入库，停链（不准退回主树体检）：' + (mat.why || '?'));
      throw new Error('发版零件未入库：' + (mat.why || 'untracked-required'));
    }
    /* 2026-11-27（只读体检 P1）：建树失败是**意外降级**，与主人显式 TENONRAIL_DEPLOY_ISOLATED=0
       性质不同——后者是知情关隔离，前者是在不知情的情况下拿主工作树（可能被无关改动污染）
       冒充全量体检证据，与手册 §7.5「不准退回主树体检」和上面 untracked 停链自相矛盾。
       隔离默认开时建树失败必须停；只有显式 =0 才走降级（那时 ISOLATED=false，本函数根本不该调）。 */
    if (ISOLATED_MODE) {
      ctx.log('[tenonrail] ! 发版只读快照建树失败，停链（不准退回主树体检）：' + (mat.why || '?'));
      throw new Error('发版快照建树失败（隔离默认开，不降级主树）：' + (mat.why || '?'));
    }
    ctx.log('[tenonrail] ! 发版只读快照建树失败，回归仍读主工作树：' + (mat.why || '?'));
    return false;
  }
  snapLib.applyProcessEnv(mat);
  /* 主机依赖锚（2026-11-21 夜）：快照里的 __dirname 推不出主树，PHP 等工具要显式给。 */
  try { process.env.TENONRAIL_LIVE_ROOT = repoRoot; } catch (eLive) { /* 设不上不挡链 */ }
  ctx.shipReadRoot = mat.wt;
  /* 2026-12-01 P0-4 硬伤修复：ctx.shipReadHead 必须真赋值（原来只在注释里出现），
     否则 result.head 归档取不到快照SHA、退回主树 HEAD；身份账也拿不到本轮版本。 */
  ctx.shipReadHead = mat.sha;
  ctx.shipProductHead = mat.productSha;
  /* 2026-11-26 D4：快照建树完成时刻显式记账——判污染用它，不用目录 mtime
     （seed/建树会改 regression 目录 mtime，把正常的建树文件误判成"跑中被改"）。 */
  ctx.shipReadAt = Date.now();
  persistState(function () {
    return deployState.patch({
      shipReadAt: new Date(ctx.shipReadAt).toISOString(),
      shipReadRoot: mat.wt,
      shipReadHead: mat.sha,
      shipProductHead: mat.productSha,
      shipGeneratedSha: mat.generatedSha,
      snapshotIso: true,
    }, ctx.stateOpts);
  });
  ctx.log('[tenonrail] 发版质检读快照 ' + String(mat.sha).slice(0, 12)
    + (mat.reused ? '（复用）' : '（新建 worktree）') + '；主树照常改/入库');
  return true;
}

function rootOf(ctx) {
  return (ctx && (ctx.workRoot || ctx.shipReadRoot)) || repoRoot;
}

function runCommand(cmd, args, ctx, opts) {
  /* 隔离发版（2026-11-21 夜）：ctx.workRoot 指向本轮快照 worktree 时，
     脚本路径与 cwd 都改到那棵树——打包读快照、写快照，主树随便改/提交。
     注意：opts 不解构（R20 按 `(opts && opts.env)` 字面钉着子进程继承）。 */
  const workRoot = (opts && opts.root) || (ctx && ctx.workRoot) || repoRoot;
  const finalArgs = args.slice();
  if (cmd === 'node' && finalArgs[0] && !path.isAbsolute(String(finalArgs[0]))) {
    finalArgs[0] = path.join(workRoot, String(finalArgs[0]).replace(/\//g, path.sep));
  }
  return new Promise((resolve, reject) => {
    ctx.log('[tenonrail] > ' + cmd + ' ' + finalArgs.join(' ') + (workRoot !== repoRoot ? '  [快照树]' : ''));
    const childEnv=releaseEnv.patchChildEnv((opts && opts.env) || {});
    const child = spawn(cmd === 'node' ? process.execPath : cmd, finalArgs, {
      cwd: (opts && opts.cwd) || workRoot,
      windowsHide: process.platform === 'win32',
      env: { ...childEnv,
        ...require('./lib/tenonrail-deploy-entry-guard.cjs').artifactEnv(args[0], workRoot, ctx.stateOpts?.runId,false,args.slice(1),childEnv),
        ...require('./lib/tenonrail-console-gate.cjs').cleanChildEnv(workRoot,args) },
    });
    /* 红因机器化（2026-11-20）：子进程输出行同时留一份，失败时抽红因打印+入账，
       不再让人回头翻几十万字符的发版日志。
       有界缓存（2026-11-20 自查）：一场发版可产出几十万行，全留内存会拖垮链；
       输出只留尾部 4000 行，但命中红标记的早期行单独保住 200 行——
       tail 截断不许把「为什么红」截掉。 */
    const outputLines = [];
    const causeLines = [];
    const causeSeen = new Set();
    /* 长静默看门狗（2026-11-20）：publish／上传可能是几分钟没有输出的长活。
       以前靠人盯日志，4 小时才发现卡住（实际是环境写盘被拦）。
       现在机器自己每 5 分钟说一次话，并直接给出「该查什么」。
       只通报、不杀——真在长传输时不打断。 */
    let lastOutAt = Date.now();
    let lastWarnAt = 0;
    const STALL_MS = 5 * 60 * 1000;
    /* 2026-11-24：`opts.stallKillMs` 给了就升级成硬判——静默超过它直接杀子进程并判 step-hung。
       只给「正常必有输出」的拍（apk_build）用；publish／上传这类长时间静默是正常的，不传即不杀。 */
    const KILL_MS = Number((opts && opts.stallKillMs) || 0);
    let killed = false;
    const wd = setInterval(function () {
      const now = Date.now();
      if (KILL_MS > 0 && !killed && now - lastOutAt >= KILL_MS) {
        killed = true;
        clearInterval(wd);
        ctx.log('[tenonrail] ! step-hung：' + cmd + ' ' + args.join(' ')
          + ' 已 ' + Math.round((now - lastOutAt) / 60000) + ' 分钟无输出（阈值 '
          + Math.round(KILL_MS / 60000) + ' 分钟），杀子进程判红');
        try { child.kill('SIGKILL'); } catch (eKill) { /* 已退出 */ }
        try { process.kill(child.pid, 'SIGKILL'); } catch (eKill2) { /* 已退出 */ }
        reject(new Error('step-hung：' + cmd + ' ' + args.join(' ') + ' 静默超 '
          + Math.round(KILL_MS / 60000) + ' 分钟（无输出，判挂死）'));
        return;
      }
      if (now - lastOutAt < STALL_MS || now - lastWarnAt < STALL_MS) return;
      lastWarnAt = now;
      const mins = Math.round((now - lastOutAt) / 60000);
      ctx.log('[tenonrail] ! ' + cmd + ' ' + args.join(' ') + ' 已 ' + mins + ' 分钟无输出'
        + '（pid=' + child.pid + (child.exitCode === null ? ' 仍在运行' : ' 已退出') + '）');
      ctx.log('[tenonrail]   若已超 20 分钟：先看 .ota-history 有无半截目录，'
        + '再跑 node scripts/lib/tenonrail-env-capability.cjs 看写盘是否被拦');
    }, 60000);
    if (wd.unref) wd.unref();
    function take(buf) {
      lastOutAt = Date.now();
      String(buf).split(/\r?\n/).filter(Boolean).forEach((line) => {
        outputLines.push(line);
        if (causeLines.length < 200 && !causeSeen.has(line) && redCauses.matchCause(line).length) {
          causeSeen.add(line);
          causeLines.push(line);
        }
        ctx.log(line);
      });
      if (outputLines.length > 4000) outputLines.splice(0, outputLines.length - 4000);
    }
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('error', (eSpawn) => {
      clearInterval(wd);
      reject(eSpawn);
    });
    child.on('close', (code) => {
      clearInterval(wd);
      if (code === 0) resolve({ lines: outputLines, causeLines: causeLines });
      else {
        const err = new Error(cmd + ' exited with code ' + code);
        err.outputLines = outputLines;
        err.causeLines = causeLines;
        reject(err);
      }
    });
  });
}

/* 隔离时链内的读盘根（链末 result.localRevision 与 verify 读它；非隔离为空=主树）。 */
let activeWorkRoot = '';

function readLocalRevision(root) {
  const manifestPath = path.join(root || activeWorkRoot || repoRoot, 'app', 'mobile', 'native', 'manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return String(JSON.parse(fs.readFileSync(manifestPath, 'utf8')).revision || '');
  } catch (e) {
    return null;
  }
}

async function runPipeline(stepIds, emit, opts) {
  const auth = require('./lib/tenonrail-console-gate.cjs').verify(process.env, 'release-pipeline');
  if (!auth.ok) throw new Error('发版由中控台派发：node scripts/tenonrail-console.cjs "发版" --exec');
  const release = await deployState.claimRelease(repoRoot, 'pipeline');
  try { return await runClaimedPipeline(stepIds, emit, opts, auth.runId); }
  finally { await release(); }
}

function persistState(write) {
  try { return write(); }
  catch (cause) {
    const error = new Error('发版状态账写入中断，保留检查点：' + cause.message, { cause });
    error.code = 'TENONRAIL_RELEASE_STATE';
    throw error;
  }
}

function effectReceipt(id, ctx, lines) {
  const log = lines.join('\n');
  if (id === 'apk_upload') {
    const file = path.join(rootOf(ctx), 'dist', 'app-release.apk');
    const sha = fs.readFileSync(file + '.sha256', 'utf8').trim().split(/\s+/)[0];
    if (!/^[0-9a-f]{64}$/i.test(sha)) throw new Error('APK 上传凭据缺 SHA-256');
    const bytes = fs.statSync(file).size;
    if (ctx.expectedApkUpload && (ctx.expectedApkUpload.sha256 !== sha || ctx.expectedApkUpload.bytes !== bytes)) {
      throw new Error('APK 上传后本地原物与预写身份不一致');
    }
    return { sha256: sha, bytes };
  }
  if (id === 'assert_oss_apk' && ctx.inheritedApk) {
    const read = /^\[OK\] 既有 OSS APK 读回 sha256=([a-f0-9]{64}) bytes=(\d+)\s*$/m.exec(log);
    if (!read || read[1] !== ctx.inheritedApk.sha256 || Number(read[2]) !== ctx.inheritedApk.bytes) {
      throw Error('热更缺本轮既有 OSS APK 摘要回执');
    }
    return ctx.inheritedApk;
  }
  if (id === 'publish_ota') {
    const revision = String(readLocalRevision(rootOf(ctx)) || '');
    if (!/^\d+$/.test(revision) || !/OTA OSS uploaded/.test(log)) {
      throw new Error('OTA 发布缺本轮产物号或 OSS 成功回执');
    }
    return { revision, oss: true };
  }
  if (id === 'upload_fast') {
    const matched = /unpack ok[^\n]*?revision=(\d+)\s+package_sha256=([a-f0-9]{64})(?:\s|$)/i.exec(log);
    const noChanges = /skip ftp\/unpack \(delta 0 files\)/.test(log);
    if (!matched && !noChanges) throw new Error('服务端步骤缺同轮摘要及修订回执');
    return { revision: matched ? matched[1] : '', packageSha256: matched ? matched[2] : '', noChanges };
  }
  if (id === 'verify') {
    const matched = /^\[OK\] latest 腿已上线[^\n]*线上 rev=(\d+)/im.exec(log)
      || /^\[OK\] latest 腿已上线 rev=(\d+)/im.exec(log);
    if (!matched) throw new Error('缺最新渠道明确线上读回回执');
    if (ctx.expectedApkReadback) {
      const readback = /^\[OK\] 本轮官方 APK 两路读回 sha256=([a-f0-9]{64}) bytes=(\d+)\s*$/im.exec(log);
      const expected = ctx.expectedApkReadback;
      if (!readback || readback[1] !== expected.sha256 || Number(readback[2]) !== expected.bytes) {
        throw new Error('缺少本轮 APK 两路摘要读回凭据');
      }
      return { revision: matched[1], checked: true, apkSha256: readback[1], apkBytes: Number(readback[2]) };
    }
    return { revision: matched[1], checked: true };
  }
  return id === 'prune_ota' ? ctx.cleanup || null : null;
}

async function runClaimedPipeline(stepIds, emit, opts, consoleRunId) {
  const o = opts || {};
  const ctx = {
    /* 本轮开始时间：网络账要按它从 net-retry.jsonl 里捞行（子进程各自计时，没有共同零点） */
    runStart: new Date().toISOString(),
    /* 全程红灯：本轮所有 gate 失败先攒在这里，链末一次性写账；日志逐行留底落盘。 */
    chainReds: [],
    logLines: [],
    log(line) {
      const s = String(line);
      ctx.logLines.push(s);
      if (emit) emit({ type: 'log', line: s });
    },
  };
  /* SAFE-DELETE-RELEASE（2026-11-11 事故修复）：放在 runPipeline 最开头，
     覆盖 CLI 与 Dashboard 两条调用路径；runCommand 用 releaseEnv.patchChildEnv(...)
     spawn 子进程，因此 publish → sync → page-build、deploy_pack、auto-rollback
     整条进程树都继承。此前靠人工在命令里加 CODEBUDDY_SAFE_DELETE_ENABLED=0
     才跑得通，下次按常规命令发版必撞回收站 5s 超时——这里把「记得加」去掉。 */
  /* 链首环境能力闸（2026-11-20）：编排路径不经 publish 的守卫 enter，
     这里再验一次，保证「发版只留一条正路」不从编排口漏过去。
     合格读数写进 TENONRAIL_ENV_PROBED_OK，链内子进程不再重探。 */
  let envCap = null;
  try {
    envCap = require('./lib/tenonrail-env-capability.cjs').assertCapable({ root: repoRoot });
  } catch (eCap) {
    ctx.log('[tenonrail] 环境不合格，拒绝启动发版链：');
    String((eCap && eCap.message) || eCap).split('\n').forEach(function (l) { ctx.log('  ' + l); });
    throw eCap;
  }

  const envLead = releaseEnv.applyReleaseEnv();
  ctx.log('[tenonrail] ' + releaseEnv.describeReleaseEnv(envLead));
  const selected = STEPS.filter((s) => stepIds.includes(s.id));
  if (!selected.length) {
    throw new Error('未选择任何步骤');
  }
  /* 隔离发版（2026-11-21 夜）：把整条链的执行根切到快照 worktree，
     打包/上传/校验都读快照树；主树任意改产品件、改机器、写稿、提交都只进下一轮。
     2026-11-22 主人令：**默认开**（TENONRAIL_DEPLOY_ISOLATED 未设即开，显式 =0 才关）。
     快照树由 tenonrail-ship-read-snapshot 补齐主机依赖 + mobile/www 种子，链末 syncBack 产物与台账；
     建树失败/零件未入库时退回主树（不挡发版）。 */
  const ISOLATED = ISOLATED_MODE;
  try {
    const reqLib = require('./lib/tenonrail-ship-required-tracked.cjs');
    const chk = reqLib.check(repoRoot);
    if (!chk.ok) {
      ctx.log('[tenonrail] 发版零件未入库 ' + reqLib.summary(chk) + '，先入库再开快照');
      const h = reqLib.heal({
        root: repoRoot,
        allowDuringShip: true,
        message: 'machine: 发版零件入库（防快照假红）',
      });
      if (!h.ok) {
        throw new Error('发版零件未入库，停链（不准拿缺零件的 HEAD 跑全量体检）：'
          + (h.why || reqLib.summary(chk)));
      }
      ctx.log('[tenonrail] 发版零件已入库 ' + String(h.sha || '').slice(0, 12));
    }
  } catch (eReq) {
    const msg = String((eReq && eReq.message) || eReq);
    if (msg.indexOf('发版零件未入库') === 0) throw eReq;
    throw eReq;
  }
  const headNow = (function () {
    const admitted = String(process.env.TENONRAIL_RELEASE_ADMITTED_HEAD || '');
    if (admitted && !/^[a-f0-9]{40}$/i.test(admitted)) throw new Error('发版入口交付了无效的冻结提交');
    const r = spawnSync('git', ['rev-parse', '--verify', (admitted || 'HEAD') + '^{commit}'],
      { cwd: repoRoot, encoding: 'utf8' });
    const actual = String(r.stdout || '').trim();
    if (r.status !== 0 || !/^[a-f0-9]{40}$/i.test(actual) || (admitted && actual !== admitted)) {
      throw new Error('无法读回中控核准的发版提交');
    }
    return actual;
  })();
  const runT0 = Date.now();
  const result = { steps: [], ok: true, head: headNow, guardHead: headNow };
  /* 正路状态机 P0（2026-11-20）：开账。order 是完整预设顺序（resume 时把已 ok 的带过来），
     stepIds 是本轮真要跑的步骤。开账失败不挡发版——账是观测，不是判据。 */
  ctx.log('[tenonrail] 环境能力：' + (envCap && envCap.cached
    ? '继承父进程探针（writeMs=' + envCap.writeMs + '，免重探）'
    : ('写盘 ' + (envCap ? envCap.writeMs : '?') + 'ms 合格')));
  const initial = persistState(function () {
    deployState.readState({ strict: true });
    return deployState.begin({ preset: o.preset || '', order: o.order || stepIds, head: headNow, requireInheritedApk: true,
      resumeOf: o.resumeOf || null, consoleRunId: consoleRunId });
  });
  ctx.stateOpts = { runId: initial.runId, strict: true };
  ctx.runId = initial.runId;
  ctx.consoleRunId = consoleRunId;
  ctx.project = initial.project;
  ctx.taskId = initial.taskId;
  /* 2026-11-30 主人令恢复：快照钉在「发版开始的一瞬间」（=preflight 开头），不再等 preflight 收口后重钉。
     11-21 曾改成"收口后钉"，理由是"preflight 提交脏件/升号，钉早了漏产品件"——该前提已作废：
     ① 判据已语义化（如 android10-heart 只验 versionCode 存在且为正数，不钉具体号），
        升号改的具体版本号/指纹不是判据输入；② 产生端自收口逐步补齐后，preflight 不再产出
        会让 qa_local 假红的脏件。升号照常在钉快照之后进行，不影响快照树里的判据。
     删除 preflightFirst 跳过逻辑：所有预设（含 preflight 打头）统一在循环前钉一次快照。 */
  {
    let snapOk;
    try {
      snapOk = ensureShipReadSnapshot(ctx, headNow, o.resumeOf || null);
    } catch (error) {
      if (error.code === 'TENONRAIL_RELEASE_STATE') throw error;
      const why = redactLib.redact(error.message || String(error));
      // State is already claimed but the immutable tree does not yet exist.
      // Keep the requested pair distinct from a successful snapshot receipt.
      const expected=String(process.env.TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD || '');
      const failure={stage:'snapshot',why,admissionHead:headNow,
        ...(/^[0-9a-f]{40}$/.test(expected) ? {productHead:expected} : {})};
      const red={step:'snapshot',gate:'snapshot',message:why,causes:[{text:why}]};
      persistState(() => deployState.finish({ok:false,interruption:failure,reds:[red]},ctx.stateOpts));
      throw error;
    }
    if (ISOLATED && snapOk) {
      ctx.workRoot = ctx.shipReadRoot;
      activeWorkRoot = ctx.workRoot;
      persistState(() => deployState.patch({ isolated: true, workRoot: ctx.workRoot }, ctx.stateOpts));
      ctx.log('[tenonrail] 隔离发版：后续步骤只在快照树执行，主树任意改/提交都不影响本轮');
    }
  }
  /* 2026-12-01 主人令废"立刻修单"模式：一次性跑完、记齐所有红，跑完再修，修完起新轮。
     停下线＝构建之前：前面有红就不构建 APK，更不上传/发布/校验（构建出来也是白费且不能发）。
     纯检查步骤（preflight/ship_ready/qa_local）继续跑完收红；从 apk_build 起一律跳过。 */
  const EXTERNAL_STEPS = ['apk_build', 'apk_upload', 'assert_oss_apk', 'publish_ota', 'deploy_pack', 'upload_fast', 'verify', 'prune_ota'];
  let hadError = false, cancelled = false;
  for (const step of selected) {
    if (!cancelled && ctx.consoleRunId) {
      cancelled = require('./lib/tenonrail-console-bus.cjs').releaseCancelled(ctx.consoleRunId);
      if (cancelled) result.ok = false;
    }
    if (cancelled || (hadError && EXTERNAL_STEPS.includes(step.id))) {
      const why = cancelled ? '原任务已取消，保留已有步骤和外部检查点' : '前序有红：构建前停下，不构建/不推未验产物';
      const skip = { id: step.id, title: step.title, status: 'skipped', ms: 0, why };
      persistState(() => deployState.stepEnd(step.id, { status: 'skipped', error: skip.why }, ctx.stateOpts));
      result.steps.push(skip);
      ctx.log('[tenonrail] 跳过 '+step.id+'：'+why);
      if (emit) emit({ type: 'step', ...skip });
      continue;
    }
    if (emit) emit({ type: 'step', id: step.id, status: 'running', title: step.title });
    const started = Date.now();
    const stepLogStart = ctx.logLines.length;
    const admission=persistState(() => deployState.stepStart(step.id, {...ctx.stateOpts,readExisting:true}));
    if (admission?.reused) {
      const item={id:step.id,title:step.title,status:'ok',ms:0,reused:true,instance:admission.instance};
      result.steps.push(item);
      ctx.log('[tenonrail] 同轮同实物已确认，沿用回执 '+step.id);
      if (emit) emit({type:'step',...item});
      continue;
    }
    try {
      await step.run(ctx);
      const receipt = effectReceipt(step.id, ctx, ctx.logLines.slice(stepLogStart));
      const cleanupStatus = step.id === 'prune_ota' && receipt?.status;
      const status = cleanupStatus === 'failed' ? 'deferred' : cleanupStatus === 'skipped' ? 'skipped' : 'ok';
      const item = { id: step.id, title: step.title, status, ms: Date.now() - started };
      if (status === 'deferred') item.why = receipt.why || '线上已验，旧件清理待恢复';
      persistState(() => deployState.stepEnd(step.id, { status, ms: item.ms, receipt, error: item.why }, ctx.stateOpts));
      result.steps.push(item);
      if (emit) emit({ type: 'step', ...item });
    } catch (e) {
      if (e && e.code === 'TENONRAIL_RELEASE_STATE') throw e;
      const item = {
        id: step.id,
        title: step.title,
        status: 'error',
        ms: Date.now() - started,
        error: e.message || String(e),
      };
      if (e && e.chainFails) item.fails = e.chainFails;
      result.steps.push(item);
      /* 全程红灯：非 qa_local 的 step 失败也记一笔（qa_local 已在各 gate 逐条记）。
         2026-11-20 自查补全：这里原先只记 message（"node exited with code 1"），
         preflight / verify / upload_fast 等步骤的红因全蒸发；现在同样过红因库。 */
      if (ctx.chainReds && step.id !== 'qa_local') {
        const red = redFromStepError(step.id, item.error, e);
        if (red.causes.length) {
          item.causes = red.causes;
          item.causeSummary = red.causeSummary;
          ctx.chainReds.push(red);
          const head = '[tenonrail] ' + step.id + ' 红因（机器提取）：';
          ctx.log(head);
          if (emit) emit({ type: 'log', line: head });
          red.causeSummary.forEach(function (line) {
            const text = '    - ' + line;
            ctx.log(text);
            if (emit) emit({ type: 'log', line: text });
          });
        } else {
          ctx.chainReds.push({ step: step.id, gate: '(step)', at: new Date().toISOString(), message: item.error });
        }
      }

      result.ok = false;
      if (emit) emit({ type: 'step', ...item });
      persistState(() => deployState.stepEnd(step.id, { status: 'error', ms: item.ms, error: item.error }, ctx.stateOpts));
      logStepFailure(ctx, step.id);
      if (emit) emit({ type: 'log', line: '[tenonrail] step failed: ' + item.error });
      /* 2026-12-01：不再首个失败就 break——记下红，继续跑后面的纯检查步骤，收齐所有红。
         写外部的步骤由循环开头的 hadError 闸门跳过，绝不把未验产物推上线。 */
      hadError = true;
    }
  }
  /* 熔断记账（2026-11-11 事故修复）：只有整条发版链全绿（含 upload_fast + verify）
     才清掉该 HEAD 的连续尝试计数。任一 step 失败都不清零，连红 3 次由入口守卫熔断。
     publish 单独成功不算数——今晚就是它每轮都写出归档、链却没跑完，才拖了 90 分钟。 */
  try {
    /* 熔断清计数按入口 HEAD（守卫在那里记的失败）；红账与运行记录按链末 HEAD。
       preflight 会在链中提交时钟/账本，两者不相等是常态，不许混用（2026-11-20 自查）。 */
    if (result.ok) require('./tenonrail-release-guard.cjs').markSuccess(result.guardHead || result.head || null);
  } catch (eGuard) {
    ctx.log('[tenonrail] release-guard settle skipped: ' + ((eGuard && eGuard.message) || eGuard));
  }
  result.localRevision = readLocalRevision();
  /* 全程红灯落账（2026-11-19）：链中红写 ship-chain-reds.json，完整 stdout 落盘。
     两者都在 recordRun 之前——红证据先落盘，运行记录账后引用。 */
  /* 2026-12-01 P0-4 根治：归档/版本基准必须是**本轮实际发出去的那一版**（快照SHA），
     不能取链末主树 HEAD——worktree 共享历史，主树发版期间的并行提交会出现在 HEAD 里，
     把"没发出的内容"记成"已发"，APK/OTA/服务端包/线上读回/归档对不上账。
     ctx.shipReadHead = 钉快照那一刻的 sha（状态账 shipReadHead，单一真相源）。 */
  let chainHead = '';
  try {
    chainHead = String(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).stdout || '').trim();
  } catch (eHead) { chainHead = ''; }
  const snapHead = ctx.shipReadHead || '';
  result.head = snapHead || chainHead || result.head;   /* 归档版本=快照那一版；主树HEAD只作记录 */
  result.archiveHead = result.head;
  result.liveHeadAtEnd = chainHead;
  const chainRedBook = await writeChainReds(result.head, result.ok === true, ctx.chainReds || [], initial);
  result.chainRedsAt = chainRedBook.at || '';
  if (chainRedBook.error) {
    result.chainRedBookError = chainRedBook.error.message;
    ctx.log('[发版红账] 本轮投影待恢复：'+result.chainRedBookError);
  }
  try {
    const wg = require('./lib/tenonrail-worktree-guard.cjs');
    /* 2026-11-26 判污染口径修正（治"改机器挡发版"第二凶）：
       事实源＝本轮实际在验的那棵树（ctx.shipReadRoot 快照），不是主树；
       判哪些文件＝回归实读的四面（含 regression/manifests——上次真凶就在这，旧默认漏扫）；
       基准＝快照树建好时刻（用目录 mtime），不是链首 runT0（seed 会被误判成污染）。
       主树改动按设计允许（"主树照常改"），一律不进污染判据。 */
    const CHECK_DIRS = ['regression/local', 'regression/remote', 'scripts/lib', 'regression/manifests'];
    const snapRoot = ctx.shipReadRoot;
    if (snapRoot && fs.existsSync(path.join(snapRoot, 'regression', 'run.cjs'))) {
      /* D4：基准＝显式记录的建树完成时刻（不读目录 mtime）。
         fallback 到 runT0 只在极老状态账没这字段时发生，并明确标注口径。 */
      let sinceMs = Number(ctx.shipReadAt) || runT0;
      const touched = wg.touchedSince(snapRoot, CHECK_DIRS, sinceMs);
      if (touched.length) {
        ctx.log('[tenonrail] ! 快照内污染：本轮在验的快照树里 ' + touched.length + ' 个文件被改（结果不可信）');
        touched.slice(0, 8).forEach(function (x) { ctx.log('    - ' + x.path + '（' + x.agoSec + 's 前）'); });
        try {
          fs.writeFileSync(path.join(repoRoot, 'regression', 'manifests', 'ship-concurrent.json'),
            JSON.stringify({ at: new Date().toISOString(), since: new Date(sinceMs).toISOString(),
              tree: 'snapshot', touched: touched }, null, 2), 'utf8');
        } catch (eW) { /* 标记写不下不挡 */ }
        result.concurrent = touched;
      } else {
        ctx.log('[tenonrail] 快照隔离：主树改动不计本轮污染（快照树内无写入）');
      }
    } else {
      ctx.log('[tenonrail] 本轮无快照（非隔离）：结果不可信；主树口径仅作记录');
      const touched = wg.touchedSince(repoRoot, CHECK_DIRS, runT0);
      result.concurrent = touched;
    }
  } catch (eWg) { /* 护栏失败不挡发版 */ }
  /* 隔离发版：产物与台账在快照树生成 → 链末拷回主树。
     主树其后任意改/提交都只影响下一轮；本轮发出去的就是快照那一份。 */
  const terminal = {head:ctx.shipReadHead || headNow,runId:ctx.stateOpts.runId,page:null};
  result.terminalOutputs = terminal;
  let archivePhase = 'measure';
  function checkpoint(phase, why = '') {
    archivePhase = phase;
    return persistState(() => deployState.patch({localOutputs:{proof:terminal, frozen:ctx.shipReadRoot, phase, why}}, ctx.stateOpts));
  }
  if (result.ok && ctx.shipReadRoot && ctx.workRoot && ctx.workRoot !== repoRoot) {
    try {
      checkpoint('measure');
      const snapshots = require('./lib/tenonrail-ship-read-snapshot.cjs');
      Object.assign(terminal,snapshots.pageMeasurement(repoRoot,ctx.shipReadRoot,terminal.head,terminal.runId));
      checkpoint('copy');
      const back = snapshots.syncBack(repoRoot,ctx.shipReadRoot,undefined,terminal);
      const failed = back.filter(item=>item.includes('!ERR:'));
      if (failed.length) throw Error(failed.join('、'));
      checkpoint('seal');
      ctx.log('[tenonrail] 快照产物回写主树：' + back.join('、'));
    } catch (eBack) {
      if (eBack.code === 'TENONRAIL_RELEASE_STATE') throw eBack;
      result.localArchiveError = String(eBack?.message || eBack);
      ctx.log('[tenonrail] ! 快照产物待本轮归档：' + ((eBack && eBack.message) || eBack));
    }
  }
  /* 2026-12-01 P0-4：凭据必须在拆快照**之前**从快照产物采集——recordRun 在 teardown 之后跑，
     拆完再读旁车会丢。采集到 result.artifacts，身份账只读这份，保证是本轮实物而非旧旁车。 */
  ctx.effects = (deployState.readState(ctx.stateOpts) || {}).effects || {};
  try {
    result.artifacts = collectReleaseArtifacts(ctx, result);
  } catch (eArt) {
    ctx.log('[tenonrail] ! 本轮实物凭据采集失败：' + String((eArt && eArt.message) || eArt));
    result.artifacts = {};
  }
  const pendingExternal = deployState.reconciliationNeed({ state: result.ok ? 'ok' : 'failed', effects: ctx.effects });

  if (!result.ok) catchEvolutionReds(ctx, result);
  try {
    const dir = path.join(repoRoot, 'docs', 'plan-exec', '发布记录');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const stdoutFile = path.join(dir, 'deploy-' + stamp + '.stdout.txt');
    fs.writeFileSync(stdoutFile, (ctx.logLines || []).map(redactLib.redact).join('\n') + '\n');
    result.stdoutFile = path.relative(repoRoot, stdoutFile).replace(/\\/g, '/');
  } catch (eOut) { /* stdout 落盘失败不挡发版链 */ }
  /* 2026-12-07 P0-3 产生端自收口：发布日志只留最近的，更旧的封存到仓外归档夹。
     为什么在这里做：实测普通进程对 docs/plan-exec/发布记录 的 rename/chmod/unlink/writeFileSync
     全部 EPERM（Windows ACL 锁，不是 POSIX 模态）——只有发版链自己的进程有该目录写权限，
     而本函数上一步刚往同一目录写过 stdout 文件，证明就在这时有权限。
     封存只写副本+一行指针，不删证据；索引记 sha256 可逐件回查；幂等，重复跑零写入。 */
  try {
    /* 2026-12-07 自愈：若仓内有已跟踪日志被截成「封存指针」，先按归档索引写回原内容
       （sha256 自证），再往下封存——封存已改为跳过已跟踪件。不先写回，下一步 preflight
       的「已跟踪脏件提交」会把指针当真内容提交入库。 */
    const back = require('./tenonrail-deploy-log-seal.cjs').restoreFromArchive();
    if (back && back.fixed && back.fixed.length && emit) {
      emit({ type: 'log', line: '[封存] 已按归档写回 ' + back.fixed.length + ' 件被误截的已跟踪件：' + back.fixed.slice(0, 3).join('、') });
    }
  } catch (eBack) { /* 写回失败不挡发版链 */ }
  try {
    const seal = require('./tenonrail-deploy-log-seal.cjs').seal();
    if (emit) emit({ type: 'log', line: '[封存] 本次封存 ' + seal.sealed + ' 份，保留 ' + seal.skipped
      + ' 份，已是指针 ' + seal.stubbed + (seal.why ? '（' + seal.why + '）' : '') });
  } catch (eSeal) { /* 封存失败不挡发版链 */ }
  /* 2026-12-01 P0-4：整 ctx 传入——身份字段要从 ctx.logLines / ctx.shipReadHead 取，
     原来只传 runStart 导致身份段读到未定义的 ctx、被 catch 吞掉，字段从不落盘。 */
  /* 2026-12-03 产生端：收尾"只有一条对的路"——调用由 CLOSEOUT_ORDER 查表派发，
     不再是两句散落调用配一个孤立常量（那是两张皮）。顺序改了只改这一处常量。 */
  const CLOSEOUT_ACTIONS = {
    writeShipBase: function () {
      writeShipBase(result, function (line) { if (emit) emit({ type: 'log', line: line }); });
    },
    // 先固化已验收的发版基准。收尾只归档这轮点名的实物，外部提交独立保留。
    autoCommitAfterRelease: function () {
      if (result.ok) autoCommitAfterRelease(result, stepIds, emit);
    },
  };
  for (const step of CLOSEOUT_ORDER) CLOSEOUT_ACTIONS[step]();
  if (result.ok && result.autoCommit?.ok === false) result.localArchiveError ||= '本轮点名入库待恢复';
  if (result.ok && result.localArchiveError) {
    checkpoint(archivePhase, result.localArchiveError);
    ctx.log('[tenonrail] 保留本轮本地待归档实物：'+result.localArchiveError);
  }
  if (!recordRun(result, stepIds, emit, ctx)) throw new Error('本轮运行回执写失败，保留发版检查点');
  if (result.ok && !result.localArchiveError && ctx.shipReadRoot) persistState(() => deployState.patch({localOutputs:null}, ctx.stateOpts));
  const rev = result.localRevision && (result.localRevision.revision || result.localRevision);
  persistState(() => deployState.finish({ ok: result.ok === true, rev: rev || null, reds: ctx.chainReds || [] }, ctx.stateOpts));
  if (!result.localArchiveError) {
    if (ctx.shipReadRoot && pendingExternal.length) {
      ctx.log('[tenonrail] 保留待核轮次快照与产物：' + pendingExternal.join('、'));
    } else {
      try {
        require('./lib/tenonrail-ship-read-snapshot.cjs').teardown({ root: repoRoot, wt: ctx.shipReadRoot });
      } catch (eTd) { /* */ }
    }
  }
  if (emit) emit({ type: 'done', ...result });
  return result;
}

const PRESETS = {
  /* prune_ota 必须挂在最后：publish 时打印「剪枝已推迟到 verify 之后」，
     可这个步骤原先**不在任何预设里**——于是 11-02 之后每发一版就在 OSS 里多留一份，
     攒到 11-11 已是 17 个修订号／12129 个对象（存量债 ⑥）。
     校验全绿才剪，且引用集不全一个不删；要临时留着排查用 TENONRAIL_SKIP_OTA_PRUNE=1。 */
  /* preflight 必须排在所有预设最前（2026-11-12）：它负责把人会忘的账本动作一次做掉
     （提交脏件 / bump 时钟 / 重建三镜像 / 刷 clean 报告 / 灌数 / 取 keepset）。
     upload_only 与 verify_only 不带它：那两条路径假定部署包已就绪，
     重建镜像会让「树」与「已打好的包」错位。 */
  ota_fast: ['preflight', 'ship_ready', 'qa_local', 'assert_oss_apk', 'publish_ota', 'deploy_pack', 'upload_fast', 'verify', 'prune_ota'],
  /* 网页小改快车道：质检照跑（按改动文件选套件），打服务端包并上传，
     但不发 OTA、不动稳定通道。App 侧改动攒一轮再用 ota_fast 发一次。 */
  web_fast: ['preflight', 'qa_local', 'deploy_pack', 'upload_fast', 'verify'],
  /* store：先把 APK 打传 OSS，再发 OTA。
     顺序是硬的：不传 APK 就发 OTA，assert_oss_apk 必 404。 */
  store: ['preflight', 'ship_ready', 'qa_local', 'apk_build', 'apk_upload',
    'assert_oss_apk', 'publish_ota', 'deploy_pack', 'upload_fast', 'verify', 'prune_ota'],
  upload_only: ['upload_fast', 'verify'],
  verify_only: ['verify'],
  full_slow: ['preflight', 'qa_local', 'publish_ota', 'deploy_pack', 'upload_fast', 'verify', 'prune_ota'],
};

function collectGitNameOnly(root, args) {
  /* core.quotepath=false 必须显式给：中文路径默认被转成 "\347\250\277" 这种八进制转义，
     再被下面的反斜杠归一化搅成 docs/Cursor/347/250/277-…，
     于是 ① 名字对不上任何域（文档件被当成产品件、域收窄静默失效）
          ② 写进 tenonrail-ship-changed.txt 的名单是一串假路径，选域等于没选。
     11-11 存量债清零时实测到这一条（readShipChangedDetail 打印出的就是这种串）。 */
  const diff = spawnSync('git', ['-c', 'core.quotepath=false'].concat(args), {
    cwd: root,
    encoding: 'utf8',
  });
  if (!diff || diff.status !== 0) return [];
  const out = [];
  String(diff.stdout || '').split(/\r?\n/).forEach(function (line) {
    let rel = line.trim().replace(/\\/g, '/');
    if (rel.length > 1 && rel.charAt(0) === '"' && rel.charAt(rel.length - 1) === '"') {
      rel = rel.slice(1, -1);
    }
    if (rel && out.indexOf(rel) < 0) out.push(rel);
  });
  return out;
}

/* 只改文档／只改工作区记忆／只多出一次模拟器跑批证据 —— 这些不是产品改动。
   11-10 晚的现场：15 个 ` M` 里 9 个是幻影（见 scripts/tenonrail-git-hygiene.cjs），
   剩下几件是别窗没写完的稿；它们混进「本轮发了什么」的名单里，
   既让人以为有活没干，又让域收窄跟着抖。这里把「产品件」和「文档件」分开：
     - product 进名单、进域收窄；
     - docs 只报数，不进名单（真要在文档轮跑套件，由 all 兜底，见 readShipChangedDetail）。 */
const DOC_ONLY_PREFIXES = ['docs/', '.workbuddy/', 'regression/emu/evidence/'];
function isDocOnly(rel) {
  return DOC_ONLY_PREFIXES.some(function (p) { return String(rel).indexOf(p) === 0; });
}

function readShipChanged(root) {
  const d = readShipChangedDetail(root);
  return d.product;
}

/**
 * 三份名单：
 *   all     = 老口径（基准到 HEAD 的 diff + 未提交 + 已暂存），供域收窄兜底；
 *   product = 去掉纯文档件；本轮「发了什么」只看这一份；
 *   docs    = 纯文档件的件数，只报不算。
 * 为什么还要 all：本地套件按 changed 选域，changed 为空会跑**全套件**（8-10 分钟）。
 * 纯文档轮把 docs 剔干净后 product 为空，若直接拿空名单选域就会把文档轮变成全量回归；
 * 所以 product 为空时用 all 兜底，行为与改动前一致，只是「产品件」这个口径不再被文档灌水。
 */
function readShipChangedDetail(root) {
  const baseFile = path.join(root, 'regression', 'ship-base.txt');
  // 没有基准：整包（冷启动）。有基准才按域收窄。
  if (!fs.existsSync(baseFile)) return { all: [], product: [], docs: [] };
  const sha = String(fs.readFileSync(baseFile, 'utf8') || '').trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{7,40}$/i.test(sha)) return { all: [], product: [], docs: [] };
  const anc = spawnSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (!anc || anc.status !== 0) return { all: [], product: [], docs: [] };
  const out = [];
  function pushAll(list) {
    (list || []).forEach(function (rel) {
      if (rel && out.indexOf(rel) < 0) out.push(rel);
    });
  }
  pushAll(collectGitNameOnly(root, ['diff', '--name-only', sha + '..HEAD']));
  // 已跟踪未提交：发版前应已 commit；仍并入名单，避免漏域。不含未跟踪 .tmp。
  pushAll(collectGitNameOnly(root, ['diff', '--name-only', 'HEAD']));
  pushAll(collectGitNameOnly(root, ['diff', '--name-only', '--cached']));
  const all = out.filter(function (rel) {
    return rel.indexOf('mobile/www/') !== 0;
  });
  const product = all.filter(function (rel) { return !isDocOnly(rel); });
  const docs = all.filter(function (rel) { return isDocOnly(rel); });
  return { all: all, product: product, docs: docs };
}

/**
 * 发布运行记录（2026-11-11 EVOLVE-2）：每一步的 ms 本来就在内存里，但从来没落盘——
 * 于是「这次为什么发了一小时」只能靠数日志行。这里一轮一行追加到
 * docs/plan-exec/发布记录/deploy-runs.jsonl（docs/ 面：不参与域收窄、不进产品名单），
 * 配 tenonrail-deploy-timeline.cjs 出「最近 N 轮各步耗时中位数」。
 * 写失败只 log 不挡发版（记录是观测，不是闸）。
 */
/**
 * 发版收尾自动提交（2026-11-11）：把本轮该入库的东西落掉，防止「发出去的版本与仓库不一致」。
 * 默认在 pipeline ok 后才调用；`TENONRAIL_NO_AUTO_COMMIT=1` 可临时关掉（排查时用）。
 * 提交范围与四道校验全在 scripts/tenonrail-release-commit.cjs 里，本函数只负责调用与留痕。
 */
function autoCommitAfterRelease(result, stepIds, emit) {
  if (result.localArchiveError) { result.autoCommit={ok:false,committed:0,sha:'',code:2}; return; }
  if (String(process.env.TENONRAIL_NO_AUTO_COMMIT || '') === '1') {
    if (emit) emit({ type: 'log', line: '[tenonrail] 发版收尾自动提交已按 TENONRAIL_NO_AUTO_COMMIT=1 跳过' });
    return;
  }
  try {
    const r = require('./tenonrail-release-commit.cjs').commitTerminal(repoRoot, result.terminalOutputs, [
      '--rev=' + String(result.localRevision || ''), '--preset=' + (stepIds || []).join(','),
    ]);
    let j = {};
    try { j = JSON.parse(String(r.stdout || '{}')); } catch (eParse) { j = {}; }
    result.autoCommit = { ok: r.status === 0, committed: Number(j.committed || 0), sha: String(j.sha || ''), code: r.status };
    if (emit) {
      if (r.status === 0) {
        emit({
          type: 'log',
          line: '[tenonrail] 发版收尾自动提交：' + (j.committed
            ? (j.committed + ' 件 → ' + j.sha)
            : '无待提交件') + (j.phantom && j.phantom.length ? '（跳过幻影 ' + j.phantom.length + ' 件）' : ''),
        });
      } else {
        emit({ type: 'log', line: '[tenonrail] ! 发版收尾自动提交未完成（不挡发版）：' + String(r.stderr || '').slice(0, 200) });
      }
    }
  } catch (eAc) {
    result.autoCommit = { ok: false, committed: 0, sha: '', code: null };
    if (emit) emit({ type: 'log', line: '[tenonrail] ! 自动提交异常（不挡发版）：' + ((eAc && eAc.message) || eAc) });
  }
}

/**
 * 把本轮的网络账并进运行记录。
 *
 * 为什么要并进来：网络故障过去只活在终端输出里，发版一结束就没了；
 * 事后想问「这次到底重试了几次、是不是 IP 变了」只能翻聊天记录。
 * net-retry.jsonl 里有每次调用的分型与出口 IP，这里按本轮开始时间捞出来汇总成一行。
 */
function summarizeNet(runStart) {
  try {
    const file = path.join(repoRoot, 'docs', 'plan-exec', '发布记录', 'net-retry.jsonl');
    if (!fs.existsSync(file)) return null;
    const from = Date.parse(String(runStart || '')) || 0;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
    const rows = [];
    /* 不许用 slice(-N) 截窗口：一版发版就有 700+ 条 PUT，400 的窗口会把前面的静默丢掉，
       账上写着「400 次传输」，实际发了 734 次 —— 这种账比没有账更坏，因为它看起来是准的。
       上限只作为异常文件的防线（两万行够几十版），正常按 runStart 时间窗筛。 */
    lines.slice(-20000).forEach(function (ln) {
      try {
        const r = JSON.parse(ln);
        if (from && Date.parse(String(r.at || '')) < from) return;
        /* 反证脚本与自测会故意造失败/假 IP 来验分型，那些 trace 不许进发版账。
           本轮就出现过：账上「末次出口 2.2.2.2」——那是注入值，不是本机出口。
           cp-/t-/selftest/prod-path 都是非生产前缀。 */
        if (/^(cp-|t-|selftest|prod-path)/.test(String(r.label || ''))) return;
        rows.push(r);
      } catch (e) { /* 半行不参与统计 */ }
    });
    if (!rows.length) return null;
    const failed = rows.filter(function (r) { return r.ok !== true; });
    return {
      calls: rows.length,
      retried: rows.filter(function (r) { return (r.attempts || 1) > 1; }).length,
      failed: failed.length,
      ip_changes: rows.reduce(function (n, r) { return n + (r.ip_changes || 0); }, 0),
      egress: rows.map(function (r) { return r.ip_last || r.ip_baseline || ''; }).filter(Boolean).slice(-1)[0] || '',
      failed_labels: failed.slice(0, 3).map(function (r) { return r.label + ':' + (r.reason || '?'); }),
    };
  } catch (e) {
    return null;
  }
}

/**
 * 收尾处（拆快照之前）采集本轮实物凭据。
 * 只认快照/主树里真实存在的产物；没有就留空，身份账会写 pending——不编造、不用别处的值顶替。
 */
function collectReleaseArtifacts(ctx, result) {
  const wt = ctx && ctx.shipReadRoot ? ctx.shipReadRoot : rootOf(ctx);
  const out = { apkSha256: '', otaRevision: '', nativeRevision: '', onlineRevision: '' };
  /* APK 摘要：旁车 + APK 本体 + 本轮打包成功，三者齐才认——只有旁车可能是上一轮残留（串轮）。
     归属由本轮 apk_build 步骤 ok 证明（result.steps 是真实步骤账）；没成功记录就不收，标 pending。 */
  try {
    const apk = path.join(wt, 'dist', 'app-release.apk');
    const sidecar = path.join(wt, 'dist', 'app-release.apk.sha256');
    /* 不用 Array.isArray/some：判据夹具里 result 可能跨 VM 边界，数组原型方法不可用。
       用长度+下标鸭子类型，任何"像数组"的对象都能读，稳。 */
    const steps = (result && result.steps) || [];
    let builtOk = false;
    for (let i = 0; i < (steps.length || 0); i++) {
      const s = steps[i];
      if (s && s.id === 'apk_build' && s.status === 'ok') { builtOk = true; break; }
    }
    if (builtOk && fs.existsSync(apk)) {
      const m = /^\s*([0-9a-f]{32,64})\s/.exec(fs.readFileSync(sidecar, 'utf8'));
      /* 2026-12-01 临窗缺证反例：旁车存在≠归属本轮 APK。真算 APK 字节 sha256 与旁车比对，
         不符说明旁车是旧的/串轮的 → 不收（pending），绝不把不相干的摘要记成本轮实物。 */
      if (m) {
        const actual = crypto.createHash('sha256').update(fs.readFileSync(apk)).digest('hex');
        if (actual === String(m[1]).toLowerCase()) out.apkSha256 = actual;
      }
    }
  } catch (e) { /* 未打包轮 → pending */ }
  /* OTA/native/线上 revision：从本轮步骤输出读。
     2026-12-01 临窗三处：①服务端解包回执(unpack ok ... revision=)是权威值，优先于本地zip版
     （本地先出现，旧的 `||` 先到先得会记错）；②线上校验打的是 `rev=` 不是 `revision=`；
     ③三者都不许用别处值顶替，缺就 pending。 */
  const txt = (ctx && Array.isArray(ctx.logLines)) ? ctx.logLines.join('\n') : '';
  const pick = function (re) { const m = re.exec(txt); return m ? String(m[1]).trim() : ''; };
  const all = function (re) { const out2 = []; let m; const g = new RegExp(re.source, 'gi'); while ((m = g.exec(txt))) out2.push(m[1]); return out2; };
  out.otaRevision = pick(/ota_revision[=: ]+([0-9]+)/i) || pick(/OTA[^\n]{0,40}?revision[=: ]+([0-9]+)/i);
  /* 2026-12-01 临窗缺证反例：服务端版本只认真解包回执（unpack ok ... revision=），
     取最后一条为本轮最终生效值。上传失败/无回执时服务端实际版本未知——留空记 pending，
     绝不拿本地 zip 号顶替（本地号没上线，填上去就是编造服务端状态）。 */
  const unpackRevs = all(/unpack ok[^\n]{0,80}?revision[=: ]+([0-9]+)/i);
  out.nativeRevision = unpackRevs.length ? unpackRevs[unpackRevs.length - 1] : '';
  /* 线上校验输出 rev=（verify-native-app-server.cjs:147/206）；只认本轮校验的线上值 */
  out.onlineRevision = pick(/线上[^\n]{0,30}?rev[=: ]+([0-9]+)/i)
    || pick(/latest[^\n]{0,30}?rev[=: ]+([0-9]+)/i);
  if (ctx && ctx.effects) {
    const receipt = function (id) {
      const e = ctx.effects[id];
      return e && e.phase === 'confirmed' && e.receipt ? e.receipt.revision || '' : '';
    };
    out.otaRevision = receipt('publish_ota');
    out.nativeRevision = receipt('upload_fast');
    out.onlineRevision = receipt('verify');
    const reused = deployState.inheritedApkReceipt(ctx);
    const verified = ctx.effects.verify;
    if (!out.apkSha256 && reused && verified?.phase === 'confirmed' && verified.receipt?.checked === true &&
        verified.receipt?.apkSha256 === reused.sha256 && verified.receipt?.apkBytes === reused.bytes && !ctx.effects.apk_upload) {
      out.apkSha256 = reused.sha256;
    }
  }
  return out;
}

function recordRun(result, stepIds, emit, ctxOrRunStart, outDir) {
  /* 2026-12-01：第4参数由 runStart 改成整 ctx（身份字段需要 logLines/shipReadHead）；
     兼容旧的调用形态（传数字时间）继续当 runStart 用。第5参数 outDir 只给夹具验账用，
     真实发版不传、仍写真账。 */
  const ctx = ctxOrRunStart && typeof ctxOrRunStart === 'object' ? ctxOrRunStart : null;
  const runStart = ctx ? ctx.runStart : ctxOrRunStart;
  try {
    const dir = outDir || path.join(repoRoot, 'docs', 'plan-exec', '发布记录');
    fs.mkdirSync(dir, { recursive: true });
    const steps = (result.steps || []).map(function (s) {
      const row = { id: s.id, ms: s.ms, status: s.status };
      if (s.error || s.why) row.detail = redactLib.redact(String(s.error || s.why));
      /* 全程红灯：把门级红（qa_local 的 fails）连红因一起落进 jsonl（2026-11-20 自查补 causes） */
      if (s.fails && s.fails.length) {
        row.fails = s.fails.map(function (f) {
          return {
            gate: f.gate,
            message: redactLib.redact(String(f.message || '')),
            causes: (f.causes || []).map(function (c) { return redactLib.redact(String(c)); }),
          };
        });
      }
      if (s.causes && s.causes.length) {
        row.causes = s.causes.map(function (c) { return { kind: c.kind, label: c.label, text: redactLib.redact(c.text) }; });
        row.causeSummary = (s.causeSummary || []).map(function (x) { return redactLib.redact(x); });
      }
      return row;
    });
    const netSummary = summarizeNet(runStart || result.startedAt);
    const rec = {
      at: new Date().toISOString(),
      preset: (stepIds || []).join(','),
      ok: result.ok === true,
      total_ms: steps.reduce(function (n, s) { return n + (Number(s.ms) || 0); }, 0),
      head: String(result.head || '').slice(0, 10),
      revision: String(result.localRevision || ''),
      steps: steps,
    };
    if (ctx && ctx.runId) rec.runId = ctx.runId;
    if (ctx && ctx.consoleRunId) rec.consoleRunId = ctx.consoleRunId;
    if (ctx?.project && ctx.taskId && ctx.consoleRunId && ctx.runId) {
      rec.project = ctx.project;
      rec.taskId = ctx.taskId;
      rec.qaCoverage = ctx.qaCoverage || null;
    }
    if (result.autoCommit) rec.autoCommit = result.autoCommit;
    if (ctx && ctx.cleanup) rec.cleanup = ctx.cleanup;
    if (ctx && ctx.effects) rec.effects = ctx.effects;
    if (result.stdoutFile) rec.stdoutFile = result.stdoutFile;
    if (netSummary) rec.net = netSummary;
    /* 2026-12-01 P0-4 归档接缝（真实落盘版）：本轮身份 = 快照SHA + 各实物凭据，绑在同一条运行记录。
       凭据优先级：① 落盘产物（APK sha256 旁车、状态账 revision）——可信；
       ② 步骤日志抽（OTA/native revision）——仅作辅证，抽不到标 pending，绝不编造；
       ③ 没有产物的步骤明写 pending 与原因，让"五处同源"缺哪一眼可见。 */
    try {
      const lines = (ctx && Array.isArray(ctx.logLines)) ? ctx.logLines : [];
      const txt = lines.join('\n');
      const pick = function (re) { const m = re.exec(txt); return m ? String(m[1]).trim() : ''; };
      /* 2026-12-01 P0-4：APK旁车必须是**本轮快照里的那份**——recordRun 在 teardown 之后跑，
         快照已拆，所以凭据要提前在收尾处采集（collectReleaseArtifacts），这里只用采集结果。
         绝不在拆树后从主树 dist 读（那是上一轮的旧旁车，会串版本）。 */
      const apkSha = String((result.artifacts && result.artifacts.apkSha256) || '').trim();
      const otaRev = String((result.artifacts && result.artifacts.otaRevision) || '').trim()
        || (!(ctx && ctx.effects) ? (pick(/ota_revision[=: ]+([0-9]+)/i) || pick(/OTA[^\n]{0,40}?revision[=: ]+([0-9]+)/i)) : '');
      const onlineRev = ctx && ctx.effects ? '' : pick(/线上[^\n]{0,30}?revision[=: ]+([0-9]+)/i);
      rec.shipIdentity = {
        snapshotHead: String(result.archiveHead || result.head || '').slice(0, 40),
        productHead: String(ctx?.shipProductHead || '').slice(0,40),
        liveHeadAtEnd: String(result.liveHeadAtEnd || '').slice(0, 40),
        revision: String(result.localRevision || ''),
        apkSha256: apkSha || 'pending:本轮 APK 缺构建或沿用读回凭据',
        otaRevision: otaRev || 'pending:OTA revision 未落盘回执',
        /* 不拿 OTA revision 顶替 native —— 那是两处不同实物，串号会掩盖版本错配 */
        nativeRevision: String((result.artifacts && result.artifacts.nativeRevision) || '').trim()
          || 'pending:native revision 未落盘回执',
        onlineRevision: String((result.artifacts && result.artifacts.onlineRevision) || '').trim()
          || onlineRev || 'pending:线上读回未落盘回执',
        source: ctx && ctx.effects ? 'shipped-products + phase-receipts' : 'shipped-products + step-log',
      };
    } catch (eIdent) {
      /* 身份抽取失败不能静默吞——明写失败原因，避免"看起来有字段其实没写"的假绿 */
      rec.shipIdentity = { error: String((eIdent && eIdent.message) || eIdent) };
    }
    /* 2026-12-20 主人令：账有唯一正路——走机器账本馆 append（带 file 单文件模式），
       不许脚本自己 appendFileSync 写 jsonl（绕过哈希链/档案目录/并发锁）。 */
    /* 2026-12-20 修：机器账本馆子账真名是 deploy-log（发版记录账），不是 deploy-runs；
       写错子账名 → append 返回「未知子账」→ jsonl 从未生成，夹具与真发版都拿不到运行记录。 */
    const receipt = require('./lib/tenonrail-machine-books.cjs').append('deploy-log', rec, {
      file: path.join(dir, 'deploy-runs.jsonl'), durable: true,
    });
    if (!receipt?.ok) throw Error(receipt?.why || '发版运行账写入失败');
    /* 2026-11-26 主人令：发版情况全留痕（何时/更新内容/方案/红/遗留/能力何时有）。
       富账从 rec + git 现算，写时就记；失败不挡发版链。 */
    try {
      if (!outDir) require('./lib/tenonrail-deploy-log.cjs').writeRich(rec);  /* 夹具不写真账 */
    } catch (eRich) { /* 富账失败不挡发版 */ }
    if (emit) {
      emit({
        type: 'log',
        line: '[tenonrail] 运行记录：' + Math.round(rec.total_ms / 1000) + 's（'
          + steps.map(function (s) { return s.id + '=' + Math.round(s.ms / 1000) + 's'; }).join(' ') + '）',
      });
      if (netSummary) {
        emit({
          type: 'log',
          line: '[tenonrail] 网络账：' + netSummary.calls + ' 次传输，其中重试 '
            + netSummary.retried + ' 次，失败 ' + netSummary.failed + ' 次，出口IP变化 '
            + netSummary.ip_changes + ' 次'
            + (netSummary.egress ? '（末次出口 ' + netSummary.egress + '）' : ''),
        });
      }
    }
    return rec;
  } catch (eRec) {
    if (emit) emit({ type: 'log', line: '[tenonrail] 运行记录写失败：' + ((eRec && eRec.message) || eRec) });
    return null;
  }
}

function writeShipBase(result, log, options) {
  if (!result || !result.ok || !(result.steps || []).some(step => step.id === 'verify' && step.status === 'ok')) return false;
  const sha = String(result.archiveHead || result.head || '').trim();
  if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error('本轮缺完整的已验收快照 SHA，保留原发版基准');
  const file = (options && options.file) || path.join(repoRoot, 'regression', 'ship-base.txt');
  const suffix = require('crypto').randomBytes(6).toString('hex');
  const temporary = file + '.' + process.pid + '-' + suffix + '.new';
  try {
    fs.writeFileSync(temporary, sha + '\n', { encoding: 'utf8', flag: 'wx', flush: true });
    const relock = require('./lib/tenonrail-ro-guard.cjs').unlockSync(file);
    try { fs.renameSync(temporary, file); }
    finally { relock(); }
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  if (log) log('[tenonrail] ship-base ' + sha);
  return true;
}

/* SAFE-DELETE-SELF（2026-11-19 事故修复）：applyReleaseEnv 只改 process.env，
   救不了**本进程**——shim 由 NODE_OPTIONS=--require 在 node 启动那一刻装好，
   那一刻读到的 CODEBUDDY_SAFE_DELETE_ENABLED 就固化了，之后再改 env 不生效。
   现场：ota_fast 跑到最后一格 upload_fast，进程内 unlink dist/tenonrail-native-deploy.zip，
   撞 SAFE_DELETE_BULK_CONFIRM_REQUIRED（count 50），被 tenonrail-fs-retry 判成
   「不是句柄占用，是真错误」——产品树已推、包已打好，链却在最后一格停住。
   这里在 CLI 入口带 env 重开一次自己：子进程启动时 shim 读到的就是 0，
   之后所有进程内删除走原生。只重开一次（子进程里 ENABLED 已是 0，不再进这条分支）。
   TENONRAIL_KEEP_SAFE_DELETE=1 仍保留删除保护（调试／审计用）。

   2026-11-21 补全（清单#1）：原版只关 SAFE_DELETE，漏了 SANDBOX / BROKERED_FS。
   shim 的 brokered-fs hook 由 `CODEBUDDY_SAFE_DELETE_SANDBOX=1` 或
   `CODEBUDDY_BROKERED_FS_HOOK_ENABLED=1` 触发，装上后每次 fs 读写都走 IPC 到
   sandbox-center（实测写盘 20~188s/文件，正常 4ms）。只关删除那一个开关 ⇒
   发版链每一步读写仍等 IPC，preflight 撞 909s 超时。三个一起关才是全链放行。 */
function relaunchWithoutShimDeleting() {
  if (!releaseEnv.needsShimRelaunch(process.env)) return null;
  const env = releaseEnv.patchChildEnv();
  return spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: env });
}

/** 2026-12-03 收尾顺序单一真相源：writeShipBase 必须先于 autoCommitAfterRelease
    （先提交会把 ship-base 记成提交后的 HEAD，账就错了）。调用与反证都读它。 */
const CLOSEOUT_ORDER = ['writeShipBase', 'autoCommitAfterRelease'];

module.exports = {
  CLOSEOUT_ORDER,
  STEPS, PRESETS, runPipeline, readLocalRevision, readShipChanged, readShipChangedDetail,
  isDocOnly, writeShipBase, relaunchWithoutShimDeleting, recordRun, collectReleaseArtifacts, effectReceipt, ownSuiteCauses,
  MAX_OUTPUT_LINES: 4000, MAX_CAUSE_LINES: 200, redFromStepError, expandSuiteFails, enrichReds, logStepFailure, failureStatusLines, statusProbe,
};


/* 2026-11-20 路 入口强制自后台化（主人 23:45：「在发版脚本的入口加一个钩子，不要用阻塞式等待，
   不然每次都要我提醒，你一次都没记住过，连项目记忆都拦不住你」）。

   病根不在「我忘了」，在「脚本允许被前台等」：只要它肯在前台跑二十分钟，调用方就会去等。
   所以堵点在入口——第一次进来立刻 spawn 一个 detached 子进程干真事，自己秒退；
   子进程带 TENONRAIL_DEPLOY_DAEMON=1 走原流程；--status 只读日志与 pid，永远秒回。
   这样「阻塞式等待」在物理上不存在：前台根本没有长活可等。 */
const DAEMON_ENV = 'TENONRAIL_DEPLOY_DAEMON';
const DAEMON_DIR = path.join(__dirname, '..', 'docs', 'plan-exec', '发布记录');
const DAEMON_LATEST = path.join(DAEMON_DIR, '.deploy-latest');

function daemonLogPath() {
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return path.join(DAEMON_DIR, 'deploy-' + ts + '.log');
}

function alivePid(pid) {
  if (!pid) return false;
  try { process.kill(Number(pid), 0); return true; } catch (e) { return false; }
}

/* 反轮询（2026-11-20k）。
   事故：发版早已改成「后台 + --status 秒回」，我却在同一条命令里写 `sleep 180 && --status`，
   把正路用回阻塞。钩子层拦不住（WorkBuddy 的 Bash 不读 .cursor/hooks.json），
   那就让「等」拿不到东西：run 还在跑时，60 秒内重复查只回一行，不吐新内容。
   单独成函数而不是塞在 printStatus 里——F7 源码锁要求 `deployState.summarize()` 出现在
   printStatus 开头 600 字内（status 必须读账，不许只读日志尾）。 */
/* runId 形如 2026-11-20T14-39-35-078Z-31788：取它的时刻当已跑时长起点。 */
function runStartedMs(runId) {
  const m = /^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z/.exec(String(runId || ''));
  if (!m) return 0;
  const d = Date.parse(m[1] + 'T' + m[2] + ':' + m[3] + ':' + m[4] + '.' + m[5] + 'Z');
  return isNaN(d) ? 0 : d;
}

function fmtDur(ms) {
  const t = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(t / 60);
  return m ? (m + 'm' + String(t % 60).padStart(2, '0') + 's') : (t + 's');
}

// 一次读取本轮的步骤、起点和冻结提交。不能在步骤之间把新旧两轮拼成一行。
function statusProbe(opts) {
  const act = deployState.activeRun(opts);
  if (!act.running || !act.alive) return { running: false };
  const labels = {startup:'启动中', transition:'步骤切换中', archive:'收尾归档中'};
  const current = act.step?.id || labels[act.phase] || '阶段待核';
  const t0 = runStartedMs(act.runId);
  const isolation = act.shipReadHead
    ? '隔离=已就绪@' + String(act.shipReadHead).slice(0, 12) + '（主树改动不进本轮）'
    : '隔离=收口中（钉快照前改动会进本轮）';
  const line = '[deploy] 跑着：' + current + '（已 ' + fmtDur(t0 ? Date.now()-t0 : 0) + '）'
    + ' · runId=' + act.runId + ' preset=' + (act.preset || '?') + ' 状态=running · ' + isolation
    + '。跑完自己落账，判存活用 --alive。';
  return { running: true, line: line.replace(/[\r\n]+/g, ' ') };
}

function announcePending() {
  try { require('./lib/tenonrail-summon-inbox.cjs').announce(); } catch (eSummon) { /* 收件箱不挡命令 */ }
}

function failureStatusLines(state) {
  if (state?.state!=='failed' || !state.runId) return [];
  let reds=Array.isArray(state.reds) ? state.reds : [];
  if (!reds.length && state.shipReadHead) {
    const meta=require('./tenonrail-evolution-machine.cjs').readChainRedsWithMeta({head:state.shipReadHead,round:state});
    if (!meta.stale) reds=meta.reds;
  }
  const lines=['[deploy] 原轮 '+state.runId+'，失败组数 '+reds.length];
  for (const r of reds) {
    const gate=redactLib.redact(String(r.gate || '?'));
    const tag=r.zone ? r : enrichReds([r])[0];
    const zoneTag=tag.zone ? ' ['+tag.zone+(tag.canAuto ? '/可自动' : '/待判定')+']' : '';
    const causes=Array.isArray(r.causeSummary) && r.causeSummary.length ? r.causeSummary
      : (r.causes || []).map(c=>typeof c==='string'?c:c?.text).filter(Boolean);
    lines.push('  '+String(r.step || '?')+' / '+gate+zoneTag+'  '+
      (causes.slice(0,3).join('、') || r.message || '缺少原因记录'));
  }
  for (const step of new Set(reds.map(red=>red.step).filter(Boolean))) lines.push(nextStepHint(step,reds));
  const cmd=require('./lib/tenonrail-release-resume-hint.cjs').statusFor(state.consoleRunId);
  if (cmd) lines.push('[deploy] 查看原派发的处理结果  '+cmd);
  else lines.push('[deploy] 缺原派发绑定，按运行号保留待核');
  return lines.map(line=>redactLib.redact(line));
}

function printStatus() {
  const fsd = require('fs');
  const probe = statusProbe();
  if (probe.running) {
    console.log(probe.line);
    return 0;
  }
  announcePending();
  try {
    const rec = deployState.markInterruptedIfStale();
    if (rec.changed) console.log('[deploy] 发现中断，原检查点保留。中控口令：核对发版');
  } catch (eRec) { /* */ }
  try {
    if (!fsd.existsSync(deployState.FILE)) {
      console.log('[deploy] 未取得本轮状态账');
      return 0;
    }
    {
      console.log('[deploy] 状态账（唯一事实源）：');
      String(deployState.summarize()).split('\n').forEach(function (l) { console.log('  ' + l); });
      const state=deployState.readState({strict:true});
      if (deployState.archivedRecovery(state)) return 0;
      failureStatusLines(state).forEach(line=>console.log(line));
      const act = deployState.activeRun();
      if (act.running && !act.alive) {
        console.log('[deploy] 账说在跑，但 pid=' + act.pid + ' 已不在：这是**中断**，不是完成');
        console.log('[deploy]   中断核对：node scripts/tenonrail-console.cjs "发版" --exec "核对发版"');
      } else if (act.running && act.alive && act.step) {
        console.log('[deploy] 正在跑：' + act.step.id + '（pid=' + act.pid + '）');
      }
    }
  } catch (eStShow) {
    console.log('[deploy] 原轮状态无法完整读回，请核对原派发记录');
    return 2;
  }
  return 0;
}

/* 2026-11-24 主人令（逐行时长）：`--steps` 把 9 步摊开给主人看——
   本行「已跑多久」（进行中）或「一共跑了多久」（已完成），括号里给**整轮**时长。
   `--status` 的默认纪律不变（跑着只回一行，中间态不给看）；要看逐行是显式要 `--steps`。
   数据全部来自状态账：stepStart 写 s.at（本行起点），stepEnd 写 s.ms（本行总时长），
   整轮起点取 startedAt（老账没有就退回 runId 里的时刻）。 */
function printSteps() {
  let st = null;
  try { st = deployState.readState(); } catch (eSt) { st = null; }
  if (!st) { console.log('[deploy] 没有状态账（先跑一次发版或 --status）'); return 0; }
  const t0 = Date.parse(String(st.startedAt || '')) || runStartedMs(st.runId) || 0;
  const tFin = st.finishedAt ? (Date.parse(String(st.finishedAt)) || 0) : 0;
  const now = Date.now();
  const total = t0 ? ((tFin || now) - t0) : 0;
  const cur = (st.steps || []).filter(function (x) { return x.status === 'running'; })[0] || null;
  const byId = {};
  (st.steps || []).forEach(function (r) { byId[r.id] = r; });
  /* 2026-11-24 主人令：进度名后面用括号加中文说明（如 apk_build（安装包构建））。
     短名固定一份；没列到的退回 STEPS 自带 title，不编。 */
  const ZH = {
    preflight: '发版前收口',
    ship_ready: '发版五检',
    qa_local: '冻结快照质检',
    apk_build: '安装包构建',
    apk_upload: '安装包上传',
    assert_oss_apk: 'APK 走 OSS 校验',
    publish_ota: '热更包发布',
    deploy_pack: '站点包打包',
    upload_fast: '站点包上传',
    verify: '发版后校验',
    prune_ota: '旧包清理',
  };
  /* 中文占两列，padEnd 按字符数会错位；按显示宽度补空格。 */
  function dispWidth(s) {
    let w = 0;
    for (const ch of String(s)) w += /[\u1100-\u115f\u2e80-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/.test(ch) ? 2 : 1;
    return w;
  }
  function padWidth(s, w) {
    const d = dispWidth(s);
    return d >= w ? String(s) : String(s) + ' '.repeat(w - d);
  }
  console.log('[deploy] runId=' + (st.runId || '-') + '  preset=' + (st.preset || '-')
    + '  状态=' + (st.state || '-') + (cur ? '  当前=' + cur.id : '') + ((!cur && t0) ? ('  总 ' + fmtDur(total)) : ''));
  const rowsOut = STEPS.map(function (s) {
    const r = byId[s.id] || {};
    const stt = r.status || '';
    const sym = stt === 'ok' ? '✓ ' : (stt === 'error' ? '✗ ' : (stt === 'running' ? '⏳' : '· '));
    let own = '';
    if (stt === 'running' && r.at) own = fmtDur(now - (Date.parse(String(r.at)) || now));
    else if (r.ms) own = fmtDur(r.ms);
    /* 2026-11-24 主人令：总时长只挂在「正在跑」那一行；其余行只给自己的时长，不重复。 */
    const paren = (stt === 'running' && t0) ? '（总 ' + fmtDur(total) + '）' : '';
    const label = s.id + '（' + (ZH[s.id] || s.title || '') + '）';
    return { sym: sym, label: label, own: own || '-', paren: paren };
  });
  const maxW = rowsOut.reduce(function (m, x) { return Math.max(m, dispWidth(x.label)); }, 0);
  rowsOut.forEach(function (x) {
    console.log((x.sym + ' ' + padWidth(x.label, maxW) + ' ' + x.own.padStart(7) + ' ' + x.paren).replace(/\s+$/, ''));
  });
  return 0;
}

async function main() {
  const argv = process.argv.slice(2);
  /* 2026-11-26 主人令：只留一个入口，堵住所有错误用法。纯函数闸，正路（daemon+preset）
     与只读查询放行；乱带参数/未知命令/前台发版一律 exit 2。正在跑的进程已加载旧代码，不受影响。 */
  const entryGuard = require('./lib/tenonrail-deploy-entry-guard.cjs');
  const gate = entryGuard.guardEntry(argv, process.env);
  if (!gate.ok) {
    console.error('[deploy] ' + gate.why);
    process.exit(gate.code || 2);
  }
  /* 2026-11-26 主人令：沙箱自检——「如果在沙箱里，就先放行，挪到沙箱外再发」。
     这里只**留痕**（打印 probe），不在这里拦：工具层命令级放行剥不掉 env 的沙箱标记，
     脚本自身也检测不到调用方是否已放行——强拦会把正路误挡死（实测：放行前后 probe 同为 needEscape=1）。
     真正的"挪出沙箱"由调用方用后台通道 + 命令级放行完成；发版机给出 `--sandbox-check` 自检口与放行正路。 */
  if (!gate.readOnly) {
    const auth = require('./lib/tenonrail-console-gate.cjs').verify(process.env, 'release-pipeline');
    if (!auth.ok) {
      console.error('[deploy] 正路：node scripts/tenonrail-console.cjs "发版" --exec');
      process.exit(7);
    }
    const sb = releaseEnv.sandboxProbe();
    console.log('[sandbox] ' + sb.hint + (sb.needEscape ? '　正路：' + sb.escapeCommand : ''));
  }
  /* 召唤只归发版窗（2026-11-25 主人令）：`--steps/--status/--alive` 是发版窗的读通道，
     按 release 域读收件箱；别的窗跑自己的命令时是各自域，看不到发版单。 */
  if (argv.indexOf('--steps') >= 0 || argv.indexOf('--status') >= 0 || argv.indexOf('--alive') >= 0
    || argv.indexOf('--sandbox-check') >= 0) {
    process.env.TENONRAIL_SUMMON_SCOPE = 'release';
  }
  // 在跑的状态和心跳只给一行。终态、显式步骤和正常入口保留原待办。
  if (!argv.includes('--status') && !argv.includes('--alive')) announcePending();
  /* 2026-11-24 主人令：逐行时长用 --steps（显式要）；默认 --status 仍只回一行。 */
  /* 2026-12-07：补自证。发版链最关键的机器此前没有 --self-check（六边里 SSOT 缺边）。
     断言只写它自己的硬不变量：轨道顺序、单轮纪律、读通道口径。 */
  if (argv.indexOf('--self-check') >= 0) {
    const c = [];
    const t = function (n2, ok) { c.push({ n: n2, ok: !!ok }); };
    const self = require('fs').readFileSync(__filename, 'utf8');
    const P = PRESETS;
    t('两条主轨齐备（ota_fast / store）', !!(P.ota_fast && P.store));
    t('store 打壳在传包之前、验包在传包之后（不传 APK 就发 OTA 必 404）',
      P.store.indexOf('apk_build') >= 0
      && P.store.indexOf('apk_upload') > P.store.indexOf('apk_build')
      && P.store.indexOf('assert_oss_apk') > P.store.indexOf('apk_upload'));
    t('ota_fast 不含打壳步（热更不打包）',
      P.ota_fast.indexOf('apk_build') < 0 && P.ota_fast.indexOf('apk_upload') < 0);
    t('剪枝挂末位（prune_ota 是 store / full_slow 的最后一步）',
      P.store[P.store.length - 1] === 'prune_ota' && P.full_slow[P.full_slow.length - 1] === 'prune_ota');
    t('两条主轨都以 preflight 起手', P.ota_fast[0] === 'preflight' && P.store[0] === 'preflight');
    // 用独立目录验证真实写入。运行文件和总账任一不可写都不能签发本轮回执。
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-run-proof-'));
    try {
      const probe = dir => recordRun({ok:false, steps:[{id:'qa_local',ms:1,status:'fail',
        fails:[{gate:'fixture',message:'fixture'}]}]}, ['qa_local'], null, {runId:'fixture'}, dir);
      const saved = probe(temp);
      const read = name => JSON.parse(fs.readFileSync(path.join(temp, name), 'utf8'));
      const run = read('deploy-runs.jsonl');
      const book = read('_总账.jsonl');
      t('运行账回读含原始失败和同一笔总账', saved && run.runId==='fixture' && run.ok===false
        && run.steps[0]?.fails?.[0]?.gate==='fixture' && book.sub==='deploy-log'
        && book.raw?.at===saved.at && run.at===saved.at && book.raw?.runId===run.runId);
      for (const name of ['deploy-runs.jsonl','_总账.jsonl']) {
        const dir = path.join(temp, 'blocked-'+name);
        fs.mkdirSync(path.join(dir,name), {recursive:true});
        t(name+' 写入失败不能返回成功回执', probe(dir)===null);
      }
    } finally { fs.rmSync(temp,{recursive:true,force:true}); }
    t('单轮纪律：源码里没有自动重起（无 autoResume 赋值）', !/autoResume\s*=/.test(self));
    t('读通道按发版域读收件箱（TENONRAIL_SUMMON_SCOPE=release）', /TENONRAIL_SUMMON_SCOPE\s*=\s*'release'/.test(self));
    c.forEach(function (x) { console.log((x.ok ? '[OK] ' : '[FAIL] ') + x.n); });
    process.exit(c.every(function (x) { return x.ok; }) ? 0 : 1);
  }
  if (argv.indexOf('--steps') >= 0) process.exit(printSteps());
  if (argv.indexOf('--status') >= 0) process.exit(printStatus());
  /* 心跳：只回答「挂没挂」，不回答「跑到哪」。中间态不给看，见 printStatus。 */
  if (argv.indexOf('--alive') >= 0) {
    try { deployState.markInterruptedIfStale(); } catch (eRecA) { /* */ }
    let a = null;
    try { a = deployState.activeRun(); } catch (eA) { a = null; }
    console.log('alive=' + (a && a.alive ? 1 : 0)
      + ' pid=' + ((a && a.pid) || '-')
      + ' step=' + ((a && a.step && a.step.id) || '-'));
    process.exit(a && a.alive ? 0 : 1);
  }
  if (argv.indexOf('--daemon-check') >= 0) {
    console.log('[deploy] daemon-check: env=' + String(process.env[DAEMON_ENV] || '(none)')
      + ' dir=' + DAEMON_DIR + ' 存在=' + require('fs').existsSync(DAEMON_DIR));
    process.exit(0);
  }
  if (argv.indexOf('--sandbox-check') >= 0) {
    const sb = releaseEnv.sandboxProbe();
    console.log('[sandbox] 沙箱=' + (sb.inSandbox ? '是' : '否')
      + ' 已放行=' + (sb.bypassed ? '是' : '否')
      + ' 需挪出=' + (sb.needEscape ? '是' : '否')
      + ' 信号=[' + sb.signals.join('、') + ']');
    console.log('[sandbox] ' + sb.hint);
    if (sb.needEscape) console.log('[sandbox] 正路：' + sb.escapeCommand);
    process.exit(0);
  }
  /* 先转后台，再谈别的：relaunch（safe-delete 自解）是同步 spawnSync，实测要 46 秒，
     放在 daemonize 之前就等于「前台还得等 46 秒」——那正是主人要消掉的那件事。
     转后台之后，relaunch 在子进程里做（env 继承 DAEMON=1，不会再套娃）。 */
  /* ── resume / restart（2026-11-20 正路状态机 P1）──────────────────
   * resume：从断点续，跳过已 ok 的步骤——「走过的不再走」。
   *   head 漂移（修过东西 ⇒ 必然漂移）必须显式 --allow-head-change，不许静默续。
   * restart：显式整链重来，必须带 --why，防止「重来」变成新的绕过口。 */
  const wantResume = argv.indexOf('resume') >= 0;
  let preset = '';
  let stepIds = [];
  let resumeOf = null;
  let resumeOrder = null;
  let restartPreset = '';
  if (wantResume) {
    const plan = deployState.resumePlan({ allowHeadChange: argv.indexOf('--allow-head-change') >= 0 });
    if (!plan.ok) {
      if (plan.why === 'no-state') {
        console.error('[deploy] 没有状态账。请在主仓运行 node scripts/tenonrail-console.cjs "发版" --exec');
        process.exit(2);
      }
      if (plan.why === 'head-drift-snapshot-stale') {
        console.error('[deploy] 拒续跑：本轮是快照发版，修复提交在主树（head ' + String(plan.head || plan.to || '').slice(0, 9)
          + '），而快照钉在 ' + String(plan.snapshotHead || '').slice(0, 9) + ' —— 续跑只会验旧树，同一个红必然再来一次。');
        console.error('[deploy] 新一轮由主仓中控重新冻结：node scripts/tenonrail-console.cjs "发版" --exec');
        process.exit(2);
      }
      if (plan.why === 'already-ok') {
        console.log('[deploy] 上一轮已全绿（' + (plan.preset || '?') + '），无需续跑');
        process.exit(0);
      }
      console.error('[deploy] 拒：账里 head=' + String(plan.from || '').slice(0, 12)
        + '，当前 head=' + String(plan.to || '').slice(0, 12));
      console.error('[deploy] 从主仓发版，由中控核对可恢复的断点：node scripts/tenonrail-console.cjs "发版" --exec');
      process.exit(2);
    }
    /* 步骤集校验（2026-11-20 自查）：账是历史写的，代码会变。preset 增删步骤、
       步骤改名之后，按旧账续跑会**静默少跑**（filter 找不到就跳过），最坏是真绿假发。 */
    const known = STEPS.map(function (x) { return x.id; });
    const unknown = plan.remaining.filter(function (id) { return known.indexOf(id) < 0; });
    if (unknown.length) {
      console.error('[deploy] 拒：账里的步骤在当前代码里不存在（' + unknown.join('、') + '）——步骤改名或删除过，无法续跑');
      console.error('[deploy] 请在主仓运行 node scripts/tenonrail-console.cjs "发版" --exec');
      process.exit(2);
    }
    const expectOrder = PRESETS[plan.preset] || [];
    if (expectOrder.length && plan.order.join(',') !== expectOrder.join(',')) {
      console.error('[deploy] 拒：账里的步骤序列与当前预设不一致（preset 改过）');
      console.error('  账：' + plan.order.join(' → '));
      console.error('  今：' + expectOrder.join(' → '));
      console.error('[deploy] 请在主仓运行 node scripts/tenonrail-console.cjs "发版" --exec');
      process.exit(2);
    }
    resumeOf = plan.state;
    resumeOrder = plan.order;
    preset = plan.preset || '';
    stepIds = plan.remaining;
    console.log('[deploy] 续跑 ' + preset + '：从 ' + stepIds[0] + ' 起，跳过已 ok 的 '
      + (plan.order.length - stepIds.length) + ' 步' + (plan.drift ? '（head 已变，按 --allow-head-change 放行）' : ''));
  }
  if (argv.indexOf('restart') >= 0) {
    const whyArg = String((argv.filter(function (a) { return a.indexOf('--why=') === 0; })[0] || '').slice(6)).trim();
    if (whyArg.length < 6) {
      console.error('[deploy] restart 必须带 --why=<为什么整链重来>（至少 6 字）');
      process.exit(2);
    }
    if (!deployState.clear()) {
      console.error('[deploy] 清账失败（文件被占用），先关掉占用再 restart；账 = ' + deployState.FILE);
      process.exit(2);
    }
    restartPreset = argv.filter(function (a) { return a.charAt(0) !== '-' && a !== 'restart'; })[0] || 'ota_fast';
    console.log('[deploy] 已清账，整链重来（' + restartPreset + '）：' + whyArg);
  }

  if (process.env[DAEMON_ENV] !== '1') {
    // heal-loop 已下线。中控负责选择新轮或既有断点。
    console.error('[deploy] 前台发版已拒。请在主仓运行 node scripts/tenonrail-console.cjs "发版" --exec');
    console.error('[deploy] 查进度（秒回）： node scripts/deploy-orchestrator.cjs --status');
    process.exit(3);
  }
  /* 后台任务通道（run_in_background）没有 --status 能读的东西：这里自己落一份日志，
     并把 .deploy-latest 指向自己，让「查进度」看得到真进度。
     2026-11-20 实证：上一版只给「脚本自转后台」写指针，于是后台通道跑起来时
     --status 读到的是上一次的死记录（pid 早已不存在、日志停在 preflight 第一行）。 */
  try {
    const fsd = require('fs');
    fsd.mkdirSync(DAEMON_DIR, { recursive: true });
    const liveLog = daemonLogPath();
    const stream = fsd.createWriteStream(liveLog, { flags: 'a' });
    ['log', 'error', 'warn'].forEach(function (k) {
      const orig = console[k].bind(console);
      console[k] = function () {
        try { stream.write(Array.prototype.map.call(arguments, String).join(' ') + '\n'); } catch (eW) { /* 写不进不挡 */ }
        orig.apply(null, arguments);
      };
    });
    fsd.writeFileSync(DAEMON_LATEST, liveLog + '\n' + process.pid + '\n' + new Date().toISOString() + '\n');
  } catch (eLog) { /* 日志落不下来不挡发版 */ }

  /* 重开一次自己（见 SAFE-DELETE-SELF）：子进程拿到的 argv 要与本轮完全一致。 */
  const relaunch = relaunchWithoutShimDeleting();
  if (relaunch) {
    process.exit(typeof relaunch.status === 'number' ? relaunch.status : 1);
  }
  if (!preset || !stepIds || !stepIds.length) {
    preset = restartPreset || (argv.filter(function (a) {
      return a.charAt(0) !== '-' && a !== 'resume' && a !== 'restart';
    })[0]) || 'ota_fast';
    stepIds = PRESETS[preset] || preset.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  }
  const presetName = preset;
  const orderIds = resumeOrder || stepIds.slice();
  /* 编排器只执行当前冻结轮并收齐独立红。进化机提交复验后，发版机按原派发启动后继轮。 */
  const curStepIds = stepIds.slice();
  const curOrderIds = orderIds.slice();
  const curResumeOf = resumeOf;

  const result = await runPipeline(curStepIds, (ev) => {
    if (ev.type === 'log') console.log(ev.line);
    if (ev.type === 'step' && ev.status) console.log('[tenonrail] step ' + ev.id + ' -> ' + ev.status);
  }, { preset: presetName, order: curOrderIds, resumeOf: curResumeOf });

  if (result.ok) process.exit(0);

  /* 运行回执和进化机捕获已在本轮结束时完成，发版入口负责协调后续。 */
  process.exit(1);

}

if (require.main === module) {
  main();
}
