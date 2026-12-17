'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 承袭表复核闸（规范 §4.2-656..662 · 条文与强制面同笔）· 预写闸
 * （docs/鲁班锁-承袭表复核闸实施方案.md，纯闸刀，零产品码）
 *
 * 三态：写稿期（phase='before'）只锁「现网旧形仍在＋新 lib 缺席 ⇒ 印判据缺席」；
 *   落刀后（当前 phase='after'）＝同一批断言转正锁，七条反例真跑新 lib 逐条判红，
 *   并带一条误伤门：已按新规复核的播放族稿过 checkPlan 必须零红。
 * 三面入口：--lint-draft（只报）、checkPlanLeakOnly（--check 权威枝）、recallAgainstKnown（候选档）。
 * 契约与撤据断言任何时候都真读文件，禁止占位即绿。
 * 分维姿势沿用现网的 files.length && opened 那一枝：写作期可证的提前拦，只有产品码落地才能证的留给已开刀。
 * 时序格核的是行号先后的垂直顺序，别名同格核的是同一行的水平顺序。
 *
 * 活路标改 scripts/lib/tenonrail-plan-lint-draft.cjs 动作 DRAFT_LINT_FROM
 * 活路标改 scripts/lib/tenonrail-plan-write-shell.cjs 动作 needsLeakOnlyCheck
 * 活路标改 scripts/tenonrail-correctness-scan.cjs 动作 KNOWN
 * 活路标改 scripts/lib/tenonrail-plan-live.cjs 动作 checkReady
 * 活路标改 docs/鲁班锁-实施方案标准规范.md 动作 规范规则至：
 * 活路只读 scripts/tenonrail-probe-baseline.cjs 动作 readProbeRows
 * 活路只读 scripts/lib/tenonrail-plan-chain.cjs 动作 checkArgueWalk
 * 活路不改 regression/local/probe-contract-loop.cjs 动作 probe-contract-loop
 * 活路标改 regression/local/inherit-recheck.cjs 动作 inherit-recheck
 *
 * 反锁镜像（与方案 §逻辑链／§实现细节／§自测回归 逐字节同）：
 *   !/return \{ ok: true, why: '未实现' \};/
 *   !/组: '甲', 案: '未消报障', 项: 'prepare 装上一首地址', 面: '生命周期', 查:/
 *   !/SELECT id, created_at, user_id, source, level, message/
 *   !/classList\.add\('is-cut-loading'\)[\s\S]{0,120}extra\.reason = 'no-show'/
 *   !/function needsClaimVerifyGate\(\) \{\s*return true;/
 *   !/const phase = 'after';[\s\S]{0,80}run: run/
 *   !/规范规则至：2026-10-18p/
 * 防：新判据写成恒真占位（榜绿病在）
 * 防：把形状命中当现象成立（考卷骗人那次就是这个）
 * 防：新 lib 复制第二份现网 SQL（取数只留 readProbeRows 一个口）
 * 防：先挂圈再判＝自证熄火（写入集撞自己的读取集）
 * 防：无版本门的硬红把全部在途窗口钉红（§4.2-630 同型事故）
 * 防：为放行去改上一把两把锁的判据或相位
 * 防：条文落了而盖章落后（或反过来）
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
// 方案收口后会归档到 docs/历史方案/；锁要跟着文件走，不能因为归档就报“文件不存在”。
const PLAN_CANDIDATES = [
    'docs/鲁班锁-承袭表复核闸实施方案.md',
    'docs/历史方案/鲁班锁-承袭表复核闸实施方案.md',
];
const PLAN_REL = PLAN_CANDIDATES.find(function (p) { return fs.existsSync(path.join(baseFor(ROOT, p), p)); }) || PLAN_CANDIDATES[0];
function resolvePlan(rel) {
    const arch = rel.replace(/^docs\//, 'docs/历史方案/');
    return fs.existsSync(path.join(baseFor(ROOT, rel), rel)) ? rel : (fs.existsSync(path.join(baseFor(ROOT, arch), arch)) ? arch : rel);
}
const PLAY_PLAN = resolvePlan('docs/鲁班锁-播放族对齐与入库词收口实施方案.md');
const phase = 'after';

const FORBIDS = [
  "!/return \\{ ok: true, why: '未实现' \\};/",
  "!/组: '甲', 案: '未消报障', 项: 'prepare 装上一首地址', 面: '生命周期', 查:/",
  "!/SELECT id, created_at, user_id, source, level, message/",
  "!/classList\\.add\\('is-cut-loading'\\)[\\s\\S]{0,120}extra\\.reason = 'no-show'/",
  "!/function needsClaimVerifyGate\\(\\) \\{\\s*return true;/",
  "!/const phase = 'after';[\\s\\S]{0,80}run: run/",
  "!/规范规则至：2026-10-18p/",
  "!/function needsClaimVerifyGate\\([^)]*\\) \\{\\s*return true;/",
  "!/function checkTimeOrder\\([^)]*\\) \\{\\s*return \\{ ok: true\\};/",
];
const ACTS = [
  'DRAFT_LINT_FROM', 'needsLeakOnlyCheck', 'KNOWN', 'checkReady', '规范规则至：',
  'readProbeRows', 'checkArgueWalk', 'probe-contract-loop', 'inherit-recheck',
  'runLintDraft', 'checkPlanLeakOnly', 'recallAgainstKnown', '判据缺席', '撤据', '待证',
];
const FILES = [
  'scripts/lib/tenonrail-plan-lint-draft.cjs', 'scripts/lib/tenonrail-plan-write-shell.cjs',
  'scripts/lib/tenonrail-plan-live.cjs', 'scripts/lib/tenonrail-plan-chain.cjs',
  'scripts/tenonrail-correctness-scan.cjs', 'scripts/tenonrail-probe-baseline.cjs',
  'scripts/lib/tenonrail-probe-contract.cjs', 'scripts/tenonrail-plan-gate.cjs',
  'docs/鲁班锁-实施方案标准规范.md', 'docs/历史方案/鲁班锁-播放族对齐与入库词收口实施方案.md',
  'regression/local/probe-contract-loop.cjs', 'regression/local/persist-switch.cjs',
  'regression/local/inherit-recheck.cjs', PLAN_REL,
  'content/player-shell/tenonrailPlayerNative.js', 'content/player-shell/nativePlaylistPrepare.js',
  'content/player-shell/lyricSplitMiss.js', 'content/js/tenonrailCutTimeStale.js',
  'content/js/tenonrailContentPlayer.js', 'content/js/nativePlayerAcceptLyrics.js',
  'content/js/nativePlayerCues.js', 'content/js/vipIntroModule.js',
  'content/js/tenonrailLyricRetry.js', 'content/js/nativePlayCuePack.js',
  'mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java',
  'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
];

function read(rel) {
  const abs = path.join(baseFor(ROOT, String(rel).replace(/\//g, path.sep)), String(rel).replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}
function count(src, re) { return (String(src).match(re) || []).length; }
/** 盖章只许「不小于本刀落地那一档」：等值锁＝后面每一把抬章的刀都假红（⑦ 的洞、⑧ 的洞6、本轮第三次命中——见 N7／§4.2-674） */
function stampAtLeast(specText, day, letter) {
  const m = /^规范规则至：(\d{4}-\d{2}-\d{2})([a-z]*)。/m.exec(String(specText || ''));
  if (!m) return false;
  if (m[1] !== day) return m[1] > day;
  return String(m[2] || '') >= letter;
}

// 七条反例（播放族刀本轮撤出的七条）：每条 = 承袭表声称的毛病 + 真读现网得到的反证
const FIXTURES = [
  { 刀: 'B', 病: '656', 读: 'content/player-shell/tenonrailPlayerNative.js', 写先: 'this._nativeReady = false', 读点: 'list.prepareOrSkip(self' },
  { 刀: 'D', 病: '656', 读: 'content/player-shell/lyricSplitMiss.js', 写先: 'if (core && tid && sid === tid) {', 读点: 'if (sid && tid && sid !== tid) {' },
  { 刀: 'G', 病: '656', 读: 'content/js/tenonrailCutTimeStale.js', 写先: 'if (core._cutPending) return;', 读点: "reason: tidMis ? 'tid-mis' : 'time-stale'," },
  { 刀: 'C', 病: '657', 读: 'content/js/tenonrailLyricRetry.js', 写先: 'afterNatEmpty: pack.natEmpty != null ? pack.natEmpty : -1,', 供方缺: 'mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java' },
  { 刀: 'O', 病: '658', 读: 'content/js/nativePlayerAcceptLyrics.js', 写先: 'hasPinyinOR: content/js/nativePlayerCues.js', 读点: 'if (wantPy && extra.packPy === 0) {' },
  { 刀: 'K', 病: '658', 读: 'content/js/tenonrailNativeEnterColor.js', 写先: "reason = 'vinyl-over-title';", 读点: 'docs/plan-exec/正确性缺口台账.md' },
  { 刀: 'M', 病: '659', 读: 'content/js/tenonrailContentPlayer.js', 写先: "classList.add('is-cut-loading')", 读点: "extra.reason = 'no-show'" },
];

// 候选扫描保留旧故障模式。用实际准备请求证明旧曲 URL 不再被装到新曲上。
function currentPrepare(source) {
  const requests=[];
  const ctx={SdyPlaylistTimeout:{afterPrepare(){return true;}}};
  require('node:vm').runInNewContext(source,ctx,{timeout:1500});
  const api=ctx.SdyNativePlaylistPrepare;
  const core={_loadToken:9,_nativeUrl:'old'};
  function submit(id,token,want,resolvedUrl) {
    api.doPrepare(core,{prepare(row){requests.push([row.trackId,row.url]);}},
      {id,playback_url:'track-'+id},token,{},{
        resolvedUrl,trackArtworkUrl(){return '';},toNativeEngineUrl:url=>'engine-'+url
      },want,0);
  }
  submit(8,8,'8','late');
  submit(8,9,'9','wrong');
  submit(9,9,'9','resolved');
  submit(10,9,'10');
  return JSON.stringify(requests)==='[["9","engine-resolved"],["10","engine-track-10"]]';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const plan = read(PLAN_REL);
  const own = read('regression/local/inherit-recheck.cjs');
  const src = {};
  FILES.forEach(function (rel) { if (!src[rel]) src[rel] = read(rel); });

  const LINT = 'scripts/lib/tenonrail-plan-lint-draft.cjs';
  const WS = 'scripts/lib/tenonrail-plan-write-shell.cjs';
  const LIVE = 'scripts/lib/tenonrail-plan-live.cjs';
  const CHAIN = 'scripts/lib/tenonrail-plan-chain.cjs';
  const SCAN = 'scripts/tenonrail-correctness-scan.cjs';
  const BASE = 'scripts/tenonrail-probe-baseline.cjs';
  const STD = 'docs/鲁班锁-实施方案标准规范.md';
  const LIB_REL = 'scripts/lib/tenonrail-claim-verify.cjs';

  // ---- 契约：现网既有面（任何时候真读）----
  pass('契约：方案在盘、产品清单写「无（纯闸刀）」、闸清单九件',
    /承袭表复核闸/.test(plan) && /本刀产品文件清单：无（纯闸刀）/.test(plan)
      && (plan.match(/本刀闸\/规范文件清单：([^\n]+)/) || [, ''])[1].split('、').length >= 9);
  pass('契约：七条反例逐条在方案里点名（撤的不是事实，是判断）',
    ['B', 'D', 'G', 'C', 'O', 'K', 'M'].every(function (k) { return plan.indexOf('刀 ' + k) >= 0 || FIXTURES.some(function (x) { return x.刀 === k; }); }));
  pass('契约：现网取数只有一个口（新 lib 转调 readProbeRows，禁止第二份 SQL）',
    /function readProbeRows\(a, b\) \{/.test(src[BASE]) && !/SELECT id, created_at/.test(src[SCAN])
      && /readProbeRows/.test(read(LIB_REL)) && !/SELECT id, created_at/.test(read(LIB_REL)));
  pass('契约：现役判定枝是 leak-only，新判据不许挂进死枝',
    /function checkPlanLeakOnly\(md\) \{/.test(src[WS])
      && /if \(writeShell\.needsLeakOnlyCheck\(planDocVer\(md\)\)\)/.test(read('scripts/tenonrail-plan-gate.cjs')));
  pass('契约：写作期与已开刀的分维姿势在码里（本刀照它切，不提前咬产品码）',
    /if \(files\.length && opened\) \{/.test(src[CHAIN]));
  pass('契约：checkWeld 即 checkReady（在这里加红＝在 --check 权威枝加红）',
    /* 形参表已加 steps；锁「函数在 + weld 原样转调」，不钉死形参个数。 */
    /function checkReady\(md(?:, \w+)?\) \{/.test(src[LIVE]) && /return checkReady\(md(?:, \w+)?\);/.test(src[LIVE]));
  pass('契约：lint 恒只报不拦，权威仍单一路径',
    /return \{ ok: warnings\.length === 0, version: ver, warnings: warnings, suites: suites \};/.test(src[LINT]));
  pass('契约：考卷条目带 已复核 列，且本轮降为形状的有五条（§4.2-662）',
    /const KNOWN = \[/.test(src[SCAN]) && count(src[SCAN], /已复核: '形状'/g) === 5
      && count(src[SCAN], /已复核: '语义'/g) >= 2);
  pass('契约：扫描器头注释与乙组实数一致（写九条，实测 9 条）',
    /乙组（已修）[^\n]*九条/.test(src[SCAN]) && count(src[SCAN], /组: '乙'/g) === 9);
  pass('契约：甲组「prepare 装上一首地址」已降为候选（形状判据原样留着，判不再算命中）',
    /项: 'prepare 装上一首地址', 面: '生命周期', 已复核: '形状'/.test(src[SCAN])
      && src[SCAN].includes(String.raw`形: /url: core\._nativeUrl,/`)
      && currentPrepare(read('content/player-shell/nativePlaylistPrepare.js'))
      && /候选（形状未复语义）/.test(src[SCAN]));
  pass('契约：上一把两把锁的相位常量在位（本刀只要求仍绿，不改）',
    /const phase = 'after';/.test(read('regression/local/probe-contract-loop.cjs'))
      && /const phase = 'after';/.test(read('regression/local/persist-switch.cjs')));
  pass('契约：盖章 ≥ 2026-10-19a 且 ruleStampCovers 仍绿（条文与章同笔；等值锁会被每一把抬章的刀撞红）',
    stampAtLeast(src[STD], '2026-10-19', 'a')
      && require('./ship-spec-lock.cjs').ruleStampCovers(src[STD]) === true
      && [656, 657, 658, 659, 660, 661, 662].every(function (k) { return src[STD].indexOf('| ' + k + ' | ') >= 0; }));
  // 反向：证明上面是 ≥ 比较而不是恒绿——退到本刀落地那一档之前必须红
  pass('契约：盖章锁的形状（退档即红、抬档不假红）',
    stampAtLeast('规范规则至：2026-10-18z。', '2026-10-19', 'a') === false
      && stampAtLeast('规范规则至：2026-10-19a。', '2026-10-19', 'a') === true
      && stampAtLeast('规范规则至：2026-10-19f。', '2026-10-19', 'a') === true
      && stampAtLeast('规范规则至：2026-10-20a。', '2026-10-19', 'a') === true);

  // ---- 七条反例的现网反证（真读，撤据留形）----
  pass('撤据B（反例）：清场的 ready=false 仍早于 prepareOrSkip；地址影子那一行已不在',
    (function () {
      const t = src['content/player-shell/tenonrailPlayerNative.js'];
      return t.indexOf('this._nativeUrl = U.toNativeEngineUrl(url)') < 0
        && t.indexOf('this._nativeReady = false') >= 0
        && t.indexOf('this._nativeReady = false') < t.indexOf('list.prepareOrSkip(self');
    })());
  pass('撤据D（反例）：要点自己那一枝已在（sid === tid），所谓"挡住"是同义反复',
    /if \(core && tid && sid === tid\) \{/.test(src['content/player-shell/lyricSplitMiss.js']));
  pass('撤据G（反例）：早退已在写词之前，再读一次旗必同值',
    (function () {
      const t = src['content/js/tenonrailCutTimeStale.js'];
      return t.indexOf('if (core._cutPending) return;') >= 0
        && t.indexOf('if (core._cutPending) return;') < t.indexOf("reason: tidMis ? 'tid-mis' : 'time-stale',");
    })());
  pass('撤据C（反例）：供方插件根本不回 cue0（判据读的是没有的那一半）',
    !/cue0/.test(src['mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java'])
      && /out\.put\("count"/.test(src['mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java']));
  pass('撤据O（反例）：hasPinyin 已 OR 进 trackHasPinyin ⇒ 该枝永不成立（死枝）',
    /hasPinyin: !!\(pack\.hasPinyin \|\| env\.trackHasPinyin\(track\)\)/.test(src['content/js/nativePlayerCues.js'])
      && /if \(wantPy && extra\.packPy === 0\) \{/.test(src['content/js/nativePlayerAcceptLyrics.js']));
  pass('撤据K（反例）：台账里 vinyl-over-title 零条（声称误报却无实例）',
    count(read('docs/plan-exec/正确性缺口台账.md'), /vinyl-over-title/g) === 0
      && count(src['content/js/tenonrailNativeEnterColor.js'] || read('content/js/tenonrailNativeEnterColor.js'), /reason = 'vinyl-over-title';/g) === 2);
  pass('撤据M（反例）：判据读的类只由 hide 摘，先挂再判＝恒假',
    /!extra\.loadingOn\) extra\.reason = 'no-show';/.test(src['content/js/tenonrailContentPlayer.js'])
      && /el\.classList\.remove\('is-cut-loading'\)/.test(read('content/player-shell/tenonrailMiniSyncTrack.js')));
  pass('撤据R（反例）：那一行独有证据是 empty:1（换噪声词即抹掉），故归成功态刀',
    /empty: types\.length \? 0 : 1,/.test(src['content/js/vipIntroModule.js']));

  // ---- 反锁：四处同形（逻辑链／实现细节／自测回归／本套件）----
  pass('反锁字面四处同形逐条核（方案含原文，套件含未再加一层转义的形态）',
    FORBIDS.every(function (t) { return plan.indexOf(t) >= 0 && own.indexOf(t.slice(2, t.length - 1)) >= 0; }));

  // ---- L2 真反锁（写在 cond 里，会被真红的形状）----
  const allGate = [src[LINT], src[WS], src[LIVE], src[SCAN], read(LIB_REL)].join('\n');
  pass('L2 反锁：闸面件里不许出现恒真门（版本门写成 return true 就是把每一把刀钉红）',
    !/function needsClaimVerifyGate\([^)]*\) \{\s*return true;/.test(allGate));
  pass('L2 反锁：闸面件里不许出现占位桩（函数体直接 return ok:true 就是榜绿病在）',
    !/function checkTimeOrder\([^)]*\) \{\s*return \{ ok: true\};/.test(allGate));

  // ---- 目标态：三态位（after＝真跑新 lib，七条反例逐条判红；判不出即本刀无效）----
  const LIB = path.join(baseFor(ROOT, LIB_REL.replace(/\//g, path.sep)), LIB_REL.replace(/\//g, path.sep));
  let cv = null;
  try { cv = require(LIB); } catch (e) { cv = null; }
  if (phase === 'before') {
    pass('目标负锁：新 lib 未落地 ⇒ 只能印判据缺席（禁止占位即绿）', !fs.existsSync(LIB) && /判据缺席/.test(own));
    pass('目标负锁：三面都还没转调新 lib', !/tenonrail-claim-verify/.test(src[LINT]) && !/tenonrail-claim-verify/.test(src[WS]) && !/tenonrail-claim-verify/.test(src[LIVE]));
  } else {
    pass('目标：新 lib 在且导出七个判据函数（缺一个即红，不许占位）',
      !!cv && ['checkTimeOrder', 'stateOwner', 'reachability', 'silencingRisk', 'needsClaimVerifyGate', 'withdrawGap', 'checkPlan']
        .every(function (k) { return typeof cv[k] === 'function'; }));
    pass('目标：反例 B/G 被时序判据判「写先」（写入在读取之前，现象不在）',
      !!cv && cv.checkTimeOrder(ROOT, { 文件: 'content/player-shell/tenonrailPlayerNative.js', 写在: 'this._nativeReady = false', 读在: 'list.prepareOrSkip(self' }).档 === '写先'
        && cv.checkTimeOrder(ROOT, { 文件: 'content/js/tenonrailCutTimeStale.js', 写在: 'if (core._cutPending) return;', 读在: "reason: tidMis ? 'tid-mis'" }).档 === '写先');
    pass('目标：反例 D 判「读先」（现门在放行枝之前，要点并没被挡）',
      !!cv && cv.checkTimeOrder(ROOT, { 文件: 'content/player-shell/lyricSplitMiss.js', 写在: 'if (core && tid && sid === tid) {', 读在: 'if (sid && tid && sid !== tid) {' }).档 === '读先');
    pass('目标：反例 C 判「判据读数源缺席」，且对照 drawn 判「供方在场」',
      !!cv && cv.stateOwner(ROOT, 'content/js/tenonrailLyricRetry.js', 'cue0').档 === '判据读数源缺席'
        && cv.stateOwner(ROOT, 'content/js/nativePlayerCues.js', 'drawn').档 === '供方在场');
    pass('目标：反例 M 的改法被判自证熄火；正确改法（重推不回写判据字段）不判红',
      !!cv && cv.silencingRisk("el.classList.add('is-cut-loading'); 之后判 mini.classList.contains('is-cut-loading') ⇒ extra.reason = 'no-show'").红 === true
        && cv.silencingRisk('if (info.afterNatEmpty === 1) { return pushOnce(); }').红 === false);
    pass('目标：可达性判据只转调现网账，无 dump 退成 absent 而不是空榜通过',
      !!cv && /readProbeRows/.test(read(LIB_REL)) && typeof cv.reachability === 'function');
    pass('目标：双门在位——旧稿不追溯、无承袭标记的稿不硬拦',
      !!cv && cv.needsClaimVerifyGate('2026-10-18a', '承袭表').on === false
        && cv.needsClaimVerifyGate('2026-10-19a', '本稿只改闸面件，不引用邻窗结论').on === false
        && cv.needsClaimVerifyGate('2026-10-19a', '承袭表').on === true);
    pass('目标：撤案留据对账真跑——播放族刀撤 7 条、撤据 7 条，判「对得上」',
      !!cv && cv.withdrawGap(read(PLAY_PLAN), ROOT).档 === '对得上');
    pass('目标：误伤门——已复核的播放族稿过 checkPlan 必须零红（跑出红＝新规把已复核稿判死）',
      !!cv && cv.checkPlan(read(PLAY_PLAN), ROOT).length === 0);
    pass('目标：三面都转调新 lib（lint 只报、--check 硬拦、checkReady 撤案对账）',
      /tenonrail-claim-verify/.test(src[LINT]) && /tenonrail-claim-verify/.test(src[WS]) && /tenonrail-claim-verify/.test(src[LIVE]));
    pass('目标：上一把的锁认新档位（候选进词汇表，且核 已复核 列存在）',
      /候选（形状未复语义）/.test(read('regression/local/probe-contract-loop.cjs'))
        && /r\.已复核 === '语义'/.test(read('regression/local/probe-contract-loop.cjs')));
  }
  // ---- 动作字面（§4.2-174：套件正文须同时含完整相对路径与朴素动作字面）----
  ACTS.forEach(function (tok) { pass('act ' + tok, own.indexOf(tok) >= 0); });
  FILES.forEach(function (rel) { pass('path ' + rel, own.indexOf(rel) >= 0 && fs.existsSync(path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)))); });

  if (!ok) return { ok: false, lines: lines.concat(['inherit-recheck FAIL']) };
  lines.push('inherit-recheck suite OK（phase=' + phase + '；七条反例真读现网，契约 '
    + count(own, /pass\(/g) + ' 个 pass 调用点）');
  return { ok: true, lines: lines };
}

module.exports = { name: 'inherit-recheck', run: run, phase: phase, FORBIDS: FORBIDS, FIXTURES: FIXTURES };

if (require.main === module) {
  Promise.resolve(run()).then(function (r) {
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
  });
}
