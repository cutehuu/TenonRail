#!/usr/bin/env node
'use strict';
/**
 * 两条线的读数（2026-11-25 主人令：「机器件和产品件是互不干涉的两条线，记两个值，
 * 产品相关的值才值得盯」）
 *
 * 病根：全量 clean 的门指纹原来用 `@tree`（整棵根树）。于是任何人提交**文档**或
 * 与发版无关的机器件，`HEAD^{tree}` 就变，10 分钟的全量体检被判「输入变了」重跑。
 *
 * 现在记两个锚，各管一条线：
 *   productHead —— 产品线：content／api／includes／mobile／pay／download／share／legal；
 *                  发版要证的是这条线（它变了才需要重证产品）。
 *   verifyHead  —— 验证线：regression／scripts／package.json；它决定「怎么验」，
 *                  变了要重跑体检，但那是机器线的事（三轨里 machine/ship 各自处理）。
 *   文档／AGENTS／.cursor 不在这两条线里：它们变了不影响任何一条锚。
 *
 * 用法：
 *   node scripts/lib/tenonrail-tree-head.cjs            打印两锚（含明细）
 *   node scripts/lib/tenonrail-tree-head.cjs --json     只出 JSON
 */
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

/* 2026-11-25 自查补漏：根级也有产品件（index.php 网页入口／version_tenonrail.php 版本口／
   changelog.json App 更新日志），原来只锚 8 个目录 ⇒ 改根级产品件不会让 productHead 变。 */
const PRODUCT_PATHS = ['content', 'api', 'includes', 'mobile', 'pay', 'download', 'share', 'legal',
  'index.php', 'version_tenonrail.php', 'changelog.json'];
const VERIFY_PATHS = ['regression', 'scripts', 'package.json'];

function gitOut(root, args) {
  const r = cp.spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? String(r.stdout || '').trim() : '';
}

/** 每条线比较调用方实际验证的同一个提交。目录拷贝由真 Git 仓提供提交。 */
function anchor(paths, options = {}) {
  const root = options.root || ROOT;
  const requested = options.ref || 'HEAD';
  const ref = gitOut(root, ['rev-parse', '--verify', requested + '^{commit}']);
  if (!/^[a-f0-9]{40,64}$/.test(ref)) throw new Error('取不到验证树提交：' + requested);
  const parts = (paths || []).map(p => p + '=' + (gitOut(root, ['rev-parse', ref + ':' + p]) || 'MISSING'));
  const h = crypto.createHash('sha1').update(parts.join('\n')).digest('hex').slice(0, 12);
  return { head: h, parts: parts };
}

function productHead(options) { return anchor(PRODUCT_PATHS, options); }
function verifyHead(options) { return anchor(VERIFY_PATHS, options); }

function pair(options) {
  const p = productHead(options);
  const v = verifyHead(options);
  return { productHead: p.head, verifyHead: v.head, productParts: p.parts, verifyParts: v.parts };
}
/** 发版门 scope 的单一来源（2026-11-25 残余⑧）：产品线 + 验证线 + 根级产品件 + docs 输入。
    `docsInputs` 由调用方派生（ship 轨套件实际读的 docs 路径），这样「锚」与「门指纹输入」
    不再是两次独立计算。 */
function shipScopePaths(docsInputs) {
  return PRODUCT_PATHS.concat(VERIFY_PATHS).concat((docsInputs || []).slice().sort());
}

module.exports = {
  PRODUCT_PATHS: PRODUCT_PATHS,
  VERIFY_PATHS: VERIFY_PATHS,
  anchor: anchor,
  productHead: productHead,
  verifyHead: verifyHead,
  pair: pair,
  shipScopePaths: shipScopePaths,
};

if (require.main === module) {
  const r = pair();
  if (process.argv.slice(2).indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify(r) + '\n');
  } else {
    console.log('productHead=' + r.productHead + '（' + PRODUCT_PATHS.join(',') + '）');
    console.log('verifyHead =' + r.verifyHead + '（' + VERIFY_PATHS.join(',') + '）');
    console.log('  文档/AGENTS/.cursor 不在任一锚里：它们变了不应让体检重跑');
  }
}
