'use strict';


/**
 * 开刀机器入口。落刀稿是图纸。能定死的步由永久组件做，行号漂移由行号零件对准，
 * 双门闸是机器上的一道凹槽：写之前先卡住，门不是绿的就不许落刀。
 *
 *   node scripts/tenonrail-plan-cut.cjs --check <稿>     拆步、对准行号、把闸门卡进凹槽
 *   node scripts/tenonrail-plan-cut.cjs --apply <稿>     状态已开刀，且凹槽是绿的，才按图纸写
 *   node scripts/tenonrail-plan-cut.cjs --self-check
 */

const path = require('path');
const fs = require('fs');
/* 2026-11-27 修：fs 原来只在 readPlan() 内 require，apply 的落刀后引文重指（288/292/298/299/302 行）
   用的是模块级 fs ⇒ 一直 ReferenceError: fs is not defined，被 catch 吞成「[引文] 重指跳过」——
   引文物证从来没随落刀刷新过，还假装跳过是正常。顶层 require 一次，两处都能用。 */
const { spawnSync } = require('child_process');
const machine = require('./lib/tenonrail-knife-machine.cjs');
const lineDrift = require('./lib/knife-parts/line-drift.cjs');
const road = require('./lib/tenonrail-machine-road.cjs');

const ROOT = path.join(__dirname, '..');

function readPlan(rel) {
  const fs = require('fs');
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return '';
  return fs.readFileSync(abs, 'utf8');
}

function say(lines) {
  lines.forEach(function (ln) { process.stdout.write(ln + '\n'); });
}

function applyFailure(wrote) {
  const lines=(wrote.lines || []).map(String).filter(Boolean);
  const cause=lines.find(s=>/^\[(?:做不到|认不出|用法红|FAIL)\]/.test(s))
    || lines.find(s=>!/^\[(?:可执行|已完成|读数|参数)\]/.test(s)) || '未返回失败原因';
  return require('./lib/tenonrail-redact.cjs').redact(cause).slice(0,280);
}

function judgeGate(status, text) {
  const rows = String(text || '').split(/\r?\n/);
  const fails = rows.filter(function (ln) { return /\[FAIL\]/.test(ln); });
  if (fails.length) {
    return { ok: false, lines: fails.map(function (ln) { return '[闸门] ' + ln; }) };
  }
  const picked = rows.filter(function (ln) {
    return /\[OK\] 执行漏|\[OK\] 可以开工|\[evidence 绿\]/.test(ln);
  });
  if (status === 0) {
    return { ok: true, lines: picked.length ? picked.map(function (ln) { return '[闸门] ' + ln; }) : ['[闸门] 双门已绿'] };
  }
  const shown = rows.filter(Boolean).slice(-12);
  return { ok: false, lines: shown.map(function (ln) { return '[闸门] ' + ln; }) };
}

function seatGate(planRel) {
  const r = spawnSync(process.execPath, ['scripts/tenonrail-plan-gate.cjs', '--check', planRel], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: 600000
  });
  return judgeGate(r.status, String(r.stdout || '') + String(r.stderr || ''));
}

function gateSelfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const green = judgeGate(0, '[OK] 执行漏未红（§4.2-610）。过闸≠写对≠已修好。\n');
  const cause='[做不到] 写盘前整刀首包清单检查未过，旧件重入首包';
  pass('多块可执行时保留整刀组合检查失败原因',
    applyFailure({lines:[('[可执行] replace content/js/old.js').repeat(8),'[读数] 两步',cause]})===cause);
  pass('写盘错误没有前缀时保留原失败',applyFailure({lines:['写入前中止，未覆盖磁盘']})==='写入前中止，未覆盖磁盘');
  const silent = judgeGate(0, '');
  const leaked = judgeGate(0, '[FAIL] 退出码却是 0\n');
  pass('退出码 0 且有执行漏才绿', green.ok);
  pass('退出码 0 但没滤到句子仍算绿', silent.ok && silent.lines[0] === '[闸门] 双门已绿');
  pass('退出码 0 却带失败行不算绿', !leaked.ok && leaked.lines[0].indexOf('[FAIL]') >= 0);
  pass('两份稿不准一起写', refuseMany(['--apply', 'a.md', 'b.md']).indexOf('一次只收一份稿') === 0);
  pass('一份稿收得下', refuseMany(['--check', 'a.md']) === '');
  return { ok: ok, lines: lines };
}

function runParts() {
  try {
    return [machine.selfCheck(), lineDrift.selfCheck(), gateSelfCheck()];
  } catch (e) {
    process.stderr.write(
      '零件自检没跑成（' + String((e && e.message) || e).slice(0, 200) +
      '）。不跳过自检，未改审结，未写产品\n'
    );
    process.exit(2);
  }
}

function planPaths(argv) {
  return argv.filter(function (a) { return a.indexOf('--') !== 0; });
}

function refuseMany(argv) {
  const plans = planPaths(argv);
  if (plans.length !== 1) return '一次只收一份稿。连着写多份会把还没对着现网重读的刀一起落下去。';
  return '';
}

// 拆仓实际写产品前复验开工名下的原动作和稿。裸旗标、继承标记均不授予产品写权。
function signedProductCut(rel, home, env=process.env) {
  try {
    const action=JSON.parse(env.TENONRAIL_DISPATCH_ACTION || 'null');
    if (!action?.taskId || action.machine!=='tenonrail-kickoff-cut' || !Array.isArray(action.args)) return false;
    const grant=require('./lib/tenonrail-console-gate.cjs').verifyAction(ROOT,action.machine,action.args,env);
    if (!grant.ok || grant.runId!==env.TENONRAIL_WORKFLOW_DISPATCH) return false;
    const plans=action.args.filter(a=>!a.startsWith('-') || a.startsWith('--plan=')).map(a=>a.replace(/^--plan=/,''));
    if (plans.length!==1 || path.resolve(ROOT,plans[0])!==path.resolve(ROOT,rel)) return false;
    const file=path.resolve(ROOT,rel), name=path.relative(ROOT,file).replace(/\\/g,'/');
    if (!/^docs\/.+\.md$/.test(name) || !fs.lstatSync(file).isFile() || path.relative(file,fs.realpathSync(file))) return false;
    const project=require('./lib/tenonrail-paths.cjs').currentProject();
    if (!project?.project || !project.projectHome || path.relative(fs.realpathSync(home),fs.realpathSync(project.projectHome))) return false;
    const book=require('./lib/tenonrail-console-bus.cjs').inspect();
    const rows=book.rows.filter(r=>r.project===project.project && r.taskId===action.taskId);
    const accepted=rows.findLast(r=>r.kind==='draft-accepted');
    if (accepted && accepted.plan!==name) return false;
    if(!action.cutScope || typeof action.cutScope!=='string' ||
      require('./tenonrail-chain-run.cjs').signedCutScope(ROOT,action.args,action.taskId)!==action.cutScope)return false;
    const dispatch=rows.filter(r=>r.runId===grant.runId && r.intentId==='cut');
    return !book.readError && !book.damagedLines.length && dispatch.length===1 && dispatch[0].kind==='dry'
      && dispatch[0].machine===action.machine && !rows.some(r=>r.kind==='skill-cancelled'
        || r.kind==='draft-superseded' && r.previousPlan===name);
  } catch (_) { return false; }
}

function main(argv) {
  if (argv.indexOf('--self-check') >= 0) {
    const parts = runParts();
    const denied=spawnSync(process.execPath,[__filename,'--apply'],{cwd:ROOT,encoding:'utf8',
      windowsHide:true,timeout:15000,env:{...process.env,TENONRAIL_VIA_KICKOFF:''}});
    const typed=String(denied.stdout+denied.stderr).match(/^\[exit\].*$/gm)||[];
    const single=denied.status===EXIT.CODES.BLOCKED && typed.length===1 && typed[0].includes('type=BLOCKED');
    parts.push({ok:single,lines:[(single?'[OK] ':'[FAIL] ')+'缺派发只回一次 BLOCKED，不再附加崩溃结论']});
    const lines = [];
    parts.forEach(function (p) { lines.push.apply(lines, p.lines); });
    say(lines);
    process.exit(parts.every(function (p) { return p.ok; }) ? 0 : 1);
  }
  const apply = argv.indexOf('--apply') >= 0;
  const kickoff = apply && (argv.indexOf('--开工') >= 0 || argv.indexOf('--kickoff') >= 0);
  const check = argv.indexOf('--check') >= 0;
  const readOnly = argv.includes('--read-only');
  if (readOnly && (apply || !check)) { console.error('--read-only 只用于 --check'); process.exit(2); }
  /* 2026-11-23（落刀机漏洞 #6）：单跑 `--apply` 时，七件套的后半（cut-guard/postflight/审结/
     入库）都不在链上——这就是「绕开三审三核」的口子。现在只认开工链给的标记：
       有 TENONRAIL_VIA_KICKOFF=1 ⇒ 正常落刀；
       没有 ⇒ 拒绝（BLOCKED=7），并给出唯一正路（kickoff-cut），
       除人手明确 `--allow-bare-apply --why="…"` 放行（留痕，供审计）。 */
  const viaKickoff = String(process.env.TENONRAIL_VIA_KICKOFF || '') === '1';
  const bareAllowed = argv.indexOf('--allow-bare-apply') >= 0;
  if (apply && !kickoff && !viaKickoff && !bareAllowed) {
    process.stderr.write('[plan-cut] 拒绝单跑 --apply：这条路上没有 cut-guard／postflight／审结／入库。\n');
    process.stderr.write('  唯一正路：node scripts/tenonrail-kickoff-cut.cjs --supervisor <稿>\n');
    process.stderr.write('  （确需单跑，须显式 --allow-bare-apply --why="为什么可以绕"；会记进机器账）\n');
    process.stderr.write('  路由：node scripts/tenonrail-machine-router.cjs --for=<稿>\n');
    exitEmitted(EXIT.emit(EXIT.CODES.BLOCKED, '单跑 --apply 缺开工链（三审三核/守卫不在链上）'));
  }
  const many = refuseMany(argv);
  const rel = planPaths(argv)[0];
  if ((!apply && !check) || !rel || many) {
    process.stderr.write(road.text() + '\n');
    process.stderr.write((many || '用法：node scripts/tenonrail-plan-cut.cjs --check|--apply [--开工] <稿>') + '\n');
    process.stderr.write('主人写开工：node scripts/tenonrail-kickoff-cut.cjs <稿>\n');
    process.exit(2);
  }
  let md = readPlan(rel);
  if (!md) {
    process.stderr.write('读不到稿 ' + rel + '\n');
    process.exit(2);
  }
  const cutRoot = machine.productFiles(md).length ? require('./lib/tenonrail-paths.cjs').projectHome() : ROOT;
  if (!cutRoot) {
    exitEmitted(EXIT.emit(EXIT.CODES.BLOCKED, '稿件缺唯一接管产品根，未开工且未写入'));
  }
  const context={apply,kickoff,bareAllowed,viaKickoff,readOnly,rel,md,cutRoot};
  if (!apply || !machine.productFiles(md).length) return runPlan(context);
  // 只对实际产品落刀加项目互斥。取锁后复核归属和原件，进程中断时内核释放。
  return require('./lib/tenonrail-deploy-state.cjs').withProjectLock(cutRoot,'knife-apply',()=>runPlan(context));
}

function runPlan({apply,kickoff,bareAllowed,viaKickoff,readOnly,rel,md,cutRoot}) {
  const splitCut=apply && machine.productFiles(md).length
      && (path.relative(ROOT,cutRoot) || path.relative(ROOT,require('./lib/tenonrail-paths.cjs').currentProject()?.projectHome || ROOT));
  if (splitCut && (kickoff || bareAllowed || !viaKickoff || !signedProductCut(rel,cutRoot))) {
    exitEmitted(EXIT.emit(EXIT.CODES.BLOCKED, '拆仓产品落刀须由中控签发当前项目、任务和原稿的开工动作'));
  }
  if (kickoff) {
    const kick = require('./lib/tenonrail-kickoff-cut.cjs');
    const prep = kick.flipToOpened(rel);
    if (!prep.ok) {
      process.stderr.write('[开工] ' + prep.why + '\n');
      process.exit(prep.code || 2);
    }
  }
  if (kickoff) md = readPlan(rel) || md;
  const guard = {before:md.replace(/\r\n/g,'\n')};
  guard.after = guard.before;
  const parts = runParts();
  const partBad = parts.filter(function (p) { return !p.ok; });
  if (partBad.length) {
    partBad.forEach(function (p) { say(p.lines); });
    process.stderr.write('零件自检未过，未改审结，未写产品\n');
    process.exit(1);
  }
  if (apply) {
    /* 落刀前置（2026-11-20）：只认 --deliver 出的凭据。
       没凭据 ＝ 这份稿没走过终点判定；凭据 sha ≠ 现稿 sha ＝ 交付后又改过。两种都拒。
       「没交付就想落刀」在物理上走不通，不必靠人记得。 */
    const rec = require('./lib/tenonrail-deliver-receipt.cjs');
    if (kickoff) {
      const kick = require('./lib/tenonrail-kickoff-cut.cjs');
      const ed = kick.ensureWriteDeliver(rel);
      if (!ed.ok) {
        process.stderr.write('[开工] ' + ed.why + '\n');
        process.exit(ed.code || 3);
      }
      const rs = kick.refreshReceiptAfterKickoff(rel);
      if (!rs.ok) {
        process.stderr.write('[开工] ' + rs.why + '\n');
        process.exit(rs.code || 3);
      }
    }
    const v = rec.verify(rel);
    // verify 验的是当时的磁盘文件，applyPlan 使用的是早先已经加载的字符串。
    if (v.ok && v.receipt?.draftSha !== rec.shaOfText(md)) {
      process.stderr.write('[落刀前置] 已加载的稿与交付回执不一致，须重新读取并核对，未写产品\n');
      process.exit(3);
    }
    if (!v.ok) {
      process.stderr.write('[落刀前置] ' + v.why + '\n');
      process.stderr.write('  正路：node scripts/tenonrail-draft-machine.cjs --deliver ' + rel + '（绿了自动出凭据）\n');
      if (v.from) process.stderr.write('  凭据 sha=' + String(v.from).slice(0, 12) + ' 现稿 sha=' + String(v.to).slice(0, 12) + '\n');
      process.exit(3);
    }
  }
  let stepsOk = true;
  if (!apply) {
    const report = machine.inspect(md, cutRoot);
    say(report.lines);
    stepsOk = report.ok;
    const paramFails = [];
    machine.runParamChecks(md, paramFails);
    paramFails.forEach(function (ln) { process.stdout.write('[参数红] ' + ln + '\n'); });
    if (paramFails.length) stepsOk = false;
  }
  /* 2026-11-23（实测 D1 批1）：已经落完的刀，重跑 apply 时漂移重钉必然红——
     步已全部「已完成」，稿里的引文指的就是**开刀前**那几行，那些行已经被删掉了。
     判据：apply 且无待写步 ⇒ 跳过重钉（C3 回读锚认开刀父，不认工作树）。 */
  let drift;
  if (apply) {
    let pre = null;
    try { pre = machine.inspect(md, cutRoot); } catch (ePre) { pre = null; }
    const hasPending = !!(pre && (pre.judged || []).some(function (j) { return j.state === 'pending'; }));
    drift = hasPending
      ? lineDrift.seat(ROOT, rel.replace(/\\/g, '/'), true, guard)
      : { ok: true, changed: false, lines: ['[行号] 已开刀且无待写步：跳过漂移重钉（引文指开刀前，C3 认开刀父）'] };
  } else {
    drift = lineDrift.seat(ROOT, rel.replace(/\\/g, '/'), !readOnly);
  }
  say(drift.lines);
  const productLandKnife = apply && (function () {
    try {
      const kick = require('./lib/tenonrail-kickoff-cut.cjs');
      return kick.productKnifePlan && kick.productKnifePlan(md);
    } catch (e) { return false; }
  })();
  let gate = { ok: true, lines: [] };
  if (productLandKnife) {
    gate.lines.push('[闸门] 产品刀带落刀正文：apply 跳过全仓 plan-gate --check（发版前 cut-guard / ready 仍须绿）');
  } else {
    gate = seatGate(rel);
    say(gate.lines);
  }
  if (apply) {
    if (!drift.ok || !gate.ok) {
      process.stderr.write(road.hintFor(rel) + '\n');
      process.stderr.write('凹槽未绿，未写产品\n');
      process.exit(1);
    }
    // 行号零件可以更新原稿引文，不能替其他写者重新授权。只执行已验的原始内容。
    if (readPlan(rel).replace(/\r\n/g,'\n') !== guard.after) {
      process.stderr.write('[落刀前置] 复核后稿已变化，须按新稿重新核对，未写产品\n');
      process.exit(3);
    }
    const wrote = machine.applyPlan(md, cutRoot, splitCut ? () => {
      if(readPlan(rel).replace(/\r\n/g,'\n')!==guard.after || !signedProductCut(rel,cutRoot))
        throw Error('开工后原单、基准、字面或产品前像变化，原授权已失效');
      const action=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION);
      const project=require('./lib/tenonrail-paths.cjs').currentProject().project;
      const accepted=require('./lib/tenonrail-console-bus.cjs').inspect().rows.findLast(r=>r.kind==='draft-accepted'
        && r.project===project && r.taskId===action.taskId);
      const head=require('./lib/tenonrail-project-git.cjs').gitAt(cutRoot,['--no-replace-objects','rev-parse','HEAD']);
      if(!accepted?.runId || head.status!==0)throw Error('缺原单或基准提交');
      return {kind:'signed-cut',order:[project,action.taskId,accepted.runId,rel,head.stdout.trim()],
        dispatch:process.env.TENONRAIL_WORKFLOW_DISPATCH};
    } : undefined);
    say(wrote.lines);
    /* 2026-11-24（假绿事故）：这一步以前**不看 wrote.ok**——applyPlan 说「没写」也会继续往下走，
       最后按 drift/gate 的绿退 0，于是链上打出「apply OK — 产品已落」而产品一个字没动
       （收藏那一刀 repeat 两次）。现在：① applyPlan 不绿就停；② 有 pending 却一份没写，也算假绿。 */
    if (!wrote.ok) {
      process.stderr.write(road.hintFor(rel) + '\n');
      const state=wrote.code==='write-partial'?'产品批次尚未完成，保留原单待续':'落刀未通过';
      process.stderr.write(state+'（'+applyFailure(wrote)+'）\n');
      process.exit(1);
    }
    /* 判出待写步却一份未写 ⇒ 假绿（写完再看一次 inspect，别用上一段的局部变量：作用域不同，
       2026-11-24 实测踩过一次 `hasPending is not defined`）。 */
    const preAfter = (function () { try { return machine.inspect(md, cutRoot); } catch (eAfter) { return null; } })();
    const stillPending = !!(preAfter && (preAfter.judged || []).some(function (j) { return j.state === 'pending'; }));
    if (stillPending && !(wrote.done || []).length) {
      process.stderr.write('凹槽未绿，未写产品：判出待写步却一份未落（假绿，按 inspect 重看哪块被判已落）\n');
      process.exit(1);
    }
    afterApplied(rel,md);
  }
  const allOk = stepsOk && drift.ok && gate.ok;
  if (!allOk) process.stderr.write(road.hintFor(rel) + '\n');
  finish(allOk);
}

/* 2026-11-23（主人令：只有真坏才用 1）：落刀机的「某一刀没通过校验」不是真坏，
   是「判据类红，交会话修」。原来的 `exit 1` 与「脚本自己崩了」同码，调用方分不清。
   词表见 scripts/lib/tenonrail-exit-codes.cjs。 */
const EXIT = require('./lib/tenonrail-exit-codes.cjs');
let exitTyped = false;
/* 一处兜底：main() 内部还有若干 `process.exit(2)`（用法）与 `process.exit(1)`（校验未过），
   逐个改容易漏；这里在进程退出时按本工具的语义补打一行类型说明（不改变退出码）。
   本工具语义：0=绿、1=校验未过（判据类红）、2=用法、3=等交付，其余视为真坏。 */
process.on('exit', function (code) {
  if (exitTyped) return;
  exitTyped = true;
  const mapped = code === 0 ? EXIT.CODES.OK
    : code === 1 ? EXIT.CODES.RED_NEEDS_SESSION
      : code === 2 ? EXIT.CODES.USAGE
        : code === 3 ? EXIT.CODES.RED_DELIVERY_TIMEOUT
          : EXIT.CODES.BROKEN;
  process.stdout.write('[exit] code=' + code + ' type=' + EXIT.describe(mapped).type
    + ' 说明=' + EXIT.describe(mapped).text + '\n');
});
// emit 返回实际发出的分类码。已经发过结论的分支共用这个退出动作，不能再由兜底补一条。
function exitEmitted(code) {
  exitTyped = true;
  process.exit(code);
}
function finish(allOk) {
  if (allOk) exitEmitted(EXIT.emit(EXIT.CODES.OK));
  exitEmitted(EXIT.emit(EXIT.CODES.RED_NEEDS_SESSION, '落刀校验未过（改到绿＋写防红判据后重跑）'));
}

// 只在确实没有待执行步后生成后续凭据。产品写账由执行器在产品根完成。
function afterApplied(rel,md) {
  /* 2026-11-27 主人裁决：已落刀状态在**产品全改完这一瞬**标，不在开刀开头标。
     此处 applyPlan 已成功、stillPending 已确认无待写步——产品确实全落了。
     写两处不可改物证：① 状态事件账 to=landed/by=knife-apply（机器权威）② 机器写账 action=landed。
     稿面"状态：已开刀"保留为"准允开刀"的准入标记（12 处 headOpened 依赖它，语义不同不冲突）；
     "真正完成"以事件账的 landed 事件为准，不再从稿面文字推（事故5根修同源）。 */
  try {
    const rt = require('./lib/tenonrail-draft-route.cjs');
    rt.appendStateEvent(rel, 'landed', 'knife-apply');
    const led = require('./lib/tenonrail-machine-ledger.cjs');
    led.record(path.join(__dirname, '..'), 'landed', rel);
    say(['[落刀] 产品全改完，已标"已落刀"（事件账 knife-apply + 机器写账 landed）']);
  } catch (eLand) {
    say(['[落刀] ! 已落刀标记写入失败（不影响产品件已落）：' + String((eLand && eLand.message) || eLand).slice(0, 120)]);
  }
  /* 零件调度处（2026-11-26）：apply 后自动调所有在册且订阅 plan-cut:after-apply 的零件。
     新零件登记时声明 events 即被调起，不必改本文件——"登记即用"。
     老硬编码建岛钩子保留在下方兼容；本段只调"非 island"的新订阅零件，避免双跑。 */
  try {
    const dp = require('./lib/tenonrail-part-dispatch.cjs');
    const pl = dp.plan('plan-cut:after-apply', {});
    const extras = pl.calls.filter(function (c) { return c.id !== 'post-cut-islands'; });
    if (extras.length) {
      const r = dp.invoke('plan-cut:after-apply', 'runAfterApply', [rel, md], { fire: true, parts: extras });
      r.results.forEach(function (x) {
        if (x.error || (x.result && x.result.ok === false)) {
          process.stderr.write('[落刀] 订阅零件 ' + x.id + ' 未绿（不挡产品已落）：'
            + (x.error || JSON.stringify(x.result).slice(0, 120)) + '\n');
        }
      });
    }
  } catch (eDp) {
    process.stderr.write('[落刀] 零件调度处异常（不挡已落产品）：' + String(eDp && eDp.message || eDp).slice(0, 160) + '\n');
  }
  try {
    const ib = require('./lib/tenonrail-post-cut-islands.cjs').runAfterApply(rel, md);
    if (ib.lines && ib.lines.length) say(ib.lines);
    if (!ib.skipped && !ib.ok) {
      process.stderr.write('[落刀] 建岛器未绿，产品已落但岛产物未更新\n');
      process.exit(1);
    }
  } catch (eIb) {
    process.stderr.write('[落刀] 建岛器异常：' + String(eIb && eIb.message || eIb).slice(0, 200) + '\n');
    process.exit(1);
  }
  /* 2026-11-23（D1 批1 实测两次）：刀落完之后，稿与审结里指向「现状」那几行的引文已随这一刀消失，
     line-drift 只会按原文找行 ⇒ 永远「对不上唯一行」，--check 红、物证不刷、锁签不出。
     落刀后按落刀正文把引文重指（有换成块→指新行；整段删除→写「本刀已删该行」）。 */
  try {
    const repin = require('./lib/knife-parts/post-cut-cites.cjs');
    const path2 = require('path');
    const root2 = path2.join(__dirname, '..');
    const planAbs = path2.join(root2, rel.split('/').join(path2.sep));
    const planMd = fs.readFileSync(planAbs, 'utf8');
    const land2 = machine.parseLand(planMd, []);
    const rp = repin.repin(planMd, land2.steps || [], root2, planMd);
    if (rp.changed) {
      fs.writeFileSync(planAbs, rp.text, 'utf8');
      try { require('./lib/tenonrail-machine-ledger.cjs').record(root2, 'renew', rel, { by: 'post-cut-cites' }); } catch (eL2) { /* 记账失败不挡 */ }
      rp.notes.forEach(function (n) { say([n]); });
      say(['[引文] 落刀后重指 ' + rp.notes.length + ' 处（稿面物证同笔刷新）']);
    }
    const revAbs = path2.join(root2, 'docs', 'wip', path2.basename(rel, '.md') + '-review.md');
    if (fs.existsSync(revAbs)) {
      const revMd = fs.readFileSync(revAbs, 'utf8');
      const rr = repin.repin(revMd, land2.steps || [], root2, planMd);
      if (rr.changed) {
        fs.writeFileSync(revAbs, rr.text, 'utf8');
        rr.notes.forEach(function (n) { say([n]); });
      }
    }
  } catch (eRepin) { say(['[引文] 重指跳过：' + String((eRepin && eRepin.message) || eRepin).slice(0, 120)]); }
}

function broken(e) {
  console.error('[plan-cut] '+(e?.message||e));
  if(e?.code==='EADDRINUSE')exitEmitted(EXIT.emit(EXIT.CODES.BLOCKED,'本项目有落刀正在写入'));
  exitEmitted(EXIT.emit(EXIT.CODES.BROKEN,'落刀机内部异常'));
}
if(require.main===module) {
  try { Promise.resolve(main(process.argv.slice(2))).catch(broken); }
  catch(e) { broken(e); }
} else {
  main(process.argv.slice(2));
}
