'use strict';
/**
 * 判据：零件登记处全盘双向核（2026-11-26）
 *
 * 守"新增零件该登记哪里、不登记必红"：盘上 scripts 下各层 .cjs 与 regression/local 的 .cjs
 * 必须被某登记册认领，否则孤儿红；登记册 entry/deps 指向的文件必须在盘，否则幽灵红。
 * 单 owner 内部 lib 有机器判豁免（须有真实引用证据），多 owner 共享库不算内件。
 * 变异自证：伪造一个未登记零件路径，机器必须判它为孤儿（而不是恒绿）。
 */
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const reg = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-part-registry.cjs'));

function run() {
  const lines = [];
  const results = [];
  const regSrc = require('fs').readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-part-registry.cjs'), 'utf8');
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const r = reg.check();
  pass('全盘真扫（含 lib 子目录，非空扫恒绿）', r.scanned > 900 && r.scanLibCount > 100,
    'scanned=' + r.scanned + ' lib=' + r.scanLibCount);
  pass('孤儿零件为零（盘上有、无册认领 ⇒ 红）', r.orphans.length === 0,
    r.orphans.length ? r.orphans.map(function (x) { return x.file; }).join(',') : '0');
  pass('幽灵登记为零（册里有、盘上无 ⇒ 红）', r.ghosts.length === 0,
    r.ghosts.length ? r.ghosts.map(function (x) { return x.file; }).join(',') : '0');
  pass('单 owner 内部 lib 豁免有证据', r.internal.every(function (x) { return x.owner && x.file; }),
    'internal=' + r.internal.length);
  /* 两条 ASCII 真禁形：登记处不得跳过 lib 扫描、不得把孤儿当绿 */
  pass('登记处不跳过 lib 扫描（真禁形）',
    !/skipLibScan\(/.test(regSrc) && !/readdirSync\(scriptsLib\)/.test(regSrc));
  pass('登记处不硬编码孤儿为零（真禁形）',
    !/return\s*\{\s*ok:\s*true,\s*orphans:\s*\[\]/.test(regSrc)
    && !/hardcodeOrphansEmpty\(/.test(regSrc));
  /* 决策表：给路径机器答该登记哪里，不靠人猜 */
  const lib = reg.classify('scripts/lib/tenonrail-example.cjs');
  const suite = reg.classify('regression/local/example-gate.cjs');
  pass('决策表给登记指引（lib→零件册，套件→三道账）',
    lib.where.some(function (w) { return /arch-parts/.test(w); })
    && suite.judge.some(function (j) { return /suite-count/.test(j); }));
  /* 变异自证：伪造未登记零件 → classify 有指引、claimed 为假（证明核不是恒绿） */
  const fake = 'scripts/lib/tenonrail-never-registered-xyz.cjs';
  pass('变异自证：未登记新零件被判孤儿（非恒绿）',
    reg.classify(fake).id === 'lib-part' && reg.claimed(fake) === false
    && reg.classify(fake).where.length > 0);
  return { name: 'local/part-registry', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/part-registry', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[part-registry] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
