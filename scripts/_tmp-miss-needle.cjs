'use strict';
// 一次性只读脚本：比对当轮台账的 wall needle 与新方案 §变更日志 已登记的 `不采纳：` 行，
// 打印方案里还没点名的 needle（逐字节比较，字节级差异要能看出来）。跑完删掉。
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const rows = fs.readFileSync(path.join(ROOT, 'docs', 'plan-exec', '耗时复盘', '_台账.jsonl'), 'utf8')
  .split(/\r?\n/).filter(Boolean).map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
  .filter(function (r) { return r && Array.isArray(r.samples) && r.samples.length > 0; });
const plan = fs.readFileSync(path.join(ROOT, 'docs', '鲁班锁-在途稿冲击量与骨架差集实施方案.md'), 'utf8');
const miss = [];
const seen = {};
rows.forEach(function (r) {
  (r.samples || []).forEach(function (s) {
    if (!s || String(s.wall || '') !== '1') return;
    const n = String(s.needle || '');
    if (!n || seen[n]) return;
    seen[n] = 1;
    if (plan.indexOf('不采纳：`' + n + '`') < 0 && plan.indexOf('采纳：`' + n + '`') < 0) miss.push(n);
  });
});
process.stdout.write('MISS ' + miss.length + '\n');
miss.forEach(function (n) {
  process.stdout.write('[' + n.split('').map(function (c) { return c.charCodeAt(0) > 127 ? 'U+' + c.charCodeAt(0).toString(16) : c; }).join('') + ']\n');
});
