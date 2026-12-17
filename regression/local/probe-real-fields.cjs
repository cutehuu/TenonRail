'use strict';
/**
 * 探针字段来自真量夹具（刀 R 第一段）
 *
 * 判法：把 `content/player-shell/tenonrailPlaylistSheetKeep.js` 与
 * `content/player-shell/nativePlaylistTimeout.js` 两份**真实源码**灌进同一个 vm 沙箱，
 * 喂进真的入参（假 host 数得出 listN、假 core 把 _gapEndedAt 摆在 4000ms 前、mark 真被函数写），
 * 只认 `TenonRailCrashLog.accept` 真收到的那一堆键与数值。不等真机、不等上报。
 *
 * 禁止串（逐字节留档，规范 §4.2-119D）：
 *   !/curV: listN ? 1 : 0,
 *   !/nextPrepMs: gapMs/
 *   !/standbyHit: 0/
 *   !/gapMs >= 3000/
 *   !/var wipe = queueOpen/
 *   !/waitMs: 0,/
 *   !/只在记账件里再量一遍/
 *   !/把取不到写成 0/
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const KEEP_REL = 'content/player-shell/tenonrailPlaylistSheetKeep.js';
const GAP_REL = 'content/player-shell/nativePlaylistTimeout.js';
const WINDOW_REL = 'content/player-shell/miniPlaylistWindow.js';
const FAKE_CURV = 'curV: listN ? 1 : 0,';

function read(root, rel) {
  const abs = path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function mkHost(rows) {
  return {
    querySelectorAll: function () {
      const out = [];
      for (let i = 0; i < rows; i++) out.push({ className: 'mini-queue-item' });
      return out;
    },
  };
}

/* 两份真模块装进一个沙箱；accept 收行 */
function boot(keepSrc, gapSrc) {
  const st = { rows: [] };
  const g = {};
  g.TenonRailCrashLog = {
    accept: function (node, extra) { st.rows.push({ node: node, extra: extra || {} }); },
  };
  g.Date = Date;
  g.Promise = Promise;
  g.Math = Math;
  g.String = String;
  g.Number = Number;
  g.Object = Object;
  g.Error = Error;
  g.document = { body: { classList: { contains: function () { return false; } } } };
  g.window = g;
  vm.createContext(g);
  vm.runInContext(keepSrc || read(repoRoot(), KEEP_REL), g, { filename: KEEP_REL });
  vm.runInContext(gapSrc || read(repoRoot(), GAP_REL), g, { filename: GAP_REL });
  st.keep = g.SdyPlaylistSheetKeep;
  st.gap = g.SdyPlaylistTimeout;
  st.of = function (node) {
    return st.rows.filter(function (r) { return r.node === node; });
  };
  return st;
}

/* 把改后源码手术回改前形态（只用于自证：证明用例真能咬住假量回流） */
function mutateToOld(src) {
  let out = String(src || '');
  out = out.replace('listN: listN,', 'listN: listN,\n                ' + FAKE_CURV + '\n                curT: 0,\n                midY: 0,');
  out = out.replace('gapMs: gapMs,', 'nextPrepMs: gapMs, standbyHit: 0,');
  return out;
}

async function runCase(st, opts) {
  const o = opts || {};
  if (o.wipe !== undefined) st.keep.shouldWipeSheet(!!o.queueOpen, 'a', 'b', mkHost(o.rows === undefined ? 3 : o.rows));
  if (o.gap) {
    const core = { _loadToken: 1, _gapEndedAt: o.gapStart === undefined ? (Date.now() - 4000) : o.gapStart };
    const plug = { getState: function () { return { itemN: 0 }; } };
    const mark = o.noMark ? null : {};
    st.gap.afterPrepare(core, plug, { id: 't9' }, 1, mark, Date.now() - 120, 't9', null, function () { });
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function rowPass(name, cond) {
    if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const root = repoRoot();
  const keepSrc = read(root, KEEP_REL);
  const gapSrc = read(root, GAP_REL);
  rowPass('该绿：两份真模块能装起（不是桩）', !!keepSrc && !!gapSrc
    && /function shouldWipeSheet\(queueOpen, prevKey, nextKey, host\) \{/.test(keepSrc)
    && /function afterPrepare\(core, plug, track, token, mark, tPrep, wantId, waitFn, acceptList\) \{/.test(gapSrc));
  const st = boot();
  st.keep.shouldWipeSheet(false, 'a', 'a', mkHost(3));
  rowPass('该绿：同键不换曲时一行都不发（改前语义）', st.rows.length === 0);
  st.keep.shouldWipeSheet(false, 'a', 'b', mkHost(3));
  rowPass('该绿：换曲仍发一行且 wipe 判定没动', st.rows.length === 1 && st.rows[0].extra.wipe === 1);
  const mut = boot(mutateToOld(keepSrc), gapSrc);
  mut.keep.shouldWipeSheet(false, 'a', 'b', mkHost(3));
  rowPass('该红：把假量放回去时键集判据必须看到 curV（证明它不是恒真）',
    mut.of('playlist.sheet').length === 1 && 'curV' in mut.of('playlist.sheet')[0].extra);
  return { ok: ok, lines: lines, count: lines.length };
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(msg, cond) {
    if (arguments.length >= 2 && !cond) { ok = false; lines.push('[FAIL] ' + msg + '（判据为假）'); return; }
    lines.push('[OK] ' + msg);
  }
  function fail(msg) { ok = false; lines.push('[FAIL] ' + msg); }

  const keep = read(root, KEEP_REL);
  const gap = read(root, GAP_REL);
  const center = read(root, WINDOW_REL);

  /* ---- 静态面 ---- */
  pass('记账件不再冒充位置（三行假量已删）', !/curV: listN \? 1 : 0,/.test(keep)
    && !/curT: 0,\r?\n\s*midY: 0,/.test(keep));
  pass('真量行数仍在（删假量不许顺手删真量）', keep.indexOf('listN: listN,') >= 0
    && keep.indexOf("var listN = host && host.querySelectorAll ? host.querySelectorAll('.mini-queue-item').length : 0;") >= 0);
  pass('判定表达式未动（只改读数）', keep.indexOf('var wipe = !queueOpen;') >= 0
    && !/var wipe = queueOpen/.test(keep));
  pass('说谎的字段名不再存在', !/nextPrepMs: gapMs/.test(gap) && gap.indexOf('gapMs: gapMs,') >= 0);
  pass('硬写的待机命中位删掉', !/standbyHit: 0/.test(gap));
  pass('差值取相邻两点（prepMs／waitMs 都从 mark 来）',
    gap.indexOf("prepMs: mark && typeof mark.prep === 'number' ? mark.prep : -1,") >= 0
    && gap.indexOf("waitMs: mark && typeof mark.wait === 'number' ? mark.wait : -1,") >= 0);
  pass('门槛未抬（藏慢的入口封住）',
    gap.indexOf("if (gapMs >= 2500 && global.TenonRailCrashLog && typeof global.TenonRailCrashLog.accept === 'function') {") >= 0
    && !/if \(gapMs >= [3-9]\d\d\d && global\.TenonRailCrashLog/.test(gap));
  pass('中心件的真测量仍在原位（本刀只删复印件）',
    center.indexOf('var curV = (liBox.bottom > hostBox.top && liBox.top < hostBox.bottom) ? 1 : 0;') >= 0
    && center.indexOf('var midY = Math.round(hostBox.top + hostBox.height / 2);') >= 0);
  pass('起点写手未动（不改播放结束语义）',
    read(root, 'content/player-shell/playerCore.js').indexOf('this._gapEndedAt = Date.now();') >= 0);

  /* ---- 行为面：真模块进沙箱 ---- */
  const st = boot();
  if (!st.keep || !st.gap) fail('两份真源码读不到：' + KEEP_REL + ' / ' + GAP_REL);
  else {
    st.keep.shouldWipeSheet(false, 'a', 'a', mkHost(3));
    pass('① 同键不换曲 ⇒ 一行都不发（改前语义）', st.rows.length === 0);

    st.keep.shouldWipeSheet(false, 'a', 'b', mkHost(3));
    const sheet = st.of('playlist.sheet');
    pass('② 换曲仍发一行，wipe=1、listN=3 是真量',
      sheet.length === 1 && sheet[0].extra.wipe === 1 && sheet[0].extra.listN === 3);
    pass('② 这一行不再有 curV／curT／midY 三个假量键',
      sheet.length === 1 && ['curV', 'curT', 'midY'].every(function (k) { return !(k in sheet[0].extra); }));
    pass('② 键集只剩有来源的字段', sheet.length === 1
      && ['via', 'reason', 'queueOpen', 'wipe', 'listN', 'prevKey', 'nextKey', 'key'].every(function (k) { return k in sheet[0].extra; }));

    const st2 = boot();
    st2.keep.shouldWipeSheet(true, 'a', 'b', mkHost(5));
    pass('③ 列表开着 ⇒ reason=keep、wipe=0，返回值仍是 false（判定没被改坏）',
      st2.of('playlist.sheet').length === 1 && st2.of('playlist.sheet')[0].extra.reason === 'keep'
      && st2.of('playlist.sheet')[0].extra.wipe === 0);

    const st3 = boot();
    await runCase(st3, { gap: true, gapStart: Date.now() - 4000 });
    const g1 = st3.of('native-play.gap');
    pass('④ 上一首结束 4000ms 前 ⇒ 发一行 gap-slow 且 gapMs 是那段差值',
      g1.length === 1 && g1[0].extra.reason === 'gap-slow' && g1[0].extra.gapMs >= 3900 && g1[0].extra.gapMs <= 4200);
    pass('④ 同一行带上两个相邻点真量（不是常量）',
      g1.length === 1 && typeof g1[0].extra.prepMs === 'number' && g1[0].extra.prepMs >= 0
      && typeof g1[0].extra.waitMs === 'number');

    const st4 = boot();
    await runCase(st4, { gap: true, noMark: true });
    const g2 = st4.of('native-play.gap');
    pass('⑤ mark 不在（取不到）⇒ 写 -1，不写 0 冒充量到',
      g2.length === 1 && g2[0].extra.prepMs === -1 && g2[0].extra.waitMs === -1);

    const st5 = boot();
    await runCase(st5, { gap: true, gapStart: 0 });
    pass('⑥ 没有上一首结束点 ⇒ 不发这一行（改前语义）', st5.of('native-play.gap').length === 0);

    const st6 = boot();
    await runCase(st6, { gap: true, gapStart: Date.now() - 1000 });
    pass('⑦ 1000ms 的短空档 ⇒ 不记（门槛没被降低去灌水）', st6.of('native-play.gap').length === 0);

    const old = boot(mutateToOld(keep), mutateToOld(gap));
    await runCase(old, { gap: true, gapStart: Date.now() - 4000 });
    old.keep.shouldWipeSheet(false, 'a', 'b', mkHost(3));
    pass('反向：把两件退回改前形态，夹具必须同时看到 curV 与 nextPrepMs 回流',
      old.of('playlist.sheet').length === 1 && 'curV' in old.of('playlist.sheet')[0].extra
      && old.of('native-play.gap').length === 1 && 'nextPrepMs' in old.of('native-play.gap')[0].extra);
  }

  /* ---- R-4/R-5/R-6：主人 2026-10-23 裁的三格（回执命中、快样留行、取不到写 -1） ---- */
  const settle = read(root, 'content/js/tenonrailPlayWorkSettle.js');
  const pad = read(root, 'content/player-shell/tenonrailPlaylistPadCenter.js');
  const php = read(root, 'api/lyric-split.php');

  pass('快样不再被阈值扔掉（改前那句早退不得回流）', !/if \(ok && total < 500 && !nativeMiss && !engineReuse\) return;/.test(settle));
  pass('快样留的是轻量行（只发已算好的字段）', settle.indexOf("reason: 'fast', totalMs: total, clickMs: clickMs || 0,") >= 0);
  pass('临窗合同未塌：被切那单仍不记 work-fail', settle.indexOf('if (!ok && cutN) return;') >= 0);
  pass('禁藏慢：不得出现 playing+total<3000 跳过', !/playing && total < 3000/.test(settle));
  pass('中心件"取不到"写 -1（三处同形全跟）',
    center.indexOf('return { ok: 0, curV: -1, curT: -1, midY: -1 };') >= 0
    && !/return \{ ok: 0, curV: 0, curT: 0, midY: 0 \};/.test(center)
    && !/curV: 0, curT: 0, midY: 0/.test(center));
  pass('垫片件同形一起跟（不留第二份 0）', pad.indexOf('return { ok: 0, curV: -1, curT: -1, midY: -1 };') >= 0
    && !/curV: 0, curT: 0, midY: 0/.test(pad));
  pass('真测量表达式未被替换（-1 只出现在取不到那一支）',
    center.indexOf('var curV = (liBox.bottom > hostBox.top && liBox.top < hostBox.bottom) ? 1 : 0;') >= 0);
  pass('回执命中改判据（只剩 GET 那一支的两条常量 1）',
    php.indexOf("    'hit' => $put['reason'] === 'exists' ? 1 : 0,") >= 0
    && (php.match(/'hit' => 1,/g) || []).length === 2);

  const st7 = boot();
  if (st7.gap) {
    const bag = { rows: [] };
    const gg = {};
    gg.TenonRailCrashLog = { accept: function (node, extra) { bag.rows.push({ node: node, extra: extra }); } };
    gg.global = gg;
    gg.window = gg;
    gg.document = { body: { classList: { contains: function () { return false; } } } };
    gg.Date = Date;
    gg.Number = Number;
    gg.String = String;
    gg.Object = Object;
    gg.Math = Math;
    gg.Promise = Promise;
    vm.createContext(gg);
    vm.runInContext(settle, gg, { filename: 'content/js/tenonrailPlayWorkSettle.js' });
    const fakePlayer = {
      _lastSeekHit: 1, _usingNative: 0, _lastLoadMark: null, _armSyncMeta: null,
      _nativeReady: null, _cutPending: 0, getState: function () { return { playing: 1 }; },
    };
    gg.SdyPlayWorkSettle.settlePlayWorkAccept(Date.now(), { id: 't1' }, true, 12, fakePlayer);
    pass('R-5 行为面：一次快成功现在留下一行 reason=fast',
      bag.rows.length === 1 && bag.rows[0].node === 'player-start.work' && bag.rows[0].extra.reason === 'fast');
    bag.rows.length = 0;
    gg.SdyPlayWorkSettle.settlePlayWorkAccept(Date.now() - 900, { id: 't2' }, true, 20, fakePlayer);
    pass('R-5 行为面：慢的那单仍走重行 reason=slow（没被轻量行吃掉）',
      bag.rows.length === 1 && bag.rows[0].extra.reason === 'slow');
    bag.rows.length = 0;
    gg.SdyPlayWorkSettle.settlePlayWorkAccept(Date.now() - 900, { id: 't3' }, false, 20,
      { _lastSeekHit: 1, _cutPending: 1, getState: function () { return { playing: 0 }; } });
    pass('R-5 行为面：被切那单照旧不记（临窗合同在真模块里成立）', bag.rows.length === 0);
    bag.rows.length = 0;
    gg.SdyPlayWorkSettle.settlePlayWorkAccept(Date.now(), { id: 't4' }, true, 5,
      { _lastSeekHit: 0, _usingNative: 1, getState: function () { return { playing: 1 }; } });
    pass('R-5 行为面：原生没命中定位（nativeMiss）不降级成轻量行',
      bag.rows.length === 1 && bag.rows[0].extra.reason !== 'fast');
  }

  const sc = selfCheck();
  sc.lines.forEach(function (l) { lines.push('    ' + l); });
  if (!sc.ok) fail('夹具自证不通过＝本套件是假的');
  else pass('夹具自证：真模块与反向手术都能跑（' + sc.count + ' 条）');
  pass('夹具不许空跑（判行为）', sc.count >= 3 && selfCheck.toString().indexOf('该红') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/probe-real-fields', run, selfCheck, boot, mutateToOld };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
    process.exit(r.ok ? 0 : 1);
  });
}
