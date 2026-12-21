'use strict';
/* 队列驱动派单：读 docs/wip/_队列.json，选 writer=pending、依赖 done、且未交稿/未开切的条目；
   名额按写窗会话计＝在飞条目按条目上的 writer_session 去重（同一扇窗压两件只占一格），达 dispatch_slots 才返回 none；
   名额来源只有顶层 dispatch_slots 一处，writer_session 只是去重键不是第二处名额；已标 dispatched 却缺窗号＝配置缺失当场红（每笔先各占一格，不静默退回按件计）；
   未登记 dispatch_slots 视为配置缺失（--check 红），不再当成「全局一份在飞」静默饿死第二写窗；
   --mark dispatched 遇 ready/cutting/done 拒（exit 2）、且必须带 --session=<写窗会话 id>；--mark <id> pending＝把虚占名额的件复位回可派面（复位是判断，归开刀轮）；
   --check 另核投递自证（已投未标/交稿未复位/空飞/缺窗号/幽灵在飞/静默 none）与 ready 位稿不在盘；--next-writer 把这些读数往 stderr 显形，stdout 仍是 JSON 或 none。
   拍型与忙闲（IDLE-BEAT-THROTTLE）：--next-writer 往 stderr 多打一行 [拍型]——只有「取件=none 且可派面=0」才判空拍（读窗=跳过，心跳 note 只写 idle:none-无活），其余拍一律 读窗=必须；
   忙闲真源改成写窗自刷的 docs/wip/_判活-writer-<会话 id>.json（scripts/tenonrail-heartbeat.cjs --name=writer 写），--idle-sessions= 降为机制未起时的过渡兜底；投递 prompt 末尾自动附那段写窗心跳令。
   --mark <id> dispatched 若目标稿三处都取不到 ⇒ 打一行 [WARN] 只警不退；--mark <id> cutting 遇 writer=dispatched ⇒ 拒并退 2（作者窗还在飞，稿未定稿）。
   2026-11-01：队列写只走 --mark 与 --slots（文件锁 + 原子替换）；ready/cutting/done 不算在飞。
   用法：
     node scripts/tenonrail-queue.cjs --check [--idle-sessions=<空闲写窗 id，逗号分隔>（过渡兜底：写窗心跳在盘时只认心跳）]
     node scripts/tenonrail-queue.cjs --next-writer
     node scripts/tenonrail-queue.cjs --mark <id> dispatched --session=<写窗会话 id>|done|ready|blocked|cutting|pending
     node scripts/tenonrail-queue.cjs --slots <n>
   输出 --next-writer：JSON {id,title,prompt}（prompt＝派单件全文＋写窗心跳令附言，附言由 WRITER_BEAT_MARK 那条分界线起，不计入派单件逐字自证）或 none。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
function dispatchRetired() {
  try {
    fs.lstatSync(path.join(ROOT,'docs','wip','_派单通道.retired'));return true;
  } catch (error) {if (error.code === 'ENOENT') return false;throw error;}
}
const Q = path.join(ROOT, 'docs/wip/_队列.json');
const QLOCK = Q + '.lock';

function wait(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function assertQueueActive() {
  if (dispatchRetired()) {
    const error=new Error('本项目的派单通道已下线，队列保留用于查询');
    error.code='QUEUE_RETIRED';throw error;
  }
}

function authorizeQueueWrite(action, env) {
  assertQueueActive();
  const gate = env.TENONRAIL_DISPATCH_PROOF && require('./lib/tenonrail-console-gate.cjs');
  const grant = gate && gate.enterAction(ROOT,'lib/tenonrail-machine-books',action,env);
  if (!grant || !grant.ok) {
    const error=new Error('队列写入须由中控逐动作授权：node scripts/tenonrail-console.cjs 账本馆 ' + action[0] + ' <动作> --exec');
    error.code='QUEUE_AUTH_REQUIRED';
    throw error;
  }
  return grant.runId;
}

function withLock(fn) {
  assertQueueActive();
  for (let i = 0; i < 150; i += 1) {
    try {
      const fd = fs.openSync(QLOCK, 'wx');
      fs.writeSync(fd, String(process.pid));
      try { assertQueueActive();return fn(); } finally {
        fs.closeSync(fd);
        try { fs.unlinkSync(QLOCK); } catch (eUnlink) { /* ignore */ }
      }
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        if (Date.now() - fs.statSync(QLOCK).mtimeMs > 30000) fs.unlinkSync(QLOCK);
      } catch (eStale) { /* ignore */ }
      wait(20);
    }
  }
  throw new Error('队列锁超时：' + QLOCK);
}

function load() { return JSON.parse(fs.readFileSync(Q, 'utf8')); }
function save(q) {
  assertQueueActive();
  const tmp = Q + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(q, null, 2) + '\n');
  fs.renameSync(tmp, Q);
}
/** 取件序可改一手（QUEUE-PRIORITIZE，2026-11-05）。主人 03:1x 令「把成本刀提到队首」，现网没有任何改序子命令，
    只剩两形都不干净：手改 `_队列.json` 的数组序（在册口径禁整份重写队列件），或在控制文件写 `next=<id>` 覆盖
    （一次一把、且下一拍 `--next --write` 按 A14 拓扑把它算回去）。这一枚只在锁内移动数组位，字段一枚不改。
    裁判不变：取件序仍＝拓扑优先＋数组序 tie-break（`tenonrail-queue-next.cjs` 那两行），本手不绕它。 */
const PRIORITIZE_FLAG = '--prioritize';
/** 点名解析：`--prioritize A,B` 与 `--prioritize=A,B` 两形同认；除逗号外不认别的分隔符。 */
function parsePrioritize(args) {
  const list = args || [];
  let raw = '';
  for (let i = 0; i < list.length; i += 1) {
    const t = String(list[i] || '');
    if (t.indexOf(PRIORITIZE_FLAG + '=') === 0) { raw = t.slice(PRIORITIZE_FLAG.length + 1); break; }
    if (t === PRIORITIZE_FLAG && list[i + 1] !== undefined) { raw = String(list[i + 1]); break; }
  }
  const ids = raw.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  const dup = ids.filter(function (x, k) { return ids.indexOf(x) !== k; });
  return { ids: ids, dup: dup };
}
/** 移动本体（纯函数，只吃数组）：点名条目按给定次序站到前面，其余保持彼此相对次序——只移动，不删除。 */
function prioritizeMove(items, ids) {
  const list = items || [];
  const rows = [];
  const picked = ids.map(function (id) {
    return list.filter(function (it) { return it.id === id; })[0] || null;
  }).filter(function (x) { return x !== null; });
  const rest = list.filter(function (it) { return ids.indexOf(it.id) < 0; });
  const moved = picked.concat(rest);
  list.forEach(function (it, k) {
    rows.push({ id: it.id, from: k, to: moved.indexOf(it) });
  });
  let changed = 0;
  rows.forEach(function (r) { if (r.from !== r.to) changed += 1; });
  return { moved: moved, rows: rows, changed: changed };
}
/** `__idx` 与数组序同笔重算；件里本来没这一列时不动它（不无中生有）。 */
function reindexQueue(qq) {
  const list = (qq && qq.items) || [];
  const had = list.some(function (i) { return i && i.__idx !== undefined; });
  if (!had) return { had: false, changed: 0 };
  let changed = 0;
  list.forEach(function (i, k) { if (i.__idx !== k) { i.__idx = k; changed += 1; } });
  return { had: true, changed: changed };
}
/** 写后自核的比对方：除 `__idx` 之外逐字段比序列化字节（移动只许换位次，不许换内容）。 */
function sameItemExceptIdx(a, b) {
  const ka = Object.keys(a || {});
  const kb = Object.keys(b || {});
  if (ka.length !== kb.length) return false;
  return ka.every(function (k) {
    if (k === '__idx') return true;
    return JSON.stringify(a[k]) === JSON.stringify(b[k]);
  });
}

function byId(q) { const m = {}; (q.items || []).forEach(function (i) { m[i.id] = i; }); return m; }
/* 读窗注入只有两个来源：旗标 --idle-sessions= 与环境 TENONRAIL_IDLE_SESSIONS（与 --check 同口径，不开第三个口子）。
   座位名单本身的优先序在 core.freeSeats（心跳在盘只认心跳，一枚都没有才落回注入）；
   两样都没有＝这一拍没读窗 ⇒ 不投满——票 §四.2「待派>0 时不许跳过读窗」的机器面。 */
function readIdleSessions(args) {
  const a = (args || []).filter(function (x) { return String(x).indexOf('--idle-sessions=') === 0; })[0];
  const csv = a ? a.slice('--idle-sessions='.length) : (process.env.TENONRAIL_IDLE_SESSIONS || '');
  return csv.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
}
/* 投满那拍的显形只此一家：逐件命令行与心跳那句逐字口径都在这里，派单窗照抄即可，不许自己编。 */
function fillFace(plan) {
  const lines = [];
  if (plan.rows.length) {
    lines.push('[FILL] 一拍投满＝' + plan.rows.length + ' 件（座位来源=' + plan.seatSource + '、可投空位 ' + plan.capacity + '、空闲座位 ' + plan.freeWindows.length + ' 扇、待派 ' + plan.waiting.length + ' 件）；逐件投全文＋同拍逐件标记：');
    plan.rows.forEach(function (r) { lines.push('[FILL] ' + r.id + ' → 窗 ' + r.session + ' 单 ' + r.promptFile + ' ｜ ' + r.markCmd); });
    lines.push('[FILL] 投失败重试一次；仍失败就别 mark（保留 writer=pending）并把那条 id 写进心跳——"消息发了没记"正是幽灵在飞的源头');
  } else if (!plan.readWindow) {
    lines.push('[FILL] 读窗未注入＝本拍不投满（待派 ' + plan.waiting.length + ' 件在盘）→ 派单窗每拍先读窗（心跳在盘即自动认心跳），把 activeTurnId=null 的写窗 id 逗号拼进 --idle-sessions= 再跑；待派>0 时读窗是投件前置，不是可选步骤');
  } else if (!plan.waiting.length) {
    lines.push('[FILL] 可派面空＝待派 0 件（座位来源=' + plan.seatSource + '、空闲座位 ' + plan.freeWindows.length + ' 扇、在飞窗 ' + plan.flyingWindows.length + ' 扇、已让位 ' + plan.returned.length + ' 件）⇒ 老实写 none(可派面空)，不许编出投满');
  } else {
    lines.push('[FILL] busy＝真没空位（座位来源=' + plan.seatSource + '：空闲座位 ' + plan.freeWindows.length + ' 扇、名额余量 ' + plan.capacity + '；在飞窗=' + (plan.flyingWindows.join(',') || '无')
      + '、已让位=' + (plan.returned.map(function (r) { return r.id + '@' + r.session; }).join(',') || '无')
      + '、缺窗号=' + (plan.missingSession.join(',') || '无') + '、待派 ' + plan.waiting.length + ' 件）⇒ 照实写 busy，不许写成"没可派面"');
  }
  if (plan.taken === 1 && !plan.rows.length) lines.push('[FILL] 这一拍只递一件（旧形：读窗没做，或做了但座位排不出＝名额余量 ' + plan.capacity + '／空闲座位 ' + plan.freeWindows.length + '）；心跳里的"几把各占一窗"按 1 把算，别写成 0');
  lines.push('[FILL] 心跳 note 照这句逐字写：' + plan.note);
  return {
    seats: plan.seats, rows: plan.rows, readWindow: plan.readWindow, seatSource: plan.seatSource,
    slots: plan.slots, capacity: plan.capacity, waiting: plan.waiting,
    returned: plan.returned.map(function (r) { return r.id + '@' + r.session + '@' + r.by; }),
    freeWindows: plan.freeWindows, missingSession: plan.missingSession, taken: plan.taken,
    note: plan.note, lines: lines
  };
}
function fillFaceEcho(face) {
  face.lines.forEach(function (l) { console.error(l); });
}

/* ready 位「稿不在盘」这一格在 HEAD 分离树里跑（clean／五件套那一条）时，作者窗未提交的稿不可见——
   这正是 105 轮 Q10 锁债那一型（作者 --mark 不进 HEAD ⇒ 分离树恒红 ⇒ 两枚锁生不成）。
   所以判红之前先问一句：这件是在本树 HEAD 那一笔之后才标的 ready 吗？是 ⇒ 只报不红（读不出要显形）。
   取数＝现读 `git log -1 --format=%ct`（只读，失败当"读不出"＝不红，绝不猜）。 */
function headCommitMs() {
  try {
    const r = require('child_process').spawnSync('git', ['log', '-1', '--format=%ct'], { cwd: ROOT, encoding: 'utf8' });
    const n = Number(String(r.stdout || '').trim());
    return Number.isFinite(n) && n > 0 ? n * 1000 : null;
  } catch (e) { return null; }
}

/* ready 位这一格的判定只此一家：--check 与锁件（Q47）都从这里取，禁止两边各写一份口径。
   返回 red（真没稿＝红）与 exempt（本树读不出＝只报）。 */
function readyDraftGaps(root, q, headMs) {
  const rd = core.readyDraftReadout(root, q);
  const by = {};
  (q.items || []).forEach(function (i) { by[i.id] = i; });
  const hcm = headMs === undefined ? headCommitMs() : headMs;
  const red = [];
  const exempt = [];
  rd.gaps.forEach(function (g) {
    const at = Date.parse((by[String(g).split('：')[0]] || {}).readyAt || '');
    if (hcm !== null && Number.isFinite(at) && at > hcm) exempt.push(g);
    else red.push(g);
  });
  return { red: red, exempt: exempt, notes: rd.notes };
}

function check(q) {
  const m = byId(q);
  if (!q.next || !m[q.next]) throw new Error('next 不存在: ' + q.next);
  (q.items || []).forEach(function (i) {
    (i.depends || []).forEach(function (d) { if (!m[d]) throw new Error(i.id + ' 依赖不存在: ' + d); });
  });
  return true;
}

function done(q, id) { const m = byId(q); return !!(m[id] && m[id].status === 'done'); }
function depsDone(q, i) { return (i.depends || []).every(function (d) { return done(q, d); }); }
function skip(i) { return ['done', 'skipped', 'pending-decision', 'ready', 'cutting'].indexOf(i.status) >= 0; }
/* 名额与投递自证的判据在 scripts/lib/tenonrail-dispatch-core.cjs（queue 与 batch-pipeline 共用，
   两边各写一份正是本刀要治的病；两边互 require 还会成依赖环，process-watchdog S20 会红）。 */
const core = require('./lib/tenonrail-dispatch-core.cjs');
function dispatchSlots(q) { return core.dispatchSlots(q); }
function inFlightItems(q) { return core.inFlightItems(q); }
function inFlightCount(q) { return core.inFlightCount(q); }
function dispatchable(q, i) { return core.dispatchable(ROOT, q, i, function (d) { return done(q, d); }); }
function waitingForWriter(q) { return core.waitingForWriter(ROOT, q, function (d) { return done(q, d); }); }
function names(list) { return core.label(list); }
function deliveryProof(q, nowMs, idleSessions) {
  return core.deliveryProof(ROOT, q, nowMs, function (d) { return done(q, d); }, { idleSessions: idleSessions || [] });
}
/* 待发槽：多槽目录优先；单份文件与目录并存＝双通道，谁后写谁顶掉前一份（今天已丢两次）⇒ 必红 */
function pendingSlots() {
  const single = path.join(ROOT, 'docs', 'wip', '_代写窗待发.txt');
  const dir = path.join(ROOT, 'docs', 'wip', '_代写窗待发');
  const hasSingle = fs.existsSync(single) && fs.readFileSync(single, 'utf8').trim().length > 0;
  let slots = [];
  try { slots = fs.readdirSync(dir).filter(function (n) { return n.slice(-4) === '.txt'; }); } catch (e) { slots = []; }
  return { hasSingle: hasSingle, dirSlots: slots, both: hasSingle && slots.length > 0, dirAbsent: !fs.existsSync(dir) };
}

function nextWriter(q) {
  /* 未登记名额时按 1 份继续派（不冻死队列），但 --check 每拍必红点名要登记——静默才是本刀要治的病 */
  const slots = core.slotCap(q);
  /* 占位账只此一本＝core.flightOccupancy：按窗去重，且"已交回未复位/心跳点名 delivered 这一件"那几扇不再压位
     （票 §三.4 那一形——派单窗普查早就判得出窗闲，工具却回 none）。缺窗号与两面实物都取不到时保守占位。 */
  const flying = core.flightOccupancy(ROOT, q).count;
  if (flying >= slots) return null;
  /* 候选集＝dispatchable（含取件面筛除表：deferred／blocked／外派三元组一律不进，见
     scripts/lib/tenonrail-dispatch-core.cjs 的 PICK_EXCLUDED）。筛完为空就老实 return null＝打 nextWriter=none，
     绝不回落到被筛掉的件上——回落正是 11-03 那枚 nextWriter=ESCALATE-GATE（已 deferred 三小时）的形。 */
  for (const i of q.items || []) {
    if (!dispatchable(q, i)) continue;
    return { id: i.id, title: i.title, prompt: fs.readFileSync(path.join(ROOT, i.dispatch_prompt_file), 'utf8') };
  }
  return null;
}
/* 分类显形（派单第 3 条）：被筛掉的候选按 deferred／外派三元组／blocked 未带三元组 三类各报条数，
   数字全部本拍现读（计数也是读数），不许抄上一拍 */
function pickScreeningAlias(q) { return screening(q); }
function screening(q) {
  return core.pickScreening(ROOT, q, function (d) { return done(q, d); });
}
function screeningLine(sc) {
  return core.screeningLine(sc, sc.flying);
}

function batchPipeline() {
  try {
    return require('./tenonrail-batch-pipeline.cjs').check(ROOT);
  } catch (e) {
    return { status: 'fail', lines: ['[FAIL] 批间预写检查无法运行：' + e.message] };
  }
}

const ticketArities = new Map([['--register',6], ['--reticket',3], ['--external',5]]);
function isTicketAction(action) { return ticketArities.has(action); }

function acceptsTicketAction(args) {
  if (!Array.isArray(args) || !isTicketAction(args[0]) || args.length !== ticketArities.get(args[0])) return false;
  const plain = value => typeof value === 'string' && value.trim().length > 0 && !/[\x00-\x1f]/.test(value);
  const id = args[1];
  if (!args.slice(1).every(plain) || /[\\/]/.test(id) || Object.hasOwn(Object.prototype,id)) return false;
  if (args[0] === '--external') return true;
  const ticket = args[2];
  return ticket.startsWith('docs/wip/') && !/[\\:]/.test(ticket)
    && !ticket.split('/').some(part => !part || part === '..' || part === '.')
    && /\.(?:txt|md)$/i.test(ticket);
}

function checkTicketFile(ticket) {
  const root = fs.realpathSync(ROOT);
  const file = path.join(root,ticket);
  const stat = fs.lstatSync(file,{throwIfNoEntry:false});
  if (!stat?.isFile() || path.relative(file,fs.realpathSync(file))) {
    throw Error('须使用本项目 docs/wip 内实际存在的派单文件');
  }
}

function updateTicket(args) {
  if (!acceptsTicketAction(args)) throw Error('队列写入参数不完整，或派单文件不属于本项目 docs/wip');
  const [action,id,field,detail,extra,note] = args;
  const changed = withLock(function () {
    const q = load();
    if (!Array.isArray(q.items)) throw Error('队列格式不完整');
    const matches = q.items.filter(row => row && row.id === id);
    if (action === '--register') {
      if (matches.length) throw Error('条目已在册：' + id);
      checkTicketFile(field);
      q.items.push({id, title:detail, status:'waiting-writer', writer:'pending', eta:extra,
        depends:[], dispatch_prompt_file:field, note});
      if (q.items.slice(0,-1).some(row => Object.hasOwn(row,'__idx'))) q.items.at(-1).__idx = q.items.length - 1;
    } else {
      if (matches.length !== 1) throw Error('条目缺失或重复：' + id);
      const item = matches[0];
      if (action === '--reticket') {
        checkTicketFile(field);
        if (item.dispatch_prompt_file === field) return false;
        item.dispatch_prompt_file = field;
      } else {
        if (item.writer === 'dispatched') throw Error('本地窗口已接走此条目：' + id);
        const msg = '外派给 ' + field + '，状态 ' + detail + '，理由 ' + extra;
        if (item.writer_ext === field && item.external_state === detail && String(item.note || '').split('\n').at(-1) === msg) return false;
        item.writer_ext = field;
        item.external_state = detail;
        item.note = item.note ? item.note + '\n' + msg : msg;
      }
    }
    q.updated = new Date().toISOString();
    save(q);
    return true;
  });
  console.log('[OK] ' + id + (changed ? ' 的队列记录已更新' : ' 的队列记录相同，零改动'));
}

function main(args=process.argv.slice(2), env=process.env) {
  if (args.some(a=>/^--(?:slots|mark|prioritize|reticket|external|register)(?:=|$)/.test(a))) {
    authorizeQueueWrite(['queue',...args],env);
  }
  if (isTicketAction(args[0])) return updateTicket(args);
  if (args[0] === '--check') {
    const q = load();
    check(q);
    if (dispatchRetired()) {
      console.log('[OK] 派单通道下线，不再核投递自证／待发位');
      return;
    }
    const slots = dispatchSlots(q);
    const flyingN = inFlightCount(q);
    const waiting = waitingForWriter(q);
    const idleArg = args.filter(function (a) { return a.indexOf('--idle-sessions=') === 0; })[0];
    const idleCsv = idleArg ? idleArg.slice('--idle-sessions='.length) : (process.env.TENONRAIL_IDLE_SESSIONS || '');
    const idleList = idleCsv.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    const proof = deliveryProof(q, null, idleList);
    const plan = core.fillPlan(ROOT, q, { idleSessions: idleList, byDone: function (d) { return done(q, d); } });
    const stalls = proof.stalls.slice();
    const ps = pendingSlots();
    if (ps.both) {
      stalls.push('待发位双通道并存：单份 _代写窗待发.txt 与 _代写窗待发/ 目录槽同时在（谁后写谁顶掉前一份）→ 迁完目录槽再删单份文件');
    } else if (ps.hasSingle) {
      proof.notes.push('待发位仍是单份文件（目录槽 ' + (ps.dirAbsent ? '未建' : ps.dirSlots.length + ' 份') + '）→ 多槽化后投递改落 docs/wip/_代写窗待发/<id>.txt');
    }
    if (slots === null) {
      stalls.push('名额未登记：队列顶层无 dispatch_slots（现飞 ' + flyingN + ' 件、待派 ' + waiting.length + ' 件）→ 由开刀轮跑 node scripts/tenonrail-queue.cjs --slots <写窗数>');
    } else if (flyingN < slots && waiting.length && !nextWriter(q)) {
      stalls.push('静默 none：名额 ' + flyingN + '/' + slots + ' 尚有空位、待派 ' + names(waiting) + ' 的单在盘，nextWriter 仍返回 null');
    }
    const rd = readyDraftGaps(ROOT, q);
    rd.red.forEach(function (g) { stalls.push('ready 位稿不在盘：' + g + '（若该稿尚未入库，本树之外也读不出——正解是随刀笔把稿与队列同笔入库，见 105 轮那条；不许为此放宽这一格）'); });
    rd.exempt.forEach(function (g) {
      proof.notes.push('ready 位稿不在盘（本树读不出）：' + g + '——该件在本树 HEAD 之后才标 ready，未提交的稿对分离树不可见（105 轮 Q10 锁债同型）⇒ 只报不红');
    });
    rd.notes.forEach(function (n) { proof.notes.push('目标稿解析回落：' + n); });
    const bp = batchPipeline();
    stalls.forEach(function (l) { console.error('[FAIL] 投递自证：' + l); });
    (proof.warnings || []).forEach(function (l) { console.warn('[WARN] 投递自证：' + l); });
    proof.notes.forEach(function (l) { console.error('[NOTE] 投递自证：' + l); });
    if (bp.status === 'fail') bp.lines.forEach(function (l) { console.error(l); });
    if (stalls.length || bp.status === 'fail') throw new Error('投递自证或批间预写未就位');
    const n = nextWriter(q);
    console.log('[OK] 队列合法；next=' + q.next
      + '；名额=' + flyingN + '/' + (slots === null ? '未登记' : slots)
      + '；待派=' + waiting.length
      + (waiting.length && !n ? '（' + names(proof.flying) + ' 占满名额）' : '')
      + '；nextWriter=' + (n ? n.id : 'none')
      + '；' + screeningLine(screening(q))
      + '；可投空位=' + plan.seats + '(' + plan.seatSource + ')'
      + (plan.returned.length ? '；已让位窗=' + plan.returned.map(function (r) { return r.id + '@' + r.session; }).join(',') : '')
      + '；批间预写=' + bp.status);
    return;
  }
  if (args[0] === '--slots') {
    const n = Number(args[1]);
    if (!Number.isInteger(n) || n < 1) throw new Error('用法: --slots <≥1 的整数写窗数>');
    withLock(function () {
      const q = load();
      q.dispatch_slots = n;
      q.updated = new Date().toISOString();
      save(q);
    });
    console.log('[OK] dispatch_slots=' + n);
    return;
  }
  if (args[0] === '--next-writer') {
    const q = load();
    const n = nextWriter(q);
    const plan = core.fillPlan(ROOT, q, {
      idleSessions: readIdleSessions(args),
      byDone: function (d) { return done(q, d); },
      compatSingleDispatched: !!n
    });
    const face = fillFace(plan);
    fillFaceEcho(face);
    /* 取件面 stdout 是被下游 JSON.parse 的，硬红只在 --check（派单窗每拍跑它）；这里只往 stderr 显形，
       把「none 是哪一因」端到眼前——今晚四次手工复位全在猜这一形（DISPATCH-OVERRIDE ③⑤） */
    const acct = core.flightAccount(q);
    const occ = core.flightOccupancy(ROOT, q);
    const missNote = core.missingSessionNote(acct);
    if (missNote) console.error('[FAIL] 投递自证：' + missNote);
    const wait = waitingForWriter(q);
    const slots = dispatchSlots(q);
    const sc = screening(q);
    const scr = screeningLine(sc);
    const screened = sc.deferred + sc.external + sc.blocked;
    console.error('[READ] next-writer 显形：在飞按窗去重=' + acct.count + '/' + (slots === null ? '未登记' : slots)
      + '；占位账（让位那几扇不算位）=' + occ.count + '，已让位=' + occ.returned.length + ' 件（' + (occ.returned.map(function (r) { return r.id; }).join(',') || '无') + '）'
      + '；可派面=' + wait.length + (wait.length ? '(' + names(wait.slice(0, 6)) + (wait.length > 6 ? '…' : '') + ')' : '')
      + '；' + scr
      + '；取件=' + (n ? n.id : 'none')
      + (n ? '' : (slots === null ? '（因：名额未登记）' : acct.count >= slots ? '（因：名额占满）' : wait.length ? '（因：上面可派面非空却没取到＝要查 depends/单在盘）' : screened ? '（因：可派面空，但筛除表里有 ' + scr.replace(/^筛除=/, '') + '＝被状态筛掉，不是没活）' : '（因：可派面空）')));
    /* 拍型判定（①）：stdout 是被下游 JSON.parse 的，这一行只走 stderr；派单窗照它决定本拍读不读会话 */
    const verdict = core.beatVerdict(n ? n.id : '', wait.length);
    console.error('[拍型] 读窗=' + (verdict.skip
      ? '跳过（' + verdict.why + '）→ 本拍不读任何会话，心跳 note 只写 ' + verdict.token
      : '必须（' + verdict.why + '）→ 忙闲按写窗心跳读，不靠读会话'));
    console.log(n ? JSON.stringify({ id: n.id, title: n.title, prompt: n.prompt + core.writerBeatFooter(), fill: face }) : 'none');
    return;
  }
  if (args[0] === '--mark') {
    const id = args[1], st = args[2];
    if (!id || !st) throw new Error('用法: --mark <id> <status>');
    if (['dispatched', 'done', 'ready', 'blocked', 'cutting', 'pending'].indexOf(st) < 0) throw new Error('非法状态: ' + st);
    withLock(function () {
      const q = load();
      const m = byId(q);
      if (!m[id]) throw new Error('条目不存在: ' + id);
      if (st === 'dispatched') {
        if (m[id].status === 'ready' || m[id].status === 'cutting' || m[id].status === 'done' || m[id].writer === 'done') {
          throw new Error(id + ' 已交稿/已开切/已完成，拒绝标 dispatched');
        }
        const si = args.filter(function (a) { return a.indexOf('--session=') === 0; })[0];
        const sid = si ? si.slice('--session='.length).trim() : '';
        if (!sid) throw new Error(id + ' 标 dispatched 必须带 --session=<写窗会话 id>（名额按窗去重，缺窗号＝记账断链）');
        /* 投递第 1 条「该窗在飞就留件」的机器形：按窗去重后同窗双投正是饿死的复发路径，这里当场关死（只拒不复位） */
        const busy = core.windowBusyItems(ROOT, q, sid).filter(function (x) { return x.id !== id; });
        const handed = core.inFlightItems(q).filter(function (x) {
          return x.id !== id && String(x.writer_session || '').trim() === sid && busy.indexOf(x) < 0;
        });
        if (handed.length) console.error('[NOTE] ' + id + ' 排在窗 ' + sid + ' 上是第二件：它手上那件 ' + handed.map(function (x) { return x.id; }).join('、')
          + ' 已被实物证明交回（心跳 delivered:<本件 id> 或稿件 mtime 晚于投递戳）＝让位；未复位的旧件照旧挂"交稿未复位"那一型，复位仍归作者窗');
        if (busy.length) throw new Error(id + ' 不许标 dispatched：窗 ' + sid + ' 已在飞 ' + busy.map(function (x) { return x.id; }).join('、')
          + ' ⇒ 该窗在飞就留件（当拍不投）；要腾名额先等它 --mark ready，或由开刀轮 --mark ' + busy[0].id + ' pending');
        m[id].writer = 'dispatched';
        m[id].writer_session = sid;
        m[id].dispatchedAt = new Date().toISOString();
        /* 投递即拦＝只警不退（硬边界）：退了今晚这批在飞的活全卡住，那是用假绿换假红。
           文案分两形（写了那行却取不到 ／ 压根没写），作者与主窗据此知道该补哪一手。 */
        const gapWhy = core.draftMissingNote(ROOT, m[id]);
        if (gapWhy) console.error('[WARN] ' + id + ' 目标稿未点名：' + gapWhy
          + ' ⇒ A4 此后拿不到产物 mtime，无法判产出（补一行 `目标稿：` 即消；只警不退）');
      } else if (st === 'done') {
        m[id].status = 'done'; m[id].writer = 'done';
        // 稿回到本仓（收／切／完）＝不再挂外派态；留着 writer_ext 就是「ready 却写着 cursor」那第五种不投形
        delete m[id].writer_ext; delete m[id].external_state;
      } else if (st === 'ready') {
        m[id].status = 'ready'; m[id].writer = 'pending';
        m[id].readyAt = new Date().toISOString();
        delete m[id].writer_ext; delete m[id].external_state;
      } else if (st === 'pending') {
        m[id].writer = 'pending';
        m[id].status = 'waiting-writer';
        delete m[id].writer_session;
        delete m[id].dispatchedAt;
      } else if (st === 'cutting') {
        /* 与那条「已交稿/已开切/已完成，拒绝标 dispatched」对称：作者窗还在飞（writer=dispatched）＝稿未定稿，
           开刀轮只准验收读数。103 轮 10:05:19 那拍就是把这种件写成了锁「当前项」，体检只能从侧面红、拦不住落刀。
           只拦 dispatched 这一种：ready 一定带 writer=pending，pending／缺字段是历史形状，拦下来＝把正常流程全卡死。 */
        if (m[id].writer === 'dispatched') {
          throw new Error(id + ' 不许标 cutting：作者窗在飞（writer_session=' + String(m[id].writer_session || '无窗号')
            + '／dispatchedAt=' + (m[id].dispatchedAt || '无戳') + '）⇒ 稿未定稿，开刀轮只准验收读数；要腾名额由作者窗 --mark ' + id + ' ready 或开刀轮 --mark ' + id + ' pending');
        }
        m[id].status = 'cutting';
      } else {
        m[id].status = 'blocked';
      }
      q.updated = new Date().toISOString();
      save(q);
    });
    console.log('[OK] ' + id + ' -> ' + st);
    return;
  }
  if (args[0] === PRIORITIZE_FLAG || args.some(function (a) { return String(a).indexOf(PRIORITIZE_FLAG + '=') === 0; })) {
    const got = parsePrioritize(args);
    if (!got.ids.length) throw new Error('用法: ' + PRIORITIZE_FLAG + ' <id>[,<id2>,…]（至少一枚）');
    if (got.dup.length) throw new Error('点名里有重复 id（文件零改动）：' + got.dup.join(','));
    let out = null;
    withLock(function () {
      const q0 = load();
      const snapshot = JSON.parse(JSON.stringify(q0.items || []));
      const missing = got.ids.filter(function (id) { return !snapshot.some(function (i) { return i.id === id; }); });
      if (missing.length) throw new Error('条目不存在（文件零改动）：' + missing.join(','));
      const plan = prioritizeMove(snapshot, got.ids);
      if (!plan.changed) { out = { noop: true, rows: plan.rows, total: snapshot.length }; return; }
      const q2 = JSON.parse(JSON.stringify(q0));
      q2.items = plan.moved.map(function (i) { return JSON.parse(JSON.stringify(i)); });
      const re = reindexQueue(q2);
      q2.updated = new Date().toISOString();
      save(q2);
      const back = load();
      const nowItems = back.items || [];
      const problems = [];
      if (nowItems.length !== snapshot.length) problems.push('条目总数变了：' + snapshot.length + '→' + nowItems.length);
      snapshot.forEach(function (it) {
        const now = nowItems.filter(function (x) { return x.id === it.id; })[0];
        if (!now) { problems.push('少了一条 ' + it.id); return; }
        if (!sameItemExceptIdx(it, now)) problems.push(it.id + ' 除 __idx 外字段变了');
      });
      const gotOrder = nowItems.map(function (i) { return i.id; }).join(',');
      const wantOrder = plan.moved.map(function (i) { return i.id; }).join(',');
      if (gotOrder !== wantOrder) problems.push('落盘序与申报序不符');
      if (re.had && nowItems.some(function (i, k) { return i.__idx !== k; })) problems.push('__idx 与数组序不一致');
      if (problems.length) {
        const undo = JSON.parse(JSON.stringify(q0));
        save(undo);
        throw new Error('自核不过，已回滚成写前那一份：' + problems.join('；'));
      }
      out = {
        noop: false, rows: plan.rows, total: nowItems.length,
        head: nowItems.slice(0, 5).map(function (i) { return i.id; }), idxChanged: re.changed
      };
    });
    if (out.noop) {
      console.log('[OK] 已在队首，零改动（' + got.ids.join(',') + '）');
      return;
    }
    console.log('[OK] 取件序已改一手（锁内逐条 splice，除 __idx 外字段零改动）：点名 ' + got.ids.length + ' 枚');
    out.rows.forEach(function (r) {
      if (got.ids.indexOf(r.id) >= 0) console.log('[MOV] ' + r.id + ' idx ' + r.from + ' -> ' + r.to);
    });
    const others = out.rows.filter(function (r) { return got.ids.indexOf(r.id) < 0 && r.from !== r.to; });
    if (others.length) {
      console.log('[MOV-其余] ' + others.length + ' 枚整体位移：' + others.map(function (r) {
        return r.id + ' idx ' + r.from + ' -> ' + r.to;
      }).join('；'));
    }
    console.log('[核] 条目总数=' + out.total + '（写后复读自核过）；__idx 同笔重算 ' + out.idxChanged + ' 枚；队首五枚＝' + out.head.join('、'));
    console.log('[next] 派单窗照这句取件：node scripts/tenonrail-queue.cjs --next-writer；取件序的裁判仍是 A14 拓扑＋数组序（本手只改数组序，不绕拓扑）');
    return;
  }
  console.log('用法: --reticket <id> <派单文件> | --external <id> <外派方> <状态> <理由> | --register <id> <派单文件> <标题> <工时> <备注> | --check [--idle-sessions=<空闲写窗 id，逗号分隔>（过渡兜底，写窗心跳在盘时只认心跳）] | --next-writer | --mark <id> dispatched --session=<写窗会话 id>|done|ready|blocked|cutting|pending | --slots <n> | --prioritize <id>[,<id2>,…]（把点名条目移到队首，锁内逐条 splice，除 __idx 外字段零改动）');
}

module.exports = {
  assertQueueActive, authorizeQueueWrite, acceptsTicketAction, runCommand: main,
  load: load,
  PRIORITIZE_FLAG: PRIORITIZE_FLAG, parsePrioritize: parsePrioritize, prioritizeMove: prioritizeMove,
  reindexQueue: reindexQueue, sameItemExceptIdx: sameItemExceptIdx,
  dispatchSlots: dispatchSlots,
  inFlightItems: inFlightItems,
  inFlightCount: inFlightCount,
  dispatchable: dispatchable,
  pickExcluded: core.pickExcluded,
  pickScreening: pickScreeningAlias,
  screeningLine: screeningLine,
  waitingForWriter: waitingForWriter,
  deliveryProof: deliveryProof,
  readyDraftGaps: readyDraftGaps,
  headCommitMs: headCommitMs,
  pendingSlots: pendingSlots,
  nextWriter: nextWriter,
  DISPATCH_STALE_MIN: core.DISPATCH_STALE_MIN,
  GHOST_STALE_MIN: core.GHOST_STALE_MIN,
  GHOST_HEAVY_MIN: core.GHOST_HEAVY_MIN,
  flightAccount: core.flightAccount,
  ghostMinFor: core.ghostMinFor,
  missingSessionNote: core.missingSessionNote,
  DRAFT_DONE_TOKEN: core.DRAFT_DONE_TOKEN
};

/* require.main 守卫：本件导出被回归套件 require 时不能再顺手跑一次 main()（会拿测试的 argv 乱写队列） */
if (require.main === module) {
  try { main(); } catch (error) {
    const blocked = ['QUEUE_RETIRED','QUEUE_AUTH_REQUIRED'].includes(error.code);
    console.error((blocked ? '[BLOCKED] ' : '[FAIL] ') + error.message);
    process.exit(blocked ? 7 : 2);
  }
}
