/* 2026-10-29 退役：契约针对历史当轮，现网已演进；按规范 §4.2-671 只标不删体。 */
'use strict';
/**
 * 播放族对齐与入库词收口（承袭表 13 点复核后：落地 8 点／6 件，撤出 7 条）· 预写闸
 * （docs/鲁班锁-播放族对齐与入库词收口实施方案.md，产品刀）
 *
 * 三态：写稿期（phase='before'）目标锁现红——八个旧形都真在码里；
 *   契约锁任何时候真读现网，其中七条是「撤据」：证明 B、D、G、K、M、O、R 撤得对；
 *   落刀后翻 phase='after'（本件现值），同一批断言转正锁，且保持锁（不改的件仍须原样）；
 *   三条契约（空槽读数源／网页表回填点／点播接袋形状）按相位各断一面，两态都真读现网。
 *
 * 活路标改 content/js/tenonrailLyricRetry.js 动作 javaCueN
 * 活路标改 content/js/tenonrailCutAlign.js 动作 noteFlushMiss
 * 活路标改 content/js/tenonrailCutAlign.js 动作 flushAfterAlign
 * 活路标改 content/player-shell/followRead.js 动作 getCues
 * 活路标改 content/js/tenonrailAudioAccess.js 动作 resolveTrackUrl
 * 活路标改 content/js/tenonrailNativeEnterColor.js 动作 yiLine
 * 活路标改 content/js/tenonrailNativeEnterColor.js 动作 label-off-center
 * 活路标改 content/js/native/native-player-bridge.js 动作 tenonrailNativePlayer
 * 活路标改 regression/local/play-family-fixes.cjs 动作 play-family-fixes
 *
 * 反锁镜像（与方案 §逻辑链／§实现细节／§自测回归 逐字节同）：
 *   !/playing && total < 3000/
 *   !/afterNatEmpty: pack\.natEmpty/
 *   !/return Array\.isArray\(list\) \? list : \[\];/
 *   !/bag && bag\.p && !\(playNow && !bag\.fired\)/
 *   !/yiLine\) - 1\.2/
 *   !/getCues\(\)\)\s*return;[\s\S]{0,40}packCueN/
 *   !/hasNp \? 'tag' : 'no-tag'/
 *   !/reason:\s*fromCache \? 'cache' : 'ok'/
 *   !/reason: boot\.npTag \? 'tag' : 'no-tag'/
 *   !/packPy === 0[\s\S]{0,40}cues-missing-py/
 * 防：用短窗藏慢让维修单安静
 * 防：拿不回 cue0 的插件继续当空槽判据
 * 防：跟读换源不判 id（串歌）
 * 防：探针继续拿 1.2 当合同（行为表冻结的是 1.5）
 * 防：换 reason 词抹掉空货架那条唯一证据
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const ROOT = repoRoot();
const PLAN_REL = 'docs/鲁班锁-播放族对齐与入库词收口实施方案.md';
const phase = 'after';

const FORBIDS = [
  "!/playing && total < 3000/",
  "!/afterNatEmpty: pack\\.natEmpty/",
  "!/return Array\\.isArray\\(list\\) \\? list : \\[\\];/",
  "!/bag && bag\\.p && !\\(playNow && !bag\\.fired\\)/",
  "!/yiLine\\) - 1\\.2/",
  "!/getCues\\(\\)\\)\\s*return;[\\s\\S]{0,40}packCueN/",
  "!/hasNp \\? 'tag' : 'no-tag'/",
  "!/reason:\\s*fromCache \\? 'cache' : 'ok'/",
  "!/reason: boot\\.npTag \\? 'tag' : 'no-tag'/",
  "!/packPy === 0[\\s\\S]{0,40}cues-missing-py/",
];
const ACTS = [
  'javaCueN', 'readUi', 'noteFlushMiss', 'packCueN', 'flushAfterAlign', 'pushWantCue',
  'cues', 'getCues', 'resolveTrackUrl', 'bag.p', 'yiLine', 'label-off-center', 'playing',
  'tenonrailNativePlayer', 'fromCache', 'play-family-fixes', 'acceptOnce', 'npTag',
  '判据缺席', '撤据',
];
const FILES = [
  'content/js/tenonrailLyricRetry.js', 'content/js/tenonrailCutAlign.js', 'content/player-shell/followRead.js',
  'content/js/tenonrailAudioAccess.js', 'content/js/tenonrailNativeEnterColor.js',
  'content/js/native/native-player-bridge.js',
  'content/js/nativePlayCuePack.js', 'content/js/nativePlayerCues.js', 'content/js/tenonrailNativeApp.js',
  'content/js/tenonrailContentPlayer.js', 'content/js/nativePlayerAcceptLyrics.js', 'content/js/vipIntroModule.js',
  'content/player-shell/nativePlaylistPrepare.js', 'content/player-shell/lyricSplitMiss.js',
  'content/js/tenonrailCutTimeStale.js', 'content/player-shell/tenonrailPlayerNative.js',
  'content/js/tenonrailNextLaneClear.js', 'content/player-shell/tenonrailMiniSyncTrack.js',
  'content/player-shell/tenonrailPlayerSyncLyrics.js',
  'content/js/tenonrailNativeEnterColor.js', 'content/js/nativePlayDiagProbe.js', 'content/js/tenonrailPlayWorkSettle.js',
  'content/version.php', 'docs/鲁班锁-行为表.md', 'docs/plan-exec/正确性缺口台账.md',
  'regression/locks/player-native-debt.cjs',
  'mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java',
  'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java',
  'regression/local/play-family-fixes.cjs', PLAN_REL,
];

function read(rel) {
  const abs = path.join(baseFor(ROOT, String(rel).replace(/\//g, path.sep)), String(rel).replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}
function count(src, re) { return (String(src).match(re) || []).length; }

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const plan = read(PLAN_REL);
  const own = read('regression/local/play-family-fixes.cjs');
  const src = {};
  FILES.forEach(function (rel) { if (!src[rel]) src[rel] = read(rel); });

  const RETRY = 'content/js/tenonrailLyricRetry.js';
  const ALIGN = 'content/js/tenonrailCutAlign.js';
  const FOLLOW = 'content/player-shell/followRead.js';
  const ACCESS = 'content/js/tenonrailAudioAccess.js';
  const COLOR = 'content/js/tenonrailNativeEnterColor.js';
  const BRIDGE = 'content/js/native/native-player-bridge.js';
  const JAVA_READY = 'mobile/android/app/src/main/java/com/your-project/app/SdyPluginReady.java';
  const JAVA_UI = 'mobile/android/app/src/main/java/com/your-project/app/PlayerUiPlugin.java';

  // ---- 契约：现网既有面 + 七条撤据（任何时候真读，不写死结论）----
  pass('契约：方案在盘且产品清单点名 6 个件（八点／六件）',
    /播放族对齐与入库词收口/.test(plan)
      && (plan.match(/本刀产品文件清单：([^\n]+)/) || [, ''])[1].split('、').length === 6);
  pass('契约：撤出的七条在方案里逐条点名（防下一任照 13 点落刀）',
    /刀 B 撤/.test(plan) && /刀 D 撤/.test(plan) && /刀 G 撤/.test(plan)
      && /刀 K 撤/.test(plan) && /刀 M 撤/.test(plan) && /刀 O 撤/.test(plan) && /刀 R 撤/.test(plan));

  pass('撤据B：地址影子不再写在 prepare 前，插件仍收到本首 prepUrl',
    src['content/player-shell/tenonrailPlayerNative.js'].indexOf('this._nativeUrl = U.toNativeEngineUrl(url)') < 0
      && /url: prepUrl,/.test(src['content/player-shell/nativePlaylistPrepare.js'])
      && src['content/player-shell/tenonrailPlayerNative.js'].indexOf('list.prepareOrSkip(self') >= 0);
  pass('撤据D：要点自己已走 flushAfterAlign（sid === tid 那一枝在码里）',
    /if \(core && tid && sid === tid\) \{/.test(src['content/player-shell/lyricSplitMiss.js'])
      && /if \(sid && tid && sid !== tid\) \{/.test(src['content/player-shell/lyricSplitMiss.js']));
  pass('撤据G：_cutPending 早退已在接受之前，再读一次必同值',
    src['content/js/tenonrailCutTimeStale.js'].indexOf('if (core._cutPending) return;') >= 0
      && src['content/js/tenonrailCutTimeStale.js'].indexOf('if (core._cutPending) return;')
        < src['content/js/tenonrailCutTimeStale.js'].indexOf("reason: tidMis ? 'tid-mis' : 'time-stale',"));
  pass('撤据K：vinyl-over-title 在台账里零条（前提无计数支撑）',
    count(src['docs/plan-exec/正确性缺口台账.md'], /vinyl-over-title/g) === 0
      && count(src[COLOR], /reason = 'vinyl-over-title';/g) === 2);
  pass('撤据M：no-show 的判据就是「没挂圈」，先挂再判＝恒假；摘类只在 playing===true',
    /!extra\.loadingOn\) extra\.reason = 'no-show';/.test(src['content/js/tenonrailContentPlayer.js'])
      && /playing === true && global\.SdyMiniSyncTrack\)\s*global\.SdyMiniSyncTrack\.hide\(\)/.test(src['content/js/tenonrailContentPlayer.js'])
      && /el\.classList\.remove\('is-cut-loading'\)/.test(src['content/player-shell/tenonrailMiniSyncTrack.js']));
  pass('撤据O：hasPinyin 已 OR 进 trackHasPinyin ⇒ wantPy && packPy===0 是死枝',
    /hasPinyin: !!\(pack\.hasPinyin \|\| env\.trackHasPinyin\(track\)\)/.test(src['content/js/nativePlayerCues.js'])
      && /if \(wantPy && extra\.packPy === 0\) \{/.test(src['content/js/nativePlayerAcceptLyrics.js']));
  pass('撤据R：那一行的独有证据是 empty:1（空货架），换 ok 即抹掉',
    /empty: types\.length \? 0 : 1,/.test(src['content/js/vipIntroModule.js'])
      && /reason: fromCache \? 'cache' : 'net',/.test(src['content/js/vipIntroModule.js']));

  pass('契约：空槽判据读的是不回 cue0 的那个插件（Java 侧真读）',
    /out\.put\("trackId"/.test(src[JAVA_READY]) && !/cue0/.test(src[JAVA_READY]) && !/lyricsCount/.test(src[JAVA_READY]));
  pass('契约：权威读数在另一个插件里且已到手（count/drawn）',
    /out\.put\("count"/.test(src[JAVA_UI]) && /out\.put\("drawn"/.test(src[JAVA_UI])
      && /getLyricsState/.test(src[RETRY]));
  pass(phase === 'before'
    ? '契约：afterNatEmpty 建在 cuePack 的读数上（本刀要改的那一行）'
    : '契约：afterNatEmpty 已改读权威回表（cuePack 那个旧形不在）',
    phase === 'before'
      ? /afterNatEmpty: pack\.natEmpty != null \? pack\.natEmpty : -1,/.test(src[RETRY])
      : !/afterNatEmpty: pack\.natEmpty/.test(src[RETRY]) && /ls && ls\.count != null/.test(src[RETRY]));
  pass('契约：网页表清空点仍只有一处（tenonrailNextLaneClear），对齐路径的 setTrack 按相位数',
    /fv\.lyrics\.setTrack\(/.test(src['content/js/tenonrailNextLaneClear.js'])
      && /setTrack\(src\)/.test(src['content/player-shell/tenonrailPlayerSyncLyrics.js'])
      && (phase === 'before'
        ? !/setTrack/.test(src[ALIGN])
        : /fv\.lyrics\.setTrack\(src\)/.test(src[ALIGN])));
  pass('契约：跟读只有一个来源，空即罢',
    /var list = getCues\(\);/.test(src[FOLLOW]));
  pass(phase === 'before'
    ? '契约：点播把在飞袋甩开另开一次（今天的形状）'
    : '契约：点播接上在飞袋且保留退路（resolveFresh 是本件具名函数）',
    phase === 'before'
      ? /if \(bag && bag\.p && !\(playNow && !bag\.fired\)\) \{/.test(src[ACCESS])
      : /if \(bag && bag\.p && \(playNow && !bag\.fired\)\) \{/.test(src[ACCESS])
        && /function resolveFresh\(track, key, lo\)/.test(src[ACCESS]));
  pass('契约：行为表同时冻结译文 1.5 与拼音 1.2（合同源，本刀不迁就代码）',
    /行高 1\.5/.test(src['docs/鲁班锁-行为表.md']) && /行高 1\.2/.test(src['docs/鲁班锁-行为表.md']));
  pass('契约：yi-line-not-12 的词序锁仍在（本刀只改常数不改词）',
    /yi-not-700\[\\s\\S\]\*yi-line-not-12/.test(src['regression/locks/player-native-debt.cjs']));
  pass('契约：挂载探针只认单文件名，线上出口是合并包 list',
    /raw\.indexOf\('tenonrailNativePlayer'\)/.test(src[BRIDGE])
      && /serve-bundle\.php\?list=/.test(src['content/version.php']));
  const SELFCHECK = /env\.acceptOnce\('native-skin\.bg', \{\s*\r?\n\s*reason: reason,/g;
  pass('契约：自检族同型枝按实测算（label 两处赋值、自检载荷两处；acceptOnce 共四处）',
    count(src[COLOR], /reason = 'label-off-center';/g) === 2
      && count(src[COLOR], SELFCHECK) === 2
      && count(src[COLOR], /env\.acceptOnce\('native-skin\.bg'/g) === 4);
  pass('契约：上一把四道保持门都还在（本刀不得挪走）',
    /_bufNoted/.test(src['content/js/nativePlayDiagProbe.js'])
      && /_cutPending/.test(src['content/js/tenonrailCutTimeStale.js'])
      && /cutN/.test(src['content/js/tenonrailPlayWorkSettle.js'])
      && /!\(st\.playing\)/.test(src[COLOR]));
  pass('契约：本刀不碰崩溃门、首页幻灯与 Java（文件面互斥）',
    !/tenonrailCrashLog\.js/.test((plan.match(/本刀产品文件清单：([^\n]+)/) || [, ''])[1])
      && !/home-slideshow\.js/.test((plan.match(/本刀产品文件清单：([^\n]+)/) || [, ''])[1])
      && !/\.java/.test((plan.match(/本刀产品文件清单：([^\n]+)/) || [, ''])[1]));

  // ---- 反锁：任何时候都不许在产品件里出现这些走法 ----
  pass('反锁字面四处同形（逻辑链／实现细节／自测回归／本套件）逐条核',
    FORBIDS.every(function (t) { return plan.indexOf(t) >= 0 && own.indexOf(t.slice(2, t.length - 1)) >= 0; }));

  // ---- 保持锁：撤出的件与消费方，两态都必须原样 ----
  pass('保持：消费方 reason 行一字不动（no-tag/tag 语义不许被换词盖住）',
    /reason: boot\.npTag \? 'tag' : 'no-tag',/.test(src['content/js/tenonrailNativeApp.js']));
  pass('保持：两处挂载宣告载荷（reason 为 color/image 本身）本刀不动',
    /reason: 'color',/.test(src[COLOR]) && /reason: 'image',/.test(src[COLOR]));
  pass('保持：cuePack 的同一误读本刀不动（只改 uiAfterPush）',
    /var nat = st\.cue0 \? String\(st\.cue0\)\.slice\(0, 12\) : '';/.test(src['content/js/nativePlayCuePack.js']));

  // ---- 目标态：三态位 ----
  const TARGETS = [
    ['C1 空槽判据仍建在不回 cue0 的读数上', RETRY, /afterNatEmpty: pack\.natEmpty/],
    ['C2 表空判定恒真就记账（无重推预算）', ALIGN, /if \(!ok && packCueN >= 1 && tid === want\) \{/],
    ['E1 对齐后无人回填网页表', ALIGN, /function refillWeb/],
    ['E2 跟读只有一个来源，空即罢', FOLLOW, /return Array\.isArray\(list\) \? list : \[\];/],
    ['F 点播甩开在飞袋', ACCESS, /if \(bag && bag\.p && !\(playNow && !bag\.fired\)\) \{/],
    ['J 行高仍拿 1.2 对表上 1.5', COLOR, /st\.yiLine\) - 1\.2/],
    ['I1 两枝自检载荷都无枝号（54 条无法归因）', COLOR, /bgBranch/],
    ['Q1 挂载探针不认合并包', BRIDGE, /list=js-02-native-player/],
  ];
  if (phase === 'before') {
    pass('目标：八点旧形仍在（C、E、F、J、I、Q 各点＝本刀未开工）',
      /afterNatEmpty: pack\.natEmpty/.test(src[RETRY])
        && /if \(!ok && packCueN >= 1 && tid === want\) \{/.test(src[ALIGN])
        && !/function refillWeb/.test(src[ALIGN])
        && /return Array\.isArray\(list\) \? list : \[\];/.test(src[FOLLOW])
        && /if \(bag && bag\.p && !\(playNow && !bag\.fired\)\) \{/.test(src[ACCESS])
        && /st\.yiLine\) - 1\.2/.test(src[COLOR])
        && count(src[COLOR], /bgBranch/g) === 0
        && !/list=js-02-native-player/.test(src[BRIDGE]));
  } else {
    pass('目标：C1 空槽改读权威回表（旧形必须消失）',
      !/afterNatEmpty: pack\.natEmpty/.test(src[RETRY]) && /ls && ls\.count != null/.test(src[RETRY]));
    pass('目标：C2 只在真表空时重推一次（预算参数在码里）',
      /verifyNatLanded\(core, want, packCueN, 1\)/.test(src[ALIGN]));
    pass('目标：E1 对齐真成功后回填网页表（两处：定义与调用）',
      /function refillWeb/.test(src[ALIGN]) && /refillWeb\(\)/.test(src[ALIGN]) && /fv\.lyrics\.setTrack\(src\)/.test(src[ALIGN]));
    pass('目标：E2 跟读补源带要点 id 门',
      !/return Array\.isArray\(list\) \? list : \[\];/.test(src[FOLLOW])
        && /_loadWantId/.test(src[FOLLOW]) && /cuesFromWantPack/.test(src[FOLLOW]));
    pass('目标：F 接上在飞袋且保留退路',
      !/if \(bag && bag\.p && !\(playNow && !bag\.fired\)\) \{/.test(src[ACCESS])
        && /resolveFresh/.test(src[ACCESS]));
    pass('目标：J 基准取行为表 1.5 且词不改',
      !/st\.yiLine\) - 1\.2/.test(src[COLOR]) && /st\.yiLine\) - 1\.5/.test(src[COLOR])
        && /reason = 'yi-line-not-12';/.test(src[COLOR]));
    pass('目标：I1 两处自检载荷都带归因（两处挂载宣告不带）且第一枝门未挪、第二枝未加门',
      count(src[COLOR], /bgBranch/g) === 2 && count(src[COLOR], /playing: st\.playing \? 1 : 0/g) === 2
        && count(src[COLOR], /bgBranch: 'selfcheck-(color|image)'/g) === 2
        && count(src[COLOR], /!\(st\.playing\)/g) === 1
        && count(src[COLOR], /reason: 'color',\s*\r?\n\s*playing:/g) === 0
        && count(src[COLOR], /reason: 'image',\s*\r?\n\s*playing:/g) === 0);
    pass('目标：Q1 合并包也算挂上', /list=js-02-native-player/.test(src[BRIDGE]));
  }

  // ---- 动作字面（§4.2-174：套件正文须同时含完整相对路径与朴素动作字面）----
  ACTS.forEach(function (tok) { pass('act ' + tok, own.indexOf(tok) >= 0); });
  FILES.forEach(function (rel) { pass('path ' + rel, own.indexOf(rel) >= 0 && fs.existsSync(path.join(ROOT, rel.replace(/\//g, path.sep)))); });

  if (!ok) return { ok: false, lines: lines.concat(['play-family-fixes FAIL']) };
  lines.push('play-family-fixes suite OK（八点／六件，七条撤据真读现网；同型实测 label 赋值 '
    + count(src[COLOR], /reason = 'label-off-center';/g) + ' 处、载荷 '
    + count(src[COLOR], /env\.acceptOnce\('native-skin\.bg'/g)
    + ' 处，其中自检载荷 ' + count(src[COLOR], SELFCHECK) + ' 处）');
  return { ok: true, lines: lines };
}

module.exports = { name: 'play-family-fixes', run: run, phase: phase, FORBIDS: FORBIDS, DEFECT_COUNT: 8 };

if (require.main === module) {
  Promise.resolve(run()).then(function (r) {
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
  });
}
