'use strict';
/**
 * 产品面脏件 · 三审三核 C3 指路（2026-11-22）
 *
 * 为什么有这件：`三审三核 C3` 的判据在 `scripts/lib/tenonrail-knife-review.cjs:482-488`——
 * 工作树里每个产品面脏件（`content|api|includes|mobile` 下的 js/php/java/css/cjs）
 * 都必须在**在册刀的审结**里有一行 `工作树：<路径>`，否则一次性红一大片。
 * 2026-11-22 我用 `git mv` + shell sed 直接搬了 9 个产品件，走不到落刀机那条会生成审结的路，
 * 结果 C3 报了 8 条（9 件里 5 件被 git 识别成 rename，整串 `旧 -> 新` 才算一件）。
 *
 * 这件不伪造审结、不代写授权，只做两件事：
 *   1. 把「当前哪些产品面脏件没被任何在册审结登记」列清楚；
 *   2. 每件给出下一步该走哪条路（入库 / 走搬件稿 / 起稿）。
 *
 * 用法：
 *   node scripts/tenonrail-product-dirty-remedy.cjs
 *   node scripts/tenonrail-product-dirty-remedy.cjs --json
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PRODUCT_RE = /^(content|api|includes|mobile)\//;
const EXT_RE = /\.(js|php|java|css|cjs)$/i;

/* 与 tenonrail-knife-review.cjs:403-411 同一口径（改那边必须同步改这里，见 --self-check） */
function productPorcelain(root) {
  const r = spawnSync('git', ['status', '--porcelain', '-u'], { cwd: root, encoding: 'utf8' });
  return String(r.stdout || '').split(/\r?\n/).map(function (line) {
    return line.replace(/^\s*[MADRCU?]{1,2}\s+/, '').trim().replace(/\\/g, '/');
  }).filter(function (n) {
    return PRODUCT_RE.test(n) && EXT_RE.test(n);
  });
}

function reviewFiles(root) {
  const dir = path.join(root, 'docs/wip');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(function (e) { return e.isFile() && /-review\.md$/.test(e.name); })
    .map(function (e) { return path.join(dir, e.name); });
}

function registeredIn(rel, reviews) {
  const hit = [];
  reviews.forEach(function (f) {
    let text = '';
    try { text = fs.readFileSync(f, 'utf8'); } catch (e) { return; }
    if (text.indexOf('工作树：' + rel) >= 0) hit.push(path.basename(f));
  });
  return hit;
}

function isRename(rel) { return rel.indexOf(' -> ') >= 0; }

function remedyOf(rel) {
  if (isRename(rel)) {
    const parts = rel.split(' -> ');
    return '搬件：需有在册刀（写稿机 --seed 起稿）并在审结写 `工作树：' + parts[0] + ' -> ' + parts[1] + '`；' +
      '搬件本身建议走 `git mv` + 全仓引用跟改 + 首包清单（`content/version-lists/*.php`），不要手写 sed 后忘了审结';
  }
  return '改件：该件要么入库（`git add` 后随本笔提交），要么挂到在册刀审结写 `工作树：' + rel + '`';
}

function main(argv) {
  const dirty = productPorcelain(ROOT);
  const reviews = reviewFiles(ROOT);
  const rows = dirty.map(function (rel) {
    const hit = registeredIn(rel, reviews);
    return { rel: rel, rename: isRename(rel), registered: hit, remedy: hit.length ? '' : remedyOf(rel) };
  });
  const missing = rows.filter(function (r) { return !r.registered.length; });

  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({ dirty: rows.length, registered: rows.length - missing.length, missing: missing }, null, 2));
    return missing.length ? 1 : 0;
  }

  console.log('[产品面脏件] 共 ' + rows.length + ' 件；已登记 ' + (rows.length - missing.length) + '，未登记 ' + missing.length);
  console.log('  审结池：docs/wip/*-review.md 共 ' + reviews.length + ' 份');
  if (!missing.length) {
    console.log('  判定：C3 应绿（每件都能在审结里找到 `工作树：<路径>`）');
    return 0;
  }
  console.log('');
  missing.forEach(function (r) {
    console.log('  未登记：' + r.rel);
    console.log('          ' + r.remedy);
  });
  console.log('');
  console.log('  指路：C3 不认「记得改过」，只认审结里的字面行。逐件补到位再跑 `node regression/local/ship-spec-lock.cjs`。');
  return 1;
}

module.exports = { productPorcelain: productPorcelain, reviewFiles: reviewFiles, registeredIn: registeredIn, remedyOf: remedyOf };

if (require.main === module) process.exit(main(process.argv.slice(2)) || 0);
