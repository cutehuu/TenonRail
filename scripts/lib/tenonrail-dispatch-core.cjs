'use strict';
/**
 * 派单投递真源（2026-11-01 DISPATCH-PROOF）：名额按写窗会话计 ＋ 投递自证三型。
 * tenonrail-queue.cjs 与 tenonrail-batch-pipeline.cjs 共用本件——两边各自实现一份「名额/在飞」正是本刀要治的病，
 * 且 queue↔pipeline 互 require 会成依赖环（process-watchdog S20 真实仓扫描会红）。
 * 名额来源仍只有队列顶层 dispatch_slots 一处；条目上的 writer_session 是**去重键**（哪一扇窗在飞），
 * 不是第二处名额——没写窗号的在飞件按件各占一格并当场红（DISPATCH-OVERRIDE ①②③）。
 * 只读：本件不写任何文件。
 */
const fs = require('fs');
const path = require('path');

const SENT_PREFIX = '_代写窗待发.sent-';
const DRAFT_DONE_TOKEN = '写作成稿：齐';
/* 复位阈值：10e 那 22 分钟是量出来的下限；断言与本件都从这里取数，禁止把分钟数写死在字面里 */
const DISPATCH_STALE_MIN = 15;
const EMPTY_FLIGHT_MIN = 3;
/* 「齐」早于定稿的分档阈值（DRAFT-PATH-REQUIRED §七）：末次写字 < 5 分钟＝还在写，不许催 ready。
   写死不许——断言从这里取数；5 分钟是量出来的：11-03 现读两枚在写的稿，写字间隔 1 分／9 分／12 分（A2G 10:07→10:16→10:28、NEXTWRITER 10:43:51 仍在写而 10:44 那拍已被催） */
const DRAFT_SETTLE_MIN = 5;
/* 疑虚占阈值按件分型（派单第 3 条：90 分钟一刀不许留；NEXT-STUCK＝归因件投后 0 产出 20 分钟即本形）。
   只给「幽灵在飞」这一判用，复位两判（投递无据/交稿未复位）继续吃 DISPATCH_STALE_MIN——分型不是放宽。 */
const GHOST_STALE_MIN = 20;
const GHOST_HEAVY_MIN = 40;
function ghostMinFor(i) {
  const s = String((i && i.title || '') + ' ' + (i && i.table || '') + ' ' + (i && i.id || ''));
  return /重刀|架构|接线|重写|同族十一/.test(s) ? GHOST_HEAVY_MIN : GHOST_STALE_MIN;
}
/* 写窗自刷心跳（IDLE-BEAT-THROTTLE ③）：派单窗判忙闲不再读会话，改读 docs/wip/_判活-writer-<会话 id>.json。
   WRITER_BEAT_MIN＝写稿期间的自刷间隔（投递附言那一段带的就是它）；
   WRITER_BEAT_STALE_MIN＝超龄线，取 4×间隔：单条长命令（AVD/gradle 那型）本身就跑过一个间隔，2×会把「在跑」读成「闲」。
   两枚字面＝空拍标记与交稿声明，只此一处定义，心跳写入端与反锁都从这里取。 */
const WRITER_BEAT_MIN = 5;
const WRITER_BEAT_STALE_MIN = WRITER_BEAT_MIN * 4;
const WRITER_BEAT_PREFIX = '_判活-writer-';
const WRITER_IDLE_TOKEN = 'delivered:';
const IDLE_BEAT_TOKEN = 'idle:none-无活';
/* 附言分界线：派单窗的「逐字自证」核的是这条线**之前**那一段，线后是机器加的心跳令，不算派单件正文改版 */
const WRITER_BEAT_MARK = '【写窗心跳令·不计入派单件逐字自证】';
/* WRITER-BEAT-GRACE：缺件判据的宽限分钟数。它与 DISPATCH_STALE_MIN 数值相同但量的不是同一件事
   （那枚＝"稿已齐却未复位"的催办线，这枚＝"新投件在写作期间本来不跑心跳"的豁免线），
   所以单立一枚，禁止写成无上限、也禁止删掉第三态。 */
const WRITER_BEAT_GRACE_MIN = 15;
/* 心跳令生效时刻＝writerBeatFooter 落库那一笔的现读（git log -S writerBeatFooter -- scripts/lib/tenonrail-dispatch-core.cjs
   ＝ f0b8e1bf30f7db265cb566b7667ba80584047a96，作者时刻 2026-11-04T21:01:29+08:00，154 轮 IDLE-BEAT-THROTTLE 刀笔）。
   早于它的 dispatchedAt＝那件投出时表头还没带令，只能降 [WARN] 显形；这一态是一次性过渡豁免。
   不拿 _代写窗待发.sent- 归档算（本窗现读 74 枚归档零枚含令＝归档通道已不走那段正文，取它这一态恒不触发）。 */
const WRITER_BEAT_ORDER_AT = Date.parse('2026-11-04T21:01:29+08:00');
const WRITER_BEAT_ORDER_TEXT = '2026-11-04 21:01:29';
/* 名额按写窗会话计：同一窗压两件只占一格；缺窗号＝配置缺失，保守各占一格＋当场红，绝不静默退回按件计 */
function flightAccount(q) {
  const items = inFlightItems(q);
  const seen = {};
  const missing = [];
  items.forEach(function (i) {
    const s = String(i.writer_session || '').trim();
    if (!s) { missing.push(i.id); return; }
    seen[s] = 1;
  });
  return { count: Object.keys(seen).length + missing.length, missing: missing, sessions: Object.keys(seen), items: items };
}
/* 缺窗号那句话只此一家：--check 的红、--next-writer 的显形、批间三查的尾巴、体检 A4 都从这取 */
function missingSessionNote(acct) {
  if (!acct.missing.length) return '';
  return '缺窗号：' + acct.missing.join(',') + ' 已标 dispatched 却无 writer_session → 补记 node scripts/tenonrail-queue.cjs --mark <id> dispatched --session=<写窗会话 id>'
    + '（这一笔会重起 dispatchedAt＝阈值时钟拨回，是否在飞由开刀轮判，别拿它当无害复位）；'
    + '按窗去重的名额没这项就读不出真在飞窗数，每笔各占一格不退回按件计';
}

/* ---- 写窗心跳＝忙闲真源（IDLE-BEAT-THROTTLE ③）----
   文件名由会话 id 拼出，id 只能是白名单字符形（防把路径写进 --session=）；读不出一律 null，绝不拿空值当空闲。 */
function writerBeatSession(n) { return String(n || '').slice(WRITER_BEAT_PREFIX.length, String(n).length - 5); }
function writerBeatRel(session) { return path.join('docs', 'wip', WRITER_BEAT_PREFIX + String(session || '').trim() + '.json'); }
function writerBeatSessions(root) {
  let list = [];
  try { list = fs.readdirSync(path.join(root, 'docs', 'wip')); } catch (e) { return []; }
  return list.filter(function (n) { return n.indexOf(WRITER_BEAT_PREFIX) === 0 && n.slice(-5) === '.json'; }).map(writerBeatSession);
}
function readWriterBeat(root, session, nowMs) {
  const rel = writerBeatRel(session);
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')); } catch (e) { return null; }
  const at = Date.parse((j && j.at) || '');
  if (!Number.isFinite(at)) return null;
  return { rel: rel, session: String(session || '').trim(), at: at, note: String((j && j.note) || ''),
    ageMin: Math.floor((nowMs - at) / 60000) };
}
/* 三档：idle（超龄，或最新那枚 note 以 delivered: 声明已交稿）／busy／missing。
   ★missing 永不落进 idle——「心跳文件缺失不许当窗闲」那一格就在这个 return 上；降级顺序只此一家。 */
function writerBeatState(beat) {
  if (!beat) return 'missing';
  if (beat.ageMin > WRITER_BEAT_STALE_MIN) return 'idle';
  return beat.note.indexOf(WRITER_IDLE_TOKEN) === 0 ? 'idle' : 'busy';
}
/* 缺件三态（WRITER-BEAT-GRACE）——只咬第三态，每态逐字点名，不许只报窗号。
   grace＝投递后 < WRITER_BEAT_GRACE_MIN 分钟：写作期间本来不跑心跳（心跳是交回那一拍），新投件不许被"防窗闲"当场咬死；
   old-order＝dispatchedAt 早于令生效时刻：那件投出时表头还没带心跳令，降 [WARN] 显形，不算违规；
   violation＝超宽限＋该窗心跳读不出＋目标稿三值不晚于 dispatchedAt：真违规，保持 FAIL；
   稿三值晚于投递＝已交回，那一格由「交稿未复位」管，本支不双计；dispatchedAt 读不出＝保守判 violation（宁红不静默）。
   忙闲三档（idle／busy／missing）仍只由 writerBeatState 一家判，本函数判的是"缺件算不算 FAIL"，不是第二把尺。 */
function writerBeatMissingVerdict(root, item, nowMs) {
  const min = minutesSince(item && item.dispatchedAt, nowMs);
  if (min === null) return { state: 'violation', label: '真违规', min: null, why: 'dispatchedAt 读不出＝无从给宽限（宁红不静默）' };
  if (min < WRITER_BEAT_GRACE_MIN) {
    return { state: 'grace', label: '新件未到期', min: min, why: '投递后 ' + min + ' 分钟＜宽限 ' + WRITER_BEAT_GRACE_MIN + ' 分钟＝写作期间本就不跑心跳' };
  }
  const at = Date.parse(String((item && item.dispatchedAt) || ''));
  if (Number.isFinite(at) && at < WRITER_BEAT_ORDER_AT) {
    return { state: 'old-order', label: '旧件无令', min: min,
      why: '该件由旧表头投出，未收到心跳令（投递 ' + min + ' 分钟前，早于令生效 ' + WRITER_BEAT_ORDER_TEXT + '）' };
  }
  const rel = draftPath(root, item);
  if (!rel) {
    return { state: 'violation', label: '真违规', min: min, why: '投递 ' + min + ' 分钟已超宽限 ' + WRITER_BEAT_GRACE_MIN + ' 分钟、心跳读不出且目标稿不在盘（' + draftMissingNote(root, item) + '）' };
  }
  let mt = null;
  try { mt = fs.statSync(path.join(root, rel)).mtimeMs; } catch (e) { mt = null; }
  if (mt !== null && Number.isFinite(at) && mt > at) {
    return { state: 'delivered', label: '已交回不双计', min: min, why: '投递 ' + min + ' 分钟、心跳读不出，但目标稿 ' + rel + ' 末次写字晚于投递＝那一格归「交稿未复位」管' };
  }
  return { state: 'violation', label: '真违规', min: min, why: '投递 ' + min + ' 分钟已超宽限 ' + WRITER_BEAT_GRACE_MIN + ' 分钟、心跳读不出且稿三值不晚于投递（稿 ' + rel
    + ' mtime=' + (mt === null ? '取不到' : new Date(mt).toISOString()) + '）' };
}
/* 空闲窗口径：写窗心跳在盘（≥1 枚）只认心跳；一枚都没有＝机制未起，才落回 --idle-sessions= 那条旧轨。
   两轨同拍都有值＝心跳优先、注入忽略并显形——判据（隔多久算闲）只有 writerBeatState 一处，不构成第二把尺。 */
function idleWindows(root, q, injected, nowMs) {
  const now = nowMs || Date.now();
  const acct = flightAccount(q);
  const seen = writerBeatSessions(root);
  const inj = Array.isArray(injected) ? injected : [];
  const src = seen.length ? '心跳' : (inj.length ? '注入' : '无');
  const rows = [];
  const idle = [];
  const missing = [];
  acct.sessions.forEach(function (s) {
    const st = src === '心跳' ? writerBeatState(readWriterBeat(root, s, now)) : (inj.indexOf(s) >= 0 ? 'idle' : 'busy');
    rows.push({ session: s, state: st });
    if (st === 'idle') idle.push(s);
    if (st === 'missing') missing.push(s);
  });
  return { src: src, rows: rows, idle: idle, missing: missing, beats: seen.length, injected: inj.length };
}
/* 空拍判定（①）：只有「取件=none 且可派面=0」才是空拍。今晚的大头是「取件=none 因名额占满」，
   那种拍不是空拍——它正是需要忙闲读数的拍，只是读数从会话换成心跳。 */
function beatVerdict(nextId, waitingLen) {
  if (!nextId && !waitingLen) return { skip: true, token: IDLE_BEAT_TOKEN, why: '取件=none 且可派面=0' };
  return { skip: false, token: '', why: '取件=' + (nextId || 'none') + '／可派面=' + (waitingLen || 0) };
}
/* 反锁①的机器形：idle:none-无活 只许写在空拍那一拍。待派>0 还写＝这一拍漏投，心跳落笔当场退。 */
function idleNoteProof(root, q, byDone, note) {
  const s = String(note || '');
  if (s.indexOf(IDLE_BEAT_TOKEN) < 0) return { ok: true, why: '' };
  if (!q || !Array.isArray(q.items)) {
    return { ok: false, why: 'note 带 ' + IDLE_BEAT_TOKEN + ' 却读不到队列＝无从证明这一拍是空拍（宁红不静默）' };
  }
  const w = waitingForWriter(root, q, byDone);
  if (w.length) return { ok: false, why: 'note 带 ' + IDLE_BEAT_TOKEN + ' 而可派面=' + w.length + '（' + label(w) + '）⇒ 待派>0 不许跳过读窗，这一拍不是空拍' };
  return { ok: true, why: '' };
}
/* 投递附言＝③的派发面：心跳令随 prompt 一起出去，派单窗逐字投递即带上，不必逐张派单件手写。
   本件读不到目标窗（取件时还没决定投给哪扇），所以会话 id 由派单窗在消息抬头写明。 */
function writerBeatFooter() {
  return '\n\n———\n' + WRITER_BEAT_MARK + '\n'
    + '1. 接单第一拍跑：node scripts/tenonrail-heartbeat.cjs --name=writer --session=<本条消息抬头写明的本窗会话 id> --note=writing:<本件 id>\n'
    + '2. 写稿期间每 ' + WRITER_BEAT_MIN + ' 分钟至少再刷一次（同一前缀 writing:）；正文没改动也要刷——心跳证的是窗活着，不是稿在长。\n'
    + '3. 交稿那一拍把 --note= 换成 ' + WRITER_IDLE_TOKEN + '<本件 id>（＝声明本窗空闲），再跑 --mark <id> ready；派单窗据此立刻判闲，不等超龄。\n'
    + '4. 不许以「会话读不到」为由不刷：派单侧忙闲一律只看 docs/wip/' + WRITER_BEAT_PREFIX + '<会话 id>.json，缺件＝读不出＝不会被当窗闲。\n';
}

/* ── 一拍按空位投满（DISPATCH-FILL-SLOTS，2026-11-04）─────────────────────────
   两件事：① 占位账从「条目占的窗格」换成「窗的活动＋稿的实物」两面证据（IDLE-BEAT-THROTTLE 立的
   writerBeatState 是忙闲的唯一尺子，本刀只加"点名到这一件才算它交回"那一格，不另立第二把尺）；
   ② 取件从「一拍一件」改成「一拍按合格空位投 N 件」，座位只发给有证据的空窗，逐件带 --mark 命令行。
   fail-closed：缺窗号＝各占一格；心跳读不到／心跳=busy／心跳没点名这一件／稿实物取不到或不晚于投递
   ⇒ 一律占位。让位只认两条实物：以 delivered:<本件 id> 开头的心跳，或稿件 mtime 晚于 dispatchedAt。 */
function deliveryEvidence(root, i) {
  const rel = draftPath(root, i);
  const at = Date.parse(String((i && i.dispatchedAt) || ''));
  if (!rel || !Number.isFinite(at)) return { delivered: false, why: 'NA(稿路径或投递戳取不到)', bytes: null, mtime: null, rel: rel || '' };
  let st = null;
  try { st = fs.statSync(path.join(root, String(rel).replace(/\//g, path.sep))); } catch (e) { return { delivered: false, why: 'NA(稿不在盘)', bytes: null, mtime: null, rel: rel }; }
  const late = st.mtimeMs > at;
  return { delivered: late, why: late ? '稿晚于投递＝已交回未复位' : '口头交稿', bytes: st.size, mtime: new Date(st.mtimeMs).toISOString(), rel: rel };
}
/* 心跳那一面必须点名到这一件才作数：只写 delivered: 而没带本件 id＝替别的件声明，不算这一件已交回。 */
function heartbeatRelease(root, i, nowMs) {
  const ses = String((i && i.writer_session) || '').trim();
  if (!ses) return { released: false, why: 'NA(无窗号)' };
  const beat = readWriterBeat(root, ses, nowMs);
  if (!beat) return { released: false, why: 'NA(心跳读不到)' };
  if (writerBeatState(beat) !== 'idle') return { released: false, why: '心跳=busy' };
  if (String(beat.note).indexOf(WRITER_IDLE_TOKEN + i.id) !== 0) return { released: false, why: '心跳说闲但没点名这一件' };
  return { released: true, why: '心跳 delivered:' + i.id };
}
/* 唯一一本占位账：投件（fillPlan）、取件（nextWriter）、批间三查（deliverable）都从这取数。
   --check 那行的「名额=a/b」仍读 inFlightCount（保守的条目占位账，历史台账可比），两本账各管各的出口。 */
/* 一件在飞的条目到底还压不压着那扇窗：两条实物任一成立即"已交回未复位"，不再压位；
   两面都取不到＝保守占位（fail-closed）。忙闲尺子仍是 writerBeatState，本刀不另立第二把。 */
function itemReleased(root, i, nowMs) {
  const hb = heartbeatRelease(root, i, nowMs);
  if (hb.released) return { released: true, by: hb.why };
  const dv = deliveryEvidence(root, i);
  if (dv.delivered) return { released: true, by: dv.why };
  return { released: false, by: hb.why + '／' + dv.why };
}
/* 某扇窗手上还压着的件（＝没被实物证明交回的那些）。--mark 的双投闸与座位分配都读它，两边各写一份正是本刀要治的病。 */
function windowBusyItems(root, q, session, nowMs) {
  const now = nowMs || Date.now();
  const s = String(session || '').trim();
  if (!s) return [];
  return inFlightItems(q).filter(function (i) {
    return String((i && i.writer_session) || '').trim() === s && !itemReleased(root, i, now).released;
  });
}
function flightOccupancy(root, q, nowMs) {
  const now = nowMs || Date.now();
  const items = inFlightItems(q);
  const occupied = {};
  const missing = [];
  const returned = [];
  items.forEach(function (i) {
    const s = String((i && i.writer_session) || '').trim();
    if (!s) { missing.push(i.id); return; }
    const rel = itemReleased(root, i, now);
    if (rel.released) {
      const dv = deliveryEvidence(root, i);
      returned.push({ id: i.id, session: s, by: rel.by, bytes: dv.bytes, mtime: dv.mtime });
      return;
    }
    if (!occupied[s]) occupied[s] = [];
    occupied[s].push(i.id);
  });
  return { occupied: occupied, returned: returned, missingSession: missing, sessions: Object.keys(occupied), count: Object.keys(occupied).length + missing.length, items: items };
}
/* 空闲座位名单与 idleWindows 同一条优先序：心跳在盘只认心跳，一枚都没有才落回注入——不开第三轨；
   还压着"没交回的件"那几扇绝不算座位（让位与否由 flightOccupancy 判，这里只查它占没占）。 */
function freeSeats(root, q, injected, nowMs) {
  const now = nowMs || Date.now();
  const occ = flightOccupancy(root, q, now);
  const beats = writerBeatSessions(root);
  const inj = (injected || []).map(function (s) { return String(s || '').trim(); }).filter(Boolean);
  const uniq = [];
  inj.forEach(function (s) { if (uniq.indexOf(s) < 0) uniq.push(s); });
  const src = beats.length ? '心跳' : (uniq.length ? '注入' : '无');
  const cand = src === '心跳' ? beats : uniq;
  const free = [];
  cand.forEach(function (s) { if (s && !occ.occupied[s] && free.indexOf(s) < 0) free.push(s); });
  /* 座位＝"手上没压着没交回的件"的空闲窗；已交回未复位那扇可以再接一件（这正是票 §三.4 的另一半），
     而 --mark 的双投闸读同一本 windowBusyItems，不会出现"计划排得出、标记被打回"的两本账。 */
  return { src: src, free: free, beats: beats.length, injected: uniq.length, occupancy: occ };
}
/* 一拍投满的唯一计划实现：只读数，不写盘、不 mark——写队列仍只有 --mark 与 --slots 两个口。 */
function fillPlan(root, q, opts) {
  const slots = slotCap(q);
  const seats = freeSeats(root, q, (opts && opts.idleSessions) || [], opts && opts.nowMs);
  const occ = seats.occupancy;
  const wait = waitingForWriter(root, q, (opts && opts.byDone) || function () { return true; });
  const cap = Math.max(0, slots - occ.count);
  const n = Math.max(0, Math.min(cap, seats.free.length, wait.length));
  const rows = [];
  for (let k = 0; k < n; k += 1) {
    const it = wait[k];
    rows.push({
      id: it.id,
      title: it.title,
      session: seats.free[k],
      promptFile: it.dispatch_prompt_file || '',
      markCmd: 'node scripts/tenonrail-queue.cjs --mark ' + it.id + ' dispatched --session=' + seats.free[k]
    });
  }
  /* 心跳里那句"几把各占一窗"按本拍实际派出数算：读窗没做那一拍只递一件（旧形），也按 1 算，不许写 0。 */
  const taken = Math.max(rows.length, (opts && opts.compatSingleDispatched) ? 1 : 0);
  const a = Math.min(slots, occ.count + taken);
  const c = Math.max(0, wait.length - taken);
  return {
    seats: rows.length, rows: rows, busy: rows.length === 0, readWindow: seats.src !== '无',
    seatSource: seats.src, seatBeats: seats.beats, seatInjected: seats.injected,
    slots: slots, capacity: cap, occupied: occ.occupied, returned: occ.returned,
    missingSession: occ.missingSession, flyingWindows: occ.sessions, freeWindows: seats.free,
    waiting: wait.map(function (i) { return i.id; }), taken: taken,
    note: '名额=' + a + '/' + slots + ' 待派=' + c + '＝' + a + ' 把各占一窗'
  };
}
function normTicket(t) {
  return String(t || '').replace(/\r\n/g, '\n').replace(/^【[^】]*】[ \t]*\n?/, '').trim();
}
function readFile(root, rel) {
  if (!rel) return '';
  try { return normTicket(fs.readFileSync(path.join(root, rel), 'utf8')); } catch (e) { return ''; }
}
function readJson(root, rel) {
  try { return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')); } catch (e) { return null; }
}
function ticketFile(i) { return i.dispatch_prompt_file || ''; }
/* 目标稿解析四条腿（DRAFT-PATH-REQUIRED）：一条腿只认派单件那一行，且**取到的必须像路径**——
   10:3x 现读本刀自己的派单件，那句「只认那一行 `稿：`／`目标稿：`」被旧解析读成路径「／」＝
   散文里的一对反引号被当点名，比"没写这行"更坏（拿它 stat 永远不在盘，A4 读到的是假"点名"）。
   一行取不到才依次落三处目录，命中即止；同腿多份取 mtime 最新并把份数显形（不猜、也不静默）。 */
const DRAFT_LINE = /稿：\s*`([^`]+)`/;
const DRAFT_LEGS = [
  { key: '_drafts', dir: 'docs/wip/_drafts', prefix: '' },
  { key: '02-在途', dir: 'docs', prefix: '02-在途-' },
  { key: 'Cursor稿', dir: 'docs', prefix: 'Cursor稿-' }
];
const DRAFT_LEG_TEXT = '_drafts／02-在途／Cursor稿';
function namedDraft(root, i) {
  const m = DRAFT_LINE.exec(readFile(root, ticketFile(i)));
  const rel = m ? String(m[1]).trim() : '';
  if (!rel) return { named: '', shape: false };
  return { named: rel, shape: rel.indexOf('/') >= 0 && /\.md$/i.test(rel) };
}
/* 认「文件名带 -<id>-」或「首行标题（`# ` 那一行）含该 id」两把钥匙；
   正文别处（来源行／队列现读行／跨窗认领）提到这个 id 不算命中——10:3x 现读 `_drafts` 里就有一份
   因「跨窗认领」句里点名别件而假命中，按整段 14 行 indexOf 会把它当自己的稿。 */
function draftIdHit(name, head, id) {
  if (!id) return false;
  if (name.indexOf('-' + id + '-') >= 0 || name.indexOf('-' + id + '.') >= 0) return true;
  const t = /^#[^\n]*/m.exec(head);
  return !!(t && t[0].indexOf(id) >= 0);
}
function legHits(root, leg, id) {
  const dir = path.join(root, leg.dir);
  let list = [];
  try { list = fs.readdirSync(dir); } catch (e) { return []; }
  const out = [];
  list.forEach(function (n) {
    if (leg.prefix && n.indexOf(leg.prefix) !== 0) return;
    if (n.slice(-3) !== '.md') return;
    const rel = leg.dir + '/' + n;
    const abs = path.join(root, rel);
    let st = null;
    let head = '';
    try {
      st = fs.statSync(abs);
      head = fs.readFileSync(abs, 'utf8').split(/\r?\n/).slice(0, 14).join('\n');
    } catch (e2) { return; }
    if (!draftIdHit(n, head, id)) return;
    out.push({ rel: rel, mtimeMs: st.mtimeMs });
  });
  return out;
}
function draftResolve(root, i) {
  const id = String((i && i.id) || '');
  const notes = [];
  const one = namedDraft(root, i);
  if (one.named && !one.shape) notes.push('一行点名不成路径形（现读「' + one.named + '」）⇒ 按未点名处理');
  if (one.named && one.shape) {
    if (fs.existsSync(path.join(root, one.named))) return { rel: one.named, leg: '一行', notes: notes, dead: '', none: false };
    notes.push('点名的路径取不到：' + one.named);
  }
  const dead = one.shape ? one.named : '';
  for (let k = 0; k < DRAFT_LEGS.length; k += 1) {
    const hits = legHits(root, DRAFT_LEGS[k], id);
    if (hits.length === 1) return { rel: hits[0].rel, leg: DRAFT_LEGS[k].key, notes: notes, dead: dead, none: false };
    if (hits.length > 1) {
      hits.sort(function (a, b) { return b.mtimeMs - a.mtimeMs; });
      notes.push(DRAFT_LEGS[k].key + ' 命中 ' + hits.length + ' 份（取 mtime 最新＝' + hits[0].rel + '）');
      return { rel: hits[0].rel, leg: DRAFT_LEGS[k].key, notes: notes, dead: dead, none: false };
    }
  }
  return { rel: '', leg: '', notes: notes, dead: dead, none: true };
}
/* 两形不许混：派单件写了那行却取不到 ≠ 压根没写；作者与主窗拿到的文案不同才分得开 */
function draftMissingNote(root, i) {
  const r = draftResolve(root, i);
  if (r.rel) return '';
  return r.dead ? '点名的路径取不到（' + r.dead + '）且三处都没找到' : '未点名且三处（' + DRAFT_LEG_TEXT + '）都没找到';
}
function readyDraftReadout(root, q) {
  const gaps = [];
  const notes = [];
  let depth = 0;
  (q.items || []).forEach(function (i) {
    if (i.status !== 'ready') return;
    depth += 1;
    const r = draftResolve(root, i);
    r.notes.forEach(function (n) { notes.push(i.id + '：' + n); });
    if (!r.rel) gaps.push(i.id + '：' + draftMissingNote(root, i));
  });
  return { gaps: gaps, notes: notes, depth: depth };
}
function draftPath(root, i) { return draftResolve(root, i).rel; }
function draftDone(root, i) {
  const rel = draftPath(root, i);
  if (!rel) return false;
  return readFile(root, rel).indexOf(DRAFT_DONE_TOKEN) >= 0;
}
function dispatchSlots(q) {
  const n = Number(q && q.dispatch_slots);
  return Number.isInteger(n) && n >= 1 ? n : null;
}
function slotCap(q) {
  const reg = dispatchSlots(q);
  return reg === null ? 1 : reg;
}
function inFlightItems(q) {
  return (q.items || []).filter(function (i) {
    return i.writer === 'dispatched'
      && i.status !== 'ready'
      && i.status !== 'cutting'
      && i.status !== 'done';
  });
}
function inFlightCount(q) { return flightAccount(q).count; }
function skipStatus(i) { return ['done', 'skipped', 'pending-decision', 'ready', 'cutting'].indexOf(i.status) >= 0; }
/* 取件面筛除表（NEXTWRITER-STATE-FILTER）：主窗判「不做／不可派」的活，不得再当"下一件可写"递给派单窗。
   deferred＝按排程挂起（复工清单 §十二：量尺刀挂起"复工直接切、不用重钉"；§十七：外派件整件不投）；
   blocked＝整件不可派。派单原本只点名 blocked＋writer_ext=cursor＋external_state=handoff 的"外派三元组"，
   并注"三项同生同灭"——11-03 现读否证了那句：RAND-EARLY-SKIP-WIRE 是 blocked+cursor 但缺 external_state，
   OTA-MATRIX-GAPS 两个字段都没有，两件都 writer=pending、单在盘、依赖齐 ⇒ 只筛三元组的话取件面照样骗人。
   故按状态整类筛，三元组另列计数（它是 blocked 的子集，计数不重复算进 deferred）。
   skipStatus 一字符不删：ready/cutting/done/skipped/pending-decision 照旧不派（原有各形不许松）。 */
const PICK_EXCLUDED = ['deferred', 'blocked'];
function externalTriple(i) {
  return !!i && i.status === 'blocked' && i.writer_ext === 'cursor' && i.external_state === 'handoff';
}
/* 返回筛除类别（deferred／external／blocked），不在筛除表里返回空串 */
function pickExcluded(i) {
  if (!i) return '';
  if (PICK_EXCLUDED.indexOf(i.status) < 0) return '';
  if (i.status === 'deferred') return 'deferred';
  return externalTriple(i) ? 'external' : 'blocked';
}
function depsDone(q, i, byDone) { return (i.depends || []).every(function (d) { return byDone(d); }); }
function dispatchable(root, q, i, byDone) {
  if (!i || i.writer !== 'pending') return false;
  if (skipStatus(i)) return false;
  if (pickExcluded(i)) return false;
  if (!depsDone(q, i, byDone)) return false;
  if (!ticketFile(i)) return false;
  return fs.existsSync(path.join(root, ticketFile(i)));
}
/* 「被筛掉的候选」计数：除状态外其余条件本件全过（writer=pending＋依赖齐＋单在盘），
   只因为落在筛除表里才不被取——这一格就是派单第 3 条要的读数：计数也是读数，逐条本拍现算，不抄旧数。 */
function pickScreening(root, q, byDone) {
  const out = { deferred: 0, external: 0, blocked: 0, flying: flightAccount(q).count, ids: { deferred: [], external: [], blocked: [] } };
  (q.items || []).forEach(function (i) {
    if (!i || i.writer !== 'pending') return;
    if (skipStatus(i)) return;
    if (!pickExcluded(i)) return;
    if (!depsDone(q, i, byDone)) return;
    if (!ticketFile(i)) return;
    if (!fs.existsSync(path.join(root, ticketFile(i)))) return;
    const why = pickExcluded(i);
    out[why] += 1;
    out.ids[why].push(i.id);
  });
  return out;
}
function screeningLine(sc, flying) {
  return '筛除=deferred ' + sc.deferred + '／外派 ' + sc.external + '／在飞 ' + flying
    + (sc.blocked ? '；另 blocked 未带三元组 ' + sc.blocked + '（' + sc.ids.blocked.join(',') + '）' : '');
}
function waitingForWriter(root, q, byDone) {
  return (q.items || []).filter(function (i) {
    return i.status === 'waiting-writer' && dispatchable(root, q, i, byDone);
  });
}
function sentArchives(root) {
  const dir = path.join(root, 'docs', 'wip', '_int');
  let list = [];
  try { list = fs.readdirSync(dir); } catch (e) { return []; }
  return list.filter(function (n) { return n.indexOf(SENT_PREFIX) === 0 && n.slice(-4) === '.txt'; })
    .map(function (n) {
      const p = path.join(dir, n);
      return { name: n, mtimeMs: fs.statSync(p).mtimeMs, text: normTicket(fs.readFileSync(p, 'utf8')) };
    });
}
function minutesSince(iso, nowMs) {
  const at = Date.parse(iso || '');
  return Number.isFinite(at) ? Math.floor((nowMs - at) / 60000) : null;
}
/* 稿件"末次写字"的静默分钟数（现读 mtime，不推演）；取不到文件＝读不出，返回 null 由调用方分档 */
function draftQuietMin(root, rel, nowMs) {
  if (!rel) return null;
  let st = null;
  try { st = fs.statSync(path.join(root, rel)); } catch (e) { return null; }
  return Math.floor((nowMs - st.mtimeMs) / 60000);
}
function draftBytes(root, rel) {
  if (!rel) return null;
  try { return fs.statSync(path.join(root, rel)).size; } catch (e) { return null; }
}
function label(list) {
  return list.map(function (i) { return i.id + '@' + (i.dispatchedAt || '无戳'); }).join(',');
}
/* 投递自证五型，全在 --check 闸面：
   ①已投未标＝待发件已归档留痕、队列却仍 pending ⇒ 必红（防同一件双投；留痕对上 dispatchedAt 即豁免）
   ②交稿未复位／投递无据＝稿已「写作成稿：齐」却仍 dispatched 超阈值，或压根没有单文件可证稿在哪 ⇒ 必红（防顶死名额）；
      但"齐"这一句先要过静默核（DRAFT_SETTLE_MIN）——稿件仍在写或作者窗仍非空闲 ⇒ 不算这一型，改打 [WARN] 声明早于定稿（§七，催不得）
      ②‑A（返修在飞，11-05 DISPATCH-REWORK-INFLIGHT-FORM）＝投递戳晚于本件 readyAt ⇒ [WARN] 声明早于定稿（返修在飞）：那句「齐」是上一次交回留下的旧稿头，
         本次返修未定稿，照旧形催 ready＝把没交的返修当成交完；这一形不吃心跳，只读条目两个戳＋稿三值
      ②‑B（读不到就不红，同票）＝本拍忙闲来源现读＝无（写窗心跳零枚在盘且 --idle-sessions=／TENONRAIL_IDLE_SESSIONS 两条注入口也空）⇒ [NOTE] 作者窗忙闲取不到＝不催 ready；
         红只留给"读数在、窗确证空闲、投递不晚于定稿、静默≥阈值"四件同立那一形（同向于 tenonrail-managed-guard 的取不到信息不判死）
   ③空飞＝有单有戳但稿未标齐且超 3×阈值 ⇒ 点名只报（写窗可能真在写，红拦不住还会误指）
   ④缺窗号＝writer=dispatched 却无 writer_session ⇒ 必红（17:5x 实证：05:4x 起「按窗计」只落在头注释上，条目里根本没窗号）
   ⑤幽灵在飞＝writer=dispatched 且该窗现读空闲 × 可派面非空 × 超该型阈值 ⇒ 必红并点名，只显形不自动复位（18:1x 裁定） */
function deliveryProof(root, q, nowMs, byDone, opts) {
  const now = nowMs || Date.now();
  const flying = inFlightItems(q);
  const injected = (opts && Array.isArray(opts.idleSessions)) ? opts.idleSessions : [];
  const win = idleWindows(root, q, injected, now);
  const idle = win.idle;
  const waitNow = waitingForWriter(root, q, byDone);
  const archives = sentArchives(root);
  const stalls = [];
  const notes = [];
  const warnings = [];
  /* 型④缺窗号当场红（照「名额未登记」那一型，不写兜底分支）；型⑤幽灵在飞要先知道是哪扇窗才判得出，两型同拍各说各的 */
  const missNote = missingSessionNote(flightAccount(q));
  if (missNote) stalls.push(missNote);
  /* 忙闲来源必须显形（①③同源）：心跳在盘＝不再需要注入；一枚都没有＝机制未起才落旧轨；两轨都没有＝这一判读不出 */
  if (win.src === '无') {
    notes.push('忙闲读不出（写窗心跳零枚在盘，--idle-sessions= 与 TENONRAIL_IDLE_SESSIONS 也空）→ 幽灵在飞这一判当拍不做；正解＝投递带上 --next-writer 那段写窗心跳令，只有机制未起的过渡期才用注入');
  } else if (win.src === '心跳' && win.missing.length) {
    /* 缺件三态各走各的出口（WRITER-BEAT-GRACE）：只有第三态进 stalls，旧件无令降 [WARN]、新件未到期与已交回只显形 */
    const bySession = {};
    (q.items || []).forEach(function (i) {
      if (!i || i.writer !== 'dispatched') return;
      const s = String(i.writer_session || '').trim();
      if (!s) return;
      if (!bySession[s]) bySession[s] = [];
      bySession[s].push(i);
    });
    const bad = [];
    const legacy = [];
    const grace = [];
    win.missing.forEach(function (s) {
      const list = bySession[s] || [];
      if (!list.length) {
        bad.push('NA(队列里读不出该窗的 dispatched 条目，窗 ' + s + '，无从给宽限＝宁红不静默)');
        return;
      }
      list.forEach(function (i) {
        const v = writerBeatMissingVerdict(root, i, now);
        if (v.state === 'violation') bad.push(i.id + '（窗 ' + s + '，' + v.label + '：' + v.why + '）');
        else if (v.state === 'old-order') legacy.push(i.id + '（窗 ' + s + '，' + v.label + '：' + v.why + '）');
        else grace.push(i.id + '（窗 ' + s + '，' + v.label + '：' + v.why + '）');
      });
    });
    if (bad.length) stalls.push('写窗心跳缺件＝真违规（不许当窗闲）：' + bad.join('／') + ' → 已标 dispatched 却读不出 docs/wip/_判活-writer-<会话 id>.json，该窗按投递附言第 1 条补刷，补不上由开刀轮 --mark <id> pending 复位');
    if (legacy.length) warnings.push('写窗心跳缺件＝旧件无令（不判违规）：' + legacy.join('／') + ' → 补刷令只从当拍派单附言起算，旧账不追');
    if (grace.length) notes.push('写窗心跳缺件＝新件未到期／已交回不双计（只报不红）：' + grace.join('／'));
  } else if (win.src === '心跳' && injected.length) {
    notes.push('空闲窗双轨同拍给出：写窗心跳 ' + win.beats + ' 枚在盘 ⇒ 只认心跳源，注入的 ' + injected.length + ' 扇忽略（判据只 writerBeatState 一处）');
  }
  /* 反锁①的牙齿＝跨拍那一手：空拍标记是上一拍落下的那枚戳，本拍待派>0 还挂着它＝那一拍跳过读窗跳错了。
     判定只在 idleNoteProof 一处（心跳脚本不判，只落笔），这一拍由 --check 每拍跑到的那一条报红并点名。 */
  const lastBeat = readJson(root, path.join('docs', 'wip', '_判活-dispatch.json'));
  const np = idleNoteProof(root, q, byDone, (lastBeat && lastBeat.note) || '');
  if (!np.ok) stalls.push('空拍标记与队列不符（读的是上一拍落的那枚 dispatch 心跳）：' + np.why);
  (q.items || []).forEach(function (i) {
    if (i.status !== 'waiting-writer' || i.writer !== 'pending') return;
    const t = readFile(root, ticketFile(i));
    if (!t) return;
    const hit = archives.filter(function (a) { return a.text === t; })[0];
    if (!hit) return;
    const at = Date.parse(i.dispatchedAt || '');
    if (Number.isFinite(at) && at >= hit.mtimeMs) return;
    stalls.push('已投未标：' + i.id + ' 的单已归档在 ' + hit.name + '，队列仍 writer=pending、无对应 dispatchedAt → 下一拍会把同一件再投一次');
  });
  flying.forEach(function (i) {
    const min = minutesSince(i.dispatchedAt, now);
    if (!ticketFile(i)) {
      if (min === null) {
        stalls.push('投递无据：' + i.id + ' writer=dispatched 但既无 dispatch_prompt_file 也无 dispatchedAt → 补单或 --mark ' + i.id + ' ready');
      } else if (min > DISPATCH_STALE_MIN) {
        stalls.push('投递无据：' + i.id + ' 派单后 ' + min + ' 分钟（阈值 ' + DISPATCH_STALE_MIN + '），无 dispatch_prompt_file 可证稿在哪，名额被它顶住 → 须补单或 --mark ' + i.id + ' ready');
      }
      return;
    }
    if (draftDone(root, i)) {
      /* 型②两形分档（§七）：表头那句「齐」不是定稿证据——作者窗先把这句写进表头再继续改正文。
         ①末次写字已静默 ≥ DRAFT_SETTLE_MIN ＝ 真该催 ready（红，走既有出口）
         ②末次写字 < DRAFT_SETTLE_MIN，或作者窗被注入为非空闲（＝activeTurnId 非空）＝ 不许催，改打 [WARN] 声明早于定稿 */
      const rel2 = draftPath(root, i);
      const quiet = draftQuietMin(root, rel2, now);
      const ses2 = String(i.writer_session || '').trim();
      const busyWindow = !!ses2 && idle.length > 0 && idle.indexOf(ses2) < 0;
      /* 形A（返修／续做在飞，DISPATCH-REWORK-INFLIGHT-FORM 票 §二）：投递戳晚于本件 readyAt＝表头那句「齐」是上一次交回留下的，
         本次返修还没定稿（票 §一.1 那一枚假红的形状：ROUND-CAP-3-KNIVES 的 dispatch_prompt_file 现指返修 1 票、稿面六时多没动）。
         这一形不吃心跳，纯读条目上两个戳＋稿三值＝正好补上"四扇窗心跳全冻"时判不动的空档。*/
      const rdy2 = Date.parse(String(i.readyAt || ''));
      const dsp2 = Date.parse(String(i.dispatchedAt || ''));
      const reworkInFlight = Number.isFinite(rdy2) && Number.isFinite(dsp2) && dsp2 > rdy2;
      if ((quiet !== null && quiet < DRAFT_SETTLE_MIN) || busyWindow) {
        const why = [];
        if (quiet !== null && quiet < DRAFT_SETTLE_MIN) why.push('末次写字 ' + quiet + ' 分钟前＜阈值 ' + DRAFT_SETTLE_MIN + ' 分钟');
        if (busyWindow) why.push('作者窗不在空闲名单＝activeTurnId 非空');
        warnings.push('声明早于定稿：' + i.id + ' 表头「' + DRAFT_DONE_TOKEN + '」本拍检出于 ' + new Date(now).toISOString()
          + '、稿件 ' + rel2 + ' 现读 ' + (draftBytes(root, rel2) === null ? '取不到' : draftBytes(root, rel2) + 'B')
          + '（' + why.join('＋') + '）⇒ 不许催 ready，定稿由作者窗自标；红只留给"稿已静默仍未复位"那一形');
      } else if (reworkInFlight) {
        warnings.push('声明早于定稿（返修在飞）：' + i.id + ' 投递戳 ' + new Date(dsp2).toISOString() + ' 晚于 readyAt ' + new Date(rdy2).toISOString()
          + '＝表头那句「' + DRAFT_DONE_TOKEN + '」是上一次交回留下的旧稿头、本次返修未定稿；稿件 ' + rel2 + ' 现读静默 '
          + (quiet === null ? '读不出' : quiet + ' 分钟≥' + DRAFT_SETTLE_MIN)
          + ' ⇒ 不许照这条催 ready（照做＝把没交的返修当成交完），返修定稿仍归作者窗自标；本形不吃心跳，只读两个戳与稿三值');
      } else if (win.src === '无') {
        /* 形B（读不到就不红，票 §二 末格）：忙闲来源现读＝无＝写窗心跳零枚在盘且两条注入口也空，
           这时"在飞还是已交回"没有证据，判红等于拿缺证据当违规——与 tenonrail-managed-guard.cjs 的「取不到信息不判死」同向。
           ★不写成 idle.length===0：那枚名单在"四扇都忙"时也等于 0，照那个条件落就是把票 §五 禁的更宽形引进来。*/
        notes.push('作者窗忙闲取不到（心跳全缺）＝不催 ready：' + i.id + ' 表头「' + DRAFT_DONE_TOKEN + '」在盘、投递后 '
          + (min === null ? '无戳' : min + ' 分钟') + '、稿件静默 ' + (quiet === null ? '读不出' : quiet + ' 分钟')
          + '，但本拍忙闲来源现读＝无 ⇒ 缺证据不当违规，只报不红；心跳缺件=' + win.beats
          + '（＝本拍在盘写窗心跳枚数，0 就是读不到；派单窗把这一格原样带进自己心跳 note 的 心跳缺件= 那一串，落笔归派单侧）');
      } else if (min === null) {
        stalls.push('交稿未复位：' + i.id + ' 稿已在盘却无 dispatchedAt 可起算 → 须同轮 node scripts/tenonrail-queue.cjs --mark ' + i.id + ' ready');
      } else if (min > DISPATCH_STALE_MIN) {
        stalls.push('交稿未复位：' + i.id + ' 稿已「' + DRAFT_DONE_TOKEN + '」已 ' + min + ' 分钟，writer 仍 dispatched（阈值 ' + DISPATCH_STALE_MIN + ' 分钟，稿件静默 ' + (quiet === null ? '读不出' : quiet + ' 分钟≥' + DRAFT_SETTLE_MIN) + '）→ 须同轮 --mark ' + i.id + ' ready');
      }
      return;
    }
    const ses = String(i.writer_session || '').trim();
    const gmin = ghostMinFor(i);
    if (ses && idle.indexOf(ses) >= 0 && min !== null && min >= gmin && waitNow.length) {
      const rel = draftPath(root, i);
      let mt = '稿不在盘（' + draftMissingNote(root, i) + '）';
      try { mt = new Date(fs.statSync(path.join(root, rel)).mtimeMs).toISOString(); } catch (eM) { }
      stalls.push('幽灵在飞：' + i.id + ' dispatchedAt=' + (i.dispatchedAt || '无戳') + ' 窗=' + ses + ' 现读空闲、目标稿 ' + (rel || '未点名') + ' mtime=' + mt
        + ' 已 ' + min + ' 分钟（该型阈值 ' + gmin + '）、可派面 ' + waitNow.length + ' 条(' + label(waitNow) + ') → 名额被虚占；复位是判断不是算术，归开刀轮：node scripts/tenonrail-queue.cjs --mark ' + i.id + ' pending');
    }
    if (min !== null && min > EMPTY_FLIGHT_MIN * DISPATCH_STALE_MIN) {
      notes.push('空飞点名：' + i.id + ' 派单后 ' + min + ' 分钟，稿未落盘未标齐 → 只报不红，交派单窗判要不要复投');
    }
  });
  return { stalls: stalls, notes: notes, warnings: warnings, flying: flying };
}
/* 可投递三查：① 名额未满 ② 下一批 writer=pending ③ 派单单在盘。三条同真才报可投递——
   「文件在盘」从投递证明降级为三查之一，治 10e 那种「单在盘、批间报绿、nextWriter 恒 null」。 */
function deliverable(root, q, next, byDone) {
  const reg = dispatchSlots(q);
  const slots = slotCap(q);
  const flying = flightOccupancy(root, q).count;
  const missNote = missingSessionNote(flightAccount(q));
  /* 三查按原顺序报第一条缺项，缺窗号作为尾巴同行显形——不抢顺序（批间那三查是 DISPATCH-PROOF 落的），也不让它静默 */
  function out(ok, why) { return { ok: ok, why: why + (missNote ? '｜' + missNote : '') }; }
  if (reg === null) return out(false, '队列未登记 dispatch_slots（在飞 ' + flying + ' 件）→ node scripts/tenonrail-queue.cjs --slots <写窗数>');
  if (slots - flying <= 0) return out(false, '名额占满 ' + flying + '/' + slots + '（写窗都在飞；按窗去重）');
  if (!next) return out(false, '下一批条目读不到');
  if (next.writer !== 'pending') return out(false, '下一批 writer=' + (next.writer || '空') + '（非 pending：已投或未复位）');
  if (!ticketFile(next) || !fs.existsSync(path.join(root, ticketFile(next)))) return out(false, '下一批派单单不在盘（dispatch_prompt_file 缺失或文件不存在）');
  if (!dispatchable(root, q, next, byDone)) return out(false, '下一批按 nextWriter 同条件取不到（依赖未 done 或状态已跳过）');
  return out(true, '名额 ' + flying + '/' + slots + ' 有空位，writer=pending，单在盘');
}

// 续接每次都回到原派发取订单。目录与实际执行函数只由本机登记适配器提供。
async function boundOrder(adapter,through) {
  const {isDeepStrictEqual:same}=require('node:util');
  const initial=await adapter.current();
  if(!initial || !same(initial,adapter.order))throw Error('原派发已取消、失效或不匹配');
  const original=structuredClone(initial);
  return {
    dir:adapter.dir,order:original,steps:adapter.steps,through,
    active:async()=>same(await adapter.current(),original)
  };
}

module.exports = {
  boundOrder,
  SENT_PREFIX: SENT_PREFIX,
  DRAFT_DONE_TOKEN: DRAFT_DONE_TOKEN,
  DISPATCH_STALE_MIN: DISPATCH_STALE_MIN,
  DRAFT_SETTLE_MIN: DRAFT_SETTLE_MIN,
  draftQuietMin: draftQuietMin,
  draftBytes: draftBytes,
  GHOST_STALE_MIN: GHOST_STALE_MIN,
  GHOST_HEAVY_MIN: GHOST_HEAVY_MIN,
  EMPTY_FLIGHT_MIN: EMPTY_FLIGHT_MIN,
  WRITER_BEAT_MIN: WRITER_BEAT_MIN,
  WRITER_BEAT_STALE_MIN: WRITER_BEAT_STALE_MIN,
  WRITER_BEAT_PREFIX: WRITER_BEAT_PREFIX,
  WRITER_IDLE_TOKEN: WRITER_IDLE_TOKEN,
  IDLE_BEAT_TOKEN: IDLE_BEAT_TOKEN,
  WRITER_BEAT_MARK: WRITER_BEAT_MARK,
  writerBeatRel: writerBeatRel,
  writerBeatSessions: writerBeatSessions,
  readWriterBeat: readWriterBeat,
  writerBeatState: writerBeatState,
  writerBeatMissingVerdict: writerBeatMissingVerdict,
  WRITER_BEAT_GRACE_MIN: WRITER_BEAT_GRACE_MIN,
  WRITER_BEAT_ORDER_AT: WRITER_BEAT_ORDER_AT,
  WRITER_BEAT_ORDER_TEXT: WRITER_BEAT_ORDER_TEXT,
  idleWindows: idleWindows,
  beatVerdict: beatVerdict,
  idleNoteProof: idleNoteProof,
  writerBeatFooter: writerBeatFooter,
  deliveryEvidence: deliveryEvidence,
  heartbeatRelease: heartbeatRelease,
  flightOccupancy: flightOccupancy,
  freeSeats: freeSeats,
  itemReleased: itemReleased,
  windowBusyItems: windowBusyItems,
  fillPlan: fillPlan,
  normTicket: normTicket,
  dispatchSlots: dispatchSlots,
  ghostMinFor: ghostMinFor,
  flightAccount: flightAccount,
  missingSessionNote: missingSessionNote,
  slotCap: slotCap,
  inFlightItems: inFlightItems,
  inFlightCount: inFlightCount,
  dispatchable: dispatchable,
  PICK_EXCLUDED: PICK_EXCLUDED,
  externalTriple: externalTriple,
  pickExcluded: pickExcluded,
  pickScreening: pickScreening,
  screeningLine: screeningLine,
  waitingForWriter: waitingForWriter,
  sentArchives: sentArchives,
  draftDone: draftDone,
  draftPath: draftPath,
  draftResolve: draftResolve,
  draftMissingNote: draftMissingNote,
  readyDraftReadout: readyDraftReadout,
  DRAFT_LEGS: DRAFT_LEGS,
  minutesSince: minutesSince,
  label: label,
  deliveryProof: deliveryProof,
  deliverable: deliverable
};
