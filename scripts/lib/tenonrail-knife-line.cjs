'use strict';

/**
 * 播放核流水。一次只裁决一格。不造稿，不改稿，不在红的时候写产品。
 * 指针离开不是总表完成。
 */

const fs = require('fs');
const path = require('path');
/* 选格实现只有一份（2026-11-16v）：本机传 KNIFE_KINDS。原先自己写一遍 pick、
   写稿机器再写一遍 pickDraftCell，两份实现会各自漂——今天三个 evidence 格全 left 才没显形。 */
const picker = require('./tenonrail-line-pick.cjs');

const ROOT = path.join(__dirname, '..', '..');
const QUEUE_REL = 'scripts/knife-params/playback-line.json';

/* 2026-11-16v：格位表可被 --line=<路径> 覆盖。原先读死 playback-line.json，
   落刀流水只能跑播放核一条线，换一条产品线要改代码。覆盖只改「读哪张表」。 */
let QUEUE_AT = '';
function setQueue(rel) { QUEUE_AT = String(rel || '').replace(/\\/g, '/'); return QUEUE_AT; }
function queueRel() { return QUEUE_AT || QUEUE_REL; }

function queueAbs(root, rel) {
  const raw = String(rel || queueRel()).replace(/\\/g, '/');
  if (path.isAbsolute(raw)) return raw;
  return path.join(root || ROOT, raw.split('/').join(path.sep));
}

function loadQueue(root, rel) {
  return JSON.parse(fs.readFileSync(queueAbs(root, rel), 'utf8'));
}

function pick(cells) {
  return picker.pick(cells, picker.KNIFE_KINDS);
}

function touchesFrozen(cell, files) {
  const list = files || [];
  let i;
  for (i = 0; i < list.length; i++) {
    const rel = String(list[i] || '').replace(/\\/g, '/');
    if (rel === 'regression/local/cut-lyric-land.cjs') return true;
    /* 播放核升壳只许 P2-05 碰安卓。日常开屏格（D-SPLASH）不是那条线，冻住会把 Android10 主题刀拦在门外。 */
    if (cell && /^P[0-9]/.test(String(cell.id || '')) && cell.id !== 'P2-05' && rel.indexOf('mobile/android/') === 0) return true;
  }
  return false;
}

function classifyCut(text) {
  const lines = String(text || '').split(/\r?\n/);
  const fails = [];
  let pending = false;
  let landed = false;
  let unexec = false;
  let bad = false;
  let usageRed = false;
  let noStepLine = false;
  let i;
  for (i = 0; i < lines.length; i++) {
    const ln = lines[i].trim();
    if (/^\[可执行\]/.test(ln)) pending = true;
    if (/^\[已完成\]/.test(ln) || /图纸上的步已经在盘上/.test(ln)) landed = true;
    if (/没有待写的步/.test(ln)) noStepLine = true;
    if (/^\[做不到\]|^\[认不出\]/.test(ln)) {
      unexec = true;
      bad = true;
    }
    if (ln.indexOf('[用法红]') >= 0) {
      usageRed = true;
      bad = true;
    }
    if (/\[FAIL\]/.test(ln)) fails.push(ln);
  }
  /* 2026-11-19 实证：parseLand 零步（图纸没写施工语言）时，apply 输出的也是
     「没有待写的步」。旧判据据此置 landed ⇒ 一步都没落被读成「步已落」，指针离开、白跑一圈。
     零步只有两种可能：图纸没写施工语言，或步已全落完 —— 用读数行里的「步 N」区分。 */
  const stepCount = (function () {
    const m = String(text || '').match(/\[读数\]\s*步\s*(\d+)/);
    return m ? Number(m[1]) : null;
  })();
  if (noStepLine && (stepCount === null || stepCount > 0)) landed = true;
  /* 稿冻结后不能 --renew。步已全部落盘时，双门／行号对着旧现网红，不是坏稿。
     做不到／认不出／用法红仍是坏稿。还有待写步时，FAIL 仍拦 apply。 */
  const postLand = landed && !pending && !unexec && !usageRed;
  if (fails.length && !postLand) bad = true;
  /* 步落完后，R1／C3 回读锚的行号漂移不再挡离开。
     C1 是产品 diff 对不上清单，不是行号漂移：这行红了仍是坏稿，不能靠「步已落」离开。 */
  if (fails.some(function (ln) { return /C1 /.test(ln); })) bad = true;
  const dirtyTree = !postLand && fails.length > 0 && fails.every(function (ln) {
    return /C3 工作树改动没写入审结|第二道门闸未过/.test(ln);
  });
  return {
    pending: pending, bad: bad, usageRed: usageRed, dirtyTree: dirtyTree,
    landed: landed, unexec: unexec
  };
}

function decide(cell, facts) {
  const base = {
    id: cell ? cell.id : '',
    apply: false,
    rewrite: false,
    writeDraft: false,
    masterDone: false,
    closePointer: false
  };
  if (!cell) return Object.assign(base, { code: 'empty' });
  if (cell.kind !== 'knife') return Object.assign(base, { code: 'not-a-step' });
  if (cell.pointer === 'left') return Object.assign(base, { code: 'already-left' });
  if (!facts || !facts.draftExists) return Object.assign(base, { code: 'missing-draft' });
  if (facts.docKind === '总规划' || facts.docKind === '总图纸') {
    return Object.assign(base, { code: 'not-cut-draft' });
  }
  if (!facts.checked) return Object.assign(base, { code: 'need-check' });
  if (facts.dirtyTree && !facts.usageRed) return Object.assign(base, { code: 'dirty-tree' });
  if (!facts.checkOk || facts.usageRed || facts.bad) return Object.assign(base, { code: 'bad-draft' });
  if (facts.frozen) return Object.assign(base, { code: 'frozen' });
  if (facts.pending) {
    if (!facts.opened) return Object.assign(base, { code: 'not-opened' });
    return Object.assign(base, { code: 'apply-one', apply: true });
  }
  /* 步已经在盘上、文首也已开刀，但开刀 commit 还没钉：C1 还核不到。
     这时离开会把「产品 diff 对上清单」整段跳过。先停，等那笔 SHA 写进稿。 */
  if (facts.opened && facts.landed && !facts.cutSha) {
    return Object.assign(base, { code: 'need-cut-sha' });
  }
  if (facts.suiteOk === false) return Object.assign(base, { code: 'suite-red' });
  if (cell.suite && facts.suiteOk !== true) return Object.assign(base, { code: 'need-suite' });
  /* 2026-11-16y：原来这里叫 `no-step`，编排层对同一件事叫 `no-suite`——同一缺点两个名字，
     账本按名字聚合时会被读成两种病。统一用 `no-suite`（缺的是「点名套件」，不是「没有步」；
     「没有步」是 `not-a-step`，那是 kind 不对，另一件事）。 */
  if (!cell.suite) return Object.assign(base, { code: 'no-suite' });
  return Object.assign(base, { code: 'leave', closePointer: true });
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const queue = [
    { id: 'P1-01b', kind: 'device', draft: 'd.md' },
    { id: 'P2-01', kind: 'knife', draft: 'p2.md', suite: 'p2-01-queue-mirror' },
    { id: 'P5-01', kind: 'knife', draft: 'no.md', suite: 'x' }
  ];
  pass('设备格不会被选成下一刀', pick(queue).id === 'P2-01');
  /* 2026-11-16v：选格实现只有一份。这里断「本机 pick」与「共用件传 KNIFE_KINDS」逐字同解——
     两处若是各写一遍，将来一边改了 kind 白名单，另一边不会跟着动，也测不出来。 */
  pass('选格与共用件同解（落刀口径）', JSON.stringify(pick(queue)) === JSON.stringify(picker.pick(queue, picker.KNIFE_KINDS)));
  pass('取证件不会被落刀流水选走', pick([{ id: 'e', kind: 'evidence', draft: 'e.md' }, { id: 'k', kind: 'knife', suite: 's' }]).id === 'k');
  pass('已离开的刀不再被选', pick([{ id: 'P2-01', kind: 'knife', pointer: 'left' }, { id: 'P2-02', kind: 'knife', suite: 's' }]).id === 'P2-02');
  const miss = decide({ id: 'P2-02', kind: 'knife', suite: 's' }, { draftExists: false });
  pass('缺稿不造稿', miss.code === 'missing-draft' && miss.writeDraft === false && miss.apply === false);
  const bad = decide({ id: 'P2-01', kind: 'knife', suite: 's' }, { draftExists: true, checked: true, checkOk: false, bad: true });
  pass('坏稿不改稿也不写产品', bad.code === 'bad-draft' && bad.rewrite === false && bad.apply === false);
  const dirty = decide({ id: 'P2-01', kind: 'knife', suite: 's' }, { draftExists: true, checked: true, checkOk: false, bad: true, dirtyTree: true });
  pass('别的文件没提交不叫坏稿', dirty.code === 'dirty-tree' && dirty.rewrite === false && dirty.apply === false);
  const once = decide({ id: 'P2-01', kind: 'knife', suite: 's' }, { draftExists: true, checked: true, checkOk: true, opened: true, pending: true });
  pass('待写只许落这一份', once.code === 'apply-one' && once.apply === true && once.closePointer === false && once.masterDone === false);
  const shut = decide({ id: 'P2-01', kind: 'knife', suite: 's' }, { draftExists: true, checked: true, checkOk: true, opened: false, pending: true });
  pass('未开刀有待写步就停', shut.code === 'not-opened' && shut.apply === false);
  const left = decide({ id: 'P2-01', kind: 'knife', suite: 's' }, { draftExists: true, checked: true, checkOk: true, pending: false, suiteOk: true });
  pass('步已在盘上只离开指针', left.code === 'leave' && left.closePointer === true && left.masterDone === false && left.apply === false);
  const redSuite = decide({ id: 'P2-01', kind: 'knife', suite: 's' }, { draftExists: true, checked: true, checkOk: true, pending: false, suiteOk: false });
  pass('套件红就停', redSuite.code === 'suite-red' && redSuite.closePointer === false);
  /* 2026-11-16y：`no-suite`（缺点名套件）与 `not-a-step`（kind 不是产品刀）是两件事，
     不许再共用一个名字——编排层对前者叫 `no-suite`，本机必须逐字一致，否则账本按名字聚合时读成两种病。 */
  const noSuite = decide({ id: 'P2-01', kind: 'knife' }, { draftExists: true, checked: true, checkOk: true, pending: false });
  pass('产品刀没点名套件＝no-suite（与编排层同词）', noSuite.code === 'no-suite' && noSuite.closePointer === false && noSuite.apply === false);
  const evCell = decide({ id: 'E1', kind: 'evidence', suite: 's' }, { draftExists: true, checked: true, checkOk: true });
  pass('取证件送来落刀＝not-a-step（与 no-suite 分开记）', evCell.code === 'not-a-step' && evCell.code !== noSuite.code);
  const ice = decide({ id: 'P4-01', kind: 'knife', suite: 's' }, { draftExists: true, checked: true, checkOk: true, opened: true, pending: true, frozen: true });
  pass('冻住的文件不准写', ice.code === 'frozen' && ice.apply === false);
  const planDoc = decide({ id: 'Z-00', kind: 'knife', suite: 's' }, {
    draftExists: true, checked: true, checkOk: true, opened: true, pending: true, docKind: '总图纸',
  });
  pass('总图纸不是落刀子稿', planDoc.code === 'not-cut-draft' && planDoc.apply === false);
  const method = decide({ id: 'Z-00', kind: 'knife', suite: 's' }, {
    draftExists: true, checked: true, checkOk: true, opened: true, pending: true, docKind: '总规划',
  });
  pass('总规划不是落刀子稿', method.code === 'not-cut-draft' && method.apply === false);
  const child = decide({ id: 'S-08', kind: 'knife', suite: 's' }, {
    draftExists: true, checked: true, checkOk: true, opened: true, pending: true, docKind: '子稿',
  });
  pass('子稿仍可落刀', child.code === 'apply-one' && child.apply === true);
  const fastCut = decide({ id: 'F-01', kind: 'knife', suite: 's' }, {
    draftExists: true, checked: true, checkOk: true, opened: true, pending: true, docKind: '快稿',
  });
  pass('快稿仍可落刀（层不是通道）', fastCut.code === 'apply-one' && fastCut.apply === true);
  pass('旧字幕锁是冻住的', touchesFrozen({ id: 'P2-01' }, ['regression/local/cut-lyric-land.cjs']));
  pass('升壳只有 P2-05 可以碰到安卓目录', touchesFrozen({ id: 'P4-01' }, ['mobile/android/app/build.gradle']) && !touchesFrozen({ id: 'P2-05' }, ['mobile/android/app/build.gradle']));
  pass('日常开屏格可碰安卓', !touchesFrozen({ id: 'D-SPLASH' }, ['mobile/android/app/src/main/java/com/your-project/app/MainActivity.java']));
  const cut = classifyCut('[可执行] replace a.js\n[用法红] 不改\n[FAIL] 门\n');
  pass('拆步结果认得出待写和红', cut.pending && cut.bad && cut.usageRed && !cut.dirtyTree);
  const onlyDirty = classifyCut('[FAIL] 第二道门闸未过，按闸改方案，禁止退回改回归\n[FAIL] C3 工作树改动没写入审结 content/js/a.js\n');
  pass('只有树不干净才单列', onlyDirty.dirtyTree && onlyDirty.bad);
  const postLand = classifyCut('[已完成] insert-before MainActivity.java\n[用法] 图纸上的步已经在盘上\n[FAIL] R1 实现点\n[FAIL] C3 回读锚 styles.xml:25');
  pass('步已在盘上闸门红不当坏稿', postLand.landed && !postLand.pending && !postLand.bad && !postLand.dirtyTree);
  const stillPend = classifyCut('[可执行] replace a.js\n[已完成] x\n[FAIL] 门\n');
  pass('还有待写时闸红仍坏稿', stillPend.pending && stillPend.bad && stillPend.landed);
  const unex = classifyCut('[做不到] 原文在该文件里一行都没有\n[已完成] x\n');
  pass('做不到仍坏稿', unex.bad && unex.unexec && unex.landed);
  /* 2026-11-19 实证：图纸零步（没写施工语言）时 apply 也输出「没有待写的步」，
     旧判据据此置 landed ⇒ 一步没落被读成「已落、指针离开」。读数「步 0」必须挡住。 */
  const zeroStep = classifyCut('[读数] 步 0：已完成 0／可执行 0／做不到 0／认不出 0\n没有待写的步\n');
  pass('零步的「没有待写的步」不算已落（防指针空转离开）', !zeroStep.landed);
  const allDone = classifyCut('[读数] 步 3：已完成 3／可执行 0／做不到 0／认不出 0\n没有待写的步\n');
  pass('读数有步且全完成 ⇒ 仍算已落', allDone.landed);
  const c1land = classifyCut('[已完成] replace a.css\n[FAIL] C1 缺开刀父提交或开刀 commit\n');
  pass('步已落，C1 仍算坏稿', c1land.landed && c1land.bad && !c1land.pending);
  const holdSha = decide({ id: 'F-01', kind: 'knife', suite: 's' }, {
    draftExists: true, checked: true, checkOk: true, opened: true, pending: false,
    landed: true, cutSha: false, suiteOk: true
  });
  pass('步已落但没有开刀 commit 不离开', holdSha.code === 'need-cut-sha' && holdSha.closePointer === false && holdSha.apply === false);
  const goSha = decide({ id: 'F-01', kind: 'knife', suite: 's' }, {
    draftExists: true, checked: true, checkOk: true, opened: true, pending: false,
    landed: true, cutSha: true, suiteOk: true
  });
  pass('开刀 commit 已钉且套件绿才离开', goSha.code === 'leave' && goSha.closePointer === true);
  let live;
  try { live = loadQueue(ROOT); } catch (e) { live = null; }
  if (!live) {
    pass('默认格位表不在不挡换线', true);
  } else {
    pass('队列读得到', Array.isArray(live.cells));
    pass('队列不含播放页壳', live.cells.every(function (c) { return String(c.id || '').indexOf('P5') !== 0; }));
  }
  /* 2026-11-16：产品刀全部离开是正常终态，不是机器故障。
     这一格原先拿实时队列断言「必须还有未离开的产品刀」，队列走空后自检先红，
     流水入口根本走不到 main() 里「产品刀队列空了」那句终态输出。
     改成对 pick() 逻辑的夹具断言（判据不放宽，pick 本身不动），并补一条终态反证。 */
  const picked = pick([
    { id: 'd', kind: 'device', draft: 'd.md' },
    { id: 'k1', kind: 'knife', pointer: 'left', suite: 's' },
    { id: 'k2', kind: 'knife', pointer: '', draft: 'p.md', suite: 's' }
  ]);
  pass('下一格跳过 left 和停点 kind', !!picked && picked.id === 'k2');
  pass('产品刀全离开时认出终态', pick([
    { id: 'k1', kind: 'knife', pointer: 'left', suite: 's' },
    { id: 'd', kind: 'device', draft: 'd.md' }
  ]) === null);
  if (live) {
    pass('设备格仍在队列里', live.cells.some(function (c) { return c.kind === 'device' && c.pointer !== 'left'; }));
  }
  const absLine = path.join(ROOT, 'scripts/knife-params/daily-pay-splash-line.json');
  if (fs.existsSync(absLine)) {
    let absQ = null;
    try { absQ = loadQueue(ROOT, absLine); } catch (eAbs) { absQ = null; }
    pass('绝对路径格位表读得到', !!absQ && Array.isArray(absQ.cells));
  }
  return { ok: ok, lines: lines };
}

module.exports = {
  QUEUE_REL: QUEUE_REL,
  queueRel: queueRel,
  setQueue: setQueue,
  KINDS: picker.KNIFE_KINDS,
  loadQueue: loadQueue,
  queueAbs: queueAbs,
  pick: pick,
  stopCells: function (cells) { return picker.stops(cells, picker.KNIFE_KINDS); },
  byId: picker.byId,
  decide: decide,
  classifyCut: classifyCut,
  touchesFrozen: touchesFrozen,
  selfCheck: selfCheck
};
