#!/usr/bin/env node
'use strict';
if (require.main === module && require('./lib/tenonrail-first-thought-guide.cjs').directEntry('cut')) process.exit(0);

/**
 * ─────────────────────────────────────────────────────────────
 * 落刀机 · 为什么存在（2026-12-05 主人令，改动本文件前先读）
 * ─────────────────────────────────────────────────────────────
 * 存在意义：把稿里**定好的修改严丝合缝地落实到产品代码**，防手改漂移。
 *   刀＝施工执行：原文围栏逐字对准现网、按落刀正文精确替换、
 *   写完自证真产物（语法/锚/套件）、仅点名本轮产品件入库。
 *   论证归写稿机；本机只管"按定好的方式落地，不多改一行"。
 *
 * ★ 禁止再犯（主人 2026-12-05 定性）：
 *   不许用符号/排版格式卡施工——块 N／原文／换成围栏的写法是内部实现，
 *   不是给人凑的格式。本地面要认人话产出的确定语义，推不出才报缺。
 *   真正该硬卡的只有：旧句锚精确（不多不少）、目标字面非占位、
 *   写完回读对得上、产品面单一写者。这些是"精确落刀"，一条不松。
 * ─────────────────────────────────────────────────────────────
 *
 * 落刀一条链：主人授权开工，监督方在既有授权范围内用 `--supervisor` 接续。
 *
 *   node scripts/tenonrail-kickoff-cut.cjs <稿>
 *   node scripts/tenonrail-kickoff-cut.cjs --supervisor <稿>
 *   node scripts/tenonrail-kickoff-cut.cjs --self-check
 */



const lib = require('./lib/tenonrail-kickoff-cut.cjs');

// 本机交付 JSON 不入库。探针维修子单在写稿交付和产品落刀两个时间点分别留存核过的摘要。
// 只读已签发的原回执，不得在事后由最终稿倒推前一相的凭据。
function probePhase(plan,phase) {
  const grant=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}');
  if (!/^product-[a-f0-9]{64}$/.test(grant.taskId || '')) return false;
  const bus=require('./lib/tenonrail-console-bus.cjs'), book=bus.inspect();
  const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
  const ticket=book.rows.find(r=>r.kind==='release-product-assigned' && r.project===project && r.childTaskId===grant.taskId);
  if (!ticket?.probeRepair && !ticket?.timingRepair) return false;
  if (book.readError || book.damagedLines.length || bus.repairOrder(book.rows,project,ticket.taskId)?.anchor!==ticket.anchor)
    throw Error('探针子单所属的原发版单已变化');
  const rec=require('./lib/tenonrail-deliver-receipt.cjs');
  const {ok,plan:owner,deliverable,exitCode,head,draftSha,landBodySha,at}=rec.read(plan) || {};
  const root=require('path').resolve(__dirname,'..');
  const pinned=require('child_process').execFileSync('git',['--no-replace-objects','show','HEAD:'+plan],
    {cwd:root,windowsHide:true,encoding:'utf8'}).replace(/\r\n/g,'\n');
  if (!ok || !deliverable || exitCode!==0 || owner!==plan || !rec.verify(plan).ok
      || rec.shaOfText(pinned)!==draftSha || require('crypto').createHash('sha256').update(rec.landBodyOf(pinned)).digest('hex')!==landBodySha)
    throw Error('探针子单缺'+phase+'时的真实交付凭据或入库稿不一致');
  const proof={ok,plan,deliverable,exitCode,head,draftSha,landBodySha,at};
  const match=r=>r.kind==='product-phase-receipt' && r.project===project && r.taskId===grant.taskId && r.phase===phase;
  const previous=book.rows.filter(match);
  if (previous.length) {
    if (previous.length!==1 || JSON.stringify(previous[0].proof)!==JSON.stringify(proof)) throw Error('两次读取同相交付凭据不一致');
  } else {
    bus.record({kind:'product-phase-receipt',actor:'tenonrail-kickoff-cut',project,taskId:grant.taskId,
      anchor:ticket.anchor,runId:process.env.TENONRAIL_CONSOLE_RUNID,phase,proof});
  }
  return true;
}

function main(argv) {
  if (argv.indexOf('--self-check') >= 0) {
    const r = lib.selfCheck();
    r.lines.forEach(function (ln) { process.stdout.write(ln + '\n'); });
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--help') >= 0 || argv.indexOf('-h') >= 0) {
    process.stdout.write([
      '用法：node scripts/tenonrail-kickoff-cut.cjs <稿>',
      '      node scripts/tenonrail-kickoff-cut.cjs --resume [--plan=<稿>] [--hours=N] [--run|--follow] [--max=N] [--supervisor]',
      '      node scripts/tenonrail-kickoff-cut.cjs --self-check',
      '',
      '顺序：deliver → review-sync → ready → 相位 → apply → cut-guard → 入库 → knife-test（默认跑本轮套件，设备验收按稿面要求）',
      '监督方在已授权的稿及施工范围内用 --supervisor 接续，仍须经过 ready。开工走中控落刀。',
    ].join('\n') + '\n');
    process.exit(0);
  }
  const inspecting = argv.includes('--resume') && !argv.some(a=>a==='--follow' || a==='--run');
  if (argv.length && !inspecting) {
    const action=require('./lib/tenonrail-console-gate.cjs').enterAction(require('path').resolve(__dirname,'..'),'tenonrail-kickoff-cut',argv);
    if (!action.ok) {console.error('开工须由中控“落刀”点名本稿：'+action.why); process.exit(7);}
  }
  if (argv.indexOf('--resume') >= 0) {
    const resume = require('./lib/tenonrail-machine-resume.cjs');
    const planArg = (argv.filter(function (a) { return a.indexOf('--plan=') === 0; })[0] || '').slice(7);
    const positional = argv.filter(function (a) { return a.charAt(0) !== '-'; })[0];
    const code = resume.handleResume('开工', resume.resolveKickoffResume, {
      argv: argv,
      plan: planArg || positional || '',
    });
    process.exit(code);
  }
  const rel = argv.filter(function (a) { return a.charAt(0) !== '-'; })[0];
  if (!rel) {
    process.stderr.write('用法：node scripts/tenonrail-kickoff-cut.cjs <稿>\n');
    process.exit(2);
  }
  /* 2026-11-24（主人令：落刀机也只要一条路）：
     开刀前先过**落刀路线机**（scripts/lib/tenonrail-knife-route.cjs，规则单源）：
       - 稿没交付绿 ⇒ 拒（exit 7）并指路回写稿机；
       - 已经真开过刀（账上有 apply）⇒ 拒（exit 7）并给「测/派生/结案」的那条路。
     这样"落刀时停下来想"就不再必要：能不能开，机器说。 */
  if (argv.indexOf('--skip-ready') < 0) {
    const kr = require('./lib/tenonrail-knife-route.cjs');
    const mv = kr.checkMove(rel, 'open');
    if (!mv.ok) {
      process.stderr.write('[落刀机] 拒绝：稿 ' + rel + ' 刀状态 ' + mv.state
        + '，不允许「open」（允许：' + (mv.allowed.join(' / ') || '无') + '）\n');
      if (mv.why) process.stderr.write('[落刀机] 开刀依据 '+mv.why+'\n');
      if (mv.state!=='intent-incomplete') kr.roadFor(rel).forEach(function (l) { process.stderr.write('  ' + l + '\n'); });
      process.exit(7);
    }
  }
  const probeChild=probePhase(rel,'deliver');
  const startedAt = Date.now();
  let r;
  try {
    const supervisor = argv.indexOf('--supervisor') >= 0;
    if (supervisor) process.env.TENONRAIL_SUPERVISOR_KICKOFF = '1';
    r = lib.runKickoffCut(rel, {
      skipReady: argv.indexOf('--skip-ready') >= 0,
      supervisor: supervisor,
      /* 2026-12-07：审结落盘。env 过不了中控启动器（Environment.Clear + 白名单），改走参数。 */
      reviewFrom: (argv.filter(function (a) { return a.indexOf('--review-from=') === 0; })[0] || '').slice(14),
    });
  } catch (eKick) {
    /* 开工链自己崩了：也要上报（未知异常 → tool-anomaly），否则进化机看不到。
       这就是「能临时修补就修补，补不了就停，让进化机修落刀机」的停点。 */
    r = {
      ok: false, code: 1,
      why: '开工链抛异常：' + ((eKick && eKick.message) || eKick),
      steps: [], crash: String((eKick && eKick.message) || eKick),
    };
  }

  /* 收工上报（2026-11-20）：落刀的每个收工点都写一份过程账。
     「稿有问题/未知异常/缺环」这些事，以前只活在现场人的脑子里，进化机看不见。
     不写报告＝没盘点。上报失败不挡落刀。 */
  try {
    const wr = require('./lib/tenonrail-work-report.cjs');
    const commit = /^sha ([a-f0-9]{7,64})$/i.exec(r.commitSha || '')?.[1];
    const rep = wr.fromKickoff({ ok: r.ok, steps: r.steps, plan: rel, out: r.out, crash: r.crash,
      verified: r.knifeTestVerified, commitSha: commit });
    const completedAt = Date.now();
    if (r.ok && r.knifeTestVerified && commit && rep.recovery && completedAt >= startedAt) {
      rep.recovery.cost = {
        from: new Date(startedAt).toISOString(),
        to: new Date(completedAt).toISOString(),
        activeMin: (completedAt - startedAt) / 60000,
      };
    }
    wr.end(rep, {});
    /* 2026-11-26 主人令：落刀机卡点自己喊进化机（与 knife-line／写稿机同形）。
       失败时补 needsEvolution+runId 走 closeStopRepair——它真 spawn 进化机 intake（printStopFooter 只打印是假喊）。 */
    if (!r.ok) {
      const arch = require('./lib/tenonrail-arch-stop-repair.cjs');
      rep.needsEvolution = true;
      rep.runId = rep.runId || ('kickoff-stop-' + String(rel || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 24));
      arch.closeStopRepair(require('path').resolve(__dirname, '..'), rep, {});
    }
  } catch (eRep) { /* 账写不下/喊失败不影响落刀 */ }
  (r.steps || []).forEach(function (st) {
    process.stdout.write('[开工] ' + st.id + ' ' + (st.ok ? 'OK' : 'FAIL') + (st.note ? ' — ' + st.note : '') + '\n');
  });
  if (r.out) process.stdout.write(String(r.out));
  if (!r.ok) {
    process.stderr.write('[开工] 停：' + (r.why || '未知') + '\n');
    process.exit(r.code || 1);
  }
  if (probeChild) probePhase(rel,'cut');
  process.stdout.write('[开工] 落刀链走完\n');
  // 父单仍需对照原稿结案，只有非维修轮才可归档其他任务的稿件。
  if (probeChild) return;
  /* 2026-12-07 主人问「落刀后为什么不能收一次」：能收，但要收对东西。
     只跑归档臂 safeOnly 档（delivered/void/junk）；claims/record/review 是 --claims= 的拍板输入
     兼稿的同声侧车，在途轮次还要用，必须等本轮结束。也不跑入库机/清扫机，免得把半成品卷进提交。
     先判空：apply 内部 commitDeletions() 第一句是 git reset -q，会解掉别人暂存的东西。 */
  try {
    const arch = require('./tenonrail-drafts-archiver.cjs');
    const pending = arch.classify({ safeOnly: true });
    if (pending.length) {
      const a = arch.apply({ yes: true, safeOnly: true });
      const moved = Object.keys(a.moved || {}).map(function (k) { return k + '=' + a.moved[k]; }).join(' ');
      process.stdout.write('[开工] 落刀后收台：' + (moved || '无归档')
        + (a.junk ? ' 残渣删 ' + a.junk : '') + '\n');
    }
  } catch (eDesk) { /* 收台失败不影响落刀 */ }
  process.exit(0);
}

main(process.argv.slice(2));
