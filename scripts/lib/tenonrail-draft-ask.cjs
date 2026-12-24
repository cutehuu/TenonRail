'use strict';
/** 写稿机单入口。按受理原话衔接分析、建稿、填槽和交付。
 * @partWhen 主入口以需求启动写稿或改稿时
 * @partCaller scripts/tenonrail-draft-machine.cjs#run
 * @partIR 受理原话和分析步骤 → 稿路径、各阶段结果与交付回执
 * @partRead findDraftByTarget 查找已有目标稿
 * @partWrite run 按受理范围建稿或改稿，确认同一份步骤再交付
 *
 * 写稿机单入口（2026-11-25 主人令）
 *
 * 口径：**写稿机只收需求**。`--ask="<需求>"` 是唯一对外用法；
 * 分诊、建稿/改稿、补台账、自检、交付由机器在内部串起来，agent 不需要学习子命令。
 *
 * 边界（不许越）：
 *   能自动：分诊/建骨架/台账墙/引文/自检/交付凭据
 *   不能自动：落刀正文的语义决策——机器把它整理成「缺口 N 条」的原话交回，
 *             而不是让调用方去学「块 N／原文／换成」的语法。
 *
 * 用法（2026-11-27 起：零学习成本，只有一种写法）：
 *   node scripts/tenonrail-draft-machine.cjs --ask="<自然语言：根因+修法+产品路径+套件+行业最优解取舍>"
 *     —— ask 里带「根因/真机/崩溃日志/实锤」信号且提到产品路径时，机器自己识别成"外部根因直通道"，
 *        自动转成带锚拍板 + 落刀正文骨架；调用方不用学 --claims/--fill/文件格式/环境变量。
 *   TENONRAIL_ASK_PLAN=<已有稿路径> --ask="…"   # 修稿/补稿：在既有稿上继续
 *   （兼容）TENONRAIL_ASK_CLAIMS=<拍板清单路径> / TENONRAIL_ROOTCAUSE_FILE=<根因文件> —— 仅兜底，非常规入口
 *
 * 2026-11-25（主人令：机器只收需求，事实由人给）：单入口原来没有把拍板清单这条路接出来，
 * 于是 --ask 永远「拍板空 → 不编语义槽」。环境变量是**事实入口**（不是子命令教法）：
 * 调用方只多给一行「拍板清单在哪」，不学 --fill/--claims 的语法。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const MACHINE = path.join(ROOT, 'scripts', 'tenonrail-draft-machine.cjs');
const VER = new Date().toISOString().slice(0, 10);

function sh(args, opts) {
  const r = cp.spawnSync(process.execPath, [MACHINE].concat(args), Object.assign({
    cwd: ROOT, encoding: 'utf8', timeout: 900000, maxBuffer: 16 * 1024 * 1024,
  }, opts || {}));
  return { status: r.status == null ? 1 : r.status, out: String(r.stdout || ''), err: String(r.stderr || ''), raw: r };
}
function slug(s) {
  return String(s || '').replace(/[^\u4e00-\u9fffA-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'ask';
}
/** 事故4根修（2026-11-27 主人裁决：永不沿用旧稿）：每次 --ask 都起一份唯一戳新稿。
 *  稿名＝slug + UTC时间戳(14位) + 短哈希，旧稿留体成死档；要续稿必须显式 --plan（那是"修稿"口令）。
 *  时间戳+随机盐双保险：同一毫秒同一诉求也不会撞名。at/salt 仅供 selfCheck 定点测。 */
/** 同一轮判据：文件名以「slug-」开头且尾部是 14 位时间戳 + 6 位短哈希。纯函数，便于自检。 */
function sameRoundName(fileName, askSlug) {
  const n = String(fileName || '');
  if (!new RegExp('^' + String(askSlug || '').replace(/[.*+?^${}()|[\]\\]/g, '\\function uniquePlanRel(ask, at, salt) {') + '-').test(n)) return false;
  return /-\d{14}-[0-9a-f]{6}\.md$/i.test(n);
}

/** 2026-12-07 主人令：同一轮产生新稿前必须先撤旧稿，不许放着不管。
    把同 slug 的旧稿移入与清台机同一个归档夹（复制后删，可回溯），返回撤掉的件数。 */
function revokeSameRound(root, askSlug) {
  const dir = path.join(root, 'docs', 'wip', '_drafts');
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return { revoked: [] }; }
  const keep = require('./tenonrail-draft-check.cjs');
  const dstDir = path.join(path.dirname(root), 'tenonrail-clean-archive', new Date().toISOString().slice(0, 10));
  const revoked = [];
  names.filter(function (n) { return sameRoundName(n, askSlug); }).forEach(function (n) {
    const abs = path.join(dir, n);
    let t = '';
    try { t = fs.readFileSync(abs, 'utf8'); } catch (e) { return; }
    /* 已开刀的稿不走这条：刀已落的稿有自己的去处（交付/归档），不能在开新稿时被顺手撤掉。 */
    /* 2026-12-07 治本：豁免「刀已落」的稿不再看稿面文字，只认事件账 landed。
       稿面「状态：已开刀」只是准允开刀的准入标记，不等于落刀（tenonrail-plan-cut --apply 才是唯一落刀路径）。 */
    let landed = false;
    /* 2026-12-07：改用只读 stateFromLedger —— readState 会写 infer-first 事件与侧车，
       在撤稿路径上给即将撤掉的稿留孤儿账。 */
    try { landed = String(require('./tenonrail-draft-route.cjs').stateFromLedger('docs/wip/_drafts/' + n, root) || '') === 'landed'; }
    catch (e) { landed = false; }
    if (landed) return;
    try {
      fs.mkdirSync(dstDir, { recursive: true });
      fs.copyFileSync(abs, path.join(dstDir, n));
      try { fs.chmodSync(path.join(dstDir, n), 0o666); } catch (e2) { /* ignore */ }
      fs.unlinkSync(abs);
      revoked.push(n);
    } catch (e3) { /* 撤不动就留着，不挡开新稿 */ }
  });
  return { revoked: revoked, dst: dstDir };
}

function uniquePlanRel(ask, at, salt) {
  const stamp = new Date(at == null ? Date.now() : at).toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const raw = String(ask || '') + '\n' + stamp + '\n'
    + (salt == null ? process.pid + ':' + Math.random() : salt);
  const h = require('crypto').createHash('sha1').update(raw).digest('hex').slice(0, 6);
  return path.join('docs', 'wip', '_drafts', slug(ask) + '-' + stamp + '-' + h + '.md');
}
function parseJson(out) {
  const i = String(out || '').indexOf('{');
  if (i < 0) return null;
  try { return JSON.parse(String(out).slice(i)); } catch (e) { return null; }
}

/* 2026-11-26 闭环缺口②：需求里的修法本来就是拍板事实，机器只当 title 用、要人再写一遍清单。
   提炼器把需求文本里的编号修法（① ② / 1. / 一、）抽成编号拍板行，自动喂给 fill。
   边界：只做结构化（分句、带过产品路径锚），不编落刀 diff 的目标字面——那仍是人的拍板。
   @returns {{lines:string[], count:number}} */
function extractClaimsFromAsk(askText) {
  const src = String(askText || '');
  const out = [];
  const seen = {};
  function add(s, minLen) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (s.length < (minLen || 6) || seen[s]) return;
    seen[s] = 1;
    out.push(s);
  }
  /* ① ② ③ 形态：中文圈号后到下一个圈号或串尾 */
  const circled = src.match(/[①②③④⑤⑥⑦⑧⑨⑩][^①②③④⑤⑥⑦⑧⑨⑩]+/g) || [];
  circled.forEach(function (seg) {
    add(seg.replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, ''), 3); /* 编号修法短句也算拍板 */
  });
  /* "修四个产品件（...）" 这类总述不要当拍板；1. / 一、 形态按行取 */
  String(src).split(/\r?\n/).forEach(function (line) {
    const m = /^\s*(?:(\d+)[.、]\s*|[（(]?([一二三四五六七八九十]+)[、)）]\s*)(.+)$/.exec(line);
    if (m) add(m[3]);
  });
  /* 没有圈号也没有编号：整段当一条（短需求），让 fill 至少有拍板可用 */
  if (!out.length && src.length >= 8 && src.length <= 600) add(src);
  return { lines: out, count: out.length };
}

/** 把分析器 orchestration 的草稿写成拍板清单（机器全程统筹的产物，不再要人手写格式）。
 *  优先用 orchestration（分析器读现网产出）；没有时退回需求文本分句（兼容旧调用）。 */
function autoClaimsFile(askText, orchestration) {
  const orch = orchestration || {};
  const lines = (orch.claims && orch.claims.length)
    ? orch.claims
    : extractClaimsFromAsk(askText).lines.map(function (l, i) { return (i + 1) + '. ' + l; });
  if (!lines.length) return '';
  const land = orch.landDraft && orch.landDraft.length
    ? '\n## 落刀正文 <!-- 机器产草稿：换成目标字面待人确认 -->\n\n' + orch.landDraft.join('\n\n') + '\n'
    : '';
  const rel = 'docs/wip/_claims-auto-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + process.pid + '.md';
  const body = '# 机器（分析器总统筹）从需求+现网产出的拍板草稿，待人确认\n\n'
    + lines.join('\n') + '\n' + land;
  try { fs.writeFileSync(path.join(ROOT, rel), body, 'utf8'); } catch (e) { return ''; }
  return rel;
}

/**
 * 找在盘稿——只服务「撤稿」意图的定位（2026-11-27 事故4后）。
 * 旧实现用它做"发同一个 --ask 自动接着补"，那会认稿名不认内容，把状态坏掉的旧稿反复捡回来
 * （事故4：同一产品件起过稿→后续新诉求都撞它）。现已废除续稿语义：
 * 每次 --ask 都起唯一戳新稿（uniquePlanRel），续稿/修稿走显式 --plan=<稿>，不经本函数。
 * 本函数只用于"撤稿：找到目标稿"——所以才过滤掉已交付成品（那是成品，不是待撤的在途稿）。
 */
function findDraftByTarget(askText, opts) {
  const o = opts || {};
  const m = String(askText || '').match(/(?:content|api|includes|mobile|pay|download|share|legal)\/[\w./-]+/);
  if (!m) return '';
  const dir = path.join(o.root || ROOT, 'docs', 'wip', '_drafts');
  const {parseProductList} = require('./tenonrail-plan-cut-guard.cjs');
  try {
    const hits = fs.readdirSync(dir).filter(name => {
      if (!name.endsWith('.md')) return false;
      const md = fs.readFileSync(path.join(dir,name), 'utf8');
      return (o.includeDelivered || !/交付[：:]\s*绿/.test(md.slice(0,1200))) && parseProductList(md).includes(m[0]);
    });
    return hits.length === 1 ? 'docs/wip/_drafts/' + hits[0] : '';
  } catch { return ''; }
}

/* 指路单写者（2026-11-25 主人令）：分诊判出「不用写稿」的活（闸面/机器件/文档口径件），
   写稿机不建稿，把单写者放行面拎到调用方面前——给归属判定、入口命令、该跑的自证。
   判定复用 triage 的 action:direct/doc（那两路本来就叫"不起稿"），不另造一套口径。 */
function directRoute(tr, ask) {
  const eg = require('./tenonrail-edit-guard.cjs');
  const target = String(process.env.TENONRAIL_ASK_TARGET || tr.target || '').trim();
  const own = target ? eg.whoOwns(target) : null;
  console.log('');
  console.log('[写稿机] 这活不用写稿——指路单写者');
  console.log('  判定：' + (tr.face || '口径件') + '；' + (tr.why || []).slice(0, 3).join('；'));
  console.log('  ' + (tr.hint || '不起稿，直接改 + 自证 + 提交。'));
  if (own) {
    console.log('  归属：' + target + ' → ' + own.owner + (own.ok ? '（放行面可直改）' : '（产品件，不许直改）'));
    console.log('  路由：' + own.route);
  } else {
    console.log('  归属：未点名具体路径。说清要改哪个文件，我再报它的归属与路由。');
  }
  console.log('  单写者：node scripts/tenonrail-single-writer.cjs --check（改完跑，两道闸都要过）');
  console.log('  提交：改机器/口径件走单写者放行面，改完必须刷机器账，不刷会被 pre-commit 拦。');
  return { ok: true, direct: true, stages: [{ name: 'triage', status: tr.action }], action: tr.action, owner: own && own.owner };
}

/** 事故2根修（2026-11-27）：交付绿只认「稿真齐」，不认「命令跑完」。
 *  dOne.ok 只是写完门跑完了（空槽稿也可能 true），deliverable 才是真齐凭据。
 *  单点定义：run 的阶段 status 与最终 delivered 都走这里，别两处各判一次。 */
// Only the literal marker itself may be pending. Never erase a second
// blocker, failed registration or a missing source anchor.
// The general analyzer plans by file. A confirmed root cause may include
// several distinct changes in one file. Carry those exact blocks end to end.
function rootSteps(rc,steps,verified=false) {
  if (!rc?.ok && !verified) return steps;
  const blocks=require('./tenonrail-draft-route.cjs').draftLiteralBlocks(rc.body);
  if (!blocks.length && !verified) return steps;
  const normalize=require('./tenonrail-step-ir.cjs').normalize;
  const actions=blocks.map(({file,before,after,number},i)=>{
    if (!file || !before?.trim() || !rc.files.includes(file) || number!==i+1 || typeof after!=='string')
      throw Error('根因拍板和施工原文不一致，保留原任务');
    const waiting=/^（拍板 \d+ 目标字面待人确认：/.test(after) || after==='【待填】';
    return normalize({op:'replace',file,oldText:before,newText:waiting?'':after});
  });
  for(const s of steps) if(s.op==='write-new' && rc.files.includes(s.file)) actions.push(s);
  if (rc.files.some(f=>!actions.some(s=>s.file===f))) throw Error('根因清单中的产品件缺少施工块');
  // 转换块只证明顺序和替换字面，不替代分析步骤中的取锚、保护项和选择依据。
  if (!verified) return actions;
  if (!preservesSteps(steps,actions)) throw Error('排障修法与整组回放不一致，保留原取证，不起稿');
  return steps;
}

// 已核实的交接先按填槽器的同一规则解析拍板行。避免空命中在写稿途中注册占位负锁。
function resolveClaimSteps(src,steps,root,heart=require('./tenonrail-draft-fill-heart.cjs'),live=require('./tenonrail-negative-lock-live.cjs')) {
  const cited=steps.filter(step=>step.op==='replace' && step.oldText && !/[\r\n]/.test(step.oldText));
  if (!cited.length) return;
  const evidence=heart.evidenceOf(src,root,cited);
  // 交接和焊套件共用同一取证位置，不能用机器仓旧产品的同名行重填产品针。
  const rows=evidence.rows;
  const hits=evidence.hits.map(hit=>{
    if (!hit.line) return hit;
    const text=live.liveSnippetAt(root,hit.file,hit.line);
    if (!text) throw Error('产品行已不存在，不能用缓存原文代替：'+hit.file+':'+hit.line);
    return {...hit,text};
  });
  for (const step of cited) {
    const prefix='锚 '+String.fromCharCode(96)+step.file+':';
    if (!rows.some(r=>r.text.includes(prefix))) continue;
    const matches=hits.filter(h=>h.n && h.file===step.file && h.text?.includes(step.oldText.trim()));
    if (matches.length!==1) throw Error('拍板锚未唯一命中原文，未登记套件：'+step.file+' '+step.oldText.slice(0,100));
    const line=matches[0].text.trim();
    // 整行已命中时保留步骤绑定的缩进与尾空白，只为短选择器补全现场行。
    if (String(step.needle || '').trim()!==line) step.needle=line;
  }
}

function needsSource(steps,gaps=[]) {
  return gaps.some(g=>g.kind==='missing-source' || g.kind==='ambiguous-source') ||
    (Array.isArray(steps) && steps.some(s=>s.op==='replace' && !String(s.oldText || '').trim()));
}

function onlyLiteralPending(reasons) {
  return Array.isArray(reasons) && reasons.length>0 && reasons.every(item=>{
    const text=typeof item==='string' ? item : item?.why || item?.slot;
    return /^(?:写未完[：:]\s*)?(?:小改落刀正文认不出[：:]\s*)?换成栏还是哨兵（待补真字面），不许落刀[：:]\s*【待填】$/.test(text || '');
  });
}

// 写完门报告的是原因，补字还须由稿面和落刀机独立核对块号、原文及每个换成栏。
function pendingLiteralSource(source) {
  const blocks = require('./tenonrail-draft-route.cjs').draftLiteralBlocks(source);
  const pending = blocks.filter(b => b.pending.length);
  if (!pending.length || !blocks.every(b => b.file && b.before?.trim())
      || !pending.every(b => b.pending.length===1 && b.after.trim()==='【待填】')) return false;
  const land = require('./tenonrail-knife-machine.cjs').parseLand(source, []);
  return onlyLiteralPending(land.problems) && land.problems.length===pending.length;
}

function deliverStatusOf(dOne) {
  return !!(dOne && dOne.ok && dOne.deliverable) ? 0 : 1;
}

// 把复盘记录里的历史动作与当前操作分开。保留原话供取证和原任务重写。
function draftOperation(ask) {
  const action=require('./tenonrail-draft-triage.cjs').confirmedRepairAction(ask);
  const operation=action || ask;
  return {operation,confirmed:!!action};
}

// 机器件只把已核实的输入交回原任务，不能沿用产品的起稿、撤稿和填槽路径。
function machineIntake(ask,target) {
  const file=target.file;
  const redirected=process.env.TENONRAIL_ASK_TARGET && process.env.TENONRAIL_ASK_TARGET!==file;
  let analysis;
  if(file && !redirected)analysis=require('./tenonrail-draft-analyze.cjs').analyze({ask});
  const decision=analysis?.changeDecision?.decision;
  const selected=decision?.producer==='machine' && decision.writes.length===1 && decision.writes[0].file===file &&
    analysis.changeDecision.state==='current' && analysis.changeAnalysis.dispatch.runId===process.env.TENONRAIL_CONSOLE_RUNID;
  const gap=target.problem || (redirected?'target-mismatch':analysis?.changeDecision?.code ||
    analysis?.changeAnalysis?.code || 'unsupported-request');
  const receipt={file,delivered:false,body:null,write:false,...(selected?
    {decisionVersion:decision.decisionVersion,decisionDigest:decision.decisionDigest,operation:decision.chosen,
      pending:'由中控按本轮决定生成并预演'}:{pending:gap})};
  console.log('[机器目标研判] '+JSON.stringify(receipt));
  return {ok:!!selected,direct:true,delivered:false,machineIntake:receipt,stages:[{name:'analyze',status:selected?0:3}]};
}

// 只给未产生步骤的局部需求出具拒绝记录。决定缺证、检查环境故障沿用原有处置。
const declined = new Map([
  ['not-instruction','引用或保护要求，未起稿'],
  ['incomplete-request','改动范围不完整，未起稿'],
  ['caller-conflict','改动将破坏已有模块导入，未起稿'],
  ['invalid-syntax','替换或删除后语法不成立，未起稿']
]);

function stopBeforeSeed(analysis,scope,basis,stages) {
  const {orchestration:o}=analysis;
  const restriction=o?.gaps?.find(g=>declined.has(g.kind)||g.kind==='behavior-regression'||g.kind==='syntax-unverified'||g.kind==='link-unverified');
  if(!restriction)return null;
  const {kind,reason}=restriction;
  const local=!analysis.changeAnalysis && o.gaps.length===1 && o.steps?.length===0 &&
    o.stepsReady===false && declined.has(kind);
  if(local && scope.taskId && scope.project && basis?.version && process.env.TENONRAIL_CONSOLE_RUNID) {
    require('./tenonrail-console-bus.cjs').record({...scope,kind:'draft-declined',runId:process.env.TENONRAIL_CONSOLE_RUNID,
      intentVersion:basis.version,reason:kind});
  }
  stages.push({name:'analyze',status:3,restriction});
  console.log('[写稿未起稿] '+reason+'，未起稿、未填槽。');
  return {ok:false,stages,plan:'',why:kind,orchestration:o,
    ...(!local && kind==='incomplete-request'?{needRootCause:true}:{})};
}

// 上游只传本项目、本任务、本次派发的记录。重复、过期或无版本时不能据此屏蔽故障。
function declineReason(receipts,version) {
  const rows=receipts.filter(x=>x.kind==='draft-declined');
  if(rows.length!==1 || !version || rows[0].intentVersion!==version)return '';
  return declined.get(rows[0].reason) || '';
}

// 只读基线、补稿和外部清单停在候选。正式稿只消费本次派发的已核实步骤。
function prepareFirstDraft(directAnalysis,{ask,scope,basis,confirmed,opts,stages,log}) {
  const first=directAnalysis.firstSteps;
  if(directAnalysis.changeDecision?.decision?.producer==='draft' &&
      directAnalysis.changeDecision.decision.analysisRef && !first?.archived)
    throw Error('当前决定缺填槽前的首件原件');
  if(!first?.archived)return null;
  if(!basis || first.project!==scope.project || first.taskId!==scope.taskId ||
      first.runId!==process.env.TENONRAIL_CONSOLE_RUNID || (first.intentVersion && first.intentVersion!==basis.version))
    throw Error('首件与受理任务或原话版本不符');
  const bus=require('./tenonrail-console-bus.cjs');
  bus.record({...scope,kind:'draft-first',runId:first.runId,first});
  let slots;
  if(!first.stale && first.adoption.status==='passed' && first.replay?.status==='passed'){
    const triage=require('./tenonrail-draft-triage.cjs').triage({ask,analysis:directAnalysis});
    slots=require('./tenonrail-draft-fill-claims.cjs').firstSlots(bus,basis,triage);
    bus.record({...scope,kind:'draft-slots',runId:first.runId,slots});
  }
  const why=first.stale||first.adoption.reason||first.replay?.reason||slots?.reason||
    (slots?.status==='passed'?'first-slots-prepared':'')||
    (first.replay?.status==='passed'?'first-steps-replayed-before-fill':'first-steps-await-replay');
  log('analyze',{status:first.adoption.status==='passed' && !first.stale?0:3},{first});
  if(first.replay)log('replay',{status:first.replay.status==='passed'?0:3},{replay:first.replay});
  if(slots)log('slots',{status:slots.status==='passed'?0:3},{slots});
  console.log('[写稿首件] '+JSON.stringify(first));
  const pending=reason=>({stop:{ok:false,stages,plan:'',first,slots,orchestration:directAnalysis.orchestration,why:reason}});
  if(slots?.status!=='passed')return pending(why);
  if(!basis.order || basis.order.readOnly || process.env.TENONRAIL_WORKFLOW_DISPATCH!==first.runId ||
      opts?.plan || process.env.TENONRAIL_ASK_PLAN || process.env.TENONRAIL_ASK_CLAIMS || confirmed)
    return pending('first-slots-prepared');
  const evidence=require('./tenonrail-first-evidence.cjs');
  const {d,orchestration}=evidence.activeSteps(bus,basis,require('./tenonrail-change-decision.cjs').review);
  require('./tenonrail-intent-boundary.cjs').beforeCut(basis,orchestration.steps);
  const count=require('./tenonrail-suite-count-lib.cjs');
  count.assertRegisteredSuites(ROOT,count.readSub(ROOT));
  const {claim,technical}=require('./tenonrail-draft-fill-claims.cjs').firstMaterial(d,orchestration);
  return {
    technical,orchestration:{...orchestration,claims:[claim]},
    beforeFill(plan){plannedSuite(bus,basis,plan.replace(/\\/g,'/'),slots);},
    beforeStamp(planRel){
      const live=evidence.activeSteps(bus,basis,require('./tenonrail-change-decision.cjs').review);
      require('./tenonrail-intent-boundary.cjs').beforeCut(basis,live.orchestration.steps);
      evidence.readSlots(bus.BOOK(),live.first,slots);
      const source=fs.readFileSync(path.join(ROOT,planRel),'utf8');
      if(!source.includes(live.d.decisionDigest) ||
          require('./tenonrail-draft-fill-claims.cjs').extractLand(source)!==live.orchestration.landDraft[0].trim())
        throw Error('交付前正式稿与首件不符');
    }
  };
}

function plannedSuite(bus,basis,plan,slots) {
  const {activeSteps,readSlots}=require('./tenonrail-first-evidence.cjs');
  const root=ROOT,hash=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  const listFile='regression/ci-subset.json',runnerFile='regression/run.cjs';
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  const list=JSON.parse(read(listFile)),runner=read(runnerFile);
  const {d,first,orchestration:o}=activeSteps(bus,basis,require('./tenonrail-change-decision.cjs').review);
  readSlots(bus.BOOK(),first,slots);
  const md=read(plan),heart=require('./tenonrail-draft-fill-heart.cjs');
  const claims=require('./tenonrail-draft-fill-claims.cjs');
  if(claims.extractLand(md)!==o.landDraft[0].trim() || !md.includes(d.decisionDigest))
    throw Error('正式稿未沿用首件的决定或正文');
  const ev=heart.evidenceOf(md,root,o.steps);
  const slug=heart.suiteSlugFromPlan(plan,ev.hits,root);
  const file='regression/local/'+slug+'.cjs';
  const anchor="    require('./local/accept-req-gate.cjs'),";
  const entry="    require('./local/"+slug+".cjs'),";
  if(!(/^[a-z0-9-]+-heart$/.test(slug) && !fs.existsSync(path.join(root,file)) &&
    !list.incloud.includes(file) && !runner.includes(entry) && runner.split(anchor).length===2))throw Error('套件登记与本次正式稿不唯一');
  list.total++;
  list.incloud.push(file);
  list.incloud.sort();
  ev.hits=require('./tenonrail-negative-lock-live.cjs').refreshHits(ev.hits,root);
  const expected={[file]:hash(heart.suiteBody(ev,slug,plan,root)),
    [listFile]:hash(JSON.stringify(list,null,2)+'\n'),[runnerFile]:hash(runner.replace(anchor,anchor+'\n'+entry))};
  bus.record({project:d.project,taskId:d.taskId,runId:first.runId,kind:'draft-registration',
    decisionDigest:d.decisionDigest,slots:slots.sha256,plan,file,expected});
}

// 普通写稿允许省略末尾的保护条件，但不能借简写替换任务里真正要做的事。
// 仅补回同版原话的完整限制分句，不拼接两份不同的改法。
function protectedRequest(ask,basis){
  const effective=basis?.effective;
  if(!effective || effective===ask)return {ask};
  const policy=require('./tenonrail-intent-policy.cjs');
  const requirements=policy.literalRequirements(effective);
  if(!requirements)return {ask};
  const trim=s=>s.replace(/[。，,；;\s]+$/u,'');
  const brief=trim(ask);
  let rest=trim(effective);
  if(brief===rest)return {ask:effective};
  for(const item of requirements.slice().reverse()){
    if(item.kind==='require' || item.end!==rest.length)break;
    const guard=/^(?:(?:必须|务必|请|需要)?(?:保留|保持)(?:原文|原样|原有|代码|字面)?|(?:禁止|不得|不要|不许|不能|不准)(?:新增|引入|添加|出现))\s*[:：]?\s*\x60[^\x60\r\n]+\x60$/;
    if(!guard.test(item.text) && !/^\x60[^\x60\r\n]+\x60\s*(?:保持)?(?:原样|不变|不动)$/.test(item.text))break;
    rest=trim(effective.slice(0,item.start));
    if(rest && brief===rest)return {ask:effective};
  }
  return {reason:'写稿请求与本版原话的改动或保护范围不一致，请按当前原话重新研判'};
}

// 已有排障取证的第一稿必须来自同一轮交接。否则下游无法认领，原单也不能再发起交接。
// 只读本次写稿之前的账。已有稿件的续办、撤稿与重写仍由原路径核验。
function transferState(rows,{project,taskId},runId) {
  const own=rows.filter(r=>r.taskId===taskId && r.project===project);
  const start=own.findIndex(r=>r.runId===runId && r.kind==='dry' && r.intentId==='draft');
  if(start<0)return 'ordinary';
  const prior=own.slice(0,start);
  const source=prior.findLastIndex(r=>r.kind==='debug-evidence');
  if(source<0 || prior.some(r=>r.kind==='draft-accepted'))return 'ordinary';
  const last=prior.findLast(r=>r.intentId==='debug');
  if(!last || last.kind!=='dry' || !last.runId || prior.indexOf(last)<=source)return 'missing';
  const linked=prior.slice(prior.indexOf(last)+1).some(r=>r.kind==='debug-transfer' && r.handoffRunId===last.runId);
  if(!linked)return 'missing';
  return start===own.length-1 && !own.some(r=>r.kind==='skill-cancelled')?'active':'ordinary';
}

// 仅从本轮排障交稿拆出有明确改件清单、已有整组回放的技术修法。
// 全文仍用于任务重放、分诊、证据和原话复审。已封存的施工清单仍按原路填槽。
function repairScope(ask,basis,scope) {
  const {project}=scope;
  if(project!=='tenonrail' || !basis?.effective || !ask.includes('。修法：'))return;
  const header=/^修复 ([\w./-]+)：/.exec(ask);
  if(!header || !ask.startsWith(header[0]+basis.effective+'。深层根因='))return;
  const fix=ask.slice(ask.indexOf('。修法：')+4).trim();
  const files=require('./tenonrail-draft-triage.cjs').mentionedProducts(fix);
  if(!files.includes(header[1]) || !files.some(f=>f.endsWith('/styles.xml')) ||
     !require('../../regression/lib/android-status-review.cjs').planDraft(fix,require('./tenonrail-paths.cjs').projectHome()))return;
  const limits=require('./tenonrail-intent-policy.cjs').evaluate(basis,files);
  if(limits.conditions.length || require('../tenonrail-chain-run.cjs').boundDraftAnchors(scope,ask))return;
  return fix;
}

function preservesSteps(original,prepared) {
  return original?.length>0 && original.length===prepared.length && original.every((step,i)=>
    step.op==='replace' && prepared[i].op===step.op && step.file===prepared[i].file &&
    step.oldText===prepared[i].oldText && !!step.newText && step.newText===prepared[i].newText);
}

function run(ask, opts) {
  const stages = [];
  /* 2026-12-04 主人令：只关「人手动喂稿」的用法——ask 里声称行业最优解/落刀正文已写在外部
     claims 里、让我照着收，这不是需求而是手工给稿后门。机器自动产 claims 走环境变量，不受影响。 */
  if (/(?:行业最优解|落刀正文|拍板清单)[^。；;]{0,40}(?:已在|已写|已备|已确认)[^。；;]{0,30}(?:claims|清单|文件)|已在(?:指定)?claims[^。；;]{0,20}确认/.test(String(ask || ''))) {
    console.error('[写稿机] 收到的是「稿已备好、照着收」——这是手工给稿后门，不收。只说症状/根因(path:line)/修法/产品路径，机器自己产拍板与落刀正文。');
    return { ok: false, stages: stages, plan: '', why: 'manual-claims-backdoor' };
  }
  if(!opts?.plan && !process.env.TENONRAIL_ASK_PLAN){
    const machine=require('./tenonrail-task-baseline.cjs').machineTarget(ask);
    if(machine)return machineIntake(ask,machine);
  }
  const log = function (name, r, extra) {
    stages.push(Object.assign({ name: name, status: r ? r.status : null }, extra || {}));
  };

  /* 2026-11-27 主人令：写稿机动作词库——说人话就能撤稿/撤后重写/查根因写稿，
     不学命令格式。命中动作先分派，未命中才走普通 --ask 写稿流程。
     opts.skipIntent 供 rollbackThenNew 二次进入时跳过识别，防"写新稿"再命中 new 无限递归。 */
  const {operation,confirmed}=draftOperation(ask);
  const intent = (opts && opts.skipIntent)
    ? { action: 'none', confidence: 'low', why: '二次进入跳过动作识别' }
    : require('../tenonrail-draft-intent.cjs').detect(operation);
  if (intent.action !== 'none') {
    log('intent', { status: 0 }, { action: intent.action, why: intent.why });
    if (intent.action === 'needRootCause') {
      /* 2026-12-09 主人令：误判要给实情，不按误判身份给错指路把 agent 引出黑箱。
         若叙述里"根因"只是结论描述、"写稿"只是句尾客套（如"仅写稿不落刀"），
         那是正常需求被动作词子串误命中——点明真因并指向中控自动筛选，不叫人重新查根因。 */
      console.log('[写稿机] 识别为「查根因，写稿」动作词；若你其实已查到根因、只是叙述里带了"写稿/重写"等词，');
      console.log('  那是动作词误命中——不必重查根因，改走中控入口（它会自动筛选喂料）：');
      console.log('  node scripts/tenonrail-console.cjs "写稿" --ask="<症状+根因(path:line)+修法+产品路径>" --exec');
      console.log('  若确实要我先查根因：由主会话查完（真机日志/代码证据），再按上面中控入口喂四要素。');
      return { ok: true, stages: stages, plan: '', needRootCause: true };
    }
    /* rollback / rollbackThenNew：找在盘稿并撤回 */
    /* 撤稿目标：动作词会干扰按产品路径 slug 找稿，先去掉动作词再找；
       再不行取该域最近修改的在途稿（主人说"撤原稿"通常就是指刚写那份）。 */
    const plainAsk = String(operation || '').replace(/撤原稿|撤稿|删旧稿|删稿|撤回.*稿|撤了.*稿|稿.*(?:撤了|撤回|撤掉)|废稿|写新稿|起新稿|重写|重新写/g, '');
    const envPlan = String(process.env.TENONRAIL_ASK_PLAN || '').trim();
    // 删除只能从明确点名定位；无关产品路径或未点名不猜另一窗口的稿。
    const exactDraft = plainAsk.match(/docs\/wip\/_drafts\/[^\s`，,;；]+\.md(?=$|[\s`，,。；;])/);
    const targetDraft = envPlan || exactDraft?.[0] || findDraftByTarget(plainAsk);
    if (!targetDraft) {
      /* 2026-12-09 主人令：误判给实情——"重写/写新稿"可能是正文描述（如"不重写播放器"），
         不是真要修旧稿。点明真因并指向中控自动筛选，避免 agent 绕出去查内部件。 */
      console.log('[写稿机] ' + intent.why + '，但没找到对应的在盘稿。');
      console.log('  若你只是叙述里带了"重写/写新稿"等词（如"不重写播放器"），那是动作词误命中——');
      console.log('  改走中控入口，它会自动筛选喂料：node scripts/tenonrail-console.cjs "写稿" --ask="<需求+产品路径>" --exec');
      console.log('  若确实要在既有稿上修：点明产品路径或给 TENONRAIL_ASK_PLAN=<稿路径>。');
      return { ok: false, stages: stages, plan: '', why: '撤稿目标不明' };
    }
    const rb = require('../tenonrail-draft-rollback.cjs');
    const waste = String(ask || '').slice(0, 200) || '主人说撤稿';
    const rr = rb.rollback(targetDraft, { waste: waste, why: intent.why });
    console.log('[写稿机] 撤稿：' + targetDraft + ' — ' + (rr.ok ? '已撤 ' + rr.removed.length + ' 件' : rr.why));
    stages.push({ name: 'rollback', status: rr.ok ? 0 : 1, plan: targetDraft });
    if (intent.action === 'rollback') {
      return { ok: rr.ok, stages: stages, plan: '', rolledBack: targetDraft };
    }
    /* rollbackThenNew：撤后继续走新稿——把 ask 里的动作词去掉，剩下当新稿诉求 */
    /* 2026-11-27 修脏标题：去掉动作词后残留「，：修…」——标题变成「# ，写新稿：…」。
       正路：去动作词后剥掉首尾与连续标点（不只合并重复逗号）。 */
    const newAsk = String(ask || '')
      .replace(/撤原稿|撤稿|删旧稿|删稿|撤回.*稿|撤了.*稿|稿.*(?:撤了|撤回|撤掉)|废稿|重写|重新写/g, '')
      .replace(/[，,、：:；;。\s]+/g, ' ')   /* 残留标点/空白归一成空格，不留开头逗号 */
      .replace(/^[，,、：:；;\s]+|[，,、：:；;\s]+$/g, '')
      .trim() || '写新稿';
    return run(newAsk + '（撤旧稿后新写）', { skipIntent: true });
  }

  /* ① 分析器判层与档（唯一一次裁量）
     2026-11-26 断点7 去重 spawn：旧实现 sh(['--analyze',ask]) 每次重启整台 machine.cjs，
     而 machine 启动要跑 summon-inbox／git 等，把秒级拖成分钟级（实测一句 node -e 都 2m43s）。
     分析器是纯函数，直接 require 调用——同一份产物，不再付启动代价。 */
  const dispatchedTask = JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || '{}').taskId;
  const map=require('../tenonrail-intent-map.cjs');
  const scope={taskId:dispatchedTask,project:require('./tenonrail-paths.cjs').currentProject()?.project};
  const book=dispatchedTask && require('./tenonrail-console-bus.cjs').inspect();
  const basis=dispatchedTask && map.revisions(scope,book).at(-1);
  if (process.env.TENONRAIL_INTENT_VERSION && basis?.version!==process.env.TENONRAIL_INTENT_VERSION)
    throw Error('写稿派发的原话版本已改变，重取原任务');
  const transfer=basis && transferState(book.rows,scope,process.env.TENONRAIL_CONSOLE_RUNID);
  if(transfer==='missing') {
    console.log('[写稿待取证] 本任务已有排障记录，须由原排障任务核实取证后交稿。使用排障 --to-draft --dispatch-draft，未起新稿。');
    return {ok:false,needRootCause:true,why:'debug-handoff-required',stages,plan:''};
  }
  const analyzeLib = require('./tenonrail-draft-analyze.cjs');
  const triageLib = require('./tenonrail-draft-triage.cjs');
  const request=protectedRequest(ask,basis);
  if(request.reason)return stopBeforeSeed({orchestration:{complete:false,stepsReady:false,
    steps:[],landDraft:[],gaps:[{kind:'incomplete-request',reason:request.reason}]}},scope,basis,stages);
  // 受理原话决定改法。派发的简写仍是操作与稿名的依据，不能改写已签发的建稿目标。
  const repair=confirmed && request.ask===ask && !opts?.plan && !process.env.TENONRAIL_ASK_PLAN &&
    !process.env.TENONRAIL_ASK_CLAIMS && transfer==='active' && repairScope(ask,basis,scope);
  const directAnalysis = analyzeLib.analyze({ ask:repair || request.ask, forDraft:true });
  const preparedFirst=prepareFirstDraft(directAnalysis,{ask:request.ask,scope,basis,confirmed,opts,stages,log});
  if(preparedFirst?.stop)return preparedFirst.stop;
  if(preparedFirst)directAnalysis.orchestration=preparedFirst.orchestration;
  const stopped=stopBeforeSeed(directAnalysis,scope,basis,stages);
  if(stopped)return stopped;
  const directTriage = triageLib.triage({ ask: ask, analysis: directAnalysis });
  const aj = { analysis: directAnalysis, triage: directTriage };
  const an = { status: 0, out: '', err: '' };
  if(!preparedFirst)log('analyze', an, { files: directAnalysis.files || [], inProcess: true });

  /* ①b 指路单写者（2026-11-25 主人令）：
     无已有稿时先问分诊——闸面词/机器件/文档口径件这类"不起稿"的活，写稿机没有对象，
     不建空稿、不假装修，直接把单写者放行面拎到调用方面前。
     已有稿（修稿/补稿）不走这条，即使诉求含闸面词也在稿上继续。 */
  const planEnv = String(opts?.plan || process.env.TENONRAIL_ASK_PLAN || '').trim();
  const hasPlan = !!(planEnv && fs.existsSync(path.join(ROOT, planEnv)));
  if (!hasPlan) {
    const tri = require('./tenonrail-draft-triage.cjs');
    /* 诉求点名图纸（收口／播放等）但没给路径时，从在盘 02-在途 里找唯一匹配；
       匹配不唯一就不猜（多张图纸同名关键词，交给 triage 低置信兜底问人）。 */
    let target = String(process.env.TENONRAIL_ASK_TARGET || '').trim();
    if (!target && /总图纸|收口图纸|总规划/.test(operation)) {
      const inFlight = fs.readdirSync(path.join(ROOT, 'docs')).filter(function (f) {
        return /^02-在途-.*\.md$/.test(f);
      });
      const kws = ['收口', '播放', '设置', '个人库', '首页', '发现', '消息', '登录', '绞杀', '总规划'];
      const hits = inFlight.filter(function (f) {
        return kws.some(function (k) { return operation.indexOf(k) >= 0 && f.indexOf(k) >= 0; });
      });
      if (hits.length === 1) target = 'docs/' + hits[0];
    }
    /* 复用 ① 的分析结果，不再让 triage 重算（断点7：一次分析全程复用） */
    const tr = target ? tri.triage({ ask: ask, target: target, analysis: directAnalysis }) : directTriage;
    if (tr && (tr.action === 'direct' || tr.action === 'doc')) {
      return directRoute(tr, ask);
    }
  }

  /* ② 稿在哪（2026-11-27 事故4根修：永不沿用旧稿）：
     显式 --plan＝修稿（唯一合法续稿路径，语义是"改这份"不是"接着补"）；
     否则每次 --ask 都起带 UTC 时间戳+短哈希的唯一新稿，旧稿留体成死档。
     "认稿名就接着补"是坏稿被反复捡回来的乱源，整条 reuse 分支删掉。
     唯一稿名不会撞——seed 撞名即真错，走 stop-repair，不再吞成"接着补"。 */
  let existingPlan = hasPlan;
  let autoPlanEnv = planEnv;
  if (basis) {
    const subjects=[process.env.TENONRAIL_ASK_TARGET,...(directAnalysis.files || [])];
    const behaviors=directAnalysis.behaviors ?? require('../../regression/lib/probe-behavior.cjs').beforeDraft(scope.project,subjects);
    log('intent-before-draft',{status:0},{...map.identity(basis),expected:map.translate(basis.effective),
      ...(behaviors.length?{behaviors}:{})});
  }
  /* 点名任务的续接由受理回执选择原稿，文件相同不足以接管另一任务的稿。 */

  /* ②-auto 稿处理方式自动判定环（2026-12-09 主人令）：
     分析器判在盘稿"能修则修、不能修则撤稿重写"——不再无脑沿用也不再无脑起新稿。
     仅在：① 没显式 --plan（显式 plan 是主人手动指定，绝不覆盖）；
           ② 按诉求产品路径能唯一定位一份在盘稿（findDraftByTarget 保证唯一）。
     判 revise → 把该稿设为修稿目标，走下面 ②b 的 repair 路径；
     判 replace → 不沿用，撤稿重写（revokeSameRound 撤同轮稿后起新稿），并打印实情；
     判 keep（已开刀/已交付）→ 保护，不碰，起新稿走各自正路。 */
  let autoDecision = null;
  if (!existingPlan && !dispatchedTask) {
    const foundDraft = findDraftByTarget(ask);
    if (foundDraft) {
      autoDecision = require('./tenonrail-draft-analyze.cjs').decideDraftTreatment(foundDraft, { root: ROOT });
      log('auto-decide', { status: 0 }, { plan: foundDraft, treatment: autoDecision.treatment, why: autoDecision.why });
      if (autoDecision.treatment === 'revise') {
        autoPlanEnv = foundDraft;
        existingPlan = true;
        console.log('[写稿机] 自动判定：在盘稿能修 → 修稿 ' + foundDraft + '（' + autoDecision.why + '）');
      } else if (autoDecision.treatment === 'replace') {
        console.log('[写稿机] 自动判定：在盘稿不可修 → 撤稿重写（' + autoDecision.why + '）');
      } else if (autoDecision.treatment === 'keep') {
        console.log('[写稿机] 自动判定：' + autoDecision.why);
      }
    }
  }

  /* 2026-12-07：起新稿前先撤同轮旧稿（主人令：不许放着不管）。--plan 续稿路径不撤。 */
  if (!existingPlan && !dispatchedTask) {
    try {
      const rv = revokeSameRound(require('path').resolve(__dirname, '..', '..'), slug(ask));
      if (rv.revoked.length) console.log('[撤稿] 同轮旧稿已撤 ' + rv.revoked.length + ' 件 → ' + rv.dst);
    } catch (eRv) { /* 撤稿失败不挡开新稿 */ }
  }
  const fromRoot=confirmed || /根因|真机|崩溃日志|实锤|已印证/.test(ask)
    && /\b(?:content|api|includes|mobile|pay)\//.test(ask);
  const bound=fromRoot && !existingPlan && dispatchedTask
    ? require('../tenonrail-chain-run.cjs').boundDraftAnchors(scope,ask) : null;
  if (preparedFirst && fromRoot) throw Error('首件不得混用排障改法');
  if (bound && (!confirmed || process.env.TENONRAIL_ASK_CLAIMS)) throw Error('已核施工只能使用原排障交接');
  const prepared=fromRoot && !existingPlan && !process.env.TENONRAIL_ASK_CLAIMS
    ? require('../tenonrail-rootcause-to-claims.cjs').convert(repair || ask,{bound}) : null;
  if (bound && (!prepared?.ok || !directAnalysis.orchestration || prepared.anchors!==bound.anchors.length ||
      prepared.claims!==bound.anchors.length || prepared.landBlocks!==bound.anchors.length))
    throw Error('写稿未逐项覆盖已核施工');
  if (confirmed && dispatchedTask && !existingPlan) {
    if (!prepared?.ok || !prepared.anchors) {
      console.log('[写稿待取证] 排障交接没有可复核的现网锚，保留原任务。');
      return {ok:false,needRootCause:true,stages,plan:''};
    }
    if (directTriage.action!=='draft' || directTriage.tier!==triageLib.TIER_PRODUCT) {
      const sr=require('./tenonrail-draft-stop-repair.cjs');
      const evo=sr.close(sr.build('seed','已确认的产品修复没有得到产品刀，保留原取证',''));
      evo.lines.forEach(line=>console.log(line));
      return {ok:false,stages,plan:'',why:'handoff-not-product'};
    }
  }
  if (prepared?.ok && directAnalysis.orchestration) {
    const o=directAnalysis.orchestration;
    if(repair && (bound || !o.preservation?.verified))
      throw Error('排障修法缺同组回放，保留原取证，不起稿');
    o.steps=rootSteps(prepared,o.steps || [],!!repair);
  }
  if (bound && (directAnalysis.orchestration.steps.length!==bound.anchors.length ||
      directAnalysis.orchestration.steps.some((step,i)=>step.op!=='replace' || step.file!==bound.anchors[i].file ||
        step.oldText!==bound.anchors[i].text || step.newText))) throw Error('施工步骤与封存范围不一致');
  if (dispatchedTask && !existingPlan && needsSource(directAnalysis.orchestration?.steps,
      prepared?.ok ? [] : directAnalysis.orchestration?.gaps)) {
    // Root-cause handoffs may carry exact source lines not recognized by the general analyzer.
    const anchors=prepared || (fromRoot && require('../tenonrail-rootcause-to-claims.cjs').convert(ask));
    if (!anchors?.ok) {
      console.log('[写稿待取证] 已保留原任务。缺少唯一产品原文，交排障定位，未生成空原文稿。');
      return {ok:false,needRootCause:true,stages,plan:''};
    }
  }
  const planRel = existingPlan ? autoPlanEnv : uniquePlanRel(ask);
  let seeded = false;
  if (!existingPlan) {
    const sd = sh(['--seed', planRel, '--title=' + ask, '--ver=' + VER]);
    log('seed', sd);
    if (sd.status !== 0) {
      const msg = (parseJson(sd.err) || parseJson(sd.out) || {});
      const seedDetail = String(msg.message || sd.err || sd.out).slice(0, 300);
      console.log('[写稿机] 建稿没过：' + seedDetail);
      if (/产品路径|置信/.test(String(msg.message || ''))) {
        console.log('[写稿机] 需要你补一句：要改哪些产品件（例：content/js/a.js api/b.php）。补上再发同一个需求。');
      }
      /* 2026-11-26 主人令：卡点即喊进化机（像发版修红器）——不空转、不手补硬试。 */
      const sr = require('./tenonrail-draft-stop-repair.cjs');
      const evo = sr.close(sr.build('seed', seedDetail, ''));
      evo.lines.forEach(function (l) { console.log(l); });
      stages.push({ name: 'stop-repair', status: evo.ok ? 'evolved' : 'led' });
      return { ok: false, stages: stages, plan: '', stopRepair: evo };
    }
    seeded = true;
    try {
      const stepsForDraft = ((aj.analysis && aj.analysis.orchestration) || {}).steps || [];
      if (stepsForDraft.length) {
        fs.appendFileSync(path.join(ROOT, planRel), require('./tenonrail-step-ir.cjs').stepsSection(stepsForDraft, { proposed: true }), 'utf8');
      }
    } catch (eSteps) { throw Error('起稿步骤未保存：'+planRel+' '+eSteps.message); }
  }

  /* ②b 修稿（2026-11-25 主人令）：已有稿先诊断稿况+机械修复，不退化到内部命令。
     只有 drift/line-drift 有现成底层能力可自动修；其余如实回问，不假修。 */
  let repairInfo = null;
  if (existingPlan) {
    const rep = require('./tenonrail-draft-repair.cjs');
    const doApply = Boolean(opts?.plan) || autoDecision?.treatment === 'revise'
      || process.env.TENONRAIL_ASK_REPAIR_APPLY === '1';
    const r = rep.repair(planRel, ask, { apply: doApply });
    repairInfo = r;
    log('repair', { status: r.ok ? 0 : 1, fixed: (r.fixed || []).length, asked: (r.asked || []).length });
  }

  /* ③ 补（台账墙/引文/拍板）→ 交付；缺口原话交回，不教语法
     2026-11-26 闭环缺口②：没给 TENONRAIL_ASK_CLAIMS 时，先Machine从需求文本提炼编号拍板草稿
     （结构化不是编造：只分句带锚，不编落刀目标字面），避免"拍板空"卡死退3。 */
  /* 2026-12-09 主人令「永远堵上从外面塞东西的窟窿」：
     外部拍板清单（TENONRAIL_ASK_CLAIMS）从此**只认机器内部产物**（_claims-auto-* / _claims-rootcause-*），
     agent 手写的清单一律忽略并明示；写稿输入只剩 --ask 一句人话。 */
  const extClaims = String(process.env.TENONRAIL_ASK_CLAIMS || '').trim();
  let claimsRel = '';
  if (extClaims) {
    if (/^docs\/wip\/_claims-(?:auto|rootcause)-[^/]+\.md$/.test(extClaims.replace(/\\/g, '/'))) {
      claimsRel = extClaims;
    } else {
      console.log('  [黑箱] 已忽略外部拍板清单：' + extClaims + '（只认机器内部生成的 _claims-auto-* / _claims-rootcause-*）');
    }
  }
  let autoClaims = '';
  /* 2026-11-27 补缺口 B（零学习成本版）：外部已查完根因时，写法只有一种——
     把根因+修法用自然语言写进 --ask，写稿机自己识别"根因信号"、自己转成带锚拍板+
     落刀正文骨架，不要求调用方学 --claims/--fill/环境变量/文件格式任何一样。
     识别信号：ask 含「根因/真机/崩溃日志/实锤/已印证」之一，且提到产品件路径。
     TENONRAIL_ROOTCAUSE_FILE 仅作兜底（文件或内联都行），不是必须。 */
  /* 同上：根因也只从 --ask 的自然语言里认（rootCauseSignal），不再读外部文件。 */
  const rootCauseFile = '';
  const rootCauseSignal = fromRoot;
  let rcSource = '';
  let rcFrom = '';
  if (!claimsRel && rootCauseFile) {
    try {
      rcSource = fs.readFileSync(path.isAbsolute(rootCauseFile) ? rootCauseFile : path.join(ROOT, rootCauseFile), 'utf8');
      rcFrom = rootCauseFile;
    } catch (eRcF) { log('rootcause-file-error', String(eRcF && eRcF.message || eRcF)); }
  } else if (!claimsRel && rootCauseSignal) {
    rcSource = ask;                 /* 根因就在自然语言里，零参数直通道 */
    rcFrom = '--ask（自然语言根因）';
  }
  if (rcSource) {
    try {
      const rcLib = require('../tenonrail-rootcause-to-claims.cjs');
      const rc = prepared || rcLib.convert(rcSource);
      if (rc.ok) {
        // convert() already binds the file list, suite and rationale to the
        // actual decisions. Appending independently numbered analysis rows
        // here can shadow an anchor or create extra unfillable decisions.
        const mergedBody = rc.body;
        const rcRel = 'docs/wip/_claims-rootcause-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + process.pid + '.md';
        fs.writeFileSync(path.join(ROOT, rcRel), mergedBody, 'utf8');
        claimsRel = rcRel;
        log('rootcause', { status: 0 }, { from: rcFrom, rel: rcRel, claims: rc.claims, anchors:rc.anchors });
      } else {
        log('rootcause-blocked', rc.why);
      }
    } catch (eRc) {
      if (bound) throw eRc;
      log('rootcause-error', String(eRc && eRc.message || eRc));
    }
  }
  if (!claimsRel) {
    /* 大脑产物不再扔掉：analyze 的 orchestration 直接生成拍板清单 */
    const orch = aj && aj.analysis && aj.analysis.orchestration;
    autoClaims = autoClaimsFile(ask, orch);
    if (autoClaims) claimsRel = autoClaims;
  }
  /* 2026-11-27 提速：lib 模块加载实测仅 20ms、fillCell 调用 1ms（先前 24s 是 selfCheck 的锅，
     fillCell/deliverOne 函数体内不跑 selfCheck）——直接调 lib，省两次整台 machine 启动。 */
  const dm = require('./tenonrail-draft-machine.cjs');
  /* 2026-11-28 事故2根修：抄拍板三步（applyPlan/copyLand/copyEvidence）此前只在 CLI 层，
     ask 直调 lib.fillCell 把它整个绕过去——拍板造好了却没进稿、空槽过不了写完门。
     现在两处都调 lib 的 applyClaims 一处（CLI --fill 也改成调它）。抄写必须在 fillCell 取证前。 */
  const claimsLib = require('./tenonrail-draft-fill-claims.cjs');
  const claimsMeta = claimsLib.applyClaims(planRel, claimsRel || '', { root: ROOT });
  if (basis) {
    const file=path.join(ROOT,planRel);
    const current=fs.readFileSync(file,'utf8');
    if (!existingPlan) {
      const bound=map.bind(current,basis,preparedFirst?.technical || (fromRoot ? ask : '由原要求推导，逐块核验修改前和修改后'));
      fs.writeFileSync(file,bound,'utf8');
    } else if (map.draftBasis(current,scope,planRel)?.version!==basis.version) {
      throw Error('原稿需求版本不一致，须撤稿重写');
    }
  }
  const sourceForFill=fs.readFileSync(path.join(ROOT,planRel),'utf8');
  const steps=require('./tenonrail-step-ir.cjs').stepsForFill(sourceForFill,directAnalysis.orchestration?.steps,seeded);
  if (confirmed && prepared?.ok && dispatchedTask && !existingPlan)
    resolveClaimSteps(sourceForFill,steps,ROOT);
  preparedFirst?.beforeFill(planRel);
  const fj = dm.fillCell({ plan: planRel, claims: claimsRel || '', steps });
  Object.assign(fj, claimsMeta);
  /* 2026-12-09 主人令（黑箱产稿）：产品文件清单必须在 **fillCell 之后**从落刀正文派生。
     挂在 applyClaims 里会被 fillCell 的机械槽重写回模板（实测稿里清单节恒空，
     于是每次都卡「写未完：小改须有可解析的产品文件清单」）。只补空节、不覆盖实际路径。 */
  try {
    const dl = require('./tenonrail-draft-fill-claims.cjs').deriveProductList(planRel, ROOT, false);
    fj.derivedProductList = dl;
    if (dl && dl.changed) fj.written = true;
  } catch (eDerive) { /* 派生失败不挡主流程 */ }
  /* 2026-12-09 主人令（黑箱产稿）：ask 的 fill 此前**没有调用 fill-heart 的收口**
     （只有 CLI --fill 调），于是 §自测回归 不渲染、心锁套件不焊，稿永远卡
     「小改须点名一把 regression/local 套件」。与 CLI 对齐：fillCell 之后走同一步。 */
  try {
    const heartOut = require('./tenonrail-draft-fill-heart.cjs').applyAfterFill(fj, ROOT, steps);
    Object.assign(fj, heartOut || {});
    if (fj.heartWrote) fj.written = true;
  } catch (eHeart) {
    throw Error('写稿收口未完成：'+planRel+' '+String(eHeart.message || eHeart));
  }
  const fl = { status: fj.ok ? 0 : (fj.exitCode || 1), out: JSON.stringify(fj), err: '' };
  log('fill', fl, { unfillable: (fj.unfillable || []).length, missing: (fj.missing || []).length, claims: claimsRel });
  // 归类需要交付门和登记结果。即使交付检查抛错也保留本轮填稿的收工账。
  let waitingLiteral=false, delivered=false, outcome, reviewPending, commit;
  try {
  /* 2026-11-26 断点6：fill 可能建新判据套件（suite-count --add），其派生表同步是旁路、
     失败只 warn ⇒ commit 闸才发现 registry-stale，人要手跑 --write。
     总统筹在这一轮写盘后直接刷一次（write 幂等，纯函数无 spawn），把摩擦消在写稿机内部。 */
  try {
    const regSync = require('../tenonrail-registry-sync.cjs');  /* registry-sync 在 scripts/，本文件在 scripts/lib/ */
    const rw = regSync.write();       /* 返回 problems 数组：空=全绿 */
    log('registry-sync', { status: (Array.isArray(rw) && rw.length === 0) ? 0 : 1 }, { internal: true });
  } catch (eReg) { log('registry-sync', { status: 1 }, { why: String(eReg && eReg.message || '').slice(0, 80) }); }


  /* 2026-11-26 断点5：fill 退1（写完门绿）时 machine 内部 deliver 未必盖章（finishDeliver
     只认 exitCode=0），稿头"齐"却无"交付:"⇒ commit 闸凭据失败。这里在 fill 写盘后
     补一次 --deliver（幂等；稿面齐就盖章＋凭据，不齐则原样返回），把摩擦消在写稿机内部。 */
  // 语义未齐退 3 包括唯一待补字面。仍须经过写完门逐项复核，不能把待补交成技术故障。
  const literalOnly=fl.status===3 && onlyLiteralPending(fj.unfillable)
    && !fj.na?.length && !fj.failed?.length && !fj.heartUnfillable?.length
    && pendingLiteralSource(fs.readFileSync(path.resolve(ROOT,planRel),'utf8'));
  const opts={steps};
  const reviewOnly=fl.status===3 && !literalOnly && dm.probeReviewOnly(fj,planRel,opts);
  if (fl.status === 0 || fl.status === 1 || literalOnly || reviewOnly) {
    // deliverOne 直接使用本次 checkSix 的槽指纹和六项结果。
    const dOne = reviewOnly || dm.deliverOne(planRel,opts);
    /* 2026-11-27 事故2根修：阶段 status 只认"稿真齐"（deliverable），不认"命令跑完"（ok）。
       此前空槽稿 checkSix 跑完 ok=true ⇒ 打 deliver=0 假绿，实际 blockedBy 一堆槽缺。
       绿的定义单点在 deliverStatusOf，阶段打印与最终 ok 都走它。 */
    const deliverGreen = deliverStatusOf(dOne) === 0;
    const dl = { status: deliverGreen ? 0 : 1, out: JSON.stringify(dOne || {}), err: '' };
    log('deliver', dl, { deliverable: deliverGreen,
      blockedBy: (dOne && dOne.blockedBy || []).slice(0, 4) });
    delivered = deliverGreen;
    if (dOne?.reviewPending && dm.cleanFillForReview(fj,dOne) && !repairInfo?.asked?.length &&
        stages.some(s=>s.name==='registry-sync' && s.status===0)) reviewPending=dOne.reviewPending;
    waitingLiteral=!delivered && onlyLiteralPending(dOne?.blockedBy)
      && (!fj.unfillable?.length || onlyLiteralPending(fj.unfillable))
      && !fj.failed?.length && !fj.nonWallGaps?.length
      && !fj.heartUnfillable?.length && !repairInfo?.asked?.length
      && stages.some(s=>s.name==='registry-sync' && s.status===0)
      && pendingLiteralSource(fs.readFileSync(path.resolve(ROOT,planRel),'utf8'));
    /* 2026-11-28 根修：交付绿＝当场盖章（stampDraft+凭据+记账），不是事后补票。
       此前 ask 只判绿不盖章 → 稿面"写作成稿：未齐" → 落刀门 draft-not-green 拒开。
       盖章三件单点在 lib.finishDeliver，CLI --deliver 与 ask 都走它。 */
    if (deliverGreen) {
      preparedFirst?.beforeStamp(planRel);
      const stamped = dm.finishDeliver(planRel, dOne);
      log('stamp', { status: stamped ? 0 : 1 }, { plan: planRel });
      delivered=!!stamped;
      if(delivered && dispatchedTask && process.env.TENONRAIL_CONSOLE_RUNID &&
         /^docs\/wip\/_drafts\/[^/]+\.md$/.test(planRel.replace(/\\/g,'/'))) {
        commit=require('./tenonrail-plan-commit.cjs').commitStampedDraft(planRel);
        delivered=commit.ok===true;
        log('commit',{status:delivered?0:1},{plan:planRel,sha:commit.sha,why:commit.why});
      }
    }
    // 在已核对同一差异的位置组装两份收工数据。收工时只读取各阶段自己的结果。
    if (reviewPending) Object.assign(fj,{reviewPending,blockedBy:dOne.blockedBy});
    outcome=dOne && {...dOne,reviewPending,...(commit && !delivered ?
      {ok:false,exitCode:1,deliverable:false,reason:commit.why}: {})};
  }
  } finally {
    try {
      const wc = require('./tenonrail-draft-work-close.cjs');
      wc.finish(Object.assign({ command: '--fill', plan: planRel }, fj), {
        waitingLiteral, phase: 'fill', plan: planRel, runId: 'draft-ask-fill-' + Date.now(), noEvolve: true,
      });
      if (outcome) wc.finish(Object.assign({ command: '--deliver', plan: planRel }, outcome), {
        waitingLiteral, phase: 'deliver', plan: planRel, runId: 'draft-ask-deliver-' + Date.now(), noEvolve: true,
      });
    } catch (eWc) { /* 收工失败不挡交付 */ }
  }

  /* ④ 一句话结论 + 需要人做什么（不给子命令语法） */
  console.log('');
  console.log('[写稿机] 结果');
  console.log('  稿：' + planRel + (seeded ? '（新起）' : '（沿用）'));
  console.log('  拍板清单：' + (claimsRel
    ? claimsRel + (autoClaims ? '（机器从需求提炼的草稿，落刀目标字面仍待人确认）' : '')
    : '（未给；语义槽要靠拍板才填得上）'));
  console.log('  阶段：' + stages.map(function (s) { return s.name + '=' + s.status; }).join(' · '));
  /* 2026-11-27 事故2：交付未绿时把缺什么摊出来——不让"阶段跑了"被读成"稿好了"。 */
  if (!delivered && planRel) {
    const ds = stages.filter(function (s) { return s.name === 'deliver'; })[0];
    const why = ds && ds.blockedBy && ds.blockedBy.length
      ? ds.blockedBy.join('、') : '写完门未过（槽未齐）';
    console.log('  交付未绿：' + String(why).slice(0, 200));
  }
  if (repairInfo && repairInfo.symptoms && repairInfo.symptoms.length) {
    console.log('  修稿诊断：' + repairInfo.symptoms.map(function (x) { return x.id; }).join('/'));
    if (repairInfo.fixed.length) console.log('  已自动修：' + repairInfo.fixed.join('/'));
    if (repairInfo.asked.length) {
      console.log('  需要你（或待底层能力）：');
      repairInfo.asked.slice(0, 4).forEach(function (x) { console.log('   · ' + String(x.how || x.id).slice(0, 120)); });
      /* 2026-11-26 主人追问"修稿机修不了是能力缺口，进化机为什么没修"：
         根因＝修稿机 asked 只打印人话、不进收工账，进化机 --intake 看不见 ⇒ 永远修不了。
         这里把每条 asked 上报 draft-machine-gap 信号（owner=edit-guard，进化机 intake 认得），
         让它诊断成稿调直写者补底层能力（--repair-state／引文自修），而不是让人手改稿状态。 */
      try {
        const wr = require('./tenonrail-work-report.cjs');
        repairInfo.asked.slice(0, 4).forEach(function (x) {
          const sig = {
            kind: 'draft-machine-gap',
            severity: 'blocking',
            target: 'scripts/lib/tenonrail-draft-repair.cjs',
            text: '修稿能力缺口 ' + String(x.id || '') + '：' + String(x.how || '').slice(0, 200),
            patched: false,
          };
          wr.end({ machine: 'draft', phase: 'repair-gap', ok: false, head: '', signals: [sig],
            next: '进化机：补写稿机底层能力（' + String(x.id || '') + '），修好再 --renew/fill 续稿',
            runId: 'draft-repair-gap-' + String(x.id || 'x') + '-' + String(planRel || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 20) }, {});
        });
      } catch (eSig) { /* 上报失败不挡人话提示 */ }
    }
  }
  if (commit && !delivered) {
    console.error('[写稿待入库] '+commit.why+'，保留原稿和回执，按原任务续交付。');
    return {ok:false,stages,plan:planRel,why:'draft-commit',commit};
  }
  if (reviewPending) {
    console.log('[写稿待复审] 填槽成功，保留原任务和原稿。独立复审后再交付。');
    return {ok:false,reviewPending,stages,plan:planRel};
  }
  if (waitingLiteral) {
    console.log('[写稿待补] 已受理，原任务补齐目标字面后再交付。');
    return {ok:false,waitingLiteral:true,stages,plan:planRel};
  }
  if (delivered) {
    console.log('  状态：可落刀。说「落刀」即可，机器自己走刀线。');
  } else {
    /* 2026-11-25：fill 退 3 时输出是**人话**不是 JSON，解析不到就退化成按行摘（缺口原话要打出来）。
       只摘「槽/缺/退 3」相关的行，最多 6 条，不做二次解释。 */
    let holes = (fj.unfillable || []).slice(0, 6);
    if (!holes.length && outcome?.blockedBy?.length) holes = outcome.blockedBy.slice(0, 6);
    if (!holes.length) {
      const txt = String(fl.out || '') + '\n' + String(fl.err || '');
      holes = txt.split(/\r?\n/).map(function (x) { return x.trim(); })
        .filter(function (x) { return x && /槽|缺|退 3|不编/.test(x); }).slice(0, 6);
    }
    console.log('  状态：稿还没齐。卡在这些地方（原话）：');
    (holes.length ? holes : ['（缺口清单见上一步输出）']).forEach(function (h) {
      console.log('   · ' + String(typeof h === 'string' ? h : (h && (h.why || h.slot || h.name)) || '').slice(0, 160));
    });
    /* 2026-11-26 断点4 措辞修正：剩余红里混着「开刀后才对账的结构性红」（census 实测红未申报、
       plan-cut 第六项）——那不是"事实缺口"，不该叫人补事实。只把真正要人定的"落刀目标字面"
       说清楚，其余标为"开刀后对账"，避免枷锁体感。 */
    console.log('  保留当前稿，进化机先核对阻断原因和修复凭据。');
    /* 2026-11-26 主人令：卡点即喊进化机（像发版修红器）——不空转、不手补硬试。
       进化机读收工账分诊，诊断成稿调直写者修机器；修好再发同一个 --ask。无处方表。 */
    const holeText = (holes.length ? holes : ['稿还没齐']).map(function (h) {
      return typeof h === 'string' ? h : String((h && (h.why || h.slot || h.name)) || '');
    }).join('；').slice(0, 400);
    const sr = require('./tenonrail-draft-stop-repair.cjs');
    const stage = !fl.status && outcome ? (outcome.deliverable ? 'stamp' : 'deliver') : 'fill';
    const evo = sr.close(sr.build(stage, holeText, planRel));
    evo.lines.forEach(function (l) { console.log(l); });
    stages.push({ name: 'stop-repair', status: evo.ok ? 'evolved' : 'led' });
  }
  return { ok: delivered, stages: stages, plan: planRel };
}

/** 自检：单入口自动接续在盘稿（不靠环境变量/内部件），找不到才新建。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  {
    const ask='把 \x60x;\x60 改成 \x60y;\x60。',effective=ask+'保留原文 \x60z;\x60。禁止新增 \x60a;\x60。';
    ck('省略两项保护按本版原话还原',protectedRequest(ask,{effective}).ask===effective);
    ck('简写不能替换真正要改的字面',!!protectedRequest(ask.replace('y','b'),{effective}).reason);
    ck('不借补保护项扩写额外任务',!!protectedRequest(ask,{effective:effective+'另改一处。'}).reason);
  }
  /* 2026-11-28 根治易变夹具：旧版钉死"在盘必须有 player-mini-host 那份稿"，
     稿归档后就拿新稿的近似 slug 误命中 ⇒ 假红。改自包含语义夹具：
     在 docs/wip/_drafts 造一份带唯一标记的临时稿，测 findDraftByTarget 的真实能力，
     测完即删（只测函数行为，不依赖任何易变真稿在盘）。 */
  {
    const block=(n,what)=>['块 '+n+'（拍板 '+n+'）：`content/js/example'+n+'.js`。原文：','','```','example('+n+');','```','','换成：','','```',what,'```',''].join('\n');
  const pair='## 落刀正文\n\n'+block(1,'【待填】')+'\n'+block(2,'【待填】');
    const heart = require('./tenonrail-plan-write-shell.cjs').checkWriteHeart(pair);
    const reasons = heart.filter(p => p.includes('落刀正文') || p.includes('换成栏'));
    ck('通用子稿有两个真实待填块，先受理，填一块后仍可补第二块',
      reasons.length===2 && onlyLiteralPending(reasons) && pendingLiteralSource(pair)
      && pendingLiteralSource(pair.replace('【待填】','done();')));
    ck('空稿、空原文、混错和夹带字面拒作正常待补',
      !pendingLiteralSource('## 落刀正文\n')
      && !pendingLiteralSource(pair.replace('example(1);',''))
      && !pendingLiteralSource(pair.replace('【待填】','example(1);'))
      && !pendingLiteralSource(pair.replace('【待填】','【待填】 other')));
  }
  const placeholder='写未完：小改落刀正文认不出：换成栏还是哨兵（待补真字面），不许落刀：【待填】';
  ck('仅缺目标字面是受理待补，混入第二种错误仍进修机',onlyLiteralPending([placeholder])
    && !onlyLiteralPending([placeholder,'提交未绿']) && !onlyLiteralPending([placeholder+'，锚错误']) && !onlyLiteralPending([]));
  ck('空替换原文先取证，新文件和已定位原文不误挡',needsSource([{op:'replace',oldText:''}])
    && needsSource([],[{kind:'missing-source'}]) && needsSource([],[{kind:'ambiguous-source'}])
    && !needsSource([],[{kind:'missing-replacement'}])
    && !needsSource([{op:'write-new',body:'new'},{op:'replace',oldText:'original'}]));
  {
    const scope={project:'example',taskId:'current'};
    const route=[{kind:'debug-evidence'},{kind:'dry',intentId:'debug',runId:'debug'},
      {kind:'debug-transfer',handoffRunId:'debug'},{kind:'dry',intentId:'draft',runId:'draft'}].map(r=>({...r,...scope}));
    const state=events=>transferState(events,scope,'draft');
    ck('只有原单本次活跃排障交接可分离修法',state(route)==='active' &&
      state(route.filter(r=>r.kind!=='debug-transfer'))==='missing' &&
      state(route.concat({...scope,kind:'skill-cancelled'}))==='ordinary' &&
      state([{...scope,kind:'draft-accepted'},...route])==='ordinary');
    const repair=[{op:'replace',file:'content/a.js',oldText:'old',newText:'new'}];
    const rc={ok:true,files:['content/a.js'],body:'## 落刀正文\n块 1（拍板 1）：`content/a.js`。原文：\n```\nold\n```\n换成：\n```\nnew\n```'};
    const marked=[{...repair[0],anchors:[{line:3}],choice:{why:'保留调用位置'}}];
    let rejected=false;
    try{rootSteps({...rc,body:rc.body.replace('new','other')},marked,true);}catch{rejected=true;}
    ck('交接核对字面后保留原步骤和取舍，改字不覆盖',rootSteps(rc,marked,true)===marked && rejected);
    ck('已回放改法不丢块、不换文件、不改字',preservesSteps(repair,repair.map(s=>({...s}))) &&
      !preservesSteps(repair,[]) && !preservesSteps(repair,[...repair,...repair]) &&
      !['file','oldText','newText','op'].some(k=>preservesSteps(repair,[{...repair[0],[k]:'other'}])));
  }
  const probeSteps=rootSteps({ok:true,files:['content/a.js'],body:'## 落刀正文\n'+[1,2,3].map(n=>
    '块 '+n+'（拍板 '+n+'）：`content/a.js`。原文：\n```\nline'+n+'\n```\n换成：\n```\n'+
    (n===2?'（拍板 2 目标字面待人确认：content/a.js）':'next'+n)+'\n```').join('\n')},[{file:'content/a.js',oldText:'only'}]);
  ck('单文件三块保留三处独立原文，未填字面不作已确认目标',probeSteps.map(s=>s.oldText).join()==='line1,line2,line3'
    && probeSteps.map(s=>s.newText).join()==='next1,,next3');
  {
    const file='content/css/panel.css', oldText='.shell {', steps=[{file,oldText,op:'replace'}];
    const verify=(hits)=>resolveClaimSteps('',steps,ROOT,{evidenceOf:()=>({rows:[{text:'锚 '+String.fromCharCode(96)+file+':8'}],hits})});
    const hit={n:1,file,text:oldText};
    verify([hit]);
    const fromSource=[{file,oldText,op:'replace'}];
    resolveClaimSteps('',fromSource,ROOT,{evidenceOf:()=>({rows:[{text:'锚 '+String.fromCharCode(96)+file+':8'}],
      hits:[{n:1,file,text:'old',line:8}]})},{liveSnippetAt:()=>oldText});
    ck('拍板和负锁按同一产品实物填针，不沿用同路径副本的旧行',fromSource[0].needle===oldText);
    const line='    .shell { color: red; }  ';
    const exact=Object.freeze({file,oldText:line,op:'replace',needle:line});
    const short={file,oldText,op:'replace',needle:oldText};
    resolveClaimSteps('',[exact,short],ROOT,{evidenceOf:()=>({rows:[{text:'锚 '+String.fromCharCode(96)+file+':8'}],
      hits:[{n:1,file,text:line}]})},{});
    ck('原行取证不改写已绑定的空白，短选择器仍按现场补全',exact.needle===line && short.needle===line.trim());
    let absent=false;
    try {
      resolveClaimSteps('',fromSource,ROOT,{evidenceOf:()=>({rows:[],hits:[{n:1,file,text:oldText,line:8}]})},{liveSnippetAt:()=>''});
    } catch (e) { absent=e.message.includes('产品行已不存在'); }
    ck('产品锚缺失不能读回同名机器文件或复用旧缓存',absent);
    ck('同名产品与机器原文按所属仓取证',require('./tenonrail-negative-lock-live.cjs').selfCheck().ok);
    ck('拍板选择器歧义、空命中或误落另一文件时不产占位套件',[[hit,hit],[{...hit,n:0,text:''}],[{...hit,file:'other.css'}]].every(rows=>{
      try {verify(rows);return false;} catch (err) {return err.message.includes('未登记套件');}
    }));
  }
  const probeProduct = 'content/js/_selftest_unique_' + process.pid + '.js';
  /* 文件名必须含 slug(产品路径)的前 24 字——findDraftByTarget 靠文件名匹配，不读正文路径 */
  const probeKey = slug(probeProduct).slice(0, 24);
  const tmpName = 'docs/wip/_drafts/' + probeKey + '-selftest-' + Date.now() + '.md';
  const probeRoot = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-draft-ask-proof-'));
  const tmpAbs = path.join(probeRoot, tmpName);
  let foundAny = '';
  let fresh = '';
  try {
    fs.mkdirSync(path.dirname(tmpAbs), {recursive:true});
    fs.writeFileSync(tmpAbs, '# 撤稿定位自测\n\n本刀产品文件清单：' + probeProduct + '\n\n正文测试。\n', 'utf8');
    const probeAsk = '撤回 ' + probeProduct + ' 的稿';
    foundAny = findDraftByTarget(probeAsk, { root:probeRoot, includeDelivered:true });
    fresh = findDraftByTarget(probeAsk, {root:probeRoot});
    ck('按产品路径能找到在盘稿（自包含夹具，不依赖易变真稿）',
      !!foundAny && fresh === foundAny && /selftest-/.test(foundAny) && /\.md$/.test(foundAny));
    /* 已交付稿不进自动定位：给临时稿盖交付绿，默认定位应找不到它 */
    fs.writeFileSync(tmpAbs, '交付：绿\n\n' + fs.readFileSync(tmpAbs, 'utf8'), 'utf8');
    fresh = findDraftByTarget(probeAsk, {root:probeRoot});
    ck('已交付稿不进自动定位（撤稿走显式 --plan）',
      !!foundAny && fresh !== foundAny);
  } catch (eSelf) {
    ck('撤稿定位自包含夹具可跑', false, String(eSelf && eSelf.message || eSelf));
  } finally {
    fs.rmSync(probeRoot, {recursive:true, force:true});
  }
  /* 2026-11-27 事故4根修：永不沿用旧稿——同一 ask 两次必不同名（时间戳+短哈希）。
     变异：把 uniquePlanRel 改回固定稿名 → 此断言立刻翻红。 */
  /* 2026-12-07：同轮判据（撤旧稿用）——正例命中、异 slug 不命中、无戳尾巴不命中。 */
const _sg = slug('修 content/js/a.js');
if (!sameRoundName(_sg + '-20261206085059-90a573.md', _sg)) throw Error('同轮判据该命中却没命中');
if (sameRoundName('别的-20261206085059-90a573.md', _sg)) throw Error('异 slug 不该命中');
if (sameRoundName(_sg + '.md', _sg)) throw Error('无戳尾巴不该命中');
const u1 = uniquePlanRel('修 content/js/a.js', Date.UTC(2026, 10, 28, 0, 0, 0), 'salt-a');
  const u2 = uniquePlanRel('修 content/js/a.js', Date.UTC(2026, 10, 28, 0, 0, 1), 'salt-a');
  ck('永不沿用旧稿：稿名带时间戳+唯一短哈希', u1 !== u2
    && /20261128000000-[0-9a-f]{6}\.md$/.test(u1)
    && /20261128000001-[0-9a-f]{6}\.md$/.test(u2));
  ck('无产品路径不硬凑（返回空建新稿）', findDraftByTarget('随便聊聊') === '');
  /* 变异自证：不在盘的产品路径必须找不到（证明不是恒返回同一稿） */
  ck('变异自证：别的产品路径不命中', findDraftByTarget('修复 content/js/zzz-not-on-disk-xyz.js') === '');
  /* 2026-11-26 闭环缺口②：需求里的编号修法要能提炼成拍板，不编落刀目标字面 */
  const ex = extractClaimsFromAsk('修 content/js/a.js：①删守卫 ②修路径 ③去重复按钮 ④改动画');
  ck('需求编号修法提炼成拍板行（机器结构化）', ex.count === 4
    && ex.lines[0].indexOf('删守卫') >= 0 && ex.lines[3].indexOf('改动画') >= 0);
  const ex2 = extractClaimsFromAsk('修 content/js/a.js：删守卫，不写编号');
  ck('无编号短需求退化为一条拍板（不空转）', ex2.count === 1 && ex2.lines[0].indexOf('删守卫') >= 0);
  /* 2026-11-27 动作词库接入自证：三类人话口令都能识别，普通 ask 不误命中 */
  const it = require('../tenonrail-draft-intent.cjs');
  const quoted='修复 content/a.js：为什么总图纸撤稿重写之后仍失败。深层根因=旧判断。；现网锚 content/a.js:12 `show();`。修法：快稿小改。修复 content/a.js 的时序。';
  const op=draftOperation(quoted);
  ck('排障历史的撤稿、总图纸和为什么不抢动作，独立撤稿仍可识别',
    op.confirmed && !op.operation.includes('总图纸') && it.detect(op.operation).action==='none'
    && it.detect(draftOperation('撤原稿').operation).action==='rollback'
    && !draftOperation(quoted.split('。修法：')[0]).confirmed
    && require('./tenonrail-draft-triage.cjs').triage({ask:quoted}).tier==='产品刀');
  ck('动作词库：撤稿/撤后重写/查根因写稿都认得出',
    it.detect('撤原稿').action === 'rollback'
    && it.detect('撤原稿，写新稿').action === 'rollbackThenNew'
    && it.detect('查根因，写稿').action === 'needRootCause'
    && it.detect('修 content/js/a.js 的漂移').action === 'none');
  /* 2026-11-27 事故2根修：交付绿的定义锁——命令跑完 ≠ 稿真齐。
     变异：删掉 deliverStatusOf 里的 deliverable 判定 → 第一条断言立刻翻红。 */
  ck('交付绿只认写完门 verdict（空槽稿 ok=true 仍判红）',
    deliverStatusOf({ ok: true, deliverable: false, blockedBy: ['产品文件清单'] }) === 1
    && deliverStatusOf({ ok: true, deliverable: true }) === 0
    && deliverStatusOf(null) === 1);

  /* 2026-12-09 自动判定环接入自证：分析器能区分能修/不可修，ask 在找稿后调用它。
     用纯判定函数（不写真账本、不读易变真稿）验判据；用源码断言验接入没被删。 */
  const az = require('./tenonrail-draft-analyze.cjs');
  const cOK = { driftCount: 1, repairable: 1, missingCount: 0, staleCiteCount: 0, ambiguousCount: 0 };
  const cBad = { driftCount: 0, missingCount: 2, staleCiteCount: 0, ambiguousCount: 0 };
  ck('自动判定：能修稿判 revise / 失效稿判 replace',
    typeof az.decideDraftTreatment === 'function'
    && az.classifyDraftTreatment('seeded', cOK).treatment === 'revise'
    && az.classifyDraftTreatment('seeded', cBad).treatment === 'replace');
  const askSrc = fs.readFileSync(__filename, 'utf8');
  ck('自动判定环已接进 run（找稿→判定→修/撤分流，显式 plan 不覆盖）',
    /decideDraftTreatment\(foundDraft/.test(askSrc)
    && /treatment === 'revise'/.test(askSrc)
    && /if \(!existingPlan && !dispatchedTask\)[\s\S]{0,120}findDraftByTarget/.test(askSrc));

  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { run, resolveClaimSteps, declineReason, findDraftByTarget, uniquePlanRel: uniquePlanRel,
  extractClaimsFromAsk: extractClaimsFromAsk, autoClaimsFile: autoClaimsFile,
  deliverStatusOf: deliverStatusOf, selfCheck };

if(require.main===module){
  if(!process.argv.includes('--self-check'))console.log('用法：--self-check');
  else {const r=selfCheck();console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;}
}
