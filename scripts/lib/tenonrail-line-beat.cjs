'use strict';
/**
 * 鲁班锁 · 流水线节拍器判据（beat，2026-11-16v）
 *
 * 规格：`docs/鲁班锁-写稿机技术手册-2026-11-16.md` §9.5（五拍）、
 *       `docs/参考/03-参考-鲁班锁-三机串联风险与编排更优解-2026-11-16.md` §2-P3。
 *
 * 本件只回答一个问题：**这一格现在该走哪一拍、该叫哪台机器、叫完停在哪。**
 * 它不 spawn、不读盘、不写盘——判据可被套件喂假读数反证，不必真跑一遍流水。
 *
 * 五拍（一拍一停，谁都不许自己推进第二拍）：
 *   ① 备稿：缺稿 ⇒ seed 起骨架；有稿未齐 ⇒ 写稿机器 --once 补槽
 *   ② 验稿：六项绿 ⇒ 停，等人写开工（状态槽不满足，退 4）
 *   ③ 落刀：文首已开刀且还有待写步 ⇒ 落刀机器 --once
 *   ④ 收口：步已在盘上 ⇒ 点名提交（机器只给命令，不代提交）
 *   ⑤ 验收：套件绿（取证件：六项绿）⇒ 标 pointer=left
 *
 * ★ pointer 写者按圈定主控：装配模式下是编排层（它 spawn 落刀带 `--no-leave`）；
 *   独立落刀时是落刀机器自己（它自己标 left 并补记事件账）。两模式互斥、永不并发，
 *   所以「写者唯一」成立——但别读成「只有编排层能写」。2026-11-16y 整机检测前这里是双写且不记账。
 *
 * 三条不许：
 *   · 停点格（device/hold/stamp/out）永不被选，也不给它们派拍；
 *   · 缺稿不许「跳过备稿直接判坏稿」——那会把「还没写」误报成「写坏了」；
 *   · ②拍不许自动替人写开工。它是三处人工交接点之一（§9.3.2 写权表）。
 *
 * ★ 目标态出口（2026-11-17）：并行窗可能抢先把某把刀的病修掉（B-02  perf-budget
 *   被 a576ef9e6 抬账修红）。刀还没开、探针已绿 ⇒ 落这把刀就是挖平了的坑。
 *   此时走 target-reached：不落刀、不补稿，直接进验收标 left。探针三态
 *   green/red/NA 由编排层实测后喂进来（facts.targetReached 只有 green 才为 true），
 *   NA 绝不当绿。判据放在备稿之前——否则要先把 167 行骨架补完才发现不用落。
 *   只对「有稿 + kind=knife + 未开刀 + 绑了套件」生效：取证件没有「落刀」可言，
 *   停点格连选都不会被选；已开刀的刀走原五拍，不许被这条出口抄近路漏掉待写步。
 */

const cut = require('./tenonrail-knife-line.cjs');
const picker = require('./tenonrail-line-pick.cjs');

const BEATS = ['备稿', '验稿', '落刀', '收口', '验收'];

/**
 * @param cell 格位表里的一格（可空）
 * @param facts {
 *   draftExists, phase:'pre'|'opened', cutText, suiteOk:true|false|null, treeDirty,
 *   targetReached:true|false|null（目标态探针：只有套件实测 green 才为 true）
 * }
 * @returns { beat, action, exitCode, why, terminal }
 */
function decideBeat(cell, facts) {
  facts = facts || {};
  if (!cell) {
    return { beat: null, action: 'done', exitCode: 0, terminal: true, why: '队列里没有可处理的格（停点格不算）' };
  }
  if (picker.SELECTABLE.indexOf(cell.kind) < 0) {
    return {
      beat: null, action: 'stop-cell', exitCode: 0, terminal: true,
      why: '停点格「' + cell.id + '(' + cell.kind + ')」永不被自动选，挡总表写成完成，不挡后面的刀',
    };
  }
  if (!facts.draftExists) {
    return { beat: '备稿', action: 'seed', exitCode: 0, terminal: false, why: '缺稿：先起骨架（--seed），起完停，不接着填' };
  }
  if (facts.docKind === '总规划' || facts.docKind === '总图纸') {
    return {
      beat: null, action: 'not-cut-draft', exitCode: 2, terminal: true,
      why: '总规划／总图纸不是落刀子稿。子稿另起，落刀机只吃子稿或快稿',
    };
  }
  /* 目标态出口：刀还没开、探针已绿 ⇒ 病被并行窗修掉了，不落空刀、不补语义槽。
     必须放在 phase 检查之前——放在后面就得先把 167 行骨架填完才走到这里。
     NA／red 一律不进这条（facts.targetReached 只有实测 green 才是 true）。 */
  if (cell.kind === 'knife' && facts.phase === 'pre' && facts.targetReached === true) {
    return {
      beat: '验收', action: 'target-reached', exitCode: 0, terminal: false,
      why: '目标态探针绿且本刀未开刀：病已被并行窗修掉，不落空刀、不补稿，直接标 pointer=left 结案',
    };
  }
  /* 树脏是“流程在等人提交”，不是“机器试过三次不行”。这一条必须排在备稿拍之前：
     原先只在 opened 之后判，未开刀稿遇到别的窗留下的未提交产品件会被送进
     `--once` → 自检红 → `draft-red`，三圈就熔断，罚错了人。 */
  if (facts.treeDirty) {
    return { beat: '落刀', action: 'dirty-tree', exitCode: 1, terminal: true, why: '树不干净：别的文件有未提交改动，不收口、不写产品' };
  }
  if (facts.phase !== 'opened') {
    /* 取证件没有「刀」，措辞不能跟着产品刀说「未开刀」——人读到会去找一份不存在的刀心。
       状态行对取证件只是闸的开关，含义＝「取证结论已交齐、可进终局校验」。 */
    if (cell.kind === 'evidence') {
      return {
        beat: '备稿', action: 'draft-once', exitCode: 0, terminal: false,
        why: '取证件未结案：写稿机器 --once 补槽判章；取证结论交齐后文首标「已开刀」（闸只认这一个字面，含义＝可进终局校验），补完停',
      };
    }
    return { beat: '备稿', action: 'draft-once', exitCode: 0, terminal: false, why: '有稿未开刀：写稿机器 --once 补槽判章，补完停' };
  }
  /* 开刀之后：取证件没有产品步，直接进验收。
     ★ 2026-11-16y：这支原先不看内容就返回 leave，于是 `--next` 预告「验收·leave」，
       真跑却被编排层的六项检查拦成 not-six-green——预告与执行差一拍，人按预告以为可以走了。
       取证件「完」的凭据不是开刀，是六项绿（四节有料＋自检＋申报），所以这里必须看 sixGreen。 */
  if (cell.kind === 'evidence') {
    if (facts.sixGreen === true) {
      return { beat: '验收', action: 'leave', exitCode: 0, terminal: false, why: '取证件六项绿：验完了，标 pointer=left，不落刀' };
    }
    if (facts.sixGreen === false) {
      return { beat: '验收', action: 'need-six', exitCode: 1, terminal: true, why: '取证件六项未绿：不落刀不等于不验，补料或补申报后再来' };
    }
    return { beat: '验收', action: 'need-six', exitCode: 0, terminal: false, why: '取证件六项还没测：先跑 --check 拿读数，绿了才 leave' };
  }
  const cls = cut.classifyCut(facts.cutText || '');
  if (cls.bad) {
    return { beat: '落刀', action: 'bad-draft', exitCode: 1, terminal: true, why: '坏稿：拆步/双门有红，写稿机器补槽后再来，本机不写产品' };
  }
  if (cls.pending) {
    return { beat: '落刀', action: 'apply', exitCode: 0, terminal: false, why: '还有待写步且文首已开刀：落刀机器 --apply 这一份，落完停' };
  }
  if (facts.suiteOk === false) {
    return { beat: '验收', action: 'suite-red', exitCode: 1, terminal: true, why: '套件红：现象未消，另写一刀，不改这份稿' };
  }
  if (facts.suiteOk !== true) {
    return { beat: '验收', action: 'need-suite', exitCode: 0, terminal: false, why: '步已在盘上：点名套件还没跑，跑完才算这一格完' };
  }
  return { beat: '验收', action: 'leave', exitCode: 0, terminal: false, why: '步已在盘上且套件绿：标 pointer=left，这一格完（不是总表完）' };
}

/* 等人／等外部的那几拍不进熔断（2026-11-16z 整链论证）。
   `stop-cell` 是「人把格钉到了停点格」，机器一次都没试过落刀。
   `await-open` 是「槽已齐、机器这段干完了，等人在文首写开工」——机器没有失败，是这一拍本来就该停。
   `dirty-tree` 是「产品文件有未提交改动，等提交」——同上，是流程在等人，不是机器试了三次不行。
   这三/四族若照计，人只要按正常节奏停三圈（或把人写开工那件事拖过三圈），同一 HEAD 就判「连红三拍、停轮」，
   而真正该动的是人的手/提交，不是机器。判据只拦「机器真试过并失败」那一族：
   draft-red／not-six-green／knife-red／suite-red／bad-draft／no-suite 照旧计。 */
const FUSE_SKIP_ACTIONS = ['stop-cell', 'await-open', 'dirty-tree', 'not-cut-draft'];

/* 一行事件属于哪一族——熔断与账本汇总共用这一处，不许各写一份口径。
   返回 'skip'（等人／钉错，机器没失败）／'settled'（链结清，清零）／'green'（真绿）／'fail'（真红）。
   ★ exitCode 是 'NA(无退码)' 字符串时按 fail 走，与 fuseOf 原口径一致：取不到退码不冒充绿。 */
function failKind(e) {
  /* 2026-11-25b（全机审查 T1）：生产侧 :484 写 action=verdict.action（draft-once）、
     verdict=verdictWord（await-open）。原来只按 action 匹配 SKIP 表 ⇒ await-open
     永不豁免，等人三轮即熔断。两个字段都查，且 verdict 优先（它才是该拍结论）。 */
  if (FUSE_SKIP_ACTIONS.indexOf(e.verdict) >= 0) return 'skip';
  if (FUSE_SKIP_ACTIONS.indexOf(e.action) >= 0) return 'skip';
  if (e.chainSettled) return 'settled';
  if (e.exitCode === 0) return 'green';
  return 'fail';
}

/**
 * 熔断：同一 HEAD 连续失败次数。只读事件账，不写任何共享件。
 * `chainSettled` 为真的那一拍才把计数清零——局部绿不清零（11-11 空转事故的根治点）。
 */
function fuseOf(events, head, limit) {
  const lim = limit || 3;
  let fail = 0;
  (events || []).forEach(function (e) {
    if (!e || e.head !== head) return;
    const kind = failKind(e);
    if (kind === 'skip') return;
    if (kind === 'settled') { fail = 0; return; }
    if (kind === 'green') return;
    fail += 1;
  });
  return { fail: fail, blown: fail >= lim, limit: lim, skipActions: FUSE_SKIP_ACTIONS.slice() };
}

/**
 * B2 事件账只读汇总（`--ledger`，2026-11-16）：回答「账里到底发生了什么」，不改判据、不写盘。
 * 红/绿/跳过/结清四族直接复用 failKind——与 fuseOf 同一口径，汇总读数不会和熔断打架。
 * 耗时只认能解析的 ISO 时刻；`NA(…)` 与坏串跳过（不许把 NA 当 0 分钟），跳过数单列。
 */
function ledgerOf(events) {
  const rows = (events || []).filter(function (e) { return !!e; });
  const byAction = {};
  const byCell = {};
  const byHead = {};
  const streaks = {};
  const kinds = { fail: 0, green: 0, skip: 0, settled: 0 };
  let badAt = 0;
  rows.forEach(function (e) {
    const action = e.action || 'NA(无动作)';
    const cell = e.cell || 'NA(无格)';
    const head = e.head || 'NA(HEAD 取不到)';
    byAction[action] = (byAction[action] || 0) + 1;
    const c = byCell[cell] || (byCell[cell] = { rows: 0, fail: 0, green: 0, firstAt: null, lastAt: null, validAt: 0 });
    c.rows += 1;
    const h = byHead[head] || (byHead[head] = { rows: 0, fail: 0, green: 0, settled: 0 });
    h.rows += 1;
    const ms = typeof e.at === 'string' && !/^NA\(/.test(e.at) ? Date.parse(e.at) : NaN;
    if (Number.isNaN(ms)) badAt += 1;
    else {
      c.validAt += 1;
      if (c.firstAt === null || ms < Date.parse(c.firstAt)) c.firstAt = e.at;
      if (c.lastAt === null || ms > Date.parse(c.lastAt)) c.lastAt = e.at;
    }
    const kind = failKind(e);
    kinds[kind] += 1;
    if (kind === 'fail') {
      c.fail += 1; h.fail += 1;
      streaks[head] = (streaks[head] || 0) + 1;
    } else if (kind === 'green') {
      /* 局部绿不清零：只有 chainSettled 那一拍才清。原先这里写 streaks[head]=0，
         与 fuseOf「只认结清」不同口径——fail,green,fail 会读成 1，熔断实际是 2。 */
      c.green += 1; h.green += 1;
    } else if (kind === 'settled') {
      h.settled += 1; streaks[head] = 0;
    }
  });
  const cells = Object.keys(byCell).map(function (id) {
    const c = byCell[id];
    /* 两个有效时刻才算得出耗时；一个有效＋一个 NA 报 0 分钟＝把「不知道」冒充「没花时间」。 */
    const spanMin = c.validAt >= 2 ? Math.round((Date.parse(c.lastAt) - Date.parse(c.firstAt)) / 60000) : null;
    return { cell: id, rows: c.rows, fail: c.fail, green: c.green,
      firstAt: c.firstAt || 'NA(无有效时刻)', lastAt: c.lastAt || 'NA(无有效时刻)',
      spanMin: spanMin === null ? 'NA(时刻不足两个)' : spanMin };
  }).sort(function (a, b) { return b.fail - a.fail || b.rows - a.rows; });
  const heads = Object.keys(byHead).map(function (id) {
    return { head: id, rows: byHead[id].rows, fail: byHead[id].fail, green: byHead[id].green,
      settled: byHead[id].settled, currentStreak: streaks[id] || 0 };
  }).sort(function (a, b) { return b.currentStreak - a.currentStreak || b.fail - a.fail; });
  return { count: rows.length, kinds: kinds, byAction: byAction, cells: cells, heads: heads,
    badAt: badAt, readOnly: true, sharedWith: 'fuseOf/failKind' };
}

/** 事件账一行（append-only，唯一写者＝编排层）。取不到的字段写 NA(原因)，不写占位值。 */
function eventRow(inp) {
  inp = inp || {};
  const na = function (v, why) { return (v == null || v === '') ? 'NA(' + why + ')' : v; };
  return {
    at: na(inp.at, '未给时刻'),
    cell: na(inp.cell, '无格'),
    beat: na(inp.beat, '未进拍'),
    machine: na(inp.machine, '未定机器'),
    action: na(inp.action, '无动作'),
    verdict: na(inp.verdict, '无判词'),
    exitCode: typeof inp.exitCode === 'number' ? inp.exitCode : 'NA(无退码)',
    head: na(inp.head, 'HEAD 取不到'),
    treeClean: inp.treeClean === true ? true : (inp.treeClean === false ? false : 'NA(树状态取不到)'),
    slotsVersion: na(inp.slotsVersion, '槽表版本取不到'),
    chainSettled: inp.chainSettled === true,
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const knife = { id: 'K', kind: 'knife', draft: 'docs/a.md', suite: 's' };
  const ev = { id: 'E', kind: 'evidence', draft: 'docs/e.md' };

  pass('队列空＝done，不报绿也不报红', decideBeat(null, {}).action === 'done');
  pass('停点格不派拍', decideBeat({ id: 'D', kind: 'device' }, {}).action === 'stop-cell');
  pass('缺稿走 seed 而不是判坏稿', decideBeat(knife, { draftExists: false }).action === 'seed');
  pass('总图纸不是落刀子稿', decideBeat(knife, { draftExists: true, phase: 'opened', docKind: '总图纸', cutText: '[可执行] x' }).action === 'not-cut-draft');
  pass('总规划不是落刀子稿', decideBeat(knife, { draftExists: true, phase: 'opened', docKind: '总规划' }).action === 'not-cut-draft');
  pass('子稿仍走落刀', decideBeat(knife, { draftExists: true, phase: 'opened', docKind: '子稿', cutText: '[可执行] x y.js' }).action === 'apply');
  pass('有稿未开刀走写稿机器', decideBeat(knife, { draftExists: true, phase: 'pre' }).action === 'draft-once');
  /* 2026-11-17 目标态出口反证：只认实测 green，且只给未开刀的产品刀。
     少锁任何一条，出口就会变成「AI 说一句已达成就跳过」的假绿后门。 */
  pass('目标态绿＋未开刀＝直接结案不落空刀', decideBeat(knife, {
    draftExists: true, phase: 'pre', targetReached: true,
  }).action === 'target-reached');
  pass('目标态红仍走备稿不跳', decideBeat(knife, {
    draftExists: true, phase: 'pre', targetReached: false,
  }).action === 'draft-once');
  pass('目标态 NA（null）绝不冒充绿', decideBeat(knife, {
    draftExists: true, phase: 'pre', targetReached: null,
  }).action === 'draft-once');
  pass('已开刀的刀不许被出口抄近路', decideBeat(knife, {
    draftExists: true, phase: 'opened', targetReached: true, cutText: '[可执行] x y.js',
  }).action === 'apply');
  pass('取证件不受目标态出口影响', decideBeat(ev, {
    draftExists: true, phase: 'pre', targetReached: true,
  }).action === 'draft-once');
  pass('停点格不受目标态出口影响', decideBeat({ id: 'D', kind: 'hold' }, {
    draftExists: true, phase: 'pre', targetReached: true,
  }).action === 'stop-cell');
  pass('开刀且有待写步才落刀', decideBeat(knife, { draftExists: true, phase: 'opened', cutText: '[可执行] x y.js' }).action === 'apply');
  pass('开刀但拆步红＝坏稿，不写产品', decideBeat(knife, { draftExists: true, phase: 'opened', cutText: '[做不到] x y.js' }).action === 'bad-draft');
  pass('树不干净单列，不当坏稿', decideBeat(knife, { draftExists: true, phase: 'opened', cutText: '', treeDirty: true }).action === 'dirty-tree');
  pass('未开刀稿树脏也单列，不送进备稿拍当 draft-red',
    decideBeat(knife, { draftExists: true, phase: 'pre', treeDirty: true }).action === 'dirty-tree');
  pass('取证件树脏也单列', decideBeat(ev, { draftExists: true, phase: 'pre', treeDirty: true }).action === 'dirty-tree');
  pass('步已在盘上先跑套件', decideBeat(knife, { draftExists: true, phase: 'opened', cutText: '', suiteOk: null }).action === 'need-suite');
  pass('步已完成闸门红不当坏稿', decideBeat(knife, {
    draftExists: true, phase: 'opened',
    cutText: '[已完成] insert-before x\n[用法] 图纸上的步已经在盘上\n[FAIL] R1 实现点\n[FAIL] C3 回读锚',
    suiteOk: null
  }).action === 'need-suite');
  pass('套件红就停', decideBeat(knife, { draftExists: true, phase: 'opened', cutText: '', suiteOk: false }).action === 'suite-red');
  pass('套件绿才标 left', decideBeat(knife, { draftExists: true, phase: 'opened', cutText: '', suiteOk: true }).action === 'leave');
  /* 2026-11-16y：取证件「完」的凭据是六项绿，不是开刀行。原先这条断言喂的是「有稿且已开刀」
     就要 leave——那正是假绿的入口（编排层照它直接标 left）。改成三档分开断。 */
  pass('取证件六项绿才验收', decideBeat(ev, { draftExists: true, phase: 'opened', cutText: '', sixGreen: true }).action === 'leave');
  pass('取证件六项未绿＝need-six（假绿反锁）', decideBeat(ev, { draftExists: true, phase: 'opened', sixGreen: false }).action === 'need-six');
  pass('取证件六项没测不当绿', decideBeat(ev, { draftExists: true, phase: 'opened', sixGreen: null }).action === 'need-six');
  pass('五拍名字齐', BEATS.length === 5 && BEATS[0] === '备稿' && BEATS[4] === '验收');

  const rows = [
    { head: 'h1', exitCode: 1 },
    { head: 'h1', exitCode: 1 },
  ];
  pass('同 HEAD 两红未熔断', fuseOf(rows, 'h1', 3).fail === 2 && !fuseOf(rows, 'h1', 3).blown);
  pass('同 HEAD 三红熔断', fuseOf(rows.concat([{ head: 'h1', exitCode: 1 }]), 'h1', 3).blown);
  pass('链settled才清零', fuseOf(rows.concat([{ head: 'h1', chainSettled: true }]), 'h1', 3).fail === 0);
  pass('换 HEAD 不继承旧红', fuseOf(rows, 'h2', 3).fail === 0);
  /* 2026-11-16z：钉错格是人的用法错，机器一次都没试过落刀。三次钉错就熔断＝拿停轮罚人手滑。 */
  const slips = [
    { head: 'h1', exitCode: 1, action: 'stop-cell' },
    { head: 'h1', exitCode: 1, action: 'stop-cell' },
    { head: 'h1', exitCode: 1, action: 'stop-cell' },
  ];
  pass('用法错（钉到停点格）不进熔断', fuseOf(slips, 'h1', 3).fail === 0 && !fuseOf(slips, 'h1', 3).blown);
  pass('用法错不许把真红一起洗掉',
    fuseOf(slips.concat(rows), 'h1', 3).fail === 2 && fuseOf(slips.concat(rows, rows.slice(0, 1)), 'h1', 3).blown);
  /* 2026-11-16z：等人／等提交的拍同样是「机器没失败」。三圈正常节奏（停一次、等人写开工、等人提交）
     就把同一 HEAD 判连红三拍，人会被逼着去「修根因」，而根因是还没开始干。 */
  const waits = ['await-open', 'dirty-tree', 'not-cut-draft'].map(function (a) {
    return [
      { head: 'h1', exitCode: 4, action: a },
      { head: 'h1', exitCode: 1, action: a },
      { head: 'h1', exitCode: 1, action: a },
    ];
  });
  pass('等人写开工／等提交／总图纸误钉不进熔断（三圈不判连红）',
    waits.every(function (w) { return fuseOf(w, 'h1', 3).fail === 0 && !fuseOf(w, 'h1', 3).blown; }));
  pass('等人的拍不许把同 HEAD 的真红一起洗掉',
    fuseOf(waits[0].concat([{ head: 'h1', exitCode: 1, action: 'draft-red' }]), 'h1', 3).fail === 1
    && fuseOf(waits[1].concat([{ head: 'h1', exitCode: 1, action: 'suite-red' }]), 'h1', 3).fail === 1);
  pass('跳过的只有这四族（真红族一个都不许漏进白名单）',
    FUSE_SKIP_ACTIONS.length === 4 && FUSE_SKIP_ACTIONS.indexOf('not-cut-draft') >= 0
    && ['draft-red', 'not-six-green', 'suite-red', 'knife-red', 'bad-draft', 'no-suite']
      .every(function (a) { return FUSE_SKIP_ACTIONS.indexOf(a) < 0; }));
  pass('取证件未结案的措辞不叫「未开刀」',
    /取证件未结案/.test(decideBeat(ev, { draftExists: true, phase: 'pre' }).why)
    && !/^有稿未开刀/.test(decideBeat(ev, { draftExists: true, phase: 'pre' }).why));

  const r = eventRow({ cell: 'K', beat: '备稿', machine: 'draft', verdict: 'green', exitCode: 0, head: 'abc', treeClean: true });
  pass('事件账缺字段写 NA 不写占位', r.at === 'NA(未给时刻)' && r.slotsVersion === 'NA(槽表版本取不到)');
  pass('事件账 chainSettled 缺省 false', r.chainSettled === false && eventRow({}).chainSettled === false);

  /* B2：账本汇总只读、与熔断同口径。 */
  pass('ledger 空账零读数', ledgerOf([]).count === 0 && ledgerOf([]).kinds.fail === 0);
  pass('ledger 与 fuseOf 同口径（同一份账同一条连红）',
    ledgerOf(rows).heads.filter(function (h) { return h.head === 'h1'; })[0].currentStreak === fuseOf(rows, 'h1', 3).fail);
  const localGreen = [
    { head: 'h1', exitCode: 1, action: 'draft-red' },
    { head: 'h1', exitCode: 0, action: 'applied' },
    { head: 'h1', exitCode: 1, action: 'draft-red' },
  ];
  pass('ledger 局部绿不清零（applied 不是 chainSettled）',
    ledgerOf(localGreen).heads.filter(function (h) { return h.head === 'h1'; })[0].currentStreak === 2
    && fuseOf(localGreen, 'h1', 3).fail === 2);
  const mixed = rows.concat([
    { head: 'h1', exitCode: 1, action: 'await-open', at: 'NA(未给时刻)' },
    { head: 'h1', exitCode: 0, action: 'leave', chainSettled: true, at: '2026-11-16T08:00:00.000Z' },
  ]);
  const led = ledgerOf(mixed);
  pass('ledger 等人族不计红、结清族清零', led.kinds.skip === 1 && led.kinds.settled === 1
    && led.heads.filter(function (h) { return h.head === 'h1'; })[0].currentStreak === 0);
  const naTimed = ledgerOf([
    { cell: 'K', head: 'h', exitCode: 1, at: 'NA(未给时刻)' },
    { cell: 'K', head: 'h', exitCode: 0, at: '2026-11-16T08:00:00.000Z' },
  ]);
  pass('ledger NA 时刻不冒充 0 分钟', naTimed.badAt === 1
    && naTimed.cells[0].firstAt === '2026-11-16T08:00:00.000Z'
    && naTimed.cells[0].spanMin === 'NA(时刻不足两个)');
  const timed = ledgerOf([
    { cell: 'T', head: 'h', exitCode: 0, at: '2026-11-16T08:00:00.000Z' },
    { cell: 'T', head: 'h', exitCode: 1, at: '2026-11-16T08:05:00.000Z' },
  ]);
  pass('ledger 每格耗时可算', timed.badAt === 0 && timed.cells[0].spanMin === 5 && timed.cells[0].fail === 1);
  pass('ledger 只读标记', timed.readOnly === true);
  return { ok: ok, lines: lines };
}

module.exports = { BEATS: BEATS, decideBeat: decideBeat, fuseOf: fuseOf, ledgerOf: ledgerOf, eventRow: eventRow, selfCheck: selfCheck };
