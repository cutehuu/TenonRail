'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * Web 端 JS 请求合并 · 预写闸（鲁班锁-Web端JS请求合并实施方案.md 第三刀）
 *
 * 目标字面量（活路表标改的 token，闸核 body.indexOf(c.act)）：
 *   content/serve-bundle.php    in_array($list, $allowed, true)
 *   content/serve-bundle.php    tenonrail_private_storage_dir('js_bundle')
 *   content/serve-bundle.php    listingJsFilesForExport
 *   content/version.php         foreach ($order as $name) {
 *   content/version.php         serve-bundle.php?list=
 *
 * 覆盖三把产品刀（A/B/D）的目标赋值 + 两条契约保留（OTA Node 版 renderJsTags 不改；crashLog/swRegister 独立标签保留）。
 *
 * A：新建 `content/serve-bundle.php`：白名单来自 `version-lists/manifest.php`；应用 `listingJsFilesForExport`；
 *    跳过 `tenonrailServiceWorkerRegister.js`/`tenonrailCrashLog.js`；缓存路径 `tenonrail_private_storage_dir('js_bundle')`；
 *    hash 输入含清单名 + mode + 每文件 mtime。
 * B：`content/version.php::renderJsTags` 从 foreach 500 个 jsFiles() 展平 → foreach 12 张清单名拼 bundle URL。
 * C：无产品改动，OTA 走 Node 版 renderJsTags 单文件形态，本刀不改。
 * D：本套件 `regression/local/web-js-bundle.cjs` 承担 A/B 目标断言与两条契约。
 *
 * 防：!/serve-bundle.php 未做白名单校验/ 防 `?list=../../etc/passwd` 类路径遍历读任意文件。
 * 防：!/serve-bundle.php 缓存落 dist/ 或 sys_get_temp_dir 根/ 防 web 可访路径泄源码或跨项目串。
 * 防：!/renderJsTags 保留 foreach 500 单文件/ 防改到一半只把 URL 前缀替换但没换循环粒度，浏览器仍发 500 请求（本刀核心指标失守）。
 * 防：!/OTA Node renderJsTags 被 bundle 化/ 防 scripts/content-export-html.cjs 被同轮误改，OTA 差分从单文件退化到 bundle，改 1 文件重传 500KB。
 * 防：!/serve-bundle.php 未过 listingJsFilesForExport/ 防免费包仍打 VIP 脚本进 bundle，破坏 §4.2-595 免费导出剥 VIP 契约。
 * 防：!/renderJsTags 把 crashLog 或 swRegister 打进 bundle/ 防 renderCrashLogEarlyTag 早标签 + bundle 内重复加载两次 crashLog，全局崩溃处理钩子串两次。
 *
 * §4.2-119D/127 禁旧字面镜像（须与本方案「实现细节/逻辑链」禁止列逐字一致，供闸 indexOf 命中）：
 *   实现细节：!/version.php renderJsTags 保留 foreach jsFiles 拼单文件 tag/
 *   实现细节：!/serve-bundle.php 未过 listingJsFilesForExport/
 *   实现细节：!/serve-bundle.php 用 dist/ 缓存/
 *   实现细节：!/publish-mobile-native-ota.cjs 改列 bundle 名/
 *   实现细节：!/serve-bundle.php 缓存 key 不含 mode/
 *   逻辑链禁止岔路：basename($list) . '.php' 直接拼 require；in_array 不带 true 时 'js-01' 会匹中 js-01-boot；mode 常量禁止硬编码 paid
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const vl = require('../../scripts/lib/tenonrail-version-lists.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function phpFnBody(src, name) {
  const m = src.match(new RegExp('function\\s+' + name + '\\s*\\([^)]*\\)[^{]*\\{', 'm'));
  if (!m) return '';
  const start = m.index + m[0].length - 1;
  let depth = 0, i = start;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return src.slice(start, i);
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const bundle = read('content/serve-bundle.php');
  const version = read('content/version.php');
  const exportNode = read('scripts/content-export-html.cjs');

  // A-a：白名单
  pass('A 目标：serve-bundle.php 白名单从 manifest.php require',
    /require\s+[^;]*version-lists\/manifest\.php/.test(bundle)
    || /require\s+__DIR__\s*\.\s*'\/version-lists\/manifest\.php'/.test(bundle));
  pass('A 目标：serve-bundle.php 严格 in_array 拒非白名单',
    /in_array\(\s*\$list\s*,\s*\$allowed\s*,\s*true\s*\)/.test(bundle));
  pass('A L2 禁旧：!/serve-bundle.php 未做白名单直接拼路径 require/',
    bundle.length > 0 && !/require\s+[^;]*\$_GET\[\s*'list'\s*\]/.test(bundle));

  // A-b：免费/付费 mode
  pass('A 目标：serve-bundle.php 调 listingJsFilesForExport',
    /listingJsFilesForExport\s*\(/.test(bundle));
  pass('A 目标：serve-bundle.php 计算 mode 用 listingFree()',
    /listingFree\s*\(\s*\)/.test(bundle));

  // A-c：缓存路径
  pass('A 目标：serve-bundle.php 缓存路径用 tenonrail_private_storage_dir',
    /tenonrail_private_storage_dir\(\s*'js_bundle'\s*\)/.test(bundle));
  pass('A L2 禁旧：!/serve-bundle.php 缓存写到 dist/ 或 sys_get_temp_dir 根/',
    !/['"]dist\/['"]/.test(bundle) && !/sys_get_temp_dir\s*\(\s*\)\s*\.\s*['"]\/[^s]/.test(bundle));

  // A-d：crashLog/swRegister 独立跳过
  pass('A 目标：serve-bundle.php 跳过 tenonrailCrashLog.js',
    /tenonrailCrashLog\.js/.test(bundle));
  pass('A 目标：serve-bundle.php 跳过 tenonrailServiceWorkerRegister.js',
    /tenonrailServiceWorkerRegister\.js/.test(bundle));

  // A-e：聚合 hash（清单名 + mode + 每文件 mtime）
  pass('A 目标：serve-bundle.php hash 输入含 $mode',
    /\$hash\s*=\s*substr\s*\(\s*md5\s*\([^)]*\$mode/.test(bundle)
    || /md5\([^)]*\$mode/.test(bundle));
  pass('A 目标：serve-bundle.php 用 filemtime 算每源文件 mtime',
    /filemtime\s*\(/.test(bundle));

  // B-a：renderJsTags 改 bundle 形态
  const rjtBody = phpFnBody(version, 'renderJsTags');
  pass('B 目标：version.php renderJsTags 函数体输出 serve-bundle.php?list=',
    /serve-bundle\.php\?list=/.test(rjtBody));
  pass('B 目标：version.php renderJsTags 函数体 foreach 遍历 $order 清单名（非 jsFiles）',
    /foreach\s*\(\s*\$order\s+as\s+/.test(rjtBody) && !/foreach\s*\(\s*listingJsFilesForExport\s*\(\s*self::jsFiles\s*\(/.test(rjtBody));
  pass('B L2 禁旧：!/renderJsTags 函数体仍 foreach jsFiles 拼单文件/',
    !/foreach\s*\(\s*listingJsFilesForExport\s*\(\s*self::jsFiles\s*\(/.test(rjtBody));

  // 契约 · Node 版 renderJsTags 已按 12 包发（2026-11-24 口径变更：54a9ab2b9 把 OTA 路径改成按 manifest 分包，
  // 内嵌按需表；旧的"必须单文件形态"已不成立）。改成钉新契约且更严：按 manifest 发包、跳过按需包、走 tenonrail-list。
  pass('契约：Node 版 renderJsTags 按 manifest 分 12 包并跳过按需包',
    /function renderJsTags\(repoRoot, jsFiles, bundleRoot\)/.test(exportNode)
    && /LAZY_LISTS/.test(exportNode) && /manifest\.php/.test(exportNode) && /tenonrail-list/.test(exportNode));
  pass('契约：Node 版 renderJsTags 未引 serve-bundle.php',
    exportNode.indexOf('serve-bundle.php') < 0);

  // 契约 · manifest 列出的每张清单文件仍在（供 bind-catalog-index / enter-close-www / fetch-lane 老锁读）
  let listCount = 0;
  const listsDir = path.join(baseFor(repoRoot(), 'content', 'version-lists'), 'content', 'version-lists');
  if (fs.existsSync(listsDir)) {
    fs.readdirSync(listsDir).forEach(function (n) {
      if (/^js-\d\d-[\w-]+\.php$/.test(n)) listCount++;
    });
  }
  pass('契约：盘上清单张数等于 manifest 张数（张数只有一处读数）',
    listCount === vl.listNames(repoRoot()).length && listCount > 0);

  // 契约 · tail-scripts.php 调用行保留 renderJsTags 字面（app-shell-debt.cjs:488 依赖）
  const tail = read('content/partials/tail-scripts.php');
  pass('契约：tail-scripts.php 仍 echo renderJsTags()',
    /TenonRailContentVersionManager::renderJsTags\(\)/.test(tail));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'web-js-bundle', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
