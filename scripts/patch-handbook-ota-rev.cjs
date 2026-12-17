#!/usr/bin/env node
/**
 * 只改运维手册顶部「OTA revision **数字**」那一处。
 * 禁止对手册做 StrReplace / Read 全文（会卡死对话）。
 *
 *   node scripts/patch-handbook-ota-rev.cjs 1789316690
 */
'use strict';

const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'docs', '鲁班锁-运维维护手册.md');
const rev = String(process.argv[2] || '').trim();
if (!/^\d{8,}$/.test(rev)) {
  console.error('usage: node scripts/patch-handbook-ota-rev.cjs <otaRevision>');
  process.exit(2);
}

const raw = fs.readFileSync(file, 'utf8');
const nl = raw.indexOf('\n');
const headEnd = raw.indexOf('\n## 写在最前 · 报错');
if (nl < 0 || headEnd < 0 || headEnd > 4000) {
  console.error('[patch-handbook-ota-rev] header not found');
  process.exit(1);
}
const head = raw.slice(0, headEnd);
const rest = raw.slice(headEnd);
const next = head.replace(/OTA revision \*\*\d+\*\*/, 'OTA revision **' + rev + '**');
if (next === head) {
  if (head.indexOf('OTA revision **' + rev + '**') >= 0) {
    console.log('[patch-handbook-ota-rev] already ' + rev);
    process.exit(0);
  }
  console.error('[patch-handbook-ota-rev] no OTA revision token in header');
  process.exit(1);
}
fs.writeFileSync(file, next + rest);
console.log('[patch-handbook-ota-rev] OTA revision **' + rev + '**');
