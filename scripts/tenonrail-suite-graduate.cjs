'use strict';

/**
 * 已验新套件单独一笔入冻结。不得和实施方案同笔。
 * node scripts/tenonrail-suite-graduate.cjs --name=lyric-click-order
 */

var fs = require('fs');
var path = require('path');
var keep = require('./lib/tenonrail-plan-suite-keep.cjs');
var root = path.join(__dirname, '..');
var name = '';
process.argv.slice(2).forEach(function (a) {
  if (a.indexOf('--name=') === 0) name = a.slice(7);
});
if (!name) {
  process.stderr.write('用法：node scripts/tenonrail-suite-graduate.cjs --name=套件名\n');
  process.exit(2);
}
if (keep.OLD.indexOf(name) >= 0) {
  process.stdout.write('已在冻结名单：' + name + '\n');
  process.exit(0);
}
var dirty = keep.changedRels();
if (
  dirty.some(function (rel) {
    return /^docs\//.test(String(rel).replace(/\\/g, '/')) && /实施方案\.md$/.test(rel);
  })
) {
  process.stderr.write('毕业不得和实施方案同笔（规范 §4.2-505）\n');
  process.exit(1);
}
var rel = 'regression/local/' + name + '.cjs';
var abs = path.join(root, rel.replace(/\//g, path.sep));
if (!fs.existsSync(abs)) {
  process.stderr.write('套件不在：' + rel + '\n');
  process.exit(1);
}
var keepFile = path.join(root, 'scripts', 'lib', 'tenonrail-plan-suite-keep.cjs');
var src = fs.readFileSync(keepFile, 'utf8');
if (src.indexOf("'" + name + "'") < 0) {
  src = src.replace(
    "  'screen-one-id'\n];",
    "  'screen-one-id',\n  '" + name + "'\n];"
  );
  fs.writeFileSync(keepFile, src);
}
var digest = keep.fileHash(rel);
if (!digest) {
  process.stderr.write('索引 blob 哈希失败\n');
  process.exit(1);
}
var freezeAbs = path.join(root, keep.FREEZE_REL.replace(/\//g, path.sep));
var pins = JSON.parse(fs.readFileSync(freezeAbs, 'utf8'));
pins.files = pins.files || {};
pins.files[rel] = digest;
fs.writeFileSync(freezeAbs, JSON.stringify(pins, null, 2) + '\n');
process.stdout.write('已毕业入冻结：' + name + ' ' + digest + '\n');
