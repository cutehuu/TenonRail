#!/usr/bin/env node
'use strict';
/**
 * 进化机节奏器（2026-11-29 主人令）：什么时候改、什么时候进化，由鲁班锁自己安排，不再要人干预。
 *
 * 主人原话："进化机应该有节奏，有体系，什么时候改，什么时候进化，应该定好规矩，
 * 由架构机自己安排，不再需要你干预。发版期间的红，发版后统一修。"
 *
 * 节奏表（机器自决，人不用记）：
 *   ┌ 发版中（release-auto / deploy-orchestrator 在跑）→ HOLD：什么都不改，红留给发版后统一修
 *   ├ 发版刚失败（红因账有新红）→ COLLECT：将收齐的原轮证据交进化机
 *   ├ 发版成功（红因账无红）→ HEAL：绿区自修窗口，调用进化机 --heal
 *   └ 平时（无发版）→ EVOLVE：正常进化（catch→intake→heal 按进化机档位）
 *
 * 用法：
 *   node scripts/tenonrail-evolution-rhythm.cjs --decide          机器自判当前该做什么（只读，给命令）
 *   node scripts/tenonrail-evolution-rhythm.cjs --decide --json
 *   node scripts/tenonrail-evolution-rhythm.cjs --self-check
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RED_BOOK = path.join(ROOT, 'regression', 'manifests', 'ship-chain-reds.json');

function shipRunning() {
  const run = require('./lib/tenonrail-deploy-state.cjs').activeRun({strict:true});
  return Boolean(run.running && run.alive);
}

// The same record is consumed before restart and after the successor is archived.
// Every failed group must still have an independent diagnosis. The group list is
// bound to the original failure and the verified (possibly multi-file) commits.
const digestOf=value=>require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');

// 原失败轮的产品头永不改写。只有机内事前绑定的子任务可以提供第二个产品头。
// 全部取证只读，按入库对象核对，避免依赖当前 HEAD、同名工作树文件或可重填的链位。
const objectId=value=>typeof value==='string' && /^[a-f0-9]{40}$/.test(value);
const sourceHash=text=>require('node:crypto').createHash('sha256').update(text).digest('hex');
// 探针维修必须回到同一份登记、原失败断言和删去调用的那一刀。
// 不从当前工作树补原单，不按缺失名称猜产品文件。只收一个文件、一个经独立复审的替换。
function missingProbeNames(red) {
  if (red?.step!=='qa_local' || red.gate!=='suite:accept-req-gate' || red.suites?.join()!=='accept-req-gate'
      || !Array.isArray(red.causes) || !red.causes.length || red.causes.some(c=>c.kind!=='assert-fail')) return [];
  const labels=red.causes.map(c=>c.text), names=[];
  for (let i=0;i<labels.length;i+=2) {
    const name=/^\[suite accept-req-gate\] 验收节点探针 ([\w.-]+) · .+$/.exec(labels[i])?.[1];
    if (!name || names.includes(name) || labels[i+1]!=='[suite accept-req-gate] '+name+' 全仓无此挂钩') return [];
    names.push(name);
  }
  return names;
}

function isProbeGroup(groups) {
  return groups?.length===1 && groups[0].step==='qa_local' && groups[0].gate==='suite:accept-req-gate'
    && ['', 'missing-registered-probe'].includes(groups[0].check);
}

// 旧套件重放与新套件加强分两次证明。登记的是经独立复审的完整源文件转换，
// 不接受调用方给出的摘要、断言数或自报通过。未登记的套件必须逐字保持。
const reviewedSuites=Object.freeze({
  "quality-scan": {
    "from": "fe7cb1fc7fb4aaf388c70c5fb1b72896d4326cde5a918e5c3f61b5b5933bc863",
    "to": "c503d0758fed4901db6591222ea6b175b8e004c9dcf2a6ec11de2ef34ccd1b49",
    "asserts": 87
  },
  "inherit-recheck": {
    "from": "69c5ac659d0863c228aeda577ca051ba8b6538cf25ae5a8e3b1db3aec40b1a95",
    "to": "3168a1e0bc8e7485d05566392562d063791088b7034988057beb7dfbecc6701f",
    "asserts": 76
  },
  "native-queue-fresh": {
    "from": "864a167096ba1d3453559f49009e7b4d8b6795715a922fa2b605e34dc0bcdbde",
    "to": "09fc93f72d2b750b2b525d61214b6f32ae2c8f8e20649c33658686473ae95eb2",
    "asserts": 24
  },
  "release-shell-bump-gate": {
    "from": "9de2701a68fe21413eadf603ee7638de1d001f3ad86861fc75c722b383a401b8",
    "to": "2de2c36fad8b8d0c8b2725b1b6325a47567310a80dbe8d7edfc379ebe0ca8772",
    "asserts": 21
  }
});
function verifiedTransition(name,change){
  const pin=Object.hasOwn(reviewedSuites,name)&&reviewedSuites[name];
  return !!pin && change?.from===pin.from && change?.to===pin.to && change.asserts===pin.asserts;
}
function isTimingGroup(groups) {
  const names=new Set(['auth-roundtrip-segments','ci-subset',...Object.keys(reviewedSuites)]);
  return Array.isArray(groups) && groups.some(g=>g.gate==='suite:auth-roundtrip-segments') &&
    new Set(groups.map(g=>g.gate)).size===groups.length &&
    groups.every(g=>g.step==='qa_local' && g.gate.startsWith('suite:') && names.has(g.gate.slice(6)));
}
function checkTimingOrigin(order,meta,rows,home,landed) {
  const {reds,identity,base}=meta;
  const gate='suite:auth-roundtrip-segments', file='content/player-shell/playerCore.js';
  const diagnostics=reds.filter(r=>r.gate===gate);
  if (!isTimingGroup(order.groups) || reds.length!==order.groups.length ||
      !reds.every((r,i)=>r.step==='qa_local' && r.gate===order.groups[i].gate && digestOf(r)===order.groups[i].key) ||
      digestOf([order.runId,order.snapshot,order.productHead,reds])!==order.anchor ||
      diagnostics.length!==1 || diagnostics[0].causes?.length!==1 ||
      diagnostics[0].causes[0].kind!=='assert-fail' ||
      !/^\[suite auth-roundtrip-segments\] N2 该绿：每一处抬 _loadToken 都同拍公布袋/.test(diagnostics[0].causes[0].text))
    throw Error('暂停维修没有同一派发的完整失败凭据');
  const git=(...args)=>probeGit(home,...args);
  const own=r=>r.project===order.project && r.taskId===order.taskId;
  const bumps=rows.filter(r=>own(r)&&r.kind==='release-shell-bump-verified'&&r.runId===order.runId);
  const head=order.productHead,cut=bumps[0]?.fromProductHead||head;
  if(!objectId(cut)||bumps.length>1||bumps.length&&(bumps[0].productHead!==head||
      git('show','-s','--format=%P',head).trim()!==cut||
      git('diff','--name-only',cut,head).trim()!=='includes/tenonrail_app_version.php\nmobile/android/app/build.gradle'))
    throw Error('原落刀与升号关系不符');
  const plan=rows.findLast(r=>own(r)&&r.kind==='draft-accepted')?.plan;
  if(!/^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(plan||'') ||
      git('show','-s','--format=%s',cut).trim()!=='落刀产品：'+path.basename(plan,'.md') ||
      !rows.some(r=>own(r)&&r.intentId==='cut'&&r.kind==='completed'&&r.exitCode===0)) throw Error('缺原单落刀');
  const parent=git('show','-s','--format=%P',cut).trim();
  if(!objectId(parent)) throw Error('不接合并提交');
  const old=git('show',parent+':'+file),broken=git('show',head+':'+file);
  let replay=old;
  const blocks=require('./lib/tenonrail-knife-route.cjs').landBlocks(probeGit(ROOT,'show',order.snapshot+':'+plan));
  for(const block of blocks.filter(b=>b.file===file)){
    if(!block.oldText||replay.split(block.oldText).length!==2) throw Error('原稿缺唯一锚点');
    replay=replay.replace(block.oldText,()=>block.newText);
  }
  const pause='    PlayerCore.prototype.pause = function () {';
  const body='            this._loadToken++;\n            this.inFlight = 0;';
  const guard='        if (this.inFlight && this.inFlight === this._loadToken) {\n'+body+'\n            this._nativeReady = false;';
  if(replay!==broken||git('show',cut+':'+file)!==broken||old.includes(guard)||broken.split(body).length!==2||
      !broken.split(pause)[1]?.split('\n    };')[0].includes(guard) ||
      !broken.includes('function beginLoad(core, track, opts)') || !broken.includes('core._lastLoadMark = { token: token,'))
    throw Error('原刀未引入暂停计时不一致，或统一登记已变');
  const fixed=broken.replace(body,'            beginLoad(this, this.track);');
  const packet=JSON.parse(probeGit(ROOT,'show',base+':docs/wip/_reviews/'+identity+'.json'));
  if(packet.taskId!=='product-'+order.anchor||packet.project!==order.project||packet.base!==head||
      packet.changeIdentity!==identity||packet.files?.length!==1||packet.files[0]!==file||
      !objectId(packet.replay?.green?.head)||git('show',packet.replay.green.head+':'+file)!==fixed||
      landed && git('show',landed+':'+file)!==fixed) throw Error('修复偏离原刀的唯一暂停登记');
  const migrations={},upgrade=['scripts/lib/tenonrail-draft-fill-heart.cjs'];
  for(const red of reds){
    const name=red.gate.slice(6),rel='regression/local/'+name+'.cjs';
    const from=sourceHash(probeGit(ROOT,'show',order.snapshot+':'+rel)),to=sourceHash(probeGit(ROOT,'show',base+':'+rel));
    if(from===to) continue;
    const pin=reviewedSuites[name];
    if(!pin||pin.from!==from||pin.to!==to) throw Error('非独立核定的套件版本 '+name);
    migrations[name]={from,to,asserts:pin.asserts};
    upgrade.push(rel);
  }
  if(reds.some(r=>r.gate==='suite:ci-subset')){
    const suite=blocks.length && probeGit(ROOT,'show',order.snapshot+':'+plan).match(/regression\/local\/[a-z0-9-]+-heart\.cjs/g);
    for(const rel of new Set(suite||[])){
      const a=probeGit(ROOT,'show',order.snapshot+':'+rel),b=probeGit(ROOT,'show',base+':'+rel);
      if(a===b) continue;
      if(!a.split('\n').includes('// 源稿：'+plan) || !a.includes('@forge-generated level=4') ||
          b.replace(/\\u002[89]/g,s=>s.endsWith('8')?'(':')')!==a) throw Error('旧锁仅允许对原始数据做等价编码');
      upgrade.push(rel);
    }
  }
  const receipts=probePreparation(order,base,identity,rows,upgrade);
  return {file,sha256:sourceHash(fixed),cut,receipts,migrations};
}

function probeGit(root,...args) {
  return require('node:child_process').execFileSync('git',['--no-replace-objects','--literal-pathspecs',...args],
    {cwd:root,windowsHide:true,stdio:'pipe',encoding:'utf8',maxBuffer:12*1024*1024}).replace(/\r\n/g,'\n');
}

// 独立能力升级与产品子单分开核对。所有升级、复审必须先于子单，每次回读再验父链和专用写者。
function probePreparation(order,base,identity,rows,upgrade) {
  const task=(upgrade?'review-upgrade-':'probe-upgrade-')+order.anchor;
  const reviews=['-red','-green',''].map(s=>'docs/wip/_reviews/'+identity+s+'.json');
  const scripts=['tenonrail-kickoff-cut','tenonrail-evolution-rhythm','tenonrail-chain-run','tenonrail-evolution-machine','tenonrail-console','lib/tenonrail-console-bus']
    .map(s=>'scripts/'+s+'.cjs');
  if(upgrade) scripts.push(...upgrade);
  if (!objectId(base) || !/^[a-f0-9]{64}$/.test(identity)) throw Error('缺独立升级或复审身份');
  const commits=probeGit(ROOT,'rev-list','--first-parent','--reverse',order.before+'..'+base).trim().split('\n');
  if (commits.length<reviews.length || commits.length>24) throw Error('子单之前只收独立升级与三件复审');
  const receipts=[];
  let parent=order.before;
  for (const sha of commits) {
    const rel=probeGit(ROOT,'diff','--no-renames','--name-only',parent,sha).trim();
    if (probeGit(ROOT,'show','-s','--format=%P',sha).trim()!==parent || ![...scripts,...reviews].includes(rel)
        || !probeGit(ROOT,'ls-tree',sha,'--',rel).startsWith('100644 blob ')) throw Error('混入无关提交或非普通文件 '+sha);
    const matches=rows.filter(r=>r.kind==='task-readings' && r.actor==='console' && r.machine==='tenonrail-machine-edit'
      && r.path===rel && r.project===order.project && r.taskId===task && r.readings?.latestTest==='clear'
      && /^[a-f0-9]{7,40}$/.test(r.readings.sha) && sha.startsWith(r.readings.sha) && !r.readings.impactIncomplete);
    const m=matches[0];
    const end=m && rows.findLast(r=>r.runId===m.runId && r.intentId==='machine');
    if (matches.length!==1 || end?.kind!=='completed' || end.exitCode!==0 || end.repairOrder || end.taskId!==task
        || end.project!==order.project || !(Date.parse(end.at)>=Date.parse(m.at) && Date.parse(m.at)>=Date.parse(order.at))
        || receipts.some(r=>r.runId===m.runId)) throw Error('独立升级缺同项目直写回执 '+rel);
    receipts.push({sha,rel,runId:m.runId});
    parent=sha;
  }
  if (parent!==base || reviews.some(f=>receipts.filter(r=>r.rel===f).length!==1)) throw Error('子单复审凭据不全');
  return receipts;
}

function checkProbeOrigin(order,meta,rows,home,landed) {
  const {red,base,identity}=meta;
  const names=missingProbeNames(red);
  if (!isProbeGroup(order.groups) || !names.length || digestOf(red)!==order.groups[0].key
      || digestOf([order.runId,order.snapshot,order.productHead,[red]])!==order.anchor) throw Error('探针原始断言不符');
  const receipts=probePreparation(order,base,identity,rows);
  const own=r=>r.project===order.project && r.taskId===order.taskId;
  const bumps=rows.filter(r=>own(r) && r.kind==='release-shell-bump-verified' && r.runId===order.runId);
  const head=order.productHead,cut=bumps[0]?.fromProductHead || head;
  const git=(...args)=>probeGit(home,...args);
  if (!objectId(cut) || bumps.length>1 || bumps.length && (bumps[0].productHead!==head ||
      git('show','-s','--format=%P',head).trim()!==cut ||
      git('diff','--name-only',cut,head).trim()!=='includes/tenonrail_app_version.php\nmobile/android/app/build.gradle'))
    throw Error('无法核对原落刀与升号的直接父子关系');
  const plan=rows.findLast(r=>own(r) && r.kind==='draft-accepted')?.plan;
  if (!plan || !/^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(plan)
      || git('show','-s','--format=%s',cut).trim()!=='落刀产品：'+path.basename(plan,'.md')
      || !rows.some(r=>own(r) && r.kind==='completed' && r.intentId==='cut' && r.exitCode===0))
    throw Error('缺同任务原落刀');
  const parent=git('show','-s','--format=%P',cut).trim();
  if (!objectId(parent)) throw Error('不接合并提交');
  const catalog=JSON.parse(probeGit(ROOT,'show',order.snapshot+':regression/local/accept-node-probes.json')).nodes;
  const rowsFor=names.map(n=>catalog.filter(item=>item.probe===n));
  const file=rowsFor[0][0]?.file;
  if (!/^content\/js\/(?:[\w-]+\/)*[\w.-]+\.js$/.test(file) || path.posix.normalize(file)!==file
      || rowsFor.some((items,i)=>items.length!==1 || items[0].file!==file
        || red.causes[i*2].text!=='[suite accept-req-gate] 验收节点探针 '+names[i]+' · '+items[0].see)
      || ![parent,cut,head].every(ref=>git('ls-tree',ref,'--',file).startsWith('100644 blob ')))
    throw Error('登记项不唯一或超出原落刀面');
  const old=git('show',parent+':'+file),broken=git('show',cut+':'+file);
  const blocks=require('./lib/tenonrail-knife-route.cjs').landBlocks(probeGit(ROOT,'show',order.snapshot+':'+plan));
  let replay=old;
  for (const b of blocks.filter(b=>b.file===file)) {
    if (!b.oldText || replay.split(b.oldText).length!==2) throw Error('原落刀锚不唯一');
    replay=replay.replace(b.oldText,()=>b.newText);
  }
  if (old===broken || replay!==broken || broken!==git('show',head+':'+file)) throw Error('原稿不能逐字重现删除');
  const packet=JSON.parse(probeGit(ROOT,'show',base+':docs/wip/_reviews/'+identity+'.json'));
  if (packet.taskId!=='product-'+order.anchor || packet.project!==order.project || packet.base!==head
      || packet.changeIdentity!==identity || packet.files?.length!==1 || packet.files[0]!==file
      || !objectId(packet.replay?.green?.head)) throw Error('探针复审与原产品不符');
  const restored=git('show',(landed || packet.replay.green.head)+':'+file);
  // 单引号/双引号的实际调用，拒绝注释、埋字、其它诊断的缺失及额外注册。
  const calls=src=>[...src.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/^[ \t]*(?:(?:if[ \t]*\([^\n]*?\)|else)[ \t]+)?(?:\w+\.)+accept\(\s*(['"])([\w.-]+)\1\s*,/gm)].map(m=>m[2]);
  const prev=calls(old),left=calls(broken),next=calls(restored);
  if (names.some(n=>!prev.includes(n) || left.includes(n) || next.filter(s=>s===n).length!==1)
      || digestOf([...left,...names].sort())!==digestOf(next.sort())) throw Error('未恢复原刀删掉的全部登记调用');
  return {file,sha256:sourceHash(restored),cut,names,receipts};
}

function productRepairFor(order,machineHead) {
  try {
    if (!order?.taskId || !order.project || !order.runId || !order.roundId || !order.preset
        || !/^[a-f0-9]{64}$/.test(order.anchor) || ![order.snapshot,order.productHead,machineHead].every(objectId)
        || process.env.TENONRAIL_CONSOLE_SHADOW_BOOK || process.env.TENONRAIL_WORK_REPORT_FILE || process.env.TENONRAIL_CONTINUE_SHADOW) return null;
    const project=require('./lib/tenonrail-project-config.cjs').project();
    if (project.project!==order.project || !project.takenOver || !project.projectHome
        || fs.realpathSync(project.projectHome)===fs.realpathSync(ROOT)) return null;
    const bus=require('./lib/tenonrail-console-bus.cjs');
    const log=bus.inspect();
    if (log.readError || log.damagedLines.length) return null;
    const rows=log.rows;
    const childTaskId='product-'+order.anchor;
    const parent=rows.filter(r=>r.runId===order.runId);
    const match=r=>r.project===order.project && r.taskId===order.taskId && r.roundId===order.roundId
      && r.snapshot===order.snapshot && r.productHead===order.productHead && r.preset===order.preset
      && r.actor==='tenonrail-evolution-machine' && r.anchor===order.anchor;
    const bindings=parent.filter(r=>r.kind==='release-product-assigned' && r.anchor===order.anchor);
    const binding=bindings[0];
    // 按绑定之前的原始顺序核实授权。只读原始行，不能在 runStatus 回读时递归调用它。
    if (bindings.length!==1 || !match(binding) || binding.childTaskId!==childTaskId) return null;
    const assigned=bus.repairOrder(rows.slice(0,rows.indexOf(binding)),order.project,order.taskId);
    if (!assigned || assigned.runId!==order.runId || !match(assigned)
        || !Number.isFinite(Date.parse(assigned.at)) || !(Date.parse(assigned.at)<=Date.parse(binding.at))
        || !objectId(assigned.before) || assigned.before!==binding.before || (order.before && order.before!==assigned.before)
        || parent.indexOf(assigned)>=parent.indexOf(binding) || !assigned.groups?.length
        || digestOf(assigned.groups.map(g=>g.key))!==digestOf(order.groups.map(g=>g.key))) return null;
    const child=rows.filter(r=>r.project===order.project && r.taskId===childTaskId);
    if (!child.length || rows.indexOf(child[0])<=rows.indexOf(binding) || child.some(r=>r.intentId==='release'
        || r.kind==='skill-cancelled' || !(Date.parse(r.at)>=Date.parse(binding.at)))) return null;
    const finished=kind=>child.filter(r=>r.kind==='completed' && r.intentId===kind && r.exitCode===0 && r.actor==='console');
    const cuts=finished('cut'), chains=finished('chain');
    const cut=cuts[0], chain=chains[0], draft=child.findLast(r=>r.kind==='draft-accepted');
    if (cuts.length!==1 || chains.length!==1 || !draft || !/^docs\/wip\/_drafts\/[^/\\:\0\r\n]+\.md$/.test(draft.plan)
        || child.indexOf(draft)>=child.indexOf(cut) || child.indexOf(cut)>=child.indexOf(chain)
        || ![cut,chain].every(done=>/^console-\d+-[a-f0-9]{12}$/.test(done.runId)
          && child.some(r=>r.kind==='dry' && r.runId===done.runId && r.intentId===done.intentId && child.indexOf(r)<child.indexOf(cut)))
        || parent.some(r=>['failed','completed','denied','unconfirmed'].includes(r.kind) && rows.indexOf(r)<rows.indexOf(chain))
        || rows.some(r=>r.project===order.project && r.taskId===order.taskId && r.kind==='skill-cancelled'
          && rows.indexOf(r)<rows.indexOf(chain))) return null;
    const work=require('./tenonrail-continue.cjs').checkpointFor({project:order.project,taskId:childTaskId});
    if (work.readError || work.damagedLines.length || work.reportProblems.length) return null;
    const receipts=work.history.filter(r=>r.receipt?.state==='cut-verified' && r.receipt.consoleRunId===cut.runId);
    const report=receipts[0], plan=draft.plan;
    if (receipts.length!==1 || report.receipt.draft!==plan || !(Date.parse(report.at)>=Date.parse(draft.at)
        && Date.parse(report.at)<=Date.parse(cut.at))) return null;
    const productHead=report.receipt.commit;
    if (!objectId(productHead) || productHead===order.productHead) return null;
    let phases;
    const repair=binding.probeRepair || binding.timingRepair;
    let migrations;
    if (repair) {
      if(binding.timingRepair && binding.probeRepair) return null;
      const prep=(binding.timingRepair?checkTimingOrigin:checkProbeOrigin)(assigned,repair,rows.slice(0,rows.indexOf(binding)),project.projectHome,productHead);
      migrations=prep.migrations;
      const file=binding.files?.[0];
      if (binding.files?.length!==1 || file.file!==prep.file || file.sha256!==prep.sha256 ||
          digestOf(prep)!==repair.proof) return null;
      phases=child.filter(r=>r.kind==='product-phase-receipt');
      if (phases.length!==2 || phases[0].phase!=='deliver' || phases[1].phase!=='cut' ||
          phases.some(r=>r.actor!=='tenonrail-kickoff-cut' || r.runId!==cut.runId || r.anchor!==order.anchor
            || child.indexOf(r)<=child.indexOf(draft) || child.indexOf(r)>=child.indexOf(cut))) return null;
    } else if (isProbeGroup(assigned.groups)||isTimingGroup(assigned.groups)) return null;
    if (!verifiedCut(binding,machineHead,plan,project.projectHome,productHead,phases,rows)) return null;
    return {childTaskId,childRunId:chain.runId,cutRunId:cut.runId,plan,fromProductHead:order.productHead,
      productHead,bindingDigest:digestOf(binding),...(migrations?{migrations}:{})};
  } catch {return null;}
}

// 核实子任务两仓实际增量。拒绝合并、改名、链接、额外的源码或旧判据，
// 也拒绝中间带入然后撤回无关文件。读已提交的交付/开刀两相，不拿当前磁盘稿代替。
// 受理稿已登记、尚未交付时，旁证误入施工面曾令原单中止。独立升级必须整体可重放。
// 固定核过的前后文件摘要，末项核自身时仅清空摘要槽，禁止夹带其他件、跳过复审或换单。
const scopePins=[
  ['scripts/tenonrail-chain-run.cjs','c67d914d98661f94b70c5219ae1a6e4b1e4a3444d4215cc87d504fe75a82c0a2','ac7556ad34e8c4b1eb764ab623f6d2fa96427eac39a31fef523a61c0d891079d'],
  ['scripts/tenonrail-draft-machine.cjs','87c7517a7b17e00d2d5e2457e37536015fe7e6efa0b8369a0c0d5aa16855d048','f1c335d39495244a240963ac6fc641a1799ea2399c45683456309b531322c11e'],
  ['scripts/tenonrail-evolution-rhythm.cjs','f3800f26b498b23cc68cd3bd5a81e6aa613695b602b442070402ec26e7e8b030','16f657963395ccbb471b427c39a52390f8f17423de5b86f38ef6dbf189c4a9d8']
];
function scopeSource(i,src) {
  if(i!==scopePins.length-1)return sourceHash(src);
  const marker=scopePins[i][2];
  return src.split(marker).length===2?sourceHash(src.replace(marker,'revision_sha')):'';
}
function reviewedScope(binding,rows,commits,plan,blob) {
  if (!binding.timingRepair || !rows || commits.length!==scopePins.length) return false;
  const task='review-upgrade-'+binding.anchor;
  const child=rows.filter(r=>r.taskId===binding.childTaskId && r.project===binding.project);
  const draft=child.findLast(r=>r.kind==='draft-accepted' && r.waitingLiteral && r.plan===plan);
  const failed=child.find(r=>r.kind==='failed' && r.intentId==='chain' && r.exitCode===7 &&
    child.indexOf(r)>child.indexOf(draft));
  if(!draft || !failed || !child.some(r=>r.kind==='failed' && r.runId===draft.runId && r.exitCode===3))return false;
  let prior=failed;
  for(const [i,{sha,prev,rel}] of commits.entries()){
    const [expected,a,b]=scopePins[i];
    if(rel!==expected || sourceHash(blob(prev,rel))!==a || scopeSource(i,blob(sha,rel))!==b) return false;
    const matches=rows.filter(r=>r.taskId===task && r.project===binding.project && r.actor==='console' &&
      r.kind==='task-readings' && r.machine==='tenonrail-machine-edit' && r.path===rel &&
      r.readings?.latestTest==='clear' && !r.readings.impactIncomplete && r.readings.directChecks>0 &&
      /^[a-f0-9]{7,40}$/.test(r.readings.sha) && sha.startsWith(r.readings.sha));
    const match=matches[0],end=match && rows.findLast(r=>r.runId===match.runId && r.intentId==='machine');
    if(matches.length!==1 || end?.kind!=='completed' || end.exitCode!==0 || end.repairOrder ||
        end.taskId!==task || end.project!==binding.project || rows.indexOf(match)<=rows.indexOf(prior) ||
        rows.indexOf(end)<=rows.indexOf(match) || !(Date.parse(prior.at)<=Date.parse(match.at) &&
        Date.parse(match.at)<=Date.parse(end.at))) return false;
    prior=end;
  }
  const done=child.find(r=>r.kind==='product-phase-receipt' && r.phase==='deliver');
  return !!done && rows.indexOf(prior)<rows.indexOf(done) && Date.parse(prior.at)<=Date.parse(done.proof?.at);
}

function verifiedCut(binding,tip,plan,home,productHead,phases,rows) {
  const git=(root,...args)=>require('node:child_process').execFileSync('git',
    ['--no-replace-objects','--literal-pathspecs','-c','core.quotepath=false',...args],{cwd:root,encoding:'utf8',
      windowsHide:true,stdio:['ignore','pipe','pipe'],maxBuffer:32*1024*1024}).replace(/\r\n/g,'\n');
  const cache=new Map();
  const blob=(head,file,root=ROOT)=>{
    const key=root+'\0'+head+':'+file;
    if (!cache.has(key)) cache.set(key,git(root,'show',head+':'+file));
    return cache.get(key);
  };
  const diff=(root,head)=>{
    const out=git(root,'diff-tree','-r','--no-renames','--raw','--no-commit-id','-z',head).split('\0');
    const files=new Map();
    for (let i=0;i<out.length-1;i+=2) {
      const mode=out[i].split(' '), rel=out[i+1];
      if (!rel || files.has(rel) || !['A','D','M'].includes(mode[4])
          || mode[0]!== (mode[4]==='A'?':000000':':100644') || mode[1]!== (mode[4]==='D'?'000000':'100644'))
        throw Error('子任务不是普通文件增量');
      files.set(rel,mode[4]);
    }
    return files;
  };
  const title=path.basename(plan,'.md'), parent=binding.productHead;
  const files=binding.files, productFiles=diff(home,productHead);
  if (!Array.isArray(files) || !files.length || files.length>24 || files.length!==productFiles.size
      || new Set(files.map(e=>e.file)).size!==files.length
      || git(home,'show','-s','--format=%P%n%s',productHead).trim()!==parent+'\n落刀产品：'+title) return false;
  const rec=require('./lib/tenonrail-deliver-receipt.cjs');
  const delivery=path.relative(ROOT,rec.receiptPath(plan)).replace(/\\/g,'/');
  const ledger='docs/wip/_机器写账.jsonl', index='docs/wip/_稿归档索引.jsonl';
  const quality='regression/domains/quality-scan/quality-baseline.json';
  const drafts=[plan,delivery,'docs/wip/'+title+'-review.md',ledger];
  const catalog=['regression/ci-subset.json','regression/manifests/ship-rail.json','regression/run.cjs','regression/suite-labels.json'];
  const source=phases ? (binding.probeRepair||binding.timingRepair).base : binding.before;
  const history=git(ROOT,'log','--first-parent','--reverse','--format=%H %P %s',source+'..'+tip).trim().split('\n');
  const upgrades=[];
  if (history.length<3 || history.length>5+(binding.timingRepair?scopePins.length:0)) return false;
  let before=source, suite='', registered='', delivered='', cut='', baseline='', archived=false;
  const entries=[];
  for (const line of history) {
    const [,sha,prev,msg]=/^([0-9a-f]{40}) ([0-9a-f]{40}) (.+)$/.exec(line) || [];
    if (!sha || prev!==before || archived) return false;
    const delta=diff(ROOT,sha), names=[...delta.keys()];
    const only=list=>names.length>0 && names.every(name=>list.includes(name));
    if (!registered) {
      suite=names.find(name=>/^regression\/local\/[a-z0-9-]+-heart\.cjs$/.test(name));
      if (!suite || msg!=='suite-count: add '+suite || delta.get(suite)!=='A' || !only([suite,...catalog])
          || !catalog.every(rel=>delta.get(rel)==='M')) return false;
      const command="    require('./"+suite.slice('regression/'.length)+"'),\n";
      const runner=blob(sha,'regression/run.cjs');
      if (runner.split(command).length!==2 || runner.replace(command,'')!==blob(prev,'regression/run.cjs')) return false;
      registered=sha;
    } else if (!delivered && binding.timingRepair && names.length===1 && names[0]===scopePins[upgrades.length]?.[0]
          && delta.get(names[0])==='M') {
      upgrades.push({sha,prev,rel:names[0]});
    } else if (!delivered || !cut && msg==='落刀开工：'+title) {
      const initial=!delivered;
      if(initial && upgrades.length && !reviewedScope(binding,rows,upgrades,plan,blob)) return false;
      if (msg!==(initial?'写稿交付：':'落刀开工：')+title || !only(initial?[...drafts,suite]:drafts)
          || delta.get(plan)!==(initial?'A':'M') || (!delta.has(delivery) && !phases) || delta.get(ledger)!=='M') return false;
      const phase=phases?.[initial?0:1];
      const proof=delta.has(delivery)?JSON.parse(blob(sha,delivery)):phase.proof, md=blob(sha,plan);
      if (phase && (!phase.proof || Object.keys(phase.proof).some(k=>phase.proof[k]!==proof[k])
          || !(Date.parse(proof.at)>=Date.parse(binding.at) && Date.parse(proof.at)<=Date.parse(phase.at)))) return false;
      if (!proof.ok || !proof.deliverable || proof.plan!==plan || proof.exitCode!==0
          || proof.head!==(upgrades.at(-1)?.sha||registered) || proof.draftSha!==rec.shaOfText(md)
          || proof.landBodySha!==sourceHash(rec.landBodyOf(md)) || !md.includes(suite)) return false;
      const prior=blob(prev,ledger), next=blob(sha,ledger);
      if (!next.startsWith(prior)) return false;
      entries.push(...next.slice(prior.length).split('\n').filter(Boolean).map(s=>JSON.parse(s)));
      if (initial) delivered=sha;
      else cut=sha;
    } else if (!cut && !baseline && only([quality]) && delta.get(quality)==='M') {
      const old=JSON.parse(blob(prev,quality)), now=JSON.parse(blob(sha,quality));
      for (const {file} of files) {
        const a=old.files[file], b=now.files[file];
        if (a && b && Number.isInteger(b.lines) && b.lines>=0 && b.lines<=a.lines
            && Number.isInteger(b.maxFn) && b.maxFn>=0 && b.maxFn<=a.maxFn) old.files[file]={...a,lines:b.lines,maxFn:b.maxFn};
      }
      if (digestOf(old)!==digestOf(now)) return false;
      baseline=sha;
    } else if (cut && delta.get(index)==='M' && msg.startsWith('清脏件：')) {
      const prior=blob(prev,index), next=blob(sha,index);
      if (!next.startsWith(prior)) return false;
      const moves=next.slice(prior.length).split('\n').filter(Boolean).map(s=>JSON.parse(s));
      if (!moves.length || !moves.every(m=>m.by==='tenonrail-drafts-archiver' && m.location==='moved'
          && /^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(m.plan)
          && m.plan!==plan && (m.verdict==='delivered-archived' && delta.get(m.plan)==='D'
            || m.verdict==='void-archived' && !delta.has(m.plan))) || !only([index,...moves.map(m=>m.plan)])) return false;
      archived=true;
    } else return false;
    before=sha;
  }
  if (!cut || before!==tip || history.length-upgrades.length>5) return false;
  const produced=(head,rel,machine)=>{
    const body=blob(head,rel);
    const hashes=[body,body.replace(/\n/g,'\r\n')].map(s=>sourceHash(s).slice(0,16));
    return entries.some(r=>r.action==='apply' && r.path===rel && r.machine===machine && hashes.includes(r.hash)
      && (rel!==suite || r.plan===plan) && Date.parse(r.at)>=Date.parse(binding.at));
  };
  function followsCiRegistration(rel){
    if(rel!=='regression/ci-subset.json'||!produced(registered,rel,'tenonrail-ci-subset')) return false;
    const writes=entries.filter(e=>e.action==='apply'&&e.path===rel&&Date.parse(e.at)>=Date.parse(binding.at));
    if(writes.length!==2||writes[0].machine!=='tenonrail-suite-triad'||writes[1].machine!=='tenonrail-ci-subset'||
        writes[1].operation!=='generate'||!(Date.parse(writes[0].at)<=Date.parse(writes[1].at))) return false;
    const old=JSON.parse(blob(source,rel)),now=JSON.parse(blob(registered,rel));
    const key=x=>[...x.incloud.map(file=>[file,'']),...x.localOnly.map(e=>[e.file,e.reason])].sort();
    const pairs=key(now),rest=pairs.filter(p=>p[0]!==suite);
    return now.total===old.total+1&&pairs.length===now.total&&rest.length===old.total&&
      digestOf(rest)===digestOf(key(old))&&old.policy===now.policy&&old.version===now.version;
  }
  if (!catalog.every(f=>produced(registered,f,f.includes('/manifests/')?'tenonrail-derived-pen':'tenonrail-suite-triad')||followsCiRegistration(f))
      || !produced(registered,suite,'tenonrail-draft-machine') || !produced(delivered,suite,'tenonrail-draft-machine')
      || baseline && !produced(baseline,quality,'tenonrail-quality-scan')) return false;
  const md=blob(delivered,plan);
  if (rec.landBodyOf(md)!==rec.landBodyOf(blob(cut,plan))) return false;
  const blocks=require('./lib/tenonrail-knife-route.cjs').landBlocks(md);
  if (!blocks.length || blocks.some(b=>!b.oldText || !b.newText || !productFiles.has(b.file))) return false;
  for (const {file,sha256} of files) {
    if (!/^(?:content|api|includes|mobile|download|share|legal)\/[\w./-]+$/.test(file)
        || path.posix.normalize(file)!==file || productFiles.get(file)!=='M') return false;
    let text=blob(parent,file,home);
    for (const b of blocks.filter(b=>b.file===file)) {
      const parts=text.split(b.oldText);
      if (parts.length!==2) return false;
      text=parts.join(b.newText);
    }
    if (text!==blob(productHead,file,home) || sourceHash(text)!==sha256) return false;
  }
  return true;
}

function checkedHandoff(dir, identity, expected, readAncestor) {
  const read=name=>{
    const file=path.join(dir,name+'.json');
    const stat=fs.lstatSync(file);
    if(!stat.isFile() || stat.nlink!==1 || stat.size>2*1024*1024 || fs.realpathSync(file)!==path.join(fs.realpathSync(dir),name+'.json'))
      throw Error('修复凭据不是原轮常规文件');
    return JSON.parse(fs.readFileSync(file,'utf8'));
  };
  try {
    const r=read('handoff');
    const {digest,...binding}=r;
    if (![2,3].includes(r.version) || (r.version===3)!==Object.hasOwn(r,'productRepair') || !digest || digestOf(binding)!==digest || (expected && digestOf(expected)!==digestOf(r))
        || r.runId!==identity.runId || r.consoleRunId!==identity.consoleRunId
        || r.productHead!==identity.productHead || r.originalSnapshot!==identity.originalSnapshot
        || (identity.taskId && identity.taskId!==r.taskId) || (identity.project && r.project!==identity.project)
        || (identity.preset && identity.preset!==r.preset)
        || !/^[a-f0-9]{40}$/.test(r.machineHead || '') || !Array.isArray(r.groups) || !r.groups.length
        || read('origin')!==r.anchor) return null;
    const cases=fs.readdirSync(dir).filter(s=>/^[a-f0-9]{64}\.evolution\.json$/.test(s));
    const keys=new Set(r.groups.map(g=>g.key));
    if (keys.size!==r.groups.length || cases.length!==keys.size || cases.some(file=>!keys.has(file.slice(0,64)))) return null;
    if (r.version===3) {
      const child=productRepairFor({project:r.project,taskId:r.taskId,runId:r.consoleRunId,roundId:r.runId,
        snapshot:r.originalSnapshot,productHead:r.productHead,preset:r.preset,anchor:r.anchor,
        before:r.groups[0].before,groups:r.groups},r.machineHead);
      if (!child || digestOf(child)!==digestOf(r.productRepair)
          || r.groups.some(g=>g.before!==r.groups[0].before || g.commit!==r.machineHead
            || g.producer!=='group-'+r.anchor+'-proof')) return null;
    }
    const chain=new Map();
    for(const group of r.groups) {
      const origin=read(group.key+'.evolution');
      if (origin.key!==group.key || origin.runId!==r.runId || origin.anchor!==r.anchor || origin.engine!=='tenonrail-evolution-machine'
          || !group.gate || !group.step || !Array.isArray(group.command) || !group.command.length
          || ![group.before,group.commit].every(v=>/^[a-f0-9]{40}$/.test(v)) || group.before===group.commit
          || (chain.has(group.commit) && chain.get(group.commit)!==group.before)) return null;
      if (group.diagnosis!==digestOf(origin)) return null;
      if (group.producer) {
        if (!/^(?:source|generated|group-[a-f0-9]{64})-proof$/.test(group.producer)) return null;
        const actual=read(group.producer);
        if (digestOf(actual)!==group.proofDigest || actual.anchor!==r.anchor || actual.product!==r.productHead
            || (r.version===3 ? !actual.productRepair || digestOf(actual.productRepair)!==digestOf(r.productRepair)
              : Object.hasOwn(actual,'productRepair'))
            || actual.commit!==group.commit || (actual.before || actual.source)!==group.before
            || !actual.groups?.includes(group.key) || (actual.origin && actual.origin!==r.runId)) return null;
      } else if (r.project && r.taskId) return null;
      chain.set(group.commit,group.before);
    }
    let tip=r.machineHead;
    while(chain.has(tip)){
      const parent=chain.get(tip);
      if(readAncestor && !readAncestor(parent,tip)) return null;
      chain.delete(tip);
      tip=parent;
    }
    if(chain.size || tip===r.machineHead || (readAncestor && !readAncestor(r.originalSnapshot,tip)))return null;
    return r;
  } catch {return null;}
}


// 只核对产品变化。未换产品的相邻轮仍由已有组证、提交链和核销检查把关。
// 任何一跳缺证明都返回 null。不能从首尾相同推断中间没换过产品。
function checkedProductSequence(runs,identity,repairRoot=path.join(ROOT,'.tenonrail','release-repairs'),readAncestor) {
  const moves=[];
  if (!Array.isArray(runs)) return null;
  for (let i=0;i+1<runs.length;i++) {
    const prior=runs[i], next=runs[i+1];
    if (prior.productHead===next.productHead) continue;
    if (!identity?.consoleRunId || !identity.project || !identity.taskId || prior.ok!==false
        || ![prior.runId,next.runId].every(id=>/^[\w-]+$/.test(id || '')) || prior.runId===next.runId
        || ![prior.productHead,prior.snapshot,next.productHead,next.snapshot].every(objectId)) return null;
    const check=readAncestor || ((a,b)=>require('node:child_process').spawnSync('git',
      ['merge-base','--is-ancestor',a,b],{cwd:ROOT,windowsHide:true}).status===0);
    const proof=checkedHandoff(path.join(repairRoot,prior.runId),{...identity,runId:prior.runId,
      productHead:prior.productHead,originalSnapshot:prior.snapshot},null,check);
    if (!proof?.productRepair || proof.productRepair.productHead!==next.productHead
        || !check(proof.machineHead,next.snapshot)) return null;
    moves.push({runId:prior.runId,successor:next.runId,...proof.productRepair});
  }
  return moves;
}

// 只有收工后的同一轮能认领修复。进程中断留下的认领交监督核对，避免再次执行。
function dispatchFailedRound(st, options = {}) {
  const deploy = require('./lib/tenonrail-deploy-state.cjs');
  const admission = st?.phase === 'admission';
  const anchorHead = admission ? st.admissionHead : st?.shipReadHead;
  if (admission && (st.shipReadHead || st.steps?.length || Object.keys(st.effects || {}).length)) {
    return {ready:false,actions:[],why:'发版准入失败不能持有已开轮的快照或外发凭据'};
  }
  if (st?.state !== 'failed' || !st.consoleRunId || !/^[\w-]+$/.test(st.runId || '')
      || !/^[a-f0-9]{40}$/i.test(anchorHead || '') || !st.reds?.length
      || deploy.reconciliationNeed(st).length) return { ready: false, actions: [], why: '缺失败终态、快照、独立红因或外部核对' };
  const id = data => require('node:crypto').createHash('sha256').update(JSON.stringify(data)).digest('hex');
  if (options.dir && !options.queue) throw Error('隔离修复目录须配套独立收件箱');
  const root = options.dir || path.join(ROOT, '.tenonrail', 'release-repairs');
  const dir = path.join(root, st.runId);
  fs.mkdirSync(dir, {recursive:true});
  const anchor = id(admission ? [st.consoleRunId,st.taskId,'admission',anchorHead,st.shipProductHead,st.reds]
    : [st.consoleRunId,anchorHead,st.shipProductHead,st.reds]);
  const claim = (file, value) => {
    try { fs.writeFileSync(file, JSON.stringify(value), {flag:'wx', flush:true}); return true; }
    catch (err) { if (err.code === 'EEXIST') return false; throw err; }
  };
  const origin = path.join(dir,'origin.json');
  const recorded=claim(origin,anchor) ? anchor : JSON.parse(fs.readFileSync(origin,'utf8'));
  const legacy=!admission && recorded!==anchor && recorded===id([st.consoleRunId,st.shipReadHead,st.reds]);
  if (recorded!==anchor && !legacy) {
    return {ready:false, actions:[], why:'同轮身份与先前交接不符'};
  }
  const evaluate = options.diagnose || require('./tenonrail-evolution-machine.cjs').diagnoseReleaseRed;
  const unresolved = [], actions = [], proofs = [];
  const needsOwner=r=>r.ownerStop===true || ['promote-stable','store-submit','change-dns','delete-user-data'].includes(r.gate);
  const ownerReds=st.reds.filter(needsOwner);
  for (const [key,red] of new Map(st.reds.map(red=>[id(red),red]))) {
    if (needsOwner(red)) {
      const stop=require('./lib/tenonrail-arch-stop-repair.cjs');
      const task=st.taskId || st.consoleRunId;
      const card=stop.openOwnerDecision(options.project || ROOT,{ownerStop:true,runId:st.runId,phase:Array.from(new Set(ownerReds.map(r=>r.step))).join('、'),
        head:anchorHead,signals:ownerReds.map(r=>({text:r.step+' '+r.gate+' '+(r.message || '')}))},task);
      if (!card) throw Error('主人停点缺少原步骤证据');
      const state=stop.ownerDecision(options.project || ROOT,task,card.id,'查看');
      unresolved.push({step:red.step,gate:red.gate,message:red.message,decision:card.id,task,state:state.state});
      actions.push('待决 '+card.id+' '+state.next);
      continue;
    }
    const caseFile = path.join(dir,key+'.evolution.json');
    if (!fs.existsSync(caseFile)) claim(caseFile, { key, anchor:recorded, runId:st.runId,
      engine:'tenonrail-evolution-machine', diagnosis:evaluate(red) });
    const handoff = JSON.parse(fs.readFileSync(caseFile,'utf8'));
    if (handoff.key !== key || handoff.anchor !== recorded || handoff.runId !== st.runId
        || handoff.engine !== 'tenonrail-evolution-machine') throw Error('进化机接手凭据身份不符');
    // 旧处方文件只作历史记录。续发只接受本次进化机同例复验所交的凭据。
    const row = options.readProof?.(key,red,recorded) || {};
    const tried=row.actions || row.tried || [];
    actions.push(...tried);
    const p=row.proof;
    if (row.anchor===anchor && row.key===key && p?.gate===red.gate && p.command?.length
        && [p.before,p.commit].every(sha=>/^[a-f0-9]{40}$/.test(sha || '')) && p.before!==p.commit) proofs.push({...p,key,step:red.step,diagnosis:digestOf(handoff)});
    else unresolved.push({step:red.step,gate:red.gate,causes:red.causes,message:red.message,diagnosis:handoff.diagnosis});
  }
  if (unresolved.length) {
    const fingerprint = 'round-' + recorded;
    const queue = options.queue || (entry => {
      const inbox = require('./lib/tenonrail-summon-inbox.cjs');
      const existing = inbox.readRows({strict:true}).find(r =>
        r.fingerprint === entry.fingerprint && r.scope === entry.scope && r.receiver === entry.receiver);
      if (existing) return existing;
      const row = {at:new Date().toISOString(),summon:'进化机已接手原轮技术红',...entry};
      const result = require('./lib/tenonrail-machine-books.cjs').append('summon', row, {noProject:true});
      if (!result.ok) throw Error('进化机接手未落账');
      return row;
    });
    const record = queue({fingerprint,scope:'release',receiver:'tenonrail-evolution-machine',source:admission?'release-admission':'release-close',runId:st.runId,
      taskId:st.taskId,consoleRunId:st.consoleRunId,
      ...(admission ? {admissionHead:anchorHead,productHead:st.shipProductHead} : {snapshotHead:anchorHead}),
      members:unresolved, skipped:(st.steps || []).filter(s => s.status === 'skipped').map(s => s.id),
      blob:unresolved.map(r => [r.step,r.gate,r.message].filter(Boolean).join(' / ')).join('；'), reason:'进化机依据同一失败轮诊断并安排根因修复'});
    if (record?.fingerprint !== fingerprint) throw Error('监督收件箱未回读本轮指纹');
    return { ready:false, received:true, actions, why:'进化机已接手本轮 '+unresolved.length+' 处红 '+fingerprint };
  }
  const git=options.git || ((...args)=>require('node:child_process').spawnSync('git',args,{cwd:ROOT,encoding:'utf8',windowsHide:true}));
  const current=git('rev-parse','--verify','HEAD');
  const after=current.status===0 ? current.stdout.trim() : '';
  const parents=new Map();
  let conflicts=false;
  for (const proof of proofs) {
    if (parents.has(proof.commit) && parents.get(proof.commit)!==proof.before) conflicts=true;
    parents.set(proof.commit,proof.before);
  }
  // 红的列举顺序和实际提交顺序可以不同，沿本轮最后提交反向逐笔核对。
  let before=after;
  while (parents.has(before)) {
    const next=parents.get(before);
    parents.delete(before);
    before=next;
  }
  if (!after || !before || after===before || !proofs.length || conflicts || parents.size
      || !/^[a-f0-9]{40}$/i.test(st.shipProductHead || '')
      || git('merge-base','--is-ancestor',anchorHead,before).status!==0) {
    return {ready:false,actions,why:'修复未形成连续的提交凭据，或机器及产品冻结身份无法核对'};
  }
  const productRepair=options.productRepair;
  if (productRepair) {
    const child=!admission && !legacy && productRepairFor({project:st.project,taskId:st.taskId,
      runId:st.consoleRunId,roundId:st.runId,snapshot:anchorHead,productHead:st.shipProductHead,
      preset:st.preset,anchor,before,groups:proofs},after);
    if (!child || digestOf(child)!==digestOf(productRepair)) {
      return {ready:false,actions,why:'原轮未获完整的子任务授权、双仓入库和刀测凭据'};
    }
  }
  const binding={version:productRepair?3:2,...(productRepair ? {productRepair} : {}),runId:st.runId,consoleRunId:st.consoleRunId,anchor:recorded,
    project:st.project || '',taskId:st.taskId || '',preset:st.preset || '',
    ...(admission ? {admissionHead:anchorHead} : {originalSnapshot:anchorHead}),
    machineHead:after,productHead:st.shipProductHead,
    groups:proofs.map(({key,step,gate,before,commit,command,diagnosis,producer,proofDigest})=>({
      key,step,gate,before,commit,command,diagnosis,...(producer?{producer,proofDigest}:{})}))};
  const retry={...binding,digest:digestOf(binding)};
  const handoff=path.join(dir,'handoff.json');
  if (!claim(handoff,retry) && JSON.stringify(JSON.parse(fs.readFileSync(handoff,'utf8')))!==JSON.stringify(retry)) {
    return {ready:false,actions,why:'同一失败轮已有不同的重跑交接凭据'};
  }
  if (!admission && !checkedHandoff(dir,retry,retry)) return {ready:false,actions,why:'交接未完整写出，保留原轮'};
  return {ready:true,actions,retry,why:'每组根因修复已点名复验并入库'};
}


/** 红因账里有没有未消的红 */
function hasRed() {
  try {
    const j = JSON.parse(fs.readFileSync(RED_BOOK, 'utf8'));
    const rows = j.reds || j.rows || (Array.isArray(j) ? j : []);
    return rows.some(function (r) { return !r.ok && !r.resolved; });
  } catch (e) { return false; }
}

/** 节奏自决 */
function decide() {
  if (shipRunning()) {
    return { phase: 'HOLD', why: '发版进行中——什么都不改，机器件/文档一律不动，红点留给发版后统一修',
      do: [], wait: '发版结束（进程退出）' };
  }
  if (hasRed()) {
    return { phase: 'COLLECT', why: '发版已结束但红因账有红——先把红点收齐，不逐条修、不中途打发版',
      do: ['node scripts/tenonrail-evolution-machine.cjs --summon --apply'],
      next: '按原轮接手回执定位根因及复验' };
  }
  return { phase: 'HEAL', why: '发版链绿、无红——绿区自修窗口，进化机按档位自己修',
    do: ['node scripts/tenonrail-evolution-machine.cjs --heal --apply'],
    note: '每轮≤2、自证红不记 heal（进化机护栏）' };
}

// 新轮成功归档后，仅关闭这次确实复验过的旧轮。同一回复或重复收工返回同一结果。
function settleVerifiedRounds(st, root=ROOT, options={}) {
  const path=require('node:path'), cp=require('node:child_process');
  if (!['ok','failed'].includes(st?.state) || !st.consoleRunId || !/^[a-f0-9]{40}$/.test(st.shipReadHead || '')) return [];
  if (options.history && (!options.read || fs.realpathSync(root)===fs.realpathSync(ROOT))) throw Error('隔离归档不得写入运行收件箱');
  const read=options.read || (()=>require('./lib/tenonrail-summon-inbox.cjs').readRows({strict:true}));
  const put=options.put || (row=>require('./lib/tenonrail-machine-books.cjs').append('summon',row,{noProject:true}));
  const history=options.history || require('./lib/tenonrail-machine-books.cjs').inspectRows(path.join(root,'docs/plan-exec/发布记录/deploy-runs.jsonl'));
  if(history.readError || history.damagedLines.length) throw Error('发版归档不完整，保留待办');
  const own=history.rows.filter(r=>r.consoleRunId===st.consoleRunId);
  let row=own.at(-1);
  if (!row || row.runId!==st.runId || own.filter(x=>x.runId===st.runId).length!==1
      || !own.some(r=>r.runId!==st.runId && r.ok===false)) return [];
  if (!options.history) {
    const bus=require('./lib/tenonrail-console-bus.cjs');
    const view=bus.runStatus(st.consoleRunId);
    const original=view.outcome;
    if (view.dispatchProblems.readError || view.dispatchProblems.damagedLines.length
        || view.archiveProblems.readError || view.archiveProblems.damagedLines.length
        || !original?.taskId || !original.project || (st.taskId && original.taskId!==st.taskId)
        || (st.project && original.project!==st.project) || view.runs.at(-1)?.runId!==st.runId
        || view.runs.some(run=>run.recordedInGit!==true)) return [];
    st={...st,taskId:original.taskId,project:original.project};
    if (st.state==='failed') {
      // A reconciled external write stays a failed attempt in the original log.
      // Require its separately committed recovery and the checked online receipt.
      const archived=require('./lib/tenonrail-deploy-state.cjs').archivedRecovery(st);
      const verified=view.runs.at(-1);
      const file='docs/plan-exec/发布记录/deploy-recovered.jsonl';
      const record=cp.spawnSync('git',['show','HEAD:'+file],{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
      if (!archived || row.ok!==false || record.status!==0 || !record.stdout.split(/\r?\n/).includes(JSON.stringify(archived))
          || archived.project!==st.project || archived.consoleRunId!==st.consoleRunId || archived.taskId!==st.taskId
          || archived.productHead!==st.shipProductHead || archived.productHead!==row.shipIdentity?.productHead
          || archived.preset!==st.preset || !verified.recovery || archived.revision!==verified.onlineRevision
          || archived.shipIdentity?.onlineRevision!==archived.revision || archived.shipIdentity.snapshotHead!==st.shipReadHead
          || !archived.verifiedSteps?.some(step=>step.id==='verify' && step.status==='ok')) return [];
      row={...row,steps:archived.verifiedSteps,effects:st.effects,shipIdentity:{...row.shipIdentity,onlineRevision:archived.revision}};
    } else if (!row.ok) return [];
  } else if (st.state!=='ok' || !row.ok) return [];
  if (require('./lib/tenonrail-console-bus.cjs').pendingCleanup(row)) return [];
  const id=row?.shipIdentity;
  if(!id || id.snapshotHead!==st.shipReadHead || !/^\d+$/.test(id.onlineRevision || '')
      || row.effects?.verify?.receipt?.checked!==true || row.effects.verify.receipt.revision!==id.onlineRevision) return [];
  const isAncestor=options.isAncestor || ((a,b)=>cp.spawnSync('git',['merge-base','--is-ancestor',a,b],{cwd:root,windowsHide:true}).status===0);
  const ledger=read();
  const pending=require('./lib/tenonrail-summon-inbox.cjs').pendingFor(ledger,'release',-Infinity), closed=[];
  const repairRoot=options.repairDir || path.join(root,'.tenonrail','release-repairs');
  const runs=own.map(r=>({runId:r.runId,ok:r.ok,snapshot:r.shipIdentity?.snapshotHead,productHead:r.shipIdentity?.productHead}));
  const moves=checkedProductSequence(runs,{consoleRunId:st.consoleRunId,project:st.project,taskId:st.taskId,preset:st.preset},repairRoot,isAncestor);
  if (!moves || id.productHead!==st.shipProductHead && st.shipProductHead) return [];
  const verified = new Set();
  for (const prior of history.rows) {
    if (prior.runId===st.runId || prior.ok!==false || prior.consoleRunId!==st.consoleRunId || !/^[\w-]+$/.test(prior.runId || '')
      || prior.preset!==row.preset || !(Date.parse(prior.at)<Date.parse(row.at))
      || !/^[a-f0-9]{40}$/.test(id.productHead || '') || !objectId(prior.shipIdentity?.productHead)) continue;
    const dir=path.join(repairRoot,prior.runId);
    const receipt=path.join(dir,'handoff.json');
    if (!fs.existsSync(receipt)) continue;
    const retry=checkedHandoff(dir,{runId:prior.runId,consoleRunId:st.consoleRunId,taskId:st.taskId,
      project:st.project,preset:st.preset,productHead:prior.shipIdentity.productHead,originalSnapshot:prior.shipIdentity.snapshotHead},null,isAncestor);
    const issues=pending.filter(issue=>issue.source==='release-close' && issue.runId===prior.runId);
    if (!retry || !retry.groups.every(group=>row.steps?.some(step=>step.id===group.step && step.status==='ok'))
        || (!options.history && !ledger.some(issue=>issue.summon && issue.source==='release-close'
          && issue.fingerprint==='round-'+retry.anchor && issue.scope==='release' && issue.taskId===st.taskId
          && issue.runId===prior.runId && issue.consoleRunId===st.consoleRunId && issue.snapshotHead===retry.originalSnapshot
          && retry.groups.every(g=>issue.members?.some(m=>m.step===g.step && m.gate===g.gate))))
        || issues.some(issue=>issue.consoleRunId!==st.consoleRunId || issue.snapshotHead!==retry.originalSnapshot
          || (issue.taskId && issue.taskId!==retry.taskId) || !issue.members?.length
          || issue.members.some(m=>m.decision || !retry.groups.some(g=>g.step===m.step && g.gate===m.gate)))) continue;
    if (retry.runId!==prior.runId || retry.consoleRunId!==st.consoleRunId || retry.productHead!==prior.shipIdentity.productHead
      || (retry.productRepair?.productHead || retry.productHead)!==runs[own.indexOf(prior)+1]?.productHead
      || retry.originalSnapshot!==prior.shipIdentity.snapshotHead || !/^[a-f0-9]{40}$/.test(retry.machineHead || '')
      || retry.machineHead===retry.originalSnapshot || !isAncestor(retry.machineHead,id.snapshotHead)) continue;
    const finalReceipt={originalRun:prior.runId,successor:st.runId,consoleRunId:st.consoleRunId,
      handoffDigest:retry.digest,taskId:retry.taskId,
      ...(retry.productRepair ? {productRepair:retry.productRepair} : {}),
      productHead:id.productHead,repairHead:retry.machineHead,snapshotHead:id.snapshotHead,onlineRevision:id.onlineRevision};
    const file=path.join(dir,'verified.json');
    try {
      fs.writeFileSync(file,JSON.stringify(finalReceipt),{flag:'wx',flush:true});
      closed.push(prior.runId);
    } catch (error) {
      if (error.code!=='EEXIST') throw error;
      const saved=JSON.parse(fs.readFileSync(file,'utf8'));
      if (digestOf(saved)!==digestOf(finalReceipt)) continue;
    }
    verified.add(prior.runId);
  }
  for(const issue of pending.filter(r=>r.source==='release-close')) {
    const failed=history.rows.findLast(r=>r.runId===issue.runId && r.ok===false && r.shipIdentity?.snapshotHead===issue.snapshotHead);
    if(!failed || issue.consoleRunId!==st.consoleRunId || failed.consoleRunId!==st.consoleRunId
        || !/^[a-f0-9]{40}$/.test(id.productHead || '') || (!verified.has(issue.runId) && failed.shipIdentity?.productHead!==id.productHead)
        || (!verified.has(issue.runId) && !issue.members?.every(m=>m.decision && m.task))
        || failed.preset!==row.preset || !(Date.parse(failed.at)<Date.parse(row.at))
        || !/^[a-f0-9]{40}$/.test(issue.snapshotHead) || issue.snapshotHead===id.snapshotHead
        || !isAncestor(issue.snapshotHead,id.snapshotHead) || !issue.members?.length
        || !issue.members.every(m=>row.steps?.some(s=>s.id===m.step && s.status==='ok'))) continue;
    if(issue.members.some(m=>m.decision && require('./lib/tenonrail-arch-stop-repair.cjs').ownerDecision(root,m.task,m.decision,'查看').state!=='accepted')) continue;
    const receipt=put({at:new Date().toISOString(),action:'ack',scope:'release',fingerprint:issue.fingerprint,
      source:'verified-successor',runId:issue.runId,consoleRunId:st.consoleRunId,successor:st.runId,snapshot:id.snapshotHead,revision:id.onlineRevision});
    if(!receipt?.ok) throw Error('监督收件箱未确认销账');
    if (require('./lib/tenonrail-summon-inbox.cjs').pendingFor(read(),'release',-Infinity)
        .some(r=>r.runId===issue.runId && r.fingerprint===issue.fingerprint))
      throw Error('核销写入后仍能读到原待办 '+issue.runId);
    if (!closed.includes(issue.runId)) closed.push(issue.runId);
  }
  return closed;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    const d = decide();
    const timingGroup={step:'qa_local',gate:'suite:auth-roundtrip-segments'};
    ck('写稿中断补接须逐件验证，空回执、不完整升级和冒用其他派单一律无效',
      !reviewedScope({timingRepair:{}},[],[],null) && !reviewedScope({timingRepair:{}},[],scopePins,null)
      && !reviewedScope({probeRepair:{}},[],scopePins,null) && !scopeSource(2,'无核对槽'));
    ck('计时维修须有原始诊断组，拒绝串组、重复和非本地失败',isTimingGroup([timingGroup])
      && !isTimingGroup([]) && !isTimingGroup([timingGroup,timingGroup])
      && !isTimingGroup([{...timingGroup,step:'upload'}]) && !isTimingGroup([timingGroup,{...timingGroup,gate:'suite:unknown'}]));
    ck('独立迁移同时绑定前后两份实物和全数断言',Object.entries(reviewedSuites).every(([name,pin])=>
      verifiedTransition(name,pin)&&!verifiedTransition(name,{...pin,to:pin.from})
      && !verifiedTransition(name,{...pin,asserts:pin.asserts-1}) && !verifiedTransition('other',pin)));
    const group={step:'qa_local',gate:'suite:accept-req-gate',check:''};
    const sample={...group,suites:['accept-req-gate'],causes:['验收节点探针 panel.tone · 顶栏','panel.tone 全仓无此挂钩']
      .map(t=>({kind:'assert-fail',text:'[suite accept-req-gate] '+t}))};
    ck('探针维修只接同组完整成对断言',isProbeGroup([group]) && !isProbeGroup([group,group])
      && missingProbeNames(sample).join()==='panel.tone' && !missingProbeNames({...sample,causes:sample.causes.slice(1)}).length
      && !missingProbeNames({...sample,causes:sample.causes.concat(sample.causes)}).length
      && !missingProbeNames({...sample,gate:'suite:other'}).length);
    ck('节奏自决有阶段', ['HOLD', 'COLLECT', 'HEAL'].indexOf(d.phase) >= 0);
    ck('每阶段都有理由与动作', !!d.why && Array.isArray(d.do));
    ck('发版中绝不给改文件的命令', !shipRunning() || (d.do.length === 0 && d.phase === 'HOLD'));
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  if (argv.indexOf('--decide') >= 0) {
    const d = decide();
    if (argv.indexOf('--json') >= 0) console.log(JSON.stringify(d, null, 2));
    else {
      console.log('[进化节奏] ' + d.phase + '：' + d.why);
      d.do.forEach(function (c) { console.log('  做：' + c); });
      if (d.next) console.log('  然后：' + d.next);
      if (d.wait) console.log('  等：' + d.wait);
    }
    process.exit(0);
  }
  console.error('用法：node scripts/tenonrail-evolution-rhythm.cjs --decide [--json] | --self-check');
  process.exit(2);
}

module.exports = { verifiedTransition, isTimingGroup, checkTimingOrigin, checkProbeOrigin, missingProbeNames, isProbeGroup, checkedProductSequence, productRepairFor, checkedHandoff, settleVerifiedRounds, dispatchFailedRound, decide: decide, shipRunning: shipRunning, hasRed: hasRed };
if (require.main === module) main();
