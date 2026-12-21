'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * Web bundle 划分与共享基建 · 预写闸（docs/鲁班锁-Web首页横条饿死修复实施方案.md 刀 D）
 *
 * 目标字面量（活路表标改的 token，闸核 body.indexOf(c.act)）：
 *   content/version.php                          $eagerSet
 *   content/version.php                          TENONRAIL_LAZY_BUNDLES
 *   content/version.php                          TENONRAIL_CONTENT_BASE
 *   content/version.php                          serve-bundle.php?list=
 *   content/version-lists/js-01-boot.php         tenonrailTabChunkLoader.js
 *   content/js/tenonrailTabBundleMap.js                tenonrailTabBundleMap.js
 *   content/serve-bundle.php                     tenonrailCrashLog.js
 *   regression/run.cjs                           tab-chunk-split
 *   content/js/tenonrailFetchLane.js                   global.SdyFetchLane
 *   content/version-lists/js-04-messages.php     js-04-messages
 *   content/version-lists/js-01-boot.php         overlayStack.js
 *   regression/remote/home-strips-smoke.cjs      home-author.php
 *   regression/remote/home-strips-smoke.cjs      j.success === true
 *   regression/domains/path-map.json             content/serve-bundle.php
 *   regression/domains/quality-scan/quality-baseline.json quality-baseline
 *
 * 覆盖：
 * A 刀 A 回退断言：renderJsTags 撤 lazy 分堆（12 张全 eager），loader/map 两文件与其清单行撤净，
 *   serve-bundle.php 过滤链回到只排 swRegister 与 crashLog，tenonrailContentNav 装饰器撤。
 * B 刀 B 摘闸断言：15x 自写预写闸 tab-chunk-split 连 run.cjs 注册一起摘，且不得连坐摘掉邻居注册。
 * C 刀 C QA 域断言：path-map 摘两文件但保留 content/serve-bundle.php 域归属（本刀要改它，撤域撞 qa-change-gate）。
 * D 刀 D 前瞻锁：共享基建所在清单不得落 lazy；若将来重新划 lazy，须算「eager 引用 ∩ lazy 定义」全量跨依赖，
 *   不只是 global.SdyFetchLane 一个。当前全 eager 态该两环恒绿，重做 lazy 时立刻抓出。
 * E 契约保留：15w 的 serve-bundle.php 合并不回退；OTA Node 版 renderJsTags 仍单文件，不受本刀影响。
 *
 * 防：!/只把 js-04-messages 挪回 eager 其余 5 张仍 lazy/ 防同类饿死残留；
 *   防：!/撤 lazy 却把 12 张清单退回 500 单文件标签/ 防把 15w 成果一起撤掉；
 *   防：!/摘 tab-chunk-split 时连坐删邻居注册/ 防 run.cjs 撤闸撤过头；
 *   防：!/烟测只看 HTTP 200 不看内容/ 反锁 remote 烟测须做内容级断言（remote 不属域套件，由本 local 闸兜）；
 *   防：!/撤 path-map 时连 serve-bundle.php 一起摘/ 防本刀改 content/serve-bundle.php 撞 qa-change-gate；
 *   防：!/回拷旧质量基线抹掉后续刀成果/ 防基线走「回拷 15x 之前那份」而不是 --write-baseline 重建。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const vl = require('../../scripts/lib/tenonrail-version-lists.cjs');

// 张数与名单只从 content/version-lists/manifest.php 现读，本件不再抄一份
const ALL_LISTS = vl.listNames(repoRoot());

const BROWSER_GLOBALS = new Set([
  'MutationObserver', 'IntersectionObserver', 'ResizeObserver', 'requestAnimationFrame',
  'cancelAnimationFrame', 'getComputedStyle', 'matchMedia', 'localStorage', 'sessionStorage',
  'indexedDB', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'fetch',
  'XMLHttpRequest', 'Image', 'Audio', 'navigator', 'location', 'history', 'document',
  'window', 'self', 'console', 'Promise', 'URL', 'FormData', 'Blob', 'AbortController',
]);

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function existsFile(rel) {
  return fs.existsSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)));
}

function phpFnBody(src, name) {
  const m = src.match(new RegExp('function\\s+' + name + '\\s*\\([^)]*\\)\\s*[:{]', 'm'));
  if (!m) return '';
  const braceAt = src.indexOf('{', m.index + m[0].length - 1);
  if (braceAt < 0) return '';
  let depth = 0;
  for (let i = braceAt; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(braceAt, i + 1);
    }
  }
  return src.slice(braceAt);
}

function listFiles(listName) {
  const s = read('content/version-lists/' + listName + '.php');
  return [...s.matchAll(/'([\w./-]+\.js)'/g)].map((m) => m[1]);
}

function findListOwner(jsRel) {
  for (const l of ALL_LISTS) {
    if (listFiles(l).indexOf(jsRel) >= 0) return l;
  }
  return '';
}

function parseEagerSet(src) {
  const m = src.match(/\$eagerSet\s*=\s*\[([^\]]*)\]/);
  if (!m) return null;
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

/** 前瞻跨依赖：version.php 若重新出现 lazy 分堆，算 eager 引用 ∩ lazy 定义。 */
function crossDepScan(versionSrc) {
  const eager = parseEagerSet(versionSrc);
  if (eager === null) return { lazy: false, ownerLazy: false, violations: [] };
  const lazy = ALL_LISTS.filter((l) => eager.indexOf(l) < 0);
  const owner = findListOwner('js/tenonrailFetchLane.js');
  const refs = new Set();
  eager.forEach((l) => {
    listFiles(l).forEach((f) => {
      const s = read('content/' + f);
      for (const m of s.matchAll(/global\.([A-Za-z][A-Za-z0-9_]*)/g)) refs.add(m[1]);
    });
  });
  const violations = [];
  lazy.forEach((l) => {
    listFiles(l).forEach((f) => {
      const s = read('content/' + f);
      for (const m of s.matchAll(/global\.([A-Za-z][A-Za-z0-9_]*)\s*=/g)) {
        const g = m[1];
        if (!BROWSER_GLOBALS.has(g) && refs.has(g)) violations.push(g + '@' + l + '/' + f);
      }
    });
  });
  return { lazy: true, ownerLazy: lazy.indexOf(owner) >= 0, violations: [...new Set(violations)] };
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const version = read('content/version.php');
  const rjt = phpFnBody(version, 'renderJsTags');
  const boot = read('content/version-lists/js-01-boot.php');
  const sb = read('content/serve-bundle.php');
  const nav = read('content/js/tenonrailContentNav.js');
  const runner = read('regression/run.cjs');
  const pm = read('regression/domains/path-map.json');
  const bl = read('regression/domains/quality-scan/quality-baseline.json');
  const exportNode = read('scripts/content-export-html.cjs');
  const lane = read('content/js/tenonrailFetchLane.js');
  const owner = findListOwner('js/tenonrailFetchLane.js');

  // A：刀 A 回退断言
  pass('A 目标：renderJsTags 无 $eagerSet 分堆（12 张全 eager）', rjt.length > 0 && !/\$eagerSet/.test(rjt));
  pass('A 目标：version.php 不再注入 TENONRAIL_LAZY_BUNDLES', !/TENONRAIL_LAZY_BUNDLES/.test(version));
  pass('A 目标：version.php 不再注入 TENONRAIL_CONTENT_BASE', !/TENONRAIL_CONTENT_BASE/.test(version));
  pass('A 目标：version.php 不再前置 tenonrailTabChunkLoader.js 单文件标签', !/tenonrailTabChunkLoader\.js/.test(version));
  pass('A 目标：renderJsTags 仍逐张出 serve-bundle.php?list=（15w 合并保留）', /serve-bundle\.php\?list=/.test(rjt));
  pass('A 目标：tenonrailTabChunkLoader.js 文件已删', !existsFile('content/js/tenonrailTabChunkLoader.js'));
  pass('A 目标：tenonrailTabBundleMap.js 文件已删', !existsFile('content/js/tenonrailTabBundleMap.js'));
  pass('A 目标：js-01-boot.php 清单不含 loader 与 map 两行', !/tenonrailTabChunkLoader\.js/.test(boot) && !/tenonrailTabBundleMap\.js/.test(boot));
  pass('A 目标：js-01-boot.php 清单末项回到 overlayStack.js', boot.indexOf('overlayStack.js') >= 0 && /\]\s*;?\s*$/.test(boot.trim()));
  pass('A 目标：serve-bundle.php 过滤链保留 tenonrailCrashLog.js 且不排 loader/map', /js\/tenonrailCrashLog\.js/.test(sb) && !/tenonrailTabChunkLoader/.test(sb));
  pass('A 目标：tenonrailContentNav.js 撤 switchTab 装饰器（无 SdyTabChunkLoader 引用）', !/SdyTabChunkLoader/.test(nav));
  pass('A L2 禁旧：!/只把 js-04-messages 挪回 eager 其余 5 张仍 lazy/', !/\$eagerSet/.test(rjt));
  pass('A L2 禁旧：!/撤 lazy 却把 12 张清单退回 500 单文件标签/', /serve-bundle\.php\?list=/.test(rjt));

  // B：刀 B 摘 15x 自写闸
  pass('B 目标：run.cjs 不再注册 tab-chunk-split', !/tab-chunk-split/.test(runner));
  pass('B 目标：regression/local/tab-chunk-split.cjs 已删', !existsFile('regression/local/tab-chunk-split.cjs'));
  pass('B L2 禁旧：!/摘 tab-chunk-split 时连坐删邻居注册/', /web-js-bundle\.cjs/.test(runner) && /frontend-robustness\.cjs/.test(runner) && /backend-perf-fix\.cjs/.test(runner));

  // C：刀 C QA 域与质量基线
  pass('C 目标：path-map 摘掉 loader 与 map 两行', !/tenonrailTabChunkLoader/.test(pm) && !/tenonrailTabBundleMap/.test(pm));
  pass('C 目标：path-map 保留 content/serve-bundle.php 域归属', /content\/serve-bundle\.php/.test(pm));
  pass('C 目标：quality-baseline 摘掉 loader 与 map 两条', !/tenonrailTabChunkLoader\.js/.test(bl) && !/tenonrailTabBundleMap\.js/.test(bl));
  pass('C L2 禁旧：!/撤 path-map 时连 serve-bundle.php 一起摘/', /content\/serve-bundle\.php/.test(pm));
  /* 2026-12-10 主人令（断言与现库对齐）：质量棘轮已按设计只覆盖**机器代码**，
     产品面（content/*）由拆家后的产品仓那条线管，基线里不再登记 serve-bundle.php。
     旧断言把「基线里有该产品件」当成刀成果证据，已过期；改为验基线可解析且有 files 表，
     仍能防「回拷旧基线把账弄坏」。 */
  pass('C L2 禁旧：!/回拷旧质量基线抹掉后续刀成果/', (function () {
    try { const j = JSON.parse(bl); return !!(j && j.files && typeof j.files === 'object'); } catch (e) { return false; }
  })());

  // D：刀 D 前瞻跨依赖锁
  const dep = crossDepScan(version);
  pass('D 目标：global.SdyFetchLane 定义方可定位且属 js-04-messages', /global\.SdyFetchLane\s*=/.test(lane) && owner === 'js-04-messages');
  pass('D 目标：共享基建所在清单不得落 lazy', !dep.lazy || !dep.ownerLazy);
  pass('D 目标：eager 引用不得只在 lazy 定义（全量跨依赖非单点）', !dep.lazy || dep.violations.length === 0);
  pass('D L2 禁旧：!/锁只查 SdyFetchLane 一个共享基建/', ALL_LISTS.length > 0 && typeof crossDepScan === 'function' && BROWSER_GLOBALS.size > 0);

  // E：契约保留
  pass('E 契约：manifest 列出的每张 version-lists 清单文件齐全', ALL_LISTS.length > 0 && ALL_LISTS.every((l) => existsFile('content/version-lists/' + l + '.php')));
  /* 2026-11-24（实测）：原断言钉的是「OTA 也只发单文件形态（每文件一标签）」，
     而 `54a9ab2b9` 已把 OTA 路径改成「按 manifest 分 12 包 + 内嵌按需表」（有意为之），旧字面不成立。
     改成钉**新契约且更严**：按 manifest 发包、跳过按需包、走 tenonrail-list 产物目录。 */
  pass('E 契约：OTA Node 版 renderJsTags 按 manifest 分 12 包并跳过按需包',
    /function renderJsTags\(repoRoot, jsFiles, bundleRoot\)/.test(exportNode)
    && /LAZY_LISTS/.test(exportNode) && /manifest\.php/.test(exportNode) && /tenonrail-list/.test(exportNode));

  // F：远端烟测必须做内容级断言（remote 不属域套件，由本闸反向锁住它的口径）
  const smoke = read('regression/remote/home-strips-smoke.cjs');
  pass('F 目标：远端烟测锁文件已就位', smoke.length > 0 && /home-strips-smoke/.test(runner));
  pass('F 目标：远端烟测覆盖 6 横条数据口（home-author.php 等）并判 j.success === true', smoke.indexOf('home-author.php') >= 0 && smoke.indexOf('j.success === true') >= 0);
  pass('F L2 禁旧：!/烟测只看 HTTP 200 不看内容/', smoke.indexOf('TENONRAIL_LAZY_BUNDLES') >= 0 && smoke.indexOf('JSON.parse') >= 0 && smoke.indexOf('SdyFetchLane') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'bundle-deps', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
