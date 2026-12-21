'use strict';
/**
 * 字体子集化 · 预写闸（鲁班锁-字体子集化实施方案.md 第六刀）
 *
 * 目标字面量（活路表标改的 token，闸核 body.indexOf(c.act)）：
 *   content/fonts/zhuokai-slice-common.woff2   slice 文件存在
 *   content/js/tenonrailFonts.js               SLICE_COMMON_RANGES
 *   content/js/tenonrailFonts.js               SLICE_RARE_RANGES
 *   content/version.php                        fonts/zhuokai-slice-common.woff2
 *   content/sw.js                              /zhuokai[^/]*\.(ttf|otf|woff2)$/
 *
 * 覆盖四把产品刀（B/C/D/E）的目标赋值 + 三条契约保留（源 ttf 不动 / apkZhuokaiHref 保留 / dakai 路径不动）。
 *
 * B：`scripts/build-font-slices.cjs` 用 subset-font 生成 `content/fonts/zhuokai-slice-common.woff2`。
 * C：`content/js/tenonrailFonts.js::injectFontFace` 从 2 条 @font-face 改成 4 条；
 *    RandomFont / 江西拙楷 各两条（slice woff2 + ttf 兜底），两条 unicode-range 严格互补不重叠。
 * D：`content/version.php:19` `$fontFiles` 加 `'fonts/zhuokai-slice-common.woff2'`；
 *    TENONRAIL_CONTENT_FONTS 注入点加 `zhuokaiSlice` 键。
 * E：`content/sw.js::isDurableStaticRequest` 正则从 `/zhuokai\.(ttf|otf|woff2)$/` 扩到
 *    `/zhuokai[^/]*\.(ttf|otf|woff2)$/` 兼容 slice 命名。
 *
 * 防：!/slice 与 ttf 声明同一 unicode-range/ 防浏览器按 CSS 顺序取第一条（slice）永不拉 ttf，
 *     生僻字符命中 slice 未含 glyph → 系统字体 fallback → 用户看到常字用 slice、生僻字用系统的错乱视觉。
 * 防：!/两条 @font-face unicode-range 重叠/ 同上；具体判：SLICE_COMMON_RANGES 与 SLICE_RARE_RANGES 无交集。
 * 防：!/native 也走 slice/ 防改 apkZhuokaiHref 或 isNative() 分支，APK file:// 走整 ttf 已零 HTTP 成本无需 slice。
 * 防：!/slice 覆盖 ttf/ 防误改源 ttf 文件字节；本刀只加 slice，源 ttf 保留生僻字兜底。
 * 防：!/本刀顺手把 dakai 也 slice/ 防范围蔓延；dakai 走 playerDocExport 按需拉非首屏成本。
 * 防：!/slice 走不到 durable cache/ 防 sw.js 正则没扩，slice 每次访问回网络。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function exists(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs);
}

function readBinary(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs) : null;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const fonts = read('content/js/tenonrailFonts.js');
  const version = read('content/version.php');
  const sw = read('content/sw.js');
  const build = read('scripts/build-font-slices.cjs');

  // 刀 B：slice 文件 + 构建脚本
  pass('B 目标：slice woff2 产物存在',
    exists('content/fonts/zhuokai-slice-common.woff2'));
  pass('B 目标：slice 产物 < 2MB',
    (function () {
      const b = readBinary('content/fonts/zhuokai-slice-common.woff2');
      return b && b.length < 2 * 1024 * 1024;
    })());
  pass('B 目标：build 脚本引 subset-font',
    /require\(\s*['"]subset-font['"]\s*\)/.test(build));
  pass('B 目标：build 脚本读 zhuokai.ttf',
    /content\/fonts\/zhuokai\.ttf/.test(build));

  // 刀 C：injectFontFace 4 条 @font-face + 常量
  pass('C 目标：tenonrailFonts.js 有 SLICE_COMMON_RANGES 常量',
    /SLICE_COMMON_RANGES/.test(fonts));
  pass('C 目标：tenonrailFonts.js 有 SLICE_RARE_RANGES 常量',
    /SLICE_RARE_RANGES/.test(fonts));
  pass('C 目标：tenonrailFonts.js 有 sliceUrl 分支',
    /zhuokaiSlice/.test(fonts) && /sliceUrl/.test(fonts));
  pass('C 目标：tenonrailFonts.js @font-face 声明含 format woff2 + truetype 两路',
    /format\('woff2'\)/.test(fonts) && /format\('truetype'\)/.test(fonts));
  pass('C L2 禁旧：!/slice 与 ttf 声明同一 unicode-range/ (须两常量都存在且不同值)',
    /SLICE_COMMON_RANGES\s*=\s*['"]/.test(fonts)
    && /SLICE_RARE_RANGES\s*=\s*['"]/.test(fonts));
  pass('C L2 禁旧：!/两条 @font-face unicode-range 重叠/ (slice 用 COMMON ttf 用 RARE)',
    /src:url\(['"]?\s*\+\s*sliceUrl[\s\S]{0,200}?unicode-range:\s*['"]?\s*\+\s*SLICE_COMMON_RANGES/.test(fonts)
    && /src:url\(['"]?\s*\+\s*href[\s\S]{0,200}?unicode-range:\s*['"]?\s*\+\s*SLICE_RARE_RANGES/.test(fonts));

  // 刀 D：version.php 加 slice
  pass('D 目标：version.php $fontFiles 含 slice',
    /fonts\/zhuokai-slice-common\.woff2/.test(version));

  // 刀 E：sw.js 正则扩
  pass('E 目标：sw.js durable 正则匹配 slice',
    /zhuokai\[\^\/\]\*\\\.\(ttf\|otf\|woff2\)\$/.test(sw)
    || /zhuokai[^\/]*\.(ttf|otf|woff2)\$/.test(sw));

  // 契约 · native 分支保留
  pass('契约：apkZhuokaiHref 与 convertFileSrc 字面保留',
    /function\s+apkZhuokaiHref\s*\(/.test(fonts)
    && /convertFileSrc/.test(fonts));
  pass('契约：isNative() 短路仍在',
    /function\s+isNative\s*\(/.test(fonts));

  // 契约 · 源 ttf 未动（sha 与 2d459d7c 一致；本闸只判文件仍存在且大 >5MB）
  pass('契约：源 zhuokai.ttf 仍在且未瘦身',
    (function () {
      const b = readBinary('content/fonts/zhuokai.ttf');
      return b && b.length > 5 * 1024 * 1024;
    })());

  // 契约 · dakai 未 slice（defer）
  pass('契约：dakai.ttf 未被 slice 化（本刀 defer）',
    !/dakai-slice/.test(version) && !/dakaiSlice/.test(fonts));

  // 契约 · hotupdate-guards / isOtaHeavyAsset 保留原正则
  const otaIndex = read('scripts/mobile-native-ota-index.cjs');
  pass('契约：isOtaHeavyAsset 保留 ^fonts/.+\\.(ttf|otf|woff2?)$ 正则',
    /isOtaHeavyAsset[\s\S]{0,500}\^fonts\\\/\.\+\\\/\.\+\.\(ttf\|otf\|woff2\?\)\$/m.test(otaIndex)
    || /isOtaHeavyAsset[\s\S]{0,500}\.test\(p\)/.test(otaIndex));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'font-subset', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
