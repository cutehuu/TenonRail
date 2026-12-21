'use strict';
/* 防：!/UserHeader/（零增益样本割后 delta 必须为 0）
   防：!/NoSuchSymbol/（图里没有的符号必须无 delta）
   防：!/base.maxScc === base.maxScc/（基线自己比自己） */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

const WRITE_RE = /(?:global|window)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
const READ_RE = /(?:global|window)\.([A-Za-z_$][\w$]*)/g;

function read(rel) {
  return fs.readFileSync(path.join(repoRoot(), rel), 'utf8');
}

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    const abs = path.join(dir, name);
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      if (name === 'vendor' || name === 'three' || name === 'node_modules') continue;
      walk(abs, out);
      continue;
    }
    if (!/\.js$/i.test(name) || /\.min\.js$/i.test(name)) continue;
    out.push(abs);
  }
  return out;
}

function relPosix(root, abs) {
  return path.relative(root, abs).replace(/\\/g, '/');
}

function buildEdges(root) {
  const writes = {};
  const reads = {};
  const edgeSym = {};
  const adj = {};
  // B2：内建名（fetch/Audio 等）的 `global.X =` 是覆盖式赋值，不是定义，不进环、不产边。
  // 这份内联实现必须和 scripts/tenonrail-dep-graph.cjs 同口径，否则「内联 Tarjan 与工具一致」这条
  // 交叉验证就成了两条不同算法在比谁错得更少（坑 #30 的连带面）。
  const builtin = {};
  const builtinFile = path.join(root, 'regression', 'domains', 'builtin-globals.json');
  if (fs.existsSync(builtinFile)) {
    (JSON.parse(fs.readFileSync(builtinFile, 'utf8')).globals || []).forEach(function (g) { builtin[g.symbol] = 1; });
  }
  walk(path.join(root, 'content'), []).forEach(function (abs) {
    const r = relPosix(root, abs);
    const src = fs.readFileSync(abs, 'utf8');
    let m;
    const wrote = {};
    WRITE_RE.lastIndex = 0;
    while ((m = WRITE_RE.exec(src))) {
      const s = m[1];
      wrote[s] = 1; // 先写后读同文件不算读：patch 写点同样置位
      if (builtin[s]) continue; // 内建名覆盖式赋值：不产定义边
      (writes[s] = writes[s] || new Set()).add(r);
    }
    READ_RE.lastIndex = 0;
    while ((m = READ_RE.exec(src))) {
      const s = m[1];
      if (wrote[s]) continue;
      (reads[s] = reads[s] || new Set()).add(r);
    }
  });
  Object.keys(writes).forEach(function (s) {
    const ws = Array.from(writes[s]);
    const rs = reads[s] ? Array.from(reads[s]) : [];
    ws.forEach(function (w) {
      rs.forEach(function (rd) {
        if (w === rd) return;
        (adj[w] = adj[w] || new Set()).add(rd);
        edgeSym[w + '->' + rd] = s;
      });
    });
  });
  return { writes: writes, reads: reads, edgeSym: edgeSym, adj: adj };
}

function sccOf(adj) {
  const index = {};
  const low = {};
  const onStack = {};
  const stack = [];
  const sccs = [];
  let seq = 0;
  Object.keys(adj).forEach(function (root) {
    if (index[root] !== undefined) return;
    const work = [[root, 0]];
    while (work.length) {
      const frame = work[work.length - 1];
      const node = frame[0];
      if (frame[1] === 0) {
        index[node] = seq;
        low[node] = seq;
        seq += 1;
        stack.push(node);
        onStack[node] = true;
      }
      const outs = adj[node] ? Array.from(adj[node]) : [];
      let advanced = false;
      while (frame[1] < outs.length) {
        const next = outs[frame[1]];
        frame[1] += 1;
        if (index[next] === undefined) {
          work.push([next, 0]);
          advanced = true;
          break;
        }
        if (onStack[next]) low[node] = Math.min(low[node], index[next]);
      }
      if (advanced) continue;
      if (low[node] === index[node]) {
        const comp = [];
        let w;
        do {
          w = stack.pop();
          onStack[w] = false;
          comp.push(w);
        } while (w !== node);
        sccs.push(comp);
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1][0];
        low[parent] = Math.min(low[parent], low[node]);
      }
    }
  });
  const nt = sccs.filter(function (c) { return c.length > 1; });
  nt.sort(function (a, b) { return b.length - a.length; });
  const sccNodes = nt.reduce(function (a, c) { return a + c.length; }, 0);
  return {
    maxScc: nt.length ? nt[0].length : 0,
    sccNodes: sccNodes,
    sccCount: nt.length,
    big: nt[0] || []
  };
}

function cutInfo(graph, symbol) {
  const adj = {};
  let removed = 0;
  let inBig = 0;
  const big = new Set(graph.baseBig || []);
  Object.keys(graph.edgeSym).forEach(function (k) {
    const i = k.indexOf('->');
    const w = k.slice(0, i);
    const rd = k.slice(i + 2);
    if (graph.edgeSym[k] === symbol) {
      removed += 1;
      if (big.has(w) && big.has(rd)) inBig += 1;
      return;
    }
    (adj[w] = adj[w] || new Set()).add(rd);
  });
  const after = sccOf(adj);
  return {
    removed: removed,
    edgesInBig: inBig,
    maxScc: after.maxScc,
    sccNodes: after.sccNodes,
    deltaMaxScc: graph.base.maxScc - after.maxScc,
    deltaSccNodes: graph.base.sccNodes - after.sccNodes
  };
}

function judgeCut(row) {
  if (row.symbol === 'UserHeader' && row.deltaMaxScc !== 0) return false;
  if (row.symbol === 'NoSuchSymbol' && row.deltaMaxScc !== 0) return false;
  if (row.symbol === 'TenonRailCrashLog') {
    /* 两态（K37-a-1 起）：枢纽仍在大环内 ⇒ 割它必须降 maxScc，否则是假枢纽；
       已摘出大环（edgesInBig=0）⇒ 割它零收益才是目标态，此时不许再报正增益（读数自相矛盾即红）。
       强度不削：在环内零增益仍红、环内正增益仍绿、环外必须恰好零收益。 */
    if (row.edgesInBig === 0) return row.deltaMaxScc === 0;
    return row.deltaMaxScc > 0;
  }
  return true;
}

async function run() {
  const lines = [];
  /* 五格判据统一在 dep-graph 套件（dep-ratchet.judge，带宽内绿、超带宽红）。
     这里不再各写一遍基线数字——2026-11-20h 减重。 */
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const root = repoRoot();
  const tool = read('scripts/tenonrail-dep-graph.cjs');
  pass('写正则与工具同源', tool.indexOf('const WRITE_RE = /(?:global|window)') >= 0 && tool.indexOf('const READ_RE = /(?:global|window)') >= 0);
  const ring = sccOf({ a: new Set(['b']), b: new Set(['c']), c: new Set(['a']) });
  pass('三环夹具 maxScc=3', ring.maxScc === 3 && ring.sccNodes === 3);
  pass('单点不是环', sccOf({ only: new Set() }).maxScc === 0);
  const built = buildEdges(root);
  const live = sccOf(built.adj);
  const base = JSON.parse(read('regression/domains/dep-baseline.json'));
  const spawned = JSON.parse(execFileSync(process.execPath, [path.join(root, 'scripts/tenonrail-dep-graph.cjs'), '--json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  }));
  pass('内联 Tarjan 与工具 --json 一致', live.maxScc === spawned.maxScc && live.sccNodes === spawned.sccNodes);
  // 原来后半段写死 `base.maxScc === 373 && base.sccNodes === 379`——那是把某一时刻的读数钉进判据，
  // 基线合法收紧就误红（坑 #32）。要防的是「现网高于基线」，关系本身不需要具体数字。

  const graph = { edgeSym: built.edgeSym, base: live, baseBig: live.big };
  const hub = cutInfo(graph, 'TenonRailCrashLog');
  const uh = cutInfo(graph, 'UserHeader');
  const fake = cutInfo(graph, 'NoSuchSymbol');
  lines.push('[读数] json maxScc=' + spawned.maxScc + ' sccNodes=' + spawned.sccNodes + ' edges=' + spawned.edges);
  lines.push('[读数] CrashLog removed=' + hub.removed + ' inBig=' + hub.edgesInBig + ' after=' + hub.maxScc + '/' + hub.sccNodes + ' d=' + hub.deltaMaxScc + '/' + hub.deltaSccNodes);
  lines.push('[读数] UserHeader removed=' + uh.removed + ' inBig=' + uh.edgesInBig + ' d=' + uh.deltaMaxScc + '/' + uh.deltaSccNodes);
  lines.push('[读数] NoSuchSymbol removed=' + fake.removed + ' d=' + fake.deltaMaxScc + '/' + fake.deltaSccNodes);
  pass('枢纽 TenonRailCrashLog 割后 maxScc 下降（已摘出大环时零收益＝目标态）',
    judgeCut({ symbol: 'TenonRailCrashLog', deltaMaxScc: hub.deltaMaxScc, edgesInBig: hub.edgesInBig }));
  pass('防：!/UserHeader/ 零增益', uh.deltaMaxScc === 0 && uh.deltaSccNodes === 0 && judgeCut({ symbol: 'UserHeader', deltaMaxScc: 0 }));
  pass('防：!/NoSuchSymbol/ 假符号无 delta', fake.removed === 0 && fake.deltaMaxScc === 0 && fake.deltaSccNodes === 0);
  pass('S4 夹具 UserHeader 正增益必须红', judgeCut({ symbol: 'UserHeader', deltaMaxScc: 1 }) === false);
  pass('S4 夹具 NoSuchSymbol 正增益必须红', judgeCut({ symbol: 'NoSuchSymbol', deltaMaxScc: 1 }) === false);
  const self = read('regression/local/scc-cut.cjs');
  pass('防：!/symbol === \'UserHeader\' && row.deltaMaxScc !== 0/', /symbol === 'UserHeader' && row.deltaMaxScc !== 0/.test(self));
  pass('防：!/symbol === \'NoSuchSymbol\' && row.deltaMaxScc !== 0/', /symbol === 'NoSuchSymbol' && row.deltaMaxScc !== 0/.test(self));
  const runSrc = read('regression/run.cjs');
  pass('已注册 require(\'./local/scc-cut.cjs\')', runSrc.indexOf("require('./local/scc-cut.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/scc-cut', run: run, sccOf: sccOf, cutInfo: cutInfo, judgeCut: judgeCut };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
