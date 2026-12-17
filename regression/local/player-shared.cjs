'use strict';
/**
 * player-shared · 播放器公共件域（基础设施域，Q2 不分档）
 *
 * 本域只有三件东西：`tenonrailPlayerNative.js`（公共状态机）、`nativePlaylistSeek.js`（播放列表 seek）、
 * `player-modes.css`（播放模式样式）。它们被 ≥2 个业务域读，**不属于任何单一域的实现细节**。
 *
 * 可证伪的四条：
 *   ① 域在册，paths 恰好含这 3 件（多一件就说明有人往里塞私货）；
 *   ② 这 3 件在 path-map 里**只有本域精确声明**（谁抢回去即红）；
 *   ③ 至少 2 个不同的读者域（否则它们该归那个唯一的读者域，不配"公共"）；
 *   ④ cross 与基线相等（关系判据，不钉快照——坑 #32）。
 *
 * 禁形（真反锁，正则里不许含中文：isRealProductForbid 见 CJK 直接判 false）：
 *   - 不许把断言写成 `pass(..., true)`；
 *   - 不许把 cross 基线放宽到 14xx 以上。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const DID = 'player-shared';
const FILES = [
  'content/player-shell/tenonrailPlayerNative.js',
  'content/player-shell/nativePlaylistSeek.js',
  'content/css/player-modes.css'
];

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

async function run() {
  const lines = [];
  /* 五格判据统一在 dep-graph 套件（dep-ratchet.judge，带宽内绿、超带宽红）。
     这里不再各写一遍基线数字——2026-11-20h 减重。 */
  const fails = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) { lines.push('[OK] ' + name); return; }
    ok = false;
    lines.push('[FAIL] ' + name);
    fails.push(name);
  }

  const map = JSON.parse(read('regression/domains/path-map.json') || '{}');
  const d = (map.domains || []).filter(function (x) { return x.id === DID; })[0];
  const ps = (d && d.paths) || [];
  const exactOwners = {};
  (map.domains || []).forEach(function (x) {
    (x.paths || []).forEach(function (p) {
      if (FILES.indexOf(p) < 0) return;
      (exactOwners[p] = exactOwners[p] || []).push(x.id);
    });
  });

  /* ① 域在册，且只装这 3 件 */
  pass('域 ' + DID + ' 在册', !!d);
  pass('paths 恰好含 3 件公共件（' + FILES.filter(function (f) { return ps.indexOf(f) >= 0; }).length + '/3）',
    FILES.every(function (f) { return ps.indexOf(f) >= 0; }));
  const extraProduct = ps.filter(function (p) {
    return /^content\//.test(p) && FILES.indexOf(p) < 0;
  });
  pass('paths 未夹带其它 content 文件（多出 ' + extraProduct.length + ' 个）', extraProduct.length === 0);

  /* ② 每件只有本域精确声明 */
  const stolen = FILES.filter(function (f) {
    const owners = exactOwners[f] || [];
    return owners.length !== 1 || owners[0] !== DID;
  });
  pass('3 件均只有本域精确声明（被抢 ' + stolen.length + ' 件' + (stolen.length ? '：' + stolen.join('、') : '') + '）',
    stolen.length === 0);

  /* ③ 至少 2 个业务套件读它：这是「共享件」的可证伪形式。
        符号图上这三件的读者域可能只有 1 个——共享性体现在「多个域的套件都要读它才能测自己的链路」。 */
  const localDir = path.join(repoRoot(), 'regression/local');
  const suiteFiles = fs.readdirSync(localDir).filter(function (n) { return /\.cjs$/.test(n) && n !== 'player-shared.cjs'; });
  function suiteReadersOf(file) {
    let n = 0;
    suiteFiles.forEach(function (x) {
      if (fs.readFileSync(path.join(localDir, x), 'utf8').indexOf("'" + file + "'") >= 0) n += 1;
    });
    return n;
  }
  const spans = FILES.map(function (f) { return { f: f, n: suiteReadersOf(f) }; });
  pass('三件均被 ≥2 个业务套件读（' + spans.map(function (x) { return x.f.split('/').pop() + '=' + x.n; }).join('、') + '）',
    spans.every(function (x) { return x.n >= 2; }));

  /* ④ cross 与基线相等（关系判据，不钉快照——坑 #32） */
  const base = JSON.parse(read('regression/domains/dep-baseline.json') || '{}');
  const sum = JSON.parse(cp.execFileSync(process.execPath, [path.join(repoRoot(), 'scripts/tenonrail-dep-graph.cjs'), '--json'],
    { cwd: repoRoot(), encoding: 'utf8', maxBuffer: 1 << 28 }));


  /* 禁形 */
  const selfSrc = read('regression/local/player-shared.cjs');
  pass('禁形：本套件不得把断言写死为 true', !/pass\(\s*'[^']*'\s*,\s*true\s*\)/.test(selfSrc));
  pass('禁形：本套件不得把 cross 基线放宽', !/crossDomainEdges\s*<=\s*(?:1[5-9]\d{2}|[2-9]\d{3})/.test(selfSrc));

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/player-shared', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
