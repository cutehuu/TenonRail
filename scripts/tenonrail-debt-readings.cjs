'use strict';
/**
 * 债榜附页：近 24 小时线上计数。只写 docs/plan-exec/债榜-读数摘录.md。
 * 这是一窗快照，不是改前/改后成对，不改总账「读数」格。
 *
 *   node scripts/tenonrail-debt-readings.cjs
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'plan-exec', '债榜-读数摘录.md');
const PROBES = [
  ['playlist.window', '环 R 列表窗'],
  ['native-play.gap', '环 R 相邻间隔'],
  ['player-start.work', '出声结算，含 reason=fast'],
  ['ota.boot-rev-unknown', '冷启取不到在跑热更号'],
  ['tab.data-first', '页签首包，含动态四路'],
];

function extraOf(it) {
  if (!it || it.extra == null) return {};
  if (typeof it.extra === 'object') return it.extra;
  try { return JSON.parse(it.extra); } catch (e) { return {}; }
}

function tally(items, keyFn) {
  const m = {};
  items.forEach(function (it) {
    const k = keyFn(it) || '（空）';
    m[k] = (m[k] || 0) + 1;
  });
  return Object.keys(m).sort(function (a, b) { return m[b] - m[a]; }).map(function (k) {
    return k + ' ' + m[k];
  });
}

function pull(probe, read = require('./tenonrail-probe-baseline.cjs').readDetail) {
  let j;
  try { j = read({hours:24,probe}); }
  catch (e) { return {probe,err:String(e.message || e).slice(0,240)}; }
  const items = j.items;
  const shellN = items.filter(function (it) { return String(it.apk_raw || '').trim(); }).length;
  return {
    probe: probe,
    since: j.since,
    until: j.until,
    n: items.length,
    shellN: shellN,
    reasons: tally(items, function (it) { return extraOf(it).reason; }),
    tabs: probe === 'tab.data-first' ? tally(items, function (it) {
      const x = extraOf(it);
      return String(x.tab || '') + '/' + String(x.reason || '');
    }) : [],
  };
}

function selfCheck() {
  const assert = require('node:assert/strict');
  const probe = 'player-start.work';
  const ok = pull(probe,opts=>{
    assert.deepEqual(opts,{hours:24,probe});
    return {items:[{apk_raw:'2.0.119',extra:'{"reason":"slow"}'}]};
  });
  assert.equal(ok.n,1);
  assert.equal(ok.shellN,1);
  assert.deepEqual(ok.reasons,['slow 1']);
  const missing = pull(probe,()=>{throw Error('读数缺失');});
  assert.ok(missing.err && missing.n===undefined);
  assert.equal(pull(probe,()=>({items:[]})).n,0);
  console.log('[OK] 按原探针取足 24 小时明细，取数失败不能变成零行');
}

function main() {
  if (process.argv.includes('--self-check')) return selfCheck();
  const rows = PROBES.map(function (pair) {
    const row = pull(pair[0]);
    row.note = pair[1];
    process.stdout.write(pair[0] + ' n=' + (row.n == null ? 'err' : row.n) + '\n');
    return row;
  });
  if (rows.some(row=>row.err)) process.exitCode = 2;
  const L = [];
  L.push('# 鲁班锁 · 债榜读数摘录');
  L.push('');
  L.push('生成：`node scripts/tenonrail-debt-readings.cjs`。近 24 小时线上计数。');
  L.push('这是一窗快照，没有改前一对数。总账「读数」格保持未取。');
  L.push('');
  L.push('周期表后台请求量：`content/js/tenonrailCycleTable.js` 没有 `accept` 探针名，这窗量不到。');
  L.push('');
  rows.forEach(function (row) {
    L.push('## ' + row.probe);
    L.push('');
    L.push(row.note);
    L.push('');
    if (row.err) {
      L.push('量不到：' + row.err.replace(/\|/g, '/'));
      L.push('');
      return;
    }
    L.push('窗 ' + row.since + ' → ' + row.until + '。行数 ' + row.n + '。其中 apk_raw 非空 ' + row.shellN + '。');
    L.push('');
    L.push('reason：' + (row.reasons.join('；') || '无'));
    if (row.probe === 'native-play.gap') {
      L.push('入库条件是 gapMs≥2500（`content/player-shell/nativePlaylistTimeout.js`）。0 行表示这窗没有慢间隔入库。');
    }
    if (row.probe === 'tab.data-first') {
      L.push('成功 reason=ok 默认不入库。0 行表示这窗没有失败形入库。');
    }
    if (row.tabs.length) L.push('');
    if (row.tabs.length) L.push('tab/reason：' + row.tabs.join('；'));
    L.push('');
  });
  fs.writeFileSync(OUT, L.join('\n'), 'utf8');
  process.stdout.write('[debt-readings] 写入 docs/plan-exec/债榜-读数摘录.md\n');
}

if (require.main===module) main();
