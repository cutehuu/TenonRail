'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/api\/_session\.php/（旧闸不得再锚过期引导）；防：!/manual:stale-gate-n2-batch2-3/；防：!/_session/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) { return fs.readFileSync(path.join(repoRoot(), rel), 'utf8'); }
function judge(s) {
  const f = [];
  if (s.chazuo.indexOf('/api\\/_boot\\.php/') < 0) f.push('乙项目闸未改 _boot');
  if (s.chazuo.indexOf('/api\\/_session\\.php/') >= 0) f.push('乙项目闸仍锚 _session');
  if (s.tab.indexOf('/api\\/_boot\\.php/') < 0) f.push('tab 闸未改 _boot');
  if (s.tab.indexOf('/api\\/_session\\.php/') >= 0) f.push('tab 闸仍锚 _session');
  if (/manual:stale-gate-n2-batch2-3/.test(s.ci)) f.push('CI 仍有 stale 例外');
  return f;
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const s = {
    chazuo: read('regression/local/chazuo-boot-merge.cjs'),
    tab: read('regression/local/tab-data-first.cjs'),
    ci: read('regression/ci-subset.json')
  };
  const f = judge(s);
  pass('A1 乙项目闸改 _boot', f.indexOf('乙项目闸未改 _boot') < 0);
  pass('A2 乙项目闸无 _session', f.indexOf('乙项目闸仍锚 _session') < 0);
  pass('A3 tab 闸改 _boot', f.indexOf('tab 闸未改 _boot') < 0);
  pass('A4 tab 闸无 _session', f.indexOf('tab 闸仍锚 _session') < 0);
  pass('A5 CI 无 stale 例外', f.indexOf('CI 仍有 stale 例外') < 0);
  const j = JSON.parse(s.ci);
  const two = ['regression/local/chazuo-boot-merge.cjs', 'regression/local/tab-data-first.cjs'];
  pass('A6 两套件在上云集', two.every(function (x) { return j.incloud.indexOf(x) >= 0; }));
  pass('A7 计数自洽（现读）', countLib.verify(path.join(__dirname, '..', '..')).ok);
  pass('A8 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/a11-stale-gate-fix.cjs'),") >= 0);
  const old = { chazuo: '/api\\/_session\\.php/', tab: '/api\\/_session\\.php/', ci: 'manual:stale-gate-n2-batch2-3' };
  pass('A9 负向：旧字面红', judge(old).length >= 5);
  pass('L2 禁 旧闸回锚 _session 引导', !/\/api\/_session\.php\//.test(s.chazuo + s.tab));
  pass('L2 禁 stale 例外回潮', !/"reason":\s*"manual:stale-gate-n2-batch2-3"/.test(s.ci));
  if (f.length) f.forEach(function (x) { lines.push('[FAIL] ' + x); });
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/a11-stale-gate-fix', run: run, judge: judge };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
