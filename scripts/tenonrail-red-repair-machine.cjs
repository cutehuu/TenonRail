#!/usr/bin/env node
'use strict';
/**
 * 修红器 CLI（进化机固定零件入口）
 *
 *   node scripts/tenonrail-red-repair-machine.cjs --catalog
 *   node scripts/tenonrail-red-repair-machine.cjs --ingest --hours=72
 *   node scripts/tenonrail-red-repair-machine.cjs --plan
 *   node scripts/tenonrail-red-repair-machine.cjs --apply --round=3 --source=deploy
 *   node scripts/tenonrail-red-repair-machine.cjs --promote --typeId=… --methodId=… --handler=…
 *   node scripts/tenonrail-red-repair-machine.cjs --self-check
 */


const lib = require('./lib/tenonrail-red-repair-machine.cjs');
const fs = require('fs');
const path = require('path');
/* 2026-11-23（接缝普查）：修红器在主树跑，git 一律打主仓（`liveRoot()`），不读快照；它读的账也在主仓。 */
const liveRootLib = require('./lib/tenonrail-live-root.cjs');
const tb = lib.toolbox;

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  return '';
}

/** 2026-11-24（主人令）：「闸只是最后一道兜底，只有闸没有机器能力，不算防红，所有防红得是机器级。」
 *
 * 所以 ack 自证升级为**两件都要**：
 *   ① 判据（闸）：guard 里有一条覆盖这个类的会红断言；
 *   ② 机器能力（修）：这个类有一个**能自动修/自动补**的入口，且**真被链子调用**（不是写在盘上没人用）。
 * 缺 ② ⇒ 仍 exit 7，并明说「只有闸没有机器能力，不算防红」。
 *
 * 类 → 机器能力（正本在这里；新增类先补这张表，再补断言）：
 *   - 值可以是 `<脚本>#<动作名>`（动作型，如 self-heal 的 action）或 `<脚本或库>`
 *   - 校验时按 basename 在 scripts/ 里搜"谁调用了它"，搜不到＝没接上＝不算能力
 */
const CLASS_FIX = {
  /* 2026-11-26：发版红因提取失真（泛化"红因不明/no-program-match"）。结构性消除：
     红因在发版链产生时即逐条结构化，无需事后自动修对象。 */
  /* 2026-11-29：代码搬家后旧顺序断言假红。机器能力＝判据刷的 strategy 型翻向
     （把"钉具体包/顺序"的旧锁翻成"认在册"的新形态）；产生端已结构消除，这里是复发时的自修入口。 */
  'chunk-relocation-stale-order-assert': 'scripts/tenonrail-suite-brush.cjs',
  'red-cause-opaque': 'scripts/lib/tenonrail-red-causes.cjs',
  'virus-clock-lag': 'scripts/tenonrail-virus-clock.cjs',
  'suite-register-gap': 'scripts/tenonrail-single-writer.cjs',
  'preflight-blockers': 'scripts/tenonrail-release-commit.cjs',
  'preflight-old-round': 'scripts/lib/tenonrail-summon-inbox.cjs',
  'stale-index-residue': 'scripts/tenonrail-release-commit.cjs',
  'fix-exhausted': 'scripts/tenonrail-evolution-machine.cjs',
  /* 2026-11-24：生成件（心脏锁）与现网漂移——机器能力＝把正向锁自动翻向。 */
  'heart-drift': 'scripts/tenonrail-heart-drift-fix.cjs',
  /* 2026-11-24：套件硬编码产品口径（如包名）⇒ 产品改名后套件红。机器能力＝让套件按单一来源推导。 */
  'suite-assertion-drift': 'regression/local/two-artifacts.cjs',
  'chain-red-stop': 'scripts/tenonrail-evolution-machine.cjs',
  'counterproof-callsite-drift': 'scripts/tenonrail-counterproof-all.cjs',
  /* 2026-11-24：清扫机宿主表漂移（attach 了但 HOSTS 没补）。结构性消除，无可自动修对象：
     判据在 sweep-machine 逐名对齐；运行时 attach() 对未登记宿主直接跳过并留痕。 */
  'sweep-host-table-drift': 'regression/local/sweep-machine.cjs',
  /* 2026-11-25：探路净环境闸误判负向锁探路（qa_local E7）。结构性消除：判据改成认负向锁形态，
     机器能力＝判据件本身（ship-machine E7 每次发版都会跑）。 */
  'probe-env-gate-false-red': 'regression/local/ship-machine.cjs',
  /* 2026-11-25：机器判据随口径漂移（正路文案改成 --ask 单入口后 machine-road 仍断言 --seed；
     S6 地板棘轮基准差一个常数 1）。结构性修法＝断言跟口径、基准按当日实测校准。 */
  'machine-gate-ratchet-drift': 'scripts/tenonrail-self-heal.cjs#s6-floor-recalibrate',
  /* 2026-11-25：反证把「沙箱造不出 git 基线」读成「GIT_DIR 隔离失效」（apk_build 连停两轮）。
     结构性修法＝反证自己验前置，前置不成立时跳过并写明；机器能力＝反证总闸每轮都跑这一族。 */
  'counterproof-env-precondition': 'scripts/tenonrail-counterproof-all.cjs',
  /* 2026-11-29：读方基线漂移——注释被算成读方，新增文件就漂移；根治在产生端去注释+契约/读方分层。 */
  'reader-baseline-drift': 'scripts/tenonrail-api-success-keys.cjs',
};

/** 类 → 红文本特征（2026-11-24：`--ack` 要验「类与红文本相符」，不许挑一个好过的类）。
 *  新增类必须同笔补一条正则；匹配不上就拒（exit 7）。 */
const CLASS_MATCH = {
  'startup-list-ownership': /^\[FAIL\] \[suite version-lists-recursion\] 现网基线闸为绿（(?:修法：node scripts\/tenonrail-island-onboard\.cjs --write|(?:compatibility|unregisteredUsed|missingList|memberMissing|doubleOwner) )/,
  /* by red-class-register: 根据 56120 复现未登记兼容件和岛接入误指路，按原套件与断言具名分诊，不改预算阈值。 */

  'dependency-approval-isolation': /^\[FAIL\] \[suite dep-graph\] 形① 申报＝实物 ⇒ 预授权放行（这一格不再撞红）$/,
  /* by red-class-register: 58192 的申报样例误把现场循环带入正例，分开验证样例和真实超标。 */

  'dependency-cycle-growth': /^\[FAIL\] \[suite dep-graph\] 棘轮：五格读数不超基线（(?:sccNodes|maxScc)=\d+ vs 基线 \d+：超过基线/,
  /* by red-class-register: 58192 封面读配置和应用反向调用形成跨文件循环。原判据必须继续报红。 */

  'frozen-shell-preflight': /^(?:\[FAIL\]\s*)?预检只核冻结版本，不能再升一次号$/,
  /* by red-class-register: 原轮 55840 漏接产品参数的旧正则假红，改用执行实证与三条反向用例 */

  'dependency-domain-attribution-drift': /^\[FAIL\] 棘轮：五格读数不超基线（crossDomainEdges=\d+ vs 基线 \d+：超过基线/,
  /* by red-class-register: 鲁班锁首页原轮实际复现，按源域及真实依赖修正，登记复现条件与剩余边界 */

  'home-domain-declaration-drift': /^\[FAIL\] H(?:6 声明与现扫一致|7 读名已声明)$/,
  /* by red-class-register: 鲁班锁首页原轮实际复现，按源域及真实依赖修正，登记复现条件与剩余边界 */


  /* 2026-12-07：签名包安装后接管/造影路径缺依赖（tenonrail-package 红的那一类）。
     不变式与防红落在 red-prevention-classes.json 的 package-install-dependency-gap。 */
  'package-install-dependency-gap': /套件 tenonrail-package 红|签名包.*依赖|\[suite tenonrail-package\] (?:\[接管\] )?Cannot find module ['"]\.\/tenonrail-[\w-]+\.cjs['"]/,
  'snapshot-ledger-asset-stale': /账本馆：总账无孤儿行|随机封面本地资源.*260 张齐.*APK assets/,
  /* by red-class-register: 12-02 卫生账 red-prevention-coverage 最后一条：旧 clean 报告在临时 worktre */

  /* 2026-11-30：发版隔离快照语境——判据在主树设计、读的是不入 git 的运行时产物/账本，
     快照树(HEAD checkout)里没有 ⇒ 判据读不到就判红（tenonrail-no-handwrite/apk-asset-drift/release-red-open）。
     去根：判据认快照态、产物缺失跳过。红文本特征：账本不在快照树/APK=0/asset-index 缺/幽灵账。 */
  'snapshot-tree': /账本不在快照树|snapshot-tree|APK=0|asset-index.*缺|产物不在快照|读不到.*账本|无账件.*快照/,
  /* 2026-11-29：代码搬家（如放弃懒加载把 homeShell 提首包）后，旧判据钉死文件在哪个
     version-list 包/相对顺序 ⇒ 假红。红文本特征：H5 每件在版本清单／脚本顺序／
     PageLoad 在 Shell 前／tok version-lists shell／homeShell 必须在 js-09。 */
  'chunk-relocation-stale-order-assert': /H5 每件在版本清单|脚本顺序|PageLoad 在 Shell 前|tok version-lists|spec-lock.*homeShell|homeShell.*js-09|不在版本清单|相对顺序/,
  /* 2026-11-26：发版红因提取失真的旧形态——泛化退出码、红因不明、修红器匹配不到。 */
  'red-cause-opaque': /红因不明|no-program-match|node exited with code 1|causeLines.*空|causes\s*[:=]\s*\[\]/,
  /* 2026-11-25：探路净环境闸把「负向锁故意传被拒旗标」误判成探路红（qa_local E7）。 */
  'probe-env-gate-false-red': /零探路红|探路净环境|probe-env-gate/i,
  /* 2026-11-25：发版 apk_build 的整跑红——正路文案与棘轮基准随口径漂移（machine-road／s6-impact）。 */
  'machine-gate-ratchet-drift': /三行含 seed|地板可量|绝对地板须|正路三行|套件缺 name 出口|收工账并发安全|钉住后的步骤走 ctx/,
  /* 2026-11-25：反证的前置（沙箱能造 git 基线）不成立被当成真红。 */
  'counterproof-env-precondition': /反向验证：去掉 GIT_DIR|沙箱.*git 仓|扫=1 判据必红|现有红类全部 machine-level.*counterproof-env-precondition|unguarded/,
  /* 2026-11-29：读方基线漂移（红文本点名 S7/S11/读方漂移） */
  'reader-baseline-drift': /读方漂移|S7 基线零漂移|S11.*读方已随基线登记/,
  'ledger-doc-gate': /须显式 --allow-doc|文档件须显式/i,
  'virus-clock-lag': /病毒库|发版时钟|时钟戳落后/,
  'suite-register-gap': /未进 ci-subset|套件.*登记|焊套件同时挂 run\.cjs|没写 run\.cjs 注册行|登记项在盘上不存在|幽灵|总纲手册也写了每个零件|手册缺件/,
  'preflight-blockers': /产品件收口|提交未完成|暂存面.*非本链|裸 --apply|禁止 apply/i,
  'preflight-old-round': /旧轮|上一轮|已在跑|上轮/,
  'stale-index-residue': /暂存面|非本链产物|git add|暂存/,
  /* 2026-11-24：清扫机宿主表漂移（attach 了但 HOSTS 没补；发版 qa_local 停在 sweep-machine）。 */
  'sweep-host-table-drift': /宿主 HOSTS 表|attach 点逐名对齐|HOSTS 表与实际/,
  /* 2026-11-25：另一窗新加的类（入库机 skip-verify 双钥匙）；类在册但没配正则 ⇒ coverage ④ 红。
     正则按它的红文本口径给：免验/双钥匙/skip-verify。 */
  'seal-skip-verify-bare': /skip-verify|免验|双钥匙/i,
  /* 2026-11-25：另一窗新加（commit 内核分桶：非 auto 桶不许裸 tenonrail-commit）。同理补正则。 */
  'commit-kernel-bypass': /裸 tenonrail-commit|内核拒|分桶|seal-commit/i,
  /* 2026-11-24：修红器自己「步法已尽」这一类（fix-exhausted）。
     对它来说，机器能力＝**进化机自动分诊＋处方**（`--intake/--prescribe`，每轮 fill/deliver 后自动跑），
     不是"再喊一次人"：处方能给出可执行的下一步，喊人只是最后一步。 */
  'fix-exhausted': /fix-exhausted|步法已尽/,
  /* 2026-11-24：heal 循环**主动停机**（改完也没有新步法可试）——与上一条同一套能力：
     进化机自动分诊＋处方；停机本身不是坏，是"别再空转"的机器判断。 */
  'chain-red-stop': /chain-red-stop|停机/,
  /* 2026-11-24：心脏锁断言的产品字面已不在 ⇒ 漂移红（判据 local/heart-drift，机器能力 tenonrail-heart-drift-fix）。 */
  'heart-drift': /心脏锁|负锁|仍有现网原文|原文已换掉|反向锁|heart-drift/,
  /* 2026-11-24：主树 assets 与 android 资产对不上（缺件类）。 */
  'asset-missing': /assets 都能取到|源码无此件|回落/,
  /* 2026-11-24：套件断言把产品口径写死，产品改名后套件红（实测：上传面期待同名）。 */
  /* 2026-11-25：登记项在盘/在册不一致（幽灵套件、表漏跟）。 */
  'suite-register-gap-registry': /登记项在盘上不存在|幽灵|套件清单：/i,
  'suite-assertion-drift': /上传面期待同名|包名口径|断言.*同名/,
  /* 2026-11-24：发版链改判红点（如 quality-scan 搬进 preflight）后反证仍读旧调用形态 ⇒ A9 假红。 */
  'counterproof-callsite-drift': /A9|quality-artifact-counterproof|反证红.*_quality-artifact/,
  /* 2026-11-29：软轨债自洽类——防红覆盖/审查机自身软轨红记债后必须挂类，
     否则「债未挂类⇒判据红⇒又记债」自锁。正则认债账里的"软轨红未挂防红类"文案。 */
  'red-prevention-coverage-selfdebt': /防红覆盖判据.*未挂类|red-prevention-coverage.*selfdebt|债.*自锁/,
  'audit-machine-selfdebt': /debt:audit-machine|审查机软轨红.*未挂类|audit-machine.*selfdebt/,
};

/** 机器能力的"接上"判定：除自己以外，还有别的脚本引用/调用它 */
function fixWired(rootDir, fixSpec) {
  const rel = String(fixSpec || '').split('#')[0];
  if (!rel) return { ok: false, why: '没给机器能力入口' };
  const abs = path.join(rootDir, rel);
  if (!fs.existsSync(abs)) return { ok: false, why: '机器能力入口不存在：' + rel };
  const base = path.basename(rel).replace(/\.c?js$/, '');
  const needle = String(fixSpec).indexOf('#') >= 0 ? String(fixSpec).split('#')[1] : base;
  let hits = 0;
  const callers = [];   /* 2026-11-25c：真调用证据（require/spawn 该入口），与"子串命中"分开记 */
  (function walk(dir) {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    ents.forEach(function (e) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) return walk(p);
      if (!/\.(c?js)$/.test(e.name)) return;
      if (path.resolve(p) === path.resolve(abs)) return;      /* 自己引用自己不算接上 */
      let src = '';
      try { src = fs.readFileSync(p, 'utf8'); } catch (e2) { return; }
      if (src.indexOf(base) >= 0 && (src.indexOf(needle) >= 0)) {
        hits += 1;
        const via = /require\([^)]*['"][^'"]*\b/.test(src) && src.indexOf(base) >= 0
          ? 'require' : (/spawnSync|spawn\(|execFileSync|node\s/.test(src) ? 'spawn' : 'literal');
        if (via !== 'literal') callers.push({ file: path.relative(rootDir, p), via: via });
      }
    });
  })(path.join(rootDir, 'scripts'));
  return hits > 0
    ? {
      ok: true, hits: hits,
      /* 诚实标注：ok 仍按原判据（不动红区判级），wiredVia 让"子串冒充调用"可被审查机点名 */
      wiredVia: callers.length ? callers.slice(0, 3) : [],
      literalOnly: callers.length === 0,
    }
    : { ok: false, why: '机器能力入口存在但**没有任何链子调用它**（只有闸没有机器能力）' };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(n, c) { lines.push((c ? '[OK] ' : '[FAIL] ') + n); if (!c) ok = false; }
  pass('施工和复验证据不得用冲突状态、跳过或空验证冒充成功',
    lib.stepConfirmed({ok:true}) && lib.stepConfirmed({code:0}) &&
    [null,{}, {ok:false,code:0}, {ok:true,code:3}, {ok:true,skipped:true}, {code:0,noop:true},
      {ok:true,code:null},{code:0,signal:'TERM'}].every(result=>!lib.stepConfirmed(result)));
  const clock=CLASS_FIX['virus-clock-lag'];
  const {verifiedClockHead}=require('./tenonrail-release-auto.cjs');
  function exerciseClock(refuse) {
    const old='a'.repeat(40), fresh='b'.repeat(40);
    let head=old;
    const used=[];
    const result=verifiedClockHead({run:(program,args,env)=>{
      if (program==='git') {
        if (args[0]==='status') return {code:0,stdout:''};
        if (args[0]==='diff') return {code:0,stdout:'regression/local/virus-stamp.txt\0'};
        return {code:0,stdout:args.at(-1)==='HEAD'?head:old};
      }
      if (program!==process.execPath || args[0]!==clock || env.TENONRAIL_SHIP_SNAP_HEAD!==head)
        return {code:2,out:'wrong producer'};
      used.push(args[1]||'check');
      if (args[1]==='--bump') {head=fresh;return {code:0};}
      return head===old || refuse ? {code:1,out:'产品提交不得晚于病毒库'} : {code:0};
    }},old);
    return {result,used:used.join()};
  }
  const advanced=exerciseClock(false);
  pass('时钟登记必须与准入实际调用一致，补戳后以新提交复验，仍红不得入场',
    advanced.result.ok && advanced.result.updated && advanced.used==='check,--bump,check'
    && !exerciseClock(true).result.ok);
  const missing=CLASS_MATCH['package-install-dependency-gap'];
  pass('真实接管缺模块命中签名包依赖类，其他模块与签名失败不能冒认',
    missing.test("[suite tenonrail-package] [接管] Cannot find module './tenonrail-paths.cjs'")
    && !missing.test("[suite other] Cannot find module './tenonrail-paths.cjs'")
    && !missing.test('[suite tenonrail-package] 签名无效'));
  const progs = lib.programs();
  pass('工具箱程序≥8', progs.length >= 8);
  pass('每类≥1步', progs.every(function (p) { return p.methods && p.methods.length >= 1; }));
  pass('run 是函数', typeof lib.run === 'function');
  pass('ingest 是函数', typeof tb.ingest === 'function');
  pass('manifest 存在', require('fs').existsSync(tb.TOOLBOX_JSON));
  pass('防红拓展库', typeof require('./lib/tenonrail-red-repair-prevent.cjs').expandAfterRepair === 'function');
  pass('立刻修单读写', typeof tb.readAgentTicket === 'function' && typeof tb.ackAgentTicket === 'function');
  /* 误召唤自进化（2026-11-25）：等待态不召唤、dismiss 有出口且留痕 */
  pass('等待态/未登记信号不召唤修红器 Agent（归进化机）', (function () {
    const b1 = 'draft/fill | 语义槽：小改须有可解析的产品文件清单';
    const b2 = 'kickoff/apply | commit 红：点名提交未绿';
    const t1 = tb.classifyTypeId(b1, tb.load());
    const t2 = tb.classifyTypeId(b2, tb.load());
    const ready = function (b) {
      const t = tb.classifyTypeId(b, tb.load());
      return !!t && !t.agentOnly && t.zone !== 'agent' && (t.methods || []).length > 0;
    };
    return !!t1 && t1.agentOnly === true && t2 == null && !ready(b1) && !ready(b2);
  })());
  pass('误召唤只接受已登记的非缺陷原因',typeof tb.dismissAgentTicket === 'function'
    && tb.isDismissable('重复召唤') && !tb.isDismissable('本轮质量检查失败'));
  pass('召唤钩存在', require('fs').existsSync(require('path').join(__dirname, 'tenonrail-red-summon-hook.cjs')));
  const tbBody = JSON.parse(require('fs').readFileSync(tb.TOOLBOX_JSON, 'utf8'));
  const machineTypes = (tbBody.types || []).filter(function (t) { return !t.agentOnly && (t.methods || []).length; });
  pass('机器类绑 preventKey', machineTypes.every(function (t) {
    return !!t.preventKey || !!(tbBody.prevention || {})[t.id];
  }));
  return { ok: ok, lines: lines };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.lines.forEach(function (l) { console.log(l); });
    return r.ok ? 0 : 1;
  }
  /* 2026-12-03 主人令：灌输前移到'接到红那一刻'——不再只挂在 --ack 收单（那时代码早改完，成了事后总结）。
     这是正路输入不是闸：让人修红开工前就想清楚'终点=产生条件消失'。 */
  try { require('./lib/tenonrail-red-rootcause-guide.cjs').emit('修红器'); } catch (eGuide) { /* 灌输不挡主流程 */ }

  if (argv.indexOf('--catalog') >= 0) {
    console.log(tb.catalogText());
    return 0;
  }
  if (argv.indexOf('--ticket') >= 0) {
    const t = tb.readAgentTicket();
    if (!t) {
      console.log('[修红器] 无立刻修单（机器步法未尽或已 --ack）');
      return 0;
    }
    console.log(t);
    return 0;
  }
  /* 误召唤撤销（2026-11-25）：只撤"非机器 bug"的立刻修单（如语义槽等待人/拍板补料）。
     与 --ack 的区别：不要求 --guard 防红证明（这类没有可防的红），但写 dismiss 行留痕、明确不进防红账。 */
  if (argv.some(a=>['--apply','--promote','--ingest','--ack'].includes(a) || a.startsWith('--dismiss='))) {
    const action=require('./lib/tenonrail-console-gate.cjs').enterAction(require('path').resolve(__dirname,'..'),'tenonrail-red-repair-machine',argv);
    if (!action.ok) {console.error('修红写操作须由中控“修红”点名派发：'+action.why); return 7;}
  }
  if (argv.some(function (a) { return a.indexOf('--dismiss=') === 0; })) {
    const why = String(argVal(argv, 'dismiss') || '').trim();
    const r = tb.dismissAgentTicket(why);
    console.log('[修红器] ' + (r.ok ? '已撤销误召唤单（dismiss，非 bug，不进防红账）：' + r.reason : '拒绝：' + r.why));
    if (r.ok && r.fingerprint) console.log('  已关闭召唤指纹 ' + r.fingerprint + '；如确为机器 bug，请改走 --ack --guard --why');
    process.exit(r.ok ? 0 : 2);
  }
  if (argv.indexOf('--ack') >= 0) {
    /* 2026-11-30 主人令：拆掉形式化防红闸（class↔红文本↔6项审计↔机器能力↔level 五层填表）。
       主人定性：'防红闸太过机械化，形式大于意义。要把对的思路从修红器就开始传递——
       机器走到那里直接告诉它什么是对的，让修复从产生端解决，而不是事后填表过关。'
       新正路（产生端灌输 > 闸兜底）：
       ① 一进 ack 就把'什么是对的'端上桌——红的正确终点是产生条件消除（触发点不变式恒成立），
          不是挑一个好过的 class 填审计表；② 只留两条实质检查：修过（红文本在盘且 why 非空且够具体）
          + 有思考（why 说清为什么不再犯）；③ 账本留痕保留（记忆契约，不是闸）。 */
    const whyArg = String(argVal(argv, 'why') || '').trim();
    const classArg = String(argVal(argv, 'class') || '').trim();
    const redTextEarly = (function () {
      try { return String(tb.readAgentTicket() || ''); } catch (e) { return ''; }
    })();
    console.log('[修红器·正路] 收单前先想清楚：');
    console.log('  ✓ 对的终点 = 产生条件消失（在触发点让不变式恒成立：单一真相源/幂等/产生端自收口）。');
    console.log('  ✗ 不是挑一个好过的 class 填审计表——那是形式大于意义，同类红照样会犯。');
    console.log('  → 本次为什么不会再犯？写进 --why（机器会记进账，下次同类红先查这里）。');
    /* 实质检查（2条，不是填表）：① 有修单在盘（不是空 ack）；② why 够具体（≥8字，说明为什么不再犯）。
       闸只兜'明显没修/敷衍'这万分之一；正路靠上面的灌输让人一开始就想对。 */
    if (!redTextEarly) {
      console.error('[修红器] 无需收单：盘上没有立刻修单。');
      return 2;
    }
    if (whyArg.length < 8) {
      console.error('[修红器] 收单要写 --why=<为什么不会再犯 ≥8字>——这是账，不是填表过关。');
      console.error('  正路：说清产生条件怎么被消除的（在哪让不变式恒成立），不是「已修好」三个字。');
      return 2;
    }
    const guardArg = argVal(argv, 'guard');
    const guardFiles = [];
    const guardPath = guardArg || '';
    const fixSpec = String(argVal(argv, 'fix') || '').trim();
    const wired = { ok: true, hits: 0 };   /* 机器能力审计已拆（形式化），留结构兼容下游记账 */

    const ackRes = tb.ackAgentTicket('cli');
    /* 2026-11-26 假绿修正：删单失败不许报"已收单"——否则 release-red-open 继续红而人以为销完了。 */
    if (ackRes?.ok !== true) {
      console.error('[修红器] 拒绝报绿：' + (ackRes?.why || '缺少收单成功回执'));
      return 7;
    }
    console.log('[修红器] 已收立刻修单（防红在册：' + (guardArg || guardFiles.slice(0, 3).join('、')) + ''
      + '；类=' + classArg + (whyArg ? '；原因：' + whyArg : '')
      + (ackRes && ackRes.ackedAll ? '；同时关闭待处理召唤 ' + ackRes.ackedAll + ' 条' : '') + '）');
    /* 2026-11-26 主人令"所有账自动更新"：ack 成功同笔写修红过程账——
       何时/修了什么/怎么修/根因/防红类，咨询台从这里答。记账失败不挡收单。 */
    try {
      const books = require('./lib/tenonrail-machine-books.cjs');
      const kind = /产生端|写时就|从根/.test(String(whyArg || '')) ? '治根' : (classArg ? '兜底' : '待定');
      books.append('repair-log', {
        at: new Date().toISOString(), what: String(whyArg || classArg || '修红器ack').slice(0, 200),
        how: 'guard=' + (guardArg || guardFiles.slice(0, 3).join('、')) + '；类=' + (classArg || ''),
        class: classArg || '', rootCause: /产生端/.test(String(whyArg || '')) ? '产生端' : '闸',
        kind: kind, auto: true, by: 'red-repair-machine',
      });
    } catch (eLog) { /* 记账失败不挡收单 */ }
    /* 2026-11-29 主人令「防红追溯」：同类红再来，先查上次怎么修的。
       本次已写入 repair-log，追溯器读最后两条比深度——若这次没比上次更深（又是补丁），
       明确告警"须向上溯源"，防止两次都打同一个补丁。不挡收单（追溯是证据，不是闸）。 */
    try {
      const tr = require('./tenonrail-red-trace.cjs');
      const t = tr.trace(classArg || '');
      if (t.count >= 2) {
        const prev = t.repairs[t.repairs.length - 2];
        const curr = t.repairs[t.repairs.length - 1];
        if (tr.DEPTH_RANK[curr.depth] <= tr.DEPTH_RANK[prev.depth]) {
          /* 指路（非阻断）：只把"上次怎么修的"推到眼前，不替人猜、不挡收单。
             收单照常 return 0——是否换更根的修法由当次修的人/机器自己判断。 */
          console.log('[防红追溯·指路] 类「' + classArg + '」第 ' + t.count + ' 次修法深度='
            + curr.depth + '，未深于上次（' + prev.depth + '）——可考虑换个更根的修法。');
          console.log('  正路：向上溯源到产生端（让不变式恒成立/单一真相源/幂等），别只消现象。');
          console.log('  查历史：node scripts/tenonrail-red-trace.cjs --class=' + classArg + '（本行只是指路，不影响本次收单）');
        } else {
          console.log('[防红追溯] 类「' + classArg + '」本次深度 ' + prev.depth + ' → ' + curr.depth + '（向上溯源成功）');
        }
      }
    } catch (eTrace) { /* 追溯失败不挡收单 */ }
    return 0;
  }
  if (argv.indexOf('--ingest') >= 0) {
    const hours = Number(argVal(argv, 'hours')) || 72;
    const r = tb.ingest({ hours: hours });
    lib.invalidateProgramsCache();
    console.log('[修红器] ingest 完成：types=' + r.types + ' uncategorized=' + r.uncategorized + ' 窗=' + r.hours + 'h');
    return 0;
  }
  if (argv.indexOf('--promote') >= 0) {
    const r = tb.promote({
      typeId: argVal(argv, 'typeId'),
      methodId: argVal(argv, 'methodId'),
      handler: argVal(argv, 'handler'),
      label: argVal(argv, 'label'),
      match: argVal(argv, 'match'),
      typeLabel: argVal(argv, 'typeLabel'),
      priority: argVal(argv, 'priority'),
      preventKey: argVal(argv, 'preventKey') || argVal(argv, 'prevent'),
      preventHint: argVal(argv, 'preventHint'),
    });
    lib.invalidateProgramsCache();
    console.log(r.ok ? '[OK] ' + r.out : '[FAIL] ' + r.out);
    return r.ok ? 0 : 1;
  }

  const apply = argv.indexOf('--apply') >= 0;
  const round = argVal(argv, 'round') || lib.inferRound({ source: argVal(argv, 'source') || 'cli' });
  const source = argVal(argv, 'source') || 'cli';
  const planOnly = argv.indexOf('--plan') >= 0 && !apply;
  const extraPath = argVal(argv, 'extra');
  let extraReds = [];
  if (extraPath) {
    const fs = require('fs');
    const path = require('path');
    const abs = path.isAbsolute(extraPath) ? extraPath : path.join(process.cwd(), extraPath);
    let text = '';
    try { text = fs.readFileSync(abs, 'utf8'); } catch (eEx) { console.error('复验输入不可读'); return 2; }
    const rows = text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (rows.length) {
      extraReds = [{
        gate: '(recheck)',
        step: source,
        message: rows.slice(0, 8).join(' | '),
        causeSummary: rows.slice(0, 12),
      }];
    }
  }
  const runOpts = {
    apply: apply && !planOnly,
    round: Number(round) || (apply || planOnly ? lib.inferRound({ source: source }) : 1),
    source: source,
    reds: extraReds,
  };
  const body = lib.run(runOpts);

  (body.lines || []).forEach(function (l) { console.log(l); });
  if (body.haltNoNewMethod) return 3;
  return body.ok === true || !apply ? 0 : 5;
}

if (require.main === module) {
  /* 2026-11-23（主人令：只有真坏才 1，红/被挡另有码并带类型说明）：
     main() 的返回值按词表翻译——2 是「用法错」，而「撤单缺防红」属于被制度挡住 = BLOCKED(7)。 */
  const EXIT = require('./lib/tenonrail-exit-codes.cjs');
  const rc = main();
  if (rc === 0) process.exit(EXIT.emit(EXIT.CODES.OK));
  if ((rc === 2 || rc === 7) && process.argv.includes('--ack')) {
    process.exit(EXIT.emit(EXIT.CODES.BLOCKED, '收单未完成，见本次工单或修复原因诊断'));
  }
  if (rc === 2) process.exit(EXIT.emit(EXIT.CODES.USAGE));
  if (rc === 3) process.exit(EXIT.emit(EXIT.CODES.RED_NEEDS_SESSION));
  if (rc === 5) process.exit(EXIT.emit(EXIT.CODES.RED_AUTOFIX_FAILED));
  if (rc === 7) process.exit(EXIT.emit(EXIT.CODES.BLOCKED));
  process.exit(EXIT.emit(EXIT.CODES.BROKEN, '修红器内部异常返回值 ' + rc));
}

module.exports = { selfCheck: selfCheck, fixWired: fixWired, CLASS_FIX: CLASS_FIX, CLASS_MATCH: CLASS_MATCH };