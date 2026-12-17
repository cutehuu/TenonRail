'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/global\.targetUserId\s*=/（共享名不得新增写者）
   防：!/global\.conversationId\s*=/（共享名不得新增写者） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const gen = require('../../scripts/tenonrail-domain-deps.cjs');
const SHARED = ['global.targetUserId', 'global.conversationId'];
const PROVIDES_SAMPLE = 'global.SdyMessageUtils';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function inDomain(rel, paths) { return paths.some(function (p) { return p.endsWith('/') ? rel.indexOf(p) === 0 : rel === p; }); }
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const decl = JSON.parse(read('regression/domains/messages/deps.json'));
  const pm = JSON.parse(read('regression/domains/path-map.json'));
  const dom = pm.domains.filter(function (d) { return d.id === 'messages'; })[0];
  const order = []; const vs = read(gen.VERSION_LIST); const re = /'([^']+\.js)'/g; let m; while ((m = re.exec(vs))) order.push('content/' + m[1]);
  const fresh = gen.scan();
  pass('D1 声明版本 1', decl.version === 1 && decl.domain === 'messages');
  pass('D2 13 件全覆盖', decl.files.length === gen.SLICE.length && gen.SLICE.every(function (f) { return decl.files.some(function (x) { return x.file === f; }); }));
  pass('D3 每件在 messages 域', decl.files.every(function (x) { return inDomain(x.file, dom.paths); }));
  pass('D4 provides/requires 合形', decl.files.every(function (x) { return Array.isArray(x.provides) && Array.isArray(x.requires) && x.provides.every(function (n) { return x.requires.indexOf(n) < 0; }); }));
  pass('D5 每件在版本清单', decl.files.every(function (x) { return order.indexOf(x.file) >= 0; }));
  pass('D6 声明与现扫一致', JSON.stringify(decl.files) === JSON.stringify(fresh.files) && JSON.stringify(decl.sharedWriters) === JSON.stringify(fresh.sharedWriters) && JSON.stringify(decl.orderDebt) === JSON.stringify(fresh.orderDebt));
  pass('D7 读名已声明', decl.files.every(function (x) { return gen.extract(read(x.file)).reads.every(function (n) { return x.provides.indexOf(n) >= 0 || x.requires.indexOf(n) >= 0 || decl.platform.indexOf(n) >= 0; }); }));
  pass('D8 写名在 provides', decl.files.every(function (x) { return gen.extract(read(x.file)).writes.every(function (n) { return x.provides.indexOf(n) >= 0; }); }));
  pass('D9 共享写基线一致', (function () { const wm = {}; decl.files.forEach(function (x) { x.provides.forEach(function (n) { (wm[n] = wm[n] || []).push(x.file); }); }); return Object.keys(wm).every(function (n) { const base = decl.sharedWriters[n] || []; return wm[n].length === 1 ? base.length === 0 : JSON.stringify(wm[n].slice().sort()) === JSON.stringify(base); }); })());
  pass('D10 loadAfter 顺序成立（含 6 条 call-time 债）', decl.files.every(function (x) {
    return x.loadAfter.every(function (d) {
      if (order.indexOf(d) < 0) return false;
      if (order.indexOf(d) < order.indexOf(x.file)) return true;
      return decl.orderDebt.some(function (z) { return z.file === x.file && z.after === d; });
    });
  }));
  pass('D11 依赖文件在 loadAfter', decl.files.every(function (x) { return x.requires.every(function (n) { const p = decl.files.filter(function (y) { return y.provides.indexOf(n) >= 0 && y.file !== x.file; })[0]; return !p || x.loadAfter.indexOf(p.file) >= 0; }); }));
  const runSrc = read('regression/run.cjs');
  pass('D12 点名套件已注册', runSrc.indexOf("require('./local/domain-deps-messages.cjs'),") >= 0);
  pass('D13 提取器：写名', JSON.stringify(gen.extract('global.Foo = 1;').writes) === JSON.stringify(['Foo']));
  pass('D14 提取器：读名', JSON.stringify(gen.extract('window.Bar;').reads) === JSON.stringify(['Bar']));
  pass('D15 共享名在基线', ['targetUserId', 'conversationId'].every(function (n) { return decl.sharedWriters[n] && decl.sharedWriters[n].length > 1; }) && SHARED.length === 2);
  pass('D16 样本 provides', PROVIDES_SAMPLE === 'global.SdyMessageUtils' && read('content/js/message-detail/message-utils.js').indexOf(PROVIDES_SAMPLE + ' =') >= 0);
  const genSrc = read('scripts/tenonrail-domain-deps.cjs');
  pass('L2 禁 提取器空转（writes 恒空）', !/writes:\s*\[\s*\]/.test(genSrc));
  pass('L2 禁 顺序债基线被清空', !/"orderDebt"\s*:\s*\[\s*\]/.test(read('regression/domains/messages/deps.json')));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/domain-deps-messages', run: run };
if (require.main === module) { run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); }); }
