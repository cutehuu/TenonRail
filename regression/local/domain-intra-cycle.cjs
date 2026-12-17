'use strict';
// 防：!/intra-up/ 域内三数升高即红；防：!/intra-base-missing/ 基线缺失即红
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function run() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }

  const runSrc = read('regression/run.cjs');
  const prev = "    require('./local/dep-graph.cjs'),";
  const act = "    require('./local/domain-intra-cycle.cjs'),";
  pass('intra-next：域内套件紧跟依赖图套件', runSrc.indexOf(act) >= 0
    && runSrc.indexOf(act) > runSrc.indexOf(prev));
  const tool = read('scripts/tenonrail-dep-graph.cjs');
  pass('intra-field：工具出三格域内计数', tool.indexOf('intraDomainSccCount') >= 0
    && tool.indexOf('intraDomainSccNodes') >= 0 && tool.indexOf('intraDomainMaxScc') >= 0);
  pass('防：!/nontrivialScc/ 域内计数必须取分量', /const intraDomainSccs = nontrivialScc\.filter/.test(tool));
  pass('防：!/intraDomainSccs = sccs\.filter/ 域内计数不许直接筛全部文件', !/intraDomainSccs = sccs\.filter/.test(tool));
  pass('防：!/crossPairs/ 域内计数不许拿跨域边顶替', !/intraDomainSccs = crossPairs/.test(tool));
  const basePath = path.join(root, 'regression/domains/intra-domain-baseline.json');
  pass('intra-base-missing：基线在盘且三键齐全', fs.existsSync(basePath)
    && (function () {
      const b = JSON.parse(fs.readFileSync(basePath, 'utf8'));
      return typeof b.intraDomainSccCount === 'number'
        && typeof b.intraDomainSccNodes === 'number'
        && typeof b.intraDomainMaxScc === 'number';
    })());
  if (!fs.existsSync(basePath)) return { ok: false, lines: lines };
  const base = JSON.parse(fs.readFileSync(basePath, 'utf8'));
  const depBase = JSON.parse(read('regression/domains/dep-baseline.json'));
  const out = execFileSync(process.execPath, [path.join(root, 'scripts/tenonrail-dep-graph.cjs'), '--json', '--max-cycle=100000'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const sum = JSON.parse(out);
  pass('intra-up：域内 SCC 三数不升', sum.intraDomainSccCount <= base.intraDomainSccCount
    && sum.intraDomainSccNodes <= base.intraDomainSccNodes
    && sum.intraDomainMaxScc <= base.intraDomainMaxScc);
  /* 全图五格不在这里自己比：调统一判据（带宽内绿、超带宽红并点名超几点）。
     以前写成 <= 硬比较，涨 1 点就红，和 dep-graph 那条成了两处判据。 */
  const depJudge = require('../../scripts/lib/dep-ratchet.cjs').judge(
    { unmappedFiles: sum.unmappedFiles, crossDomainEdges: sum.crossDomainEdges,
      sccNodes: sum.sccNodes, maxScc: sum.maxScc, multiWriterSymbols: sum.multiWriterSymbols },
    depBase, Date.now());
  pass('keep-base：全图五格走统一判据（带宽内绿、超带宽红）', depJudge.ok === true);
  const selfSrc = read('regression/local/domain-intra-cycle.cjs');
  pass('keep-base-source：全图五格读 dep-baseline', selfSrc.indexOf('regression/domains/dep-baseline.json') >= 0
    && !/sum\.crossDomainEdges\s*<=\s*1479/.test(selfSrc));
  pass('防：!/intraDomainSccCount\\s*:\\s*0/ 基线不许写 0 冒充清零', !/"intraDomainSccCount"\s*:\s*0/.test(read('regression/domains/intra-domain-baseline.json')));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/domain-intra-cycle', run: run };
