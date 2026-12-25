'use strict';

/**
 * 鲁班锁 · 开工落刀链（2026-11-20）
 *
 * 主人写「开工」/「开」且方案已交付绿：本件一次做完
 *   plan-gate --ready（须绿后才翻「已开刀」，禁止假相位锁死 --fill）
 *   文首 未开刀→已开刀（只改前 30 行状态行）
 *   凭据 draftSha 续签（仅允许因开工改相位）
 *   plan-cut --apply
 *
 * 不写第二套 apply；只编排现网命令。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const HEAD_LINES = 30;

function norm(rel) { return String(rel || '').replace(/\\/g, '/'); }
function abs(rel) { return path.isAbsolute(rel) ? rel : path.join(ROOT, norm(rel)); }

// 宿主读原件，写者只读写者站内本次核验摘要。站根沿用启动器的固定 ACL：管理员可写，写者只读。
// 路由摘要不是签名，信任来自受保护的目录。禁止用环境变量替换目录、指定文件路径或放宽原件核验。
const STATION_ROOT='C:\\ProgramData\\TenonRail-Writer';
const witnessHash=v=>require('node:crypto').createHash('sha256').update(JSON.stringify(v)).digest('hex');
function witnessPath(id) {
  if (process.platform!=='win32' || !/^[a-f0-9]{48}$/.test(id) ||
      fs.realpathSync(STATION_ROOT)!==STATION_ROOT) throw Error('复审单不属于默认写者站');
  return path.join(STATION_ROOT,'review-'+id+'.json');
}
// 宿主复读发生在本次落刀派发之前。只在同步核稿期间核对上一次写稿的交付事实，
// 不把交付运行号当落刀授权，也不允许命令行或环境指定交付凭据。
let hostDraft=null;
function matchesDelivery(rows,rec,{project,taskId,plan,sha,version,order}) {
  const impl=rec?.implementation;
  if (!impl?.runId || impl.project!==project || impl.taskId!==taskId || rec.plan!==plan ||
      rec.intentVersion!==version || rec.draftSha!==sha || rec.command!=='--deliver' ||
      rec.ok!==true || rec.exitCode!==0 || rec.writeDraftOk!==true || rec.deliverable!==true) return false;
  const same=r=>r.project===project && r.taskId===taskId;
  const accepted=rows.findLast(r=>r.kind==='draft-accepted' && (same(r) || r.plan===plan));
  if (!accepted || !same(accepted) || accepted.plan!==plan || accepted.runId!==impl.runId ||
      accepted.delivered!==true || !accepted.order || !order?.base || witnessHash(accepted.order)!==witnessHash(order) ||
      rows.some(r=>same(r) && r.kind==='skill-cancelled')) return false;
  const run=rows.filter(r=>r.runId===impl.runId);
  const end=run.filter(r=>['completed','failed','cancelled'].includes(r.kind));
  return run.every(same) && run.filter(r=>r.kind==='draft-accepted').length===1 &&
    end.length===1 && end[0].kind==='completed' && end[0].exitCode===0 &&
    end[0].intentId==='draft' && end[0].machine==='tenonrail-draft-machine' && run.indexOf(accepted)<run.indexOf(end[0]);
}
// 只认交付原稿、同步评审说明、开工翻面这三种原流程可实际产生的文本。
function deliveryVersions(committed,applied) {
  const sha=require('./tenonrail-deliver-receipt.cjs').shaOfText;
  const reviewed=require('./tenonrail-knife-review.cjs').withReviewTopics(committed);
  const versions=[sha(committed),sha(reviewed)];
  const lines=reviewed.replace(/\r\n/g,'\n').split('\n');
  const i=lines.slice(0,HEAD_LINES).findIndex(s=>/^状态：\s*未开刀/.test(s));
  if(i>=0) {
    lines[i]='状态：已开刀';
    const opened=lines.join('\n');
    versions.push(sha(opened));
    if(applied) {
      const {steps}=require('./tenonrail-knife-machine.cjs').parseLand(opened,[]);
      const pinned=require('./knife-parts/post-cut-cites.cjs').repin(opened,steps,ROOT,opened);
      const preview=require('./tenonrail-plan-exec-readback.cjs').previewExecReadback(pinned.text);
      if(!preview.ok)return [];
      versions.push(sha(preview.next));
    }
  }
  return [...new Set(versions)];
}
// 原刀已经落地时只核对历史交付，绝不把已失效的决定恢复为可写。
function appliedDelivery({bus,book,task,runId,proof,decisionDigest,order,version,change,root,bytes}) {
  const d=task.findLast(r=>r.kind==='decision-issued' || r.kind==='decision-invalidated');
  const end=task.find(r=>r.runId===runId && r.kind==='completed');
  if(d?.kind!=='decision-issued' || d.decisionDigest!==decisionDigest || d.intentVersion!==version ||
     d.base.git.head!==order.base || d.producer!=='draft' || proof.status!=='passed' ||
     !require('./tenonrail-first-evidence.cjs').registeredSuite(end.coverage,task,d))return false;
  const b=bus.baselineFor(runId,book);
  if(b.state!=='changed' || b.toolsChanged || b.intentVersion!==version || b.sha256!==d.base.sha256 ||
     b.changed.length!==1 || b.changed[0].file!==change.file || b.changed[0].original!==proof.original ||
     b.changed[0].sha256!==proof.candidate || b.before.git.changes.length)return false;
  const git=(...args)=>{
    const g=require('./tenonrail-project-git.cjs').gitAt(root,['--no-replace-objects',...args]);
    if(g.status!==0)throw Error('原刀提交不可读');
    return g.stdout;
  };
  const now=b.now.git;
  if(now.head===order.base){
    if(now.index!==b.before.git.index || now.changes.length!==1 ||
       now.changes[0].path!==change.file || now.changes[0].xy!==' M')return false;
  } else if(now.changes.length || git('show','-s','--format=%P',now.head).trim()!==order.base ||
      git('diff','--name-only',order.base,now.head).trim()!==change.file)return false;
  const original=git('show',order.base+':'+change.file);
  if(!change.before || original.split(change.before).length!==2 || bytes(original)!==proof.original ||
     bytes(original.replace(change.before,()=>change.after))!==proof.candidate)return false;
  const read=require('./tenonrail-draft-anchor-scope.cjs').projectReader(root);
  const known=new Map(d.reads.map(r=>[r.file,r.sha256]));
  if(known.get(change.file)!==proof.original)return false;
  known.set(change.file,proof.candidate);
  for(const [file,sha] of known)if(bytes(read(file))!==sha)return false;
  const dir=path.posix.dirname(change.file);
  return fs.readdirSync(path.join(root,dir)).every(f=>!/\.[cm]?js$/i.test(f) || known.has(path.posix.join(dir,f)));
}
// 收工后的只读核对。原稿、交付凭据、已入库正文及回放必须同源。结果不授予写权。
function deliveredStep(basis,draft,change) {
  const {plan,source}=draft || {};
  if(!/^docs\/wip\/_drafts\/[^/\\:\r\n\0]+\.md$/.test(plan || '') || !source)return null;
  const {project,taskId,version,order}=basis;
  const receipts=require('./tenonrail-deliver-receipt.cjs'),rec=receipts.read(plan);
  if(!rec?.implementation?.runId || fs.readFileSync(abs(plan),'utf8')!==source)return null;
  const bus=require('./tenonrail-console-bus.cjs'),book=bus.inspect();
  const task=book.rows.filter(r=>r.project===project && r.taskId===taskId);
  if(book.readError || book.damagedLines.length || task.some(r=>r.kind==='draft-superseded' && r.previousPlan===plan))
    return null;
  const runId=rec.implementation.runId;
  const history=bus.draftHistory(project,taskId,task);
  const applied=history?.current.code==='stale-baseline' && headOpened(source);
  if(!applied && history?.current.state!=='current')return null;
  const result=history.result(runId),proof=result?.adoption;
  const decisionDigest=result?.scope.decision?.decisionDigest;
  if(!decisionDigest || result.scope.version!==version || (!applied && decisionDigest!==history.current.decisionDigest) ||
     result.effects.length!==1 || result.effects[0]!==plan || result.exitCode!==0 ||
     result.parts.some(p=>p.status!=='passed') || proof?.file!==change.file ||
     proof.slots?.status!=='passed' || proof.replay?.status!=='passed')return null;
  const root=require('./tenonrail-paths.cjs').projectHome();
  const bytes=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  if(applied) {
    if(!appliedDelivery({bus,book,task,runId,proof,decisionDigest,order,version,change,root,bytes}))return null;
  } else {
    const text=require('./tenonrail-draft-anchor-scope.cjs').projectReader(root)(change.file);
    if(!change.before || text.split(change.before).length!==2 || bytes(text)!==proof.original ||
       bytes(text.replace(change.before,()=>change.after))!==proof.candidate)return null;
  }
  const git=(...args)=>spawnSync('git',['--no-replace-objects',...args],
    {cwd:ROOT,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,timeout:6000});
  const rev=applied?git('log','-1','--format=%H','--diff-filter=A','HEAD','--',plan).stdout.trim():'HEAD';
  if(applied && !/^[a-f0-9]{40,64}$/.test(rev))return null;
  const original=git('show',rev+':'+plan);
  if(original.status!==0)return null;
  const versions=deliveryVersions(original.stdout,applied),at=versions.indexOf(receipts.shaOfText(source));
  if(at<0 || (applied && (versions.length<4 || at!==versions.length-1 || !versions.slice(-2).includes(rec.draftSha))) ||
     !versions.slice(0,at+1).some(sha=>matchesDelivery(book.rows,rec,{project,taskId,plan,sha,version,order})))
    return null;
  return {runId,archive:proof.archive,replay:proof.replay.sha256,decisionDigest};
}

function hostDeliveryMatches(basis,identity) {
  if (!hostDraft || hostDraft.project!==basis.project || hostDraft.taskId!==basis.taskId) return false;
  const {project,taskId,plan,text}=hostDraft;
  const book=require('./tenonrail-console-bus.cjs').inspect();
  if(book.readError || book.damagedLines?.length)return false;
  const map=require('../tenonrail-intent-map.cjs'),receipt=require('./tenonrail-deliver-receipt.cjs');
  const current=map.revisions({project,taskId},book).at(-1);
  if(!current || current.version!==basis.version || fs.readFileSync(abs(plan),'utf8')!==text ||
     !matchesDelivery(book.rows,receipt.read(plan),{project,taskId,plan,sha:receipt.shaOfText(text),
       version:current.version,order:current.order}))return false;
  const blocks=map.reviewBlocks(text);
  if(blocks.length!==1 || blocks[0].pending.length || blocks[0].op==='write-new')return false;
  const {file,before,after}=blocks[0];
  return identity===map.digest([project,taskId,current.version,[{file,before,after}]]);
}
function prepareCutWitness(args,origin) {
  const writer=require('./tenonrail-writer.cjs');
  if (process.platform!=='win32' || path.relative(path.dirname(writer.LAUNCHER),STATION_ROOT)
      || writer.isWriter() || args[0]!=='落刀' || !args.includes('--exec')) return '';
  const plan=args.find(a=>/^docs\/wip\/_drafts\/[^/\\\r\n\0]+\.md$/.test(a));
  const taskId=args.find(a=>a.startsWith('--task-id='))?.slice(10);
  if (!plan || !taskId) return '';
  writer.checkSender();
  const project=require('./tenonrail-paths.cjs').currentProject().project;
  const text=fs.readFileSync(abs(plan),'utf8');
  if(!text.includes('<!-- tenonrail-intent '))return '';
  if (hostDraft) throw Error('宿主原稿复核不能嵌套');
  let proof;
  try {
    if(origin===writer.originFor(args) && !process.env.TENONRAIL_CONSOLE_RUNID &&
       args.filter(a=>a.startsWith('--task-id=')).length===1 && args.filter(a=>a.endsWith('.md')).length===1)
      hostDraft={project,taskId,plan,text};
    proof=require('../tenonrail-intent-map.cjs').assess(text,{project,taskId},plan);
  } finally { hostDraft=null; }
  if (!proof.checked || !proof.ok) throw Error('宿主开刀前原件复验未过 '+(proof.missing||[]).join('、'));
  const verified=proof.review?.facts?.find(f=>f.identity===proof.review.identity && f.receipt);
  if(!verified)return '';
  const id=require('node:crypto').randomBytes(24).toString('hex'),file=witnessPath(id);
  const witness={id,origin,project,taskId,plan,version:proof.version,identity:verified.identity,
    digest:verified.receipt,base:verified.base,head:verified.head,at:Date.now()};
  fs.writeFileSync(file,JSON.stringify(witness),{flag:'wx',flush:true});
  process.once('exit',()=>{try{fs.unlinkSync(file);}catch{ /* 不得续用，过期自动失效 */ }});
  return id;
}
function matchesCutWitness(w,packet,{id,origin,plan,project,taskId},now) {
  return !!(w && id && origin && w.id===id && w.origin===origin && w.plan===plan &&
    w.project===project && project===packet.project && w.taskId===taskId && taskId===packet.taskId &&
    w.version===packet.intentVersion && w.identity===packet.changeIdentity && !packet.exercise &&
    w.base===packet.base && w.head===packet.rounds?.at(-1)?.head && w.digest===witnessHash(packet) &&
    Number.isSafeInteger(w.at) && now>=w.at && now-w.at<600000);
}
function verifyCutWitness(packet) {
  try {
    const env=process.env,id=env.TENONRAIL_CUT_WITNESS,origin=env.TENONRAIL_CUT_ORIGIN;
    const os=require('node:os'),user=os.userInfo(),writer=require('./tenonrail-writer.cjs');
    if (!id || !writer.isWriter({USERNAME:user.username})) return false;
    const ctx=JSON.parse(env.TENONRAIL_DISPATCH_ACTION),taskId=ctx.taskId;
    const plan=ctx.args.find(a=>a.startsWith('docs/wip/_drafts/'));
    if (!plan || !taskId || ctx.machine!=='tenonrail-kickoff-cut') return false;
    const grant=require('./tenonrail-console-gate.cjs').verifyAction(ROOT,ctx.machine,ctx.args);
    if (!grant.ok || !grant.runId) return false;
    const file=witnessPath(id),st=fs.lstatSync(file);
    if (!st.isFile() || st.nlink!==1 || st.size>4096 || fs.realpathSync(file)!==file) return false;
    const w=JSON.parse(fs.readFileSync(file,'utf8')),project=require('./tenonrail-paths.cjs').currentProject().project;
    if (!matchesCutWitness(w,packet,{id,origin,project,taskId,plan},Date.now()))return false;
    // 同一开工派发会在路线、交付、相位翻转等多处复核。允许本派发复读，禁止第二个派发复用。
    const dir=path.join(user.homedir,'.tenonrail','review-claims'),claim=path.join(dir,id);
    fs.mkdirSync(dir,{recursive:true});
    try {fs.writeFileSync(claim,grant.runId,{flag:'wx'});}
    catch(e){if(e.code!=='EEXIST'||fs.readFileSync(claim,'utf8')!==grant.runId)return false;}
    return true;
  }catch{return false;}
}

function headOpened(md) {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < Math.min(HEAD_LINES, lines.length); i++) {
    if (/^状态：\s*已开刀/.test(lines[i])) return true;
    if (/^状态：\s*未开刀/.test(lines[i])) return false;
  }
  return false;
}

/** 只改文首状态行，禁止动正文里的「状态：」引文。 */
function flipToOpened(rel) {
  const file = abs(rel);
  if (!fs.existsSync(file)) return { ok: false, code: 2, why: '读不到稿 ' + norm(rel) };
  let src = fs.readFileSync(file, 'utf8');
  if (headOpened(src)) return { ok: true, changed: false, phase: 'already-opened' };
  const nl = src.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  let hit = false;
  for (let i = 0; i < Math.min(HEAD_LINES, lines.length); i++) {
    if (/^状态：\s*未开刀/.test(lines[i])) {
      lines[i] = '状态：已开刀';
      hit = true;
      break;
    }
  }
  if (!hit) {
    return { ok: false, code: 2, why: '文首 30 行内没有「状态：未开刀」行，不能开工落刀' };
  }
  const next = lines.join('\n');
  const out = nl === '\r\n' ? next.replace(/\n/g, '\r\n') : next;
  fs.writeFileSync(file, out, 'utf8');
  try {
    require('./tenonrail-machine-ledger.cjs').record(ROOT, 'kickoff-open', norm(rel));
  } catch (e) { /* pre-commit 兜底 */ }
  return { ok: true, changed: true, phase: 'flipped' };
}

/** ready 红且 apply 没跑：相位必须退回未开刀，否则 --fill 冻结、假已开刀锁死。 */
function flipToClosed(rel) {
  const file = abs(rel);
  if (!fs.existsSync(file)) return { ok: false, code: 2, why: '读不到稿 ' + norm(rel) };
  let src = fs.readFileSync(file, 'utf8');
  if (!headOpened(src)) return { ok: true, changed: false, phase: 'already-closed' };
  const nl = src.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  let hit = false;
  for (let i = 0; i < Math.min(HEAD_LINES, lines.length); i++) {
    if (/^状态：\s*已开刀/.test(lines[i])) {
      lines[i] = '状态：未开刀';
      hit = true;
      break;
    }
  }
  if (!hit) {
    return { ok: false, code: 2, why: '文首 30 行内没有「状态：已开刀」行，不能回翻' };
  }
  const next = lines.join('\n');
  const out = nl === '\r\n' ? next.replace(/\n/g, '\r\n') : next;
  fs.writeFileSync(file, out, 'utf8');
  try {
    require('./tenonrail-machine-ledger.cjs').record(ROOT, 'kickoff-unflip', norm(rel));
  } catch (e) { /* pre-commit 兜底 */ }
  return { ok: true, changed: true, phase: 'unflipped' };
}

/** 只给保持原施工正文的机器回写续签。 */
function refreshReceiptAfterKickoff(rel) {
  const receipts = require('./tenonrail-deliver-receipt.cjs');
  const verified = receipts.verify(rel);
  if (verified.ok) {
    if (verified.receipt.landBodySha) return { ok: true, note: '凭据已对齐' };
    receipts.write(rel, verified.receipt);
    const upgraded = receipts.verify(rel);
    return upgraded.ok && upgraded.receipt.landBodySha
      ? { ok: true, note: '原稿身份确认后已补正文凭据' }
      : { ok: false, code: 3, why: '原稿核对通过，但未能持久化正文凭据' };
  }
  const prior = receipts.read(rel);
  if (!prior || prior.exitCode !== 0 || prior.deliverable === false || !prior.landBodySha) {
    return { ok: false, code: 3, why: '缺完整的绿交付正文凭据，请先走写稿机交付' };
  }
  const renewed = receipts.resign(rel);
  return renewed.ok ? { ok: true, note: '凭据已续签' }
    : { ok: false, code: 3, why: renewed.why || '施工回写后凭据验不过' };
}

function spawnStep(script, args, label) {
  const r = spawnSync(process.execPath, [script].concat(args), {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 24 * 1024 * 1024,
    timeout: 900000,
    /* 2026-11-23：把「这一跑来自开工链」告诉子步。plan-cut 单跑（人手敲 --apply）没有三审三核/
       cut-guard/postflight 在链上，等于绕开刀的口子；所以它只认这个标记，否则拒绝（exit 7）。 */
    env: Object.assign({}, process.env, { TENONRAIL_VIA_KICKOFF: '1' }),
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  return { ok: r.status === 0, status: r.status, label: label, out: out };
}

function ensureWriteDeliver(rel) {
  /* 2026-11-20 实测：稿不存在时下面 fs.readFileSync 直接抛 ENOENT，整个开工链崩栈，
     连收工上报都走不到。这里先判存在，干净返回。 */
  if (!fs.existsSync(abs(rel))) {
    return { ok: false, code: 2, why: '读不到稿 ' + norm(rel) + '（路径对吗？）' };
  }
  const recMod = require('./tenonrail-deliver-receipt.cjs');
  const v0 = recMod.verify(rel);
  if (v0.ok) return { ok: true, note: '已有绿凭据' };
  /* 已开刀：产品树脏是落刀常态，不许为补凭据再跑 --deliver（会 treeGuard 红）。 */
  if (headOpened(fs.readFileSync(abs(rel), 'utf8'))) {
    const old = recMod.read(rel);
    if (old && old.exitCode === 0 && old.deliverable !== false) {
      return { ok: true, note: '已开刀，沿用交付凭据（略过树净交付）' };
    }
  }
  const d = spawnStep('scripts/tenonrail-draft-machine.cjs', ['--deliver', norm(rel)], 'deliver');
  if (!d.ok) {
    return { ok: false, code: d.status || 1, why: '写稿机 --deliver 未绿', out: d.out };
  }
  if (!recMod.verify(rel).ok) {
    return { ok: false, code: 3, why: 'deliver 打完仍无绿凭据' };
  }
  return { ok: true, note: '已补 deliver' };
}

function productKnifePlan(md) {
  return /## 落刀正文/.test(md) && /块\s*\d+\s*(?:（拍板\s*\d+\s*）)?\s*[：:]/.test(md) && /本刀产品文件清单/.test(md);
}

/**
 * @param {string} rel 稿路径
 * @param {{ skipReady?: boolean, skipReady?: boolean, forceProduct?: boolean, strictReview?: boolean, skipGuard?: boolean, skipCommit?: boolean }} opts
 */
function runKickoffCut(rel, opts) {
  opts = opts || {};
  if (opts.supervisor && opts.skipReady) {
    return {
      ok: false, code: 2,
      why: '监督方禁止 --skip-ready：正路须 plan-gate --ready 绿后再翻相位与 apply',
      steps: [],
    };
  }
  const steps = [];
  const plan = norm(rel);
  if (!plan) return { ok: false, code: 2, why: '缺稿路径', steps: steps };

  // 已入库的续验凭据没有产品写权。校验失效直接返回，不能补稿或退回 apply。
  try {
    const source=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || 'null');
    if(source?.cutReview!==undefined) {
      const {head,digest}=source.cutReview;
      if(opts.skipGuard || opts.skipReady || opts.skipCommit || opts.skipTest || source.cutScope!==undefined ||
          !require('./tenonrail-console-gate.cjs').verifyAction(ROOT,'tenonrail-kickoff-cut',source.args).ok ||
          !source.args.some(arg=>norm(arg.replace(/^--plan=/,''))===plan) ||
          require('./tenonrail-knife-batch.cjs').queued(require('./tenonrail-paths.cjs').projectHome()) ||
          require('./tenonrail-knife-route.cjs').pendingSplitCommit(plan)!==head ||
          require('../tenonrail-chain-run.cjs').signedCutReview(ROOT,source.args,source.taskId,head)!==digest)
        throw Error('原任务、稿件、产品提交或检查范围不符');
      steps.push({id:'resume-product-commit',ok:true,note:'仅续验已落产品提交 '+head});
      return finishApplied(plan,opts,steps,{ok:true,out:'复用本稿产品提交 '+head},head);
    }
  } catch(error) {return {ok:false,code:7,why:'不能续验原提交 '+error.message,steps};}

  let s = ensureWriteDeliver(plan);
  steps.push({ id: 'deliver', ok: s.ok, note: s.note || s.why });
  if (!s.ok) {
    const why = String(s.why || '');
    const hint = /deliver|交付|写成稿|写完门/.test(why)
      ? '写稿机未齐：落刀机不补稿。先 node scripts/tenonrail-draft-machine.cjs --fill/--deliver <稿>'
      : why;
    return Object.assign({ steps: steps, why: hint }, s);
  }

  const route = require('./tenonrail-knife-route.cjs');
  const resumeHead = route.pendingSplitCommit(plan);
  // 开工前的路由检查与这里之间，任务、稿、工作树或产品 HEAD 可能变化。
  // 拆仓已落的稿不得因复验失败退回 apply。旧账缺提交号也只能由 pendingSplitCommit 重新核实。
  const home = require('./tenonrail-paths.cjs').projectHome();
  let batch;
  try {
    const source=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION || 'null');
    if(home && require('./tenonrail-knife-batch.cjs').queued(home)) {
      batch=source?.machine==='tenonrail-kickoff-cut' && route.pendingBatch(plan,source.taskId);
      if(!batch || resumeHead)throw Error('在途批次不属于当前任务，或已经存在产品提交');
      steps.push({id:'resume-product-batch',ok:true,
        note:'本批次 '+batch.total+' 件，已换入 '+batch.landed+' 件，已记账 '+batch.recorded+' 件'});
    }
  } catch(error) {
    return {ok:false,code:7,why:'不能确认原批次，保留现场 '+error.message,steps};
  }
  if (!resumeHead && !batch && (!home || path.resolve(home)!==path.resolve(ROOT))
      && blockProductReplay(plan, route, require('./tenonrail-work-report.cjs').read({machine:'kickoff'}))) {
    try {
      if(home && route.appliedOf(plan) && pendingReceipt(plan,home,require('./tenonrail-work-report.cjs').read({machine:'kickoff'}))){
        const receipt=refreshReceiptAfterKickoff(plan);
        steps.push({id:'receipt-before-commit',ok:receipt.ok,note:receipt.note||receipt.why});
        if(!receipt.ok)return {...receipt,steps};
        return finishApplied(plan,opts,steps,{ok:true,out:'复验原提交及落盘全文一致，仅补入库和复验'},'');
      }
    } catch(error) {return {ok:false,code:7,why:'原刀续验失败 '+error.message,steps};}
    const why='产品已落刀，未取得同任务、同稿、同提交的复验凭据，禁止重放 apply';
    steps.push({id:'resume-product-commit',ok:false,note:why});
    return {ok:false,code:7,why,steps};
  }
  if (resumeHead) {
    steps.push({id:'resume-product-commit',ok:true,note:'产品提交、原任务和交付摘要已核实 '+resumeHead});
    return finishApplied(plan,opts,steps,{ok:true,out:'复用本稿产品提交 '+resumeHead},resumeHead);
  }
  const originalReceipt = refreshReceiptAfterKickoff(plan);
  if (!originalReceipt.ok) return { steps, ...originalReceipt };

  const sync = require('./tenonrail-knife-review.cjs').syncPreReview(ROOT, plan);
  /* 2026-12-07：审结落盘。规格要求「审结由开刀的 AI 写」，但 docs/wip 根目录只有特权进程写得进去
     （直写者按政策拒、裸进程 EPERM、写稿机只写 _drafts）。开工链正是那个特权进程，所以挂这里。
     只在给了 TENONRAIL_KNIFE_REVIEW_FROM 时动作，没给则行为完全不变。 */
  const reviewFrom = String((opts && opts.reviewFrom) || process.env.TENONRAIL_KNIFE_REVIEW_FROM || '').trim();
  if (reviewFrom) {
    try {
      const text = require('fs').readFileSync(reviewFrom, 'utf8');
      const w = require('./tenonrail-knife-review.cjs').writeReviewFile(ROOT, plan, text);
      steps.push({ id: 'review-write', ok: !!w.ok,
        note: w.ok ? ('审结已落盘 ' + w.rel + '（' + w.bytes + ' 字节）') : (w.why || '未落盘') });
      if (!w.ok && opts.strictReview) return { ok: false, code: 1, why: '审结落盘未过：' + (w.why || ''), steps: steps };
    } catch (eW) {
      steps.push({ id: 'review-write', ok: false, note: '审结落盘异常：' + ((eW && eW.message) || eW) });
    }
  }
  steps.push({ id: 'review-sync', ok: sync.ok, note: sync.ok ? '审结已同步' : (sync.fails || []).slice(0, 2).join('；') });
  if (!sync.ok && opts.strictReview) {
    return { ok: false, code: 1, why: '审结同步未绿', steps: steps };
  }
  /* 2026-11-23（D1 批3 实测死锁）：review-sync 会往稿里补「对抗项」一节（快稿骨架没有它），
     稿的 sha 因此变了 ⇒ 上面盖的凭据作废 ⇒ apply 判「稿在交付后又被改动」，而 --deliver 又因
     六项未全绿盖不出新凭据，于是永远落不了刀。这里在同步之后**再签一次**凭据（只续签同一份稿，
     不改交付结论），顺序反了才会锁死。 */
  const s2 = refreshReceiptAfterKickoff(plan);
  if (s2 && s2.ok === false) {
    steps.push({ id: 'receipt-after-sync', ok: false, note: s2.note || s2.why });
    return Object.assign({ steps: steps }, s2);
  }
  if (s2 && s2.note) steps.push({ id: 'receipt-after-sync', ok: true, note: s2.note });

  let readyOk = true;
  if (!opts.skipReady) {
    const rd = spawnStep('scripts/tenonrail-plan-gate.cjs', ['--ready', plan], 'ready');
    readyOk = rd.ok;
    steps.push({ id: 'ready', ok: rd.ok, note: rd.ok ? '双门可开工' : 'ready 红（全仓闸）' });
    if (!rd.ok && !opts.forceProduct && !productKnifePlan(fs.readFileSync(abs(plan), 'utf8'))) {
      if (headOpened(fs.readFileSync(abs(plan), 'utf8'))) {
        const u = flipToClosed(plan);
        steps.push({ id: 'unflip-phase', ok: u.ok, note: u.phase || u.why });
      }
      return { ok: false, code: rd.status || 1, why: 'plan-gate --ready 未绿', steps: steps, out: rd.out };
    }
    if (!rd.ok && (opts.forceProduct || productKnifePlan(fs.readFileSync(abs(plan), 'utf8')))) {
      steps[steps.length - 1].note = 'ready 红，产品刀带落刀正文继续 apply（发版前仍须守卫绿）';
    }
  }

  const mdKick = fs.readFileSync(abs(plan), 'utf8');
  const allowRedReady = !readyOk
    && (opts.forceProduct || productKnifePlan(mdKick));
  if (!opts.skipReady && !readyOk && !allowRedReady) {
    return { ok: false, code: 1, why: 'plan-gate --ready 未绿', steps: steps };
  }

  s = flipToOpened(plan);
  steps.push({ id: 'flip-phase', ok: s.ok, note: s.phase || s.why });
  if (!s.ok) return Object.assign({ steps: steps }, s);

  s = refreshReceiptAfterKickoff(plan);
  steps.push({ id: 'receipt', ok: s.ok, note: s.note || s.why });
  if (!s.ok) return Object.assign({ steps: steps }, s);

  const ap = spawnStep('scripts/tenonrail-plan-cut.cjs', ['--apply', plan], 'apply');
  steps.push({ id: 'apply', ok: ap.ok, note: ap.ok ? '产品已落' : 'apply 红' });
  if (!ap.ok) {
    // 即便两份产品字节已经就位，缺一份账也不能进入已落放行或提交。
    if(home && require('./tenonrail-knife-batch.cjs').queued(home)) {
      return {ok:false,code:ap.status || 1,why:'多文件批次未完成，限原任务恢复',steps,out:ap.out};
    }
    /* 2026-11-28 落刀逃生口（主人令）：刀已落完、修改无误、测试绿，只是稿/流程卡住 ⇒ 直接放行，
       不再在 apply 重放上空转。逃生口只认客观事实（三件齐），不是绕过闸：
       cut-guard／ready／本刀套件仍照跑，这里只跳过「apply 重放」这一步。 */
    let esc = null;
    try { esc = require('./tenonrail-landed-escape.cjs').check(plan, {}); } catch (eEsc) { esc = { ok: false, detail: String(eEsc && eEsc.message || eEsc) }; }
    if (esc && esc.ok) {
      const escRec = require('./tenonrail-landed-escape.cjs');
      /* 后门（主人 2026-11-28 令）：卡点只在稿时，由逃生口零件用标准格式一次性刷稿——
         禁止手改、仅限逃生口开启、仅限此场景。刷成功就重跑 apply（稿已能过），
         刷不动（已是标准格式/无块可刷）才退回"跳过重放"放行。 */
      let rp = null;
      try { rp = escRec.repair(plan, {evidence:esc}); } catch (eRp) { rp = { ok: false, changed: false, why: String(eRp && eRp.message || eRp) }; }
      if (rp && rp.ok && rp.changed) {
        steps.push({ id: 'landed-escape-repair', ok: true, note: '逃生口后门刷稿：' + rp.why });
        const ap2 = spawnStep('scripts/tenonrail-plan-cut.cjs', ['--apply', plan], 'apply-after-repair');
        if (ap2.ok) {
          ap.ok = true;
          steps.push({ id: 'apply-after-repair', ok: true, note: '重跑 apply 绿（稿已刷成能过的标准格式）' });
        } else {
          if(escRec.recordEscape(plan,'repair-still-red',esc)!==true){
            return {ok:false,code:1,why:'复核已过，重跑仍红的事件账未签收',steps};
          }
          steps.push({ id: 'landed-escape', ok: true, note: '刷稿后 apply 仍红，但逃生口三件齐，跳过重放：' + esc.detail });
        }
      } else {
        if(rp?.changed) return {ok:false,code:1,why:rp.why||'刷稿已写入，事件账未签收',steps};
        if(escRec.recordEscape(plan,'pass',esc)!==true){
          return {ok:false,code:1,why:'复核通过事件账未签收',steps};
        }
        steps.push({ id: 'landed-escape', ok: true, note: '逃生口放行（未刷稿：' + (rp && rp.why || '无块可刷') + '）：' + esc.detail });
      }
      /* 放行后不 return：继续 exec-readback → commit → guard → test。 */
    } else {
      return {
        ok: false, code: ap.status || 1,
        why: 'plan-cut --apply 未绿，且落刀逃生口不放行：' + (esc && esc.detail || '三件未齐'),
        steps: steps, out: ap.out, escape: esc,
      };
    }
  }

  const rb = require('./tenonrail-plan-exec-readback.cjs').syncExecReadback(plan);
  steps.push({ id: 'exec-readback', ok: rb.ok, note: rb.ok ? (rb.changed ? '执行记录已回写' : '执行记录已齐') : rb.why });
  if (!rb.ok) {
    return { ok: false, code: 1, why: rb.why || '执行记录回写失败', steps: steps };
  }
  try {
    require('./tenonrail-plan-post-cut-cites.cjs').patchPostCutArgs(plan);
  } catch (ePatch) { /* 论证补锚失败不吞 apply */ }

  const finalReceipt = refreshReceiptAfterKickoff(plan);
  steps.push({ id: 'receipt-before-commit', ok: finalReceipt.ok, note: finalReceipt.note || finalReceipt.why });
  if (!finalReceipt.ok) {
    return { ok: false, code: finalReceipt.code || 3, why: finalReceipt.why, steps: steps };
  }

  return finishApplied(plan,opts,steps,ap,'');
}

// 只续交付凭据写回失败的同一刀。使用原提交在内存重演，禁止再次运行 apply。
function stoppedReceipt(plan,rows) {
  const prior=rows.findLast(r=>r.recovery?.draft===plan);
  const rec=prior?.recovery;
  if(!rec || prior.ok || rec.state!=='cut-stopped' || rec.step!=='receipt-before-commit' ||
     rec.commit || !rec.consoleRunId)return null;
  return rec;
}
function pendingReceipt(plan,home,rows) {
  const rec=stoppedReceipt(plan,rows);
  if(!rec)return false;
  const ctx=JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION||'null');
  if(ctx?.machine!=='tenonrail-kickoff-cut'||!ctx.taskId||!ctx.cutScope||!ctx.args.includes(plan)||
     !require('./tenonrail-console-gate.cjs').verifyAction(ROOT,ctx.machine,ctx.args).ok)return false;
  return sameAppliedReceipt(plan,home,ctx.taskId,rec);
}
// 只读分流。真正续接仍须在开工口重新验证派发、产品及原提交。
function canResumeReceipt(plan,taskId,runId) {
  const home=require('./tenonrail-paths.cjs').projectHome();
  const rec=stoppedReceipt(plan,require('./tenonrail-work-report.cjs').read({machine:'kickoff'}));
  return !!(home && rec && rec.consoleRunId===runId && sameAppliedReceipt(plan,home,taskId,rec));
}
function sameAppliedReceipt(plan,home,taskId,rec,committed) {
  const project=require('./tenonrail-paths.cjs').currentProject()?.project;
  const log=require('./tenonrail-console-bus.cjs').inspect();
  if(!project || log.readError || log.damagedLines.length)return false;
  const own=log.rows.filter(r=>r.project===project&&r.taskId===taskId);
  const accepted=own.findLast(r=>r.kind==='draft-accepted');
  if(!accepted?.delivered || accepted.plan!==plan || own.some(r=>r.kind==='skill-cancelled') ||
     !own.some(r=>r.kind==='failed'&&r.intentId==='cut'&&r.runId===rec.consoleRunId&&r.at>=accepted.at))return false;
  const md=fs.readFileSync(abs(plan),'utf8'),map=require('../tenonrail-intent-map.cjs');
  const basis=map.draftBasis(md,{project,taskId},plan);
  const engine=require('./tenonrail-knife-machine.cjs'),files=engine.productFiles(md);
  const git=(...args)=>{
    const r=require('./tenonrail-project-git.cjs').gitAt(home,['--no-replace-objects',...args]);
    if(r.status!==0)throw Error('原提交不可读');
    return r.stdout;
  };
  const base=basis.order?.base;
  if(!files.length || !base || (committed || base)!==git('rev-parse','HEAD').trim() ||
     accepted.order?.base!==base || git('diff','--cached','--name-only','--',...files))return false;
  if(committed && (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(committed) || base!==git('show','-s','--format=%P',committed).trim() ||
      !sameNames(files,git('diff','--no-renames','--name-only','-z',base,committed,'--').split('\0').filter(Boolean))))return false;
  const read=require('./tenonrail-draft-anchor-scope.cjs').projectReader(home);
  const before=new Map(files.map(f=>[f,git('show',basis.order.base+':'+f).replace(/\r\n/g,'\n')]));
  const {products}=engine.replayReplacements(md,before,basis.order.productDirs);
  return products.size===files.length && files.every(f=>{
    const current=read(f),expected=products.get(f);
    return expected!==before.get(f) && typeof expected==='string' &&
      (!committed || git('show',committed+':'+f)===expected) &&
      (current===expected || current===expected.replace(/\n/g,'\r\n'));
  });
}

function blockProductReplay(plan, route, rows) {
  if (route.appliedOf(plan)) return true;
  const last=rows.findLast(row=>row.recovery?.draft===plan);
  return !!(last && !last.ok && last.recovery.state==='cut-stopped'
    && (last.recovery.commit || ['commit','cut-guard','resume-product-commit'].includes(last.recovery.step)));
}

// 本刀复验仅消费已入库产品。重入复用同一提交，不能用前一刀的绿或模拟器跳过来证明。
function sameNames(a,b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length!==b.length) return false;
  const keys=new Set(b);
  return new Set(a).size===a.length && a.every(n=>keys.has(n));
}
const commitId=s=>/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(s);
const localName=n=>/^local\/[\w-][\w.-]*$/.test(n);
function cutSuites(sync,declared,hearts) {
  const names=new Set([...declared,...hearts]);
  if (names.size) names.add('local/registry-sync');
  if ([...names].some(n=>n.endsWith('-heart'))) {
    names.add('local/heart-anchor-fresh');
    names.add('local/heart-drift');
  }
  if (sync.contractInput) for(const n of ['dep-graph','domain-intra-cycle','contract-registry']) names.add('local/'+n);
  for(const name of sync.dependencyDomains) names.add('local/domain-deps-'+name);
  if (sync.versionLists) for(const n of ['version-lists-single-source','version-lists-recursion']) names.add('local/'+n);
  return [...names].sort();
}

function validateCutEvidence(e,productSha) {
  try {
    const s=e?.sync;
    if (!commitId(productSha) || e?.version!==1 || e.verified!==true || e.productSha!==productSha || e.failures || e.causes
        || !commitId(e.machineSha) || s?.version!==1 || s.complete!==true || (s.stage && s.stage!=='verified') || s.productSha!==productSha
        || !Array.isArray(s.files) || !s.files.length || new Set(s.files).size!==s.files.length || !s.files.every(f=>typeof f==='string' && f && norm(f)===f
          && !path.isAbsolute(f) && !f.split('/').includes('..') && !/[\r\n\0]/.test(f))
        || (s.qualityHash!==null && !/^[0-9a-f]{16}$/.test(s.qualityHash))
        || s.contractInput!==(require('./tenonrail-machine-scope.cjs').contractInputs(s.files).length>0)
        || s.versionLists!==s.files.some(f=>/^content\/version-lists\/[^/]+\.php$/.test(f))
        || !sameNames(s.dependencyDomains,require('../tenonrail-domain-deps.cjs').affectedDomains(s.files))
        || !s.contractFiles.every(f=>s.contractInput && /^regression\/domains\/[\w-]+\/contracts\.json$/.test(f))
        || !s.dependencyFiles.every(f=>s.dependencyDomains.some(n=>f==='regression/domains/'+n+'/deps.json'))
        || !s.heartCommits.every(c=>commitId(c.sha) && /^regression\/local\/[\w.-]+-heart\.cjs$/.test(c.path)
          && e.hearts.includes('local/'+path.basename(c.path,'.cjs')))
        || !Array.isArray(e.declared) || !Array.isArray(e.hearts) || !e.declared.every(localName) || !e.hearts.every(n=>localName(n) && n.endsWith('-heart'))
        || !sameNames(e.suites,cutSuites(s,e.declared,e.hearts))
        || !sameNames(e.suites,Object.keys(e.assertions))) return false;
    if (!e.suites.length) return e.emptyReason==='no-affected-suites' && e.receiptId===null
      && !s.files.some(f=>/\.(js|css)$/i.test(f));
    return /^[a-f0-9]{32}$/.test(e.receiptId) && !e.emptyReason
      && e.suites.every(n=>Number.isSafeInteger(e.assertions[n]) && e.assertions[n]>0);
  } catch { return false; }
}

function verifyCutEvidence(plan,cm) {
  const {gitAt,gitTargetEnv}=require('./tenonrail-project-git.cjs');
  const paths=require('./tenonrail-paths.cjs');
  const sync=cm.sync, productSha=cm.productSha;
  const e={version:1,productSha,sync,verified:false,receiptId:null,assertions:{}};
  const git=(cwd,args,empty=false)=>{
    const r=gitAt(cwd,args);
    if (empty && r.status===1 && !r.stdout && !r.stderr) return '';
    if (r.status!==0) throw Error('本刀取证失败 '+args[0]);
    return r.stdout;
  };
  const head=cwd=>git(cwd,['rev-parse','HEAD']).trim();
  try {
    const project=paths.currentProject(), home=paths.projectHome();
    if (!project?.takenOver || !home || path.relative(fs.realpathSync(home),fs.realpathSync(project.projectHome))
        || !path.relative(ROOT,home) || process.env.TENONRAIL_SHIP_READ_ROOT || process.env.TENONRAIL_CLEAN_VERIFY_ROOT
        || (process.env.TENONRAIL_ROOT && path.relative(process.env.TENONRAIL_ROOT,ROOT))) throw Error('本刀读根与登记不符');
    if (!commitId(productSha) || sync?.complete!==true || sync.productSha!==productSha || head(home)!==productSha)
      throw Error('本刀未取得同一产品提交的同步回执');
    const files=git(home,['diff-tree','--root','--no-commit-id','--no-renames','--name-only','-r','-z',productSha]).split('\0').filter(Boolean);
    if (!files.length || !sameNames(files,sync.files)) throw Error('产品提交与本刀同步范围不一致');
    const sha=e.machineSha=head(ROOT);
    if (cm.sha && !sha.startsWith(cm.sha)) throw Error('本刀机器提交已变');
    const md=git(ROOT,['show',sha+':'+norm(plan)]);
    const own=/^##\s*自测回归[^\n]*\n([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(md)?.[1] || '';
    const local=rel=>'local/'+path.basename(rel,'.cjs');
    const gates=require('./tenonrail-plan-cut-guard.cjs').parseGateList(md).filter(f=>/^regression\/local\/[\w.-]+-heart\.cjs$/.test(f));
    e.declared=[...new Set(gates.concat(own.match(/regression\/local\/[\w.-]+\.cjs/g)||[]).map(local))].sort();
    const matches=git(ROOT,['grep','-zlF',...files.flatMap(f=>['-e',"'"+f+"'",'-e','"'+f+'"','-e',f+':']),
      sha,'--','regression/local/*-heart.cjs'],true);
    const labels=require('../../regression/lib/suite-labels.cjs').loadSuiteLabels(ROOT);
    const recorded=Object.keys(labels).filter(n=>/-heart(?:\.cjs)?$/.test(n)
      && labels[n]?.reads?.some(read=>files.includes(norm(read))));
    e.hearts=[...new Set(matches.split('\0').filter(Boolean).concat(recorded).map(local))].sort();
    for (const heart of sync.heartCommits) {
      if (!commitId(heart.sha) || !e.hearts.includes(local(heart.path))) throw Error('正锁回执缺本刀来源');
      git(ROOT,['merge-base','--is-ancestor',heart.sha,sha]);
      git(ROOT,['--literal-pathspecs','diff','--quiet',heart.sha,sha,'--',heart.path]);
    }
    e.suites=cutSuites(sync,e.declared,e.hearts);
    const machineInputs=[plan,'regression/run.cjs','regression/lib','regression/suite-labels.json','regression/ci-subset.json','regression/local/*-heart.cjs',
      'scripts/lib/tenonrail-kickoff-cut.cjs','scripts/lib/tenonrail-plan-commit.cjs','scripts/lib/tenonrail-machine-scope.cjs',
      'scripts/tenonrail-domain-deps.cjs','scripts/tenonrail-dep-graph.cjs','scripts/lib/tenonrail-version-lists.cjs',
      'regression/domains/*/contracts.json','regression/domains/*/deps*.json','regression/domains/path-map.json',
      'regression/domains/dep-baseline.json','regression/domains/intra-domain-baseline.json',
      'regression/manifests/version-lists-compat.json',...e.suites.map(name=>'regression/'+name+'.cjs')];
    const verify=()=>{
      const current=paths.currentProject();
      if (!current?.takenOver || current.project!==project.project || path.relative(fs.realpathSync(home),fs.realpathSync(current.projectHome)))
        throw Error('本刀复验项目登记已变');
      const status=['status','--porcelain','--no-renames','--untracked-files=all','-z','--'];
      const productInputs=sync.contractInput || sync.versionLists ? [...files,'content'] : files;
      if (head(home)!==productSha || head(ROOT)!==sha || git(ROOT,[...status,...machineInputs])
          || git(home,['--literal-pathspecs',...status,...productInputs]))
        throw Error('本刀复验提交或判据输入已变');
    };
    verify();
    if (!e.suites.length) e.emptyReason='no-affected-suites';
    else {
      if (!e.suites.every(localName)) throw Error('本刀点名出现非法套件');
      e.receiptId=require('node:crypto').randomBytes(16).toString('hex');
      const env={...gitTargetEnv(),TENONRAIL_PROJECT:project.project,TENONRAIL_PROJECT_HOME:home,TENONRAIL_ARCHON_HOME:ROOT,
        TENONRAIL_QUIET:'1',TENONRAIL_CLEAN_CHUNK_RECEIPT:e.receiptId};
      const r=spawnSync(process.execPath,['regression/run.cjs','local','--only='+e.suites.join(',')],
        {cwd:ROOT,encoding:'utf8',env,windowsHide:true,timeout:180000,maxBuffer:16*1024*1024});
      const out=r.stdout || '';
      const {chunkProof,firstFailureLines}=require('../tenonrail-ci-clean-smoke.cjs');
      // 部分在册套件回执用裸名，按本次实际执行名核对原始回执，封账时统一带 local/。
      const listed=[];
      for (const row of out.matchAll(/^\[regression\] suite asserts=(\d+): (.+)$/gm)) {
        const name=row[2].startsWith('local/') ? row[2] : 'local/'+row[2];
        if (!localName(name) || Object.hasOwn(e.assertions,name)) throw Error('点名回执重复或名称无效 '+row[2]);
        e.assertions[name]=Number(row[1]);
        listed.push(row[2]);
      }
      const proof=chunkProof(out,e.receiptId,listed,r.status);
      if (!proof || !sameNames(e.suites,Object.keys(e.assertions)) || (out.match(/^TENONRAIL_REGRESSION_RESULT=/gm)||[]).length!==1)
        throw Error('点名回执缺失、重复或错单 '+String(r.error?.message || r.stderr || '').slice(-300));
      if (proof.failures.length) {
        verify();
        if (!validateCutEvidence({...e,verified:true},productSha)) throw Error('红项与本刀点名或同步范围不一致');
        const details=firstFailureLines(out,proof.failures);
        const canonical=n=>n.startsWith('local/') ? n : 'local/'+n;
        e.failures=proof.failures.map(canonical);
        e.causes=Object.fromEntries(proof.failures.map(n=>[canonical(n),details.get(n)||[]]));
        throw Error('本刀点名红 '+e.failures.join(',')+' '+Object.values(e.causes).flat().join('；').slice(0,600));
      }
    }
    verify();
    if (!validateCutEvidence({...e,verified:true},productSha)) throw Error('本刀复验缺少应测项目、断言或有效同步凭据');
    e.verified=true;
    return {id:'cut-evidence',ok:true,note:e.suites.length?'按实物点名复验 '+e.suites.length+' 把':'核对实物无关联套件',evidence:e};
  } catch(error) {
    return {id:'cut-evidence',ok:false,note:'本刀复验未闭合：'+error.message,evidence:e};
  }
}

// 一次受限交接。旧生成锁与本稿断言分开，进化机必须证明前后实物、逐锁撤回及入库。
// 再跑相同范围，失败保留第一次和第二次的证据，绝不递归改写。
function settleCutEvidence(plan,cm,knifeTestVerified,verify=verifyCutEvidence,
    repair=input=>require('../tenonrail-evolution-machine.cjs').repairCutHearts(input)) {
  const first=verify(plan,cm), e=first.evidence;
  if (first.ok || !knifeTestVerified || !e?.failures?.length
      || !e.failures.some(n=>e.hearts.includes(n))
      || !e.failures.every(n=>n==='local/heart-drift' || (e.hearts.includes(n) && !e.declared.includes(n)))) return first;
  try {
    const fixed=repair({plan,commit:cm.productSha,checked:first,knifeTestVerified});
    const locks=e.failures.filter(n=>n!=='local/heart-drift').map(n=>'regression/'+n+'.cjs');
    if (!fixed?.ok || !commitId(fixed.sha) || fixed.before!==e.machineSha || fixed.sha===e.machineSha
        || fixed.productSha!==cm.productSha || fixed.receiptId!==e.receiptId || !fixed.cutRunId
        || !sameNames(fixed.files,locks)) throw Error('进化回执与本刀、原点名或提交不符');
    // 每条旧原文增加一条反证，数量由隔离组合复验实读。其余断言必须原数通过。
    const paired=[...new Set([...e.failures,'local/heart-drift'])];
    if (!sameNames(paired,Object.keys(fixed.afterAssertions || {}))
        || !paired.every(n=>fixed.afterAssertions[n]===e.assertions[n]+(n==='local/heart-drift'?0:e.causes[n].length)))
      throw Error('旧锁隔离复验未证明每条原文的反证');
    const next=verify(plan,{...cm,sha:fixed.sha});
    const after=next.evidence;
    const history={...fixed,failures:e.failures,causes:e.causes};
    if (!next.ok) return {...next,evidence:{...after,repair:history}};
    if (!validateCutEvidence(after,cm.productSha) || after.machineSha!==fixed.sha || after.receiptId===e.receiptId
        || !sameNames(after.suites,e.suites) || !sameNames(after.hearts,e.hearts) || !sameNames(after.declared,e.declared)
        || !after.suites.every(n=>after.assertions[n]===(fixed.afterAssertions[n] ?? e.assertions[n]))) throw Error('进化后复验范围、断言数或提交不符');
    return {...next,note:next.note+'，旧生成锁随本刀更新 '+locks.length+' 把',evidence:{...after,repair:history}};
  } catch (error) {
    return {...first,note:first.note+'；原文锁未接续 '+error.message};
  }
}

function finishApplied(plan,opts,steps,ap,resumeHead,
    commitAfterKnife = require('./tenonrail-plan-commit.cjs').commitAfterKnife) {
  let commitSha, committed;
  const expected=resumeHead ? {expectedProductSha:resumeHead} : {};
  if (resumeHead && opts.skipCommit) return {ok:false,code:7,why:'已落产品须补机器入库及正锁',steps};
  if (!opts.skipCommit) {
    // 重入也经 commitAfterKnife 复核产品、补质量基线和正锁，再提交机器稿。
    const cm = committed = commitAfterKnife(plan, expected);
    const productSha = resumeHead || cm.productSha;
    if (productSha && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(productSha)) commitSha='sha '+productSha;
    if (resumeHead && (cm.ok || cm.productSha) && cm.productSha!==resumeHead) {
      const why='产品提交在续接中发生变化';
      steps.push({id:'commit',ok:false,note:why});
      return {ok:false,code:7,why,steps,commitSha};
    }
    steps.push({
      id: 'commit',
      ok: cm.ok, ...(cm.sync?{sync:cm.sync}:{}),
      note: cm.skipped ? '无改动跳过' : (cm.ok ? ('sha ' + (cm.productSha || cm.sha || '')) : cm.why),
    });
    if (!cm.ok) {
      return { ok: false, code: cm.code || 1, why: cm.why || '入库失败', steps: steps, out: cm.out, commitSha };
    }
    commitSha = commitSha || steps[steps.length-1].note;
    try {
      const vc = require('../tenonrail-virus-clock.cjs');
      if (!vc.virusFresh(ROOT).ok) {
        const bump = spawnStep('scripts/tenonrail-virus-clock.cjs', ['--bump'], 'virus-bump');
        steps.push({ id:'virus-bump',ok:bump.ok,note:bump.ok ? '病毒库已 bump' : 'virus-bump 红' });
        if (!bump.ok) throw Error(bump.out || '病毒戳未更新');
        const cm2 = commitAfterKnife(plan, productSha ? {expectedProductSha:productSha} : {});
        if (!cm2.ok || cm2.skipped || !cm2.sha || (productSha && (cm2.productSha!==productSha || !cm2.sync?.complete))
            || !vc.virusFresh(ROOT).ok) {
          committed=cm2;
          throw Error(cm2.why || '病毒戳未入库、产品提交不一致或时钟仍旧');
        }
        committed={...cm,sha:cm2.sha};
        steps.push({id:'virus-commit',ok:true,note:'sha '+cm2.sha});
      }
    } catch (error) {
      const why='病毒库入库失败：'+error.message;
      steps.push({id:'commit',ok:false,note:why,...(committed?.sync?{sync:committed.sync}:{})});
      return {ok:false,code:7,why,steps,commitSha};
    }
  }

  if (!opts.skipGuard) {
    const guard = require('./tenonrail-plan-cut-guard.cjs').runCutGuard(plan);
    steps.push({ id: 'cut-guard', ok: guard.ok, note: guard.ok ? '守卫绿' : (guard.fails || []).slice(0, 2).join('；') });
    if (!guard.ok) {
      return {
        ok: false, code: 1, why: '开刀守卫未绿', steps: steps,
        commitSha,
        out: String(ap.out || '') + '\n' + (guard.fails || []).join('\n'),
      };
    }
  }

  /* 2026-11-23（主人令）：落刀末步=真跑模拟器；绿才「结案」，红可派生维修稿。 */
  let knifeTestVerified = false;
  if (!opts.skipTest) {
    const tester = require('./tenonrail-knife-tester.cjs').runKnifeTest(plan, {
      noStart: !!opts.emuNoStart,
      spawnRepair: opts.spawnRepair !== false,
    });
    knifeTestVerified = tester.ok === true && tester.closed === true;
    steps.push({
      id: 'knife-test',
      ok: tester.ok,
      note: tester.skipped ? '跳过测试' : (tester.closed ? '测试结案' : (tester.repairPlan ? ('红→' + tester.repairPlan) : '测试红')),
    });
    if (!tester.ok) {
      return {
        ok: false,
        code: tester.code || 5,
        why: tester.why || '落刀测试未过',
        steps: steps,
        commitSha,
        repairPlan: tester.repairPlan,
        ledger: tester.ledger,
        out: String(tester.out || '').slice(-2000),
      };
    }
  }

  if (committed && (committed.productSha || committed.sync || productKnifePlan(fs.readFileSync(abs(plan),'utf8')))) {
    if (!knifeTestVerified) {
      const why='本刀尚无结案刀测，禁止签发选测回执';
      steps.push({id:'cut-evidence',ok:false,note:why});
      return {ok:false,code:7,why,steps,commitSha};
    }
    const checked=settleCutEvidence(plan,committed,knifeTestVerified);
    steps.push(checked);
    if (!checked.ok) return {ok:false,code:7,why:checked.note,out:checked.note,steps,commitSha};
  }

  return {
    ok: true, code: 0, steps: steps, out: ap.out,
    commitSha,
    knifeTestClosed: !opts.skipTest,
    knifeTestVerified,
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const closed='状态：未开刀\n正文',opened='状态：已开刀\n正文';
  const stamp=require('./tenonrail-deliver-receipt.cjs').shaOfText;
  const sync=require('./tenonrail-knife-review.cjs').withReviewTopics;
  const versions=deliveryVersions(closed);
  pass('已提交的首稿仅回读原件、实际审结和开工翻面，不能改正文、增删说明或伪造相位',
    versions.length===3 && [closed,sync(closed),sync(opened)].every(s=>versions.includes(stamp(s))) &&
    sync(sync(closed))===sync(closed) && !versions.includes(stamp(sync(closed)+'X')) &&
    !versions.includes(stamp(sync(opened).replace('离线','额外'))) && !versions.includes(stamp(opened)) &&
    !deliveryVersions('\n'.repeat(30)+closed).includes(stamp(sync('\n'.repeat(30)+opened))));
  const key={project:'p',taskId:'t',plan:'a.md',sha:'s',version:'v',order:{base:'b'}};
  const implementation={project:'p',taskId:'t',runId:'draft1'};
  const delivery={implementation,plan:key.plan,intentVersion:'v',draftSha:'s',command:'--deliver',
    ok:true,exitCode:0,writeDraftOk:true,deliverable:true};
  const accepted={...implementation,kind:'draft-accepted',plan:key.plan,delivered:true,order:key.order};
  const done={...implementation,kind:'completed',intentId:'draft',machine:'tenonrail-draft-machine',exitCode:0};
  const rows=[accepted,done];
  pass('交付原件须同项目同任务同稿同版同正文，失败、撤销、换稿和重复终态不续用',
    matchesDelivery(rows,delivery,key) && !hostDeliveryMatches(key,'i') &&
    !matchesDelivery(rows,null,key) && !matchesDelivery(rows,{...delivery,deliverable:false},key) &&
    Object.keys(key).every(k=>!matchesDelivery(rows,delivery,{...key,[k]:'other'})) &&
    [[accepted],[done],[done,accepted],[accepted,{...done,kind:'failed'}],[accepted,{...done,exitCode:1}],
     [...rows,done],[...rows,{...implementation,kind:'skill-cancelled'}],
     [...rows,{...accepted,plan:'b.md',runId:'draft2'}]].every(rs=>!matchesDelivery(rs,delivery,key)));
  const packet={project:'p',taskId:'t',intentVersion:'v',changeIdentity:'i',base:'b',rounds:[{head:'h',receipt:'red'}]};
  const own={id:'n',origin:'o',project:'p',taskId:'t',plan:'a.md'};
  const witness={...own,version:'v',identity:'i',digest:witnessHash(packet),base:'b',head:'h',at:10};
  const match=(p=packet,a=own,time=11)=>matchesCutWitness(witness,p,a,time);
  pass('跨身份核验只认本任务本稿本次重投的完整复审包和有效时间窗',match() &&
    Object.keys(own).every(k=>!match(packet,{...own,[k]:'other'})) &&
    Object.keys(packet).every(k=>!match({...packet,[k]:'other'})) &&
    !match({...packet,exercise:true}) && !match(packet,own,9) && !match(packet,own,600010));
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-kick-'));
  const planRel = 'docs/wip/_drafts/kickoff-self.md';
  fs.mkdirSync(path.join(dir, 'docs', 'wip', '_drafts'), { recursive: true });
  const draft = [
    '# 自检',
    '文档版本：2026-11-20',
    '状态：未开刀',
    '写作成稿：齐',
    '交付：绿（--deliver write）',
    '## 落刀正文',
    '（空）',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'docs', 'wip', '_drafts', 'kickoff-self.md'), draft, 'utf8');
  const recMod = require('./tenonrail-deliver-receipt.cjs');
  const shaA = recMod.shaOf(path.join(dir,planRel));
  /* 自测在临时目录：改 ROOT 用法 → 直接测 flip + receipt */
  const flipOnly = (function () {
    const file = path.join(dir, planRel.split('/').join(path.sep));
    let src = fs.readFileSync(file, 'utf8');
    const lines = src.split('\n');
    lines[2] = '状态：已开刀';
    fs.writeFileSync(file, lines.join('\n'), 'utf8');
    return headOpened(fs.readFileSync(file, 'utf8'));
  })();
  pass('相位只认文首', flipOnly);
  pass('无真实中断记录不得复用提交', !require('./tenonrail-knife-route.cjs').pendingSplitCommit(planRel));
  pass('复用产品后仍须入库、过守卫并验刀', ['commitAfterKnife','runCutGuard','runKnifeTest'].every(n=>String(finishApplied).includes(n))
    && !String(finishApplied).includes('tenonrail-plan-cut.cjs'));
  const productSha='a'.repeat(40);
  const partial=finishApplied(planRel,{},[],{},'',()=>({ok:false,productSha,why:'正锁自证红'}));
  const report=require('./tenonrail-work-report.cjs').fromKickoff({...partial,plan:planRel,
    commitSha:/^sha ([a-f0-9]{7,64})$/i.exec(partial.commitSha || '')?.[1]});
  const noProof={appliedOf:()=>false};
  pass('未取得复验时，实物已落即拒绝重放，未开刀原稿不误拦',
    blockProductReplay(planRel,{appliedOf:()=>true},[]) && !blockProductReplay(planRel,noProof,[]));
  pass('正锁未过仍将产品提交传到 cut-stopped，不冒充机器入库成功',
    !partial.ok && report.recovery.state==='cut-stopped' && report.recovery.step==='commit'
    && report.recovery.commit===productSha && blockProductReplay(planRel,noProof,[report]) && !blockProductReplay('other.md',noProof,[report])
    && blockProductReplay(planRel,noProof,[{...report,recovery:{...report.recovery,commit:''}}]));
  const retry=finishApplied(planRel,{},[],{},productSha,(_,o)=>({ok:false,why:o.expectedProductSha===productSha?'原提交补锁仍红':'漏传'}));
  const other=finishApplied(planRel,{},[],{},productSha,()=>({ok:true,productSha:'b'.repeat(40)}));
  pass('补锁仍红保留同一提交，换头及跳过补锁均拒绝', !retry.ok && retry.why==='原提交补锁仍红'
    && retry.commitSha==='sha '+productSha && !other.ok && other.code===7 && other.commitSha===retry.commitSha
    && !finishApplied(planRel,{skipCommit:true},[],{},productSha).ok);
  const seal={version:1,complete:true,productSha,files:['content/css/player.css'],qualityHash:null,
    contractFiles:[],dependencyFiles:[],heartCommits:[],contractInput:false,dependencyDomains:[],versionLists:false};
  const sample=(sync,declared,hearts=[])=>{
    const suites=cutSuites(sync,declared,hearts);
    return {version:1,verified:true,productSha,machineSha:'c'.repeat(40),sync,declared,hearts,suites,
      assertions:Object.fromEntries(suites.map(s=>[s,1])),receiptId:'d'.repeat(32)};
  };
  const proof=sample(seal,['local/own-heart'],['local/old-heart']);
  const accepts=(value)=>validateCutEvidence(value,productSha);
  pass('按本刀与旧心脏选测，缺一、重复、零断言、错树、未闭合同步均拒绝',
    accepts(proof) && proof.suites.length===5 && proof.suites.includes('local/registry-sync') && proof.suites.every(n=>!accepts({...proof,suites:proof.suites.filter(v=>v!==n)}))
    && !accepts({...proof,suites:[...proof.suites,proof.suites[0]]}) && !accepts({...proof,verified:false})
    && !accepts({...proof,assertions:{...proof.assertions,'local/old-heart':0}})
    && !accepts({...proof,sync:{...seal,complete:false}}) && !validateCutEvidence(proof,'b'.repeat(40)));
  const trial=(names,change={},again=false,rollback=false)=>{
    let reads=0,writes=0;
    const ok={id:'cut-evidence',ok:true,evidence:proof};
    const fail={id:'cut-evidence',ok:false,evidence:{...proof,verified:false,failures:names,causes:{'local/old-heart':['缺旧原文']}}};
    const fixed={ok:true,sha:'a'.repeat(40),productSha,before:proof.machineSha,receiptId:proof.receiptId,
      files:['regression/local/old-heart.cjs'],cutRunId:'cut',afterAssertions:{'local/old-heart':2,'local/heart-drift':1},...change};
    const r=settleCutEvidence(planRel,{productSha},true,(_,c)=>{
      if (++reads===1 || again) return names.length ? fail : ok;
      return {...ok,evidence:{...proof,machineSha:c.sha,receiptId:'f'.repeat(32),assertions:{...proof.assertions,'local/old-heart':rollback?1:2}}};
    },()=>{writes++;return fixed});
    return [r.ok,reads,writes,!!r.evidence.repair].join('/');
  };
  const names=['local/old-heart','local/heart-drift'];
  pass('旧锁仅进化一次，重跑原范围，保留前后证据',trial([])==='true/1/0/false'
    && trial(names)==='true/2/1/true' && trial(names,{},true)==='false/2/1/true' && trial(names,{},false,true)==='false/2/1/false');
  pass('混红、本稿、串单和错写范围不签收',trial(names.concat('local/registry-sync'))==='false/1/0/false'
    && trial(['local/own-heart'])==='false/1/0/false'
    && [{afterAssertions:{}},{files:[]},{productSha:'b'.repeat(40)},{receiptId:''},{before:''}].every(x=>trial(names,x)==='false/1/1/false'));
  const listFiles=['content/version-lists/js-09-home.php'];
  const list=sample({...seal,files:listFiles,contractInput:true,versionLists:true,
    dependencyDomains:require('../tenonrail-domain-deps.cjs').affectedDomains(listFiles)},[]);
  pass('版本清单同时核对归属、图、契约与受影响的域内声明，不能少跑',
    accepts(list) && ['dep-graph','domain-intra-cycle','contract-registry','version-lists-recursion',
      'version-lists-single-source','domain-deps-home'].every(n=>list.suites.includes('local/'+n))
    && !accepts({...list,sync:{...list.sync,versionLists:false}})
    && !accepts({...list,sync:{...list.sync,dependencyDomains:[]}}));
  const empty={...sample({...seal,files:['content/images/a.png']},[]),receiptId:null,emptyReason:'no-affected-suites'};
  pass('无相关判据须有实物清单和空选依据，禁止空 --only',accepts(empty)
    && !accepts({...empty,sync:seal}) && !accepts({...empty,emptyReason:''}));
  const shaB = recMod.shaOf(path.join(dir, planRel.split('/').join(path.sep)));
  pass('flip 后 sha 变', !!shaA && !!shaB && shaA!==shaB);
  pass('runKickoffCut 导出', typeof runKickoffCut === 'function');
  pass('flipToOpened 导出', typeof flipToOpened === 'function');
  pass('flipToClosed 导出', typeof flipToClosed === 'function');
  pass('ready 红回翻写在 ready 失败枝', /unflip-phase/.test(fs.readFileSync(__filename, 'utf8')));
  /* 2026-11-28 根修：块头正则与机器产出 `块 N（拍板 M）：` 对齐。
     另两处消费端（tenonrail-knife-route.landBlocks / tenonrail-landed-escape.landBlocks）早前已放宽，
     这里是第三处、漏同步 ⇒ ready 红时带落刀正文的产品刀被误判成非产品刀、回翻相位并拒 apply。
     直接调函数测真值（行为级），不是源码字面锁：三种块头都认、无块头不认。 */
  const mkPlan = function (head) {
    return '## 落刀正文\n' + head + '`a.js`。原文：\n\n```\nx\n```\n\n换成：\n\n```\ny\n```\n\n本刀产品文件清单：a.js\n';
  };
  pass('productKnifePlan 认机器块头（拍板形态）', productKnifePlan(mkPlan('块 1（拍板 1）：')));
  pass('productKnifePlan 认老式块头（向后兼容）', productKnifePlan(mkPlan('块 1：')));
  pass('productKnifePlan 负向：无块头不认', !productKnifePlan('## 落刀正文\n（空）\n本刀产品文件清单：a.js\n'));
  return { ok: ok, lines: lines };
}

module.exports = {
  prepareCutWitness, verifyCutWitness, hostDeliveryMatches, deliveredStep, canResumeReceipt, sameAppliedReceipt,
  validateCutEvidence,
  runKickoffCut: runKickoffCut,
  flipToOpened: flipToOpened,
  flipToClosed: flipToClosed,
  refreshReceiptAfterKickoff: refreshReceiptAfterKickoff,
  ensureWriteDeliver: ensureWriteDeliver,
  headOpened: headOpened,
  productKnifePlan: productKnifePlan,
  selfCheck: selfCheck,
};
