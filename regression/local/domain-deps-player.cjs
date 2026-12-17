'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/(?:SdyPlayerDocExport|SdyPlayerDocVendors)/（播放页导出/供应商名不得丢）；防：!/SdyPlayerDocExport/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const gen = require('../../scripts/tenonrail-domain-deps.cjs');
const DOMAIN = 'player';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function inDomain(rel, paths) { return paths.some(function (p) { return p.endsWith('/') ? rel.indexOf(p) === 0 : rel === p; }); }
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const decl = JSON.parse(read('regression/domains/player/deps.json'));
  const cfg = gen.configOf(DOMAIN);
  const pm = JSON.parse(read('regression/domains/path-map.json'));
  const dom = pm.domains.filter(function (d) { return d.id === 'player-web'; })[0];
  const order = []; const vs = read(cfg.versionList); const re = /'([^']+\.js)'/g; let m; while ((m = re.exec(vs))) order.push('content/' + m[1]);
  const fresh = gen.scan(DOMAIN);
  pass('P1 声明版本 1', decl.version === 1 && decl.domain === 'player');
  pass('P2 7 件全覆盖', decl.files.length === cfg.files.length && cfg.files.every(function (f) { return decl.files.some(function (x) { return x.file === f; }); }));
  pass('P3 每件在 player-web 域', decl.files.every(function (x) { return inDomain(x.file, dom.paths); }));
  pass('P4 provides/requires 合形', decl.files.every(function (x) { return Array.isArray(x.provides) && Array.isArray(x.requires) && x.provides.every(function (n) { return x.requires.indexOf(n) < 0; }); }));
  pass('P5 每件在版本清单', decl.files.every(function (x) { return order.indexOf(x.file) >= 0; }));
  pass('P6 声明与现扫一致', JSON.stringify(decl.files) === JSON.stringify(fresh.files) && JSON.stringify(decl.sharedWriters) === JSON.stringify(fresh.sharedWriters) && JSON.stringify(decl.orderDebt) === JSON.stringify(fresh.orderDebt));
  pass('P7 读名已声明', decl.files.every(function (x) { return gen.extract(read(x.file)).reads.every(function (n) { return x.provides.indexOf(n) >= 0 || x.requires.indexOf(n) >= 0 || decl.platform.indexOf(n) >= 0; }); }));
  pass('P8 写名在 provides', decl.files.every(function (x) { return gen.extract(read(x.file)).writes.every(function (n) { return x.provides.indexOf(n) >= 0; }); }));
  pass('P9 共享写基线一致', (function () { const wm = {}; decl.files.forEach(function (x) { x.provides.forEach(function (n) { (wm[n] = wm[n] || []).push(x.file); }); }); return Object.keys(wm).every(function (n) { const base = decl.sharedWriters[n] || []; return wm[n].length === 1 ? base.length === 0 : JSON.stringify(wm[n].slice().sort()) === JSON.stringify(base); }); })());
  pass('P10 loadAfter 顺序成立（含 0 条 call-time 债）', decl.files.every(function (x) { return x.loadAfter.every(function (d) { return order.indexOf(d) >= 0 && (order.indexOf(d) < order.indexOf(x.file) || decl.orderDebt.some(function (z) { return z.file === x.file && z.after === d; })); }); }));
  pass('P11 依赖文件在 loadAfter', decl.files.every(function (x) { return x.requires.every(function (n) { const p = decl.files.filter(function (y) { return y.provides.indexOf(n) >= 0 && y.file !== x.file; })[0]; return !p || x.loadAfter.indexOf(p.file) >= 0; }); }));
  const runSrc = read('regression/run.cjs');
  pass('P12 点名套件已注册', runSrc.indexOf("require('./local/domain-deps-player.cjs'),") >= 0);
  pass('P13 提取器：写名', JSON.stringify(gen.extract('global.Foo = 1;').writes) === JSON.stringify(['Foo']));
  pass('P14 提取器：读名', JSON.stringify(gen.extract('window.Bar;').reads) === JSON.stringify(['Bar']));
  pass('P15 无共享写', Object.keys(decl.sharedWriters).length === 0);
  pass('P16 样本 provides', read('content/js/playerDocExport.js').indexOf('SdyPlayerDocExport') >= 0);
  const genSrc = read('scripts/tenonrail-domain-deps.cjs');
  pass('L2 禁 提取器空转（writes 恒空）', !/writes:\s*\[\s*\]/.test(genSrc));
  pass('L2 禁 依赖表被清空', !/"files"\s*:\s*\[\s*\]/.test(read('regression/domains/player/deps.json')));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/domain-deps-player', run: run };
if (require.main === module) { run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); }); }
