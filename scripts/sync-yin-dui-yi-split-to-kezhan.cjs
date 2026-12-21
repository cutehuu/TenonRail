'use strict';

/**
 * 将 content/js/tenonrailYinDuiYiSplit.js 覆盖拷到客栈 js/，
 * 并按文件内容哈希改写 ypb / ypb-pc 的 ?v= 戳（禁止手改忘了）。
 * 用法：node scripts/sync-yin-dui-yi-split-to-kezhan.cjs
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const src = path.join(root, 'content', 'js', 'tenonrailYinDuiYiSplit.js');
const destDir = path.resolve(root, '..', 'songduke', 'js');
const dest = path.join(destDir, 'tenonrailYinDuiYiSplit.js');
const pages = [
  path.resolve(root, '..', 'songduke', 'ypb.php'),
  path.resolve(root, '..', 'songduke', 'ypb-pc.php'),
];

if (!fs.existsSync(src)) {
  console.error('[sync-yin-dui-yi-split] missing', src);
  process.exit(1);
}
if (!fs.existsSync(destDir)) {
  console.error('[sync-yin-dui-yi-split] songduke js not found at', destDir);
  process.exit(1);
}

const body = fs.readFileSync(src);
fs.writeFileSync(dest, body);
const stamp = crypto.createHash('sha1').update(body).digest('hex').slice(0, 10);
const re = /tenonrailYinDuiYiSplit\.js\?v=[^"']+/g;
let stamped = 0;
for (const page of pages) {
  if (!fs.existsSync(page)) {
    console.warn('[sync-yin-dui-yi-split] skip missing', page);
    continue;
  }
  const prev = fs.readFileSync(page, 'utf8');
  const next = prev.replace(re, 'tenonrailYinDuiYiSplit.js?v=' + stamp);
  if (next === prev) {
    if (!/tenonrailYinDuiYiSplit\.js\?v=/.test(prev)) {
      console.warn('[sync-yin-dui-yi-split] no ?v= tag in', path.basename(page));
    }
  } else {
    fs.writeFileSync(page, next);
    stamped++;
  }
}
console.log('[sync-yin-dui-yi-split] ok →', dest, 'v=' + stamp, 'pages=' + stamped);
