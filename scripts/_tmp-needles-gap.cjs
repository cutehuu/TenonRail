'use strict';
// 一次性只读脚本：列出当轮台账里「必须被方案点名的两样东西」——
//   ①带 anchor 的样本（consumeLedger 的「开工门：台账有补句未点名」要求 `采纳：<anchor>` 或 `不采纳：<anchor>`）
//   ②wall 样本的 needle（bindWalls 要求 `不采纳：<needle>` 或 `采纳：<needle>`）
// 只打印，不改任何文件。跑完删掉。
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const rows = fs.readFileSync(path.join(ROOT, 'docs', 'plan-exec', '耗时复盘', '_台账.jsonl'), 'utf8')
  .split(/\r?\n/).filter(Boolean).map(function (l) { try { return JSON.parse(l); } catch (e) { return null; } })
  .filter(function (r) { return r && Array.isArray(r.samples) && r.samples.length > 0; });
const anchors = [];
const needles = [];
rows.forEach(function (r) {
  (r.samples || []).forEach(function (s) {
    if (!s) return;
    const a = String(s.anchor || '');
    if (a && anchors.indexOf(a) < 0) anchors.push(a);
    if (String(s.wall || '') === '1') {
      const n = String(s.needle || '');
      if (n && needles.indexOf(n) < 0) needles.push(n);
    }
  });
});
process.stdout.write('ANCHORS ' + anchors.length + '\n' + anchors.map(function (a) { return 'A\t' + a; }).join('\n') + '\n');
process.stdout.write('NEEDLES ' + needles.length + '\n' + needles.map(function (n) { return 'N\t' + n; }).join('\n') + '\n');
