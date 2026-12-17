'use strict';
/**
 * 域形状闸（并域预演）· 2026-11-22
 *
 * 为什么有这件：K40-S4（单一域对 ≤ 77）与 K40-S5（域规模 max/median ≤ 10.75）
 * 都开在 `ship-spec-lock`（收口才跑）。动 path-map 的时候没人算这两格，
 * 等发版前才一次性红——2026-11-22 连并 7 个域进 player-web，
 * 总数降了 56 看着变好，实际把 crash-log-infra->player-web 从 68 抬到 99、
 * 域规模比从 10.69 抬到 11.40，两条闸同时越线，白改一轮。
 *
 * 所以这件做「指路」而不是「拦」：并域之前先跑，它把前后三格摆出来——
 *   跨域边总数（会奖励合并，单看它是坑）
 *   最大域对（真正防坨）
 *   域规模 max/median（真正防不均）
 * 越线时还会指出是「哪个域对涨了多少」，并给出「该拆不该并」的方向。
 *
 * 用法：
 *   node scripts/tenonrail-domain-shape.cjs --check
 *   node scripts/tenonrail-domain-shape.cjs --merge player-web=player-native,lyric-next-warm
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MAP = path.join(ROOT, 'regression/domains/path-map.json');
const CAP_PAIR = 77;
const CAP_RATIO = 10.75;

function readMap() { return JSON.parse(fs.readFileSync(MAP, 'utf8')); }
function writeMap(m) { fs.writeFileSync(MAP, JSON.stringify(m, null, 2) + String.fromCharCode(10), 'utf8'); }

function graphJson() {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/tenonrail-dep-graph.cjs'), '--json'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(out);
}

/* median 口径照 K40-S5：排序后取 s[floor(n/2)]，不插值 */
function shapeOf(g, map) {
  const sizes = (map.domains || []).map(function (d) { return (d.paths || []).length; }).sort(function (a, b) { return b - a; });
  const med = sizes[Math.floor(sizes.length / 2)] || 0;
  const max = sizes[0] || 0;
  const top = (g.topCrossDomain || [])[0] || { pair: '(none)', n: 0 };
  return {
    crossDomainEdges: g.crossDomainEdges,
    unmappedFiles: g.unmappedFiles,
    sccNodes: g.sccNodes,
    maxPair: top,
    sizes: { max: max, med: med, ratio: med > 0 ? max / med : 0 },
  };
}

function judge(s) {
  const fail = [];
  if (s.maxPair.n > CAP_PAIR) fail.push('K40-S4：最大域对 ' + s.maxPair.pair + ' = ' + s.maxPair.n + ' 条，上限 ' + CAP_PAIR);
  if (s.sizes.ratio > CAP_RATIO) fail.push('K40-S5：域规模 max/median = ' + s.sizes.max + '/' + s.sizes.med + ' = ' + s.sizes.ratio.toFixed(2) + '，上限 ' + CAP_RATIO);
  if (s.unmappedFiles !== 0) fail.push('unmappedFiles = ' + s.unmappedFiles + '（必须 0）');
  return { ok: fail.length === 0, fail: fail };
}

function fmt(s) {
  return [
    '  跨域边总数      ' + s.crossDomainEdges + '（单看它会奖励合并，别当健康度）',
    '  最大域对        ' + s.maxPair.pair + ' = ' + s.maxPair.n + ' 条（上限 ' + CAP_PAIR + '）',
    '  域规模 max/med  ' + s.sizes.max + '/' + s.sizes.med + ' = ' + s.sizes.ratio.toFixed(2) + '（上限 ' + CAP_RATIO + '）',
    '  unmapped / scc  ' + s.unmappedFiles + ' / ' + s.sccNodes,
  ].join(String.fromCharCode(10));
}

function simulateMerge(m, target, sources) {
  const t = (m.domains || []).find(function (d) { return d.id === target; });
  if (!t) return { ok: false, why: '目标域不存在：' + target };
  const missing = sources.filter(function (id) { return !(m.domains || []).some(function (d) { return d.id === id; }); });
  if (missing.length) return { ok: false, why: '源域不存在：' + missing.join(',') };
  const merged = JSON.parse(JSON.stringify(m));
  const mt = (merged.domains || []).find(function (d) { return d.id === target; });
  sources.forEach(function (id) {
    const d = (merged.domains || []).find(function (x) { return x.id === id; });
    mt.paths = Array.from(new Set((mt.paths || []).concat(d.paths || [])));
    merged.domains = merged.domains.filter(function (x) { return x.id !== id; });
  });
  return { ok: true, map: merged };
}

function main(argv) {
  const m = readMap();
  const before = shapeOf(graphJson(), m);
  const mergeArg = (function () {
    const i = argv.indexOf('--merge');
    return i >= 0 ? String(argv[i + 1] || '') : '';
  })();

  console.log('[域形状] 现状');
  console.log(fmt(before));
  const jb = judge(before);
  console.log('  判定            ' + (jb.ok ? '绿' : '红：' + jb.fail.join('；')));

  if (!mergeArg) {
    const onlyCheck = argv.indexOf('--check') >= 0;
    return onlyCheck && !jb.ok ? 1 : 0;
  }

  const parts = mergeArg.split('=');
  const target = parts[0];
  const sources = String(parts[1] || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  const sim = simulateMerge(m, target, sources);
  if (!sim.ok) { console.log('[域形状] 预演失败：' + sim.why); return 2; }

  const backup = fs.readFileSync(MAP, 'utf8');
  let after;
  try {
    writeMap(sim.map);
    after = shapeOf(graphJson(), sim.map);
  } finally {
    fs.writeFileSync(MAP, backup, 'utf8');
  }

  console.log('');
  console.log('[域形状] 预演：' + sources.join('+') + ' → ' + target);
  console.log(fmt(after));
  const ja = judge(after);
  console.log('  判定            ' + (ja.ok ? '绿' : '红：' + ja.fail.join('；')));

  console.log('');
  console.log('  差值：总数 ' + (after.crossDomainEdges - before.crossDomainEdges) +
    '，最大域对 ' + (after.maxPair.n - before.maxPair.n) +
    '，域规模比 ' + (after.sizes.ratio - before.sizes.ratio).toFixed(2));
  if (!ja.ok) {
    console.log('  指路：这并会让闸越线，别并。总量下降是因为边从跨域搬成域内，耦合没少——');
    console.log('        要么先拆最大的那个域（' + after.maxPair.pair + ' 的靶域），要么改「只定拥有者、不并域」。');
    return 1;
  }
  console.log('  指路：三格都在闸内，可以并。并完记得同笔写「块内怎么排」（AGENTS.md §④）。');
  return 0;
}

module.exports = { shapeOf: shapeOf, judge: judge, CAP_PAIR: CAP_PAIR, CAP_RATIO: CAP_RATIO };

if (require.main === module) {
  process.exit(main(process.argv.slice(2)) || 0);
}
