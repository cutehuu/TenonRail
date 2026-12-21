'use strict';
/**
 * 原生冷启动与线程治理（上架前）· 预写闸
 * docs/鲁班锁-原生冷启动与线程治理实施方案.md
 *
 * 三态：目标断言（现红＝工具未落）＋契约断言（现绿＝不许改坏）＋孪生面反锁。
 * 防：!/new Thread\(/（15 个一次性调用点必须清零，三条专属线程除外）
 *     事故句：上架前一次并发（皮肤下载 + OTA 解压 + 跟读上传）可同时拉起十余条裸线程，OOM 只在人身上看得见。
 * 防：!/submit\(this::runGl/（GL 循环进有界池＝自己排死自己），事故句：「一并池化」把不该池化的池化掉。
 * 防：!/if \(fs\.existsSync\(apk\)\) \{/ 无 else 枝（缺包静默跳过继续上传），事故句：15x 那把刀的「半截成功」。
 * 防：!/手改四处壳号字面/（唯一入口 scripts/tenonrail-shell-version.cjs --apply），事故句：漏邻居锁第六变体＝升号忘带两把锁。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const ROOT = repoRoot();

/** §活路 全部标改文件：必须写全路径字面（§4.2-174 按 body.indexOf(全路径) 核，拼接不算） */
const F = {
  main: 'mobile/android/app/src/main/java/com/your-project/app/MainActivity.java',
  entry: 'mobile/android/app/src/main/java/com/your-project/app/SdyBootEntry.java',
  clock: 'mobile/android/app/src/main/java/com/your-project/app/SdyBootClock.java',
  boot: 'mobile/android/app/src/main/java/com/your-project/app/SdyBootPlugin.java',
  bg: 'mobile/android/app/src/main/java/com/your-project/app/SdyBg.java',
  engine: 'mobile/android/app/src/main/java/com/your-project/app/SdyNativeVideoEngine.java',
  videoPlugin: 'mobile/android/app/src/main/java/com/your-project/app/SdyVideoPlugin.java',
  export: 'mobile/android/app/src/main/java/com/your-project/app/PlayerUiExport.java',
  exoWarm: 'mobile/android/app/src/main/java/com/your-project/app/SdyExoWarm.java',
  followRead: 'mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadPlugin.java',
  fontCmap: 'mobile/android/app/src/main/java/com/your-project/app/SdyFontCmap.java',
  splashJava: 'mobile/android/app/src/main/java/com/your-project/app/SdySplashGif.java',
  skinRead: 'mobile/android/app/src/main/java/com/your-project/app/SdySkinZipRead.java',
  skinPlugin: 'mobile/android/app/src/main/java/com/your-project/app/SdySkinZipPlugin.java',
  statusBar: 'mobile/android/app/src/main/java/com/your-project/app/StatusBarPlugin.java',
  fireBg: 'mobile/android/app/src/main/java/com/your-project/app/SdyFireBg.java',
  waveBg: 'mobile/android/app/src/main/java/com/your-project/app/SdyWaveBg.java',
  coverHex: 'mobile/android/app/src/main/java/com/your-project/app/SdyGlCoverHex.java',
  imageBg: 'mobile/android/app/src/main/java/com/your-project/app/SdyImageBg.java',
  media: 'mobile/android/app/src/main/java/com/your-project/app/MediaPlaybackService.java',
  splash: 'content/js/native/native-splash.js',
  assertApk: 'scripts/assert-shipped-apk.cjs',
  ship: 'scripts/ship-native-app.cjs',
  gradle: 'mobile/android/app/build.gradle',
  appVersion: 'includes/tenonrail_app_version.php',
  cap: 'mobile/capacitor.config.ts',
  unit: 'mobile/android/app/src/test/java/com/your-project/app/SdyBootEntryTest.java',
};

/** §活路 目标动作列的字面（朴素形态，逐字节进本套件） */
const ACT = {
  bootpick: 'markSeg("bootpick")',
  readOnce: 'readOnce',
  invalidate: 'invalidateSnapshot',
  segs: 'out.put("segs", SdyBootClock.segList())',
  bootLoadMs: 'bootLoadMs',
  markSeg: 'markSeg',
  segList: 'segList',
  io: 'SdyBg.io(',
  net: 'SdyBg.net(',
  ioTag: 'SdyBg.ioTag(',
  netTag: 'SdyBg.netTag(',
  ioRunnable: 'SdyBg.io(new Runnable() {',
  sync: 'synchronized',
  getSig: 'static SdyNativeVideoEngine get(Context ctx)',
  assertApk: 'assert-shipped-apk',
  bump: 'bumpShell',
};

/** 一次性后台活：文件 → 现网 new Thread( 处数（落刀后除跟读那条专属线程外必须归零） */
const ONE_SHOT = [
  [F.boot, 1, 0],
  [F.export, 2, 0],
  [F.exoWarm, 1, 0],
  [F.followRead, 3, 1],
  [F.fontCmap, 1, 0],
  [F.splashJava, 1, 0],
  [F.skinRead, 1, 0],
  [F.skinPlugin, 1, 0],
  [F.statusBar, 5, 0],
];

/** 专属长驻线程：必须仍是裸线程且线程名不变（反向证明覆盖面没丢） */
const KEEP_DEDICATED = [
  [F.followRead, '"tenonrail-fr-rec"', 'recThread = new Thread(this::pump'],
  [F.fireBg, '"tenonrail-fire"', 'loop = new Thread(this::runGl'],
  [F.waveBg, '"tenonrail-wave"', 'loop = new Thread(this::runGl'],
];

/** 现网已有的池：本刀只借命名 daemon 形态，不许被并进 SdyBg */
const KEEP_POOLS = [
  [F.coverHex, 'COVER_HEX'],
  [F.imageBg, 'LOAD'],
  [F.media, 'coverExec'],
];

function read(rel) {
  const abs = path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function countAll(hay, needle) {
  if (!hay) return -1;
  let n = 0;
  let i = 0;
  for (;;) {
    const k = hay.indexOf(needle, i);
    if (k < 0) break;
    n += 1;
    i = k + needle.length;
  }
  return n;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const clock = read(F.clock);
  const entry = read(F.entry);
  const boot = read(F.boot);
  const main = read(F.main);
  const splash = read(F.splash);
  const bg = read(F.bg);
  const engine = read(F.engine);
  const videoPlugin = read(F.videoPlugin);
  const assertApk = read(F.assertApk);
  const ship = read(F.ship);
  const gradle = read(F.gradle);
  const cap = read(F.cap);
  const unit = read(F.unit);

  // ---- 刀 A：一次读全 + 分段刻度 ----
  pass('A1 目标：SdyBootClock 有 ' + ACT.markSeg + ' 与 ' + ACT.segList,
    /static synchronized void markSeg\(/.test(clock) && /static synchronized String segList\(/.test(clock));
  pass('A2 目标：SdyBootEntry 有 ' + ACT.readOnce + ' 快照（BootSnapshot）',
    /static BootSnapshot readOnce\(Context ctx\)/.test(entry) && /final class BootSnapshot/.test(entry));
  pass('A3 目标：隐私翻牌走 ' + ACT.invalidate + '（快照不两主人）',
    /static void invalidateSnapshot\(\)/.test(entry));
  pass('A4 目标：SdyBootEntry 内 getSharedPreferences( 归一为一次（现网两次）',
    countAll(entry, 'getSharedPreferences(') === 1);
  pass('A5 目标：getBootClock 同枝回传 ' + ACT.segs,
    boot.indexOf(ACT.segs) >= 0);
  pass('A6 目标：native-splash.js 探针带 ' + ACT.bootLoadMs + ' 与 loadSegs',
    /bootLoadMs/.test(splash) && /loadSegs/.test(splash));
  pass('A7 目标：MainActivity 冷启动四段打点在位（' + ACT.bootpick + ' 等）',
    main.indexOf('markSeg("install")') >= 0 && main.indexOf('markSeg("capconfig")') >= 0
    && main.indexOf(ACT.bootpick) >= 0 && main.indexOf('markSeg("bridge")') >= 0);
  pass('A8 目标：openLivingRoom 首行调 invalidateSnapshot（快照失效的触发点）',
    /static void openLivingRoom\(Bridge bridge, Context ctx\) \{\s*invalidateSnapshot\(\);/.test(entry));
  pass('A9 目标：markSeg 记相邻差值 lastMark，首次打点不得把累计 elapsed 直接写入',
    /lastMark = now/.test(clock) && !/prev == null \? n/.test(clock));
  pass('A L2 禁旧：!/MainActivity 里新增磁盘 IO/ —— load() 内不得出现 read/OpenInputStream',
    !/load\(\)[\s\S]{0,900}?(FileInputStream|\.read\(|getAssets\(\)\.open)/.test(main));

  // ---- 刀 B：两条有界命名 lane ----
  pass('B1 目标：SdyBg 两条 newFixedThreadPool(2 + daemon 命名工厂 tenonrail-bg-io / tenonrail-bg-net',
    countAll(bg, 'newFixedThreadPool(2') === 2 && /"tenonrail-bg-io"/.test(bg) && /"tenonrail-bg-net"/.test(bg)
    && /setDaemon\(true\)/.test(bg));
  pass('B2 目标：SdyBg 四个入口齐（' + ACT.io + ' ' + ACT.net + ' ' + ACT.ioTag + ' ' + ACT.netTag + '）',
    /static void io\(Runnable r\)/.test(bg) && /static void net\(Runnable r\)/.test(bg)
    && /static void ioTag\(String tag, Runnable r\)/.test(bg) && /static void netTag\(String tag, Runnable r\)/.test(bg));
  pass('B3 目标：ioTag/netTag 只打 Log.d("SdyBg"，tag 不进 markSeg',
    /Log\.d\("SdyBg"/.test(bg) && !/markSeg/.test(bg));
  ONE_SHOT.forEach(function (row) {
    const rel = row[0];
    const now = row[1];
    const want = row[2];
    const body = read(rel);
    // 防：只换一半调用点（半池半线程）比全不换更难查
    pass('B 目标：' + rel + ' 内 new Thread( 从 ' + now + ' 降到 ' + want,
      body.indexOf('new Thread(') < 0 ? want === 0 : countAll(body, 'new Thread(') === want);
  });
  pass('B L2 禁旧：!/submit\(this::runGl/ —— GL 循环与跟读 pump 禁止进池',
    !/SdyBg\.\w+\(this::runGl/.test(read(F.fireBg) + read(F.waveBg))
    && !/SdyBg\.\w+\(this::pump/.test(read(F.followRead)));

  // ---- 刀 C：单例同步 ----
  pass('C1 目标：' + F.engine + ' 的 ' + ACT.getSig + ' 改为 ' + ACT.sync + ' 修饰且仍只 new 一次',
    /static synchronized SdyNativeVideoEngine get\(Context ctx\)/.test(engine)
    && countAll(engine, 's = new SdyNativeVideoEngine()') === 1);
  pass('C 目标：static synchronized SdyNativeVideoEngine get(Context ctx)',
    /static synchronized SdyNativeVideoEngine get\(Context ctx\)/.test(engine));
  pass('C L2 禁旧：!/static SdyNativeVideoEngine get\(Context ctx\) \{/（无锁签名必须消失）',
    !/static SdyNativeVideoEngine get\(Context ctx\)/.test(engine));
  pass('C 契约：十个调用点签名不变（本刀不改 SdyVideoPlugin）',
    countAll(videoPlugin, 'SdyNativeVideoEngine.get(getContext())') >= 9);
  // 禁止项 1/9：resolve() 的异步化与 get() 扩 ctx == null 早返都不在本刀范围；sink 字段不进同步块
  pass('C 契约：resolve() 与 get() 语义不扩（禁止加 ctx == null 早返），sink 与 player 字段仍在原处',
    /static Choice resolve\(Context ctx\)/.test(entry)
    && !/get\(Context ctx\)\s*\{[\s\S]{0,80}ctx == null/.test(engine)
    && /void setSink\(Sink next\) \{\s*sink = next;/.test(engine)
    && /private Sink sink;/.test(engine));

  // ---- 刀 D：发货前体积与签名硬门 ----
  pass('D1 目标：' + F.assertApk + ' 三判据在位（apksigner / --print-certs / sizeCapMb / keystoreAliasSha256）',
    /apksigner/.test(assertApk) && /--print-certs/.test(assertApk)
    && /sizeCapMb/.test(assertApk) && /keystoreAliasSha256/.test(assertApk) && /process\.exit\(1\)/.test(assertApk));
  /* 2026-11-23：原来用"/:app:assembleRelease … 500 字内 assert-shipped-apk … 500 字内 dist/"，
     我把构建改成「带 --build-cache/--offline 且失败回退」之后那一段变长，字面窗口撑破 ⇒ 假红。
     判据的本意是**顺序**（先建、再验、再拷到 dist），改用 indexOf 比位置，不再钉字数。 */
  pass('D2 目标：' + F.ship + ' 在 assembleRelease 之后、拷贝之前转调 ' + ACT.assertApk, (function () {
    const iBuild = ship.indexOf(':app:assembleRelease');
    const iAssert = ship.indexOf('assert-shipped-apk.cjs');
    const iDist = ship.indexOf("path.join(repoRoot, 'dist', 'app-release.apk')");
    return iBuild >= 0 && iAssert > iBuild && iDist > iAssert;
  })());
  pass('D L2 禁旧：!/if \(fs\.existsSync\(apk\)\) \{/ —— 无 else 的静默跳过必须消失',
    !/if \(fs\.existsSync\(apk\)\) \{[\s\S]{0,600}?\n    \}\n(?!\s*else)/.test(ship));
  pass('D L2 禁旧：!/catch[\s\S]{0,40}console\.warn/ —— 校验失败不许降级成 warn',
    !/catch[\s\S]{0,40}console\.warn/.test(assertApk));

  // ---- 刀 E：壳号一处带齐（判据单一来源） ----
  const appPhp = read(F.appVersion);
  const gCode = (gradle.match(/versionCode\s+(\d+)/) || [])[1] || '';
  const gName = (gradle.match(/versionName\s+"([^"]+)"/) || [])[1] || '';
  const pCode = (appPhp.match(/'version_code'\s*=>\s*(\d+)/) || [])[1] || '';
  const pName = (appPhp.match(/'version_name'\s*=>\s*'([^']+)'/) || [])[1] || '';
  pass('E 契约：壳号两处同值（' + F.gradle + ' 与 ' + F.appVersion + ' 都由 bumpShell 带齐）',
    !!gCode && gCode === pCode && !!gName && gName === pName);
  let lag = -1;
  try { lag = require('../../scripts/lib/tenonrail-shell-version.cjs').lagErrors(ROOT).length; } catch (eLag) { lag = -1; }
  pass('E 契约：壳号写死位零落后（唯一入口 scripts/tenonrail-shell-version.cjs --apply，判据单一来源 bumpShell/lagErrors）', lag === 0);

  // ---- 契约：现网既有一字未动（改坏了立刻红） ----
  KEEP_DEDICATED.forEach(function (row) {
    const body = read(row[0]);
    pass('契约：专属线程保持 —— ' + row[0] + ' 仍含 ' + row[1],
      body.indexOf(row[1]) >= 0 && body.indexOf(row[2]) >= 0);
  });
  KEEP_POOLS.forEach(function (row) {
    const body = read(row[0]);
    pass('契约：现网既有池不被并入 —— ' + row[0] + ' 的 ' + row[1] + ' 仍在且不含 SdyBg',
      body.indexOf(row[1]) >= 0 && body.indexOf('SdyBg') < 0);
  });
  pass('契约：六条启动 case 字面未动（' + F.unit + ' 与 scripts/boot-entry-cases.cjs 孪生面，§4.2-634；choose/formatCase/toWebUrl 三函数签名不变）',
    /sixCasesMatchScript/.test(unit) && countAll(unit, 'assertEquals(') >= 6
    && /formatCase/.test(unit) && /choose\(/.test(unit) && /toWebUrl/.test(unit)
    && /static Choice choose\(/.test(entry) && /static String formatCase\(/.test(entry)
    && fs.existsSync(path.join(ROOT, 'scripts', 'boot-entry-cases.cjs')));
  pass('契约：example.invalid 内部域名约定未被删（禁止项 8）',
    /songdu\.yun/.test(cap) && /songdu\.yun/.test(read(F.coverHex)) && /songdu\.yun/.test(engine));
  pass('契约：' + F.gradle + ' 的 minify/lint 三行未被本刀顺手改（第四刀已判）',
    /minifyEnabled false/.test(gradle) && /abortOnError false/.test(gradle) && /checkReleaseBuilds false/.test(gradle));
  pass('契约：探针不覆盖现网口径 —— ota.boot.reveal 的 key 与 ms 字段仍在',
    /'ota\.boot\.reveal'/.test(splash) && /key: 'reveal'/.test(splash)
    && /ms: elapsed != null \? elapsed : pageMs/.test(splash));
  pass('契约：SdyBootEntry 决策三函数签名不变（异步化的口子不在这刀）',
    /static Choice resolve\(Context ctx\)/.test(entry) && /static long readAppliedRev\(Context ctx\)/.test(entry)
    && /static boolean privacyAccepted\(Context ctx\)/.test(entry));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'native-boot-threads', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
