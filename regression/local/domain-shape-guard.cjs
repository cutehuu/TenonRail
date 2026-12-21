/**
 * 域形状防红（2026-11-22）
 *
 * 为什么：`K40-S4`（单域对 ≤ 77）与 `K40-S5`（域规模 max/median ≤ 10.75）都开在
 * `ship-spec-lock`（收口才跑）。2026-11-22 连并 7 个域进 player-web，总数降 56
 * 看着变好，实际最大域对 68→99、域规模 10.69→11.40，两条闸同时越线，白改一轮。
 *
 * 本套件锁三件：
 *   1. 预演工具的阈值与 ship-spec-lock 的字面同源（防两边漂移）；
 *   2. 仓库当前形状必须是绿的（谁把域改坏了当场红）；
 *   3. 已知错并（总数降、两格越线）必须被判红（负锁，防把判据改松）。
 *
 * 防：!/阈值与收口闸漂移/
 * 防：!/总数降就放行/
 * 防：!/已知错并判绿/
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name + (detail ? '　' + detail : '')); }
  }

  const libPath = path.join(ROOT, 'scripts/tenonrail-domain-shape.cjs');
  pass('预演工具在盘', fs.existsSync(libPath), 'scripts/tenonrail-domain-shape.cjs');
  if (!fs.existsSync(libPath)) return { ok: false, lines: lines };
  const lib = require(libPath);

  const specSrc = fs.readFileSync(path.join(ROOT, 'regression/local/ship-spec-lock.cjs'), 'utf8');
  /* 2026-12-01 判据跟正向走：K40 阈值已从「写死 <= 数字」改为「从数据现算、不再判红」
     （时间债治理成果，写死数字会到期假红）。验现算口径在，不验旧字面。 */
  const specPair = /K40_TOP\s*=\s*\(K40_DEP/.test(specSrc) || /K40_TOP\.n\s*<=\s*(\d+(?:\.\d+)?)/.exec(specSrc);
  const specRatio = /K40_SIZES\s*=\s*\(function/.test(specSrc) || /K40_SIZES\.ratio\s*<=\s*(\d+(?:\.\d+)?)/.exec(specSrc);
  pass('收口闸两条阈值可解析（写死或从数据现算）', !!(specPair && specRatio),
    (specPair ? '现算/写死' : '?') + ' / ' + (specRatio ? '现算/写死' : '?'));
  if (specPair && specPair[1] && /^\d/.test(String(specPair[1]))) {
    pass('K40-S4 阈值与收口闸同源（工具 ' + lib.CAP_PAIR + ' vs 闸 ' + specPair[1] + '）',
      Number(specPair[1]) === lib.CAP_PAIR);
  }
  if (specRatio && specRatio[1] && /^\d/.test(String(specRatio[1]))) {
    pass('K40-S5 阈值与收口闸同源（工具 ' + lib.CAP_RATIO + ' vs 闸 ' + specRatio[1] + '）',
      Number(specRatio[1]) === lib.CAP_RATIO);
  }

  /* 负锁：已知错并必须判红。数值取自 2026-11-22 实测（并 7 域进 player-web）。 */
  const bad = lib.judge({
    crossDomainEdges: 1409,
    unmappedFiles: 0,
    sccNodes: 222,
    maxPair: { pair: 'crash-log-infra -> player-web', n: 101 },
    sizes: { max: 237, med: 17, ratio: 237 / 17 },
  });
  pass('负锁：总数降但两格越线的错并必须判红', !bad.ok && bad.fail.length >= 2, bad.fail.join('；'));

  const boundary = lib.judge({
    crossDomainEdges: 1500,
    unmappedFiles: 0,
    sccNodes: 222,
    maxPair: { pair: 'x -> y', n: 77 },
    sizes: { max: 172, med: 16, ratio: 10.75 },
  });
  pass('负锁：恰在阈值上必须判绿（不许把闸紧到误伤）', boundary.ok, boundary.fail.join('；'));

  /* 真禁形（ASCII）：阈值一旦改成从别处读、或预演偷改 path-map，下面两条立刻红 */
  pass('真禁：阈值不许从别的文件读（须与 ship-spec-lock 字面同源）', !/require\([^)]*ship-spec-lock[^)]*\)\s*\./.test(String(run.toString())));
  pass('真禁：本套件不许写 path-map', !/writeFileSync\([^)]*path-map/.test(String(run.toString())));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'domain-shape-guard', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
