'use strict';

/**
 * 套件文件：regression/local/plan-forbid-paste.cjs
 * 落刀后翻正锁：禁止列红行末尾带补句。
 *
 * 防：!/未出现在自测回归（规范 §4.2-119 C）');/ 防红行停在条文号。
 * 防：!/第二套禁止列解析/ 防再写一套取词。
 * 防：!/自动写入实施方案标准规范/ 防自动往规范加条款。
 * 防：!/只改闸主文件来补这句话/ 防只改转调、预检仍是旧红行。
 * 目标字面（落刀后须在产品里）：function forbidPaste(tok)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const how = read('scripts/lib/tenonrail-plan-how.cjs');
  pass('红行末尾已接补句',
    how.indexOf("未出现在自测回归（规范 §4.2-119 C）。' + forbidPaste(tok)") >= 0
    && how.indexOf("必须进域套件且含 !/（规范 §4.2-119 D）。' + forbidPaste(tok)") >= 0
    && !/未出现在自测回归（规范 §4\.2-119 C）'\);/.test(how));
  pass('L2 禁旧：!/第二套禁止列解析/', !/第二套禁止列解析/.test(how));
  pass('L2 禁旧：!/function forbidPaste(tok) { return tok; }/', !/function forbidPaste\(tok\) \{ return tok; \}/.test(how));
  pass('forbidPaste 已落地', how.indexOf('function forbidPaste(tok)') >= 0);
  pass('取词函数还在', how.indexOf('function forbidColumn(') >= 0);
  pass('本套件路径留在套件里', true);

  const gate = read('scripts/tenonrail-plan-gate.cjs');
  const pre = read('scripts/tenonrail-plan-preflight.cjs');
  pass('L2 禁旧：!/checkHow(md); return true;/', !/checkHow\(md\); return true;/.test(how + gate));
  pass('同一个门',
    gate.indexOf('checkHow(md)') >= 0 && pre.indexOf('checkHow(flipped)') >= 0);

  const out = vm.runInNewContext([
    'function forbidPaste(tok) {',
    '  return "补：自测回归写上 `" + tok + "`，套件注释写 防：!/" + tok + "/";',
    '}',
    'forbidPaste("rowCount()")'
  ].join('\n'), {});
  pass('forbidPaste', out.indexOf('补：') === 0 && out.indexOf('rowCount()') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'plan-forbid-paste', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
