#!/usr/bin/env node
'use strict';
/**
 * 排障机 → 写稿机的直接交接（2026-11-25 职责归位）
 *
 * 职责边界（总纲／排障机手册 §1／进化机手册 §1）：
 *   · 排障机：查产品根因，"根因定了，下一拍才是写稿机" —— **直连写稿机**。
 *   · 进化机：只管**机器自身**的 bug 或能力边界，不管产品根因。
 *   所以产品根因交接必须留在排障机侧，不许绕进化机中转（那会把两台职责串乱）。
 *
 * 输入：排障机的 root-claim（层／深层根因／现网锚 path:line `原文`）或等价字段。
 * 输出：写稿机**唯一正门** --ask 诉求（需求+产品路径），让写稿机自己跑 analyze→triage→seed；
 *       不绕内部 seed、不落产品、不落刀、不 commit。
 *
 * 机器件缺口（scripts/regression）不在本库范围——那是进化机的活（debug-layer-gap → 直接改处方），
 * 本库只接"产品根因 → 写稿机"。
 */
const crypto = require('node:crypto');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const PRODUCT_RE = /^(content|api|includes|mobile|pay|download|share|legal)\//;

function norm(t) { return String(t || '').replace(/\\/g, '/').replace(/^\.\//, ''); }
function isProduct(t) { return PRODUCT_RE.test(norm(t)); }

/**
 * 从 root-claim 正文解析现网锚（错走法行：path:line `原文`）。
 * 纯函数，读文本不读盘。
 */
function parseClaim(text) {
  const s = String(text || '');
  const layerM = s.match(/^层[：:]\s*(.+)$/m);
  const rootM = s.match(/^深层根因[：:]\s*(.+)$/m);
  const anchors = [];
  const re = /((?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java|css)):(\d+)[ \t]+`([^`]{6,})`/g;
  let m;
  while ((m = re.exec(s))) anchors.push({ path: m[1], line: Number(m[2]), quote: m[3] });
  return {
    layer: layerM ? layerM[1].trim() : '',
    rootCause: rootM ? rootM[1].trim() : '',
    anchors: anchors,
  };
}

/**
 * 纯函数：排障根因 → 写稿机 --ask 交接指令。
 * @param {{target:string, rootCause?:string, symptom?:string, anchors?:Array, claimText?:string}} input
 * @returns {{ok:boolean, route:'draft'|'refuse', target:string, ask:string, cmd:string, why:string}}
 */
function handoff(input) {
  const o = input || {};
  const target = norm(o.target);
  const parsed = o.claimText ? parseClaim(o.claimText) : { rootCause: '', anchors: [] };
  const rootCause = String(o.rootCause || parsed.rootCause || '').slice(0, 240);
  const symptom = String(o.symptom || '').slice(0, 120);
  const anchors = Array.isArray(o.anchors) && o.anchors.length ? o.anchors : parsed.anchors;
  if (!isProduct(target)) {
    return {
      ok: false, route: 'refuse', target: target, ask: '', cmd: '',
      why: '非产品件（' + (target || '空') + '）：机器件缺口归进化机(debug-layer-gap→直接改处方)，不在排障机→写稿机这条链上',
    };
  }
  const anchorTxt = anchors.length
    ? '；现网锚 ' + anchors.map(function (a) { return a.path + ':' + a.line + ' `' + a.quote + '`'; }).join('、')
    : '';
  const ask = '修复 ' + target + '：' + (symptom ? symptom + '。' : '')
    + (rootCause ? '深层根因=' + rootCause : '根因见排障机 root-claim') + anchorTxt;
  return {
    ok: true,
    route: 'draft',
    target: target,
    ask: ask,
    /* 写稿机唯一正门 --ask；双引号内的 " 换单引号，避免命令行注入 */
    cmd: 'node scripts/tenonrail-draft-machine.cjs --ask="' + ask.replace(/"/g, "'").slice(0, 480) + '"',
    why: '排障机手册 §1：根因定了下一拍才是写稿机；直连写稿机正门，不经进化机（进化机只管机器自身升级）',
  };
}

// The diagnostic is read-only until its confirmed evidence is handed to the normal console.
function dispatchDraft(input, taskId, options = {}) {
  const request = handoff(input);
  const reject = why => ({ ok: false, taskId, target: request.target, why });
  if (!request.ok) return reject(request.why);
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}$/.test(taskId || '')) return reject('须给原排障任务号');
  const fs = require('node:fs');
  const paths = require('./tenonrail-paths.cjs');
  const parsed = parseClaim(input.claimText);
  const anchors = input.anchors?.length ? input.anchors : parsed.anchors;
  if (!String(input.rootCause || parsed.rootCause || '').trim()) return reject('缺已确认的根因');
  if (path.posix.normalize(request.target) !== request.target || /[\x00-\x1f]/.test(request.target)) {
    return reject('须用项目内的规范产品路径');
  }
  if (!anchors.some(a => norm(a.path) === request.target && Number.isInteger(a.line) && a.line > 0 && a.quote?.trim())) {
    return reject('缺目标产品件的行锚，保留原任务待取证');
  }
  if (!anchors.every(a => {
    const rel = norm(a.path);
    if (!isProduct(rel) || path.posix.normalize(rel) !== rel || !Number.isInteger(a.line) || a.line < 1
        || typeof a.quote !== 'string' || !a.quote.trim()) return false;
    try {
      const file = (options.resolveProduct || paths.absOf)(rel);
      const line = file && fs.readFileSync(file, 'utf8').split(/\r?\n/)[a.line - 1];
      return !!line?.includes(a.quote.trim());
    } catch (_) { return false; }
  })) return reject('产品行锚已变化或取不到，保留原任务待复核');

  const env = { ...process.env, TENONRAIL_NO_AUTO_CUT: '1' };
  for (const name of ['TENONRAIL_CONSOLE_TOKEN', 'TENONRAIL_CONSOLE_RUNID', 'TENONRAIL_DISPATCH_ACTION',
    'TENONRAIL_DISPATCH_PROOF', 'TENONRAIL_EDIT_REQUEST_TOKEN', 'TENONRAIL_ASK_PLAN', 'TENONRAIL_ASK_CLAIMS']) delete env[name];
  const spawn = options.spawn || require('node:child_process').spawnSync;
  const project=paths.currentProject()?.project;
  const basis=project && require('../tenonrail-intent-map.cjs').revisions({taskId,project}).at(-1);
  if (process.env.TENONRAIL_INTENT_VERSION && basis?.version!==process.env.TENONRAIL_INTENT_VERSION)
    return reject('排障派发原话已被新版本替代，保留原取证');
  if (basis) env.TENONRAIL_INTENT_VERSION=basis.version;
  const fix = String(input.fix || '').trim();
  const ask = request.ask + (fix ? '。修法：' + fix : '');
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts/tenonrail-console.cjs'),
    '写稿', '--exec', '--task-id=' + taskId, ...(basis ? ['--task-request='+basis.effective] : []), '--ask=' + ask], {
    cwd: ROOT, env, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  });
  if (child.error) return reject('写稿受理未确认：' + child.error.message);
  const stdout = String(child.stdout || '');
  const completed = [...stdout.matchAll(/^\[中控台\] 执行结束 exit=(\d+) runId=([^\s]+)$/gm)].at(-1);
  const entry = stdout.split(/\r?\n/).find(line => line.startsWith('[写稿受理] '));
  let receipt;
  try { receipt = entry && JSON.parse(entry.slice('[写稿受理] '.length)); } catch (_) { /* 非有效回执 */ }
  const plan = receipt?.plan || '';
  if (!completed || child.status !== Number(completed[1]) || receipt?.taskId !== taskId || receipt.runId !== completed[2]
      || !/^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(plan)
      || !(options.hasDraft || (rel => fs.existsSync(path.join(ROOT, rel))))(plan)
      || !(child.status === 0 && receipt.delivered === true || child.status === 3 && receipt.delivered === false)) {
    return { ...reject('未取得本任务写稿受理及稿件凭据'), exitCode: child.status,
      detail: String(child.stderr || '').trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 500)
        || stdout.split(/\r?\n/).filter(line => /^\[写稿机\]/.test(line)).slice(-2).join(' ').slice(0, 500),
      ...(completed ? { runId: completed[2] } : {}) };
  }
  return { ok: true, taskId, target: request.target, runId: receipt.runId, plan, delivered: receipt.delivered };
}

function render(res) {
  const r = res || {};
  if (!r.ok) return '[排障→写稿] 拒交接：' + (r.why || '') + '\n';
  return [
    '[排障→写稿] 直连写稿机正门（不经进化机）',
    '  落点：' + r.target + '　根因+现网锚已并入诉求',
    '  诉求：' + r.ask,
    '  命令：' + r.cmd,
    '  边界：只交接不落刀；落刀走 tenonrail-kickoff-cut（人点头）。',
  ].join('\n') + '\n';
}

function selfCheck() {
  const checks = [];
  function t(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const r = handoff({ target: 'content/js/tenonrailX.js', symptom: '封面黑', rootCause: '没包住懒载分片',
    anchors: [{ path: 'content/js/tenonrailX.js', line: 16, quote: 'var access = global.TenonRailAudioAccess;' }] });
  const parsed = parseClaim('层：hear\n深层根因：没包住\n错走法：content/js/tenonrailCutAlign.js:49 `ok = !empty && tid === want`');
  const rej = handoff({ target: 'scripts/lib/tenonrail-root-layer.cjs', text: '机器件' });
  t('产品根因→写稿机 --ask 正门', r.ok === true && r.route === 'draft'
    && /tenonrail-draft-machine\.cjs --ask=/.test(r.cmd) && /没包住/.test(r.ask));
  t('诉求带现网锚（path:line 原文）', /tenonrailX\.js:16/.test(r.ask) && /TenonRailAudioAccess/.test(r.ask));
  const anchorLines = [
    'content/js/tenonrailX.js:16 `var openAt = Date.now();`',
    'content/js/tenonrailX.js:28 `if (ctx && pendingMini) ctx.miniExpandPending = pendingMini;`',
    'content/js/tenonrailX.js:39 `loadHeroExpand(function () {`',
  ];
  const traced = handoff({ target: 'content/js/tenonrailX.js', claimText: anchorLines.join('\n') });
  t('三处现网锚及原文都交给写稿', anchorLines.every(line => traced.ask.includes(line)));
  t('parseClaim 解析层/根因/锚', parsed.layer === 'hear' && parsed.rootCause === '没包住'
    && parsed.anchors.length === 1 && parsed.anchors[0].line === 49);
  const style = 'content/css/player.css:15 `transform: translate3d(0, 100%, 0);`';
  t('样式问题与脚本问题共用行锚交接', handoff({target:'content/css/player.css',claimText:style}).ask.includes(style));
  t('机器件拒交接（归进化机，不绕写稿机）', rej.ok === false && rej.route === 'refuse'
    && /进化机/.test(rej.why) && !/--ask/.test(rej.cmd));
  /* 变异自证：产品件路径换 scripts/，必须 draft 翻 refuse */
  t('变异自证：产品件→scripts/ 则改拒交接',
    r.route === 'draft' && handoff({ target: 'scripts/x.cjs' }).route === 'refuse');
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

// 已经有排障尝试（含失败、取消或回执中断）时，不再由走链机反复发起新一轮取数。
function debugAttempt(row) {
  return row.intentId==='debug' || row.kind==='debug-evidence' || row.intent==='debug' && row.kind==='skill-started';
}
function qualifyInvestigation(input, known, dispatch, previous, qualify) {
  const {project,taskId,original,claimText,target}=input;
  const no=why=>({ok:false,why});
  const own=known.filter(row=>row.taskId===taskId && row.project===project);
  if (!project || !taskId || !original || !claimText || !target || own.some(r=>r.kind==='skill-cancelled'))
    return no('缺同一原任务的排障输入，或原任务已取消');
  let first;
  if (!previous && !own.some(debugAttempt)) {
    if (!dispatch || own.some(r=>r.kind==='draft-accepted')) return no('原稿缺可复核的排障来源');
    first=dispatch('排障',['--text='+original,'--task-request='+original]);
    if (!first?.confirmed || !first.runId || ![0,3].includes(first.code)) return no('首次取证未取得有效终态，保留原任务待核');
  }
  const check=qualify || require('../tenonrail-daily-debug.cjs').investigationFor;
  const receipt=check(input);
  if (!receipt?.ok) return no(receipt?.why || '排障证据未满足写稿资格');
  const {sourceRunId,digest}=receipt;
  if (!sourceRunId || !/^[a-f0-9]{64}$/.test(digest || '') || first && sourceRunId!==first.runId ||
      previous && (sourceRunId!==previous.sourceRunId || digest!==previous.digest))
    return no('排障派发号或取证摘要与原稿不一致');
  return {ok:true,binding:{sourceRunId,digest}};
}


// 直接交稿可能没有给走链机传 claim 文件。只认一次正式交接、同原稿同终态，
// 并用原报告及原文摘要复算。撤稿重写的关系另由 pendingSwap 逐项核实。
function readDebugBinding(rows,draft,input,previous,live) {
  const sha=text=>crypto.createHash('sha256').update(text).digest('hex');
  const own=rows.filter(r=>r.project===input.project && r.taskId===input.taskId);
  const links=own.filter(r=>r.kind==='debug-handoff' && r.runId===draft.runId && r.plan===draft.plan);
  const link=links[0], row=own.findLast(r=>r.kind==='debug-evidence');
  if (links.length!==1 || !link.handoffRunId || !link.sourceRunId || !link.target ||
      !live?.ok || !row?.report || row.sourceRunId!==link.sourceRunId ||
      link.reportDigest!==sha(JSON.stringify(row.report)) || !/^[a-f0-9]{64}$/.test(link.claimDigest || '') ||
      link.digest!==sha(JSON.stringify([link.reportDigest,link.target,link.claimDigest])) ||
      input.target && input.target!==link.target ||
      previous && (previous.sourceRunId!==link.sourceRunId || previous.digest!==link.digest)) return null;
  if (input.claimText) {
    if (live.sourceRunId!==link.sourceRunId || live.digest!==link.digest || sha(input.claimText)!==link.claimDigest) return null;
  } else if (live.row?.sourceRunId!==link.sourceRunId || !live.row.report ||
      sha(JSON.stringify(live.row.report))!==link.reportDigest) return null;
  const transfer=own.filter(r=>r.kind==='debug-transfer' && r.handoffRunId===link.handoffRunId);
  const run=own.filter(r=>r.intentId==='debug' && r.runId===link.handoffRunId);
  if (transfer.length!==1 || run.length!==2 || run[0].kind!=='dry' || run[1].kind!=='completed' || run[1].exitCode!==0 ||
      !(own.indexOf(row)<own.indexOf(run[0]) && own.indexOf(run[0])<own.indexOf(transfer[0])
        && own.indexOf(transfer[0])<own.indexOf(draft) && own.indexOf(draft)<own.indexOf(link) && own.indexOf(link)<own.indexOf(run[1]))) return null;
  return {sourceRunId:link.sourceRunId,digest:link.digest,handoffRunId:link.handoffRunId,target:link.target};
}
function verifyDebugDraft(st,rows,accepted,targets,review) {
  const {project,taskId}=accepted;
  if (/^product-[a-f0-9]{64}$/.test(taskId)) return;
  const known=rows.filter(r=>r.project===project && r.taskId===taskId);
  if (!st.debugBinding && !known.some(debugAttempt)
      && !known.some(r=>r.kind==='debug-handoff')) return;
  // 产品已按原稿入库、仅余后半段复验时，产品 HEAD 已经前移。原刀实物由恢复入口核。
  if (!targets && require('./tenonrail-knife-route.cjs').pendingSplitCommit(accepted.plan)) return;
  if (targets && !st.debugBinding?.sourceRunId) throw Error('签发缺原走链保存的排障依据');
  const body=st.finishInput?.body, saved=body?.rewrite;
  if (body && require('./tenonrail-cut-scope.cjs').sealInput(project,taskId,body).sha256!==st.finishInput.sha256) throw Error('原取证输入被替换');
  const draft=saved ? known.find(r=>r.kind==='draft-accepted' && r.runId===saved.accepted && r.plan===saved.plan) : accepted;
  const original=require('../tenonrail-intent-map.cjs').revisions({taskId,project}).at(-1)?.effective;
  const input={project,taskId,original,target:body?.target,claimText:body?.claimText};
  const daily=require('../tenonrail-daily-debug.cjs');
  // 续批时已换入件的原行不会再出现，改前引文由原封存摘要约束，仍须重读当次取证和交接。
  const live=targets && review ? daily.reviewInvestigation(input,review)
    : targets || !input.claimText ? daily.liveInvestigation(input) : daily.investigationFor(input);
  if(targets && input.claimText && live?.ok) {
    const row=live.row;
    live.sourceRunId=row.sourceRunId;
    const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
    live.digest=hash(JSON.stringify([hash(JSON.stringify(row.report)),input.target,hash(input.claimText)]));
  }
  const binding=draft && readDebugBinding(known,draft,input,st.debugBinding,live);
  if (!binding || body?.request && body.request!==original) throw Error(live?.why || '原排障交接、受理稿、最新取证及产品提交不一致');
  if (targets) {
    if (!targets.includes(binding.target) || !st.debugBinding.digest ||
        (st.debugBinding.handoffRunId && st.debugBinding.handoffRunId!==binding.handoffRunId))
      throw Error('原排障交接号或施工主目标不符');
    return binding;
  }
  st.debugBinding=binding;
}

module.exports = { verifyDebugDraft, readDebugBinding, qualifyInvestigation, dispatchDraft, handoff: handoff, parseClaim: parseClaim, render: render, selfCheck: selfCheck, isProduct: isProduct };

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[排障→写稿] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  const tgt = (argv.filter(function (a) { return a.indexOf('--target=') === 0; })[0] || '').slice(9);
  const sym = (argv.filter(function (a) { return a.indexOf('--symptom=') === 0; })[0] || '').slice(10);
  const cause = (argv.filter(function (a) { return a.indexOf('--root-cause=') === 0; })[0] || '').slice(13);
  process.stdout.write(render(handoff({ target: tgt, symptom: sym, rootCause: cause })));
}
