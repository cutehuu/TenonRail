#!/usr/bin/env node
'use strict';
/**
 * 文件「是不是别人正在改」的机器判定（热窗 = mtime，默认 10 分钟）
 * 热窗 mtime 判定；登记册只收 `scripts/tenonrail-*.cjs`，能力放在 lib。
 */
const fs = require('fs');
const path = require('path');

const HOT_MINUTES_DEFAULT = 10;

function argVal(argv, name) {
  const hit = argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0] || '';
  return hit ? hit.slice(name.length + 3) : '';
}

function ageMinutes(abs) {
  try {
    const st = fs.statSync(abs);
    return (Date.now() - st.mtimeMs) / 60000;
  } catch (e) {
    return null;
  }
}

function main() {
  const argv = process.argv.slice(2);
  const json = argv.indexOf('--json') >= 0;
  const requireCold = argv.indexOf('--require-cold') >= 0;
  const minutes = Number(argVal(argv, 'minutes')) || HOT_MINUTES_DEFAULT;
  const targets = argv.filter(function (a) { return a && a.indexOf('--') !== 0; });
  if (!targets.length) {
    console.log([
      '用法：',
      '  node scripts/lib/tenonrail-file-mtime.cjs <路径...>                 打印年龄与判定（默认热窗 ' + HOT_MINUTES_DEFAULT + ' 分钟）',
      '  node scripts/lib/tenonrail-file-mtime.cjs --json <路径...>           机器可读',
      '  node scripts/lib/tenonrail-file-mtime.cjs --minutes=3 <路径...>      自定义热窗',
      '  node scripts/lib/tenonrail-file-mtime.cjs --require-cold <路径...>   有热件退 7',
    ].join('\n'));
    return 2;
  }
  const rows = targets.map(function (rel) {
    const abs = path.isAbsolute(rel) ? rel : path.join(process.cwd(), rel);
    const age = ageMinutes(abs);
    const exists = age != null;
    return {
      path: rel,
      exists: exists,
      ageMinutes: exists ? Number(age.toFixed(1)) : null,
      hot: exists ? age < minutes : false,
      verdict: !exists ? 'missing' : (age < minutes ? 'hot' : 'cold'),
    };
  });
  const hots = rows.filter(function (r) { return r.hot; });
  if (json) {
    console.log(JSON.stringify({ hotWindowMinutes: minutes, rows: rows, hots: hots.length }, null, 2));
  } else {
    console.log('[file-mtime] 热窗 ' + minutes + ' 分钟；热件 ' + hots.length + ' / ' + rows.length);
    rows.forEach(function (r) {
      console.log('  ' + (r.hot ? '[HOT ] ' : (r.exists ? '[cold] ' : '[miss] ')) + r.path
        + (r.ageMinutes == null ? '' : '　' + r.ageMinutes + ' 分钟前'));
    });
    if (hots.length) console.log('  判定：有热件 ⇒ 等它落定（或明确交接）再动；其余均可改。');
    else console.log('  判定：全部冷 ⇒ 不算并窗，可以改。');
  }
  return (requireCold && hots.length) ? 7 : 0;
}

module.exports = { ageMinutes: ageMinutes, HOT_MINUTES_DEFAULT: HOT_MINUTES_DEFAULT };
if (require.main === module) process.exit(main());