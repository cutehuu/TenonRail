'use strict';
/**
 * 鲁班锁 · 写稿机器第九零件：一次跑完（编排＋熔断）
 *
 * 规格：docs/鲁班锁-写稿机技术手册-2026-11-16.md §2 第 8 条／§3 `--once`。
 * 2026-11-16r 落地。
 *
 * 为什么另住一件而不是写进主件：
 *   ① 主件 1436 行，离 1500 质量棘轮只剩 64 行（`tenonrail-quality-metrics.cjs:288` lineGrowthBlocked）；
 *   ② 编排要能被反证「每一步红了就停在那一步」——只有在盘上没有可选格的时候也测得动，
 *      才不算静默失效；依赖全注入才测得了（照 check／deliver／renew 三件的同一模式）。
 *
 * ★ 本件不落任何新判据：
 *   六项仍由 checkSix 给、填仍由 fillCell 给、图纸仍由 deriveBlueprint 出、槽表仍由 selfCheck 派生。
 *   本件只做三件事——**按序调、红了停、留档每段读数**。
 *   一旦在这里写第二份判据，两套就会分开漂移（落刀机器已经钉过这条教训）。
 *
 * ★ 一次一格（手册 §2 第 8 条）：
 *   处理完就停，不推进下一格、不改 `pointer`、不选第二格。
 *   队列空不是绿：`no-next-cell` 退 0，但 verdict 明写「队列空，不是绿」。
 *
 * 退码（沿各段原码，先咬者为准）：
 *   2 自检红／抛错   3 取证不足（格位表读不到／蓝图取不到／六项取不到）
 *   1 填格后仍有差格   4 状态槽（旧稿冻结等）   0 这一格绿 或 队列空
 *
 * 纯函数：不读盘、不写盘、不 spawn、不 process.exit、不碰 stdout。
 */

const BOUNDARY = '一次一格：处理完就停，不推进下一格、不改 pointer；'
  + '六项由 checkSix 判、填由 fillCell 做、图纸由 deriveBlueprint 出——本件只编排与熔断，不落第二套判据';

function gapsOf(b) {
  b = b || {};
  /* 2026-11-17：原先只回四个数字，蓝图里已有的格名全被吞掉。
     名单照 §4.2-633 的同一个判据（deriveBlueprint.slots）取，机械槽除外（那些是台账墙，由 --fill 补）。
     ★ 单格名可能很长（census 红整句 200+ 字），截到 50 字、最多列 8 条：
       够认出是哪一节，又不把「摘要」撑成一篇（B-03 实测 16 格全列 ≈1200 字，读不动）。 */
  function short(x) {
    const t = String(x == null ? '' : x).replace(/\s+/g, ' ').trim();
    return t.length > 50 ? t.slice(0, 50) + '…' : t;
  }
  const names = (Array.isArray(b.slots) ? b.slots : [])
    .filter(function (x) { return x && x.kind !== '机械槽(台账墙)' && !x.optional; })
    .map(function (x) { return short(x.slot); })
    .filter(Boolean);
  return {
    slotCount: b.slotCount,
    requiredCount: b.requiredCount,
    failCount: b.failCount,
    draftGreen: !!b.draftGreen,
    slotNameCount: names.length,
    slotNames: names.slice(0, 8),
  };
}

/**
 * @param deps  { selfCheck, nextCell, deriveBlueprint, fillCell, checkSix } —— 全部必须注入
 * @param opts  { dryRun, genre }
 * @returns { verdict, exitCode, steps[], cell, draft, gapsBefore, gapsAfter, message, boundary }
 */
function runOnce(deps, opts) {
  deps = deps || {};
  opts = opts || {};
  const dryRun = !!opts.dryRun;
  const steps = [];

  function need(name) {
    if (typeof deps[name] !== 'function') {
      throw new Error('runOnce 缺注入：' + name + '（缺依赖就停，不许静默跳过这一段）');
    }
  }

  // ★ 依赖在**开头一次校验**，不边跑边查。2026-11-16r 撞到过：缺 checkSix 时会先把稿填了、
  // 跑到第 5 段才抛——副作用已经落到盘上，再停也晚了。缺件必须在动盘之前发现。
  ['selfCheck', 'nextCell', 'deriveBlueprint', 'fillCell', 'checkSix'].forEach(need);

  function rec(name, code, extra) {
    steps.push(Object.assign({ step: steps.length + 1, name: name, exitCode: code }, extra || {}));
  }

  function done(code, verdict, extra) {
    return Object.assign({
      verdict: verdict,
      exitCode: code,
      dryRun: dryRun,
      slotsVersion: (sc && sc.slotsVersion) || '',
      steps: steps,
      cell: null,
      draft: null,
      boundary: BOUNDARY,
    }, extra || {});
  }

  // ① 自检：红就不动队列（手册 §3 同口径：不派生、不写稿、不交付）。
  let sc;
  try { sc = deps.selfCheck(); } catch (e) {
    rec('self-check', 2, { error: String(e && e.message || e) });
    return done(2, 'self-check-threw', { message: '零件自检抛错，不动队列、不选格' });
  }
  if (!sc || !sc.ok) {
    const failed = ((sc && sc.checks) || []).filter(function (c) { return c && !c.ok; })
      .map(function (c) { return c.name; });
    rec('self-check', 2, { failed: failed });
    return done(2, 'self-check-red', { message: '零件自检红，不动队列、不选格', failed: failed });
  }
  rec('self-check', 0, { checks: (sc.checks || []).length });

  // ② 选格：一次只收一格；队列空是「无事可做」，不是绿。
  let nx;
  try { nx = deps.nextCell(); } catch (e) {
    rec('next', 3, { error: String(e && e.message || e) });
    return done(3, 'evidence-hold', { message: '选格抛错：' + String(e && e.message || e) });
  }
  if (!nx || !nx.ok) {
    const why = (nx && nx.why) || 'NA(格位表读不到)';
    rec('next', 3, { why: why });
    return done(3, 'evidence-hold', { message: why });
  }
  if (!nx.cell) {
    rec('next', 0, { why: nx.why, stopCells: nx.stopCells });
    return done(0, 'no-next-cell', {
      message: (nx.why || '没有可写的下一格') + '——队列空，不是绿',
      next: nx,
    });
  }
  rec('next', 0, { cell: nx.cell, kind: nx.kind, draft: nx.draft, draftExists: nx.draftExists });

  // ③ 填前蓝图：稿不在／体裁反锁红都停在这里，不填半份（「填了一半才发现填不完」正是要消灭的返工）。
  const bp0 = deps.deriveBlueprint(nx.draft, { genre: opts.genre });
  if (!bp0 || !bp0.ok) {
    const na = (bp0 && bp0.na) || ['NA(蓝图取不到且未给原因)'];
    rec('blueprint', 3, { na: na, genreFails: (bp0 && bp0.genreFails) || null });
    return done(3, 'evidence-hold', {
      cell: nx.cell, draft: nx.draft,
      message: '填前蓝图取不到（稿不在或体裁反锁红），停在这一步、不填',
      na: na,
    });
  }
  rec('blueprint', 0, gapsOf(bp0));

  // ④ 填格：墙＋引文＋拍板＋语义（唯一 path:line）；填不了的格 fillCell 列 unfillable。
  const fl = deps.fillCell({ cell: nx.cell, plan: nx.draft, dryRun: dryRun }) || {};
  rec('fill', fl.exitCode, {
    written: fl.written, frozen: fl.frozen, filledWalls: fl.filledWalls,
    /* 2026-11-17：原先只传 `.length`——fillCell:754 明明已算出「具体是哪几格」，
       到 JSON 只剩一个人数，等于有名册却只报人数，下一拍还得人去翻骨架稿。名单一并带上。 */
    unfillable: (fl.unfillable || []).length,
    unfillableNames: (fl.unfillable || []).slice().map(String),
    reason: fl.reason, backup: fl.backup,
    /* 2026-11-17：`na` 原先在这里被丢掉，而「台账墙已齐」那档的真正结论
       （NA(余红 N 条需人取证；不解析、不反推槽位)）恰好只写在 na 里。
       于是 --once 的读数只剩 reason「台账墙已齐（待补 0）」配 exitCode 1——自相矛盾，
       人看得出「缺内容」却看不出缺什么。第六项那步一直带 na，这里补上同样待遇。 */
    na: fl.na,
  });
  /* 3/2/4 停：语义槽未齐、用法、冻结。1＝墙已齐仍有 [FAIL]，不是停点——除非没有写完门可走。
     停在 fill 退 1 且不走 --deliver，就是口头宣布完成（临窗终点强制）。 */
  if (fl.exitCode !== 0 && fl.exitCode !== 1) {
    return done(require('./tenonrail-exit-codes.cjs').childExit(fl.exitCode), fl.verdict || 'fill-red', {
      cell: nx.cell, draft: nx.draft,
      message: '填格非绿，停在填格：不判六项、不选下一格', reason: fl.reason,
      na: fl.na, frozenNotOpened: !!fl.frozenNotOpened,
    });
  }
  if (!dryRun && typeof deps.resolveWindow === 'function' && nx.draft) {
    const win = deps.resolveWindow(nx.draft) || {};
    if (win.frozenNotOpened && fl.exitCode === 0) {
      rec('freeze-window', 0, { hold: true, lock: win.lockFile || '' });
      return done(0, 'freeze-window-hold', {
        cell: nx.cell, draft: nx.draft, frozenNotOpened: true,
        message: '已冻结未开刀：停在填格，不自动六项/交付；请 --check 后手跑 --deliver',
        reason: fl.reason,
      });
    }
  }
  if (fl.exitCode !== 0 && (dryRun || typeof deps.deliverOne !== 'function')) {
    return done(fl.exitCode == null ? 1 : fl.exitCode, fl.verdict || 'fill-red', {
      cell: nx.cell, draft: nx.draft,
      message: '填格非绿，停在填格：不判六项、不选下一格', reason: fl.reason,
      na: fl.na,
    });
  }

  /* 未开刀写完门（可选注入）：施工语言齐就到终点，不因 plan-cut not-opened 去跑六项。 */
  if (!dryRun && typeof deps.deliverOne === 'function') {
    const dv = deps.deliverOne(nx.draft, { slotsVersion: sc.slotsVersion }) || {};
    rec('deliver', dv.exitCode == null ? 3 : dv.exitCode, {
      deliverable: dv.deliverable, verdict: dv.verdict, blockedBy: dv.blockedBy,
      writeDraftOk: dv.writeDraftOk, phase: dv.phase,
    });
    if (dv.exitCode === 0 && dv.deliverable === true && dv.ok !== false && dv.verdict !== 'write-incomplete') {
      return done(0, dv.verdict || 'write-complete', {
        cell: nx.cell, draft: nx.draft, deliverable: true, phase: dv.phase || 'write',
        planVer: dv.planVer, head: dv.head, slotsVersion: dv.slotsVersion,
        artifacts: dv.artifacts, items: dv.items, ok: true,
        message: '写完门绿：停。盖齐与凭据由薄壳 finishDeliver',
      });
    }
    // 交付已经核过六项和凭据。不得用随后一次单独的六项通过覆盖交付失败。
    const blocked = dv.exitCode == null || dv.exitCode === 0 ? 3 : require('./tenonrail-exit-codes.cjs').childExit(dv.exitCode);
    steps.at(-1).exitCode = blocked;
    return done(blocked, dv.verdict === 'write-incomplete' ? dv.verdict : 'delivery-blocked', {
      cell: nx.cell, draft: nx.draft, deliverable: false, blockedBy: dv.blockedBy,
      writeDraftOk: dv.writeDraftOk, reason:dv.verdict, message:'交付未通过或回执缺失，不推进下一格',
    });
  }

  // ⑤ 六项：转调现成判据，不写第二份。
  const six = deps.checkSix(nx.draft, { slotsVersion: sc.slotsVersion }) || {};
  rec('six', six.ok ? six.exitCode : 3, {
    ok: six.ok, verdict: six.verdict, sixGreen: six.sixGreen, gaps: six.gaps, na: six.na,
  });
  if (six.ok !== true || !Number.isInteger(six.exitCode) || (six.exitCode === 0 && six.sixGreen !== true)) {
    steps.at(-1).exitCode = 3;
    return done(3, 'evidence-hold', {
      cell: nx.cell, draft: nx.draft, message: '六项取不到稿，停在六项',
    });
  }

  // ⑥ 填后蓝图：同一判据复读，看缺口是否真的收窄。干跑没有「填后」，如实标 NA 不假装收窄。
  let gapsAfter;
  if (dryRun) {
    gapsAfter = { na: ['NA(--dry-run：无填后状态，不复读)'] };
    rec('blueprint-after', 0, gapsAfter);
  } else {
    const bp1 = deps.deriveBlueprint(nx.draft, { genre: opts.genre });
    gapsAfter = bp1 && bp1.ok ? gapsOf(bp1) : { na: (bp1 && bp1.na) || ['NA(填后蓝图取不到)'] };
    rec('blueprint-after', bp1 && bp1.ok ? 0 : 3, gapsAfter);
  }

  if (steps.at(-1).exitCode !== 0) return done(3, 'evidence-hold', {
    cell:nx.cell, draft:nx.draft, gapsAfter, message:'填后蓝图未能复读',
  });
  const code = require('./tenonrail-exit-codes.cjs').childExit(six.exitCode);
  return done(code, six.verdict || (code === 0 ? 'green' : 'six-red'), {
    cell: nx.cell, draft: nx.draft,
    gapsBefore: gapsOf(bp0), gapsAfter: gapsAfter,
    sixGreen: six.sixGreen,
    message: code === 0
      ? '这一格已绿：停。下一格要再叫一次 --once'
      : '这一格未绿：停在这一格，不推进下一格、不改 pointer',
  });
}

module.exports = { runOnce: runOnce, gapsOf: gapsOf, BOUNDARY: BOUNDARY };
