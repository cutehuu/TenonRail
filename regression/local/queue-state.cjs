'use strict';
/* 防：!/拒绝标 dispatched/（ready/cutting/done 不得回退成 dispatched）；防：!/'ready', 'cutting'/；
   防：!/if \(inFlight\(q\)\) return null;/（不得退回「全局一份在飞」，名额按写窗计）；
   防：!/(prompt \|\| pending)/（批间不许拿「文件在盘」代替可投递三查）；
   防：!/return inFlightItems\(q\)\.length;/（在飞不许退回按条目计数——一窗压两件就把名额顶满）；
   防：!/Infinity/（疑虚占阈值不许调成永不过期）；
   防：!/const still = dm === null \? null/（体检 A4 不许把「目标稿不在盘」当没超时——没产出正是这一型） */
/* 正锁锚（§4.2-127 环名对齐：字面逐字对真码，改判据必须连着这里一起改，禁止把逻辑链字面改过来迁就套件）：
   function dispatchSlots(q) { ＋ if (flying >= slots) return null; ＋ function deliveryProof(root, q, nowMs, byDone, opts) {
   ＋ function sentArchives(root) { ＋ + '；待派=' + waiting.length ＋ deliverable(base, q, next)
   ＋ function flightAccount(q) { ＋ return flightAccount(q).count; ＋ function ghostMinFor(i) { ＋ ghostMinFor(i) ＋ core.ghostMinFor(i)
   ＋ function missingSessionNote(acct) { ＋ missingSessionNote(acct) ＋ opts.idleSessions ＋ delete m[id].writer_session ＋ queueTool.pendingSlots()
   ＋ a.indexOf('--session=') ＋ --session=<写窗会话 id> ＋ '幽灵在飞：' ＋ next-writer 显形：
   —— 前六枚在 scripts/lib/tenonrail-dispatch-core.cjs 与 scripts/tenonrail-queue.cjs；core.ghostMinFor(i) 与 queueTool.pendingSlots() 是体检那侧的转调；
   本件＝regression/local/queue-state.cjs（NEXTWRITER-STATE-FILTER 唯一锁件落点；§4.2-174 在「被改件＝本刀闸/规范文件清单点名的那把锁件自己」这一形上，核的是「该件全文路径字面（本行）＋readFileSync（下面的 read()/queued()）＋活路动作原文」三样同在正文）。
   delete m[id].writer_session 是复位支；--session=<写窗会话 id> 是投递写入端的窗号入口（缺它当场 exit 2，见 Q9/Q31a）；后两枚分别是型⑤红行与取件面显形行。
   DISPATCH-FILL-SLOTS 追加的正锁锚（逐字对真码；票 §四 四条反锁逐字同进 §自测回归 与本命名套件正文，注释不算的那两枚另有真 !/…/ 反锁）：
   function fillPlan(root, q, opts) ＋ function flightOccupancy(root, q, nowMs) ＋ function deliveryEvidence(root, i) ＋ function heartbeatRelease(root, i, nowMs)
   ＋ function freeSeats(root, q, injected, nowMs) ＋ compatSingleDispatched ＋ Math.min(cap, seats.free.length, wait.length) ＋ node scripts/tenonrail-queue.cjs --mark
   ＋ function readIdleSessions(args) ＋ function fillFace(plan) ＋ 心跳 note 照这句逐字写： ＋ 读窗是投件前置，不是可选步骤 ＋ 口头交稿 ＋ 心跳说闲但没点名这一件
   ＋ 已让位窗= ＋ 可投空位= ＋ busy＝真没空位 ＋ 可派面空＝待派 0 件 ＋ 占位账（让位那几扇不算位） ＋ ' 把各占一窗' ＋ 投失败重试一次；仍失败就别 mark（保留 writer=pending）。
   DRAFT-PATH-REQUIRED 追加的正锁锚与反锁（逐字对改后实物；稿内 §逻辑链／§实现细节／§自测回归 点到的每一串都在此出现一次）：
   必改九串——scripts/lib/tenonrail-dispatch-core.cjs 的 function namedDraft(root, i) ／ const DRAFT_LEGS = [ ／ function draftResolve(root, i)
   ＋ function draftMissingNote(root, i) ＋ function draftPath(root, i) { return draftResolve(root, i).rel; } ＋ const DRAFT_LEG_TEXT = '_drafts／02-在途／Cursor稿';
   ＋ function draftQuietMin(root, rel, nowMs) ＋ function draftBytes(root, rel)；scripts/tenonrail-queue.cjs 的 const gapWhy = core.draftMissingNote(ROOT, m[id]) ＋ const rd = readyDraftGaps(ROOT, q)
   ＋ function readyDraftGaps(root, q, headMs) ＋ function headCommitMs() ＋ m[id].readyAt = new Date().toISOString() ＋ if (m[id].writer === 'dispatched')。红名与文案串：目标稿未点名 ／ ready 位稿不在盘 ／ 不许标 cutting ／ 作者窗在飞 ／ 不成路径形 ／ 点名的路径取不到： ／ 声明早于定稿： ／ DRAFT_SETTLE_MIN。
   防（九枚禁止岔路，逐字与稿内同形；其中四枚另做成代码级真 !/ 反锁）：
   防：!/return m ? m[1] : ''/；防：!/head.indexOf(id) >= 0/；防：!/if (hits.length > 1) return hits[0]/；防：!/'[WARN] ' + id + ' 未点名/；
   防：!/if (gapWhy) throw/；防：!/proof.notes.push('ready 位稿不在盘/；防：!/if (m[id].writer !== 'dispatched')/；防：!/return rel ? rel : ''/；
   防：!/if (draftDone(root, i)) {\n      if (min === null)/（型②两形不许并回一条红） */
/* DISPATCH-REWORK-INFLIGHT-FORM 追加的正锁锚（逐字对改后实物；Q113—Q117 与三枚锁全在套件正文，注释不算）：
   声明早于定稿（返修在飞） ＋ 投递戳 ＋ 晚于 readyAt ＋ 作者窗忙闲取不到（心跳全缺）＝不催 ready ＋ 心跳缺件= ＋ 本形不吃心跳，只读两个戳与稿三值
   ＋ const reworkInFlight = Number.isFinite(rdy2) && Number.isFinite(dsp2) && dsp2 > rdy2; ＋ } else if (reworkInFlight) { ＋ } else if (win.src === '无') {
   ＋ notes.push('作者窗忙闲取不到 ＋ warnings.push('声明早于定稿（返修在飞） ＋ 红名「交稿未复位」两枚出口计数＝2。
   防：!/if \(win\.src === '无'\) return;/；防：!/if \(idle\.length === 0\) return;/；防：!/const DRAFT_SETTLE_MIN = (6|7|8|9|[1-9]\d+);/；防：!/const DISPATCH_STALE_MIN = (1[6-9]|[2-9]\d|\d{3,});/。 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

const TOOL = path.join(repoRoot(), 'scripts/tenonrail-queue.cjs');
const CORE = path.join(repoRoot(), 'scripts/lib/tenonrail-dispatch-core.cjs');
const queueTool = require(TOOL);
/* 阈值一律取现网常量（同 tenonrail-single-writer.cjs:25 取 watchdog.LOCK_LIMIT_MIN 的形），断言里不写分钟数 */
const STALE_MIN = queueTool.DISPATCH_STALE_MIN;
/* 疑虚占阈值同样取现网常量（派单第 3 条把旧的 90min 一刀换成按件分型，断言里照样不写分钟数） */
const GHOST_MIN = queueTool.GHOST_STALE_MIN;
function stampAgo(min) { return new Date(Date.now() - min * 60000).toISOString(); }
function dayStamp() { const x = new Date(); function p(n) { return (n < 10 ? '0' : '') + n; } return String(x.getFullYear()) + p(x.getMonth() + 1) + p(x.getDate()); }

function call(dir, args) {
  const write = args.some(a=>/^--(?:mark|slots|prioritize|reticket|external|register)(?:=|$)/.test(a));
  let env = process.env;
  // 在本夹具内签发本次确切动作，原项目的凭据和队列均不参与。
  if (write && !fs.existsSync(path.join(dir,'docs/wip/_派单通道.retired'))) {
    const rel='scripts/lib/tenonrail-console-gate.cjs', local=path.join(dir,rel);
    if (!fs.existsSync(local)) require('../lib/fixture-tree.cjs').copyRuntime(repoRoot(),dir,[rel]);
    const id='queue-test-'+require('crypto').randomUUID();
    env={...process.env,...require(local).actionEnv(dir,id,'lib/tenonrail-machine-books',['queue',...args]),TENONRAIL_CONSOLE_RUNID:id};
  }
  return spawnSync(process.execPath, [path.join(dir,'scripts','tenonrail-queue.cjs'),...args], {encoding:'utf8',env});
}
function item(id, extra) {
  return Object.assign({ id: id, title: id, status: 'waiting-writer', writer: 'pending', dispatch_prompt_file: 'prompt-A.txt' }, extra || {});
}
function queued(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'docs', 'wip', '_队列.json'), 'utf8'));
}
function read(rel) { return fs.readFileSync(path.join(repoRoot(), rel), 'utf8'); }

function currentQueue() {
  const file=path.join(repoRoot(),'docs','wip','_队列.json');
  return fs.existsSync(file) ? queueTool.load() : null;
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const runtime=require('../lib/fixture-repeat.cjs').repeatedRuntime(repoRoot());
  function copyQueue(dir,...extra) {
    runtime.copy(dir,['scripts/tenonrail-queue.cjs','scripts/tenonrail-batch-pipeline.cjs',...extra]);
  }
  function makeSandbox(items, slots) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-queue-state-'));
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'scripts', 'lib'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'docs', 'wip'), { recursive: true });
    copyQueue(dir);
    const reg = { version: 1, next: items[0].id, items: items };
    if (slots !== 'none') reg.dispatch_slots = slots || 1;
    fs.writeFileSync(path.join(dir, 'docs', 'wip', '_队列.json'), JSON.stringify(reg, null, 2));
    fs.writeFileSync(path.join(dir, 'prompt-A.txt'), 'A');
    fs.writeFileSync(path.join(dir, 'prompt-B.txt'), 'B');
    return dir;
  }
  const dirs = [];
  try {
    let d = makeSandbox([item('X', { status: 'ready' })]); dirs.push(d);
    let r = call(d, ['--next-writer']);
    pass('Q1 ready 已交稿不派', r.status === 0 && r.stdout.trim() === 'none');
    const retiredRoot=makeSandbox([item('A'),item('B')]);dirs.push(retiredRoot);
    const retiredDir=path.join(retiredRoot,'docs','wip'),retiredBook=path.join(retiredDir,'_队列.json');
    fs.writeFileSync(path.join(retiredDir,'_派单通道.retired'),'retired');
    const original=fs.readFileSync(retiredBook), entries=fs.readdirSync(retiredDir).sort().join('|');
    for (const argv of [['--mark','A','done'],['--slots','2'],['--prioritize','B'],
      ['--register','C','docs/wip/派单.txt','登记','1h','回读'],['--reticket','A','docs/wip/派单.txt'],['--external','B','cursor','handoff','回读']]) {
      const denied=call(retiredRoot,argv);
      pass('已下线队列在取写锁前拒绝 '+argv[0],denied.status===7 && /BLOCKED/.test(denied.stderr)
        && fs.readFileSync(retiredBook).equals(original) && fs.readdirSync(retiredDir).sort().join('|')===entries);
    }


    const ticketRoot=makeSandbox([item('A',{writer:'dispatched',writer_session:'busy'}),item('B')]);
    dirs.push(ticketRoot);
    const ticket='docs/wip/派单.txt', revised='docs/wip/返修.md', queueFile=path.join(ticketRoot,'docs/wip/_队列.json');
    const register=['--register','C',ticket,'补登工单','一小时','逐项核对'];
    const reticket=['--reticket','C',revised], external=['--external','C','cursor','handoff','移交复核'];
    for(const rel of [ticket,revised]) fs.writeFileSync(path.join(ticketRoot,rel),'隔离测试');
    const same=()=>[fs.readFileSync(queueFile,'utf8'),fs.statSync(queueFile).mtimeMs];
    let result=call(ticketRoot,register), added=queued(ticketRoot).items[2];
    pass('派单登记写入新条目及其自身的工时和备注',result.status===0 && added?.id==='C' && added.status==='waiting-writer' && added.writer==='pending' && added.eta==='一小时' && added.note==='逐项核对' && added.dispatch_prompt_file===ticket);
    const beforeInvalid=JSON.stringify(same());
    pass('重复登记、派单文件缺失和外派在飞条目均保留原件', [register,['--reticket','C','docs/wip/缺失.md'],['--external','A','cursor','handoff','移交复核']].every(args=>call(ticketRoot,args).status===2) && JSON.stringify(same())===beforeInvalid);
    result=call(ticketRoot,reticket);
    const beforeRepeat=JSON.stringify(same());
    pass('重复换票零写，其他条目保持原顺序',result.status===0 && call(ticketRoot,reticket).status===0 && queued(ticketRoot).items[2].dispatch_prompt_file===revised && JSON.stringify(same())===beforeRepeat && queued(ticketRoot).items.map(row=>row.id).join(',')==='A,B,C');
    result=call(ticketRoot,external);
    const beforeResend=JSON.stringify(same()); added=queued(ticketRoot).items[2];
    pass('外派保留原备注，重送同一缘由零写',result.status===0 && added.writer_ext==='cursor' && added.external_state==='handoff' && added.note.startsWith('逐项核对\n') && added.note.includes('移交复核') && call(ticketRoot,external).status===0 && JSON.stringify(same())===beforeResend);

    d = makeSandbox([item('X', { status: 'cutting' })]); dirs.push(d);
    r = call(d, ['--next-writer']);
    pass('Q2 cutting 开刀中不派', r.status === 0 && r.stdout.trim() === 'none');

    /* Q3 重钉：旧判据「一件在飞 → none」是全局一份在飞，双写窗下正是饿死第二窗的根；
       现语义＝名额占满才 none，有空位仍能给下一窗派件。窗号按 DISPATCH-OVERRIDE 后补＝让这一型真测「按窗占格」而不是缺窗号。 */
    d = makeSandbox([item('A', { writer: 'dispatched', writer_session: 'w-1' }), item('B', { dispatch_prompt_file: 'prompt-B.txt' })], 1); dirs.push(d);
    r = call(d, ['--next-writer']);
    pass('Q3 名额占满（1/1）才 none：在飞 dispatched 挡住待派件', r.status === 0 && r.stdout.trim() === 'none');

    d = makeSandbox([item('A', { writer: 'dispatched', dispatchedAt: stampAgo(1), writer_session: 'w-1' }), item('B', { dispatch_prompt_file: 'prompt-B.txt' })], 2); dirs.push(d);
    r = call(d, ['--next-writer']);
    let second = {};
    try { second = JSON.parse(r.stdout); } catch (e) {}
    pass('Q12 有空位（1/2）仍能给第二写窗派件（名额按窗计）', r.status === 0 && second.id === 'B');

    d = makeSandbox([item('A', { writer: 'dispatched', writer_session: 'w-1' }), item('A2', { writer: 'dispatched', writer_session: 'w-2' }), item('B', { dispatch_prompt_file: 'prompt-B.txt' })], 2); dirs.push(d);
    r = call(d, ['--next-writer']);
    pass('Q13 两名都占（2/2）才 none，不再是一件就 none', r.status === 0 && r.stdout.trim() === 'none');

    d = makeSandbox([item('X')]); dirs.push(d);
    r = call(d, ['--slots', '2']);
    pass('Q14 --slots 登记后队列可读（名额来源走工具，不手改 _队列.json）', r.status === 0 && queued(d).dispatch_slots === 2);

    d = makeSandbox([item('X')]); dirs.push(d);
    r = call(d, ['--slots', '0']);
    pass('Q15 --slots 拒非法值（exit 2）', r.status === 2);

    /* Q24＝单内验收①的忠实形状：10D 当年是「writer=dispatched＋无 dispatch_prompt_file」（待发件通道投出），
       这一型既证不了稿在哪，又把名额顶死 ⇒ 不等阈值就红（窗号补齐＝只测这一型，不与缺窗号混） */
    d = makeSandbox([item('B10D', { writer: 'dispatched', writer_session: 'w-1', dispatch_prompt_file: '' }), item('B10E', { dispatch_prompt_file: 'prompt-B.txt' })], 1); dirs.push(d);
    r = call(d, ['--check']);
    pass('Q24 10e 忠实形状必红（dispatched 无单可证＝投递无据）', r.status !== 0 && /投递无据：B10D/.test(String(r.stderr)));

    d = makeSandbox([item('B10D', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(STALE_MIN + 1), dispatch_prompt_file: '' }), item('B10E', { dispatch_prompt_file: 'prompt-B.txt' })], 1); dirs.push(d);
    r = call(d, ['--check']);
    pass('Q25 有戳但无单、超阈值同样必红（点名顶住名额的那一件）', r.status !== 0 && /投递无据：B10D/.test(String(r.stderr)));

    d = makeSandbox([item('A', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(1) })], 1); dirs.push(d);
    r = call(d, ['--check']);
    pass('Q26 未超阈值的待发件通道件不误红（红只在复位漏上，不在派单当拍）', r.status === 0 && !/投递无据/.test(String(r.stderr)));

    /* Q28/Q29＝待发位多槽化（主窗 16:2x 并入本刀：今天两次覆盖丢件）：并存必红，单份只报 */
    d = makeSandbox([item('X')], 1); dirs.push(d);
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_代写窗待发.txt'), '待投：X\n');
    fs.mkdirSync(path.join(d, 'docs', 'wip', '_代写窗待发'), { recursive: true });
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_代写窗待发', 'X.txt'), 'X\n');
    r = call(d, ['--check']);
    pass('Q28 待发位双通道并存必红（单份会顶掉目录槽）', r.status !== 0 && /双通道并存/.test(String(r.stderr)));

    d = makeSandbox([item('X')], 1); dirs.push(d);
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_代写窗待发.txt'), '待投：X\n');
    r = call(d, ['--check']);
    pass('Q29 仍是单份待发位只报不红（迁移期不拦当拍投递）', r.status === 0 && /单份文件/.test(String(r.stderr)));

    d = makeSandbox([item('X')], 1); dirs.push(d);
    let bpDir = require(path.join(d, 'scripts', 'tenonrail-batch-pipeline.cjs'));
    pass('Q30a 空目录槽不算待发证据（不许拿空槽冒充排队）', bpDir.pendingEvidence(d).any === false);
    fs.mkdirSync(path.join(d, 'docs', 'wip', '_代写窗待发'), { recursive: true });
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_代写窗待发', 'X.txt'), 'X\n');
    pass('Q30b 目录槽算待发证据（多槽读法接上）', bpDir.pendingEvidence(d).any === true
      && bpDir.pendingEvidence(d).slots.length === 1);

    d = makeSandbox([item('X')], 'none'); dirs.push(d); dirs.push(d);
    r = call(d, ['--check']);
    pass('Q16 未登记名额必红（缺省不静默当一份在飞）', r.status !== 0 && /名额未登记/.test(String(r.stderr)));

    /* Q17＝单内验收①：批 10e 当时形状反跑（10D 交稿后 writer 仍 dispatched、10E 有单待派）→ --check 必红 */
    d = makeSandbox([item('B10D', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(STALE_MIN + 1) }), item('B10E', { dispatch_prompt_file: 'prompt-B.txt' })], 1); dirs.push(d);
    fs.writeFileSync(path.join(d, 'prompt-A.txt'), '稿：`docs/wip/_drafts/D.md`');
    fs.mkdirSync(path.join(d, 'docs', 'wip', '_drafts'), { recursive: true });
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_drafts', 'D.md'), '写作成稿：齐\n');
    /* 11-03 DRAFT-PATH-REQUIRED §七：型②分档后"刚写下的稿"走 WARN 出口；这枚夹具要的是"已交稿仍未复位"那一形，
       故显式把稿件 mtime 设成静默 40 分钟（改的是夹具输入形状，不是这条判据的期望——期望一字未动） */
    fs.utimesSync(path.join(d, 'docs', 'wip', '_drafts', 'D.md'), new Date(Date.now() - 40 * 60000), new Date(Date.now() - 40 * 60000));
    /* 11-05 DISPATCH-REWORK-INFLIGHT-FORM 同笔补一枚注入：形B 之后"忙闲读不到"那一档不再升红，
       这枚夹具要的正是票 §三.3 那一形（窗确证空闲＋静默过阈），所以把 w-1 注进来＝把"读得到且空闲"这一前置做实；期望一字未动。 */
    r = call(d, ['--check', '--idle-sessions=w-1']);
    pass('Q17 10e 形状反跑必红（交稿未复位，点名挡住的那件）', r.status !== 0
      && /交稿未复位：B10D/.test(String(r.stderr)) && /批 10D|B10D/.test(String(r.stderr)));

    d = makeSandbox([item('B10D', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(STALE_MIN - 1) }), item('B10E', { dispatch_prompt_file: 'prompt-B.txt' })], 1); dirs.push(d);
    fs.writeFileSync(path.join(d, 'prompt-A.txt'), '稿：`docs/wip/_drafts/D.md`');
    fs.mkdirSync(path.join(d, 'docs', 'wip', '_drafts'), { recursive: true });
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_drafts', 'D.md'), '写作成稿：齐\n');
    r = call(d, ['--check']);
    pass('Q18 未超阈值不误红（阈值吃 DISPATCH_STALE_MIN，不写死分钟）', r.status === 0 && !/交稿未复位/.test(String(r.stderr)));

    /* Q19＝单内验收⑤：3b「已投未标」形状复现（待发件已归档、队列仍 pending 无 dispatchedAt）→ 必红 */
    d = makeSandbox([item('B', { dispatch_prompt_file: 'prompt-B.txt' })], 2); dirs.push(d);
    fs.mkdirSync(path.join(d, 'docs', 'wip', '_int'), { recursive: true });
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_int', '_代写窗待发.sent-' + dayStamp() + '-0000.txt'), fs.readFileSync(path.join(d, 'prompt-B.txt'), 'utf8'));
    r = call(d, ['--check']);
    pass('Q19 已投未标必红（归档留痕命中却仍 pending）', r.status !== 0 && /已投未标：B/.test(String(r.stderr)));

    /* Q20＝同型的豁免侧：事后补了 dispatchedAt（13:12 PEEL 就是这么收的）→ 不许再红 */
    d = makeSandbox([item('B', { dispatch_prompt_file: 'prompt-B.txt', dispatchedAt: new Date(Date.now() + 60000).toISOString() })], 2); dirs.push(d);
    fs.mkdirSync(path.join(d, 'docs', 'wip', '_int'), { recursive: true });
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_int', '_代写窗待发.sent-' + dayStamp() + '-0000.txt'), fs.readFileSync(path.join(d, 'prompt-B.txt'), 'utf8'));
    r = call(d, ['--check']);
    pass('Q20 留痕已对上不误红（真在飞与记账没上分得开）', r.status === 0 && !/已投未标/.test(String(r.stderr)));

    /* Q21＝单内要求 2：批间 [OK] 升级为可投递三查——名额占满时单在盘也不许报可投递 */
    d = makeSandbox([item('CUR', { status: 'ready', batch_family: 'x', next_batch: 'NEXT' }), item('FLY', { writer: 'dispatched', writer_session: 'w-1' }), item('NEXT', { dispatch_prompt_file: 'prompt-B.txt' })], 1); dirs.push(d);
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_托管.lock'), 'current=CUR\n');
    let bpRes = require(path.join(d, 'scripts', 'tenonrail-batch-pipeline.cjs')).check(d);
    pass('Q21 三查不过：名额占满时不再用「文件在盘」报可投递', bpRes.status === 'fail'
      && /可投递三查不过：名额占满 1\/1/.test(bpRes.lines.join('\n')));

    d = makeSandbox([item('CUR', { status: 'ready', batch_family: 'x', next_batch: 'NEXT' }), item('FLY', { writer: 'dispatched', writer_session: 'w-1' }), item('NEXT', { dispatch_prompt_file: 'prompt-B.txt' })], 2); dirs.push(d);
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_托管.lock'), 'current=CUR\n');
    bpRes = require(path.join(d, 'scripts', 'tenonrail-batch-pipeline.cjs')).check(d);
    pass('Q22 三查过：有空位＋pending＋单在盘才报可投递', bpRes.status === 'ok'
      && /批间可投递：CUR → NEXT/.test(bpRes.lines.join('\n')));

    d = makeSandbox([item('CUR', { status: 'ready', batch_family: 'x', next_batch: 'NEXT' }), item('NEXT', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(1), dispatch_prompt_file: 'prompt-B.txt' })], 2); dirs.push(d);
    fs.writeFileSync(path.join(d, 'docs', 'wip', '_托管.lock'), 'current=CUR\n');
    bpRes = require(path.join(d, 'scripts', 'tenonrail-batch-pipeline.cjs')).check(d);
    pass('Q23 三查不过：下一批 writer 非 pending 要写清缺哪条', bpRes.status === 'fail'
      && /下一批 writer=dispatched/.test(bpRes.lines.join('\n')));

    d = makeSandbox([item('B', { dispatch_prompt_file: 'prompt-B.txt' })]); dirs.push(d);
    r = call(d, ['--next-writer']);
    let out = {};
    try { out = JSON.parse(r.stdout); } catch (e) {}
    pass('Q4 可派件返回 JSON {id,prompt}（IDLE-BEAT-THROTTLE 之后：prompt＝派单件逐字＋机器附言两段拼，前段一个字不许动）',
      r.status === 0 && out.id === 'B' && out.prompt.indexOf('B') === 0
      && out.prompt === 'B' + require(CORE).writerBeatFooter());

    d = makeSandbox([item('B', { depends: ['Z'] })]); dirs.push(d);
    r = call(d, ['--next-writer']);
    pass('Q5 依赖未完成不派', r.status === 0 && r.stdout.trim() === 'none');

    d = makeSandbox([item('X', { status: 'ready' })]); dirs.push(d);
    r = call(d, ['--mark', 'X', 'dispatched']);
    pass('Q6 ready 拒标 dispatched（exit 2）', r.status === 2);

    pass('Q7 拒标后队列未回退', queued(d).items[0].writer === 'pending' && queued(d).items[0].status === 'ready');

    d = makeSandbox([item('X', { status: 'done', writer: 'done' })]); dirs.push(d);
    r = call(d, ['--mark', 'X', 'dispatched']);
    pass('Q8 done 拒标 dispatched（exit 2）', r.status === 2);

    d = makeSandbox([item('X')]); dirs.push(d);
    r = call(d, ['--mark', 'X', 'dispatched', '--session=w-9']);
    const marked = queued(d).items[0];
    /* Q9 重钉（DISPATCH-OVERRIDE ①）：旧形「--mark X dispatched」不带窗号＝把 05:4x 那条「按窗计只落在头注释上」的洞原样留下；
       现投递必须带 --session=，断言同时核 writer_session 真落盘（字段加了没人用＝假修） */
    pass('Q9 待派件可标 dispatched', r.status === 0 && marked.writer === 'dispatched' && !!marked.dispatchedAt && marked.writer_session === 'w-9');

    d = makeSandbox([item('X')]); dirs.push(d);
    r = call(d, ['--mark', 'X', 'dispatched']);
    pass('Q31a 缺窗号的 dispatched 标法当场拒（exit 2，不静默收下断链账）', r.status === 2 && /必须带 --session=/.test(String(r.stderr)));
    pass('Q31b 拒后条目未回退（writer 仍 pending、没被盖戳）', queued(d).items[0].writer === 'pending' && !queued(d).items[0].dispatchedAt);

    /* Q32＝18:1x 反跑三形之「缺窗号⇒红」：现网 05:4x 形状（dispatched 无窗号）在 --check 和 --next-writer 两处都显形 */
    d = makeSandbox([item('A', { writer: 'dispatched', dispatchedAt: stampAgo(1) }), item('B', { dispatch_prompt_file: 'prompt-B.txt' })], 2); dirs.push(d);
    r = call(d, ['--check']);
    pass('Q32 缺窗号当场红（不静默退回按件计）', r.status !== 0 && /缺窗号：A/.test(String(r.stderr)) && /--session=/.test(String(r.stderr)));
    r = call(d, ['--next-writer']);
    pass('Q32b 取件面同拍显形（stdout 仍是 JSON/none，红行落 stderr）', r.status === 0 && /\[READ\] next-writer 显形/.test(String(r.stderr)) && /缺窗号/.test(String(r.stderr)));

    /* Q33＝18:1x 反跑三形之「一窗两件⇒只占一格」＋「同窗双投的口子必须关死」（不许顺带第四条的机器形＝第 1 条那道留件） */
    d = makeSandbox([item('A', { writer: 'dispatched', writer_session: 'w-1' }), item('A2', { writer: 'dispatched', writer_session: 'w-1' }), item('B', { dispatch_prompt_file: 'prompt-B.txt' })], 2); dirs.push(d);
    r = call(d, ['--next-writer']);
    let dedup = {};
    try { dedup = JSON.parse(r.stdout); } catch (e) {}
    pass('Q33 同一窗压两件只占一格（1/2）⇒ 有空位仍给第二窗派件，不再饿死', r.status === 0 && dedup.id === 'B');
    pass('Q33b 名额去重读数只此一家（flightAccount 按窗数，缺窗号各占一格）', queueTool.flightAccount(queued(d)).count === 1);
    r = call(d, ['--mark', 'B', 'dispatched', '--session=w-1']);
    pass('Q33c 同窗双投当场拒＝留件（按窗去重后同窗双投正是饿死复发路径）', r.status === 2 && /已在飞/.test(String(r.stderr)));
    pass('Q33d 拒后 B 仍留在可派面（没被盖戳＝留件读数可复核）', queued(d).items[2].writer === 'pending' && !queued(d).items[2].dispatchedAt);

    /* Q34＝18:1x 反跑三形之「空闲窗×可派面非空⇒红」＋派单第 2 条的读数齐（件id／dispatchedAt／目标稿 mtime／窗） */
    d = makeSandbox([item('G', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(GHOST_MIN + 1), dispatch_prompt_file: 'prompt-B.txt' }), item('B')], 2); dirs.push(d);
    r = call(d, ['--check', '--idle-sessions=w-1']);
    pass('Q34 幽灵在飞必红（该窗现读空闲×可派面非空×超该型阈值）', r.status !== 0 && /幽灵在飞：G/.test(String(r.stderr)));
    pass('Q34b 红行把复位要用的读数端到面前（dispatchedAt／目标稿 mtime／窗号／可派面条数）', /dispatchedAt=/.test(String(r.stderr))
      && /目标稿.*mtime=/.test(String(r.stderr)) && /窗=w-1/.test(String(r.stderr)) && /可派面 1 条\(B@/.test(String(r.stderr)));
    pass('Q34c 只显形不自动复位：红后条目仍 dispatched（18:1x 裁定，工具不动手）', queued(d).items[0].writer === 'dispatched');
    r = call(d, ['--check']);
    pass('Q34d 两轨都没有（心跳零枚＋没注入）＝这一判读不出，只报不红（也不静默：[NOTE] 点名读不出的是哪一格）',
      r.status === 0 && /\[NOTE\].*忙闲读不出/.test(String(r.stderr)) && !/幽灵在飞：/.test(String(r.stderr)));

    /* Q35＝派单第 3 条（阈值按件分型不是放宽）＋验收要的「复位后名额释放、可派面重新非 none」 */
    d = makeSandbox([item('H', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(GHOST_MIN + 1), dispatch_prompt_file: 'prompt-B.txt', title: '归因复核某镜像腿可读性' }), item('H2', { writer: 'dispatched', writer_session: 'w-2', dispatchedAt: stampAgo(GHOST_MIN + 1), dispatch_prompt_file: 'prompt-B.txt' }), item('B')], 2); dirs.push(d);
    pass('Q35a 阈值按件分型：归因/复核取基准格、重刀取宽格，两档都不大于旧的 90min 一刀', queueTool.ghostMinFor(queued(d).items[0]) === GHOST_MIN
      && queueTool.ghostMinFor({ title: 'N2 批3 同族十一件重写' }) === queueTool.GHOST_HEAVY_MIN && queueTool.GHOST_HEAVY_MIN < 90);
    r = call(d, ['--next-writer']);
    pass('Q35b 两窗各占一件＝2/2 名额占满，可派面非空也取不到件（旧全局一份在飞的形状已作废）', r.status === 0 && r.stdout.trim() === 'none');
    r = call(d, ['--mark', 'H', 'pending']);
    const reset = queued(d).items[0];
    pass('Q35c --mark pending 复位到位（今晚四次手工复位绕的语义缺口，本刀落成状态位）', r.status === 0 && reset.writer === 'pending'
      && reset.status === 'waiting-writer' && !reset.writer_session && !reset.dispatchedAt);
    r = call(d, ['--next-writer']);
    let after = {};
    try { after = JSON.parse(r.stdout); } catch (e) {}
    pass('Q35d 复位后名额释放（1/2）且 --next-writer 从 none 变非 none（同夹具同 HEAD 前后对照，验收①；取到的是刚复位的 H＝数组序＝取件序）', r.status === 0 && after.id === 'H'
      && queueTool.flightAccount(queued(d)).count === 1);

    /* ── NEXTWRITER-STATE-FILTER（11-03）：取件面筛除表＋分类显形 ──
       派单第 4 条点名两形（只有 deferred／只有外派三元组 ⇒ 必须 none）；另四形是本窗现读补的：
       ①不回落（deferred 排在真可写件之前时必须取后者）＝11-03 那枚 nextWriter=ESCALATE-GATE 的原形；
       ②blocked 未带三元组也要筛（盘上 RAND-EARLY-SKIP-WIRE 只有 cursor、OTA-MATRIX-GAPS 两字段都缺
         ⇒ 派单注的「三项同生同灭」在现网不成立，只筛三元组照样把不可派活当可写）；
       ③④分类显形的读数——计数也是读数，逐条本拍现算，不抄上一拍。 */
    d = makeSandbox([item('X', { status: 'deferred' })]); dirs.push(d);
    r = call(d, ['--next-writer']);
    pass('Q36a 只有 deferred 待写＝老实打 none（派单第 4 条①形，不许回落到它）', r.status === 0 && r.stdout.trim() === 'none');

    d = makeSandbox([item('X', { status: 'blocked', writer_ext: 'cursor', external_state: 'handoff' })]); dirs.push(d);
    r = call(d, ['--next-writer']);
    pass('Q36b 只有外派三元组＝老实打 none（派单第 4 条②形）', r.status === 0 && r.stdout.trim() === 'none');

    d = makeSandbox([item('X', { status: 'blocked' })]); dirs.push(d);
    r = call(d, ['--next-writer']);
    pass('Q36c blocked 未带三元组也筛掉（现读否证"三项同生同灭"，整类不可派才不骗人）', r.status === 0 && r.stdout.trim() === 'none');

    d = makeSandbox([item('DEF', { status: 'deferred' }), item('OK', { dispatch_prompt_file: 'prompt-B.txt' })]); dirs.push(d);
    r = call(d, ['--next-writer']);
    let nl = {};
    try { nl = JSON.parse(r.stdout); } catch (e) {}
    pass('Q36d 不回落：deferred 排在前、后面有真可写件⇒取真可写那件（数组序＝取件序，与 Q35d 同形）', r.status === 0 && nl.id === 'OK');

    d = makeSandbox([item('X', { status: 'deferred' }), item('Y', { status: 'blocked', writer_ext: 'cursor', external_state: 'handoff' }), item('Z', { status: 'blocked' })]); dirs.push(d);
    r = call(d, ['--check']);
    pass('Q36e --check 分类显形：三类计数本拍现算（deferred 1／外派 1／blocked 未带三元组 1，在飞 0）', r.status === 0
      && /筛除=deferred 1／外派 1／在飞 0/.test(String(r.stdout))
      && /另 blocked 未带三元组 1（Z）/.test(String(r.stdout)));

    d = makeSandbox([item('X', { status: 'deferred' }), item('OK', { dispatch_prompt_file: 'prompt-B.txt' })]); dirs.push(d);
    r = call(d, ['--check']);
    pass('Q36f 反证形（验收②的夹具版）：同一夹具里筛除件之外补一件真可写⇒取件位当场非 none 且筛除数仍在报', r.status === 0
      && /nextWriter=OK/.test(String(r.stdout)) && /筛除=deferred 1/.test(String(r.stdout)));

    const blank = makeSandbox([item('A')]); dirs.push(blank);
    const real = currentQueue() ? spawnSync(process.execPath, [TOOL,'--check'],{encoding:'utf8'}) : call(blank,['--check']);
    pass('Q10 现网队列 --check 0', real.status === 0 && /\[OK\]/.test(real.stdout));

    pass('Q11 本套件已注册', read('regression/run.cjs').indexOf("require('./local/queue-state.cjs'),") >= 0);

    const src = read('scripts/tenonrail-queue.cjs');
    const bpsrc = read('scripts/tenonrail-batch-pipeline.cjs');
    pass('L2 禁 已交稿回标 dispatched', /拒绝标 dispatched/.test(src) && /'ready', 'cutting'/.test(src));
    /* L2 重钉：旧锁正向钉「一件在飞即 none」＝把全局一份在飞当对的；现禁这一形退回，改认名额比较 */
    pass('L2 禁 退回全局一份在飞', !/if \(inFlight\(q\)\) return null;/.test(src)
      && /if \(flying >= slots\) return null;/.test(src) && /function dispatchSlots\(q\)/.test(src));
    pass('L2 禁 批间用「文件在盘」代替投递证明', !/\(prompt \|\| pending\)/.test(bpsrc)
      && /deliverable\(base, q, next\)/.test(bpsrc) && /core\.deliverable|require\('\.\/lib\/tenonrail-dispatch-core\.cjs'\)/.test(bpsrc));
    const coreSrc = read('scripts/lib/tenonrail-dispatch-core.cjs');
    pass('L2 禁 复位阈值写死或放大', !/DISPATCH_STALE_MIN\s*=\s*(?:1[6-9]|[2-9]\d|\d{3,})/.test(coreSrc)
      && /min > DISPATCH_STALE_MIN/.test(coreSrc));
    pass('L2 禁 阈值或名额判据两处各写一份', !/DISPATCH_STALE_MIN\s*=/.test(src + bpsrc)
      && !/function dispatchSlots/.test(bpsrc));
    /* L2 重钉（DISPATCH-OVERRIDE ⑥）：旧锁字面是「不许再建 writer_session」——那时窗号无处可记、建它就是第二处名额来源。
       现窗号是去重键不是名额格：名额仍只从顶层 dispatch_slots 读（slotCap 一字未动），所以这一锁改成钉「不许出现第二处名额来源」，
       writer_session 只许当去重键；本把若被改回按件计数，下一条就红。 */
    pass('L2 禁 名额来源两套并存（选了队列常量就不许再建 writer_session）', (src.match(/q\.dispatch_slots\s*=/g) || []).length === 1
      && /q\.dispatch_slots = n;/.test(src) && !/\.dispatch_slots\s*=/.test(bpsrc + coreSrc)
      && /function dispatchSlots\(q\)/.test(coreSrc) && /function slotCap\(q\)/.test(coreSrc)
      && /dispatch_slots 一处/.test(src) && !/function slotCap/.test(src + bpsrc));
    pass('L2 禁 在飞退回按条目计数', !/return inFlightItems\(q\)\.length;/.test(coreSrc)
      && /return flightAccount\(q\)\.count;/.test(coreSrc) && /function flightAccount\(q\)/.test(coreSrc));
    /* 反锁（派单第 4 条点名两条）：①阈值不许调成永不过期、也不许宽回旧的 90min 一刀 ②目标稿没 mtime 不许当「没超时」 */
    const gHost = /const GHOST_STALE_MIN = (\d+);/.exec(coreSrc);
    const gHeavy = /const GHOST_HEAVY_MIN = (\d+);/.exec(coreSrc);
    pass('L2 禁 疑虚占阈值调成 Infinity 或放宽回 90min', !/Infinity/.test(coreSrc) && !!gHost && !!gHeavy
      && Number(gHost[1]) === GHOST_MIN && Number(gHeavy[1]) === queueTool.GHOST_HEAVY_MIN
      && Number(gHost[1]) <= 60 && Number(gHeavy[1]) < 90 && /min >= gmin/.test(coreSrc));
    const auditSrc = read('scripts/tenonrail-workflow-audit.cjs');
    pass('L2 禁 缺 mtime 当没超时（体检 A4 的静默时长只许往最坏算）', !/const still = dm === null \? null/.test(auditSrc)
      && /dm === null \|\| t === null \|\| dm <= t/.test(auditSrc) && /core\.ghostMinFor\(i\)/.test(auditSrc) && !/age > 90/.test(auditSrc));
    /* 反锁两条（NEXTWRITER-STATE-FILTER 派单第 2 条形制：真 !/re/.test()，字面按现网实取不凑词） */
    pass('!/ 禁 取件面筛除表被清空或删掉 deferred／blocked（清空＝本刀被无声撤销，挂起的活又当可派递出去）',
      !/const PICK_EXCLUDED = \[\s*\]/.test(coreSrc)
      && /const PICK_EXCLUDED = \[[^\]]*'deferred'[^\]]*'blocked'[^\]]*\];/.test(coreSrc)
      && /if \(pickExcluded\(i\)\) return false;/.test(coreSrc));
    pass('!/ 禁 取件面回落（nextWriter 里再写一趟兜底循环、或拿筛除表的 ids 当备选取件＝11-03 那枚 ESCALATE-GATE 的原形）', (function () {
      const body = (src.match(/function nextWriter\(q\) \{[\s\S]*?\n\}/) || [''])[0];
      return body.length > 0 && !/ids\.(deferred|external|blocked)\s*\[\s*0\s*\]/.test(src)
        && !/for \([^)]*of[^)]*screening/.test(body)
        && (body.match(/for \(/g) || []).length === 1
        && /if \(!dispatchable\(q, i\)\) continue;/.test(body);
    })());
    pass('!/ 禁 skipStatus 五枚被改宽或塞进挂起态（旧表管的是"标状态不许回退"那一族，与取件筛除是两本账；§实现细节 禁止列第 1 行的字面对象）',
      !/function skipStatus\(i\) \{ return \[[^\]]*'(deferred|blocked|waiting-writer)'/.test(coreSrc)
      && /function skipStatus\(i\) \{ return \['done', 'skipped', 'pending-decision', 'ready', 'cutting'\]\.indexOf\(i\.status\) >= 0; \}/.test(coreSrc));
    pass('!/ 禁 拿筛除表的 ids 当备选取件（ids.deferred[0] 这一形＝"没件了就挑一件挂起顶数"，与回落同罪；§实现细节 禁止列第 2 行的字面对象）',
      !/ids\.deferred\[0\]/.test(src) && !/ids\.(external|blocked)\[0\]/.test(src + coreSrc));
    pass('!/ 禁 新建 local/next-writer-filter.cjs 旁路套件（本刀判据只进本族正主；新建＝多一把注册、并行期还违派单硬边界①；§实现细节 禁止列第 5 行的字面对象）',
      !fs.existsSync(path.join(repoRoot(), 'regression/local/next-writer-filter.cjs'))
      && !/next-writer-filter/.test(read('regression/run.cjs') + read('regression/ci-subset.json')));
    pass('L2 正锁：筛除三枚都在 core（PICK_EXCLUDED／pickExcluded／externalTriple 一处定义，不许挪进 queue 侧另写一份）',
      /const PICK_EXCLUDED = \['deferred', 'blocked'\];/.test(coreSrc) && /function pickExcluded\(i\)/.test(coreSrc)
      && /function externalTriple\(i\)/.test(coreSrc) && !/function pickExcluded/.test(src) && !/const PICK_EXCLUDED/.test(src));
    pass('L2 禁 A4/A5 自己再写一份阈值或窗数', !/DISPATCH_STALE_MIN\s*=/.test(auditSrc) && !/GHOST_STALE_MIN\s*=/.test(auditSrc)
      && !/function flightAccount/.test(auditSrc) && /require\('\.\/lib\/tenonrail-dispatch-core\.cjs'\)/.test(auditSrc));

    /* ── DRAFT-PATH-REQUIRED（11-03 派单：目标稿四条腿＋投递 WARN＋ready 位红＋开切前置闸＋型②两形分档）十八格 ──
       沙箱一律自己建（mkdtemp＋复制脚本），绝不碰主树队列与 _台账.jsonl；整段自成一个块作用域；
       三枚新 API 先 typeof 兜住＝旧码那侧逐格红，不要 suite asserts=0 那种零覆盖形（API 在不在由 Q47 与 L2 反锁红出来）。 */
    {
    const coreTool = require(CORE);
    const hasResolve = typeof coreTool.draftResolve === 'function';
    const hasMissing = typeof coreTool.draftMissingNote === 'function';
    const hasReadout = typeof coreTool.readyDraftReadout === 'function';
    const SETTLE = typeof coreTool.DRAFT_SETTLE_MIN === 'number' ? coreTool.DRAFT_SETTLE_MIN : 5;
    const resolveFn = hasResolve ? coreTool.draftResolve : function () { return { rel: '', leg: '', notes: [], dead: '', none: true }; };
    const missingFn = hasMissing ? coreTool.draftMissingNote : function () { return ''; };
    const readoutFn = hasReadout ? coreTool.readyDraftReadout : function () { return { gaps: [], notes: [] }; };
    function dprBox(items, slots) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-dpr-state-'));
      dirs.push(dir);
      fs.mkdirSync(path.join(dir, 'docs/wip/_drafts'), { recursive: true });
      copyQueue(dir);
      fs.writeFileSync(path.join(dir, 'docs/wip/_队列.json'),
        JSON.stringify({ version: 1, next: items[0].id, items: items, dispatch_slots: slots === undefined ? 2 : slots }, null, 2));
      return dir;
    }
    function dprItem(id, extra) {
      return Object.assign({ id: id, title: id, status: 'waiting-writer', writer: 'pending',
        dispatch_prompt_file: 'docs/wip/_派单-' + id + '-2026-11-03.txt' }, extra || {});
    }
    function dprTicket(dir, id, text) {
      fs.writeFileSync(path.join(dir, 'docs/wip/_派单-' + id + '-2026-11-03.txt'), text);
    }
    function dprWrite(dir, rel, text) {
      const abs = path.join(dir, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, text);
    }
    function dprMtimeAgo(dir, rel, min) {
      const t = new Date(Date.now() - min * 60000);
      fs.utimesSync(path.join(dir, rel), t, t);
    }

    /* 形①：派单件缺那一行 ⇒ 投递成功、只警不退（退了这批在飞的活全卡住＝用假绿换假红） */
    let bd = dprBox([dprItem('W1')]);
    dprTicket(bd, 'W1', '条目 id＝`W1`\n题面：压根没写点名那一行。\n');
    let br = call(bd, ['--mark', 'W1', 'dispatched', '--session=sessA']);
    pass('Q37 缺目标稿那一行标 dispatched＝只警不退（exit 0 且账写进去，stderr 出 [WARN]）',
      br.status === 0 && br.stderr.indexOf('[WARN] ') >= 0 && br.stderr.indexOf('目标稿未点名') >= 0
      && queued(bd).items[0].writer === 'dispatched');
    /* 形①b：补上那一行（真在盘的稿）⇒ 同一条命令不吵（现网正例＝PLAN-APPLY-REPLAY-FG 那件 04:1x 补过） */
    dprWrite(bd, 'docs/wip/_drafts/W1-实施方案.md', '# 稿（W1 实施方案）\n写作成稿：齐\n');
    dprTicket(bd, 'W1', '条目 id＝`W1`\n目标稿：`docs/wip/_drafts/W1-实施方案.md`\n');
    br = call(bd, ['--mark', 'W1', 'dispatched', '--session=sessA']);
    pass('Q38 补那一行后同一条命令无 [WARN]', br.status === 0 && br.stderr.indexOf('[WARN] ') < 0);
    /* 形②：一行点名取到的不是路径形（10:33 现读本刀派单件读出的「／」＝散文里那对反引号被当点名） */
    bd = dprBox([dprItem('W2', { status: 'ready' })]);
    dprTicket(bd, 'W2', '只认那一行 `稿：`／`目标稿：`＋反引号路径\n');
    pass('Q39 散文里那对反引号不当点名（旧解析取到「／」＝假点名，比没写更坏）',
      hasResolve && coreTool.draftPath(bd, queued(bd).items[0]) === ''
      && resolveFn(bd, queued(bd).items[0]).notes.join('').indexOf('不成路径形') >= 0);
    /* 形③：两形分开印——「写了那行却取不到」与「压根没写」在文案里就是两串 */
    bd = dprBox([dprItem('R2x', { status: 'ready' })]);
    dprTicket(bd, 'R2x', '目标稿：`docs/02-在途-那份没落地的名字.md`\n');
    const whyDead = missingFn(bd, queued(bd).items[0]);
    bd = dprBox([dprItem('R3x', { status: 'ready' })]);
    dprTicket(bd, 'R3x', '条目 id＝`R3x`\n没有点名那一行。\n');
    const whyNone = missingFn(bd, queued(bd).items[0]);
    pass('Q40 两形不混：点名取不到带出那条路径，未点名带出三处目录名',
      whyDead.indexOf('点名的路径取不到（docs/02-在途-那份没落地的名字.md）') === 0 && whyDead.indexOf('未点名') < 0
      && whyNone.indexOf('未点名且三处（_drafts／02-在途／Cursor稿）都没找到') === 0 && whyNone.indexOf('docs/02-在途-那份') < 0);
    /* 形④：三条回落腿各命中一次（102 轮那句「六把 ready 全没稿」＝单腿误判，代价＝少起一把刀） */
    bd = dprBox([dprItem('K1', { status: 'ready' }), dprItem('K2', { status: 'ready' }), dprItem('K3', { status: 'ready' })]);
    ['K1', 'K2', 'K3'].forEach(function (id) { dprTicket(bd, id, '没有点名那一行。\n'); });
    dprWrite(bd, 'docs/Cursor稿-K99-K1-2026-11-03.md', '# 外派稿（K1）\n');
    dprWrite(bd, 'docs/wip/_drafts/K2的稿.md', '# 鲁班锁 · 某件（K2 实施方案 · 2026-11-03）\n');
    dprWrite(bd, 'docs/02-在途-某件实施方案-2026-11-03.md', '# 鲁班锁 · 另一件（K3 实施方案 · 2026-11-03）\n');
    pass('Q41 三腿各命中：Cursor 稿按文件名带 id／_drafts 与 02-在途 按标题行含 id',
      hasResolve && resolveFn(bd, queued(bd).items[0]).leg === 'Cursor稿'
      && resolveFn(bd, queued(bd).items[1]).leg === '_drafts'
      && resolveFn(bd, queued(bd).items[2]).leg === '02-在途');
    /* 反例：正文别处提到 id 不算命中（现网实物＝A2G 那件的「跨窗认领」句假命中过 NEXTWRITER 那件） */
    bd = dprBox([dprItem('X1', { status: 'ready' })]);
    dprTicket(bd, 'X1', '没有点名那一行。\n');
    dprWrite(bd, 'docs/wip/_drafts/别人的稿.md', '# 鲁班锁 · 别一件（OTHER-实施方案）\n\n跨窗认领：本刀还要动 X1 那件的面。\n');
    pass('Q42 标题行不含 id、只在正文提一句的稿不算本件目标稿（假命中反例）',
      resolveFn(bd, queued(bd).items[0]).rel === '' && hasReadout && readoutFn(bd, queued(bd)).gaps.length === 1);
    /* 同腿两份 ⇒ 取 mtime 最新并把份数显形（不猜、也不静默） */
    bd = dprBox([dprItem('M1', { status: 'ready' })]);
    dprTicket(bd, 'M1', '没有点名那一行。\n');
    dprWrite(bd, 'docs/wip/_drafts/M1-旧版.md', '# 稿（M1）\n旧版\n');
    dprWrite(bd, 'docs/wip/_drafts/M1-返修版.md', '# 稿（M1）\n返修版\n');
    dprMtimeAgo(bd, 'docs/wip/_drafts/M1-旧版.md', 40);
    dprMtimeAgo(bd, 'docs/wip/_drafts/M1-返修版.md', 5);
    const multi = resolveFn(bd, queued(bd).items[0]);
    pass('Q43 同腿两份取 mtime 最新且显形份数（返修稿与旧稿并存时不许静默任选）',
      multi.rel.indexOf('M1-返修版.md') > 0 && multi.notes.join('').indexOf('命中 2 份') >= 0);
    /* ready 位红：三处皆无必红，补上稿即转绿（现网 ready 位 6 把全部找得到稿＝改后 gaps=0 那一形，见 Q47） */
    bd = dprBox([dprItem('G1', { status: 'ready' })]);
    dprTicket(bd, 'G1', '没有点名那一行。\n');
    br = call(bd, ['--check']);
    const bRed = (br.stdout + br.stderr).split('\n').filter(function (x) { return x.indexOf('ready 位稿不在盘') >= 0; })[0] || '';
    const bExit = br.status;
    dprWrite(bd, 'docs/Cursor稿-K77-G1-2026-11-03.md', '# 稿（G1）\n');
    br = call(bd, ['--check']);
    pass('Q44 ready 位稿不在盘逐件红（点名到条目与那一形），补一份 Cursor 稿同夹具转 [OK]',
      bExit !== 0 && bRed.indexOf('ready 位稿不在盘：G1：未点名且三处') >= 0
      && br.status === 0 && br.stdout.indexOf('[OK] 队列合法') === 0);
    /* 开切前置闸：作者窗还在飞＝稿未定稿，开刀轮只准验收读数（103 轮 10:05:19 那拍的实物） */
    bd = dprBox([dprItem('C1'), dprItem('C2'), dprItem('C3'), dprItem('C4')]);
    call(bd, ['--mark', 'C1', 'dispatched', '--session=sessC']);
    br = call(bd, ['--mark', 'C1', 'cutting']);
    const bC1 = queued(bd).items[0];
    pass('Q45 writer=dispatched 标 cutting 当场拒（退 2、点名窗号与戳）且账一字未动',
      br.status === 2 && br.stderr.indexOf('不许标 cutting') >= 0 && br.stderr.indexOf('作者窗在飞（writer_session=sessC') >= 0
      && bC1.status === 'waiting-writer' && bC1.writer === 'dispatched');
    br = call(bd, ['--mark', 'C2', 'cutting']);
    const bC3 = queued(bd).items[2];
    pass('Q46 只拦 dispatched 这一种：writer=pending 与缺 writer 字段两种历史形仍能标 cutting，未点名的件一字未动',
      br.status === 0 && queued(bd).items[1].status === 'cutting'
      && call(bd, ['--mark', 'C4', 'cutting']).status === 0 && queued(bd).items[3].status === 'cutting'
      && bC3.status === 'waiting-writer');
    /* 现网账：这一条红＝真落了没稿的 ready 位，是把锁要显形的东西，不是套件坏 */
    const liveQueue = currentQueue();
    const source = liveQueue ? repoRoot() : dprBox([dprItem('Q47', {status:'ready'})]);
    if (!liveQueue) {
      dprTicket(source,'Q47','目标稿：\x60docs/wip/_drafts/Q47.md\x60\n');
      dprWrite(source,'docs/wip/_drafts/Q47.md','# Q47\n写作成稿：齐\n');
    }
    const bLive = queueTool.readyDraftGaps(source,liveQueue || queued(source));
    pass('Q47 已登记队列或隔离输入中的 ready 位逐件有稿，缺稿不得通过', hasReadout && bLive.red.length===0);
    pass('Q48 本套件自读面在册（被改件＝本件自己时，§4.2-174 要正文出现本件全文路径字面＋动作字面）',
      read('regression/local/queue-state.cjs').indexOf('ready 位稿不在盘') >= 0
      && read('regression/local/queue-state.cjs').indexOf('不许标 cutting') >= 0
      && read('regression/local/queue-state.cjs').indexOf('目标稿未点名') >= 0
      && read('regression/local/queue-state.cjs').indexOf('声明早于定稿') >= 0);
    /* ── §七：「齐」早于定稿的两形分档（表头那句不是定稿证据） ── */
    bd = dprBox([dprItem('S1', { writer: 'dispatched', writer_session: 'sessS', dispatchedAt: stampAgo(30) })]);
    dprTicket(bd, 'S1', '目标稿：`docs/wip/_drafts/S1-实施方案.md`\n');
    dprWrite(bd, 'docs/wip/_drafts/S1-实施方案.md', '# 鲁班锁 · 某件（S1 实施方案）\n写作成稿：齐\n');
    dprMtimeAgo(bd, 'docs/wip/_drafts/S1-实施方案.md', 1);
    br = call(bd, ['--check', '--idle-sessions=sessOther']);
    const sAll = String(br.stdout) + String(br.stderr);
    pass('Q49 稿仍在写（末次写字 1 分钟前＜阈值）却表头已「齐」⇒ 不催 ready、改打 [WARN] 声明早于定稿',
      sAll.indexOf('[WARN] 投递自证：声明早于定稿：S1') >= 0 && sAll.indexOf('交稿未复位：S1') < 0);
    /* 形①：同一把稿静默过阈值 ⇒ 「交稿未复位」必须照红，且红名带出静默分钟数（两形不并） */
    /* 同上一枚：形B 落地后这枚夹具必须自带"空闲确证"才测得到形三（票 §三.3），注入 sessS＝该窗读得到且空闲；期望一字未动 */
    dprMtimeAgo(bd, 'docs/wip/_drafts/S1-实施方案.md', SETTLE + 25);
    br = call(bd, ['--check', '--idle-sessions=sessS']);
    const sAll2 = String(br.stdout) + String(br.stderr);
    pass('Q50 稿静默过阈值 ⇒ 仍红「交稿未复位」并带出静默分钟数；同拍 [WARN] 不再出现（两形各自出口）',
      sAll2.indexOf('交稿未复位：S1') >= 0 && sAll2.indexOf('静默 ' + (SETTLE + 25) + ' 分钟≥' + SETTLE) >= 0
      && sAll2.indexOf('声明早于定稿：S1') < 0);
    /* 注入名单不含该窗＝读成"作者窗还在写"（activeTurnId 非空的机器形）；不注入名单时走静默档，不许静默当没超时 */
    dprMtimeAgo(bd, 'docs/wip/_drafts/S1-实施方案.md', 1);
    br = call(bd, ['--check']);
    const sAll3 = String(br.stdout) + String(br.stderr);
    pass('Q51 未注入空闲名单时不靠窗判、只按末次写字那一档判（读不出要显形，不许静默放过）',
      sAll3.indexOf('声明早于定稿：S1') >= 0
      && sAll3.indexOf('交稿未复位：S1') < 0);
    /* readyAt：--mark ready 要落下时刻；ready 位没稿但那是"本树读不出"时只报不红（105 轮 Q10 锁债那一型不能重演） */
    bd = dprBox([dprItem('T1'), dprItem('T2', { status: 'ready' })]);
    // Q53 用真实的较早提交核对 CLI 输出，临时目录不会继承提交入口的 Git 上下文。
    const fixtureEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)));
    const oldDate = '2001-01-01T00:00:00Z';
    const fixtureGit = args => spawnSync('git', args, { cwd: bd, encoding: 'utf8',
      env: { ...fixtureEnv, GIT_AUTHOR_DATE: oldDate, GIT_COMMITTER_DATE: oldDate } });
    const init = fixtureGit(['init', '--quiet', '--template=']);
    if (init.status !== 0) throw Error('无法初始化 Q53 的临时仓：' + init.stderr);
    const committed = fixtureGit(['-c','user.name=Fixture','-c','user.email=fixture@localhost',
      '-c','commit.gpgSign=false','-c','core.hooksPath=.git/hooks','commit','--quiet','--allow-empty','-m','fixture']);
    if (committed.status !== 0) throw Error('无法建立 Q53 的较早提交：' + committed.stderr);
    dprTicket(bd, 'T1', '没有点名那一行。\n');
    dprTicket(bd, 'T2', '没有点名那一行。\n');
    br = call(bd, ['--mark', 'T1', 'ready']);
    const t1 = queued(bd).items[0];
    pass('Q52 --mark ready 同笔落 readyAt（豁免判定的唯一时间依据，缺它就只能一律红）',
      br.status === 0 && typeof t1.readyAt === 'string' && Number.isFinite(Date.parse(t1.readyAt))
      && t1.status === 'ready' && t1.writer === 'pending');
    br = spawnSync(process.execPath, [path.join(bd,'scripts','tenonrail-queue.cjs'),'--check'],
      {cwd: bd, env: fixtureEnv, encoding: 'utf8'});
    const tAll = String(br.stdout) + String(br.stderr);
    const oneReady = { items: [{ id: 'T2', title: 'T2', status: 'ready', writer: 'pending', readyAt: new Date().toISOString(), dispatch_prompt_file: 'docs/wip/_派单-T2-2026-11-03.txt' }] };
    const gapFn = typeof queueTool.readyDraftGaps === 'function' ? queueTool.readyDraftGaps : function () { return { red: [], exempt: [], notes: [] }; };
    const gaps = gapFn(bd, oneReady, Date.now() - 3600000);
    const gaps2 = gapFn(bd, oneReady, Date.now() + 3600000);
    pass('Q53 分离树可见性豁免分得开：HEAD 早于 readyAt ⇒ exempt（只报）；HEAD 晚于 readyAt ⇒ 必 red；无 readyAt 的历史条目一律保守 red',
      gaps.exempt.length === 1 && gaps.red.length === 0
      && gaps2.red.length === 1 && gaps2.exempt.length === 0
      && br.status !== 0 && tAll.indexOf('ready 位稿不在盘：T2') >= 0
      && tAll.indexOf('ready 位稿不在盘（本树读不出）：T1') >= 0);
    pass('L2 禁 目标稿退回单腿解析（只认那一行、取到就当路径）', !/return m \? m\[1\] : ''/.test(coreSrc)
      && /function draftResolve\(root, i\)/.test(coreSrc)
      && /const DRAFT_LEGS = \[/.test(coreSrc) && /function readyDraftReadout\(root, q\)/.test(coreSrc));
    pass('L2 禁 把目标稿点名做成退 2（硬边界＝只警不退）', !/if \(gapWhy\) throw/.test(src)
      && /if \(gapWhy\) console\.error\(/.test(src) && /'\[WARN\] '/.test(src));
    pass('L2 禁 把开切前置闸写成"非 dispatched 都拒"（那会卡死正常开切）', !/if \(m\[id\]\.writer !== 'dispatched'\)/.test(src)
      && /if \(m\[id\]\.writer === 'dispatched'\)/.test(src) && /不许标 cutting/.test(src));
    pass('L2 禁 型②两形并回一条红（齐句早于定稿时必须走 WARN 出口）',
      !/if \(draftDone\(root, i\)\)\s*\{\s*if \(min === null\)/.test(coreSrc)
      && /function draftQuietMin\(root, rel, nowMs\)/.test(coreSrc) && /const DRAFT_SETTLE_MIN = /.test(coreSrc)
      && /warnings\.push\('声明早于定稿：'/.test(coreSrc) && /warnings: warnings/.test(coreSrc));
    }
    /* ── IDLE-BEAT-THROTTLE（11-04 派单三格：空拍不读会话／拍长 5→15 同源／忙闲改读写窗心跳）──
       沙箱自建：连 scripts/tenonrail-heartbeat.cjs 与 regression/lib/repo-root.cjs 一起复制，spawn 只落沙箱，绝不碰主树心跳与队列；
       新 API 一律 typeof 先兜住＝旧码那侧逐格红，不许 suite asserts=0 那种零覆盖形；阈值全取现网常量，断言里不写分钟数。 */
    {
    const coreTool = require(CORE);
    const hasBeats = typeof coreTool.idleWindows === 'function';
    const hasVerdict = typeof coreTool.beatVerdict === 'function';
    const hasProof = typeof coreTool.idleNoteProof === 'function';
    const hasFooter = typeof coreTool.writerBeatFooter === 'function';
    const BEAT_MIN = typeof coreTool.WRITER_BEAT_MIN === 'number' ? coreTool.WRITER_BEAT_MIN : 5;
    const STALE = typeof coreTool.WRITER_BEAT_STALE_MIN === 'number' ? coreTool.WRITER_BEAT_STALE_MIN : 0;
    const IDLE_TOK = typeof coreTool.IDLE_BEAT_TOKEN === 'string' ? coreTool.IDLE_BEAT_TOKEN : 'idle:none-无活';
    const MARK = typeof coreTool.WRITER_BEAT_MARK === 'string' ? coreTool.WRITER_BEAT_MARK : '【写窗心跳令·不计入派单件逐字自证】';
    const BEAT_PRE = typeof coreTool.WRITER_BEAT_PREFIX === 'string' ? coreTool.WRITER_BEAT_PREFIX : '_判活-writer-';
    const ibtCore = fs.readFileSync(CORE, 'utf8');
    const ibtQueue = fs.readFileSync(TOOL, 'utf8');
    const ibtHb = fs.readFileSync(path.join(repoRoot(), 'scripts', 'tenonrail-heartbeat.cjs'), 'utf8');
    function ibtBox(items, slots) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-ibt-state-'));
      dirs.push(dir);
      fs.mkdirSync(path.join(dir, 'docs/wip'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'regression/lib'), { recursive: true });
      copyQueue(dir,'scripts/tenonrail-heartbeat.cjs');
      fs.writeFileSync(path.join(dir, 'docs/wip/_队列.json'),
        JSON.stringify({ version: 1, next: items[0].id, items: items, dispatch_slots: slots === undefined ? 2 : slots }, null, 2));
      fs.writeFileSync(path.join(dir, 'prompt-A.txt'), '题面第一行\n题面第二行');
      fs.writeFileSync(path.join(dir, 'prompt-B.txt'), '题面第一行\n题面第二行');
      return dir;
    }
    function ibtItem(id, extra) {
      return Object.assign({ id: id, title: id, status: 'waiting-writer', writer: 'pending', dispatch_prompt_file: 'prompt-A.txt' }, extra || {});
    }
    /* 写一枚心跳（只落沙箱）：minAgo 决定超龄与否，note 前缀决定 busy 还是 delivered 声明 */
    function ibtBeat(dir, session, note, minAgo) {
      const at = Date.now() - minAgo * 60000;
      fs.writeFileSync(path.join(dir, 'docs/wip', BEAT_PRE + session + '.json'),
        JSON.stringify({ name: 'writer', session: session, at: new Date(at).toISOString(), epoch: Math.floor(at / 1000), note: note }, null, 2));
    }
    function ibtHbRun(dir, args) {
      return spawnSync(process.execPath, [path.join(dir, 'scripts', 'tenonrail-heartbeat.cjs')].concat(args), { encoding: 'utf8' });
    }

    /* ①空拍判定：正夹具＋两枚反夹具（待派>0 的两种形状都不许写成跳过） */
    pass('Q54 空拍判定＝取件 none 且可派面 0 才 skip（正夹具）', hasVerdict
      && JSON.stringify(coreTool.beatVerdict('', 0)) === JSON.stringify({ skip: true, token: IDLE_TOK, why: '取件=none 且可派面=0' }));
    pass('Q55 反夹具：待派>0（哪怕取件=none＝名额占满那一型）不许打读窗=跳过', hasVerdict
      && coreTool.beatVerdict('', 3).skip === false && coreTool.beatVerdict('B', 1).skip === false
      && coreTool.beatVerdict('', 1).token === '');
    {
      const bd = ibtBox([ibtItem('X', { status: 'ready' })]);
      const br2 = call(bd, ['--next-writer']);
      const err2 = String(br2.stderr);
      pass('Q56 --next-writer 真把那一行打到 stderr（stdout 仍是 none，不污染 JSON）',
        br2.status === 0 && String(br2.stdout).trim() === 'none'
        && err2.indexOf('[拍型] 读窗=跳过') >= 0 && err2.indexOf(IDLE_TOK) >= 0);
    }
    {
      const bd = ibtBox([ibtItem('A', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(1) }),
        ibtItem('B', { dispatch_prompt_file: 'prompt-B.txt' })], 1);
      const br2 = call(bd, ['--next-writer']);
      pass('Q57 现网那一大头（取件=none 因名额占满、可派面>0）当拍判读窗=必须，不是空拍',
        String(br2.stdout).trim() === 'none' && String(br2.stderr).indexOf('[拍型] 读窗=必须') >= 0
        && String(br2.stderr).indexOf('可派面=1') >= 0);
    }
    /* ③投递附言：派单件正文逐字在前，分界线之后才是机器加的心跳令 */
    {
      const bd = ibtBox([ibtItem('A')]);
      fs.writeFileSync(path.join(bd, 'prompt-A.txt'), '题面第一行\n题面第二行');
      const br2 = call(bd, ['--next-writer']);
      let got = null;
      try { got = JSON.parse(String(br2.stdout)); } catch (e) { got = null; }
      pass('Q58 prompt＝派单件逐字＋分界线＋心跳令（附言不混进逐字自证那一段）',
        !!got && hasFooter && got.prompt.indexOf('题面第一行\n题面第二行') === 0
        && got.prompt.indexOf(MARK) > got.prompt.indexOf('题面第二行')
        && got.prompt.indexOf('--name=writer') >= 0 && got.prompt.indexOf('--session=') >= 0
        && got.prompt.indexOf(String(BEAT_MIN) + ' 分钟') >= 0 && got.prompt.indexOf('delivered:') >= 0);
    }
    /* ③忙闲真源：心跳在盘就只认心跳，注入那份降为过渡兜底并显形 */
    {
      const bd = ibtBox([ibtItem('A', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(GHOST_MIN + 1) }),
        ibtItem('B', { dispatch_prompt_file: 'prompt-B.txt' })]);
      ibtBeat(bd, 'w-1', 'writing:A', 1);
      const br2 = call(bd, ['--check', '--idle-sessions=w-1']);
      const out2 = String(br2.stdout) + String(br2.stderr);
      pass('Q59 心跳在盘＝只认心跳源：注入被忽略并显形，本拍不判幽灵在飞（双源不是第二把尺）',
        hasBeats && out2.indexOf('空闲窗双轨同拍给出') >= 0 && out2.indexOf('幽灵在飞：') < 0);
    }
    {
      /* 同一份队列换一枚「只给别窗写过的」心跳＝机制已起，而 w-1 那扇读不出——缺件必须红，且绝不落进空闲名单 */
      const bd = ibtBox([ibtItem('A', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(GHOST_MIN + 1) }),
        ibtItem('B', { dispatch_prompt_file: 'prompt-B.txt' })]);
      ibtBeat(bd, 'w-9', 'writing:B', 1);
      const br3 = call(bd, ['--check', '--idle-sessions=w-1']);
      const out3 = String(br3.stdout) + String(br3.stderr);
      pass('Q60 反锁：在飞窗缺心跳＝当场红且绝不落进空闲名单（缺件不许当窗闲，注入也救不回来；WRITER-BEAT-GRACE 三态形＝红语逐字点名「真违规」那一态）',
        br3.status !== 0 && out3.indexOf('写窗心跳缺件＝真违规（不许当窗闲）') >= 0 && out3.indexOf('w-1') >= 0
        && out3.indexOf('真违规：') >= 0 && out3.indexOf('幽灵在飞：') < 0);
    }
    {
      const bd = ibtBox([ibtItem('A', { writer: 'dispatched', writer_session: 'w-1', dispatchedAt: stampAgo(GHOST_MIN + 1) }),
        ibtItem('B', { dispatch_prompt_file: 'prompt-B.txt' })]);
      const br2 = call(bd, ['--check']);
      const out2 = String(br2.stdout) + String(br2.stderr);
      pass('Q61 机制未起（零枚心跳且没注入）＝显形「忙闲读不出」，不凭空造红（读不出＝不判闲，也不判红）',
        out2.indexOf('忙闲读不出') >= 0 && out2.indexOf('写窗心跳缺件') < 0 && out2.indexOf('幽灵在飞：') < 0);
    }
    /* 纯函数两格：拍型行的成因句与忙闲三档来源都要只从 core 出（提示词与队列只转述，不再各写一份） */
    pass('Q62 beatVerdict 两分支都自带成因句（跳过说清两条都为 0，必须说清是哪一条不为 0）',
      hasVerdict && coreTool.beatVerdict('', 0).why === '取件=none 且可派面=0'
      && coreTool.beatVerdict('', 2).why === '取件=none／可派面=2' && coreTool.beatVerdict('B', 0).why === '取件=B／可派面=0');
    pass('Q63 三档来源读得出来：有心跳＝心跳源／只有注入＝注入源／两者都无＝无源（无源永不判闲）',
      hasBeats && (() => {
        const b1 = ibtBox([ibtItem('A', { writer: 'dispatched', writer_session: 'w-1' })]);
        ibtBeat(b1, 'w-1', 'writing:A', 1);
        const b2 = ibtBox([ibtItem('A', { writer: 'dispatched', writer_session: 'w-1' })]);
        const b3 = ibtBox([ibtItem('A', { writer: 'dispatched', writer_session: 'w-1' })]);
        const r1 = coreTool.idleWindows(b1, queued(b1), [], Date.now());
        const r2 = coreTool.idleWindows(b2, queued(b2), ['w-1'], Date.now());
        const r3 = coreTool.idleWindows(b3, queued(b3), [], Date.now());
        return r1.src === '心跳' && r1.rows[0].state === 'busy'
          && r2.src === '注入' && r2.rows[0].state === 'idle'
          && r3.src === '无' && r3.rows[0].state === 'busy' && r3.idle.length === 0;
      })());
    /* 反锁①的落点＝跨拍那一手：上一拍写的空拍标记，这一拍由 --check 对着队列核，红就点名 */
    {
      const bd = ibtBox([ibtItem('A', { dispatch_prompt_file: 'prompt-A.txt' })]);
      fs.writeFileSync(path.join(bd, 'docs/wip', '_判活-dispatch.json'),
        JSON.stringify({ name: 'dispatch', at: new Date().toISOString(), epoch: 0, note: IDLE_TOK }, null, 2));
      const br2 = call(bd, ['--check']);
      pass('Q64 上一拍写了 idle:none-无活 而本拍待派>0＝--check 当场红（跳过＝漏投这一格有牙齿，判定只在 idleNoteProof 一处）',
        hasProof && br2.status !== 0 && String(br2.stdout + br2.stderr).indexOf('空拍标记与队列不符') >= 0
        && String(br2.stdout + br2.stderr).indexOf(IDLE_TOK) >= 0);
      const bd3 = ibtBox([ibtItem('A', { status: 'ready' })]);
      fs.writeFileSync(path.join(bd3, 'docs/wip', '_判活-dispatch.json'),
        JSON.stringify({ name: 'dispatch', at: new Date().toISOString(), epoch: 0, note: IDLE_TOK }, null, 2));
      const br3 = call(bd3, ['--check']);
      pass('Q65 真空拍（可派面=0）才让这枚标记过（同一枚戳换队列状态即绿＝判据没被写成永红）',
        String(br3.stdout + br3.stderr).indexOf('空拍标记与队列不符') < 0);
    }
    /* 落笔端与读取端指的是同一枚文件：spawn 真写心跳，再让 --check 读它 */
    {
      const bd4 = ibtBox([ibtItem('A', { writer: 'dispatched', writer_session: 'sess-live', dispatchedAt: stampAgo(GHOST_MIN + 1) }),
        ibtItem('B', { dispatch_prompt_file: 'prompt-B.txt' })]);
      const br4 = ibtHbRun(bd4, ['--name=writer', '--session=../../pwn', '--note=writing:A']);
      const br5 = ibtHbRun(bd4, ['--name=writer', '--note=writing:A']);
      const br6 = ibtHbRun(bd4, ['--name=managed', '--session=sess-live', '--note=ok']);
      pass('Q66 writer 族三拦：窗号带路径退 2／缺窗号退 2／非 writer 族带 --session 退 2，三拦都不落任何文件',
        br4.status === 2 && br5.status === 2 && br6.status === 2
        && fs.readdirSync(path.join(bd4, 'docs/wip')).filter(function (n) { return n.indexOf('_判活') === 0; }).length === 0);
      const br7 = ibtHbRun(bd4, ['--name=writer', '--session=sess-live', '--note=writing:A']);
      const out7 = String(call(bd4, ['--check']).stdout + call(bd4, ['--check']).stderr);
      pass('Q67 心跳落盘的文件名＝判据件读的那一枚（写一次 --name=writer，--check 就不再说缺件＝两轨指同一文件）',
        br7.status === 0 && fs.existsSync(path.join(bd4, 'docs/wip', BEAT_PRE + 'sess-live.json'))
        && out7.indexOf('写窗心跳缺件') < 0 && out7.indexOf('幽灵在飞：') < 0);
      const br8 = ibtHbRun(bd4, ['--name=writer', '--session=sess-live', '--note=delivered:A']);
      const out8 = String(call(bd4, ['--check']).stdout + call(bd4, ['--check']).stderr);
      pass('Q68 delivered: 声明＝立刻判闲，虚占名额那一型照样红（交稿不必等超龄）',
        br8.status === 0 && out8.indexOf('幽灵在飞：A') >= 0);
      const bd5 = ibtBox([ibtItem('A', { writer: 'dispatched', writer_session: 'sess-live', dispatchedAt: stampAgo(GHOST_MIN + 1) }),
        ibtItem('B', { dispatch_prompt_file: 'prompt-B.txt' })]);
      /* 超龄只认心跳正文里的 at（不是文件 mtime——碰一下就"活"的戳不能当活证） */
      ibtBeat(bd5, 'sess-live', 'writing:A', STALE + 5);
      const rc9 = call(bd5, ['--check']);
      pass('Q69 超龄（间隔的 4 倍＝' + STALE + ' 分）才判闲：writing: 前缀的新心跳不算交稿，长命令期间不会被读成空闲',
        String(rc9.stdout + rc9.stderr).indexOf('幽灵在飞：A') >= 0);
    }
    pass('Q70 真实派单入口提供忙闲分界标志，空拍与有任务时动作相反',
      coreTool.WRITER_BEAT_MARK===MARK && ibtCore.includes(MARK)
      && coreTool.beatVerdict('',0).skip===true && coreTool.beatVerdict('A',0).skip===false);
    pass('Q71 阈值取数不写死：STALE＝4×间隔，且附言里那枚间隔由 WRITER_BEAT_MIN 出（改一处即同步）',
      STALE === BEAT_MIN * 4 && /const WRITER_BEAT_STALE_MIN = WRITER_BEAT_MIN \* 4;/.test(ibtCore)
      && /每 ' \+ WRITER_BEAT_MIN \+ ' 分钟/.test(ibtCore));
    pass('Q72 取件面的拍型行与附言都在 tenonrail-queue 正文（判据在 core，输出在 queue，各一家；动作字面按 indexOf 钉，不拿正则凑）',
      ibtQueue.indexOf("core.beatVerdict(n ? n.id : '', wait.length)") >= 0
      && ibtQueue.indexOf('prompt: n.prompt + core.writerBeatFooter()') >= 0
      && ibtQueue.indexOf("return { id: i.id, title: i.title, prompt: fs.readFileSync(path.join(ROOT, i.dispatch_prompt_file), ") >= 0);
    pass('Q73 判定只在 idleNoteProof 一处：心跳脚本只落笔，不 require 判据件、不自己数待派（动作字面按 indexOf 钉）',
      hasProof && ibtHb.indexOf('idleNoteProof') < 0 && ibtHb.indexOf('waitingForWriter') < 0
      && ibtHb.indexOf("require('./lib/tenonrail-dispatch-core.cjs')") < 0
      && ibtCore.indexOf("idleNoteProof(root, q, byDone, (lastBeat && lastBeat.note) || '')") >= 0);
    pass('!/ 禁 待派>0 也打读窗=跳过（只按取件判空＝今晚那 288 拍里大半会漏投）',
      !/if \(!nextId\) return \{ skip: true/.test(ibtCore) && /if \(!nextId && !waitingLen\) return \{ skip: true/.test(ibtCore));
    pass('!/ 禁 把缺心跳的窗当空闲（!beat 直接 return idle＝缺件永远判闲，幽灵在飞整型自灭）',
      !/if \(!beat\) return 'idle'/.test(ibtCore) && /if \(!beat\) return 'missing'/.test(ibtCore));
    pass('!/ 禁 空闲窗仍只从 --idle-sessions= 取（旧注入源当唯一轨＝③那一格等于没落）',
      !/const idle = \(opts && Array\.isArray\(opts\.idleSessions\)\) \? opts\.idleSessions : \[\];/.test(ibtCore)
      && /const win = idleWindows\(root, q, injected, now\);/.test(ibtCore) && /const idle = win\.idle;/.test(ibtCore));
    pass('!/ 禁 旧成因句回潮（「每拍把 activeTurnId=null 的写窗 id 逗号拼进来」＝频率改完还叫模型逐拍读会话）',
      !/每拍把 activeTurnId=null 的写窗 id 逗号拼进来/.test(ibtCore) && !/派单窗每拍把 activeTurnId=null/.test(ibtQueue));
    pass('!/ 禁 改 nextWriter 本体带附言（拼接只在 --next-writer 输出那一步；写进取件函数＝派单件逐字自证从此核不住改版）',
      !/dispatch_prompt_file\), 'utf8'\) \+ core\.writerBeatFooter\(\)/.test(ibtQueue)
      && /return \{ id: i\.id, title: i\.title, prompt: fs\.readFileSync\(path\.join\(ROOT, i\.dispatch_prompt_file\), 'utf8'\) \};/.test(ibtQueue));
    pass('!/ 禁 writer 族心跳落到队列之外的第二处目录／第二套文件名（判据只 docs/wip/ 那一族）',
      /path\.join\('docs', 'wip', WRITER_BEAT_PREFIX \+ String\(session \|\| ''\)\.trim\(\) \+ '\.json'\)/.test(ibtCore)
      && !/path\.join\('docs', 'wip', 'writer-'\)/.test(ibtCore));
    pass('!/ 禁 读不到队列就当空拍放过（宁红不静默：idleNoteProof 那一支不许改成 return ok:true）',
      !/if \(!q \|\| !Array\.isArray\(q\.items\)\) return \{ ok: true, why: '' \}/.test(ibtCore)
      && /if \(!q \|\| !Array\.isArray\(q\.items\)\) \{\s*return \{ ok: false/.test(ibtCore));
    /* ── WRITER-BEAT-GRACE（「写窗心跳缺件」由一态改三态，只咬第三态；题面＝docs/wip/_派单-WRITER-BEAT-GRACE-2026-11-04.txt §二／§三／§四／§六）
       必改字面逐字在此留一行：writerBeatMissingVerdict(root, item, nowMs)／WRITER_BEAT_GRACE_MIN／WRITER_BEAT_ORDER_AT／WRITER_BEAT_ORDER_TEXT／bySession／legacy／stalls／git log -S writerBeatFooter／新件未到期／旧件无令／真违规／已交回不双计／该件由旧表头投出，未收到心跳令
       反锁字面逐字在此留一行：Infinity／win.missing.join('、')／DISPATCH_STALE_MIN = 15 ── */
    {
    const wbgCoreTool = require(CORE);
    const wbgCore = fs.readFileSync(CORE, 'utf8');
    const GRACE = typeof wbgCoreTool.WRITER_BEAT_GRACE_MIN === 'number' ? wbgCoreTool.WRITER_BEAT_GRACE_MIN : 0;
    const ORDER_AT = typeof wbgCoreTool.WRITER_BEAT_ORDER_AT === 'number' ? wbgCoreTool.WRITER_BEAT_ORDER_AT : 0;
    const wbgState = typeof wbgCoreTool.writerBeatMissingVerdict === 'function';
    /* 形(a) 新件未到期：投递 GRACE−1 分钟、该窗无心跳（别窗有＝机制已起）⇒ 不 FAIL，逐字点名是哪一态 */
    {
      const bg = ibtBox([ibtItem('GRACE-A', { writer: 'dispatched', writer_session: 'w-new', dispatchedAt: stampAgo(GRACE - 1) }),
        ibtItem('WAIT-B', { dispatch_prompt_file: 'prompt-B.txt' })]);
      ibtBeat(bg, 'w-9', 'writing:WAIT-B', 1);
      const br = call(bg, ['--check']);
      const out = String(br.stdout) + String(br.stderr);
      pass('Q98 夹具形(a)＝投递 ' + (GRACE - 1) + ' 分钟且该窗无心跳⇒不 FAIL（写作期间本就不跑心跳，票 §一.1 那一形），并逐字点名「新件未到期」',
        br.status === 0 && out.indexOf('新件未到期') >= 0 && out.indexOf('写窗心跳缺件＝真违规') < 0
        && out.indexOf('GRACE-A') >= 0 && out.indexOf('w-new') >= 0);
    }
    /* 形(b) 真违规：超宽限＋无心跳＋目标稿不在盘 ⇒ 保持 FAIL，红语端到给出条目 id／窗号／分钟数 */
    {
      const bv = ibtBox([ibtItem('VIOL-B', { writer: 'dispatched', writer_session: 'w-old', dispatchedAt: stampAgo(GRACE + 15) }),
        ibtItem('WAIT-B', { dispatch_prompt_file: 'prompt-B.txt' })]);
      ibtBeat(bv, 'w-9', 'writing:WAIT-B', 1);
      const br = call(bv, ['--check']);
      const out = String(br.stdout) + String(br.stderr);
      pass('Q99 夹具形(b)＝投递 ' + (GRACE + 15) + ' 分钟＋无心跳＋稿不在盘⇒必红「真违规」，红语带条目 id／窗号／宽限分钟数（票 §二 末句：不许只报窗号）',
        br.status !== 0 && out.indexOf('写窗心跳缺件＝真违规（不许当窗闲）') >= 0
        && out.indexOf('VIOL-B') >= 0 && out.indexOf('w-old') >= 0
        && out.indexOf('真违规：') >= 0 && out.indexOf('超宽限 ' + GRACE + ' 分钟') >= 0
        && out.indexOf('幽灵在飞：') < 0);
    }
    /* 形(c) 已交回不双计：超宽限＋无心跳，但目标稿末次写字晚于投递 ⇒ 不 FAIL（那一格归「交稿未复位」） */
    {
      const bc = ibtBox([ibtItem('DONE-C', { writer: 'dispatched', writer_session: 'w-draft', dispatchedAt: stampAgo(GRACE + 15) }),
        ibtItem('WAIT-B', { dispatch_prompt_file: 'prompt-B.txt' })]);
      ibtBeat(bc, 'w-9', 'writing:WAIT-B', 1);
      fs.mkdirSync(path.join(bc, 'docs/wip/_drafts'), { recursive: true });
      fs.writeFileSync(path.join(bc, 'docs/wip/_drafts', 'x-DONE-C-2026-11-04.md'), '# 夹具稿 DONE-C\n');
      const br = call(bc, ['--check']);
      const out = String(br.stdout) + String(br.stderr);
      pass('Q100 夹具形(c)＝稿三值晚于投递⇒本支不 FAIL 也不双计（逐字点名「已交回不双计」，「交稿未复位」仍归它自己那一格）',
        br.status === 0 && out.indexOf('已交回不双计') >= 0 && out.indexOf('写窗心跳缺件＝真违规') < 0
        && out.indexOf('x-DONE-C-2026-11-04.md') >= 0);
    }
    /* 形(d) 旧件无令：dispatchedAt 早于令生效时刻 ⇒ 降 [WARN] 显形、不进 stalls（时刻取 core 常数，明天跑也成立） */
    {
      const bl = ibtBox([ibtItem('OLD-D', { writer: 'dispatched', writer_session: 'w-legacy',
        dispatchedAt: new Date(ORDER_AT - 60000).toISOString() }),
        ibtItem('WAIT-B', { dispatch_prompt_file: 'prompt-B.txt' })]);
      ibtBeat(bl, 'w-9', 'writing:WAIT-B', 1);
      const br = call(bl, ['--check']);
      const out = String(br.stdout) + String(br.stderr);
      pass('Q101 夹具形(d)＝投递早于心跳令生效时刻⇒降 [WARN] 且逐字「该件由旧表头投出，未收到心跳令」，一条 FAIL 都不许多打（旧账不追）',
        br.status === 0 && out.indexOf('旧件无令') >= 0
        && out.indexOf('该件由旧表头投出，未收到心跳令') >= 0 && out.indexOf('写窗心跳缺件＝真违规') < 0);
    }
    pass('Q102 纯函数四态直调（不吃现网盘）：读不出 dispatchedAt＝保守真违规（宁红不静默）；三档时刻各自命中；忙闲三档仍只由 writerBeatState 一家判', (function () {
      if (!wbgState) return false;
      const now = Date.now();
      const bd = ibtBox([ibtItem('PURE-A')]);
      const mk = function (extra) { return Object.assign({ id: 'PURE-A', title: 'PURE-A', status: 'waiting-writer',
        writer: 'dispatched', writer_session: 'w-pure', dispatch_prompt_file: 'prompt-A.txt' }, extra || {}); };
      const noStamp = wbgCoreTool.writerBeatMissingVerdict(bd, mk({ dispatchedAt: '不是时刻' }), now);
      const g = wbgCoreTool.writerBeatMissingVerdict(bd, mk({ dispatchedAt: new Date(now - (GRACE - 1) * 60000).toISOString() }), now);
      const v = wbgCoreTool.writerBeatMissingVerdict(bd, mk({ dispatchedAt: new Date(now - (GRACE + 9) * 60000).toISOString() }), now);
      const o = wbgCoreTool.writerBeatMissingVerdict(bd, mk({ dispatchedAt: new Date(ORDER_AT - 60000).toISOString() }), now);
      return noStamp.state === 'violation' && g.state === 'grace' && v.state === 'violation' && o.state === 'old-order'
        && g.label === '新件未到期' && o.label === '旧件无令' && v.label === '真违规'
        && wbgCore.indexOf("if (!beat) return 'missing';") >= 0;
    })());
    pass('Q103 只此一家：writerBeatMissingVerdict 全仓定义一枚（indexOf===lastIndexOf），且它不返回 idle／busy（判的是缺件归不归 FAIL，不是第二把忙闲尺）',
      wbgCore.indexOf('function writerBeatMissingVerdict(root, item, nowMs) {') >= 0
      && wbgCore.indexOf('function writerBeatMissingVerdict(root, item, nowMs) {') === wbgCore.lastIndexOf('function writerBeatMissingVerdict(root, item, nowMs) {')
      && !/function writerBeatMissingVerdict[\s\S]{0,1600}return \{ state: 'idle'/.test(wbgCore)
      && !/function writerBeatMissingVerdict[\s\S]{0,1600}return \{ state: 'busy'/.test(wbgCore)
      && /const win = idleWindows\(root, q, injected, now\);/.test(wbgCore));
    pass('Q104 Q10 语义一字未改：仍要求现网 --check 退出码 0 且 stdout 带 [OK]（本刀治的是上游误报，不许把 Q10 改成"忽略 FAIL 只看汇总行"；字面按 indexOf 钉，不拿正则凑）',
      read('regression/local/queue-state.cjs').indexOf("pass('Q10 现网队列 --check 0', real.status === 0 && /\\[OK\\]/.test(real.stdout));") >= 0);
    pass('Q105 没顺手改别的阈值：DISPATCH_STALE_MIN 15／GHOST_STALE_MIN 20／GHOST_HEAVY_MIN 40／DRAFT_SETTLE_MIN 5 四枚逐字仍在，宽限单立一枚不借别人的数',
      /const DISPATCH_STALE_MIN = 15;/.test(wbgCore) && /const GHOST_STALE_MIN = 20;/.test(wbgCore)
      && /const GHOST_HEAVY_MIN = 40;/.test(wbgCore) && /const DRAFT_SETTLE_MIN = 5;/.test(wbgCore)
      && /const WRITER_BEAT_GRACE_MIN = 15;/.test(wbgCore) && GRACE === 15);
    pass('!/ 禁 宽限写成 Infinity／999／1e9（那等于把"不许当窗闲"这一格拆了＝票 §三.1 点名的删尺形）',
      !/WRITER_BEAT_GRACE_MIN\s*=\s*(Infinity|999|1e9)/.test(wbgCore) && !/Infinity/.test(wbgCore));
    pass('!/ 禁 第三态被删／缺件一律红回潮（单态旧形那一支＝缺件一律进 stalls，第三态没了；旧字面在上一行正则里逐字钉住）',
      !/stalls\.push\('写窗心跳缺件（不许当窗闲）：' \+ win\.missing\.join/.test(wbgCore)
      && /if \(bad\.length\) stalls\.push\('写窗心跳缺件＝真违规（不许当窗闲）：'/.test(wbgCore)
      && /const bad = \[\];/.test(wbgCore) && /bad\.push\(i\.id/.test(wbgCore));
    pass('!/ 禁 把已交回那一形双计（delivered 只许走 notes，不许同时进 stalls 与「交稿未复位」）',
      !/state === 'delivered'\) bad\.push/.test(wbgCore) && !/state === 'delivered'\) warnings\.push/.test(wbgCore)
      && /else grace\.push\(i\.id/.test(wbgCore));
    pass('!/ 禁 只报窗号不报态（红语少了「真违规：」或条目 id＝票 §二 末句那格没落）',
      !/stalls\.push\('写窗心跳缺件＝真违规（不许当窗闲）：' \+ win\.missing\.join/.test(wbgCore)
      && /v\.label \+ '：' \+ v\.why/.test(wbgCore) && /bad\.push\(i\.id \+ '（窗 '/.test(wbgCore));
    }
    }
    const liveQueue = currentQueue();
    pass('Q27 已登记名额可读，缺少名额不得推定有效',
      (liveQueue ? queueTool.dispatchSlots(liveQueue)!==null : queueTool.dispatchSlots({dispatch_slots:2})===2)
      && queueTool.dispatchSlots({})===null);
    /* Q74—Q88＝DISPATCH-FILL-SLOTS（11-04）：派单窗改成「一拍按空位投满」，占位账按窗活动＋稿实物两面去重。
       夹具全在 makeSandbox 那棵临时根里自造（条目＋派单件＋稿实物＋投递戳＋窗号＋写窗心跳件），绝不碰主树队列与 _判活-writer-* 实物。 */
    {
      function fsW(dir, rel, text) {
        const abs = path.join(dir, rel.replace(/\//g, path.sep));
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, text, 'utf8');
        return abs;
      }
      function mtAgo(dir, rel, min) {
        const t = new Date(Date.now() - min * 60000);
        fs.utimesSync(path.join(dir, rel.replace(/\//g, path.sep)), t, t);
      }
      function ticketFor(dir, ids) {
        ids.forEach(function (id) {
          fs.writeFileSync(path.join(dir, 'ticket-' + id + '.txt'),
            '条目 id＝`' + id + '`\n目标稿：`docs/wip/_drafts/' + id + '.md`\n', 'utf8');
        });
      }
      function flying(id, session, min) {
        return item(id, { status: 'writing', writer: 'dispatched', writer_session: session, dispatchedAt: stampAgo(min), dispatch_prompt_file: 'ticket-' + id + '.txt' });
      }
      function beatOf(dir, session, note, min) {
        fsW(dir, 'docs/wip/_判活-writer-' + session + '.json',
          JSON.stringify({ session: session, at: stampAgo(min), note: note }, null, 2));
      }

      /* 形①（票 §六.1）：两扇合格空窗＋可派面 3 件 ⇒ 一拍投 2 件，逐件带窗号 */
      const d1 = makeSandbox([item('A'), item('B'), item('C')], 4); dirs.push(d1);
      const r1 = call(d1, ['--next-writer', '--idle-sessions=S1,S2']);
      const j1 = JSON.parse(String(r1.stdout).split('\n').filter(Boolean)[0]);
      pass('Q74 形①一拍投满：两扇合格空窗＋待派 3 件 ⇒ fill.seats=2、rows 两件各带自己的窗号与 --mark 命令行', r1.status === 0
        && j1.fill.seats === 2 && j1.fill.rows.length === 2
        && j1.fill.rows[0].id === 'A' && j1.fill.rows[1].id === 'B'
        && j1.fill.rows[0].session === 'S1' && j1.fill.rows[1].session === 'S2'
        && j1.fill.rows[0].markCmd === 'node scripts/tenonrail-queue.cjs --mark A dispatched --session=S1'
        && j1.fill.rows[1].markCmd === 'node scripts/tenonrail-queue.cjs --mark B dispatched --session=S2');
      pass('Q75 反锁①（票 §四.1）：同拍内 id 不重复、窗号不重复（一件一窗，绝不双投，也不两件挤同一扇），且没有一件不带窗号', (function () {
        const ids = j1.fill.rows.map(function (r) { return r.id; });
        const ses = j1.fill.rows.map(function (r) { return r.session; });
        return new Set(ids).size === ids.length && new Set(ses).size === ses.length
          && j1.fill.rows.every(function (r) { return !!r.session; });
      })());
      pass('Q76 票 §三.2＋§六.3：投满那拍心跳逐字「名额=a/b 待派=c＝a 把各占一窗」，且写明投失败别 mark（保留 pending）',
        /\[FILL\] 心跳 note 照这句逐字写：名额=2\/4 待派=1＝2 把各占一窗/.test(String(r1.stderr))
        && /投失败重试一次；仍失败就别 mark（保留 writer=pending）/.test(String(r1.stderr))
        && /\[FILL\] 一拍投满＝2 件（座位来源=注入/.test(String(r1.stderr)));

      /* 反锁②（票 §四.2）：待派>0 而这一拍没读窗 ⇒ 不许投满，也不许拿 slots 反推空位；单件旧形仍在（不冻死队列） */
      const d2 = makeSandbox([item('A'), item('B')], 4); dirs.push(d2);
      const r2 = call(d2, ['--next-writer']);
      const j2 = JSON.parse(String(r2.stdout).split('\n').filter(Boolean)[0]);
      pass('Q77 反锁②：没读窗 ⇒ seats=0 不投满，旧形仍递一件，显形点名「读窗是投件前置，不是可选步骤」，心跳那把按 1 算不写成 0', r2.status === 0
        && j2.fill.seats === 0 && j2.fill.readWindow === false && j2.id === 'A'
        && /\[FILL\] 读窗未注入＝本拍不投满（待派 2 件在盘）/.test(String(r2.stderr))
        && /待派>0 时读窗是投件前置，不是可选步骤/.test(String(r2.stderr))
        && /按 1 把算，别写成 0/.test(String(r2.stderr))
        && /名额=1\/4 待派=1＝1 把各占一窗/.test(String(r2.stderr)));

      /* 形②（票 §六.2）＋§三.4：稿实物不晚于投递＝口头交稿仍占位；稿晚于投递＝已交回未复位才让位（注入轨那一侧） */
      const d3 = makeSandbox([item('A'), flying('P', 'S9', 60), flying('Q', 'S8', 60)], 2); dirs.push(d3);
      fsW(d3, 'docs/wip/_drafts/P.md', '# 稿（P）\n写作成稿：齐\n'); mtAgo(d3, 'docs/wip/_drafts/P.md', 1);
      fsW(d3, 'docs/wip/_drafts/Q.md', '# 稿（Q）\n还没写完\n'); mtAgo(d3, 'docs/wip/_drafts/Q.md', 120);
      ticketFor(d3, ['P', 'Q']);
      const r3 = call(d3, ['--next-writer', '--idle-sessions=S9,S8']);
      const j3 = JSON.parse(String(r3.stdout).split('\n').filter(Boolean)[0]);
      pass('Q78 形②：S8 那扇的稿 mtime 不晚于投递＝口头交稿 ⇒ 判不合格、不当座位；只有稿已晚于投递的 S9 让位，rows 排到 S9', r3.status === 0
        && j3.fill.seats === 1 && j3.fill.rows.length === 1
        && j3.fill.rows[0].session === 'S9' && j3.fill.rows[0].id === 'A'
        && String(j3.fill.returned[0]).indexOf('P@S9') === 0 && j3.fill.returned.length === 1
        && j3.fill.capacity === 1);
      const r3b = call(d3, ['--next-writer', '--idle-sessions=S8']);
      const j3b = JSON.parse(String(r3b.stdout).split('\n').filter(Boolean)[0]);
      pass('Q79 两面判据的另一半：只把"口头交稿"那扇注进来 ⇒ 座位 0（busy），但占位账已把已交回那扇摘掉＝capacity 从 0 变 1、取件仍拿到件',
        r3b.status === 0 && j3b.id === 'A' && j3b.fill.seats === 0 && j3b.fill.capacity === 1
        && /\[FILL\] busy＝真没空位/.test(String(r3b.stderr)));

      /* 今晚实测那一形（窗闲而位满）的实物版：slots=1、唯一那扇已交回未复位 */
      const d4 = makeSandbox([item('A'), flying('P', 'S9', 60)], 1); dirs.push(d4);
      fsW(d4, 'docs/wip/_drafts/P.md', '# 稿（P）\n写作成稿：齐\n'); mtAgo(d4, 'docs/wip/_drafts/P.md', 1);
      ticketFor(d4, ['P']);
      const r4 = call(d4, ['--next-writer', '--idle-sessions=S9']);
      const j4 = JSON.parse(String(r4.stdout).split('\n').filter(Boolean)[0]);
      pass('Q80 今晚那一形：slots=1 而唯一那扇已交回未复位 ⇒ 旧账按条目顶满（回 none），新账按窗＋实物判空（取到 A 且把这扇窗再排一件）',
        r4.status === 0 && j4.id === 'A' && j4.fill.seats === 1 && j4.fill.rows[0].session === 'S9'
        && j4.fill.capacity === 1 && /占位账（让位那几扇不算位）=0/.test(String(r4.stderr)));

      /* 心跳轨（IDLE-BEAT-THROTTLE 立的那把尺）：点名到本件的 delivered: 才让位；只写 delivered: 别件＝不让位 */
      const d5 = makeSandbox([item('A'), flying('P', 'S9', 60), flying('Q', 'S8', 60)], 4); dirs.push(d5);
      ticketFor(d5, ['P', 'Q']);
      beatOf(d5, 'S9', 'delivered:P', 1);
      beatOf(d5, 'S8', 'delivered:ZZZ', 1);
      const r5 = call(d5, ['--next-writer', '--idle-sessions=S9,S8']);
      const j5 = JSON.parse(String(r5.stdout).split('\n').filter(Boolean)[0]);
      pass('Q81 心跳轨让位：S9 的心跳逐字 delivered:P（点名本件）⇒ 让位；座位名单改用心跳轨（注入被忽略并显形），rows 排到那扇',
        r5.status === 0 && j5.fill.seats === 1 && j5.fill.rows[0].id === 'A'
        && j5.fill.rows[0].session === 'S9' && j5.fill.seatSource === '心跳'
        && String(j5.fill.returned[0]).indexOf('P@S9') === 0 && j5.fill.returned.length === 1);
      pass('Q82 反锁③（票 §四.3）：心跳说闲但没点名这一件＝那一件仍占位（S8 那扇绝不让位），两面实物缺一即保守（名额 4−占 1＝余量 3、空闲座位只剩 S9）',
        j5.fill.capacity === 3 && j5.fill.freeWindows.join(',') === 'S9'
        && /\[READ\][^\n]*已让位=1 件（P）/.test(String(r5.stderr)));
      const d6 = makeSandbox([item('A'), item('P', { status: 'writing', writer: 'dispatched', dispatchedAt: stampAgo(60) })], 1); dirs.push(d6);
      const r6 = call(d6, ['--next-writer', '--idle-sessions=S9']);
      pass('Q83 fail-closed：已标 dispatched 却缺窗号那笔保守占一格 ⇒ 取件当场 none，且缺窗号那句照旧显形',
        String(r6.stdout).trim() === 'none' && /缺窗号/.test(String(r6.stderr)));

      /* 心跳两形：busy 真没空位 vs 可派面空 */
      const d7 = makeSandbox([item('A'), flying('P', 'S9', 60), flying('Q', 'S8', 60)], 4); dirs.push(d7);
      ticketFor(d7, ['P', 'Q']);
      const r7 = call(d7, ['--next-writer', '--idle-sessions=S9,S8']);
      pass('Q84 busy 那拍照实写"真没空位"并点名在飞窗与缺窗号数（待派 1 件明明在盘），不许写成"没可派面"', r7.status === 0
        && /\[FILL\] busy＝真没空位/.test(String(r7.stderr))
        && /待派 1 件）⇒ 照实写 busy，不许写成"没可派面"/.test(String(r7.stderr)));
      const d8 = makeSandbox([flying('P', 'S9', 60)], 4); dirs.push(d8);
      ticketFor(d8, ['P']);
      const r8 = call(d8, ['--next-writer', '--idle-sessions=S9']);
      pass('Q84b 可派面空那拍老实写 none(可派面空)＝待派 0 件，不许编出投满',
        String(r8.stdout).trim() === 'none' && /\[FILL\] 可派面空＝待派 0 件/.test(String(r8.stderr)));

      /* --check 的两格显形（占位账与投满面同源） */
      const r9 = call(d2, ['--check', '--idle-sessions=S1,S2,S3,S4']);
      pass('Q85 --check 追加"可投空位"显形（四扇空闲＋待派 2 件 ⇒ 空位 2＝min(名额余量,空闲座位,待派)，不另写一本账；「名额=a/b」那格语义不变）',
        /\[OK\]/.test(String(r9.stdout)) && /可投空位=2\(注入\)/.test(String(r9.stdout))
        && /名额=0\/4/.test(String(r9.stdout)) && String(r9.stdout).indexOf('已让位窗=') < 0);
      const r10 = call(d3, ['--check', '--idle-sessions=S9']);
      pass('Q85b --check 在已让位那一形上把两格都打出来（可投空位=1＋已让位窗=P@S9；S8 没注入＝幽灵在飞那一型不归这一拍，只判这两格）',
        /可投空位=1/.test(String(r10.stdout)) && /已让位窗=P@S9/.test(String(r10.stdout)));

      /* 票 §四.3／§四.4 的真码级 !/…/ 反锁（注释不算，这里全是 pass 的第二参） */
      pass('L2 禁 在飞只看 writer=dispatched（票 §四.3：占位账必须同时带窗号与稿实物两面）',
        !/function flightOccupancy\(root, q, nowMs\) \{\s*return \{ count: inFlightCount\(q\)/.test(coreSrc)
        && /itemReleased\(root, i, now\)/.test(coreSrc) && /deliveryEvidence\(root, i\)/.test(coreSrc)
        && /if \(hb\.released\) return \{ released: true, by: hb\.why \};/.test(coreSrc) && /missing\.push\(i\.id\)/.test(coreSrc)
        && /口头交稿/.test(coreSrc));
      pass('L2 禁 跳过读窗拿 slots 反推座位（票 §四.2 的码级面）',
        !/const n = Math\.min\(slots, wait\.length\)/.test(coreSrc)
        && /Math\.min\(cap, seats\.free\.length, wait\.length\)/.test(coreSrc)
        && /src !== '无'/.test(coreSrc));
      pass('L2 禁 改 dispatch_slots 默认值造空位（票 §四.4：未登记仍 1 份继续派，登记值只认 ≥1 整数）',
        /return Number\.isInteger\(n\) && n >= 1 \? n : null;/.test(coreSrc)
        && /return reg === null \? 1 : reg;/.test(coreSrc)
        && queueTool.dispatchSlots({ dispatch_slots: 0 }) === null && queueTool.dispatchSlots({}) === null
        && queueTool.dispatchSlots({ dispatch_slots: 4 }) === 4 && !/dispatch_slots = \d/.test(coreSrc));
      pass('L2 禁 顺手改阈值（DISPATCH_STALE_MIN 15／DRAFT_SETTLE_MIN 5／GHOST 20·40／EMPTY_FLIGHT 3 五枚字面原位）',
        /const DISPATCH_STALE_MIN = 15;/.test(coreSrc) && /const DRAFT_SETTLE_MIN = 5;/.test(coreSrc)
        && /const GHOST_STALE_MIN = 20;/.test(coreSrc) && /const GHOST_HEAVY_MIN = 40;/.test(coreSrc)
        && /const EMPTY_FLIGHT_MIN = 3;/.test(coreSrc));
      pass('Q86 投满面与占位账只此一家（fillPlan 定义 1 枚、CLI 调 2 处；flightOccupancy 定义 1 枚、被 nextWriter／[READ]／deliverable／freeSeats 共用，不许两边各写一本）', (function () {
        return (coreSrc.match(/function fillPlan\(root, q, opts\)/g) || []).length === 1
          && (coreSrc.match(/function flightOccupancy\(/g) || []).length === 1
          && (coreSrc.match(/flightOccupancy\(/g) || []).length === 3
          && (src.match(/core\.fillPlan\(ROOT, q/g) || []).length === 2
          && (src.match(/core\.flightOccupancy\(ROOT, q\)/g) || []).length === 2
          && src.indexOf('function readIdleSessions(args)') >= 0 && src.indexOf('function fillFace(plan)') >= 0;
      })());
      pass('Q87 单件旧形一字未动（nextWriter 仍返回 {id,title,prompt} 那枚，名额比较行逐字还在，投满面是加在旁边不是替换它）', (function () {
        return /if \(flying >= slots\) return null;/.test(src)
          && /return \{ id: i\.id, title: i\.title, prompt: fs\.readFileSync\(path\.join\(ROOT, i\.dispatch_prompt_file\), 'utf8'\) \};/.test(src)
          && /console\.log\(n \? JSON\.stringify\(\{ id: n\.id, title: n\.title, prompt: n\.prompt \+ core\.writerBeatFooter\(\), fill: face \}\) : 'none'\);/.test(src);
      })());
      pass('Q88 忙闲尺子不另立第二把：座位名单只走 core.freeSeats（心跳在盘优先、没心跳才落回注入），本件正文里没有第二处 writerBeatState 判定',
        (coreSrc.match(/writerBeatState\(/g) || []).length === 3
        && coreSrc.indexOf('function freeSeats(root, q, injected, nowMs)') >= 0
        && src.indexOf('writerBeatState(') < 0);

      /* --mark 的双投闸与座位分配读同一本账（本刀新面）：不许出现"计划排得出、标记被打回"两本账 */
      const d9 = makeSandbox([item('A'), flying('P', 'S9', 60)], 4); dirs.push(d9);
      fsW(d9, 'docs/wip/_drafts/P.md', '# 稿（P）\n还没写完\n'); mtAgo(d9, 'docs/wip/_drafts/P.md', 120);
      ticketFor(d9, ['P']);
      const m1 = call(d9, ['--mark', 'A', 'dispatched', '--session=S9']);
      pass('Q89 双投闸仍咬得住：S9 手上那件只写了表头没交回（稿 mtime 早于投递）⇒ 第二件当场退错并点名已在飞的件', m1.status !== 0
        && /不许标 dispatched：窗 S9 已在飞 P/.test(String(m1.stderr))
        && /该窗在飞就留件（当拍不投）/.test(String(m1.stderr))
        && queued(d9).items.filter(function (x) { return x.id === 'A'; })[0].writer === 'pending');
      const d10 = makeSandbox([item('A'), flying('P', 'S9', 60)], 4); dirs.push(d10);
      fsW(d10, 'docs/wip/_drafts/P.md', '# 稿（P）\n写作成稿：齐\n'); mtAgo(d10, 'docs/wip/_drafts/P.md', 1);
      ticketFor(d10, ['P']);
      const m2 = call(d10, ['--mark', 'A', 'dispatched', '--session=S9']);
      pass('Q90 同一本账的另一半：S9 手上那件已被实物证明交回＝让位，第二件允许落 mark，但当场显形"复位仍归作者窗"（不静默双投）',
        m2.status === 0 && /已被实物证明交回（心跳 delivered:<本件 id> 或稿件 mtime 晚于投递戳）＝让位/.test(String(m2.stderr))
        && /复位仍归作者窗/.test(String(m2.stderr))
        && queued(d10).items.filter(function (x) { return x.id === 'A'; })[0].writer === 'dispatched');

      /* 投满面逐件的同拍标记命令形＋行首前缀＋换账到位＋三枚真反锁（票 §三.3／§四；127 与 119D 要的字面全在这里进套件正文，不是注释） */
      const r11 = call(d2, ['--next-writer', '--idle-sessions=S1,S2']);
      const j11 = JSON.parse(String(r11.stdout).split('\n').filter(Boolean)[0]);
      pass('Q91 投满面逐件给出的同拍标记命令形实物＝node scripts/tenonrail-queue.cjs --mark <id> dispatched --session=<窗号>（逐件各带自己那扇空闲窗，两行不撞同一扇）',
        j11.fill.rows.length === 2 && j11.fill.rows.every(function (rw) {
          return typeof rw.markCmd === 'string' && /^node scripts\/tenonrail-queue\.cjs --mark [A-Za-z0-9_-]+ dispatched --session=S\d+$/.test(rw.markCmd);
        }) && j11.fill.rows[0].markCmd !== j11.fill.rows[1].markCmd
        && j11.fill.rows[0].session !== j11.fill.rows[1].session);
      pass('Q92 --mark dispatched 那一形在 CLI 用法行与投满面同形（派单窗照抄即可落，不需要第二条消息补记）',
        /--mark <id> dispatched --session=/.test(src)
        && j11.fill.rows.every(function (rw) { return rw.markCmd.indexOf(' dispatched --session=') > 0; }));
      pass('Q93 [FILL] 只认行首前缀（不是句中出现）：派单窗按行首切这一族读数，busy／投满／可派面空三形都在行首',
        String(r11.stderr).split('\n').some(function (l) { return l.slice(0, 6) === '[FILL]'; })
        && String(r11.stderr).split('\n').every(function (l) {
          return !/一拍投满|busy＝真没空位|可派面空＝待派 0 件/.test(l) || l.slice(0, 6) === '[FILL]';
        }));
      pass('Q94 三处调用换同一本账到位：批间三查读 flightOccupancy(root, q).count、双投闸读 core.windowBusyItems(ROOT, q, sid)，旧账 inFlightCount 只剩 --check 那一处显示账',
        coreSrc.indexOf('const flying = flightOccupancy(root, q).count;') >= 0
        && src.indexOf('const flying = core.flightOccupancy(ROOT, q).count;') >= 0
        && src.indexOf('core.windowBusyItems(ROOT, q, sid)') >= 0
        && src.indexOf('const flyingN = inFlightCount(q);') >= 0);
      pass('Q95 taken 只此一处＝没读窗那一拍的旧形 1 把，绝不让它算成 0（票 §四.3：读窗没做时按 1 把算，投满那拍才按行数取）',
        (coreSrc.match(/\bconst taken\b/g) || []).length === 1
        && /const taken = Math\.max\(rows\.length, \(opts && opts\.compatSingleDispatched\) \? 1 : 0\);/.test(coreSrc)
        && src.indexOf('plan.taken === 1') >= 0 && /按 1 把算/.test(src) && !/\btaken = 0\b/.test(coreSrc));
      const BAD_ONE_PIECE = 'const n = Math.min(slots, wait.length)';
      pass('Q96 L2 禁 一拍一件旧形回潮：`const n = Math.min(slots, wait.length)` 在 lib 与 CLI 都不许出现，件数只由 Math.min(cap, seats.free.length, wait.length) 一处算',
        coreSrc.indexOf(BAD_ONE_PIECE) < 0 && src.indexOf(BAD_ONE_PIECE) < 0
        && !/const n = Math\.min\(slots, wait\.length\)/.test(coreSrc + src)
        && /Math\.min\(cap, seats\.free\.length, wait\.length\)/.test(coreSrc));
      const BAD_SLOTS_WRITE = 'dispatch_slots = 5';
      pass('Q97 L2 禁 工具里写死名额 `dispatch_slots = 5`（名额只认顶层现读登记值；本刀不改登记，现网 dispatch_slots=4 一字未动）',
        coreSrc.indexOf(BAD_SLOTS_WRITE) < 0 && src.indexOf(BAD_SLOTS_WRITE) < 0
        && !/dispatch_slots\s*=\s*5\b/.test(coreSrc + src)
        && /Number\.isInteger\(n\) && n >= 1 \? n : null;/.test(coreSrc));
    }

    /* ── QUEUE-PRIORITIZE（规范 §4.2-729；题面＝docs/wip/_派单-QUEUE-PRIORITIZE-2026-11-05.txt §二／§三／§四）
       落点件全文路径字面＝regression/local/queue-state.cjs（§4.2-174：被改件＝点名套件自己时，正文要带自己那枚全路径＋readFileSync＋动作字面）
       必改字面逐字在此一行：prioritizeMove、reindexQueue、sameItemExceptIdx、parsePrioritize、已在队首，零改动
       禁止岔路逐字在此一行：!/fs\.writeFileSync\(Q, JSON\.stringify\(reorder/ 与 !/items = items\.map\(function \(x\) => reorder\(x\)\)/（必须锁内逐条 splice＋写后复读自核） ── */
    const toolSrc = fs.readFileSync(TOOL, 'utf8');
    d = makeSandbox([item('A', { __idx: 0 }), item('B', { __idx: 1 }), item('C', { __idx: 2, status: 'ready' })]); dirs.push(d);
    r = call(d, ['--prioritize', 'C']);
    pass('Q106 四形①单条提队首＝数组序变、其余逐枚字节相同、__idx 同笔重算', (function () {
      const after = queued(d);
      const ids = after.items.map(function (x) { return x.id; }).join(',');
      const idxOk = after.items.every(function (x, k) { return x.__idx === k; });
      const untouched = queued(d).items.filter(function (x) { return x.id === 'A'; })[0];
      return r.status === 0 && ids === 'C,A,B' && idxOk && untouched.status === 'waiting-writer'
        && r.stdout.indexOf('idx 2 -> 0') >= 0 && r.stdout.indexOf('[MOV] C') >= 0;
    })());
    d = makeSandbox([item('A', { __idx: 0 }), item('B', { __idx: 1 }), item('C', { __idx: 2 }), item('D', { __idx: 3 }), item('E', { __idx: 4 })]); dirs.push(d);
    r = call(d, ['--prioritize', 'D,E,B']);
    pass('Q107 四形②三条批量＝被点名的保持彼此相对次序、其余原序、一条不删', (function () {
      const ids = queued(d).items.map(function (x) { return x.id; }).join(',');
      return r.status === 0 && ids === 'D,E,B,A,C'
        && r.stdout.indexOf('[MOV] D idx 3 -> 0') >= 0 && r.stdout.indexOf('[MOV-其余] 2 枚整体位移') >= 0
        && r.stdout.indexOf('A idx 0 -> 3') >= 0 && r.stdout.indexOf('idx 4 -> 4') < 0;
    })());
    d = makeSandbox([item('A', { __idx: 0 }), item('B', { __idx: 1 })]); dirs.push(d);
    const beforeRaw = fs.readFileSync(path.join(d, 'docs', 'wip', '_队列.json'), 'utf8');
    r = call(d, ['--prioritize', 'NOPE']);
    pass('Q108 四形③不存在的 id＝退 2 点名且文件零改动（不许先写再改回来）', (function () {
      const nowRaw = fs.readFileSync(path.join(d, 'docs', 'wip', '_队列.json'), 'utf8');
      return r.status === 2 && (r.stderr + r.stdout).indexOf('条目不存在（文件零改动）：NOPE') >= 0 && nowRaw === beforeRaw;
    })());
    d = makeSandbox([item('A', { __idx: 0 }), item('B', { __idx: 1 })]); dirs.push(d);
    r = call(d, ['--prioritize', 'A,B']);
    pass('Q109 幂等：已在队首＝退 0 打「已在队首，零改动」，不写第二份、不刷 updated', (function () {
      const raw2 = fs.readFileSync(path.join(d, 'docs', 'wip', '_队列.json'), 'utf8');
      const idem = call(d, ['--prioritize', 'A,B']);
      return r.status === 0 && r.stdout.indexOf('已在队首，零改动') >= 0
        && idem.stdout.indexOf('已在队首，零改动') >= 0 && raw2 === fs.readFileSync(path.join(d, 'docs', 'wip', '_队列.json'), 'utf8');
    })());
    d = makeSandbox([item('A', { __idx: 0 }), item('B', { __idx: 1 }), item('C', { __idx: 2 })]); dirs.push(d);
    r = call(d, ['--prioritize', 'C,C']);
    const rawDup = fs.readFileSync(path.join(d, 'docs', 'wip', '_队列.json'), 'utf8');
    const qDup = JSON.parse(rawDup);
    pass('Q110 重复点名＝退 2 点名并零改动（同一枚移动两次会算出假 idx）',
      r.status === 2 && (r.stderr + r.stdout).indexOf('点名里有重复 id') >= 0
        && qDup.items.map(function (x) { return x.id; }).join(',') === 'A,B,C');
    d = makeSandbox([item('A', { __idx: 0 }), item('B', { __idx: 1, status: 'cutting', writer: 'dispatched', writer_session: 'w-9', note: 'N' })]); dirs.push(d);
    call(d, ['--prioritize', 'B']);
    pass('Q111 移动不许顺手改状态／窗号／note（翻面归 --mark，这一格由写后自核兜住）', (function () {
      const b = queued(d).items.filter(function (x) { return x.id === 'B'; })[0];
      const a = queued(d).items.filter(function (x) { return x.id === 'A'; })[0];
      return b.status === 'cutting' && b.writer === 'dispatched' && b.writer_session === 'w-9' && b.note === 'N'
        && queued(d).items.map(function (x) { return x.id; }).join(',') === 'B,A' && a.__idx === 1;
    })());
    pass('Q112 反锁：不许退化成整份重写／不许没有锁与写后自核（在册口径禁整份重写队列件）',
      !/fs.writeFileSync\(Q, JSON.stringify\(reorder/.test(toolSrc)
        && /withLock\(function \(\) \{\s*const q0 = load\(\);/.test(toolSrc)
        && /sameItemExceptIdx\(it, now\)/.test(toolSrc) && /自核不过，已回滚成写前那一份/.test(toolSrc)
        && !/items = items.map\(function \(x\) => reorder\(x\)\)/.test(toolSrc));
    /* ── DISPATCH-REWORK-INFLIGHT-FORM（11-05）：型②「交稿未复位」补两形——
       形A＝投递戳晚于本件 readyAt（返修／续做在飞，那句「齐」是上一次交回留下的旧稿头）⇒ [WARN] 不催 ready；
       形B＝本拍忙闲来源现读＝无（心跳零枚且两条注入口也空）⇒ [NOTE] 只报不红（缺证据不当违规，同向守卫的取不到信息不判死）。
       ★编号从 Q113 起：现读最大编号是 Q112（Q113—Q112 已被 QUEUE-PRIORITIZE 占掉；更早 Q98—Q105 是 WRITER-BEAT-GRACE），
         照半截区段以为最大是 Q97 那类坑不再犯一次。夹具三形按票 §三 逐字落，反锁两枚是真 !/re/.test()。 */
    {
      const drwCore = require(CORE);
      const DRW_SETTLE = typeof drwCore.DRAFT_SETTLE_MIN === 'number' ? drwCore.DRAFT_SETTLE_MIN : 5;
      const drwZone = coreSrc.indexOf('if (draftDone(root, i)) {') >= 0
        ? coreSrc.slice(coreSrc.indexOf('if (draftDone(root, i)) {'), coreSrc.indexOf('幽灵在飞：')) : '';
      /* 沙箱自己建（mkdtemp＋复制三件），绝不碰主树队列与 _判活-writer-* 实物；dprBox 在那把的块作用域里，不外借 */
      function drwSandbox(items) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-drw-state-'));
        dirs.push(dir);
        fs.mkdirSync(path.join(dir, 'scripts', 'lib'), { recursive: true });
        fs.mkdirSync(path.join(dir, 'docs', 'wip', '_drafts'), { recursive: true });
        copyQueue(dir);
        fs.writeFileSync(path.join(dir, 'docs/wip/_队列.json'),
          JSON.stringify({ version: 1, next: items[0].id, items: items, dispatch_slots: 2 }, null, 2));
        return dir;
      }
      function drwW(dir, rel, text) {
        const abs = path.join(dir, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, text);
        return abs;
      }
      function drwMtimeAgo(dir, rel, min) {
        const t = new Date(Date.now() - min * 60000);
        fs.utimesSync(path.join(dir, rel), t, t);
      }
      function drwBox(extra) {
        return drwSandbox([Object.assign({
          id: 'RW', title: 'RW', status: 'waiting-writer', writer: 'dispatched',
          dispatch_prompt_file: 'docs/wip/_派单-RW-2026-11-03.txt',
          writer_session: 'sessRW', dispatchedAt: stampAgo(30)
        }, extra || {})]);
      }
      function drwFill(dir) {
        drwW(dir, 'docs/wip/_派单-RW-2026-11-03.txt', '目标稿：`docs/wip/_drafts/RW-实施方案.md`\n');
        drwW(dir, 'docs/wip/_drafts/RW-实施方案.md', '# 鲁班锁 · 某件（RW 实施方案）\n写作成稿：齐\n');
        drwMtimeAgo(dir, 'docs/wip/_drafts/RW-实施方案.md', DRW_SETTLE + 60);
        return dir;
      }
      function drwAll(dir, args) {
        const r = call(dir, args || ['--check']);
        return String(r.stdout) + String(r.stderr);
      }
      function drwRun(dir, args) {
        const r = call(dir, args || ['--check']);
        return { code: r.status, all: String(r.stdout) + String(r.stderr) };
      }

      /* 形一＝票 §三.1：writer=dispatched＋稿头「齐」＋dispatchedAt 晚于 readyAt ⇒ 只 [WARN]（返修在飞），红面里不许出现这一枚 */
      const dA = drwFill(drwBox({ readyAt: stampAgo(400) }));
      const runA = drwRun(dA);
      const outA = runA.all;
      pass('Q113 形一（票 §三.1）：投递戳晚于 readyAt＝返修在飞 ⇒ 走 [WARN] 声明早于定稿（返修在飞）并逐字带两个戳，红面里不再出现「交稿未复位：RW」且 --check 不因它退红（照那条催 ready＝把没交的返修当成交完）',
        runA.code === 0
        && outA.indexOf('[WARN] 投递自证：声明早于定稿（返修在飞）：RW') >= 0
        && /投递戳 \d{4}-\d{2}-\d{2}T[\d:.]+Z 晚于 readyAt \d{4}-\d{2}-\d{2}T[\d:.]+Z/.test(outA)
        && outA.indexOf('交稿未复位：RW') < 0
        && outA.indexOf('本形不吃心跳，只读两个戳与稿三值') >= 0);

      /* 形二＝票 §三.2：忙闲取不到（心跳零枚＋两条注入口都空）＋稿静默过阈 ⇒ 只打 [NOTE]，不红、不催 */
      const dB = drwFill(drwBox({}));
      const outB = drwAll(dB);
      pass('Q114 形二（票 §三.2）：win.src 现读＝无 时型②不许从 WARN 升红，改打 [NOTE] 作者窗忙闲取不到＝不催 ready，并把「心跳缺件=N」那一格打出来给派单窗带进自己心跳',
        outB.indexOf('[NOTE] 投递自证：作者窗忙闲取不到（心跳全缺）＝不催 ready：RW') >= 0
        && outB.indexOf('心跳缺件=0') >= 0 && outB.indexOf('交稿未复位：RW') < 0);

      /* 形三＝票 §三.3（这条不许松）：读数在（注入名单非空且含该窗＝确证空闲）＋静默≥阈值＋投递不晚于定稿 ⇒ 仍必须红，红语逐字含「交稿未复位」 */
      const dC = drwFill(drwBox({ readyAt: stampAgo(20) }));
      const outC = drwAll(dC, ['--check', '--idle-sessions=sessRW']);
      pass('Q115 形三（票 §三.3，不许松的那一枚）：窗确证空闲＋静默 ' + (DRW_SETTLE + 60) + ' 分钟≥' + DRW_SETTLE + '＋readyAt 晚于投递戳 ⇒ 仍红「交稿未复位」并带出静默分钟数',
        outC.indexOf('交稿未复位：RW') >= 0
        && outC.indexOf('静默 ' + (DRW_SETTLE + 60) + ' 分钟≥' + DRW_SETTLE) >= 0
        && outC.indexOf('声明早于定稿') < 0);

      /* 形三的另一半＝缺 readyAt 的历史条目不许被读成"返修在飞"（读不到＝保守判红，不消音） */
      const dD = drwFill(drwBox({}));
      drwW(dD, 'docs/wip/_判活-writer-sessRW.json', JSON.stringify({ name: 'writer', session: 'sessRW', at: new Date().toISOString(), note: 'writing:RW' }, null, 2));
      const outD = drwAll(dD);
      pass('Q116 形B 不越界（票 §五「不许做成更宽形」）：心跳在盘（忙闲读得出）却缺 readyAt ⇒ 两枚戳比不出来＝形A 不成立、形B 也不成立 ⇒ 照旧红',
        outD.indexOf('交稿未复位：RW') >= 0 && outD.indexOf('作者窗忙闲取不到') < 0
        && outD.indexOf('声明早于定稿（返修在飞）') < 0);

      /* 既有那一支一字未动（窗确证在写＝busyWindow 那形仍走旧 WARN，不被本刀翻成红＝票 §五「不许顺手改 WRITER-BEAT-GRACE」）。
         ★busyWindow 的前置是"空闲名单非空却不含该窗"，所以要两扇在飞窗：注入 sessZ（读得到且空闲），RW 那扇不在名单里＝读成还在写。 */
      const dE = drwFill(drwSandbox([
        { id: 'RW', title: 'RW', status: 'waiting-writer', writer: 'dispatched',
          dispatch_prompt_file: 'docs/wip/_派单-RW-2026-11-03.txt', writer_session: 'sessRW', dispatchedAt: stampAgo(30), readyAt: stampAgo(400) },
        { id: 'ZZ', title: 'ZZ', status: 'waiting-writer', writer: 'dispatched',
          dispatch_prompt_file: 'docs/wip/_派单-ZZ-2026-11-03.txt', writer_session: 'sessZ', dispatchedAt: stampAgo(3) }
      ]));
      drwW(dE, 'docs/wip/_派单-ZZ-2026-11-03.txt', '没有点名那一行。\n');
      const outE = drwAll(dE, ['--check', '--idle-sessions=sessZ']);
      pass('Q117 三态判据未被本刀顶掉：作者窗读得到且不在空闲名单＝旧那一支 [WARN] 声明早于定稿（在写那一形），既不是红也不是新那枚"返修在飞"',
        outE.indexOf('[WARN] 投递自证：声明早于定稿：RW') >= 0
        && outE.indexOf('声明早于定稿（返修在飞）：RW') < 0 && outE.indexOf('交稿未复位：RW') < 0);

      /* 票 §三 反锁两枚（真 !/re/.test()，注释不算）＋两枚正锁（红判本体与两支顺序不许被拆） */
      pass('!/ 禁 抬 DRAFT_SETTLE_MIN／DISPATCH_STALE_MIN 来"让它别响"（票 §五：两枚是从 11-03 实测写字间隔与 10e 22 分量出来的下限）',
        !/const DRAFT_SETTLE_MIN = (6|7|8|9|[1-9]\d+);/.test(coreSrc)
        && !/const DISPATCH_STALE_MIN = (1[6-9]|[2-9]\d|\d{3,});/.test(coreSrc)
        && /const DRAFT_SETTLE_MIN = 5;/.test(coreSrc) && /const DISPATCH_STALE_MIN = 15;/.test(coreSrc));
      pass('!/ 禁 把形B 写成"名单取不到就直接 return 不判"（连 NOTE 都不打＝票 §二 末格点名的那一形）',
        !/if \(win\.src === '无'\) return;/.test(drwZone)
        && !/if \(idle\.length === 0\) return;/.test(drwZone)
        && drwZone.indexOf("notes.push('作者窗忙闲取不到（心跳全缺）＝不催 ready：'") >= 0);
      pass('L2 正锁 型②两枚红出口都还在、形A 只读两个戳（摘判据或让形A 吃心跳＝这一枚当场红）',
        (drwZone.match(/stalls\.push\('交稿未复位/g) || []).length === 2
        && drwZone.indexOf('const reworkInFlight = Number.isFinite(rdy2) && Number.isFinite(dsp2) && dsp2 > rdy2;') >= 0
        && !/if \(draftDone\(root, i\)\)\s*\{\s*if \(min === null\)/.test(coreSrc)
        && drwZone.indexOf('const busyWindow = !!ses2 && idle.length > 0 && idle.indexOf(ses2) < 0;') >= 0);
      pass('L2 正锁 两形各走各的出口、顺序不许换（形A 在前＝返修在飞先按戳判，形B 只兜"读不到"那一档）',
        drwZone.indexOf("warnings.push('声明早于定稿（返修在飞）：'") < drwZone.indexOf("notes.push('作者窗忙闲取不到（心跳全缺）＝不催 ready：'")
        && drwZone.indexOf("} else if (reworkInFlight) {") < drwZone.indexOf("} else if (win.src === '无') {")
        && drwZone.indexOf("} else if (min === null) {") > drwZone.indexOf("} else if (win.src === '无') {"));
    }

    const frozen=runtime.verify(()=>{
      const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-queue-final-'));
      dirs.push(fixture);
      return fixture;
    });
    pass('Q 隔离输入复核，两组入口的全部源文件和依赖图与开始时一致',frozen===2);
  } finally {
    dirs.forEach(function (d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} });
  }
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/queue-state', run: run };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
