/**
 * ─────────────────────────────────────────────────────────────
 * 写稿机 · 为什么存在（2026-12-05 主人令，改动本文件前先读）
 * ─────────────────────────────────────────────────────────────
 * 存在意义：让一次产品修改先有**严谨论证**，再交给落刀机施工。
 *   稿＝论证载体：症状是什么、根因在哪一行（path:line）、修法换成什么、
 *   为什么这是行业最优解。论证成立，修改才不漂移。
 *
 * 本机的正当职责：分诊定档、建骨架、把需求里的论证填进对应槽位、
 *   自检论证是否齐（不是排版是否齐）、给出落刀可施工的语义。
 *
 * ★ 禁止再犯（主人 2026-12-05 定性）：
 *   不许为"凑格式"加闸——三态表要几行、判据去向要什么路径正则、
 *   未达终点要哪几个字、标签用什么符号……这些只验排版、不验论证真伪，
 *   需求写得再准也会因标点不合正则进不了刀，是"为了对而对"。
 *   闸只卡两件事：论证有没有说出真东西（有料、非空、不占位）、
 *   落刀语义是不是确定的（目标字面清楚、不待人确认）。
 *   人话（"把 `旧` 换成 `新`"）机器要能理解，不许反过来要求人学机器格式。
 * ─────────────────────────────────────────────────────────────
 */
'use strict';
if (require.main === module && require('./lib/tenonrail-first-thought-guide.cjs').directEntry('draft')) process.exit(0);
if (require.main === module) {
  /* 2026-11-30 主人令：写稿机只认中控台调配（令牌门）。
     令牌由 tenonrail-console.cjs --exec 派发时签发；外部直接调 → BLOCKED(7)。
     豁免：--self-check / --help / --list / --analyze / --triage（只读、不改稿）。 */
  const _argv0 = process.argv.slice(2);
  const _flags = new Set(_argv0.filter(arg => arg.startsWith('--')).map(arg => arg.split('=', 1)[0]));
  const _analysis = _argv0.includes('--analyze') || _argv0.includes('--triage');
  const _writes = ['--resign','--seed', '--fill', '--deliver', '--evidence', '--renew', '--write', '--apply',
    '--once', '--roadmap', '--seed-missing', '--run','--follow'].some(flag => _flags.has(flag))
    || (_flags.has('--ask') && !_analysis)
    || (_flags.has('--plan') && !_flags.has('--brief') && !_flags.has('--slots') && !_flags.has('--resume'));
  const _readonly = !_writes && ['--flags', '--self-check', '--help', '--list', '--analyze', '--triage',
    '--next', '--slots', '--brief', '--surface','--blueprint','--check','--anchors','--resume'].some(flag => _flags.has(flag));
  if (_argv0.length && !_readonly) {
    const _gate = require('./lib/tenonrail-console-gate.cjs');
    const _v = _gate.enterAction(require('path').resolve(__dirname,'..'), 'tenonrail-draft-machine', _argv0);
    if (!_v.ok) {
      console.error('[BLOCKED] [写稿机·令牌门] ' + _v.why + '　正路：node scripts/tenonrail-console.cjs "写稿" --exec');
      process.exit(7);
    }
  }
  if (_flags.has('--resign')) {
    if (_argv0.length !== 2 || _argv0[0] !== '--resign' || _argv0[1].startsWith('-')) {
      console.error('续签须逐件点名：写稿 --exec --resign <稿>');process.exit(2);
    }
    const result = require('./lib/tenonrail-deliver-receipt.cjs').resign(_argv0[1]);
    console.log(JSON.stringify({ok:result.ok,plan:_argv0[1],detail:result.why || result.note || '已续签'}));
    process.exit(result.ok ? 0 : 3);
  }
  /* 召唤收件箱（2026-11-22 夜）：机器内送达，不依赖 Cursor 钩子。 */
  try { require('./lib/tenonrail-summon-inbox.cjs').announce(); } catch (eSummon) { /* 收件箱不挡命令 */ }
  /* 2026-11-26 主人令：清扫器只在入库机（seal-machine/seal-commit）退出时挂；
     其余机器运行中一律不带——写稿/落刀/排障的只读与内部命令退出跑 git，把秒级拖成分钟级。 */
}
/**
 * 鲁班锁 · 写稿机器 CLI（A 层单机档第一零件）
 *
 * 规格：docs/鲁班锁-写稿机技术手册-2026-11-16.md §2／§3／§10。
 *
 * 已实现：--self-check、--slots <格id>、--next、--probe <稿>（2026-11-16b 状态取证器）、
 *        --fill <格id> [--plan=<稿>] [--dry-run]（2026-11-16c 填槽器，机械槽＝台账墙＋引文槽）、
 *        --blueprint <稿>（2026-11-16d 填空图纸：落笔前一次摊开缺哪几格）、
 *        --anchors <稿> [--strict]（2026-11-16i 锚体检：每条 path:line 判 ok/drift/ambiguous/bare/missing，
 *                        只出读数不改稿；退 1 只在 drift＞0 或 missing＞0；
 *                        2026-11-16k 加 --strict：bare 也退 1，供「每条锚都要可验」的稿用）、
 *        体裁门 [--genre=<产品刀|闸面刀|取证件>] [--lane=特区|日常]（层＝总规划／总图纸／子稿／快稿；
 *                        总图纸走 --plan [--zone]，不走 --shell；套错体裁＝套错凹槽，反锁红即退 3）、
 *        --check <稿>（2026-11-16n 六项章执行器：先跑自检，再转调 tenonrail-draft-selfcheck 八面
 *                     与 plan-cut --check；退码由 judgeSix 纯函数给，未开刀稿的第六项归 4 不归 1）、
 *        --deliver <稿>（2026-11-16o 交付门：同样先跑自检，再转调上面的 --check 读数；
 *                      六项绿是必要条件，凭据齐（planVer／head／slotsVersion／六项读数）才可交。
 *                      不写盘、不动稿——「绿」不等于「可交付」）、
 *        --renew <稿> [--write]（2026-11-16q 换新器／重钉：按 --anchors 的读数把 drift 且唯一
 *                      可定位的行号改对，只改行号、不动引文与槽值。默认干跑，--write 才落盘，
 *                      写前核对原文逐字相同、写后复跑体检验收；已开刀稿仅机械重钉／真演回滚同步）。
 *        --analyze [--ask=] [--target=]（2026-11-20 分析器：含 knifeCard 刀心研判路径；不写稿、不代选修法）、
 *        --once [--dry-run]（2026-11-16r 一次跑完：一次调用处理一格——自检 → 选格 → 填前蓝图 →
 *                      填格 → 六项 → 填后蓝图，任一段红即停在该段；处理完就停，不推进下一格、
 *                      不改 pointer，也不落第二套判据）。
 * 未实现：无。（表 `UNIMPLEMENTED` 现为空；再出现未实现刀往表里加，调用退 2 明说，不伪装绿。
 *
 * ★ 纯函数：只读格位表与现网，不写稿、不改格位表、不写队列／事件账／锁，
 *   不提交、不推 pointer。共享写入归编排层（编排稿 §2-P2）。
 *
 * 退出码（手册 §3）：
 *   0 这一格绿（零差格且稿双门绿）  1 槽缺／坏稿／差格非零（写稿机器内部补）
 *   2 用法红／自检抛错              3 取证不足（停机不编）
 *   4 状态槽未满足（树脏／HEAD 漂移，交编排层，不伪装绿）
 *   5 分诊拒写（闸面／文档面直接改、置信低且没给 --genre、或体裁×档 不合法。
 *      --genre 和推荐打架时拨到推荐层再起稿，不退 5）
 *
 * ★ 2026-11-16b：退出码 1 已生效。此前 --slots 派生出 52 格差格仍退 0 报 green，
 *   等于把一份双门 44 红的稿报成绿（编排稿 R1 的「互相点头」）。本轮修掉。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
/* 机器写账：稿的「写」与「改」留物证（主人 2026-11-16 令「堵死手动写稿／手动改稿」）。
   pre-commit 拿账本哈希比对暂存面，手改过即拦。记账失败不阻断本命令，由 pre-commit 兜底拦。 */
const machineLedger = require('./lib/tenonrail-machine-ledger.cjs');
function ledgerRecord(action, fullPath) {
  try {
    return machineLedger.record(machineLedger.ROOT, action, path.relative(machineLedger.ROOT, fullPath));
  } catch (e) { return null; }
}
/* 2026-11-28 盖章单点收口：CLI 私有 finishDeliver 已删，三处调用统一走 lib.finishDeliver。
   根子：ask 直调 lib.deliverOne 判绿却绕过 CLI 层私有盖章 ⇒ 稿面「写作成稿：未齐」⇒
   落刀门 draft-not-green 拒开。盖章三件（stampDraft＋凭据＋记账）单点定义于
   scripts/lib/tenonrail-draft-machine.cjs:finishDeliver，CLI --deliver 与零成本 --ask 都走它，
   不再有两处实现漂移的缝。 */
const lib = require('./lib/tenonrail-draft-machine.cjs');
// 命令面核（第八零件，2026-11-16p）：核手册命令表与源码能力是否一致。
// 直接 require 而不经主件——主件已 1354 行，逼近 1500 质量棘轮，非必需不加行。
const surf = require('./lib/tenonrail-draft-surface.cjs');
// 一次跑完（第九零件，2026-11-16r）：编排＋熔断住纯件，依赖从这里注入。
// 同 `--surface` 的理由直接 require 不经主件——主件逼近 1500 质量棘轮，非必需不加行。
const once = require('./lib/tenonrail-draft-once.cjs');
// 骨架稿生成（第十零件，2026-11-16v）：把闸的 --shell 输出落成可填稿，机器第一次能「起稿」。
const seedLib = require('./lib/tenonrail-draft-seed.cjs');
/* 分诊台（2026-11-19）：起笔前判这条诉求该不该起稿、该用什么体裁×档。
   接在 --seed 前面＝**起笔就拦**，不等写完再让判据挑错（那是最贵的一种拦）。 */
const triageLib = require('./lib/tenonrail-draft-triage.cjs');
const analyzeLib = require('./lib/tenonrail-draft-analyze.cjs');
const deepRoot = require('./lib/tenonrail-plan-deep-root.cjs');
const road = require('./lib/tenonrail-machine-road.cjs');
// 总图纸 → 分稿图纸（第十一零件，2026-11-16v）：读总图纸 `## 分格表` 产格位表，不猜分刀。
const roadLib = require('./lib/tenonrail-draft-roadmap.cjs');
// 总图纸生成器（第十二零件，2026-11-16w）：从零造总图纸骨架。
const planLib = require('./lib/tenonrail-draft-plan.cjs');
const cp = require('child_process');
/* 套件存在性判据只有一份（`regression/lib/suite-runner.cjs`，归一与 `run.cjs --only` 的
   `onlyKey` 同源）。**放顶部、不许 try/catch 兜底**：原先写成「取不到就当没这个功能」，
   于是套件名拼错时派生一声不响地过——正是本机要灭的静默降级。取不到就起不来，这很对：
   落刀机器也 require 同一件，缺了它这条路本来就走不完。 */
const suiteRunner = require('../regression/lib/suite-runner.cjs');
/* 收工账 tenonrail-work-report.cjs（fromDraft/end）经 draft-work-close 在 fill/deliver/once 收工调用 */
const draftWorkClose = require('./lib/tenonrail-draft-work-close.cjs');
/** 收工进化：fill/deliver/once 过程里 die 早退也要记账 */
let DRAFT_WORK_CTX = null;
function beginDraftWorkClose(phase, planRel) {
  DRAFT_WORK_CTX = {
    phase: phase,
    plan: planRel ? String(planRel).replace(/\\/g, '/') : '',
    runId: 'draft-' + (planRel ? path.basename(planRel) : phase) + '-' + Date.now(),
  };
}
function recordReviewWait(stage,plan,reviewPending) {
  const runId=process.env.TENONRAIL_CONSOLE_RUNID;
  if (!reviewPending || !runId || process.env.TENONRAIL_WORKFLOW_DISPATCH!==runId) return;
  const {taskId}=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}');
  const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
  if (project && taskId) require('./lib/tenonrail-console-bus.cjs').record({
    kind:'draft-review-pending',runId,taskId,project,stage,plan,reviewPending,delivered:false,
  });
}
function closeDraftWork(payload) {
  if (!DRAFT_WORK_CTX || process.env.TENONRAIL_NO_WORK_REPORT === '1') return;
  try {
    draftWorkClose.finish(payload || {}, DRAFT_WORK_CTX);
  } catch (eClose) { /* 收工失败不挡写稿退码 */ }
}

const argv = process.argv.slice(2);
// 2026-11-16r：--once 落地后这张表清空。声明本身留着——`--surface` 的 unimplLiterals
// 认这个名字判「标了未落地却已落地」（stale），删了名字那一档就静默失效。
// 表空＝没有未实现项；将来再出现未实现刀，往这里加，别在正文里另写一句「暂不支持」。
const UNIMPLEMENTED = [];

function out(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
}
function die(code, msg, extra) {
  if (DRAFT_WORK_CTX) {
    closeDraftWork(Object.assign({
      exitCode: code,
      ok: false,
      message: msg,
      command: '--' + DRAFT_WORK_CTX.phase,
      plan: DRAFT_WORK_CTX.plan,
    }, extra || {}));
  }
  out(Object.assign({
    verdict: code === 3 ? 'evidence-hold'
      : (code === 4 ? 'tree-dirty' : (code === 5 ? 'triage-refused' : 'usage-red')),
    message: msg,
  }, extra || {}));
  process.exit(code);
}
/* 体裁×档 组合校验（§4.2-763）：层写了档、或写了已下线的闸面刀，在改稿收尾的两个入口统一拦。
   排在 drift 之后——先证明「这份稿是机器写的」，再判「它的层与档搭得对不对」，两个错的处置不同。 */
function comboGuard(target) {
  const full = path.isAbsolute(target) ? target : path.join(lib.ROOT, target);
  let src = '';
  try { src = fs.readFileSync(full, 'utf8'); } catch (e) { return; }
  const fails = deepRoot.combosCheck(src);
  if (fails.length) {
    die(1, '体裁×档 组合不合法：' + fails.join('；'), { fails: fails, table: deepRoot.comboTable() });
  }
}
/* C 层状态槽必须先判树：`--check`／`--deliver`／`--once` 若不先拦，
   脏树会先被自检读成「自检红 = 2」，与手册的「树脏 = 4」不是同一个停位。 */
function treeGuard() {
  const t = lib.treeState();
  if (t.unavailable) {
    die(3, '取证不足：git status 取不到，不能判树净；停机不编', { treeDirtyFiles: t.dirty });
  }
  if (!t.clean) {
    die(4, 'C 层状态槽：产品面树不干净，先点名提交再跑（这不是稿的用法红）', {
      treeDirtyFiles: t.dirty,
    });
  }
}
/* 2026-11-25b（全机审查 W1）：统一 root 边界——复用 draft-brief.abs() 同款判据。
   原实现只查字符串前缀，`docs/../../../tmp/evil.md` 过闸后 path.join 落仓外。
   越界返回 null；调用方据此 die(2)。 */
function inRootAbs(rel, root) {
  const s = String(rel || '').replace(/\\/g, '/');
  if (!s || path.isAbsolute(s) || /^[A-Za-z]:/.test(s)) return null;
  const norm = path.posix.normalize(s);
  if (norm === '.' || norm === '..' || norm.indexOf('../') === 0) return null;
  const base = root || lib.ROOT;
  const abs = path.resolve(base, norm.split('/').join(path.sep));
  const back = path.relative(base, abs);
  if (back === '..' || back.indexOf('..' + path.sep) === 0 || path.isAbsolute(back)) return null;
  return abs;
}

/* `--roadmap --write` 的写入目标：格位表只能是 .json，且不许落到队列／事件账／稿面。
   原先只判 `docs/` 前缀，`--write=docs/wip/_队列.json --force` 能把 194 件队列整份换掉。 */
function lineTargetRefuse(rel) {
  const r = String(rel || '').replace(/\\/g, '/');
  if (!inRootAbs(r)) return '越出仓库根（不许 .. 或绝对路径）：' + r;
  if (!/\.json$/i.test(r)) return '格位表必须是 .json：' + r;
  if (/^scripts\/knife-params\/[^/]+\.json$/.test(r)) return '';
  if (!/^docs\//.test(r)) return '只写 scripts/knife-params/ 或 docs/ 下的格位表：' + r;
  if (/^docs\/wip\/_(队列|三机事件账|机器写账|托管)/.test(r)) {
    return '拒绝覆盖队列／事件账／机器账／托管锁：' + r;
  }
  if (/^docs\/wip\/_drafts\//.test(r)) return '拒绝把格位表写进稿面：' + r;
  return '';
}
// 单一来源：稿版本读取转调永久组件，不在 CLI 再写一份。
function planVerOf(rel) { return lib.readPlanVer(rel); }
function cellOf(id) {
  const q = lib.readLine();
  if (!q) return null;
  return (q.cells || []).filter(function (c) { return c && c.id === id; })[0] || null;
}

// 用法红：一次交两格、未实现的子命令、缺参数。
const positional = argv.filter(function (a) { return a.indexOf('--') !== 0; });

/* ── 2026-11-24（主人令：入口收敛，进去以后怎么选路是分析器的事）─────────────────
   这里就是"唯一入口"：进机器先过**路线机**（scripts/lib/tenonrail-draft-route.cjs，规则单源）：
     · 无子命令 / `--go`：分析器替你选下一步（只打印，不代跑）；
     · 带子命令：先判"当前状态允不允许这一迁移"，不允许 ⇒ exit 7 并**当场指路**。
   于是"走错路"不是不推荐，而是**执行不了**。 */
(function routeGate() {
  const route = require('./lib/tenonrail-draft-route.cjs');
  /* 2026-11-25b（W3）：--dedup 带 --write 才是写盘迁移，纳入状态闸；干跑不拦。
     --once 不纳入：它内部逐格自走 checkMove + treeGuard，这里再拦会重复且误伤。 */
  const SUB = ['--seed', '--fill', '--deliver', '--evidence', '--renew', '--apply', '--plan', '--roadmap']
    .concat(argv.indexOf('--write') >= 0 ? ['--dedup'] : []);
  const hit = SUB.filter(function (s) {
    if(s==='--plan' && argv.some(arg=>arg.startsWith('--ask=') && arg.length>6)) return false;
    return argv.indexOf(s) >= 0 || argv.some(function (a) { return a.indexOf(s + '=') === 0; });
  })[0] || '';
  const inline = (function (name) {
    const h = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0] || '';
    if (h) return h.slice(name.length + 3);
    const at = argv.indexOf('--' + name);
    return at >= 0 && argv[at + 1] && argv[at + 1].indexOf('--') !== 0 ? argv[at + 1] : '';
  })('plan');
  const target = inline || positional[0] || '';

  /* ① 只给稿路径（或 --go）：分析器选路，打印唯一下一步 */
  if (!hit && target && (argv.indexOf('--go') >= 0 || argv.length === 1)) {
    const st = route.readState(target);
    process.stdout.write('[写稿机] 稿=' + target + '　体裁=' + (st.genre || '（无）') + '　状态=' + st.state + '\n');
    route.roadFor(target).forEach(function (l) { process.stdout.write('  ' + l + '\n'); });
    process.exit(0);
  }
  /* ② 带子命令：状态机先判，错就拒 + 指路。
     **只读/控制类旗标不拦**：--resume/--check/--blueprint/--slots/--anchors/--guide/--dry-run 都不是"迁移"，
     它们只读或只报告（2026-11-24 实测：拦了 --resume --plan 会把续跑打断）。
     **稿不存在也不拦**：那种情况由各子命令自己的「缺稿退 2」处理（判据 writing-machine 钉着），
     状态机只在稿真存在时判「这一步现在能不能走」。 */
  const READONLY = ['--flags', '--dry-run', '--resume', '--check', '--blueprint', '--slots', '--anchors', '--guide', '--go'];
  const isReadOnly = READONLY.some(function (f) { return argv.indexOf(f) >= 0 || argv.some(function (a) { return a.indexOf(f + '=') === 0; }); });
  const exists = (function () {
    try { return fs.existsSync(path.isAbsolute(target) ? target : path.join(process.cwd(), target)); } catch (e) { return false; }
  })();
  if (hit && target && !isReadOnly && exists) {
    const m = route.checkMove(target, hit.replace(/^--/, ''));
    if (!m.ok) {
      process.stderr.write('[写稿机] 拒绝：稿 ' + target + ' 当前状态 ' + m.state
        + '，不允许「' + m.intent + '」（允许：' + (m.allowed.join(' / ') || '无') + '）\n');
      route.roadFor(target).forEach(function (l) { process.stderr.write('  ' + l + '\n'); });
      process.exit(7);
    }
  }
})();

/* 2026-11-25 主人令：**写稿机只收需求，体裁（层与档）由分析器定，不收调用方声明。**
   病根（实测事故）：--genre= 是旁路——它只校验「档」的取值，却放过了「层」的词
   （快稿/子稿/总图纸/总规划）；传 --genre=快稿 被当档解析 ⇒ 骨架按层（快稿 9 节）生成、
   判据按档（产品刀要「产品文件/落刀正文/套件」）⇒ 三节缺失、语义槽无处可填、fill 退 3。
   正路：只给诉求（含要改的产品路径），--analyze/--triage 派生层与档；置信低就拒写并提示补路径。
   所以这里不是「忽略」而是**直接拒收**：旁路留一个口子，下一个人就会用它减负。 */
const genreArg = (function () {
  const inline = argv.filter(function (a) { return a.indexOf('--genre=') === 0 || a === '--genre'; })[0];
  if (!inline) return '';
  console.error('[写稿] 拒收 --genre：写稿机只收需求，体裁（层＋档）由分析器定。');
  console.error('  正路：把要改的产品路径写进诉求，例如');
  console.error('        --title="改 content/js/a.js api/b.php：<要解决什么>"');
  console.error('  分析器会给出「层＋档」（实测：4 个产品件 ⇒ 产品刀，41 节骨架）；置信低它会拒写并提示补路径。');
  process.exit(5);
})();
// 拼错的旗标不许静默降级（2026-11-16y 整机检测）：`--cel=L-03` 原先被当成「与 --once 冲突」，
// 报「一次只准一个」——人会去删子命令，真实原因却是少打一个 l，钉格压根没生效，机器自己 pick 了另一格。
// 只拦「像某个已知旗标」的（前缀含关系），未知但不相近的照旧放行：否则每加一个旗标都要回来登记，
// 登记漏了就会把真旗标拒掉，那种红比不拦更难查。
/* 2026-11-25 主人令：写稿机对外只留一个入口——收需求，其余在内部串。
   agent 不需要学 seed/fill/deliver 的语法；那些是内部件（机器与套件用）。 */
const askArg = (function () {
  const eq = argv.filter(function (a) { return a.indexOf('--ask=') === 0; })[0];
  if (eq) return eq.slice('--ask='.length);
  const at = argv.indexOf('--ask');
  if (at >= 0 && argv[at + 1] && argv[at + 1].indexOf('--') !== 0) return argv[at + 1];
  return '';
})();
if (askArg && !argv.includes('--analyze') && !argv.includes('--triage')) {
  try {
    const requested = argv.filter(arg=>arg.startsWith('--plan='));
    if (requested.length>1) throw Error('同一次写稿只能点名一份在盘稿');
    const plan=requested[0]?.slice(7);
    if(plan){
      const authorization=require('./lib/tenonrail-console-gate.cjs').verifyDraftRepair(require('path').resolve(__dirname,'..'),plan);
      if(!authorization.ok){console.error(authorization.why);process.exit(7);}
    }
    const dispatch=process.env.TENONRAIL_DISPATCH_ACTION && process.env.TENONRAIL_CONSOLE_RUNID
      ? JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION) : null;
    const project=dispatch?.taskId && require('./lib/tenonrail-paths.cjs').currentProject()?.project;
    const order=project && require('./lib/tenonrail-intent-boundary.cjs').capture(project);
    const r = require('./lib/tenonrail-draft-ask.cjs').run(askArg,{plan});
    if (r?.needRootCause && !r.plan && !r.ok && process.env.TENONRAIL_DISPATCH_ACTION && process.env.TENONRAIL_CONSOLE_RUNID) {
      const {taskId}=dispatch;
      if (taskId) require('./lib/tenonrail-console-bus.cjs').record({taskId,runId:process.env.TENONRAIL_CONSOLE_RUNID,
        kind:'draft-needs-evidence',project});
    }
    if (r?.plan && process.env.TENONRAIL_DISPATCH_ACTION && process.env.TENONRAIL_CONSOLE_RUNID) {
      const { taskId } = dispatch;
      const receipt = {
        taskId, runId: process.env.TENONRAIL_CONSOLE_RUNID, plan: r.plan.replace(/\\/g, '/'), delivered: r.ok === true,
        ...(r.waitingLiteral && !r.ok ? {waitingLiteral:true} : {}),
        ...(r.reviewPending && !r.ok ? {reviewPending:r.reviewPending} : {}),
      };
      if (taskId) require('./lib/tenonrail-console-bus.cjs').record({ ...receipt, kind:'draft-accepted',project,order });
      console.log('[写稿受理] ' + JSON.stringify(receipt));
    }
    process.exit(r && r.ok ? 0 : 3);
  } catch (e) {
    console.error('[写稿机] 单入口失败：' + String((e && e.message) || e).slice(0, 200));
    process.exit(2);
  }
}
const KNOWN_FLAGS = ['--flags', '--self-check', '--next', '--slots', '--plan', '--genre', '--probe', '--fill',
  '--guide', '--dry-run', '--blueprint', '--anchors', '--strict', '--renew', '--write', '--check', '--deliver',
  '--surface', '--seed', '--title', '--ver', '--once', '--line', '--cell', '--roadmap', '--from',
  '--seed-missing', '--force', '--lenient', '--cells', '--prefix', '--help',
  '--brief', '--suite', '--term', '--zone', '--close', '--lane', '--draft', '--claims', '--triage', '--analyze', '--ask', '--target', '--dedup', '--replace', '--replace-all', '--order', '--order-hint',
  '--resume', '--run', '--hours', '--fill-literal', '--block', '--text', '--before', '--expect-source','--task-id'];
(function flagTypoGuard() {
  const bad = [];
  argv.forEach(function (a) {
    if (a.indexOf('--') !== 0) return;
    const name = String(a).split('=')[0];
    if (KNOWN_FLAGS.indexOf(name) >= 0) return;
    const hit = KNOWN_FLAGS.filter(function (k) { return k.indexOf(name) === 0 || name.indexOf(k) === 0; })[0];
    if (hit) bad.push(a + '（是不是 ' + hit + '？）');
  });
  if (bad.length) die(2, '不认识的参数：' + bad.join('，'));
})();
/* 2026-12-07：机器自报旗标面（机器可读），供「中控槽位 ⊇ 机器旗标」对账用。
   原来只有 --slots <格id>（查单个格），不是旗标面；13 台机器因此无法对账。 */
if (argv.indexOf('--flags') >= 0) {
  let slots = [];
  try {
    const INT = require('../regression/manifests/console-intents.json');
    const me = (INT.intents || []).filter(function (x) { return x.machine === 'tenonrail-draft-machine'; })[0];
    slots = me ? Object.keys(me.slots || {}) : [];
  } catch (e) { slots = []; }
  out({ machine: "tenonrail-draft-machine", flags: KNOWN_FLAGS, slots: slots });
  process.exit(0);
}
if (argv.indexOf('--draft') >= 0 || argv.some(function (a) { return a.indexOf('--draft=') === 0; })) {
  die(2, '写作成稿盖章走 node scripts/tenonrail-plan-gate.cjs --draft <稿>。写稿机没有 --draft。改稿走 --fill／--renew；差格先 --blueprint');
}
// B1 语义槽零辅助（2026-11-16，§brief）：只摊施工素材，不写正文、不生成语义、不判绿。
// 放在 --once／--check 之前——分支按序 if，放后面会被别的子命令先吃掉，clash 守卫就永远轮不到
// （同 2026-11-16r 的 --once 教训）。
// --brief --file=<产品文件> [--suite=<套件>] [--term=<git log -S 词>] [--plan=<稿>]
if (argv.indexOf('--brief') >= 0 || argv.some(function (a) { return a.indexOf('--brief=') === 0; })) {
  const clash = ['--check', '--deliver', '--anchors', '--fill', '--probe', '--blueprint', '--slots',
    '--next', '--surface', '--renew', '--seed', '--once', '--roadmap', '--analyze', '--triage']
    .some(function (x) { return argv.indexOf(x) >= 0 || argv.some(function (a) { return a.indexOf(x + '=') === 0; }); });
  if (clash) die(2, '--brief 与其他子命令一次只准一个');
  const brief = require('./lib/tenonrail-draft-brief.cjs');
  out(brief.briefOf({
    file: argVal('--file'), suite: argVal('--suite'),
    term: argVal('--term'), plan: argVal('--plan'),
  }));
  process.exit(0);
}

// 一次一格（手册 §2 第 8 条）：带 --once 的组合在**最前面**拦，不交后面各分支各判一遍。
// 放在这里的原因很实在：分支是按序 if，谁先命中谁 die——`--once --check x` 会被 --check
// 先吃掉并报「取证不足」，冲突提示永远轮不到（2026-11-16r 实跑撞到）。
if (argv.indexOf('--once') >= 0) {
  const others = argv.filter(function (a) {
    if (a === '--once' || a === '--dry-run') return false;
    if (a.indexOf('--genre') === 0 || a.indexOf('--cell') === 0 || a.indexOf('--line') === 0) return false;
    return a.indexOf('--') === 0;
  });
  if (others.length) die(2, '--once 与 ' + others.join('，') + ' 一次只准一个（一次一格，手册 §2 第 8 条）');
}

// ── 格位表与外层钉格（2026-11-16v） ──────────────────────────────────────────
// `--line=` 换一张格位表：流水面原先读死 playback-line.json，等于把整台机器绑在播放核一条线上。
// `--cell=` 显式钉格：编排层把「这一圈处理哪一格」钉死，不让写稿/落刀两机各自 pick 出两格。
function argVal(name) {
  const inline = argv.filter(function (a) { return a.indexOf(name + '=') === 0; })[0];
  if (inline) return inline.slice(name.length + 1);
  const at = argv.indexOf(name);
  if (at >= 0 && argv[at + 1] && argv[at + 1].indexOf('--') !== 0) return argv[at + 1];
  return '';
}
// 只读复核时，选项值与位置参数须分开，原话、标题和位置原话共享一个名额。
function reviewQuery(args) {
  const value={type:'string',multiple:true};
  const {values:v,positionals}=require('node:util').parseArgs({args,allowPositionals:true,options:{
    analyze:{type:'boolean',multiple:true},json:{type:'boolean'},'task-id':value,
    ask:value,title:value,target:value,lane:value
  }});
  const asks=[...(v.ask||[]),...(v.title||[])],targets=v.target||[];
  for(const arg of positionals)(/\.md$|^docs\//.test(arg)?targets:asks).push(arg);
  if(v.analyze?.length!==1 || v['task-id']?.length!==1 || asks.length!==1 || targets.length>1 ||
      v.lane?.length>1 || [...asks,...targets,...v['task-id'],...(v.lane||[])].some(x=>!x.trim()))
    throw Error('按原任务复核只收一个任务号、一份原话和至多一个目标，参数不得为空');
  return {ask:asks[0],target:targets[0]||'',lane:v.lane?.[0]||'',taskId:v['task-id'][0]};
}
function runAnalyzeTriage(ask, target) {
  /* 2026-11-26 断点修复：ask.cjs 用 `sh(['--analyze', 需求])` 把需求放位置参数，
     旧实现把 positional[0] 一律当 target（稿路径）⇒ analyze 收到 ask=''、orchestration 空。
     位置参数若不是 .md 稿路径，就是需求文本。 */
  const pos = positional[0] || '';
  const posIsTarget = /\.md$/.test(pos) || /^docs\//.test(pos);
  const a = ask || argVal('--ask') || argVal('--title') || (posIsTarget ? '' : pos);
  const t = target || argVal('--target') || (posIsTarget ? pos : '');
  const lane = argVal('--lane');
  let request={ask:a,target:t,lane};
  if(argv.some(x=>/^--task-id(?:=|$)/.test(x))) {
    try {request=reviewQuery(argv);} catch(error) {die(2,error.message);}
  }
  const analysis = analyzeLib.analyze(request);
  const triage = triageLib.triage({ask:request.ask,target:request.target,lane:request.lane,analysis});
  /* 2026-11-29 主人最高令（事前灌输，不是想完再追问）：
     分析一出来就把"什么是对的、怎么思考"并进去——这是思考的起点输入，不是产物检查。
     复用直写者同一份 thinkFirstGuide 口径，两台机想的是同一套正路。 */
  let thinkingGuide = [];
  try { thinkingGuide = require('./lib/tenonrail-draft-guide.cjs').thinkFirstGuide(); } catch (e) {}
  return { analysis: analysis, triage: triage, thinkingGuide: thinkingGuide };
}
const lineArg = argVal('--line');
const cellArg = argVal('--cell');
if (lineArg) {
  const lp = path.isAbsolute(lineArg) ? lineArg : path.join(lib.ROOT, lineArg);
  if (!fs.existsSync(lp)) die(2, '--line 指定的格位表不存在：' + lineArg);
  let okJson = true;
  try { JSON.parse(fs.readFileSync(lp, 'utf8')); } catch (e) { okJson = false; }
  if (!okJson) die(2, '--line 指定的格位表不是合法 JSON：' + lineArg);
  lib.setLine(lineArg);
}
if (cellArg) {
  if (!lib.readLine()) die(3, '取证不足：格位表读不到，钉不了格');
  const cf = lib.cellFactById(cellArg);
  if (!cf) die(2, '格位表里取不到该格：' + cellArg);
  if (cf.pointer === 'left') die(2, '格「' + cellArg + '」已 pointer=left，不再重跑；要补做请另起一格');
}
/* 选格只能有一个入口：钉了格就用钉的，没钉才问格位表。两处各写一遍就会漂。 */
function nextFor() {
  if (!cellArg) return lib.nextCell();
  const f = lib.cellFactById(cellArg);
  return f || { ok: false, why: 'NA(格位表里取不到该格：' + cellArg + ')', cell: null };
}

if (argv.indexOf('--help') >= 0) {
  process.stdout.write(road.text() + '\n');
  process.stdout.write('用法：node scripts/tenonrail-draft-machine.cjs --seed|--plan|--blueprint|--fill|--renew|--check|--deliver|--once ...\n');
  process.stdout.write('填格指路：node scripts/tenonrail-draft-machine.cjs --guide\n');
  process.exit(2);
}

if (argv.indexOf('--guide') >= 0) {
  const guideLib = require('./lib/tenonrail-draft-guide.cjs');
  const topic = argVal('--topic') || (positional[0] || 'all');
  const guidePlan = argVal('--plan') || '';
  const guideClaims = argVal('--claims') || '';
  const payload = {
    command: '--guide',
    topic: topic,
    thinkFirst: guideLib.thinkFirstGuide(),
    fillRoad: guideLib.fillRoad(),
    landSyntax: guideLib.landSyntaxGuide(),
    /* 2026-11-29 产出端规范：认旧债、不欠新债，产出即合规 */
    domainHygiene: guideLib.domainHygieneGuide(),
    claimsSyntax: guideLib.claimsFileShape(),
  };
  /* 给 --plan 就给这条稿的专属唯一正路（可直接照抄的命令序列），
     不给就只印抽象三段。指路做成正路：跳过它去猜 --slots／手拼命令没有借口。 */
  if (guidePlan) payload.road = guideLib.roadFor(guidePlan, guideClaims);
  if (topic === 'land' || topic === '落刀') {
    payload.landOnly = true;
  } else if (topic === 'claims' || topic === '拍板') {
    payload.claimsOnly = true;
  }
  out(payload);
  process.exit(0);
}

if (argv.indexOf('--resume') >= 0) {
  const resume = require('./lib/tenonrail-machine-resume.cjs');
  const clash = ['--fill', '--deliver', '--once', '--blueprint', '--check'].some(function (x) {
    return argv.indexOf(x) >= 0 || argv.some(function (a) { return a.indexOf(x + '=') === 0; });
  });
  if (clash) die(2, '--resume 与其他子命令一次只准一个');
  const code = resume.handleResume('写稿', resume.resolveDraftResume, { argv: argv });
  process.exit(code);
}

if (argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = lib.selfCheck(); } catch (e) {
    die(2, '自检抛错，不跳过、不降级', { error: String(e && e.message || e) });
  }
  out({
    verdict: r.ok ? 'green' : 'self-check-red',
    command: '--self-check',
    checks: r.checks,
    slotsVersion: r.slotsVersion,
    ruleStamp: r.ruleStamp,
    head: r.head,
    treeClean: r.treeClean,
    treeDirtyFiles: r.treeDirtyFiles,
    boundary: '本件只测槽表派生与共享件零写入；不测语义、不代替六项判据',
  });
  process.exit(r.ok ? 0 : 2);
}

// 六项章（手册 §3 --check，2026-11-16n）：开头先跑同一套 --self-check；零件自检红就不判章。
// 六项一律转调现成命令（tenonrail-draft-selfcheck 八面 ＋ plan-cut --check），本件不写第二份判据。
// 退码由纯函数 judgeSix 给：取证不足 3 → 状态槽 4（含「未开刀」）→ 用法 2 → 差格 1 → 全绿 0。
if (argv.indexOf('--check') >= 0 || argv.some(function (a) { return a.indexOf('--check=') === 0; })) {
  const other = argv.some(function (a) {
    return a === '--slots' || a.indexOf('--slots=') === 0 ||
      a === '--probe' || a.indexOf('--probe=') === 0 ||
      a === '--fill' || a.indexOf('--fill=') === 0 ||
      a === '--blueprint' || a.indexOf('--blueprint=') === 0 ||
      a === '--anchors' || a.indexOf('--anchors=') === 0;
  });
  if (other) die(2, '--check 与其他子命令一次只准一个');
  const inline = argv.filter(function (a) { return a.indexOf('--check=') === 0; })[0] || '';
  const target = inline ? inline.slice('--check='.length) : positional[0];
  if (!target) die(2, '--check 必须给一个目标稿路径');
  if (!fs.existsSync(path.isAbsolute(target) ? target : path.join(lib.ROOT, target))) {
    die(3, '取证不足：取不到目标稿', { na: ['NA(取不到目标稿：' + target + ')'] });
  }
  treeGuard();
  let sc;
  try { sc = lib.selfCheck(); } catch (e) {
    die(2, '零件自检抛错，不跑六项、不判章', { error: String(e && e.message || e) });
  }
  if (!sc.ok) {
    die(2, '零件自检红，不跑六项、不判章', { failed: sc.checks.filter(function (c) { return !c.ok; }) });
  }
  /* 2026-11-19 M2：出缺口读数之前先核「账末笔 hash ↔ 盘上 hash」。
     缺口是读正文关键词算的，手写含对关键词的正文就能让缺口变小；不先核账，读数会把「用手写字」
     当成「机器填了槽」。不符 ⇒ 读数不可信，直接停（判据与反例见 lib:tenonrail-machine-ledger 注释）。 */
  const drift = machineLedger.draftEditedAfterMachine(target);
  if (!drift.ok) {
    const freezeSt = require('./lib/tenonrail-draft-freeze-state.cjs');
    const fw = freezeSt.resolveWindow(lib.ROOT, target);
    const driftMsg = fw.frozenNotOpened
      ? '已冻结未开刀：稿面与机器账不符，禁止编辑器改；走 --fill／--renew --write，再 --check'
      : '稿已被非机器改动：先 --renew --write 重钉或重跑 --fill，在此之前缺口读数不可信';
    die(3, driftMsg, { drift: drift, frozenNotOpened: !!fw.frozenNotOpened });
  }
  comboGuard(target);
  const r = lib.checkSix(target, { slotsVersion: sc.slotsVersion });
  if (!r.ok) die(3, '取证不足：取不到目标稿', { na: r.na });
  /* 2026-11-25b（全机审查 W2）：与 --probe/--blueprint 同档——六项任一转调失败
     只记 na 时，原来被判成普通 six-red（退 1），应升为取证不足停机（退 3）。 */
  if (r.na && r.na.length) die(3, '取证不足：真闸读数缺失，停机不编', { na: r.na });
  /* --check 是「改稿收尾」的法定入口：line-drift 可能已重钉稿内行号，
     不记这一笔，pre-commit 会判「手改稿」。账本注释已把 check 列为合法动作。 */
  if (r.ok) ledgerRecord('check', path.isAbsolute(target) ? target : path.join(lib.ROOT, target));
  if (r.exitCode !== 0) {
    r.hint = road.hintFor(target);
    process.stderr.write(r.hint + '\n');
  }
  out(Object.assign({ command: '--check', selfCheck: 'green' }, r));
  process.exit(r.exitCode);
}

// 交付门（手册 §3 --deliver）：开头同样先跑 --self-check。
// 未开刀走写完门；已开刀走 cut 交付门。可交才盖齐＋凭据。
// 二段式：--check 出读数，本门只判「能不能交」——「绿」不等于「可交付」（第七零件）。
if (argv.indexOf('--deliver') >= 0 || argv.some(function (a) { return a.indexOf('--deliver=') === 0; })) {
  beginDraftWorkClose('deliver', '');
  const other = argv.some(function (a) {
    return a === '--slots' || a.indexOf('--slots=') === 0 ||
      a === '--probe' || a.indexOf('--probe=') === 0 ||
      a === '--fill' || a.indexOf('--fill=') === 0 ||
      a === '--blueprint' || a.indexOf('--blueprint=') === 0 ||
      a === '--anchors' || a.indexOf('--anchors=') === 0 ||
      a === '--check' || a.indexOf('--check=') === 0;
  });
  if (other) die(2, '--deliver 与其他子命令一次只准一个');
  const inline = argv.filter(function (a) { return a.indexOf('--deliver=') === 0; })[0] || '';
  const planArg = argv.filter(function (a) { return a.indexOf('--plan=') === 0; })[0] || '';
  let target = inline ? inline.slice('--deliver='.length) : positional[0];
  if (!target && planArg) target = planArg.slice('--plan='.length);
  if (!target) {
    die(2, '--deliver 必须给一个目标稿路径（正路：--deliver <稿> 或 --deliver --plan=<稿>；勿把 --plan= 当位置参数）');
  }
  DRAFT_WORK_CTX.plan = String(target).replace(/\\/g, '/');
  if (!fs.existsSync(path.isAbsolute(target) ? target : path.join(lib.ROOT, target))) {
    die(3, '取证不足：取不到目标稿', { na: ['NA(取不到目标稿：' + target + ')'] });
  }
  treeGuard();
  let sc;
  try { sc = lib.selfCheck(); } catch (e) {
    die(2, '零件自检抛错，不判交付', { error: String(e && e.message || e) });
  }
  if (!sc.ok) {
    die(2, '零件自检红，不判交付', { failed: sc.checks.filter(function (c) { return !c.ok; }) });
  }
  const drift = machineLedger.draftEditedAfterMachine(target);
  if (!drift.ok) {
    const freezeSt = require('./lib/tenonrail-draft-freeze-state.cjs');
    const fw = freezeSt.resolveWindow(lib.ROOT, target);
    const driftMsg = fw.frozenNotOpened
      ? '已冻结未开刀：稿面与机器账不符，禁止编辑器改；走 --fill／--renew --write，再 --check 与 --deliver'
      : '稿已被非机器改动：先 --renew --write 重钉或重跑 --fill，在此之前缺口读数不可信';
    die(3, driftMsg, { drift: drift, frozenNotOpened: !!fw.frozenNotOpened });
  }
  comboGuard(target);
  const deliveryPath = path.resolve(lib.ROOT, target);
  const deliveryRel = path.relative(lib.ROOT, deliveryPath).replace(/\\/g, '/');
  const deliverySource = fs.readFileSync(deliveryPath, 'utf8');
  if (/^docs\/wip\/_drafts\/[^/]+\.md$/i.test(deliveryRel) && !lib.headOpened(deliverySource)) {
    try {
      require('./lib/tenonrail-draft-fill-heart.cjs').refreshLateReplacementSuite(lib.ROOT, deliveryRel, deliverySource);
    } catch (error) {
      die(7, '交付正文和本稿套件未同步：' + error.message);
    }
  }
  const r = lib.deliverOne(target, { slotsVersion: sc.slotsVersion });
  if (!r.ok) die(3, '取证不足：取不到目标稿', { na: r.na });
  lib.finishDeliver(target, r);
  let commitNote = '';
  if (r.exitCode === 0 && r.deliverable !== false) {
    const cm = require('./lib/tenonrail-plan-commit.cjs').commitAfterDeliver(target, {});
    if (!cm.ok && !cm.skipped) {
      die(1, '交付绿但入库未绿：' + (cm.why || ''), { commit: cm });
    }
    commitNote = cm.skipped ? '入库：无改动跳过' : ('入库：' + (cm.sha || 'ok'));
  }
  /* 小稿直接落刀（2026-11-20i，主人授权）：A 档（≤6 个产品文件、有落刀正文、不碰敏感域）
     写完就落，不再等「开工」口令；B 档照旧等口令。关：TENONRAIL_AUTO_CUT=0。
     子进程带 TENONRAIL_NO_AUTO_CUT=1，防「落刀里的 deliver 再触发一次落刀」。 */
  let autoCut = null;
  /* 2026-11-27 事故3根修 + 2026-11-28 交付真章：准入不能只看 exit/deliverable 代理——
     空槽稿曾骗过这两项，autoCut 误触发 kickoff 写"状态：已开刀"（产品一行没改）。
     写完门（施工语言齐）只是第一道；但直调 lib.deliverOne 的路曾判绿不盖章 ⇒
     稿面「写作成稿：未齐／无交付：绿」也被自动落刀。这里两道都过才准自动落刀：
     写完门真判据 + 交付真章（stampDraft 盖的 `交付：绿`），把"判绿没盖章"的路堵在产生端。 */
  let writeReady = false;
  let deliveryStamped = false;
  try {
    const fullTarget = path.isAbsolute(target) ? target : path.join(lib.ROOT, target);
    const draftSrc = fs.readFileSync(fullTarget, 'utf8');
    writeReady = require('./lib/tenonrail-plan-write-shell.cjs').checkWriteDraft(draftSrc).ok === true;
    deliveryStamped = /^交付：\s*绿/m.test(String(draftSrc).split(/\r?\n/).slice(0, 40).join('\n'));
  } catch (eW) { writeReady = false; deliveryStamped = false; }
  if (r.exitCode === 0 && r.deliverable !== false && writeReady && deliveryStamped) {
    try { autoCut = require('./lib/tenonrail-draft-tier.cjs').maybeAutoCut(target, { root: lib.ROOT }); }
    catch (eAuto) { autoCut = { skipped: 'error', why: String(eAuto && eAuto.message || eAuto) }; }
  } else if (r.exitCode === 0 && (!writeReady || !deliveryStamped)) {
    autoCut = { skipped: 'write-incomplete', why: (!writeReady ? '写完门未过（槽没填齐）' : '交付未盖章（无交付：绿，判绿不等于盖章）') + '，不自动落刀' };
  }
  recordReviewWait('deliver',deliveryRel,r.reviewPending);
  out(Object.assign({ command: '--deliver', selfCheck: 'green',
    commit: commitNote || '未交付绿，未入库', autoCut: autoCut }, r));
  closeDraftWork(Object.assign({ command: '--deliver', plan: target }, r));
  process.exit(r.exitCode);
}

// 未实现表已清空（见文件头 UNIMPLEMENTED 注释）；保留循环是因为将来的刀还要往表里加，
// 表非空时这里就是唯一的拦截点——删掉它，加进表的命令会被当成真命令跑。
for (let i = 0; i < UNIMPLEMENTED.length; i++) {
  if (argv.some(function (a) { return a === UNIMPLEMENTED[i] || a.indexOf(UNIMPLEMENTED[i] + '=') === 0; })) {
    die(2, UNIMPLEMENTED[i] + ' 本轮未实现（取证器／填槽器／盖章器属后续刀），不伪装绿');
  }
}

if (argv.indexOf('--next') >= 0) {
  const r = nextFor();
  if (!r.ok) die(2, r.why);
  out({ verdict: r.cell ? 'green' : 'no-next-cell', command: '--next', next: r });
  process.exit(0);
}

// 填槽器（手册 §3 --fill）：机械槽＝台账墙＋引文槽＋拍板；语义槽按唯一 path:line 填；已开刀稿冻结。
// 开头先跑同一套 --self-check，零件自检红就不写稿（手册 §3）。
if (argv.indexOf('--fill') >= 0 || argv.some(function (a) { return a.indexOf('--fill=') === 0; })) {
  beginDraftWorkClose('fill', '');
  const other = argv.some(function (a) {
    return a === '--slots' || a.indexOf('--slots=') === 0 ||
      a === '--probe' || a.indexOf('--probe=') === 0;
  });
  if (other) die(2, '--fill 与 --slots／--probe 一次只准一个（一次两格／两命令拒绝）');
  if (positional.length > 1) die(2, '--fill 一次只准一格（手册 §10 反证 8）');
  let sc;
  try { sc = lib.selfCheck(); } catch (e) {
    die(2, '零件自检抛错，不写稿、不跳过、不降级', { error: String(e && e.message || e) });
  }
  if (!sc.ok) {
    die(2, '零件自检红，不派生、不写稿', { failed: sc.checks.filter(function (c) { return !c.ok; }) });
  }
  const planArg = argv.filter(function (a) { return a.indexOf('--plan=') === 0; })[0] || '';
  const planRel = planArg ? planArg.slice('--plan='.length) : '';
  if (planRel) DRAFT_WORK_CTX.plan = String(planRel).replace(/\\/g, '/');
  if (planRel && positional[0]) {
    const c = cellOf(positional[0]);
    const d = c && c.draft ? String(c.draft).replace(/\\/g, '/') : '';
    if (d && path.resolve(lib.ROOT, d) !== path.resolve(lib.ROOT, planRel)) {
      die(2, '--fill 的 --plan 与格位表里这一格的稿不一致：格 ' + positional[0] + ' = ' + d + '，给了 ' + planRel);
    }
  }
  const dryRun = argv.indexOf('--dry-run') >= 0;
  let claimsRel = argVal('--claims');
  if (!claimsRel && planRel) {
    try {
      claimsRel = require('./lib/tenonrail-supervisor-round.cjs').resolveClaimsForPlan(planRel) || claimsRel;
    } catch (eClaims) { /* 配对件缺席不拦 */ }
  }
  /* 抄拍板三步收口到 lib 的 applyClaims（2026-11-28 事故2根修）：CLI --fill 与零成本入口
     --ask 都走同一处，杜绝"抄写只写在 CLI、ask 直调 lib 把它绕过去"的空槽稿。 */
  const claimsLib = require('./lib/tenonrail-draft-fill-claims.cjs');
  const replaceArg = (argv.filter(function (a) { return a.indexOf('--replace=') === 0; })[0] || '').slice('--replace='.length);
  const claimsMeta = claimsLib.applyClaims(planRel, claimsRel, {
    dryRun: dryRun, root: lib.ROOT, replaceArg: replaceArg,
    /* 2026-12-09 主人令：--replace-all 让整表以本次清单为准（旧占位行删除，
       否则一次无条件 fill 留下的旧行会永久占位，真锚永远进不去）。 */
    replaceAll: argv.indexOf('--replace-all') >= 0,
  });
  const r = lib.fillCell({
    cell: positional[0] || '',
    plan: planRel,
    dryRun: dryRun,
    claimsRel: claimsRel || '',
  });
  Object.assign(r, claimsMeta);
  /* 2026-12-09 主人令（黑箱产稿）：产品文件清单从落刀正文派生——**无条件**执行。
     挂在 applyClaims 里会被「claimsRel 为空就早退」跳过（实测稿里清单节恒空、
     每次产稿卡「清单可解析」）。放在 fillCell 之后：落刀正文已进稿，派生只补空节。 */
  if (!dryRun && planRel) {
    try {
      r.derivedProductList = claimsLib.deriveProductList(planRel, lib.ROOT, false);
    } catch (eDerive) { /* 派生失败不挡主流程 */ }
  }
  if (claimsRel && !r.filledClaims && /取不到拍板清单/.test(String(r.claimsReason || ''))) {
    r.ok = false;
    r.exitCode = 3;
    /* 错用法要顶到顶层：不是内联文本就明确指路，别让「拍板空」把人晾在空转里（2026-11-22 夜）。 */
    if (/不是内联文本/.test(String(r.claimsReason || ''))) {
      r.reason = String(r.claimsReason || '');
    }
  }
  /* 2026-11-19 M1：--fill 真写盘也要记账，与 --renew 对齐。不记两头坏——合法 fill 会被
     pre-commit 判成手改（假红），而「这一格是机器填的」在账上也没有物证。
     必须记在 applyAfterFill 之前：那一步会把 heartWrote 折算成 written，混淆「稿写了」与「锁件写了」。 */
  if (r.written && !dryRun && r.plan) {
    ledgerRecord('fill', path.isAbsolute(r.plan) ? r.plan : path.join(lib.ROOT, r.plan));
  }
  Object.assign(r, require('./lib/tenonrail-draft-fill-heart.cjs').applyAfterFill(r, lib.ROOT));
  if (r.heartWrote) r.written = true;
  if (r.landCopied) r.written = true;
  /* heart／claims 写盘后语义槽可能已齐，勿被 fillCell 早先的退 3 挡住写完门（2026-11-21 接缝） */
  if (!dryRun && planRel && r.exitCode === 3 && (r.heartWrote || r.landCopied || r.filledClaims) && !r.heartShell) {
    const afterHeart = lib.probePlan(planRel);
    if (afterHeart.ok && afterHeart.nonWallGapCount === 0) {
      const shell = require('./lib/tenonrail-plan-write-shell.cjs');
      const fsH = require('fs');
      const fullH = path.isAbsolute(planRel) ? planRel : path.join(lib.ROOT, planRel);
      const wd = shell.checkWriteDraft(fsH.readFileSync(fullH, 'utf8'));
      if (wd.ok) {
        r.exitCode = afterHeart.draftGreen ? 0 : 1;
        r.unfillable = [];
        r.reason = (r.reason || '') + '；heart 写盘后复探齐，可进写完门';
      }
    }
  }
  /* 正路推到终点：填格 0/1 同笔走写完门（heart 复探后也可能为 0/1）。停在 fill 退 1 就是口头宣布。 */
  if (!dryRun && planRel && (r.exitCode === 0 || r.exitCode === 1)) {
    if (r.frozenNotOpened && !claimsRel) {
      r.deliverSkipped = '冻结窗无 --claims：不自动 --deliver；写盘后请 --check 再 --deliver';
    } else {
    const d = lib.deliverOne(planRel, { slotsVersion: sc.slotsVersion });
    r.deliverable = d.deliverable;
    r.deliverVerdict = d.verdict;
    r.blockedBy = d.blockedBy;
    r.writeDraftOk = d.writeDraftOk;
    r.phase = d.phase;
    if (lib.finishDeliver(planRel, d)) {
      r.exitCode = 0;
      r.ok = true;
      r.reason = (r.reason || '') + '；写完门绿，已盖齐＋凭据';
      const cm = require('./lib/tenonrail-plan-commit.cjs').commitAfterDeliver(planRel, {});
      if (!cm.ok && !cm.skipped) {
        r.exitCode = 1;
        r.ok = false;
        r.reason = (r.reason || '') + '；交付绿但入库未绿：' + (cm.why || '');
      } else if (cm.sha) {
        r.commitSha = cm.sha;
      }
    } else if (d.verdict === 'write-incomplete') {
      if (d.reviewPending && lib.cleanFillForReview(r,d)) r.reviewPending=d.reviewPending;
      r.exitCode = 1;
      r.reason = (r.reason || '') + '；写完门未过：' + (d.blockedBy || []).join('；');
    }
    }
  }
  if (!dryRun && r.exitCode===3 && !r.frozenNotOpened) {
    const held=lib.probeReviewOnly(r,planRel,{slotsVersion:sc.slotsVersion});
    if (held) Object.assign(r,{reviewPending:held.reviewPending,blockedBy:held.blockedBy,deliverable:false});
  }
  const guideLib = require('./lib/tenonrail-draft-guide.cjs');
  const claimsFull = claimsRel
    ? (path.isAbsolute(claimsRel) ? claimsRel : path.join(lib.ROOT, claimsRel))
    : '';
  guideLib.attachFillGuides(r, { claimsPath: claimsFull });
  guideLib.printFillGuideHuman(r);
  recordReviewWait('fill',planRel,r.reviewPending);
  out(Object.assign({ command: '--fill', selfCheck: 'green' }, r));
  closeDraftWork(Object.assign({ command: '--fill', plan: planRel || r.plan }, r));
  process.exit(r.exitCode);
}

// 状态取证器（手册 §3 --probe）：对一份真稿现跑双门，只吐状态读数。
// 不解析 [FAIL] 反推槽位、不写稿、不写台账；稿红退 1，交写稿机器内部补槽。
if (argv.indexOf('--probe') >= 0 || argv.some(function (a) { return a.indexOf('--probe=') === 0; })) {
  if (argv.indexOf('--slots') >= 0 || argv.some(function (a) { return a.indexOf('--slots=') === 0; })) {
    die(2, '--probe 与 --slots 一次只准一个（一次两格／两命令拒绝）');
  }
  const inline = argv.filter(function (a) { return a.indexOf('--probe=') === 0; })[0] || '';
  const target = inline ? inline.slice('--probe='.length) : positional[0];
  if (!target) die(2, '--probe 必须给一个目标稿路径');
  let r;
  try { r = lib.probePlan(target); } catch (e) {
    die(2, '状态取证抛错，不跳过、不降级', { error: String(e && e.message || e) });
  }
  if (!r.ok) die(3, '取证不足：取不到目标稿', { na: r.na });
  if (r.na.length) die(3, '取证不足：真闸读数缺失，停机不编', { na: r.na });
  out(Object.assign({ command: '--probe' }, r));
  if (!r.treeClean) process.exit(4);
  process.exit(r.draftGreen ? 0 : 1);
}

// 命令面核（手册 §3／§4.4 第八零件）：核「手册命令表写的」与「源码真有的」是否一致。
// 只管诚实（写出来的必须真、标了未落地的必须真没落地），不管完备（不要求把内部命令全公开）。
// 四档读数 missing／ghost／stale／pending，前三档退 1；pending 是诚实欠账，只记账不红。
if (argv.indexOf('--surface') >= 0 || argv.some(function (a) { return a.indexOf('--surface=') === 0; })) {
  const inline = argv.filter(function (a) { return a.indexOf('--surface=') === 0; })[0] || '';
  const target = inline ? inline.slice('--surface='.length) : positional[0];
  if (!target) die(2, '--surface 必须给一份手册路径（它核的是手册里的命令表）');
  const fullPath = path.isAbsolute(target) ? target : path.join(lib.ROOT, target);
  if (!fs.existsSync(fullPath)) die(3, '取不到 --surface 指定的手册：' + target);
  const docText = fs.readFileSync(fullPath, 'utf8');
  const rows = surf.parseDocCommands(docText);
  const sources = {};
  rows.forEach(function (r) {
    if (Object.prototype.hasOwnProperty.call(sources, r.file)) return;
    try {
      sources[r.file] = fs.readFileSync(path.join(lib.ROOT, r.file), 'utf8');
    } catch (e) {
      sources[r.file] = null;   // 文件不存在＝missing，不是抛错停机：这正是要报的读数之一
    }
  });
  const res = surf.surfaceDiff({ docText: docText, sources: sources });
  out(Object.assign({ command: '--surface', doc: target }, res));
  process.exit(res.exitCode);
}

// 锚体检（手册 §6 第四层）：落笔前把每条 path:line 过一遍，看哪些锚已经漂了。
// 只读、不改稿、不判绿：red 仍归 tenonrail-plan-cut --check 与 tenonrail-plan-live，这里只摊开读数。
// 默认退 1 只在「有 drift 或有 missing」时——bare 如实标「不可验」，不红。
// 加 --strict：bare 也退 1（要「每条锚都可验」的稿用严格档；退几由 anchorsExitCode 纯函数定）。
if (argv.indexOf('--anchors') >= 0 || argv.some(function (a) { return a.indexOf('--anchors=') === 0; })) {
  const inline = argv.filter(function (a) { return a.indexOf('--anchors=') === 0; })[0] || '';
  const target = inline ? inline.slice('--anchors='.length) : positional[0];
  if (!target) die(2, '--anchors 必须给一个目标稿路径');
  const fullPath = path.isAbsolute(target) ? target : path.join(lib.ROOT, target);
  if (!fs.existsSync(fullPath)) die(2, '取不到 --anchors 指定的稿：' + target);
  const strict = argv.indexOf('--strict') >= 0;
  const a = lib.auditAnchors(fs.readFileSync(fullPath, 'utf8'));
  out(Object.assign({ command: '--anchors', plan: target, strict: strict }, a));
  process.exit(lib.anchorsExitCode(a, strict));
}

// 施工顺序图（2026-11-20，第十一零件）：只读，摊落刀正文动作序列 + 锚读数。
if (argv.indexOf('--order') >= 0 || argv.some(function (a) { return a.indexOf('--order=') === 0; })) {
  const clash = ['--check', '--deliver', '--anchors', '--fill', '--probe', '--blueprint', '--slots',
    '--next', '--surface', '--renew', '--seed', '--once', '--roadmap', '--brief']
    .some(function (x) {
      return argv.indexOf(x) >= 0 || argv.some(function (a) { return a.indexOf(x + '=') === 0; });
    });
  if (clash) die(2, '--order 与其他子命令一次只准一个');
  const inline = argv.filter(function (a) { return a.indexOf('--order=') === 0; })[0] || '';
  const target = inline ? inline.slice('--order='.length) : positional[0];
  if (!target) die(2, '--order 必须给一个目标稿路径');
  const fullPath = path.isAbsolute(target) ? target : path.join(lib.ROOT, target);
  if (!fs.existsSync(fullPath)) die(2, '取不到 --order 指定的稿：' + target);
  const raw = fs.readFileSync(fullPath, 'utf8');
  const audit = lib.auditAnchors(raw);
  const ord = require('./lib/tenonrail-draft-order.cjs');
  const hintLib = require('./lib/tenonrail-draft-order-hint.cjs');
  const res = ord.orderOf(raw, audit);
  (res.skipped || []).forEach(function (s) {
    if (s.message) console.error(s.message);
  });
  const orderHint = argVal('--order-hint') || '';
  const hintCode = hintLib.hintExitCode({ orderHint: orderHint || undefined });
  if (hintCode === 2) die(2, '--order-hint 须为 skip／short／long 之一');
  const enriched = hintLib.attachOrderHintFields(res, orderHint || null);
  out(enriched);
  const code = Math.max(ord.orderExitCode(res), hintCode);
  process.exit(code);
}

// 换新器／重钉（手册 §8，第九零件）：锚漂了就把行号改对，人肉重钉一直是这台机器的固定开销。
// 只改行号：drift 且唯一可定位、且非区间锚；引文／槽值／B 层读数一律不动（那是重新取证，不是重钉）。
// 默认干跑——重钉是改稿，改稿默认不该悄悄发生；`--write` 才落盘，`--fill` 补墙默认写是因为它可逆且有备份。
const dedupPlan = lib.dedupPlan; /* 纯函数在 lib（带自检反锁），这里只留命令面 */

/* 2026-12-10 补哨兵正路：落刀正文的「换成」是【待填】哨兵时，这是 agent 唯一的语义决策点。
   稿是 444 冻结、归属 draft 只许 --fill/--claims/--renew，而 fillCell 要外部 claims 文件——
   门口/guide/阶梯都说「在稿里哨兵处补字面」，却没有任何命令能做。这里补那个入口：
   机器内部解锁写盘+记账，不走外部 claims，不碰产品树。 */
if (argv.indexOf('--fill-literal') >= 0) {
  const clash = ['--check', '--deliver', '--anchors', '--fill', '--probe', '--blueprint', '--slots',
    '--next', '--surface', '--renew', '--seed', '--once', '--roadmap', '--dedup']
    .some(function (x) { return argv.indexOf(x) >= 0 || argv.some(function (a) { return a.indexOf(x + '=') === 0; }); });
  if (clash) die(2, '--fill-literal 与其他子命令一次只准一个');
  const argOf = function (name) {
    const hit = argv.find(function (a) { return a.indexOf('--' + name + '=') === 0; });
    return hit ? hit.slice(name.length + 3) : '';
  };
  const target = positional[0];
  if (!target) die(2, '--fill-literal <稿>：须给目标稿（位置参数）');
  const fullPath = inRootAbs(target, lib.ROOT);
  if (!fullPath) die(2, '--fill-literal 路径越出仓库根（不许 .. 或绝对路径）：' + target);
  const relTarget = path.relative(lib.ROOT, fullPath).replace(/\\/g, '/');
  if (!/^docs\/wip\/_drafts\/[^/]+\.md$/i.test(relTarget)) die(2, '--fill-literal 只改 _drafts 下的稿：' + relTarget);
  if (!fs.existsSync(fullPath)) die(2, '取不到 --fill-literal 指定的稿：' + target);
  const blockNo = Number(argOf('block') || '1');
  const expected = argOf('expect-source');
  const text = argOf('text');
  const before = argOf('before');
  if (!Number.isSafeInteger(blockNo) || blockNo < 1 || !/^[a-f0-9]{64}$/i.test(expected)) {
    die(2, '须提供原块号和当前稿的 SHA-256（--expect-source）');
  }
  if (!text.trim() || /^\s*```/m.test(text) || /【待填】|待人确认|目标字面|TODO|FIXME/.test(text)) {
    die(2, '--text 须给真字面（不许哨兵/占位文字）');
  }
  const { taskId } = JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}');
  const project = require('./lib/tenonrail-paths.cjs').currentProject()?.project;
  const evidence = require('./lib/tenonrail-console-bus.cjs').inspect();
  if (!taskId || !project || evidence.readError || evidence.damagedLines.length || evidence.rows.findLast(row =>
    row.kind==='draft-accepted' && row.taskId===taskId && row.project===project)?.plan!==relTarget
    || evidence.rows.some(row => row.kind==='skill-cancelled' && row.taskId===taskId && row.project===project)) {
    die(7, '当前项目的原任务没有这份稿的受理回执，或任务已取消');
  }
  const raw = fs.readFileSync(fullPath, 'utf8');
  if (require('node:crypto').createHash('sha256').update(raw).digest('hex') !== expected.toLowerCase()) {
    die(7, '稿内容已变化，先回读原稿和块号');
  }
  const route = require('./lib/tenonrail-draft-route.cjs');
  const previous = route.stateFromLedger(relTarget);
  if (lib.headOpened(raw) || previous === 'delivered' || previous === 'landed') die(7, '已交付或开刀的稿不可补写');
  let scoped=raw;
  if (/^product-[a-f0-9]{64}$/.test(taskId) && route.draftLiteralBlocks(raw).length>1) {
    try {
      const first=route.draftLiteralBlocks(raw).find(v=>v.number===blockNo);
      scoped=require('./tenonrail-chain-run.cjs').approvedLiteralSource(raw,relTarget,{project,taskId},
        {file:first?.file,before:before||first?.before,after:text});
    } catch (e) { die(7,'原稿旁证核对失败：'+e.message); }
  }
  const patch = route.replaceDraftLiteral(scoped, blockNo, text, before, project);
  if (!patch.ok) die(patch.code ? 7 : 2, patch.why);
  const proof=require('./tenonrail-intent-map.cjs').assess(patch.source,{project,taskId},relTarget);
  if (!proof?.checked || !proof.ok || (!patch.remaining && proof.version && !proof.review?.ok))
    die(7,'补字未写入，须按原话复验 '+(proof?.missing?.join('、')||'缺本稿复审回执'));
  {
    const block = route.draftLiteralBlocks(raw).find(entry => entry.number===blockNo);
    const file = block?.file || '';
    const paths = require('./lib/tenonrail-paths.cjs');
    if (!/^(?:content|api|includes|mobile|pay|download|share|legal)\/[\w./-]+$/.test(file)
        || path.posix.normalize(file)!==file) die(7, '原块没有可核验的产品路径');
    try {
      const root = fs.realpathSync(paths.projectHome());
      const target = path.resolve(root,file);
      if (fs.realpathSync(target)!==target) throw Error('产品行锚经过链接');
      const live = fs.readFileSync(target,'utf8').replace(/\r\n/g,'\n');
      const expectedBefore = (before || block?.before || '').replace(/\r\n/g,'\n');
      if (!expectedBefore.trim() || live.indexOf(expectedBefore)<0 || live.indexOf(expectedBefore)!==live.lastIndexOf(expectedBefore)) {
        throw Error('原块行锚在当前项目产品件中必须唯一命中');
      }
      if (expectedBefore===text.replace(/\r\n/g,'\n')) throw Error('目标字面和原文相同');
    } catch (error) { die(7, '补写原文核对失败：'+error.message); }
  }
  const backup = path.join(os.tmpdir(), 'tenonrail-filllit-' + path.basename(fullPath) + '.' + Date.now() + '.bak');
  fs.writeFileSync(backup, raw, 'utf8');
  if (fs.readFileSync(fullPath, 'utf8') !== raw) die(7, '校验后稿内容又变了，先回读原稿');
  fs.writeFileSync(fullPath, patch.source, 'utf8');
  let ledgerOk = true;
  try {
    require('./lib/tenonrail-machine-ledger.cjs').record(lib.ROOT, 'fill-literal', relTarget,
      { by: '--fill-literal', reason: '补落刀正文第' + blockNo + '块哨兵真字面' });
  } catch (eLedger) { ledgerOk = false; }
  let stateOk = patch.remaining > 0;
  if (!stateOk) {
    route.appendStateEvent(relTarget, 'filled', 'fill-literal');
    stateOk = route.stateFromLedger(relTarget) === 'filled';
    if (!stateOk) fs.writeFileSync(fullPath, raw, 'utf8');
  }
  out({ command:'--fill-literal', plan:relTarget, taskId, ok:stateOk && ledgerOk, written:stateOk,
    block:blockNo, remaining:stateOk ? patch.remaining : patch.remaining+1, chars:text.length, backup, ledgerOk, stateOk,
    state:!stateOk ? 'ledger-failed' : patch.remaining ? 'partial' : 'filled' });
  process.exit(stateOk && ledgerOk ? 0 : 1);
}

if (argv.indexOf('--dedup') >= 0 || argv.some(function (a) { return a.indexOf('--dedup=') === 0; })) {
  const clash = ['--check', '--deliver', '--anchors', '--fill', '--probe', '--blueprint', '--slots', '--next', '--surface', '--renew', '--seed', '--once', '--roadmap']
    .some(function (x) {
      return argv.indexOf(x) >= 0 || argv.some(function (a) { return a.indexOf(x + '=') === 0; });
    });
  if (clash) die(2, '--dedup 与其他子命令一次只准一个');
  const inline = argv.filter(function (a) { return a.indexOf('--dedup=') === 0; })[0] || '';
  const target = inline ? inline.slice('--dedup='.length) : positional[0];
  if (!target) die(2, '--dedup 必须给一个目标稿路径');
  /* 2026-11-25b（审查机复核本轮改动时抓到的漏网）：--dedup 是写盘操作（已纳入路线闸），
     fullPath 原来仍用不校验的 path.join + 字符串前缀——与 W1 同款穿越。补 root 边界。 */
  const fullPath = inRootAbs(target, lib.ROOT);
  if (!fullPath) die(2, '--dedup 路径越出仓库根（不许 .. 或绝对路径）：' + target);
  if (!fs.existsSync(fullPath)) die(2, '取不到 --dedup 指定的稿：' + target);
  const relTarget = path.relative(lib.ROOT, fullPath).replace(/\\/g, '/');
  if (!/^docs\/.+\.md$/i.test(relTarget)) die(2, '--dedup 只改 docs/ 下的 .md 稿：' + relTarget);
  const raw = fs.readFileSync(fullPath, 'utf8');
  const res = dedupPlan(raw);
  const write = argv.indexOf('--write') >= 0;
  let backup = null;
  if (write && res.changed) {
    backup = path.join(require('os').tmpdir(), 'tenonrail-dedup-' + Date.now() + '.md');
    fs.writeFileSync(backup, raw, 'utf8');
    fs.writeFileSync(fullPath, res.src, 'utf8');
    try {
      require('./lib/tenonrail-machine-ledger.cjs').record(lib.ROOT, 'fill', relTarget, { by: '--dedup 去重同名节' });
    } catch (e) { /* 记账失败不静默改结果，但也不阻断写盘 */ }
  }
  out({
    command: '--dedup',
    plan: relTarget,
    ok: true,
    changed: res.changed,
    written: !!(write && res.changed),
    drops: res.drops,
    backup: backup,
    boundary: '同名 `## ` 只保留正文最长的一份；只改这一份稿，不写产品树；默认干跑，--write 才落盘（写前备份）。'
  });
  process.exit(0);
}

if (argv.indexOf('--renew') >= 0 || argv.some(function (a) { return a.indexOf('--renew=') === 0; })) {
  const clash = ['--check', '--deliver', '--anchors', '--fill', '--probe', '--blueprint', '--slots', '--next', '--surface']
    .some(function (x) {
      return argv.indexOf(x) >= 0 || argv.some(function (a) { return a.indexOf(x + '=') === 0; });
    });
  if (clash) die(2, '--renew 与其他子命令一次只准一个');
  const inline = argv.filter(function (a) { return a.indexOf('--renew=') === 0; })[0] || '';
  const target = inline ? inline.slice('--renew='.length) : positional[0];
  if (!target) die(2, '--renew 必须给一个目标稿路径');
  /* 2026-11-25b（W1）：先过 root 边界再 existsSync，绝不让 docs/../../ 探测/写仓外文件。 */
  const fullPath = inRootAbs(target, lib.ROOT);
  if (!fullPath) die(2, '--renew 路径越出仓库根（不许 .. 或绝对路径）：' + target);
  if (!fs.existsSync(fullPath)) die(2, '取不到 --renew 指定的稿：' + target);
  const relTarget = path.isAbsolute(target) ? path.relative(lib.ROOT, target).replace(/\\/g, '/') : String(target).replace(/\\/g, '/');
  if (!/^docs\/.+\.md$/i.test(relTarget)) {
    die(2, '--renew 只改 docs/ 下的 .md 稿；不改产品、脚本或格位表：' + relTarget);
  }
  const raw = fs.readFileSync(fullPath, 'utf8');
  const before = lib.auditAnchors(raw);
  const plan = lib.renewPlan(raw, before);
  const write = argv.indexOf('--write') >= 0;
  const opened = lib.headOpened(raw);
  const freezeSt = require('./lib/tenonrail-draft-freeze-state.cjs');
  const freezeWin = freezeSt.resolveWindow(lib.ROOT, relTarget);
  const headEdits = opened ? lib.openedHeadRollbackEdits(raw, before, lib.ROOT) : { fullLine: [] };
  // 已开刀：语义槽仍拒 --fill；机械重钉（drift）与文首真演回滚同步机器自决，不靠主人撤销冻结。
  if (write && opened) {
    const gate = lib.canRenewOpenedWrite(plan, headEdits, raw);
    if (!gate.ok) die(4, gate.why, { phase: 'opened' });
  }
  if (write && plan.edits.length && freezeWin.frozenNotOpened) {
    const pre = freezeSt.preWriteFreezeAlign(freezeWin);
    if (!pre.ok) die(3, pre.why || '冻结窗写盘前对账失败', { freeze: freezeWin.lockFile });
  }
  // 写盘前跑同一套零件自检（与 --fill 同口径）：自检红就不写盘。干跑不跑——它不落笔。
  if (write) {
    let sc;
    try { sc = lib.selfCheck(); } catch (e) {
      die(2, '零件自检抛错，不重钉、不写盘', { error: String(e && e.message || e) });
    }
    if (!sc.ok) die(2, '零件自检红，不重钉、不写盘', { failed: sc.checks.filter(function (c) { return !c.ok; }) });
  }
  let backup = null;
  let after = before;
  let freezeRefresh = null;
  if (write && (plan.edits.length || (headEdits.fullLine && headEdits.fullLine.length))) {
    // 写前窄核对（手册 §1）：内存里改完、真正 writeFile 之前，把文件再读一遍必须与读入时逐字相同。
    if (fs.readFileSync(fullPath, 'utf8') !== raw) die(1, '写盘前文件已被改动，一份都不写（手册 §1）');
    let next = lib.applyRenew(raw, plan.edits);
    if (headEdits.fullLine && headEdits.fullLine.length) {
      next = lib.applyOpenedHeadLines(next, headEdits.fullLine);
    }
    backup = path.join(os.tmpdir(), 'tenonrail-renew-' + path.basename(fullPath) + '.' + Date.now() + '.bak');
    fs.writeFileSync(backup, raw, 'utf8');
    fs.writeFileSync(fullPath, next, 'utf8');
    after = lib.auditAnchors(fs.readFileSync(fullPath, 'utf8'));
    ledgerRecord('renew', fullPath);
    if (freezeWin.frozenNotOpened) {
      freezeRefresh = freezeSt.refreshFreezeLock(lib.ROOT, relTarget);
    }
  }
  // 干跑时「还剩几条漂」按写盘后推算，好让退码与真写一次等价。
  const driftLeft = write ? after.driftCount : (before.driftCount - plan.repairable);
  const counts = function (a) {
    return {
      total: a.total, ok: a.okCount, drift: a.driftCount, ambiguous: a.ambiguousCount,
      bare: a.bareCount, staleCite: a.staleCiteCount, missing: a.missingCount,
    };
  };
  out({
    command: '--renew',
    plan: target,
    write: write,
    phase: opened ? 'opened' : 'pre',
    before: counts(before),
    edits: plan.edits.map(function (e) {
      return { mdLine: e.mdLine, file: e.file, from: e.from, to: e.to, quote: e.quote };
    }),
    manual: plan.manual.map(function (m) {
      return { mdLine: m.mdLine, file: m.file, line: m.line, to: m.to || null, why: m.to ? '区间锚，起止不猜' : '同行找不到同一身份的字面' };
    }),
    blocked: plan.blocked.map(function (b) {
      return { mdLine: b.mdLine, file: b.file, line: b.line, status: b.status, why: b.status === 'missing' ? '文件读不到或行号超界' : (b.why || '引文对不上唯一行，不猜') };
    }),
    after: write ? counts(after) : null,
    driftLeft: driftLeft,
    backup: backup,
    frozenNotOpened: freezeWin.frozenNotOpened,
    freezeRefresh: freezeRefresh,
    openedHeadSync: headEdits.fullLine || [],
    boundary: plan.boundary + '；默认干跑，--write 才落盘；已开刀仅机械重钉／真演回滚同步',
  });
  const tail = write && after ? after : before;
  process.exit(lib.renewExitCode({
    driftLeft: driftLeft,
    ambiguousCount: tail.ambiguousCount,
    missingCount: tail.missingCount,
    staleCiteCount: tail.staleCiteCount,
  }));
}

// 分析器＋分诊台（2026-11-20）：先 --analyze 研判，再 --triage 分流。两条可单独跑，
// --triage／--seed 内部都会先跑分析器。只出读数、不写盘。
if (argv.indexOf('--analyze') >= 0 || argv.indexOf('--triage') >= 0) {
  const clash = ['--check', '--deliver', '--anchors', '--fill', '--probe', '--blueprint', '--slots',
    '--next', '--surface', '--renew', '--seed', '--once', '--roadmap', '--brief']
    .some(function (x) { return argv.indexOf(x) >= 0 || argv.some(function (a) { return a.indexOf(x + '=') === 0; }); });
  if (clash) die(2, '--analyze／--triage 与其他子命令一次只准一个（起稿用 --seed，分析已内嵌）');
  const pack = runAnalyzeTriage();
  const wantAnalyzeOnly = argv.indexOf('--analyze') >= 0 && argv.indexOf('--triage') < 0;
  if (wantAnalyzeOnly) {
    out({
      command: '--analyze',
      thinkingGuide: pack.thinkingGuide,
      analysis: pack.analysis,
      triage: pack.triage,
      table: deepRoot.comboTable(),
      writableTiers: deepRoot.WRITABLE_TIERS,
      boundary: '先研判再分流（含 knifeCard）：不写稿、不代选修法；论证／拍板另填 path:line',
    });
    process.exit(0);
  }
  out(Object.assign({ command: '--triage', thinkingGuide: pack.thinkingGuide, analysis: pack.analysis }, pack.triage, {
    table: deepRoot.comboTable(),
    writableTiers: deepRoot.WRITABLE_TIERS,
    boundary: '先分析再分流，不写盘、不起稿；draft 的 command 是给人跑的下一步',
  }));
  process.exit(pack.triage.ok ? 0 : 2);
}

// 骨架稿生成（第十零件，2026-11-16v）：`--seed <稿>`。
// 机器第一次能「起稿」：节名/表头/文首三行一律抄 `tenonrail-plan-gate --shell`，一个字不编。
// 只新建不覆盖——已存在的稿是「改稿」，走 --fill／--renew，不走 seed。
if (argv.indexOf('--seed') >= 0 || argv.some(function (a) { return a.indexOf('--seed=') === 0; })) {
  const clash = ['--check', '--deliver', '--anchors', '--fill', '--probe', '--blueprint', '--slots', '--next', '--surface', '--renew', '--once', '--roadmap']
    .some(function (x) { return argv.indexOf(x) >= 0 || argv.some(function (a) { return a.indexOf(x + '=') === 0; }); });
  if (clash) die(2, '--seed 与其他子命令一次只准一个');
  const inline = argv.filter(function (a) { return a.indexOf('--seed=') === 0; })[0] || '';
  const target = inline ? inline.slice('--seed='.length) : positional[0];
  if (!target) die(2, '--seed 必须给一个目标稿路径');
  const full = path.isAbsolute(target) ? target : path.join(lib.ROOT, target);

  /* 起笔前三道（2026-11-20）：① 分析器研判影响面／工作量／修法议程；
     ② 分诊台三路分流——闸面／文档面直接改，压根不该有稿；
     ③ 档准入——闸面刀已下线，`--genre=闸面刀` 在这里就死，不落到 --shell。
     没有 --force／--skip-triage 这类后门：能绕过的分流等于没分流。 */
  const pack = runAnalyzeTriage(argVal('--ask') || argVal('--title') || '', target);
  const tri = pack.triage;
  if (tri.action === 'direct' || tri.action === 'doc') {
    die(5, '分诊拒写：这条诉求不该起稿——' + tri.why.join('；') + ' ⇒ ' + tri.hint, {
      triage: tri, next: tri.hint || tri.why.join('；'),
    });
  }
  /* 2026-11-25（主人令：写稿机只有一处正门，体裁由分析器定，调用方不该给、给了也不认）：
     原来 --genre= 是旁路——它只该收「档」，却放过了「层」的值（快稿／子稿／总图纸／总规划）。
     实测事故：传 --genre=快稿（层）被当档解析 ⇒ 骨架按层(快稿 9 节)生成、判据按档(产品刀) ⇒
     缺「产品文件/落刀正文/套件」三节，语义槽无处可填，fill 退 3。
     这里把「层值」挡在门外：认出来就忽略并说明，体裁一律以分析器为准。 */
  const LAYER_WORDS = ['快稿', '子稿', '总图纸', '总规划'];
  let genreArgSafe = genreArg;
  if (genreArg && LAYER_WORDS.indexOf(String(genreArg)) >= 0) {
    console.warn('[写稿] --genre=' + genreArg + ' 是「层」不是「档」，已忽略；体裁以分析器为准（层由诉求自动判）');
    genreArgSafe = '';
  }
  const resolved = triageLib.resolveSeedGenre(tri, genreArgSafe);
  if (!resolved.ok) {
    die(5, '分诊拒写：' + resolved.why, { triage: tri, wanted: genreArg, next: tri.hint || '' });
  }
  if (genreArg && deepRoot.KIND_LIST.indexOf(genreArg) < 0 && !deepRoot.writableTier(genreArg)) {
    die(5, '分诊拒写：--genre=' + genreArg + ' 不是可写档（可写：'
      + deepRoot.WRITABLE_TIERS.join('／') + '；层可用：' + deepRoot.KIND_LIST.join('／')
      + '）。闸面刀档已于 2026-11-19 下线——闸面改动直接改，不起稿（规范 §4.2-763）', {
      wanted: genreArg, writableTiers: deepRoot.WRITABLE_TIERS, table: deepRoot.comboTable(),
    });
  }

  if (fs.existsSync(full)) die(1, '目标稿已存在：--seed 只新建不覆盖（改稿走 --fill／--renew）', { exists: true, target: target });
  const shellRun = cp.spawnSync(process.execPath, [path.join(lib.ROOT, 'scripts/tenonrail-plan-gate.cjs'), '--shell'].concat(['--genre=' + (resolved.kind === '快稿' ? '快稿' : resolved.tier)]), {
    cwd: lib.ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  if (shellRun.status !== 0) {
    die(3, '取不到骨架：tenonrail-plan-gate --shell 退 ' + shellRun.status, { stderr: String(shellRun.stderr || '').slice(0, 600) });
  }
  const r = seedLib.buildSkeleton({
    shellText: String(shellRun.stdout || ''), target: target,
    title: argVal('--title'), ver: argVal('--ver'), genre: resolved.kind === '快稿' ? '快稿' : resolved.tier,
    lane: argVal('--lane') || '日常',
    kind: resolved.kind,
  });
  if (!r.ok) die(seedLib.seedExitCode(r), r.why, { genre: r.genre, wantGenre: r.wantGenre });
  /* 落盘前最后一道：骨架文首的「体裁／档」两行必须落在合法组合内。
     放在 writeFileSync 之前——不合法的稿一个字都不写，留不下"半份错稿"要人清。 */
  const comboFails = deepRoot.combosCheck(r.md);
  if (comboFails.length) {
    die(5, '体裁×档 组合不合法，不落稿：' + comboFails.join('；'), {
      fails: comboFails, table: deepRoot.comboTable(), head: String(r.md).split(/\r?\n/).slice(0, 6),
    });
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  /* 2026-11-20：seed 就是机器铺骨架的那一刻——给 22 个可渲染节的标题行盖 `<!-- sdy:fill -->`。
     否则 seed 自带的模板内容会被 handwrite 面判成「人手写」（--shell 只盖空节，盖不到模板）。
     人后来新增的节没有标记 ⇒ 仍会被 handwrite 点名，正是要拦的「自作主张加节」。 */
  let seedText = r.md;
  if (resolved.kind === '快稿') {
    seedText = seedLib.trimFastSections(seedText);
    r.sectionCount = (seedText.match(/^## /gm) || []).length;
    r.md = seedText;
  }
  try {
    const fhSeed = require('./lib/tenonrail-draft-fill-heart.cjs');
    if (Array.isArray(fhSeed.MACHINE_SECTIONS)) {
      fhSeed.MACHINE_SECTIONS.forEach(function (t) { seedText = fhSeed.markFilled(seedText, t); });
    }
  } catch (eSeed) { /* 标记件读不到就按原样写，不阻断 seed */ }
  fs.writeFileSync(full, seedText, 'utf8');
  ledgerRecord('seed', full);
  out({
    command: '--seed', target: target, title: r.title, ver: r.ver, genre: r.genre,
    sectionCount: r.sectionCount, bytes: Buffer.byteLength(r.md, 'utf8'),
    analysis: pack.analysis,
    redirected: !!resolved.redirected,
    redirectFrom: resolved.from || '',
    redirectTo: resolved.to || r.genre,
    redirectWhy: resolved.redirected ? (resolved.why || '') : '',
    triageKind: tri.kind, triageTier: tri.tier,
    boundary: '只新建不覆盖；节名/表头/文首三行原样抄闸的 --shell；不替人填一格、不改判据；档选错拨到分诊推荐层',
    next: '把这份骨架读进人脑填格；填不动就跑 --blueprint 看缺哪几格',
  });
  process.exit(0);
}

// 总图纸生成器（第十二零件，2026-11-16w）：`--plan <总图纸> [--title=] [--ver=] [--cells=N] [--prefix=] [--force]`。
// 从零造一份总图纸骨架：文首、`## 分格表`（四列表头逐字抄 --roadmap 认的那套）、边界段、排期段。
// 格与稿留空待人填；不生成子稿、不猜分刀、不覆盖已存在。
if (argv.indexOf('--plan') >= 0 || argv.some(function (a) { return a.indexOf('--plan=') === 0; })) {
  const clash = ['--check', '--deliver', '--anchors', '--fill', '--probe', '--blueprint', '--slots', '--next', '--surface', '--renew', '--once', '--seed', '--roadmap']
    .some(function (x) { return argv.indexOf(x) >= 0 || argv.some(function (a) { return a.indexOf(x + '=') === 0; }); });
  if (clash) die(2, '--plan 与其他子命令一次只准一个');
  const inline = argv.filter(function (a) { return a.indexOf('--plan=') === 0; })[0] || '';
  const target = inline ? inline.slice('--plan='.length) : positional[0];
  if (!target) die(2, '--plan 必须给一个目标总图纸路径');
  const full = path.isAbsolute(target) ? target : path.join(lib.ROOT, target);
  /* --plan 同样先过分诊：总图纸是稿，落到参考／归档目录就不该在这儿生成。 */
  const tri = triageLib.triage({ ask: argVal('--ask') || argVal('--title') || '', target: target, lane: argVal('--lane') });
  if (tri.action !== 'draft') {
    die(5, '分诊拒写：--plan 的落点不是稿面——' + tri.why.join('；') + ' ⇒ ' + tri.hint, { triage: tri });
  }
  if (fs.existsSync(full) && argv.indexOf('--force') < 0) {
    die(1, '目标总图纸已存在：--plan 只新建不覆盖（要改就改现成那份）', { exists: true, target: target });
  }
  /* `--force` 不是「什么都能盖」：只许覆盖总图纸。否则 --plan --force 一份在途子稿
     会把它换成总图纸骨架，且 ledgerRecord('seed') 让 pre-commit 当成合法起稿放行。 */
  if (fs.existsSync(full) && argv.indexOf('--force') >= 0) {
    let kind = '';
    try {
      const src = fs.readFileSync(full, 'utf8').slice(0, 4000);
      kind = require('./lib/tenonrail-plan-deep-root.cjs').parseIdentity(src).kind || '';
    } catch (e) { kind = ''; }
    if (kind !== '总图纸') {
      die(2, '--plan --force 只许覆盖已有总图纸；目标不是总图纸：' + target, { kind: kind });
    }
  }
  if (argv.indexOf('--zone') >= 0 && argv.indexOf('--close') >= 0) {
    die(2, '--zone 与 --close 一次只准一个');
  }
  const pr = planLib.buildPlan({
    target: target, title: argVal('--title'), ver: argVal('--ver'),
    cells: argVal('--cells'), prefix: argVal('--prefix'),
    zone: argv.indexOf('--zone') >= 0,
    close: argv.indexOf('--close') >= 0,
  });
  if (!pr.ok) die(planLib.planExitCode(pr), pr.why, { na: pr.na });
  const planCombo = deepRoot.combosCheck(pr.md);
  if (planCombo.length) {
    die(5, '体裁×档 组合不合法，不落稿：' + planCombo.join('；'), { fails: planCombo, table: deepRoot.comboTable() });
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, pr.md, 'utf8');
  ledgerRecord('seed', full);
  out({
    command: '--plan', target: target, title: pr.title, ver: pr.ver, cells: pr.cells,
    zone: !!pr.zone,
    close: !!pr.close,
    bytes: Buffer.byteLength(pr.md, 'utf8'),
    boundary: pr.close
      ? '收口五节。不套十六节，不写分格表，不交给 --roadmap'
      : (pr.playback
        ? '播放特区：十六节加投影清单；P-01 认领刀，P-02 至 P-04 停点；不生成子稿；不 --seed-missing'
        : (pr.zone
          ? '特区十六节六列骨架；第一格认领刀，其余 hold；不生成子稿；不改全局 --shell'
          : '只出骨架；格与稿留空待人填；不生成子稿；不猜分刀；不覆盖已存在')),
    next: (pr.zone || pr.close)
      ? '［内部件］node scripts/tenonrail-draft-machine.cjs --blueprint ' + target
      : 'node scripts/tenonrail-draft-machine.cjs --roadmap ' + target + ' --write=<格位表> --seed-missing',
  });
  process.exit(0);
}

// 总图纸 → 分稿图纸（第十一零件，2026-11-16v）：`--roadmap <总图纸> [--write=<格位表>] [--seed-missing]`。
// 只读总图纸的 `## 分格表` 一节，缺节缺列即退 3 并给可粘贴模板——不猜分刀，不改总图纸。
if (argv.indexOf('--roadmap') >= 0 || argv.some(function (a) { return a.indexOf('--roadmap=') === 0; })) {
  const clash = ['--check', '--deliver', '--anchors', '--fill', '--probe', '--blueprint', '--slots', '--next', '--surface', '--renew', '--once', '--seed']
    .some(function (x) { return argv.indexOf(x) >= 0 || argv.some(function (a) { return a.indexOf(x + '=') === 0; }); });
  if (clash) die(2, '--roadmap 与其他子命令一次只准一个');
  const inline = argv.filter(function (a) { return a.indexOf('--roadmap=') === 0; })[0] || '';
  const target = inline ? inline.slice('--roadmap='.length) : positional[0];
  if (!target) die(2, '--roadmap 必须给一份总图纸路径');
  const full = path.isAbsolute(target) ? target : path.join(lib.ROOT, target);
  if (!fs.existsSync(full)) die(3, '取不到 --roadmap 指定的总图纸：' + target);
  const existsFn = function (rel) { return fs.existsSync(path.join(lib.ROOT, rel)); };
  /* `--from=<节名>`（L-03，2026-11-16x）：既有总图纸把 39 行拆在 5 张 `###` 子表里，
     节名由人点明、机器只照着读——不猜、不做模糊匹配。缺省仍只认 `## 分格表`。 */
  const fromSec = String(argVal('--from') || '').replace(/^#+\s*/, '').trim();
  const r = roadLib.parseRoadmap(fs.readFileSync(full, 'utf8'), {
    plan: target, from: fromSec, exists: existsFn, suiteExists: suiteRunner.suiteExists, draftDir: 'docs/wip/_drafts',
  });
  if (!r.ok) die(3, r.why, { problems: r.problems, gaps: r.gaps, template: r.template, na: r.na, from: r.from || null, tables: r.tables || [] });
  const missing = roadLib.missingDrafts(r.cells, existsFn);
  const writeArg = argVal('--write');
  let wrote = null;
  let keptNote = [];
  if (writeArg) {
    /* 2026-11-16z：有读不出的行就不许落表。实测过一次：分格表里有一格指向不存在的稿，
       解析把它算进 problems（不静默），但 --write 照样写盘——于是那一格连同它的历史
       一起从派生表里消失，而人只看到「wrote」。脏数据比没数据难查，先拦住。 */
    if (r.problems.length && argv.indexOf('--lenient') < 0) {
      die(3, '总图纸有读不出的行：不落格位表（先修表头／悬空稿，或用 --lenient 明示接受）', {
        problems: r.problems.slice(0, 10), problemCount: r.problems.length,
        na: ['NA(problems=' + r.problems.length + ')'],
      });
    }
    const wrel = String(writeArg).replace(/\\/g, '/');
    const targetRefuse = lineTargetRefuse(wrel);
    if (targetRefuse) die(2, targetRefuse);
    const wfull = path.join(lib.ROOT, wrel);
    /* 2026-11-16z：`--force` 从「允许丢进度」改成「允许更新、进度照留」。
       原先目标已存在时要 --force，而 --force 一按下去三格的 pointer=left 全变 null，
       下一圈 --next 就把落过刀的格重新派一遍——同一刀落第二次。派生只该改「有哪些格」。 */
    if (fs.existsSync(wfull) && argv.indexOf('--force') < 0) {
      die(1, '目标格位表已存在：加 --force 才更新（pointer 进度会保留，不会清零）', { exists: true, target: wrel });
    }
    let keptPointers = [];
    if (fs.existsSync(wfull)) {
      let prev = null;
      try { prev = JSON.parse(fs.readFileSync(wfull, 'utf8')); } catch (e) { prev = null; }
      if (prev && Array.isArray(prev.cells)) {
        const merged = roadLib.mergePointers(r.cells, prev.cells);
        r.cells = merged.cells;
        keptPointers = merged.kept;
        r.counts.selectable = r.cells.filter(function (c) {
          return c.pointer !== 'left' && roadLib.SELECTABLE.indexOf(c.kind) >= 0;
        }).length;
      }
    }
    fs.mkdirSync(path.dirname(wfull), { recursive: true });
    fs.writeFileSync(wfull, roadLib.renderLineFile(r.cells, { plan: target }), 'utf8');
    wrote = wrel;
    keptNote = keptPointers;
  }
  const seeded = [];
  const skippedStop = [];
  if (argv.indexOf('--seed-missing') >= 0) {
    let planLane = '日常';
    try {
      planLane = require('./lib/tenonrail-plan-deep-root.cjs').parseIdentity(fs.readFileSync(full, 'utf8')).lane || '日常';
    } catch (e) { planLane = '日常'; }
    missing.forEach(function (m) {
      /* 2026-11-16w（L-01）：停点格不起稿。`device`／`hold`／`stamp`／`out` 永不被自动选
         （`SELECTABLE` 不含它们），起出来的 40 节永远不会被机器消费，只是噪音文件。
         要起就人点名 `--seed --genre=`，别让批量通道替人做这个决定。 */
      if (lib.picker.SELECTABLE.indexOf(m.kind) < 0) {
        skippedStop.push({ id: m.id, kind: m.kind, why: '停点格永不被自动选，批量通道不起稿' });
        return;
      }
      /* 2026-11-19 闸面刀下线（§4.2-763）：`认领`／`离开全量`／`发版闸` 这几类格原先起
         "闸面刀子稿"——本质上要改的是图纸与账本（闸面），不该有稿。改为跳过并记明原因，
         人要动就直接改图纸；不再造一份无人消费的 md。 */
      if (/认领|离开全量|发版闸/.test(String(m.draft || ''))) {
        skippedStop.push({ id: m.id, kind: m.kind, why: '认领／离开全量／发版闸＝闸面改动，直接改图纸与账本（闸面刀档已下线 §4.2-763）' });
        return;
      }
      const genre = m.kind === 'evidence' ? '取证件' : '产品刀';
      const sh = cp.spawnSync(process.execPath, [path.join(lib.ROOT, 'scripts/tenonrail-plan-gate.cjs'), '--shell', '--genre=' + genre], {
        cwd: lib.ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
      });
      if (sh.status !== 0) { seeded.push({ id: m.id, ok: false, why: '--shell 退 ' + sh.status }); return; }
      const one = seedLib.buildSkeleton({
        shellText: String(sh.stdout || ''), target: m.draft, genre: genre,
        lane: planLane, kind: '子稿',
      });
      if (!one.ok) { seeded.push({ id: m.id, ok: false, why: one.why }); return; }
      const fp = path.join(lib.ROOT, m.draft);
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      fs.writeFileSync(fp, one.md, 'utf8');
      ledgerRecord('seed', fp);
      seeded.push({ id: m.id, ok: true, draft: m.draft, sections: one.sectionCount });
    });
  }
  out({
    command: '--roadmap', plan: target, from: r.from || null, tables: r.tables || [], headAt: r.headAt, counts: r.counts,
    cells: r.cells, problems: r.problems, gaps: r.gaps || [], missingDrafts: missing,
    directCells: r.directCells || [],
    wrote: wrote, keptPointers: keptNote, seeded: seeded, skippedStop: skippedStop,
    boundary: r.boundary,
  });
  process.exit(r.problems.length && argv.indexOf('--lenient') < 0 ? 1 : 0);
}

// 一次跑完（手册 §2 第 8 条，2026-11-16r）：一次调用处理一格，处理完就停，不推进下一格、不改 pointer。
// 编排与熔断的判据不住这里——全在 scripts/lib/tenonrail-draft-once.cjs（纯件，依赖注入，套件才反证得了
// 「每段红了就停在那一段」）。薄壳只做三件事：拦冲突、组装依赖、把读数与退码吐出去。
if (argv.indexOf('--once') >= 0) {
  beginDraftWorkClose('once', '');
  const pre = nextFor();
  if (pre && pre.cell) treeGuard();
  let r;
  try {
    const freezeSt = require('./lib/tenonrail-draft-freeze-state.cjs');
    r = once.runOnce({
      selfCheck: lib.selfCheck, nextCell: nextFor,
      deriveBlueprint: lib.deriveBlueprint, fillCell: lib.fillCell, checkSix: lib.checkSix,
      deliverOne: lib.deliverOne,
      resolveWindow: function (draft) { return freezeSt.resolveWindow(lib.ROOT, draft); },
    }, { dryRun: argv.indexOf('--dry-run') >= 0, genre: genreArg });
  } catch (e) {
    die(2, '--once 编排抛错，不跳过、不降级', { error: String(e && e.message || e) });
  }
  if (r && r.draft && !argv.includes('--dry-run')) {
    if (r.deliverable) lib.finishDeliver(r.draft, r);
    else {
      try { ledgerRecord('check', path.isAbsolute(r.draft) ? r.draft : path.join(lib.ROOT, r.draft)); } catch (e) { /* pre-commit 兜底 */ }
    }
  }
  if (r && r.draft) DRAFT_WORK_CTX.plan = String(r.draft).replace(/\\/g, '/');
  out(Object.assign({ command: '--once' }, r));
  closeDraftWork(Object.assign({ command: '--once', plan: r && r.draft }, r));
  process.exit(r.exitCode);
}

// 填空图纸（手册 §4.3）：落笔前把缺哪几格一次摊开。只读，不写稿、不写共享件。
// 槽源只有四处正向读数；--check 的 [FAIL] 由 probePlan 数条数，绝不反推成槽位。
// 体裁门（手册 §6）：体裁从稿文首「体裁：」行读（闸的既有口径），也可 --genre= 显式指定；
// 反锁红了就退 3 停派生——套错体裁的图纸比没有图纸更危险（2026-11-16d 实弹）。
if (argv.indexOf('--blueprint') >= 0 || argv.some(function (a) { return a.indexOf('--blueprint=') === 0; })) {
  const other = argv.some(function (a) {
    return a === '--slots' || a.indexOf('--slots=') === 0 ||
      a === '--probe' || a.indexOf('--probe=') === 0 ||
      a === '--fill' || a.indexOf('--fill=') === 0;
  });
  if (other) die(2, '--blueprint 与其他子命令一次只准一个');
  const inline = argv.filter(function (a) { return a.indexOf('--blueprint=') === 0; })[0] || '';
  const target = inline ? inline.slice('--blueprint='.length) : positional[0];
  if (!target) die(2, '--blueprint 必须给一个目标稿路径');
  let r;
  try { r = lib.deriveBlueprint(target, { genre: genreArg }); } catch (e) {
    die(2, '填空图纸派生抛错，不跳过、不降级', { error: String(e && e.message || e) });
  }
  if (r.genreFails && r.genreFails.length) {
    die(3, '体裁门红：套错体裁就是套错凹槽，停机不派生', {
      genre: r.genre, genreSource: r.genreSource, genreFails: r.genreFails, na: r.na,
    });
  }
  if (!r.ok || r.na.length) die(3, '取证不足：正向读数缺失，停机不编', { na: r.na });
  out(Object.assign({ command: '--blueprint' }, r));
  if (!r.treeClean) process.exit(4);
  process.exit(r.requiredCount > 0 ? 1 : 0);
}

const slotsAt = argv.findIndex(function (a) { return a === '--slots' || a.indexOf('--slots=') === 0; });
if (slotsAt >= 0) {
  const inline = argv[slotsAt].indexOf('--slots=') === 0 ? argv[slotsAt].slice('--slots='.length) : '';
  const ids = inline ? [inline] : positional;
  if (ids.length !== 1 || !ids[0]) die(2, '--slots 必须且只能给一个格 id（一次两格拒绝）');
  const cell = ids[0];
  if (!cellOf(cell)) die(2, '格位表里取不到该格：' + cell);

  const planArg = argv.filter(function (a) { return a.indexOf('--plan=') === 0; })[0] || '';
  const plan = planArg ? planArg.slice('--plan='.length) : '';
  if (plan && !fs.existsSync(path.join(lib.ROOT, plan))) die(2, '取不到 --plan 指定的稿：' + plan);

  // 目标稿存在时读它文首的「文档版本」喂给真闸，槽表按该档派生；不存在则显式标 NA，不猜。
  const c = cellOf(cell);
  let ver = '';
  const verSrc = plan || (c && c.draft) || '';
  if (plan) ver = planVerOf(plan);
  else if (c && c.draft && fs.existsSync(path.join(lib.ROOT, c.draft))) ver = planVerOf(c.draft);

  // 体裁门：给了稿就按稿文首体裁行（现成 planGenre）定档，否则认 --genre，再否则闸缺省产品刀。
  const gs = lib.matchGenre({
    src: verSrc && fs.existsSync(path.join(lib.ROOT, verSrc)) ? fs.readFileSync(path.join(lib.ROOT, verSrc), 'utf8') : '',
    genre: genreArg,
  });
  if (!gs.ok) {
    die(3, '体裁门红：套错体裁就是套错凹槽，停机不派生',
      { genre: gs.genre, genreSource: gs.source, genreFails: gs.fails });
  }

  let r;
  try {
    r = lib.deriveSlots({
      cell: cell, planVer: ver, plan: plan || undefined,
      genre: gs.genre, genreSource: gs.source,
    });
  } catch (e) {
    die(2, '槽表派生抛错', { error: String(e && e.message || e) });
  }
  out({
    cell: r.cell,
    draft: (c && c.draft) || null,
    slotsVersion: r.slotsVersion,
    genre: r.genre,
    genreSource: r.genreSource,
    head: r.head,
    treeClean: r.treeClean,
    verdict: r.verdict,
    deriveOk: r.deriveOk,
    draftGreen: null,
    judgedBy: '--slots 只派生槽表，不判稿绿；稿绿由 --probe / --check 判（手册 §3）',
    gapCount: r.gaps.length + r.missing.length + r.draftGaps.length,
    gaps: r.gaps.concat(r.missing.map(function (m) { return 'missing：' + m; }))
      .concat(r.draftGaps.map(function (g) { return 'draft：' + g; })),
    slots: {
      heads: r.heads,
      headCount: r.headCount,
      shellHash: r.shellHash,
      missing: r.missing,
      draftGaps: r.draftGaps,
      draftExit: r.draftExit,
      gapsNote: r.gapsNote,
      planVer: r.planVer,
      ruleStamp: r.ruleStamp,
    },
    treeDirtyFiles: r.treeDirtyFiles,
    na: r.na,
    artifacts: r.artifacts,
    boundary: '槽表只从 --shell／--draft／checkWriteDraft 正向派生；不解析 [FAIL]，不写任何共享件',
  });
  if (r.na.length) process.exit(3);
  if (!r.treeClean) process.exit(4);
  // 手册 §3：差格非零＝退出码 1（写稿机器内部补槽），绝不把槽缺伪装成绿。
  if (r.verdict === 'slots-have-gaps') process.exit(1);
  process.exit(0);
}

process.stderr.write(road.text() + '\n');
// 未知命令兜底（2026-11-19）：拼错相近旗标由 flagTypoGuard 拦；但 --text／--foobar
// 这类「不相近的未知命令」原先落到通用 usage-red「缺子命令」，人不看 usage 数组就以为
// 命令存在只是用法错（临窗据此反复猜参数）。这里在兜底识别未知 flag，明确告知它是未知命令、
// 并给出查正确命令的入口。已知命令走各自分支，不会到这里；--draft 另有专门提示在前面。
const unknownFlags = argv.filter(function (a) {
  if (a.indexOf('--') !== 0) return false;
  const name = String(a).split('=')[0];
  return KNOWN_FLAGS.indexOf(name) < 0;
}).map(function (a) { return String(a).split('=')[0]; });
const uniqUnknown = unknownFlags.filter(function (v, i) { return unknownFlags.indexOf(v) === i; });
const usageMsg = uniqUnknown.length
  ? '不认识的命令：' + uniqUnknown.join('、') + '。别猜命令——跑 `node scripts/tenonrail-draft-machine.cjs` 无参 或 `--help` 看完整命令面（usage 数组），或读手册 §命令面。'
  : '写稿只收需求：node scripts/tenonrail-draft-machine.cjs --ask="<需求+产品路径>"。缺什么它会用人话回问；内部件（analyze/seed/fill 等）不必学，教学在 --guide。';
out({
  verdict: 'usage-red',
  message: usageMsg,
  unknownFlags: uniqUnknown,
  road: road.LINES,
  usage: [
  'node scripts/tenonrail-draft-machine.cjs --ask="<需求>"（唯一对外入口：只收需求；分诊/建稿/补槽/自检/交付在内部自串）',

    'node scripts/tenonrail-draft-machine.cjs --analyze [--ask=<诉求>] [--target=<路径>] [--lane=特区|日常] [--task-id=<原任务号>]（只读研判，点名任务时仅按现有决定复核步骤）',
    'node scripts/tenonrail-draft-machine.cjs --triage [--ask=<诉求>] [--target=<路径>] [--lane=特区|日常]（内部先跑 --analyze）',
    'node scripts/tenonrail-draft-machine.cjs --guide [--topic=all|land|claims]（落刀/拍板/正路指路，不拦只指路）',
    'node scripts/tenonrail-draft-machine.cjs --self-check',
    'node scripts/tenonrail-draft-machine.cjs --next',
    '［内部件］node scripts/tenonrail-draft-machine.cjs --slots <格id> [--plan=<稿>]',
    'node scripts/tenonrail-draft-machine.cjs --probe <稿>',
    '［内部件］node scripts/tenonrail-draft-machine.cjs --fill <格id> [--plan=<稿>] [--claims=<拍板清单文件路径>] [--dry-run]',
    '补已受理稿的目标字面：node scripts/tenonrail-console.cjs "写稿" --exec --task-id=<任务号> --fill-literal <稿> --block=<原块号> --expect-source=<稿SHA-256> --text=<目标字面> [--before=<包含原块行锚且在产品件唯一命中的原文>]',
    'node scripts/tenonrail-draft-machine.cjs --blueprint <稿>',
    'node scripts/tenonrail-draft-machine.cjs --anchors <稿> [--strict]',
    'node scripts/tenonrail-draft-machine.cjs --order <稿> [--order-hint=skip|short|long]（与研判 hint 对比记 orderHintMismatch，不改 orderExitCode）',
    'node scripts/tenonrail-draft-machine.cjs --renew <稿> [--write]',
    'node scripts/tenonrail-draft-machine.cjs --dedup <稿> [--write]（同名 `## ` 只留正文最长的一份；默认干跑）',
    'node scripts/tenonrail-draft-machine.cjs --check <稿>',
    '［内部件］node scripts/tenonrail-draft-machine.cjs --deliver <稿>',
    'node scripts/tenonrail-draft-machine.cjs --surface <手册>',
    '［内部件］node scripts/tenonrail-draft-machine.cjs --seed <稿> [--title=<题>] [--ver=<文档版本日期 YYYY-MM-DD>] [--lane=特区|日常] [--ask=<诉求>]（起笔前先过 --triage；分析器按诉求和产品件定层定档；闸面／文档面按分诊指路）',
    'node scripts/tenonrail-draft-machine.cjs --plan <总图纸> [--zone] [--close] [--title=<题>] [--ver=<文档版本日期 YYYY-MM-DD>] [--cells=N] [--prefix=<前缀>] [--force]',
    'node scripts/tenonrail-draft-machine.cjs --roadmap <总图纸> [--from=<节名>] [--write=<格位表>] [--seed-missing] [--force] [--lenient]',
    'node scripts/tenonrail-draft-machine.cjs --once [--dry-run] [--line=<格位表>] [--cell=<格id>]',
    'node scripts/tenonrail-draft-machine.cjs --resume [--plan=<稿>] [--hours=N] [--run|--follow] [--max=N]（--run 跑一步；--follow 多步到红/闸/上限；状态 docs/wip/_机器续跑.state.json）',
  ],
  genres: '层＝总规划／总图纸／子稿／快稿；通道＝特区／日常；档＝产品刀／闸面刀／取证件（只子稿／快稿；缺省按文首，再缺省产品刀）',
  notice: 'B 层已落：--line 换格位表、--cell 钉格、--seed 起骨架稿、--roadmap 总图纸派生格位表；'
    + 'A 层零件：槽表派生器＋状态取证器＋填槽器＋填空图纸＋体裁门＋六项章执行器＋交付门＋命令面核＋换新器＋一次跑完（`UNIMPLEMENTED` 表已空）；--deliver 不写盘只判能不能交，--renew 默认干跑 --write 才落盘，--once 默认写、--dry-run 干跑且一次只处理一格',
});
process.exit(2);
