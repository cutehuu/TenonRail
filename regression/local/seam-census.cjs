'use strict';
/**
 * 防红：接缝普查自动发现（E4 收口，2026-11-23）
 *
 * 今天 7 个接缝没有一条是被闸抓到的，全靠发版打出来。原因是普查表**手写**（只列了 6 件脚本），
 * 新写的"读账/读 git"脚本不在表里就漏。本套件把普查包成判据：
 *   - 链上脚本自动发现（从编排器／ship-native-app／preflight 抓 `scripts/*.cjs` 字面量）；
 *   - 踩缝件必须在同一文件里声明读哪棵树（主仓/快照/liveRoot/ACCOUNT_ROOT/…）；
 *   - 违规 ⇒ 红（不是警告）。
 * 口径正文：发版机手册 §2b.3「判据读哪棵树」。
 */
const path = require('path');
const { census, chainScripts } = require(path.join(__dirname, '..', '..', 'scripts', 'tenonrail-seam-census.cjs'));

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const chain = chainScripts();
  const rows = census();
  const bad = rows.filter(function (r) { return !r.declared; });
  pass('链上脚本被自动发现（不是手写表）', chain.length >= 20, '链上 ' + chain.length + ' 件');
  pass('踩缝件全部声明了「读哪棵树」', bad.length === 0,
    bad.length ? bad.map(function (r) { return r.rel; }).slice(0, 6).join(',') : ('踩缝 ' + rows.length + ' 件均已声明'));
  return { name: 'local/seam-census', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/seam-census', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
