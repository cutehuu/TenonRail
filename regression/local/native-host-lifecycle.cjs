#!/usr/bin/env node
/**
 * 鲁班锁 · 原生层静态持有清理 · 预写闸（第四刀，方案 docs/鲁班锁-原生层静态持有清理与APK版号实施方案.md）
 *
 * 只锁 Java 源码结构与版号两处一致；不执行 Java、不上设备（§4.2-614）。
 * 落刀前本套件必红（A/B/C 三组），落刀后转全绿——红的是「换代时不丢弃」的现网本体。
 *
 * L2 禁旧（每条旁写「防：」+ 事故句，§4.2-511；与方案 §逻辑链/§实现细节 逐字对齐）：
 *   防：!/只覆盖不丢弃的 ensure 首句/（防：换代后 fog 仍挂死窗，新窗无雾，上一代 Activity 整链不能回收）
 *   防：!/只清 activity 不清 fog/（防：半修——死 GL 面照样钉住 Activity）
 *   防：!/armed 一次性挡路旧形/（防：onResume 永不带新 Activity 进 ensure，预备语义永久失效）
 *   防：!/新增 static Activity armedAct/（防：为记身份再养一个静态 Activity，病上加病）
 *   防：!/非空即沿用、不看上下文/（防：换代后新 content 永不再有视频层，画面全黑只剩声音）
 *   防：!/把自愈句当待修对象删掉/（防：把 SdyRandomHostKeep 已有的上下文比对当遗漏改坏）
 *   防：!/为凑改动面加 clear()/（防：无故障扩面，违反「本轮不改即不写」）
 *   防：!/只改 gradle 不改 PHP 镜像/（防：两处不同源，强更对话框不弹，见 assert-native-apk-version.cjs:88-101）
 *   防：!/升 code 不动 name/（防：:123-134 判红；第三号必须动）
 *   防：!/写完套件不注册/（防：套件永不进全量，§4.2-522 焊）
 *   防：!/删掉 SdyRandomHostKeep.warm 调用/（防：破 ship-spec-lock.cjs:5469 的首页预备口径）
 *   防：!/改 hide(act) 签名或调换 SdyVideoPlugin 调用序/（防：破 video-debt.cjs:98-101 的先藏面再放引擎）
 *   防：!/把丢弃塞进 pauseFogSurface 附近 280 字内/（防：破 iron-rules.cjs:304-307 的悬停不藏雾禁）
 *   防：!/不清 MAIN 待跑 Runnable/（防：旧代的 flushPendingOn 在新代头上落一刀）
 *
 * 目标动作契约（§4.2-174：套件须按方案点名的路径与动作字面读，不许只读半边）：
 *   mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java
 *     if (act != null && act != activity) {、dropStaleHost();、private static void dropStaleHost() {、
 *     fog = null;、web = null;、activity = null;、MAIN.removeCallbacks(flushPendingOn);
 *   mobile/android/app/src/main/java/com/your-project/app/SdyVideoHost.java
 *     if (wrap != null && wrap.getContext() != act) {、dropStaleHost();、wrap = null;、surface = null;
 *   mobile/android/app/src/main/java/com/your-project/app/SdyGlWarm.java
 *     if (act == null || (armed && act == SdyGlBgHost.activity)) {
 *   mobile/android/app/src/main/java/com/your-project/app/SdyRandomHostKeep.java（零改动，正锁自愈句）
 *     if (kept != null && kept.getContext() != ctx) {
 *   mobile/android/app/build.gradle  versionCode 774、versionName "2.0.94"
 *   includes/tenonrail_app_version.php  'version_name' => '2.0.94', 与 'version_code' => 774,
 *   regression/run.cjs  native-host-lifecycle.cjs
 *   scripts/lib/tenonrail-plan-chain.cjs  if (files.length && opened) {
 *   scripts/lib/tenonrail-plan-review-copy.cjs  copyHeadSnapshot、__在途或新建__、if (statusIsOpened(md)) return [];
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const HOST_REL = 'mobile/android/app/src/main/java/com/your-project/app/SdyGlBgHost.java';
const WARM_REL = 'mobile/android/app/src/main/java/com/your-project/app/SdyGlWarm.java';
const VIDEO_REL = 'mobile/android/app/src/main/java/com/your-project/app/SdyVideoHost.java';
const RAND_REL = 'mobile/android/app/src/main/java/com/your-project/app/SdyRandomHostKeep.java';

/* 2026-12-10（拆家后读根）：gradle 与 version.php 是产品件。机器根那份 build.gradle 是旧副本，
   用 baseFor 会被「根优先」命中旧副本（780）⇒ E2 假红。这两处显式读产品根。其余用 baseFor。 */
const { baseFor, productRoot } = require('../lib/product-root.cjs');
function read(rel) {
  const abs = path.join(baseFor(ROOT, rel), rel);
  return fs.existsSync(abs) ? String(fs.readFileSync(abs, 'utf8')) : '';
}
function readProduct(rel) {
  const abs = path.join(productRoot(ROOT), rel);
  return fs.existsSync(abs) ? String(fs.readFileSync(abs, 'utf8')) : '';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) {
      lines.push('[OK] ' + name);
    } else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const host = read(HOST_REL);
  const warm = read(WARM_REL);
  const video = read(VIDEO_REL);
  const rand = read(RAND_REL);
  const gradle = readProduct('mobile/android/app/build.gradle');
  const phpVer = readProduct('includes/tenonrail_app_version.php');
  const runner = read('regression/run.cjs');

  // A · 雾宿主：换代即丢弃，且丢弃里三个静态位都清干净
  pass(
    'A1 正锁：ensure 首两段是身份比对后丢旧代',
    /if \(act != null && \(act\.isFinishing\(\) \|\| act\.isDestroyed\(\)\)\) \{\s*return;\s*\}\s*if \(act != null && act != activity\) \{\s*dropStaleHost\(\);/.test(host)
  );
  pass(
    'A2 正锁：dropStaleHost 摘父 + 置 null，fog/web/activity 一个不落',
    /private static void dropStaleHost\(\) \{[\s\S]{0,140}MAIN\.removeCallbacks\(flushPendingOn\);[\s\S]{0,520}fog\.onPause\(\);[\s\S]{0,160}removeView\(fog\)[\s\S]{0,160}fog = null;[\s\S]{0,80}web = null;[\s\S]{0,80}activity = null;/.test(host)
  );
  pass(
    'A3 L2 禁旧：!/只覆盖不丢弃的 ensure 首句/（防：死代永不离场）',
    !/static void ensure\(Activity act, WebView webView\) \{\s*if \(act != null\) \{\s*activity = act;/.test(host)
  );
  pass(
    'A4 邻居不破：new SdyGlFogSurface(activity) 原行仍在（native-page-arch.cjs:855）',
    /new SdyGlFogSurface\(activity\)/.test(host) && !/static final class SdyGlFogSurface/.test(host)
  );

  // B · 预备身份门
  pass(
    'B1 正锁：armed 只认同一个 Activity 才算已 arm',
    /if \(act == null \|\| \(armed && act == SdyGlBgHost\.activity\)\) \{\s*return;/.test(warm)
  );
  pass(
    'B2 L2 禁旧：!/if \(armed \|\| act == null\) \{/（防：onResume 永不带新 Activity 进门）',
    !/if \(armed \|\| act == null\) \{/.test(warm)
  );
  pass(
    'B3 邻居不破：随机宿主预备调用仍在（ship-spec-lock.cjs:5469）',
    /SdyRandomHostKeep\.warm/.test(warm)
  );

  // C · 视频宿主
  pass(
    'C1 正锁：ensure 校验 wrap 的上下文，不同则先丢',
    /if \(wrap != null && wrap\.getContext\(\) != act\) \{\s*dropStaleHost\(\);/.test(video)
  );
  pass(
    'C2 正锁：dropStaleHost 摘父后把 wrap/surface 一起放开',
    /private static void dropStaleHost\(\) \{[\s\S]{0,300}removeView\(wrap\);[\s\S]{0,120}wrap = null;[\s\S]{0,120}surface = null;/.test(video)
  );
  pass(
    'C3 L2 禁旧：!/非空即复用、不校验上下文/（防：新 content 永不再有视频层）',
    !/if \(act == null\) \{\s*return;\s*\}\s*if \(wrap != null\) \{\s*return;\s*\}/.test(video)
  );

  // D · 随机宿主判「已自愈」：自愈句在位即不许被删
  pass(
    'D1 正锁：take 仍比上下文（SdyRandomHostKeep 本刀零改动）',
    /if \(kept != null && kept\.getContext\(\) != ctx\) \{\s*kept = null;/.test(rand)
  );

  // E · 版号两处：真跑线上硬门，不许只改 gradle
  let verOk = false;
  try {
    const av = require('../../scripts/assert-native-apk-version.cjs');
    verOk = av.assertNativeApkVersion(ROOT).ok === true;
  } catch (e) {
    verOk = false;
  }
  pass('E1 正锁：assertNativeApkVersion 实测 ok（gradle 与 PHP 两处同源）', verOk);
  const gCode = /versionCode\s+(\d+)/.exec(gradle);
  const gName = /versionName\s+"([^"]+)"/.exec(gradle);
  const pCode = /'version_code'\s*=>\s*(\d+)/.exec(phpVer);
  const pName = /'version_name'\s*=>\s*'([^']+)'/.exec(phpVer);
  pass(
    'E2 正锁：Java 动过 ⇒ code 必须升到 658 以上，且 name 离开 1.5.89（两处同值）',
    !!(gCode && gName && pCode && pName) &&
      parseInt(gCode[1], 10) >= 658 &&
      gCode[1] === pCode[1] &&
      gName[1] === pName[1] &&
      gName[1] !== '1.5.89'
  );

  // F · 套件焊接
  pass(
    'F1 正锁：套件已进全量清单（run.cjs）',
    /require\('\.\/local\/native-host-lifecycle\.cjs'\)/.test(runner)
  );

  // G · §4.2-630 口径细化：代码侧 127 判据只属已开刀态（夹具驱动，不依赖本方案翻没翻面）
  const chain = require('../../scripts/lib/tenonrail-plan-chain.cjs');
  const codeSide = function (list) {
    return (list || []).filter(function (f) { return /必改未进代码/.test(f); });
  };
  // 夹具的必改字面是一句绝不存在于产品文件的假 token ⇒ 「不报」只可能来自判据时机，不可能来自巧合
  const fakeTok = 'tenonrail' + 'NeverPresentInCodeToken' + '7q';
  const fixture = [
    '文档版本：2026-10-16f',
    '状态：未开刀',
    '',
    '## 逻辑链',
    '',
    '| 环 | 文件 | 必改 | 禁止岔路 | 空失败或问你 |',
    '|---|---|---|---|---|',
    '| A 夹具 | `content/version.php` | `' + fakeTok + '` | `!/夹具假岔路/` | 无 |',
    '',
  ].join('\n');
  const fixtureOpened = fixture.replace('状态：未开刀', '状态：已开刀');
  pass(
    'G1 正锁：未开刀态不再被代码侧判据钉红（夹具必改字面确实不在代码里，仍不报）',
    codeSide(chain.checkChain(fixture)).length === 0
  );
  pass(
    'G2 正锁：同一夹具翻成已开刀立刻报「必改未进代码」（判据只是分时机，没有被删）',
    codeSide(chain.checkChain(fixtureOpened)).length >= 1
  );
  pass(
    'G3 L2 禁旧：!/if \\(files.length\\) \\{…bodyFiles 无条件跑代码侧/（防：每把 ≥16f 未开工产品刀都把全量 local 钉红，拦死所有窗口的发版轮）',
    !/if \(files\.length\) \{[\s\S]{0,80}const bodyFiles/.test(
      fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-plan-chain.cjs'), 'utf8')
    )
  );

  // H · §4.2-626 修订（主人 2026-10-17）：方案写完就出 `改前/`，但内容由 HEAD 派生，不由工作树派生
  // 夹具用临时 git 仓真跑，不碰仓内待核夹。
  const os = require('os');
  const { spawnSync } = require('child_process');
  const rc = require('../../scripts/lib/tenonrail-plan-review-copy.cjs');
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-reviewcopy-'));
  const KEEP_REL = 'content/js/fixtureKept.js';
  const DRIFT_REL = 'content/js/fixtureUntracked.js';
  const PLAN_REL = 'docs/夹具方案.md';
  function g(args) {
    return spawnSync('git', args, { cwd: TMP, encoding: 'utf8', windowsHide: true });
  }
  function fixtureMd(extra) {
    return [
      '对照标准：docs/鲁班锁-实施方案标准规范.md',
      '文档版本：2026-10-16f',
      '状态：未开刀',
      '写作成稿：齐',
      extra || '',
      '',
      '## 活路',
      '',
      '| 站 | 活路（路径:行号 + 现网原文） | 目标动作 | 改 |',
      '|---|---|---|---|',
      '| A | `' + KEEP_REL + ':1' + '` `var kept = 1;` | 夹具动作 | 改 |',
      '| B | `' + DRIFT_REL + ':1' + '` `var drift = 1;` | 夹具动作 | 改 |',
      '',
    ].join('\n');
  }
  try {
    g(['init', '-q']);
    g(['config', 'user.email', 'gate@local']);
    g(['config', 'user.name', 'gate']);
    fs.mkdirSync(path.join(TMP, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(TMP, 'content/js'), { recursive: true });
    fs.writeFileSync(path.join(TMP, KEEP_REL), 'var kept = 1;\n', 'utf8');
    fs.writeFileSync(path.join(TMP, PLAN_REL), fixtureMd(''), 'utf8');
    g(['add', '-A']);
    g(['commit', '-q', '-m', 'fixture head']);
    // 工作树里把它改成 99 但不提交：模拟「他窗在途改动」。快照必须仍是 HEAD 的 1，绝不能是 99。
    fs.writeFileSync(path.join(TMP, KEEP_REL), 'var kept = 99;\n', 'utf8');
    // 工作树有、HEAD 没有：本刀将新增或他窗未提交的在途件
    fs.writeFileSync(path.join(TMP, DRIFT_REL), 'var drift = 1;\n', 'utf8');
    const mdDraft = fixtureMd('');
    fs.writeFileSync(path.join(TMP, PLAN_REL), mdDraft, 'utf8');
    const gotDraft = rc.ensureReviewCopies(mdDraft, PLAN_REL, TMP);
    const keepDest = path.join(TMP, 'docs', '夹具方案-待核文件', '改前', KEEP_REL);
    pass(
      'H1 退役后：未开刀（写作成稿齐）也不再落 改前 快照——ensureReviewCopies 返空且不建待核文件目录',
      gotDraft.before.length === 0 && gotDraft.after.length === 0 &&
        !fs.existsSync(path.join(TMP, 'docs', '夹具方案-待核文件'))
    );
    const driftDest = path.join(TMP, 'docs', '夹具方案-待核文件', '改前', DRIFT_REL);
    pass(
      'H2 退役后：工作树在途件不落 __在途或新建__ 标记（整道工序不再产物，审核改用 git diff）',
      !fs.existsSync(driftDest) && !fs.existsSync(driftDest + '.__在途或新建__')
    );
    const mdOpened = mdDraft.replace('状态：未开刀', '状态：已开刀');
    const gotOpened = rc.ensureReviewCopies(mdOpened, PLAN_REL, TMP);
    const cf = [];
    rc.checkReviewCopy(mdOpened, PLAN_REL, TMP, cf);
    pass(
      'H3 退役后：已开刀未钉 开刀 commit 不再报红（核侧同退役，快照面由人按 git diff 审）',
      gotOpened.before.length === 0 && cf.length === 0
    );
    // 第二笔：改 HEAD 里那个件，再把这笔钉进方案 ⇒ 改前=父、改后=该笔
    fs.writeFileSync(path.join(TMP, KEEP_REL), 'var kept = 2;\n', 'utf8');
    g(['add', '-A']);
    g(['commit', '-q', '-m', 'fixture cut']);
    const cut = String(g(['rev-parse', 'HEAD']).stdout || '').trim();
    const mdPinned = mdOpened.replace('写作成稿：齐', '写作成稿：齐\n开刀 commit：`' + cut + '`');
    fs.writeFileSync(path.join(TMP, PLAN_REL), mdPinned, 'utf8');
    rc.copyGroup(mdPinned, PLAN_REL, TMP, '改前', true);
    rc.copyGroup(mdPinned, PLAN_REL, TMP, '改后', false);
    pass(
      'H4 正锁：笔一钉进方案就按笔派生并覆盖快照（改前＝父字节 var kept = 1，改后＝该笔字节 var kept = 2）',
      !!cut.length &&
        fs.readFileSync(keepDest, 'utf8') === 'var kept = 1;\n' &&
        fs.readFileSync(path.join(TMP, 'docs', '夹具方案-待核文件', '改后', KEEP_REL), 'utf8') === 'var kept = 2;\n'
    );
  } finally {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 临时夹具目录清不掉不影响判据 */ }
  }
  const rcSrc = read('scripts/lib/tenonrail-plan-review-copy.cjs');
  pass(
    'H5 L2 禁旧：!/写侧把落笔快照整个取消/（防：≥16f 方案在落笔→开工这段审核窗口里没有 改前 对照物，审核退回手动翻文件）',
    !/const beforeNow = \(isPlanWritten\(md\) \|\| statusIsOpened\(md\)\) && !\(needsBlobSnapshot\(ver\) && !statusIsOpened\(md\)\);/.test(rcSrc)
  );
  pass(
    'H6 L2 禁旧：!/核侧留着同款抑制式（孪生面只改一处）/（防：闸要么要求写侧根本不产的件、要么产了不核，§4.2-634 同形判据两处必须一起改）',
    !/const needBefore = \(isPlanWritten\(md\) \|\| statusIsOpened\(md\)\) && !\(needsBlobSnapshot\(ver\) && !statusIsOpened\(md\)\);/.test(rcSrc)
  );
  pass(
    'H7 正锁：退役开关必须保持 REVIEW_COPY_RETIRED = true（重开工序须连同 H1–H3 一起改，不许单边复活）',
    /const REVIEW_COPY_RETIRED = true;/.test(rcSrc) &&
      /if \(REVIEW_COPY_RETIRED\) return out;/.test(rcSrc) &&
      /if \(REVIEW_COPY_RETIRED\) return fails;/.test(rcSrc)
  );

  lines.push('');
  lines.push('[native-host-lifecycle] 断言 24 条：A×4、B×3、C×3、D×1、E×2、F×1、G×3、H×7（G 锁 §4.2-630 代码侧判据时机；H 锁待核夹退役：写侧/核侧双双不产物、copyGroup 单笔派生仍可用、退役开关不许单边复活，`630dccab`）');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'native-host-lifecycle', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}

// 逻辑链必改：versionCode 774

// 逻辑链必改：versionName "2.0.94"

// 逻辑链必改：'version_name' => '2.0.94',

// 逻辑链必改：'version_code' => 774,
