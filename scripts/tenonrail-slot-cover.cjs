#!/usr/bin/env node
/* 槽位 ⊇ 机器旗标 对账普查（规范 §6.2/§6.3）。
   用法：node scripts/tenonrail-slot-cover.cjs [--json]
   旗标来源＝机器自己解析的旗标（argVal/argv.indexOf/_flags.has/includes），
   不取源码任意字面（那会把 git 的 --name-only/--cached 也算进来）。
   判据：slots ⊇ (机器旗标 − manualFlags − 内部旗标)；不覆盖即红。
*/
'use strict';
/* ③ 对账 v2：旗标来源改为「机器自己解析的旗标」——
   只认 argVal('--x') / argv.indexOf('--x') / _flags.has('--x') / .includes('--x') 这类**解析调用**，
   不认源码里任意字符串字面（那样会把 git 的 --name-only / --cached 也算进来，噪声淹没信号）。
   这样 13 台没有 --flags 的机器也能对账，且判据没有被放宽。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

const INTERNAL = /^--(help|self-check|flags|dry-run|guide|verbose|json|version)$/;

function ownFlags(file) {
  const src = fs.readFileSync(file, 'utf8');
  const set = new Set();
  const re = /(?:argVal|argval|argIndexOf|flagVal|has|indexOf|includes|startsWith|filter)\s*\(\s*'(--[a-z0-9-]+)'/g;
  let m;
  while ((m = re.exec(src)) !== null) set.add(m[1]);
  /* 形如 a.indexOf('--x') / arg === '--x' */
  const re2 = /['"](--[a-z0-9-]{2,})['"]\s*(?:===|!==|===|==)/g;
  while ((m = re2.exec(src)) !== null) set.add(m[1]);
  const re3 = /(?:===|!==)\s*['"](--[a-z0-9-]{2,})['"]/g;
  while ((m = re3.exec(src)) !== null) set.add(m[1]);
  return Array.from(set).filter(function (f) { return !INTERNAL.test(f); }).sort();
}

const ci = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/manifests/console-intents.json'), 'utf8'));
const intents = ci.intents || [];
const rows = [];

intents.forEach(function (it) {
  const m = String(it.machine || '');
  const file = [path.join(ROOT, 'scripts', m + '.cjs'), path.join(ROOT, 'scripts', 'lib', m + '.cjs')]
    .find(function (p) { return fs.existsSync(p); });
  if (!file) { rows.push({ id: it.id, note: '机器文件不存在' }); return; }
  const flags = ownFlags(file);
  const slots = Object.keys(it.slots || {});
  const manual = (it.manualFlags || []).map(String);
  /* 2026-12-07：§6.3 的判据是 slots ∪ manualFlags ∪ internalFlags ⊇ 机器旗标。
     internalFlags＝中控 --exec 隐含的写面与只读控制（逐台声明，不是整表照抄）。 */
  const internal = (it.internalFlags || []).map(String);
  const uncovered = flags.filter(function (f) {
    return slots.indexOf(f.replace(/^--/, '')) < 0 && manual.indexOf(f) < 0 && internal.indexOf(f) < 0;
  });
  rows.push({ id: it.id, n: flags.length, slots: slots, manual: manual.length, internal: internal.length, uncovered: uncovered });
});

console.log('=== 槽位 ⊇ 机器自己解析的旗标 ===');
rows.forEach(function (x) {
  if (x.note) { console.log('  ' + String(x.id).padEnd(9) + x.note); return; }
  console.log('  ' + String(x.id).padEnd(9) + ' 旗标' + String(x.n).padStart(3) + '  manual=' + String(x.manual).padStart(2) + ' internal=' + String(x.internal).padStart(2)
    + (x.uncovered.length ? '  到不了(' + x.uncovered.length + '): ' + x.uncovered.join(' ') : '  —— 全覆盖'));
});
const totalUn = rows.reduce(function (a, r) { return a + ((r.uncovered || []).length); }, 0);
console.log('\n合计正门到不了：' + totalUn + ' 个');
