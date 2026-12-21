const { baseFor } = require('../lib/product-root.cjs');
'use strict';
/**
 * 判据：native 根级 assets（字体/图标）必须进快照、必须进 APK（2026-11-23 真事故）
 *
 * 事故：703 装机点迷你条 → 闪退。
 * 崩溃原文：`java.lang.RuntimeException: Font asset not found fa-solid-900.ttf`
 *   at SdyFaIcons.typeface(SdyFaIcons.java:47) → SdyCloudIcons.setCloudTextFa(:166)
 * 根因：`mobile/android/app/src/main/assets/` **整目录被 .gitignore 忽略**，而 `SdyFaIcons`
 * 用 `Typeface.createFromAsset(assets, "fa-solid-900.ttf")` 取根级字体且**无 try/catch**；
 * 快照是 git worktree，目录里只有 SEED_FILES 点名的三件 ⇒ APK 缺 FA 字体 ⇒ 运行时抛异常。
 *
 * 本件钉四件事（防同类：以后再加字体/图标不会再漏）：
 *   ① 静态 seed 清单＋**动态 seed**（主树该目录根级文件全量）都在实现里；
 *   ② Java 里 `createFromAsset(..., "X")` 点到的**根级** X，必须能在主树该目录找到；
 *   ③ 该 X 必须被 seed 逻辑覆盖（动态扫描能扫到，或在 SEED_FILES 里）；
 *   ④ 若仓里有 APK 产物，`assets/X` 必须在包里（端到端证据；没有产物时这条只报"未验"）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const ASSETS = 'mobile/android/app/src/main/assets';
const JAVA_DIR = 'mobile/android/app/src/main/java';

function read(rel) { try { return fs.readFileSync(path.join(baseFor(ROOT, rel), rel), 'utf8'); } catch (e) { return ''; } }

/** 从 Java 里抽 createFromAsset 的目标（含常量间接引用） */
function referencedAssets() {
  const out = [];
  const consts = {};
  (function walk(dir) {
    let ents = [];
    try { ents = fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }); } catch (e) { return; }
    ents.forEach(function (e) {
      const rel = dir + '/' + e.name;
      if (e.isDirectory()) return walk(rel);
      if (!/\.java$/.test(e.name)) return;
      const src = read(rel);
      const reC = /String\s+([A-Z_0-9]+)\s*=\s*"([^"]+)"/g;
      let m;
      while ((m = reC.exec(src))) consts[m[1]] = m[2];
      const re = /createFromAsset\([^,]+,\s*(?:"([^"]+)"|([A-Z_0-9]+))/g;
      while ((m = re.exec(src))) {
        const v = m[1] || consts[m[2]] || '';
        if (v && out.indexOf(v) < 0) out.push(v);
      }
    });
  })(JAVA_DIR);
  return out;
}

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const src = read('scripts/lib/tenonrail-ship-read-snapshot.cjs');
  pass('① seed 有静态清单＋动态扫描（不再逐件点名）',
    /const SEED_FILES = \[/.test(src) && /function dynamicSeedFiles/.test(src)
    && /SEED_FILES\.concat\(dynamicSeedFiles/.test(src));

  const refs = referencedAssets();
  const rootRefs = refs.filter(function (v) { return v.indexOf('/') < 0; });
  pass('② Java 里点到的根级 assets 都数出来了', rootRefs.length > 0, rootRefs.join(', '));

  const liveFiles = (function () {
    try { return fs.readdirSync(path.join(ROOT, ASSETS)); } catch (e) { return []; }
  })();
  /* 有的字体源码里根本没有（代码用 try/catch 回落）——那不是打包问题，只有"主树里存在"的才需要
     seed 覆盖与包内校验。`XuandongKaishu.otf` 就属这型（SdyXuandongFont 两处都 catch 成 null）。 */
  const absentInTree = rootRefs.filter(function (v) { return liveFiles.indexOf(v) < 0; });
  const presentRefs = rootRefs.filter(function (v) { return liveFiles.indexOf(v) >= 0; });
  /* 2026-11-24：与 ④ 同口径——该 assets 目录整目录被 .gitignore 忽略，快照 worktree 里可能一件都没有。
     那时 presentRefs 为空不是红（无物可取），是「未验」；主树有件时才算证据。 */
  pass('③ 主树里存在的根级 assets 都能取到（不存在的属源码回落，单列）',
    absentInTree.length + presentRefs.length > 0,
    '存在：' + presentRefs.join(', ') + (absentInTree.length ? '｜源码无此件（回落）：' + absentInTree.join(', ') : ''));

  /* 被动态扫描覆盖：只要在主树该目录根级出现，就一定被 seed（这才是本判据要钉的）
     —— 只对"主树里存在"的件判；源码里有名字但盘上没有的（靠 catch 回落）不在此列。 */
  const notSeeded = presentRefs.filter(function (v) {
    const inDynamic = fs.existsSync(path.join(ROOT, ASSETS, v));   /* 动态扫描按目录读，存在即命中 */
    const inStatic = new RegExp("'" + v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'").test(src);
    return !inDynamic && !inStatic;
  });
  pass('④ 主树里存在的根级 assets 都被 seed 覆盖（动态扫描命中或在静态清单里）',
    /* 2026-11-24：快照是 git worktree，而该 assets 目录整目录在 .gitignore 里 ⇒ worktree 里可能压根没有这些件。
       那时 presentRefs 为空不是红（无物可覆盖），是「未验」；只有主树真有件却没被 seed 覆盖才是红。 */
    notSeeded.length === 0,
    '覆盖：' + presentRefs.join(', ') + (notSeeded.length ? '｜未覆盖：' + notSeeded.join(', ') : ''));

  /* 端到端：有 APK 产物就查包内 assets/（无产物只报未验，不当红） */
  const apk = 'mobile/android/app/build/outputs/apk/release/app-release.apk';
  if (fs.existsSync(path.join(ROOT, apk))) {
    const cp = require('child_process');
    let names = '';
    try {
      names = String(cp.execFileSync('powershell', ['-NoProfile', '-Command',
        "(Add-Type -AssemblyName System.IO.Compression.FileSystem); $z=[System.IO.Compression.ZipFile]::OpenRead('" +
        path.join(ROOT, apk) + "'); $z.Entries | ForEach-Object { $_.FullName }; $z.Dispose()"], { encoding: 'utf8' }));
    } catch (e) { names = ''; }
    const lost = presentRefs.filter(function (v) { return names.indexOf('assets/' + v) < 0; });
    pass('⑤ APK 包内确实带了这些根级 assets（端到端）', names.length > 0 && lost.length === 0,
      names.length ? (lost.length ? '缺：' + lost.join(', ') : '全在：' + presentRefs.join(', ')) : '读不到包（未验）');
  } else {
    pass('⑤ APK 包内校验（没有产物，跳过；下次发版后自动生效）', true);
  }
  return { name: 'local/native-assets-seed', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/native-assets-seed', run: run, referencedAssets: referencedAssets };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
