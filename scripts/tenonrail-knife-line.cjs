'use strict';
/* 2026-11-30 只读哨兵：产品件全程 444，落刀机写前自动解锁写后恢复（欠账22） */
require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);


/**
 * 播放核流水入口。一次只处理一格。
 *
 *   node scripts/tenonrail-knife-line.cjs --self-check
 *   node scripts/tenonrail-knife-line.cjs --next  [--json]
 *   node scripts/tenonrail-knife-line.cjs --once  [--json]
 *
 * ★ 输出两形态，同一套读数（2026-11-16z）：
 *   默认人读（一行一句，落刀现场好看）；`--json` 出结构化，与写稿机器、编排层同构。
 *   原先只有人读，三件的输出形态得靠「编排层只认退码」这句话来兜——那是默契不是契约。
 *   现在契约写在参数上：谁要机器读就加 `--json`，人读默认不变。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const line = require('./lib/tenonrail-knife-line.cjs');
const beatLib = require('./lib/tenonrail-line-beat.cjs');
const writeRetry = require('./lib/tenonrail-write-retry.cjs');
/* 套件存在性判据只有一份（`regression/lib/suite-runner.cjs`，归一与 `run.cjs --only` 同源）。
   本机只**判它在不在**，不另写一套正则。 */
const suiteRunner = require('../regression/lib/suite-runner.cjs');
const road = require('./lib/tenonrail-machine-road.cjs');

const ROOT = path.join(__dirname, '..');
/* 事件账：装配模式下唯一写者是编排层（它会传 --no-leave，本机不碰指针也不记账）；
   独立模式下当圈主控就是本机——此时标 left 必须同时记账，否则熔断账缺 `chainSettled`
   那一行，下次换编排层跑时旧的失败计数清不掉（2026-11-16y 补）。 */
const EVENT_LOG = 'docs/wip/_三机事件账.jsonl';

function appendEvent(row) {
  const p = path.join(ROOT, EVENT_LOG.split('/').join(path.sep));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const w = writeRetry.appendFileRetry(p, JSON.stringify(row) + '\n');
  return !!(w && w.ok);
}
/* HEAD 必须取**全 40 位**：编排层用 `draft-machine.readHead()`（全 40 位）记账，
   `fuseOf` 按 `e.head !== head` 严判。这里若图短取 `--short=9`，本机写的 `chainSettled`
   永远匹配不上编排层那几行，熔断计数就永远清不掉——账本越写越像「一直在红」。
   （2026-11-16y 整机检测实测：同一提交，一边 `940616084bbf…`，一边 `940616084`。） */
function headOf() {
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  const v = String(r.stdout || '').trim().split(/\r?\n/)[0];
  if (r.status !== 0 || !/^[0-9a-f]{7,40}$/.test(v)) return '';
  return v;
}

/* 目标稿必须先入库（2026-11-16z，清 `DRAFT-INTAKE-COMMIT` 那条余账的实质）：
   五件套与 clean 跑在 **HEAD 树**里，读不到未跟踪稿；稿没入库就落刀，
   验出来的红是「跑面不同」不是真退化，人会拿它去退一把好刀。
   2026-11-27 主人令：「提交是人的拍」是旧口径——现在有点名入库机了，提交由机器做。
   稿未入库/脏时自动调 tenonrail-commit 点名提交（只点这一件、带 --allow-doc），成功后继续落刀。
   入库机失败（暂存面有别人的东西/幻影件/CRLFLOCK）如实报红，不绕过去。 */
/**
 * 自动点名入库（新口径：提交由机器做）。只点名这一件，带 --allow-doc 过文档防呆，
 * 不碰别窗的脏件；入库机自己的四道闸（暂存面空/幻影件/逐字回核/CRLFLOCK）照常生效。
 * 返回 {ok, why}——失败如实报，不绕过。
 */
/**
 * 落刀后自动入库（2026-11-27 主人令：落刀后接入库机，自动入库，不再等人拍）。
 * 只点名本轮改动的产品件（apply 前后产品件状态差集）——不碰判据/账/别人的稿，
 * 也绝不误伤并发窗的产品件。用 git status 而非 git diff，才抓得到未跟踪的新产品件（拆子文件）。
 * 落刀机是唯一入库口（编排层没有别的入库动作）——--no-leave 也照常入库，不再跳过。
 * 保留已落盘产物。附带步骤失败时如实返回未收口，不标离开。
 */
function productFaceStatus() {
  const surface = require('./lib/tenonrail-product-surface.cjs');
  const r = spawnSync('git', ['status', '--porcelain', '-z', '--untracked-files=all'], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) return null;
  const out = {};
  String(r.stdout || '').split('\0').forEach(function (seg) {
    if (!seg) return;
    const st = seg.slice(0, 2);
    const rel = /^[ MADRCU?!][ MADRCU?!]$/.test(st) ? seg.slice(3) : seg;
    if (surface.isProductFile(rel)) out[rel] = st.trim() || '?';
  });
  return out;
}

function cutDelta(after,before,products) {
  if (!after || !before || !Array.isArray(products)) throw Error('本刀产品状态或清单缺失');
  return products.filter(f => Object.hasOwn(after,f) && before[f] !== after[f]);
}
function autoIntakeAfterCut(why, before, products) {
  const after = productFaceStatus();
  if (!after || !before) return { ok: false, why: '取产品件状态失败' };
  /* 差集：本轮新出现的或状态变了的产品件才点名；别窗 concurrency 的件绝不带入。 */
  const files = cutDelta(after,before,products);
  if (files.length) {
    // 即使是重试，也必须有同一产品路径的落刀物证，绝不把原路径上的后续编辑一起带入。
    const ledger = require('./lib/tenonrail-machine-ledger.cjs');
    const rows = ledger.readLedger(ROOT);
    for (const file of files) {
      const row = ledger.lastFor(rows,file);
      if (row?.action !== 'apply' || !row.hash || row.hash !== ledger.hashOfFile(ROOT,file))
        return {ok:false,files,why:'入库产品与落刀物证不一致 '+file};
    }
  }
  if (!files.length) return { ok: true, files: [], why: '本轮无产品件改动' };
  const args = ['scripts/tenonrail-commit.cjs', '--apply', '--message=落刀后自动入库：' + why];
  files.forEach(function (f) { args.push('--file=' + f); });
  const r = runNode(args, 180000);
  if (r && !r.signal && !r.error && r.status === 0) {
    const current=productFaceStatus();
    if (current && files.every(file=>!Object.hasOwn(current,file))) return {ok:true,files};
    return {ok:false,files,why:'点名入库后仍有本刀改件未收口'};
  }
  return { ok: false, files: files, why: String((r && (r.stderr || r.stdout)) || '入库机无输出').slice(-400) };
}

// 两个出口共用判定。保留已经落盘的改件，未核实的步骤不能发出完工回执。
function completeCut(intake,quality,impact) {
  if (intake?.ok!==true) return intake?.why || '缺入库回执';
  if (quality?.ok!==true) return quality?.why || '缺质量凭据';
  if (!Number.isSafeInteger(impact?.scanned) || impact.scanned<1 || !Number.isSafeInteger(impact.reran)
      || impact.reran<0 || impact.ran!==impact.scanned+impact.reran || impact.remaining!==0 || impact.why)
    return '影响复验未完成 '+(impact?.recheckSuites || []).join('、');
  return '';
}
function pendingCut(cell,why) {
  const message='本刀未收口，保留已写产物，指针不离开。'+String(why?.message || why);
  say(message);
  finish(3,{mode:'once',code:'cut-incomplete',verdict:'cut-incomplete',cell:cell.id,pointerMarked:false,message});
}
function confirmLocalCut(cell,products,before) {
  try {
    const mirror=require('./lib/tenonrail-mirror-sync.cjs').syncIfNeeded(undefined,{});
    if (mirror?.ok!==true) throw Error(mirror?.why || '镜像未确认');
    const intake=before ? autoIntakeAfterCut('applied ' + cell.id, before, products)
      : autoIntakeAfterCut('leave ' + cell.id, {}, products);
    if (!intake.ok) throw Error('自动入库失败（不挡已落盘产物）'+intake.why);
    const quality = ensureQualityReceipt();
    const impact = require('./tenonrail-suite-brush.cjs').brushAfter({after:'落刀',changed:products});
    const why=completeCut(intake,quality,impact);
    if (why) throw Error(why);
    say('[落刀] 本刀入库、镜像、质量及影响复验已确认');
  } catch (error) { pendingCut(cell,error); }
}

/** 落刀后写质量绿凭据（幂等：指纹未变沿用）。 */
function ensureQualityReceipt() {
  const qr = require('./tenonrail-quality-receipt.cjs');
  if (qr.isFresh(ROOT)) return { ok: true, skipped: true };
  const w = qr.writeReceipt(ROOT);
  return w.ok ? { ok: true, written: true }
    : { ok: false, why: String(w.why || '').slice(0, 200) };
}

function autoIntakeDraft(rel, why) {
  const msg = '落刀前自动入库：' + why + '（' + rel + '）';
  const r = runNode(['scripts/tenonrail-commit.cjs', '--file=' + rel, '--allow-doc', '--apply',
    '--message=' + msg], 120000);
  if (r && r.status === 0) return { ok: true };
  return { ok: false, why: String((r && (r.stderr || r.stdout)) || '入库机无输出').slice(-400) };
}

// 新稿由开工链在入库后签发提交回执；历史稿仍可从稿面取 SHA。
function acceptedCutCommit(rel, source) {
  const rows = require('./lib/tenonrail-work-report.cjs').read();
  const matched = rows.filter(row => row.ok === true && row.machine === 'kickoff'
    && row.recovery?.state === 'cut-verified' && row.recovery.draft === rel);
  const sha = matched.at(-1)?.recovery.commit;
  if (!/^[a-f0-9]{7,64}$/.test(sha || '')) return false;
  const git = args => spawnSync('git', ['--literal-pathspecs', ...args], { cwd: ROOT, encoding: 'utf8' });
  if (git(['merge-base', '--is-ancestor', sha, 'HEAD']).status !== 0) return false;
  const stored = git(['show', sha + ':' + rel]);
  if (stored.status !== 0 || stored.stdout.replace(/\r\n/g, '\n') !== source.replace(/\r\n/g, '\n')) return false;
  const products = [...new Set(require('./lib/tenonrail-knife-route.cjs').landBlocks(source.replace(/\r\n/g, '\n')).map(b => b.file))];
  return products.length > 0 && git(['diff', '--quiet', sha, '--', ...products]).status === 0;
}

function draftDisk(rel) {
  const tracked = spawnSync('git', ['ls-files', '--error-unmatch', '--', rel], { cwd: ROOT, encoding: 'utf8' });
  if (tracked.status !== 0) return 'untracked';
  const diff = spawnSync('git', ['diff', '--quiet', 'HEAD', '--', rel], { cwd: ROOT, encoding: 'utf8' });
  if (diff.status !== 0) return 'dirty';
  return 'clean';
}

function treeCleanNow(home=ROOT) {
  /* 产品面单一来源：原先只查 content/api/includes/mobile，download/pay/tools 脏了
     事件账仍写 treeClean:true。这里改走 tenonrail-product-surface.cjs。 */
  const surface = require('./lib/tenonrail-product-surface.cjs');
  const r = require('./lib/tenonrail-project-git.cjs').gitAt(home,['status','--porcelain','-z']);
  if (r.status !== 0) return false;
  let dirty = false;
  String(r.stdout || '').split('\0').forEach(function (seg) {
    if (!seg || dirty) return;
    const st = seg.slice(0, 2);
    const rel = /^[ MADRCU?!][ MADRCU?!]$/.test(st) ? seg.slice(3) : seg;
    if (surface.isProductFile(rel)) dirty = true;
  });
  return !dirty;
}

/* ── 输出：人读默认，`--json` 出结构化。两条通道共用同一份 lines，不许各说各的。 ── */
let JSON_MODE = false;
/* 本圈正在处理哪一格：收工上报要用（`finish` 里取不到局部变量）。 */
const CURRENT = { mode: '', cell: '', draft: '' };
const LINES = [];
function say(text) {
  LINES.push(String(text));
  if (!JSON_MODE) process.stdout.write(String(text) + '\n');
}
function finish(code, payload) {
  report(code, payload);
  if (JSON_MODE) {
    process.stdout.write(JSON.stringify(Object.assign({
      command: 'tenonrail-knife-line',
      exitCode: code,
      lines: LINES,
    }, payload || {}), null, 2) + '\n');
  }
  process.exit(code);
}
/* 收工上报（2026-11-20b）：本机所有出口都过 `finish`，接这一处就全覆盖。
   以前只有 `tenonrail-kickoff-cut` 包装链会上报，真正天天跑的是本机 `--once`，
   于是「落刀停在哪、为什么停」机器一条账都没有，进化机也就没法据此修机器。
   `--next`／`--self-check` 是探测不是收工，不记账。上报失败不挡落刀。 */
function report(code, payload) {
  if (CURRENT.mode !== 'once') return;
  if (process.env.TENONRAIL_NO_WORK_REPORT === '1') return;
  try {
    const wr = require('./lib/tenonrail-work-report.cjs');
    const p = payload || {};
    const rep = wr.fromKnife({
      code: String(p.code || code),
      ok: code === 0,
      head: headOf(),
      cell: String(p.cell || CURRENT.cell || ''),
      draft: String(p.draft || CURRENT.draft || ''),
      message: String(p.message || ''),
      lines: LINES.join(' '),
    });
    if (p.code==='cut-unconfirmed') rep.next='按原任务核对走链和开工回执，禁止格位原地重派';
    wr.end(rep, {});
    if (code !== 0 && p.code!=='cut-unconfirmed') {
      try {
        /* 2026-11-26 主人令：落刀机卡点自己喊进化机。
           原来调 printStopFooter 只打印"已尝试进化机 intake"那句话、并不真 spawn（假喊）；
           改调 closeStopRepair——它落账 + 真 spawn 进化机 --intake（与发版机同一入口）。
           rep 已有 machine=knife-line；补 needsEvolution/runId 让 closeStopRepair 真喊且幂等。 */
        const arch = require('./lib/tenonrail-arch-stop-repair.cjs');
        rep.next = rep.next || ('node scripts/tenonrail-knife-line.cjs --once --cell=' + (rep.cell || CURRENT.cell || ''));
        rep.needsEvolution = true;
        rep.runId = rep.runId || ('knife-stop-' + String(p.code || code) + '-' + String(rep.cell || CURRENT.cell || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 24));
        arch.closeStopRepair(require('path').resolve(__dirname, '..'), rep, {});
      } catch (eArch) { /* 喊失败不挡落刀 */ }
    }
  } catch (e) { /* 账写不下不影响落刀 */ }
}
function usageRed(why, unknown) {
  if (unknown && unknown.length) process.stderr.write('不认识的参数：' + unknown.join('，') + '\n');
  process.stderr.write(road.text() + '\n');
  process.stderr.write('用法：node scripts/tenonrail-knife-line.cjs --next|--once [--line=<格位表>] [--cell=<格id>] [--task-id=<原任务>]'
    + ' [--no-leave] [--json] [--allow-untracked]\n');
  finish(2, { code: 'usage-red', message: why || '参数用法错', road: road.LINES });
}

function readText(rel) {
  const abs = path.join(ROOT, rel.split('/').join(path.sep));
  if (!fs.existsSync(abs)) return '';
  return fs.readFileSync(abs, 'utf8');
}

function stepFiles(text) {
  const files = [];
  String(text || '').split(/\r?\n/).forEach(function (ln) {
    const m = ln.match(/^\[(?:可执行|已完成|做不到|认不出|用法红)\]\s+\S+\s+(\S+)/);
    if (m && files.indexOf(m[1]) < 0) files.push(m[1]);
  });
  return files;
}

function runNode(args, timeout) {
  const opt = {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024
  };
  if (timeout) opt.timeout = timeout;
  return spawnSync(process.execPath, args, opt);
}

function markLeft(id) {
  try {
    const abs = line.queueAbs(ROOT, line.queueRel());
    const seen = fs.readFileSync(abs, 'utf8');
    const queue = JSON.parse(seen);
    let hit = false;
    queue.cells.forEach(function (cell) {
      if (cell.id !== id) return;
      cell.pointer = 'left';
      hit = true;
    });
    if (!hit) return { ok: false, code: 'not-in-queue' };
    if (fs.readFileSync(abs, 'utf8') !== seen) return { ok: false, code: 'leave-failed' };
    const w = writeRetry.writeJsonRetry(abs, queue);
    if (!w.ok) return { ok: false, code: 'leave-failed' };
    return { ok: true };
  } catch (e) {
    return { ok: false, code: 'leave-failed' };
  }
}

// 拆仓产品格只有一条施工路。只用明确绑定的项目、任务和稿，不能按时间认领别的派发。
function splitProof(cell, flags, home, files) {
  const paths=require('./lib/tenonrail-paths.cjs');
  const current=paths.currentProject(), project=current?.project, plan=cell.draft;
  const parent=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || 'null');
  if (parent && (parent.machine!=='tenonrail-line-orchestrator' || !parent.taskId
      || !require('./lib/tenonrail-console-gate.cjs').verifyAction(ROOT,parent.machine,parent.args).ok))
    throw Error('拆仓格位不能继承其他机器的施工授权');
  const taskId=flags.length ? flags[0].slice(10) : cell.taskId || parent?.taskId;
  if (!project || !home || !current.projectHome || path.relative(fs.realpathSync(home),fs.realpathSync(current.projectHome))
      || (parent && parent.taskId!==taskId) || (cell.project && cell.project!==project) || flags.length>1 || typeof taskId!=='string'
      || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}$/.test(taskId)
      || (cell.taskId && cell.taskId!==taskId) || (process.env.TENONRAIL_TASK_ID && process.env.TENONRAIL_TASK_ID!==taskId)
      || !/^docs\/wip\/_drafts\/[^/\\:]+\.md$/.test(plan))
    throw Error('拆仓产品格须绑定已接管项目、原任务 --task-id 和原稿');
  const chain=require('./tenonrail-chain-run.cjs');
  if (typeof chain.cutArtifact!=='function') throw Error('走链机未提供产品提交核验，拒绝派发');
  const log=require('./lib/tenonrail-console-bus.cjs').inspect();
  const rows=log.rows.filter(r=>r.taskId===taskId && r.project===project);
  const accepted=rows.findLast(r=>r.kind==='draft-accepted');
  if (log.readError || log.damagedLines.length || !accepted?.runId || accepted.plan!==plan
      || rows.some(r=>r.kind==='skill-cancelled' || r.kind==='draft-superseded' && r.previousPlan===plan))
    throw Error('本任务没有同一可用受理稿，禁止落刀或标记离开');
  const cuts=rows.slice(rows.indexOf(accepted)+1).filter(r=>r.intentId==='cut');
  if (!cuts.length) return {taskId,accepted:accepted.runId};
  const done=cuts.at(-1);
  if (!done.runId || done.kind!=='completed' || done.exitCode!==0 || cuts.filter(r=>r.kind==='completed').length!==1)
    throw Error('原落刀未取得唯一成功终态，由原任务核对，不重复派发');
  const artifact=chain.cutArtifact(taskId,project,plan,home,{runId:done.runId,since:accepted.at});
  const git=(...args)=>require('./lib/tenonrail-project-git.cjs').gitAt(home,args);
  const head=git('rev-parse','HEAD'), state=git('--literal-pathspecs','status','--porcelain','--',...files);
  if (!artifact || !/^[a-f0-9]{64}$/.test(artifact.cutDigest || '') || artifact.runId!==done.runId || artifact.plan!==plan || head.status!==0
      || head.stdout.trim()!==artifact.productHead || state.status!==0 || state.stdout.trim())
    throw Error('原任务的刀测、产品提交或点名文件未核对');
  return {taskId,accepted:accepted.runId,artifact};
}

function splitCut(cell, argv, home, files, acceptanceOnly) {
  const flags=argv.filter(a=>a.startsWith('--task-id='));
  const check=()=>splitProof(cell,flags,home,files);
  if (argv.includes('--allow-untracked') || draftDisk(cell.draft)!=='clean'
      || !require('./lib/tenonrail-deliver-receipt.cjs').verify(cell.draft).ok)
    throw Error('拆仓产品格须同稿交付并入库，不能用临时稿或未签稿开工');
  if (!cell.suite || !suiteRunner.suiteExists(cell.suite,ROOT) || line.touchesFrozen(cell,files))
    throw Error('拆仓产品格套件缺失或触及冻结件');
  const original=check();
  if (original.artifact) return original;
  if (acceptanceOnly || argv.includes('--accept-only')) throw Error('验收格缺原任务落刀回执，不得重做产品');
  const result=runNode(['scripts/tenonrail-console.cjs','走链','--exec','--run','--only-cut',
    '--plan='+cell.draft,'--task-id='+original.taskId]);
  if (result.status!==0) throw Error('中控开工未完成，保留原任务 '+original.taskId+' '+String(result.stderr||result.stdout||'').slice(-400));
  const verified=check();
  if (!verified.artifact || verified.accepted!==original.accepted)
    throw Error('中控返回后未核到同一份受理稿和产品提交');
  return {...verified,applied:true};
}

function main(argv) {
  /* 召唤收件箱（2026-11-22 夜）：机器内送达，不依赖 Cursor 钩子。 */
  try { require('./lib/tenonrail-summon-inbox.cjs').announce(); } catch (eSummon) { /* 收件箱不挡命令 */ }
  JSON_MODE = argv.indexOf('--json') >= 0;
  if (argv.indexOf('--help') >= 0) {
    process.stdout.write(road.text() + '\n');
    process.stdout.write('用法：node scripts/tenonrail-knife-line.cjs --next|--once [--line=<格位表>] [--cell=<格id>] [--task-id=<原任务>] [--no-leave] [--json] [--allow-untracked]\n');
    process.exit(2);
  }
  const report = line.selfCheck();
  if (argv.indexOf('--self-check') >= 0) {
    report.lines.forEach(say);
    const assert=require('node:assert/strict');
    const ok={ok:true}, green={scanned:1,ran:1,reran:0,remaining:0};
    assert.equal(completeCut(ok,ok,green),'');
    for (const red of [{...green,remaining:1},{...green,ran:0},null,{}]) assert(completeCut(ok,ok,red));
    assert(completeCut({},ok,green) && completeCut(ok,{},green));
    assert.deepEqual(cutDelta({mine:'M',foreign:'M'}, {}, ['mine']), ['mine']);
    assert.deepEqual(cutDelta({mine:'M'}, {mine:'M'}, ['mine']), []);
    say('[OK] 同仓落刀缺证或影响复验失败不签绿，差集只收本刀');
    process.exit(report.ok ? 0 : 1);
  }
  if (!report.ok) {
    report.lines.forEach(say);
    process.stderr.write('流水自检未过，未读队列，未写产品\n');
    finish(1, { code: 'self-check-red', message: '流水自检未过，未读队列、未写产品' });
  }
  /* 2026-11-16v：--line=<格位表> 换表、--cell=<格id> 钉格。两者都只改「读哪张表／处理哪一格」，
     不改任何判据。编排层（tenonrail-line-orchestrator.cjs）用 --cell 把这一圈钉死，不让两机各 pick 一格。 */
  function argVal(name) {
    const inline = argv.filter(function (a) { return a.indexOf(name + '=') === 0; })[0];
    if (inline) return inline.slice(name.length + 1);
    const at = argv.indexOf(name);
    if (at >= 0 && argv[at + 1] && argv[at + 1].indexOf('--') !== 0) return argv[at + 1];
    return '';
  }
  const lineArg = argVal('--line');
  const cellArg = argVal('--cell');
  if (lineArg) {
    const lp = path.isAbsolute(lineArg) ? lineArg : path.join(ROOT, lineArg);
    if (!fs.existsSync(lp)) {
      process.stderr.write('--line 指定的格位表不存在：' + lineArg + '\n');
      finish(2, { code: 'usage-red', message: '--line 指定的格位表不存在：' + lineArg });
    }
    let okJson = true;
    try { JSON.parse(fs.readFileSync(lp, 'utf8')); } catch (e) { okJson = false; }
    if (!okJson) {
      process.stderr.write('--line 指定的格位表不是合法 JSON：' + lineArg + '\n');
      finish(2, { code: 'usage-red', message: '--line 指定的格位表不是合法 JSON：' + lineArg });
    }
    line.setQueue(lineArg);
  }
  /* 值型参数要连值一起从「多余位置参数」里剔掉，否则 `--line x.json` 会被判成多交了参数。 */
  const consumed = {};
  argv.forEach(function (a, i) {
    if ((a === '--line' || a === '--cell') && argv[i + 1]) consumed[i + 1] = true;
  });
  /* 2026-11-16y：**拼错的旗标不许静默忽略**。原先只剔位置参数，`--cel=P2-01`、`--nonsense`
     全都原样放行——少打一个 l，钉格就失效，本机自己 pick 出另一格，刀落到别人头上。
     这是「静默降级成另一个动作」，比报错危险得多。白名单外一律 usage 红退 2。 */
  const KNOWN_FLAGS = ['--self-check', '--next', '--once', '--no-leave', '--line', '--cell', '--json', '--allow-untracked', '--help', '--task-id', '--accept-only'];
  const unknown = argv.filter(function (a) {
    if (a.indexOf('--') !== 0) return false;
    if (/^--task-id(?:$|=)/.test(a)) return !/^--task-id=[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}$/.test(a);
    if (a.startsWith('--accept-only=')) return true;
    return KNOWN_FLAGS.indexOf(String(a).split('=')[0]) < 0;
  });
  const extra = argv.filter(function (a, i) {
    if (consumed[i]) return false;
    if (a.indexOf('--') === 0) return false;
    return true;
  });
  if (extra.length || unknown.length
    || (argv.indexOf('--once') < 0 && argv.indexOf('--next') < 0 && argv.indexOf('--self-check') < 0)) {
    usageRed(unknown.length ? '不认识的参数' : (extra.length ? '多交了位置参数' : '缺子命令'), unknown);
  }
  const queue = line.loadQueue(ROOT, line.queueRel());
  let cell = line.pick(queue.cells);
  if (cellArg) {
    cell = line.byId(queue.cells, cellArg);
    if (!cell) {
      process.stderr.write('格位表里取不到该格：' + cellArg + '\n');
      finish(2, { code: 'usage-red', message: '格位表里取不到该格：' + cellArg });
    }
    if (cell.pointer === 'left') {
      say('格 ' + cell.id + ' 已 pointer=left，不再重跑；要补做请另起一格。');
      finish(2, { code: 'left-cell', verdict: 'left-cell', cell: cell.id, message: '已 left 的格不重跑' });
    }
  }
  CURRENT.mode = argv.indexOf('--once') >= 0 ? 'once' : (argv.indexOf('--next') >= 0 ? 'next' : '');
  CURRENT.cell = cell ? cell.id : '';
  CURRENT.draft = cell ? cell.draft : '';
  if (!cell) {
    say('产品刀队列空了。设备、盖章、台账还在，总表不能写成完成。');
    finish(0, { mode: argv.indexOf('--next') >= 0 ? 'next' : 'once', code: 'empty', verdict: 'empty', cell: null, message: '产品刀队列空了（停点格不算）' });
  }
  /* 2026-11-24（主人令：编排格位做了）：
     开跑前先过**格位路线机**（scripts/lib/tenonrail-cell-route.cjs，规则单源）——格的稿到底
     「在不在／交付没交付／开没开过刀」由机器判，判不过就 exit 7 并指路，
     不再"跑进五拍深处才炸"。`--next` 只报路不跑，不拦（它就是拿下一格用的）。 */
  let acceptanceOnly = false;
  if (argv.indexOf('--once') >= 0) {
    const cr = require('./lib/tenonrail-cell-route.cjs');
    const mv = cr.checkMove(cell.id, 'cut');
    // 已落刀的格走验收；下方再次约束判定动作，绝不重写产品。
    acceptanceOnly = !mv.ok && (mv.allowed.includes('test') || mv.state === 'closed');
    if (!mv.ok && !acceptanceOnly) {
      say('[编排层] 拒绝：格 ' + cell.id + ' 状态 ' + mv.state + '，不允许「cut」（允许：' + (mv.allowed.join(' / ') || '无') + '）');
      cr.roadFor(cell.id).forEach(function (l) { say('  ' + l); });
      finish(7, { code: 'cell-not-ready', verdict: 'cell-not-ready', cell: cell.id, state: mv.state, allowed: mv.allowed });
    }
  }
  say('下一格 ' + cell.id + ' ' + cell.draft);
  if (argv.indexOf('--next') >= 0) {
    finish(0, { mode: 'next', code: 'next', verdict: 'next', cell: cell.id, draft: cell.draft });
  }
  const draft = readText(cell.draft);
  let docKind = '';
  if (draft) {
    try { docKind = require('./lib/tenonrail-plan-deep-root.cjs').parseIdentity(draft).kind; } catch (e) { docKind = ''; }
  }
  const facts = {
    draftExists: !!draft,
    checked: false,
    checkOk: false,
    opened: require('./lib/tenonrail-draft-check.cjs').headOpened(draft),
    pending: false,
    bad: false,
    usageRed: false,
    frozen: false,
    suiteOk: null,
    docKind: docKind
  };
  const early = line.decide(cell, facts);
  if (early.code === 'missing-draft') {
    say('缺稿 ' + cell.id + '。机器不造稿。');
    finish(2, { mode: 'once', code: 'missing-draft', verdict: 'missing-draft', cell: cell.id, message: '缺稿：机器不造稿' });
  }
  if (early.code === 'not-cut-draft') {
    say('这篇是' + (facts.docKind || '总图纸') + '，不是落刀子稿。子稿另起。');
    finish(2, {
      mode: 'once', code: 'not-cut-draft', verdict: 'not-cut-draft', cell: cell.id,
      message: '总规划／总图纸不是落刀子稿', docKind: facts.docKind,
    });
  }
  // 拆仓格在旧的自动提交、裸 apply 和差集收口之前分流。保留同仓格原流程。
  let split;
  const products=cell.kind==='knife' ? require('./lib/tenonrail-knife-machine.cjs').productFiles(draft) : [];
  const paths=products.length && require('./lib/tenonrail-paths.cjs');
  const home=paths && paths.projectHome();
  if (products.length && (!home || path.relative(ROOT,home) || path.relative(ROOT,paths.currentProject()?.projectHome || ROOT))) {
    try {
      split=splitCut(cell,argv,home,products,acceptanceOnly);
      if (split.applied) {
        say('中控已核对产品提交 '+split.artifact.productHead+'，本格留待点名验收。');
        finish(0,{mode:'once',code:'applied',verdict:'applied',cell:cell.id,...split});
      }
    } catch (error) {
      say(error.message);
      finish(7,{mode:'once',code:'cut-unconfirmed',verdict:'cut-unconfirmed',cell:cell.id,message:error.message});
    }
  }
  /* 稿必须已入库。放在 `--next` 之后：预告不挡人，真动手才挡。
     `--allow-untracked` 是显式自负（临时探针稿），不是给常规流程留的后门。 */
  const allowUntracked = argv.indexOf('--allow-untracked') >= 0;
  const disk = allowUntracked ? 'clean' : draftDisk(cell.draft);
  if (disk === 'untracked' || disk === 'dirty') {
    const why = disk === 'untracked' ? '稿未入库（HEAD 树里读不到）' : '稿已入库但工作区还有改动';
    say(why + ' ' + cell.id + ' ' + cell.draft + ' → 自动调入库机点名提交');
    const ir = autoIntakeDraft(cell.draft, why);
    if (!ir.ok) {
      say('入库机拒绝（不绕过）：' + ir.why);
      finish(3, {
        mode: 'once', code: disk + '-draft', verdict: disk + '-draft', cell: cell.id,
        message: why + '，入库机自动提交失败：' + ir.why,
        commit: '入库机已试：tenonrail-commit --file=' + cell.draft + ' --allow-doc --apply',
      });
    }
    const after = draftDisk(cell.draft);
    if (after !== 'clean') {
      finish(3, {
        mode: 'once', code: disk + '-draft-still-' + after, verdict: 'intake-failed', cell: cell.id,
        message: '入库机报成功但稿仍' + after + '（跑面不同，不落刀）',
      });
    }
    say('入库机已自动提交，稿在 HEAD 树里可验：' + cell.draft);
  }
  const checked = runNode(['scripts/tenonrail-plan-cut.cjs', '--check', '--read-only', cell.draft]);
  const cutText = String(checked.stdout || '') + String(checked.stderr || '');
  const cls = line.classifyCut(cutText);
  facts.checked = true;
  /* 步已全部 [已完成] 时 plan-cut --check 仍会因冻结稿的双门／行号退 1。那不是坏稿，下一圈跑套件。 */
  facts.checkOk = (checked.status === 0 && !cls.bad)
    || (cls.landed && !cls.pending && !cls.unexec && !cls.usageRed);
  facts.pending = cls.pending;
  facts.landed = cls.landed;
  facts.cutSha = split ? !!split.artifact : /开刀 commit[^\n`]{0,20}`[a-f0-9]{7,40}`/.test(String(draft || ''))
    || (facts.opened && facts.landed && acceptedCutCommit(cell.draft, draft));
  facts.bad = cls.bad;
  facts.usageRed = cls.usageRed;
  facts.dirtyTree = cls.dirtyTree;
  facts.frozen = line.touchesFrozen(cell, stepFiles(cutText));
  let verdict = line.decide(cell, facts);
  if ((split || acceptanceOnly || argv.includes('--accept-only')) && verdict.code === 'apply-one') {
    finish(7, { code: 'cell-not-ready', verdict: verdict.code, cell: cell.id, message: '已落刀格只允许复核套件' });
  }
  if (verdict.code === 'dirty-tree') {
    say('树不干净 ' + cell.id + '。别的文件有未提交改动。不要写进这份稿，也不写产品。');
    cutText.split(/\r?\n/).filter(function (ln) {
      return /\[FAIL\]/.test(ln);
    }).slice(0, 20).forEach(say);
    finish(1, { mode: 'once', code: 'dirty-tree', verdict: 'dirty-tree', cell: cell.id, message: '树不干净：不收口、不写产品' });
  }
  if (verdict.code === 'need-cut-sha') {
    say('步已经在盘上，稿里还没有开刀 commit。不离开。');
    say('先提交这一笔产品，把那笔 SHA 写进「开刀 commit」，再跑这一圈。C1 到那时才核，核过才离开。');
    finish(1, {
      mode: 'once', code: 'need-cut-sha', verdict: 'need-cut-sha', cell: cell.id,
      message: '步已落、开刀 commit 未钉：先提交并回填 SHA，再核 C1',
    });
  }
  if (verdict.code === 'bad-draft' || verdict.code === 'frozen' || verdict.code === 'not-opened') {
    say('坏稿 ' + cell.id + ' ' + verdict.code + '。不改稿，不写产品。');
    cutText.split(/\r?\n/).filter(function (ln) {
      return /\[FAIL\]|\[用法红\]|\[做不到\]|\[认不出\]|\[闸门\]/.test(ln);
    }).slice(0, 20).forEach(say);
    finish(1, { mode: 'once', code: verdict.code, verdict: verdict.code, cell: cell.id, message: '坏稿：不改稿、不写产品' });
  }
  if (verdict.code === 'apply-one') {
    /* 落刀前先确认「验收条件在不在」。原来的顺序是：先 --apply 写产品文件，下一圈才跑
       套件；套件名拼错／没写／指向不存在的件，`--only` 只会退 2（点名取不到件），
       而那时产品已经改完了——人得回滚一份已经落盘的改动才发现问题。
       这一步零成本（只探文件），把代价从「回滚」压到「没动」。
       没点名套件同样挡：`no-suite` 那一档原本也在 apply 之后才红，同一笔账。 */
    const suiteName = String(cell.suite || '').trim();
    if (!suiteName) {
      say('这一格没点名套件 ' + cell.id + '。落刀后无法验收，不写产品。去图纸里补「套件」列。');
      finish(2, {
        mode: 'once', code: 'suite-missing', verdict: 'suite-missing', cell: cell.id,
        message: '没有点名套件：落刀后无法验收，不写产品',
      });
    }
    if (!suiteRunner.suiteExists(suiteName, ROOT)) {
      say('套件「' + suiteName + '」在盘上找不到 ' + cell.id + '（regression/local|locks|domains）。'
        + '落刀后验收跑不了，不写产品。先写套件，或改图纸里的套件名。');
      finish(2, {
        mode: 'once', code: 'suite-missing', verdict: 'suite-missing', cell: cell.id, suite: suiteName,
        message: '套件不存在：先写套件或改图纸，不写产品',
      });
    }
    /* 落刀前拍产品面状态快照 + 恢复基线（apply 前的 HEAD）。
       apply 后只提交差集，绝不误伤并发窗的产品件；恢复基线供落刀回退零件取上一版本。 */
    const faceBefore = productFaceStatus();
    const headBefore = headOf();
    if (!faceBefore || !headBefore || products.some(f=>Object.hasOwn(faceBefore,f)))
      pendingCut(cell,'缺基线或本刀产品已有未提交修改');
    const wrote = runNode(['scripts/tenonrail-plan-cut.cjs', '--apply', cell.draft]);
    const wroteText = String(wrote.stdout || '') + String(wrote.stderr || '');
    say(wroteText.trim());
    if (wrote.status !== 0) {
      if (/产品已落，壳号未升|升壳号失败/.test(wroteText)) {
        say('产品已落、壳未升 ' + cell.id + '。指针不离开。');
        say('下一圈再跑（会自动补升，不要手跑 tenonrail-shell-version --apply）：'
          + 'node scripts/tenonrail-knife-line.cjs --once --line=' + line.queueRel() + ' --cell=' + cell.id);
        finish(1, {
          mode: 'once', code: 'shell-unbumped', verdict: 'shell-unbumped', cell: cell.id,
          message: '产品已落、壳未升。指针不离开；下一圈 --once 补升。',
        });
      }
      if (/写出中断/.test(wroteText)) {
        say('这一份只落了一部分 ' + cell.id + '。指针不离开；先看 git status／git diff，不要整份重跑。');
        finish(1, {
          mode: 'once', code: 'write-partial', verdict: 'write-partial', cell: cell.id,
          message: '写出中断：已落的部分仍在磁盘，指针不离开；先看范围再决定下一步。',
        });
      }
      say('这一份没写完。指针不离开。');
      finish(1, { mode: 'once', code: 'apply-red', verdict: 'apply-red', cell: cell.id, message: '这一份没写完，指针不离开' });
    }
    /* 2026-12-05 主人令：落刀回退零件——apply 成功后立刻验产品件有无改坏
       （JS 语法崩 / 中文自然语言占位），坏则在入库前自动恢复到 apply 前上一版本。
       这是安全网不是闸：正常落刀毫秒跳过；真改坏时挡住入库、指针不离开，不让坏产物落盘。 */
    try {
      const rollback = require('./lib/tenonrail-cut-rollback.cjs');
      const faceAfter = productFaceStatus();
      const touched = cutDelta(faceAfter,faceBefore,products);
      const rr = rollback.cutRollback({ root: ROOT, files: touched, base: headBefore, apply: true });
      if (rr.damaged.length) {
        say('[落刀回退] 检出 ' + rr.damaged.length + ' 件改坏，已恢复到上一版本 ' + (headBefore || '(无基线)') + '：'
          + rr.damaged.map(function (d) { return d.rel + '（' + d.bad.join('；') + '）'; }).join('、'));
        rr.recovered.forEach(function (f) { say('[落刀回退]   已恢复 ' + f); });
      }
      rr.errors.slice(0, 3).forEach(function (e) { say('[落刀回退]   ' + e); });
      if (rr.errors.length) pendingCut(cell,rr.errors.join('、'));
      if (rr.damaged.length) {
        finish(1, {
          mode: 'once', code: 'cut-damaged-recovered', verdict: 'cut-damaged-recovered', cell: cell.id,
          message: '落刀改坏产品件（' + rr.damaged.map(function (d) { return d.rel; }).join('、') + '），已恢复上一版本；修稿后重起稿落刀',
        });
      }
    } catch (eRollback) {
      pendingCut(cell,eRollback);
    }
    /* 2026-12-05 主人令：apply 成功后立刻把开刀父 SHA 钉进稿（判据认的字面），
       让执行回读能认「旧句已删完」、凭据链当场闭合。机器写稿带账，不是手改；
       失败时不回滚已成功的落刀，保留未收口状态。 */
    try {
      const pin = require('./lib/tenonrail-parent-pin.cjs').parentPin({
        root: ROOT, plan: cell.draft, head: headBefore,
      });
      if (pin?.ok!==true) throw Error(pin?.why || '开刀父未确认');
      if (pin.changed) say('[开刀父] 已钉 ' + headBefore + ' → ' + cell.draft);
    } catch (ePin) { pendingCut(cell,ePin); }
    confirmLocalCut(cell,products,faceBefore);
    say('已写 ' + cell.id + ' 这一份。指针不离开，下一圈再查。');
    finish(0, { mode: 'once', code: 'applied', verdict: 'applied', cell: cell.id, message: '已写这一份；指针不离开，下一圈再查' });
  }
  if (verdict.code === 'need-suite' || verdict.code === 'leave' || verdict.code === 'suite-red') {
    const suite = runNode(['regression/run.cjs', 'local', '--only=' + cell.suite]);
    facts.suiteOk = suite.status === 0;
    verdict = line.decide(cell, facts);
    if (verdict.code === 'suite-red') {
      say('套件红 ' + cell.id + '。另写一刀，不改产品。');
      finish(1, {
        mode: 'once', code: 'suite-red', verdict: 'suite-red', cell: cell.id,
        suite: cell.suite, message: '套件红：另写一刀，不改产品',
      });
    }
  }
  if (verdict.code === 'leave' && verdict.closePointer) {
    if (split) {
      try {
        const after=splitProof(cell,argv.filter(a=>a.startsWith('--task-id=')),home,products);
        if (after.accepted!==split.accepted || after.artifact?.runId!==split.artifact.runId
            || after.artifact.cutDigest!==split.artifact.cutDigest || after.artifact.productHead!==split.artifact.productHead || readText(cell.draft)!==draft)
          throw Error('验收期间原稿、派发或产品提交变化');
      } catch (error) {
        finish(7,{mode:'once',code:'cut-unconfirmed',verdict:'cut-unconfirmed',cell:cell.id,message:error.message});
      }
    }
    if (!split && products.length) {
      if (!/开刀父提交[^\n\x60]{0,40}\x60[0-9a-f]{7,40}\x60/i.test(draft)) pendingCut(cell,'未核到开刀父');
      confirmLocalCut(cell,products);
    }
    /* `--no-leave`＝「我是被编排层叫的，指针归它标」。装配链上 pointer 写者只能有一个：
       编排层在它自己的第⑤拍标，本机再标一次就是双写（同一份 JSON 两处改，账本还会多一条）。 */
    if (argv.indexOf('--no-leave') >= 0) {
      say(cell.id + ' 的图纸步已在盘上，套件是绿的。指针由编排层标（--no-leave）。这不是总表完成。');
      finish(0, {
        mode: 'once', code: 'leave-delegated', verdict: 'leave', cell: cell.id, suite: cell.suite,
        pointerMarked: false, message: '套件绿；指针归编排层标（--no-leave）',
      });
    }
    const marked = markLeft(cell.id);
    if (!marked.ok && marked.code === 'not-in-queue') {
      say('队列里没有 ' + cell.id + '。指针不动。');
      finish(1, { mode: 'once', code: 'not-in-queue', verdict: 'not-in-queue', cell: cell.id, message: '队列里没有该格，指针不动' });
    }
    if (!marked.ok) {
      say('套件绿但格位表没写上 pointer=left ' + cell.id + '。指针不离开。下一圈再标，不改产品。');
      finish(1, {
        mode: 'once', code: 'leave-failed', verdict: 'leave-failed', cell: cell.id,
        message: '套件绿但格位表没写上 pointer=left。下一圈再标，不改产品。',
      });
    }
    const head = headOf();
    if (!head) {
      say('取不到 HEAD，事件账不记 chainSettled。指针已经离开。');
      finish(1, {
        mode: 'once', code: 'head-missing', verdict: 'head-missing', cell: cell.id,
        pointerMarked: true, message: '指针已离开，但 HEAD 取不到，不记 chainSettled。',
      });
    }
    const logged = appendEvent(beatLib.eventRow({
      at: new Date().toISOString(), cell: cell.id, beat: '验收', machine: 'knife-line',
      action: 'leave', verdict: 'green', exitCode: 0, head: head, treeClean: treeCleanNow(split ? home : ROOT),
      chainSettled: true,
    }));
    if (!logged) {
      say('事件账没写上。指针已经离开，chainSettled 没记上。');
      finish(1, {
        mode: 'once', code: 'event-failed', verdict: 'event-failed', cell: cell.id,
        pointerMarked: true, message: '指针已离开，事件账没写上。',
      });
    }
    if (split) {
      say(cell.id+' 的原任务产品提交和点名套件已核对，指针离开。');
      finish(0,{mode:'once',code:'leave',verdict:'leave',cell:cell.id,suite:cell.suite,pointerMarked:true,...split});
    }
    say(cell.id + ' 的图纸步已在盘上，套件是绿的。指针离开。这不是总表完成。');
    say('离开后核：node scripts/tenonrail-plan-gate.cjs --cut-guard ' + cell.draft);
    finish(0, {
      mode: 'once', code: 'leave', verdict: 'leave', cell: cell.id, suite: cell.suite,
      pointerMarked: true, message: '套件绿；pointer 已标 left（不是总表完成）',
    });
  }
  say('这一格停在 ' + verdict.code + '。不写产品。');
  finish(verdict.code === 'missing-draft' ? 2 : 1, {
    mode: 'once', code: verdict.code, verdict: verdict.code, cell: cell.id,
    message: '停在 ' + verdict.code + '：不写产品',
  });
}

main(process.argv.slice(2));
