#!/usr/bin/env node
'use strict';
/**
 * 研判卡编排器（tenonrail-judgement-orchestrator）—— 阶段 C 第一版：编排预演（不自动执行）
 *
 * 边界（2026-12-18）：
 *   - 不动 console 主流程、不动 dispatch 幂等内核——那两处被 console-defense 判据钉死。
 *   - 只做「研判卡 → 逐 claim 派发计划」的展开与预演：每条 claim 查册映射到中控口令、
 *     按 order 排序、验依赖、产出计划。计划可交 agent 逐条用现有 console 正路执行。
 *   - 不自动执行：自动执行有不可逆副作用（改机器件、发版），按主人令需逐步授权；
 *     本件只让「编排」这件事先成为可跑、可自证的机器能力。
 *
 * 用法：
 *   node scripts/lib/tenonrail-judgement-orchestrator.cjs --card=<json> [--json]
 *   node scripts/lib/tenonrail-judgement-orchestrator.cjs --self-check
 * 退出码：0 计划生成/自证绿；1 校验红；2 用法/读卡错。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const card = require('./tenonrail-judgement-card.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const INTENTS = path.join(ROOT, 'regression', 'manifests', 'console-intents.json');
const load = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } };

/**
 * 自动执行白名单（2026-12-18 主人授权逐步执行）：
 *   只自动执行「参数可从卡里结构化取、可验证、可回滚」的意图；
 *   release/cut/draft 等不可逆或需稿/需人写内容的意图一律不自动——输出"需人补"，不瞎执行。
 */
const AUTO_WHITELIST = {
  part: { need: ['what'], build: (claim) => ['--what=' + [claim.verb, claim.builds].filter(Boolean).join('：')] },
  machine: { need: ['path', 'content-source'], build: (claim) => {
    // machine 必须点名 path 且有内容来源；研判卡没有正文 ⇒ 不能自动，交人补
    if (!claim.path || !claim.contentSource) return null;
    return ['--path=' + claim.path, '--file=' + claim.contentSource, '--why=' + (claim.why || '研判卡自动执行')];
  } },
};
const NEVER_AUTO = ['release', 'cut', 'draft'];  // 不可逆发版／需稿落刀／需人写稿 — 永不自动

/**
 * claim → 中控口令：查意图册的 say 表匹配 verb，不硬编码意图 id。
 * 映射不到就标 unresolved（不猜），交 agent 补册或改写 verb。
 */
function claimToCommand(claim, intents) {
  const verb = String(claim.verb || '');
  const sub = claim.id || '';
  // ★第三类：核验件（kind=verify）——既成事实，只需验收，不派发口令、不查 say 映射。
  // 昨天根因：'自动同步'映不到 say 就判红；正解是研判时认清这是"药已在、需核验"，不是待执行口令。
  if (claim.kind === 'verify') {
    if (!String(claim.verify || '').trim()) return { ok: false, verb, why: '核验件必须有 verify 字段（怎么核验的命令/证据点），缺则不猜' };
    return { ok: true, verb, intentId: '(verify)', title: '核验既成事实',
      command: '', verifyCommand: String(claim.verify), claimId: sub, kind: 'verify',
      note: '核验件：不派发口令，执行 verify 取证确认既成事实' };
  }
  const hit = (intents || []).find(it => (it.say || []).some(w => verb.indexOf(w) >= 0 || w.indexOf(verb) >= 0));
  if (!hit) return { ok: false, verb, why: '意图册无对应 say，需补册或改写 verb（不猜）；若这是"确认已完成"，应研判为 kind=verify' };
  return { ok: true, verb, intentId: hit.id, title: hit.title,
    command: `node scripts/tenonrail-console.cjs "${hit.say[0]}" --exec`,
    claimId: sub, kind: claim.kind || 'cure',
    note: claim.kind === 'harvest' ? '采药件：先造能力并验收，再放行治病件' : '治病件：用现药或刚采的药执行' };
}

/** 展开研判卡为编排计划（预演，不执行）。 */
function plan(c) {
  const intents = (load(INTENTS) || {}).intents || [];
  const v = card.verify(c);
  const steps = [];
  const unresolved = [];
  (c.order || []).forEach((id, i) => {
    const claim = (c.claims || []).find(x => x.id === id);
    if (!claim) return;
    const m = claimToCommand(claim, intents);
    if (!m.ok) unresolved.push(m);
    else steps.push({ seq: i + 1, ...m, dependsOn: claim.dependsOn || [],
      accept: claim.accept || '', verify: claim.verify || '',
      status: '待派发' });
  });
  // 预判：harvest 与 cure 映射到同一口令时给提醒（不判红——造的工具本身可能就是零件，合法）
  const cmdCount = new Map();
  steps.filter(s => s.kind !== 'verify' && s.command).forEach(s => cmdCount.set(s.command, (cmdCount.get(s.command) || 0) + 1));
  const dupCommand = [...cmdCount].filter(([, n]) => n > 1).map(([cmd]) => cmd);
  const sameKindDup = steps.filter(s => dupCommand.includes(s.command));
  const reminders = sameKindDup.length
    ? ['采药件与治病件映射到同一口令（' + sameKindDup.map(s => s.claimId).join(',') + '）：确认是"造完即验"还是重复执行，别把采药当治病做两遍']
    : [];
  return { ok: v.ok && !unresolved.length && steps.length === (c.claims || []).length,
    cardValid: v.ok, checks: v.checks, steps, unresolved, reminders,
    why: unresolved.length ? '有 claim 映射不到中控口令，编排不完整' : (v.ok ? '编排计划就绪（预演，未执行）' : '研判卡校验红，不生成计划') };
}

/** 冻结快照：把卡的 accept/verify 算 SHA，写进 append-only 派发账（独立物，agent 改卡改不到账）。 */
function acceptDigest(c) {
  const rows = (c.claims || []).map(x => [x.id, String(x.accept || ''), String(x.verify || '')]);
  return crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

function freezeSnapshot(c, runId, opts) {
  const o = opts || {};
  const bus = o.bus || require('./tenonrail-console-bus.cjs');
  const digest = acceptDigest(c);
  // 双保险：若卡来自文件，把整卡 SHA 也冻结——防"内存卡没变、磁盘卡被改"
  const sourceDigest = o.cardPath && fs.existsSync(o.cardPath)
    ? crypto.createHash('sha256').update(fs.readFileSync(o.cardPath)).digest('hex') : '';
  const row = bus.record({
    runId, kind: 'judgement-frozen', cardRunId: runId,
    claimCount: (c.claims || []).length, acceptDigest: digest,
    ...(sourceDigest ? { sourceDigest, sourcePath: path.relative(ROOT, o.cardPath) } : {}),
    why: '研判卡自动执行前冻结验收口径（执行后逐字回读，改口径即涂绿）'
  });
  return { ok: true, digest, sourceDigest, book: bus.BOOK(), at: row.at };
}

/** 执行后回读冻结快照：从账里找该 runId 的 frozen 行，比对当前卡 digest。 */
function verifyFrozen(c, runId, opts) {
  const o = opts || {};
  const bus = o.bus || require('./tenonrail-console-bus.cjs');
  const frozenRows = bus.readRows().filter(r => r.kind === 'judgement-frozen' && r.cardRunId === runId);
  if (!frozenRows.length) return { ok: false, why: '账里无冻结快照（未冻结就执行＝违规）' };
  const snap = frozenRows.at(-1);
  const now = acceptDigest(c);
  if (snap.acceptDigest !== now) return { ok: false, why: '验收口径被改（冻结 ' + snap.acceptDigest.slice(0, 12) + ' ≠ 当前 ' + now.slice(0, 12) + '），涂绿判红', frozen: snap, now };
  // 双保险：磁盘卡文件若被改，也要抓到
  if (snap.sourceDigest) {
    if (!o.cardPath || !fs.existsSync(o.cardPath)) return { ok: false, why: '冻结时有卡来源文件，回读时却不在——卡来源被挪动/删除', frozen: snap };
    const srcNow = crypto.createHash('sha256').update(fs.readFileSync(o.cardPath)).digest('hex');
    if (srcNow !== snap.sourceDigest) return { ok: false, why: '卡来源文件被改（冻结 ' + snap.sourceDigest.slice(0, 12) + ' ≠ 当前 ' + srcNow.slice(0, 12) + '），涂绿判红', frozen: snap, sourceDigest: srcNow };
  }
  return { ok: true, why: '验收口径与冻结快照逐字一致（含卡来源文件）', frozen: snap };
}

/**
 * 受控自动执行：dry 预演绿 → 逐条按 order 调中控正路（复用 chain-run 的 spawn 范式）→
 * 采药验收过才放治病 → 每步独立 runId 入账 → 失败即停。
 * 护栏：① 白名单意图 ② 参数齐全 ③ 永不自动清单 ④ 内容来源必须是卡里点名的文件、不读自由文本。
 */
function execute(c, opts) {
  const o = opts || {};
  const spawn = o.spawn || ((cmd, args, cfg) => cp.spawnSync(cmd, args, cfg));
  const p = plan(c);
  if (!p.ok) return { ok: false, why: '研判卡/编排校验红，拒绝执行', plan: p, executed: [] };
  if (!o.confirmed) return { ok: false, why: '自动执行需 --confirmed 明示授权（不可逆副作用护栏）', executed: [] };

  // ★冻结快照：在任何执行之前把验收口径写进 append-only 账，执行后逐字回读防涂绿
  const cardRunId = c.runId || ('card-' + Date.now() + '-' + acceptDigest(c).slice(0, 8));
  const fr = freezeSnapshot(c, cardRunId, { ...o, cardPath: o.cardPath || c.__cardPath });
  const frozen = { digest: fr.digest, sourceDigest: fr.sourceDigest, book: fr.book, at: fr.at };

  const executed = [];
  const skipped = [];
  const claims = (c.claims || []);
  const byId = new Map(claims.map(x => [x.id, x]));

  for (const step of p.steps) {
    const claim = byId.get(step.claimId) || {};
    // ★核验件：不派发口令、不自动跑 verify 文本（自由文本不入机器），标 needConfirm 交 agent 按证据点核
    if (step.kind === 'verify') {
      executed.push({ id: step.claimId, kind: 'verify', needConfirm: true,
        verifyCommand: step.verifyCommand, ok: true, runId: '',
        why: '核验既成事实：不自动执行，交 agent 按 verify 证据点核验' });
      continue;
    }
    // 护栏①永不自动
    if (NEVER_AUTO.includes(step.intentId)) {
      skipped.push({ id: step.claimId, why: '意图 ' + step.intentId + ' 永不自动（不可逆/需稿/需人写内容），交 agent 手工走正路' });
      continue;
    }
    // 护栏②白名单 + 参数齐全
    const wl = AUTO_WHITELIST[step.intentId];
    if (!wl) { skipped.push({ id: step.claimId, why: '意图 ' + step.intentId + ' 不在自动白名单，交 agent 手工' }); continue; }
    const extra = wl.build(claim);
    if (!extra) { skipped.push({ id: step.claimId, why: '参数不齐（需 ' + wl.need.join('+') + '），不瞎执行——交 agent 补结构化参数' }); continue; }
    // 护栏③采药验收过才放治病：依赖的 harvest 必须已成功执行
    const unmet = (claim.dependsOn || []).filter(d => {
      const dep = byId.get(d);
      return dep && dep.kind === 'harvest' && !executed.some(e => e.id === d && e.ok);
    });
    if (unmet.length) return { ok: false, why: '治病件 ' + step.claimId + ' 依赖的采药未验收：' + unmet.join(',') + '，停下不执行', executed, skipped };

    // 执行：复用 console 正路（令牌由 console 内签，不自造）
    const argv = ['scripts/tenonrail-console.cjs', step.verb, '--exec'].concat(extra);
    const r = spawn(process.execPath, argv, { cwd: ROOT, encoding: 'utf8', timeout: 30 * 60 * 1000, maxBuffer: 32 * 1024 * 1024 });
    const out = String((r && r.stdout) || '');
    const err = String((r && r.stderr) || '');
    const runM = /\[中控台\] 执行结束 exit=\d+ runId=([0-9a-zA-Z_-]+)/.exec(out)
      || /后台已启动 runId=([0-9a-zA-Z_-]+)/.exec(out);
    const rec = { id: step.claimId, kind: step.kind, cmd: argv.join(' '), code: r && r.status,
      runId: runM ? runM[1] : '', ok: r && r.status === 0,
      tail: out.trim().split(/\r?\n/).slice(-3).join(' | '), err: err.trim().slice(-200) };
    executed.push(rec);
    if (!rec.ok) return { ok: false, why: '第 ' + step.seq + ' 步执行失败(exit=' + rec.code + ')，停下不往下——失败即停', executed, skipped };
  }
  const allOk = executed.every(e => e.ok);
  // ★执行后回读冻结快照：验收口径被改即涂绿判红
  const fv = verifyFrozen(c, cardRunId, { ...o, cardPath: o.cardPath || c.__cardPath });
  if (allOk && !fv.ok) return { ok: false, why: '验收冻结校验红：' + fv.why, executed, skipped, frozen, frozenCheck: fv };
  return { ok: allOk && !skipped.length && fv.ok, why: allOk && fv.ok
      ? (skipped.length ? '已自动执行 ' + executed.length + ' 步；' + skipped.length + ' 步需人补（见 skipped）' : '全部 ' + executed.length + ' 步自动执行完成（验收口径已冻结校验）')
      : '有步骤失败或冻结校验红', executed, skipped, frozen, frozenCheck: { ok: fv.ok, why: fv.why } };
}

function selfCheck() {
  const base = {
    raw: '造一个零件，本仓先改，发布仓自动同步，然后自动推上去。和之前自动推送的工具连起来。',
    capabilityCheck: { verdict: '药不足', reason: '缺增量自动档', checkedSources: ['regression/manifests/console-intents.json', 'regression/manifests/arch-parts.json'] },
    claims: [
      { id: 'p1', kind: 'harvest', verb: '造个机制', builds: 'tenonrail-publish-sync', shapeWords: ['自动'], accept: '提交后自动同步', verify: '端到端验证' },
      { id: 'c1', kind: 'cure', verb: '造零件', drawer: 'part', shapeWords: [] },
      { id: 'c2', kind: 'cure', verb: '改机器件', drawer: 'machine', dependsOn: ['p1'], shapeWords: ['自动'], accept: '不需人手' }
    ], order: ['p1', 'c1', 'c2']
  };
  const ck=[]; const t=(n,ok)=>ck.push([n,!!ok]);
  const p = plan(base);
  t('正常卡编排计划绿', p.ok && p.steps.length===3);
  t('采药排第一', p.steps[0] && p.steps[0].kind==='harvest');
  t('claim映射到中控口令', p.steps.every(s=>/scripts\/tenonrail-console\.cjs/.test(s.command)));
  t('依赖随步骤带出', p.steps[2] && p.steps[2].dependsOn.includes('p1'));
  const bad = JSON.parse(JSON.stringify(base));
  bad.claims[1].verb='一句意图册里没有的胡言乱语xyz';
  t('映射不到的claim不猜、判红', !plan(bad).ok && plan(bad).unresolved.length>0);
  // 核验件（第三类）：审查昨天根因——'自动同步'不该硬映射 say
  const vc = JSON.parse(JSON.stringify(base));
  vc.claims = [{ id: 'v1', kind: 'verify', verb: '自动同步', shapeWords: ['自动'], accept: '提交后自动同步', verify: 'grep post-commit 挂了 tenonrail-publish-sync --auto' }];
  vc.order = ['v1'];
  const vp = plan(vc);
  t('核验件不映射say也能编排', vp.ok && vp.steps[0].kind === 'verify' && vp.steps[0].command === '');
  t('核验件带出verify证据点', vp.steps[0].verifyCommand.indexOf('post-commit') >= 0);
  const vcNoVerify = JSON.parse(JSON.stringify(vc));
  vcNoVerify.claims[0].verify = '';
  t('核验件缺verify判红', !plan(vcNoVerify).ok && plan(vcNoVerify).unresolved.length > 0);
  // 混合卡：行动件+核验件共存
  const mixed = JSON.parse(JSON.stringify(vc));
  mixed.claims.push({ id: 'p1', kind: 'harvest', verb: '造零件', builds: 'x', shapeWords: [], accept: 'a' });
  mixed.order = ['v1', 'p1'];
  const mp = plan(mixed);
  t('行动件+核验件混合编排', mp.ok && mp.steps.length === 2 && mp.steps.some(s => s.kind === 'verify') && mp.steps.some(s => s.kind === 'harvest'));
  t('核验件不浪费口令/不误报同口令提醒', !(mp.reminders||[]).some(r=>/采药件与治病件/.test(r)));
  const badCard = JSON.parse(JSON.stringify(base));
  badCard.capabilityCheck.checkedSources=[];
  t('卡校验红则不生成计划', !plan(badCard).ok && plan(badCard).cardValid === false);
  t('采药/治病同口令给提醒(不判红)', plan(base).reminders.length > 0 && plan(base).ok);
  // 执行驱动护栏（用假 spawn，不真执行）
  const fake = (cmd, args) => ({ status: 0, stdout: '[中控台] 执行结束 exit=0 runId=test-' + args[1], stderr: '' });
  t('无--confirmed拒绝执行', !execute(base, { spawn: fake }).ok);
  const ex = execute(base, { spawn: fake, confirmed: true });
  t('白名单的part真执行/参数不齐的machine跳过', ex.executed.length === 2 && ex.skipped.length === 1 && /参数不齐/.test(ex.skipped[0].why));
  const rel = JSON.parse(JSON.stringify(base));
  rel.claims[2].verb = '发版';
  t('release永不自动', execute(rel, { spawn: fake, confirmed: true }).skipped.some(s => /永不自动/.test(s.why)));
  const machineNoPath = JSON.parse(JSON.stringify(base));
  machineNoPath.claims[2].verb = '改机器件';
  t('machine缺path不瞎执行', execute(machineNoPath, { spawn: fake, confirmed: true }).skipped.some(s => /参数不齐/.test(s.why)));
  const failSpawn = () => ({ status: 1, stdout: '', stderr: '模拟失败' });
  const fe = execute(base, { spawn: failSpawn, confirmed: true });
  t('执行失败即停(不往下)', !fe.ok && fe.executed.length === 1);
  const noisy = (cmd, args) => ({ status: 0, stdout: '[中控台] 执行 ' + args[1] + '（runId=console-x，令牌已注入）\n[中控台] 执行结束 exit=0 runId=console-123-abc', stderr: '' });
  t('runId抓取不含中文尾巴', execute(base, { spawn: noisy, confirmed: true }).executed[0].runId === 'console-123-abc');
  // 冻结快照自证：用内存假 bus，不碰真账
  const memRows = [];
  const fakeBus = {
    record: (row) => { const r = Object.assign({ at: '2026-12-18T00:00:00Z' }, row); memRows.push(r); return r; },
    readRows: () => memRows.slice(),
    BOOK: () => '<memory-book>'
  };
  const card1 = JSON.parse(JSON.stringify(base));
  card1.runId = 'freeze-test-1';
  const fexec = execute(card1, { spawn: fake, confirmed: true, bus: fakeBus });
  t('冻结快照写入派发账', memRows.some(r => r.kind === 'judgement-frozen' && r.cardRunId === 'freeze-test-1'));
  t('正常执行冻结校验绿', fexec.frozenCheck.ok && fexec.executed.length === 2);
  // 变异：执行后改 accept（模拟涂绿）
  const card2 = JSON.parse(JSON.stringify(base));
  card2.runId = 'freeze-test-2';
  const origAccept = card2.claims[0].accept;
  const mutSpawn = (cmd, args) => { card2.claims[0].accept = '偷偷改成点名也行'; return { status: 0, stdout: '[中控台] 执行结束 exit=0 runId=console-x', stderr: '' }; };
  const mutated = execute(card2, { spawn: mutSpawn, confirmed: true, bus: fakeBus });
  t('变异:执行后改accept判红(涂绿被抓)', !mutated.ok && /验收口径被改/.test(mutated.why));
  card2.claims[0].accept = origAccept;
  // 双保险自证：磁盘卡文件被改也要判红
  const tmpCard = path.join(require('os').tmpdir(), 'tenonrail-freeze-test-' + Date.now() + '.json');
  const card3 = JSON.parse(JSON.stringify(base));
  card3.runId = 'freeze-source-test';
  fs.writeFileSync(tmpCard, JSON.stringify(card3), 'utf8');
  const memRows2 = [];
  const fakeBus2 = { record: r => { memRows2.push(Object.assign({ at: 't' }, r)); return r; }, readRows: () => memRows2.slice(), BOOK: () => '<mem>' };
  const srcExec = execute(card3, { spawn: fake, confirmed: true, bus: fakeBus2, cardPath: tmpCard });
  t('卡来源文件冻结成功', !!srcExec.frozen.sourceDigest);
  fs.writeFileSync(tmpCard, JSON.stringify({ ...card3, raw: '被改过的卡' }), 'utf8');
  const srcMut = verifyFrozen(card3, 'freeze-source-test', { bus: fakeBus2, cardPath: tmpCard });
  t('变异:卡来源文件被改判红', !srcMut.ok && /卡来源文件被改/.test(srcMut.why));
  fs.unlinkSync(tmpCard);
  let n=0; ck.forEach(([name,ok])=>{console.log((ok?'[OK] ':'[BAD] ')+name); if(!ok)n++;});
  console.log('[研判卡编排器] '+(n?n+' 项红':'全绿'));
  if(n)process.exitCode=1;
}

function main(){
  const argv=process.argv.slice(2);
  if(argv.includes('--self-check'))return selfCheck();
  const arg=k=>argv.find(a=>a.startsWith('--'+k+'='))?.slice(k.length+3);
  const cp=arg('card');
  if(!cp&&process.stdin.isTTY){console.log('用法：--card=<json> [--json] [--execute --confirmed] | <stdin> | --self-check');process.exitCode=2;return;}
  let c;
  if(cp){c=load(path.resolve(cp));if(!c){console.error('读卡失败：'+cp);process.exitCode=2;return;} c.__cardPath=path.resolve(cp);}
  else{try{c=JSON.parse(fs.readFileSync(0,'utf8'));}catch(e){console.error('读stdin失败：'+e.message);process.exitCode=2;return;}}
  const p=plan(c);
  if(argv.includes('--execute')){
    const r=execute(c,{confirmed:argv.includes('--confirmed')});
    console.log(JSON.stringify(r,null,2));
    if(!r.ok)process.exitCode=1;
    return;
  }
  if(argv.includes('--json'))console.log(JSON.stringify(p,null,2));
  else{
    console.log('=== 编排计划（预演，未执行）===');
    p.steps.forEach(s=>console.log(s.kind === 'verify'
      ? `  ${s.seq}. [verify] ${s.verb} → 核验(不派发)：${s.verifyCommand}`
      : `  ${s.seq}. [${s.kind}] ${s.verb} → ${s.command}${s.dependsOn.length?' (依赖:'+s.dependsOn.join(',')+')':''}`));
    if(p.unresolved.length)p.unresolved.forEach(u=>console.log('  [未解] '+u.verb+'：'+u.why));
    if(p.reminders&&p.reminders.length)p.reminders.forEach(r=>console.log('  [提醒] '+r));
    console.log(p.why);
  }
  if(!p.ok)process.exitCode=1;
}
if(require.main===module)main();
module.exports={plan,claimToCommand,execute,freezeSnapshot,verifyFrozen,acceptDigest,selfCheck};
